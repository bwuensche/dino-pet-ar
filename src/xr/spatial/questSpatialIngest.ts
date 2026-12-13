import * as THREE from 'three';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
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
  HOPPABLE_LABELS,
  pickBestQuestFloorPlane,
  SOLID_OCCLUSION_LABELS,
  type QuestFloorPlaneCandidate,
  type RoomTier,
} from '../../core/spatial/spatialPolicy.ts';
import type { SpatialTraceRecorder } from './traceRecorder.ts';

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

export interface OcclusionMeshEntry {
  occlusionMesh: THREE.Mesh;
  wireframeMesh: THREE.Mesh;
  lastChangedTime: number;
  label: string;
  worldBox: THREE.Box3;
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

export interface QuestSpatialHost {
  readonly playArea: RoomPlayArea;
  readonly floorHitPlane: THREE.Mesh;
  readonly spatialMapper: SpatialMapper;
  readonly traceRecorder: SpatialTraceRecorder;
  readonly occlusionGroup: THREE.Group;
  readonly occlusionMaterial: THREE.MeshBasicMaterial;
  readonly wireframeMaterial: THREE.MeshBasicMaterial;
  getTier(): RoomTier;
  setTier(tier: RoomTier): void;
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
 * Meta Quest 3 spatial ingestion pipeline:
 * - Consumes `plane-detection`, `mesh-detection` (semantic volumes + `'global mesh'`), and
 *   Horizon Browser 40.4+ depth-backed hit-test rays.
 * - Maintains depth-only solid-furniture occlusion meshes (`renderOrder = -1`, gated by
 *   `SOLID_OCCLUSION_LABELS`) and debug wireframes.
 * - Routes geometry deltas into the pure-TS 12-strata `SpatialMapper`.
 */
export class QuestSpatialIngest {
  private readonly xrMeshEntries = new Map<XRDetectedMesh, OcclusionMeshEntry>();
  private readonly xrMeshIds = new Map<XRDetectedMesh, number>();
  private lastQuestHitSampleMs = 0;
  private lastQuestBakeMs = 0;

  private readonly identityMat4 = createIdentityMat4();
  private readonly viewerMatScratch = new Float32Array(16);
  private readonly viewerProjScratch = new Float32Array(16);
  private readonly camPoseScratch: RigidPose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  private readonly frameMeshesScratch: SpatialMeshSample[] = [];
  private readonly removedMeshIdsScratch: number[] = [];
  private readonly framePlanesScratch: SpatialPlaneSample[] = [];
  private readonly removedPlaneIdsScratch: number[] = [];
  private readonly frameHitsScratch: SpatialHitSample[] = [];
  private readonly sensorFrameScratch: SpatialSensorFrame;
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchVec = new THREE.Vector3();

  private readonly registry: SharedSpatialRegistry;
  private readonly host: QuestSpatialHost;

  constructor(registry: SharedSpatialRegistry, host: QuestSpatialHost) {
    this.registry = registry;
    this.host = host;
    this.sensorFrameScratch = {
      timestampMs: 0,
      cameraPose: this.camPoseScratch,
      cameraMatrix: this.viewerMatScratch,
      projMatrix: this.viewerProjScratch,
      planes: this.framePlanesScratch,
      removedPlaneIds: undefined,
      meshes: this.frameMeshesScratch,
      removedMeshIds: undefined,
      hits: this.frameHitsScratch,
      cpuDepth: null,
    };
  }

  public getMeshCount(): number {
    return this.xrMeshEntries.size;
  }

  public hasQuestNativeSpatialData(): boolean {
    return this.xrMeshEntries.size > 0 || this.registry.xrPlaneEntries.size > 0;
  }

  public hasQuestNativeFloorPlane(): boolean {
    for (const pEntry of this.registry.xrPlaneEntries.values()) {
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

  public setDebugWireframe(enabled: boolean): void {
    for (const entry of this.xrMeshEntries.values()) {
      entry.wireframeMesh.visible = enabled;
    }
  }

  public appendSurfaceRaycastTargets(out: THREE.Object3D[]): void {
    for (const entry of this.xrMeshEntries.values()) {
      if (HOPPABLE_LABELS.has(entry.label)) {
        out.push(entry.occlusionMesh);
      }
    }
  }

  public appendAerialRaycastTargets(out: THREE.Object3D[]): void {
    for (const entry of this.xrMeshEntries.values()) {
      if (entry.label !== 'floor' && entry.label !== 'ceiling') {
        out.push(entry.occlusionMesh);
      }
    }
  }

  public resetTimersAndIds(): void {
    this.xrMeshIds.clear();
    this.lastQuestHitSampleMs = 0;
    this.lastQuestBakeMs = 0;
  }

  public clearMeshes(): void {
    for (const entry of this.xrMeshEntries.values()) {
      this.host.occlusionGroup.remove(entry.occlusionMesh);
      this.host.occlusionGroup.remove(entry.wireframeMesh);
      entry.occlusionMesh.geometry.dispose();
    }
    this.xrMeshEntries.clear();
    this.xrMeshIds.clear();
  }

  private sampleQuestRay(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    src: XRHitTestSource,
    rayId: number,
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
      if (dist < 0.22 || dist > 4.5) return false;
      this.frameHitsScratch.push({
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
      return true;
    } catch {
      // Ignore transient hit-test frame errors
      return false;
    }
  }

  /**
   * Ingests Quest 3 `detectedMeshes`, `detectedPlanes`, and live depth-backed hit-test rays
   * into `SpatialMapper` and updates play-area floor bounds, occlusion slabs, and debug overlays.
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
    matrix4ToPose(this.viewerMatScratch, this.camPoseScratch);

    const frameMeshes = this.frameMeshesScratch;
    const removedMeshIds = this.removedMeshIdsScratch;
    const framePlanes = this.framePlanesScratch;
    const removedPlaneIds = this.removedPlaneIdsScratch;
    const frameHits = this.frameHitsScratch;
    frameMeshes.length = 0;
    removedMeshIds.length = 0;
    framePlanes.length = 0;
    removedPlaneIds.length = 0;
    frameHits.length = 0;
    let spatialChanged = false;

    // 1. Sync detected XR meshes (occlusion + world boxes + SpatialMeshSample deltas)
    if (meshes) {
      for (const [xrMesh, entry] of this.xrMeshEntries.entries()) {
        if (!meshes.has(xrMesh)) {
          this.host.occlusionGroup.remove(entry.occlusionMesh);
          this.host.occlusionGroup.remove(entry.wireframeMesh);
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
          mId = this.registry.allocEntityId();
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
            entry = this.createXrMeshEntry(geo, label, xrMesh.lastChangedTime);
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

    // 2. Sync detected XR planes independently via shared `syncDetectedXrPlanes`
    if (planes) {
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

    // 3. Sample 6–9 live Horizon Browser 40.4+ depth-backed hit-test rays at ~10 Hz
    const primaryHitSource = this.host.getHitTestSource();
    const probeSources = this.host.getProbeHitTestSources();
    if ((primaryHitSource || probeSources.length > 0) && nowMs - this.lastQuestHitSampleMs >= 100) {
      this.lastQuestHitSampleMs = nowMs;
      if (primaryHitSource && this.sampleQuestRay(frame, refSpace, primaryHitSource, 0)) {
        spatialChanged = true;
      }
      for (let i = 0; i < probeSources.length; i++) {
        if (this.sampleQuestRay(frame, refSpace, probeSources[i].source, i + 1)) {
          spatialChanged = true;
        }
      }
    }

    if (!spatialChanged && !this.host.traceRecorder.isRecording()) return;

    // 4. Finalize room bounds from floor planes / global mesh via pure-TS `pickBestQuestFloorPlane`
    const playArea = this.host.playArea;
    const nestX = this.host.getNestAnchorX();
    const nestZ = this.host.getNestAnchorZ();
    const bestFloorPlane = pickBestQuestFloorPlane(this.registry.xrPlaneEntries.values(), nestX, nestZ);

    let floorUpdated = false;
    if (bestFloorPlane) {
      playArea.centerX = (bestFloorPlane.minX + bestFloorPlane.maxX) * 0.5;
      playArea.centerZ = (bestFloorPlane.minZ + bestFloorPlane.maxZ) * 0.5;
      playArea.halfWidth = Math.max(1.2, Math.min(4.5, (bestFloorPlane.maxX - bestFloorPlane.minX) * 0.5));
      playArea.halfDepth = Math.max(1.2, Math.min(4.5, (bestFloorPlane.maxZ - bestFloorPlane.minZ) * 0.5));
      playArea.floorY = bestFloorPlane.minY;
      this.host.spatialMapper.grid.floorAnchorY = playArea.floorY;
      this.host.spatialMapper.grid.floorAnchorLocked = true;
      this.host.floorHitPlane.position.y = playArea.floorY;
      this.host.setTier('ar_room_scan');
      floorUpdated = true;
    }

    if (!floorUpdated) {
      for (const mEntry of this.xrMeshEntries.values()) {
        if (mEntry.label !== 'floor' && mEntry.label !== 'global mesh' && mEntry.label !== 'mesh') continue;
        if (!isFiniteBox(mEntry.worldBox)) continue;
        playArea.centerX = (mEntry.worldBox.min.x + mEntry.worldBox.max.x) * 0.5;
        playArea.centerZ = (mEntry.worldBox.min.z + mEntry.worldBox.max.z) * 0.5;
        playArea.halfWidth = Math.max(
          1.4,
          Math.min(4.5, (mEntry.worldBox.max.x - mEntry.worldBox.min.x) * 0.5),
        );
        playArea.halfDepth = Math.max(
          1.4,
          Math.min(4.5, (mEntry.worldBox.max.z - mEntry.worldBox.min.z) * 0.5),
        );
        if (mEntry.label === 'floor') {
          playArea.floorY = mEntry.worldBox.max.y;
          this.host.spatialMapper.grid.floorAnchorY = playArea.floorY;
          this.host.spatialMapper.grid.floorAnchorLocked = true;
          this.host.floorHitPlane.position.y = playArea.floorY;
        }
        this.host.setTier('ar_room_scan');
      }
    }

    // 5. Ingest into unified 12-strata SpatialMapper (and trace recorder if active)
    const sensorFrame = this.sensorFrameScratch;
    sensorFrame.timestampMs = nowMs;
    sensorFrame.removedPlaneIds = removedPlaneIds.length > 0 ? removedPlaneIds : undefined;
    sensorFrame.removedMeshIds = removedMeshIds.length > 0 ? removedMeshIds : undefined;
    this.host.spatialMapper.ingestFrame(sensorFrame, undefined, undefined, 0, extraExcludes);
    if (this.host.traceRecorder.isRecording()) {
      if (this.host.traceRecorder.pushFrame(sensorFrame)) {
        void this.host.traceRecorder.stopAndExport();
      }
    }

    // Bake at ~5 Hz (or immediately on plane/mesh geometry delta)
    const geometryDelta = framePlanes.length > 0 || frameMeshes.length > 0 || removedMeshIds.length > 0;
    if (!geometryDelta && nowMs - this.lastQuestBakeMs < 200) return;
    this.lastQuestBakeMs = nowMs;

    this.host.spatialMapper.bakeIntoPlayArea(playArea, nestX, nestZ, dinoX, dinoZ);
    if (playArea.wallClings.length === 0) {
      this.host.updatePlaypenFallbackWallClings();
    }
    this.host.rebuildTabletopOcclusionSlabs();

    if (
      this.host.getTier() !== 'ar_room_scan' &&
      (playArea.obstacles.length > 0 || playArea.blockedGrid !== null)
    ) {
      this.host.setTier('ar_room_scan');
    }
    if (this.host.isDebugWireframeEnabled()) {
      this.host.rebuildDebugOverlay();
    }
  }

  private createXrMeshEntry(
    geo: THREE.BufferGeometry,
    label: string,
    lastChangedTime: number,
  ): OcclusionMeshEntry {
    const occ = new THREE.Mesh(geo, this.host.occlusionMaterial);
    occ.renderOrder = -1; // CRITICAL: write room depth BEFORE dino & toys!
    occ.matrixAutoUpdate = false;
    occ.visible = SOLID_OCCLUSION_LABELS.has(label);

    const wire = new THREE.Mesh(geo, this.host.wireframeMaterial);
    wire.matrixAutoUpdate = false;
    wire.visible = this.host.isDebugWireframeEnabled();

    this.host.occlusionGroup.add(occ);
    this.host.occlusionGroup.add(wire);

    return {
      occlusionMesh: occ,
      wireframeMesh: wire,
      lastChangedTime,
      label,
      worldBox: new THREE.Box3(),
    };
  }
}
