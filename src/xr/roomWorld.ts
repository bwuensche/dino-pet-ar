import * as THREE from 'three';
import {
  buildBlockedGridFromPoints,
  createDefaultPlaypen,
  expandPlayAreaToInclude,
  MAX_HIGH_ROOST_HEIGHT,
  MIN_HIGH_ROOST_HEIGHT,
  rebuildHopSurfaces,
  sampleFilledPolygonXZ,
  type HighRoostSpot,
  type RectObstacle,
  type RoomPlayArea,
  type WallClingSpot,
} from '../core/roomGraph.ts';
import { DepthObstacleMap } from '../core/depthObstacles.ts';
import {
  localCornersToWorldBoundsXZ,
  nestLocalDirToWorldXZ,
  nestLocalToWorldXZ,
  worldDirToNestLocalXZ,
  worldRectToLocalCornersXZ,
  worldToNestLocalXZ,
  type SavedLocalObstacle,
  type SavedLocalRoost,
  type SavedLocalWallCling,
  type SavedRoomScan,
} from '../core/roomScanStore.ts';

export type RoomTier = 'ar_room_scan' | 'ar_playpen' | 'desktop_mock_room';

interface XRDetectedPlane {
  planeSpace: XRSpace;
  polygon: DOMPointReadOnly[];
  orientation: 'horizontal' | 'vertical';
  semanticLabel?: string;
  lastChangedTime: number;
}

interface XRDetectedMesh {
  meshSpace: XRSpace;
  vertices: Float32Array;
  indices: Uint32Array;
  semanticLabel?: string;
  lastChangedTime: number;
}

interface XRFrameWithSpatial extends XRFrame {
  detectedPlanes?: Set<XRDetectedPlane>;
  detectedMeshes?: Set<XRDetectedMesh>;
}

interface OcclusionMeshEntry {
  occlusionMesh: THREE.Mesh;
  wireframeMesh: THREE.Mesh;
  lastChangedTime: number;
  label: string;
  worldBox: THREE.Box3;
}

interface PlaneEntry {
  lastChangedTime: number;
  label: string;
  orientation: 'horizontal' | 'vertical';
  worldPoints: THREE.Vector3[];
  worldBox: THREE.Box3;
}

const NON_OBSTACLE_LABELS = new Set(['floor', 'ceiling', 'rug', 'carpet']);
/**
 * Labels that must NEVER write invisible depth-mask occlusion over flying dinos
 * (Quest 3's coarse 'global mesh', walls, and ceiling can bulge inward by 15–25cm and erase a flying pterodactyl!).
 * They are still triangle-sliced into BlockedGrid for accurate floor/wall collision.
 */
const NON_OCCLUSION_LABELS = new Set([
  'floor',
  'ceiling',
  'rug',
  'carpet',
  'global mesh',
  'mesh',
  'wall',
  'wall face',
  'invisible wall face',
  'door frame',
  'window frame',
  // Tables & desks use tabletop-only depth slabs (`tabletopOcclusionGroup`) so dinos
  // disappear under the tabletop from above while remaining visible peeking underneath from the side!
  'table',
  'desk',
  'coffee table',
  'dining table',
  'side table',
]);

function isFiniteBox(box: THREE.Box3): boolean {
  return (
    !box.isEmpty() &&
    Number.isFinite(box.min.x) &&
    Number.isFinite(box.min.y) &&
    Number.isFinite(box.min.z) &&
    Number.isFinite(box.max.x) &&
    Number.isFinite(box.max.y) &&
    Number.isFinite(box.max.z)
  );
}
const SLICE_ONLY_LABELS = new Set([
  'global mesh',
  'mesh',
  'wall',
  'wall face',
  'invisible wall face',
  'door frame',
  'window frame',
  'screen',
]);
const HOPPABLE_LABELS = new Set(['couch', 'sofa', 'table', 'bed', 'desk', 'chair', 'ottoman', 'bench']);
const WALL_CLING_LABELS = new Set([
  'wall',
  'wall face',
  'window frame',
  'door frame',
  'storage',
  'cabinet',
  'screen',
  'wall art',
]);

/**
 * Unified 3-tier spatial room abstraction:
 * - Tier 1 (ar_room_scan): Quest 3 plane-detection + mesh-detection -> real floor bounds,
 *   invisible depth-mask furniture occlusion (colorWrite=false, depthWrite=true, renderOrder=-1),
 *   and elevated couch/table HopSurfaces!
 * - Tier 2 (ar_playpen): Automatic graceful fallback using floor hit-test + virtual playpen.
 * - Tier 3 (desktop_mock_room): Cozy Mac desktop living room with sofa & table HopSurfaces
 *   and debug spatial wireframe overlay.
 */
export class RoomWorld {
  public readonly mockRoomGroup = new THREE.Group();
  public readonly occlusionGroup = new THREE.Group();
  public readonly debugOverlayGroup = new THREE.Group();
  public readonly savedPreviewGroup = new THREE.Group();
  public readonly reticle: THREE.Mesh;
  public readonly floorHitPlane: THREE.Mesh;
  public tier: RoomTier = 'desktop_mock_room';
  public playArea: RoomPlayArea;

  private readonly desktopHopMeshes: THREE.Mesh[] = [];
  private readonly desktopRoostMeshes: THREE.Mesh[] = [];
  private readonly desktopWallMeshes: THREE.Mesh[] = [];
  private readonly handheldFurnitureRayMeshes: THREE.Mesh[] = [];
  private readonly handheldFurnitureGroup = new THREE.Group();
  private readonly tabletopOcclusionGroup = new THREE.Group();
  private readonly handheldHitMat = new THREE.MeshBasicMaterial({ visible: false });
  private readonly xrMeshEntries = new Map<XRDetectedMesh, OcclusionMeshEntry>();
  private readonly xrPlaneEntries = new Map<XRDetectedPlane, PlaneEntry>();
  private readonly depthObstacles = new DepthObstacleMap({
    cellSize: 0.16,
    minHitsToConfirm: 1,
    ttlSec: 45.0,
    minBandHeight: 0.1,
    maxBandHeight: 1.7,
  });
  private savedPreviewSource: SavedRoomScan | null = null;
  private lastDepthSampleMs = 0;
  private lastDepthPruneMs = 0;
  private lastHandheldRebuildMs = 0;
  private handheldDepthActive = false;
  private handheldPlanesActive = false;
  private savedRoomBaseline: {
    scan: SavedRoomScan;
    nestX: number;
    floorY: number;
    nestZ: number;
    nestYaw: number;
  } | null = null;
  private readonly occlusionMaterial: THREE.MeshBasicMaterial;
  private readonly wireframeMaterial: THREE.MeshBasicMaterial;

  private hitTestSource: XRHitTestSource | null = null;
  private readonly probeHitTestSources: XRHitTestSource[] = [];
  private hitTestRequested = false;
  private lastReticleValid = false;
  private debugWireframe = false;

  // Scratch math (zero per-frame GC)
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchV0 = new THREE.Vector3();
  private readonly scratchV1 = new THREE.Vector3();
  private readonly scratchV2 = new THREE.Vector3();
  private readonly scratchEdgeA = new THREE.Vector3();
  private readonly scratchEdgeB = new THREE.Vector3();
  private readonly scratchNormal = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.mockRoomGroup.name = 'desktop_mock_room';
    this.occlusionGroup.name = 'ar_occlusion_meshes';
    this.debugOverlayGroup.name = 'room_debug_overlay';
    this.debugOverlayGroup.visible = false;

    this.playArea = createDefaultPlaypen(0, 0, 0, 1.8);

    // Per docs/LEARNINGS.md: invisible depth-only occlusion material rendered BEFORE dino & toys!
    this.occlusionMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
    });
    this.wireframeMaterial = new THREE.MeshBasicMaterial({
      color: 0x3ac2b5,
      wireframe: true,
      transparent: true,
      opacity: 0.45,
    });

    const hitGeo = new THREE.PlaneGeometry(60, 60);
    hitGeo.rotateX(-Math.PI / 2);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.floorHitPlane = new THREE.Mesh(hitGeo, hitMat);
    this.floorHitPlane.name = 'floor_raycast_plane';
    scene.add(this.floorHitPlane);

    const ringGeo = new THREE.RingGeometry(0.14, 0.19, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x45b7aa,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.reticle = new THREE.Mesh(ringGeo, ringMat);
    this.reticle.matrixAutoUpdate = false;
    this.reticle.visible = false;
    scene.add(this.reticle);

    this.buildDesktopMockRoom();
    this.handheldFurnitureGroup.name = 'handheld_furniture_raycast_group';
    this.tabletopOcclusionGroup.name = 'ar_tabletop_occlusion_slabs';
    this.tabletopOcclusionGroup.visible = false;
    this.savedPreviewGroup.name = 'saved_room_alignment_preview';
    this.savedPreviewGroup.visible = false;
    scene.add(this.mockRoomGroup);
    scene.add(this.occlusionGroup);
    scene.add(this.tabletopOcclusionGroup);
    scene.add(this.handheldFurnitureGroup);
    scene.add(this.debugOverlayGroup);
    scene.add(this.savedPreviewGroup);
  }

  private buildDesktopMockRoom(): void {
    const floorMat = new THREE.MeshStandardMaterial({ color: 0xd8be9e, roughness: 0.84, metalness: 0.0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    this.mockRoomGroup.add(floor);

    const rugMat = new THREE.MeshStandardMaterial({ color: 0xf0eadc, roughness: 0.95 });
    const rug = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.38, 0.006, 48), rugMat);
    rug.position.set(0, 0.003, 0.05);
    this.mockRoomGroup.add(rug);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xebe6dd, roughness: 0.92 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.4, 0.08), wallMat);
    backWall.position.set(0, 1.2, -2.2);
    backWall.name = 'wall_cling_back';
    this.mockRoomGroup.add(backWall);
    this.desktopWallMeshes.push(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.4), wallMat);
    leftWall.position.set(-2.2, 1.2, 0);
    leftWall.name = 'wall_cling_left';
    this.mockRoomGroup.add(leftWall);
    this.desktopWallMeshes.push(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.4), wallMat);
    rightWall.position.set(2.2, 1.2, 0);
    rightWall.name = 'wall_cling_right';
    this.mockRoomGroup.add(rightWall);
    this.desktopWallMeshes.push(rightWall);

    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.7 });
    const backTrim = new THREE.Mesh(new THREE.BoxGeometry(4.36, 0.1, 0.02), trimMat);
    backTrim.position.set(0, 0.05, -2.15);
    this.mockRoomGroup.add(backTrim);

    // Framed sunlit living-room window on left wall (vertical Wing-Claw Wall Cling showcase!)
    const windowGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.98),
      new THREE.MeshBasicMaterial({ color: 0xcbe8f5 }),
    );
    windowGlass.rotation.y = Math.PI * 0.5;
    windowGlass.position.set(-2.15, 1.44, -0.35);
    windowGlass.name = 'wall_cling_window';
    this.mockRoomGroup.add(windowGlass);
    this.desktopWallMeshes.push(windowGlass);

    const winFrameMat = new THREE.MeshStandardMaterial({ color: 0xf7f3eb, roughness: 0.55 });
    const winTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 1.26), winFrameMat);
    winTop.position.set(-2.14, 1.94, -0.35);
    const winBot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 1.28), winFrameMat);
    winBot.position.set(-2.13, 0.94, -0.35);
    const winL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.02, 0.06), winFrameMat);
    winL.position.set(-2.14, 1.44, -0.95);
    const winR = winL.clone();
    winR.position.z = 0.25;
    const winMidV = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.98, 0.03), winFrameMat);
    winMidV.position.set(-2.14, 1.44, -0.35);
    this.mockRoomGroup.add(winTop, winBot, winL, winR, winMidV);

    // High-altitude Floating Wooden Wall Shelf above the sofa (top at y = 1.50m — Pterodactyl High Roost!)
    const shelfWoodMat = new THREE.MeshStandardMaterial({ color: 0x8d623f, roughness: 0.68 });
    const wallShelf = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.045, 0.26), shelfWoodMat);
    wallShelf.position.set(0, 1.478, -2.03);
    wallShelf.name = 'high_roost_mock_wall_shelf';
    this.mockRoomGroup.add(wallShelf);
    this.desktopRoostMeshes.push(wallShelf);

    const bracketMat = new THREE.MeshStandardMaterial({ color: 0x45494d, roughness: 0.5, metalness: 0.4 });
    for (const bx of [-0.46, 0.46]) {
      const br = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.2), bracketMat);
      br.position.set(bx, 1.39, -2.06);
      this.mockRoomGroup.add(br);
    }

    // Cozy terracotta sofa against back wall (cushion top at y = 0.43m — jumpable HopSurface!)
    const sofaGroup = new THREE.Group();
    const sofaMat = new THREE.MeshStandardMaterial({ color: 0xb97a63, roughness: 0.88 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xc98972, roughness: 0.9 });

    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.8), sofaMat);
    sofaBase.position.set(0, 0.16, -1.65);
    sofaGroup.add(sofaBase);

    const sofaSeat = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.16, 0.74), cushionMat);
    sofaSeat.position.set(0, 0.35, -1.62);
    sofaSeat.name = 'hop_surface_mock_sofa';
    sofaGroup.add(sofaSeat);
    this.desktopHopMeshes.push(sofaSeat);

    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 0.2), sofaMat);
    sofaBack.position.set(0, 0.56, -1.96);
    sofaBack.name = 'high_roost_mock_sofa_back';
    sofaGroup.add(sofaBack);
    this.desktopRoostMeshes.push(sofaBack);

    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.8), sofaMat);
    armL.position.set(-0.92, 0.36, -1.65);
    sofaGroup.add(armL);

    const armR = armL.clone();
    armR.position.x = 0.92;
    sofaGroup.add(armR);

    this.mockRoomGroup.add(sofaGroup);

    // Warm wooden side/coffee table (top at y = 0.48m — BOTH jumpable HopSurface AND open under-table HideoutSpot!)
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b6e49, roughness: 0.72 });
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.66), woodMat);
    tableTop.position.set(1.44, 0.46, -0.45);
    tableTop.name = 'hop_surface_mock_table';
    this.mockRoomGroup.add(tableTop);
    this.desktopHopMeshes.push(tableTop);

    for (const [lx, lz] of [
      [1.11, -0.73],
      [1.77, -0.73],
      [1.11, -0.17],
      [1.77, -0.17],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.46, 10), woodMat);
      leg.position.set(lx, 0.23, lz);
      this.mockRoomGroup.add(leg);
    }

    this.configureDesktopPlayArea();
  }

  public configureDesktopPlayArea(): void {
    this.tier = 'desktop_mock_room';
    this.mockRoomGroup.visible = true;
    this.occlusionGroup.visible = false;
    this.tabletopOcclusionGroup.visible = false;
    this.reticle.visible = false;
    this.playArea = createDefaultPlaypen(0, 0, 0, 1.95);
    this.playArea.obstacles = [
      { id: 'mock_sofa', label: 'couch', minX: -0.92, maxX: 0.92, minZ: -1.96, maxZ: -1.24, height: 0.43 },
      { id: 'mock_table', label: 'table', minX: 1.06, maxX: 1.82, minZ: -0.78, maxZ: -0.12, height: 0.48 },
    ];
    this.playArea.highRoosts = [
      {
        id: 'mock_wall_shelf',
        label: 'wall shelf',
        x: 0.0,
        y: 1.5,
        z: -2.01,
        minX: -0.64,
        maxX: 0.64,
        minZ: -2.14,
        maxZ: -1.9,
      },
      {
        id: 'mock_sofa_back',
        label: 'sofa back',
        x: 0.0,
        y: 0.81,
        z: -1.96,
        minX: -0.86,
        maxX: 0.86,
        minZ: -2.05,
        maxZ: -1.87,
      },
    ];
    this.playArea.wallClings = [
      {
        id: 'mock_window_frame',
        label: 'window frame',
        x: -2.12,
        y: 1.46,
        z: -0.35,
        nx: 1,
        nz: 0,
      },
      {
        id: 'mock_back_wall',
        label: 'back wall',
        x: -1.28,
        y: 1.48,
        z: -2.14,
        nx: 0,
        nz: 1,
      },
      {
        id: 'mock_right_wall',
        label: 'right wall',
        x: 2.14,
        y: 1.46,
        z: -0.35,
        nx: -1,
        nz: 0,
      },
    ];
    rebuildHopSurfaces(this.playArea);
    this.floorHitPlane.position.y = 0;
    this.rebuildDebugOverlay();
  }

  public configureArMode(nestCenterX: number, nestCenterZ: number, floorY = 0): void {
    this.tier = 'ar_playpen';
    this.mockRoomGroup.visible = false;
    this.occlusionGroup.visible = true;
    this.tabletopOcclusionGroup.visible = true;
    this.clearHandheldSpatialCache();
    this.playArea = createDefaultPlaypen(nestCenterX, nestCenterZ, floorY, 2.2);
    // Graceful Tier 2 fallback vertical clings around playpen perimeter until Quest 3 room scan loads real walls!
    this.updatePlaypenFallbackWallClings();
    rebuildHopSurfaces(this.playArea);
    this.rebuildTabletopOcclusionSlabs();
    this.floorHitPlane.position.set(nestCenterX, floorY, nestCenterZ);
    this.rebuildDebugOverlay();
  }

  /**
   * Builds invisible tabletop-only depth-mask slabs (`renderOrder = -1`) for every detected
   * `HideoutSpot` in AR mode so dinos genuinely disappear beneath real tables when viewed from
   * above while remaining visible lurking/peeking out from underneath the table edge!
   */
  private rebuildTabletopOcclusionSlabs(): void {
    while (this.tabletopOcclusionGroup.children.length > 0) {
      const child = this.tabletopOcclusionGroup.children.pop()!;
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
    }
    if (this.tier === 'desktop_mock_room' || !this.playArea.hideouts) return;
    for (const h of this.playArea.hideouts) {
      const w = Math.max(0.2, h.maxX - h.minX);
      const d = Math.max(0.2, h.maxZ - h.minZ);
      const slabThickness = 0.055;
      const slabGeo = new THREE.BoxGeometry(w, slabThickness, d);
      const slab = new THREE.Mesh(slabGeo, this.occlusionMaterial);
      slab.renderOrder = -1; // CRITICAL: write tabletop depth BEFORE dino renders underneath!
      slab.position.set(h.hideX, h.ceilingY + slabThickness * 0.5, h.hideZ);
      this.tabletopOcclusionGroup.add(slab);
    }
  }

  /** Returns true when handheld ARCore plane or hit-test scanning has captured spatial data. */
  public hasHandheldScanData(): boolean {
    return (
      this.xrPlaneEntries.size > 0 ||
      this.depthObstacles.getConfirmedCount() > 0 ||
      this.playArea.obstacles.length > 0
    );
  }

  /** Pins all currently confirmed handheld hit-scan cells so they persist for the entire AR session. */
  public pinHandheldScan(): number {
    return this.depthObstacles.pinConfirmedCells();
  }

  /**
   * Repositions the AR nest & floor baseline while PRESERVING all ARCore planes and hit-scanned
   * furniture collected during an upfront Guided Room Scan (or earlier play in the session).
   */
  public recenterArNestPreservingScan(nestCenterX: number, nestCenterZ: number, floorY: number): void {
    this.tier = 'ar_playpen';
    this.mockRoomGroup.visible = false;
    this.occlusionGroup.visible = true;

    const prevFloorY = this.playArea.floorY;
    if (Math.abs(floorY - prevFloorY) > 0.005) {
      this.depthObstacles.rebaselineHeights(floorY - prevFloorY);
      this.playArea.floorY = floorY;
    }

    // Keep the chosen nest area clear and lock scanned furniture for the rest of the session
    this.depthObstacles.removeNear(nestCenterX, nestCenterZ, 0.34);
    this.depthObstacles.pinConfirmedCells();

    expandPlayAreaToInclude(this.playArea, nestCenterX, nestCenterZ, 2.2, 12);
    this.floorHitPlane.position.set(nestCenterX, floorY, nestCenterZ);
    this.rebuildHandheldSpatialState(floorY, undefined, undefined, nestCenterX, nestCenterZ);
  }

  /**
   * Exports all currently mapped obstacles, hoppable furniture, high roosts, real wall clings,
   * and confirmed hit-scanned obstacle cells in nest-local coordinates for browser persistence.
   */
  public exportLocalRoomScan(nestX: number, floorY: number, nestZ: number, nestYaw: number): SavedRoomScan {
    const obstacles: SavedLocalObstacle[] = [];
    for (const obs of this.playArea.obstacles) {
      const h = obs.height ?? 0.5;
      if (!Number.isFinite(h) || h < 0.08 || h > 2.2) continue;
      obstacles.push({
        label: obs.label || 'couch',
        cornersXZ: worldRectToLocalCornersXZ(obs.minX, obs.maxX, obs.minZ, obs.maxZ, nestX, nestZ, nestYaw),
        height: Math.round(h * 1000) / 1000,
      });
    }

    const highRoosts: SavedLocalRoost[] = [];
    for (const roost of this.playArea.highRoosts) {
      const h = roost.y - floorY;
      if (!Number.isFinite(h) || h < 0.65 || h > 2.6) continue;
      highRoosts.push({
        label: roost.label || 'shelf',
        cornersXZ: worldRectToLocalCornersXZ(
          roost.minX,
          roost.maxX,
          roost.minZ,
          roost.maxZ,
          nestX,
          nestZ,
          nestYaw,
        ),
        height: Math.round(h * 1000) / 1000,
      });
    }

    const wallClings: SavedLocalWallCling[] = [];
    for (const wc of this.playArea.wallClings) {
      if (wc.id.startsWith('playpen_wall_')) continue;
      const h = wc.y - floorY;
      if (!Number.isFinite(h) || h < 0.6 || h > 2.8) continue;
      const lp = worldToNestLocalXZ(wc.x, wc.z, nestX, nestZ, nestYaw);
      const ln = worldDirToNestLocalXZ(wc.nx, wc.nz, nestYaw);
      wallClings.push({
        label: wc.label || 'wall',
        x: lp.x,
        z: lp.z,
        height: Math.round(h * 1000) / 1000,
        nx: ln.x,
        nz: ln.z,
      });
    }

    const depthCells: Array<[number, number, number]> = [];
    for (const cell of this.depthObstacles.exportConfirmedCells()) {
      const lp = worldToNestLocalXZ(cell.x, cell.z, nestX, nestZ, nestYaw);
      depthCells.push([lp.x, Math.round(cell.height * 1000) / 1000, lp.z]);
    }

    return {
      schemaVersion: 1,
      savedAtIso: new Date().toISOString(),
      halfWidth: Math.round(this.playArea.halfWidth * 1000) / 1000,
      halfDepth: Math.round(this.playArea.halfDepth * 1000) / 1000,
      obstacles,
      highRoosts,
      wallClings,
      depthCells,
    };
  }

  /**
   * Restores a browser-saved room scan aligned to the newly placed nest `(nestX, floorY, nestZ)`
   * and camera facing `nestYaw`. Live ARCore planes/hit-tests continue merging cleanly on top.
   */
  public importLocalRoomScan(
    scan: SavedRoomScan,
    nestX: number,
    floorY: number,
    nestZ: number,
    nestYaw: number,
  ): { obstacleCount: number; hopSurfaceCount: number } {
    this.tier = 'ar_playpen';
    this.mockRoomGroup.visible = false;
    this.occlusionGroup.visible = true;
    this.clearHandheldSpatialCache();

    const baseHalf = Math.max(2.2, Math.min(8, Math.max(scan.halfWidth, scan.halfDepth)));
    this.playArea = createDefaultPlaypen(nestX, nestZ, floorY, baseHalf);
    this.floorHitPlane.position.set(nestX, floorY, nestZ);

    this.savedRoomBaseline = { scan, nestX, floorY, nestZ, nestYaw };

    const nowSec = performance.now() * 0.001;
    let importedDepth = 0;
    for (const [lx, h, lz] of scan.depthCells) {
      const wp = nestLocalToWorldXZ(lx, lz, nestX, nestZ, nestYaw);
      if (Math.hypot(wp.x - nestX, wp.z - nestZ) < 0.34) continue;
      if (this.depthObstacles.importPinnedCell(wp.x, h, wp.z, nowSec)) {
        importedDepth++;
      }
    }
    if (importedDepth > 0) this.handheldDepthActive = true;
    if (scan.obstacles.length > 0 || scan.highRoosts.length > 0) this.handheldPlanesActive = true;

    this.rebuildHandheldSpatialState(floorY, undefined, undefined, nestX, nestZ);
    const stats = this.getHandheldScanStats();
    return { obstacleCount: stats.obstacleCount, hopSurfaceCount: stats.hopSurfaceCount };
  }

  /** Clears any imported saved-room baseline in the active session (e.g. when switching rooms). */
  public clearSavedRoomBaseline(nestX: number, floorY: number, nestZ: number): void {
    this.savedRoomBaseline = null;
    if (this.tier === 'ar_playpen') {
      this.depthObstacles.clear();
      this.handheldDepthActive = false;
      this.rebuildHandheldSpatialState(floorY, undefined, undefined, nestX, nestZ);
    }
  }

  /**
   * Renders a translucent ghost wireframe of a browser-saved room anchored live to the floor
   * placement reticle `(nestX, floorY, nestZ)` & camera facing `nestYaw`, so players can visually
   * line the saved couch/tables up with their real room in 2 seconds before confirming placement!
   */
  public updateSavedRoomPreview(
    scan: SavedRoomScan | null,
    nestX: number,
    floorY: number,
    nestZ: number,
    nestYaw: number,
  ): void {
    if (!scan) {
      this.clearSavedRoomPreview();
      return;
    }

    if (this.savedPreviewSource !== scan) {
      this.disposeSavedPreviewChildren();
      this.savedPreviewSource = scan;

      const furnMat = new THREE.MeshBasicMaterial({
        color: 0x38d3b4,
        wireframe: true,
        transparent: true,
        opacity: 0.55,
      });
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x38d3b4,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const roostMat = new THREE.LineBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.72,
      });

      for (const obs of scan.obstacles) {
        const b = localCornersToWorldBoundsXZ(obs.cornersXZ, 0, 0, 0);
        const w = Math.max(0.16, b.maxX - b.minX);
        const d = Math.max(0.16, b.maxZ - b.minZ);
        const h = Math.max(0.12, obs.height);
        const cx = (b.minX + b.maxX) * 0.5;
        const cz = (b.minZ + b.maxZ) * 0.5;
        const geo = new THREE.BoxGeometry(w, h, d);
        const wire = new THREE.Mesh(geo, furnMat);
        wire.position.set(cx, h * 0.5, cz);
        this.savedPreviewGroup.add(wire);

        const solid = new THREE.Mesh(geo, fillMat);
        solid.position.set(cx, h * 0.5, cz);
        this.savedPreviewGroup.add(solid);
      }

      for (const roost of scan.highRoosts) {
        const b = localCornersToWorldBoundsXZ(roost.cornersXZ, 0, 0, 0);
        const pts = [
          new THREE.Vector3(b.minX, roost.height, b.minZ),
          new THREE.Vector3(b.maxX, roost.height, b.minZ),
          new THREE.Vector3(b.maxX, roost.height, b.maxZ),
          new THREE.Vector3(b.minX, roost.height, b.maxZ),
        ];
        const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), roostMat);
        this.savedPreviewGroup.add(loop);
      }

      // Subtle nest-center orientation chevron so the player sees which way the saved room faces
      const arrowPts = [
        new THREE.Vector3(-0.18, 0.02, -0.22),
        new THREE.Vector3(0, 0.02, -0.44),
        new THREE.Vector3(0.18, 0.02, -0.22),
      ];
      const arrow = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(arrowPts),
        new THREE.LineBasicMaterial({ color: 0x62f2df }),
      );
      this.savedPreviewGroup.add(arrow);
    }

    this.savedPreviewGroup.visible = true;
    this.savedPreviewGroup.position.set(nestX, floorY, nestZ);
    // Match `nestLocalToWorldXZ`: wx = lx*cos(y) + lz*sin(y), wz = -lx*sin(y) + lz*cos(y) -> Three.js rotation.y = +nestYaw
    this.savedPreviewGroup.rotation.set(0, nestYaw, 0);
  }

  public clearSavedRoomPreview(): void {
    this.savedPreviewGroup.visible = false;
  }

  private disposeSavedPreviewChildren(): void {
    const mats = new Set<THREE.Material>();
    const geos = new Set<THREE.BufferGeometry>();
    while (this.savedPreviewGroup.children.length > 0) {
      const child = this.savedPreviewGroup.children.pop()!;
      if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.LineLoop) {
        geos.add(child.geometry);
        if (Array.isArray(child.material)) child.material.forEach((m) => mats.add(m));
        else mats.add(child.material);
      }
    }
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    this.savedPreviewSource = null;
  }

  /** Returns true when Quest 3 OS Space Setup meshes or planes are actively providing room geometry. */
  public hasQuestNativeSpatialData(): boolean {
    return this.xrMeshEntries.size > 0 || this.xrPlaneEntries.size > 0;
  }

  private clearHandheldSpatialCache(): void {
    this.depthObstacles.clear();
    this.savedRoomBaseline = null;
    this.handheldDepthActive = false;
    this.handheldPlanesActive = false;
    this.lastDepthSampleMs = 0;
    this.lastDepthPruneMs = 0;
    this.lastHandheldRebuildMs = 0;
    this.clearHandheldFurnitureRayMeshes();
  }

  private clearHandheldFurnitureRayMeshes(): void {
    while (this.handheldFurnitureRayMeshes.length > 0) {
      const m = this.handheldFurnitureRayMeshes.pop()!;
      this.handheldFurnitureGroup.remove(m);
      m.geometry.dispose();
    }
  }

  private updatePlaypenFallbackWallClings(): void {
    const a = this.playArea;
    const insetX = Math.max(0.4, a.halfWidth - 0.12);
    const insetZ = Math.max(0.4, a.halfDepth - 0.12);
    a.wallClings = [
      {
        id: 'playpen_wall_back',
        label: 'wall',
        x: a.centerX,
        y: a.floorY + 1.45,
        z: a.centerZ - insetZ,
        nx: 0,
        nz: 1,
      },
      {
        id: 'playpen_wall_left',
        label: 'wall',
        x: a.centerX - insetX,
        y: a.floorY + 1.45,
        z: a.centerZ,
        nx: 1,
        nz: 0,
      },
      {
        id: 'playpen_wall_right',
        label: 'wall',
        x: a.centerX + insetX,
        y: a.floorY + 1.45,
        z: a.centerZ,
        nx: -1,
        nz: 0,
      },
    ];
  }

  /** Keeps the invisible floor raycast plane centered beneath the player in large rooms. */
  public syncFloorHitPlaneCenter(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.floorHitPlane.position.set(x, this.playArea.floorY, z);
  }

  /**
   * Expands the open AR playpen whenever a tablet user walks or taps outside the initial nest area,
   * so calling the dino from anywhere in the room always brings it straight into view!
   */
  public ensureArPlaypenIncludes(targetX: number, targetZ: number, dinoX?: number, dinoZ?: number): void {
    if (this.tier !== 'ar_playpen') return;
    let changed = expandPlayAreaToInclude(this.playArea, targetX, targetZ, 1.35, 12);
    if (dinoX !== undefined && dinoZ !== undefined) {
      changed = expandPlayAreaToInclude(this.playArea, dinoX, dinoZ, 0.85, 12) || changed;
    }
    if (changed) {
      this.updatePlaypenFallbackWallClings();
      if (this.debugWireframe) {
        this.rebuildDebugOverlay();
      }
    }
  }

  public setDebugWireframe(enabled: boolean): void {
    this.debugWireframe = enabled;
    this.debugOverlayGroup.visible = enabled;
    for (const entry of this.xrMeshEntries.values()) {
      entry.wireframeMesh.visible = enabled;
    }
    if (enabled) {
      this.rebuildDebugOverlay();
    }
  }

  public isDebugWireframeEnabled(): boolean {
    return this.debugWireframe;
  }

  /**
   * Returns all meshes valid for clicking/firefly raycasting (floor + elevated couch/table tops).
   */
  public getSurfaceRaycastTargets(): THREE.Object3D[] {
    if (this.tier === 'desktop_mock_room') {
      return [...this.desktopHopMeshes, this.floorHitPlane];
    }
    const arTargets: THREE.Object3D[] = [];
    for (const entry of this.xrMeshEntries.values()) {
      if (HOPPABLE_LABELS.has(entry.label)) {
        arTargets.push(entry.occlusionMesh);
      }
    }
    for (const mesh of this.handheldFurnitureRayMeshes) {
      arTargets.push(mesh);
    }
    arTargets.push(this.floorHitPlane);
    return arTargets;
  }

  /**
   * Returns extended spatial raycast targets for flying species (includes high shelves, sofa backs & vertical walls/windows!).
   */
  public getAerialRaycastTargets(): THREE.Object3D[] {
    if (this.tier === 'desktop_mock_room') {
      return [
        ...this.desktopRoostMeshes,
        ...this.desktopHopMeshes,
        ...this.desktopWallMeshes,
        this.floorHitPlane,
      ];
    }
    const arTargets: THREE.Object3D[] = [];
    for (const entry of this.xrMeshEntries.values()) {
      if (entry.label !== 'floor' && entry.label !== 'ceiling') {
        arTargets.push(entry.occlusionMesh);
      }
    }
    for (const mesh of this.handheldFurnitureRayMeshes) {
      arTargets.push(mesh);
    }
    arTargets.push(this.floorHitPlane);
    return arTargets;
  }

  public async ensureHitTest(session: XRSession, enableMultiRayProbes = false): Promise<void> {
    if (this.hitTestRequested) return;
    this.hitTestRequested = true;
    if (typeof session.requestHitTestSource !== 'function') return;

    try {
      const viewerSpace = await session.requestReferenceSpace('viewer');
      const source = await session.requestHitTestSource({ space: viewerSpace });
      this.hitTestSource = source ?? null;

      // Add a 3×3 multi-ray scanning grid around center so floors, beds, sofas, tables, and walls
      // anywhere in view are captured automatically (gracefully capped by device hit-test limit)!
      if (enableMultiRayProbes && typeof XRRay === 'function') {
        const fanDirs: Array<[number, number, number]> = [
          [-0.36, 0.0, -1],
          [0.36, 0.0, -1],
          [0.0, -0.26, -1],
          [-0.32, -0.24, -1],
          [0.32, -0.24, -1],
          [0.0, 0.18, -1],
          [-0.32, 0.16, -1],
          [0.32, 0.16, -1],
        ];
        for (const [dx, dy, dz] of fanDirs) {
          try {
            const ray = new XRRay({ x: 0, y: 0, z: 0 }, { x: dx, y: dy, z: dz });
            const probe = await session.requestHitTestSource({ space: viewerSpace, offsetRay: ray });
            if (probe) this.probeHitTestSources.push(probe);
          } catch {
            // Device/browser may cap concurrent hit-test sources; gracefully keep whichever succeeded
          }
        }
      }

      session.addEventListener('end', () => {
        this.hitTestSource?.cancel();
        this.hitTestSource = null;
        while (this.probeHitTestSources.length > 0) {
          try {
            this.probeHitTestSources.pop()?.cancel();
          } catch {
            // ignore
          }
        }
        this.hitTestRequested = false;
        this.reticle.visible = false;
        this.clearXrMeshes();
      });
    } catch {
      this.hitTestSource = null;
    }
  }

  private clearXrMeshes(): void {
    for (const entry of this.xrMeshEntries.values()) {
      this.occlusionGroup.remove(entry.occlusionMesh);
      this.occlusionGroup.remove(entry.wireframeMesh);
      entry.occlusionMesh.geometry.dispose();
    }
    this.xrMeshEntries.clear();
    this.xrPlaneEntries.clear();
    this.clearHandheldSpatialCache();
  }

  /**
   * Handheld Android Tablet spatial detection combining BOTH:
   * 1. ARCore `plane-detection` (unlabeled horizontal furniture tops -> obstacles + hoppable couches/tables
   *    + high roosts; vertical planes -> wall obstacles + Pterodactyl wall-clings; floor planes ignored as obstacles!)
   * 2. ARCore `depth-sensing` (`cpu-optimized` `getDepthInMeters` 9×5 grid sampled ~4–5 Hz into multi-hit
   *    `DepthObstacleMap` -> catches curved chairs, table legs, backpacks, and non-flat furniture!)
   *
   * Intentionally preserves `this.tier = 'ar_playpen'` so off-screen floor tapping still expands the play area freely.
   */
  public updateHandheldSpatialData(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    dinoX?: number,
    dinoZ?: number,
    nestX?: number,
    nestZ?: number,
    calibrateFloor = false,
    fastScan = false,
  ): void {
    const xrFrame = frame as XRFrameWithSpatial;
    const nowMs = performance.now();
    const nowSec = nowMs * 0.001;
    let floorY = this.playArea.floorY;

    let spatialChanged = false;

    // 1. Sync ARCore detectedPlanes (no semantic labels required!)
    const planes = xrFrame.detectedPlanes;
    if (planes) {
      if (planes.size > 0) this.handheldPlanesActive = true;
      for (const xrPlane of this.xrPlaneEntries.keys()) {
        if (!planes.has(xrPlane)) {
          this.xrPlaneEntries.delete(xrPlane);
          spatialChanged = true;
        }
      }
      for (const xrPlane of planes) {
        if (xrPlane.polygon.length < 3) continue;
        const pose = frame.getPose(xrPlane.planeSpace, refSpace);
        if (!pose) continue;

        let entry = this.xrPlaneEntries.get(xrPlane);
        if (!entry || entry.lastChangedTime !== xrPlane.lastChangedTime) {
          this.scratchMat.fromArray(pose.transform.matrix);
          const worldPoints: THREE.Vector3[] = [];
          const worldBox = new THREE.Box3();
          for (const pt of xrPlane.polygon) {
            const wp = new THREE.Vector3(pt.x, pt.y, pt.z).applyMatrix4(this.scratchMat);
            worldPoints.push(wp);
            worldBox.expandByPoint(wp);
          }
          entry = {
            lastChangedTime: xrPlane.lastChangedTime,
            label: (xrPlane.semanticLabel ?? 'furniture').toLowerCase().trim(),
            orientation: xrPlane.orientation,
            worldPoints,
            worldBox,
          };
          this.xrPlaneEntries.set(xrPlane, entry);
          spatialChanged = true;
        }
      }
    }

    // During upfront Guided Room Scan (before floor lock), gently calibrate floorY from the
    // lowest large horizontal ARCore plane so furniture heights are accurate in real time!
    if (calibrateFloor && this.xrPlaneEntries.size > 0) {
      let lowestFloorY = Infinity;
      for (const pEntry of this.xrPlaneEntries.values()) {
        if (pEntry.orientation !== 'horizontal' || !isFiniteBox(pEntry.worldBox)) continue;
        const w = pEntry.worldBox.max.x - pEntry.worldBox.min.x;
        const d = pEntry.worldBox.max.z - pEntry.worldBox.min.z;
        const py = (pEntry.worldBox.min.y + pEntry.worldBox.max.y) * 0.5;
        if (w * d >= 0.25 && py >= -1.6 && py <= 0.6 && py < lowestFloorY) {
          lowestFloorY = py;
        }
      }
      if (Number.isFinite(lowestFloorY) && Math.abs(lowestFloorY - floorY) > 0.03) {
        this.depthObstacles.rebaselineHeights(lowestFloorY - floorY);
        floorY = lowestFloorY;
        this.playArea.floorY = floorY;
        this.floorHitPlane.position.y = floorY;
        spatialChanged = true;
      }
    }

    // 2. Sample ALL viewer hit-test 3×3 rays (~12 Hz during active Scan Mode, ~6 Hz during normal play)
    // to capture floors, beds, sofas, tables, counters & walls without triggering Three.js r170 depth crash!
    const sampleIntervalMs = fastScan ? 80 : 160;
    if (
      (this.hitTestSource || this.probeHitTestSources.length > 0) &&
      nowMs - this.lastDepthSampleMs >= sampleIntervalMs
    ) {
      this.lastDepthSampleMs = nowMs;
      const sampleSource = (src: XRHitTestSource): void => {
        try {
          const hitResults = frame.getHitTestResults(src);
          for (let i = 0; i < Math.min(2, hitResults.length); i++) {
            const hitPose = hitResults[i].getPose(refSpace);
            if (!hitPose) continue;
            const p = hitPose.transform.position;
            if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) continue;
            this.handheldDepthActive = true;
            if (Math.abs(p.y - floorY) <= 0.09) {
              if (this.depthObstacles.addFloorSample(p.x, p.z)) {
                spatialChanged = true;
              }
            } else if (
              this.depthObstacles.addSample(p.x, p.y, p.z, floorY, nowSec, dinoX, dinoZ, nestX, nestZ)
            ) {
              spatialChanged = true;
            }
          }
        } catch {
          // Ignore transient hit-test frame errors
        }
      };

      if (this.hitTestSource) sampleSource(this.hitTestSource);
      for (const probe of this.probeHitTestSources) {
        sampleSource(probe);
      }
    }

    if (nowMs - this.lastDepthPruneMs >= 1100) {
      this.lastDepthPruneMs = nowMs;
      if (this.depthObstacles.prune(nowSec)) {
        spatialChanged = true;
      }
    }

    const rebuildIntervalMs = fastScan ? 160 : 240;
    if (!spatialChanged || nowMs - this.lastHandheldRebuildMs < rebuildIntervalMs) return;
    this.lastHandheldRebuildMs = nowMs;
    this.rebuildHandheldSpatialState(floorY, dinoX, dinoZ, nestX, nestZ);
  }

  private rebuildHandheldSpatialState(
    floorY: number,
    dinoX?: number,
    dinoZ?: number,
    nestX?: number,
    nestZ?: number,
  ): void {
    // 3. Rebuild handheld obstacles, hoppable couches/tables, high roosts, wall clings & BlockedGrid!
    const obstacles: RectObstacle[] = [];
    const highRoosts: HighRoostSpot[] = [];
    const wallClings: WallClingSpot[] = [];
    const blockedPointsXZ: number[] = [];
    this.clearHandheldFurnitureRayMeshes();
    let idx = 0;

    for (const pEntry of this.xrPlaneEntries.values()) {
      if (!isFiniteBox(pEntry.worldBox)) continue;

      if (pEntry.orientation === 'horizontal') {
        const planeY = (pEntry.worldBox.min.y + pEntry.worldBox.max.y) * 0.5;
        const height = planeY - floorY;
        const w = pEntry.worldBox.max.x - pEntry.worldBox.min.x;
        const d = pEntry.worldBox.max.z - pEntry.worldBox.min.z;

        // Floor / rug plane: never an obstacle; gently expand playpen to cover scanned floor!
        if (Math.abs(height) <= 0.14) {
          expandPlayAreaToInclude(
            this.playArea,
            (pEntry.worldBox.min.x + pEntry.worldBox.max.x) * 0.5,
            (pEntry.worldBox.min.z + pEntry.worldBox.max.z) * 0.5,
            Math.max(1.2, Math.min(3.0, Math.max(w, d) * 0.5)),
            12,
          );
          continue;
        }

        // High-altitude horizontal roost (counters, dining tables, shelves > 0.72m)
        if (
          height > MIN_HIGH_ROOST_HEIGHT &&
          height <= MAX_HIGH_ROOST_HEIGHT &&
          w >= 0.2 &&
          d >= 0.16 &&
          w < 3.4 &&
          d < 3.4
        ) {
          highRoosts.push({
            id: `arcore_roost_${idx++}`,
            label: 'shelf',
            x: (pEntry.worldBox.min.x + pEntry.worldBox.max.x) * 0.5,
            y: planeY,
            z: (pEntry.worldBox.min.z + pEntry.worldBox.max.z) * 0.5,
            minX: pEntry.worldBox.min.x,
            maxX: pEntry.worldBox.max.x,
            minZ: pEntry.worldBox.min.z,
            maxZ: pEntry.worldBox.max.z,
          });
          continue;
        }

        // Elevated furniture top (sofa, bed, coffee table, chair, ottoman: 0.16m..0.82m)
        if (
          height >= 0.16 &&
          height <= 0.82 &&
          w >= 0.24 &&
          d >= 0.22 &&
          w < 3.8 &&
          d < 3.8 &&
          w * d >= 0.12
        ) {
          const cx = (pEntry.worldBox.min.x + pEntry.worldBox.max.x) * 0.5;
          const cz = (pEntry.worldBox.min.z + pEntry.worldBox.max.z) * 0.5;
          // Skip if it somehow overlaps the nest directly underneath
          if (nestX !== undefined && nestZ !== undefined && Math.hypot(cx - nestX, cz - nestZ) < 0.24) {
            continue;
          }

          expandPlayAreaToInclude(this.playArea, cx, cz, Math.max(1.2, Math.max(w, d) * 0.5 + 0.65), 12);
          obstacles.push({
            id: `arcore_furn_${idx++}`,
            label: height >= 0.54 ? 'table' : 'couch',
            minX: pEntry.worldBox.min.x,
            maxX: pEntry.worldBox.max.x,
            minZ: pEntry.worldBox.min.z,
            maxZ: pEntry.worldBox.max.z,
            height,
          });
          this.samplePolygonIntoBlockedPoints(pEntry.worldPoints, floorY, true, blockedPointsXZ);

          // Lightweight invisible top plane so tapping your real bed/couch/table hops the dino right onto it!
          const rayGeo = new THREE.PlaneGeometry(w, d);
          rayGeo.rotateX(-Math.PI / 2);
          const rayMesh = new THREE.Mesh(rayGeo, this.handheldHitMat);
          rayMesh.position.set(cx, planeY, cz);
          this.handheldFurnitureGroup.add(rayMesh);
          this.handheldFurnitureRayMeshes.push(rayMesh);
        }
      } else {
        // Vertical plane (real wall, sofa front, cabinet side, bed frame)
        const spanX = pEntry.worldBox.max.x - pEntry.worldBox.min.x;
        const spanZ = pEntry.worldBox.max.z - pEntry.worldBox.min.z;
        const horizSpan = Math.hypot(spanX, spanZ);
        if (horizSpan < 0.22) continue;

        if (pEntry.worldBox.min.y <= floorY + 0.58 && pEntry.worldBox.max.y >= floorY + 0.1) {
          const startLen = blockedPointsXZ.length;
          this.samplePolygonIntoBlockedPoints(pEntry.worldPoints, floorY, false, blockedPointsXZ);
          // Filter out any vertical sample right on top of the dino or nest so it never gets pinned
          let writeIdx = startLen;
          for (let i = startLen; i + 1 < blockedPointsXZ.length; i += 2) {
            const px = blockedPointsXZ[i];
            const pz = blockedPointsXZ[i + 1];
            const nearDino =
              dinoX !== undefined && dinoZ !== undefined && Math.hypot(px - dinoX, pz - dinoZ) < 0.34;
            const nearNest =
              nestX !== undefined && nestZ !== undefined && Math.hypot(px - nestX, pz - nestZ) < 0.28;
            if (nearDino || nearNest) {
              continue;
            }
            blockedPointsXZ[writeIdx++] = px;
            blockedPointsXZ[writeIdx++] = pz;
          }
          blockedPointsXZ.length = writeIdx;
        }

        const wallTop = pEntry.worldBox.max.y;
        const wallBot = pEntry.worldBox.min.y;
        if (wallTop >= floorY + 1.15 && wallBot <= floorY + 1.85 && horizSpan >= 0.35) {
          const cx = (pEntry.worldBox.min.x + pEntry.worldBox.max.x) * 0.5;
          const cz = (pEntry.worldBox.min.z + pEntry.worldBox.max.z) * 0.5;
          const nx = this.playArea.centerX - cx;
          const nz = this.playArea.centerZ - cz;
          const nLen = Math.hypot(nx, nz);
          if (nLen > 0.05) {
            wallClings.push({
              id: `arcore_wall_${idx++}`,
              label: 'wall',
              x: cx,
              y: Math.min(wallTop - 0.22, Math.max(floorY + 1.28, (wallBot + wallTop) * 0.55)),
              z: cz,
              nx: nx / nLen,
              nz: nz / nLen,
            });
          }
        }
      }
    }

    // 3b. Merge browser-saved room scan baseline (skips duplicates already covered by live ARCore planes)
    if (this.savedRoomBaseline) {
      const base = this.savedRoomBaseline;
      for (const savedObs of base.scan.obstacles) {
        const b = localCornersToWorldBoundsXZ(savedObs.cornersXZ, base.nestX, base.nestZ, base.nestYaw);
        const cx = (b.minX + b.maxX) * 0.5;
        const cz = (b.minZ + b.maxZ) * 0.5;
        if (nestX !== undefined && nestZ !== undefined && Math.hypot(cx - nestX, cz - nestZ) < 0.24) {
          continue;
        }
        const overlapsLive = obstacles.some(
          (o) => cx >= o.minX - 0.18 && cx <= o.maxX + 0.18 && cz >= o.minZ - 0.18 && cz <= o.maxZ + 0.18,
        );
        if (overlapsLive) continue;

        const w = b.maxX - b.minX;
        const d = b.maxZ - b.minZ;
        if (w < 0.16 || d < 0.16) continue;
        expandPlayAreaToInclude(this.playArea, cx, cz, Math.max(1.2, Math.max(w, d) * 0.5 + 0.65), 12);
        obstacles.push({
          id: `saved_furn_${idx++}`,
          label: savedObs.label,
          minX: b.minX,
          maxX: b.maxX,
          minZ: b.minZ,
          maxZ: b.maxZ,
          height: savedObs.height,
        });

        // Sample all 4 oriented edges into BlockedGrid so rotated furniture stays crisp!
        const poly = b.points.map((p) => new THREE.Vector3(p.x, floorY + savedObs.height, p.z));
        this.samplePolygonIntoBlockedPoints(poly, floorY, true, blockedPointsXZ);

        if (savedObs.height >= 0.16 && savedObs.height <= 0.82) {
          const rayGeo = new THREE.PlaneGeometry(w, d);
          rayGeo.rotateX(-Math.PI / 2);
          const rayMesh = new THREE.Mesh(rayGeo, this.handheldHitMat);
          rayMesh.position.set(cx, floorY + savedObs.height, cz);
          this.handheldFurnitureGroup.add(rayMesh);
          this.handheldFurnitureRayMeshes.push(rayMesh);
        }
      }

      for (const savedRoost of base.scan.highRoosts) {
        const b = localCornersToWorldBoundsXZ(savedRoost.cornersXZ, base.nestX, base.nestZ, base.nestYaw);
        const cx = (b.minX + b.maxX) * 0.5;
        const cz = (b.minZ + b.maxZ) * 0.5;
        const overlapsLive = highRoosts.some(
          (r) => cx >= r.minX - 0.18 && cx <= r.maxX + 0.18 && cz >= r.minZ - 0.18 && cz <= r.maxZ + 0.18,
        );
        if (overlapsLive) continue;
        highRoosts.push({
          id: `saved_roost_${idx++}`,
          label: savedRoost.label,
          x: cx,
          y: floorY + savedRoost.height,
          z: cz,
          minX: b.minX,
          maxX: b.maxX,
          minZ: b.minZ,
          maxZ: b.maxZ,
        });
      }

      for (const savedWc of base.scan.wallClings) {
        const wp = nestLocalToWorldXZ(savedWc.x, savedWc.z, base.nestX, base.nestZ, base.nestYaw);
        const wn = nestLocalDirToWorldXZ(savedWc.nx, savedWc.nz, base.nestYaw);
        wallClings.push({
          id: `saved_wall_${idx++}`,
          label: savedWc.label,
          x: wp.x,
          y: floorY + savedWc.height,
          z: wp.z,
          nx: wn.x,
          nz: wn.z,
        });
      }
    }

    // Merge confirmed hit-scanned height-difference points into BlockedGrid AND cluster
    // large elevated hit-clouds (like soft duvet beds or sofas without ARCore planes) into hoppable surfaces!
    this.depthObstacles.appendConfirmedPoints(blockedPointsXZ);
    const hitClusters = this.depthObstacles.extractSurfaceClusters(4, 0.16, 0.16, 0.82);
    for (const cluster of hitClusters) {
      const cx = (cluster.minX + cluster.maxX) * 0.5;
      const cz = (cluster.minZ + cluster.maxZ) * 0.5;
      // Skip duplicate if an ARCore plane obstacle already covers this footprint
      const overlapsPlane = obstacles.some(
        (o) => cx >= o.minX - 0.15 && cx <= o.maxX + 0.15 && cz >= o.minZ - 0.15 && cz <= o.maxZ + 0.15,
      );
      if (overlapsPlane) continue;

      const w = cluster.maxX - cluster.minX;
      const d = cluster.maxZ - cluster.minZ;
      expandPlayAreaToInclude(this.playArea, cx, cz, Math.max(1.2, Math.max(w, d) * 0.5 + 0.65), 12);
      obstacles.push(cluster);

      const rayGeo = new THREE.PlaneGeometry(w, d);
      rayGeo.rotateX(-Math.PI / 2);
      const rayMesh = new THREE.Mesh(rayGeo, this.handheldHitMat);
      rayMesh.position.set(cx, floorY + (cluster.height ?? 0.45), cz);
      this.handheldFurnitureGroup.add(rayMesh);
      this.handheldFurnitureRayMeshes.push(rayMesh);
    }

    // Also cluster taller hit-scanned surfaces (counters, desks, shelves: 0.75m..1.70m) into High Roosts!
    const hitRoosts = this.depthObstacles.extractSurfaceClusters(3, 0.16, 0.75, 1.7);
    for (const cluster of hitRoosts) {
      const cx = (cluster.minX + cluster.maxX) * 0.5;
      const cz = (cluster.minZ + cluster.maxZ) * 0.5;
      const overlapsRoost = highRoosts.some(
        (r) => cx >= r.minX - 0.18 && cx <= r.maxX + 0.18 && cz >= r.minZ - 0.18 && cz <= r.maxZ + 0.18,
      );
      if (overlapsRoost) continue;
      highRoosts.push({
        id: `scan_roost_${idx++}`,
        label: 'shelf',
        x: cx,
        y: floorY + (cluster.height ?? 1.0),
        z: cz,
        minX: cluster.minX,
        maxX: cluster.maxX,
        minZ: cluster.minZ,
        maxZ: cluster.maxZ,
      });
    }

    this.playArea.obstacles = obstacles;
    this.playArea.highRoosts = highRoosts;
    if (wallClings.length > 0) {
      this.playArea.wallClings = wallClings;
    } else {
      this.updatePlaypenFallbackWallClings();
    }
    this.playArea.blockedGrid = buildBlockedGridFromPoints(this.playArea, blockedPointsXZ, 0.14, 0.18);
    rebuildHopSurfaces(this.playArea);
    this.rebuildTabletopOcclusionSlabs();

    if (this.debugWireframe) {
      this.rebuildDebugOverlay();
    }
  }

  public getHandheldScanStats(): {
    obstacleCount: number;
    hopSurfaceCount: number;
    roostCount: number;
    floorTileCount: number;
    hasData: boolean;
  } {
    const hopSurfaceCount = this.playArea.hopSurfaces.length;
    const roostCount = this.playArea.highRoosts.length;
    const floorTileCount = this.depthObstacles.getFloorTileCount();
    const depthCells = this.depthObstacles.getConfirmedCount();
    const obstacleCount = this.playArea.obstacles.length + depthCells;
    return {
      obstacleCount,
      hopSurfaceCount,
      roostCount,
      floorTileCount,
      hasData:
        obstacleCount > 0 ||
        hopSurfaceCount > 0 ||
        floorTileCount > 0 ||
        this.handheldPlanesActive ||
        this.handheldDepthActive,
    };
  }

  /** Unified room scan summary across Meta Quest 3 native Space Setup AND multi-ray hit-test scanning. */
  public getSpatialScanSummary(): {
    mode: string;
    obstacleCount: number;
    hopSurfaceCount: number;
    roostCount: number;
    floorTileCount: number;
    hasData: boolean;
    isQuestNative: boolean;
  } {
    if (this.hasQuestNativeSpatialData() && this.tier === 'ar_room_scan') {
      const hopSurfaceCount = this.playArea.hopSurfaces.length;
      const roostCount = this.playArea.highRoosts.length;
      const obstacleCount =
        this.playArea.obstacles.length + (this.playArea.blockedGrid ? this.xrMeshEntries.size : 0);
      return {
        mode: 'Quest Room Mesh',
        obstacleCount,
        hopSurfaceCount,
        roostCount,
        floorTileCount: 0,
        hasData: true,
        isQuestNative: true,
      };
    }
    const stats = this.getHandheldScanStats();
    const mode =
      this.handheldDepthActive && this.handheldPlanesActive
        ? 'Planes + Hit-Scan'
        : this.handheldPlanesActive
          ? 'ARCore Planes'
          : this.handheldDepthActive
            ? 'Hit-Scan'
            : 'Scanning… look around furniture';
    return {
      mode,
      ...stats,
      isQuestNative: false,
    };
  }

  public getHandheldSpatialSummary(): string {
    const s = this.getSpatialScanSummary();
    return `${s.mode} • ${s.obstacleCount} obstacles • ${s.hopSurfaceCount} hop surfaces`;
  }

  /**
   * Samples every triangle of a Quest 3 room/furniture mesh that intersects the dino's
   * collision height band `[floorY + 0.07, floorY + 0.58]` into flat `[x, z, ...]` points.
   * Skips flat horizontal floor ripples (`|ny| > 0.88` near `floorY`) and sub-samples long edges
   * every 9cm so sparse wall/couch triangles never leave pass-through gaps!
   */
  private sampleMeshIntoBlockedPoints(
    geo: THREE.BufferGeometry,
    worldMatrix: THREE.Matrix4,
    floorY: number,
    outPointsXZ: number[],
  ): void {
    const posAttr = geo.getAttribute('position');
    if (!posAttr) return;
    const indexAttr = geo.getIndex();
    const bandMinY = floorY + 0.07;
    const bandMaxY = floorY + 0.58;

    const sampleEdge = (a: THREE.Vector3, b: THREE.Vector3): void => {
      const minY = Math.min(a.y, b.y);
      const maxY = Math.max(a.y, b.y);
      if (maxY < bandMinY || minY > bandMaxY) return;
      const dist = a.distanceTo(b);
      const steps = Math.max(1, Math.min(24, Math.ceil(dist / 0.09)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const sy = a.y + (b.y - a.y) * t;
        if (sy >= bandMinY && sy <= bandMaxY) {
          outPointsXZ.push(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
        }
      }
    };

    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      this.scratchV0.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMatrix);
      this.scratchV1.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMatrix);
      this.scratchV2.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMatrix);

      const minY = Math.min(this.scratchV0.y, this.scratchV1.y, this.scratchV2.y);
      const maxY = Math.max(this.scratchV0.y, this.scratchV1.y, this.scratchV2.y);
      if (maxY < bandMinY || minY > bandMaxY) continue;

      // Ignore flat floor/rug ripples sitting near floorY
      const avgY = (this.scratchV0.y + this.scratchV1.y + this.scratchV2.y) / 3;
      this.scratchEdgeA.subVectors(this.scratchV1, this.scratchV0);
      this.scratchEdgeB.subVectors(this.scratchV2, this.scratchV0);
      this.scratchNormal.crossVectors(this.scratchEdgeA, this.scratchEdgeB);
      const nLen = this.scratchNormal.length();
      if (nLen > 1e-6 && Math.abs(this.scratchNormal.y) / nLen > 0.88 && avgY < floorY + 0.11) {
        continue;
      }

      sampleEdge(this.scratchV0, this.scratchV1);
      sampleEdge(this.scratchV1, this.scratchV2);
      sampleEdge(this.scratchV2, this.scratchV0);

      if (avgY >= bandMinY && avgY <= bandMaxY) {
        outPointsXZ.push(
          (this.scratchV0.x + this.scratchV1.x + this.scratchV2.x) / 3,
          (this.scratchV0.z + this.scratchV1.z + this.scratchV2.z) / 3,
        );
      }
    }
  }

  private samplePolygonIntoBlockedPoints(
    points: THREE.Vector3[],
    floorY: number,
    isHorizontal: boolean,
    outPointsXZ: number[],
  ): void {
    const n = points.length;
    if (n < 2) return;
    if (isHorizontal) {
      // Fill BOTH perimeter AND solid interior so wide beds, sofas, and tables never have hollow centers!
      sampleFilledPolygonXZ(points, outPointsXZ, 0.12);
      return;
    }
    const bandMinY = floorY + 0.07;
    const bandMaxY = floorY + 0.58;

    for (let i = 0; i < n; i++) {
      const a = points[i];
      const b = points[(i + 1) % n];
      const dist = a.distanceTo(b);
      const steps = Math.max(1, Math.min(24, Math.ceil(dist / 0.09)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const sy = a.y + (b.y - a.y) * t;
        if (sy >= bandMinY && sy <= bandMaxY) {
          outPointsXZ.push(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
        }
      }
    }
  }

  /**
   * Samples flat upward-facing horizontal triangles (`normal.y > 0.85`) from Quest 3's
   * unified `'global mesh'` into a temporary `DepthObstacleMap` so couches, beds, coffee tables,
   * and shelves are automatically discovered as HopSurfaces & HighRoosts even when the user
   * never manually drew semantic furniture boxes in Quest Space Setup!
   */
  private sampleFlatSurfacesFromGlobalMesh(
    geo: THREE.BufferGeometry,
    worldMatrix: THREE.Matrix4,
    floorY: number,
    outSurfaceMap: DepthObstacleMap,
  ): void {
    const posAttr = geo.getAttribute('position');
    if (!posAttr) return;
    const indexAttr = geo.getIndex();
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
    const minYBand = floorY + 0.16;
    const maxYBand = floorY + 2.2;

    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      this.scratchV0.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMatrix);
      this.scratchV1.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMatrix);
      this.scratchV2.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMatrix);

      const avgY = (this.scratchV0.y + this.scratchV1.y + this.scratchV2.y) / 3;
      if (avgY < minYBand || avgY > maxYBand) continue;

      this.scratchEdgeA.subVectors(this.scratchV1, this.scratchV0);
      this.scratchEdgeB.subVectors(this.scratchV2, this.scratchV0);
      this.scratchNormal.crossVectors(this.scratchEdgeA, this.scratchEdgeB);
      const nLen = this.scratchNormal.length();
      if (nLen < 1e-4) continue;
      // Upward-facing horizontal cushion / tabletop / shelf surface
      if (this.scratchNormal.y / nLen < 0.85) continue;

      const cx = (this.scratchV0.x + this.scratchV1.x + this.scratchV2.x) / 3;
      const cz = (this.scratchV0.z + this.scratchV1.z + this.scratchV2.z) / 3;
      outSurfaceMap.addSample(cx, avgY, cz, floorY, 1.0);
    }
  }

  /**
   * Consumes Quest 3 WebXR `plane-detection` and `mesh-detection` every frame.
   * Builds invisible depth-mask occlusion meshes (renderOrder = -1), extracts live floor bounds,
   * discrete furniture obstacles & HopSurfaces, AND slices Quest 3's `global mesh` + walls + planes
   * into a crisp 12cm 2D `BlockedGrid` so the dino never walks through real furniture or walls!
   */
  public updateArSpatialData(frame: XRFrame, refSpace: XRReferenceSpace): void {
    const xrFrame = frame as XRFrameWithSpatial;
    const meshes = xrFrame.detectedMeshes;
    const planes = xrFrame.detectedPlanes;
    if ((!meshes || meshes.size === 0) && (!planes || planes.size === 0)) return;

    let spatialChanged = false;

    // 1. Sync detected XR meshes (occlusion + world boxes)
    if (meshes) {
      for (const [xrMesh, entry] of this.xrMeshEntries.entries()) {
        if (!meshes.has(xrMesh)) {
          this.occlusionGroup.remove(entry.occlusionMesh);
          this.occlusionGroup.remove(entry.wireframeMesh);
          entry.occlusionMesh.geometry.dispose();
          this.xrMeshEntries.delete(xrMesh);
          spatialChanged = true;
        }
      }

      for (const xrMesh of meshes) {
        const pose = frame.getPose(xrMesh.meshSpace, refSpace);
        if (!pose) continue;

        const label = (xrMesh.semanticLabel ?? 'other').toLowerCase().trim();
        let entry = this.xrMeshEntries.get(xrMesh);

        if (!entry || entry.lastChangedTime !== xrMesh.lastChangedTime) {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(xrMesh.vertices), 3));
          geo.setIndex(new THREE.BufferAttribute(new Uint32Array(xrMesh.indices), 1));
          geo.computeBoundingBox();

          if (!entry) {
            const occ = new THREE.Mesh(geo, this.occlusionMaterial);
            occ.renderOrder = -1; // CRITICAL: write room depth BEFORE dino & toys!
            occ.matrixAutoUpdate = false;
            occ.visible = !NON_OCCLUSION_LABELS.has(label);

            const wire = new THREE.Mesh(geo, this.wireframeMaterial);
            wire.matrixAutoUpdate = false;
            wire.visible = this.debugWireframe;

            this.occlusionGroup.add(occ);
            this.occlusionGroup.add(wire);

            entry = {
              occlusionMesh: occ,
              wireframeMesh: wire,
              lastChangedTime: xrMesh.lastChangedTime,
              label,
              worldBox: new THREE.Box3(),
            };
            this.xrMeshEntries.set(xrMesh, entry);
          } else {
            entry.occlusionMesh.geometry.dispose();
            entry.occlusionMesh.geometry = geo;
            entry.wireframeMesh.geometry = geo;
            entry.lastChangedTime = xrMesh.lastChangedTime;
            entry.label = label;
            entry.occlusionMesh.visible = !NON_OCCLUSION_LABELS.has(label);
          }
          spatialChanged = true;
        }

        this.scratchMat.fromArray(pose.transform.matrix);
        entry.occlusionMesh.matrix.copy(this.scratchMat);
        entry.wireframeMesh.matrix.copy(this.scratchMat);
        entry.occlusionMesh.matrixWorldNeedsUpdate = true;
        entry.wireframeMesh.matrixWorldNeedsUpdate = true;

        if (entry.occlusionMesh.geometry.boundingBox) {
          entry.worldBox.copy(entry.occlusionMesh.geometry.boundingBox).applyMatrix4(this.scratchMat);
        }
      }
    }

    // 2. Sync detected XR planes independently (never gated on mesh changes!)
    if (planes) {
      for (const xrPlane of this.xrPlaneEntries.keys()) {
        if (!planes.has(xrPlane)) {
          this.xrPlaneEntries.delete(xrPlane);
          spatialChanged = true;
        }
      }

      for (const xrPlane of planes) {
        if (xrPlane.polygon.length < 3) continue;
        const pose = frame.getPose(xrPlane.planeSpace, refSpace);
        if (!pose) continue;

        const label = (xrPlane.semanticLabel ?? 'other').toLowerCase().trim();
        let entry = this.xrPlaneEntries.get(xrPlane);
        if (!entry || entry.lastChangedTime !== xrPlane.lastChangedTime) {
          this.scratchMat.fromArray(pose.transform.matrix);
          const worldPoints: THREE.Vector3[] = [];
          const worldBox = new THREE.Box3();
          for (const pt of xrPlane.polygon) {
            const wp = new THREE.Vector3(pt.x, pt.y, pt.z).applyMatrix4(this.scratchMat);
            worldPoints.push(wp);
            worldBox.expandByPoint(wp);
          }
          entry = {
            lastChangedTime: xrPlane.lastChangedTime,
            label,
            orientation: xrPlane.orientation,
            worldPoints,
            worldBox,
          };
          this.xrPlaneEntries.set(xrPlane, entry);
          spatialChanged = true;
        }
      }
    }

    if (!spatialChanged) return;

    // 3. PASS 1: Finalize real floorY & room bounds from ALL floor planes & floor meshes FIRST
    let floorUpdated = false;
    for (const pEntry of this.xrPlaneEntries.values()) {
      if (pEntry.orientation !== 'horizontal' || pEntry.label !== 'floor') continue;
      if (!isFiniteBox(pEntry.worldBox)) continue;
      const cx = (pEntry.worldBox.min.x + pEntry.worldBox.max.x) * 0.5;
      const cz = (pEntry.worldBox.min.z + pEntry.worldBox.max.z) * 0.5;
      const hw = Math.max(1.2, Math.min(4.5, (pEntry.worldBox.max.x - pEntry.worldBox.min.x) * 0.5));
      const hd = Math.max(1.2, Math.min(4.5, (pEntry.worldBox.max.z - pEntry.worldBox.min.z) * 0.5));
      this.playArea.centerX = cx;
      this.playArea.centerZ = cz;
      this.playArea.halfWidth = hw;
      this.playArea.halfDepth = hd;
      this.playArea.floorY = pEntry.worldBox.min.y;
      this.floorHitPlane.position.y = this.playArea.floorY;
      this.tier = 'ar_room_scan';
      floorUpdated = true;
    }

    for (const mEntry of this.xrMeshEntries.values()) {
      if (mEntry.label !== 'floor') continue;
      if (!isFiniteBox(mEntry.worldBox)) continue;
      const cx = (mEntry.worldBox.min.x + mEntry.worldBox.max.x) * 0.5;
      const cz = (mEntry.worldBox.min.z + mEntry.worldBox.max.z) * 0.5;
      const hw = Math.max(1.2, Math.min(4.5, (mEntry.worldBox.max.x - mEntry.worldBox.min.x) * 0.5));
      const hd = Math.max(1.2, Math.min(4.5, (mEntry.worldBox.max.z - mEntry.worldBox.min.z) * 0.5));
      this.playArea.centerX = cx;
      this.playArea.centerZ = cz;
      this.playArea.halfWidth = hw;
      this.playArea.halfDepth = hd;
      this.playArea.floorY = mEntry.worldBox.max.y;
      this.floorHitPlane.position.y = this.playArea.floorY;
      this.tier = 'ar_room_scan';
      floorUpdated = true;
    }

    // If Quest only provided a `global mesh` without a dedicated `floor` label, expand playArea to cover it!
    if (!floorUpdated) {
      for (const mEntry of this.xrMeshEntries.values()) {
        if (mEntry.label !== 'global mesh' && mEntry.label !== 'mesh') continue;
        if (!isFiniteBox(mEntry.worldBox)) continue;
        const cx = (mEntry.worldBox.min.x + mEntry.worldBox.max.x) * 0.5;
        const cz = (mEntry.worldBox.min.z + mEntry.worldBox.max.z) * 0.5;
        const hw = Math.max(1.4, Math.min(4.5, (mEntry.worldBox.max.x - mEntry.worldBox.min.x) * 0.5));
        const hd = Math.max(1.4, Math.min(4.5, (mEntry.worldBox.max.z - mEntry.worldBox.min.z) * 0.5));
        this.playArea.centerX = cx;
        this.playArea.centerZ = cz;
        this.playArea.halfWidth = hw;
        this.playArea.halfDepth = hd;
        this.tier = 'ar_room_scan';
      }
    }

    // 4. PASS 2: Extract furniture obstacles, HopSurfaces, HighRoosts, WallClings & BlockedGrid!
    const floorY = this.playArea.floorY;
    const obstacles: RectObstacle[] = [];
    const highRoosts: HighRoostSpot[] = [];
    const wallClings: WallClingSpot[] = [];
    const blockedPointsXZ: number[] = [];
    let globalMeshSurfaceMap: DepthObstacleMap | null = null;
    let idx = 0;

    for (const mEntry of this.xrMeshEntries.values()) {
      if (NON_OBSTACLE_LABELS.has(mEntry.label)) continue;
      if (!isFiniteBox(mEntry.worldBox)) continue;

      if (mEntry.label === 'global mesh' || mEntry.label === 'mesh') {
        if (!globalMeshSurfaceMap) {
          globalMeshSurfaceMap = new DepthObstacleMap({
            cellSize: 0.18,
            minHitsToConfirm: 1,
            ttlSec: 9999,
            minBandHeight: 0.16,
            maxBandHeight: 2.2,
            maxCells: 900,
          });
        }
        this.sampleFlatSurfacesFromGlobalMesh(
          mEntry.occlusionMesh.geometry,
          mEntry.occlusionMesh.matrix,
          floorY,
          globalMeshSurfaceMap,
        );
      }

      const boxMinY = mEntry.worldBox.min.y;
      const boxMaxY = mEntry.worldBox.max.y;
      const height = boxMaxY - floorY;

      // High-altitude roost perches (shelves, cabinets, tall tables, chair backs above T-Rex hop height!)
      if (
        !SLICE_ONLY_LABELS.has(mEntry.label) &&
        height > MIN_HIGH_ROOST_HEIGHT &&
        height <= MAX_HIGH_ROOST_HEIGHT
      ) {
        const w = mEntry.worldBox.max.x - mEntry.worldBox.min.x;
        const d = mEntry.worldBox.max.z - mEntry.worldBox.min.z;
        if (w >= 0.16 && d >= 0.14 && w < 3.4 && d < 3.4) {
          highRoosts.push({
            id: `xr_roost_${mEntry.label}_${idx++}`,
            label: mEntry.label,
            x: (mEntry.worldBox.min.x + mEntry.worldBox.max.x) * 0.5,
            y: boxMaxY,
            z: (mEntry.worldBox.min.z + mEntry.worldBox.max.z) * 0.5,
            minX: mEntry.worldBox.min.x,
            maxX: mEntry.worldBox.max.x,
            minZ: mEntry.worldBox.min.z,
            maxZ: mEntry.worldBox.max.z,
          });
        }
      }

      // Ignore ceiling/high wall-mounted objects well above the walking dino's head for floor obstacles
      if (boxMinY > floorY + 0.58 || height < 0.08) continue;

      // Slice actual triangles in dino height band into the crisp 2D BlockedGrid (catches global mesh,
      // angled couches, chair legs, boxes, walls, and unlabeled furniture!)
      this.sampleMeshIntoBlockedPoints(
        mEntry.occlusionMesh.geometry,
        mEntry.occlusionMesh.matrix,
        floorY,
        blockedPointsXZ,
      );

      // Discrete non-wall furniture meshes also become structured RectObstacles (and HopSurfaces!)
      if (!SLICE_ONLY_LABELS.has(mEntry.label)) {
        const w = mEntry.worldBox.max.x - mEntry.worldBox.min.x;
        const d = mEntry.worldBox.max.z - mEntry.worldBox.min.z;
        if (w < 3.6 && d < 3.6 && w * d < 6.5 && height >= 0.12) {
          obstacles.push({
            id: `xr_${mEntry.label}_${idx++}`,
            label: mEntry.label,
            minX: mEntry.worldBox.min.x,
            maxX: mEntry.worldBox.max.x,
            minZ: mEntry.worldBox.min.z,
            maxZ: mEntry.worldBox.max.z,
            height,
          });
        }
      }
    }

    // Also incorporate non-floor Quest planes (horizontal tabletops/couches/high shelves + vertical walls/windows!)
    for (const pEntry of this.xrPlaneEntries.values()) {
      if (NON_OBSTACLE_LABELS.has(pEntry.label)) continue;
      if (!isFiniteBox(pEntry.worldBox)) continue;

      if (pEntry.orientation === 'horizontal') {
        const planeY = (pEntry.worldBox.min.y + pEntry.worldBox.max.y) * 0.5;
        const height = planeY - floorY;
        const w = pEntry.worldBox.max.x - pEntry.worldBox.min.x;
        const d = pEntry.worldBox.max.z - pEntry.worldBox.min.z;

        // High-altitude horizontal planes (wall shelves, tall desks, counters, chair backs > 0.72m!)
        if (
          height > MIN_HIGH_ROOST_HEIGHT &&
          height <= MAX_HIGH_ROOST_HEIGHT &&
          w >= 0.18 &&
          d >= 0.14 &&
          w < 3.4 &&
          d < 3.4
        ) {
          highRoosts.push({
            id: `xr_plane_roost_${pEntry.label}_${idx++}`,
            label: pEntry.label || 'high shelf',
            x: (pEntry.worldBox.min.x + pEntry.worldBox.max.x) * 0.5,
            y: planeY,
            z: (pEntry.worldBox.min.z + pEntry.worldBox.max.z) * 0.5,
            minX: pEntry.worldBox.min.x,
            maxX: pEntry.worldBox.max.x,
            minZ: pEntry.worldBox.min.z,
            maxZ: pEntry.worldBox.max.z,
          });
        }

        if (height < 0.1 || height > 0.78) continue;
        this.samplePolygonIntoBlockedPoints(pEntry.worldPoints, floorY, true, blockedPointsXZ);

        if (w < 3.4 && d < 3.4 && w * d >= 0.08) {
          obstacles.push({
            id: `xr_plane_${pEntry.label}_${idx++}`,
            label: pEntry.label,
            minX: pEntry.worldBox.min.x,
            maxX: pEntry.worldBox.max.x,
            minZ: pEntry.worldBox.min.z,
            maxZ: pEntry.worldBox.max.z,
            height,
          });
        }
      } else {
        // Vertical plane (wall, window frame, door frame, cabinet side)
        if (pEntry.worldBox.min.y <= floorY + 0.56 && pEntry.worldBox.max.y >= floorY + 0.08) {
          this.samplePolygonIntoBlockedPoints(pEntry.worldPoints, floorY, false, blockedPointsXZ);
        }

        // Extract Wing-Claw Wall Cling anchors on vertical walls & window frames in comfortable viewing band!
        const wallTop = pEntry.worldBox.max.y;
        const wallBot = pEntry.worldBox.min.y;
        if (
          wallTop >= floorY + 1.15 &&
          wallBot <= floorY + 1.85 &&
          (WALL_CLING_LABELS.has(pEntry.label) || pEntry.worldPoints.length >= 3)
        ) {
          const cx = (pEntry.worldBox.min.x + pEntry.worldBox.max.x) * 0.5;
          const cz = (pEntry.worldBox.min.z + pEntry.worldBox.max.z) * 0.5;
          const spanX = pEntry.worldBox.max.x - pEntry.worldBox.min.x;
          const spanZ = pEntry.worldBox.max.z - pEntry.worldBox.min.z;
          // Compute horizontal inward normal pointing toward room center
          let nx = this.playArea.centerX - cx;
          let nz = this.playArea.centerZ - cz;
          if (pEntry.worldPoints.length >= 3) {
            this.scratchEdgeA.subVectors(pEntry.worldPoints[1], pEntry.worldPoints[0]);
            this.scratchEdgeB.subVectors(pEntry.worldPoints[2], pEntry.worldPoints[0]);
            this.scratchNormal.crossVectors(this.scratchEdgeA, this.scratchEdgeB);
            const hLen = Math.hypot(this.scratchNormal.x, this.scratchNormal.z);
            if (hLen > 0.2) {
              const candNx = this.scratchNormal.x / hLen;
              const candNz = this.scratchNormal.z / hLen;
              const dotCenter = candNx * nx + candNz * nz;
              nx = dotCenter >= 0 ? candNx : -candNx;
              nz = dotCenter >= 0 ? candNz : -candNz;
            }
          }
          const nLen = Math.hypot(nx, nz);
          const distFromRoomCenter = Math.hypot(cx - this.playArea.centerX, cz - this.playArea.centerZ);
          if (nLen > 0.05 && Math.max(spanX, spanZ) >= 0.32 && distFromRoomCenter <= 3.6) {
            const clingY = Math.min(wallTop - 0.22, Math.max(floorY + 1.28, (wallBot + wallTop) * 0.55));
            wallClings.push({
              id: `xr_wall_${pEntry.label}_${idx++}`,
              label: pEntry.label || 'wall',
              x: cx,
              y: clingY,
              z: cz,
              nx: nx / nLen,
              nz: nz / nLen,
            });
          }
        }
      }
    }

    // Extract hoppable couches/tables & high roosts directly from Quest 3's unified 'global mesh'
    // (skipping footprints already covered by explicit labeled furniture meshes/planes!)
    if (globalMeshSurfaceMap) {
      const gmFurniture = globalMeshSurfaceMap.extractSurfaceClusters(4, 0.14, 0.16, 0.82);
      for (const cluster of gmFurniture) {
        const cx = (cluster.minX + cluster.maxX) * 0.5;
        const cz = (cluster.minZ + cluster.maxZ) * 0.5;
        const overlapsExisting = obstacles.some(
          (o) => cx >= o.minX - 0.18 && cx <= o.maxX + 0.18 && cz >= o.minZ - 0.18 && cz <= o.maxZ + 0.18,
        );
        if (overlapsExisting) continue;
        obstacles.push({
          ...cluster,
          id: `xr_gm_furn_${idx++}`,
        });
      }

      const gmRoosts = globalMeshSurfaceMap.extractSurfaceClusters(3, 0.16, MIN_HIGH_ROOST_HEIGHT, 2.2);
      for (const cluster of gmRoosts) {
        const cx = (cluster.minX + cluster.maxX) * 0.5;
        const cz = (cluster.minZ + cluster.maxZ) * 0.5;
        const overlapsRoost = highRoosts.some(
          (r) => cx >= r.minX - 0.18 && cx <= r.maxX + 0.18 && cz >= r.minZ - 0.18 && cz <= r.maxZ + 0.18,
        );
        if (overlapsRoost) continue;
        highRoosts.push({
          id: `xr_gm_roost_${idx++}`,
          label: 'shelf',
          x: cx,
          y: floorY + (cluster.height ?? 1.1),
          z: cz,
          minX: cluster.minX,
          maxX: cluster.maxX,
          minZ: cluster.minZ,
          maxZ: cluster.maxZ,
        });
      }
    }

    this.playArea.obstacles = obstacles;
    this.playArea.highRoosts = highRoosts;
    // Keep perimeter fallback wall-clings if Quest scan only yielded global mesh without vertical planes
    if (wallClings.length > 0) {
      this.playArea.wallClings = wallClings;
    } else if (this.playArea.wallClings.length === 0) {
      const a = this.playArea;
      this.playArea.wallClings = [
        {
          id: 'room_wall_back',
          label: 'wall',
          x: a.centerX,
          y: floorY + 1.45,
          z: a.centerZ - a.halfDepth + 0.08,
          nx: 0,
          nz: 1,
        },
        {
          id: 'room_wall_left',
          label: 'wall',
          x: a.centerX - a.halfWidth + 0.08,
          y: floorY + 1.45,
          z: a.centerZ,
          nx: 1,
          nz: 0,
        },
        {
          id: 'room_wall_right',
          label: 'wall',
          x: a.centerX + a.halfWidth - 0.08,
          y: floorY + 1.45,
          z: a.centerZ,
          nx: -1,
          nz: 0,
        },
      ];
    }
    this.playArea.blockedGrid = buildBlockedGridFromPoints(this.playArea, blockedPointsXZ, 0.12, 0.2);
    rebuildHopSurfaces(this.playArea);
    this.rebuildTabletopOcclusionSlabs();

    if (this.tier !== 'ar_room_scan' && (obstacles.length > 0 || this.playArea.blockedGrid !== null)) {
      this.tier = 'ar_room_scan';
    }
    if (this.debugWireframe) {
      this.rebuildDebugOverlay();
    }
  }

  private rebuildDebugOverlay(): void {
    while (this.debugOverlayGroup.children.length > 0) {
      const child = this.debugOverlayGroup.children.pop()!;
      if (child instanceof THREE.Mesh || child instanceof THREE.LineLoop) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }

    const a = this.playArea;
    const yFloor = a.floorY + 0.015;

    // 1. Playable floor perimeter (bright green)
    const minX = a.centerX - a.halfWidth + a.margin;
    const maxX = a.centerX + a.halfWidth - a.margin;
    const minZ = a.centerZ - a.halfDepth + a.margin;
    const maxZ = a.centerZ + a.halfDepth - a.margin;
    const floorPts = [
      new THREE.Vector3(minX, yFloor, minZ),
      new THREE.Vector3(maxX, yFloor, minZ),
      new THREE.Vector3(maxX, yFloor, maxZ),
      new THREE.Vector3(minX, yFloor, maxZ),
    ];
    const floorLoop = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(floorPts),
      new THREE.LineBasicMaterial({ color: 0x34d399 }),
    );
    this.debugOverlayGroup.add(floorLoop);

    // 1b. Scanned walkable floor tiles (translucent emerald grid painted live as you pan!)
    const scannedFloorTiles = this.depthObstacles.exportFloorCells();
    if (scannedFloorTiles.length > 0) {
      const fGeo = new THREE.PlaneGeometry(0.24, 0.24);
      fGeo.rotateX(-Math.PI / 2);
      const fMat = new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      });
      const fInst = new THREE.InstancedMesh(fGeo, fMat, scannedFloorTiles.length);
      for (let i = 0; i < scannedFloorTiles.length; i++) {
        this.scratchMat.makeTranslation(scannedFloorTiles[i].x, yFloor + 0.002, scannedFloorTiles[i].z);
        fInst.setMatrixAt(i, this.scratchMat);
      }
      fInst.instanceMatrix.needsUpdate = true;
      this.debugOverlayGroup.add(fInst);
    }

    // 1c. Live 3D hit-scanned obstacle height pillars (glowing teal/amber columns at real obstacle height!)
    const depthCells = this.depthObstacles.exportConfirmedCells();
    if (depthCells.length > 0) {
      const pillarGeo = new THREE.BoxGeometry(0.13, 1.0, 0.13);
      const pillarMat = new THREE.MeshBasicMaterial({
        color: 0x38d3b4,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      const pInst = new THREE.InstancedMesh(pillarGeo, pillarMat, depthCells.length);
      const qIdentity = new THREE.Quaternion();
      for (let i = 0; i < depthCells.length; i++) {
        const c = depthCells[i];
        const h = Math.max(0.12, Math.min(1.65, c.height));
        this.scratchV0.set(c.x, a.floorY + h * 0.5, c.z);
        this.scratchV1.set(1, h, 1);
        this.scratchMat.compose(this.scratchV0, qIdentity, this.scratchV1);
        pInst.setMatrixAt(i, this.scratchMat);
      }
      pInst.instanceMatrix.needsUpdate = true;
      this.debugOverlayGroup.add(pInst);
    }

    // 2. Obstacle wireframe boxes (warm orange)
    for (const obs of a.obstacles) {
      const w = obs.maxX - obs.minX;
      const d = obs.maxZ - obs.minZ;
      const h = obs.height ?? 0.5;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshBasicMaterial({ color: 0xf97316, wireframe: true, transparent: true, opacity: 0.6 }),
      );
      box.position.set((obs.minX + obs.maxX) * 0.5, a.floorY + h * 0.5, (obs.minZ + obs.maxZ) * 0.5);
      this.debugOverlayGroup.add(box);
    }

    // 2b. Quest 3 BlockedGrid floor occupancy tiles (single InstancedMesh draw call!)
    if (a.blockedGrid) {
      const g = a.blockedGrid;
      let count = 0;
      for (let i = 0; i < g.cells.length; i++) {
        if (g.cells[i]) count++;
      }
      if (count > 0) {
        const tileGeo = new THREE.PlaneGeometry(g.cellSize * 0.88, g.cellSize * 0.88);
        tileGeo.rotateX(-Math.PI / 2);
        const tileMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
        });
        const inst = new THREE.InstancedMesh(tileGeo, tileMat, count);
        let idx = 0;
        for (let r = 0; r < g.rows; r++) {
          for (let c = 0; c < g.cols; c++) {
            if (!g.cells[r * g.cols + c]) continue;
            this.scratchMat.makeTranslation(
              g.originX + (c + 0.5) * g.cellSize,
              yFloor + 0.004,
              g.originZ + (r + 0.5) * g.cellSize,
            );
            inst.setMatrixAt(idx++, this.scratchMat);
          }
        }
        inst.instanceMatrix.needsUpdate = true;
        this.debugOverlayGroup.add(inst);
      }
    }

    // 3. Elevated HopSurfaces (bright cyan top rectangle + launch point rings on floor!)
    for (const surf of a.hopSurfaces) {
      const sy = surf.surfaceY + 0.012;
      const surfPts = [
        new THREE.Vector3(surf.minX + 0.1, sy, surf.minZ + 0.1),
        new THREE.Vector3(surf.maxX - 0.1, sy, surf.minZ + 0.1),
        new THREE.Vector3(surf.maxX - 0.1, sy, surf.maxZ - 0.1),
        new THREE.Vector3(surf.minX + 0.1, sy, surf.maxZ - 0.1),
      ];
      const loop = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(surfPts),
        new THREE.LineBasicMaterial({ color: 0x22d3ee }),
      );
      this.debugOverlayGroup.add(loop);

      for (const lp of surf.launchPoints) {
        const dot = new THREE.Mesh(
          new THREE.RingGeometry(0.05, 0.08, 16),
          new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide }),
        );
        dot.rotation.x = -Math.PI / 2;
        dot.position.set(lp.x, yFloor + 0.004, lp.z);
        this.debugOverlayGroup.add(dot);
      }
    }

    // 4. High-Altitude Roost Perches (warm gold rectangles > 0.72m!)
    for (const roost of a.highRoosts) {
      const ry = roost.y + 0.012;
      const rPts = [
        new THREE.Vector3(roost.minX + 0.04, ry, roost.minZ + 0.04),
        new THREE.Vector3(roost.maxX - 0.04, ry, roost.minZ + 0.04),
        new THREE.Vector3(roost.maxX - 0.04, ry, roost.maxZ - 0.04),
        new THREE.Vector3(roost.minX + 0.04, ry, roost.maxZ - 0.04),
      ];
      const loop = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(rPts),
        new THREE.LineBasicMaterial({ color: 0xfbbf24 }),
      );
      this.debugOverlayGroup.add(loop);
    }

    // 5. Vertical Wing-Claw Wall Cling anchors (magenta vertical rings!)
    for (const wc of a.wallClings) {
      const marker = new THREE.Mesh(
        new THREE.RingGeometry(0.06, 0.095, 18),
        new THREE.MeshBasicMaterial({ color: 0xe879f9, side: THREE.DoubleSide }),
      );
      marker.position.set(wc.x + wc.nx * 0.02, wc.y, wc.z + wc.nz * 0.02);
      marker.rotation.y = Math.atan2(wc.nx, wc.nz);
      this.debugOverlayGroup.add(marker);
    }

    // 6. Under-Table Hideout Spots (soft violet floor footprint + sneaky peek dots!)
    if (a.hideouts) {
      for (const h of a.hideouts) {
        const hy = yFloor + 0.008;
        const hPts = [
          new THREE.Vector3(h.minX + 0.06, hy, h.minZ + 0.06),
          new THREE.Vector3(h.maxX - 0.06, hy, h.minZ + 0.06),
          new THREE.Vector3(h.maxX - 0.06, hy, h.maxZ - 0.06),
          new THREE.Vector3(h.minX + 0.06, hy, h.maxZ - 0.06),
        ];
        const loop = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(hPts),
          new THREE.LineBasicMaterial({ color: 0xa78bfa }),
        );
        this.debugOverlayGroup.add(loop);

        for (const ep of h.entryPoints) {
          const dot = new THREE.Mesh(
            new THREE.CircleGeometry(0.045, 14),
            new THREE.MeshBasicMaterial({ color: 0xa78bfa, side: THREE.DoubleSide }),
          );
          dot.rotation.x = -Math.PI / 2;
          dot.position.set(ep.peekX, yFloor + 0.009, ep.peekZ);
          this.debugOverlayGroup.add(dot);
        }
      }
    }
  }

  public updateArHitTest(frame: XRFrame, refSpace: XRReferenceSpace, showReticle: boolean): boolean {
    if (!this.hitTestSource || !showReticle) {
      this.reticle.visible = false;
      this.lastReticleValid = false;
      return false;
    }

    const results = frame.getHitTestResults(this.hitTestSource);
    if (results.length > 0) {
      const pose = results[0].getPose(refSpace);
      if (pose) {
        this.reticle.visible = true;
        this.reticle.matrix.fromArray(pose.transform.matrix);
        this.lastReticleValid = true;
        return true;
      }
    }

    this.reticle.visible = false;
    this.lastReticleValid = false;
    return false;
  }

  /**
   * Positions the floor placement reticle manually (used by iOS/iPadOS Camera AR mode
   * where `reticle.matrixAutoUpdate` is false).
   */
  public setManualReticlePosition(x: number, y: number, z: number, visible: boolean): void {
    this.reticle.visible = visible;
    this.lastReticleValid = visible;
    if (visible) {
      this.reticle.matrix.makeTranslation(x, y, z);
    }
  }

  public getReticlePosition(out: THREE.Vector3): boolean {
    if (!this.lastReticleValid) return false;
    out.setFromMatrixPosition(this.reticle.matrix);
    return true;
  }
}
