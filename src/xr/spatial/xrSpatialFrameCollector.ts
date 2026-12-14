import * as THREE from 'three';
import {
  createIdentityMat4,
  matrix4ToPose,
  type RigidPose,
  type SpatialCpuDepthSample,
  type SpatialHitSample,
  type SpatialMeshSample,
  type SpatialPlaneSample,
  type SpatialSensorFrame,
} from '../../core/spatial/sensorFrame.ts';
import type { SpatialMapper } from '../../core/spatial/spatialMapper.ts';
import type { ExclusionCircleXZ } from '../../core/spatial/strataGrid.ts';
import type { QuestFloorPlaneCandidate } from '../../core/spatial/spatialPolicy.ts';
import type { SpatialTraceRecorder } from './traceRecorder.ts';

const EMPTY_MESHES: SpatialMeshSample[] = [];

export interface XRAnchorLike {
  anchorSpace: XRSpace;
  delete(): void;
}

export interface XRDetectedPlane {
  planeSpace: XRSpace;
  polygon: DOMPointReadOnly[];
  orientation: 'horizontal' | 'vertical';
  semanticLabel?: string;
  lastChangedTime: number;
}

export interface XRDetectedMesh {
  meshSpace: XRSpace;
  vertices: Float32Array;
  indices: Uint32Array;
  semanticLabel?: string;
  lastChangedTime: number;
}

export interface XRFrameWithSpatial extends XRFrame {
  detectedPlanes?: Set<XRDetectedPlane>;
  detectedMeshes?: Set<XRDetectedMesh>;
  createAnchor?: (pose: XRRigidTransform, space: XRSpace) => Promise<XRAnchorLike>;
}

export interface PlaneEntry extends QuestFloorPlaneCandidate {
  lastChangedTime: number;
  label: string;
  orientation: 'horizontal' | 'vertical';
  worldBox: THREE.Box3;
}

export interface ProbeHitTestSource {
  source: XRHitTestSource;
  entityType: 'plane' | 'point';
}

export interface SharedSpatialRegistry {
  readonly xrPlaneEntries: Map<XRDetectedPlane, PlaneEntry>;
  readonly xrPlaneIds: Map<XRDetectedPlane, number>;
  allocEntityId(): number;
}

export interface IngestFrameOptions {
  timestampMs: number;
  meshes?: SpatialMeshSample[];
  removedMeshIds?: number[];
  cpuDepth?: SpatialCpuDepthSample | null;
  excludeX?: number;
  excludeZ?: number;
  excludeRadius?: number;
  extraExcludes?: ReadonlyArray<ExclusionCircleXZ>;
}

export function isFiniteBox(box: THREE.Box3): boolean {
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

/**
 * Shared zero-GC polygon transform for both Quest 3 and Android ARCore `XRDetectedPlane`s:
 * transforms `xrPlane.polygon` into world-space `Float32Array` while updating `outWorldBox`
 * in place with pre-allocated scratch math (zero per-vertex `THREE.Vector3` or `THREE.Box3` churn!).
 */
export function extractXrPlanePolygon(
  xrPlane: XRDetectedPlane,
  pose: XRPose,
  outWorldBox: THREE.Box3,
  scratchMat: THREE.Matrix4,
  scratchVec: THREE.Vector3,
): Float32Array {
  scratchMat.fromArray(pose.transform.matrix);
  outWorldBox.makeEmpty();
  const len = xrPlane.polygon.length;
  const flatPoly = new Float32Array(len * 3);
  for (let i = 0; i < len; i++) {
    const pt = xrPlane.polygon[i];
    scratchVec.set(pt.x, pt.y, pt.z).applyMatrix4(scratchMat);
    outWorldBox.expandByPoint(scratchVec);
    flatPoly[i * 3] = scratchVec.x;
    flatPoly[i * 3 + 1] = scratchVec.y;
    flatPoly[i * 3 + 2] = scratchVec.z;
  }
  return flatPoly;
}

/** Copies `worldBox` coordinates onto a `PlaneEntry` so it acts directly as a `QuestFloorPlaneCandidate`. */
export function syncPlaneEntryBounds(entry: PlaneEntry): void {
  entry.minX = entry.worldBox.min.x;
  entry.maxX = entry.worldBox.max.x;
  entry.minY = entry.worldBox.min.y;
  entry.maxY = entry.worldBox.max.y;
  entry.minZ = entry.worldBox.min.z;
  entry.maxZ = entry.worldBox.max.z;
}

/**
 * Shared `XRDetectedPlane` sync loop for both Meta Quest 3 and Android ARCore:
 * handles removed/subsumed planes, updates `PlaneEntry` bounds via `extractXrPlanePolygon`,
 * and appends `SpatialPlaneSample` deltas into pre-allocated scratch arrays.
 */
export function syncDetectedXrPlanes(
  registry: SharedSpatialRegistry,
  planes: Set<XRDetectedPlane>,
  frame: XRFrame,
  refSpace: XRReferenceSpace,
  scratchMat: THREE.Matrix4,
  scratchVec: THREE.Vector3,
  outPlanes: SpatialPlaneSample[],
  outRemovedIds: number[],
): boolean {
  let changed = false;
  for (const xrPlane of registry.xrPlaneEntries.keys()) {
    if (!planes.has(xrPlane)) {
      registry.xrPlaneEntries.delete(xrPlane);
      const oldId = registry.xrPlaneIds.get(xrPlane);
      if (oldId !== undefined) {
        outRemovedIds.push(oldId);
        registry.xrPlaneIds.delete(xrPlane);
      }
      changed = true;
    }
  }

  for (const xrPlane of planes) {
    if (xrPlane.polygon.length < 3) continue;
    const pose = frame.getPose(xrPlane.planeSpace, refSpace);
    if (!pose) continue;

    let pId = registry.xrPlaneIds.get(xrPlane);
    if (pId === undefined) {
      pId = registry.allocEntityId();
      registry.xrPlaneIds.set(xrPlane, pId);
    }

    const label = (xrPlane.semanticLabel ?? 'other').toLowerCase().trim();
    let entry = registry.xrPlaneEntries.get(xrPlane);
    if (!entry || entry.lastChangedTime !== xrPlane.lastChangedTime) {
      const targetBox = entry ? entry.worldBox : new THREE.Box3();
      const flatPoly = extractXrPlanePolygon(xrPlane, pose, targetBox, scratchMat, scratchVec);
      if (!entry) {
        entry = {
          lastChangedTime: xrPlane.lastChangedTime,
          label,
          orientation: xrPlane.orientation,
          worldBox: targetBox,
          minX: 0,
          maxX: 0,
          minY: 0,
          maxY: 0,
          minZ: 0,
          maxZ: 0,
        };
        registry.xrPlaneEntries.set(xrPlane, entry);
      } else {
        entry.lastChangedTime = xrPlane.lastChangedTime;
        entry.label = label;
        entry.orientation = xrPlane.orientation;
      }
      syncPlaneEntryBounds(entry);
      outPlanes.push({
        id: pId,
        orientation: xrPlane.orientation,
        label,
        pose: matrix4ToPose(pose.transform.matrix),
        worldPolygon: flatPoly,
        lastChangedTime: xrPlane.lastChangedTime,
      });
      changed = true;
    }
  }
  return changed;
}

/**
 * Shared zero-GC XR spatial frame collector used by both `QuestSpatialIngest` and `HandheldSpatialIngest`.
 * Owns viewer-pose capture, `XRDetectedPlane` registry/sync, hit-test ray sampling, scratch buffers,
 * `SpatialSensorFrame` assembly, `SpatialMapper.ingestFrame`, and `SpatialTraceRecorder` recording.
 */
export class XrSpatialFrameCollector implements SharedSpatialRegistry {
  public readonly xrPlaneEntries = new Map<XRDetectedPlane, PlaneEntry>();
  public readonly xrPlaneIds = new Map<XRDetectedPlane, number>();
  public readonly spatialMapper: SpatialMapper;
  public readonly traceRecorder: SpatialTraceRecorder;
  public hitTestSource: XRHitTestSource | null = null;
  public readonly probeHitTestSources: ProbeHitTestSource[] = [];

  public readonly scratchMat = new THREE.Matrix4();
  public readonly scratchVec = new THREE.Vector3();

  private nextEntityId = 1;
  private readonly identityMat4 = createIdentityMat4();
  private readonly viewerMatScratch = new Float32Array(16);
  private readonly viewerProjScratch = new Float32Array(16);
  private readonly camPoseScratch: RigidPose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  private readonly framePlanesScratch: SpatialPlaneSample[] = [];
  private readonly removedPlaneIdsScratch: number[] = [];
  private readonly frameHitsScratch: SpatialHitSample[] = [];
  private readonly sensorFrameScratch: SpatialSensorFrame;

  constructor(spatialMapper: SpatialMapper, traceRecorder: SpatialTraceRecorder) {
    this.spatialMapper = spatialMapper;
    this.traceRecorder = traceRecorder;
    this.sensorFrameScratch = {
      timestampMs: 0,
      cameraPose: this.camPoseScratch,
      cameraMatrix: this.viewerMatScratch,
      projMatrix: this.viewerProjScratch,
      planes: this.framePlanesScratch,
      removedPlaneIds: undefined,
      meshes: EMPTY_MESHES,
      removedMeshIds: undefined,
      hits: this.frameHitsScratch,
      cpuDepth: null,
    };
  }

  public allocEntityId(): number {
    return this.nextEntityId++;
  }

  /** Resets per-frame scratch arrays and captures the live viewer camera pose & projection matrix. */
  public beginFrame(frame: XRFrame, refSpace: XRReferenceSpace): void {
    const viewerPose = frame.getViewerPose(refSpace);
    if (viewerPose && viewerPose.views.length > 0) {
      this.viewerMatScratch.set(viewerPose.transform.matrix);
      this.viewerProjScratch.set(viewerPose.views[0].projectionMatrix);
    } else {
      this.viewerMatScratch.set(this.identityMat4);
      this.viewerProjScratch.set(this.identityMat4);
    }
    matrix4ToPose(this.viewerMatScratch, this.camPoseScratch);
    this.framePlanesScratch.length = 0;
    this.removedPlaneIdsScratch.length = 0;
    this.frameHitsScratch.length = 0;
  }

  /** Syncs detected XR planes into shared scratch arrays via `syncDetectedXrPlanes`. */
  public syncPlanes(
    planes: Set<XRDetectedPlane> | undefined,
    frame: XRFrame,
    refSpace: XRReferenceSpace,
  ): boolean {
    if (!planes) return false;
    return syncDetectedXrPlanes(
      this,
      planes,
      frame,
      refSpace,
      this.scratchMat,
      this.scratchVec,
      this.framePlanesScratch,
      this.removedPlaneIdsScratch,
    );
  }

  public hasPlaneDelta(): boolean {
    return this.framePlanesScratch.length > 0;
  }

  /**
   * Samples one WebXR hit-test source into `frameHitsScratch` relative to the current viewer pose.
   * Rejects non-finite coordinates and distances outside `[minDist, maxDist]`.
   */
  public sampleHitTestRay(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    src: XRHitTestSource,
    rayId: number,
    entityType: 'plane' | 'point' | 'mesh',
    minDist = 0.22,
    maxDist = 4.5,
  ): boolean {
    try {
      const results = frame.getHitTestResults(src);
      if (results.length === 0) return false;
      const hitPose = results[0].getPose(refSpace);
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
      if (dist < minDist || dist > maxDist) return false;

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
        normalX: m[4],
        normalY: m[5],
        normalZ: m[6],
        distance: dist,
      });
      return true;
    } catch {
      // Ignore transient hit-test frame errors
      return false;
    }
  }

  /** Assembles `SpatialSensorFrame`, ingests into `SpatialMapper`, and records into `SpatialTraceRecorder`. */
  public ingestAndRecord(options: IngestFrameOptions): void {
    const sf = this.sensorFrameScratch;
    sf.timestampMs = options.timestampMs;
    sf.removedPlaneIds = this.removedPlaneIdsScratch.length > 0 ? this.removedPlaneIdsScratch : undefined;
    sf.meshes = options.meshes ?? EMPTY_MESHES;
    sf.removedMeshIds =
      options.removedMeshIds && options.removedMeshIds.length > 0 ? options.removedMeshIds : undefined;
    sf.cpuDepth = options.cpuDepth ?? null;

    this.spatialMapper.ingestFrame(
      sf,
      options.excludeX,
      options.excludeZ,
      options.excludeRadius ?? 0,
      options.extraExcludes,
    );
    if (this.traceRecorder.isRecording()) {
      if (this.traceRecorder.pushFrame(sf)) {
        void this.traceRecorder.stopAndExport();
      }
    }
  }

  public clearPlaneIds(): void {
    this.xrPlaneIds.clear();
  }

  public clearPlanes(): void {
    this.xrPlaneEntries.clear();
    this.xrPlaneIds.clear();
  }
}
