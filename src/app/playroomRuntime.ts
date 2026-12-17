/**
 * Canonical Playroom Runtime Port Contracts (`src/app/playroomRuntime.ts`).
 *
 * Leaf contract module for `src/app/` (imports ONLY from `three`, `src/core/*`, `src/render/*`,
 * `src/ui/*`, and `src/xr/*` — zero sibling imports from `src/app/*`, guaranteeing a flat,
 * cycle-free orchestration DAG).
 *
 * Defines:
 *  - The single canonical `CompanionSlot` & `CompanionZoneHit` types (replacing 4 duplicate variants)
 *  - Cohesive, narrow typed runtime port slices (`RenderContextPort`, `WorldSubsystemsPort`,
 *    `LivingRoomPort`, `ArHardwarePort`, `ScreenOverlaysPort`, `SessionPort`, `CompanionPoolPort`,
 *    `BandJamPort`, `PlayroomActionsPort`, `WorldHotspotPort`, `XrInteractionsPort`,
 *    `InputDirectorPort`, `BrainEventRouterPort`)
 *  - `PlayroomRuntime` & `createPlayroomRuntime()` so `src/main.ts` wires controllers directly
 *    without flattened `getBindings()` closure bags.
 */

import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type {
  BrainEvent,
  BrainSnapshot,
  DinoClipName,
  HandPerchSide,
  PetBrain,
  PetZone,
} from '../core/brain/petBrain.ts';
import type { TrickId } from '../core/domain/petState.ts';
import type { CostumeSetId, WearableId } from '../core/domain/wearables.ts';
import type { SpeciesId } from '../core/domain/species.ts';
import type { CameraBasis } from '../core/hud/offscreenIndicator.ts';
import type {
  GimmickCoordinator,
  GimmickId,
  GimmickTransitionContext,
} from '../core/gameplay/gimmickCoordinator.ts';
import type { LivingRoomController } from '../core/gameplay/livingRoom.ts';
import type { NestHotspotKind, NestInteractionController } from '../core/gameplay/nestInteractions.ts';
import type { PlaydateDirector, PlaydateMember } from '../core/gameplay/playdateDirector.ts';
import type { CelebrationToastOptions, DesktopTool } from '../core/hud/kidMenu.ts';
import type { HeldItemState } from '../core/input/xrHeldItem.ts';
import type { SavedPhotoRoom, SavedPhotoRoomLibrary } from '../core/persistence/photoRoomStore.ts';
import type { PetRosterSave, StorageLike } from '../core/persistence/saveStore.ts';
import type { PlaySessionMode } from '../core/platform/sessionState.ts';
import type { BubblePopEvent } from '../core/sims/bubbleSim.ts';
import type { PlayroomToySims } from '../core/sims/playroomToysSim.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import type { DinoActor } from '../render/dino/dinoActor.ts';
import type { EggNestActor } from '../render/scene/eggNestActor.ts';
import type { SceneLightingRig } from '../render/scene/lightingRig.ts';
import type { LivingRoomActor } from '../render/scene/livingRoomActor.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';
import type { BubbleRenderer } from '../render/toys/bubbleRenderer.ts';
import type { SnowballRenderer } from '../render/toys/snowballRenderer.ts';
import type { ToyManager } from '../render/toys/toyManager.ts';
import type { QuickRing3D } from '../render/xrUi/quickRing3D.ts';
import type { RoomScanPanel3D } from '../render/xrUi/roomScanPanel3D.ts';
import type { ThoughtBubble3D } from '../render/xrUi/thoughtBubble3D.ts';
import type { EntryScreen } from '../ui/entryScreen.ts';
import type { PhotoPlayroomModal } from '../ui/photoPlayroomModal.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import type { ScreenOverlays } from '../ui/screenOverlays.ts';
import type { StampCardModal } from '../ui/stampCardModal.ts';
import type { XrInputAdapter } from '../xr/inputAdapter.ts';
import type { CameraArSession } from '../xr/sessions/cameraArSession.ts';
import type { PhotoPlayroomSession } from '../xr/sessions/photoPlayroomSession.ts';
import type { XrLightEstimator } from '../xr/sessions/xrLightEstimator.ts';
import type { RoomWorld } from '../xr/spatial/roomWorld.ts';

export const BUBBLE_RAINBOW_COLORS = [0x9bf6ff, 0xffc6ff, 0xfdffb6, 0xa0c4ff, 0xffffff];

/** Canonical live companion instance pairing one pure-TS `PetBrain`, one `DinoActor`, and its `ThoughtBubble3D`. */
export interface CompanionSlot {
  speciesId: SpeciesId;
  brain: PetBrain;
  actor: DinoActor;
  thoughtBubble: ThoughtBubble3D;
  lastSnapshot: BrainSnapshot | null;
}

/** Zero-GC ray/point hit result pairing a `CompanionSlot` with its anatomical `PetZone`. */
export interface CompanionZoneHit {
  slot: CompanionSlot;
  zone: PetZone;
}

export type HeldItem = Readonly<HeldItemState> | null;
export type HudActionSource = 'desktop' | 'tablet';
export type TapSurfaceMode = 'desktop' | 'tablet';

export interface DesktopPerchHandRig {
  readonly group: THREE.Group;
  readonly halo: THREE.Object3D;
}

export interface PerchAndSparGuides {
  readonly arRightPerchRing: THREE.Mesh;
  readonly arLeftPerchRing: THREE.Mesh;
  readonly arSparShieldRing: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly desktopRightHand: DesktopPerchHandRig;
  readonly desktopLeftHand: DesktopPerchHandRig;
}

export function createPerchAndSparGuides(scene: THREE.Scene): PerchAndSparGuides {
  const makeArPerchRing = (): THREE.Mesh => {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.032, 0.044, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf4c97a,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    scene.add(m);
    return m;
  };
  const arRightPerchRing = makeArPerchRing();
  const arLeftPerchRing = makeArPerchRing();

  const arSparShieldRing = new THREE.Mesh(
    new THREE.RingGeometry(0.042, 0.058, 32),
    new THREE.MeshBasicMaterial({
      color: 0xe8835b,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  arSparShieldRing.visible = false;
  scene.add(arSparShieldRing);

  const makeDesktopPerchHand = (name: string, x: number, y: number, z: number): DesktopPerchHandRig => {
    const group = new THREE.Group();
    group.name = name;
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.72, metalness: 0.05 });
    const palmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.12), gloveMat);
    palmMesh.position.set(0, -0.014, 0);
    const wristMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.14, 14), gloveMat);
    wristMesh.rotation.x = Math.PI * 0.5;
    wristMesh.position.set(0, -0.016, 0.11);
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.052, 0.064, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf4c97a,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(0, 0.004, 0);
    group.add(palmMesh, wristMesh, halo);
    group.position.set(x, y, z);
    group.visible = false;
    scene.add(group);
    return { group, halo };
  };

  return {
    arRightPerchRing,
    arLeftPerchRing,
    arSparShieldRing,
    desktopRightHand: makeDesktopPerchHand('desktop_virtual_perch_hand_right', 0.38, 0.9, 0.48),
    desktopLeftHand: makeDesktopPerchHand('desktop_virtual_perch_hand_left', -0.42, 0.9, 0.48),
  };
}

export interface ShowcaseFrameState {
  clip: DinoClipName;
  clipNonce: number;
  hoverLift: number;
  isPteroHover: boolean;
}

// ---- Narrow Hardware / Scene Subsystem Port Slices ----

export interface RenderContextPort {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly container: HTMLElement;
  readonly desktopBg: THREE.Color;
  readonly storage: StorageLike | null;
}

export interface WorldSubsystemsPort {
  readonly roomWorld: RoomWorld;
  readonly eggNest: EggNestActor;
  readonly nestInteractions: NestInteractionController;
  readonly toys: ToyManager;
  readonly toySims: PlayroomToySims;
  readonly bubbleRenderer: BubbleRenderer;
  readonly snowballRenderer: SnowballRenderer;
  readonly particles: ParticlePool;
  readonly audio: AudioEngine;
  readonly playdateDirector: PlaydateDirector;
  readonly nestPos: { x: number; y: number; z: number };
  readonly playerHeadWorld: THREE.Vector3;
  readonly isWinterSeasonActive: () => boolean;
}

export interface LivingRoomPort {
  readonly livingRoomActor: LivingRoomActor;
  readonly livingRoomController: LivingRoomController;
}

export interface ArHardwarePort {
  readonly lightingRig: SceneLightingRig;
  readonly quickRing: QuickRing3D;
  readonly roomScanPanel3D: RoomScanPanel3D;
  readonly xrInput: XrInputAdapter;
  readonly xrLightEstimator: XrLightEstimator;
  readonly cameraAr: CameraArSession;
  readonly photoPlayroom: PhotoPlayroomSession;
  readonly guides: PerchAndSparGuides;
}

export type ScreenOverlaysPort = Pick<ScreenOverlays, 'triggerPhotoFlash' | 'triggerFrostEdgeSplash'>;

// ---- Narrow Orchestrator Port Slices (implemented directly by src/app/ controllers) ----

export interface SessionPort {
  getMode(): PlaySessionMode;
  isActivePlay(): boolean;
  isMenuShowcaseActive(): boolean;
  isWebXrActive(): boolean;
  isLiveAr(): boolean;
  isQuestXrActive(): boolean;
  isHandheldXrActive(): boolean;
  isDesktopInteractive(): boolean;
  isHandheldOverlayActive(): boolean;
  hasInteractive2dHud(): boolean;
  isTouchLivingRoom(): boolean;
  isCameraArActive(): boolean;
  isPhotoPlayroomActive(): boolean;
  isDesktopPhotoBackdropActive(): boolean;
  is3DLivingRoomVisible(): boolean;
  usesPhotoBackdrop(): boolean;
  isLockingFloorForScan(): boolean;
  isTabletScanningRoom(): boolean;
  isQuestScanningRoom(): boolean;
  isTabletPlacingNest(): boolean;
  setTabletPlacingNest(placing: boolean): void;
  isArNestPlaced(): boolean;
  shouldHideEntitiesForPlacement(): boolean;
  canOfferScreenPerch(): boolean;
  isScreenPerchOffered(): boolean;
  syncScreenPerchOffer(offered: boolean): void;
  hasXrOrientationMismatch(): boolean;
  hasUnappliedSavedRoom(): boolean;
  getSavedPhotoRoom(): SavedPhotoRoom | null;
  syncPhotoRoomLibraryState(nextLib: SavedPhotoRoomLibrary): void;
  getQuestPanelPokeLockUntilMs(): number;
  getActiveTabletCamera(): THREE.PerspectiveCamera;
  getActiveCameraBasis(
    outPos: THREE.Vector3,
    outFwd: THREE.Vector3,
    outRight: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void;
  cycleRoomTimeOfDay(): void;
  triggerMenuShowcaseGreet(withSound: boolean): void;
  handleShowcaseSpeciesChanged(): void;
  stepShowcaseFrame(dt: number, speciesId: SpeciesId, nowMs: number, out: ShowcaseFrameState): void;
  stepXrFrame(
    xrFrame: XRFrame,
    refSpace: XRReferenceSpace,
    dt: number,
    playerHeadWorld: THREE.Vector3,
  ): 'quest' | 'handheld' | 'none';
  confirmTabletNestPlacement(): void;
  confirmOrDismissTabletNestPlacement(): void;
  toggleTabletMoveNest(): void;
  finishTabletRoomScan(): void;
  toggleRoomDebugWireframe(fromTablet?: boolean): boolean;
  clearSavedRoomData(fromTablet?: boolean): void;
  openPhotoPlayroomModal(autoOpenCamera?: boolean): void;
  toggleTabletPhotoBackdrop(): boolean;
  toggleDesktopPhotoBackdrop(): boolean;
  snapCameraToPhotoPlayroom(): void;
  exitActivePlaySession(): void;
  exitPlayToMenu(opts?: { resetCameraFov?: boolean; clearXrDebug?: boolean }): void;
  placeQuestNestAtReticle(reticle: THREE.Vector3): void;
  finishQuestRoomScan(): void;
  markQuestEggAnchorPlaced(): void;
  restoreDefaultLighting(arFallback?: boolean, immediate?: boolean): void;
  syncLivingRoomHudState(): void;
}

export interface CompanionPoolPort {
  readonly roster: PetRosterSave;
  readonly brain: PetBrain;
  readonly actor: DinoActor;
  readonly companions: ReadonlyMap<SpeciesId, CompanionSlot>;
  readonly activeSlots: readonly CompanionSlot[];
  readonly activeMembers: readonly PlaydateMember[];
  getActiveSlotBySpecies(sid: SpeciesId): CompanionSlot | null;
  findByPoint(worldPoint: THREE.Vector3, out?: CompanionZoneHit): CompanionZoneHit | null;
  findByPetRay(rc: THREE.Raycaster, out?: CompanionZoneHit): CompanionZoneHit | null;
  findByHitRay(rc: THREE.Raycaster): CompanionSlot | null;
  isPlaydateActive(): boolean;
  getGimmickCtx(): GimmickTransitionContext;
  focusLeadSpecies(sid: SpeciesId, pulseHalo?: boolean): void;
  switchSpecies(nextId: SpeciesId): Promise<void>;
  togglePlaydateMode(): Promise<boolean>;
  togglePlaydateMemberInRoom(speciesId: SpeciesId): Promise<void>;
  inviteAllPlaydateFriends(): Promise<void>;
  setSoloPlaydateMode(): Promise<void>;
  triggerPartyChorus(): void;
  triggerPicnicScatter(originOverride?: THREE.Vector3): void;
  triggerGatherPose(): void;
  captureGroupPhoto(): void;
  callDinosToBedtime(): void;
  resetEgg(targetSpeciesId?: SpeciesId): void;
  syncActiveCompanions(): Promise<void>;
  syncBondVisuals(): void;
  syncPlaydateUi(): void;
  syncCalendarNow(now?: Date): void;
  persistActiveRoster(): void;
}

export interface BandJamPort {
  isActive(): boolean;
  trigger(holdPositionOverride?: THREE.Vector3): void;
  hitBeat(soloSpeciesId?: SpeciesId | null): void;
  stop(playFinale: boolean): void;
  stepFrame(dt: number): void;
  dispose(): void;
}

export interface PlayroomActionsPort {
  isDesktopRightHandOffered(): boolean;
  isDesktopLeftHandOffered(): boolean;
  clearDesktopHandPerchOffers(): void;
  clearHandPerchOffersState(): void;
  toggleDesktopHandPerch(side: HandPerchSide): boolean;
  triggerDesktopClapRecall(source?: HudActionSource): void;
  spawnDesktopThermal(): void;
  spawnDesktopHoops(): void;
  triggerDesktopGroom(fromTablet?: boolean): void;
  triggerDesktopHighRoost(fromTablet?: boolean): void;
  triggerDesktopWallCling(fromTablet?: boolean): void;
  triggerPlaySparAction(): void;
  spawnMelonBowlingAction(): void;
  triggerBrachioTablePeekAction(): void;
  triggerBrachioNeckHugAction(): void;
  triggerBrachioStompDanceAction(): void;
  toggleXylophoneAction(customPos?: THREE.Vector3): void;
  triggerToyBasketAction(customPos?: THREE.Vector3): void;
  strikeXylophoneBar(barIndex: number): boolean;
  stepPlayroomToysWithFeedback(dt: number, carrierMouth: THREE.Vector3, carrierTalon: THREE.Vector3): void;
  triggerTrickAction(trickId: TrickId, source: HudActionSource): void;
  toggleWearableAction(wearableId: WearableId, source: HudActionSource): void;
  toggleCostumeSetAction(setId: CostumeSetId, source: HudActionSource): void;
  clearWearablesAction(source: HudActionSource): void;
  selectDesktopTool(tool: DesktopTool): void;
  applySelectedTool(tool: DesktopTool): void;
  spawnTabletThermal(): void;
  popBubbleWithJuice(ev: BubblePopEvent, streak?: number): void;
  spawnBubbleFountain(
    x: number,
    y: number,
    z: number,
    count?: number,
    dirX?: number,
    dirY?: number,
    dirZ?: number,
    playSound?: boolean,
  ): void;
  triggerFrostEdgeSplash(): void;
  pulseBondBar(): void;
  showBondToast(msg: string, durationMs?: number, opts?: CelebrationToastOptions): void;
  updateHintForState(): void;
  updateTabletHint(): void;
}

export interface WorldHotspotPort {
  activateNestHotspot(kind: NestHotspotKind, index: number): boolean;
  hitsNestCushionByRay(ray: THREE.Raycaster): boolean;
  tryInteractNestCushionByRay(ray: THREE.Raycaster): boolean;
  tryInteractNestByRay(ray: THREE.Raycaster): boolean;
  tryInteractToyBasketByRay(ray: THREE.Raycaster): boolean;
  tryInteractToyBasketByPoint(worldPoint: THREE.Vector3): boolean;
  tryInteractLivingRoomByRay(ray: THREE.Raycaster): boolean;
}

export interface XrInteractionsPort {
  getHeldItem(): HeldItem;
  isHoldingGimmick(id: GimmickId): boolean;
  clearHeldItem(): void;
  clearHeldItemForGimmick(id: GimmickId): void;
  processFrame(frame: XRFrame, refSpace: XRReferenceSpace, dt: number): void;
}

export interface InputDirectorPort {
  clearTugDragState(): void;
  handleTugPlayerRelease(): void;
  stepPettingStrokes(dt: number, nowMs: number): void;
  resolveTabletFloorPoint(
    hits: THREE.Intersection[],
    out: THREE.Vector3,
    fallbackDist?: number,
    rayDir?: THREE.Vector3,
  ): THREE.Vector3;
}

export interface BrainEventRouterPort {
  dispatch(slot: CompanionSlot, events: readonly BrainEvent[]): void;
}

// ---- Composed PlayroomRuntime Container ----

export interface PlayroomRuntimeBase {
  readonly render: RenderContextPort;
  readonly world: WorldSubsystemsPort;
  readonly livingRoom: LivingRoomPort;
  readonly ar: ArHardwarePort;
  readonly overlays: ScreenOverlaysPort;
}

export interface PlayroomRuntimePeers {
  session: SessionPort;
  pool: CompanionPoolPort;
  bandJam: BandJamPort;
  actions: PlayroomActionsPort;
  gimmicks: GimmickCoordinator;
  hotspots: WorldHotspotPort;
  input: InputDirectorPort;
  xr: XrInteractionsPort;
  brainEvents: BrainEventRouterPort;
  hud: PlayroomHud;
  entryScreen: EntryScreen;
  stampCard: StampCardModal;
  photoPlayroomModal: PhotoPlayroomModal;
}

export interface PlayroomRuntime extends PlayroomRuntimeBase, PlayroomRuntimePeers {}

function uninitializedPort(name: keyof PlayroomRuntimePeers): never {
  throw new Error(`PlayroomRuntime.${name} was accessed before bootstrap wiring completed.`);
}

/**
 * Creates the single `PlayroomRuntime` seam shared across `src/app/` controllers.
 * Fail-fast getters catch any accidental pre-boot peer access while avoiding flattened
 * `getBindings()` closure bags and keeping steady-state reads zero-GC.
 */
export function createPlayroomRuntime(base: PlayroomRuntimeBase): PlayroomRuntime {
  let sessionPort: SessionPort | null = null;
  let poolPort: CompanionPoolPort | null = null;
  let bandJamPort: BandJamPort | null = null;
  let actionsPort: PlayroomActionsPort | null = null;
  let gimmicksPort: GimmickCoordinator | null = null;
  let hotspotsPort: WorldHotspotPort | null = null;
  let inputPort: InputDirectorPort | null = null;
  let xrPort: XrInteractionsPort | null = null;
  let brainEventsPort: BrainEventRouterPort | null = null;
  let hudPort: PlayroomHud | null = null;
  let entryScreenPort: EntryScreen | null = null;
  let stampCardPort: StampCardModal | null = null;
  let photoPlayroomModalPort: PhotoPlayroomModal | null = null;

  return {
    render: base.render,
    world: base.world,
    livingRoom: base.livingRoom,
    ar: base.ar,
    overlays: base.overlays,
    get session() {
      return sessionPort ?? uninitializedPort('session');
    },
    set session(v) {
      sessionPort = v;
    },
    get pool() {
      return poolPort ?? uninitializedPort('pool');
    },
    set pool(v) {
      poolPort = v;
    },
    get bandJam() {
      return bandJamPort ?? uninitializedPort('bandJam');
    },
    set bandJam(v) {
      bandJamPort = v;
    },
    get actions() {
      return actionsPort ?? uninitializedPort('actions');
    },
    set actions(v) {
      actionsPort = v;
    },
    get gimmicks() {
      return gimmicksPort ?? uninitializedPort('gimmicks');
    },
    set gimmicks(v) {
      gimmicksPort = v;
    },
    get hotspots() {
      return hotspotsPort ?? uninitializedPort('hotspots');
    },
    set hotspots(v) {
      hotspotsPort = v;
    },
    get input() {
      return inputPort ?? uninitializedPort('input');
    },
    set input(v) {
      inputPort = v;
    },
    get xr() {
      return xrPort ?? uninitializedPort('xr');
    },
    set xr(v) {
      xrPort = v;
    },
    get brainEvents() {
      return brainEventsPort ?? uninitializedPort('brainEvents');
    },
    set brainEvents(v) {
      brainEventsPort = v;
    },
    get hud() {
      return hudPort ?? uninitializedPort('hud');
    },
    set hud(v) {
      hudPort = v;
    },
    get entryScreen() {
      return entryScreenPort ?? uninitializedPort('entryScreen');
    },
    set entryScreen(v) {
      entryScreenPort = v;
    },
    get stampCard() {
      return stampCardPort ?? uninitializedPort('stampCard');
    },
    set stampCard(v) {
      stampCardPort = v;
    },
    get photoPlayroomModal() {
      return photoPlayroomModalPort ?? uninitializedPort('photoPlayroomModal');
    },
    set photoPlayroomModal(v) {
      photoPlayroomModalPort = v;
    },
  };
}

/** Allocates a reusable zero-GC `CameraBasis` struct for frustum projection/framing helpers. */
export function createScratchCameraBasis(): CameraBasis {
  return {
    pos: { x: 0, y: 0.92, z: 1.56 },
    forward: { x: 0, y: -0.4, z: -0.916 },
    right: { x: 1, y: 0, z: 0 },
    up: { x: 0, y: 0.916, z: -0.4 },
    tanHalfFovX: 0.72,
    tanHalfFovY: 0.48,
  };
}

/** Populates `out` zero-GC from a `THREE.PerspectiveCamera` and its world basis vectors. */
export function fillPerspectiveCameraBasis(
  cam: THREE.PerspectiveCamera,
  pos: THREE.Vector3,
  fwd: THREE.Vector3,
  right: THREE.Vector3,
  up: THREE.Vector3,
  out: CameraBasis,
  readWorldFromCam = false,
): CameraBasis {
  if (readWorldFromCam) {
    cam.getWorldPosition(pos);
    cam.getWorldDirection(fwd);
    up.set(0, 1, 0).applyQuaternion(cam.quaternion).normalize();
    right.crossVectors(fwd, up).normalize();
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
  }
  const m = cam.projectionMatrix.elements;
  const m0 = Math.abs(m[0]);
  const m5 = Math.abs(m[5]);
  out.pos.x = pos.x;
  out.pos.y = pos.y;
  out.pos.z = pos.z;
  out.forward.x = fwd.x;
  out.forward.y = fwd.y;
  out.forward.z = fwd.z;
  out.right.x = right.x;
  out.right.y = right.y;
  out.right.z = right.z;
  out.up.x = up.x;
  out.up.y = up.y;
  out.up.z = up.z;
  out.tanHalfFovX = m0 > 1e-4 ? 1 / m0 : 0.72;
  out.tanHalfFovY = m5 > 1e-4 ? 1 / m5 : 0.48;
  return out;
}
