import * as THREE from 'three';
import {
  buildBlockedGridFromPoints,
  createDefaultPlaypen,
  rebuildHopSurfaces,
  type RectObstacle,
  type RoomPlayArea,
} from '../core/roomGraph.ts';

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
  public readonly reticle: THREE.Mesh;
  public readonly floorHitPlane: THREE.Mesh;
  public tier: RoomTier = 'desktop_mock_room';
  public playArea: RoomPlayArea;

  private readonly desktopHopMeshes: THREE.Mesh[] = [];
  private readonly xrMeshEntries = new Map<XRDetectedMesh, OcclusionMeshEntry>();
  private readonly xrPlaneEntries = new Map<XRDetectedPlane, PlaneEntry>();
  private readonly occlusionMaterial: THREE.MeshBasicMaterial;
  private readonly wireframeMaterial: THREE.MeshBasicMaterial;

  private hitTestSource: XRHitTestSource | null = null;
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

    const hitGeo = new THREE.PlaneGeometry(12, 12);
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
    scene.add(this.mockRoomGroup);
    scene.add(this.occlusionGroup);
    scene.add(this.debugOverlayGroup);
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
    this.mockRoomGroup.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.4), wallMat);
    leftWall.position.set(-2.2, 1.2, 0);
    this.mockRoomGroup.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.4), wallMat);
    rightWall.position.set(2.2, 1.2, 0);
    this.mockRoomGroup.add(rightWall);

    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.7 });
    const backTrim = new THREE.Mesh(new THREE.BoxGeometry(4.36, 0.10, 0.02), trimMat);
    backTrim.position.set(0, 0.05, -2.15);
    this.mockRoomGroup.add(backTrim);

    // Cozy terracotta sofa against back wall (cushion top at y = 0.43m — jumpable HopSurface!)
    const sofaGroup = new THREE.Group();
    const sofaMat = new THREE.MeshStandardMaterial({ color: 0xb97a63, roughness: 0.88 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xc98972, roughness: 0.90 });

    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.80), sofaMat);
    sofaBase.position.set(0, 0.16, -1.65);
    sofaGroup.add(sofaBase);

    const sofaSeat = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.16, 0.74), cushionMat);
    sofaSeat.position.set(0, 0.35, -1.62);
    sofaSeat.name = 'hop_surface_mock_sofa';
    sofaGroup.add(sofaSeat);
    this.desktopHopMeshes.push(sofaSeat);

    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.50, 0.20), sofaMat);
    sofaBack.position.set(0, 0.56, -1.96);
    sofaGroup.add(sofaBack);

    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.80), sofaMat);
    armL.position.set(-0.92, 0.36, -1.65);
    sofaGroup.add(armL);

    const armR = armL.clone();
    armR.position.x = 0.92;
    sofaGroup.add(armR);

    this.mockRoomGroup.add(sofaGroup);

    // Warm wooden side table (top at y = 0.46m — jumpable HopSurface!)
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b6e49, roughness: 0.72 });
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.04, 0.62), woodMat);
    tableTop.position.set(1.52, 0.44, -0.45);
    tableTop.name = 'hop_surface_mock_table';
    this.mockRoomGroup.add(tableTop);
    this.desktopHopMeshes.push(tableTop);

    for (const [lx, lz] of [
      [1.26, -0.71],
      [1.78, -0.71],
      [1.26, -0.19],
      [1.78, -0.19],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.44, 10), woodMat);
      leg.position.set(lx, 0.22, lz);
      this.mockRoomGroup.add(leg);
    }

    this.configureDesktopPlayArea();
  }

  public configureDesktopPlayArea(): void {
    this.tier = 'desktop_mock_room';
    this.mockRoomGroup.visible = true;
    this.occlusionGroup.visible = false;
    this.reticle.visible = false;
    this.playArea = createDefaultPlaypen(0, 0, 0, 1.95);
    this.playArea.obstacles = [
      { id: 'mock_sofa', label: 'couch', minX: -0.92, maxX: 0.92, minZ: -1.96, maxZ: -1.24, height: 0.43 },
      { id: 'mock_table', label: 'table', minX: 1.21, maxX: 1.83, minZ: -0.76, maxZ: -0.14, height: 0.46 },
    ];
    rebuildHopSurfaces(this.playArea);
    this.floorHitPlane.position.y = 0;
    this.rebuildDebugOverlay();
  }

  public configureArMode(nestCenterX: number, nestCenterZ: number, floorY = 0): void {
    this.tier = 'ar_playpen';
    this.mockRoomGroup.visible = false;
    this.occlusionGroup.visible = true;
    this.playArea = createDefaultPlaypen(nestCenterX, nestCenterZ, floorY, 1.75);
    rebuildHopSurfaces(this.playArea);
    this.floorHitPlane.position.y = floorY;
    this.rebuildDebugOverlay();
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
    arTargets.push(this.floorHitPlane);
    return arTargets;
  }

  public async ensureHitTest(session: XRSession): Promise<void> {
    if (this.hitTestRequested) return;
    this.hitTestRequested = true;
    if (typeof session.requestHitTestSource !== 'function') return;

    try {
      const viewerSpace = await session.requestReferenceSpace('viewer');
      const source = await session.requestHitTestSource({ space: viewerSpace });
      this.hitTestSource = source ?? null;
      session.addEventListener('end', () => {
        this.hitTestSource?.cancel();
        this.hitTestSource = null;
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
        if (isHorizontal || (sy >= bandMinY && sy <= bandMaxY)) {
          outPointsXZ.push(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
        }
      }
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
            occ.visible = label !== 'floor';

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
            entry.occlusionMesh.visible = label !== 'floor';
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

    // 4. PASS 2: Extract furniture obstacles, HopSurfaces & exact triangle-sliced BlockedGrid!
    const floorY = this.playArea.floorY;
    const obstacles: RectObstacle[] = [];
    const blockedPointsXZ: number[] = [];
    let idx = 0;

    for (const mEntry of this.xrMeshEntries.values()) {
      if (NON_OBSTACLE_LABELS.has(mEntry.label)) continue;

      const boxMinY = mEntry.worldBox.min.y;
      const boxMaxY = mEntry.worldBox.max.y;
      const height = boxMaxY - floorY;

      // Ignore ceiling/high wall-mounted objects well above the dino's head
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

    // Also incorporate non-floor Quest planes (horizontal tabletops/couches + vertical walls/barriers)
    for (const pEntry of this.xrPlaneEntries.values()) {
      if (NON_OBSTACLE_LABELS.has(pEntry.label)) continue;

      if (pEntry.orientation === 'horizontal') {
        const planeY = (pEntry.worldBox.min.y + pEntry.worldBox.max.y) * 0.5;
        const height = planeY - floorY;
        if (height < 0.10 || height > 0.78) continue;
        this.samplePolygonIntoBlockedPoints(pEntry.worldPoints, floorY, true, blockedPointsXZ);

        const w = pEntry.worldBox.max.x - pEntry.worldBox.min.x;
        const d = pEntry.worldBox.max.z - pEntry.worldBox.min.z;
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
        // Vertical plane (wall, door, cabinet side) touching dino height band
        if (pEntry.worldBox.min.y <= floorY + 0.56 && pEntry.worldBox.max.y >= floorY + 0.08) {
          this.samplePolygonIntoBlockedPoints(pEntry.worldPoints, floorY, false, blockedPointsXZ);
        }
      }
    }

    this.playArea.obstacles = obstacles;
    this.playArea.blockedGrid = buildBlockedGridFromPoints(this.playArea, blockedPointsXZ, 0.12, 0.20);
    rebuildHopSurfaces(this.playArea);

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

  public getReticlePosition(out: THREE.Vector3): boolean {
    if (!this.lastReticleValid) return false;
    out.setFromMatrixPosition(this.reticle.matrix);
    return true;
  }
}
