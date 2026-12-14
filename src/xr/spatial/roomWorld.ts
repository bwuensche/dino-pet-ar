import * as THREE from 'three';
import {
  computeNestAnchorOffset,
  isFiniteNestPose,
  resolveNestAnchorPose,
  type NestPose3,
} from '../../core/spatial/nestAnchorPolicy.ts';
import {
  buildPlayAreaFromPhotoRoom,
  type PhotoRoomBuildResult,
  type PhotoRoomCalibration,
} from '../../core/spatial/photoRoomScanner.ts';
import {
  createDefaultPlaypen,
  expandPlayAreaToInclude,
  rebuildHopSurfaces,
  setPlayAreaNestZone,
  type RoomPlayArea,
} from '../../core/navigation/roomGraph.ts';
import type { SavedRoomScan } from '../../core/persistence/roomScanStore.ts';
import { SpatialMapper } from '../../core/spatial/spatialMapper.ts';
import type { ExclusionCircleXZ } from '../../core/spatial/strataGrid.ts';
import {
  buildPlaypenFallbackWallClings,
  evaluateReticleHit,
  ReticleStabilityFilter,
  SOLID_OCCLUSION_LABELS,
  type ReticleHitCandidate,
  type ReticleVec3,
  type RoomTier,
} from '../../core/spatial/spatialPolicy.ts';
import { pauseDepthSensingSafely, resumeDepthSensingSafely } from './androidDepthSampler.ts';
import { HandheldSpatialIngest, type HandheldScanStats } from './handheldSpatialIngest.ts';
import {
  buildDesktopMockPlayArea,
  buildDesktopMockRoom,
  disposeMockRoom,
  setMockRoomFallbackVisualsVisible,
  type MockRoomMeshes,
} from './mockRoomBuilder.ts';
import { QuestSpatialIngest } from './questSpatialIngest.ts';
import { RoomOcclusionAndShadows } from './roomOcclusionAndShadows.ts';
import { SpatialTraceRecorder } from './traceRecorder.ts';
import {
  XrSpatialFrameCollector,
  type XRAnchorLike,
  type XRFrameWithSpatial,
} from './xrSpatialFrameCollector.ts';

export { SOLID_OCCLUSION_LABELS, type RoomTier };

/**
 * Unified 3-tier spatial room facade:
 * - Tier 1 (`ar_room_scan`): Quest 3 `plane-detection` + `mesh-detection` via `QuestSpatialIngest`
 *   -> real floor bounds, invisible depth-mask furniture occlusion (`renderOrder = -1`), and HopSurfaces.
 * - Tier 2 (`ar_playpen` / `photo_playroom`): Android ARCore Guided Room Scan via `HandheldSpatialIngest`
 *   + Photo Playroom raycast/occlusion volumes + browser-saved scan alignment.
 * - Tier 3 (`desktop_mock_room`): Cozy Desktop 3D living room via `mockRoomBuilder`.
 */
export class RoomWorld {
  public readonly mockRoomGroup = new THREE.Group();
  public readonly occlusionGroup = new THREE.Group();
  public readonly shadowCatcherGroup: THREE.Group;
  public readonly debugOverlayGroup: THREE.Group;
  public readonly savedPreviewGroup: THREE.Group;
  public readonly tabletopOcclusionInst: THREE.InstancedMesh;
  public readonly occlusionMaterial: THREE.MeshBasicMaterial;
  public readonly reticle: THREE.Mesh;
  public readonly floorHitPlane: THREE.Mesh;
  public tier: RoomTier = 'desktop_mock_room';
  public playArea: RoomPlayArea;

  /** Unified pure-TS 12-strata 2.5D Bayesian occupancy grid + DDA ray carving + Rotating Calipers OBB mapper. */
  public readonly spatialMapper = new SpatialMapper({
    worldSizeM: 10.0,
    resM: 0.06,
    petRadiusM: 0.18,
    depthStrideX: 3,
    depthStrideY: 3,
  });
  public readonly traceRecorder = new SpatialTraceRecorder();

  private readonly mockMeshes: MockRoomMeshes;
  private readonly occlusionAndShadows = new RoomOcclusionAndShadows();
  private readonly frameCollector: XrSpatialFrameCollector;
  private readonly questIngest: QuestSpatialIngest;
  private readonly handheldIngest: HandheldSpatialIngest;

  private hitTestRequested = false;

  private readonly reticleFilter = new ReticleStabilityFilter();
  private readonly scratchHitCandidate: ReticleHitCandidate = { x: 0, y: 0, z: 0, normalY: 0 };
  private readonly scratchCamPos: ReticleVec3 = { x: 0, y: 0, z: 0 };
  private readonly scratchReticleOut: ReticleVec3 = { x: 0, y: 0, z: 0 };
  private readonly surfaceRaycastTargetsScratch: THREE.Object3D[] = [];
  private readonly aerialRaycastTargetsScratch: THREE.Object3D[] = [];
  private readonly scanSummaryScratch = {
    mode: '',
    obstacleCount: 0,
    hopSurfaceCount: 0,
    roostCount: 0,
    floorTileCount: 0,
    hasData: false,
    isQuestNative: false,
  };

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

  constructor(scene: THREE.Scene) {
    this.mockRoomGroup.name = 'desktop_mock_room';
    this.occlusionGroup.name = 'ar_occlusion_meshes';
    this.shadowCatcherGroup = this.occlusionAndShadows.shadowCatcherGroup;
    this.debugOverlayGroup = this.occlusionAndShadows.debugOverlayGroup;
    this.savedPreviewGroup = this.occlusionAndShadows.savedPreviewGroup;
    this.tabletopOcclusionInst = this.occlusionAndShadows.tabletopOcclusionInst;
    this.occlusionMaterial = this.occlusionAndShadows.occlusionMaterial;

    this.playArea = createDefaultPlaypen(0, 0, 0, 1.8);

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

    this.frameCollector = new XrSpatialFrameCollector(this.spatialMapper, this.traceRecorder);

    const getPlayArea = (): RoomPlayArea => this.playArea;
    const getNestAnchorX = (): number => this.nestAnchorX;
    const getNestAnchorZ = (): number => this.nestAnchorZ;
    const spatialHost = {
      get playArea(): RoomPlayArea {
        return getPlayArea();
      },
      get nestAnchorX(): number {
        return getNestAnchorX();
      },
      get nestAnchorZ(): number {
        return getNestAnchorZ();
      },
      occlusionGroup: this.occlusionGroup,
      occlusionMaterial: this.occlusionMaterial,
      wireframeMaterial: this.occlusionAndShadows.wireframeMaterial,
      getTier: () => this.tier,
      setTier: (tier: RoomTier) => {
        this.tier = tier;
      },
      isDebugWireframeEnabled: () => this.debugWireframe,
      setFloorY: (floorY: number) => {
        this.playArea.floorY = floorY;
        this.floorHitPlane.position.y = floorY;
      },
      onSpatialBaked: (rebuildFurnitureRays: boolean, dinoX?: number, dinoZ?: number) => {
        this.syncPostBakeVisuals(rebuildFurnitureRays, dinoX, dinoZ);
      },
    };

    this.questIngest = new QuestSpatialIngest(this.frameCollector, spatialHost);
    this.handheldIngest = new HandheldSpatialIngest(this.frameCollector, spatialHost);

    this.mockMeshes = buildDesktopMockRoom(this.mockRoomGroup);
    this.configureDesktopPlayArea();

    scene.add(this.mockRoomGroup);
    scene.add(this.occlusionGroup);
    scene.add(this.occlusionAndShadows.tabletopOcclusionGroup);
    scene.add(this.shadowCatcherGroup);
    scene.add(this.occlusionAndShadows.furnitureRayGroup);
    scene.add(this.debugOverlayGroup);
    scene.add(this.savedPreviewGroup);
  }

  /**
   * Hides fallback primitive visuals once the Cycles-baked `living_room.glb` finishes loading,
   * while keeping desktop hop/roost/wall collider meshes raycastable at zero draw-call cost!
   */
  public setMockRoomFallbackVisualsVisible(visible: boolean): void {
    setMockRoomFallbackVisualsVisible(this.mockRoomGroup, this.mockMeshes, visible);
  }

  public setShadowCatcherEnabled(enabled: boolean): void {
    this.occlusionAndShadows.setShadowCatcherEnabled(enabled);
  }

  public setShadowCatcherStyle(tintHex: number, opacity: number): void {
    this.occlusionAndShadows.setShadowCatcherStyle(tintHex, opacity);
  }

  public syncShadowCatcherCenter(x: number, floorY: number, z: number): void {
    this.occlusionAndShadows.syncShadowCatcherCenter(x, floorY, z, this.playArea.floorY);
  }

  public configureDesktopPlayArea(): void {
    this.clearNestAnchor();
    this.tier = 'desktop_mock_room';
    this.mockRoomGroup.visible = true;
    this.occlusionGroup.visible = false;
    this.occlusionAndShadows.tabletopOcclusionGroup.visible = false;
    this.shadowCatcherGroup.visible = false;
    this.reticle.visible = false;
    this.playArea = buildDesktopMockPlayArea(this.nestZoneBondLevel, this.nestZoneEnabled);
    this.floorHitPlane.position.y = 0;
    this.rebuildDebugOverlay();
  }

  public configureArMode(nestCenterX: number, nestCenterZ: number, floorY = 0): void {
    this.tier = 'ar_playpen';
    this.mockRoomGroup.visible = false;
    this.occlusionGroup.visible = true;
    this.occlusionAndShadows.tabletopOcclusionGroup.visible = true;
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
    this.updatePlaypenFallbackWallClings();
    rebuildHopSurfaces(this.playArea);
    this.rebuildTabletopOcclusionSlabs();
    this.floorHitPlane.position.set(nestCenterX, floorY, nestCenterZ);
    this.rebuildDebugOverlay();
  }

  /**
   * Configures Photo Playroom mode from a scanned/calibrated room photo:
   * hides the mock 3D room, builds clickable invisible furniture/wall raycast volumes,
   * enables tabletop & furniture depth-mask occlusion (`renderOrder = -1`),
   * and returns the computed `RoomPlayArea` & `nestPos`.
   */
  public configurePhotoPlayroom(calibration: PhotoRoomCalibration): PhotoRoomBuildResult {
    this.clearNestAnchor();
    const built = buildPlayAreaFromPhotoRoom(calibration);
    this.tier = 'photo_playroom';
    this.mockRoomGroup.visible = false;
    this.occlusionGroup.visible = false;
    this.occlusionAndShadows.tabletopOcclusionGroup.visible = true;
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

    this.occlusionAndShadows.buildPhotoPlayroomRayMeshes(this.playArea);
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
   * so roaming dinos smoothly curve around the nest at every Bond Level.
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

  /** Schedules a WebXR `XRAnchor` to be created on the very next live `XRFrame` at `(x, y, z)`. */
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
    return this.questIngest.hasQuestNativeFloorPlane();
  }

  /**
   * Creates any pending WebXR `XRAnchor` inside the live `XRFrame` and reads the tracked anchor
   * pose so the nest stays physically static on the real floor.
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
      if (this.frameCollector.hitTestSource) {
        try {
          const hitResults = frame.getHitTestResults(this.frameCollector.hitTestSource);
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

  private rebuildTabletopOcclusionSlabs(dinoX?: number, dinoZ?: number): void {
    this.occlusionAndShadows.rebuildTabletopOcclusionSlabs(
      this.tier,
      this.playArea,
      this.nestAnchorX,
      this.nestAnchorZ,
      dinoX,
      dinoZ,
    );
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
    return this.handheldIngest.hasHandheldScanData();
  }

  /** Locks or unlocks live floor obstacle accumulation. */
  public setNavigationMapLocked(locked: boolean): void {
    this.spatialMapper.navigationLocked = locked;
  }

  public isNavigationMapLocked(): boolean {
    return this.spatialMapper.navigationLocked;
  }

  /** Pins all currently confirmed handheld hit-scan cells so they persist for the entire AR session. */
  public pinHandheldScan(): number {
    return this.handheldIngest.pinHandheldScan();
  }

  /**
   * Repositions the AR nest & floor baseline while PRESERVING all ARCore planes and hit-scanned
   * furniture collected during an upfront Guided Room Scan.
   */
  public recenterArNestPreservingScan(nestCenterX: number, nestCenterZ: number, floorY: number): void {
    this.tier = 'ar_playpen';
    this.mockRoomGroup.visible = false;
    this.occlusionGroup.visible = true;
    this.occlusionAndShadows.tabletopOcclusionGroup.visible = true;
    this.shadowCatcherGroup.visible = true;
    this.syncShadowCatcherCenter(nestCenterX, floorY, nestCenterZ);
    this.nestAnchorX = nestCenterX;
    this.nestAnchorZ = nestCenterZ;

    if (Math.abs(floorY - this.playArea.floorY) > 0.005) {
      this.playArea.floorY = floorY;
    }

    this.spatialMapper.grid.floorAnchorY = floorY;
    this.spatialMapper.grid.floorAnchorLocked = true;
    this.spatialMapper.grid.clearNear(nestCenterX, nestCenterZ, 0.36);

    expandPlayAreaToInclude(this.playArea, nestCenterX, nestCenterZ, 2.2, 12);
    this.floorHitPlane.position.set(nestCenterX, floorY, nestCenterZ);
    this.handheldIngest.rebuildHandheldSpatialState(floorY, undefined, undefined, nestCenterX, nestCenterZ);
  }

  /** Exports all mapped obstacles, roosts, real wall clings, and confirmed depth cells in nest-local coordinates. */
  public exportLocalRoomScan(nestX: number, floorY: number, nestZ: number, nestYaw: number): SavedRoomScan {
    return this.handheldIngest.exportLocalRoomScan(nestX, floorY, nestZ, nestYaw);
  }

  /** Restores a browser-saved room scan aligned to the newly placed nest `(nestX, floorY, nestZ)` & `nestYaw`. */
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
    this.occlusionAndShadows.tabletopOcclusionGroup.visible = true;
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

    return this.handheldIngest.importSavedBaseline(scan, nestX, floorY, nestZ, nestYaw);
  }

  /** Clears any imported saved-room baseline in the active session (e.g. when switching rooms). */
  public clearSavedRoomBaseline(nestX: number, floorY: number, nestZ: number): void {
    const shouldRebuild = this.tier === 'ar_playpen' || this.tier === 'photo_playroom';
    this.handheldIngest.clearSavedRoomBaseline(shouldRebuild, nestX, floorY, nestZ);
  }

  /** Renders a translucent ghost wireframe of a browser-saved room anchored live to the floor placement reticle. */
  public updateSavedRoomPreview(
    scan: SavedRoomScan | null,
    nestX: number,
    floorY: number,
    nestZ: number,
    nestYaw: number,
  ): void {
    this.occlusionAndShadows.updateSavedRoomPreview(scan, nestX, floorY, nestZ, nestYaw);
  }

  public clearSavedRoomPreview(): void {
    this.occlusionAndShadows.clearSavedRoomPreview();
  }

  /** Returns true when Quest 3 OS Space Setup meshes or planes are actively providing room geometry. */
  public hasQuestNativeSpatialData(): boolean {
    return this.questIngest.hasQuestNativeSpatialData();
  }

  private clearHandheldSpatialCache(): void {
    this.handheldIngest.clearCache();
    this.occlusionAndShadows.clearFurnitureRayMeshes();
    this.spatialMapper.clear();
    this.frameCollector.clearPlaneIds();
    this.questIngest.resetTimersAndIds();
  }

  private syncPostBakeVisuals(rebuildFurnitureRays: boolean, dinoX?: number, dinoZ?: number): void {
    if (rebuildFurnitureRays) {
      this.occlusionAndShadows.rebuildScannedFurnitureRayMeshes(this.playArea);
    }
    if (this.playArea.wallClings.length === 0) {
      this.updatePlaypenFallbackWallClings();
    }
    this.rebuildTabletopOcclusionSlabs(dinoX, dinoZ);
    if (this.debugWireframe) {
      this.rebuildDebugOverlay();
    }
  }

  private updatePlaypenFallbackWallClings(): void {
    this.playArea.wallClings = buildPlaypenFallbackWallClings(this.playArea);
  }

  /** Keeps the invisible floor raycast plane centered beneath the player in large rooms. */
  public syncFloorHitPlaneCenter(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.floorHitPlane.position.set(x, this.playArea.floorY, z);
  }

  /** Expands the open AR playpen whenever a tablet user walks or taps outside the initial nest area. */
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
    this.questIngest.setDebugWireframe(enabled);
    if (enabled) {
      this.rebuildDebugOverlay();
    }
  }

  public isDebugWireframeEnabled(): boolean {
    return this.debugWireframe;
  }

  /** Returns all meshes valid for clicking/firefly raycasting (floor + elevated couch/table tops). */
  public getSurfaceRaycastTargets(): THREE.Object3D[] {
    const out = this.surfaceRaycastTargetsScratch;
    out.length = 0;
    if (this.tier === 'desktop_mock_room') {
      const hopMeshes = this.mockMeshes.desktopHopMeshes;
      for (let i = 0; i < hopMeshes.length; i++) out.push(hopMeshes[i]);
      out.push(this.floorHitPlane);
      return out;
    }
    this.questIngest.appendSurfaceRaycastTargets(out);
    this.occlusionAndShadows.appendFurnitureRaycastTargets(out);
    out.push(this.floorHitPlane);
    return out;
  }

  /** Returns extended spatial raycast targets for flying species (shelves, sofa backs & vertical walls/windows). */
  public getAerialRaycastTargets(): THREE.Object3D[] {
    const out = this.aerialRaycastTargetsScratch;
    out.length = 0;
    if (this.tier === 'desktop_mock_room') {
      const roostMeshes = this.mockMeshes.desktopRoostMeshes;
      const hopMeshes = this.mockMeshes.desktopHopMeshes;
      const wallMeshes = this.mockMeshes.desktopWallMeshes;
      for (let i = 0; i < roostMeshes.length; i++) out.push(roostMeshes[i]);
      for (let i = 0; i < hopMeshes.length; i++) out.push(hopMeshes[i]);
      for (let i = 0; i < wallMeshes.length; i++) out.push(wallMeshes[i]);
      out.push(this.floorHitPlane);
      return out;
    }
    this.questIngest.appendAerialRaycastTargets(out);
    this.occlusionAndShadows.appendFurnitureRaycastTargets(out);
    out.push(this.floorHitPlane);
    return out;
  }

  public async ensureHitTest(session: XRSession, enableMultiRayProbes = false): Promise<void> {
    if (this.hitTestRequested) return;
    this.hitTestRequested = true;
    if (typeof session.requestHitTestSource !== 'function') return;

    try {
      const viewerSpace = await session.requestReferenceSpace('viewer');
      let source: XRHitTestSource | undefined;
      try {
        source = await session.requestHitTestSource({ space: viewerSpace, entityTypes: ['plane'] });
      } catch {
        source = await session.requestHitTestSource({ space: viewerSpace });
      }
      this.frameCollector.hitTestSource = source ?? null;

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
            if (probe) this.frameCollector.probeHitTestSources.push({ source: probe, entityType });
          } catch {
            try {
              const probe = await session.requestHitTestSource({ space: viewerSpace, offsetRay: ray });
              if (probe) this.frameCollector.probeHitTestSources.push({ source: probe, entityType: 'plane' });
            } catch {
              // Device/browser may cap concurrent hit-test sources; gracefully keep whichever succeeded
            }
          }
        }
      }

      session.addEventListener('end', () => {
        this.cancelHitTestSources();
        this.reticle.visible = false;
        this.clearNestAnchor();
        this.clearXrMeshes();
      });
    } catch {
      this.frameCollector.hitTestSource = null;
    }
  }

  private cancelHitTestSources(): void {
    try {
      this.frameCollector.hitTestSource?.cancel();
    } catch {
      // ignore
    }
    this.frameCollector.hitTestSource = null;
    while (this.frameCollector.probeHitTestSources.length > 0) {
      try {
        this.frameCollector.probeHitTestSources.pop()?.source.cancel();
      } catch {
        // ignore
      }
    }
    this.hitTestRequested = false;
  }

  private clearXrMeshes(): void {
    this.questIngest.clearMeshes();
    this.frameCollector.clearPlanes();
    this.clearHandheldSpatialCache();
  }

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
    this.handheldIngest.updateHandheldSpatialData(
      frame,
      refSpace,
      dinoX,
      dinoZ,
      nestX,
      nestZ,
      calibrateFloor,
      fastScan,
      extraExcludes,
    );
  }

  public getHandheldScanStats(): HandheldScanStats {
    return this.handheldIngest.getHandheldScanStats();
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
    const out = this.scanSummaryScratch;
    if (this.tier === 'photo_playroom') {
      out.mode = 'Photo Room Scan';
      out.obstacleCount = this.playArea.obstacles.length;
      out.hopSurfaceCount = this.playArea.hopSurfaces.length;
      out.roostCount = this.playArea.highRoosts.length;
      out.floorTileCount = 0;
      out.hasData = true;
      out.isQuestNative = false;
      return out;
    }
    if (this.hasQuestNativeSpatialData() && this.tier === 'ar_room_scan') {
      out.mode = 'Quest Room Mesh';
      out.obstacleCount =
        this.playArea.obstacles.length + (this.playArea.blockedGrid ? this.questIngest.getMeshCount() : 0);
      out.hopSurfaceCount = this.playArea.hopSurfaces.length;
      out.roostCount = this.playArea.highRoosts.length;
      out.floorTileCount = 0;
      out.hasData = true;
      out.isQuestNative = true;
      return out;
    }
    const stats = this.getHandheldScanStats();
    const { handheldCpuDepthStreaming, handheldPlanesActive, handheldDepthActive } =
      this.handheldIngest.getStatusFlags();
    out.mode = handheldCpuDepthStreaming
      ? handheldPlanesActive
        ? 'CPU Depth + Planes'
        : 'ARCore CPU Depth'
      : handheldDepthActive && handheldPlanesActive
        ? 'Planes + Hit-Scan'
        : handheldPlanesActive
          ? 'ARCore Planes'
          : handheldDepthActive
            ? 'Hit-Scan'
            : 'Scanning… look around furniture';
    out.obstacleCount = stats.obstacleCount;
    out.hopSurfaceCount = stats.hopSurfaceCount;
    out.roostCount = stats.roostCount;
    out.floorTileCount = stats.floorTileCount;
    out.hasData = stats.hasData;
    out.isQuestNative = false;
    return out;
  }

  public getHandheldSpatialSummary(): string {
    const s = this.getSpatialScanSummary();
    return `${s.mode} • ${s.obstacleCount} obstacles • ${s.hopSurfaceCount} hop surfaces`;
  }

  public updateArSpatialData(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    extraExcludes?: ReadonlyArray<ExclusionCircleXZ>,
    dinoX?: number,
    dinoZ?: number,
  ): void {
    this.questIngest.updateArSpatialData(frame, refSpace, extraExcludes, dinoX, dinoZ);
  }

  private rebuildDebugOverlay(): void {
    this.occlusionAndShadows.rebuildDebugOverlay(this.playArea, this.spatialMapper.grid);
  }

  public resetReticleCache(): void {
    this.reticle.visible = false;
    this.reticleFilter.reset();
  }

  public updateArHitTest(frame: XRFrame, refSpace: XRReferenceSpace, showReticle: boolean): boolean {
    if (!this.frameCollector.hitTestSource || !showReticle) {
      this.reticle.visible = false;
      this.reticleFilter.markMissed();
      return false;
    }

    const results = frame.getHitTestResults(this.frameCollector.hitTestSource);
    if (results.length > 0) {
      const viewerPose = frame.getViewerPose(refSpace);
      let camPos: ReticleVec3 | null = null;
      if (viewerPose) {
        const cp = viewerPose.transform.position;
        this.scratchCamPos.x = cp.x;
        this.scratchCamPos.y = cp.y;
        this.scratchCamPos.z = cp.z;
        camPos = this.scratchCamPos;
      }

      let chosenMatrix: Float32Array | null = null;
      let fallbackMatrix: Float32Array | null = null;

      for (let i = 0; i < results.length; i++) {
        const pose = results[i].getPose(refSpace);
        if (!pose) continue;
        const m = pose.transform.matrix;
        this.scratchHitCandidate.x = m[12];
        this.scratchHitCandidate.y = m[13];
        this.scratchHitCandidate.z = m[14];
        this.scratchHitCandidate.normalY = m[5];

        const grade = evaluateReticleHit(this.scratchHitCandidate, camPos);
        if (grade === 'primary') {
          chosenMatrix = m;
          break;
        }
        if (grade === 'fallback' && !fallbackMatrix) {
          fallbackMatrix = m;
        }
      }

      const best = chosenMatrix ?? fallbackMatrix;
      if (best) {
        this.reticle.visible = true;
        this.reticle.matrix.fromArray(best);
        this.reticleFilter.recordValidHit(best[12], best[13], best[14], performance.now());
        return true;
      }
    }

    this.reticle.visible = false;
    this.reticleFilter.markMissed();
    return false;
  }

  /** Positions the floor placement reticle manually (used by iOS/iPadOS Camera AR mode). */
  public setManualReticlePosition(x: number, y: number, z: number, visible: boolean): void {
    if (visible && this.reticleFilter.recordValidHit(x, y, z, performance.now())) {
      this.reticle.visible = true;
      this.reticle.matrix.makeTranslation(x, y, z);
    } else {
      this.reticle.visible = false;
      this.reticleFilter.markMissed();
    }
  }

  public getReticlePosition(out: THREE.Vector3): boolean {
    if (!this.reticleFilter.resolvePosition(performance.now(), this.scratchReticleOut)) {
      return false;
    }
    out.set(this.scratchReticleOut.x, this.scratchReticleOut.y, this.scratchReticleOut.z);
    return true;
  }

  /** Releases all GPU geometries, materials, InstancedMesh buffers, and active XR anchors. */
  public dispose(): void {
    this.cancelHitTestSources();
    this.clearNestAnchor();
    this.clearXrMeshes();
    this.occlusionAndShadows.dispose();
    disposeMockRoom(this.mockRoomGroup);

    this.floorHitPlane.geometry.dispose();
    if (Array.isArray(this.floorHitPlane.material)) {
      for (const m of this.floorHitPlane.material) m.dispose();
    } else {
      this.floorHitPlane.material.dispose();
    }

    this.reticle.geometry.dispose();
    if (Array.isArray(this.reticle.material)) {
      for (const m of this.reticle.material) m.dispose();
    } else {
      this.reticle.material.dispose();
    }
  }
}
