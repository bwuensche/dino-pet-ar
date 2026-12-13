import * as THREE from 'three';
import { DepthObstacleMap } from '../../core/spatial/depthObstacles.ts';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
import { nestLocalToWorldXZ, type SavedRoomScan } from '../../core/persistence/roomScanStore.ts';
import {
  createIdentityMat4,
  matrix4ToPose,
  type RigidPose,
  type SpatialHitSample,
  type SpatialMeshSample,
  type SpatialPlaneSample,
  type SpatialSensorFrame,
} from '../../core/spatial/sensorFrame.ts';
import type { SpatialMapper } from '../../core/spatial/spatialMapper.ts';
import type { ExclusionCircleXZ } from '../../core/spatial/strataGrid.ts';
import {
  buildSavedRoomScan,
  findLowestHandheldFloorY,
  mergeSavedScanWithLive,
} from '../../core/spatial/spatialPolicy.ts';
import { AndroidCpuDepthSampler } from './androidDepthSampler.ts';
import {
  syncDetectedXrPlanes,
  type ProbeHitTestSource,
  type SharedSpatialRegistry,
  type XRFrameWithSpatial,
} from './questSpatialIngest.ts';
import type { SpatialTraceRecorder } from './traceRecorder.ts';

const EMPTY_MESHES: SpatialMeshSample[] = [];

export interface SavedRoomBaseline {
  scan: SavedRoomScan;
  nestX: number;
  floorY: number;
  nestZ: number;
  nestYaw: number;
}

export interface HandheldScanStats {
  obstacleCount: number;
  hopSurfaceCount: number;
  roostCount: number;
  floorTileCount: number;
  hasData: boolean;
}

export interface HandheldSpatialHost {
  readonly playArea: RoomPlayArea;
  readonly floorHitPlane: THREE.Mesh;
  readonly spatialMapper: SpatialMapper;
  readonly traceRecorder: SpatialTraceRecorder;
  getNestAnchorX(): number;
  getNestAnchorZ(): number;
  isDebugWireframeEnabled(): boolean;
  getHitTestSource(): XRHitTestSource | null;
  getProbeHitTestSources(): ReadonlyArray<ProbeHitTestSource>;
  updatePlaypenFallbackWallClings(): void;
  rebuildTabletopOcclusionSlabs(dinoX?: number, dinoZ?: number): void;
  rebuildDebugOverlay(): void;
}

/**
 * Handheld Android ARCore spatial ingestion pipeline:
 * - Guided Room Scan combining 10 Hz `cpu-optimized` depth (`AndroidCpuDepthSampler`),
 *   unlabeled ARCore `plane-detection` (sharing `extractXrPlanePolygon()` with Quest 3),
 *   and 12 Hz 3×3 split hit-test sources (`plane` vs `point`).
 * - Owns `DepthObstacleMap` floor/pillar feedback, browser-saved room scan baseline
 *   export/import/merge, and invisible furniture raycast tops for tap-to-hop.
 */
export class HandheldSpatialIngest {
  public readonly handheldFurnitureGroup = new THREE.Group();
  public readonly depthObstacles = new DepthObstacleMap({
    cellSize: 0.16,
    minHitsToConfirm: 2,
    ttlSec: 45.0,
    minBandHeight: 0.1,
    maxBandHeight: 1.7,
  });

  private readonly handheldFurnitureRayMeshes: THREE.Mesh[] = [];
  private readonly handheldHitMat = new THREE.MeshBasicMaterial({ visible: false });
  private readonly androidDepthSampler = new AndroidCpuDepthSampler();

  private readonly identityMat4 = createIdentityMat4();
  private readonly viewerMatScratch = new Float32Array(16);
  private readonly viewerProjScratch = new Float32Array(16);
  private readonly camPoseScratch: RigidPose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  private readonly framePlanesScratch: SpatialPlaneSample[] = [];
  private readonly removedPlaneIdsScratch: number[] = [];
  private readonly frameHitsScratch: SpatialHitSample[] = [];
  private readonly sensorFrameScratch: SpatialSensorFrame;
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchVec = new THREE.Vector3();

  private savedRoomBaseline: SavedRoomBaseline | null = null;
  private lastDepthSampleMs = 0;
  private lastDepthPruneMs = 0;
  private lastHandheldRebuildMs = 0;
  private handheldDepthActive = false;
  private handheldCpuDepthStreaming = false;
  private handheldPlanesActive = false;

  private readonly registry: SharedSpatialRegistry;
  private readonly host: HandheldSpatialHost;

  constructor(registry: SharedSpatialRegistry, host: HandheldSpatialHost) {
    this.registry = registry;
    this.host = host;
    this.handheldFurnitureGroup.name = 'handheld_furniture_raycast_group';
    this.sensorFrameScratch = {
      timestampMs: 0,
      cameraPose: this.camPoseScratch,
      cameraMatrix: this.viewerMatScratch,
      projMatrix: this.viewerProjScratch,
      planes: this.framePlanesScratch,
      removedPlaneIds: undefined,
      meshes: EMPTY_MESHES,
      hits: this.frameHitsScratch,
      cpuDepth: null,
    };
  }

  public getStatusFlags(): {
    handheldDepthActive: boolean;
    handheldCpuDepthStreaming: boolean;
    handheldPlanesActive: boolean;
  } {
    return {
      handheldDepthActive: this.handheldDepthActive,
      handheldCpuDepthStreaming: this.handheldCpuDepthStreaming,
      handheldPlanesActive: this.handheldPlanesActive,
    };
  }

  public hasHandheldScanData(): boolean {
    return (
      this.registry.xrPlaneEntries.size > 0 ||
      this.depthObstacles.getConfirmedCount() > 0 ||
      this.host.playArea.obstacles.length > 0
    );
  }

  public pinHandheldScan(): number {
    this.host.spatialMapper.navigationLocked = true;
    return this.depthObstacles.pinConfirmedCells();
  }

  public appendRaycastTargets(out: THREE.Object3D[]): void {
    for (let i = 0; i < this.handheldFurnitureRayMeshes.length; i++) {
      out.push(this.handheldFurnitureRayMeshes[i]);
    }
  }

  public clearRayMeshes(): void {
    while (this.handheldFurnitureRayMeshes.length > 0) {
      const m = this.handheldFurnitureRayMeshes.pop()!;
      this.handheldFurnitureGroup.remove(m);
      m.geometry.dispose();
    }
  }

  public clearCache(): void {
    this.depthObstacles.clear();
    this.savedRoomBaseline = null;
    this.handheldDepthActive = false;
    this.handheldCpuDepthStreaming = false;
    this.handheldPlanesActive = false;
    this.lastDepthSampleMs = 0;
    this.lastDepthPruneMs = 0;
    this.lastHandheldRebuildMs = 0;
    this.clearRayMeshes();
  }

  /**
   * Builds invisible raycast volumes for Photo Playroom furniture (couches, tables, shelves, walls)
   * so tapping directly on furniture in a room photo commands couch-hops, high roosts, and wall clings.
   */
  public buildPhotoPlayroomRayMeshes(playArea: RoomPlayArea): void {
    this.clearRayMeshes();
    for (const surf of playArea.hopSurfaces) {
      const w = Math.max(0.24, surf.maxX - surf.minX);
      const d = Math.max(0.24, surf.maxZ - surf.minZ);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), this.handheldHitMat);
      mesh.position.set((surf.minX + surf.maxX) * 0.5, surf.surfaceY - 0.02, (surf.minZ + surf.maxZ) * 0.5);
      mesh.name = `photo_hop_${surf.id}`;
      this.handheldFurnitureGroup.add(mesh);
      this.handheldFurnitureRayMeshes.push(mesh);
    }

    for (const roost of playArea.highRoosts) {
      const w = Math.max(0.26, roost.maxX - roost.minX);
      const d = Math.max(0.22, roost.maxZ - roost.minZ);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), this.handheldHitMat);
      mesh.position.set(roost.x, roost.y - 0.02, roost.z);
      mesh.name = `photo_roost_${roost.id}`;
      this.handheldFurnitureGroup.add(mesh);
      this.handheldFurnitureRayMeshes.push(mesh);
    }

    for (const wc of playArea.wallClings) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.06), this.handheldHitMat);
      mesh.position.set(wc.x, wc.y, wc.z);
      mesh.rotation.y = Math.atan2(wc.nx, wc.nz);
      mesh.name = `photo_wall_${wc.id}`;
      this.handheldFurnitureGroup.add(mesh);
      this.handheldFurnitureRayMeshes.push(mesh);
    }
  }

  public exportLocalRoomScan(nestX: number, floorY: number, nestZ: number, nestYaw: number): SavedRoomScan {
    return buildSavedRoomScan(
      this.host.playArea,
      this.depthObstacles.exportConfirmedCells(),
      nestX,
      floorY,
      nestZ,
      nestYaw,
      new Date().toISOString(),
    );
  }

  public importSavedBaseline(
    scan: SavedRoomScan,
    nestX: number,
    floorY: number,
    nestZ: number,
    nestYaw: number,
  ): { obstacleCount: number; hopSurfaceCount: number } {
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
      this.host.spatialMapper.navigationLocked = true;
    }
    const stats = this.getHandheldScanStats();
    return { obstacleCount: stats.obstacleCount, hopSurfaceCount: stats.hopSurfaceCount };
  }

  public clearSavedRoomBaseline(shouldRebuild: boolean, nestX: number, floorY: number, nestZ: number): void {
    this.savedRoomBaseline = null;
    if (shouldRebuild) {
      this.depthObstacles.clear();
      this.handheldDepthActive = false;
      this.rebuildHandheldSpatialState(floorY, undefined, undefined, nestX, nestZ);
    }
  }

  public getHandheldScanStats(): HandheldScanStats {
    const playArea = this.host.playArea;
    const hopSurfaceCount = playArea.hopSurfaces.length;
    const roostCount = playArea.highRoosts.length;
    const floorTileCount = this.depthObstacles.getFloorTileCount();
    const depthCells = this.depthObstacles.getConfirmedCount();
    const obstacleCount = playArea.obstacles.length + depthCells;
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

  private sampleSource(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    src: XRHitTestSource,
    rayId: number,
    entityType: 'plane' | 'point',
    floorY: number,
    nowSec: number,
    dinoX?: number,
    dinoZ?: number,
    nestX?: number,
    nestZ?: number,
  ): boolean {
    try {
      const hitResults = frame.getHitTestResults(src);
      if (hitResults.length === 0) return false;
      const hitPose = hitResults[0].getPose(refSpace);
      if (!hitPose) return false;
      const m = hitPose.transform.matrix;
      const hx = m[12];
      const hy = m[13];
      const hz = m[14];
      if (!Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)) return false;

      const camPose = this.camPoseScratch;
      const rx = hx - camPose.px;
      const ry = hy - camPose.py;
      const rz = hz - camPose.pz;
      const dist = Math.hypot(rx, ry, rz);
      if (dist < 0.25 || dist > 4.5) return false;

      const nx = m[4];
      const ny = m[5];
      const nz = m[6];
      this.frameHitsScratch.push({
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

      // Track emerald floor-grid visual feedback tiles during Guided Room Scan
      if (Math.abs(hy - floorY) <= 0.09) {
        this.depthObstacles.addFloorSample(hx, hz);
      } else {
        this.depthObstacles.addSample(hx, hy, hz, floorY, nowSec, dinoX, dinoZ, nestX, nestZ);
      }
      return true;
    } catch {
      // Ignore transient hit-test frame errors
      return false;
    }
  }

  /**
   * Handheld Android Tablet spatial detection combining:
   * 1. Android Chrome ARCore `depth-sensing` (`cpu-optimized` strided 10 Hz depth)
   * 2. Chrome 147 `plane-detection` (with ARCore plane subsumption handling)
   * 3. Split `hit-test` sources (`plane` vs `point`) with grazing-incidence & identity-normal filters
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
    const playArea = this.host.playArea;
    let floorY = playArea.floorY;

    const viewerPose = frame.getViewerPose(refSpace);
    if (viewerPose && viewerPose.views.length > 0) {
      this.viewerMatScratch.set(viewerPose.transform.matrix);
      this.viewerProjScratch.set(viewerPose.views[0].projectionMatrix);
    } else {
      this.viewerMatScratch.set(this.identityMat4);
      this.viewerProjScratch.set(this.identityMat4);
    }
    matrix4ToPose(this.viewerMatScratch, this.camPoseScratch);

    const framePlanes = this.framePlanesScratch;
    const removedPlaneIds = this.removedPlaneIdsScratch;
    const frameHits = this.frameHitsScratch;
    framePlanes.length = 0;
    removedPlaneIds.length = 0;
    frameHits.length = 0;
    let spatialChanged = false;

    // 1. Sync ARCore detectedPlanes via shared `syncDetectedXrPlanes` (including subsumption removals!)
    const planes = xrFrame.detectedPlanes;
    if (planes) {
      if (planes.size > 0) this.handheldPlanesActive = true;
      if (
        syncDetectedXrPlanes(
          this.registry,
          planes,
          frame,
          refSpace,
          this.scratchMat,
          this.scratchVec,
          framePlanes,
          removedPlaneIds,
        )
      ) {
        spatialChanged = true;
      }
    }

    // Gentle upfront floor calibration if requested before floor lock
    if (calibrateFloor && this.registry.xrPlaneEntries.size > 0) {
      const lowestFloorY = findLowestHandheldFloorY(this.registry.xrPlaneEntries.values());
      if (lowestFloorY !== null && Math.abs(lowestFloorY - floorY) > 0.03) {
        this.depthObstacles.rebaselineHeights(lowestFloorY - floorY);
        this.host.spatialMapper.grid.rebaselineFloorY(lowestFloorY, 0.025, 1.0);
        floorY = lowestFloorY;
        playArea.floorY = floorY;
        this.host.floorHitPlane.position.y = floorY;
        spatialChanged = true;
      }
    }

    // 2. Sample Android CPU Depth (10 Hz) when Three.js r187+ cpu-optimized depth-sensing is active
    const cpuDepth = this.androidDepthSampler.sample(frame, refSpace, nowMs, fastScan ? 90 : 120);
    if (cpuDepth) {
      this.handheldDepthActive = true;
      this.handheldCpuDepthStreaming = true;
      spatialChanged = true;
    }

    // 3. Sample viewer hit-test sources (shrink to 1–3 plane rays once CPU depth is streaming; full fan otherwise!)
    const primaryHitSource = this.host.getHitTestSource();
    const probeSources = this.host.getProbeHitTestSources();
    const sampleIntervalMs = fastScan ? 80 : 160;
    if ((primaryHitSource || probeSources.length > 0) && nowMs - this.lastDepthSampleMs >= sampleIntervalMs) {
      this.lastDepthSampleMs = nowMs;
      if (
        primaryHitSource &&
        this.sampleSource(
          frame,
          refSpace,
          primaryHitSource,
          0,
          'plane',
          floorY,
          nowSec,
          dinoX,
          dinoZ,
          nestX,
          nestZ,
        )
      ) {
        spatialChanged = true;
      }
      const maxProbes = this.handheldCpuDepthStreaming ? 2 : probeSources.length;
      for (let i = 0; i < Math.min(maxProbes, probeSources.length); i++) {
        const probe = probeSources[i];
        if (this.handheldCpuDepthStreaming && probe.entityType === 'point') continue;
        if (
          this.sampleSource(
            frame,
            refSpace,
            probe.source,
            i + 1,
            probe.entityType,
            floorY,
            nowSec,
            dinoX,
            dinoZ,
            nestX,
            nestZ,
          )
        ) {
          spatialChanged = true;
        }
      }
    }

    // 4. Feed unified SpatialSensorFrame into our 12-strata 2.5D Bayesian SpatialMapper (and trace recorder!)
    if (spatialChanged || this.host.traceRecorder.isRecording()) {
      const sensorFrame = this.sensorFrameScratch;
      sensorFrame.timestampMs = nowMs;
      sensorFrame.removedPlaneIds = removedPlaneIds.length > 0 ? removedPlaneIds : undefined;
      sensorFrame.cpuDepth = cpuDepth;
      this.host.spatialMapper.ingestFrame(sensorFrame, dinoX, dinoZ, 0.42, extraExcludes);
      if (this.host.traceRecorder.isRecording()) {
        if (this.host.traceRecorder.pushFrame(sensorFrame)) {
          void this.host.traceRecorder.stopAndExport();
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
    this.rebuildHandheldSpatialState(this.host.spatialMapper.grid.floorAnchorY, dinoX, dinoZ, nestX, nestZ);
  }

  public rebuildHandheldSpatialState(
    floorY: number,
    dinoX?: number,
    dinoZ?: number,
    nestX?: number,
    nestZ?: number,
  ): void {
    const playArea = this.host.playArea;
    // 1. Bake 12-strata 2.5D grid -> crisp EDT BlockedGrid, Rotating Calipers OBBs, HopSurfaces, Hideouts & Roosts!
    this.host.spatialMapper.grid.rebaselineFloorY(floorY, 0.005, 1.0);
    const seedX = nestX ?? this.host.getNestAnchorX();
    const seedZ = nestZ ?? this.host.getNestAnchorZ();
    this.host.spatialMapper.bakeIntoPlayArea(playArea, seedX, seedZ, dinoX, dinoZ);
    this.clearRayMeshes();

    // 2. Merge optional browser-saved room baseline (pure-TS dedup + hideout preservation)
    if (this.savedRoomBaseline) {
      const base = this.savedRoomBaseline;
      mergeSavedScanWithLive(playArea, base.scan, base.nestX, base.nestZ, base.nestYaw, floorY, nestX, nestZ);
    }

    // 3. Build oriented invisible furniture raycast tops so tapping a rotated couch/table hops right onto it!
    for (const obs of playArea.obstacles) {
      const h = obs.height ?? 0.45;
      if (h < 0.16 || h > 0.85) continue;
      const w = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
      const d = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
      const cx = obs.obb ? obs.obb.cx : (obs.minX + obs.maxX) * 0.5;
      const cz = obs.obb ? obs.obb.cz : (obs.minZ + obs.maxZ) * 0.5;
      const rayGeo = new THREE.PlaneGeometry(w, d);
      rayGeo.rotateX(-Math.PI / 2);
      const rayMesh = new THREE.Mesh(rayGeo, this.handheldHitMat);
      rayMesh.position.set(cx, playArea.floorY + h, cz);
      if (obs.obb) rayMesh.rotation.y = -obs.obb.yaw;
      this.handheldFurnitureGroup.add(rayMesh);
      this.handheldFurnitureRayMeshes.push(rayMesh);
    }

    if (playArea.wallClings.length === 0) {
      this.host.updatePlaypenFallbackWallClings();
    }

    this.host.rebuildTabletopOcclusionSlabs(dinoX, dinoZ);
    if (this.host.isDebugWireframeEnabled()) {
      this.host.rebuildDebugOverlay();
    }
  }

  public dispose(): void {
    this.clearCache();
    this.handheldHitMat.dispose();
  }
}
