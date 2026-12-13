import * as THREE from 'three';
import {
  buildPlayAreaFromPhotoRoom,
  type PhotoRoomBuildResult,
  type PhotoRoomCalibration,
} from '../core/photoRoomScanner.ts';
import {
  createDefaultPlaypen,
  expandPlayAreaToInclude,
  rebuildHopSurfaces,
  setPlayAreaNestZone,
  type RoomPlayArea,
} from '../core/roomGraph.ts';
import { DepthObstacleMap } from '../core/depthObstacles.ts';
import { SpatialMapper } from '../core/spatial/spatialMapper.ts';
import type { ExclusionCircleXZ } from '../core/spatial/strataGrid.ts';
import {
  createIdentityMat4,
  matrix4ToPose,
  type SpatialHitSample,
  type SpatialMeshSample,
  type SpatialPlaneSample,
  type SpatialSensorFrame,
} from '../core/spatial/sensorFrame.ts';
import { getOBBCornersXZ, isPointInOBB } from '../core/spatial/obb.ts';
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
import {
  AndroidCpuDepthSampler,
  pauseDepthSensingSafely,
  resumeDepthSensingSafely,
} from './androidDepthSampler.ts';
import { SpatialTraceRecorder } from './traceRecorder.ts';
import {
  computeNestAnchorOffset,
  isFiniteNestPose,
  resolveNestAnchorPose,
  type NestPose3,
} from '../core/nestAnchor.ts';

export type RoomTier = 'ar_room_scan' | 'ar_playpen' | 'photo_playroom' | 'desktop_mock_room';

interface XRAnchorLike {
  anchorSpace: XRSpace;
  delete(): void;
}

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
  createAnchor?: (pose: XRRigidTransform, space: XRSpace) => Promise<XRAnchorLike>;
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

// Strict allowlist for Quest 3 depth-mask occlusion: ONLY confirmed solid furniture writes depth!
// Excludes 'global mesh', 'other', 'floor', 'wall', 'ceiling', and open-underneath tables/desks
// (tables use inset tabletop-only slabs in `tabletopOcclusionGroup`) so stray/floor scan triangles
// can NEVER slice a dino in half on the floor!
export const SOLID_OCCLUSION_LABELS: ReadonlySet<string> = new Set([
  'couch',
  'sofa',
  'bed',
  'storage',
  'cabinet',
  'ottoman',
  'bench',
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
const HOPPABLE_LABELS = new Set(['couch', 'sofa', 'table', 'bed', 'desk', 'chair', 'ottoman', 'bench']);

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
  public readonly shadowCatcherGroup = new THREE.Group();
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
  private readonly surfaceShadowGroup = new THREE.Group();
  private readonly tabletopOcclusionInst: THREE.InstancedMesh;
  private readonly surfaceShadowInst: THREE.InstancedMesh;
  private readonly instDummy = new THREE.Object3D();
  private readonly maxInstancedSlabs = 32;
  private readonly coveredCentersScratch: Array<{ x: number; z: number }> = [];
  private readonly floorShadowCatcher: THREE.Mesh;
  private readonly shadowCatcherMaterial: THREE.ShadowMaterial;
  private readonly handheldHitMat = new THREE.MeshBasicMaterial({ visible: false });
  private readonly xrMeshEntries = new Map<XRDetectedMesh, OcclusionMeshEntry>();
  private readonly xrPlaneEntries = new Map<XRDetectedPlane, PlaneEntry>();
  private readonly xrPlaneIds = new Map<XRDetectedPlane, number>();
  private readonly xrMeshIds = new Map<XRDetectedMesh, number>();
  private nextSpatialEntityId = 1;
  /** Unified pure-TS 12-strata 2.5D Bayesian occupancy grid + DDA ray carving + Rotating Calipers OBB mapper. */
  public readonly spatialMapper = new SpatialMapper({
    worldSizeM: 10.0,
    resM: 0.06,
    petRadiusM: 0.18,
    depthStrideX: 3,
    depthStrideY: 3,
  });
  private readonly androidDepthSampler = new AndroidCpuDepthSampler();
  public readonly traceRecorder = new SpatialTraceRecorder();
  private readonly depthObstacles = new DepthObstacleMap({
    cellSize: 0.16,
    minHitsToConfirm: 2,
    ttlSec: 45.0,
    minBandHeight: 0.1,
    maxBandHeight: 1.7,
  });
  private readonly identityMat4 = createIdentityMat4();
  private readonly viewerMatScratch = new Float32Array(16);
  private readonly viewerProjScratch = new Float32Array(16);
  private savedPreviewSource: SavedRoomScan | null = null;
  private lastDepthSampleMs = 0;
  private lastDepthPruneMs = 0;
  private lastHandheldRebuildMs = 0;
  private lastQuestHitSampleMs = 0;
  private lastQuestBakeMs = 0;
  private handheldDepthActive = false;
  private handheldCpuDepthStreaming = false;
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
  private readonly probeHitTestSources: Array<{ source: XRHitTestSource; entityType: 'plane' | 'point' }> =
    [];
  private hitTestRequested = false;
  private lastReticleValid = false;
  private readonly lastGoodReticlePos = new THREE.Vector3();
  private lastGoodReticleMs = -Infinity;
  private nestAnchorX = 0;
  private nestAnchorZ = 0;
  private nestZoneBondLevel = 1;
  private nestZoneEnabled = true;
  private nestAnchor: XRAnchorLike | null = null;
  private nestAnchorGeneration = 0;
  private pendingNestAnchorPos: NestPose3 | null = null;
  private nestAnchorCreating = false;
  private nestAnchorNeedsOffset = false;
  private readonly nestAnchorRequestedPos: NestPose3 = { x: 0, y: 0, z: 0 };
  private readonly nestAnchorOffset: NestPose3 = { x: 0, y: 0, z: 0 };
  private readonly scratchAnchorRawPos: NestPose3 = { x: 0, y: 0, z: 0 };
  private debugWireframe = false;

  // Scratch math (zero per-frame GC)
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchV0 = new THREE.Vector3();
  private readonly scratchV1 = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.mockRoomGroup.name = 'desktop_mock_room';
    this.occlusionGroup.name = 'ar_occlusion_meshes';
    this.shadowCatcherGroup.name = 'ar_shadow_catchers';
    this.shadowCatcherGroup.visible = false;
    this.debugOverlayGroup.name = 'room_debug_overlay';
    this.debugOverlayGroup.visible = false;

    this.playArea = createDefaultPlaypen(0, 0, 0, 1.8);

    // Per docs/LEARNINGS.md: invisible depth-only occlusion material rendered BEFORE dino & toys!
    this.occlusionMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
    });
    // Transparent directional shadow catcher rendered at renderOrder=0 (clipped cleanly by renderOrder=-1 furniture occlusion!)
    this.shadowCatcherMaterial = new THREE.ShadowMaterial({
      color: 0x181c24,
      opacity: 0.34,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const shadowFloorGeo = new THREE.PlaneGeometry(12, 12);
    shadowFloorGeo.rotateX(-Math.PI / 2);
    this.floorShadowCatcher = new THREE.Mesh(shadowFloorGeo, this.shadowCatcherMaterial);
    this.floorShadowCatcher.name = 'ar_floor_shadow_catcher';
    this.floorShadowCatcher.receiveShadow = true;
    this.floorShadowCatcher.castShadow = false;
    this.floorShadowCatcher.renderOrder = 0;
    this.floorShadowCatcher.position.set(0, 0.001, 0);
    this.surfaceShadowGroup.name = 'ar_surface_shadow_catchers';
    const unitShadowPlaneGeo = new THREE.PlaneGeometry(1, 1);
    unitShadowPlaneGeo.rotateX(-Math.PI / 2);
    this.surfaceShadowInst = new THREE.InstancedMesh(
      unitShadowPlaneGeo,
      this.shadowCatcherMaterial,
      this.maxInstancedSlabs,
    );
    this.surfaceShadowInst.name = 'ar_surface_shadow_catchers_instanced';
    this.surfaceShadowInst.receiveShadow = true;
    this.surfaceShadowInst.castShadow = false;
    this.surfaceShadowInst.renderOrder = 0;
    this.surfaceShadowInst.frustumCulled = false;
    this.surfaceShadowInst.count = 0;
    this.surfaceShadowInst.visible = false;
    this.surfaceShadowGroup.add(this.surfaceShadowInst);
    this.shadowCatcherGroup.add(this.floorShadowCatcher);
    this.shadowCatcherGroup.add(this.surfaceShadowGroup);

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
    this.tabletopOcclusionInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      this.occlusionMaterial,
      this.maxInstancedSlabs,
    );
    this.tabletopOcclusionInst.name = 'ar_tabletop_occlusion_slabs_instanced';
    this.tabletopOcclusionInst.renderOrder = -1; // CRITICAL: write tabletop depth BEFORE dino renders underneath!
    this.tabletopOcclusionInst.frustumCulled = false;
    this.tabletopOcclusionInst.count = 0;
    this.tabletopOcclusionInst.visible = false;
    this.tabletopOcclusionGroup.add(this.tabletopOcclusionInst);
    this.tabletopOcclusionGroup.visible = false;
    this.savedPreviewGroup.name = 'saved_room_alignment_preview';
    this.savedPreviewGroup.visible = false;
    scene.add(this.mockRoomGroup);
    scene.add(this.occlusionGroup);
    scene.add(this.tabletopOcclusionGroup);
    scene.add(this.shadowCatcherGroup);
    scene.add(this.handheldFurnitureGroup);
    scene.add(this.debugOverlayGroup);
    scene.add(this.savedPreviewGroup);
  }

  private buildDesktopMockRoom(): void {
    const floorMat = new THREE.MeshStandardMaterial({ color: 0xd8be9e, roughness: 0.84, metalness: 0.0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.mockRoomGroup.add(floor);

    const rugMat = new THREE.MeshStandardMaterial({ color: 0xf0eadc, roughness: 0.95 });
    const rug = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.38, 0.002, 48), rugMat);
    rug.position.set(0, 0.001, 0.05);
    rug.receiveShadow = true;
    this.mockRoomGroup.add(rug);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xebe6dd, roughness: 0.92 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.4, 0.08), wallMat);
    backWall.position.set(0, 1.2, -2.2);
    backWall.name = 'wall_cling_back';
    backWall.receiveShadow = true;
    this.mockRoomGroup.add(backWall);
    this.desktopWallMeshes.push(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.4), wallMat);
    leftWall.position.set(-2.2, 1.2, 0);
    leftWall.name = 'wall_cling_left';
    leftWall.receiveShadow = true;
    this.mockRoomGroup.add(leftWall);
    this.desktopWallMeshes.push(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.4), wallMat);
    rightWall.position.set(2.2, 1.2, 0);
    rightWall.name = 'wall_cling_right';
    rightWall.receiveShadow = true;
    this.mockRoomGroup.add(rightWall);
    this.desktopWallMeshes.push(rightWall);

    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.7 });
    const backTrim = new THREE.Mesh(new THREE.BoxGeometry(4.36, 0.1, 0.02), trimMat);
    backTrim.position.set(0, 0.05, -2.15);
    backTrim.receiveShadow = true;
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
    wallShelf.castShadow = true;
    wallShelf.receiveShadow = true;
    this.mockRoomGroup.add(wallShelf);
    this.desktopRoostMeshes.push(wallShelf);

    const bracketMat = new THREE.MeshStandardMaterial({ color: 0x45494d, roughness: 0.5, metalness: 0.4 });
    for (const bx of [-0.46, 0.46]) {
      const br = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.2), bracketMat);
      br.position.set(bx, 1.39, -2.06);
      br.castShadow = true;
      this.mockRoomGroup.add(br);
    }

    // Cozy terracotta sofa against back wall (cushion top at y = 0.43m — jumpable HopSurface!)
    const sofaGroup = new THREE.Group();
    const sofaMat = new THREE.MeshStandardMaterial({ color: 0xb97a63, roughness: 0.88 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xc98972, roughness: 0.9 });

    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.8), sofaMat);
    sofaBase.position.set(0, 0.16, -1.65);
    sofaBase.castShadow = true;
    sofaBase.receiveShadow = true;
    sofaGroup.add(sofaBase);

    const sofaSeat = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.16, 0.74), cushionMat);
    sofaSeat.position.set(0, 0.35, -1.62);
    sofaSeat.name = 'hop_surface_mock_sofa';
    sofaSeat.castShadow = true;
    sofaSeat.receiveShadow = true;
    sofaGroup.add(sofaSeat);
    this.desktopHopMeshes.push(sofaSeat);

    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 0.2), sofaMat);
    sofaBack.position.set(0, 0.56, -1.96);
    sofaBack.name = 'high_roost_mock_sofa_back';
    sofaBack.castShadow = true;
    sofaBack.receiveShadow = true;
    sofaGroup.add(sofaBack);
    this.desktopRoostMeshes.push(sofaBack);

    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.8), sofaMat);
    armL.position.set(-0.92, 0.36, -1.65);
    armL.castShadow = true;
    armL.receiveShadow = true;
    sofaGroup.add(armL);

    const armR = armL.clone();
    armR.position.x = 0.92;
    armR.castShadow = true;
    armR.receiveShadow = true;
    sofaGroup.add(armR);

    this.mockRoomGroup.add(sofaGroup);

    // Warm wooden side/coffee table (top at y = 0.48m — BOTH jumpable HopSurface AND open under-table HideoutSpot!)
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b6e49, roughness: 0.72 });
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.66), woodMat);
    tableTop.position.set(1.44, 0.46, -0.45);
    tableTop.name = 'hop_surface_mock_table';
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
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
      leg.castShadow = true;
      this.mockRoomGroup.add(leg);
    }

    this.configureDesktopPlayArea();
  }

  /**
   * Hides fallback primitive visuals once the Cycles-baked `living_room.glb` finishes loading,
   * while keeping desktop hop/roost/wall collider meshes raycastable at zero draw-call cost!
   */
  public setMockRoomFallbackVisualsVisible(visible: boolean): void {
    this.mockRoomGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const isRaycastProxy =
        this.desktopHopMeshes.includes(obj) ||
        this.desktopRoostMeshes.includes(obj) ||
        this.desktopWallMeshes.includes(obj);
      if (isRaycastProxy) {
        obj.visible = true;
        obj.castShadow = visible;
        obj.receiveShadow = visible;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          m.visible = visible;
        }
      } else {
        obj.visible = visible;
      }
    });
  }

  public setShadowCatcherEnabled(enabled: boolean): void {
    this.shadowCatcherGroup.visible = enabled;
  }

  public setShadowCatcherStyle(tintHex: number, opacity: number): void {
    this.shadowCatcherMaterial.color.setHex(tintHex);
    this.shadowCatcherMaterial.opacity = Math.max(0.08, Math.min(0.6, opacity));
  }

  public syncShadowCatcherCenter(x: number, floorY: number, z: number): void {
    this.floorShadowCatcher.position.set(
      Number.isFinite(x) ? x : 0,
      (Number.isFinite(floorY) ? floorY : this.playArea.floorY) + 0.001,
      Number.isFinite(z) ? z : 0,
    );
  }

  public configureDesktopPlayArea(): void {
    this.clearNestAnchor();
    this.tier = 'desktop_mock_room';
    this.mockRoomGroup.visible = true;
    this.occlusionGroup.visible = false;
    this.tabletopOcclusionGroup.visible = false;
    this.shadowCatcherGroup.visible = false;
    this.reticle.visible = false;
    this.playArea = createDefaultPlaypen(0, 0, 0, 1.95);
    setPlayAreaNestZone(this.playArea, 0, 0, this.nestZoneBondLevel, this.nestZoneEnabled);
    this.playArea.obstacles = [
      { id: 'mock_sofa', label: 'couch', minX: -0.92, maxX: 0.92, minZ: -1.96, maxZ: -1.24, height: 0.43 },
      { id: 'mock_table', label: 'table', minX: 1.06, maxX: 1.82, minZ: -0.78, maxZ: -0.12, height: 0.48 },
      {
        id: 'mock_window_bench',
        label: 'couch',
        minX: -2.15,
        maxX: -1.73,
        minZ: -0.91,
        maxZ: 0.21,
        height: 0.42,
      },
      {
        id: 'mock_record_cabinet',
        label: 'cabinet',
        minX: -1.78,
        maxX: -1.16,
        minZ: -2.07,
        maxZ: -1.69,
        height: 0.9,
      },
      {
        id: 'mock_curiosity_shelf',
        label: 'shelf',
        minX: 1.2,
        maxX: 1.88,
        minZ: -2.13,
        maxZ: -1.78,
        height: 1.15,
      },
      {
        id: 'mock_plant_stand',
        label: 'plant',
        minX: 1.72,
        maxX: 2.12,
        minZ: -1.35,
        maxZ: -0.95,
        height: 0.95,
      },
      { id: 'mock_floor_pouf', label: 'pouf', minX: -1.98, maxX: -1.54, minZ: 0.6, maxZ: 1.04, height: 0.21 },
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
        z: 0.62,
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
    this.shadowCatcherGroup.visible = true;
    this.syncShadowCatcherCenter(nestCenterX, floorY, nestCenterZ);
    this.nestAnchorX = nestCenterX;
    this.nestAnchorZ = nestCenterZ;
    this.clearHandheldSpatialCache();
    // Anchor the 12-strata grid directly to the locked AR floor height so floor samples never turn into phantom obstacles!
    this.spatialMapper.grid.floorAnchorY = floorY;
    this.spatialMapper.grid.floorAnchorLocked = true;
    this.playArea = createDefaultPlaypen(nestCenterX, nestCenterZ, floorY, 2.2);
    setPlayAreaNestZone(
      this.playArea,
      nestCenterX,
      nestCenterZ,
      this.nestZoneBondLevel,
      this.nestZoneEnabled,
    );
    // Graceful Tier 2 fallback vertical clings around playpen perimeter until Quest 3 room scan loads real walls!
    this.updatePlaypenFallbackWallClings();
    rebuildHopSurfaces(this.playArea);
    this.rebuildTabletopOcclusionSlabs();
    this.floorHitPlane.position.set(nestCenterX, floorY, nestCenterZ);
    this.rebuildDebugOverlay();
  }

  /**
   * Configures Photo Playroom mode from a scanned/calibrated room photo:
   * hides the mock 3D room, builds clickable invisible furniture/wall raycast volumes,
   * enables tabletop & furniture depth-mask occlusion (`renderOrder = -1`) so dinos
   * genuinely disappear behind couches & beneath tables in the real room photo,
   * and returns the computed `RoomPlayArea` & `nestPos`.
   */
  public configurePhotoPlayroom(calibration: PhotoRoomCalibration): PhotoRoomBuildResult {
    this.clearNestAnchor();
    const built = buildPlayAreaFromPhotoRoom(calibration);
    this.tier = 'photo_playroom';
    this.mockRoomGroup.visible = false;
    this.occlusionGroup.visible = false;
    this.tabletopOcclusionGroup.visible = true;
    this.shadowCatcherGroup.visible = true;
    this.syncShadowCatcherCenter(built.nestPos.x, built.playArea.floorY, built.nestPos.z);
    this.reticle.visible = false;
    this.clearHandheldSpatialCache();
    this.clearSavedRoomPreview();

    this.playArea = built.playArea;
    this.nestAnchorX = built.nestPos.x;
    this.nestAnchorZ = built.nestPos.z;
    setPlayAreaNestZone(
      this.playArea,
      built.nestPos.x,
      built.nestPos.z,
      this.nestZoneBondLevel,
      this.nestZoneEnabled,
    );
    this.floorHitPlane.position.set(0, this.playArea.floorY, this.playArea.centerZ);

    // Build invisible raycast meshes for scanned couches, tables, high shelves, and back/side walls
    // so tapping directly on furniture in the photo commands couch-hops, high roosts, and wall clings!
    for (const surf of this.playArea.hopSurfaces) {
      const w = Math.max(0.24, surf.maxX - surf.minX);
      const d = Math.max(0.24, surf.maxZ - surf.minZ);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), this.handheldHitMat);
      mesh.position.set((surf.minX + surf.maxX) * 0.5, surf.surfaceY - 0.02, (surf.minZ + surf.maxZ) * 0.5);
      mesh.name = `photo_hop_${surf.id}`;
      this.handheldFurnitureGroup.add(mesh);
      this.handheldFurnitureRayMeshes.push(mesh);
    }

    for (const roost of this.playArea.highRoosts) {
      const w = Math.max(0.26, roost.maxX - roost.minX);
      const d = Math.max(0.22, roost.maxZ - roost.minZ);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), this.handheldHitMat);
      mesh.position.set(roost.x, roost.y - 0.02, roost.z);
      mesh.name = `photo_roost_${roost.id}`;
      this.handheldFurnitureGroup.add(mesh);
      this.handheldFurnitureRayMeshes.push(mesh);
    }

    for (const wc of this.playArea.wallClings) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.06), this.handheldHitMat);
      mesh.position.set(wc.x, wc.y, wc.z);
      mesh.rotation.y = Math.atan2(wc.nx, wc.nz);
      mesh.name = `photo_wall_${wc.id}`;
      this.handheldFurnitureGroup.add(mesh);
      this.handheldFurnitureRayMeshes.push(mesh);
    }

    this.rebuildTabletopOcclusionSlabs();
    this.rebuildDebugOverlay();
    return built;
  }

  /**
   * Updates the protected Nest/Egg anchor (without wiping native Quest 3 Space Setup meshes)
   * and clears any occluder or grid cells overlapping the nest so the egg is never hidden.
   */
  public setNestAnchorXZ(nestCenterX: number, nestCenterZ: number): void {
    this.nestAnchorX = nestCenterX;
    this.nestAnchorZ = nestCenterZ;
    setPlayAreaNestZone(
      this.playArea,
      nestCenterX,
      nestCenterZ,
      this.nestZoneBondLevel,
      this.nestZoneEnabled,
    );
    this.spatialMapper.grid.clearNear(nestCenterX, nestCenterZ, 0.36);
    this.depthObstacles.removeNear(nestCenterX, nestCenterZ, 0.36);
    this.rebuildTabletopOcclusionSlabs();
  }

  /**
   * Lightweight coordinate-only sync used when a WebXR `XRAnchor` compensates for minor
   * ARCore/Quest SLAM drift so occlusion meshes are not rebuilt unnecessarily every frame.
   */
  public updateNestAnchorCoordsOnly(nestCenterX: number, nestCenterZ: number): void {
    if (!Number.isFinite(nestCenterX) || !Number.isFinite(nestCenterZ)) return;
    this.nestAnchorX = nestCenterX;
    this.nestAnchorZ = nestCenterZ;
    setPlayAreaNestZone(
      this.playArea,
      nestCenterX,
      nestCenterZ,
      this.nestZoneBondLevel,
      this.nestZoneEnabled,
    );
  }

  /**
   * Syncs the circular Cozy Floor Nest sanctuary obstacle in `playArea` (zero-GC in-place update)
   * so roaming dinos smoothly curve around the nest twigs, ferns, pond & vine arch at every Bond Level.
   */
  public syncNestZone(x: number, z: number, bondLevel: number, enabled = true): void {
    this.nestZoneBondLevel = bondLevel;
    this.nestZoneEnabled = enabled;
    setPlayAreaNestZone(this.playArea, x, z, bondLevel, enabled);
  }

  /** Releases any active WebXR `XRAnchor` and cancels pending anchor creation. */
  public clearNestAnchor(): void {
    this.nestAnchorGeneration += 1;
    this.pendingNestAnchorPos = null;
    this.nestAnchorCreating = false;
    this.nestAnchorNeedsOffset = false;
    this.nestAnchorOffset.x = 0;
    this.nestAnchorOffset.y = 0;
    this.nestAnchorOffset.z = 0;
    if (this.nestAnchor) {
      try {
        this.nestAnchor.delete();
      } catch {
        // Ignore already-deleted or session-ended anchor errors
      }
      this.nestAnchor = null;
    }
  }

  /**
   * Schedules a WebXR `XRAnchor` to be created on the very next live `XRFrame` at `(x, y, z)`.
   * Pinning the nest to a real-world WebXR anchor keeps it static on the physical floor even
   * when ARCore or Quest SLAM refines tracking or relocalizes during play!
   */
  public scheduleNestAnchor(x: number, y: number, z: number): void {
    this.clearNestAnchor();
    const target: NestPose3 = { x, y, z };
    if (!isFiniteNestPose(target)) return;
    this.pendingNestAnchorPos = target;
    this.nestAnchorRequestedPos.x = x;
    this.nestAnchorRequestedPos.y = y;
    this.nestAnchorRequestedPos.z = z;
  }

  public hasActiveNestAnchor(): boolean {
    return this.nestAnchor !== null;
  }

  public hasQuestNativeFloorPlane(): boolean {
    for (const pEntry of this.xrPlaneEntries.values()) {
      if (pEntry.orientation === 'horizontal' && pEntry.label === 'floor' && isFiniteBox(pEntry.worldBox)) {
        return true;
      }
    }
    for (const mEntry of this.xrMeshEntries.values()) {
      if (mEntry.label === 'floor' && isFiniteBox(mEntry.worldBox)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Creates any pending WebXR `XRAnchor` inside the live `XRFrame` (preferring an adjacent
   * floor `XRHitTestResult.createAnchor()` on ARCore, with `frame.createAnchor()` fallback)
   * and reads the tracked anchor pose so the nest stays physically static on the real floor.
   * Returns `true` when `outPos` received a validated SLAM-compensated update.
   */
  public updateNestAnchor(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    currentPos: NestPose3,
    outPos: THREE.Vector3,
  ): boolean {
    if (this.pendingNestAnchorPos && !this.nestAnchorCreating) {
      const req = this.pendingNestAnchorPos;
      this.pendingNestAnchorPos = null;
      const gen = this.nestAnchorGeneration;

      let anchorPromise: Promise<XRAnchorLike> | null = null;

      // 1. Prefer attaching directly to a live floor hit-test result in this exact frame if within 8 cm
      if (this.hitTestSource) {
        try {
          const hitResults = frame.getHitTestResults(this.hitTestSource);
          for (let i = 0; i < hitResults.length; i++) {
            const hr = hitResults[i];
            if (typeof hr.createAnchor !== 'function') break;
            const pose = hr.getPose(refSpace);
            if (!pose) continue;
            const m = pose.transform.matrix;
            const normalY = m[5];
            if (Number.isFinite(normalY) && normalY < 0.72) continue;
            const dist = Math.hypot(m[12] - req.x, m[13] - req.y, m[14] - req.z);
            if (dist <= 0.08) {
              anchorPromise = hr.createAnchor();
              break;
            }
          }
        } catch {
          // Fall back to free-space frame.createAnchor below
        }
      }

      // 2. Fallback: exact free-space XRAnchor at the requested world position
      const xrFrame = frame as XRFrameWithSpatial;
      if (
        !anchorPromise &&
        typeof xrFrame.createAnchor === 'function' &&
        typeof XRRigidTransform === 'function'
      ) {
        try {
          const rigid = new XRRigidTransform({ x: req.x, y: req.y, z: req.z, w: 1 });
          anchorPromise = xrFrame.createAnchor(rigid, refSpace);
        } catch {
          anchorPromise = null;
        }
      }

      if (anchorPromise) {
        this.nestAnchorCreating = true;
        anchorPromise
          .then((anchor) => {
            if (gen !== this.nestAnchorGeneration) {
              try {
                anchor.delete();
              } catch {
                // ignore
              }
              return;
            }
            this.nestAnchor = anchor;
            this.nestAnchorCreating = false;
            this.nestAnchorNeedsOffset = true;
          })
          .catch(() => {
            if (gen === this.nestAnchorGeneration) {
              this.nestAnchorCreating = false;
            }
          });
      }
    }

    if (!this.nestAnchor) return false;

    let pose: XRPose | undefined;
    try {
      pose = frame.getPose(this.nestAnchor.anchorSpace, refSpace);
    } catch {
      return false;
    }
    if (!pose) return false;

    const p = pose.transform.position;
    this.scratchAnchorRawPos.x = p.x;
    this.scratchAnchorRawPos.y = p.y;
    this.scratchAnchorRawPos.z = p.z;

    if (this.nestAnchorNeedsOffset) {
      const off = computeNestAnchorOffset(this.nestAnchorRequestedPos, this.scratchAnchorRawPos);
      this.nestAnchorOffset.x = off.x;
      this.nestAnchorOffset.y = off.y;
      this.nestAnchorOffset.z = off.z;
      this.nestAnchorNeedsOffset = false;
      return false;
    }

    const resolved = resolveNestAnchorPose(currentPos, this.scratchAnchorRawPos, this.nestAnchorOffset);
    if (!resolved.accepted || !resolved.changed) return false;

    outPos.set(resolved.x, resolved.y, resolved.z);
    return true;
  }

  /**
   * Builds invisible tabletop-only depth-mask slabs (`renderOrder = -1`) for every detected
   * `HideoutSpot` in AR mode so dinos genuinely disappear beneath real tables when viewed from
   * above while remaining visible lurking/peeking out from underneath the table edge!
   */
  private rebuildTabletopOcclusionSlabs(dinoX?: number, dinoZ?: number): void {
    if (this.tier === 'desktop_mock_room') {
      this.tabletopOcclusionInst.count = 0;
      this.tabletopOcclusionInst.visible = false;
      this.surfaceShadowInst.count = 0;
      this.surfaceShadowInst.visible = false;
      return;
    }
    // 1. Tightly-fitted oriented tabletop slabs for verified HideoutSpots (strictly >= 27cm above floor so
    //    open-floor dinos are NEVER sliced in half, aligned right below tabletop surface so dinos on top
    //    never have their feet clipped while dinos underneath stay 100% occluded out to the rim!)
    let slabCount = 0;
    const coveredCenters = this.coveredCentersScratch;
    coveredCenters.length = 0;
    const dummy = this.instDummy;
    const pushSlab = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      yaw: number,
    ): void => {
      if (slabCount >= this.maxInstancedSlabs) return;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      this.tabletopOcclusionInst.setMatrixAt(slabCount++, dummy.matrix);
    };

    if (this.playArea.hideouts) {
      for (const h of this.playArea.hideouts) {
        if (h.ceilingY < this.playArea.floorY + 0.27) continue;
        if (h.obb && isPointInOBB(h.obb, this.nestAnchorX, this.nestAnchorZ, 0.28)) continue;
        const rawW = h.obb ? h.obb.hx * 2 : h.maxX - h.minX;
        const rawD = h.obb ? h.obb.hz * 2 : h.maxZ - h.minZ;
        const w = Math.max(0.2, rawW - 0.02);
        const d = Math.max(0.2, rawD - 0.02);
        const slabThickness = 0.05;
        pushSlab(
          h.hideX,
          h.ceilingY - 0.012 + slabThickness * 0.5,
          h.hideZ,
          w,
          slabThickness,
          d,
          h.obb ? -h.obb.yaw : 0,
        );
        coveredCenters.push({ x: h.hideX, z: h.hideZ });
      }
    }
    // 1b. Also cover any openUnderneath table obstacle not already matched by a HideoutSpot
    //     so dinos casually walking underneath open tables stay occluded from above!
    for (const obs of this.playArea.obstacles) {
      if (!obs.openUnderneath) continue;
      const rawH = obs.height ?? 0;
      if (rawH < 0.34) continue;
      const cx = obs.obb ? obs.obb.cx : (obs.minX + obs.maxX) * 0.5;
      const cz = obs.obb ? obs.obb.cz : (obs.minZ + obs.maxZ) * 0.5;
      if (coveredCenters.some((c) => Math.hypot(c.x - cx, c.z - cz) < 0.25)) continue;
      if (obs.obb && isPointInOBB(obs.obb, this.nestAnchorX, this.nestAnchorZ, 0.28)) continue;
      const rawW = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
      const rawD = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
      const w = Math.max(0.2, rawW - 0.02);
      const d = Math.max(0.2, rawD - 0.02);
      const ceilY = this.playArea.floorY + Math.max(0.28, rawH - 0.045);
      const slabThickness = 0.05;
      pushSlab(cx, ceilY - 0.012 + slabThickness * 0.5, cz, w, slabThickness, d, obs.obb ? -obs.obb.yaw : 0);
    }
    // 2. Inset clean geometric OBB occluders ONLY for substantial solid furniture in handheld AR
    //    (height >= 0.34m & footprint >= 0.36 m² — never noisy low floor ripples, never overlapping a
    //    tabletop hideout slab, and never overlapping the nest or active dino!)
    if (this.tier === 'ar_playpen' || this.tier === 'photo_playroom') {
      for (const obs of this.playArea.obstacles) {
        if (obs.openUnderneath || !obs.obb) continue;
        if (coveredCenters.some((c) => Math.hypot(c.x - obs.obb!.cx, c.z - obs.obb!.cz) < 0.25)) continue;
        const rawH = obs.height ?? 0;
        const areaM2 = obs.obb.hx * 2 * (obs.obb.hz * 2);
        if (rawH < 0.34 || areaM2 < 0.36) continue;
        if (isPointInOBB(obs.obb, this.nestAnchorX, this.nestAnchorZ, 0.4)) continue;
        if (dinoX !== undefined && dinoZ !== undefined && isPointInOBB(obs.obb, dinoX, dinoZ, 0.42)) {
          continue;
        }
        const h = Math.max(0.24, rawH - 0.04);
        const w = Math.max(0.16, obs.obb.hx * 2 - 0.08);
        const d = Math.max(0.16, obs.obb.hz * 2 - 0.08);
        pushSlab(obs.obb.cx, this.playArea.floorY + h * 0.5, obs.obb.cz, w, h, d, -obs.obb.yaw);
      }
    }
    this.tabletopOcclusionInst.count = slabCount;
    this.tabletopOcclusionInst.visible = slabCount > 0;
    if (slabCount > 0) {
      this.tabletopOcclusionInst.instanceMatrix.needsUpdate = true;
    }
    this.rebuildSurfaceShadowCatchers();
  }

  /**
   * Builds transparent `ShadowMaterial` shadow catchers on top of every scanned/photo `HopSurface`
   * (couches, coffee tables) and `HighRoostSpot` (wall shelves) in 1 single InstancedMesh draw call
   * so dinos perched or flying above furniture cast true directional shadows onto real furniture!
   */
  private rebuildSurfaceShadowCatchers(): void {
    if (this.tier === 'desktop_mock_room') {
      this.surfaceShadowInst.count = 0;
      this.surfaceShadowInst.visible = false;
      return;
    }

    let catcherCount = 0;
    const dummy = this.instDummy;
    const pushCatcher = (x: number, y: number, z: number, w: number, d: number, yaw: number): void => {
      if (catcherCount >= this.maxInstancedSlabs) return;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(w, 1, d);
      dummy.updateMatrix();
      this.surfaceShadowInst.setMatrixAt(catcherCount++, dummy.matrix);
    };

    for (const surf of this.playArea.hopSurfaces) {
      const w = Math.max(0.2, surf.obb ? surf.obb.hx * 2 : surf.maxX - surf.minX);
      const d = Math.max(0.2, surf.obb ? surf.obb.hz * 2 : surf.maxZ - surf.minZ);
      const cx = surf.obb ? surf.obb.cx : (surf.minX + surf.maxX) * 0.5;
      const cz = surf.obb ? surf.obb.cz : (surf.minZ + surf.maxZ) * 0.5;
      pushCatcher(cx, surf.surfaceY + 0.002, cz, w, d, surf.obb ? -surf.obb.yaw : 0);
    }

    for (const roost of this.playArea.highRoosts) {
      const w = Math.max(0.24, roost.maxX - roost.minX);
      const d = Math.max(0.18, roost.maxZ - roost.minZ);
      pushCatcher(roost.x, roost.y + 0.002, roost.z, w, d, 0);
    }

    this.surfaceShadowInst.count = catcherCount;
    this.surfaceShadowInst.visible = catcherCount > 0;
    if (catcherCount > 0) {
      this.surfaceShadowInst.instanceMatrix.needsUpdate = true;
    }
  }

  /** Feature-detected Chrome 139+ pause/resume depth-sensing helpers for battery savings after scan converges. */
  public pauseHandheldDepth(session: XRSession | null): boolean {
    return pauseDepthSensingSafely(session);
  }

  public resumeHandheldDepth(session: XRSession | null): boolean {
    return resumeDepthSensingSafely(session);
  }

  /** Returns true when handheld ARCore plane or hit-test scanning has captured spatial data. */
  public hasHandheldScanData(): boolean {
    return (
      this.xrPlaneEntries.size > 0 ||
      this.depthObstacles.getConfirmedCount() > 0 ||
      this.playArea.obstacles.length > 0
    );
  }

  /** Locks or unlocks live floor obstacle accumulation (locks after Guided Room Scan so feet/toys don't create mid-play craters). */
  public setNavigationMapLocked(locked: boolean): void {
    this.spatialMapper.navigationLocked = locked;
  }

  public isNavigationMapLocked(): boolean {
    return this.spatialMapper.navigationLocked;
  }

  /** Pins all currently confirmed handheld hit-scan cells so they persist for the entire AR session. */
  public pinHandheldScan(): number {
    this.spatialMapper.navigationLocked = true;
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
    this.tabletopOcclusionGroup.visible = true;
    this.shadowCatcherGroup.visible = true;
    this.syncShadowCatcherCenter(nestCenterX, floorY, nestCenterZ);
    this.nestAnchorX = nestCenterX;
    this.nestAnchorZ = nestCenterZ;

    const prevFloorY = this.playArea.floorY;
    if (Math.abs(floorY - prevFloorY) > 0.005) {
      this.depthObstacles.rebaselineHeights(floorY - prevFloorY);
      this.playArea.floorY = floorY;
    }

    // Keep the chosen nest area clear and lock scanned furniture for the rest of the session
    this.depthObstacles.removeNear(nestCenterX, nestCenterZ, 0.36);
    this.depthObstacles.pinConfirmedCells();
    this.spatialMapper.grid.floorAnchorY = floorY;
    this.spatialMapper.grid.floorAnchorLocked = true;
    this.spatialMapper.grid.clearNear(nestCenterX, nestCenterZ, 0.36);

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
      let cornersXZ: [number, number, number, number, number, number, number, number];
      if (obs.obb) {
        const wc = getOBBCornersXZ(obs.obb);
        const l0 = worldToNestLocalXZ(wc[0].x, wc[0].z, nestX, nestZ, nestYaw);
        const l1 = worldToNestLocalXZ(wc[1].x, wc[1].z, nestX, nestZ, nestYaw);
        const l2 = worldToNestLocalXZ(wc[2].x, wc[2].z, nestX, nestZ, nestYaw);
        const l3 = worldToNestLocalXZ(wc[3].x, wc[3].z, nestX, nestZ, nestYaw);
        cornersXZ = [l0.x, l0.z, l1.x, l1.z, l2.x, l2.z, l3.x, l3.z];
      } else {
        cornersXZ = worldRectToLocalCornersXZ(obs.minX, obs.maxX, obs.minZ, obs.maxZ, nestX, nestZ, nestYaw);
      }
      obstacles.push({
        label: obs.label || 'couch',
        cornersXZ,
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
    this.tabletopOcclusionGroup.visible = true;
    this.shadowCatcherGroup.visible = true;
    this.syncShadowCatcherCenter(nestX, floorY, nestZ);
    this.nestAnchorX = nestX;
    this.nestAnchorZ = nestZ;
    this.clearHandheldSpatialCache();
    this.spatialMapper.grid.floorAnchorY = floorY;
    this.spatialMapper.grid.floorAnchorLocked = true;

    const baseHalf = Math.max(2.2, Math.min(8, Math.max(scan.halfWidth, scan.halfDepth)));
    this.playArea = createDefaultPlaypen(nestX, nestZ, floorY, baseHalf);
    setPlayAreaNestZone(this.playArea, nestX, nestZ, this.nestZoneBondLevel, this.nestZoneEnabled);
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
    // Lock live floor clutter ingestion once a saved room scan is restored (user can tap Scan Room anytime to refresh!)
    if (scan.obstacles.length > 0 || importedDepth > 0) {
      this.spatialMapper.navigationLocked = true;
    }
    const stats = this.getHandheldScanStats();
    return { obstacleCount: stats.obstacleCount, hopSurfaceCount: stats.hopSurfaceCount };
  }

  /** Clears any imported saved-room baseline in the active session (e.g. when switching rooms). */
  public clearSavedRoomBaseline(nestX: number, floorY: number, nestZ: number): void {
    this.savedRoomBaseline = null;
    if (this.tier === 'ar_playpen' || this.tier === 'photo_playroom') {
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
    this.spatialMapper.clear();
    this.xrPlaneIds.clear();
    this.xrMeshIds.clear();
    this.savedRoomBaseline = null;
    this.handheldDepthActive = false;
    this.handheldCpuDepthStreaming = false;
    this.handheldPlanesActive = false;
    this.lastDepthSampleMs = 0;
    this.lastDepthPruneMs = 0;
    this.lastHandheldRebuildMs = 0;
    this.lastQuestHitSampleMs = 0;
    this.lastQuestBakeMs = 0;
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
      // Request explicit plane-only primary hit-test source first (separating verified planes from noisy points!)
      let source: XRHitTestSource | undefined;
      try {
        source = await session.requestHitTestSource({ space: viewerSpace, entityTypes: ['plane'] });
      } catch {
        source = await session.requestHitTestSource({ space: viewerSpace });
      }
      this.hitTestSource = source ?? null;

      // Add a 3×3 multi-ray scanning grid around center split by entityTypes ('plane' vs 'point'):
      // - Plane rays give high-confidence anchor hits & Quest 3 Depth-backed hit-test (Horizon Browser 40.4+)
      // - Point rays serve as a lower-weighted fallback when Android CPU depth is unavailable!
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
        for (let i = 0; i < fanDirs.length; i++) {
          const [dx, dy, dz] = fanDirs[i];
          const ray = new XRRay({ x: 0, y: 0, z: 0 }, { x: dx, y: dy, z: dz });
          const entityType: 'plane' | 'point' = i < 4 ? 'plane' : 'point';
          try {
            const probe = await session.requestHitTestSource({
              space: viewerSpace,
              offsetRay: ray,
              entityTypes: [entityType],
            });
            if (probe) this.probeHitTestSources.push({ source: probe, entityType });
          } catch {
            try {
              const probe = await session.requestHitTestSource({ space: viewerSpace, offsetRay: ray });
              if (probe) this.probeHitTestSources.push({ source: probe, entityType: 'plane' });
            } catch {
              // Device/browser may cap concurrent hit-test sources; gracefully keep whichever succeeded
            }
          }
        }
      }

      session.addEventListener('end', () => {
        this.hitTestSource?.cancel();
        this.hitTestSource = null;
        while (this.probeHitTestSources.length > 0) {
          try {
            this.probeHitTestSources.pop()?.source.cancel();
          } catch {
            // ignore
          }
        }
        this.hitTestRequested = false;
        this.reticle.visible = false;
        this.clearNestAnchor();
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
   * Handheld Android Tablet spatial detection combining:
   * 1. Android Chrome ARCore `depth-sensing` (`cpu-optimized` strided 10 Hz depth via `AndroidCpuDepthSampler`)
   * 2. Chrome 147 `plane-detection` (with ARCore plane subsumption handling)
   * 3. Split `hit-test` sources (`plane` vs `point`) with grazing-incidence & identity-normal filters
   * All fused inside `SpatialMapper`'s 12-strata 2.5D Bayesian log-odds grid + DDA free-space carving + Rotating Calipers OBBs!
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
    extraExcludes?: ReadonlyArray<ExclusionCircleXZ>,
  ): void {
    const xrFrame = frame as XRFrameWithSpatial;
    const nowMs = performance.now();
    const nowSec = nowMs * 0.001;
    let floorY = this.playArea.floorY;

    const viewerPose = frame.getViewerPose(refSpace);
    if (viewerPose && viewerPose.views.length > 0) {
      this.viewerMatScratch.set(viewerPose.transform.matrix);
      this.viewerProjScratch.set(viewerPose.views[0].projectionMatrix);
    } else {
      this.viewerMatScratch.set(this.identityMat4);
      this.viewerProjScratch.set(this.identityMat4);
    }
    const camPose = matrix4ToPose(this.viewerMatScratch);
    const framePlanes: SpatialPlaneSample[] = [];
    const removedPlaneIds: number[] = [];
    const frameHits: SpatialHitSample[] = [];
    let spatialChanged = false;

    // 1. Sync ARCore detectedPlanes (including subsumption removals & live pose updates!)
    const planes = xrFrame.detectedPlanes;
    if (planes) {
      if (planes.size > 0) this.handheldPlanesActive = true;
      for (const xrPlane of this.xrPlaneEntries.keys()) {
        if (!planes.has(xrPlane)) {
          this.xrPlaneEntries.delete(xrPlane);
          const oldId = this.xrPlaneIds.get(xrPlane);
          if (oldId !== undefined) {
            removedPlaneIds.push(oldId);
            this.xrPlaneIds.delete(xrPlane);
          }
          spatialChanged = true;
        }
      }
      for (const xrPlane of planes) {
        if (xrPlane.polygon.length < 3) continue;
        const pose = frame.getPose(xrPlane.planeSpace, refSpace);
        if (!pose) continue;

        let pId = this.xrPlaneIds.get(xrPlane);
        if (pId === undefined) {
          pId = this.nextSpatialEntityId++;
          this.xrPlaneIds.set(xrPlane, pId);
        }

        let entry = this.xrPlaneEntries.get(xrPlane);
        const changed = !entry || entry.lastChangedTime !== xrPlane.lastChangedTime;
        if (changed) {
          this.scratchMat.fromArray(pose.transform.matrix);
          const worldPoints: THREE.Vector3[] = [];
          const worldBox = new THREE.Box3();
          const flatPoly = new Float32Array(xrPlane.polygon.length * 3);
          for (let i = 0; i < xrPlane.polygon.length; i++) {
            const pt = xrPlane.polygon[i];
            const wp = new THREE.Vector3(pt.x, pt.y, pt.z).applyMatrix4(this.scratchMat);
            worldPoints.push(wp);
            worldBox.expandByPoint(wp);
            flatPoly[i * 3] = wp.x;
            flatPoly[i * 3 + 1] = wp.y;
            flatPoly[i * 3 + 2] = wp.z;
          }
          entry = {
            lastChangedTime: xrPlane.lastChangedTime,
            label: (xrPlane.semanticLabel ?? 'other').toLowerCase().trim(),
            orientation: xrPlane.orientation,
            worldPoints,
            worldBox,
          };
          this.xrPlaneEntries.set(xrPlane, entry);
          framePlanes.push({
            id: pId,
            orientation: xrPlane.orientation,
            label: entry.label,
            pose: matrix4ToPose(pose.transform.matrix),
            worldPolygon: flatPoly,
            lastChangedTime: xrPlane.lastChangedTime,
          });
          spatialChanged = true;
        }
      }
    }

    // Gentle upfront floor calibration if requested before floor lock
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
        this.spatialMapper.grid.rebaselineFloorY(lowestFloorY, 0.025, 1.0);
        floorY = lowestFloorY;
        this.playArea.floorY = floorY;
        this.floorHitPlane.position.y = floorY;
        spatialChanged = true;
      }
    }

    // 2. Sample Android CPU Depth (10 Hz) when Three.js r187+ cpu-optimized depth-sensing is active!
    const cpuDepth = this.androidDepthSampler.sample(frame, refSpace, nowMs, fastScan ? 90 : 120);
    if (cpuDepth) {
      this.handheldDepthActive = true;
      this.handheldCpuDepthStreaming = true;
      spatialChanged = true;
    }

    // 3. Sample viewer hit-test sources (shrink to 1-3 plane rays once CPU depth is streaming; full fan otherwise!)
    const sampleIntervalMs = fastScan ? 80 : 160;
    if (
      (this.hitTestSource || this.probeHitTestSources.length > 0) &&
      nowMs - this.lastDepthSampleMs >= sampleIntervalMs
    ) {
      this.lastDepthSampleMs = nowMs;
      const sampleSource = (src: XRHitTestSource, rayId: number, entityType: 'plane' | 'point'): void => {
        try {
          const hitResults = frame.getHitTestResults(src);
          if (hitResults.length === 0) return;
          const hitPose = hitResults[0].getPose(refSpace);
          if (!hitPose) return;
          const m = hitPose.transform.matrix;
          const hx = m[12];
          const hy = m[13];
          const hz = m[14];
          if (!Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)) return;

          const rx = hx - camPose.px;
          const ry = hy - camPose.py;
          const rz = hz - camPose.pz;
          const dist = Math.hypot(rx, ry, rz);
          if (dist < 0.25 || dist > 4.5) return;

          // Surface normal is +Y column of hitPose.transform.matrix
          const nx = m[4];
          const ny = m[5];
          const nz = m[6];
          frameHits.push({
            rayId,
            entityType,
            originX: camPose.px,
            originY: camPose.py,
            originZ: camPose.pz,
            dirX: rx / dist,
            dirY: ry / dist,
            dirZ: rz / dist,
            hitX: hx,
            hitY: hy,
            hitZ: hz,
            normalX: nx,
            normalY: ny,
            normalZ: nz,
            distance: dist,
          });
          this.handheldDepthActive = true;
          spatialChanged = true;

          // Track emerald floor-grid visual feedback tiles during Guided Room Scan
          if (Math.abs(hy - floorY) <= 0.09) {
            this.depthObstacles.addFloorSample(hx, hz);
          } else {
            this.depthObstacles.addSample(hx, hy, hz, floorY, nowSec, dinoX, dinoZ, nestX, nestZ);
          }
        } catch {
          // Ignore transient hit-test frame errors
        }
      };

      if (this.hitTestSource) sampleSource(this.hitTestSource, 0, 'plane');
      const maxProbes = this.handheldCpuDepthStreaming ? 2 : this.probeHitTestSources.length;
      for (let i = 0; i < Math.min(maxProbes, this.probeHitTestSources.length); i++) {
        const probe = this.probeHitTestSources[i];
        if (this.handheldCpuDepthStreaming && probe.entityType === 'point') continue;
        sampleSource(probe.source, i + 1, probe.entityType);
      }
    }

    // 4. Feed unified SpatialSensorFrame into our 12-strata 2.5D Bayesian SpatialMapper (and trace recorder!)
    if (spatialChanged || this.traceRecorder.isRecording()) {
      const sensorFrame: SpatialSensorFrame = {
        timestampMs: nowMs,
        cameraPose: camPose,
        cameraMatrix: this.viewerMatScratch,
        projMatrix: this.viewerProjScratch,
        planes: framePlanes,
        removedPlaneIds: removedPlaneIds.length > 0 ? removedPlaneIds : undefined,
        meshes: [],
        hits: frameHits,
        cpuDepth,
      };
      this.spatialMapper.ingestFrame(sensorFrame, dinoX, dinoZ, 0.42, extraExcludes);
      if (this.traceRecorder.isRecording()) {
        if (this.traceRecorder.pushFrame(sensorFrame)) {
          void this.traceRecorder.stopAndExport();
        }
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
    this.rebuildHandheldSpatialState(this.spatialMapper.grid.floorAnchorY, dinoX, dinoZ, nestX, nestZ);
  }

  private rebuildHandheldSpatialState(
    floorY: number,
    dinoX?: number,
    dinoZ?: number,
    nestX?: number,
    nestZ?: number,
  ): void {
    // 1. Bake 12-strata 2.5D grid -> crisp EDT BlockedGrid, Rotating Calipers OBBs, HopSurfaces, Hideouts & Roosts!
    this.spatialMapper.grid.rebaselineFloorY(floorY, 0.005, 1.0);
    const seedX = nestX ?? this.nestAnchorX;
    const seedZ = nestZ ?? this.nestAnchorZ;
    this.spatialMapper.bakeIntoPlayArea(this.playArea, seedX, seedZ, dinoX, dinoZ);
    this.clearHandheldFurnitureRayMeshes();

    // 2. Merge optional browser-saved room baseline (skipping duplicates already mapped live)
    let idx = this.playArea.obstacles.length + 1;
    if (this.savedRoomBaseline) {
      const base = this.savedRoomBaseline;
      for (const savedObs of base.scan.obstacles) {
        const b = localCornersToWorldBoundsXZ(savedObs.cornersXZ, base.nestX, base.nestZ, base.nestYaw);
        const cx = (b.minX + b.maxX) * 0.5;
        const cz = (b.minZ + b.maxZ) * 0.5;
        if (
          nestX !== undefined &&
          nestZ !== undefined &&
          (Math.hypot(cx - nestX, cz - nestZ) < 0.24 || isPointInOBB(b.obb, nestX, nestZ, 0.32))
        ) {
          continue;
        }
        const overlapsLive = this.playArea.obstacles.some(
          (o) => cx >= o.minX - 0.18 && cx <= o.maxX + 0.18 && cz >= o.minZ - 0.18 && cz <= o.maxZ + 0.18,
        );
        if (overlapsLive) continue;

        const w = b.maxX - b.minX;
        const d = b.maxZ - b.minZ;
        if (w < 0.16 || d < 0.16) continue;
        expandPlayAreaToInclude(this.playArea, cx, cz, Math.max(1.2, Math.max(w, d) * 0.5 + 0.65), 12);
        const savedLbl = (savedObs.label ?? '').toLowerCase().trim();
        const isSavedSolid =
          savedLbl === 'couch' ||
          savedLbl === 'sofa' ||
          savedLbl === 'ottoman' ||
          savedLbl === 'bench' ||
          savedLbl === 'storage' ||
          savedLbl === 'cabinet' ||
          savedLbl === 'box' ||
          savedLbl === 'bed';
        this.playArea.obstacles.push({
          id: `saved_furn_${idx++}`,
          label: savedObs.label,
          minX: b.minX,
          maxX: b.maxX,
          minZ: b.minZ,
          maxZ: b.maxZ,
          height: savedObs.height,
          obb: b.obb,
          openUnderneath: isSavedSolid ? false : undefined,
        });
      }

      for (const savedRoost of base.scan.highRoosts) {
        const b = localCornersToWorldBoundsXZ(savedRoost.cornersXZ, base.nestX, base.nestZ, base.nestYaw);
        const cx = (b.minX + b.maxX) * 0.5;
        const cz = (b.minZ + b.maxZ) * 0.5;
        const overlapsLive = this.playArea.highRoosts.some(
          (r) => cx >= r.minX - 0.18 && cx <= r.maxX + 0.18 && cz >= r.minZ - 0.18 && cz <= r.maxZ + 0.18,
        );
        if (overlapsLive) continue;
        this.playArea.highRoosts.push({
          id: `saved_roost_${idx++}`,
          label: savedRoost.label,
          x: cx,
          y: floorY + savedRoost.height,
          z: cz,
          minX: b.minX,
          maxX: b.maxX,
          minZ: b.minZ,
          maxZ: b.maxZ,
          obb: b.obb,
        });
      }

      for (const savedWc of base.scan.wallClings) {
        const wp = nestLocalToWorldXZ(savedWc.x, savedWc.z, base.nestX, base.nestZ, base.nestYaw);
        const wn = nestLocalDirToWorldXZ(savedWc.nx, savedWc.nz, base.nestYaw);
        this.playArea.wallClings.push({
          id: `saved_wall_${idx++}`,
          label: savedWc.label,
          x: wp.x,
          y: floorY + savedWc.height,
          z: wp.z,
          nx: wn.x,
          nz: wn.z,
        });
      }
      // Preserve live verified 2.5D hideouts AND merge in saved-room table hideouts (never solid couches/cabinets!)
      const liveHideouts = this.playArea.hideouts ?? [];
      rebuildHopSurfaces(this.playArea);
      const savedHideouts = (this.playArea.hideouts ?? []).filter(
        (sh) => !liveHideouts.some((lh) => Math.hypot(lh.hideX - sh.hideX, lh.hideZ - sh.hideZ) < 0.35),
      );
      this.playArea.hideouts = [...liveHideouts, ...savedHideouts];
    }

    // 3. Build oriented invisible furniture raycast tops so tapping a rotated couch/table hops right onto it!
    for (const obs of this.playArea.obstacles) {
      const h = obs.height ?? 0.45;
      if (h < 0.16 || h > 0.85) continue;
      const w = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
      const d = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
      const cx = obs.obb ? obs.obb.cx : (obs.minX + obs.maxX) * 0.5;
      const cz = obs.obb ? obs.obb.cz : (obs.minZ + obs.maxZ) * 0.5;
      const rayGeo = new THREE.PlaneGeometry(w, d);
      rayGeo.rotateX(-Math.PI / 2);
      const rayMesh = new THREE.Mesh(rayGeo, this.handheldHitMat);
      rayMesh.position.set(cx, this.playArea.floorY + h, cz);
      if (obs.obb) rayMesh.rotation.y = -obs.obb.yaw;
      this.handheldFurnitureGroup.add(rayMesh);
      this.handheldFurnitureRayMeshes.push(rayMesh);
    }

    if (this.playArea.wallClings.length === 0) {
      this.updatePlaypenFallbackWallClings();
    }

    this.rebuildTabletopOcclusionSlabs(dinoX, dinoZ);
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
    if (this.tier === 'photo_playroom') {
      return {
        mode: 'Photo Room Scan',
        obstacleCount: this.playArea.obstacles.length,
        hopSurfaceCount: this.playArea.hopSurfaces.length,
        roostCount: this.playArea.highRoosts.length,
        floorTileCount: 0,
        hasData: true,
        isQuestNative: false,
      };
    }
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
    const mode = this.handheldCpuDepthStreaming
      ? this.handheldPlanesActive
        ? 'CPU Depth + Planes'
        : 'ARCore CPU Depth'
      : this.handheldDepthActive && this.handheldPlanesActive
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
   * Consumes Meta Quest 3 WebXR `plane-detection`, `mesh-detection` (semantic volumes + `'global mesh'`),
   * AND live Horizon Browser 40.4+ depth-backed hit-test rays via our unified pure-TS `SpatialMapper`:
   * - Analytical 2D barycentric triangle rasterization (100% tabletop coverage on sparse Space Setup meshes)
   * - Semantic-first hierarchy (floor/wall planes mask global-mesh ripples; open-underneath tables stay walkable)
   * - Rotating Calipers OBBs + EDT navigation costmap + live DDA ray carving when chairs move!
   */
  public updateArSpatialData(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    extraExcludes?: ReadonlyArray<ExclusionCircleXZ>,
    dinoX?: number,
    dinoZ?: number,
  ): void {
    const xrFrame = frame as XRFrameWithSpatial;
    const meshes = xrFrame.detectedMeshes;
    const planes = xrFrame.detectedPlanes;
    if ((!meshes || meshes.size === 0) && (!planes || planes.size === 0)) return;

    const nowMs = performance.now();
    const viewerPose = frame.getViewerPose(refSpace);
    if (viewerPose && viewerPose.views.length > 0) {
      this.viewerMatScratch.set(viewerPose.transform.matrix);
      this.viewerProjScratch.set(viewerPose.views[0].projectionMatrix);
    } else {
      this.viewerMatScratch.set(this.identityMat4);
      this.viewerProjScratch.set(this.identityMat4);
    }
    const camPose = matrix4ToPose(this.viewerMatScratch);

    const frameMeshes: SpatialMeshSample[] = [];
    const removedMeshIds: number[] = [];
    const framePlanes: SpatialPlaneSample[] = [];
    const removedPlaneIds: number[] = [];
    const frameHits: SpatialHitSample[] = [];
    let spatialChanged = false;

    // 1. Sync detected XR meshes (occlusion + world boxes + SpatialMeshSample deltas)
    if (meshes) {
      for (const [xrMesh, entry] of this.xrMeshEntries.entries()) {
        if (!meshes.has(xrMesh)) {
          this.occlusionGroup.remove(entry.occlusionMesh);
          this.occlusionGroup.remove(entry.wireframeMesh);
          entry.occlusionMesh.geometry.dispose();
          this.xrMeshEntries.delete(xrMesh);
          const oldId = this.xrMeshIds.get(xrMesh);
          if (oldId !== undefined) {
            removedMeshIds.push(oldId);
            this.xrMeshIds.delete(xrMesh);
          }
          spatialChanged = true;
        }
      }

      for (const xrMesh of meshes) {
        const pose = frame.getPose(xrMesh.meshSpace, refSpace);
        if (!pose) continue;

        let mId = this.xrMeshIds.get(xrMesh);
        if (mId === undefined) {
          mId = this.nextSpatialEntityId++;
          this.xrMeshIds.set(xrMesh, mId);
        }

        const label = (xrMesh.semanticLabel ?? 'other').toLowerCase().trim();
        let entry = this.xrMeshEntries.get(xrMesh);

        if (!entry || entry.lastChangedTime !== xrMesh.lastChangedTime) {
          const vertsCopy = new Float32Array(xrMesh.vertices);
          const indicesCopy = new Uint32Array(xrMesh.indices);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(vertsCopy, 3));
          geo.setIndex(new THREE.BufferAttribute(indicesCopy, 1));
          geo.computeBoundingBox();

          if (!entry) {
            const occ = new THREE.Mesh(geo, this.occlusionMaterial);
            occ.renderOrder = -1; // CRITICAL: write room depth BEFORE dino & toys!
            occ.matrixAutoUpdate = false;
            occ.visible = SOLID_OCCLUSION_LABELS.has(label);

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
            entry.occlusionMesh.visible = SOLID_OCCLUSION_LABELS.has(label);
          }

          frameMeshes.push({
            id: mId,
            label,
            isBounded: label !== 'global mesh' && label !== 'mesh',
            pose: matrix4ToPose(pose.transform.matrix),
            vertices: vertsCopy,
            indices: indicesCopy,
            lastChangedTime: xrMesh.lastChangedTime,
          });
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

    // 2. Sync detected XR planes independently
    if (planes) {
      for (const xrPlane of this.xrPlaneEntries.keys()) {
        if (!planes.has(xrPlane)) {
          this.xrPlaneEntries.delete(xrPlane);
          const oldId = this.xrPlaneIds.get(xrPlane);
          if (oldId !== undefined) {
            removedPlaneIds.push(oldId);
            this.xrPlaneIds.delete(xrPlane);
          }
          spatialChanged = true;
        }
      }

      for (const xrPlane of planes) {
        if (xrPlane.polygon.length < 3) continue;
        const pose = frame.getPose(xrPlane.planeSpace, refSpace);
        if (!pose) continue;

        let pId = this.xrPlaneIds.get(xrPlane);
        if (pId === undefined) {
          pId = this.nextSpatialEntityId++;
          this.xrPlaneIds.set(xrPlane, pId);
        }

        const label = (xrPlane.semanticLabel ?? 'other').toLowerCase().trim();
        let entry = this.xrPlaneEntries.get(xrPlane);
        if (!entry || entry.lastChangedTime !== xrPlane.lastChangedTime) {
          this.scratchMat.fromArray(pose.transform.matrix);
          const worldPoints: THREE.Vector3[] = [];
          const worldBox = new THREE.Box3();
          const flatPoly = new Float32Array(xrPlane.polygon.length * 3);
          for (let i = 0; i < xrPlane.polygon.length; i++) {
            const pt = xrPlane.polygon[i];
            const wp = new THREE.Vector3(pt.x, pt.y, pt.z).applyMatrix4(this.scratchMat);
            worldPoints.push(wp);
            worldBox.expandByPoint(wp);
            flatPoly[i * 3] = wp.x;
            flatPoly[i * 3 + 1] = wp.y;
            flatPoly[i * 3 + 2] = wp.z;
          }
          entry = {
            lastChangedTime: xrPlane.lastChangedTime,
            label,
            orientation: xrPlane.orientation,
            worldPoints,
            worldBox,
          };
          this.xrPlaneEntries.set(xrPlane, entry);
          framePlanes.push({
            id: pId,
            orientation: xrPlane.orientation,
            label,
            pose: matrix4ToPose(pose.transform.matrix),
            worldPolygon: flatPoly,
            lastChangedTime: xrPlane.lastChangedTime,
          });
          spatialChanged = true;
        }
      }
    }

    // 3. Sample 6–9 live Horizon Browser 40.4+ depth-backed hit-test rays at ~10 Hz so moved chairs
    //    and dynamic room obstacles carve/block cleanly on top of static Space Setup meshes!
    if (
      (this.hitTestSource || this.probeHitTestSources.length > 0) &&
      nowMs - this.lastQuestHitSampleMs >= 100
    ) {
      this.lastQuestHitSampleMs = nowMs;
      const sampleQuestRay = (src: XRHitTestSource, rayId: number): void => {
        try {
          const results = frame.getHitTestResults(src);
          if (results.length === 0) return;
          const hitPose = results[0].getPose(refSpace);
          if (!hitPose) return;
          const m = hitPose.transform.matrix;
          const hx = m[12];
          const hy = m[13];
          const hz = m[14];
          if (!Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)) return;
          const rx = hx - camPose.px;
          const ry = hy - camPose.py;
          const rz = hz - camPose.pz;
          const dist = Math.hypot(rx, ry, rz);
          if (dist < 0.22 || dist > 4.5) return;
          frameHits.push({
            rayId,
            entityType: 'mesh',
            originX: camPose.px,
            originY: camPose.py,
            originZ: camPose.pz,
            dirX: rx / dist,
            dirY: ry / dist,
            dirZ: rz / dist,
            hitX: hx,
            hitY: hy,
            hitZ: hz,
            normalX: m[4],
            normalY: m[5],
            normalZ: m[6],
            distance: dist,
          });
          spatialChanged = true;
        } catch {
          // Ignore transient hit-test frame errors
        }
      };
      if (this.hitTestSource) sampleQuestRay(this.hitTestSource, 0);
      for (let i = 0; i < this.probeHitTestSources.length; i++) {
        sampleQuestRay(this.probeHitTestSources[i].source, i + 1);
      }
    }

    if (!spatialChanged && !this.traceRecorder.isRecording()) return;

    // 4. Finalize room bounds from floor planes / global mesh before baking
    // Pick the floor plane deterministically (prefer covering the placed nest, then largest area)
    // so multiple room/rug floor planes never flip `playArea.floorY` by Map iteration order!
    let bestFloorPlane: PlaneEntry | null = null;
    let bestFloorScore = -Infinity;
    for (const pEntry of this.xrPlaneEntries.values()) {
      if (pEntry.orientation !== 'horizontal' || pEntry.label !== 'floor') continue;
      if (!isFiniteBox(pEntry.worldBox)) continue;
      const w = Math.max(0, pEntry.worldBox.max.x - pEntry.worldBox.min.x);
      const d = Math.max(0, pEntry.worldBox.max.z - pEntry.worldBox.min.z);
      const area = w * d;
      const containsNest =
        this.nestAnchorX >= pEntry.worldBox.min.x - 0.15 &&
        this.nestAnchorX <= pEntry.worldBox.max.x + 0.15 &&
        this.nestAnchorZ >= pEntry.worldBox.min.z - 0.15 &&
        this.nestAnchorZ <= pEntry.worldBox.max.z + 0.15;
      const score = area + (containsNest ? 1000 : 0);
      if (score > bestFloorScore) {
        bestFloorScore = score;
        bestFloorPlane = pEntry;
      }
    }
    let floorUpdated = false;
    if (bestFloorPlane) {
      this.playArea.centerX = (bestFloorPlane.worldBox.min.x + bestFloorPlane.worldBox.max.x) * 0.5;
      this.playArea.centerZ = (bestFloorPlane.worldBox.min.z + bestFloorPlane.worldBox.max.z) * 0.5;
      this.playArea.halfWidth = Math.max(
        1.2,
        Math.min(4.5, (bestFloorPlane.worldBox.max.x - bestFloorPlane.worldBox.min.x) * 0.5),
      );
      this.playArea.halfDepth = Math.max(
        1.2,
        Math.min(4.5, (bestFloorPlane.worldBox.max.z - bestFloorPlane.worldBox.min.z) * 0.5),
      );
      this.playArea.floorY = bestFloorPlane.worldBox.min.y;
      this.spatialMapper.grid.floorAnchorY = this.playArea.floorY;
      this.spatialMapper.grid.floorAnchorLocked = true;
      this.floorHitPlane.position.y = this.playArea.floorY;
      this.tier = 'ar_room_scan';
      floorUpdated = true;
    }
    if (!floorUpdated) {
      for (const mEntry of this.xrMeshEntries.values()) {
        if (mEntry.label !== 'floor' && mEntry.label !== 'global mesh' && mEntry.label !== 'mesh') continue;
        if (!isFiniteBox(mEntry.worldBox)) continue;
        this.playArea.centerX = (mEntry.worldBox.min.x + mEntry.worldBox.max.x) * 0.5;
        this.playArea.centerZ = (mEntry.worldBox.min.z + mEntry.worldBox.max.z) * 0.5;
        this.playArea.halfWidth = Math.max(
          1.4,
          Math.min(4.5, (mEntry.worldBox.max.x - mEntry.worldBox.min.x) * 0.5),
        );
        this.playArea.halfDepth = Math.max(
          1.4,
          Math.min(4.5, (mEntry.worldBox.max.z - mEntry.worldBox.min.z) * 0.5),
        );
        if (mEntry.label === 'floor') {
          this.playArea.floorY = mEntry.worldBox.max.y;
          this.spatialMapper.grid.floorAnchorY = this.playArea.floorY;
          this.spatialMapper.grid.floorAnchorLocked = true;
          this.floorHitPlane.position.y = this.playArea.floorY;
        }
        this.tier = 'ar_room_scan';
      }
    }

    // 5. Ingest into unified 12-strata SpatialMapper (and trace recorder if active)
    const sensorFrame: SpatialSensorFrame = {
      timestampMs: nowMs,
      cameraPose: camPose,
      cameraMatrix: this.viewerMatScratch,
      projMatrix: this.viewerProjScratch,
      planes: framePlanes,
      removedPlaneIds: removedPlaneIds.length > 0 ? removedPlaneIds : undefined,
      meshes: frameMeshes,
      removedMeshIds: removedMeshIds.length > 0 ? removedMeshIds : undefined,
      hits: frameHits,
      cpuDepth: null,
    };
    this.spatialMapper.ingestFrame(sensorFrame, undefined, undefined, 0, extraExcludes);
    if (this.traceRecorder.isRecording()) {
      if (this.traceRecorder.pushFrame(sensorFrame)) {
        void this.traceRecorder.stopAndExport();
      }
    }

    // Bake at ~5 Hz (or immediately on plane/mesh geometry delta)
    const geometryDelta = framePlanes.length > 0 || frameMeshes.length > 0 || removedMeshIds.length > 0;
    if (!geometryDelta && nowMs - this.lastQuestBakeMs < 200) return;
    this.lastQuestBakeMs = nowMs;

    this.spatialMapper.bakeIntoPlayArea(this.playArea, this.nestAnchorX, this.nestAnchorZ, dinoX, dinoZ);
    if (this.playArea.wallClings.length === 0) {
      this.updatePlaypenFallbackWallClings();
    }
    this.rebuildTabletopOcclusionSlabs();

    if (
      this.tier !== 'ar_room_scan' &&
      (this.playArea.obstacles.length > 0 || this.playArea.blockedGrid !== null)
    ) {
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
        if (child instanceof THREE.InstancedMesh) {
          child.dispose();
        }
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

    // 2. Obstacle wireframe boxes (warm orange — oriented along OBB yaw when available!)
    for (const obs of a.obstacles) {
      const w = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
      const d = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
      const h = obs.height ?? 0.5;
      const cx = obs.obb ? obs.obb.cx : (obs.minX + obs.maxX) * 0.5;
      const cz = obs.obb ? obs.obb.cz : (obs.minZ + obs.maxZ) * 0.5;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshBasicMaterial({
          color: obs.openUnderneath ? 0xa78bfa : 0xf97316,
          wireframe: true,
          transparent: true,
          opacity: 0.6,
        }),
      );
      box.position.set(cx, a.floorY + h * 0.5, cz);
      if (obs.obb) box.rotation.y = -obs.obb.yaw;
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

  public resetReticleCache(): void {
    this.reticle.visible = false;
    this.lastReticleValid = false;
    this.lastGoodReticleMs = -Infinity;
  }

  public updateArHitTest(frame: XRFrame, refSpace: XRReferenceSpace, showReticle: boolean): boolean {
    if (!this.hitTestSource || !showReticle) {
      this.reticle.visible = false;
      this.lastReticleValid = false;
      return false;
    }

    const results = frame.getHitTestResults(this.hitTestSource);
    if (results.length > 0) {
      const viewerPose = frame.getViewerPose(refSpace);
      const camPos = viewerPose?.transform.position ?? null;

      let chosenMatrix: Float32Array | null = null;
      let fallbackMatrix: Float32Array | null = null;

      for (let i = 0; i < results.length; i++) {
        const pose = results[i].getPose(refSpace);
        if (!pose) continue;
        const m = pose.transform.matrix;
        const hx = m[12];
        const hy = m[13];
        const hz = m[14];
        if (!Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)) continue;

        if (camPos) {
          const dist = Math.hypot(hx - camPos.x, hy - camPos.y, hz - camPos.z);
          if (dist < 0.22 || dist > 5.5) continue;
          // Reject ceiling / above-eye hits when placing the floor nest
          if (hy > camPos.y - 0.12) continue;
        }

        // Prefer flat upward-facing floor/horizontal planes (normal.y >= 0.72), rejecting vertical walls!
        const normalY = m[5];
        if (Number.isFinite(normalY) && normalY >= 0.72) {
          chosenMatrix = m;
          break;
        }
        if (!fallbackMatrix && (!Number.isFinite(normalY) || normalY >= 0.35)) {
          fallbackMatrix = m;
        }
      }

      const best = chosenMatrix ?? fallbackMatrix;
      if (best) {
        this.reticle.visible = true;
        this.reticle.matrix.fromArray(best);
        this.lastReticleValid = true;
        this.lastGoodReticlePos.set(best[12], best[13], best[14]);
        this.lastGoodReticleMs = performance.now();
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
      this.lastGoodReticlePos.set(x, y, z);
      this.lastGoodReticleMs = performance.now();
    }
  }

  public getReticlePosition(out: THREE.Vector3): boolean {
    if (this.lastReticleValid) {
      out.setFromMatrixPosition(this.reticle.matrix);
      return true;
    }
    // 900 ms flicker grace so a single-frame phone jolt when tapping "Place Nest" never drops the locked floor height!
    if (performance.now() - this.lastGoodReticleMs <= 900) {
      out.copy(this.lastGoodReticlePos);
      return true;
    }
    return false;
  }
}
