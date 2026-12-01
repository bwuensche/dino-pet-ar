import * as THREE from 'three';
import {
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

const FURNITURE_LABELS = new Set(['couch', 'sofa', 'table', 'bed', 'chair', 'storage', 'desk', 'other', 'lamp', 'plant']);
const HOPPABLE_LABELS = new Set(['couch', 'sofa', 'table', 'bed', 'desk', 'chair']);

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
  private readonly occlusionMaterial: THREE.MeshBasicMaterial;
  private readonly wireframeMaterial: THREE.MeshBasicMaterial;

  private hitTestSource: XRHitTestSource | null = null;
  private hitTestRequested = false;
  private lastReticleValid = false;
  private debugWireframe = false;

  // Scratch math (zero per-frame GC)
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchVec = new THREE.Vector3();
  private readonly scratchBox = new THREE.Box3();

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
  }

  /**
   * Consumes Quest 3 WebXR `plane-detection` and `mesh-detection` every frame.
   * Builds invisible depth-mask occlusion meshes (renderOrder = -1) and extracts
   * live floor bounds, furniture obstacles, and jumpable HopSurfaces!
   */
  public updateArSpatialData(frame: XRFrame, refSpace: XRReferenceSpace): void {
    const xrFrame = frame as XRFrameWithSpatial;
    const meshes = xrFrame.detectedMeshes;
    const planes = xrFrame.detectedPlanes;
    if ((!meshes || meshes.size === 0) && (!planes || planes.size === 0)) return;

    let geometryChanged = false;

    // 1. Sync detected XR meshes (occlusion + furniture AABBs)
    if (meshes && meshes.size > 0) {
      // Remove stale meshes
      for (const [xrMesh, entry] of this.xrMeshEntries.entries()) {
        if (!meshes.has(xrMesh)) {
          this.occlusionGroup.remove(entry.occlusionMesh);
          this.occlusionGroup.remove(entry.wireframeMesh);
          entry.occlusionMesh.geometry.dispose();
          this.xrMeshEntries.delete(xrMesh);
          geometryChanged = true;
        }
      }

      for (const xrMesh of meshes) {
        const pose = frame.getPose(xrMesh.meshSpace, refSpace);
        if (!pose) continue;

        const label = (xrMesh.semanticLabel ?? 'other').toLowerCase();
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
            // Don't occlude the floor itself so contact shadow & nest stay crisp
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
          }
          geometryChanged = true;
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

    // 2. Sync detected floor bounds from planes (if available)
    if (planes && planes.size > 0 && geometryChanged) {
      for (const plane of planes) {
        const label = (plane.semanticLabel ?? '').toLowerCase();
        if (plane.orientation !== 'horizontal' || label !== 'floor') continue;
        const pose = frame.getPose(plane.planeSpace, refSpace);
        if (!pose || plane.polygon.length < 3) continue;

        this.scratchMat.fromArray(pose.transform.matrix);
        this.scratchBox.makeEmpty();
        for (const pt of plane.polygon) {
          this.scratchVec.set(pt.x, pt.y, pt.z).applyMatrix4(this.scratchMat);
          this.scratchBox.expandByPoint(this.scratchVec);
        }
        const cx = (this.scratchBox.min.x + this.scratchBox.max.x) * 0.5;
        const cz = (this.scratchBox.min.z + this.scratchBox.max.z) * 0.5;
        const hw = Math.max(1.1, Math.min(4.5, (this.scratchBox.max.x - this.scratchBox.min.x) * 0.5));
        const hd = Math.max(1.1, Math.min(4.5, (this.scratchBox.max.z - this.scratchBox.min.z) * 0.5));
        this.playArea.centerX = cx;
        this.playArea.centerZ = cz;
        this.playArea.halfWidth = hw;
        this.playArea.halfDepth = hd;
        this.playArea.floorY = this.scratchBox.min.y;
        this.floorHitPlane.position.y = this.playArea.floorY;
        this.tier = 'ar_room_scan';
      }
    }

    // 3. Rebuild obstacle AABBs & jumpable HopSurfaces whenever Quest meshes update
    if (geometryChanged && this.xrMeshEntries.size > 0) {
      const obstacles: RectObstacle[] = [];
      let idx = 0;
      for (const entry of this.xrMeshEntries.values()) {
        if (entry.label === 'floor') {
          const cx = (entry.worldBox.min.x + entry.worldBox.max.x) * 0.5;
          const cz = (entry.worldBox.min.z + entry.worldBox.max.z) * 0.5;
          const hw = Math.max(1.1, Math.min(4.5, (entry.worldBox.max.x - entry.worldBox.min.x) * 0.5));
          const hd = Math.max(1.1, Math.min(4.5, (entry.worldBox.max.z - entry.worldBox.min.z) * 0.5));
          this.playArea.centerX = cx;
          this.playArea.centerZ = cz;
          this.playArea.halfWidth = hw;
          this.playArea.halfDepth = hd;
          this.playArea.floorY = entry.worldBox.max.y;
          this.floorHitPlane.position.y = this.playArea.floorY;
          this.tier = 'ar_room_scan';
          continue;
        }
        if (!FURNITURE_LABELS.has(entry.label)) continue;
        const height = entry.worldBox.max.y - this.playArea.floorY;
        if (height < 0.12) continue;
        obstacles.push({
          id: `xr_${entry.label}_${idx++}`,
          label: entry.label,
          minX: entry.worldBox.min.x,
          maxX: entry.worldBox.max.x,
          minZ: entry.worldBox.min.z,
          maxZ: entry.worldBox.max.z,
          height,
        });
      }

      this.playArea.obstacles = obstacles;
      rebuildHopSurfaces(this.playArea);
      if (this.tier !== 'ar_room_scan' && obstacles.length > 0) {
        this.tier = 'ar_room_scan';
      }
      if (this.debugWireframe) {
        this.rebuildDebugOverlay();
      }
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
