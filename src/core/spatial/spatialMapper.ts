/**
 * Unified Pure-TypeScript Spatial Mapper consuming `SpatialSensorFrame` from ANY source:
 * - Live Android ARCore (CPU depth + Chrome 147 planes + split hit-test)
 * - Live Meta Quest 3 (Semantic planes/meshes + global mesh barycentric rasterization + depth hit-test)
 * - Deterministic Synthetic Sensor Simulator (`src/sim/sensorSim.ts`)
 * - Real-Device `.ardtrace` Replay (`src/core/spatial/traceCodec.ts`)
 *
 * Outputs clean oriented `RoomPlayArea` geometry (OBB obstacles, EDT-inflated `BlockedGrid`,
 * `HopSurface`s, `HighRoostSpot`s, `HideoutSpot`s, and `WallClingSpot`s).
 *
 * Pure TypeScript — zero Three.js or DOM imports.
 */

import {
  buildBlockedGridFromMask,
  computeReachableMask,
  expandPlayAreaToInclude,
  isPointReachable,
  isPointWalkable,
  MAX_HIDEOUT_HEIGHT,
  MAX_HIGH_ROOST_HEIGHT,
  MAX_HOP_HEIGHT,
  MIN_HIDEOUT_HEIGHT,
  MIN_HIGH_ROOST_HEIGHT,
  MIN_HOP_HEIGHT,
  rebuildHopSurfaces,
  type HideoutEntry,
  type HideoutSpot,
  type HighRoostSpot,
  type RectObstacle,
  type RoomPlayArea,
  type WallClingSpot,
  type WallPlaneBound,
} from '../navigation/roomGraph.ts';
import {
  computeSquaredEDT,
  extractOrientedClusters,
  getOBBCornersXZ,
  isPointInOBB,
  type OBB2D,
} from './obb.ts';
import {
  poseToMatrix4,
  type SpatialCpuDepthSample,
  type SpatialMeshSample,
  type SpatialPlaneSample,
  type SpatialSensorFrame,
} from './sensorFrame.ts';
import {
  L_DEPTH_OCC_Q,
  L_GLOBAL_MESH_Q,
  L_PLANE_OCC_Q,
  L_POINT_OCC_Q,
  L_SOLID_PRIOR_Q,
  L_WALL_PRIOR_Q,
  StrataOccupancyGrid,
  type ExclusionCircleXZ,
  type StrataGridBakeResult,
} from './strataGrid.ts';

const SOLID_VOLUME_LABELS = new Set([
  'couch',
  'sofa',
  'bed',
  'storage',
  'cabinet',
  'ottoman',
  'bench',
  'box',
  'other',
]);
const OPEN_UNDER_LABELS = new Set(['table', 'desk', 'coffee table', 'dining table', 'side table']);
const WALL_LABELS = new Set([
  'wall',
  'wall_face',
  'wall face',
  'invisible wall face',
  'window frame',
  'door frame',
]);
const FLOOR_LABELS = new Set(['floor', 'rug', 'carpet']);

interface MotionSample {
  tMs: number;
  x: number;
  z: number;
  yaw: number;
}

interface WallPlaneCache {
  nx: number;
  nz: number;
  offset: number;
  cx: number;
  cz: number;
  minY: number;
  maxY: number;
  span: number;
  label: string;
}

export interface SpatialMapperOptions {
  worldSizeM?: number;
  resM?: number;
  petRadiusM?: number;
  depthStrideX?: number;
  depthStrideY?: number;
}

export interface SpatialMapperStats {
  framesIngested: number;
  raysIntegrated: number;
  planesActive: number;
  meshesActive: number;
  dominantRoomYawRad: number | null;
  floorAnchorY: number;
  lastIngestMs: number;
  lastBakeMs: number;
}

interface TrackedClusterId {
  id: string;
  cx: number;
  cz: number;
  height: number;
}

export class SpatialMapper {
  public readonly grid: StrataOccupancyGrid;
  public readonly petRadiusM: number;
  /** When true (e.g. after Guided Room Scan completes), ignores new floor-level depth/hit clutter during gameplay! */
  public navigationLocked = false;
  private readonly depthStrideX: number;
  private readonly depthStrideY: number;
  private readonly navMaskScratch: Uint8Array;
  private readonly blockedCellsScratch: Uint8Array;
  private readonly edtScratch: Float32Array;
  private readonly airEdtScratch: Float32Array;
  private readonly airBlockedCellsScratch: Uint8Array;
  private readonly reachableMaskScratch: Uint8Array;
  private readonly usedIdsScratch = new Set<string>();
  private readonly meshMatScratch = new Float32Array(16);

  private readonly activePlanes = new Map<number, SpatialPlaneSample>();
  private readonly activeMeshes = new Map<number, SpatialMeshSample>();
  private readonly rasterizedMeshVersions = new Map<number, number>();
  private readonly motionWindow: MotionSample[] = [];
  private wallCaches: WallPlaneCache[] = [];
  private dominantRoomYawRad: number | null = null;

  // Persistent cluster IDs across 5 Hz re-bakes so perched/hiding dinos never lose their surface ID!
  private prevObstacleIds: TrackedClusterId[] = [];
  private prevRoostIds: TrackedClusterId[] = [];
  private prevHideoutIds: TrackedClusterId[] = [];
  private nextStableClusterNum = 1;

  private framesIngested = 0;
  private raysIntegrated = 0;
  private lastIngestMs = 0;
  private lastBakeMs = 0;
  private lastBakeResult: StrataGridBakeResult | null = null;
  private lastCameraX = 0;
  private lastCameraZ = 0;

  constructor(options: SpatialMapperOptions = {}) {
    const worldSizeM = options.worldSizeM ?? 10.0;
    const resM = options.resM ?? 0.05;
    this.grid = new StrataOccupancyGrid(worldSizeM, resM);
    this.petRadiusM = options.petRadiusM ?? 0.16;
    this.depthStrideX = options.depthStrideX ?? 1;
    this.depthStrideY = options.depthStrideY ?? 1;
    const total = this.grid.n * this.grid.n;
    this.navMaskScratch = new Uint8Array(total);
    this.blockedCellsScratch = new Uint8Array(total);
    this.edtScratch = new Float32Array(total);
    this.airEdtScratch = new Float32Array(total);
    this.airBlockedCellsScratch = new Uint8Array(total);
    this.reachableMaskScratch = new Uint8Array(total);
  }

  public clear(): void {
    this.grid.clear();
    this.navigationLocked = false;
    this.activePlanes.clear();
    this.activeMeshes.clear();
    this.rasterizedMeshVersions.clear();
    this.motionWindow.length = 0;
    this.wallCaches = [];
    this.dominantRoomYawRad = null;
    this.prevObstacleIds = [];
    this.prevRoostIds = [];
    this.prevHideoutIds = [];
    this.nextStableClusterNum = 1;
    this.framesIngested = 0;
    this.raysIntegrated = 0;
    this.lastBakeResult = null;
  }

  private resolveStableClusterId(
    prefix: string,
    cx: number,
    cz: number,
    height: number,
    prevList: readonly TrackedClusterId[],
    usedPrev: Set<string>,
  ): string {
    let bestId: string | null = null;
    let bestDist = 0.38;
    for (let i = 0; i < prevList.length; i++) {
      const p = prevList[i];
      if (usedPrev.has(p.id)) continue;
      if (Math.abs(p.height - height) > 0.16) continue;
      const d = Math.hypot(p.cx - cx, p.cz - cz);
      if (d < bestDist) {
        bestDist = d;
        bestId = p.id;
      }
    }
    if (bestId !== null) {
      usedPrev.add(bestId);
      return bestId;
    }
    return `${prefix}_${this.nextStableClusterNum++}`;
  }

  public getStats(): SpatialMapperStats {
    return {
      framesIngested: this.framesIngested,
      raysIntegrated: this.raysIntegrated,
      planesActive: this.activePlanes.size,
      meshesActive: this.activeMeshes.size,
      dominantRoomYawRad: this.dominantRoomYawRad,
      floorAnchorY: this.grid.floorAnchorY,
      lastIngestMs: this.lastIngestMs,
      lastBakeMs: this.lastBakeMs,
    };
  }

  public getLastBakeResult(): StrataGridBakeResult | null {
    return this.lastBakeResult;
  }

  /**
   * Ingests a single `SpatialSensorFrame` (planes, meshes, hit-tests, and/or CPU depth) into
   * the 12-strata 2.5D occupancy grid with full noise/parallax/grazing rejection.
   */
  public ingestFrame(
    frame: SpatialSensorFrame,
    excludeX?: number,
    excludeZ?: number,
    excludeRadius = 0,
    extraExcludes?: ReadonlyArray<ExclusionCircleXZ>,
  ): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.framesIngested++;
    this.lastCameraX = frame.cameraPose.px;
    this.lastCameraZ = frame.cameraPose.pz;

    // 1. Update 1.5s sliding motion-parallax & angular-velocity window
    const camYaw = Math.atan2(-frame.cameraMatrix[8], -frame.cameraMatrix[10]);
    this.motionWindow.push({
      tMs: frame.timestampMs,
      x: frame.cameraPose.px,
      z: frame.cameraPose.pz,
      yaw: camYaw,
    });
    while (this.motionWindow.length > 2 && frame.timestampMs - this.motionWindow[0].tMs > 1500) {
      this.motionWindow.shift();
    }

    let lateralMotion = 0;
    let angularSpeed = 0;
    if (this.motionWindow.length >= 2) {
      for (let i = 1; i < this.motionWindow.length; i++) {
        lateralMotion += Math.hypot(
          this.motionWindow[i].x - this.motionWindow[i - 1].x,
          this.motionWindow[i].z - this.motionWindow[i - 1].z,
        );
      }
      const prev = this.motionWindow[this.motionWindow.length - 2];
      const curr = this.motionWindow[this.motionWindow.length - 1];
      const dtSec = Math.max(0.016, (curr.tMs - prev.tMs) * 0.001);
      let dYaw = curr.yaw - prev.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      angularSpeed = Math.abs(dYaw) / dtSec;
    }
    const parallaxOk = lateralMotion > 0.08 && angularSpeed < 1.8;

    // When navigationLocked is active (post-Guided Scan on Android/fallback), skip adding new floor clutter
    // from live depth/hit-tests/unlabeled planes so moving feet, pets, or dropped toys never trap the dino!
    if (this.navigationLocked) {
      if (typeof performance !== 'undefined') {
        this.lastIngestMs = performance.now() - t0;
      }
      return;
    }

    // 2. Apply entity removals (ARCore plane subsumption / Quest drops)
    let planesChanged = false;
    if (frame.removedPlaneIds) {
      for (const id of frame.removedPlaneIds) {
        if (this.activePlanes.delete(id)) planesChanged = true;
      }
    }
    if (frame.removedMeshIds) {
      for (const id of frame.removedMeshIds) {
        this.activeMeshes.delete(id);
        this.rasterizedMeshVersions.delete(id);
      }
    }

    // 3. Upsert planes
    for (const p of frame.planes) {
      const prev = this.activePlanes.get(p.id);
      if (!prev || prev.lastChangedTime !== p.lastChangedTime) {
        this.activePlanes.set(p.id, p);
        planesChanged = true;
      } else {
        // Pose may still update via SLAM without lastChangedTime incrementing!
        this.activePlanes.set(p.id, p);
      }
    }

    // 4. Pass 1: Floor-plane anchoring & SLAM drift re-baselining
    this.updateFloorAnchorFromPlanes();

    // 5. Pass 2: Wall plane caching + dominant Manhattan room yaw estimation + semantic plane ingestion
    if (planesChanged) {
      this.rebuildWallPlaneCaches();
      this.ingestSemanticPlanes();
    }

    // 6. Pass 3 & 4: Semantic bounded meshes + global mesh analytical triangle rasterization (gated on lastChangedTime)
    // Register all active meshes first so semantic-first global-mesh clutter filtering knows if labeled furniture exists!
    for (const m of frame.meshes) {
      this.activeMeshes.set(m.id, m);
    }
    const hasSemanticFurn = this.hasSemanticFurniture();
    for (const m of frame.meshes) {
      const lastRaster = this.rasterizedMeshVersions.get(m.id);
      if (lastRaster !== m.lastChangedTime) {
        this.rasterizedMeshVersions.set(m.id, m.lastChangedTime);
        this.ingestMesh(m, hasSemanticFurn);
      }
    }

    // 7. Ingest filtered hit-test rays
    for (let i = 0; i < frame.hits.length; i++) {
      const h = frame.hits[i];
      const minD = h.entityType === 'mesh' ? 0.22 : 0.3;
      const maxD = h.entityType === 'mesh' ? 4.5 : 4.0;
      if (!Number.isFinite(h.distance) || h.distance < minD || h.distance > maxD) continue;

      // Grazing incidence gate: reject >75 deg rays (dot(n, -rayDir) < 0.25) to avoid glossy floor speculars
      const incDot = -(h.normalX * h.dirX + h.normalY * h.dirY + h.normalZ * h.dirZ);
      if (incDot < 0.25) continue;

      if (h.entityType === 'point') {
        if (!parallaxOk) continue;
        // ARCore INITIALIZED_TO_IDENTITY fallback normal (0, 1, 0) on textureless surfaces -> lower weight
        const isIdentityUp =
          Math.abs(h.normalX) < 1e-4 && Math.abs(h.normalY - 1) < 1e-4 && Math.abs(h.normalZ) < 1e-4;
        const w = isIdentityUp ? Math.max(4, L_POINT_OCC_Q - 2) : L_POINT_OCC_Q;
        this.grid.integrateRay(
          h.originX,
          h.originY,
          h.originZ,
          h.dirX,
          h.dirY,
          h.dirZ,
          h.distance,
          w,
          excludeX,
          excludeZ,
          excludeRadius,
          extraExcludes,
        );
        this.raysIntegrated++;
      } else {
        const w = h.entityType === 'plane' ? L_PLANE_OCC_Q : L_DEPTH_OCC_Q;
        this.grid.integrateRay(
          h.originX,
          h.originY,
          h.originZ,
          h.dirX,
          h.dirY,
          h.dirZ,
          h.distance,
          w,
          excludeX,
          excludeZ,
          excludeRadius,
          extraExcludes,
        );
        this.raysIntegrated++;
      }
    }

    // 8. Ingest Android CPU depth frame (if present)
    if (frame.cpuDepth) {
      // Smooth depth degrades during stationary stares or fast rotational blur -> gate by parallax!
      const allowDepth = frame.cpuDepth.isRaw ? angularSpeed < 2.2 : parallaxOk;
      if (allowDepth) {
        this.ingestCpuDepth(frame.cpuDepth, excludeX, excludeZ, excludeRadius, extraExcludes);
      }
    }

    if (typeof performance !== 'undefined') {
      this.lastIngestMs = performance.now() - t0;
    }
  }

  private ingestCpuDepth(
    depth: SpatialCpuDepthSample,
    excludeX?: number,
    excludeZ?: number,
    excludeRadius = 0,
    extraExcludes?: ReadonlyArray<ExclusionCircleXZ>,
  ): void {
    const w = depth.width;
    const h = depth.height;
    const scale = depth.rawValueToMeters;
    const uvMat = depth.uvMat;
    const proj = depth.projMatrix;
    const p0 = proj[0];
    const p5 = proj[5];
    if (Math.abs(p0) < 1e-4 || Math.abs(p5) < 1e-4) return;
    const invP0 = 1.0 / p0;
    const invP5 = 1.0 / p5;
    const p8 = proj[8];
    const p9 = proj[9];

    const m = depth.camMatrix;
    const camX = m[12];
    const camY = m[13];
    const camZ = m[14];

    const sx = w > 48 ? Math.max(1, this.depthStrideX) : 1;
    const sy = h > 28 ? Math.max(1, this.depthStrideY) : 1;
    const cols = Math.max(1, Math.floor(w / sx));
    const rows = Math.max(1, Math.floor(h / sy));
    const occQ = depth.isRaw ? L_DEPTH_OCC_Q : Math.max(10, L_DEPTH_OCC_Q - 3);

    for (let r = 0; r < rows; r++) {
      const nvY = (r + 0.5) / rows;
      const ndcY = 1.0 - 2.0 * nvY;
      for (let c = 0; c < cols; c++) {
        const nvX = (c + 0.5) / cols;
        const ndcX = 2.0 * nvX - 1.0;

        const du = uvMat[0] * nvX + uvMat[4] * nvY + uvMat[12];
        const dv = uvMat[1] * nvX + uvMat[5] * nvY + uvMat[13];
        if (du < 0 || du >= 1 || dv < 0 || dv >= 1) continue;

        const px = (du * w) | 0;
        const py = (dv * h) | 0;
        const raw = depth.data[py * w + px];
        if (raw <= 0) continue;

        // Planar perpendicular -Z distance (never Euclidean!) prevents flat walls from bowing inward
        const zLinear = raw * scale;
        if (zLinear < 0.3 || zLinear > 4.0) continue;

        const vx = (ndcX + p8) * invP0 * zLinear;
        const vy = (ndcY + p9) * invP5 * zLinear;
        const vz = -zLinear;

        const wx = m[0] * vx + m[4] * vy + m[8] * vz;
        const wy = m[1] * vx + m[5] * vy + m[9] * vz;
        const wz = m[2] * vx + m[6] * vy + m[10] * vz;
        const rayLen = Math.hypot(wx, wy, wz);
        if (rayLen < 0.3 || rayLen > 4.2) continue;

        const invLen = 1.0 / rayLen;
        // Distance-weighted Bayesian hit confidence: far ARCore depth (>2.4m) has quadratic noise σ∝d²
        const distWeight =
          rayLen <= 2.4 ? occQ : rayLen <= 3.3 ? Math.max(9, occQ - 3) : Math.max(7, occQ - 5);
        this.grid.integrateRay(
          camX,
          camY,
          camZ,
          wx * invLen,
          wy * invLen,
          wz * invLen,
          rayLen,
          distWeight,
          excludeX,
          excludeZ,
          excludeRadius,
          extraExcludes,
        );
        this.raysIntegrated++;
      }
    }
  }

  private updateFloorAnchorFromPlanes(): void {
    const floorCandidates: Array<{ y: number; weight: number }> = [];
    for (const p of this.activePlanes.values()) {
      if (p.orientation !== 'horizontal' || p.worldPolygon.length < 9) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let sumY = 0;
      const vCount = Math.floor(p.worldPolygon.length / 3);
      for (let i = 0; i < vCount; i++) {
        const vx = p.worldPolygon[i * 3];
        const vy = p.worldPolygon[i * 3 + 1];
        const vz = p.worldPolygon[i * 3 + 2];
        if (vx < minX) minX = vx;
        if (vx > maxX) maxX = vx;
        if (vz < minZ) minZ = vz;
        if (vz > maxZ) maxZ = vz;
        sumY += vy;
      }
      const avgY = sumY / vCount;
      const area = (maxX - minX) * (maxZ - minZ);
      const label = p.label.toLowerCase().trim();
      const isLabeledFloor = FLOOR_LABELS.has(label);
      const maxUnlabeledDelta = this.grid.floorAnchorLocked ? 0.035 : 0.09;
      const minUnlabeledArea = this.grid.floorAnchorLocked ? 1.0 : 0.6;
      const isPlausibleUnlabeledFloor =
        !isLabeledFloor &&
        area >= minUnlabeledArea &&
        Math.abs(avgY - this.grid.floorAnchorY) <= maxUnlabeledDelta;
      const acceptLabeledFloor =
        isLabeledFloor && (!this.grid.floorAnchorLocked || Math.abs(avgY - this.grid.floorAnchorY) <= 0.1);
      if (acceptLabeledFloor || isPlausibleUnlabeledFloor) {
        floorCandidates.push({ y: avgY, weight: Math.max(0.2, area) * (isLabeledFloor ? 3 : 1) });
      }
    }

    if (floorCandidates.length === 0) return;
    floorCandidates.sort((a, b) => a.y - b.y);
    const totalW = floorCandidates.reduce((s, c) => s + c.weight, 0);
    let acc = 0;
    let targetY = floorCandidates[0].y;
    for (const c of floorCandidates) {
      acc += c.weight;
      if (acc >= totalW * 0.5) {
        targetY = c.y;
        break;
      }
    }
    this.grid.rebaselineFloorY(targetY, 0.025, this.grid.floorAnchorLocked ? 0.25 : 1.0);
  }

  private rebuildWallPlaneCaches(): void {
    const caches: WallPlaneCache[] = [];
    const angleHist = new Float32Array(90); // 1-degree bins in [0, 90 deg)

    for (const p of this.activePlanes.values()) {
      if (p.orientation !== 'vertical' || p.worldPolygon.length < 9) continue;
      const vCount = Math.floor(p.worldPolygon.length / 3);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < vCount; i++) {
        const vx = p.worldPolygon[i * 3];
        const vy = p.worldPolygon[i * 3 + 1];
        const vz = p.worldPolygon[i * 3 + 2];
        if (vx < minX) minX = vx;
        if (vx > maxX) maxX = vx;
        if (vy < minY) minY = vy;
        if (vy > maxY) maxY = vy;
        if (vz < minZ) minZ = vz;
        if (vz > maxZ) maxZ = vz;
      }

      // Find longest horizontal edge to establish exact wall tangent & inward normal
      let bestEx = 0;
      let bestEz = 0;
      let bestSpan = 0;
      for (let i = 0; i < vCount; i++) {
        const j = (i + 1) % vCount;
        const ex = p.worldPolygon[j * 3] - p.worldPolygon[i * 3];
        const ez = p.worldPolygon[j * 3 + 2] - p.worldPolygon[i * 3 + 2];
        const len = Math.hypot(ex, ez);
        if (len > bestSpan) {
          bestSpan = len;
          bestEx = ex;
          bestEz = ez;
        }
      }
      if (bestSpan < 0.35) continue;

      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const tx = bestEx / bestSpan;
      const tz = bestEz / bestSpan;
      let nx = -tz;
      let nz = tx;
      // Orient inward toward room center / camera
      if (nx * (this.lastCameraX - cx) + nz * (this.lastCameraZ - cz) < 0) {
        nx = -nx;
        nz = -nz;
      }

      caches.push({
        nx,
        nz,
        offset: nx * cx + nz * cz,
        cx,
        cz,
        minY,
        maxY,
        span: bestSpan,
        label: p.label,
      });

      // Accumulate length-weighted angle histogram mod 90 deg for Manhattan snapping
      let deg = (Math.atan2(tz, tx) * 180) / Math.PI;
      deg = ((deg % 90) + 90) % 90;
      const bin = Math.min(89, Math.floor(deg));
      angleHist[bin] += bestSpan;
    }

    this.wallCaches = caches;

    let bestBin = -1;
    let bestWeight = 0;
    for (let b = 0; b < 90; b++) {
      // 3-bin smooth window around mod 90
      const w = angleHist[(b + 89) % 90] * 0.5 + angleHist[b] + angleHist[(b + 1) % 90] * 0.5;
      if (w > bestWeight) {
        bestWeight = w;
        bestBin = b;
      }
    }
    this.dominantRoomYawRad = bestWeight >= 1.2 ? ((bestBin + 0.5) * Math.PI) / 180 : null;
  }

  private ingestSemanticPlanes(): void {
    const floorY = this.grid.floorAnchorY;
    for (const p of this.activePlanes.values()) {
      const vCount = Math.floor(p.worldPolygon.length / 3);
      if (vCount < 3) continue;
      const label = p.label.toLowerCase().trim();

      if (p.orientation === 'horizontal') {
        let sumY = 0;
        for (let i = 0; i < vCount; i++) sumY += p.worldPolygon[i * 3 + 1];
        const planeY = sumY / vCount;
        const relY = planeY - floorY;

        if (FLOOR_LABELS.has(label) || Math.abs(relY) <= 0.1) {
          // Rasterize floor plane into Bin 0 so floorSeen is known across the room
          for (let i = 1; i + 1 < vCount; i++) {
            this.grid.rasterizeHorizontalTriangle(
              p.worldPolygon[0],
              p.worldPolygon[1],
              p.worldPolygon[2],
              p.worldPolygon[i * 3],
              p.worldPolygon[i * 3 + 1],
              p.worldPolygon[i * 3 + 2],
              p.worldPolygon[(i + 1) * 3],
              p.worldPolygon[(i + 1) * 3 + 1],
              p.worldPolygon[(i + 1) * 3 + 2],
              L_PLANE_OCC_Q,
              false,
            );
          }
          continue;
        }

        if (relY >= 0.14 && relY <= 2.35) {
          // Elevated horizontal functional surface (tabletop, couch cushion, shelf)
          const isOpenUnderPlane = OPEN_UNDER_LABELS.has(label);
          const occQ = isOpenUnderPlane ? L_PLANE_OCC_Q : L_SOLID_PRIOR_Q;
          for (let i = 1; i + 1 < vCount; i++) {
            this.grid.rasterizeHorizontalTriangle(
              p.worldPolygon[0],
              p.worldPolygon[1],
              p.worldPolygon[2],
              p.worldPolygon[i * 3],
              p.worldPolygon[i * 3 + 1],
              p.worldPolygon[i * 3 + 2],
              p.worldPolygon[(i + 1) * 3],
              p.worldPolygon[(i + 1) * 3 + 1],
              p.worldPolygon[(i + 1) * 3 + 2],
              occQ,
              true,
              isOpenUnderPlane,
            );
          }
        }
      } else if (WALL_LABELS.has(label) || label === 'other') {
        // Stamp vertical wall polygon into perimeter cells
        for (let i = 1; i + 1 < vCount; i++) {
          this.grid.rasterizeVerticalTriangle(
            p.worldPolygon[0],
            p.worldPolygon[1],
            p.worldPolygon[2],
            p.worldPolygon[i * 3],
            p.worldPolygon[i * 3 + 1],
            p.worldPolygon[i * 3 + 2],
            p.worldPolygon[(i + 1) * 3],
            p.worldPolygon[(i + 1) * 3 + 1],
            p.worldPolygon[(i + 1) * 3 + 2],
            L_WALL_PRIOR_Q,
            1.28,
          );
        }
      }
    }
  }

  private isNearVerifiedWall(wx: number, wz: number): boolean {
    for (let i = 0; i < this.wallCaches.length; i++) {
      const w = this.wallCaches[i];
      const dist = Math.abs(w.nx * wx + w.nz * wz - w.offset);
      if (dist <= 0.1) return true;
    }
    return false;
  }

  private hasSemanticFurniture(): boolean {
    for (const m of this.activeMeshes.values()) {
      if (!m.isBounded) continue;
      const lbl = m.label.toLowerCase().trim();
      if ((SOLID_VOLUME_LABELS.has(lbl) && lbl !== 'other') || OPEN_UNDER_LABELS.has(lbl)) {
        return true;
      }
    }
    return false;
  }

  private ingestMesh(mesh: SpatialMeshSample, hasSemanticFurn = false): void {
    const label = mesh.label.toLowerCase().trim();
    if (FLOOR_LABELS.has(label) || label === 'ceiling') return;

    const m = poseToMatrix4(mesh.pose, this.meshMatScratch);
    const verts = mesh.vertices;
    const indices = mesh.indices;
    const floorY = this.grid.floorAnchorY;
    const triCount = Math.floor(indices.length / 3);

    // Semantic-first Quest 3 rule:
    // - Open-underneath bounded volumes (table, desk, chair): stamp ONLY top horizontal triangles
    //   so under-table clearance is decided by legs + live depth-backed hit-tests!
    // - Solid bounded volumes (couch, bed, storage): stamp moderate carveable prior across footprint.
    // - 'global mesh': mask floor ripples (±0.11m), wall planes (±0.10m), and low floor clutter (<0.30m)
    //   when Quest Space Setup already provides semantic furniture volumes!
    const isGlobal = !mesh.isBounded || label === 'global mesh' || label === 'mesh';
    const isOpenUnder = mesh.isBounded && OPEN_UNDER_LABELS.has(label);
    const isSolidBounded = mesh.isBounded && SOLID_VOLUME_LABELS.has(label);

    for (let t = 0; t < triCount; t++) {
      const i0 = indices[t * 3] * 3;
      const i1 = indices[t * 3 + 1] * 3;
      const i2 = indices[t * 3 + 2] * 3;

      const x0 = m[0] * verts[i0] + m[4] * verts[i0 + 1] + m[8] * verts[i0 + 2] + m[12];
      const y0 = m[1] * verts[i0] + m[5] * verts[i0 + 1] + m[9] * verts[i0 + 2] + m[13];
      const z0 = m[2] * verts[i0] + m[6] * verts[i0 + 1] + m[10] * verts[i0 + 2] + m[14];

      const x1 = m[0] * verts[i1] + m[4] * verts[i1 + 1] + m[8] * verts[i1 + 2] + m[12];
      const y1 = m[1] * verts[i1] + m[5] * verts[i1 + 1] + m[9] * verts[i1 + 2] + m[13];
      const z1 = m[2] * verts[i1] + m[6] * verts[i1 + 1] + m[10] * verts[i1 + 2] + m[14];

      const x2 = m[0] * verts[i2] + m[4] * verts[i2 + 1] + m[8] * verts[i2 + 2] + m[12];
      const y2 = m[1] * verts[i2] + m[5] * verts[i2 + 1] + m[9] * verts[i2 + 2] + m[13];
      const z2 = m[2] * verts[i2] + m[6] * verts[i2 + 1] + m[10] * verts[i2 + 2] + m[14];

      const ex1 = x1 - x0;
      const ey1 = y1 - y0;
      const ez1 = z1 - z0;
      const ex2 = x2 - x0;
      const ey2 = y2 - y0;
      const ez2 = z2 - z0;

      const nx = ey1 * ez2 - ez1 * ey2;
      const ny = ez1 * ex2 - ex1 * ez2;
      const nz = ex1 * ey2 - ey1 * ex2;
      const crossLen = Math.hypot(nx, ny, nz);
      const area = 0.5 * crossLen;
      if (area < 0.0002) continue; // Discard degenerate micro-triangles

      const uny = ny / crossLen;
      const avgY = (y0 + y1 + y2) / 3;
      const relAvgY = avgY - floorY;

      if (isGlobal) {
        // Mask out floor ripples & flat clutter (rugs, cables, slippers <= 0.11 m)
        if (Math.abs(relAvgY) <= 0.11 && Math.abs(uny) > 0.72) continue;
        const cx = (x0 + x1 + x2) / 3;
        const cz = (z0 + z1 + z2) / 3;
        // Mask out jagged global-mesh triangles duplicating verified wall planes (±0.10 m)
        if (Math.abs(uny) <= 0.35 && this.isNearVerifiedWall(cx, cz)) continue;
        // Semantic-first clutter rejection: when labeled furniture volumes exist, ignore low < 0.28 m
        // global-mesh bumps (shoes, pillows, backpacks, laundry on the floor) away from walls!
        if (hasSemanticFurn && relAvgY < 0.28 && !this.isNearVerifiedWall(cx, cz)) {
          continue;
        }
      }

      if (uny >= 0.85) {
        // Upward-facing horizontal surface (tabletop, couch seat, shelf) -> 100% coverage!
        if (relAvgY < 0.14 || relAvgY > 2.35) continue;
        const occQ = isSolidBounded ? L_SOLID_PRIOR_Q : L_GLOBAL_MESH_Q;
        this.grid.rasterizeHorizontalTriangle(x0, y0, z0, x1, y1, z1, x2, y2, z2, occQ, true, isOpenUnder);

        // For solid bounded furniture (couch, bed, storage), also seed moderate carveable lower-body prior
        if (isSolidBounded && relAvgY <= 1.1) {
          this.stampSolidFootprintTriangle(x0, z0, x1, z1, x2, z2, relAvgY, L_SOLID_PRIOR_Q);
        }
      } else if (!isOpenUnder && Math.abs(uny) <= 0.45) {
        // Vertical / sloped face (walls, sofa fronts, table legs inside global mesh)
        const occQ = isSolidBounded ? L_SOLID_PRIOR_Q : L_GLOBAL_MESH_Q;
        this.grid.rasterizeVerticalTriangle(x0, y0, z0, x1, y1, z1, x2, y2, z2, occQ, 1.28);
      }
    }
  }

  private stampSolidFootprintTriangle(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    topRelY: number,
    priorQ: number,
  ): void {
    const g = this.grid;
    const minX = Math.min(x0, x1, x2);
    const maxX = Math.max(x0, x1, x2);
    const minZ = Math.min(z0, z1, z2);
    const maxZ = Math.max(z0, z1, z2);
    const gx0 = Math.max(0, Math.floor((minX - g.originX) * g.invRes));
    const gx1 = Math.min(g.n - 1, Math.floor((maxX - g.originX) * g.invRes));
    const gz0 = Math.max(0, Math.floor((minZ - g.originZ) * g.invRes));
    const gz1 = Math.min(g.n - 1, Math.floor((maxZ - g.originZ) * g.invRes));
    const denom = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
    if (Math.abs(denom) < 1e-7) return;
    const invDenom = 1.0 / denom;

    for (let gz = gz0; gz <= gz1; gz++) {
      const cz = g.originZ + (gz + 0.5) * g.res;
      for (let gx = gx0; gx <= gx1; gx++) {
        const cx = g.originX + (gx + 0.5) * g.res;
        const a = ((z1 - z2) * (cx - x2) + (x2 - x1) * (cz - z2)) * invDenom;
        const b = ((z2 - z0) * (cx - x2) + (x0 - x2) * (cz - z2)) * invDenom;
        const c = 1 - a - b;
        if (a < -1e-4 || b < -1e-4 || c < -1e-4) continue;
        g.stampColumnPrior(gx, gz, 0.1, topRelY, priorQ);
      }
    }
  }

  /**
   * Rasterizes a solid furniture OBB (inset slightly by `insetM`) into the unified navigation mask
   * so OBB obstacle footprints and EDT gradients stay 100% aligned with zero concave V-notches!
   */
  private rasterizeSolidOBBIntoMask(mask: Uint8Array, obb: OBB2D, insetM = 0.015): void {
    const g = this.grid;
    const hx = Math.max(0.02, obb.hx - insetM);
    const hz = Math.max(0.02, obb.hz - insetM);
    const c = Math.cos(obb.yaw);
    const s = Math.sin(obb.yaw);
    const extX = Math.abs(c) * hx + Math.abs(s) * hz;
    const extZ = Math.abs(s) * hx + Math.abs(c) * hz;
    const gx0 = Math.max(0, Math.floor((obb.cx - extX - g.originX) * g.invRes));
    const gx1 = Math.min(g.n - 1, Math.floor((obb.cx + extX - g.originX) * g.invRes));
    const gz0 = Math.max(0, Math.floor((obb.cz - extZ - g.originZ) * g.invRes));
    const gz1 = Math.min(g.n - 1, Math.floor((obb.cz + extZ - g.originZ) * g.invRes));
    for (let gz = gz0; gz <= gz1; gz++) {
      const dz = g.cellCenterZ(gz) - obb.cz;
      const rowOff = gz * g.n;
      for (let gx = gx0; gx <= gx1; gx++) {
        const dx = g.cellCenterX(gx) - obb.cx;
        const u = dx * c + dz * s;
        const v = -dx * s + dz * c;
        if (Math.abs(u) <= hx && Math.abs(v) <= hz) {
          mask[rowOff + gx] = 1;
        }
      }
    }
  }

  /** Rasterizes a verified vertical wall segment into the unified navigation mask. */
  private rasterizeWallIntoMask(mask: Uint8Array, w: WallPlaneBound): void {
    const g = this.grid;
    const tx = -w.nz;
    const tz = w.nx;
    const steps = Math.max(2, Math.ceil((w.halfSpan * 2) / (g.res * 0.75)));
    for (let s = 0; s <= steps; s++) {
      const u = -w.halfSpan + (s / steps) * (w.halfSpan * 2);
      const wx = w.cx + tx * u;
      const wz = w.cz + tz * u;
      const gx = g.worldToCellX(wx);
      const gz = g.worldToCellZ(wz);
      if (gx >= 0 && gx < g.n && gz >= 0 && gz < g.n) {
        mask[gz * g.n + gx] = 1;
      }
    }
  }

  /**
   * Returns true when the interior underneath an OBB (`0.20–0.32 m` bin 2, or bins 1+2 combined)
   * has confirmed solid furniture mass (e.g. a Quest bounded cabinet/bed/couch or dense floor-to-top
   * scan), distinguishing solid blocks from standing-height scanned tables whose undersides were
   * simply unobserved (`logOdds <= 0`).
   */
  private hasSolidLowerCore(obb: OBB2D): boolean {
    const g = this.grid;
    const cells = g.n * g.n;
    const lo = g.logOdds;
    // Shrink inward slightly to skip outer table legs / skirt apron
    const hx = Math.max(0.06, obb.hx - 0.1);
    const hz = Math.max(0.06, obb.hz - 0.1);
    const c = Math.cos(obb.yaw);
    const s = Math.sin(obb.yaw);
    const extX = Math.abs(c) * hx + Math.abs(s) * hz;
    const extZ = Math.abs(s) * hx + Math.abs(c) * hz;
    const gx0 = Math.max(0, Math.floor((obb.cx - extX - g.originX) * g.invRes));
    const gx1 = Math.min(g.n - 1, Math.floor((obb.cx + extX - g.originX) * g.invRes));
    const gz0 = Math.max(0, Math.floor((obb.cz - extZ - g.originZ) * g.invRes));
    const gz1 = Math.min(g.n - 1, Math.floor((obb.cz + extZ - g.originZ) * g.invRes));

    let total = 0;
    let solid = 0;
    for (let gz = gz0; gz <= gz1; gz++) {
      const dz = g.cellCenterZ(gz) - obb.cz;
      const rowOff = gz * g.n;
      for (let gx = gx0; gx <= gx1; gx++) {
        const dx = g.cellCenterX(gx) - obb.cx;
        const u = dx * c + dz * s;
        const v = -dx * s + dz * c;
        if (Math.abs(u) > hx || Math.abs(v) > hz) continue;
        total++;
        const idx = rowOff + gx;
        const l1 = lo[cells + idx];
        const l2 = lo[2 * cells + idx];
        if (l2 >= 15 || (l1 >= 15 && l2 > 0)) {
          solid++;
        }
      }
    }
    return total > 0 && solid / total >= 0.45;
  }

  /**
   * Runs the 5–10 Hz bake pass and writes extracted OBB obstacles, unified two-tier EDT `BlockedGrid`,
   * verified `wallPlanes`, flood-filled `reachableMask`, upper-air `airBlockedCells`/`airEdtDistSq`,
   * stable-ID `HopSurface`s, `HighRoostSpot`s, `HideoutSpot`s, and `WallClingSpot`s into `targetArea`.
   */
  public bakeIntoPlayArea(
    targetArea: RoomPlayArea,
    reachSeedX?: number,
    reachSeedZ?: number,
    dinoSeedX?: number,
    dinoSeedZ?: number,
  ): StrataGridBakeResult {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const baked = this.grid.bake();
    this.lastBakeResult = baked;

    const g = this.grid;
    const floorY = g.floorAnchorY;
    targetArea.floorY = floorY;
    targetArea.margin = this.petRadiusM;

    // 1. Emit verified full-height vertical wall planes for wall-aware floor & flight steering
    //    (exclude tiny <0.65m vertical planes like sofa sides/cabinet doors that could act as floor force-fields!)
    const wallPlanes: WallPlaneBound[] = [];
    for (let i = 0; i < this.wallCaches.length; i++) {
      const w = this.wallCaches[i];
      if (w.span < 0.65) continue;
      const isTrueWall = WALL_LABELS.has(w.label) || (w.maxY - w.minY >= 1.1 && w.maxY >= floorY + 1.35);
      if (!isTrueWall) continue;
      wallPlanes.push({
        nx: w.nx,
        nz: w.nz,
        offset: w.offset,
        cx: w.cx,
        cz: w.cz,
        halfSpan: w.span * 0.5,
        minY: w.minY,
        maxY: w.maxY,
      });
    }
    targetArea.wallPlanes = wallPlanes;

    // 2. Extract tight oriented hoppable furniture clusters on un-dilated hopMask (4-CCL + height continuity)
    const hopClusters = extractOrientedClusters(baked.hopMask, g.n, g.originX, g.originZ, g.res, {
      minCells: Math.max(6, Math.round(0.14 / (g.res * g.res))),
      minAreaM2: 0.16,
      maxSpanM: 3.8,
      heightYmm: g.hopTopYmm,
      maxHeightDeltaMm: 80,
      dominantRoomYawRad: this.dominantRoomYawRad,
      splitNonConvex: true,
    });

    // 3. Extract verified under-table hideout clusters on hideoutMask
    const hideoutClusters = extractOrientedClusters(baked.hideoutMask, g.n, g.originX, g.originZ, g.res, {
      minCells: Math.max(8, Math.round(0.16 / (g.res * g.res))),
      minAreaM2: 0.16,
      maxSpanM: 3.6,
      heightYmm: g.hopTopYmm,
      maxHeightDeltaMm: 90,
      dominantRoomYawRad: this.dominantRoomYawRad,
      splitNonConvex: false,
    });

    const obstacles: RectObstacle[] = [];
    const hideouts: HideoutSpot[] = [];
    const nextObstacleIds: TrackedClusterId[] = [];
    const usedObsIds = this.usedIdsScratch;
    usedObsIds.clear();

    for (const cl of hopClusters) {
      const h = cl.medianHeightM;
      if (h < MIN_HOP_HEIGHT || h > MAX_HOP_HEIGHT) continue;
      // Check if this hop surface overlaps a verified open-underneath hideout cluster
      const isOpenTable = hideoutClusters.some((hc) => isPointInOBB(hc.obb, cl.obb.cx, cl.obb.cz, 0.12));
      const solidLower = !isOpenTable && this.hasSolidLowerCore(cl.obb);
      const aabb = obbToAABB(cl.obb);
      expandPlayAreaToInclude(
        targetArea,
        cl.obb.cx,
        cl.obb.cz,
        Math.max(1.2, Math.max(cl.obb.hx, cl.obb.hz) + 0.8),
        12,
      );
      const id = this.resolveStableClusterId(
        'spatial_obb',
        cl.obb.cx,
        cl.obb.cz,
        h,
        this.prevObstacleIds,
        usedObsIds,
      );
      nextObstacleIds.push({ id, cx: cl.obb.cx, cz: cl.obb.cz, height: h });
      obstacles.push({
        id,
        label: isOpenTable ? 'table' : h >= 0.52 && !solidLower ? 'table' : h >= 0.56 ? 'cabinet' : 'couch',
        minX: aabb.minX,
        maxX: aabb.maxX,
        minZ: aabb.minZ,
        maxZ: aabb.maxZ,
        height: h,
        obb: cl.obb,
        openUnderneath: isOpenTable,
      });
    }
    this.prevObstacleIds = nextObstacleIds;

    // 4. Build ONE unified smooth navigation EDT from furniture-pruned `blockedMask` + solid furniture OBBs + walls
    //    with two-tier clearance: tighter `hardRadiusM` core (keeps 35–45cm gaps passable!) + full `petRadiusM` soft buffer!
    const navMask = this.navMaskScratch;
    navMask.set(baked.blockedMask);
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (!obs.openUnderneath && obs.obb) {
        this.rasterizeSolidOBBIntoMask(navMask, obs.obb, 0.015);
      }
    }
    for (let i = 0; i < wallPlanes.length; i++) {
      if (wallPlanes[i].minY <= floorY + 0.65) {
        this.rasterizeWallIntoMask(navMask, wallPlanes[i]);
      }
    }
    const hardRadiusM = Math.max(0.1, this.petRadiusM - 0.05);
    const blockedGrid = buildBlockedGridFromMask(
      g.originX,
      g.originZ,
      g.n,
      g.n,
      g.res,
      navMask,
      this.petRadiusM,
      this.edtScratch,
      hardRadiusM,
      this.blockedCellsScratch,
    );
    blockedGrid.observedMask = baked.observedMask;

    // 4b. Build upper-air EDT & inflated flight obstacle mask (0.92–2.40 m walls/tall shelves) for flying species!
    const airEdtDistSq = computeSquaredEDT(baked.airBlockedMask, g.n, g.n, g.res, this.airEdtScratch);
    const airCells = this.airBlockedCellsScratch;
    const airPadR = Math.max(0.24, this.petRadiusM + 0.08);
    const airPadR2 = airPadR * airPadR;
    for (let i = 0; i < airCells.length; i++) {
      airCells[i] = airEdtDistSq[i] < airPadR2 ? 1 : 0;
    }
    blockedGrid.airBlockedCells = airCells;
    blockedGrid.airEdtDistSq = airEdtDistSq;
    targetArea.blockedGrid = blockedGrid;

    // 5. Extract high-altitude perches (> 0.72 m) for flying species (with stable cluster IDs!)
    const perchClusters = extractOrientedClusters(baked.highPerchMask, g.n, g.originX, g.originZ, g.res, {
      minCells: Math.max(4, Math.round(0.08 / (g.res * g.res))),
      minAreaM2: 0.1,
      maxSpanM: 3.4,
      heightYmm: g.highYmm,
      maxHeightDeltaMm: 100,
      dominantRoomYawRad: this.dominantRoomYawRad,
      splitNonConvex: false,
    });

    const highRoosts: HighRoostSpot[] = [];
    const nextRoostIds: TrackedClusterId[] = [];
    const usedRoostIds = this.usedIdsScratch;
    usedRoostIds.clear();
    for (const cl of perchClusters) {
      const h = cl.medianHeightM;
      if (h <= MIN_HIGH_ROOST_HEIGHT || h > MAX_HIGH_ROOST_HEIGHT) continue;
      const aabb = obbToAABB(cl.obb);
      const id = this.resolveStableClusterId(
        'spatial_roost',
        cl.obb.cx,
        cl.obb.cz,
        h,
        this.prevRoostIds,
        usedRoostIds,
      );
      nextRoostIds.push({ id, cx: cl.obb.cx, cz: cl.obb.cz, height: h });
      highRoosts.push({
        id,
        label: 'shelf',
        x: cl.obb.cx,
        y: floorY + h,
        z: cl.obb.cz,
        minX: aabb.minX,
        maxX: aabb.maxX,
        minZ: aabb.minZ,
        maxZ: aabb.maxZ,
        obb: cl.obb,
      });
    }
    this.prevRoostIds = nextRoostIds;

    // 6. Build wall clings from verified vertical wall planes
    const wallClings: WallClingSpot[] = [];
    let wallIdx = 0;
    for (const w of this.wallCaches) {
      if (w.span < 0.5 || w.maxY < floorY + 1.4 || w.minY > floorY + 0.8) continue;
      const clingY = Math.min(w.maxY - 0.25, Math.max(floorY + 1.28, (w.minY + w.maxY) * 0.55));
      wallClings.push({
        id: `spatial_wall_${wallIdx++}`,
        label: w.label || 'wall',
        x: w.cx,
        y: clingY,
        z: w.cz,
        nx: w.nx,
        nz: w.nz,
      });
    }

    targetArea.obstacles = obstacles;
    targetArea.highRoosts = highRoosts;
    if (wallClings.length > 0) {
      targetArea.wallClings = wallClings;
    }

    // 7. Compute flood-filled connected walkable interior anchored to the dino (falling back to nest/camera)
    //    so wandering, hop launch points, and hideouts stay strictly inside the dino's reachable room!
    const seedX = reachSeedX !== undefined && Number.isFinite(reachSeedX) ? reachSeedX : this.lastCameraX;
    const seedZ = reachSeedZ !== undefined && Number.isFinite(reachSeedZ) ? reachSeedZ : this.lastCameraZ;
    const reachRes = computeReachableMask(
      targetArea,
      seedX,
      seedZ,
      this.reachableMaskScratch,
      dinoSeedX,
      dinoSeedZ,
    );
    blockedGrid.reachableMask = reachRes ? reachRes.mask : undefined;

    // Rebuild HopSurfaces (uses reachableMask to drop wall-jammed launch points!)
    rebuildHopSurfaces(targetArea);

    // 8. Emit under-table HideoutSpots with oriented peek/entry edges & stable IDs:
    //    (a) Verified 2.5D carved/semantic open-underneath hideout clusters (includes low 0.34–0.52m coffee tables)
    //    (b) Standing-height scanned table/desk surfaces (>= 0.52m) whose lower core is NOT solid (so normal
    //        standing-height room scans on Android Tablet & Quest 3 still let dinos hide under real tables!)
    const outOffset = targetArea.margin + 0.14;
    const nextHideoutIds: TrackedClusterId[] = [];
    const usedHideoutIds = this.usedIdsScratch;
    usedHideoutIds.clear();
    const emitOrientedHideout = (obb: OBB2D, roofH: number): void => {
      if (roofH < MIN_HIDEOUT_HEIGHT || roofH > MAX_HIDEOUT_HEIGHT) return;
      if (obb.hx * 2 < 0.44 || obb.hz * 2 < 0.44) return;
      if (hideouts.some((existing) => Math.hypot(existing.hideX - obb.cx, existing.hideZ - obb.cz) < 0.28)) {
        return;
      }

      const c = Math.cos(obb.yaw);
      const s = Math.sin(obb.yaw);
      const toW = (lu: number, lv: number) => ({
        x: obb.cx + lu * c - lv * s,
        z: obb.cz + lu * s + lv * c,
      });
      const insetU = Math.min(0.2, Math.max(0.14, obb.hx * 0.48));
      const insetV = Math.min(0.2, Math.max(0.14, obb.hz * 0.48));

      const candidates: HideoutEntry[] = [
        {
          ...toEntry(toW(0, obb.hz + outOffset), toW(0, obb.hz - insetV), Math.atan2(-s, c)),
        },
        {
          ...toEntry(toW(0, -obb.hz - outOffset), toW(0, -obb.hz + insetV), Math.atan2(s, -c)),
        },
        {
          ...toEntry(toW(obb.hx + outOffset, 0), toW(obb.hx - insetU, 0), Math.atan2(c, s)),
        },
        {
          ...toEntry(toW(-obb.hx - outOffset, 0), toW(-obb.hx + insetU, 0), Math.atan2(-c, -s)),
        },
      ];

      // Check exterior entry points only (NOT inflated blockedGrid on interior peekX/peekZ, which
      // overlaps corner table-leg halos and standing-height table masks!)
      const validEntries = candidates.filter(
        (ep) =>
          isPointWalkable(targetArea, ep.outX, ep.outZ) && isPointReachable(targetArea, ep.outX, ep.outZ),
      );
      if (validEntries.length === 0) return;

      const aabb = obbToAABB(obb);
      const id = this.resolveStableClusterId(
        'spatial_hideout',
        obb.cx,
        obb.cz,
        roofH,
        this.prevHideoutIds,
        usedHideoutIds,
      );
      nextHideoutIds.push({ id, cx: obb.cx, cz: obb.cz, height: roofH });
      hideouts.push({
        id,
        label: 'table',
        minX: aabb.minX,
        maxX: aabb.maxX,
        minZ: aabb.minZ,
        maxZ: aabb.maxZ,
        ceilingY: floorY + Math.max(0.28, roofH - 0.045),
        hideX: obb.cx,
        hideZ: obb.cz,
        entryPoints: validEntries,
        obb,
      });
    };

    for (const hc of hideoutClusters) {
      emitOrientedHideout(hc.obb, hc.medianHeightM);
    }
    for (const obs of obstacles) {
      if (obs.label !== 'table' || !obs.obb) continue;
      const h = obs.height ?? 0;
      if (h < 0.52 || h > MAX_HIDEOUT_HEIGHT) continue;
      if (this.hasSolidLowerCore(obs.obb)) continue;
      emitOrientedHideout(obs.obb, h);
    }
    this.prevHideoutIds = nextHideoutIds;

    // Overwrite targetArea.hideouts with verified open-underneath + non-solid table hideouts
    // (solid cabinets/couches/beds with solid lower cores never leak in!)
    targetArea.hideouts = hideouts;

    if (typeof performance !== 'undefined') {
      this.lastBakeMs = performance.now() - t0;
    }
    return baked;
  }
}

function toEntry(
  outPt: { x: number; z: number },
  peekPt: { x: number; z: number },
  outYaw: number,
): HideoutEntry {
  return {
    outX: outPt.x,
    outZ: outPt.z,
    peekX: peekPt.x,
    peekZ: peekPt.z,
    outYaw,
  };
}

function obbToAABB(obb: OBB2D): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const corners = getOBBCornersXZ(obb);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of corners) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}
