import * as THREE from 'three';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
import { matrix4ToPose, type SpatialMeshSample } from '../../core/spatial/sensorFrame.ts';
import type { ExclusionCircleXZ } from '../../core/spatial/strataGrid.ts';
import {
  HOPPABLE_LABELS,
  pickBestQuestFloorPlane,
  SOLID_OCCLUSION_LABELS,
  type RoomTier,
} from '../../core/spatial/spatialPolicy.ts';
import {
  isFiniteBox,
  type XRDetectedMesh,
  type XRFrameWithSpatial,
  type XrSpatialFrameCollector,
} from './xrSpatialFrameCollector.ts';

export interface OcclusionMeshEntry {
  occlusionMesh: THREE.Mesh;
  wireframeMesh: THREE.Mesh;
  lastChangedTime: number;
  label: string;
  worldBox: THREE.Box3;
}

export interface SpatialRoomHost {
  readonly playArea: RoomPlayArea;
  readonly nestAnchorX: number;
  readonly nestAnchorZ: number;
  setFloorY(floorY: number): void;
  onSpatialBaked(rebuildFurnitureRays: boolean, dinoX?: number, dinoZ?: number): void;
}

export interface QuestSpatialHost extends SpatialRoomHost {
  readonly occlusionGroup: THREE.Group;
  readonly occlusionMaterial: THREE.MeshBasicMaterial;
  readonly wireframeMaterial: THREE.MeshBasicMaterial;
  getTier(): RoomTier;
  setTier(tier: RoomTier): void;
  isDebugWireframeEnabled(): boolean;
}

/**
 * Meta Quest 3 spatial ingestion pipeline:
 * - Consumes `plane-detection`, `mesh-detection` (semantic volumes + `'global mesh'`), and
 *   Horizon Browser 40.4+ depth-backed hit-test rays via shared `XrSpatialFrameCollector`.
 * - Maintains depth-only solid-furniture occlusion meshes (`renderOrder = -1`, gated by
 *   `SOLID_OCCLUSION_LABELS`) and debug wireframes.
 * - Routes geometry deltas into the pure-TS 12-strata `SpatialMapper`.
 */
export class QuestSpatialIngest {
  private readonly xrMeshEntries = new Map<XRDetectedMesh, OcclusionMeshEntry>();
  private readonly xrMeshIds = new Map<XRDetectedMesh, number>();
  private lastQuestHitSampleMs = 0;
  private lastQuestBakeMs = 0;
  private lastGeometryDeltaMs = 0;
  private hasInitialGeometryBake = false;
  private pendingBake = false;

  private readonly frameMeshesScratch: SpatialMeshSample[] = [];
  private readonly removedMeshIdsScratch: number[] = [];

  private readonly collector: XrSpatialFrameCollector;
  private readonly host: QuestSpatialHost;

  constructor(collector: XrSpatialFrameCollector, host: QuestSpatialHost) {
    this.collector = collector;
    this.host = host;
  }

  public getMeshCount(): number {
    return this.xrMeshEntries.size;
  }

  public hasQuestNativeSpatialData(): boolean {
    return this.xrMeshEntries.size > 0 || this.collector.xrPlaneEntries.size > 0;
  }

  public hasQuestNativeFloorPlane(): boolean {
    for (const pEntry of this.collector.xrPlaneEntries.values()) {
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
    this.lastGeometryDeltaMs = 0;
    this.hasInitialGeometryBake = false;
    this.pendingBake = false;
  }

  public clearMeshes(): void {
    for (const entry of this.xrMeshEntries.values()) {
      this.host.occlusionGroup.remove(entry.occlusionMesh);
      this.host.occlusionGroup.remove(entry.wireframeMesh);
      entry.occlusionMesh.geometry.dispose();
    }
    this.xrMeshEntries.clear();
    this.xrMeshIds.clear();
    this.lastGeometryDeltaMs = 0;
    this.hasInitialGeometryBake = false;
    this.pendingBake = false;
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
    this.collector.beginFrame(frame, refSpace);

    const frameMeshes = this.frameMeshesScratch;
    const removedMeshIds = this.removedMeshIdsScratch;
    frameMeshes.length = 0;
    removedMeshIds.length = 0;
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
          mId = this.collector.allocEntityId();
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

        this.collector.scratchMat.fromArray(pose.transform.matrix);
        entry.occlusionMesh.matrix.copy(this.collector.scratchMat);
        entry.wireframeMesh.matrix.copy(this.collector.scratchMat);
        entry.occlusionMesh.matrixWorldNeedsUpdate = true;
        entry.wireframeMesh.matrixWorldNeedsUpdate = true;

        if (entry.occlusionMesh.geometry.boundingBox) {
          entry.worldBox
            .copy(entry.occlusionMesh.geometry.boundingBox)
            .applyMatrix4(this.collector.scratchMat);
        }
      }
    }

    // 2. Sync detected XR planes via shared `XrSpatialFrameCollector`
    if (this.collector.syncPlanes(planes, frame, refSpace)) {
      spatialChanged = true;
    }

    // 3. Sample 6–9 live Horizon Browser 40.4+ depth-backed hit-test rays at ~10 Hz
    //    Pause continuous polling once OS Space Setup meshes are ingested and settled (>= 3 s with no geometry delta)
    //    so Quest 3 doesn't burn CPU on forever 5 Hz bakes during normal gameplay!
    const geometryDelta =
      this.collector.hasPlaneDelta() || frameMeshes.length > 0 || removedMeshIds.length > 0;
    if (geometryDelta) {
      this.lastGeometryDeltaMs = nowMs;
    }
    const meshesSettled =
      !this.pendingBake &&
      this.xrMeshEntries.size > 0 &&
      this.hasInitialGeometryBake &&
      this.lastGeometryDeltaMs > 0 &&
      nowMs - this.lastGeometryDeltaMs >= 3000;

    const primaryHitSource = this.collector.hitTestSource;
    const probeSources = this.collector.probeHitTestSources;
    if (
      !meshesSettled &&
      (primaryHitSource || probeSources.length > 0) &&
      nowMs - this.lastQuestHitSampleMs >= 100
    ) {
      this.lastQuestHitSampleMs = nowMs;
      if (primaryHitSource && this.collector.sampleHitTestRay(frame, refSpace, primaryHitSource, 0, 'mesh')) {
        spatialChanged = true;
      }
      for (let i = 0; i < probeSources.length; i++) {
        if (this.collector.sampleHitTestRay(frame, refSpace, probeSources[i].source, i + 1, 'mesh')) {
          spatialChanged = true;
        }
      }
    }

    if (spatialChanged) {
      this.pendingBake = true;
    }

    if (!spatialChanged && !this.pendingBake && !this.collector.traceRecorder.isRecording()) return;

    // 4. Finalize room bounds from floor planes / global mesh via pure-TS `pickBestQuestFloorPlane`
    const playArea = this.host.playArea;
    const nestX = this.host.nestAnchorX;
    const nestZ = this.host.nestAnchorZ;
    const bestFloorPlane = pickBestQuestFloorPlane(this.collector.xrPlaneEntries.values(), nestX, nestZ);

    let floorUpdated = false;
    if (bestFloorPlane) {
      playArea.centerX = (bestFloorPlane.minX + bestFloorPlane.maxX) * 0.5;
      playArea.centerZ = (bestFloorPlane.minZ + bestFloorPlane.maxZ) * 0.5;
      playArea.halfWidth = Math.max(1.2, Math.min(4.5, (bestFloorPlane.maxX - bestFloorPlane.minX) * 0.5));
      playArea.halfDepth = Math.max(1.2, Math.min(4.5, (bestFloorPlane.maxZ - bestFloorPlane.minZ) * 0.5));
      this.host.setFloorY(bestFloorPlane.minY);
      this.collector.spatialMapper.grid.floorAnchorY = bestFloorPlane.minY;
      this.collector.spatialMapper.grid.floorAnchorLocked = true;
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
          this.host.setFloorY(mEntry.worldBox.max.y);
          this.collector.spatialMapper.grid.floorAnchorY = mEntry.worldBox.max.y;
          this.collector.spatialMapper.grid.floorAnchorLocked = true;
        }
        this.host.setTier('ar_room_scan');
      }
    }

    // 5. Ingest into unified 12-strata SpatialMapper (and trace recorder if active)
    if (spatialChanged || this.collector.traceRecorder.isRecording()) {
      this.collector.ingestAndRecord({
        timestampMs: nowMs,
        meshes: frameMeshes,
        removedMeshIds,
        extraExcludes,
      });
    }

    // Bake immediately on first geometry delta, then throttle consecutive bakes to ~5–6 Hz
    // (pendingBake ensures throttled geometry/hit deltas are never dropped on subsequent frames)
    const minBakeIntervalMs = geometryDelta && this.hasInitialGeometryBake ? 160 : 200;
    if (this.hasInitialGeometryBake && nowMs - this.lastQuestBakeMs < minBakeIntervalMs) return;
    if (!geometryDelta && !this.pendingBake && nowMs - this.lastQuestBakeMs < 200) return;
    this.lastQuestBakeMs = nowMs;
    this.pendingBake = false;
    if (geometryDelta || this.xrMeshEntries.size > 0) {
      this.hasInitialGeometryBake = true;
    }

    this.collector.spatialMapper.bakeIntoPlayArea(playArea, nestX, nestZ, dinoX, dinoZ);
    if (
      this.host.getTier() !== 'ar_room_scan' &&
      (playArea.obstacles.length > 0 || playArea.blockedGrid !== null)
    ) {
      this.host.setTier('ar_room_scan');
    }
    this.host.onSpatialBaked(false);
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
