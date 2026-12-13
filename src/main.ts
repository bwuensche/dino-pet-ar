import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import './style.css';
import {
  PetBrain,
  type BrainEvent,
  type BrainSnapshot,
  type DinoClipName,
  type HandPerchSide,
  type HandPerchStimulus,
} from './core/petBrain.ts';
import { BubbleSim, type BubblePopEvent, type BubbleTarget } from './core/bubbles.ts';
import { SnowballSim, type DinoColliderInfo, type SnowballEvent } from './core/snowballs.ts';
import {
  getEffectiveEquippedHat,
  getEffectiveEquippedWearable,
  isSantaWearable,
  isWinterSeason,
} from './core/seasons.ts';
import {
  GimmickCoordinator,
  QUICK_RING_TO_GIMMICK,
  type GimmickId,
  type GimmickTransitionContext,
} from './core/gimmickCoordinator.ts';
import { createProductionGimmickAdapter } from './render/gimmickAdapter.ts';
import { BAND_JAM_STEP_SEC, BAND_JAM_TOTAL_STEPS, getBandStepEvent } from './core/bandJamMusic.ts';
import {
  canActivatePlaydate,
  getActiveCompanionIds,
  getHatchedSpeciesIds,
  getPlaydateSelectionState,
  PlaydateDirector,
  recordHerdCoopMoment,
  setPlaydateAll,
  setPlaydateSolo,
  togglePlaydateMember,
  type PlaydateMember,
} from './core/playdateDirector.ts';
import {
  ALL_BOND_PILLARS,
  BOND_PILLAR_META,
  getHerdFamiliarityLabel,
  getPersonalityQuirkLabel,
} from './core/bondingV3.ts';
import {
  addBondXp,
  BOND_XP_THRESHOLDS,
  clearAllWearables,
  createInitialProfileForSpecies,
  cycleUnlockedWearable,
  getBondProgress,
  getLevelUnlockDetails,
  getPetDisplayName,
  getPetScale,
  isMusicalRainbowBallUnlocked,
  isSparkleTrailUnlocked,
  isXylophoneUnlocked,
  sanitizePetNickname,
  toggleCostumeSet,
  toggleEquipWearable,
  type BondLevel,
  type CostumeSetId,
  type TrickId,
  type WearableId,
} from './core/petState.ts';
import { getSpeciesConfig, ALL_SPECIES_IDS, type SpeciesId } from './core/species.ts';
import { parseAnimReviewParams } from './core/animReviewParams.ts';
import {
  getDesireActionTarget,
  getPortraitMicroBadge,
  resolveShowcaseBackdropMode,
  type PlayModeChoice,
} from './core/kidMenu.ts';
import {
  createPlayerProfile,
  deletePlayerProfile,
  getActivePlayerProfile,
  loadPlayerProfiles,
  SAVE_STORAGE_KEY,
  savePlayerProfiles,
  setActivePlayerProfile,
  updatePlayerProfile,
  type ProfileAvatarId,
} from './core/saveStore.ts';
import {
  clearSavedRoomScan,
  hasSavedRoomContent,
  loadSavedRoomScan,
  saveSavedRoomScan,
  type SavedRoomScan,
} from './core/roomScanStore.ts';
import {
  clearPhotoRoom,
  deleteSavedPhotoRoom,
  getActivePhotoRoom,
  loadPhotoRoomLibrary,
  setActivePhotoRoomId,
  upsertPhotoRoom,
  type SavedPhotoRoom,
  type SavedPhotoRoomLibrary,
} from './core/photoRoomStore.ts';
import {
  photoLightingToEstimatedRoomLighting,
  worldToPhotoUv,
  type PhotoRoomCalibration,
} from './core/photoRoomScanner.ts';
import { DEFAULT_AR_FALLBACK_LIGHTING } from './core/lightEstimation.ts';
import {
  deriveOffscreenCharm,
  type CameraBasis,
  type ViewportSafeInsets,
} from './core/offscreenIndicator.ts';
import {
  computeFlickLaunchVelocity,
  computeForwardFloorSpot,
  computeScreenPerchPose,
  isUpwardFlick,
} from './core/tabletGestures.ts';
import { applyTouchOrbitDelta } from './core/cameraArMath.ts';
import {
  computeShowcaseCameraFrame,
  getShowcaseHatExtraHeightM,
  isShowcasePortraitStacked,
  type ShowcaseStageRect,
} from './core/showcaseCamera.ts';
import { clampToPlayArea, getNestFrontEntryPoint } from './core/roomGraph.ts';
import {
  resolveQuestAutoNestPosition,
  shouldHideNestBeforeInitialPlacement,
  shouldSnapQuestInitialFloor,
} from './core/nestAnchor.ts';
import type { NestHotspotKind } from './core/nestInteractions.ts';
import {
  getLivingRoomAtmosphere,
  LIVING_ROOM_SHADOW_BOUNDS,
  LivingRoomController,
  RECORD_TRACK_META,
  resolveInitialTimeOfDay,
  ROOM_TIME_OF_DAY_META,
  ROOM_TIME_OF_DAY_ORDER,
} from './core/livingRoom.ts';
import { isHandheldArSession, probeXrCapabilities, requestArSession } from './xr/xrSession.ts';
import { XrLightEstimator } from './xr/xrLightEstimator.ts';
import { CameraArSession, ShowcaseCameraPreview } from './xr/cameraArSession.ts';
import { captureAndScanVideoFrame, PhotoPlayroomSession } from './xr/photoPlayroomSession.ts';
import { RoomWorld } from './xr/roomWorld.ts';
import { XrInputAdapter, type HandSide } from './xr/inputAdapter.ts';
import { SceneLightingRig } from './render/lightingRig.ts';
import { createWarmLivingRoomEnvironment, LivingRoomActor } from './render/livingRoomActor.ts';
import { initSharedGltfLoaders } from './render/gltfLoaders.ts';
import { DinoActor } from './render/dinoActor.ts';
import { EggNestActor } from './render/eggNestActor.ts';
import { ParticlePool } from './render/particles.ts';
import { AudioEngine } from './render/audioEngine.ts';
import { ToyManager, type BandInstrumentLivePose, type BandInstrumentStageTarget } from './render/toys.ts';
import { BubbleRenderer } from './render/bubbleRenderer.ts';
import { SnowballRenderer } from './render/snowballRenderer.ts';
import { ThoughtBubble3D } from './render/thoughtBubble.ts';
import { OffscreenBubble3D } from './render/offscreenBubble3D.ts';
import { friendActionToSpeciesId, QuickRing3D, type QuickRingAction } from './ui/quickRing.ts';
import { RoomScanPanel3D } from './ui/roomScanPanel3D.ts';
import { EntryOverlay, type DesktopTool } from './ui/entryOverlay.ts';
import { TabletArHud, type CelebrationToastOptions } from './ui/tabletArHud.ts';
import { PhotoPlayroomModal } from './ui/photoPlayroomModal.ts';
import { StampCardModal } from './ui/stampCardModal.ts';
import { OffscreenBubbleHud, type OffscreenDinoTarget } from './ui/offscreenBubbleHud.ts';
import { PwaInstallController } from './ui/pwaController.ts';

type HeldMode = 'pinch' | 'carry';
type HeldItem = {
  kind:
    | 'berry'
    | 'biscuit'
    | 'pepper'
    | 'fish'
    | 'fern'
    | 'leaf_branch'
    | 'flower_ring'
    | 'tug_rope'
    | 'amber'
    | 'melon'
    | 'ball'
    | 'bubbles'
    | 'snowball'
    | 'tambourine';
  side: HandSide;
  mode: HeldMode;
  heldElapsed: number;
  lostTrackTime: number;
  bubbleEmitTimer?: number;
} | null;

const HELD_ITEM_TO_GIMMICK: Record<NonNullable<HeldItem>['kind'], GimmickId> = {
  berry: 'treat',
  biscuit: 'treat',
  pepper: 'treat',
  fish: 'treat',
  fern: 'treat',
  leaf_branch: 'treat',
  flower_ring: 'flower_ring',
  tug_rope: 'tug_rope',
  amber: 'amber_treasure',
  melon: 'melon_bowling',
  ball: 'fetch_ball',
  bubbles: 'bubbles',
  snowball: 'snowball',
  tambourine: 'band_jam',
};

const EMPTY_HOOP_STIMS: ReturnType<ToyManager['getHoopStimuli']> = [];

function speciesEmoji(sid: SpeciesId): string {
  return sid === 'ptero_mini' ? '🦅' : sid === 'trike_baby' ? '🦕' : sid === 'brachio_baby' ? '🦒' : '🦖';
}

async function bootstrap(): Promise<void> {
  const bootParams = new URLSearchParams(window.location.search);
  const winterSeasonActive = isWinterSeason(new Date(), window.location.search);
  const rawQaBond = Number(bootParams.get('bondLevel'));
  const qaBondLevelOverride: BondLevel | null =
    Number.isInteger(rawQaBond) && rawQaBond >= 1 && rawQaBond <= 8 ? (rawQaBond as BondLevel) : null;
  if (bootParams.get('testground') === '1') {
    const { launchSpatialTestGround } = await import('./ui/spatialTestGround.ts');
    launchSpatialTestGround();
    return;
  }
  const animReviewTarget = parseAnimReviewParams(window.location.search);
  if (animReviewTarget.active) {
    const { launchAnimReviewStudio } = await import('./ui/animReviewStudio.ts');
    await launchAnimReviewStudio(animReviewTarget);
    return;
  }

  const container = document.getElementById('app');
  if (!container) throw new Error('Missing #app mount element.');

  // ---- Renderer (transparent alpha canvas required for Quest 3 Color Passthrough!) ----
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // Pass updateStyle=false so CSS width/height 100% owns layout across tablet rotations!
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  container.appendChild(renderer.domElement);
  initSharedGltfLoaders(renderer);

  // ---- Scene, Photorealistic IBL Environment & Warm Living-Room Lighting ----
  const scene = new THREE.Scene();
  const desktopBg = new THREE.Color(0xdbe8e6);
  scene.background = desktopBg;

  // Lightweight precomputed r187 cube PMREM RoomEnvironment (128px saves 4x AR VRAM!) + Warm Storybook Living Room IBL
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const arEnvTex = pmrem.fromScene(roomEnv, 0.04, 0.1, 100, { size: 128 }).texture;
  roomEnv.dispose();
  pmrem.dispose();
  const warmRoomEnvTex = createWarmLivingRoomEnvironment(renderer);
  scene.environment = warmRoomEnvTex;
  scene.environmentIntensity = 0.5;

  const lightingRig = new SceneLightingRig(scene, renderer);
  const xrLightEstimator = new XrLightEstimator();
  const livingRoomController = new LivingRoomController(resolveInitialTimeOfDay(window.location.search));
  const livingRoomActor = new LivingRoomActor();
  scene.add(livingRoomActor.root);

  // ---- Camera & Desktop Orbit Controls ----
  const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.05, 30);
  camera.position.set(0.0, 0.92, 1.56);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.target.set(0, 0.24, 0);
  controls.minDistance = 0.42;
  controls.maxDistance = 3.8;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.update();

  // ---- Core Multi-Kid Profiles, Multi-Species Roster, Brain, World, Actors & Toys ----
  const storage = typeof window !== 'undefined' ? window.localStorage : null;
  const profilesState = loadPlayerProfiles(storage);
  let savedRoomScan: SavedRoomScan | null = loadSavedRoomScan(storage);
  let photoRoomLibrary: SavedPhotoRoomLibrary = loadPhotoRoomLibrary(storage);
  let savedPhotoRoom: SavedPhotoRoom | null = getActivePhotoRoom(photoRoomLibrary);
  let roster = getActivePlayerProfile(profilesState).roster;
  if (qaBondLevelOverride !== null) {
    // Non-destructive QA preview override (?bondLevel=6|7|8): never overwrites localStorage!
    for (const sid of ALL_SPECIES_IDS) {
      const p = roster.profiles[sid];
      if (!p) continue;
      p.hatched = true;
      const targetXp = BOND_XP_THRESHOLDS[qaBondLevelOverride];
      if (p.bondXp < targetXp) {
        addBondXp(p, targetXp - p.bondXp);
      }
    }
  }
  const initialSpeciesCfg = getSpeciesConfig(roster.activeSpeciesId);
  const roomWorld = new RoomWorld(scene);
  const warmUpShaders = async (targetObj: THREE.Object3D): Promise<void> => {
    if (typeof renderer.compileAsync !== 'function') return;
    try {
      const activeCam = isArActive ? renderer.xr.getCamera() : camera;
      await renderer.compileAsync(targetObj, activeCam, scene);
    } catch {
      // Non-fatal: WebGL falls back cleanly to lazy compilation on first draw
    }
  };

  livingRoomActor.setOnLoaded(() => {
    roomWorld.setMockRoomFallbackVisualsVisible(false);
    void warmUpShaders(livingRoomActor.root);
  });
  const nestPos = { x: 0, y: 0, z: 0 };
  interface CompanionSlot {
    speciesId: SpeciesId;
    brain: PetBrain;
    actor: DinoActor;
    thoughtBubble: ThoughtBubble3D;
    lastSnapshot: BrainSnapshot | null;
  }

  let brain = new PetBrain(
    roster.profiles[roster.activeSpeciesId],
    { x: nestPos.x, z: nestPos.z },
    nestPos.y,
  );

  const companions = new Map<SpeciesId, CompanionSlot>();
  let activeSlots: CompanionSlot[] = [];
  let activeMembers: PlaydateMember[] = [];
  const bubbleSim = new BubbleSim();
  const playdateDirector = new PlaydateDirector();

  const persistActiveRoster = (): void => {
    for (const [sid, slot] of companions.entries()) {
      roster.profiles[sid] = slot.brain.profile;
    }
    roster.profiles[roster.activeSpeciesId] = brain.profile;
    getActivePlayerProfile(profilesState).roster = roster;
    if (qaBondLevelOverride === null) {
      savePlayerProfiles(storage, profilesState);
    }
  };

  const audio = new AudioEngine();
  audio.setSpecies(roster.activeSpeciesId);
  const particles = new ParticlePool(scene);
  const eggNest = new EggNestActor(scene);
  let dinoActor = new DinoActor(scene);
  const initialThoughtBubble = new ThoughtBubble3D(scene);
  const bubbleRenderer = new BubbleRenderer(scene);
  const toys = new ToyManager(scene);
  const snowballSim = new SnowballSim();
  const snowDinoCollidersPool: DinoColliderInfo[] = ALL_SPECIES_IDS.map((sid) => ({
    speciesId: sid,
    x: 0,
    y: 0,
    z: 0,
    scale: 1,
    isFlying: false,
    hatched: false,
  }));
  const snowActiveColliders: DinoColliderInfo[] = [];
  const xrInput = new XrInputAdapter();

  eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);

  await Promise.all([
    eggNest.load(),
    dinoActor.load(initialSpeciesCfg.modelPath, roster.activeSpeciesId),
    toys.load(),
  ]);
  const snowballRenderer = new SnowballRenderer(scene, toys);
  dinoActor.setPropMeshPrototypes(toys.getMountedPropPrototypes());
  await dinoActor.loadWearables();
  dinoActor.applyWearables(
    getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
    getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
    getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
  );
  const wearableSourceActor = dinoActor;
  const initialSlot: CompanionSlot = {
    speciesId: roster.activeSpeciesId,
    brain,
    actor: dinoActor,
    thoughtBubble: initialThoughtBubble,
    lastSnapshot: null,
  };
  companions.set(roster.activeSpeciesId, initialSlot);
  activeSlots = [initialSlot];
  activeMembers = [{ speciesId: roster.activeSpeciesId, brain }];
  eggNest.setSpeciesTint(initialSpeciesCfg.eggTintHex);
  eggNest.setHatchedImmediate(brain.profile.hatched);
  eggNest.setWinterSeason(winterSeasonActive);

  const quickRing = new QuickRing3D(scene, toys, dinoActor);
  quickRing.setSpeciesMode(roster.activeSpeciesId);
  quickRing.setWinterMode(winterSeasonActive);
  quickRing.setXylophoneUnlocked(isXylophoneUnlocked(brain.profile.bondLevel));
  toys.setMusicalRainbowBallEnabled(isMusicalRainbowBallUnlocked(brain.profile.bondLevel));
  // Precompile initial scene & mounted wearable flex shaders asynchronously via KHR_parallel_shader_compile!
  void warmUpShaders(scene);

  // Cute brief Winter Snowball Fight Edge Frost Splash overlay (non-blocking, auto-melts in 1.5s!)
  const frostSplashEl = document.createElement('div');
  frostSplashEl.className = 'frost-splash-overlay';
  frostSplashEl.setAttribute('aria-hidden', 'true');
  container.appendChild(frostSplashEl);
  let frostSplashTimer: number | null = null;
  const triggerFrostEdgeSplash = (): void => {
    if (isArActive && !isHandheldAr) {
      // Meta Quest 3 stereo: sprinkle a cute 3D snowflake burst just in front of gaze (zero HUD blocking!)
      getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      scratchPos.copy(scratchCamPos).addScaledVector(scratchCamFwd, 0.52).addScaledVector(scratchCamUp, 0.08);
      particles.burstSnowFlurry(scratchPos, 18, false);
      return;
    }
    const targetParent = tabletOverlayActive ? tabletHud.overlayRoot : container;
    if (frostSplashEl.parentElement !== targetParent) {
      targetParent.appendChild(frostSplashEl);
    }
    frostSplashEl.innerHTML = [
      { left: '6%', top: '8%', delay: '0s' },
      { left: '86%', top: '11%', delay: '0.06s' },
      { left: '14%', top: '80%', delay: '0.09s' },
      { left: '82%', top: '78%', delay: '0.04s' },
      { left: '48%', top: '6%', delay: '0.12s' },
      { left: '5%', top: '46%', delay: '0.08s' },
      { left: '90%', top: '48%', delay: '0.1s' },
    ]
      .map(
        (f) =>
          `<span class="frost-splash-flake" style="left:${f.left};top:${f.top};animation-delay:${f.delay}">❄️</span>`,
      )
      .join('');
    frostSplashEl.classList.add('active');
    if (frostSplashTimer !== null) window.clearTimeout(frostSplashTimer);
    frostSplashTimer = window.setTimeout(() => {
      frostSplashEl.classList.remove('active');
      frostSplashTimer = null;
    }, 1500);
  };
  const roomScanPanel3D = new RoomScanPanel3D(scene);
  const offscreenBubble3D = new OffscreenBubble3D(scene);

  // Subtle diegetic Falconry Hand-Perch rings (left + right offered AR palms, fade away once perched!)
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

  // Warm amber-terracotta vertical Shield Palm telegraph ring for Triceratops Play-Spar in Quest 3 AR!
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
  const scratchStampTarget = new THREE.Vector3();

  // Desktop Preview Virtual Falconry Hands (Right + Left for Two-Hand Shuttling!)
  const makeDesktopPerchHand = (
    name: string,
    x: number,
    y: number,
    z: number,
  ): { group: THREE.Group; halo: THREE.Mesh } => {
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
  const desktopRightHand = makeDesktopPerchHand('desktop_virtual_perch_hand_right', 0.38, 0.9, 0.48);
  const desktopLeftHand = makeDesktopPerchHand('desktop_virtual_perch_hand_left', -0.42, 0.9, 0.48);

  toys.onBallBounce = (intensity, rainbowNoteIdx, pos) => {
    const playBounce = () => {
      if (rainbowNoteIdx !== undefined) {
        audio.playRainbowBallChime(rainbowNoteIdx, intensity);
      } else {
        audio.playBallBounce(intensity);
      }
    };
    if (pos) {
      audio.withWorldSource(pos.x, pos.y, pos.z, false, playBounce);
    } else {
      playBounce();
    }
    if (rainbowNoteIdx !== undefined && pos) {
      particles.burstSparkles(pos, [0xf05454, 0xff9a3c, 0xffe054, 0x4cc97a, 0x45b8e6, 0xa774f5], 8);
    }
  };
  toys.onXylophoneNote = (barIndex, pos) => {
    audio.withWorldSource(pos.x, pos.y, pos.z, false, () => {
      audio.playXylophoneBar(barIndex);
    });
    particles.burstMusicalNotes(pos, 5, true);
  };
  toys.onFireflyTrail = (pos) => {
    particles.spawnFireflyMote(pos);
  };
  toys.onFishTrail = (pos) => {
    particles.burstSparkles(pos, [0xa6f0ff, 0xe8fbff, 0x7be6da], 2);
  };
  toys.onThermalMote = (pos) => {
    particles.spawnFireflyMote(pos);
  };
  toys.onAmberGlint = (pos) => {
    particles.burstSparkles(pos, [0xffd466, 0xf5a623, 0xffffff], 2);
  };
  toys.onMelonBlockStrike = (pinsKnocked, pos) => {
    const trikeSlot = getActiveSlotBySpecies('trike_baby');
    (trikeSlot?.brain ?? brain).notifyMelonStrike(pinsKnocked, pos.x, pos.y, pos.z);
    if (isPlaydateActive()) {
      playdateDirector.notifyMelonStrike(activeMembers, 'trike_baby');
    }
  };

  // ---- Mode & Interaction State ----
  const cameraAr = new CameraArSession(container);
  const photoPlayroom = new PhotoPlayroomSession(container);
  let canPreviewShowcaseCamera = false;
  let isArActive = false;
  let isHandheldAr = false;
  let isCameraArActive = false;
  let isPhotoPlayroomActive = false;
  let isTouchLivingRoom = false;
  let desktopPhotoBackdropActive = false;
  let tabletOverlayActive = false;
  let tabletLockingFloorForScan = false;
  let tabletScanningRoom = false;
  let questScanningRoom = false;
  let questFallbackAutoLoaded = false;
  let questSessionElapsed = 0;
  let playSessionElapsedSec = 0;
  let cozyBreakPromptedInSession = false;
  const GROWNUP_PREFS_KEY = 'ar_dino_pet_grownup_prefs_v1';
  const loadGrownUpPrefs = (): {
    volume01: number;
    breakTimerMin: number;
    littleExplorerMode: boolean;
    preferredPlayMode: PlayModeChoice;
  } => {
    try {
      const raw = storage?.getItem(GROWNUP_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          volume01?: unknown;
          breakTimerMin?: unknown;
          littleExplorerMode?: unknown;
          preferredPlayMode?: unknown;
        };
        const vol =
          typeof parsed.volume01 === 'number' && Number.isFinite(parsed.volume01)
            ? Math.max(0.1, Math.min(1, parsed.volume01))
            : 0.85;
        const mins =
          typeof parsed.breakTimerMin === 'number' && [0, 10, 15, 20, 30].includes(parsed.breakTimerMin)
            ? parsed.breakTimerMin
            : 0;
        const little = parsed.littleExplorerMode === true;
        const pref: PlayModeChoice =
          parsed.preferredPlayMode === 'live_ar' ||
          parsed.preferredPlayMode === 'photo_room' ||
          parsed.preferredPlayMode === 'room_3d'
            ? parsed.preferredPlayMode
            : 'auto';
        return { volume01: vol, breakTimerMin: mins, littleExplorerMode: little, preferredPlayMode: pref };
      }
    } catch {
      // Ignore malformed prefs
    }
    return { volume01: 0.85, breakTimerMin: 0, littleExplorerMode: false, preferredPlayMode: 'auto' };
  };
  const grownUpPrefs = loadGrownUpPrefs();
  const persistGrownUpPrefs = (): void => {
    try {
      storage?.setItem(GROWNUP_PREFS_KEY, JSON.stringify(grownUpPrefs));
    } catch {
      // Ignore quota errors
    }
  };
  audio.setMasterVolume(grownUpPrefs.volume01);
  let questPanelPokeLockUntilMs = 0;
  let savedRoomAppliedInSession = false;
  let lockedScanNestYaw = 0;
  let tabletPlacingNest = false;
  let tabletScreenPerchOffered = false;
  let activeXrSession: XRSession | null = null;
  let lastXrFbWidth = 0;
  let lastXrFbHeight = 0;
  let xrOrientationMismatch = false;
  const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const tabletUiPreviewParam = urlParams?.get('tabletUi') === '1';
  const iosPreviewParam = urlParams?.get('iosPreview') === '1';
  const photoRoomParam = urlParams?.get('photoRoom') === '1';
  const littleExplorerParam = urlParams?.get('littleExplorer');
  if (littleExplorerParam === '1') {
    grownUpPrefs.littleExplorerMode = true;
  } else if (littleExplorerParam === '0') {
    grownUpPrefs.littleExplorerMode = false;
  }
  let desktopInteractive = false;
  let menuShowcaseActive = true;
  let lastMenuPortraitMode = false;
  let showcaseEmoteClip: DinoClipName = 'idle';
  let showcaseEmoteTimer = 0;
  let showcaseClipNonce = 1;
  let showcaseEmoteCursor = 0;
  let showcaseAutoEmoteTimer = 3.8;
  let showcaseHoverPhase = 0;
  let arNestPlaced = false;
  let questNeedsInitialPlacement = false;
  let questFloorSnapped = false;
  const scratchAnchorPos = new THREE.Vector3();
  let heldItem: HeldItem = null;
  let desktopPettingActive = false;
  let desktopRightHandOffered = false;
  let desktopLeftHandOffered = false;
  let isSwitchingSpecies = false;

  // Pre-allocated zero-GC snapshot for the live 3D menu showcase stage
  const menuShowcaseSnap: BrainSnapshot = {
    state: 'IDLE',
    clip: 'idle',
    clipNonce: 0,
    mood: 'playful',
    x: 0,
    y: 0,
    z: 0,
    yaw: 0.24,
    pitch: 0,
    roll: 0,
    scale: 1,
    eggTapProgress: 0,
    carryingBall: false,
    carryingTugRope: false,
    tugTension01: 0,
    tugLift01: 0,
    carryingTreasure: false,
    carryingSnowballInTalons: false,
    snoutSnowVisible: false,
    hornSnowVisible: false,
    neckSnowVisible: false,
    stackedRingsCount: 0,
    currentSurfaceId: null,
    airborneHeight: 0,
    isFlying: false,
    isHandPerched: false,
    perchedHandSide: null,
    roostLabel: null,
    isWallClinging: false,
    wallNormalX: 0,
    wallNormalZ: 1,
    groomZone: null,
    hoopCombo: 0,
    isUnderTable: false,
    underTableCrouch: 0,
    overheadCeilingY: null,
    hideoutLabel: null,
    thoughtBubble: null,
    thoughtBubbleIsGolden: false,
    thoughtBubbleSource: null,
    activeDesireCategory: null,
    pendingMilestone: null,
    moodIntensity: 0.72,
    tummyFullness01: 0,
    boutProgress01: 0,
    waitingForHeldTreat: false,
    awaitingHighFive: false,
    carryingGiftKind: null,
    quirk: null,
    hasReunionSpark: false,
    isSlowChewing: false,
    eatingTreatType: null,
    eatingTreatId: null,
    eatingBiteStage: 0,
    eatingGulping: false,
    fullTummyDeclineActive: false,
    menuAnticipationActive: false,
    activeTrick: null,
    activeSurprise: null,
    sneezeInhaling: false,
    snowReactKind: null,
    snowReactPhase: 0,
    snowmanSmashPhase: null,
    xylophoneNoteNonce: 0,
    bandBeatNonce: 0,
    slowPetCalm01: 0,
    buddyFarewellProgress01: 0,
    lookAtPlayer: true,
    lookAtWorldPoint: null,
  };

  let getShowcaseStageRect: (() => ShowcaseStageRect | null) | null = null;
  let showcaseReframeRaf = 0;

  const frameMenuShowcaseCamera = (): void => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isPortrait = isShowcasePortraitStacked(vw, vh);
    lastMenuPortraitMode = isPortrait;
    controls.enabled = true;

    const effectiveHat = getEffectiveEquippedHat(brain.profile.equippedHat, winterSeasonActive);
    const stageRect = getShowcaseStageRect?.() ?? null;
    if (isPortrait && stageRect) {
      container.style.setProperty('--showcase-stage-h', `${Math.round(stageRect.height + 40)}px`);
    } else {
      container.style.removeProperty('--showcase-stage-h');
    }
    const frame = computeShowcaseCameraFrame({
      viewportW: vw,
      viewportH: vh,
      isPortraitStacked: isPortrait,
      speciesId: roster.activeSpeciesId,
      petScale: getPetScale(brain.profile),
      floorY: nestPos.y,
      stageRect,
      hatExtraHeightM: getShowcaseHatExtraHeightM(effectiveHat),
    });

    camera.fov = frame.fovDeg;
    camera.aspect = vw / Math.max(1, vh);
    camera.setViewOffset(
      frame.viewOffset.fullWidth,
      frame.viewOffset.fullHeight,
      frame.viewOffset.offsetX,
      frame.viewOffset.offsetY,
      frame.viewOffset.width,
      frame.viewOffset.height,
    );
    controls.target.set(frame.targetX, frame.targetY, frame.targetZ);
    camera.position.set(frame.camX, frame.camY, frame.camZ);
    eggNest.setPosition(frame.nestOffsetX, nestPos.y, frame.nestOffsetZ);
    controls.update();
  };

  const scheduleShowcaseCameraReframe = (): void => {
    if (!menuShowcaseActive) return;
    if (showcaseReframeRaf !== 0) return;
    showcaseReframeRaf = window.requestAnimationFrame(() => {
      showcaseReframeRaf = 0;
      if (menuShowcaseActive && !isArActive) {
        frameMenuShowcaseCamera();
      }
    });
  };

  const exitMenuShowcase = (restoreDesktopCamera: boolean): void => {
    showcaseCamera.stop();
    menuShowcaseActive = false;
    showcaseEmoteTimer = 0;
    showcaseEmoteClip = 'idle';
    if (showcaseReframeRaf !== 0) {
      window.cancelAnimationFrame(showcaseReframeRaf);
      showcaseReframeRaf = 0;
    }
    camera.clearViewOffset();
    eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    roomWorld.syncNestZone(nestPos.x, nestPos.z, brain.profile.bondLevel, true);
    if (
      restoreDesktopCamera &&
      brain.profile.hatched &&
      brain.state !== 'SLEEPING' &&
      Math.hypot(brain.x - nestPos.x, brain.z - nestPos.z) < 0.38
    ) {
      const front = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
      brain.x = front.x;
      brain.z = front.z;
    }
    if (restoreDesktopCamera) {
      camera.fov = 52;
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.position.set(0.0, 0.92, 1.56);
      camera.updateProjectionMatrix();
      controls.target.set(0, 0.24, 0);
      controls.update();
    }
    void syncActiveCompanions();
  };

  const triggerMenuShowcaseGreet = (withSound: boolean): void => {
    if (!menuShowcaseActive) return;
    if (withSound) audio.unlock();

    const sid = roster.activeSpeciesId;
    const emotes: readonly { clip: DinoClipName; dur: number }[] =
      sid === 'ptero_mini'
        ? [
            { clip: 'happy_hop', dur: 1.05 },
            { clip: 'fly_flap', dur: 1.45 },
            { clip: 'trick_rawr', dur: 1.35 },
            { clip: 'curious_tilt', dur: 1.25 },
          ]
        : sid === 'trike_baby'
          ? [
              { clip: 'spar_boop', dur: 1.15 },
              { clip: 'happy_hop', dur: 1.05 },
              { clip: 'spar_paw', dur: 1.25 },
              { clip: 'trick_rawr', dur: 1.35 },
            ]
          : sid === 'brachio_baby'
            ? [
                { clip: 'neck_stretch', dur: 1.5 },
                { clip: 'stomp_dance', dur: 1.45 },
                { clip: 'ring_catch', dur: 1.3 },
                { clip: 'curious_tilt', dur: 1.25 },
              ]
            : [
                { clip: 'happy_hop', dur: 1.05 },
                { clip: 'trick_rawr', dur: 1.35 },
                { clip: 'happy_dance', dur: 1.55 },
                { clip: 'curious_tilt', dur: 1.25 },
              ];

    const pick = emotes[showcaseEmoteCursor % emotes.length];
    showcaseEmoteCursor += 1;
    showcaseEmoteClip = pick.clip;
    showcaseEmoteTimer = pick.dur;
    showcaseClipNonce += 1;
    showcaseAutoEmoteTimer = 4.6;
    dinoActor.triggerMoodCheer();

    if (withSound) {
      if (pick.clip === 'trick_rawr') {
        audio.playTinyRawr();
      } else if (pick.clip === 'happy_dance') {
        audio.playDanceBeat();
      } else if (pick.clip === 'curious_tilt') {
        audio.playCuriousTilt();
      } else if (pick.clip === 'spar_boop') {
        audio.playSparBoop();
      } else if (pick.clip === 'spar_paw') {
        audio.playSparPawScrape();
      } else if (pick.clip === 'stomp_dance') {
        audio.playBrachioStompBeat(1);
      } else if (pick.clip === 'neck_stretch' || pick.clip === 'ring_catch') {
        audio.playBrachioPeekOrPuff(false);
      } else if (pick.clip === 'fly_flap') {
        audio.playWingFlap(0.9);
        audio.playChirp(0.95);
      } else {
        audio.playChirp(0.95);
      }
    }

    dinoActor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.04;
    particles.burstHearts(scratchPos, 5);
    particles.burstSparkles(
      scratchPos,
      sid === 'ptero_mini'
        ? [0xf4c97a, 0xffe37d, 0xffffff]
        : sid === 'trike_baby'
          ? [0xd86e46, 0xf0c975, 0xffffff]
          : sid === 'brachio_baby'
            ? [0x6da6f2, 0xa78bfa, 0xffe37d, 0xffffff]
            : [0x45b7aa, 0xffe37d, 0xffffff],
      16,
    );
  };

  const updateHintForState = (): void => {
    const cfg = getSpeciesConfig(brain.profile.speciesId);
    const petName = getPetDisplayName(brain.profile, true);
    const snap = brain.getSnapshot(roomWorld.playArea);
    if (snap.state === 'EGG_IDLE') {
      const tapsDone = Math.round(snap.eggTapProgress * cfg.eggTapsToHatch);
      overlay.setHint(`Tap the speckled ${petName} egg to hatch it! (${tapsDone}/${cfg.eggTapsToHatch})`);
      overlay.setStateReadout(`${petName} Egg (${tapsDone}/${cfg.eggTapsToHatch} taps)`);
      overlay.syncProfileUnlocks(brain.profile);
      return;
    }

    const stateLabels: Record<string, string> = {
      EGG_HATCHING: `Welcome, ${getPetDisplayName(brain.profile, false)}!`,
      PETTED: 'Purring happily! Keep stroking its head or chin!',
      TICKLED: 'Hehe! Tickling makes it wiggle happily!',
      SEEK_TREAT:
        cfg.locomotionMode === 'flying'
          ? 'Ooh, a treat! Swooping right over!'
          : 'Ooh, a treat! Running right over!',
      EATING: 'Chomp chomp! Delicious!',
      SNEEZING: 'Whoa—Spicy Volcano Pepper! Wait for it... ACHOO!',
      FETCH_CHASE: 'Chasing after the glowing fetch ball!',
      FETCH_RETURN: 'Bringing the ball right back to you!',
      FIREFLY_STALK: 'Shhh... stalking the firefly!',
      FIREFLY_POUNCE: 'POUNCE!!',
      HOP_APPROACH: 'Lining up to hop onto the furniture!',
      HOP_UP: 'Boing! Hopping up!',
      HOP_DOWN: 'Hopping smoothly down!',
      TAKEOFF: 'Spreading wings and launching into flight!',
      FLY_PATROL:
        'Soaring gracefully around your living room! Press H/L to offer a hand, T for Thermal, or 7 to toss a Fish!',
      FLY_TO_TARGET: 'Flying smoothly over to land!',
      LANDING: 'Flaring wings for a soft touchdown!',
      APPROACH_HAND_PERCH: 'Spotted your outstretched hand! Swooping in to land!',
      HAND_PERCHED:
        'Perched on your hand! Offer your other hand (L/H) to shuttle across, stroke to pet, or flick/F to launch!',
      AIR_FISH_INTERCEPT: 'Eyes locked on the fish!! Diving for a mid-air snatch!',
      THERMAL_SOAR: 'Catching the rising thermal updraft! Spreading wings wide to spiral skyward!',
      CLAP_RECALL: 'Answered your clap! Swooping right back to you — offer a hand to land!',
      HOOP_RUN:
        snap.hoopCombo > 0
          ? `Threading the Sky Hoops!! (${snap.hoopCombo}× Combo!)`
          : 'Lining up to thread straight through the floating Sky Hoops!',
      TREASURE_SWOOP: 'Spotted the glinting Amber Gem! Swooping in with talons outstretched!',
      TREASURE_RETURN: 'Carrying the shiny Amber Gem in its talons! Offer your hand to receive the gift!',
      GROOMING_PREEN:
        snap.groomZone === 'frill'
          ? 'Leaning its scalloped frill blissfully into your hand with cozy rumbles!'
          : snap.groomZone === 'horns'
            ? 'Pressing its tiny horns lovingly against your fingers for a scratch!'
            : snap.groomZone === 'dome' || snap.groomZone === 'long_neck'
              ? 'Leaning its soft curving neck lovingly into your hand with warm bassy purr-hums!'
              : snap.groomZone === 'wing'
                ? 'Stretching its wings blissfully as you preen its wing shoulders!'
                : 'Leaning its crest lovingly into your fingers with soft avian trills!',
      TABLE_PEEK_APPROACH: 'Trotting beside the furniture to peek right over the edge!',
      TABLE_PEEK: 'Peek-a-boo!! Craning its long neck over the edge to say hi!',
      RING_TOSS_CHASE: 'Trotting eagerly to catch the glowing pastel Flower Ring!',
      RING_TOSS_CATCH: 'RING CATCH!! Stacking glowing flower rings right around its long neck!',
      NECK_HUG: 'Warm cozy Long-Neck Hug with happy gentle-giant purr-hums! 🤗',
      STOMP_DANCE: 'Gentle-Giant Stomp Dance!! Rippling pastel starlight across the floor! 🌟',
      SPAR_PREP: 'Lowering its frill and scraping its foot — ready for a playful palm boop!',
      SPAR_CHARGE: 'Here comes the adorable mini-charge!!',
      SPAR_BOOP: 'BOOP!! Comic bouncy recoil & happy baby triceratops grin!',
      MELON_CHASE: 'Trotting behind the Prehistoric Melon to line up a bowling strike!',
      MELON_NUDGE: 'Nudging the Prehistoric Melon rolling straight into the blocks!',
      BUBBLE_CHASE:
        cfg.locomotionMode === 'flying'
          ? 'Spotted floating Soap Bubbles! Swooping in to pop them mid-air!'
          : cfg.id === 'trike_baby'
            ? 'Trotting after a giant Soap Bubble for a gentle nose-horn boop!'
            : cfg.id === 'brachio_baby'
              ? 'Stretching tall to nose-pop floating Soap Bubbles & puff giant bubbles back!'
              : 'Chasing floating rainbow Soap Bubbles to leap-snap!',
      BUBBLE_POP: 'POP!! Rainbow soap bubble burst!',
      BUDDY_GREET: 'Saying hi to a dino buddy with happy chirps & hearts!',
      BUDDY_PLAY: 'Playdate zoomie tag across the living room!',
      BUDDY_SPAR: 'T-Rex & Triceratops playful boop duel!!',
      BUDDY_FLYBY: 'Mini Pterodactyl swooping low over a buddy — chase my shadow!',
      BUDDY_CHEER: 'Cheering on Baby Triceratops at Melon Bowling!',
      BUDDY_PARADE: 'Follow-the-leader dino parade across the living room!',
      BUDDY_GATHER_POSE: 'Group Pose ready! Everyone say rawr for the camera!',
      FLY_TO_ROOST: 'Soaring up to a high-altitude roost to survey the room!',
      HIGH_ROOSTED: `Perched high on the ${snap.roostLabel ?? 'shelf'}, surveying the room like a hawk!`,
      FLY_TO_WALL: 'Swooping toward the wall/window frame to hook its wing-wrist claws!',
      WALL_CLINGING: `Clinging to the ${snap.roostLabel ?? 'wall'} with its 3 hooked wing-wrist claws!`,
      TRICK: 'Look at that trick!!',
      SLEEPING: 'Curled up for a cozy nap (zZz)',
      SNOW_CHASE: 'Sprinting after the winter snowball! ❄️',
      SNOW_REACT: 'Brrr! Frosty snow giggles! ❄️',
      SNOW_BOMBER_SWOOP: 'Swooping in to snatch that snowball! ❄️🦅',
      SNOW_BOMBER_FLY: 'Watch out below — cheeky Snowball Bomber overhead! ❄️',
      SNOWMAN_SMASH: 'Target locked — MINI SNOWMAN SMASH!! ☃️💥',
    };

    const activeTool = overlay.getActiveTool();
    const defaultHint =
      activeTool === 'snowball'
        ? '❄️ Click a dino to snow-boop it, click the floor to roll snowballs, or toss 3 in one spot to build & SMASH a Mini Snowman!'
        : activeTool === 'bubbles'
          ? 'Click or drag anywhere to blow shimmering Soap Bubbles! Click bubbles to pop them!'
          : activeTool === 'firefly'
            ? 'Glide your mouse across the floor or sofa to lead the glowing Firefly!'
            : activeTool === 'fish'
              ? 'Click anywhere in the room to toss a shimmering Fish high into the air for a mid-air catch!'
              : activeTool === 'amber'
                ? 'Click anywhere in the room to toss a glinting Amber Gem for talon-scavenger fetch!'
                : activeTool === 'fern'
                  ? 'Click on the floor to toss a Crunchy Leafy Fern — Baby Triceratops favorite!'
                  : activeTool === 'melon'
                    ? 'Click on the floor to roll a Prehistoric Melon & spawn 3 Soft Bowling Blocks!'
                    : activeTool === 'leaf_branch'
                      ? 'Click anywhere to hold/toss a Treetop Leaf-Branch — watch Baby Brachio stretch high to nibble it!'
                      : activeTool === 'flower_ring'
                        ? 'Click to toss a glowing Flower Ring onto Baby Brachio’s long neck!'
                        : activeTool === 'tug_rope'
                          ? 'Click & drag to wiggle and tug! Pull hard to pop free, or let go mid-tug to watch T-Rex tumble!'
                          : activeTool === 'ball'
                            ? 'Click anywhere in the room to throw the Fetch Ball!'
                            : activeTool === 'pepper'
                              ? 'Click on the floor to toss a Spicy Volcano Pepper!'
                              : activeTool === 'berry' || activeTool === 'biscuit'
                                ? `Click on the floor to toss a ${activeTool === 'berry' ? 'Prehistoric Berry' : 'Dino-Biscuit'}!`
                                : cfg.canPerchOnHand
                                  ? 'H/L = Hand Shuttle • C = Clap • T = Thermal • G = Hoops • R = High Roost • W = Wall Cling • P = Groom • 7 = Fish • 8 = Amber!'
                                  : brain.isTriceratops()
                                    ? 'B = Play-Spar Boop • N = Melon Bowling • P = Scratch Frill • 9 = Fern • 0 = Melon • Drag over frill or horns!'
                                    : brain.isBrachiosaurus()
                                      ? 'A = Leaf Branch • D = Flower Ring • E = Peek Table • Q = Neck Hug • S = Stomp Dance • P = Rub Neck!'
                                      : snap.currentSurfaceId
                                        ? 'Perched up high! Click the floor to hop down, or pet & play up here!'
                                        : 'Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!';

    const surfaceTag = snap.isHandPerched
      ? ` • Perched on ${snap.perchedHandSide === 'left' ? 'Left' : 'Right'} Hand`
      : snap.isWallClinging
        ? ` • Clinging on ${snap.roostLabel ?? 'wall'}`
        : snap.roostLabel
          ? ` • Roosted on ${snap.roostLabel}`
          : snap.isFlying
            ? ' • In Flight'
            : snap.currentSurfaceId
              ? ` • On ${snap.currentSurfaceId.replace('mock_', '')}`
              : '';
    const moodLabel = snap.mood.charAt(0).toUpperCase() + snap.mood.slice(1);
    const bondProg = getBondProgress(brain.profile);
    overlay.setHint(stateLabels[snap.state] ?? defaultHint);
    overlay.setStateReadout(
      `${cfg.shortName} • ${moodLabel} • Lv ${bondProg.level} ${bondProg.title}${surfaceTag}`,
    );
    overlay.syncProfileUnlocks(brain.profile);
  };

  const stampCard = new StampCardModal(document.body);
  stampCard.setWinterSeason(winterSeasonActive);
  const openStampCard = (): void => {
    const targetParent = tabletOverlayActive ? tabletHud.overlayRoot : document.body;
    if (stampCard.root.parentElement !== targetParent) {
      targetParent.appendChild(stampCard.root);
    }
    stampCard.toggle(brain.profile, roster);
  };

  const syncLivingRoomPortraits = (): void => {
    const leadId = roster.activeSpeciesId;
    const hatchedIds = getHatchedSpeciesIds(roster);
    const otherHatched = hatchedIds.find((sid) => sid !== leadId);
    const fallbackBuddy = ALL_SPECIES_IDS[(ALL_SPECIES_IDS.indexOf(leadId) + 1) % ALL_SPECIES_IDS.length];
    livingRoomActor.setPortraitSpecies(leadId, otherHatched ?? fallbackBuddy);
  };

  let lastMoodMatchCueMs = 0;
  let lastSatiatedCueMs = 0;
  const syncBondVisuals = (): void => {
    syncLivingRoomPortraits();
    const p = getBondProgress(brain.profile);
    // In Playdate Mode, evolve the shared Cozy Floor Nest to match the highest Bond Level in the room!
    let bestNestLevel = p.level;
    let bestNestProgress = p.progress01;
    let bestNestKeepsake = p.keepsakeTier;
    let anyHatched = brain.profile.hatched;
    for (let i = 0; i < activeSlots.length; i++) {
      const sp = activeSlots[i].brain.profile;
      if (!sp.hatched) continue;
      anyHatched = true;
      const prog = getBondProgress(sp);
      if (
        prog.level > bestNestLevel ||
        (prog.level === bestNestLevel && prog.keepsakeTier > bestNestKeepsake) ||
        (prog.level === bestNestLevel &&
          prog.keepsakeTier === bestNestKeepsake &&
          prog.progress01 > bestNestProgress)
      ) {
        bestNestLevel = prog.level;
        bestNestProgress = prog.progress01;
        bestNestKeepsake = prog.keepsakeTier;
      }
    }
    const leadV3 = brain.profile.bondV3;
    const bloomRes = eggNest.setBondVisuals(
      anyHatched,
      bestNestLevel,
      bestNestProgress,
      bestNestKeepsake,
      leadV3?.stampsToday ?? [],
      (leadV3?.reunionBank ?? 0) > 0,
    );
    if (bloomRes.newlyBloomedTier !== null && !menuShowcaseActive) {
      audio.playNestBloomFanfare();
      scratchPos.set(nestPos.x, nestPos.y + 0.14, nestPos.z);
      particles.burstSparkles(scratchPos, [0xffe066, 0x62d9cb, 0xff9a8b, 0xc084fc], 24);
      particles.burstGoldenHearts(scratchPos, 8);
      for (let i = 0; i < activeSlots.length; i++) {
        activeSlots[i].brain.reactToNestInteraction('bloom', roomWorld.playArea);
      }
      showBondToast(`🌿 Cozy Nest bloomed to Lv ${bloomRes.newlyBloomedTier}!`, 3200, {
        tone: 'celebration',
        iconText: `🌿 ✨ Lv ${bloomRes.newlyBloomedTier}`,
      });
    } else if (bloomRes.newlyBloomedCharm && !menuShowcaseActive) {
      audio.playNestKeepsakeChime();
      eggNest.getHotspotWorldPosition('keepsake_nook', 0, scratchPos);
      particles.burstSparkles(scratchPos, [0xffe066, 0x67e8f9, 0xffffff], 14);
    }
    quickRing.setBondProgress(p.level, p.progress01);
    quickRing.setXylophoneUnlocked(isXylophoneUnlocked(p.level));
    toys.setMusicalRainbowBallEnabled(isMusicalRainbowBallUnlocked(p.level));
    stampCard.refreshIfOpen(brain.profile, roster);
  };
  const pulseBondBar = (): void => {
    if (tabletOverlayActive) {
      tabletHud.pulseBondBar();
    } else if (desktopInteractive) {
      overlay.pulseBondBar();
    }
  };
  const showBondToast = (msg: string, durationMs = 3000, opts?: CelebrationToastOptions): void => {
    if (tabletOverlayActive) {
      tabletHud.showCelebrationToast(msg, durationMs, opts);
    } else if (desktopInteractive) {
      overlay.showCelebrationToast(msg, durationMs, opts);
    }
  };

  const BUBBLE_RAINBOW_COLORS = [0x9bf6ff, 0xffc6ff, 0xfdffb6, 0xa0c4ff, 0xffffff];

  const popBubbleWithJuice = (ev: BubblePopEvent, streak = 1): void => {
    scratchPos.set(ev.x, ev.y, ev.z);
    particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, ev.sizeTier === 'giant' ? 16 : 11);
    audio.withWorldSource(ev.x, ev.y, ev.z, false, () => {
      audio.playBubblePop(ev.sizeTier, streak);
    });
  };

  const spawnBubbleFountain = (
    x: number,
    y: number,
    z: number,
    count = 5,
    dirX = 0,
    dirY = 0.18,
    dirZ = 0,
    playSound = true,
  ): void => {
    gimmicks.activate('bubbles', getGimmickCtx());
    bubbleSim.spawnBurst(x, y, z, count, dirX, dirY, dirZ);
    scratchPos.set(x, y, z);
    particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, 7);
    if (playSound) {
      audio.withWorldSource(x, y, z, false, () => {
        audio.playBubbleBlow();
      });
    }
    if (isPlaydateActive()) {
      playdateDirector.tryFlybyPlayerJumpIn(activeMembers);
    }
  };

  const isPlaydateActive = (): boolean => !menuShowcaseActive && activeSlots.length > 1;

  const syncPlaydateUi = (): void => {
    const sel = getPlaydateSelectionState(roster);
    const active = sel.isMulti && brain.profile.hatched;
    overlay.syncPlaydateState(active, sel.hatchedIds.length, sel.activeIds, sel.hatchedIds, sel.leadId);
    tabletHud.syncPlaydateState(active, sel.hatchedIds.length, sel.activeIds, sel.hatchedIds, sel.leadId);
    quickRing.setPlaydateActive(active);
    quickRing.setPlaydateRosterState(sel.hatchedIds, sel.activeIds);
  };

  const ensureCompanionSlot = async (sid: SpeciesId): Promise<CompanionSlot> => {
    const existing = companions.get(sid);
    const prof = roster.profiles[sid] ?? createInitialProfileForSpecies(sid);
    roster.profiles[sid] = prof;
    const cfg = getSpeciesConfig(sid);
    if (existing) {
      if (!existing.actor.isLoadedForSpecies(sid)) {
        await existing.actor.reloadSpecies(
          sid,
          getEffectiveEquippedWearable(prof.equippedHat, winterSeasonActive),
          getEffectiveEquippedWearable(prof.equippedNeck, winterSeasonActive),
          getEffectiveEquippedWearable(prof.equippedFace, winterSeasonActive),
        );
        await warmUpShaders(existing.actor.root);
      }
      if (!existing.actor.hasWearablesLoaded()) {
        existing.actor.shareWearablesFrom(wearableSourceActor);
      }
      existing.actor.applyWearables(
        getEffectiveEquippedWearable(prof.equippedHat, winterSeasonActive),
        getEffectiveEquippedWearable(prof.equippedNeck, winterSeasonActive),
        getEffectiveEquippedWearable(prof.equippedFace, winterSeasonActive),
      );
      return existing;
    }

    const newActor = new DinoActor(scene);
    await newActor.load(cfg.modelPath, sid);
    newActor.shareWearablesFrom(wearableSourceActor);
    newActor.applyWearables(
      getEffectiveEquippedWearable(prof.equippedHat, winterSeasonActive),
      getEffectiveEquippedWearable(prof.equippedNeck, winterSeasonActive),
      getEffectiveEquippedWearable(prof.equippedFace, winterSeasonActive),
    );
    await warmUpShaders(newActor.root);
    const newThought = new ThoughtBubble3D(scene);
    const newBrain = new PetBrain(prof, { x: nestPos.x, z: nestPos.z }, roomWorld.playArea.floorY);
    const slot: CompanionSlot = {
      speciesId: sid,
      brain: newBrain,
      actor: newActor,
      thoughtBubble: newThought,
      lastSnapshot: null,
    };
    companions.set(sid, slot);
    return slot;
  };

  const focusLeadSpecies = (sid: SpeciesId, pulseHalo = false): void => {
    const slot = companions.get(sid);
    if (!slot) return;
    const cfg = getSpeciesConfig(sid);
    const changed = roster.activeSpeciesId !== sid || brain !== slot.brain || dinoActor !== slot.actor;
    roster.activeSpeciesId = sid;
    brain = slot.brain;
    dinoActor = slot.actor;
    audio.setSpecies(sid);
    quickRing.setSpeciesMode(sid);
    eggNest.setSpeciesTint(cfg.eggTintHex);
    if (changed) {
      eggNest.interactions.resetForSpeciesSwitch();
    }
    eggNest.setHatchedImmediate(brain.profile.hatched || isPlaydateActive());
    overlay.setActiveSpecies(sid);
    tabletHud.setActiveSpecies(sid);
    if (changed && pulseHalo && isPlaydateActive()) {
      slot.actor.pulseLeadFocusHalo(cfg.accentHex);
    }
    syncPlaydateUi();
    syncBondVisuals();
    persistActiveRoster();
  };

  const syncActiveCompanions = async (): Promise<void> => {
    const desiredIds = menuShowcaseActive ? [roster.activeSpeciesId] : getActiveCompanionIds(roster);
    const nextSlots: CompanionSlot[] = [];
    const nextMembers: PlaydateMember[] = [];

    for (let i = 0; i < desiredIds.length; i++) {
      const sid = desiredIds[i];
      const wasActive = activeSlots.some((s) => s.speciesId === sid);
      const slot = await ensureCompanionSlot(sid);
      slot.actor.setHiddenByRoster(false);

      // Spread newly arriving Playdate buddies neatly outside the nest rim so they never clip on spawn!
      if (!wasActive && desiredIds.length > 1) {
        const ang = (i / desiredIds.length) * Math.PI * 2 + 0.35;
        const offR = 0.58;
        const clamped = clampToPlayArea(
          roomWorld.playArea,
          nestPos.x + Math.cos(ang) * offR,
          nestPos.z + Math.sin(ang) * offR,
        );
        slot.brain.setNestPosition(nestPos.x, roomWorld.playArea.floorY, nestPos.z);
        slot.brain.x = clamped.x;
        slot.brain.z = clamped.z;
        slot.brain.y = roomWorld.playArea.floorY;
        slot.brain.state = 'HAPPY_HOP';
        slot.actor.triggerArriveBloom();
        const leadSlot = companions.get(roster.activeSpeciesId);
        if (leadSlot && leadSlot !== slot && leadSlot.brain.isHatchedAndReady()) {
          slot.brain.startBuddyGreet(
            leadSlot.speciesId,
            leadSlot.brain.x,
            leadSlot.brain.z,
            1.88,
            false,
            leadSlot.brain.y,
          );
        }
      }
      nextSlots.push(slot);
      nextMembers.push({ speciesId: sid, brain: slot.brain });
    }

    // Hide any companions not in the active set (including their Thought Bubbles)
    for (const [sid, slot] of companions.entries()) {
      if (!desiredIds.includes(sid)) {
        slot.actor.setHiddenByRoster(true);
        slot.thoughtBubble.root.visible = false;
      }
    }

    activeSlots = nextSlots;
    activeMembers = nextMembers;
    playdateDirector.syncNapOffsets(activeMembers);
    focusLeadSpecies(roster.activeSpeciesId, false);
    overlay.syncRoster(roster);
    syncPlaydateUi();
  };

  const findActiveCompanionByPetRay = (
    ray: THREE.Ray,
  ): { slot: CompanionSlot; zone: ReturnType<DinoActor['raycastPetZone']> } | null => {
    // Check Lead Dino first, then buddies against fine bone-bound pet/groom zones
    const leadZone = dinoActor.raycastPetZone(ray);
    const leadSlot = companions.get(roster.activeSpeciesId);
    if (leadZone && leadSlot && activeSlots.includes(leadSlot)) {
      return { slot: leadSlot, zone: leadZone };
    }
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (slot === leadSlot || !slot.brain.isHatchedAndReady()) continue;
      const z = slot.actor.raycastPetZone(ray);
      if (z) return { slot, zone: z };
    }
    // Forgiving body fallback via each dino's hitTarget so stroking chest/back/sides never drops frames!
    let bestSlot: CompanionSlot | null = null;
    let bestDist = Infinity;
    let bestHitY = 0;
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      const hits = raycaster.intersectObject(slot.actor.hitTarget, false);
      if (hits.length > 0 && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
        bestSlot = slot;
        bestHitY = hits[0].point.y;
      }
    }
    if (bestSlot) {
      const scale = bestSlot.actor.root.scale.y;
      const fallbackZone = bestHitY > bestSlot.brain.y + 0.22 * scale ? 'head' : 'belly';
      return { slot: bestSlot, zone: fallbackZone };
    }
    return null;
  };

  const findActiveCompanionByHitRay = (): CompanionSlot | null => {
    let best: CompanionSlot | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      const hits = raycaster.intersectObject(slot.actor.hitTarget, false);
      if (hits.length > 0 && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
        best = slot;
      }
    }
    return best;
  };

  const findActiveCompanionByPoint = (
    worldPoint: THREE.Vector3,
  ): { slot: CompanionSlot; zone: ReturnType<DinoActor['hitTestPointZone']> } | null => {
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      const z = slot.actor.hitTestPointZone(worldPoint);
      if (z) return { slot, zone: z };
    }
    return null;
  };

  const getActiveSlotBySpecies = (sid: SpeciesId): CompanionSlot | null => {
    for (let i = 0; i < activeSlots.length; i++) {
      if (activeSlots[i].speciesId === sid) return activeSlots[i];
    }
    return null;
  };

  const photoFlashEl = document.createElement('div');
  photoFlashEl.className = 'photo-flash-overlay';
  container.appendChild(photoFlashEl);
  let photoFlashTimer: number | null = null;

  const triggerPartyChorus = (): void => {
    audio.unlock();
    if (!isPlaydateActive()) {
      gimmicks.activate('trick', getGimmickCtx());
      brain.performTrick('happy_dance');
      return;
    }
    gimmicks.activate('party_chorus', getGimmickCtx());
    const joined = playdateDirector.triggerGroupChorus(activeMembers, 'happy_dance', roster.activeSpeciesId);
    if (joined > 0) {
      showBondToast(`🎉 Party Dance! All ${joined} dinos dancing together!`, 2400, {
        tone: 'celebration',
        iconText: '🎉 🐾 🎶',
      });
      persistActiveRoster();
    }
  };

  const triggerPicnicScatter = (originOverride?: THREE.Vector3): void => {
    audio.unlock();
    if (!isPlaydateActive()) return;
    gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: Math.max(1, activeSlots.length) });

    const activeCam = getActiveTabletCamera();
    if (originOverride) {
      scratchPos.copy(originOverride);
    } else {
      activeCam.getWorldPosition(scratchPos);
      scratchPos.y = Math.max(roomWorld.playArea.floorY + 0.85, scratchPos.y - 0.15);
    }
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const activeIds = activeSlots.filter((s) => s.brain.isHatchedAndReady()).map((s) => s.speciesId);
    const spawned = toys.spawnPicnicScatter(scratchPos, scratchDir, activeIds, roomWorld.playArea);
    if (spawned > 0) {
      gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: spawned });
      audio.playPicnicScatter();
      particles.burstSparkles(scratchPos, [0xffe37d, 0x7ef2e4, 0x8ce076, 0xff9ec4], 20);
      showBondToast(`🧺 Picnic Time! Favorite snacks scattered for all ${spawned} dinos!`, 2600, {
        tone: 'action',
        iconText: '🧺 🫐 🐟',
      });
      updateHintForState();
      if (tabletOverlayActive) updateTabletHint();
    }
  };

  const triggerGatherPose = (): void => {
    audio.unlock();
    if (!isPlaydateActive()) return;
    gimmicks.activate('gather_pose', getGimmickCtx());

    const activeCam = getActiveTabletCamera();
    activeCam.getWorldPosition(scratchPos);
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const slots = playdateDirector.triggerGatherPose(
      activeMembers,
      scratchPos.x,
      scratchPos.z,
      scratchDir.x,
      scratchDir.z,
      roomWorld.playArea,
      7.2,
    );
    if (slots.length > 0) {
      audio.playClapSound();
      const midX = slots.reduce((acc, s) => acc + s.x, 0) / slots.length;
      const midZ = slots.reduce((acc, s) => acc + s.z, 0) / slots.length;
      scratchCarryPos.set(midX, roomWorld.playArea.floorY + 0.35, midZ);
      particles.burstSparkles(scratchCarryPos, [0xffd84d, 0x9bf6ff, 0xff9ec4, 0xffffff], 22);
      showBondToast(`📸 Gather Pose! Calling all ${slots.length} dinos for a group photo!`, 2600, {
        tone: 'action',
        iconText: '📸 🐾 ✨',
      });
      updateHintForState();
      if (tabletOverlayActive) updateTabletHint();
    }
  };

  const captureGroupPhoto = (): void => {
    audio.unlock();
    audio.playPhotoShutter();

    // Crisp white flash animation
    photoFlashEl.classList.add('flash');
    void photoFlashEl.offsetWidth;
    if (photoFlashTimer !== null) window.clearTimeout(photoFlashTimer);
    photoFlashTimer = window.setTimeout(() => {
      photoFlashEl.classList.remove('flash');
      photoFlashTimer = null;
    }, 60);

    try {
      const activeCam = getActiveTabletCamera();
      renderer.render(scene, activeCam);
      const glCanvas = renderer.domElement;
      const outW = glCanvas.width || window.innerWidth;
      const outH = glCanvas.height || window.innerHeight;

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return;

      // Composite live rear camera video OR Photo Playroom backdrop underneath the WebGL canvas!
      const camVideo = isCameraArActive ? cameraAr.getVideoElement() : null;
      const roomImg =
        isPhotoPlayroomActive || desktopPhotoBackdropActive ? photoPlayroom.getImageElement() : null;
      if (camVideo && camVideo.videoWidth > 0 && camVideo.videoHeight > 0) {
        const vw = camVideo.videoWidth;
        const vh = camVideo.videoHeight;
        const scale = Math.max(outW / vw, outH / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        ctx.drawImage(camVideo, (outW - dw) * 0.5, (outH - dh) * 0.5, dw, dh);
      } else if (roomImg && roomImg.naturalWidth > 0 && roomImg.naturalHeight > 0) {
        const iw = roomImg.naturalWidth;
        const ih = roomImg.naturalHeight;
        const scale = Math.max(outW / iw, outH / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(roomImg, (outW - dw) * 0.5, (outH - dh) * 0.5, dw, dh);
      }
      ctx.drawImage(glCanvas, 0, 0, outW, outH);

      // Hang the freshly snapped living-room memory right inside the right-hand oak gallery frame!
      try {
        livingRoomActor.setCapturedPhotoSnapshot(outCanvas.toDataURL('image/jpeg', 0.85));
      } catch {
        // Ignore if tainted canvas in exotic environments
      }

      outCanvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        a.href = url;
        a.download = `ar-dino-playdate-${ts}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        showBondToast('📷 Group Photo saved!!', 2200, { tone: 'celebration', iconText: '📷 ✨ 💛' });
      }, 'image/png');
    } catch {
      showBondToast('📷 Say cheese!!', 1800, { tone: 'action', iconText: '📷 ✨' });
    }
  };

  const farewellTimers = new Map<SpeciesId, number>();
  let bandJamLastBeatMs = 0;
  let bandJamMusicActive = false;
  let bandJamStepAccum = 0;
  let bandJamStepIndex = 0;
  let bandJamSoloSpecies: SpeciesId | null = null;
  let bandJamSoloTimer = 0;
  const bandJamFinaleSpeciesScratch: SpeciesId[] = [];
  const bandMouthPosScratch = new THREE.Vector3();
  const bandStageTargetsPool: BandInstrumentStageTarget[] = [];
  const bandLivePosePool: BandInstrumentLivePose[] = [
    { speciesId: 'rex_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'ptero_mini', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'trike_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'brachio_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
  ];
  const activeBandLivePoses: BandInstrumentLivePose[] = [];

  const stopBandJamMusic = (playFinale: boolean): void => {
    const wasActive = bandJamMusicActive;
    bandJamMusicActive = false;
    bandJamStepAccum = 0;
    bandJamSoloSpecies = null;
    bandJamSoloTimer = 0;
    if (playFinale && wasActive) {
      bandJamFinaleSpeciesScratch.length = 0;
      for (let i = 0; i < activeSlots.length; i++) {
        bandJamFinaleSpeciesScratch.push(activeSlots[i].speciesId);
      }
      audio.playBandFinaleCadence(bandJamFinaleSpeciesScratch);
    }
  };

  const triggerBandJam = (holdPositionOverride?: THREE.Vector3): void => {
    audio.unlock();
    if (!isPlaydateActive()) {
      showBondToast('🐾 Invite 2+ dinos for Dino Band Jam!', 2200, { iconText: '🥁 🐾' });
      return;
    }
    if (
      (toys.hasActiveBandInstruments() || toys.isTambourineActive()) &&
      playdateDirector.isBandJamActive(activeMembers)
    ) {
      gimmicks.dismiss('band_jam', 'manual_toggle', getGimmickCtx());
      showBondToast('🥁 Band Jam finale! Great music!!', 2000, { tone: 'info', iconText: '🥁 🎶 ✨' });
      updateHintForState();
      if (tabletOverlayActive) updateTabletHint();
      return;
    }
    gimmicks.activate('band_jam', getGimmickCtx(), { durationSec: 17.5 });

    const activeCam = getActiveTabletCamera();
    activeCam.getWorldPosition(scratchPos);
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const slots = playdateDirector.triggerBandJam(
      activeMembers,
      scratchPos.x,
      scratchPos.z,
      scratchDir.x,
      scratchDir.z,
      roomWorld.playArea,
      16.5,
    );
    if (slots.length > 0) {
      livingRoomController.stopRecordPlayer();
      bandJamMusicActive = true;
      bandJamStepAccum = 0;
      bandJamStepIndex = 0;
      bandJamSoloSpecies = null;
      bandJamSoloTimer = 0;

      bandStageTargetsPool.length = 0;
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        cx += s.x;
        cz += s.z;
        const prof = roster.profiles[s.speciesId];
        bandStageTargetsPool.push({
          speciesId: s.speciesId,
          slotX: s.x,
          slotZ: s.z,
          faceX: s.faceX,
          faceZ: s.faceZ,
          scale: prof ? getPetScale(prof) : 1,
        });
      }
      const targetsSnapshot = bandStageTargetsPool.slice();
      const stageFloorY = roomWorld.playArea.floorY;
      void toys.ensureBandInstrumentsLoaded().then(() => {
        if (playdateDirector.isBandJamActive(activeMembers)) {
          toys.spawnBandInstruments(targetsSnapshot, stageFloorY);
        }
      });

      // Only spawn the hand-held conductor tambourine when explicitly held in Quest 3 hands/controllers
      // (never floating disembodied in mid-air on Desktop / Tablet / Photo Playroom!)
      if (holdPositionOverride) {
        const yaw = Math.atan2(scratchPos.x - holdPositionOverride.x, scratchPos.z - holdPositionOverride.z);
        toys.spawnTambourine(holdPositionOverride, yaw, true);
      }

      scratchCarryPos.set(cx / slots.length, stageFloorY + 0.34, cz / slots.length);
      audio.playBandCountIn();
      particles.burstMusicalNotes(scratchCarryPos, 8, true);
      showBondToast('🥁 Dino Band Jam! Tap any dino or instrument for a Solo Riff!', 2800, {
        tone: 'celebration',
        iconText: '🥁 🐾 🎶',
      });
      updateHintForState();
      if (tabletOverlayActive) updateTabletHint();
    }
  };

  const hitBandJamBeat = (soloSpeciesId: SpeciesId | null = null): void => {
    const nowMs = performance.now();
    if (nowMs - bandJamLastBeatMs < 140) return;
    bandJamLastBeatMs = nowMs;
    audio.unlock();
    const beatNum = playdateDirector.getBandBeatCount() + 1;
    const isAccent = soloSpeciesId !== null || beatNum % 4 === 0;
    if (soloSpeciesId !== null) {
      bandJamSoloSpecies = soloSpeciesId;
      bandJamSoloTimer = 1.35;
    }
    if (toys.isTambourineActive()) {
      toys.triggerTambourineBeat(isAccent);
      toys.getTambourinePosition(scratchPos);
      particles.burstMusicalNotes(scratchPos, isAccent ? 6 : 3, true);
    }
    if (toys.hasActiveBandInstruments()) {
      toys.pulseBandInstrument(soloSpeciesId, isAccent);
      if (soloSpeciesId !== null) {
        if (toys.getBandInstrumentPosition(soloSpeciesId, scratchPos)) {
          particles.burstMusicalNotes(scratchPos, 7, true);
        }
      } else {
        for (let i = 0; i < activeSlots.length; i++) {
          if (toys.getBandInstrumentPosition(activeSlots[i].speciesId, scratchPos)) {
            particles.burstMusicalNotes(scratchPos, isAccent ? 4 : 2, true);
          }
        }
      }
    }
    if (soloSpeciesId === null) {
      audio.playBandConductorAccent(beatNum);
    }
    playdateDirector.triggerBandBeat(activeMembers, soloSpeciesId);
    if (beatNum > 0 && beatNum % 4 === 0 && activeMembers.length >= 2) {
      const res = recordHerdCoopMoment(roster, activeMembers[0].speciesId, activeMembers[1].speciesId);
      if (res.tierUp) {
        const tierLabel = getHerdFamiliarityLabel(res.tier);
        scratchPos.set(nestPos.x, nestPos.y + 0.45, nestPos.z);
        particles.burstGoldenHearts(scratchPos, 10);
        showBondToast(`💛 Herd Bond Up! ${tierLabel}!`, 2600, {
          tone: 'celebration',
          iconText: '💛 🐾 ✨',
        });
      }
      persistActiveRoster();
    }
  };

  const togglePlaydateMemberInRoom = async (speciesId: SpeciesId): Promise<void> => {
    audio.unlock();
    if (!roster.profiles[speciesId]?.hatched) {
      showBondToast('🥚 Hatch that egg first to invite them!', 2200, { iconText: '🥚 🐾' });
      return;
    }
    // Cancel any pending farewell if re-invited mid-wave
    const prevTimer = farewellTimers.get(speciesId);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
      farewellTimers.delete(speciesId);
    }

    const res = togglePlaydateMember(roster, speciesId);
    if (!res.changed) {
      showBondToast('🐾 Keep at least 1 dino in your room!', 1900, { iconText: '🐾 💛' });
      return;
    }

    if (res.removed && !menuShowcaseActive) {
      const remainingBrains = activeSlots.filter((s) => s.speciesId !== res.removed).map((s) => s.brain);
      const remainingIds = activeSlots.filter((s) => s.speciesId !== res.removed).map((s) => s.speciesId);
      gimmicks.transition('playdate_member_removed', {
        activeBrains: activeSlots.map((s) => s.brain),
        activeSpeciesIds: remainingIds,
        leadSpeciesId: roster.activeSpeciesId,
        isPlaydateActive: remainingBrains.length > 1,
        removedSpeciesId: res.removed,
      });
      toys.hideBandInstrumentForSpecies(res.removed);
      const departing = companions.get(res.removed);
      if (departing) {
        departing.brain.startBuddyFarewell(playerHeadWorld.x, playerHeadWorld.z, 0.82);
        audio.playWaveHello();
        showBondToast(`👋 ${getPetDisplayName(departing.brain.profile, true)} waved bye for now!`, 2000, {
          tone: 'info',
          iconText: `👋 ${speciesEmoji(res.removed)}`,
        });
        focusLeadSpecies(roster.activeSpeciesId, false);
        syncPlaydateUi();
        persistActiveRoster();
        const tid = window.setTimeout(() => {
          farewellTimers.delete(res.removed!);
          departing.actor.getHeadWorldPosition(scratchPos);
          particles.burstSparkles(scratchPos, [0xffd84d, 0x9bf6ff, 0xffffff], 14);
          void syncActiveCompanions();
        }, 820);
        farewellTimers.set(res.removed, tid);
        return;
      }
    }

    await syncActiveCompanions();
    persistActiveRoster();
    if (res.invited && !menuShowcaseActive) {
      const arrived = companions.get(res.invited);
      if (arrived) {
        arrived.actor.getHeadWorldPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 20);
        const cfg = getSpeciesConfig(res.invited);
        audio.withSpeciesVoice(cfg.voicePitchMultiplier, res.invited === 'ptero_mini', () =>
          audio.playChirp(0.95),
        );
        showBondToast(
          `🐾 ${getPetDisplayName(arrived.brain.profile, true)} joined the Playdate! (${res.activeIds.length})`,
          2200,
          { tone: 'celebration', iconText: `🐾 ${speciesEmoji(res.invited)} ✨` },
        );
      }
    }
    updateHintForState();
    if (tabletOverlayActive) updateTabletHint();
  };

  const inviteAllPlaydateFriends = async (): Promise<void> => {
    audio.unlock();
    if (!canActivatePlaydate(roster)) {
      const count = getHatchedSpeciesIds(roster).length;
      showBondToast(`🥚 Hatch 2+ eggs for Playdate! (${count}/${ALL_SPECIES_IDS.length})`, 2600, {
        iconText: '🥚 🥚 🐾',
      });
      return;
    }
    for (const tid of farewellTimers.values()) window.clearTimeout(tid);
    farewellTimers.clear();
    setPlaydateAll(roster);
    await syncActiveCompanions();
    persistActiveRoster();
    if (!menuShowcaseActive) {
      scratchPos.set(nestPos.x, nestPos.y + 0.35, nestPos.z);
      particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xd86e46, 0xffffff], 28);
      showBondToast(`🐾 Playdate Party! All ${activeSlots.length} dinos together!`, 2400, {
        tone: 'celebration',
        iconText: '🐾 ✨ 💛',
      });
    }
    updateHintForState();
    if (tabletOverlayActive) updateTabletHint();
  };

  const setSoloPlaydateMode = async (): Promise<void> => {
    audio.unlock();
    for (const tid of farewellTimers.values()) window.clearTimeout(tid);
    farewellTimers.clear();
    gimmicks.transition('playdate_solo_exit', {
      activeBrains: activeSlots.map((s) => s.brain),
      activeSpeciesIds: [roster.activeSpeciesId],
      leadSpeciesId: roster.activeSpeciesId,
      isPlaydateActive: false,
    });
    setPlaydateSolo(roster, roster.activeSpeciesId);
    await syncActiveCompanions();
    persistActiveRoster();
    if (!menuShowcaseActive) {
      showBondToast(`Single Dino Mode — ${getSpeciesConfig(roster.activeSpeciesId).shortName}`, 2000, {
        tone: 'info',
        iconText: '🦖 ✨',
      });
    }
    updateHintForState();
    if (tabletOverlayActive) updateTabletHint();
  };

  const togglePlaydateMode = async (): Promise<boolean> => {
    audio.unlock();
    if (!canActivatePlaydate(roster)) {
      const count = getHatchedSpeciesIds(roster).length;
      showBondToast(`🥚 Hatch 2+ eggs for Playdate! (${count}/${ALL_SPECIES_IDS.length})`, 2800, {
        iconText: '🥚 🥚 🐾',
      });
      syncPlaydateUi();
      return false;
    }

    const sel = getPlaydateSelectionState(roster);
    if (sel.isMulti) {
      await setSoloPlaydateMode();
      return false;
    }
    await inviteAllPlaydateFriends();
    return isPlaydateActive();
  };

  const switchSpecies = async (nextId: SpeciesId): Promise<void> => {
    if (isSwitchingSpecies) return;
    if (nextId === roster.activeSpeciesId && activeSlots.some((s) => s.speciesId === nextId)) return;
    isSwitchingSpecies = true;
    try {
      persistActiveRoster();
      const nextProfile = roster.profiles[nextId] ?? createInitialProfileForSpecies(nextId);

      // In Playdate Mode, tapping a dino ALREADY in the room focuses it as Lead Dino!
      if (isPlaydateActive() && nextProfile.hatched && activeSlots.some((s) => s.speciesId === nextId)) {
        await ensureCompanionSlot(nextId);
        focusLeadSpecies(nextId, true);
        gimmicks.transition('playdate_focus_switch', getGimmickCtx());
        if (overlay.getActiveTool() !== 'bubbles') overlay.setActiveTool('hand');
        if (tabletHud.getActiveTool() !== 'bubbles') tabletHud.setActiveTool('hand');
        const slot = companions.get(nextId);
        if (slot) {
          slot.actor.getHeadWorldPosition(scratchPos);
          particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 12);
          audio.playChirp(0.9);
        }
        updateHintForState();
        return;
      }

      // Single Mode OR switching to an unhatched species to hatch its egg:
      const targetSlot = await ensureCompanionSlot(nextId);
      targetSlot.actor.resetVisualScale();

      gimmicks.transition('species_switch', getGimmickCtx());
      heldItem = null;
      if (roster.displayMode === 'custom') {
        roster.displayMode = 'single';
        roster.playdateMembers = [nextId];
      }

      roster.activeSpeciesId = nextId;
      roster.profiles[nextId] = nextProfile;

      // Keep the Cozy Floor Nest strictly static where the player placed it!
      // If the player walked away (> 1.8 m) and switched to an already-hatched dino in AR,
      // bring only the newly active dino in front of them while leaving the nest untouched.
      const nestFloorY = Number.isFinite(nestPos.y) ? nestPos.y : roomWorld.playArea.floorY;
      targetSlot.brain.setNestPosition(nestPos.x, nestFloorY, nestPos.z);
      let sparkleX = nestPos.x;
      let sparkleY = nestFloorY;
      let sparkleZ = nestPos.z;
      if (
        nextProfile.hatched &&
        (isArActive || isCameraArActive) &&
        Math.hypot(playerHeadWorld.x - nestPos.x, playerHeadWorld.z - nestPos.z) > 1.8
      ) {
        const cam = isArActive ? renderer.xr.getCamera() : camera;
        cam.getWorldDirection(scratchDir);
        const hLen = Math.hypot(scratchDir.x, scratchDir.z);
        const fx = hLen > 0.05 ? scratchDir.x / hLen : 0;
        const fz = hLen > 0.05 ? scratchDir.z / hLen : -1;
        const clampedSpawn = clampToPlayArea(
          roomWorld.playArea,
          playerHeadWorld.x + fx * 1.05,
          playerHeadWorld.z + fz * 1.05,
        );
        targetSlot.brain.x = clampedSpawn.x;
        targetSlot.brain.y = roomWorld.playArea.floorY;
        targetSlot.brain.z = clampedSpawn.z;
        sparkleX = clampedSpawn.x;
        sparkleY = roomWorld.playArea.floorY;
        sparkleZ = clampedSpawn.z;
      }

      if (nextProfile.hatched && targetSlot.brain.state === 'EGG_IDLE') {
        targetSlot.brain.state = 'HAPPY_HOP';
      }
      await syncActiveCompanions();

      overlay.setHandPerchOffered('right', false);
      overlay.setHandPerchOffered('left', false);
      overlay.setActiveTool('hand');
      tabletScreenPerchOffered = false;
      tabletHud.setScreenPerchActive(false);
      tabletHud.setActiveTool('hand');
      persistActiveRoster();

      if (menuShowcaseActive) {
        showcaseEmoteCursor = 0;
        frameMenuShowcaseCamera();
        scheduleShowcaseCameraReframe();
        triggerMenuShowcaseGreet(true);
      } else {
        scratchPos.set(sparkleX, sparkleY + 0.28, sparkleZ);
        particles.burstSparkles(
          scratchPos,
          nextId === 'ptero_mini'
            ? [0xd69e2e, 0xc98b44, 0xffffff]
            : nextId === 'trike_baby'
              ? [0xd86e46, 0xf0c975, 0xffffff]
              : [0x45b7aa, 0xffe37d, 0xffffff],
          24,
        );
        audio.withSpecies(nextId, () => {
          audio.playChirp(0.95);
        });
      }
      updateHintForState();
    } catch (err) {
      console.error('Failed to switch dinosaur species:', err);
    } finally {
      isSwitchingSpecies = false;
    }
  };

  const applyActivePlayerProfile = async (): Promise<void> => {
    gimmicks.transition('profile_reset', getGimmickCtx());
    heldItem = null;

    const activeKid = getActivePlayerProfile(profilesState);
    roster = activeKid.roster;

    // Rebind every already-loaded companion slot to this kid's isolated PetProfile (reusing loaded 3D meshes!)
    for (const [sid, slot] of companions.entries()) {
      const kidPet = roster.profiles[sid] ?? createInitialProfileForSpecies(sid);
      roster.profiles[sid] = kidPet;
      slot.brain = new PetBrain(kidPet, { x: nestPos.x, z: nestPos.z }, roomWorld.playArea.floorY);
      slot.lastSnapshot = null;
      slot.thoughtBubble.root.visible = false;
      slot.actor.resetVisualScale();
      slot.actor.applyWearables(
        getEffectiveEquippedWearable(kidPet.equippedHat, winterSeasonActive),
        getEffectiveEquippedWearable(kidPet.equippedNeck, winterSeasonActive),
        getEffectiveEquippedWearable(kidPet.equippedFace, winterSeasonActive),
      );
    }

    await ensureCompanionSlot(roster.activeSpeciesId);
    await syncActiveCompanions();

    overlay.setHandPerchOffered('right', false);
    overlay.setHandPerchOffered('left', false);
    overlay.setActiveTool('hand');
    tabletHud.setScreenPerchActive(false);
    tabletHud.setActiveTool('hand');
    overlay.syncPlayerProfiles(profilesState);
    overlay.syncRoster(roster);
    syncPlaydateUi();
    updateHintForState();

    if (menuShowcaseActive) {
      showcaseEmoteCursor = 0;
      frameMenuShowcaseCamera();
      scheduleShowcaseCameraReframe();
      triggerMenuShowcaseGreet(true);
    }
  };

  const switchPlayerProfile = async (profileId: string): Promise<void> => {
    audio.unlock();
    if (profileId === profilesState.activeProfileId) return;
    persistActiveRoster();
    if (!setActivePlayerProfile(profilesState, profileId)) return;
    savePlayerProfiles(storage, profilesState);
    await applyActivePlayerProfile();
  };

  const handleCreateProfile = async (input: {
    name: string;
    avatar: ProfileAvatarId;
    colorHex: string;
  }): Promise<void> => {
    audio.unlock();
    persistActiveRoster();
    const created = createPlayerProfile(profilesState, input);
    if (!created) return;
    savePlayerProfiles(storage, profilesState);
    await applyActivePlayerProfile();
  };

  const handleUpdateProfile = (
    profileId: string,
    patch: { name: string; avatar: ProfileAvatarId; colorHex: string },
  ): void => {
    audio.unlock();
    if (!updatePlayerProfile(profilesState, profileId, patch)) return;
    savePlayerProfiles(storage, profilesState);
    overlay.syncPlayerProfiles(profilesState);
  };

  const handleDeleteProfile = async (profileId: string): Promise<boolean> => {
    audio.unlock();
    persistActiveRoster();
    const wasActive = profileId === profilesState.activeProfileId;
    const deleted = deletePlayerProfile(profilesState, profileId);
    if (!deleted) return false;
    savePlayerProfiles(storage, profilesState);
    if (wasActive) {
      await applyActivePlayerProfile();
    } else {
      overlay.syncPlayerProfiles(profilesState);
    }
    return true;
  };

  const handleRenamePet = (speciesId: SpeciesId, nickname: string | null): void => {
    audio.unlock();
    const clean = sanitizePetNickname(nickname);
    const prof = roster.profiles[speciesId] ?? createInitialProfileForSpecies(speciesId);
    prof.nickname = clean;
    roster.profiles[speciesId] = prof;
    const slot = companions.get(speciesId);
    if (slot) {
      slot.brain.profile.nickname = clean;
    }
    if (speciesId === roster.activeSpeciesId) {
      brain.profile.nickname = clean;
    }
    persistActiveRoster();
    overlay.syncRoster(roster);
    updateHintForState();
    audio.withSpecies(speciesId, () => {
      audio.playChirp(0.95);
    });
    if (menuShowcaseActive && speciesId === roster.activeSpeciesId) {
      triggerMenuShowcaseGreet(false);
    }
  };

  let desktopTugDragging = false;
  let tabletTugDragging = false;
  let tugFloorIdleTimer = 0;

  // Pre-allocated zero-GC GimmickCoordinator context & scoped audio timer registry
  const gimmickActiveBrainsScratch: PetBrain[] = [];
  const gimmickActiveSpeciesScratch: SpeciesId[] = [];
  const gimmickCtxScratch = {
    activeBrains: gimmickActiveBrainsScratch as readonly PetBrain[],
    activeSpeciesIds: gimmickActiveSpeciesScratch as readonly SpeciesId[],
    leadSpeciesId: roster.activeSpeciesId,
    isPlaydateActive: false,
  };
  const getGimmickCtx = (): GimmickTransitionContext => {
    gimmickActiveBrainsScratch.length = 0;
    gimmickActiveSpeciesScratch.length = 0;
    for (let i = 0; i < activeSlots.length; i++) {
      gimmickActiveBrainsScratch.push(activeSlots[i].brain);
      gimmickActiveSpeciesScratch.push(activeSlots[i].speciesId);
    }
    gimmickCtxScratch.leadSpeciesId = roster.activeSpeciesId;
    gimmickCtxScratch.isPlaydateActive = isPlaydateActive();
    return gimmickCtxScratch;
  };

  const gimmickAudioTimers = new Map<GimmickId, number[]>();
  const cancelGimmickAudioTimers = (id: GimmickId): void => {
    const list = gimmickAudioTimers.get(id);
    if (!list || list.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      window.clearTimeout(list[i]);
    }
    list.length = 0;
  };
  const scheduleGimmickAudio = (id: GimmickId, delayMs: number, fn: () => void): void => {
    const existing = gimmickAudioTimers.get(id);
    const list = existing ?? [];
    if (!existing) {
      gimmickAudioTimers.set(id, list);
    }
    const tid = window.setTimeout(() => {
      const idx = list.indexOf(tid);
      if (idx >= 0) list.splice(idx, 1);
      if (gimmicks.isActiveOrResting(id)) {
        fn();
      }
    }, delayMs);
    list.push(tid);
  };

  const clearHandPerchOffersState = (): void => {
    desktopRightHandOffered = false;
    desktopLeftHandOffered = false;
    desktopRightHand.group.visible = false;
    desktopLeftHand.group.visible = false;
    arRightPerchRing.visible = false;
    arLeftPerchRing.visible = false;
    tabletScreenPerchOffered = false;
    overlay.setHandPerchOffered('right', false);
    overlay.setHandPerchOffered('left', false);
    tabletHud.setScreenPerchActive(false);
  };

  const gimmicks = new GimmickCoordinator(
    createProductionGimmickAdapter({
      toys,
      bubbleSim,
      snowballSim,
      playdateDirector,
      clearTugInputState: () => {
        desktopTugDragging = false;
        tabletTugDragging = false;
        tugFloorIdleTimer = 0;
      },
      clearHandPerchOffers: clearHandPerchOffersState,
      stopBandJam: (playFinale) => {
        playdateDirector.stopBandJam(activeMembers);
        stopBandJamMusic(playFinale);
      },
      clearHeldInputIfMatches: (id) => {
        if (heldItem && HELD_ITEM_TO_GIMMICK[heldItem.kind] === id) {
          heldItem = null;
        }
      },
      cancelScopedAudio: (id, reason) => {
        cancelGimmickAudioTimers(id);
        if (id === 'band_jam') {
          stopBandJamMusic(reason === 'expired' || reason === 'manual_toggle');
        }
      },
    }),
  );

  /** Calls the lead dino (and all active Playdate buddies into cuddle-pile slots) to sleep in the Cozy Nest. */
  const callDinosToBedtime = (): void => {
    gimmicks.transition('bedtime', getGimmickCtx());
    heldItem = null;
    if (overlay.getActiveTool() !== 'hand') overlay.setActiveTool('hand');
    if (tabletHud.getActiveTool() !== 'hand') tabletHud.setActiveTool('hand');
    if (isPlaydateActive()) {
      playdateDirector.syncNapOffsets(activeMembers);
      if (brain.state !== 'SLEEPING') {
        brain.toggleNap(roomWorld.playArea);
      }
      playdateDirector.notifyContagiousYawn(activeMembers, roster.activeSpeciesId, true);
      for (let i = 0; i < activeSlots.length; i++) {
        const sb = activeSlots[i].brain;
        if (sb.profile.hatched && !sb.isHeadingToSleep()) {
          sb.toggleNap(roomWorld.playArea);
        }
      }
    } else if (brain.state !== 'SLEEPING') {
      brain.toggleNap(roomWorld.playArea);
    }
  };

  /** Unified tool-selection transition shared by Desktop Preview, Tablet/iOS HUD & Photo Playroom! */
  const applySelectedTool = (tool: DesktopTool): void => {
    audio.unlock();
    const ctx = getGimmickCtx();
    gimmicks.selectTool(tool, ctx);
    if (tool === 'firefly') {
      gimmicks.activate('firefly', ctx);
      const startPos = new THREE.Vector3(brain.x + 0.35, nestPos.y + 0.16, brain.z + 0.35);
      toys.setFireflyActive(true, startPos);
      audio.playFireflyChime();
    }
    if (tool !== 'hand' && brain.isHatchedAndReady()) {
      brain.triggerMenuAnticipation(tool);
    }
  };

  const selectDesktopTool = (tool: DesktopTool): void => {
    applySelectedTool(tool);
    updateHintForState();
  };

  const resetEgg = (targetSpeciesId?: SpeciesId): void => {
    const targetSid = targetSpeciesId ?? roster.activeSpeciesId;
    const isLeadTarget = targetSid === roster.activeSpeciesId;
    const fresh = createInitialProfileForSpecies(targetSid);
    roster.profiles[targetSid] = fresh;

    const targetSlot = companions.get(targetSid);
    if (targetSlot) {
      Object.assign(targetSlot.brain.profile, fresh);
      targetSlot.brain.resetToEgg({ x: nestPos.x, z: nestPos.z }, nestPos.y);
      targetSlot.actor.applyWearables(null, null, null);
      targetSlot.actor.resetVisualScale();
      targetSlot.thoughtBubble.root.visible = false;
      targetSlot.lastSnapshot = null;
    }

    if (isLeadTarget) {
      Object.assign(brain.profile, fresh);
      brain.resetToEgg({ x: nestPos.x, z: nestPos.z }, nestPos.y);
      dinoActor.applyWearables(null, null, null);
      dinoActor.resetVisualScale();
      gimmicks.transition('egg_reset', getGimmickCtx());
      heldItem = null;
      eggNest.interactions.resetForSpeciesSwitch();
      eggNest.setHatchedImmediate(false);
      overlay.setActiveTool('hand');
      tabletHud.setActiveTool('hand');
    }

    if (!canActivatePlaydate(roster)) {
      roster.displayMode = 'single';
    }

    persistActiveRoster();
    void syncActiveCompanions();
    overlay.syncRoster(roster);
    syncPlaydateUi();
    syncBondVisuals();

    if (isLeadTarget) {
      scratchPos.copy(eggNest.root.position);
      scratchPos.y += 0.16;
      particles.burstSparkles(scratchPos, [0xffe49e, 0x8ef5e8, 0xffffff], 18);
      audio.playEggTap(0.2);
    }

    updateHintForState();
  };

  const toggleDesktopHandPerch = (side: HandPerchSide): boolean => {
    audio.unlock();
    if (!getSpeciesConfig(brain.profile.speciesId).canPerchOnHand) {
      desktopRightHandOffered = false;
      desktopLeftHandOffered = false;
      desktopRightHand.group.visible = false;
      desktopLeftHand.group.visible = false;
      return false;
    }
    if (side === 'right') {
      desktopRightHandOffered = !desktopRightHandOffered;
      desktopRightHand.group.visible = desktopRightHandOffered && !isArActive;
    } else {
      desktopLeftHandOffered = !desktopLeftHandOffered;
      desktopLeftHand.group.visible = desktopLeftHandOffered && !isArActive;
    }
    if (desktopRightHandOffered || desktopLeftHandOffered) {
      gimmicks.activate('hand_perch', getGimmickCtx());
      controls.target.set(0.0, 0.94, 0.42);
    } else {
      gimmicks.dismiss('hand_perch', 'manual_toggle', getGimmickCtx());
      controls.target.set(0.0, 0.28, 0.0);
    }
    updateHintForState();
    return side === 'right' ? desktopRightHandOffered : desktopLeftHandOffered;
  };

  const triggerDesktopClapRecall = (): void => {
    audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    gimmicks.activate('clap_recall', getGimmickCtx());
    audio.playClapSound();
    brain.triggerClapRecall(
      roomWorld.playArea,
      { x: playerHeadWorld.x, z: playerHeadWorld.z },
      playerHeadWorld.y,
    );
    updateHintForState();
  };

  const spawnDesktopThermal = (): void => {
    audio.unlock();
    const pteroSlot = getActiveSlotBySpecies('ptero_mini');
    if (!pteroSlot || !pteroSlot.brain.isHatchedAndReady()) return;
    gimmicks.activate('thermal', getGimmickCtx());
    toys.spawnThermal(0.0, -0.22, nestPos.y);
    if (isPlaydateActive()) {
      playdateDirector.tryFlybyPlayerJumpIn(activeMembers);
    }
    audio.playThermalWhoosh();
    scratchPos.set(0.0, nestPos.y + 0.35, -0.22);
    particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 16);
    controls.target.set(0.0, 0.92, -0.18);
    updateHintForState();
  };

  let groomToggleWing = false;

  const spawnDesktopHoops = (): void => {
    audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    if (toys.hasActiveHoops()) {
      gimmicks.dismiss('sky_hoops', 'manual_toggle', getGimmickCtx());
    } else {
      gimmicks.activate('sky_hoops', getGimmickCtx(), { uses: 3 });
      toys.spawnHoopCourse(nestPos.y);
      audio.playHoopWhooshChime(1);
      scratchPos.set(0.0, nestPos.y + 1.25, -0.5);
      particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 18);
      controls.target.set(0.0, 1.05, -0.35);
    }
    updateHintForState();
  };

  const triggerDesktopGroom = (): void => {
    audio.unlock();
    if (!brain.isHatchedAndReady()) return;
    if (brain.isFlyingSpecies()) {
      const zone = groomToggleWing ? 'wing' : 'crest';
      groomToggleWing = !groomToggleWing;
      brain.triggerGroomPreen(zone);
      updateHintForState();
      return;
    }
    if (brain.isTriceratops()) {
      const zone = groomToggleWing ? 'horns' : 'frill';
      groomToggleWing = !groomToggleWing;
      brain.triggerGroomPreen(zone);
      updateHintForState();
      return;
    }
    if (brain.isBrachiosaurus()) {
      const zone = groomToggleWing ? 'dome' : 'long_neck';
      groomToggleWing = !groomToggleWing;
      brain.triggerGroomPreen(zone);
      updateHintForState();
    }
  };

  const triggerPlaySparAction = (): void => {
    audio.unlock();
    if (!brain.isTriceratops() || !brain.isHatchedAndReady()) return;
    gimmicks.activate('play_spar', getGimmickCtx());
    // Position the virtual play-spar palm ~0.85m in front of the Triceratops toward the player!
    const dx = playerHeadWorld.x - brain.x;
    const dz = playerHeadWorld.z - brain.z;
    const d = Math.hypot(dx, dz);
    const nx = d > 0.05 ? dx / d : Math.sin(brain.yaw);
    const nz = d > 0.05 ? dz / d : Math.cos(brain.yaw);
    const sparDist = Math.min(0.95, Math.max(0.55, d * 0.65));
    const tx = brain.x + nx * sparDist;
    const tz = brain.z + nz * sparDist;
    const ty = brain.y + 0.25;
    if (brain.triggerPlaySpar(tx, ty, tz, 'right')) {
      scratchPos.set(tx, ty, tz);
      particles.burstSparkles(scratchPos, [0xf0c975, 0xd86e46, 0xffffff], 14);
      updateHintForState();
      if (tabletOverlayActive) updateTabletHint();
    }
  };

  const spawnMelonBowlingAction = (): void => {
    audio.unlock();
    const trikeSlot = getActiveSlotBySpecies('trike_baby');
    const bowlerBrain = trikeSlot?.brain ?? brain;
    const bowlerActor = trikeSlot?.actor ?? dinoActor;
    if (!bowlerBrain.isTriceratops() || !bowlerBrain.isHatchedAndReady()) return;
    gimmicks.activate('melon_bowling', getGimmickCtx(), { phase: 'active' });
    scratchPos.set(bowlerBrain.x, bowlerBrain.y, bowlerBrain.z);
    bowlerActor.getForwardDirection(scratchDir);
    toys.spawnMelonBowlingLane(scratchPos, scratchDir, roomWorld.playArea);
    if (isPlaydateActive()) {
      playdateDirector.notifyMelonBowlingStart(
        activeMembers,
        'trike_baby',
        bowlerBrain.x + scratchDir.x * 0.72,
        bowlerBrain.z + scratchDir.z * 0.72,
      );
    }
    particles.burstSparkles(
      scratchCarryPos.set(
        bowlerBrain.x + scratchDir.x * 0.52,
        bowlerBrain.y + 0.14,
        bowlerBrain.z + scratchDir.z * 0.52,
      ),
      [0x8ce076, 0xf0c975, 0xffffff],
      14,
    );
    audio.playChirp(0.88);
    updateHintForState();
    if (tabletOverlayActive) updateTabletHint();
  };

  const triggerBrachioTablePeekAction = (): void => {
    audio.unlock();
    const brachioSlot = getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    gimmicks.activate('table_peek', getGimmickCtx());
    if (bBrain.peekOverTableOrCouch(roomWorld.playArea, { x: playerHeadWorld.x, z: playerHeadWorld.z })) {
      updateHintForState();
      if (tabletOverlayActive) updateTabletHint();
    }
  };

  const triggerBrachioNeckHugAction = (): void => {
    audio.unlock();
    const brachioSlot = getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    gimmicks.activate('neck_hug', getGimmickCtx());
    if (bBrain.triggerNeckHug()) {
      updateHintForState();
      if (tabletOverlayActive) updateTabletHint();
    }
  };

  const triggerBrachioStompDanceAction = (): void => {
    audio.unlock();
    const brachioSlot = getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    gimmicks.activate('stomp_dance', getGimmickCtx());
    if (bBrain.triggerStompDance()) {
      updateHintForState();
      if (tabletOverlayActive) updateTabletHint();
    }
  };

  const triggerDesktopHighRoost = (): void => {
    audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    if (desktopRightHandOffered) {
      desktopRightHandOffered = false;
      desktopRightHand.group.visible = false;
      overlay.setHandPerchOffered('right', false);
    }
    if (desktopLeftHandOffered) {
      desktopLeftHandOffered = false;
      desktopLeftHand.group.visible = false;
      overlay.setHandPerchOffered('left', false);
    }
    if (brain.commandHighRoost(roomWorld.playArea)) {
      controls.target.set(0.0, 1.24, -1.65);
      updateHintForState();
    }
  };

  const triggerDesktopWallCling = (): void => {
    audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    if (desktopRightHandOffered) {
      desktopRightHandOffered = false;
      desktopRightHand.group.visible = false;
      overlay.setHandPerchOffered('right', false);
    }
    if (desktopLeftHandOffered) {
      desktopLeftHandOffered = false;
      desktopLeftHand.group.visible = false;
      overlay.setHandPerchOffered('left', false);
    }
    if (brain.commandWallCling(roomWorld.playArea)) {
      controls.target.set(-0.9, 1.32, -0.75);
      updateHintForState();
    }
  };

  const startArSession = async (skipNestPlacement = false, startWithRoomScan = false): Promise<void> => {
    audio.unlock();
    stopShowcaseCameraPreview(true);
    let session: XRSession;
    try {
      session = await requestArSession(tabletHud.overlayRoot);
    } catch (err) {
      syncMenuShowcaseBackdrop({ userInitiated: false });
      throw err;
    }
    activeXrSession = session;
    photoPlayroom.stop();
    isPhotoPlayroomActive = false;
    desktopPhotoBackdropActive = false;
    restoreDefaultLighting();
    exitMenuShowcase(false);
    isArActive = true;
    isHandheldAr = isHandheldArSession(session);
    // Use 512² shadows & 1.5x DPR cap in live handheld/Quest AR to prevent 10–15 min mobile thermal throttling
    lightingRig.setQualityTier('quest_stereo');
    if (isHandheldAr) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    }
    lightingRig.setTargetLighting(DEFAULT_AR_FALLBACK_LIGHTING, true);
    void xrLightEstimator.attachToSession(session);
    lastXrFbWidth = 0;
    lastXrFbHeight = 0;
    xrOrientationMismatch = false;
    const hasDomOverlay = Boolean(
      (session as XRSession & { domOverlayState?: { type?: string } | null }).domOverlayState,
    );
    tabletOverlayActive = isHandheldAr && hasDomOverlay;
    tabletLockingFloorForScan = tabletOverlayActive && startWithRoomScan;
    tabletScanningRoom = false;
    questScanningRoom = !isHandheldAr && startWithRoomScan;
    questFallbackAutoLoaded = false;
    questSessionElapsed = 0;
    questPanelPokeLockUntilMs = performance.now() + 900;
    savedRoomAppliedInSession = false;
    lockedScanNestYaw = 0;
    tabletPlacingNest = isHandheldAr && (!skipNestPlacement || tabletLockingFloorForScan);
    tabletScreenPerchOffered = false;
    desktopInteractive = false;
    arNestPlaced = skipNestPlacement && !startWithRoomScan;
    questNeedsInitialPlacement = !isHandheldAr && !arNestPlaced;
    questFloorSnapped = false;
    roomWorld.clearNestAnchor();
    gimmicks.transition('session_change', getGimmickCtx());
    heldItem = null;
    scene.background = null; // Transparent AR passthrough!
    controls.enabled = false;

    nestPos.x = 0;
    nestPos.y = 0;
    nestPos.z = -1.15;
    roomWorld.resetReticleCache();
    roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
    roomWorld.clearSavedRoomPreview();
    roomWorld.setDebugWireframe(questScanningRoom);
    overlay.setRoomDebugLabel(questScanningRoom);
    roomScanPanel3D.setVisible(questScanningRoom);
    eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    if (arNestPlaced) {
      roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
    }
    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      s.brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
      if (activeSlots.length > 1) {
        const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
        const p = clampToPlayArea(
          roomWorld.playArea,
          nestPos.x + Math.cos(ang) * 0.58,
          nestPos.z + Math.sin(ang) * 0.58,
        );
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else if (s.brain.profile.hatched) {
        const p = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
        s.brain.x = p.x;
        s.brain.z = p.z;
      }
    }

    // Enable 3×3 multi-ray hit-test probes on BOTH Android Tablet AND Quest 3 (instant fallback if Quest Space Setup is missing!)
    await roomWorld.ensureHitTest(session, true);
    await renderer.xr.setSession(session);
    // Enable peripheral foveation + locked 72 Hz target frame rate on Quest 3/3S stereo passthrough
    // for extra GPU headroom and zero thermal ASW reprojection in 4-Dino Playdate
    if (!isHandheldAr) {
      if (typeof renderer.xr.setFoveation === 'function') {
        renderer.xr.setFoveation(0.75);
      }
      const rateSession = session as XRSession & {
        supportedFrameRates?: Float32Array | number[];
        updateTargetFrameRate?: (rate: number) => Promise<void>;
      };
      if (
        typeof rateSession.updateTargetFrameRate === 'function' &&
        rateSession.supportedFrameRates &&
        Array.from(rateSession.supportedFrameRates).includes(72)
      ) {
        void rateSession.updateTargetFrameRate(72).catch(() => {});
      }
    }
    overlay.enterArMode();

    if (tabletOverlayActive) {
      tabletHud.setModeConfig({ showMoveNest: true, showRoomScan: true });
      tabletHud.setActiveSpecies(roster.activeSpeciesId);
      tabletHud.setActiveTool('hand');
      tabletHud.setMuted(audio.isMuted());
      tabletHud.setScreenPerchActive(false);
      tabletHud.setRoomScanActive(false);
      tabletHud.setHasSavedRoom(Boolean(savedRoomScan));
      tabletHud.syncProfileUnlocks(brain.profile);
      tabletHud.setRoomScanPhase(false);
      const placeVariant = tabletLockingFloorForScan
        ? 'lock_floor_for_scan'
        : savedRoomScan
          ? 'align_saved_room'
          : 'place';
      tabletHud.setPlacementMode(tabletPlacingNest, false, placeVariant);
      tabletHud.show(true);
      updateTabletHint();
    } else {
      tabletHud.show(false);
    }

    session.addEventListener('end', () => {
      if (activeXrSession === session) {
        activeXrSession = null;
      }
      xrLightEstimator.detach();
      lightingRig.setSphericalHarmonics(null);
      lightingRig.setQualityTier('high');
      isArActive = false;
      isHandheldAr = false;
      tabletOverlayActive = false;
      tabletLockingFloorForScan = false;
      tabletScanningRoom = false;
      questScanningRoom = false;
      questNeedsInitialPlacement = false;
      questFloorSnapped = false;
      arNestPlaced = false;
      roomWorld.clearNestAnchor();
      questFallbackAutoLoaded = false;
      questSessionElapsed = 0;
      savedRoomAppliedInSession = false;
      tabletPlacingNest = false;
      tabletScreenPerchOffered = false;
      lastXrFbWidth = 0;
      lastXrFbHeight = 0;
      xrOrientationMismatch = false;
      gimmicks.transition('session_change', getGimmickCtx());
      heldItem = null;
      quickRing.setTargetPose(false);
      roomScanPanel3D.setVisible(false);
      arRightPerchRing.visible = false;
      arLeftPerchRing.visible = false;
      roomWorld.clearSavedRoomPreview();
      roomWorld.setDebugWireframe(false);
      overlay.setRoomDebugLabel(false);
      tabletHud.setRoomScanActive(false);
      tabletHud.setRoomScanPhase(false);
      tabletHud.show(false);
      eggNest.root.visible = true;
      scene.background = desktopBg;
      controls.enabled = true;
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      roomWorld.configureDesktopPlayArea();
      nestPos.x = 0;
      nestPos.y = 0;
      nestPos.z = 0;
      eggNest.setPosition(0, 0, 0);
      brain.setNestPosition(0, 0, 0);
      menuShowcaseActive = true;
      void syncActiveCompanions();
      frameMenuShowcaseCamera();
      syncMenuShowcaseBackdrop();
      syncPlaydateUi();
      overlay.syncRoster(roster);
      overlay.showMenu();
      scheduleShowcaseCameraReframe();
    });
  };

  const applyPhotoRoomLighting = (cal: PhotoRoomCalibration): void => {
    const est = photoLightingToEstimatedRoomLighting(cal.lighting);
    lightingRig.setQualityTier('high');
    lightingRig.setTargetLighting(est, true);
    roomWorld.setShadowCatcherStyle(est.shadowTintHex, est.shadowStrength);
  };

  const restoreDefaultLighting = (arFallback = false, immediate = true): void => {
    const preset = arFallback
      ? DEFAULT_AR_FALLBACK_LIGHTING
      : getLivingRoomAtmosphere(
          livingRoomController.timeOfDay,
          livingRoomController.lampOn,
          winterSeasonActive,
        ).lighting;
    lightingRig.setTargetLighting(preset, immediate);
    roomWorld.setShadowCatcherStyle(preset.shadowTintHex, preset.shadowStrength);
  };

  const syncLivingRoomHudState = (): void => {
    const is3dRoomVisible =
      roomWorld.mockRoomGroup.visible &&
      !isArActive &&
      !isCameraArActive &&
      !isPhotoPlayroomActive &&
      !desktopPhotoBackdropActive;
    const meta = ROOM_TIME_OF_DAY_META[livingRoomController.timeOfDay];
    overlay.setTimeOfDayState(is3dRoomVisible, meta.emoji, meta.label);
    tabletHud.setTimeOfDayState(is3dRoomVisible && isTouchLivingRoom, meta.emoji, meta.label);
  };

  const cycleRoomTimeOfDay = (): void => {
    const is3dRoomVisible =
      roomWorld.mockRoomGroup.visible &&
      !isArActive &&
      !isCameraArActive &&
      !isPhotoPlayroomActive &&
      !desktopPhotoBackdropActive;
    if (!is3dRoomVisible) return;
    audio.unlock();
    const next = livingRoomController.cycleTimeOfDay();
    const meta = ROOM_TIME_OF_DAY_META[next];
    audio.playRoomClockChime(ROOM_TIME_OF_DAY_ORDER.indexOf(next));
    restoreDefaultLighting(false, false);
    syncLivingRoomHudState();
    showBondToast(meta.toastText, 2400, { tone: 'info', iconText: meta.toastIconText });
  };

  const applyLivingRoomShowcaseBackdrop = (): void => {
    restoreDefaultLighting(false);
    scene.background = desktopBg;
    roomWorld.mockRoomGroup.visible = true;
    roomWorld.setShadowCatcherEnabled(false);
  };

  const applyCameraShowcaseBackdrop = (): void => {
    scene.background = null;
    roomWorld.mockRoomGroup.visible = false;
    roomWorld.setShadowCatcherEnabled(true);
    roomWorld.syncShadowCatcherCenter(0, 0, 0);
    restoreDefaultLighting(true);
  };

  const showcaseCamera = new ShowcaseCameraPreview(container, () => {
    if (menuShowcaseActive && !isArActive && !isCameraArActive && !isPhotoPlayroomActive) {
      applyLivingRoomShowcaseBackdrop();
    }
  });

  const stopShowcaseCameraPreview = (restoreLivingRoom = false): void => {
    showcaseCamera.stop();
    if (
      restoreLivingRoom &&
      menuShowcaseActive &&
      !isArActive &&
      !isCameraArActive &&
      !isPhotoPlayroomActive
    ) {
      applyLivingRoomShowcaseBackdrop();
    }
  };

  const getDesiredShowcaseBackdrop = () =>
    resolveShowcaseBackdropMode(
      overlay.getResolvedPrimaryMode(),
      Boolean(savedPhotoRoom),
      canPreviewShowcaseCamera,
    );

  /**
   * Matches the 3D Entry Showcase background to whichever mode pill is selected:
   * - `🏠 3D Room`: Cozy 3D Storybook Living Room
   * - `🖼️ Photo`: Saved Room Photo (with matched lighting & shadow catcher)
   * - `📷 Room AR`: Live rear-camera preview (on user click or when already permitted, with 3D Room fallback)
   */
  const syncMenuShowcaseBackdrop = (opts?: { userInitiated?: boolean }): void => {
    if (!menuShowcaseActive) return;
    const desired = getDesiredShowcaseBackdrop();

    if (desired === 'photo' && savedPhotoRoom) {
      showcaseCamera.stop();
      photoPlayroom.showShowcaseBackdrop(savedPhotoRoom.imageDataUrl);
      scene.background = null;
      roomWorld.mockRoomGroup.visible = false;
      roomWorld.setShadowCatcherEnabled(true);
      roomWorld.syncShadowCatcherCenter(0, 0, 0);
      applyPhotoRoomLighting(savedPhotoRoom.calibration);
      return;
    }

    photoPlayroom.stop();

    if (desired === 'camera' && !photoPlayroomModal.isOpen()) {
      if (showcaseCamera.isActive()) {
        applyCameraShowcaseBackdrop();
        return;
      }
      applyLivingRoomShowcaseBackdrop();
      void showcaseCamera.start({ userInitiated: Boolean(opts?.userInitiated) }).then((started) => {
        if (!started) return;
        if (
          !menuShowcaseActive ||
          isArActive ||
          isCameraArActive ||
          isPhotoPlayroomActive ||
          photoPlayroomModal.isOpen() ||
          getDesiredShowcaseBackdrop() !== 'camera'
        ) {
          showcaseCamera.stop();
          return;
        }
        applyCameraShowcaseBackdrop();
      });
      return;
    }

    showcaseCamera.stop();
    applyLivingRoomShowcaseBackdrop();
  };

  /**
   * Switches Desktop 3D Living Room between the saved room photo background (perspective-locked
   * to the scanned floor & furniture) and the orbitable 3D Mock Living Room.
   */
  const applyDesktopRoomBackdrop = (enablePhoto: boolean): boolean => {
    if (enablePhoto && savedPhotoRoom) {
      desktopPhotoBackdropActive = true;
      scene.background = null;
      controls.enabled = false;
      photoPlayroom.start(savedPhotoRoom.imageDataUrl, savedPhotoRoom.calibration);
      applyPhotoRoomLighting(savedPhotoRoom.calibration);
      const built = roomWorld.configurePhotoPlayroom(savedPhotoRoom.calibration);
      photoPlayroom.updateCamera(camera, window.innerWidth, window.innerHeight);

      nestPos.x = built.nestPos.x;
      nestPos.y = built.nestPos.y;
      nestPos.z = built.nestPos.z;
      eggNest.root.visible = true;
      eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
      for (let i = 0; i < activeSlots.length; i++) {
        const s = activeSlots[i];
        s.brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
        if (activeSlots.length > 1) {
          const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
          const p = clampToPlayArea(
            roomWorld.playArea,
            nestPos.x + Math.cos(ang) * 0.58,
            nestPos.z + Math.sin(ang) * 0.58,
          );
          s.brain.x = p.x;
          s.brain.z = p.z;
        } else if (s.brain.profile.hatched) {
          const p = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
          s.brain.x = p.x;
          s.brain.z = p.z;
        } else {
          s.brain.x = nestPos.x;
          s.brain.z = nestPos.z;
        }
        s.brain.y = nestPos.y;
      }
      overlay.setPhotoBackdropState(true, true);
      return true;
    }

    desktopPhotoBackdropActive = false;
    photoPlayroom.stop();
    restoreDefaultLighting();
    scene.background = desktopBg;
    roomWorld.configureDesktopPlayArea();
    nestPos.x = 0;
    nestPos.y = 0;
    nestPos.z = 0;
    eggNest.setPosition(0, 0, 0);
    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      s.brain.setNestPosition(0, 0, 0);
      if (activeSlots.length > 1) {
        const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
        s.brain.x = Math.cos(ang) * 0.42;
        s.brain.z = Math.sin(ang) * 0.42;
      } else {
        s.brain.x = 0;
        s.brain.z = 0;
      }
      s.brain.y = 0;
    }
    camera.fov = 52;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.position.set(0.0, 0.92, 1.56);
    camera.updateProjectionMatrix();
    controls.target.set(0, 0.24, 0);
    controls.enabled = true;
    controls.update();
    overlay.setPhotoBackdropState(Boolean(savedPhotoRoom), false);
    return false;
  };

  const stopPhotoPlayroomSession = (): void => {
    photoPlayroom.stop();
    isPhotoPlayroomActive = false;
    desktopPhotoBackdropActive = false;
    isTouchLivingRoom = false;
    desktopInteractive = false;
    tabletOverlayActive = false;
    tabletPlacingNest = false;
    tabletScreenPerchOffered = false;
    roomWorld.setManualReticlePosition(0, 0, 0, false);
    roomWorld.setDebugWireframe(false);
    overlay.setRoomDebugLabel(false);
    tabletHud.setRoomScanActive(false);
    gimmicks.transition('session_change', getGimmickCtx());
    heldItem = null;
    tabletHud.show(false);
    restoreDefaultLighting();
    scene.background = desktopBg;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.fov = 52;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    roomWorld.configureDesktopPlayArea();
    nestPos.x = 0;
    nestPos.y = 0;
    nestPos.z = 0;
    eggNest.setPosition(0, 0, 0);
    for (let i = 0; i < activeSlots.length; i++) {
      activeSlots[i].brain.setNestPosition(0, 0, 0);
    }
    controls.enabled = true;
    menuShowcaseActive = true;
    void syncActiveCompanions();
    frameMenuShowcaseCamera();
    syncMenuShowcaseBackdrop();
    syncPlaydateUi();
    overlay.syncRoster(roster);
    overlay.showMenu();
    scheduleShowcaseCameraReframe();
  };

  const syncPhotoRoomLibraryState = (nextLib: SavedPhotoRoomLibrary): void => {
    photoRoomLibrary = nextLib;
    savedPhotoRoom = getActivePhotoRoom(nextLib);
    overlay.syncSavedPhotoRoom(savedPhotoRoom, nextLib.rooms.length);
  };

  const startPhotoPlayroomSession = (
    imageDataUrl: string,
    calibration: PhotoRoomCalibration,
    options?: { roomId?: string | null; name?: string },
  ): void => {
    audio.unlock();
    if (isCameraArActive) {
      cameraAr.stop();
      isCameraArActive = false;
    }

    const persisted = upsertPhotoRoom(storage, imageDataUrl, calibration, {
      roomId: options?.roomId ?? (savedPhotoRoom?.imageDataUrl === imageDataUrl ? savedPhotoRoom.id : null),
      name: options?.name,
    });
    if (persisted) {
      syncPhotoRoomLibraryState(persisted.library);
    }

    exitMenuShowcase(false);
    isPhotoPlayroomActive = true;
    desktopPhotoBackdropActive = false;
    isTouchLivingRoom = false;
    isArActive = false;
    isHandheldAr = false;
    desktopInteractive = false;
    tabletOverlayActive = true;
    tabletLockingFloorForScan = false;
    tabletScanningRoom = false;
    tabletPlacingNest = false;
    tabletScreenPerchOffered = false;
    arNestPlaced = true;
    gimmicks.transition('session_change', getGimmickCtx());
    heldItem = null;
    scene.background = null; // Transparent canvas over crisp scanned room photo!
    controls.enabled = false;

    photoPlayroom.start(imageDataUrl, calibration);
    applyPhotoRoomLighting(calibration);
    const built = roomWorld.configurePhotoPlayroom(calibration);
    photoPlayroom.updateCamera(camera, window.innerWidth, window.innerHeight);

    nestPos.x = built.nestPos.x;
    nestPos.y = built.nestPos.y;
    nestPos.z = built.nestPos.z;
    eggNest.root.visible = true;
    eggNest.setHatchedImmediate(brain.profile.hatched || isPlaydateActive());
    eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);

    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      s.brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
      if (activeSlots.length > 1) {
        const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
        const p = clampToPlayArea(
          roomWorld.playArea,
          nestPos.x + Math.cos(ang) * 0.58,
          nestPos.z + Math.sin(ang) * 0.58,
        );
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else if (s.brain.profile.hatched) {
        const p = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else {
        s.brain.x = nestPos.x;
        s.brain.z = nestPos.z;
      }
      s.brain.y = nestPos.y;
    }

    overlay.enterArMode();
    tabletHud.setModeConfig({
      showMoveNest: true,
      showRoomScan: true,
      showEditPhotoRoom: true,
      showTogglePhotoBg: true,
      photoBgActive: true,
      showSavePhoto: true,
    });
    tabletHud.setActiveSpecies(roster.activeSpeciesId);
    tabletHud.setActiveTool('hand');
    tabletHud.setMuted(audio.isMuted());
    tabletHud.setScreenPerchActive(false);
    tabletHud.setRoomScanActive(false);
    tabletHud.setHasSavedRoom(false);
    tabletHud.syncProfileUnlocks(brain.profile);
    tabletHud.setRoomScanPhase(false);
    tabletHud.setPlacementMode(false, false, 'place');
    tabletHud.show(true);
    syncLivingRoomHudState();

    scratchPos.set(nestPos.x, nestPos.y + 0.16, nestPos.z);
    particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
    audio.playChirp(0.95);
    tabletHud.showCelebrationToast('🖼️ Photo Playroom Ready! Lay tablet flat & play with both hands!', 3000);
    updateTabletHint();
  };

  const photoPlayroomModal = new PhotoPlayroomModal(container, {
    onPersistPhotoRoom: (imageDataUrl, calibration, options) => {
      const persisted = upsertPhotoRoom(storage, imageDataUrl, calibration, options);
      if (persisted) {
        syncPhotoRoomLibraryState(persisted.library);
        if (menuShowcaseActive) {
          grownUpPrefs.preferredPlayMode = 'photo_room';
          persistGrownUpPrefs();
          overlay.setPreferredPlayMode('photo_room');
          syncMenuShowcaseBackdrop({ userInitiated: false });
        } else if (isPhotoPlayroomActive || desktopPhotoBackdropActive) {
          applyPhotoRoomLighting(persisted.saved.calibration);
        }
      }
      return persisted;
    },
    onSelectSavedPhotoRoom: (roomId) => {
      const nextLib = setActivePhotoRoomId(storage, roomId);
      syncPhotoRoomLibraryState(nextLib);
      if (menuShowcaseActive) {
        grownUpPrefs.preferredPlayMode = 'photo_room';
        persistGrownUpPrefs();
        overlay.setPreferredPlayMode('photo_room');
        syncMenuShowcaseBackdrop({ userInitiated: false });
      }
      return nextLib;
    },
    onDeleteSavedPhotoRoom: (roomId) => {
      const nextLib = deleteSavedPhotoRoom(storage, roomId);
      syncPhotoRoomLibraryState(nextLib);
      if (!savedPhotoRoom) {
        if (isPhotoPlayroomActive) {
          stopPhotoPlayroomSession();
        } else if (desktopPhotoBackdropActive) {
          applyDesktopRoomBackdrop(false);
        } else if (menuShowcaseActive) {
          syncMenuShowcaseBackdrop();
        }
      } else if (menuShowcaseActive) {
        syncMenuShowcaseBackdrop();
      }
      return nextLib;
    },
    onStartPhotoPlayroom: (imageDataUrl, calibration, options) => {
      if (desktopInteractive && !tabletOverlayActive) {
        const persisted = upsertPhotoRoom(storage, imageDataUrl, calibration, options);
        if (persisted) {
          syncPhotoRoomLibraryState(persisted.library);
        }
        applyDesktopRoomBackdrop(true);
        showBondToast('🖼️ Room Photo saved & active in background!', 2600);
        updateHintForState();
        return;
      }
      startPhotoPlayroomSession(imageDataUrl, calibration, options);
    },
    onClose: () => {
      if (menuShowcaseActive) {
        syncMenuShowcaseBackdrop({ userInitiated: false });
      }
    },
  });

  const stopCameraArSession = (): void => {
    cameraAr.stop();
    isCameraArActive = false;
    isTouchLivingRoom = false;
    desktopInteractive = false;
    tabletOverlayActive = false;
    tabletPlacingNest = false;
    tabletScreenPerchOffered = false;
    roomWorld.setManualReticlePosition(0, 0, 0, false);
    gimmicks.transition('session_change', getGimmickCtx());
    heldItem = null;
    tabletHud.show(false);
    scene.background = desktopBg;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    roomWorld.configureDesktopPlayArea();
    nestPos.x = 0;
    nestPos.y = 0;
    nestPos.z = 0;
    eggNest.setPosition(0, 0, 0);
    brain.setNestPosition(0, 0, 0);
    menuShowcaseActive = true;
    void syncActiveCompanions();
    frameMenuShowcaseCamera();
    syncMenuShowcaseBackdrop();
    syncPlaydateUi();
    overlay.syncRoster(roster);
    overlay.showMenu();
    scheduleShowcaseCameraReframe();
  };

  const startCameraArSession = async (): Promise<void> => {
    audio.unlock();
    stopShowcaseCameraPreview(true);
    photoPlayroom.stop();
    isPhotoPlayroomActive = false;
    desktopPhotoBackdropActive = false;
    // Cap live mobile Camera AR to 1.5x DPR + 512² shadows to avoid iPad/phone 10–15 min thermal throttling
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    lightingRig.setQualityTier('quest_stereo');
    restoreDefaultLighting(true);
    try {
      await cameraAr.start();
    } catch (err) {
      syncMenuShowcaseBackdrop({ userInitiated: false });
      throw err;
    }
    showcaseCamera.markPermissionGranted();
    exitMenuShowcase(false);
    isCameraArActive = true;
    isTouchLivingRoom = false;
    isArActive = false;
    isHandheldAr = false;
    desktopInteractive = false;
    tabletOverlayActive = true;
    tabletPlacingNest = true;
    tabletScreenPerchOffered = false;
    arNestPlaced = false;
    gimmicks.transition('session_change', getGimmickCtx());
    heldItem = null;
    scene.background = null; // Transparent canvas over live rear camera video!
    controls.enabled = false;

    camera.fov = 58;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.position.set(0, cameraAr.getEyeHeight(), 0);
    camera.updateProjectionMatrix();

    nestPos.x = 0;
    nestPos.y = 0;
    nestPos.z = -1.35;
    roomWorld.resetReticleCache();
    roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
    eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      s.brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
      if (activeSlots.length > 1) {
        const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
        const p = clampToPlayArea(
          roomWorld.playArea,
          nestPos.x + Math.cos(ang) * 0.58,
          nestPos.z + Math.sin(ang) * 0.58,
        );
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else if (s.brain.profile.hatched) {
        const p = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
        s.brain.x = p.x;
        s.brain.z = p.z;
      }
    }

    overlay.enterArMode();
    tabletHud.setModeConfig({
      showMoveNest: true,
      showRoomScan: false,
      showSnapPlayroom: true,
      showSavePhoto: true,
    });
    tabletHud.setActiveSpecies(roster.activeSpeciesId);
    tabletHud.setActiveTool('hand');
    tabletHud.setMuted(audio.isMuted());
    tabletHud.setScreenPerchActive(false);
    tabletHud.syncProfileUnlocks(brain.profile);
    tabletHud.setPlacementMode(true, true);
    tabletHud.show(true);
    syncLivingRoomHudState();
    updateTabletHint();
  };

  const enterTouchLivingRoom = (previewRoomScan = false): void => {
    audio.unlock();
    showcaseCamera.stop();
    if (isCameraArActive) {
      cameraAr.stop();
      isCameraArActive = false;
    }
    photoPlayroom.stop();
    isPhotoPlayroomActive = false;
    desktopPhotoBackdropActive = false;
    restoreDefaultLighting();
    exitMenuShowcase(true);
    desktopInteractive = true;
    isTouchLivingRoom = true;
    tabletOverlayActive = true;
    tabletLockingFloorForScan = previewRoomScan;
    tabletScanningRoom = false;
    tabletPlacingNest = previewRoomScan;
    tabletScreenPerchOffered = false;
    scene.background = desktopBg;
    roomWorld.configureDesktopPlayArea();
    roomWorld.clearSavedRoomPreview();
    roomWorld.setDebugWireframe(false);
    overlay.setRoomDebugLabel(false);
    nestPos.x = 0;
    nestPos.y = 0;
    nestPos.z = 0;
    eggNest.setPosition(0, 0, 0);
    brain.setNestPosition(0, 0, 0);
    controls.enabled = true;
    camera.fov = 52;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.position.set(0.0, 0.92, 1.56);
    camera.updateProjectionMatrix();
    controls.target.set(0, 0.24, 0);
    controls.update();

    overlay.enterArMode();
    tabletHud.setModeConfig({
      showMoveNest: previewRoomScan,
      showRoomScan: true,
      showEditPhotoRoom: Boolean(savedPhotoRoom),
      showTogglePhotoBg: Boolean(savedPhotoRoom),
      photoBgActive: false,
      showSavePhoto: true,
    });
    tabletHud.setActiveSpecies(roster.activeSpeciesId);
    tabletHud.setActiveTool('hand');
    tabletHud.setMuted(audio.isMuted());
    tabletHud.setScreenPerchActive(false);
    tabletHud.setRoomScanActive(false);
    tabletHud.setHasSavedRoom(Boolean(savedRoomScan));
    tabletHud.syncProfileUnlocks(brain.profile);
    tabletHud.setRoomScanPhase(false);
    tabletHud.setPlacementMode(
      previewRoomScan,
      previewRoomScan,
      previewRoomScan ? 'lock_floor_for_scan' : 'place',
    );
    tabletHud.show(true);
    syncLivingRoomHudState();
    updateTabletHint();
  };

  const pwaController = new PwaInstallController();

  const overlay = new EntryOverlay(container, roster.activeSpeciesId, {
    onSelectSpecies: async (speciesId) => {
      audio.unlock();
      await switchSpecies(speciesId);
    },
    onSelectProfile: async (profileId) => {
      await switchPlayerProfile(profileId);
    },
    onCreateProfile: async (input) => {
      await handleCreateProfile(input);
    },
    onUpdateProfile: (profileId, patch) => {
      handleUpdateProfile(profileId, patch);
    },
    onDeleteProfile: async (profileId) => handleDeleteProfile(profileId),
    onRenamePet: (speciesId, nickname) => {
      handleRenamePet(speciesId, nickname);
    },
    onTogglePlaydate: async () => togglePlaydateMode(),
    onTogglePlaydateMember: async (sid) => togglePlaydateMemberInRoom(sid),
    onInviteAllPlaydate: async () => inviteAllPlaydateFriends(),
    onSoloPlaydate: async () => setSoloPlaydateMode(),
    onTriggerPartyChorus: () => triggerPartyChorus(),
    onTriggerBandJam: () => triggerBandJam(),
    onPicnicScatter: () => triggerPicnicScatter(),
    onGatherPose: () => triggerGatherPose(),
    onCapturePhoto: () => captureGroupPhoto(),
    onShowcaseGreet: () => {
      triggerMenuShowcaseGreet(true);
    },
    onToggleHandPerch: (side) => toggleDesktopHandPerch(side),
    onClapRecall: () => triggerDesktopClapRecall(),
    onSpawnThermal: () => spawnDesktopThermal(),
    onSpawnHoops: () => spawnDesktopHoops(),
    onGroomPreen: () => triggerDesktopGroom(),
    onHighRoost: () => triggerDesktopHighRoost(),
    onWallCling: () => triggerDesktopWallCling(),
    onCommandTakeoff: () => {
      audio.unlock();
      if (desktopRightHandOffered) {
        desktopRightHandOffered = false;
        desktopRightHand.group.visible = false;
        overlay.setHandPerchOffered('right', false);
      }
      if (desktopLeftHandOffered) {
        desktopLeftHandOffered = false;
        desktopLeftHand.group.visible = false;
        overlay.setHandPerchOffered('left', false);
      }
      brain.commandTakeoff(roomWorld.playArea);
      updateHintForState();
    },
    onPlaySpar: () => triggerPlaySparAction(),
    onSpawnMelonBowling: () => spawnMelonBowlingAction(),
    onBrachioTablePeek: () => triggerBrachioTablePeekAction(),
    onBrachioNeckHug: () => triggerBrachioNeckHugAction(),
    onBrachioStompDance: () => triggerBrachioStompDanceAction(),
    onEnterAr: async () => {
      await startArSession(false, false);
    },
    onEnterArWithRoomScan: async () => {
      if (tabletUiPreviewParam && !capabilities.arSupported) {
        enterTouchLivingRoom(true);
        return;
      }
      await startArSession(false, true);
    },
    onEnterCameraAr: async () => {
      await startCameraArSession();
    },
    onOpenPhotoPlayroom: () => {
      audio.unlock();
      stopShowcaseCameraPreview(true);
      photoPlayroomModal.open(photoRoomLibrary);
    },
    onLaunchSavedPhotoRoom: () => {
      audio.unlock();
      if (savedPhotoRoom) {
        startPhotoPlayroomSession(savedPhotoRoom.imageDataUrl, savedPhotoRoom.calibration, {
          roomId: savedPhotoRoom.id,
          name: savedPhotoRoom.name,
        });
      } else {
        stopShowcaseCameraPreview(true);
        photoPlayroomModal.open(photoRoomLibrary);
      }
    },
    onEnterTouchRoom: () => {
      enterTouchLivingRoom();
    },
    onEnterDesktop: () => {
      if (tabletUiPreviewParam) {
        enterTouchLivingRoom();
        return;
      }
      audio.unlock();
      showcaseCamera.stop();
      exitMenuShowcase(true);
      desktopInteractive = true;
      isTouchLivingRoom = false;
      tabletHud.show(false);
      overlay.enterDesktopMode();
      applyDesktopRoomBackdrop(false);
      syncLivingRoomHudState();
      updateHintForState();
    },
    onResetEgg: (speciesId) => {
      audio.unlock();
      resetEgg(speciesId);
    },
    onHappyHop: () => {
      audio.unlock();
      brain.celebrateHop();
      persistActiveRoster();
      updateHintForState();
    },
    onToggleCouchHop: () => {
      audio.unlock();
      if (brain.currentSurfaceId !== null) {
        brain.hopDownToFloor(roomWorld.playArea);
      } else if (roomWorld.playArea.hopSurfaces.length > 0) {
        brain.hopToSurface(roomWorld.playArea, roomWorld.playArea.hopSurfaces[0].id);
      }
      updateHintForState();
    },
    onToggleTableHide: () => {
      audio.unlock();
      gimmicks.activate('table_hide', getGimmickCtx());
      const ok = brain.hideUnderTable(roomWorld.playArea, {
        x: playerHeadWorld.x,
        z: playerHeadWorld.z,
      });
      if (!ok) {
        audio.playConfusedQuestion();
        showBondToast('🙈 Scan a table or desk first so your dino can hide beneath it!', 2600, {
          tone: 'info',
          iconText: '🙈 ❓',
        });
      }
      updateHintForState();
    },
    onToggleXylophone: () => {
      overlay.clearNewUnlockItem('xylophone');
      toggleXylophoneAction();
    },
    onToggleRoomDebug: () => {
      const next = !roomWorld.isDebugWireframeEnabled();
      roomWorld.setDebugWireframe(next);
      return next;
    },
    onTogglePhotoBackdrop: () => {
      audio.unlock();
      if (!savedPhotoRoom) {
        photoPlayroomModal.open(photoRoomLibrary);
        return false;
      }
      const next = !desktopPhotoBackdropActive;
      const active = applyDesktopRoomBackdrop(next);
      syncLivingRoomHudState();
      updateHintForState();
      return active;
    },
    onCycleTimeOfDay: () => {
      cycleRoomTimeOfDay();
    },
    onToggleNap: () => {
      audio.unlock();
      if (brain.state === 'SLEEPING') {
        brain.toggleNap(roomWorld.playArea);
        if (isPlaydateActive()) {
          for (let i = 0; i < activeSlots.length; i++) {
            if (
              activeSlots[i].speciesId !== roster.activeSpeciesId &&
              activeSlots[i].brain.state === 'SLEEPING'
            ) {
              activeSlots[i].brain.toggleNap(roomWorld.playArea);
            }
          }
        }
      } else {
        callDinosToBedtime();
      }
      updateHintForState();
    },
    onSelectTool: (tool) => {
      selectDesktopTool(tool);
    },
    onTriggerTrick: (trickId: TrickId) => {
      audio.unlock();
      overlay.clearNewUnlockItem('trick', trickId);
      gimmicks.activate('trick', getGimmickCtx());
      if (isPlaydateActive()) {
        const res = playdateDirector.triggerCopycatTricks(activeMembers, trickId, roster.activeSpeciesId);
        if (res.buddyHighFive) {
          showBondToast('🙌 Buddy High-Five!!', 2000, {
            tone: 'celebration',
            iconText: '🙌 💛',
          });
        }
        persistActiveRoster();
        updateHintForState();
        return;
      }
      if (brain.performTrick(trickId)) {
        persistActiveRoster();
        updateHintForState();
      }
    },
    onToggleWearable: (wearableId: WearableId) => {
      audio.unlock();
      overlay.clearNewUnlockItem('wearable', wearableId);
      if (toggleEquipWearable(brain.profile, wearableId, winterSeasonActive)) {
        dinoActor.applyWearables(
          getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
          getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
          getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
        );
        dinoActor.getHeadWorldPosition(scratchPos);
        const nowEquipped =
          brain.profile.equippedHat === wearableId ||
          brain.profile.equippedNeck === wearableId ||
          brain.profile.equippedFace === wearableId;
        particles.burstSparkles(
          scratchPos,
          isSantaWearable(wearableId) ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
          16,
        );
        if (isSantaWearable(wearableId) && nowEquipped) {
          audio.playSleighBellJingle(false);
        }
        audio.playChirp(0.85);
        if (nowEquipped) {
          brain.notifyWearableEquipped();
        }
        persistActiveRoster();
        updateHintForState();
      }
    },
    onToggleCostumeSet: (setId: CostumeSetId) => {
      audio.unlock();
      const res = toggleCostumeSet(brain.profile, setId, winterSeasonActive);
      if (!res.changed || !res.set) return;
      overlay.clearNewUnlockItem('wearable', res.set.hat);
      overlay.clearNewUnlockItem('wearable', res.set.neck);
      overlay.clearNewUnlockItem('wearable', res.set.face);
      tabletHud.clearNewUnlockItem('wearable', res.set.hat);
      tabletHud.clearNewUnlockItem('wearable', res.set.neck);
      tabletHud.clearNewUnlockItem('wearable', res.set.face);
      dinoActor.applyWearables(
        getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
        getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
        getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
      );
      dinoActor.getHeadWorldPosition(scratchPos);
      particles.burstSparkles(
        scratchPos,
        setId === 'winter_santa' ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
        res.equipped ? 24 : 12,
      );
      if (setId === 'winter_santa' && res.equipped) {
        audio.playSleighBellJingle(true);
      } else {
        audio.playChirp(res.equipped ? 1.05 : 0.78);
      }
      if (res.equipped) {
        brain.notifyWearableEquipped();
        showBondToast(`${res.set.emoji} ${res.set.label} outfit on!`, 2200, {
          tone: 'celebration',
          iconText: `${res.set.emoji} ✨`,
        });
      }
      persistActiveRoster();
      updateHintForState();
    },
    onClearWearables: () => {
      audio.unlock();
      if (!clearAllWearables(brain.profile)) return;
      dinoActor.applyWearables(null, null, null);
      dinoActor.getHeadWorldPosition(scratchPos);
      particles.burstSparkles(scratchPos, [0xffffff, 0x93c5fd], 10);
      audio.playChirp(0.75);
      persistActiveRoster();
      updateHintForState();
    },
    onToggleMute: () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      tabletHud.setMuted(audio.isMuted());
      return audio.isMuted();
    },
    onOpenStampCard: () => {
      audio.unlock();
      openStampCard();
    },
    onUiPop: (pitchScale) => {
      audio.playUiPop(pitchScale);
    },
    onUiOpen: () => {
      audio.playUiOpen();
    },
    onUiMystery: () => {
      audio.playUiMysteryShimmer();
    },
    onShowMenu: () => {
      stampCard.close();
      desktopInteractive = false;
      desktopPhotoBackdropActive = false;
      tabletOverlayActive = false;
      tabletHud.show(false);
      camera.fov = 52;
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      controls.enabled = true;
      roomWorld.configureDesktopPlayArea();
      nestPos.x = 0;
      nestPos.y = 0;
      nestPos.z = 0;
      eggNest.setPosition(0, 0, 0);
      menuShowcaseActive = true;
      void syncActiveCompanions();
      frameMenuShowcaseCamera();
      syncMenuShowcaseBackdrop();
      syncPlaydateUi();
      overlay.syncRoster(roster);
      overlay.showMenu();
      scheduleShowcaseCameraReframe();
      pwaController.checkForUpdate();
    },
    onTriggerNativeInstall: () => pwaController.triggerNativeInstall(),
    onApplyPwaUpdate: () => pwaController.applyUpdate(),
    onSetMasterVolume: (volume01) => {
      grownUpPrefs.volume01 = Math.max(0.1, Math.min(1, volume01));
      audio.setMasterVolume(grownUpPrefs.volume01);
      persistGrownUpPrefs();
    },
    onSetBreakTimerMin: (minutes) => {
      grownUpPrefs.breakTimerMin = minutes;
      playSessionElapsedSec = 0;
      cozyBreakPromptedInSession = false;
      persistGrownUpPrefs();
    },
    onSetLittleExplorerMode: (enabled) => {
      grownUpPrefs.littleExplorerMode = enabled;
      tabletHud.setLittleExplorerMode(enabled);
      stampCard.setLittleExplorerMode(enabled);
      offscreenBubbleHud.setLittleExplorerMode(enabled);
      persistGrownUpPrefs();
      syncMenuShowcaseBackdrop({ userInitiated: false });
    },
    onSetPreferredPlayMode: (mode) => {
      grownUpPrefs.preferredPlayMode = mode;
      persistGrownUpPrefs();
      syncMenuShowcaseBackdrop({ userInitiated: true });
    },
    onClearSavedRoomScans: () => {
      clearSavedRoomScan(storage);
      savedRoomScan = null;
      savedRoomAppliedInSession = false;
      roomWorld.clearSavedRoomBaseline(nestPos.x, nestPos.y, nestPos.z);
      overlay.syncSavedRoom(null);
      tabletHud.setHasSavedRoom(false);
    },
    onClearAllPhotoRooms: () => {
      clearPhotoRoom(storage);
      syncPhotoRoomLibraryState({ schemaVersion: 2, activeRoomId: null, rooms: [] });
      syncMenuShowcaseBackdrop({ userInitiated: false });
    },
    onResetAllDeviceData: () => {
      clearSavedRoomScan(storage);
      clearPhotoRoom(storage);
      try {
        storage?.removeItem(SAVE_STORAGE_KEY);
        storage?.removeItem(GROWNUP_PREFS_KEY);
      } catch {
        // Ignore storage errors
      }
      window.location.reload();
    },
  });
  overlay.syncGrownUpPrefs(grownUpPrefs);

  pwaController.subscribe((pwaState) => {
    overlay.syncPwaInstallState(pwaState);
  });

  // ---- Handheld Tablet AR DOM-Overlay HUD & Helpers ----
  const scratchCamPos = new THREE.Vector3();
  // Zero-GC reusable exclusion circles so Playdate companions never get stamped into BlockedGrid
  const spatialExcludePool = [
    { x: 0, z: 0, radius: 0.42 },
    { x: 0, z: 0, radius: 0.42 },
    { x: 0, z: 0, radius: 0.42 },
  ];
  const spatialExcludeScratch: Array<{ x: number; z: number; radius: number }> = [];
  const fillSpatialExcludes = (
    skipSpeciesId?: SpeciesId,
  ): Array<{ x: number; z: number; radius: number }> | undefined => {
    spatialExcludeScratch.length = 0;
    let poolIdx = 0;
    for (let i = 0; i < activeMembers.length && poolIdx < spatialExcludePool.length; i++) {
      const m = activeMembers[i];
      if (skipSpeciesId && m.speciesId === skipSpeciesId) continue;
      if (!m.brain.isHatchedAndReady()) continue;
      const slot = spatialExcludePool[poolIdx++];
      slot.x = m.brain.x;
      slot.z = m.brain.z;
      slot.radius = 0.42;
      spatialExcludeScratch.push(slot);
    }
    return spatialExcludeScratch.length > 0 ? spatialExcludeScratch : undefined;
  };
  const scratchCamFwd = new THREE.Vector3();
  const scratchCamRight = new THREE.Vector3();
  const scratchCamUp = new THREE.Vector3();
  const scratchEggCenter = new THREE.Vector3();
  const scratchEggSphere = new THREE.Sphere();
  const tabletPerchStim: HandPerchStimulus = {
    side: 'right',
    offered: true,
    x: 0,
    y: 0,
    z: 0,
    facingYaw: 0,
    handSpeed: 0,
    handVelY: 0,
  };

  const getActiveTabletCamera = (): THREE.PerspectiveCamera => {
    if (isArActive) {
      const xrCam = renderer.xr.getCamera() as THREE.ArrayCamera;
      const subCam =
        xrCam.cameras && xrCam.cameras.length > 0
          ? xrCam.cameras[0]
          : (xrCam as unknown as THREE.PerspectiveCamera);
      subCam.projectionMatrixInverse.copy(subCam.projectionMatrix).invert();
      return subCam;
    }
    return camera;
  };

  const getActiveCameraBasis = (
    outPos: THREE.Vector3,
    outFwd: THREE.Vector3,
    outRight: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void => {
    const cam = getActiveTabletCamera();
    cam.getWorldPosition(outPos);
    cam.getWorldDirection(outFwd);
    outUp.set(0, 1, 0).applyQuaternion(cam.quaternion).normalize();
    outRight.crossVectors(outFwd, outUp).normalize();
    if (outRight.lengthSq() < 1e-4) outRight.set(1, 0, 0);
  };

  const updateTabletHint = (): void => {
    const cfg = getSpeciesConfig(brain.profile.speciesId);
    const snap = brain.getSnapshot(roomWorld.playArea);
    tabletHud.syncProfileUnlocks(brain.profile);

    if (xrOrientationMismatch) {
      tabletHud.setHint('📱 Rotate back, or tap ✖️ & Start AR to switch orientation', { persist: true });
      return;
    }
    if (tabletLockingFloorForScan) {
      tabletHud.setHint('🎯 Step 1/2: Aim at the floor & tap to lock exact floor height!');
      return;
    }
    if (tabletScanningRoom) {
      tabletHud.setHint(
        isHandheldAr
          ? `🔍 ${roomWorld.getHandheldSpatialSummary()}`
          : '🔍 Step 2/2: Pan around furniture, then tap Done & Save!',
      );
      return;
    }
    if (isHandheldAr && roomWorld.isDebugWireframeEnabled()) {
      tabletHud.setHint(`🔍 ${roomWorld.getHandheldSpatialSummary()}`, { persist: true });
      return;
    }
    if (tabletPlacingNest) {
      tabletHud.setHint(
        isPhotoPlayroomActive
          ? '📍 Tap any floor spot in your room photo to move your Cozy Nest!'
          : isCameraArActive
            ? '🎯 Aim your camera at the floor & tap to place your nest!'
            : savedRoomScan && !savedRoomAppliedInSession
              ? '💾 Line up the glowing room outline with your furniture & tap!'
              : '🎯 Point at the floor and tap to place your nest!',
      );
      return;
    }
    if (snap.state === 'EGG_IDLE') {
      const tapsDone = Math.round(snap.eggTapProgress * cfg.eggTapsToHatch);
      tabletHud.setHint(`🥚 Tap the egg to hatch ${cfg.shortName}! (${tapsDone}/${cfg.eggTapsToHatch})`);
      return;
    }
    if (snap.isHandPerched) {
      tabletHud.setHint('🦅 Rub its crest/wings to groom • Swipe up to fly!');
      return;
    }

    const tool = tabletHud.getActiveTool();
    if (tool === 'snowball') {
      tabletHud.setHint('❄️ Flick up or tap a dino/floor to throw snowballs & build a Snowman!');
    } else if (tool === 'bubbles') {
      tabletHud.setHint('🫧 Tap or drag anywhere to blow shimmering Soap Bubbles!');
    } else if (tool === 'ball') {
      tabletHud.setHint('🎾 Flick up or tap the floor to throw the ball!');
    } else if (tool === 'firefly') {
      tabletHud.setHint('✨ Hold & drag your finger to lead the firefly!');
    } else if (tool === 'fish') {
      tabletHud.setHint('🐟 Flick up to toss a fish for a mid-air catch!');
    } else if (tool === 'amber') {
      tabletHud.setHint('💎 Flick up or tap floor to toss a shiny Amber Gem!');
    } else if (tool === 'fern') {
      tabletHud.setHint('🌿 Flick up or tap floor to toss a Crunchy Leafy Fern!');
    } else if (tool === 'melon') {
      tabletHud.setHint('🍈 Flick up or tap floor to roll a Melon & bowl blocks!');
    } else if (tool === 'leaf_branch') {
      tabletHud.setHint('🌿 Flick up or tap to toss a Treetop Leaf-Branch for Baby Brachio!');
    } else if (tool === 'flower_ring') {
      tabletHud.setHint('⭕ Flick up or tap to toss a glowing Flower Ring onto Brachio’s long neck!');
    } else if (tool === 'tug_rope') {
      tabletHud.setHint(
        '🪢 Hold & drag to play Tug-of-War — lift your finger mid-tug to watch T-Rex tumble!',
      );
    } else if (tool === 'berry' || tool === 'biscuit' || tool === 'pepper') {
      tabletHud.setHint(
        tool === 'pepper'
          ? '🌶️ Flick up or tap floor — watch out for the sneeze!'
          : '🫐 Flick up or tap the floor to feed your dino!',
      );
    } else if (snap.state === 'PETTED' || snap.state === 'GROOMING_PREEN') {
      tabletHud.setHint('❤️ Purring happily! Keep rubbing gently!');
    } else if (snap.state === 'TICKLED') {
      tabletHud.setHint('😆 Hehe! Tickle time!');
    } else if (snap.state === 'SNEEZING') {
      tabletHud.setHint('🌶️ Wait for it… ACHOO!!');
    } else if (snap.state === 'SLEEPING') {
      tabletHud.setHint('😴 Shhh… taking a cozy nap!');
    } else if (snap.state === 'HIDE_APPROACH') {
      tabletHud.setHint('🙈 Scampering under the table to hide!');
    } else if (snap.state === 'UNDER_HIDE') {
      tabletHud.setHint('🙈 Shhh… hiding under the table! Wait for it…');
    } else if (snap.state === 'UNDER_PEEK') {
      tabletHud.setHint('👀 Peek-a-boo! Lurking under the table — tap to make it pounce!');
    } else if (isPhotoPlayroomActive) {
      tabletHud.setHint('🖐️ Lay flat & play! Pet dino or tap floor!');
    } else if (isTouchLivingRoom) {
      tabletHud.setHint('🤚 Rub dino to pet • Tap floor to call • Drag room to look around!');
    } else {
      tabletHud.setHint('🤚 Rub dino to pet • Tap floor to call over!');
    }
  };

  const syncNestFromXrAnchor = (xrFrame: XRFrame, refSpace: XRReferenceSpace): void => {
    if (!roomWorld.updateNestAnchor(xrFrame, refSpace, nestPos, scratchAnchorPos)) return;
    nestPos.x = scratchAnchorPos.x;
    nestPos.y = scratchAnchorPos.y;
    nestPos.z = scratchAnchorPos.z;
    eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    roomWorld.updateNestAnchorCoordsOnly(nestPos.x, nestPos.z);
    roomWorld.syncShadowCatcherCenter(nestPos.x, nestPos.y, nestPos.z);
    for (let i = 0; i < activeSlots.length; i++) {
      activeSlots[i].brain.updateNestAnchor(nestPos.x, nestPos.y, nestPos.z);
    }
  };

  const placeQuestNestOnceInFront = (): void => {
    getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const floorY = roomWorld.playArea.floorY;
    const rawTarget = resolveQuestAutoNestPosition(scratchCamPos, scratchCamFwd, floorY, 1.15);
    const clampedTarget = roomWorld.hasQuestNativeSpatialData()
      ? clampToPlayArea(roomWorld.playArea, rawTarget.x, rawTarget.z)
      : { x: rawTarget.x, z: rawTarget.z };
    nestPos.x = clampedTarget.x;
    nestPos.y = floorY;
    nestPos.z = clampedTarget.z;
    arNestPlaced = true;
    questNeedsInitialPlacement = false;
    questFloorSnapped = roomWorld.hasQuestNativeFloorPlane();

    if (roomWorld.hasQuestNativeSpatialData()) {
      roomWorld.setNestAnchorXZ(nestPos.x, nestPos.z);
    } else if (roomWorld.hasHandheldScanData()) {
      roomWorld.recenterArNestPreservingScan(nestPos.x, nestPos.z, nestPos.y);
    } else {
      roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
    }
    roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);

    eggNest.root.visible = true;
    eggNest.setHatchedImmediate(brain.profile.hatched || isPlaydateActive());
    eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      s.brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
      if (activeSlots.length > 1) {
        const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
        const p = clampToPlayArea(
          roomWorld.playArea,
          nestPos.x + Math.cos(ang) * 0.58,
          nestPos.z + Math.sin(ang) * 0.58,
        );
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else if (s.brain.profile.hatched) {
        const p = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
        s.brain.x = p.x;
        s.brain.z = p.z;
      }
    }
  };

  const finishQuestRoomScan = (): void => {
    if (!questScanningRoom) return;
    audio.unlock();
    questScanningRoom = false;
    roomScanPanel3D.setVisible(false);
    roomWorld.setDebugWireframe(false);
    overlay.setRoomDebugLabel(false);

    if (!arNestPlaced) {
      placeQuestNestOnceInFront();
    } else if (!roomWorld.hasActiveNestAnchor()) {
      roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
    }

    if (!roomWorld.hasQuestNativeSpatialData()) {
      roomWorld.pinHandheldScan();
      getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const nestYaw =
        Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3
          ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z)
          : 0;
      const exported = roomWorld.exportLocalRoomScan(nestPos.x, nestPos.y, nestPos.z, nestYaw);
      if (hasSavedRoomContent(exported) && saveSavedRoomScan(storage, exported)) {
        savedRoomScan = exported;
        overlay.syncSavedRoom(savedRoomScan);
      }
    }

    eggNest.root.visible = true;
    scratchPos.set(nestPos.x, nestPos.y + 0.14, nestPos.z);
    particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
    audio.playChirp(1.06);
  };

  const finishTabletRoomScan = (): void => {
    audio.unlock();
    tabletScanningRoom = false;
    tabletLockingFloorForScan = false;
    tabletPlacingNest = false;
    arNestPlaced = true;

    if (isArActive && isHandheldAr) {
      roomWorld.recenterArNestPreservingScan(nestPos.x, nestPos.z, nestPos.y);
      roomWorld.setNavigationMapLocked(true);
      if (!roomWorld.hasActiveNestAnchor()) {
        roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
      }
      // Feature-detected Chrome 139+ depth pause to save battery & thermals once room scan converges!
      roomWorld.pauseHandheldDepth(renderer.xr.getSession());
    }

    roomWorld.clearSavedRoomPreview();
    roomWorld.setDebugWireframe(false);
    tabletHud.setRoomScanActive(false);
    overlay.setRoomDebugLabel(false);
    tabletHud.setRoomScanPhase(false);
    tabletHud.setPlacementMode(false, false, 'place');

    let didSaveRoom = false;
    const exported = roomWorld.exportLocalRoomScan(nestPos.x, nestPos.y, nestPos.z, lockedScanNestYaw);
    if (hasSavedRoomContent(exported) && saveSavedRoomScan(storage, exported)) {
      savedRoomScan = exported;
      savedRoomAppliedInSession = true;
      didSaveRoom = true;
      overlay.syncSavedRoom(savedRoomScan);
      tabletHud.setHasSavedRoom(true);
    }

    eggNest.root.visible = true;
    eggNest.setHatchedImmediate(brain.profile.hatched || isPlaydateActive());
    eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      s.brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
      if (activeSlots.length > 1) {
        const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
        const p = clampToPlayArea(
          roomWorld.playArea,
          nestPos.x + Math.cos(ang) * 0.58,
          nestPos.z + Math.sin(ang) * 0.58,
        );
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else if (s.brain.profile.hatched) {
        const p = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
        s.brain.x = p.x;
        s.brain.z = p.z;
      }
    }

    scratchPos.set(nestPos.x, nestPos.y + 0.08, nestPos.z);
    particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
    audio.playChirp(1.06);

    const stats = roomWorld.getHandheldScanStats();
    if (didSaveRoom) {
      tabletHud.showCelebrationToast(
        `💾 Room Saved! ${stats.obstacleCount} obstacles & ${stats.hopSurfaceCount} hop spots — ready for next time!`,
        3600,
      );
    } else if (stats.obstacleCount > 0 || stats.hopSurfaceCount > 0) {
      tabletHud.showCelebrationToast(
        `🔍 Room Ready! ${stats.obstacleCount} obstacles & ${stats.hopSurfaceCount} hop spots mapped`,
        3400,
      );
    } else {
      tabletHud.showCelebrationToast('🔍 Room Ready! Live obstacle scanning stays active', 3000);
    }
    updateTabletHint();
  };

  const confirmTabletNestPlacement = (): void => {
    audio.unlock();
    getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const nestYaw =
      Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3 ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z) : 0;

    if ((isArActive || isCameraArActive) && roomWorld.getReticlePosition(scratchReticle)) {
      nestPos.x = scratchReticle.x;
      nestPos.y = scratchReticle.y;
      nestPos.z = scratchReticle.z;
    } else if (isPhotoPlayroomActive) {
      tabletHud.setHint('🖐️ Lay flat & play! Pet dino or tap floor!');
    } else if (isTouchLivingRoom) {
      nestPos.x = 0;
      nestPos.y = 0;
      nestPos.z = 0;
    } else {
      const fallbackFloorY = isArActive || isCameraArActive ? roomWorld.playArea.floorY : nestPos.y;
      const fallback = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, fallbackFloorY, 1.25);
      nestPos.x = fallback.x;
      nestPos.y = fallback.y;
      nestPos.z = fallback.z;
    }
    if (
      (isArActive || isCameraArActive) &&
      (!Number.isFinite(nestPos.y) || scratchCamPos.y - nestPos.y > 2.4 || nestPos.y > scratchCamPos.y - 0.1)
    ) {
      nestPos.y = roomWorld.playArea.floorY;
    }

    // Guided Room Scan Step 1/2 -> Lock exact real floorY & nest anchor, then begin Step 2/2 scanning!
    if (tabletLockingFloorForScan) {
      tabletLockingFloorForScan = false;
      tabletPlacingNest = false;
      tabletScanningRoom = true;
      lockedScanNestYaw = nestYaw;
      roomWorld.setManualReticlePosition(0, 0, 0, false);
      roomWorld.clearSavedRoomPreview();

      if (isArActive && isHandheldAr) {
        roomWorld.resumeHandheldDepth(renderer.xr.getSession());
        roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
        roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
      }
      roomWorld.setDebugWireframe(true);
      overlay.setRoomDebugLabel(true);
      tabletHud.setRoomScanActive(true);
      tabletHud.setPlacementMode(false, false, 'place');

      const initScanMsg = isTouchLivingRoom
        ? `Mock Room Scan • ${roomWorld.getHandheldScanStats().obstacleCount} obstacles • ${roomWorld.getHandheldScanStats().hopSurfaceCount} hop surfaces found`
        : 'Floor locked! Slowly pan around couches, tables & walls…';
      tabletHud.setRoomScanPhase(true, initScanMsg);

      scratchPos.set(nestPos.x, nestPos.y + 0.06, nestPos.z);
      particles.burstSparkles(scratchPos, [0x34d399, 0x62d9cb, 0xffffff], 14);
      audio.playChirp(0.96);
      updateTabletHint();
      return;
    }

    arNestPlaced = true;
    tabletPlacingNest = false;
    roomWorld.setManualReticlePosition(0, 0, 0, false);
    roomWorld.clearSavedRoomPreview();

    let loadedSavedStats: { obstacleCount: number; hopSurfaceCount: number } | null = null;
    if (isArActive) {
      if (isHandheldAr && !savedRoomAppliedInSession && savedRoomScan) {
        loadedSavedStats = roomWorld.importLocalRoomScan(
          savedRoomScan,
          nestPos.x,
          nestPos.y,
          nestPos.z,
          nestYaw,
        );
        savedRoomAppliedInSession = true;
      } else if (isHandheldAr && roomWorld.hasHandheldScanData()) {
        roomWorld.recenterArNestPreservingScan(nestPos.x, nestPos.z, nestPos.y);
      } else {
        roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
      }
      roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
    } else if (isCameraArActive) {
      roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
    }

    eggNest.root.visible = true;
    eggNest.setHatchedImmediate(brain.profile.hatched || isPlaydateActive());
    eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      s.brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
      if (activeSlots.length > 1) {
        const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
        const p = clampToPlayArea(
          roomWorld.playArea,
          nestPos.x + Math.cos(ang) * 0.58,
          nestPos.z + Math.sin(ang) * 0.58,
        );
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else if (s.brain.profile.hatched) {
        const p = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
        s.brain.x = p.x;
        s.brain.z = p.z;
      }
    }
    scratchPos.set(nestPos.x, nestPos.y + 0.08, nestPos.z);
    particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 16);
    audio.playChirp(0.88);
    tabletHud.setPlacementMode(false, false, 'place');
    if (loadedSavedStats) {
      tabletHud.showCelebrationToast(
        `💾 Saved Room Loaded! (${loadedSavedStats.obstacleCount} obstacles • ${loadedSavedStats.hopSurfaceCount} hop spots)`,
        3200,
      );
    }
    updateTabletHint();
  };

  const spawnTabletThermal = (): void => {
    audio.unlock();
    const pteroSlot = getActiveSlotBySpecies('ptero_mini');
    if (!pteroSlot || !pteroSlot.brain.isHatchedAndReady()) return;
    gimmicks.activate('thermal', getGimmickCtx());
    getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const spot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, nestPos.y, 1.05);
    toys.spawnThermal(spot.x, spot.z, nestPos.y);
    if (isPlaydateActive()) {
      playdateDirector.tryFlybyPlayerJumpIn(activeMembers);
    }
    audio.playThermalWhoosh();
    scratchPos.set(spot.x, nestPos.y + 0.35, spot.z);
    particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 18);
    updateTabletHint();
  };

  const spawnTabletHoops = (): void => {
    audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    if (toys.hasActiveHoops()) {
      gimmicks.dismiss('sky_hoops', 'manual_toggle', getGimmickCtx());
      updateTabletHint();
      return;
    }
    gimmicks.activate('sky_hoops', getGimmickCtx(), { uses: 3 });
    getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const center = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, nestPos.y, 1.35);
    const baseYaw = Math.atan2(scratchCamPos.x - center.x, scratchCamPos.z - center.z);
    const offsets: Array<[number, number, number]> = [
      [-0.55, 1.05, 0.15],
      [0.0, 1.28, -0.18],
      [0.55, 1.08, 0.15],
    ];
    for (const [ox, oy, oz] of offsets) {
      const hx = center.x + scratchCamRight.x * ox + scratchCamFwd.x * oz;
      const hz = center.z + scratchCamRight.z * ox + scratchCamFwd.z * oz;
      const hy = nestPos.y + oy;
      toys.spawnHoop(hx, hy, hz, baseYaw);
    }
    audio.playHoopWhooshChime(1);
    scratchPos.set(center.x, nestPos.y + 1.2, center.z);
    particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 18);
    updateTabletHint();
  };

  const tabletHud = new TabletArHud(container, roster.activeSpeciesId, {
    onSelectSpecies: async (speciesId) => {
      audio.unlock();
      await switchSpecies(speciesId);
      updateTabletHint();
    },
    onTogglePlaydate: async () => {
      const active = await togglePlaydateMode();
      updateTabletHint();
      return active;
    },
    onTogglePlaydateMember: async (sid) => {
      await togglePlaydateMemberInRoom(sid);
    },
    onInviteAllPlaydate: async () => {
      await inviteAllPlaydateFriends();
    },
    onSoloPlaydate: async () => {
      await setSoloPlaydateMode();
    },
    onTriggerPartyChorus: () => {
      triggerPartyChorus();
      updateTabletHint();
    },
    onTriggerBandJam: () => {
      triggerBandJam();
      updateTabletHint();
    },
    onPicnicScatter: () => {
      triggerPicnicScatter();
      updateTabletHint();
    },
    onGatherPose: () => {
      triggerGatherPose();
      updateTabletHint();
    },
    onSelectTool: (tool) => {
      applySelectedTool(tool);
      updateTabletHint();
    },
    onTriggerTrick: (trickId) => {
      audio.unlock();
      tabletHud.clearNewUnlockItem('trick', trickId);
      gimmicks.activate('trick', getGimmickCtx());
      if (isPlaydateActive()) {
        const res = playdateDirector.triggerCopycatTricks(activeMembers, trickId, roster.activeSpeciesId);
        if (res.buddyHighFive) {
          showBondToast('🙌 Buddy High-Five!!', 2000, {
            tone: 'celebration',
            iconText: '🙌 💛',
          });
        }
        persistActiveRoster();
        updateTabletHint();
        return;
      }
      if (brain.performTrick(trickId)) {
        persistActiveRoster();
        updateTabletHint();
      }
    },
    onToggleWearable: (wearableId) => {
      audio.unlock();
      tabletHud.clearNewUnlockItem('wearable', wearableId);
      if (toggleEquipWearable(brain.profile, wearableId, winterSeasonActive)) {
        dinoActor.applyWearables(
          getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
          getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
          getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
        );
        dinoActor.getHeadWorldPosition(scratchPos);
        const nowEquipped =
          brain.profile.equippedHat === wearableId ||
          brain.profile.equippedNeck === wearableId ||
          brain.profile.equippedFace === wearableId;
        particles.burstSparkles(
          scratchPos,
          isSantaWearable(wearableId) ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
          16,
        );
        if (isSantaWearable(wearableId) && nowEquipped) {
          audio.playSleighBellJingle(false);
        }
        audio.playChirp(0.85);
        if (nowEquipped) {
          brain.notifyWearableEquipped();
        }
        persistActiveRoster();
        updateTabletHint();
      }
    },
    onToggleCostumeSet: (setId) => {
      audio.unlock();
      const res = toggleCostumeSet(brain.profile, setId, winterSeasonActive);
      if (!res.changed || !res.set) return;
      tabletHud.clearNewUnlockItem('wearable', res.set.hat);
      tabletHud.clearNewUnlockItem('wearable', res.set.neck);
      tabletHud.clearNewUnlockItem('wearable', res.set.face);
      overlay.clearNewUnlockItem('wearable', res.set.hat);
      overlay.clearNewUnlockItem('wearable', res.set.neck);
      overlay.clearNewUnlockItem('wearable', res.set.face);
      dinoActor.applyWearables(
        getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
        getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
        getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
      );
      dinoActor.getHeadWorldPosition(scratchPos);
      particles.burstSparkles(
        scratchPos,
        setId === 'winter_santa' ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
        res.equipped ? 24 : 12,
      );
      if (setId === 'winter_santa' && res.equipped) {
        audio.playSleighBellJingle(true);
      } else {
        audio.playChirp(res.equipped ? 1.05 : 0.78);
      }
      if (res.equipped) {
        brain.notifyWearableEquipped();
        showBondToast(`${res.set.emoji} ${res.set.label} outfit on!`, 2200, {
          tone: 'celebration',
          iconText: `${res.set.emoji} ✨`,
        });
      }
      persistActiveRoster();
      updateTabletHint();
    },
    onClearWearables: () => {
      audio.unlock();
      if (!clearAllWearables(brain.profile)) return;
      dinoActor.applyWearables(null, null, null);
      dinoActor.getHeadWorldPosition(scratchPos);
      particles.burstSparkles(scratchPos, [0xffffff, 0x93c5fd], 10);
      audio.playChirp(0.75);
      persistActiveRoster();
      updateTabletHint();
    },
    onToggleScreenPerch: () => {
      audio.unlock();
      if (!getSpeciesConfig(brain.profile.speciesId).canPerchOnHand || !brain.isHatchedAndReady()) {
        tabletScreenPerchOffered = false;
        return false;
      }
      tabletScreenPerchOffered = !tabletScreenPerchOffered;
      if (tabletScreenPerchOffered) {
        gimmicks.activate('hand_perch', getGimmickCtx());
      } else {
        gimmicks.dismiss('hand_perch', 'manual_toggle', getGimmickCtx());
        if (brain.perchedOnHand) {
          brain.commandTakeoff(roomWorld.playArea);
        }
      }
      updateTabletHint();
      return tabletScreenPerchOffered;
    },
    onClapRecall: () => {
      audio.unlock();
      if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
      gimmicks.activate('clap_recall', getGimmickCtx());
      audio.playClapSound();
      brain.triggerClapRecall(
        roomWorld.playArea,
        { x: playerHeadWorld.x, z: playerHeadWorld.z },
        playerHeadWorld.y,
      );
      updateTabletHint();
    },
    onSpawnThermal: () => spawnTabletThermal(),
    onSpawnHoops: () => spawnTabletHoops(),
    onGroomPreen: () => {
      triggerDesktopGroom();
      updateTabletHint();
    },
    onCommandTakeoff: () => {
      audio.unlock();
      tabletScreenPerchOffered = false;
      tabletHud.setScreenPerchActive(false);
      brain.commandTakeoff(roomWorld.playArea);
      updateTabletHint();
    },
    onPlaySpar: () => triggerPlaySparAction(),
    onSpawnMelonBowling: () => spawnMelonBowlingAction(),
    onBrachioTablePeek: () => triggerBrachioTablePeekAction(),
    onBrachioNeckHug: () => triggerBrachioNeckHugAction(),
    onBrachioStompDance: () => triggerBrachioStompDanceAction(),
    onToggleNap: () => {
      audio.unlock();
      if (brain.state === 'SLEEPING') {
        brain.toggleNap(roomWorld.playArea);
        if (isPlaydateActive()) {
          for (let i = 0; i < activeSlots.length; i++) {
            if (
              activeSlots[i].speciesId !== roster.activeSpeciesId &&
              activeSlots[i].brain.state === 'SLEEPING'
            ) {
              activeSlots[i].brain.toggleNap(roomWorld.playArea);
            }
          }
        }
      } else {
        callDinosToBedtime();
      }
      updateTabletHint();
    },
    onHappyHop: () => {
      audio.unlock();
      brain.celebrateHop();
      persistActiveRoster();
      updateTabletHint();
    },
    onToggleCouchHop: () => {
      audio.unlock();
      if (brain.currentSurfaceId !== null) {
        brain.hopDownToFloor(roomWorld.playArea);
      } else if (roomWorld.playArea.hopSurfaces.length > 0) {
        brain.hopToSurface(roomWorld.playArea, roomWorld.playArea.hopSurfaces[0].id);
      }
      updateTabletHint();
    },
    onHighRoost: () => {
      triggerDesktopHighRoost();
      updateTabletHint();
    },
    onWallCling: () => {
      triggerDesktopWallCling();
      updateTabletHint();
    },
    onToggleTableHide: () => {
      audio.unlock();
      gimmicks.activate('table_hide', getGimmickCtx());
      const ok = brain.hideUnderTable(roomWorld.playArea, {
        x: playerHeadWorld.x,
        z: playerHeadWorld.z,
      });
      if (!ok) {
        audio.playConfusedQuestion();
        tabletHud.showCelebrationToast(
          '🙈 Scan a table or desk first so your dino can hide underneath!',
          2600,
          { tone: 'info', iconText: '🙈 ❓' },
        );
      }
      updateTabletHint();
    },
    onToggleXylophone: () => {
      tabletHud.clearNewUnlockItem('xylophone');
      overlay.clearNewUnlockItem('xylophone');
      toggleXylophoneAction();
    },
    onStartMoveNest: () => {
      if (tabletScanningRoom) {
        finishTabletRoomScan();
        return;
      }
      audio.unlock();
      tabletPlacingNest = !tabletPlacingNest;
      if (isPhotoPlayroomActive) {
        tabletHud.setPlacementMode(tabletPlacingNest, true, 'place_photo_nest');
        updateTabletHint();
        return;
      }
      if (isCameraArActive) {
        if (tabletPlacingNest) cameraAr.recenterYaw();
        else roomWorld.setManualReticlePosition(0, 0, 0, false);
      }
      tabletHud.setPlacementMode(tabletPlacingNest, isCameraArActive && tabletPlacingNest);
      updateTabletHint();
    },
    onConfirmPlaceNest: () => {
      if (isPhotoPlayroomActive) {
        tabletPlacingNest = false;
        tabletHud.setPlacementMode(false, false, 'place');
        updateTabletHint();
        return;
      }
      confirmTabletNestPlacement();
    },
    onFinishRoomScan: () => {
      finishTabletRoomScan();
    },
    onToggleMute: () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      return audio.isMuted();
    },
    onToggleRoomScan: () => {
      const next = !roomWorld.isDebugWireframeEnabled();
      roomWorld.setDebugWireframe(next);
      overlay.setRoomDebugLabel(next);
      if (next) {
        tabletHud.setHint(`🔍 ${roomWorld.getHandheldSpatialSummary()}`);
      } else {
        updateTabletHint();
      }
      return next;
    },
    onClearSavedRoom: () => {
      audio.unlock();
      clearSavedRoomScan(storage);
      savedRoomScan = null;
      savedRoomAppliedInSession = false;
      roomWorld.clearSavedRoomBaseline(nestPos.x, nestPos.y, nestPos.z);
      overlay.syncSavedRoom(null);
      tabletHud.setHasSavedRoom(false);
      tabletHud.showCelebrationToast('🗑️ Saved room cleared!', 2200);
      updateTabletHint();
    },
    onEditPhotoRoom: () => {
      audio.unlock();
      photoPlayroomModal.open(photoRoomLibrary);
    },
    onTogglePhotoBackdrop: () => {
      audio.unlock();
      if (isPhotoPlayroomActive) {
        enterTouchLivingRoom(false);
        syncLivingRoomHudState();
        return false;
      }
      if (savedPhotoRoom) {
        startPhotoPlayroomSession(savedPhotoRoom.imageDataUrl, savedPhotoRoom.calibration, {
          roomId: savedPhotoRoom.id,
          name: savedPhotoRoom.name,
        });
        syncLivingRoomHudState();
        return true;
      }
      photoPlayroomModal.open(photoRoomLibrary);
      return false;
    },
    onCycleTimeOfDay: () => {
      cycleRoomTimeOfDay();
    },
    onSnapCameraPlayroom: () => {
      audio.unlock();
      const camVideo = cameraAr.getVideoElement();
      if (!camVideo) {
        photoPlayroomModal.open(photoRoomLibrary, true);
        return;
      }
      try {
        const snap = captureAndScanVideoFrame(camVideo);
        startPhotoPlayroomSession(snap.imageDataUrl, snap.calibration);
        tabletHud.showCelebrationToast(
          '📸 Room Snapshot scanned & saved! Lay tablet flat & play anytime!',
          3400,
        );
      } catch {
        photoPlayroomModal.open(photoRoomLibrary, true);
      }
    },
    onCapturePhoto: () => {
      captureGroupPhoto();
    },
    onResetEgg: () => {
      audio.unlock();
      resetEgg();
      updateTabletHint();
    },
    onOpenStampCard: () => {
      audio.unlock();
      openStampCard();
    },
    onUiPop: (pitchScale) => {
      audio.playUiPop(pitchScale);
    },
    onUiOpen: () => {
      audio.playUiOpen();
    },
    onUiMystery: () => {
      audio.playUiMysteryShimmer();
    },
    onExitAr: () => {
      stampCard.close();
      if (activeXrSession) {
        void activeXrSession.end();
      } else if (isPhotoPlayroomActive) {
        stopPhotoPlayroomSession();
      } else if (isCameraArActive) {
        stopCameraArSession();
      } else {
        desktopInteractive = false;
        isTouchLivingRoom = false;
        tabletOverlayActive = false;
        tabletLockingFloorForScan = false;
        tabletScanningRoom = false;
        tabletPlacingNest = false;
        roomWorld.clearSavedRoomPreview();
        roomWorld.setDebugWireframe(false);
        overlay.setRoomDebugLabel(false);
        tabletHud.setRoomScanActive(false);
        tabletHud.setRoomScanPhase(false);
        tabletHud.show(false);
        eggNest.root.visible = true;
        menuShowcaseActive = true;
        void syncActiveCompanions();
        frameMenuShowcaseCamera();
        syncMenuShowcaseBackdrop();
        syncPlaydateUi();
        overlay.syncRoster(roster);
        overlay.showMenu();
        scheduleShowcaseCameraReframe();
      }
    },
  });
  overlay.setWinterMode(winterSeasonActive);
  tabletHud.setWinterMode(winterSeasonActive);
  tabletHud.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);
  stampCard.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);
  getShowcaseStageRect = () => overlay.getShowcaseStageRect();
  overlay.observeShowcaseStageResize(() => {
    scheduleShowcaseCameraReframe();
  });

  const callDinoFromOffscreenBubble = (sid: SpeciesId): void => {
    audio.unlock();
    const slot = getActiveSlotBySpecies(sid) ?? companions.get(sid);
    if (!slot) return;
    const sb = slot.brain;
    const cfg = getSpeciesConfig(sid);
    const petName = getPetDisplayName(sb.profile, true);

    if (isPlaydateActive() && sb.isHatchedAndReady()) {
      focusLeadSpecies(sid, true);
    }

    getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const floorY = roomWorld.playArea.floorY;
    const front = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, floorY, 1.05);
    roomWorld.ensureArPlaypenIncludes(front.x, front.z, sb.x, sb.z);

    audio.withSpeciesAndPosition(sid, sb.x, sb.y + 0.25, sb.z, false, () => {
      audio.playChirp(0.98);
    });

    if (sb.state === 'EGG_IDLE') {
      if ((isArActive || isCameraArActive) && !arNestPlaced) {
        nestPos.x = front.x;
        nestPos.y = floorY;
        nestPos.z = front.z;
        eggNest.setPosition(front.x, floorY, front.z);
        sb.setNestPosition(front.x, floorY, front.z);
      } else if (!isArActive && !isCameraArActive) {
        controls.target.set(nestPos.x, nestPos.y + 0.24, nestPos.z);
      }
      scratchPos.set(nestPos.x, nestPos.y + 0.24, nestPos.z);
      particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
      showBondToast(
        (isArActive || isCameraArActive) && arNestPlaced
          ? `🥚 ${petName}'s egg is waiting in your Cozy Nest!`
          : `🥚 Here's ${petName}'s egg! Tap to hatch!`,
        2200,
        { tone: 'info', iconText: '🥚 👆' },
      );
      return;
    }

    if (cfg.locomotionMode === 'flying') {
      const hoverY = Math.max(floorY + 0.65, Math.min(floorY + 1.45, scratchCamPos.y - 0.12));
      sb.triggerClapRecall(roomWorld.playArea, { x: front.x, z: front.z }, hoverY);
    } else {
      sb.beckonTo(roomWorld.playArea, front.x, front.z);
    }

    scratchPos.set(front.x, floorY + 0.18, front.z);
    particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
    audio.playUiPop(1.1);
    showBondToast(`✨ Calling ${petName} over!`, 1800, { tone: 'info', iconText: '🐾 ✨' });
  };

  const offscreenBubbleHud = new OffscreenBubbleHud(container, (sid) => {
    callDinoFromOffscreenBubble(sid);
  });
  offscreenBubbleHud.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);

  const probedCapabilities = await probeXrCapabilities();
  const capabilities = iosPreviewParam
    ? {
        ...probedCapabilities,
        isAppleMobile: true,
        isHandheldLikely: true,
        arSupported: false,
        cameraArSupported: probedCapabilities.isSecureContext,
        reason: probedCapabilities.isSecureContext
          ? 'iPhone & iPad Preview: Camera AR & Touch 3D Living Room ready!'
          : 'iPhone & iPad Preview: Touch 3D Living Room ready (open via HTTPS for Camera AR).',
      }
    : probedCapabilities;
  canPreviewShowcaseCamera =
    capabilities.cameraArSupported && !(capabilities.arSupported && !capabilities.isHandheldLikely);
  overlay.syncPlayerProfiles(profilesState);
  overlay.syncRoster(roster);
  overlay.setCapabilities(capabilities);
  overlay.setScanRoomPreviewEnabled(tabletUiPreviewParam);
  overlay.syncSavedRoom(savedRoomScan);
  overlay.syncSavedPhotoRoom(savedPhotoRoom, photoRoomLibrary.rooms.length);
  frameMenuShowcaseCamera();
  scheduleShowcaseCameraReframe();
  syncMenuShowcaseBackdrop();
  syncPlaydateUi();
  if (photoRoomParam) {
    photoPlayroomModal.open(photoRoomLibrary);
  }

  const toggleXylophoneAction = (customPos?: THREE.Vector3): void => {
    audio.unlock();
    if (!brain.isHatchedAndReady() || !isXylophoneUnlocked(brain.profile.bondLevel)) {
      audio.playWarmPlink();
      showBondToast('🎁 Keep playing together to unlock a musical surprise!', 2400, {
        tone: 'info',
        iconText: '🎁 🎶',
      });
      return;
    }
    if (toys.isXylophoneActive() && !customPos) {
      gimmicks.dismiss('xylophone', 'manual_toggle', getGimmickCtx());
      audio.playUiPop(0.88);
      showBondToast('🎶 Mini-Xylophone tucked away!', 1600, {
        tone: 'info',
        iconText: '🎶 🧺',
      });
      return;
    }
    gimmicks.activate('xylophone', getGimmickCtx());
    let placePos: THREE.Vector3;
    let faceYaw: number;
    if (customPos) {
      placePos = customPos;
      faceYaw = Math.atan2(playerHeadWorld.x - customPos.x, playerHeadWorld.z - customPos.z);
    } else {
      const dx = brain.x - playerHeadWorld.x;
      const dz = brain.z - playerHeadWorld.z;
      const len = Math.max(0.05, Math.hypot(dx, dz));
      placePos = scratchPos.set(
        brain.x - (dx / len) * 0.42,
        roomWorld.playArea.floorY,
        brain.z - (dz / len) * 0.42,
      );
      faceYaw = Math.atan2(dx, dz);
    }
    toys.placeXylophone(placePos, faceYaw, roomWorld.playArea);
    particles.burstSparkles(placePos, [0xf05454, 0xffe054, 0x4cc97a, 0x45b8e6, 0xa774f5], 16);
    audio.playXylophoneBar(0);
    scheduleGimmickAudio('xylophone', 90, () => audio.playXylophoneBar(2));
    scheduleGimmickAudio('xylophone', 180, () => audio.playXylophoneBar(4));
    const xyloStim = toys.getXylophoneStimulus();
    if (xyloStim) {
      brain.inviteToXylophone(xyloStim, roomWorld.playArea);
    }
    showBondToast('🎶 Floor Mini-Xylophone ready! Tap keys or watch your dino jam!', 2600, {
      tone: 'action',
      iconText: '🎶 🎹 ✨',
    });
    updateHintForState();
    updateTabletHint();
  };

  // ---- Desktop Keyboard Shortcuts (1-7, H=Right Hand, L=Left Hand, C=Clap Recall, T=Thermal, F=Fly, M=Room Mesh) ----
  window.addEventListener('keydown', (e) => {
    if (!desktopInteractive || isArActive) return;
    if (e.key === 'h' || e.key === 'H') {
      const offered = toggleDesktopHandPerch('right');
      overlay.setHandPerchOffered('right', offered);
      return;
    }
    if (e.key === 'l' || e.key === 'L') {
      const offered = toggleDesktopHandPerch('left');
      overlay.setHandPerchOffered('left', offered);
      return;
    }
    if (e.key === 'c' || e.key === 'C') {
      triggerDesktopClapRecall();
      return;
    }
    if (e.key === 't' || e.key === 'T') {
      spawnDesktopThermal();
      return;
    }
    if (e.key === 'g' || e.key === 'G') {
      spawnDesktopHoops();
      return;
    }
    if (e.key === 'p' || e.key === 'P') {
      triggerDesktopGroom();
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      if (brain.isRex()) {
        overlay.setActiveTool('tug_rope');
        selectDesktopTool('tug_rope');
      } else {
        triggerDesktopHighRoost();
      }
      return;
    }
    if (e.key === 'w' || e.key === 'W') {
      triggerDesktopWallCling();
      return;
    }
    if (e.key === 'f' || e.key === 'F') {
      audio.unlock();
      if (desktopRightHandOffered) {
        desktopRightHandOffered = false;
        desktopRightHand.group.visible = false;
        overlay.setHandPerchOffered('right', false);
      }
      if (desktopLeftHandOffered) {
        desktopLeftHandOffered = false;
        desktopLeftHand.group.visible = false;
        overlay.setHandPerchOffered('left', false);
      }
      brain.commandTakeoff(roomWorld.playArea);
      updateHintForState();
      return;
    }
    if (e.key === 'b' || e.key === 'B') {
      triggerPlaySparAction();
      return;
    }
    if (e.key === 'n' || e.key === 'N') {
      spawnMelonBowlingAction();
      return;
    }
    if (e.key === 'a' || e.key === 'A') {
      if (brain.isBrachiosaurus()) {
        overlay.setActiveTool('leaf_branch');
        selectDesktopTool('leaf_branch');
      }
      return;
    }
    if (e.key === 'd' || e.key === 'D') {
      if (brain.isBrachiosaurus()) {
        overlay.setActiveTool('flower_ring');
        selectDesktopTool('flower_ring');
      }
      return;
    }
    if (e.key === 'e' || e.key === 'E') {
      triggerBrachioTablePeekAction();
      return;
    }
    if (e.key === 'q' || e.key === 'Q') {
      triggerBrachioNeckHugAction();
      return;
    }
    if (e.key === 's' || e.key === 'S') {
      triggerBrachioStompDanceAction();
      return;
    }
    if (e.key === 'u' || e.key === 'U') {
      overlay.setActiveTool('bubbles');
      selectDesktopTool('bubbles');
      return;
    }
    if (e.key === 'o' || e.key === 'O') {
      if (winterSeasonActive) {
        overlay.setActiveTool('snowball');
        selectDesktopTool('snowball');
      }
      return;
    }
    if (e.key === 'v' || e.key === 'V') {
      void togglePlaydateMode();
      return;
    }
    if (e.key === 'z' || e.key === 'Z') {
      if (isPlaydateActive()) {
        if (
          (toys.hasActiveBandInstruments() || toys.isTambourineActive()) &&
          playdateDirector.isBandJamActive(activeMembers)
        ) {
          hitBandJamBeat(null);
        } else {
          triggerBandJam();
        }
      }
      return;
    }
    if (e.key === 'k' || e.key === 'K') {
      if (isPlaydateActive()) triggerPicnicScatter();
      return;
    }
    if (e.key === 'j' || e.key === 'J') {
      if (isPlaydateActive()) triggerGatherPose();
      return;
    }
    if (e.key === 'x' || e.key === 'X') {
      audio.unlock();
      gimmicks.activate('table_hide', getGimmickCtx());
      brain.hideUnderTable(roomWorld.playArea, { x: playerHeadWorld.x, z: playerHeadWorld.z });
      updateHintForState();
      return;
    }
    if (e.key === 'y' || e.key === 'Y') {
      toggleXylophoneAction();
      return;
    }
    if (e.key === 'm' || e.key === 'M') {
      const next = !roomWorld.isDebugWireframeEnabled();
      roomWorld.setDebugWireframe(next);
      overlay.setRoomDebugLabel(next);
      return;
    }
    if (e.key === 'i' || e.key === 'I') {
      cycleRoomTimeOfDay();
      return;
    }
    const keyMap: Record<string, DesktopTool> = {
      '1': 'hand',
      '2': 'berry',
      '3': 'biscuit',
      '4': 'pepper',
      '5': 'ball',
      '6': 'firefly',
      '7': 'fish',
      '8': 'amber',
      '9': 'fern',
      '0': 'melon',
    };
    const tool = keyMap[e.key];
    if (tool) {
      if ((tool === 'fish' || tool === 'amber') && !brain.isFlyingSpecies()) return;
      if ((tool === 'fern' || tool === 'melon') && !brain.isTriceratops()) return;
      overlay.setActiveTool(tool);
      selectDesktopTool(tool);
    }
  });

  // ---- Reusable Scratch Objects (Zero Per-Frame Allocations) ----
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const playerHeadWorld = new THREE.Vector3();
  const scratchPos = new THREE.Vector3();
  const scratchDir = new THREE.Vector3();
  const scratchVel = new THREE.Vector3();
  const scratchMouth = new THREE.Vector3();
  const scratchTalon = new THREE.Vector3();
  const scratchReticle = new THREE.Vector3();
  const scratchCarryPos = new THREE.Vector3();
  const scratchTugMouth = new THREE.Vector3();
  const scratchTugBuddyMouth = new THREE.Vector3();
  const scratchMat = new THREE.Matrix4();
  const frameTimer = new THREE.Timer();
  frameTimer.connect(document);

  const launchDesktopBallToward = (targetPt: THREE.Vector3): void => {
    scratchPos.copy(camera.position);
    scratchPos.y -= 0.14;
    // Compute cozy parabolic throw arc landing near targetPt and bouncing across the room!
    scratchVel.subVectors(targetPt, scratchPos);
    const dist = Math.max(0.4, Math.hypot(scratchVel.x, scratchVel.z));
    const flightTime = Math.min(0.85, Math.max(0.35, dist / 2.6));
    scratchVel.x /= flightTime;
    scratchVel.z /= flightTime;
    scratchVel.y = (targetPt.y + 0.08 - scratchPos.y + 0.5 * 7.8 * flightTime * flightTime) / flightTime;
    gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'active' });
    toys.throwBall(scratchPos, scratchVel);
    audio.playThrowWhoosh();
  };

  // ---- Desktop Pointer Handling (Pet/Tickle Drag, Click Treats/Ball, Firefly Glide) ----
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerIsDown = false;
  let desktopPetDownMs = 0;
  let desktopPetClientX = 0;
  let desktopPetClientY = 0;
  let desktopPetPendingStrokePx = 0;
  let desktopPetLastSlot: CompanionSlot | null = null;
  let desktopPetLastZone: NonNullable<ReturnType<DinoActor['raycastPetZone']>> = 'head';

  const computeTugAnchorFromRay = (
    ray: THREE.Raycaster,
    floorY: number,
    out: THREE.Vector3,
  ): THREE.Vector3 => {
    const floorHits = ray.intersectObject(roomWorld.floorHitPlane, false);
    if (floorHits.length > 0) {
      out.copy(floorHits[0].point);
    } else {
      out.copy(ray.ray.origin).addScaledVector(ray.ray.direction, 1.35);
    }
    const a = roomWorld.playArea;
    out.x = Math.max(a.centerX - a.halfWidth + 0.16, Math.min(a.centerX + a.halfWidth - 0.16, out.x));
    out.z = Math.max(a.centerZ - a.halfDepth + 0.16, Math.min(a.centerZ + a.halfDepth - 0.16, out.z));
    out.y = floorY + 0.3;
    return out;
  };

  const handleTugPlayerRelease = (): void => {
    const rexSlot = getActiveSlotBySpecies('rex_baby');
    const result = toys.releaseTugPlayer(nestPos.y, rexSlot?.brain.yaw ?? brain.yaw);
    if (result === 'rex_tumble_win' && rexSlot) {
      rexSlot.brain.notifyTugRexTumbleWin();
      persistActiveRoster();
      showBondToast('🪢 Baby T-Rex won the Tug-of-War!', 2400, {
        tone: 'celebration',
        iconText: '🪢 🦖 💨',
      });
    } else if (result === 'dropped') {
      gimmicks.enterRest('tug_rope', { allowAutonomousTrigger: true });
    }
    updateHintForState();
    updateTabletHint();
  };
  let desktopPetLastHitMs = 0;
  let lastDesktopBubblePaintMs = 0;
  let lastBubbleWandAudioMs = 0;
  let lastBoutShimmerMs = 0;
  let playdateTrickCycleIdx = 0;
  let desktopBubbleDragging = false;
  let lastTabletBubblePaintMs = 0;

  const setRayFromPointer = (clientX: number, clientY: number): void => {
    pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
  };

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (menuShowcaseActive && !isArActive) {
      if (e.button === 0) {
        pointerDownX = e.clientX;
        pointerDownY = e.clientY;
        pointerIsDown = true;
      }
      return;
    }
    if (!desktopInteractive || isArActive) return;
    if (e.button !== 0) return;
    overlay.closeDesktopPopovers();
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    pointerIsDown = true;
    desktopBubbleDragging = false;
    desktopTugDragging = false;

    const tool = overlay.getActiveTool();
    if (tool === 'tug_rope' && brain.isHatchedAndReady()) {
      audio.unlock();
      setRayFromPointer(e.clientX, e.clientY);
      if (hitsNestCushionByRay(raycaster)) {
        return;
      }
      desktopTugDragging = true;
      controls.enabled = false;
      computeTugAnchorFromRay(raycaster, nestPos.y, scratchPos);
      if (toys.getTugRopeMode() === 'tug_player') {
        toys.updateTugPlayerAnchor(scratchPos, nestPos.y);
      } else {
        gimmicks.activate('tug_rope', getGimmickCtx(), { phase: 'held' });
        // If buddies were tugging on the floor, smoothly hand the player end straight into the player's tug!
        if (toys.getTugRopeMode() === 'tug_buddy') {
          for (let i = 0; i < activeSlots.length; i++) {
            if (activeSlots[i].speciesId !== 'rex_baby') {
              activeSlots[i].brain.clearGimmick('tug_rope');
            }
          }
          const rexSlot = getActiveSlotBySpecies('rex_baby');
          if (rexSlot) {
            rexSlot.actor.getMouthWorldPosition(scratchMouth);
            toys.startTugInvite(scratchPos, nestPos.y);
            toys.startTugPlayerPull(scratchMouth);
            gimmicks.activate('tug_rope', getGimmickCtx(), { phase: 'active' });
          } else {
            toys.startTugInvite(scratchPos, nestPos.y);
          }
        } else {
          toys.startTugInvite(scratchPos, nestPos.y);
        }
        particles.burstSparkles(scratchPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
        audio.playUiPop(1.06);
      }
      return;
    }
    if (tool === 'bubbles' && brain.isHatchedAndReady()) {
      audio.unlock();
      setRayFromPointer(e.clientX, e.clientY);
      if (hitsNestCushionByRay(raycaster)) {
        return;
      }
      desktopBubbleDragging = true;
      controls.enabled = false;
      const hitBubbleId = bubbleRenderer.raycastBubbleId(
        raycaster.ray.origin,
        raycaster.ray.direction,
        bubbleSim,
      );
      if (hitBubbleId !== null) {
        const popped = bubbleSim.popById(hitBubbleId, true, null);
        if (popped) popBubbleWithJuice(popped, 1);
      } else {
        const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
        const pt =
          hits.length > 0
            ? hits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.35);
        spawnBubbleFountain(pt.x, Math.max(nestPos.y + 0.25, pt.y + 0.22), pt.z, 5);
        lastDesktopBubblePaintMs = performance.now();
      }
      return;
    }
    if (tool === 'hand' && brain.isHatchedAndReady()) {
      setRayFromPointer(e.clientX, e.clientY);
      const hitPet = findActiveCompanionByPetRay(raycaster.ray);
      if (hitPet && hitPet.zone) {
        audio.unlock();
        if (hitPet.slot.speciesId !== roster.activeSpeciesId) {
          focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        desktopPettingActive = true;
        desktopPetDownMs = performance.now();
        desktopPetClientX = e.clientX;
        desktopPetClientY = e.clientY;
        desktopPetPendingStrokePx = 0;
        desktopPetLastSlot = hitPet.slot;
        desktopPetLastZone = hitPet.zone;
        desktopPetLastHitMs = desktopPetDownMs;
        controls.enabled = false; // Keep camera steady while petting/tickling!
        hitPet.slot.brain.applyPetting(hitPet.zone, 0.05);
      }
    }
  });

  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!desktopInteractive || isArActive) return;
    const tool = overlay.getActiveTool();

    if (pointerIsDown && desktopTugDragging && tool === 'tug_rope' && brain.isHatchedAndReady()) {
      setRayFromPointer(e.clientX, e.clientY);
      computeTugAnchorFromRay(raycaster, nestPos.y, scratchPos);
      toys.updateTugPlayerAnchor(scratchPos, nestPos.y);
      return;
    }

    if (pointerIsDown && desktopBubbleDragging && tool === 'bubbles' && brain.isHatchedAndReady()) {
      const nowMs = performance.now();
      if (nowMs - lastDesktopBubblePaintMs >= 145) {
        lastDesktopBubblePaintMs = nowMs;
        setRayFromPointer(e.clientX, e.clientY);
        const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
        const pt =
          hits.length > 0
            ? hits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.35);
        spawnBubbleFountain(pt.x, Math.max(nestPos.y + 0.25, pt.y + 0.24), pt.z, 2, 0, 0.16, 0, false);
        if (nowMs - lastBubbleWandAudioMs >= 220) {
          lastBubbleWandAudioMs = nowMs;
          audio.playBubbleWandShimmer();
        }
      }
      return;
    }

    if (tool === 'firefly' && toys.isFireflyActive()) {
      setRayFromPointer(e.clientX, e.clientY);
      const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        scratchPos.set(
          Math.max(-1.85, Math.min(1.85, pt.x)),
          pt.y + 0.14,
          Math.max(-1.95, Math.min(1.85, pt.z)),
        );
        toys.setFireflyTarget(scratchPos);
      }
      return;
    }

    if (pointerIsDown && desktopPettingActive && tool === 'hand' && brain.isHatchedAndReady()) {
      desktopPetPendingStrokePx += Math.hypot(e.clientX - desktopPetClientX, e.clientY - desktopPetClientY);
      desktopPetClientX = e.clientX;
      desktopPetClientY = e.clientY;
      return;
    }

    if (tool === 'hand' && !pointerIsDown && brain.isHatchedAndReady()) {
      setRayFromPointer(e.clientX, e.clientY);
      toys.setBallHighlight(toys.hitTestBallRay(raycaster.ray, 0.14));
      toys.setFloorTugRopeHighlighted(toys.hitTestFloorTugRope(raycaster.ray, 0.2));
    }
  });

  const handleNestHotspotActivation = (kind: NestHotspotKind, index: number): boolean => {
    let bestLevel = brain.profile.bondLevel;
    let bestKeepsake = getBondProgress(brain.profile).keepsakeTier;
    for (let i = 0; i < activeSlots.length; i++) {
      const sp = activeSlots[i].brain.profile;
      if (!sp.hatched) continue;
      const prog = getBondProgress(sp);
      if (prog.level > bestLevel) bestLevel = prog.level;
      if (prog.keepsakeTier > bestKeepsake) bestKeepsake = prog.keepsakeTier;
    }
    const outcome = eggNest.interactions.handleHotspotTap(kind, index, {
      hatched: brain.profile.hatched || isPlaydateActive(),
      bondLevel: bestLevel,
      keepsakeCount: bestKeepsake,
      stampsToday: brain.profile.bondV3?.stampsToday ?? [],
      dinoState: brain.state,
      dinoDistToNestM: Math.hypot(brain.x - nestPos.x, brain.z - nestPos.z),
      nowSec: performance.now() * 0.001,
    });
    if (!outcome) return false;

    audio.unlock();
    eggNest.getHotspotWorldPosition(kind, index, scratchPos);

    audio.withWorldSource(scratchPos.x, scratchPos.y, scratchPos.z, false, () => {
      switch (outcome.type) {
        case 'tuck_in_call':
          audio.playNestTuckInLullaby(false);
          particles.burstSparkles(scratchPos, [0xffe37d, 0xa8e6cf, 0xffffff], 14);
          callDinosToBedtime();
          showBondToast('🌙 Cozy bedtime! Calling your buddy to the nest...', 2400, {
            iconText: '🌙 🪺 zZz',
          });
          break;

        case 'tuck_in_soothe':
          audio.playNestTuckInLullaby(false);
          particles.burstHearts(scratchPos, 5);
          for (let i = 0; i < activeSlots.length; i++) {
            activeSlots[i].brain.sootheSleepingInNest();
          }
          showBondToast('💛 Sweet dreams! Tap the nest again to wake up.', 2200, {
            iconText: '💛 🌙 zZz',
          });
          break;

        case 'wake_up_call':
          audio.playNestTuckInLullaby(true);
          particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
          for (let i = 0; i < activeSlots.length; i++) {
            if (activeSlots[i].brain.state === 'SLEEPING') {
              activeSlots[i].brain.toggleNap(roomWorld.playArea);
            }
          }
          showBondToast('☀️ Good morning! Big cozy stretch!', 2200, {
            iconText: '☀️ 🦖 ✨',
          });
          break;

        case 'fern_fireflies':
          audio.playNestFernRustle();
          for (let i = 0; i < 6; i++) {
            scratchCarryPos.set(
              scratchPos.x + (Math.random() - 0.5) * 0.16,
              scratchPos.y + 0.06 + Math.random() * 0.12,
              scratchPos.z + (Math.random() - 0.5) * 0.16,
            );
            particles.spawnFireflyMote(scratchCarryPos);
          }
          particles.burstSparkles(scratchPos, [0x8ce06c, 0xffe875, 0xffffff], 12);
          scratchCarryPos.set(scratchPos.x, scratchPos.y + 0.18, scratchPos.z);
          gimmicks.activate('firefly', getGimmickCtx());
          toys.setFireflyActive(true);
          toys.setFireflyTarget(scratchCarryPos);
          break;

        case 'blossom_petals':
          audio.playNestBlossomPop();
          particles.burstSparkles(scratchPos, [0xff8a7a, 0xffe066, 0xffb3c6, 0xffffff], 18);
          if (outcome.triggerSniffSneeze) {
            brain.reactToNestInteraction('blossom_sneeze', roomWorld.playArea);
          }
          break;

        case 'mushroom_note':
          audio.playNestToadstoolNote(outcome.freqHz);
          particles.burstMusicalNotes(scratchPos, 4, true);
          particles.burstSparkles(
            scratchPos,
            outcome.index % 2 === 0 ? [0x5eead4, 0xd8fff9] : [0xc084fc, 0xf0e0ff],
            8,
          );
          if (outcome.melodyDance) {
            for (let i = 0; i < activeSlots.length; i++) {
              activeSlots[i].brain.reactToNestInteraction('melody', roomWorld.playArea);
            }
          }
          break;

        case 'pond_wish':
          audio.playNestPondSplash();
          particles.burstSparkles(scratchPos, [0x67e8f9, 0x5eead4, 0xffffff], 16);
          if (outcome.spawnWishingBubble) {
            spawnBubbleFountain(scratchPos.x, scratchPos.y + 0.08, scratchPos.z, 2, 0, 0.22, 0, false);
          }
          brain.reactToNestInteraction('pond_peek', roomWorld.playArea);
          break;

        case 'aurora_chime':
          audio.playNestAuroraChime();
          particles.burstSparkles(scratchPos, [0x67e8f9, 0xc084fc, 0xfde047, 0xf9a8d4], 22);
          particles.burstMusicalNotes(scratchPos, 5, true);
          break;

        case 'stamp_tap':
          audio.playNestKeepsakeChime();
          particles.burstSparkles(
            scratchPos,
            outcome.alreadyEarned ? [0xffe066, 0xffb703] : [0x62d9cb, 0xffffff],
            10,
          );
          if (!outcome.alreadyEarned) {
            brain.showStampHintBubble(outcome.pillar);
          }
          break;

        case 'keepsake_chime':
          audio.playNestKeepsakeChime();
          particles.burstGoldenHearts(scratchPos, 6);
          particles.burstSparkles(scratchPos, [0xffe066, 0x67e8f9, 0xf472b6], 14);
          showBondToast(
            `✨ Keepsake Treasure Nook — ${outcome.visibleCharms} sculpted charm${outcome.visibleCharms === 1 ? '' : 's'}!`,
            2400,
            {
              tone: 'celebration',
              iconText: `✨ 🪺 ${'💎'.repeat(Math.min(3, Math.max(1, outcome.visibleCharms)))}`,
            },
          );
          break;
      }
    });

    persistActiveRoster();
    updateHintForState();
    updateTabletHint();
    return true;
  };

  const hitsNestCushionByRay = (ray: THREE.Raycaster): boolean => {
    const hotspotMeshes = eggNest.getInteractiveHotspotMeshes();
    if (hotspotMeshes.length === 0) return false;
    const hits = ray.intersectObjects(hotspotMeshes, false);
    if (hits.length === 0) return false;
    const ud = hits[0].object.userData as { nestHotspot?: NestHotspotKind };
    return ud.nestHotspot === 'cushion';
  };

  const tryInteractNestCushionByRay = (ray: THREE.Raycaster): boolean => {
    if (!hitsNestCushionByRay(ray)) return false;
    return handleNestHotspotActivation('cushion', 0);
  };

  const tryInteractNestByRay = (ray: THREE.Raycaster): boolean => {
    const hotspotMeshes = eggNest.getInteractiveHotspotMeshes();
    if (hotspotMeshes.length === 0) return false;
    const hits = ray.intersectObjects(hotspotMeshes, false);
    if (hits.length === 0) return false;
    const ud = hits[0].object.userData as { nestHotspot?: NestHotspotKind; nestHotspotIndex?: number };
    if (!ud.nestHotspot) return false;
    return handleNestHotspotActivation(ud.nestHotspot, ud.nestHotspotIndex ?? 0);
  };

  let basketSurpriseToggle = 0;

  const tryInteractLivingRoomByRay = (ray: THREE.Raycaster): boolean => {
    if (!livingRoomActor.root.visible) return false;
    const hit = livingRoomActor.hitTestHotspot(ray);
    if (!hit) return false;
    const outcome = livingRoomController.handleHotspotTap(hit.kind, hit.variant, {
      nowSec: performance.now() * 0.001,
      winter: winterSeasonActive,
    });
    if (!outcome) return false;

    audio.unlock();
    const wp = hit.worldPoint;
    switch (outcome.type) {
      case 'lamp_toggled': {
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => audio.playLampSwitch(outcome.lampOn));
        particles.burstSparkles(
          hit.worldPoint,
          outcome.lampOn ? [0xffdf8a, 0xffb347, 0xffffff] : [0x8ea4d8, 0xdce6ff],
          14,
        );
        restoreDefaultLighting(false, false);
        if (outcome.suggestCozySleep) {
          showBondToast('🌙 Cozy night-light dimmed — sleepy dino time!', 2200, {
            tone: 'info',
            iconText: '🌙 💡 💤',
          });
          for (let i = 0; i < activeSlots.length; i++) {
            activeSlots[i].brain.triggerSurpriseEmote('playful_bow');
          }
        }
        return true;
      }
      case 'window_breeze': {
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => audio.playWindowBreeze(outcome.winter));
        particles.burstSparkles(
          hit.worldPoint,
          outcome.winter ? [0xe8f6ff, 0xa5d8ff, 0xffffff] : [0xfff4c2, 0x99e2b4, 0xffffff],
          16,
        );
        for (let i = 0; i < activeSlots.length; i++) {
          activeSlots[i].brain.triggerSurpriseEmote('wave_hello');
        }
        return true;
      }
      case 'plant_rustle': {
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => audio.playNestFernRustle());
        particles.burstSparkles(hit.worldPoint, [0x74c67a, 0xb7e48a, 0xffe066], 14);
        return true;
      }
      case 'cushion_squish': {
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => audio.playCushionSquish());
        particles.burstHearts(hit.worldPoint, 4);
        return true;
      }
      case 'portrait_sparkle': {
        audio.playUiPop(1.22);
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => audio.playDesireChime());
        particles.burstSparkles(hit.worldPoint, [0xffe066, 0x62d9cb, 0xff9a8b], 16);
        if (brain.isHatchedAndReady()) {
          brain.celebrateHop(false);
        }
        return true;
      }
      case 'basket_rustle': {
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => audio.playBasketRustle());
        particles.burstSparkles(hit.worldPoint, [0x62d9cb, 0xf59e0b, 0xff8577], 16);
        // Surprise Toy Pop! Alternates popping 3 playful Soap Bubbles or a bouncy Fetch Ball out onto the rug!
        if (brain.isHatchedAndReady()) {
          basketSurpriseToggle = (basketSurpriseToggle + 1) % 2;
          if (basketSurpriseToggle === 1) {
            gimmicks.activate('bubbles', getGimmickCtx());
            for (let b = 0; b < 3; b++) {
              bubbleSim.spawnBubble(
                1.68 - b * 0.06,
                0.34 + b * 0.05,
                0.42 - b * 0.06,
                -0.48 - b * 0.08,
                0.36 + b * 0.06,
                -0.22 + (b - 1) * 0.14,
                b === 1 ? 'giant' : 'medium',
                null,
              );
            }
            showBondToast('🧺 Surprise bubbles popped out of the toy basket!', 2200, {
              tone: 'info',
              iconText: '🧺 🫧 ✨',
            });
          } else {
            gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'active' });
            scratchPos.set(1.66, 0.36, 0.4);
            scratchVel.set(-1.35, 1.85, -0.58);
            toys.throwBall(scratchPos, scratchVel);
            audio.withWorldSource(1.66, 0.36, 0.4, false, () => audio.playThrowWhoosh());
            showBondToast('🧺 Surprise fetch ball bounced out of the basket!', 2200, {
              tone: 'info',
              iconText: '🧺 🎾 ✨',
            });
          }
        }
        return true;
      }
      case 'clock_cycle_time': {
        const meta = ROOM_TIME_OF_DAY_META[outcome.nextTimeOfDay];
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => {
          audio.playRoomClockChime(ROOM_TIME_OF_DAY_ORDER.indexOf(outcome.nextTimeOfDay));
          audio.playCuckooChirp();
        });
        particles.burstSparkles(hit.worldPoint, [0xffe066, 0xf6c453, 0xffffff], 16);
        restoreDefaultLighting(false, false);
        syncLivingRoomHudState();
        for (let i = 0; i < activeSlots.length; i++) {
          if (activeSlots[i].brain.isHatchedAndReady()) {
            activeSlots[i].brain.triggerSurpriseEmote('wave_hello');
          }
        }
        showBondToast(meta.toastText, 2400, { tone: 'info', iconText: meta.toastIconText });
        return true;
      }
      case 'record_player_cycled': {
        const meta = RECORD_TRACK_META[outcome.track];
        if (outcome.playing && bandJamMusicActive) {
          stopBandJamMusic(false);
        }
        audio.withWorldSource(-1.46, 0.62, -1.88, false, () => audio.playRecordNeedleDrop(outcome.playing));
        scratchPos.set(-1.46, 0.72, -1.88);
        if (outcome.playing) {
          particles.burstMusicalNotes(scratchPos, 6, true);
        } else {
          particles.burstSparkles(scratchPos, [0xffe066, 0xd8c3a5], 10);
        }
        for (let i = 0; i < activeSlots.length; i++) {
          const sBrain = activeSlots[i].brain;
          if (!sBrain.isHatchedAndReady()) continue;
          if (outcome.vibe === 'dance') {
            if (activeSlots[i].speciesId === 'brachio_baby') {
              sBrain.triggerStompDance();
            } else {
              sBrain.triggerSurpriseEmote(i % 2 === 0 ? 'silly_wiggle' : 'tail_chase');
            }
          } else if (outcome.vibe === 'lullaby') {
            sBrain.triggerSurpriseEmote('playful_bow');
          }
        }
        showBondToast(meta.toastText, 2400, { tone: 'info', iconText: meta.toastIconText });
        return true;
      }
      case 'star_globe_toggled': {
        audio.withWorldSource(1.6, 1.1, -1.94, false, () =>
          audio.playStarProjectorToggle(outcome.projectorOn),
        );
        scratchPos.set(1.6, 1.15, -1.94);
        particles.burstSparkles(
          scratchPos,
          outcome.projectorOn ? [0xffe57f, 0x8be9fd, 0xc3a6ff, 0xffffff] : [0x7b8ec4, 0xdbe6ff],
          outcome.projectorOn ? 22 : 12,
        );
        if (outcome.projectorOn) {
          for (let i = 0; i < activeSlots.length; i++) {
            const sBrain = activeSlots[i].brain;
            if (!sBrain.isHatchedAndReady()) continue;
            if (activeSlots[i].speciesId === 'brachio_baby') {
              sBrain.triggerStompDance();
            } else if (activeSlots[i].speciesId === 'ptero_mini') {
              sBrain.triggerSurpriseEmote('wave_hello');
            } else {
              sBrain.celebrateHop(false);
            }
          }
          showBondToast('✨ Starlight Globe on — drifting dino constellations!', 2400, {
            tone: 'info',
            iconText: '✨ 🌌 ⭐',
          });
        } else {
          showBondToast('🌙 Starlight Globe paused', 1900, {
            tone: 'info',
            iconText: '🌙 ✨',
          });
        }
        return true;
      }
      case 'window_bench_hop': {
        audio.withWorldSource(-1.94, 0.44, -0.35, false, () => audio.playCushionSquish());
        scratchPos.set(-1.94, 0.48, -0.35);
        particles.burstSparkles(scratchPos, [0xfff2b2, 0xffe066, 0x99e2b4], 16);
        if (brain.isHatchedAndReady()) {
          brain.hopToSurface(roomWorld.playArea, 'mock_window_bench', { x: -1.94, z: -0.26 });
          showBondToast('☀️ Hopping up to sunbathe on the window bench!', 2300, {
            tone: 'info',
            iconText: '☀️ 🛋️ ✨',
          });
        }
        return true;
      }
      case 'corkboard_chime': {
        const earned = brain.profile.bondV3?.stampsToday?.length ?? 0;
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => audio.playCorkboardChime(earned));
        particles.burstSparkles(hit.worldPoint, [0xffd24c, 0x62d9cb, 0xff9a8b, 0xffffff], 18);
        if (brain.isHatchedAndReady()) {
          brain.celebrateHop(false);
        }
        showBondToast(
          earned > 0
            ? `⭐ Dino Art Board — ${earned}/5 Golden Stamps shining today!`
            : '⭐ Dino Art Board — earn Golden Stamps to light up the stars!',
          2400,
          { tone: 'info', iconText: '⭐ 🖼️ ✨' },
        );
        return true;
      }
      case 'floor_pouf_squish': {
        audio.withWorldSource(wp.x, wp.y, wp.z, false, () => audio.playCushionSquish());
        particles.burstHearts(hit.worldPoint, 5);
        if (brain.isHatchedAndReady()) {
          brain.triggerSurpriseEmote('silly_wiggle');
        }
        return true;
      }
    }
    return false;
  };

  renderer.domElement.addEventListener('pointerup', (e) => {
    if (menuShowcaseActive && !isArActive) {
      if (pointerIsDown) {
        pointerIsDown = false;
        const dragDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
        if (dragDist <= 8) {
          setRayFromPointer(e.clientX, e.clientY);
          const hitDino =
            raycaster.intersectObject(dinoActor.hitTarget, false).length > 0 ||
            dinoActor.raycastPetZone(raycaster.ray) !== null;
          if (hitDino) {
            triggerMenuShowcaseGreet(true);
          }
        }
      }
      return;
    }
    if (!desktopInteractive || isArActive) return;
    const wasPetting = desktopPettingActive;
    const wasBubbleDrag = desktopBubbleDragging;
    const wasTugDrag = desktopTugDragging;
    const petHoldMs = wasPetting ? performance.now() - desktopPetDownMs : 0;
    pointerIsDown = false;
    desktopPettingActive = false;
    desktopPetPendingStrokePx = 0;
    desktopPetLastSlot = null;
    desktopBubbleDragging = false;
    desktopTugDragging = false;
    controls.enabled = !desktopPhotoBackdropActive;

    if (wasTugDrag) {
      handleTugPlayerRelease();
      return;
    }
    if (wasBubbleDrag) return;
    const dragDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
    if (dragDist > 8) return; // Was either an orbit drag or a petting stroke
    if (wasPetting && (dragDist > 4 || petHoldMs >= 320)) return;

    audio.unlock();
    setRayFromPointer(e.clientX, e.clientY);

    // 1. Egg hatching always takes priority when unhatched
    if (brain.state === 'EGG_IDLE') {
      const eggHits = raycaster.intersectObject(eggNest.eggTapTarget, false);
      if (eggHits.length > 0) {
        brain.tapEgg();
        persistActiveRoster();
        updateHintForState();
      }
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    const tool = overlay.getActiveTool();
    if (tool !== 'hand' && tryInteractNestCushionByRay(raycaster)) {
      return;
    }
    const surfaceHits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
    const floorHits = raycaster.intersectObject(roomWorld.floorHitPlane, false);

    if (tool === 'fish') {
      // Toss a shimmering fish in a high floaty arc into the center of the room for a mid-air swoop-catch!
      scratchPos.copy(camera.position);
      scratchPos.y -= 0.16;
      if (surfaceHits.length > 0) {
        scratchCarryPos.copy(surfaceHits[0].point);
        scratchCarryPos.y = Math.max(nestPos.y + 0.95, scratchCarryPos.y + 0.85);
      } else {
        scratchCarryPos.set(0, nestPos.y + 1.15, -0.2);
      }
      gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: 1 });
      toys.launchFishArc(scratchPos, scratchCarryPos);
      particles.burstSparkles(scratchPos, [0xa6f0ff, 0xe8fbff, 0x62d9cb], 8);
      audio.playThrowWhoosh();
      updateHintForState();
      return;
    }

    if (tool === 'amber') {
      // Toss a glinting Prehistoric Amber Gem across the room for Pterodactyl talon-fetch & gift delivery!
      gimmicks.activate('amber_treasure', getGimmickCtx(), { phase: 'active' });
      if (surfaceHits.length > 0) {
        const pt = surfaceHits[0].point;
        toys.spawnTreasureInRoom(pt.x, nestPos.y, pt.z);
        particles.burstSparkles(pt, [0xffd466, 0xf5a623, 0xffffff], 14);
      } else {
        toys.spawnTreasureInRoom(0.65, nestPos.y, -0.65);
      }
      audio.playTreasureGlint();
      updateHintForState();
      return;
    }

    if (tool === 'melon') {
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        gimmicks.activate('melon_bowling', getGimmickCtx(), { phase: 'active' });
        scratchPos.set(pt.x, nestPos.y + 0.08, pt.z);
        scratchDir.set(pt.x - brain.x, 0, pt.z - brain.z);
        if (scratchDir.lengthSq() < 0.04) scratchDir.set(Math.sin(brain.yaw), 0, Math.cos(brain.yaw));
        scratchDir.normalize();
        toys.spawnMelonBowlingLane(
          scratchCarryPos.set(pt.x - scratchDir.x * 0.52, nestPos.y, pt.z - scratchDir.z * 0.52),
          scratchDir,
          roomWorld.playArea,
        );
        if (isPlaydateActive()) {
          playdateDirector.notifyMelonBowlingStart(activeMembers, 'trike_baby', pt.x, pt.z);
        }
        particles.burstSparkles(pt, [0x8ce076, 0xf0c975, 0xffffff], 14);
        audio.playThrowWhoosh();
        updateHintForState();
      }
      return;
    }

    if (tool === 'flower_ring') {
      const targetPt =
        floorHits.length > 0 ? floorHits[0].point : scratchCarryPos.set(brain.x, nestPos.y, brain.z);
      const brachioSlot = getActiveSlotBySpecies('brachio_baby');
      const bBrain = brachioSlot?.brain ?? brain;
      camera.getWorldPosition(scratchCamPos);
      camera.getWorldDirection(scratchCamFwd);
      scratchPos.copy(scratchCamPos).addScaledVector(scratchCamFwd, 0.35);
      scratchPos.y = Math.max(nestPos.y + 0.55, scratchPos.y - 0.12);
      const aimX = bBrain.isBrachiosaurus() ? bBrain.x * 0.7 + targetPt.x * 0.3 : targetPt.x;
      const aimZ = bBrain.isBrachiosaurus() ? bBrain.z * 0.7 + targetPt.z * 0.3 : targetPt.z;
      gimmicks.activate('flower_ring', getGimmickCtx(), { phase: 'active', uses: 1 });
      toys.tossFlowerRingToward(scratchPos, aimX, nestPos.y + 0.42, aimZ);
      particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 12);
      audio.playThrowWhoosh();
      updateHintForState();
      return;
    }

    if (
      tool === 'berry' ||
      tool === 'biscuit' ||
      tool === 'pepper' ||
      tool === 'fern' ||
      tool === 'leaf_branch'
    ) {
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.spawnTreatOnFloor(tool, pt.x, roomWorld.playArea.floorY, pt.z);
        particles.burstSparkles(
          pt,
          tool === 'pepper'
            ? [0xff5722, 0xffd166]
            : tool === 'fern' || tool === 'leaf_branch'
              ? [0x45b85a, 0x8ce06c, 0xffe37d]
              : [0xffe37d, 0x62d9cb],
          8,
        );
        audio.playUiPop(1.06);
        updateHintForState();
      }
      return;
    }

    if (tool === 'ball') {
      if (surfaceHits.length > 0) {
        launchDesktopBallToward(surfaceHits[0].point);
        updateHintForState();
      }
      return;
    }

    if (tool === 'snowball' && winterSeasonActive) {
      // Aim directly at a dino for a playful direct snow-boop, or at the floor to roll & build a Snowman!
      const dinoTargets = activeSlots.map((s) => s.actor.hitTarget);
      const dinoHits = raycaster.intersectObjects(dinoTargets, false);
      scratchPos.copy(camera.position);
      scratchPos.y -= 0.14;
      if (dinoHits.length > 0) {
        gimmicks.activate('snowball', getGimmickCtx(), { phase: 'active', uses: 4 });
        const hitPt = dinoHits[0].point;
        scratchVel.subVectors(hitPt, scratchPos);
        const dist = Math.max(0.45, scratchVel.length());
        const ft = Math.min(0.58, Math.max(0.24, dist / 3.4));
        scratchVel.x /= ft;
        scratchVel.z /= ft;
        scratchVel.y = (hitPt.y - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
        snowballSim.throwSnowball(
          scratchPos.x,
          scratchPos.y,
          scratchPos.z,
          scratchVel.x,
          scratchVel.y,
          scratchVel.z,
        );
        audio.playSnowFling();
        updateHintForState();
        return;
      }
      if (surfaceHits.length > 0) {
        gimmicks.activate('snowball', getGimmickCtx(), { phase: 'active', uses: 4 });
        const pt = surfaceHits[0].point;
        scratchVel.subVectors(pt, scratchPos);
        const dist = Math.max(0.45, Math.hypot(scratchVel.x, scratchVel.z));
        const ft = Math.min(0.82, Math.max(0.36, dist / 2.6));
        scratchVel.x /= ft;
        scratchVel.z /= ft;
        scratchVel.y = (pt.y + 0.06 - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
        snowballSim.throwSnowball(
          scratchPos.x,
          scratchPos.y,
          scratchPos.z,
          scratchVel.x,
          scratchVel.y,
          scratchVel.z,
        );
        audio.playSnowFling();
        updateHintForState();
      }
      return;
    }

    if (tool === 'firefly') {
      if (surfaceHits.length > 0) {
        const pt = surfaceHits[0].point;
        scratchPos.set(pt.x, pt.y + 0.15, pt.z);
        toys.setFireflyTarget(scratchPos);
        audio.playFireflyChime();
      }
      return;
    }

    // Default 'hand' tool: tap Floor Mini-Xylophone keys, collect Welcome Gift, pop bubble, grab ball, tap dino, tap Cozy Nest, or beckon!
    const clickedXyloBar = toys.hitTestXylophoneRay(raycaster);
    if (clickedXyloBar !== null) {
      gimmicks.touchActivity('xylophone');
      toys.strikeXylophoneBar(clickedXyloBar);
      const xyloStim = toys.getXylophoneStimulus();
      if (xyloStim && brain.state !== 'XYLOPHONE_PLAY' && brain.state !== 'XYLOPHONE_APPROACH') {
        brain.inviteToXylophone(xyloStim, roomWorld.playArea);
      }
      return;
    }

    if (toys.tryCollectWelcomeGiftRay(raycaster, scratchPos)) {
      gimmicks.recordUse('welcome_gift', getGimmickCtx());
      particles.burstGoldenHearts(scratchPos, 10);
      particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 16);
      audio.playWelcomeGiftDrop();
      showBondToast('🎁 Collected your dino’s welcome gift! 💛', 2400, {
        tone: 'celebration',
        iconText: '🎁 💛 ✨',
      });
      return;
    }

    const clickedBubbleId = bubbleRenderer.raycastBubbleId(
      raycaster.ray.origin,
      raycaster.ray.direction,
      bubbleSim,
    );
    if (clickedBubbleId !== null) {
      const popped = bubbleSim.popById(clickedBubbleId, true, null);
      if (popped) popBubbleWithJuice(popped, 1);
      return;
    }

    if (toys.hitTestTambourine(raycaster.ray)) {
      hitBandJamBeat(null);
      return;
    }
    const hitDesktopBandInst = toys.hitTestBandInstrument(raycaster.ray);
    if (hitDesktopBandInst !== null) {
      hitBandJamBeat(hitDesktopBandInst);
      return;
    }

    if (toys.hitTestBallRay(raycaster.ray, 0.14)) {
      toys.getBallPosition(scratchPos);
      gimmicks.dismiss('fetch_ball', 'manual_toggle', getGimmickCtx());
      particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
      audio.playChirp(0.85);
      overlay.setActiveTool('ball');
      selectDesktopTool('ball');
      overlay.setHint('Picked up the Fetch Ball! Click anywhere in the room to throw it again!');
      return;
    }

    if (toys.hitTestFloorTugRope(raycaster.ray, 0.22) && getActiveSlotBySpecies('rex_baby')) {
      if (roster.activeSpeciesId !== 'rex_baby') {
        focusLeadSpecies('rex_baby', true);
      }
      overlay.setActiveTool('tug_rope');
      selectDesktopTool('tug_rope');
      audio.playUiPop(1.08);
      overlay.setHint('Picked up the Tug Rope! Click & drag to play Tug-of-War with Baby T-Rex!');
      return;
    }

    const hitTapPet = findActiveCompanionByPetRay(raycaster.ray);
    const hitSlot = hitTapPet?.slot ?? findActiveCompanionByHitRay();
    if (hitSlot) {
      // Playdate 2.0: Tapping a dino during Band Jam spotlights a Solo Riff!
      if (isPlaydateActive() && hitSlot.brain.state === 'BUDDY_BAND_JAM') {
        hitBandJamBeat(hitSlot.speciesId);
        return;
      }
      // Playdate 2.0: Tapping a sparring dino turns Rex <-> Trike Play-Spar into a 3-way Victory High-Five!
      if (isPlaydateActive() && hitSlot.brain.state === 'BUDDY_SPAR') {
        if (playdateDirector.trySparPlayerJumpIn(activeMembers, playerHeadWorld.x, playerHeadWorld.z)) {
          persistActiveRoster();
          return;
        }
      }
      // Playdate 2.0: Tapping a waiting buddy during Playdate Fetch calls the next Pass-Around straight to them!
      if (
        isPlaydateActive() &&
        (Boolean(toys.getBallStimulus()?.active) || activeSlots.some((s) => s.brain.carryingBall)) &&
        !hitSlot.brain.carryingBall &&
        !hitSlot.brain.isFlyingSpecies()
      ) {
        playdateDirector.callPassToBuddy(hitSlot.speciesId);
        hitSlot.actor.pulseLeadFocusHalo(getSpeciesConfig(hitSlot.speciesId).accentHex);
        hitSlot.actor.getHeadWorldPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
        const hCfg = getSpeciesConfig(hitSlot.speciesId);
        audio.withSpeciesVoice(hCfg.voicePitchMultiplier, hitSlot.speciesId === 'ptero_mini', () =>
          audio.playChirp(0.95),
        );
        showBondToast(`🎾 Passing next to ${getPetDisplayName(hitSlot.brain.profile, true)}!`, 1800, {
          tone: 'action',
          iconText: `🎾 ${speciesEmoji(hitSlot.speciesId)} ✨`,
        });
        return;
      }
      // When a dino is napping inside the Cozy Floor Nest, tapping it delegates to the Bedtime Tuck-In soothe/wake ritual!
      if (
        hitSlot.brain.state === 'SLEEPING' &&
        Math.hypot(hitSlot.brain.x - nestPos.x, hitSlot.brain.z - nestPos.z) < 0.42
      ) {
        if (handleNestHotspotActivation('cushion', 0)) return;
      }
      if (hitSlot.speciesId !== roster.activeSpeciesId) {
        focusLeadSpecies(hitSlot.speciesId, true);
      }
      if (hitSlot.brain.tryCompleteHighFive()) {
        persistActiveRoster();
        updateHintForState();
        return;
      }
      const earnedCarePat = hitSlot.brain.registerQuickPat(hitTapPet?.zone ?? 'head');
      hitSlot.brain.celebrateHop(!earnedCarePat);
      persistActiveRoster();
      updateHintForState();
      return;
    }

    if (tryInteractNestByRay(raycaster)) {
      return;
    }

    if (tryInteractLivingRoomByRay(raycaster)) {
      return;
    }

    if (surfaceHits.length > 0) {
      const pt = surfaceHits[0].point;
      brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
      if (isPlaydateActive()) {
        playdateDirector.notifyLeaderMove(
          activeMembers,
          roster.activeSpeciesId,
          pt.x,
          pt.z,
          roomWorld.playArea,
        );
      }
      particles.burstSparkles(pt, [0x62d9cb, 0xf4eead], 8);
      audio.playUiPop(1.12);
      updateHintForState();
      return;
    }

    // For flying species, clicking directly on high wall shelves, sofa backs, or vertical walls/windows commands roost or wall-cling!
    if (brain.isFlyingSpecies()) {
      const aerialHits = raycaster.intersectObjects(roomWorld.getAerialRaycastTargets(), false);
      if (aerialHits.length > 0) {
        const pt = aerialHits[0].point;
        brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
        particles.burstSparkles(pt, [0xfbbf24, 0xe879f9, 0xffffff], 10);
        updateHintForState();
      }
    }
  });

  // ---- Handheld Tablet AR Touch Gesture Engine (Petting, Flick Throws, Firefly Drag, Floor Taps) ----
  interface ActiveTouchInfo {
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    startTime: number;
  }
  const clearDesktopPointerState = (): void => {
    if (!pointerIsDown && !desktopPettingActive && !desktopBubbleDragging && !desktopTugDragging) return;
    const wasTug = desktopTugDragging;
    pointerIsDown = false;
    desktopPettingActive = false;
    desktopPetPendingStrokePx = 0;
    desktopPetLastSlot = null;
    desktopBubbleDragging = false;
    desktopTugDragging = false;
    controls.enabled = !desktopPhotoBackdropActive;
    if (wasTug) handleTugPlayerRelease();
  };
  renderer.domElement.addEventListener('pointercancel', clearDesktopPointerState);
  window.addEventListener('pointerup', clearDesktopPointerState);
  window.addEventListener('blur', clearDesktopPointerState);

  const tabletTouches = new Map<number, ActiveTouchInfo>();
  let tabletPettingActive = false;
  let tabletPetClientX = 0;
  let tabletPetClientY = 0;
  let tabletPetPendingStrokePx = 0;
  let tabletPetLastSlot: CompanionSlot | null = null;
  let tabletPetLastZone: NonNullable<ReturnType<DinoActor['raycastPetZone']>> = 'head';
  let tabletPetLastHitMs = 0;
  let twoFingerThermalFired = false;
  let tabletTouchOrbiting = false;
  let lastPinchDist = 0;
  let lastPinchMidX = 0;
  let lastPinchMidY = 0;
  const touchOrbitSpherical = new THREE.Spherical();
  const touchOrbitOffset = new THREE.Vector3();
  const cameraArCenterNdc = new THREE.Vector2(0, 0);

  const orbitTouchLivingRoomCamera = (dxPx: number, dyPx: number, pinchScale = 1.0): void => {
    const minDim = Math.min(window.innerWidth || 400, window.innerHeight || 400);
    touchOrbitOffset.subVectors(camera.position, controls.target);
    touchOrbitSpherical.setFromVector3(touchOrbitOffset);
    const next = applyTouchOrbitDelta(
      {
        theta: touchOrbitSpherical.theta,
        phi: touchOrbitSpherical.phi,
        radius: touchOrbitSpherical.radius,
      },
      dxPx,
      dyPx,
      pinchScale,
      minDim,
    );
    touchOrbitSpherical.set(next.radius, next.phi, next.theta);
    touchOrbitOffset.setFromSpherical(touchOrbitSpherical);
    camera.position.copy(controls.target).add(touchOrbitOffset);
    camera.lookAt(controls.target);
    controls.update();
  };

  const setRayFromTabletScreen = (clientX: number, clientY: number): void => {
    const rect = tabletHud.overlayRoot.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : window.innerWidth;
    const h = rect.height > 0 ? rect.height : window.innerHeight;
    pointerNdc.x = ((clientX - rect.left) / w) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / h) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, getActiveTabletCamera());
  };

  const resolveTabletFloorPoint = (
    hits: THREE.Intersection[],
    outPt: THREE.Vector3,
    maxDist = 4.5,
  ): THREE.Vector3 => {
    getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    if (hits.length > 0) {
      const hitPt = hits[0].point;
      const dx = hitPt.x - scratchCamPos.x;
      const dz = hitPt.z - scratchCamPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist && dist > 1e-3) {
        const s = maxDist / dist;
        outPt.set(scratchCamPos.x + dx * s, nestPos.y, scratchCamPos.z + dz * s);
      } else {
        outPt.copy(hitPt);
      }
      return outPt;
    }

    // Ray aimed near or above the horizon: project cleanly ~1.55m forward along the tapped ray onto floorY!
    const hLen = Math.hypot(raycaster.ray.direction.x, raycaster.ray.direction.z);
    if (hLen > 0.05) {
      outPt.set(
        scratchCamPos.x + (raycaster.ray.direction.x / hLen) * 1.55,
        nestPos.y,
        scratchCamPos.z + (raycaster.ray.direction.z / hLen) * 1.55,
      );
    } else {
      const spot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, nestPos.y, 1.45);
      outPt.set(spot.x, nestPos.y, spot.z);
    }
    return outPt;
  };

  const launchTabletBallToward = (targetPt: THREE.Vector3): void => {
    roomWorld.ensureArPlaypenIncludes(targetPt.x, targetPt.z, brain.x, brain.z);
    getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    scratchPos.copy(scratchCamPos).addScaledVector(scratchCamFwd, 0.26).addScaledVector(scratchCamUp, -0.12);
    scratchVel.subVectors(targetPt, scratchPos);
    const dist = Math.max(0.4, Math.hypot(scratchVel.x, scratchVel.z));
    const flightTime = Math.min(0.85, Math.max(0.35, dist / 2.6));
    scratchVel.x /= flightTime;
    scratchVel.z /= flightTime;
    scratchVel.y = (targetPt.y + 0.08 - scratchPos.y + 0.5 * 7.8 * flightTime * flightTime) / flightTime;
    gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'active' });
    toys.throwBall(scratchPos, scratchVel);
    audio.playThrowWhoosh();
  };

  tabletHud.touchStage.addEventListener('pointerdown', (e) => {
    if (!tabletOverlayActive) return;
    audio.unlock();
    tabletHud.setDrawerOpen(false);

    tabletTouches.set(e.pointerId, {
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      startTime: performance.now(),
    });
    if (tabletTouches.size === 1) {
      twoFingerThermalFired = false;
      tabletTouchOrbiting = false;
      lastPinchDist = 0;
    } else if (tabletTouches.size === 2) {
      const pts = Array.from(tabletTouches.values());
      lastPinchDist = Math.hypot(pts[1].lastX - pts[0].lastX, pts[1].lastY - pts[0].lastY);
      lastPinchMidX = (pts[0].lastX + pts[1].lastX) * 0.5;
      lastPinchMidY = (pts[0].lastY + pts[1].lastY) * 0.5;
      tabletPettingActive = false;
    }

    if (tabletScanningRoom || tabletPlacingNest || !brain.isHatchedAndReady()) return;

    const tool = tabletHud.getActiveTool();
    if (tool === 'tug_rope' && tabletTouches.size === 1) {
      setRayFromTabletScreen(e.clientX, e.clientY);
      if (hitsNestCushionByRay(raycaster)) {
        return;
      }
      tabletTugDragging = true;
      computeTugAnchorFromRay(raycaster, nestPos.y, scratchPos);
      if (toys.getTugRopeMode() === 'tug_player') {
        toys.updateTugPlayerAnchor(scratchPos, nestPos.y);
      } else {
        gimmicks.activate('tug_rope', getGimmickCtx(), { phase: 'held' });
        if (toys.getTugRopeMode() === 'tug_buddy') {
          for (let i = 0; i < activeSlots.length; i++) {
            if (activeSlots[i].speciesId !== 'rex_baby') {
              activeSlots[i].brain.clearGimmick('tug_rope');
            }
          }
          const rexSlot = getActiveSlotBySpecies('rex_baby');
          if (rexSlot) {
            rexSlot.actor.getMouthWorldPosition(scratchTugMouth);
            toys.startTugInvite(scratchPos, nestPos.y);
            toys.startTugPlayerPull(scratchTugMouth);
            gimmicks.activate('tug_rope', getGimmickCtx(), { phase: 'active' });
          } else {
            toys.startTugInvite(scratchPos, nestPos.y);
          }
        } else {
          toys.startTugInvite(scratchPos, nestPos.y);
        }
        particles.burstSparkles(scratchPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
        audio.playUiPop(1.06);
      }
      return;
    }
    if (tool === 'bubbles' && tabletTouches.size === 1) {
      setRayFromTabletScreen(e.clientX, e.clientY);
      if (hitsNestCushionByRay(raycaster)) {
        return;
      }
      const hitBubbleId = bubbleRenderer.raycastBubbleId(
        raycaster.ray.origin,
        raycaster.ray.direction,
        bubbleSim,
        0.06,
      );
      if (hitBubbleId !== null) {
        const popped = bubbleSim.popById(hitBubbleId, true, null);
        if (popped) popBubbleWithJuice(popped, 1);
      } else {
        const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
        const pt =
          hits.length > 0
            ? hits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.25);
        spawnBubbleFountain(pt.x, Math.max(nestPos.y + 0.28, pt.y + 0.22), pt.z, 5);
        lastTabletBubblePaintMs = performance.now();
      }
      return;
    }
    if (tool === 'hand' && tabletTouches.size === 1) {
      setRayFromTabletScreen(e.clientX, e.clientY);
      const hitPet = findActiveCompanionByPetRay(raycaster.ray);
      if (hitPet && hitPet.zone) {
        if (hitPet.slot.speciesId !== roster.activeSpeciesId) {
          focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        tabletPettingActive = true;
        tabletPetClientX = e.clientX;
        tabletPetClientY = e.clientY;
        tabletPetPendingStrokePx = 0;
        tabletPetLastSlot = hitPet.slot;
        tabletPetLastZone = hitPet.zone;
        tabletPetLastHitMs = performance.now();
        hitPet.slot.brain.applyPetting(hitPet.zone, 0.05);
        updateTabletHint();
      }
    } else if (tool === 'firefly' && tabletTouches.size === 1) {
      setRayFromTabletScreen(e.clientX, e.clientY);
      if (hitsNestCushionByRay(raycaster)) {
        return;
      }
      if (!toys.isFireflyActive()) {
        gimmicks.activate('firefly', getGimmickCtx());
        const startPos = new THREE.Vector3(brain.x + 0.3, nestPos.y + 0.18, brain.z + 0.3);
        toys.setFireflyActive(true, startPos);
        audio.playFireflyChime();
      }
      const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
      const pt = resolveTabletFloorPoint(hits, scratchCarryPos, 4.2);
      roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      scratchPos.set(pt.x, pt.y + 0.16, pt.z);
      toys.setFireflyTarget(scratchPos);
    }
  });

  tabletHud.touchStage.addEventListener('pointermove', (e) => {
    if (!tabletOverlayActive) return;
    const rec = tabletTouches.get(e.pointerId);
    if (!rec) return;
    const prevX = rec.lastX;
    const prevY = rec.lastY;
    rec.lastX = e.clientX;
    rec.lastY = e.clientY;

    // Bonus 2-finger upward swipe conjures a Pterodactyl Thermal Updraft!
    if (
      tabletTouches.size >= 2 &&
      !twoFingerThermalFired &&
      !tabletScanningRoom &&
      !tabletPlacingNest &&
      Boolean(getActiveSlotBySpecies('ptero_mini')?.brain.isHatchedAndReady())
    ) {
      let allUp = true;
      for (const t of tabletTouches.values()) {
        if (t.lastY - t.startY > -55 || Math.abs(t.lastX - t.startX) > 48) {
          allUp = false;
          break;
        }
      }
      if (allUp) {
        twoFingerThermalFired = true;
        spawnTabletThermal();
        return;
      }
    }

    // 2-finger pinch-zoom + orbit in Touch 3D Living Room (iPhone/iPad)
    if (tabletTouches.size === 2 && isTouchLivingRoom) {
      const pts = Array.from(tabletTouches.values());
      const curDist = Math.hypot(pts[1].lastX - pts[0].lastX, pts[1].lastY - pts[0].lastY);
      const midX = (pts[0].lastX + pts[1].lastX) * 0.5;
      const midY = (pts[0].lastY + pts[1].lastY) * 0.5;
      const pinchScale = lastPinchDist > 12 ? curDist / lastPinchDist : 1.0;
      const midDx = midX - lastPinchMidX;
      const midDy = midY - lastPinchMidY;
      if (Math.abs(curDist - lastPinchDist) > 1.5 || Math.hypot(midDx, midDy) > 1.5) {
        tabletTouchOrbiting = true;
        orbitTouchLivingRoomCamera(midDx * 0.75, midDy * 0.75, pinchScale);
      }
      lastPinchDist = curDist;
      lastPinchMidX = midX;
      lastPinchMidY = midY;
      return;
    }

    const tool = tabletHud.getActiveTool();

    // 1-finger background drag orbits the 3D Living Room (or pans fallback Camera AR when gyro is unavailable)
    if (tabletTouches.size === 1 && !tabletPettingActive && !tabletPlacingNest && tool === 'hand') {
      const totalDrag = Math.hypot(rec.lastX - rec.startX, rec.lastY - rec.startY);
      if (isTouchLivingRoom && (tabletTouchOrbiting || totalDrag > 10)) {
        tabletTouchOrbiting = true;
        orbitTouchLivingRoomCamera(rec.lastX - prevX, rec.lastY - prevY, 1.0);
        return;
      }
      if (isCameraArActive && !cameraAr.isGyroActive() && (tabletTouchOrbiting || totalDrag > 10)) {
        tabletTouchOrbiting = true;
        const minDim = Math.min(window.innerWidth || 400, window.innerHeight || 400);
        cameraAr.applyTouchLook(rec.lastX - prevX, rec.lastY - prevY, minDim);
        return;
      }
    }

    if (tabletScanningRoom || tabletPlacingNest || !brain.isHatchedAndReady()) return;

    if (tool === 'tug_rope' && tabletTugDragging && tabletTouches.size === 1) {
      setRayFromTabletScreen(e.clientX, e.clientY);
      computeTugAnchorFromRay(raycaster, nestPos.y, scratchPos);
      toys.updateTugPlayerAnchor(scratchPos, nestPos.y);
      return;
    }

    if (tool === 'bubbles' && tabletTouches.size === 1) {
      const nowMs = performance.now();
      if (nowMs - lastTabletBubblePaintMs >= 150) {
        lastTabletBubblePaintMs = nowMs;
        setRayFromTabletScreen(e.clientX, e.clientY);
        const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
        const pt =
          hits.length > 0
            ? hits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.25);
        spawnBubbleFountain(pt.x, Math.max(nestPos.y + 0.28, pt.y + 0.24), pt.z, 2, 0, 0.16, 0, false);
        if (nowMs - lastBubbleWandAudioMs >= 220) {
          lastBubbleWandAudioMs = nowMs;
          audio.playBubbleWandShimmer();
        }
      }
      return;
    }

    if (tool === 'firefly' && toys.isFireflyActive()) {
      setRayFromTabletScreen(e.clientX, e.clientY);
      const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
      const pt = resolveTabletFloorPoint(hits, scratchCarryPos, 4.2);
      roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      scratchPos.set(pt.x, pt.y + 0.16, pt.z);
      toys.setFireflyTarget(scratchPos);
      return;
    }

    if (tabletPettingActive && tool === 'hand') {
      tabletPetPendingStrokePx += Math.hypot(e.clientX - tabletPetClientX, e.clientY - tabletPetClientY);
      tabletPetClientX = e.clientX;
      tabletPetClientY = e.clientY;
    }
  });

  const handleTabletPointerEnd = (e: PointerEvent, cancelled: boolean): void => {
    const rec = tabletTouches.get(e.pointerId);
    tabletTouches.delete(e.pointerId);
    const wasPetting = tabletPettingActive;
    const wasOrbiting = tabletTouchOrbiting;
    const wasTugDragging = tabletTugDragging;
    if (tabletTouches.size === 0) {
      tabletPettingActive = false;
      tabletPetPendingStrokePx = 0;
      tabletPetLastSlot = null;
      tabletTouchOrbiting = false;
      tabletTugDragging = false;
      lastPinchDist = 0;
    }
    if (wasTugDragging && tabletTouches.size === 0) {
      handleTugPlayerRelease();
      return;
    }
    if (!tabletOverlayActive || cancelled || !rec || wasOrbiting) return;

    const dx = e.clientX - rec.startX;
    const dy = e.clientY - rec.startY;
    const dist = Math.hypot(dx, dy);
    const durationMs = Math.max(16, performance.now() - rec.startTime);
    const viewportHeight = tabletHud.overlayRoot.clientHeight || window.innerHeight;
    const flickInput = { dxPx: dx, dyPx: dy, durationMs, viewportHeight };

    // 0. Guided Room Scan Mode: ignore world taps while panning around furniture
    if (tabletScanningRoom) {
      return;
    }

    // 0b. Nest Placement Mode: tapping anywhere places the nest right on the floor reticle (or tapped floor spot in Photo Playroom)!
    if (tabletPlacingNest) {
      if (dist <= 28) {
        if (isPhotoPlayroomActive) {
          setRayFromTabletScreen(e.clientX, e.clientY);
          const hits = raycaster.intersectObject(roomWorld.floorHitPlane, false);
          if (hits.length > 0) {
            const pt = hits[0].point;
            const a = roomWorld.playArea;
            const nx = Math.max(
              a.centerX - a.halfWidth + a.margin,
              Math.min(a.centerX + a.halfWidth - a.margin, pt.x),
            );
            const nz = Math.max(
              a.centerZ - a.halfDepth + a.margin,
              Math.min(a.centerZ + a.halfDepth - a.margin, pt.z),
            );
            nestPos.x = nx;
            nestPos.y = a.floorY;
            nestPos.z = nz;
            roomWorld.setNestAnchorXZ(nx, nz);
            eggNest.setPosition(nx, a.floorY, nz);
            for (let i = 0; i < activeSlots.length; i++) {
              activeSlots[i].brain.setNestPosition(nx, a.floorY, nz);
            }
            const curCal = photoPlayroom.getCalibration();
            const curImg = photoPlayroom.getImageDataUrl();
            if (curCal && curImg) {
              const uv = worldToPhotoUv(curCal, nx, a.floorY, nz);
              if (uv.inFront) {
                const updatedCal: PhotoRoomCalibration = { ...curCal, nestU: uv.u, nestV: uv.v };
                photoPlayroom.updateCalibration(updatedCal);
                const persisted = upsertPhotoRoom(storage, curImg, updatedCal, {
                  roomId: savedPhotoRoom?.id ?? null,
                  name: savedPhotoRoom?.name,
                });
                if (persisted) {
                  syncPhotoRoomLibraryState(persisted.library);
                }
              }
            }
            particles.burstSparkles(
              scratchPos.set(nx, a.floorY + 0.1, nz),
              [0x62d9cb, 0xffe37d, 0xffffff],
              14,
            );
            audio.playChirp(0.9);
          }
          tabletPlacingNest = false;
          tabletHud.setPlacementMode(false, false, 'place');
          updateTabletHint();
        } else {
          confirmTabletNestPlacement();
        }
      }
      return;
    }

    // 1. Egg Hatching (generous sphere + mesh tap target for small kid fingers!)
    if (brain.state === 'EGG_IDLE') {
      if (dist <= 32) {
        setRayFromTabletScreen(e.clientX, e.clientY);
        const eggHits = raycaster.intersectObject(eggNest.eggTapTarget, false);
        scratchEggCenter.set(nestPos.x, nestPos.y + 0.15, nestPos.z);
        scratchEggSphere.set(scratchEggCenter, 0.24);
        if (eggHits.length > 0 || raycaster.ray.intersectsSphere(scratchEggSphere)) {
          brain.tapEgg();
          persistActiveRoster();
          updateTabletHint();
        }
      }
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    // 2. Swipe upward while Pterodactyl is perched close to launch it back into flight!
    if (brain.perchedOnHand && isUpwardFlick(flickInput)) {
      tabletScreenPerchOffered = false;
      tabletHud.setScreenPerchActive(false);
      brain.commandTakeoff(roomWorld.playArea);
      updateTabletHint();
      return;
    }

    const tool = tabletHud.getActiveTool();

    // 3. Pokémon-GO-style Upward Flick Throws for Ball, Fish, Amber, Melon & Treats!
    if (
      (tool === 'ball' ||
        tool === 'snowball' ||
        tool === 'fish' ||
        tool === 'amber' ||
        tool === 'melon' ||
        tool === 'berry' ||
        tool === 'biscuit' ||
        tool === 'pepper' ||
        tool === 'fern' ||
        tool === 'leaf_branch' ||
        tool === 'flower_ring') &&
      isUpwardFlick(flickInput)
    ) {
      getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const landingApprox = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, nestPos.y, 2.6);
      roomWorld.ensureArPlaypenIncludes(landingApprox.x, landingApprox.z, brain.x, brain.z);
      scratchPos
        .copy(scratchCamPos)
        .addScaledVector(scratchCamFwd, 0.28)
        .addScaledVector(scratchCamUp, -0.12);
      const launch = computeFlickLaunchVelocity(tool, scratchCamFwd, scratchCamRight, flickInput);
      scratchVel.set(launch.x, launch.y, launch.z);

      if (tool === 'ball') {
        gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'active' });
        toys.throwBall(scratchPos, scratchVel);
        audio.playThrowWhoosh();
      } else if (tool === 'snowball') {
        gimmicks.activate('snowball', getGimmickCtx(), { phase: 'active', uses: 4 });
        snowballSim.throwSnowball(
          scratchPos.x,
          scratchPos.y,
          scratchPos.z,
          scratchVel.x,
          scratchVel.y,
          scratchVel.z,
        );
        particles.burstSnowFlurry(scratchPos, 8, false);
        audio.playSnowFling();
      } else if (tool === 'amber') {
        gimmicks.activate('amber_treasure', getGimmickCtx(), { phase: 'active' });
        toys.throwTreasure(scratchPos, scratchVel);
        particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 12);
        audio.playTreasureGlint();
      } else if (tool === 'melon') {
        gimmicks.activate('melon_bowling', getGimmickCtx(), { phase: 'active' });
        toys.throwMelon(scratchPos, scratchVel, roomWorld.playArea);
        particles.burstSparkles(scratchPos, [0x8ce076, 0xf0c975, 0xffffff], 12);
        audio.playMelonRollNudge();
      } else if (tool === 'flower_ring') {
        gimmicks.activate('flower_ring', getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.releaseFlowerRing(scratchPos, scratchVel);
        particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 12);
        audio.playThrowWhoosh();
      } else {
        gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.tossTreat(tool, scratchPos, scratchVel);
        particles.burstSparkles(
          scratchPos,
          tool === 'fish'
            ? [0xa6f0ff, 0xe8fbff, 0x62d9cb]
            : tool === 'pepper'
              ? [0xff5722, 0xffd166]
              : tool === 'fern' || tool === 'leaf_branch'
                ? [0x45b85a, 0x8ce06c, 0xffe37d]
                : [0xffe37d, 0x62d9cb],
          10,
        );
        audio.playThrowWhoosh();
      }
      updateTabletHint();
      return;
    }

    // Ignore drag-release or press-and-hold cuddle release after petting/swiping
    if (dist > 26 || (wasPetting && (dist > 12 || durationMs >= 320))) return;

    // 4. Tap Actions
    setRayFromTabletScreen(e.clientX, e.clientY);
    if (tool !== 'hand' && tryInteractNestCushionByRay(raycaster)) {
      return;
    }
    const surfaceHits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
    const floorHits = raycaster.intersectObject(roomWorld.floorHitPlane, false);

    if (tool === 'fish') {
      getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      scratchPos
        .copy(scratchCamPos)
        .addScaledVector(scratchCamFwd, 0.25)
        .addScaledVector(scratchCamUp, -0.14);
      if (surfaceHits.length > 0) {
        scratchCarryPos.copy(surfaceHits[0].point);
        scratchCarryPos.y = Math.max(nestPos.y + 0.95, scratchCarryPos.y + 0.85);
      } else {
        const spot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, nestPos.y, 1.25);
        scratchCarryPos.set(spot.x, nestPos.y + 1.12, spot.z);
      }
      gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: 1 });
      toys.launchFishArc(scratchPos, scratchCarryPos);
      particles.burstSparkles(scratchPos, [0xa6f0ff, 0xe8fbff, 0x62d9cb], 8);
      audio.playThrowWhoosh();
      updateTabletHint();
      return;
    }

    if (tool === 'amber') {
      const pt = resolveTabletFloorPoint(surfaceHits, scratchCarryPos, 4.2);
      roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      gimmicks.activate('amber_treasure', getGimmickCtx(), { phase: 'active' });
      toys.spawnTreasureInRoom(pt.x, nestPos.y, pt.z);
      particles.burstSparkles(pt, [0xffd466, 0xf5a623, 0xffffff], 14);
      audio.playTreasureGlint();
      updateTabletHint();
      return;
    }

    if (tool === 'melon') {
      const pt = resolveTabletFloorPoint(floorHits, scratchCarryPos, 4.2);
      roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      gimmicks.activate('melon_bowling', getGimmickCtx(), { phase: 'active' });
      scratchDir.set(pt.x - brain.x, 0, pt.z - brain.z);
      if (scratchDir.lengthSq() < 0.04) scratchDir.set(Math.sin(brain.yaw), 0, Math.cos(brain.yaw));
      scratchDir.normalize();
      toys.spawnMelonBowlingLane(
        scratchPos.set(pt.x - scratchDir.x * 0.52, nestPos.y, pt.z - scratchDir.z * 0.52),
        scratchDir,
        roomWorld.playArea,
      );
      if (isPlaydateActive()) {
        playdateDirector.notifyMelonBowlingStart(activeMembers, 'trike_baby', pt.x, pt.z);
      }
      particles.burstSparkles(pt, [0x8ce076, 0xf0c975, 0xffffff], 14);
      audio.playThrowWhoosh();
      updateTabletHint();
      return;
    }

    if (tool === 'flower_ring') {
      const pt = resolveTabletFloorPoint(floorHits, scratchCarryPos, 4.2);
      roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      scratchPos.copy(scratchCamPos).addScaledVector(scratchCamFwd, 0.28).addScaledVector(scratchCamUp, -0.1);
      const brachioSlot = getActiveSlotBySpecies('brachio_baby');
      const bBrain = brachioSlot?.brain ?? brain;
      const aimX = bBrain.isBrachiosaurus() ? bBrain.x * 0.7 + pt.x * 0.3 : pt.x;
      const aimZ = bBrain.isBrachiosaurus() ? bBrain.z * 0.7 + pt.z * 0.3 : pt.z;
      gimmicks.activate('flower_ring', getGimmickCtx(), { phase: 'active', uses: 1 });
      toys.tossFlowerRingToward(scratchPos, aimX, nestPos.y + 0.42, aimZ);
      particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 12);
      audio.playThrowWhoosh();
      updateTabletHint();
      return;
    }

    if (
      tool === 'berry' ||
      tool === 'biscuit' ||
      tool === 'pepper' ||
      tool === 'fern' ||
      tool === 'leaf_branch'
    ) {
      const pt = resolveTabletFloorPoint(floorHits, scratchCarryPos, 4.2);
      roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: 1 });
      toys.spawnTreatOnFloor(tool, pt.x, roomWorld.playArea.floorY, pt.z);
      particles.burstSparkles(
        pt,
        tool === 'pepper'
          ? [0xff5722, 0xffd166]
          : tool === 'fern' || tool === 'leaf_branch'
            ? [0x45b85a, 0x8ce06c, 0xffe37d]
            : [0xffe37d, 0x62d9cb],
        8,
      );
      audio.playUiPop(1.06);
      updateTabletHint();
      return;
    }

    if (tool === 'ball') {
      const pt = resolveTabletFloorPoint(surfaceHits, scratchCarryPos, 4.2);
      launchTabletBallToward(pt);
      updateTabletHint();
      return;
    }

    if (tool === 'snowball' && winterSeasonActive) {
      getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      scratchPos
        .copy(scratchCamPos)
        .addScaledVector(scratchCamFwd, 0.25)
        .addScaledVector(scratchCamUp, -0.12);
      const dinoTargets = activeSlots.map((s) => s.actor.hitTarget);
      const dinoHits = raycaster.intersectObjects(dinoTargets, false);
      if (dinoHits.length > 0) {
        gimmicks.activate('snowball', getGimmickCtx(), { phase: 'active', uses: 4 });
        const hitPt = dinoHits[0].point;
        scratchVel.subVectors(hitPt, scratchPos);
        const snowDist = Math.max(0.45, scratchVel.length());
        const ft = Math.min(0.58, Math.max(0.24, snowDist / 3.4));
        scratchVel.x /= ft;
        scratchVel.z /= ft;
        scratchVel.y = (hitPt.y - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
        snowballSim.throwSnowball(
          scratchPos.x,
          scratchPos.y,
          scratchPos.z,
          scratchVel.x,
          scratchVel.y,
          scratchVel.z,
        );
        audio.playSnowFling();
        updateTabletHint();
        return;
      }
      gimmicks.activate('snowball', getGimmickCtx(), { phase: 'active', uses: 4 });
      const pt = resolveTabletFloorPoint(surfaceHits, scratchCarryPos, 4.2);
      roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      scratchVel.subVectors(pt, scratchPos);
      const snowFloorDist = Math.max(0.45, Math.hypot(scratchVel.x, scratchVel.z));
      const ft = Math.min(0.82, Math.max(0.36, snowFloorDist / 2.6));
      scratchVel.x /= ft;
      scratchVel.z /= ft;
      scratchVel.y = (pt.y + 0.06 - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
      snowballSim.throwSnowball(
        scratchPos.x,
        scratchPos.y,
        scratchPos.z,
        scratchVel.x,
        scratchVel.y,
        scratchVel.z,
      );
      audio.playSnowFling();
      updateTabletHint();
      return;
    }

    if (tool === 'firefly') {
      const pt = resolveTabletFloorPoint(surfaceHits, scratchCarryPos, 4.2);
      roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      scratchPos.set(pt.x, pt.y + 0.16, pt.z);
      toys.setFireflyTarget(scratchPos);
      audio.playFireflyChime();
      return;
    }

    if (tool === 'bubbles') {
      return;
    }

    // Default 'hand' tool: tap Floor Mini-Xylophone keys, collect Welcome Gift, pop bubble, grab ball, tap dino, tap Cozy Nest, or beckon!
    const tapXyloBar = toys.hitTestXylophoneRay(raycaster);
    if (tapXyloBar !== null) {
      gimmicks.touchActivity('xylophone');
      toys.strikeXylophoneBar(tapXyloBar);
      const xyloStim = toys.getXylophoneStimulus();
      if (xyloStim && brain.state !== 'XYLOPHONE_PLAY' && brain.state !== 'XYLOPHONE_APPROACH') {
        brain.inviteToXylophone(xyloStim, roomWorld.playArea);
      }
      return;
    }

    if (toys.tryCollectWelcomeGiftRay(raycaster, scratchPos)) {
      gimmicks.recordUse('welcome_gift', getGimmickCtx());
      particles.burstGoldenHearts(scratchPos, 10);
      particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 16);
      audio.playWelcomeGiftDrop();
      showBondToast('🎁 Collected your dino’s welcome gift! 💛', 2400, {
        tone: 'celebration',
        iconText: '🎁 💛 ✨',
      });
      return;
    }

    const tapBubbleId = bubbleRenderer.raycastBubbleId(
      raycaster.ray.origin,
      raycaster.ray.direction,
      bubbleSim,
      0.065,
    );
    if (tapBubbleId !== null) {
      const popped = bubbleSim.popById(tapBubbleId, true, null);
      if (popped) popBubbleWithJuice(popped, 1);
      return;
    }

    if (toys.hitTestTambourine(raycaster.ray)) {
      hitBandJamBeat(null);
      return;
    }
    const hitTabletBandInst = toys.hitTestBandInstrument(raycaster.ray);
    if (hitTabletBandInst !== null) {
      hitBandJamBeat(hitTabletBandInst);
      return;
    }

    if (toys.hitTestBallRay(raycaster.ray, 0.24)) {
      toys.getBallPosition(scratchPos);
      gimmicks.dismiss('fetch_ball', 'manual_toggle', getGimmickCtx());
      particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
      audio.playChirp(0.85);
      tabletHud.setActiveTool('ball');
      applySelectedTool('ball');
      tabletHud.setHint('🎾 Picked up the ball! Flick up to throw!');
      return;
    }

    const hitTapPet = findActiveCompanionByPetRay(raycaster.ray);
    const hitSlot = hitTapPet?.slot ?? findActiveCompanionByHitRay();
    if (hitSlot) {
      if (isPlaydateActive() && hitSlot.brain.state === 'BUDDY_BAND_JAM') {
        hitBandJamBeat(hitSlot.speciesId);
        return;
      }
      if (isPlaydateActive() && hitSlot.brain.state === 'BUDDY_SPAR') {
        if (playdateDirector.trySparPlayerJumpIn(activeMembers, playerHeadWorld.x, playerHeadWorld.z)) {
          persistActiveRoster();
          return;
        }
      }
      if (
        isPlaydateActive() &&
        (Boolean(toys.getBallStimulus()?.active) || activeSlots.some((s) => s.brain.carryingBall)) &&
        !hitSlot.brain.carryingBall &&
        !hitSlot.brain.isFlyingSpecies()
      ) {
        playdateDirector.callPassToBuddy(hitSlot.speciesId);
        hitSlot.actor.pulseLeadFocusHalo(getSpeciesConfig(hitSlot.speciesId).accentHex);
        hitSlot.actor.getHeadWorldPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
        const hCfg = getSpeciesConfig(hitSlot.speciesId);
        audio.withSpeciesVoice(hCfg.voicePitchMultiplier, hitSlot.speciesId === 'ptero_mini', () =>
          audio.playChirp(0.95),
        );
        showBondToast(`🎾 Passing next to ${getPetDisplayName(hitSlot.brain.profile, true)}!`, 1800, {
          tone: 'action',
          iconText: `🎾 ${speciesEmoji(hitSlot.speciesId)} ✨`,
        });
        return;
      }
      if (
        hitSlot.brain.state === 'SLEEPING' &&
        Math.hypot(hitSlot.brain.x - nestPos.x, hitSlot.brain.z - nestPos.z) < 0.42
      ) {
        if (handleNestHotspotActivation('cushion', 0)) return;
      }
      if (hitSlot.speciesId !== roster.activeSpeciesId) {
        focusLeadSpecies(hitSlot.speciesId, true);
      }
      if (hitSlot.brain.tryCompleteHighFive()) {
        persistActiveRoster();
        updateTabletHint();
        return;
      }
      const earnedCarePat = hitSlot.brain.registerQuickPat(hitTapPet?.zone ?? 'head');
      hitSlot.brain.celebrateHop(!earnedCarePat);
      persistActiveRoster();
      updateTabletHint();
      return;
    }

    if (tryInteractNestByRay(raycaster)) {
      return;
    }

    if (tryInteractLivingRoomByRay(raycaster)) {
      return;
    }

    // For flying species, tapping high surfaces/walls commands roost or wall-cling first
    if (brain.isFlyingSpecies() && surfaceHits.length === 0) {
      const aerialHits = raycaster.intersectObjects(roomWorld.getAerialRaycastTargets(), false);
      if (aerialHits.length > 0) {
        const pt = aerialHits[0].point;
        roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
        brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
        particles.burstSparkles(pt, [0xfbbf24, 0xe879f9, 0xffffff], 12);
        tabletHud.setHint('🦅 Flying right over!');
        return;
      }
    }

    // Always resolve a visible floor spot (even if tapped far across the room or near horizon!)
    const targetPt = resolveTabletFloorPoint(surfaceHits, scratchCarryPos, 4.5);
    roomWorld.ensureArPlaypenIncludes(targetPt.x, targetPt.z, brain.x, brain.z);
    brain.beckonTo(roomWorld.playArea, targetPt.x, targetPt.z, targetPt.y);
    if (isPlaydateActive()) {
      playdateDirector.notifyLeaderMove(
        activeMembers,
        roster.activeSpeciesId,
        targetPt.x,
        targetPt.z,
        roomWorld.playArea,
      );
    }
    particles.burstSparkles(targetPt, [0x62d9cb, 0xf4eead, 0xffffff], 12);
    audio.playUiPop(1.12);
    tabletHud.setHint(brain.isFlyingSpecies() ? '🦅 Flying right over!' : '🐾 Running right over!');
  };

  tabletHud.touchStage.addEventListener('pointerup', (e) => handleTabletPointerEnd(e, false));
  tabletHud.touchStage.addEventListener('pointercancel', (e) => handleTabletPointerEnd(e, true));

  // ---- WebXR Select Fallback (Quest 3 Controller & Non-Overlay Screen Fallback) ----
  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    controller.addEventListener('selectstart', () => {
      if (!isArActive || tabletOverlayActive) return;
      audio.unlock();

      if (questScanningRoom) {
        scratchMat.identity().extractRotation(controller.matrixWorld);
        scratchPos.setFromMatrixPosition(controller.matrixWorld);
        scratchDir.set(0, 0, -1).applyMatrix4(scratchMat).normalize();
        if (roomScanPanel3D.isRayHittingDone(scratchPos, scratchDir)) {
          finishQuestRoomScan();
        }
        return;
      }

      if (!arNestPlaced && roomWorld.getReticlePosition(scratchReticle)) {
        arNestPlaced = true;
        questNeedsInitialPlacement = false;
        questFloorSnapped = roomWorld.hasQuestNativeFloorPlane();
        nestPos.x = scratchReticle.x;
        nestPos.z = scratchReticle.z;
        if (roomWorld.hasQuestNativeSpatialData()) {
          // Keep Quest 3 native Space Setup intact and never let a slightly noisy hit-test sink the egg below the floor plane!
          const floorY = roomWorld.playArea.floorY;
          nestPos.y =
            Math.abs(scratchReticle.y - floorY) <= 0.25
              ? Math.max(scratchReticle.y, floorY)
              : scratchReticle.y;
          roomWorld.setNestAnchorXZ(nestPos.x, nestPos.z);
        } else {
          nestPos.y = scratchReticle.y;
          if (roomWorld.hasHandheldScanData()) {
            roomWorld.recenterArNestPreservingScan(nestPos.x, nestPos.z, nestPos.y);
          } else {
            roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
          }
        }
        roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
        eggNest.root.visible = true;
        eggNest.setHatchedImmediate(brain.profile.hatched || isPlaydateActive());
        eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
        for (let slotIdx = 0; slotIdx < activeSlots.length; slotIdx++) {
          activeSlots[slotIdx].brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
        }
        scratchPos.set(nestPos.x, nestPos.y + 0.08, nestPos.z);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
        return;
      }

      if (brain.state === 'EGG_IDLE') {
        scratchMat.identity().extractRotation(controller.matrixWorld);
        scratchPos.setFromMatrixPosition(controller.matrixWorld);
        scratchDir.set(0, 0, -1).applyMatrix4(scratchMat).normalize();
        raycaster.set(scratchPos, scratchDir);
        const directHit = raycaster.intersectObject(eggNest.eggTapTarget, false);
        if (directHit.length > 0 || scratchPos.distanceTo(eggNest.root.position) < 0.65) {
          brain.tapEgg();
          persistActiveRoster();
        }
      }
    });
    scene.add(controller);
  }

  // ---- Quest 3 AR Hand Tracking + Touch Plus Frame Interaction Logic ----
  let lastHandEggTapMs = 0;
  let lastPetHapticMs = 0;
  let lastHoveredRingSlot: QuickRingAction | null = null;
  let ringTouchSlot: QuickRingAction | null = null;
  let ringTouchDwell = 0;
  let lastRingTriggerMs = 0;
  let dropRegrabCooldown = 0;

  const activateQuickRingSlot = (slot: QuickRingAction, handPos: THREE.Vector3, mode: HeldMode): void => {
    audio.unlock();
    xrInput.pulseHaptics('right', 0.45, 50);
    xrInput.closeControllerRing();
    lastRingTriggerMs = performance.now();
    ringTouchSlot = null;
    ringTouchDwell = 0;

    const ringGimmickId = QUICK_RING_TO_GIMMICK[slot];
    if (ringGimmickId && slot !== 'firefly' && slot !== 'xylophone' && slot !== 'tambourine') {
      const holdPhase =
        slot === 'amber' ||
        slot === 'flower_ring' ||
        slot === 'tug_rope' ||
        slot === 'ball' ||
        slot === 'snowball' ||
        slot === 'berry' ||
        slot === 'biscuit' ||
        slot === 'pepper' ||
        slot === 'fish' ||
        slot === 'fern' ||
        slot === 'leaf_branch';
      if (slot !== 'snowball' || winterSeasonActive) {
        gimmicks.activate(ringGimmickId, getGimmickCtx(), {
          phase: holdPhase ? 'held' : 'active',
          uses: slot === 'hoop' ? 3 : slot === 'snowball' ? 4 : undefined,
        });
      }
    }

    if (slot === 'picnic') {
      triggerPicnicScatter(handPos);
    } else if (slot === 'trick') {
      if (isPlaydateActive()) {
        const unlocked = brain.profile.unlockedTricks;
        const pickTrick: TrickId =
          unlocked.length > 0
            ? (unlocked[playdateTrickCycleIdx % unlocked.length] as TrickId)
            : 'happy_dance';
        playdateTrickCycleIdx += 1;
        playdateDirector.triggerCopycatTricks(activeMembers, pickTrick, roster.activeSpeciesId);
      } else {
        brain.cycleAndPerformTrick();
      }
      persistActiveRoster();
    } else if (slot === 'bubbles') {
      // Center Bubble Hub: immediate 5-bubble fountain + wave-to-stream Bubble Wand when pinched!
      spawnBubbleFountain(handPos.x, handPos.y + 0.06, handPos.z, 5, 0, 0.2, 0, true);
      if (mode === 'pinch') {
        heldItem = {
          kind: 'bubbles',
          side: 'right',
          mode: 'pinch',
          heldElapsed: 0,
          lostTrackTime: 0,
          bubbleEmitTimer: 0.14,
        };
      }
    } else if (slot === 'species') {
      const idx = ALL_SPECIES_IDS.indexOf(roster.activeSpeciesId);
      const atLastSpecies = idx === ALL_SPECIES_IDS.length - 1;
      if (isPlaydateActive()) {
        // Leave Playdate -> cycle cleanly back to first species in Single mode
        roster.displayMode = 'single';
        void switchSpecies(ALL_SPECIES_IDS[0]);
      } else if (atLastSpecies && canActivatePlaydate(roster)) {
        // After cycling through all species, enter Multi-Dino Playdate Mode!
        void togglePlaydateMode();
      } else {
        const nextId = ALL_SPECIES_IDS[(idx + 1) % ALL_SPECIES_IDS.length];
        void switchSpecies(nextId);
      }
    } else if (slot === 'wearable') {
      const equippedId = cycleUnlockedWearable(brain.profile, winterSeasonActive);
      dinoActor.applyWearables(
        getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
        getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
        getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
      );
      dinoActor.getHeadWorldPosition(scratchPos);
      const anySantaEquipped =
        isSantaWearable(equippedId) ||
        isSantaWearable(brain.profile.equippedHat) ||
        isSantaWearable(brain.profile.equippedNeck) ||
        isSantaWearable(brain.profile.equippedFace);
      particles.burstSparkles(
        scratchPos,
        anySantaEquipped ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
        16,
      );
      if (anySantaEquipped && equippedId) {
        audio.playSleighBellJingle(false);
      }
      audio.playChirp(0.9);
      if (equippedId) {
        brain.notifyWearableEquipped();
      }
      persistActiveRoster();
    } else if (slot === 'xylophone') {
      const placeAt = scratchPos.set(handPos.x, roomWorld.playArea.floorY, handPos.z);
      toggleXylophoneAction(placeAt);
    } else if (slot === 'tambourine') {
      triggerBandJam(handPos);
      if (toys.isTambourineActive()) {
        heldItem = { kind: 'tambourine', side: 'right', mode: 'carry', heldElapsed: 0, lostTrackTime: 0 };
      }
    } else if (
      slot === 'friend_rex' ||
      slot === 'friend_ptero' ||
      slot === 'friend_trike' ||
      slot === 'friend_brachio'
    ) {
      const friendId = friendActionToSpeciesId(slot)!;
      void togglePlaydateMemberInRoom(friendId);
    } else if (slot === 'firefly') {
      if (toys.isFireflyActive()) {
        gimmicks.dismiss('firefly', 'manual_toggle', getGimmickCtx());
      } else {
        gimmicks.activate('firefly', getGimmickCtx());
        toys.setFireflyActive(true, handPos);
        audio.playFireflyChime();
      }
    } else if (slot === 'hoop') {
      // Place a floating Sky Hoop right in front of the player's hand facing them!
      const dx = playerHeadWorld.x - handPos.x;
      const dz = playerHeadWorld.z - handPos.z;
      const len = Math.max(0.05, Math.hypot(dx, dz));
      const hoopX = handPos.x - (dx / len) * 0.25;
      const hoopY = Math.max(nestPos.y + 0.85, handPos.y + 0.08);
      const hoopZ = handPos.z - (dz / len) * 0.25;
      const facingYaw = Math.atan2(dx, dz);
      toys.spawnHoop(hoopX, hoopY, hoopZ, facingYaw);
      scratchPos.set(hoopX, hoopY, hoopZ);
      particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 14);
      audio.playHoopWhooshChime(1);
    } else if (slot === 'amber') {
      heldItem = { kind: 'amber', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
      toys.holdTreasure(handPos);
      particles.burstSparkles(handPos, [0xffd466, 0xf5a623, 0xffffff], 10);
      audio.playTreasureGlint();
    } else if (slot === 'melon') {
      // Spawn Prehistoric Melon Bowling lane directly in front of the Triceratops!
      spawnMelonBowlingAction();
    } else if (slot === 'flower_ring') {
      heldItem = { kind: 'flower_ring', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
      toys.holdFlowerRing(handPos);
      particles.burstSparkles(handPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 10);
      audio.playChirp(0.86);
    } else if (slot === 'tug_rope') {
      heldItem = { kind: 'tug_rope', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
      toys.startTugInvite(handPos, nestPos.y);
      particles.burstSparkles(handPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
      audio.playUiPop(1.08);
    } else if (slot === 'stomp_dance') {
      triggerBrachioStompDanceAction();
    } else if (slot === 'ball') {
      heldItem = { kind: 'ball', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
      toys.holdBall(handPos);
      particles.burstSparkles(handPos, [0x62d9cb, 0xffe37d], 8);
      audio.playUiPop(1.08);
      brain.triggerMenuAnticipation('ball');
    } else if (slot === 'snowball' && winterSeasonActive) {
      heldItem = { kind: 'snowball', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
      snowballSim.holdSnowball(handPos.x, handPos.y, handPos.z);
      particles.burstSnowFlurry(handPos, 8, false);
      audio.playSnowCrunchRoll();
      brain.triggerMenuAnticipation('snowball');
    } else if (slot === 'snowball') {
      return;
    } else {
      heldItem = { kind: slot, side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
      toys.holdTreat(slot, handPos);
      particles.burstSparkles(
        handPos,
        slot === 'pepper'
          ? [0xff7043, 0xffd166]
          : slot === 'fern' || slot === 'leaf_branch'
            ? [0x45b85a, 0x8ce06c, 0xffe37d]
            : [0xffe37d, 0x62d9cb],
        8,
      );
      audio.playUiPop(1.04);
      brain.triggerMenuAnticipation(slot);
    }
    if (
      slot === 'amber' ||
      slot === 'flower_ring' ||
      slot === 'tug_rope' ||
      slot === 'bubbles' ||
      slot === 'firefly' ||
      slot === 'melon'
    ) {
      brain.triggerMenuAnticipation(slot);
    }
  };

  const processXrInteractions = (frame: XRFrame, refSpace: XRReferenceSpace, dt: number): void => {
    xrInput.update(frame, refSpace, playerHeadWorld, dt);

    const leftHand = xrInput.left.snapshot;
    const rightHand = xrInput.right.snapshot;

    // 0. Meta Quest 3 Guided Room Scan / Verification Panel (direct fingertip poke OR ray-pinch on "✅ Done")
    if (questScanningRoom) {
      quickRing.setTargetPose(false);
      let anyHover = false;
      const nowMs = performance.now();
      for (const h of [rightHand, leftHand]) {
        if (!h.tracked) continue;
        const touching = roomScanPanel3D.isPointTouchingDone(h.tipPos);
        const rayHit = roomScanPanel3D.isRayHittingDone(h.rayOrigin, h.rayDir);
        if (touching || rayHit) {
          anyHover = true;
          if (
            (rayHit && h.pinchJustStarted) ||
            (touching && (h.pinchJustStarted || nowMs >= questPanelPokeLockUntilMs))
          ) {
            xrInput.pulseHaptics(h.side, 0.5, 55);
            finishQuestRoomScan();
            return;
          }
        }
      }
      roomScanPanel3D.setHovered(anyHover);
      return;
    }

    // 1. Bare-hand egg touch before hatching (still allow Quick Ring 'species' slot so you can always switch back!)
    if (brain.state === 'EGG_IDLE') {
      const ringReqEgg = xrInput.isQuickRingRequested();
      quickRing.setTargetPose(ringReqEgg, leftHand.palmPos, playerHeadWorld);
      if (quickRing.isVisible() && rightHand.tracked) {
        const hit = quickRing.hitTestSlotWithDist(rightHand.tipPos);
        if (hit?.kind === 'species' && rightHand.pinchJustStarted) {
          activateQuickRingSlot('species', rightHand.tipPos, 'pinch');
          return;
        }
      }
      const nowMs = performance.now();
      if (nowMs - lastHandEggTapMs >= 420) {
        for (const h of [rightHand, leftHand]) {
          if (!h.tracked) continue;
          const dist = Math.hypot(
            h.tipPos.x - nestPos.x,
            h.tipPos.y - (nestPos.y + 0.13),
            h.tipPos.z - nestPos.z,
          );
          if (dist < 0.17) {
            if (!arNestPlaced) {
              arNestPlaced = true;
              questNeedsInitialPlacement = false;
              questFloorSnapped = roomWorld.hasQuestNativeFloorPlane();
              roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
            }
            lastHandEggTapMs = nowMs;
            xrInput.pulseHaptics(h.side, 0.4, 45);
            brain.tapEgg();
            persistActiveRoster();
            return;
          }
        }
      }
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    // 2. Held Treat or Fetch Ball (supports both Pinch-Hold AND Touch/Tap Carry + occlusion grace!)
    if (heldItem) {
      toys.setBallHighlight(false);

      const activeHand = heldItem.side === 'right' ? rightHand : leftHand;
      heldItem.heldElapsed += dt;

      // Playdate 2.0: Held Dino Tambourine — shake to conduct, poke/ray-pinch any dino or instrument for a Solo Riff,
      // or poke the Quick Ring tambourine slot to wrap up Band Jam cleanly!
      if (heldItem.kind === 'tambourine') {
        if (!toys.isTambourineActive()) {
          heldItem = null;
          return;
        }
        const ringReqTamb = xrInput.isQuickRingRequested();
        quickRing.setTargetPose(ringReqTamb, leftHand.palmPos, playerHeadWorld);
        if (quickRing.isVisible() && rightHand.tracked) {
          const hit = quickRing.hitTestSlotWithDist(rightHand.tipPos);
          if (hit?.kind === 'tambourine' && rightHand.pinchJustStarted) {
            activateQuickRingSlot('tambourine', rightHand.tipPos, 'pinch');
            if (!toys.isTambourineActive()) heldItem = null;
            return;
          }
        }
        if (activeHand.tracked) {
          const yaw = Math.atan2(
            playerHeadWorld.x - activeHand.tipPos.x,
            playerHeadWorld.z - activeHand.tipPos.z,
          );
          toys.setTambourinePose(activeHand.tipPos, yaw);
        }
        // Check either hand tapping/ray-pinching a 3D Band Instrument or Band Jam dino for a Solo Riff!
        let soloTriggered = false;
        for (const h of [leftHand, rightHand]) {
          if (!h.tracked) continue;
          const directPet = h.speed > 0.06 ? findActiveCompanionByPoint(h.tipPos) : null;
          if (directPet && directPet.slot.brain.state === 'BUDDY_BAND_JAM') {
            hitBandJamBeat(directPet.slot.speciesId);
            xrInput.pulseHaptics(h.side, 0.42, 42);
            soloTriggered = true;
            break;
          }
          if (h.pinchJustStarted && !quickRing.isVisible()) {
            raycaster.set(h.rayOrigin, h.rayDir);
            const hitBandInst = toys.hitTestBandInstrument(raycaster.ray);
            if (hitBandInst !== null) {
              hitBandJamBeat(hitBandInst);
              xrInput.pulseHaptics(h.side, 0.42, 42);
              soloTriggered = true;
              break;
            }
            const rayPet = findActiveCompanionByPetRay(raycaster.ray)?.slot ?? findActiveCompanionByHitRay();
            if (rayPet && rayPet.brain.state === 'BUDDY_BAND_JAM') {
              hitBandJamBeat(rayPet.speciesId);
              xrInput.pulseHaptics(h.side, 0.42, 42);
              soloTriggered = true;
              break;
            }
          }
        }
        if (
          !soloTriggered &&
          activeHand.tracked &&
          (activeHand.speed > 0.65 || activeHand.pinchJustStarted)
        ) {
          hitBandJamBeat(null);
          xrInput.pulseHaptics(heldItem.side, 0.35, 36);
        }
        return;
      }

      // Keep Quick Ring tucked away cleanly while holding an object so it never gets in the way
      quickRing.setTargetPose(false);

      // Magic Bubble Wand: wave your pinched hand through the air to trail shimmering rainbow bubbles!
      if (heldItem.kind === 'bubbles') {
        if (!activeHand.tracked || !activeHand.pinching) {
          heldItem = null;
          return;
        }
        heldItem.bubbleEmitTimer = (heldItem.bubbleEmitTimer ?? 0) - dt;
        if (heldItem.bubbleEmitTimer <= 0 && (activeHand.speed > 0.12 || heldItem.heldElapsed > 0.35)) {
          heldItem.bubbleEmitTimer = activeHand.speed > 0.45 ? 0.1 : 0.2;
          spawnBubbleFountain(
            activeHand.tipPos.x,
            activeHand.tipPos.y + 0.03,
            activeHand.tipPos.z,
            2,
            activeHand.velocity.x * 0.25,
            0.16,
            activeHand.velocity.z * 0.25,
            false,
          );
          const nowWandMs = performance.now();
          if (nowWandMs - lastBubbleWandAudioMs >= 220) {
            lastBubbleWandAudioMs = nowWandMs;
            audio.playBubbleWandShimmer();
          }
          xrInput.pulseHaptics(heldItem.side, 0.14, 18);
        }
        return;
      }

      if (!activeHand.tracked) {
        // 280ms tracking-loss grace prevents hand-over-hand Quest 3 occlusion from dropping treats!
        heldItem.lostTrackTime += dt;
        if (heldItem.lostTrackTime >= 0.28) {
          scratchVel.set(0, 0.18, 0);
          if (heldItem.kind === 'ball') {
            gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'active' });
            toys.getBallPosition(scratchCarryPos);
            toys.throwBall(scratchCarryPos, scratchVel);
          } else if (heldItem.kind === 'snowball') {
            gimmicks.activate('snowball', getGimmickCtx(), { phase: 'active', uses: 4 });
            snowballSim.throwSnowball(
              scratchCarryPos.x,
              scratchCarryPos.y,
              scratchCarryPos.z,
              scratchVel.x,
              scratchVel.y,
              scratchVel.z,
              { reuseHeld: true },
            );
          } else if (heldItem.kind === 'amber') {
            gimmicks.activate('amber_treasure', getGimmickCtx(), { phase: 'active' });
            toys.getTreasurePosition(scratchCarryPos);
            toys.throwTreasure(scratchCarryPos, scratchVel);
          } else if (heldItem.kind === 'melon') {
            gimmicks.activate('melon_bowling', getGimmickCtx(), { phase: 'active' });
            toys.throwMelon(scratchCarryPos, scratchVel, roomWorld.playArea);
          } else if (heldItem.kind === 'flower_ring') {
            gimmicks.activate('flower_ring', getGimmickCtx(), { phase: 'active', uses: 1 });
            toys.releaseFlowerRing(scratchCarryPos, scratchVel);
          } else if (heldItem.kind === 'tug_rope') {
            handleTugPlayerRelease();
          } else {
            gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: 1 });
            toys.getTreatPosition(scratchCarryPos);
            toys.tossTreat(heldItem.kind, scratchCarryPos, scratchVel);
          }
          heldItem = null;
          dropRegrabCooldown = 0.35;
        }
        return;
      }

      heldItem.lostTrackTime = 0;

      // In 'carry' mode nestle slightly toward palm; in 'pinch' mode glue cleanly to fingertips
      if (heldItem.mode === 'carry') {
        scratchCarryPos.lerpVectors(activeHand.tipPos, activeHand.palmPos, 0.35);
      } else {
        scratchCarryPos.copy(activeHand.tipPos);
      }

      if (heldItem.mode === 'carry') {
        if (heldItem.kind === 'ball') {
          toys.holdBall(scratchCarryPos, dt);
        } else if (heldItem.kind === 'snowball') {
          snowballSim.holdSnowball(scratchCarryPos.x, scratchCarryPos.y, scratchCarryPos.z);
        } else if (heldItem.kind === 'amber') {
          toys.holdTreasure(scratchCarryPos, dt);
        } else if (heldItem.kind === 'melon') {
          toys.holdMelon(scratchCarryPos);
        } else if (heldItem.kind === 'flower_ring') {
          toys.holdFlowerRing(scratchCarryPos);
        } else if (heldItem.kind === 'tug_rope') {
          toys.updateTugPlayerAnchor(scratchCarryPos, nestPos.y);
        } else {
          toys.holdTreat(heldItem.kind, scratchCarryPos, dt);
        }

        // Pinching while carrying transitions smoothly to pinch-hold so releasing throws it!
        if (activeHand.pinchJustStarted) {
          heldItem.mode = 'pinch';
          heldItem.heldElapsed = Math.max(heldItem.heldElapsed, 0.28);
          xrInput.pulseHaptics(heldItem.side, 0.25, 25);
          return;
        }

        // Brisk throwing flick while carrying the ball, snowball, fish, or amber gem launches it directly!
        if (
          (heldItem.kind === 'ball' ||
            heldItem.kind === 'snowball' ||
            heldItem.kind === 'fish' ||
            heldItem.kind === 'amber') &&
          heldItem.heldElapsed > 0.35 &&
          activeHand.speed > (heldItem.kind === 'ball' ? 1.55 : 1.35)
        ) {
          scratchVel.copy(activeHand.velocity).multiplyScalar(1.25);
          if (heldItem.kind === 'ball') {
            gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'active' });
            toys.throwBall(scratchCarryPos, scratchVel);
            audio.playThrowWhoosh();
          } else if (heldItem.kind === 'snowball') {
            gimmicks.activate('snowball', getGimmickCtx(), { phase: 'active', uses: 4 });
            snowballSim.throwSnowball(
              scratchCarryPos.x,
              scratchCarryPos.y,
              scratchCarryPos.z,
              scratchVel.x,
              scratchVel.y,
              scratchVel.z,
              { reuseHeld: true },
            );
            audio.playSnowFling();
          } else if (heldItem.kind === 'amber') {
            gimmicks.activate('amber_treasure', getGimmickCtx(), { phase: 'active' });
            toys.throwTreasure(scratchCarryPos, scratchVel);
            audio.playThrowWhoosh();
          } else {
            gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: 1 });
            toys.tossTreat('fish', scratchCarryPos, scratchVel);
            audio.playThrowWhoosh();
          }
          xrInput.pulseHaptics(heldItem.side, 0.5, 65);
          heldItem = null;
          dropRegrabCooldown = 0.35;
        }
        return;
      }

      // 'pinch' mode: keep holding while pinching; release throws (or converts quick menu tap to carry!)
      if (activeHand.pinching) {
        if (heldItem.kind === 'ball') {
          toys.holdBall(scratchCarryPos, dt);
        } else if (heldItem.kind === 'snowball') {
          snowballSim.holdSnowball(scratchCarryPos.x, scratchCarryPos.y, scratchCarryPos.z);
        } else if (heldItem.kind === 'amber') {
          toys.holdTreasure(scratchCarryPos, dt);
        } else if (heldItem.kind === 'melon') {
          toys.holdMelon(scratchCarryPos);
        } else if (heldItem.kind === 'flower_ring') {
          toys.holdFlowerRing(scratchCarryPos);
        } else if (heldItem.kind === 'tug_rope') {
          toys.updateTugPlayerAnchor(scratchCarryPos, nestPos.y);
        } else {
          toys.holdTreat(heldItem.kind, scratchCarryPos, dt);
        }
        return;
      }

      // Smart Quick-Tap Protection: a brief pinch-tap (< 240ms) with slow hand right out of the menu
      // keeps the treat/ball safely in your hand ('carry') instead of flinging it away!
      if (heldItem.heldElapsed < 0.24 && activeHand.speed < 0.55) {
        heldItem.mode = 'carry';
        return;
      }

      // Genuine release: launch with smoothed 5-frame rolling hand velocity (gentle drop/lob if hand was still)
      scratchVel.copy(activeHand.velocity).multiplyScalar(1.25);
      if (heldItem.kind === 'ball') {
        if (scratchVel.length() < 0.35) {
          scratchVel.copy(activeHand.rayDir).multiplyScalar(1.45);
          scratchVel.y = Math.max(scratchVel.y, 0.78);
        }
        gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'active' });
        toys.throwBall(scratchCarryPos, scratchVel);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(heldItem.side, 0.5, 65);
      } else if (heldItem.kind === 'snowball') {
        if (scratchVel.length() < 0.35) {
          scratchVel.copy(activeHand.rayDir).multiplyScalar(1.55);
          scratchVel.y = Math.max(scratchVel.y, 0.72);
        }
        gimmicks.activate('snowball', getGimmickCtx(), { phase: 'active', uses: 4 });
        snowballSim.throwSnowball(
          scratchCarryPos.x,
          scratchCarryPos.y,
          scratchCarryPos.z,
          scratchVel.x,
          scratchVel.y,
          scratchVel.z,
          { reuseHeld: true },
        );
        audio.playSnowFling();
        xrInput.pulseHaptics(heldItem.side, 0.45, 55);
      } else if (heldItem.kind === 'amber') {
        if (scratchVel.length() < 0.35) {
          scratchVel.copy(activeHand.rayDir).multiplyScalar(1.35);
          scratchVel.y = Math.max(scratchVel.y, 0.82);
        }
        gimmicks.activate('amber_treasure', getGimmickCtx(), { phase: 'active' });
        toys.throwTreasure(scratchCarryPos, scratchVel);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(heldItem.side, 0.45, 55);
      } else if (heldItem.kind === 'melon') {
        if (scratchVel.length() < 0.35) {
          scratchVel.copy(activeHand.rayDir).multiplyScalar(1.25);
          scratchVel.y = Math.max(scratchVel.y, 0.45);
        }
        gimmicks.activate('melon_bowling', getGimmickCtx(), { phase: 'active' });
        toys.throwMelon(scratchCarryPos, scratchVel, roomWorld.playArea);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(heldItem.side, 0.45, 55);
      } else if (heldItem.kind === 'flower_ring') {
        if (scratchVel.length() < 0.35) {
          scratchVel.copy(activeHand.rayDir).multiplyScalar(1.45);
          scratchVel.y = Math.max(scratchVel.y, 0.95);
        }
        gimmicks.activate('flower_ring', getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.releaseFlowerRing(scratchCarryPos, scratchVel);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(heldItem.side, 0.45, 55);
      } else if (heldItem.kind === 'tug_rope') {
        handleTugPlayerRelease();
        xrInput.pulseHaptics(heldItem.side, 0.42, 50);
      } else {
        if (scratchVel.length() < 0.35) {
          // Gentle underhand drop right in front of you instead of launching across the room
          scratchVel.copy(activeHand.rayDir).multiplyScalar(0.45);
          scratchVel.y = Math.max(0.22, scratchVel.y);
        }
        gimmicks.activate('treat', getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.tossTreat(heldItem.kind, scratchCarryPos, scratchVel);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(heldItem.side, 0.3, 40);
      }
      heldItem = null;
      dropRegrabCooldown = 0.35;
      return;
    }

    // 3. Palm-Up 3D Quick Ring above left palm (or toggled via Y/B on Touch Plus)
    const ringRequested = xrInput.isQuickRingRequested();
    quickRing.setTargetPose(ringRequested, leftHand.palmPos, playerHeadWorld);

    // Check right hand (or controller) pinching OR touching icons straight out of the 3D Quick Ring!
    if (quickRing.isVisible() && rightHand.tracked) {
      const hit = quickRing.hitTestSlotWithDist(rightHand.tipPos);
      const hoveredSlot = hit?.kind ?? null;
      if (hoveredSlot && hoveredSlot !== lastHoveredRingSlot) {
        xrInput.pulseHaptics('right', 0.14, 18);
      }
      lastHoveredRingSlot = hoveredSlot;

      const nowMs = performance.now();
      if (hoveredSlot && rightHand.pinchJustStarted) {
        activateQuickRingSlot(hoveredSlot, rightHand.tipPos, 'pinch');
        return;
      }

      // Direct fingertip touch without pinching (longer 380ms dwell on 'species' so you don't switch dinos accidentally!)
      if (hit && hit.dist < 0.042 && !rightHand.pinching && nowMs - lastRingTriggerMs >= 480) {
        const requiredDwell = hit.kind === 'species' ? 0.38 : 0.16;
        if (ringTouchSlot === hit.kind) {
          ringTouchDwell += dt;
          quickRing.setTouchDwellProgress(hit.kind, ringTouchDwell / requiredDwell);
          if (ringTouchDwell >= requiredDwell) {
            quickRing.setTouchDwellProgress(null, 0);
            activateQuickRingSlot(hit.kind, rightHand.tipPos, 'carry');
            return;
          }
        } else {
          ringTouchSlot = hit.kind;
          ringTouchDwell = 0;
          quickRing.setTouchDwellProgress(hit.kind, 0.05);
        }
      } else {
        ringTouchSlot = null;
        ringTouchDwell = 0;
        quickRing.setTouchDwellProgress(null, 0);
      }
    } else {
      lastHoveredRingSlot = null;
      ringTouchSlot = null;
      ringTouchDwell = 0;
      quickRing.setTouchDwellProgress(null, 0);
    }

    // 4. Floor Ball & Floor Treat Pickup (either hand: direct physical grab OR standing distance-pinch!)
    if (dropRegrabCooldown > 0) {
      dropRegrabCooldown = Math.max(0, dropRegrabCooldown - dt);
    }
    let ballHovered = false;
    for (const h of [rightHand, leftHand]) {
      if (!h.tracked) continue;
      // Direct fingertip poke on Lv 8 Floor Mini-Xylophone keys or Welcome-Home Gift pickup!
      const pokedBar = toys.hitTestXylophonePoint(h.tipPos);
      if (pokedBar !== null) {
        audio.unlock();
        if (toys.strikeXylophoneBar(pokedBar)) {
          gimmicks.touchActivity('xylophone');
          xrInput.pulseHaptics(h.side, 0.35, 35);
          const xyloStim = toys.getXylophoneStimulus();
          if (xyloStim && brain.state !== 'XYLOPHONE_PLAY' && brain.state !== 'XYLOPHONE_APPROACH') {
            brain.inviteToXylophone(xyloStim, roomWorld.playArea);
          }
        }
      }
      if (toys.tryCollectWelcomeGiftPoint(h.tipPos, scratchPos)) {
        audio.unlock();
        gimmicks.recordUse('welcome_gift', getGimmickCtx());
        particles.burstGoldenHearts(scratchPos, 10);
        particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 16);
        audio.playWelcomeGiftDrop();
        xrInput.pulseHaptics(h.side, 0.5, 55);
      }
      raycaster.set(h.rayOrigin, h.rayDir);
      const nearBall = toys.hitTestBallPoint(h.tipPos, 0.22);
      const aimedBall = !quickRing.isVisible() && toys.hitTestBallRay(raycaster.ray, 0.18);
      if (nearBall || aimedBall) {
        ballHovered = true;
      }

      if (dropRegrabCooldown > 0) continue;

      const wantGrabBall =
        (nearBall || aimedBall) &&
        (h.pinchJustStarted || (h.pinching && toys.hitTestBallPoint(h.tipPos, 0.14)));

      if (wantGrabBall) {
        audio.unlock();
        toys.getBallPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
        audio.playChirp(0.8);
        xrInput.pulseHaptics(h.side, 0.45, 55);
        gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'held' });
        heldItem = { kind: 'ball', side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.holdBall(h.tipPos, dt);
        toys.setBallHighlight(false);
        return;
      }

      // Direct physical or ray-pinch re-grab of a resting floor Tug-of-War Rope!
      if (!quickRing.isVisible() && h.pinchJustStarted && toys.hitTestFloorTugRope(raycaster.ray, 0.24)) {
        audio.unlock();
        particles.burstSparkles(h.tipPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
        audio.playUiPop(1.08);
        xrInput.pulseHaptics(h.side, 0.42, 50);
        gimmicks.activate('tug_rope', getGimmickCtx(), { phase: 'held' });
        heldItem = { kind: 'tug_rope', side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.startTugInvite(h.tipPos, nestPos.y);
        return;
      }

      // Direct physical pickup of a delivered Amber Gem (to re-toss!)
      if (h.pinchJustStarted && toys.hitTestTreasurePoint(h.tipPos, 0.2)) {
        audio.unlock();
        toys.getTreasurePosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 10);
        audio.playTreasureGlint();
        xrInput.pulseHaptics(h.side, 0.4, 45);
        gimmicks.activate('amber_treasure', getGimmickCtx(), { phase: 'held' });
        heldItem = { kind: 'amber', side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.holdTreasure(h.tipPos, dt);
        toys.setBallHighlight(false);
        return;
      }

      // Direct physical pickup of a treat resting on the floor (before the dino reaches it)
      if (h.pinchJustStarted && toys.hitTestTreatPoint(h.tipPos, 0.18)) {
        audio.unlock();
        const treatKind = toys.getActiveTreatType();
        toys.getTreatPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb], 8);
        xrInput.pulseHaptics(h.side, 0.35, 45);
        gimmicks.activate('treat', getGimmickCtx(), { phase: 'held' });
        heldItem = { kind: treatKind, side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.holdTreat(treatKind, h.tipPos, dt);
        toys.setBallHighlight(false);
        return;
      }
    }
    toys.setBallHighlight(ballHovered);

    // 5. Floating Firefly Aiming (index finger or controller ray onto floor OR real Quest couch/table!)
    if (toys.isFireflyActive() && rightHand.tracked) {
      raycaster.set(rightHand.rayOrigin, rightHand.rayDir);
      const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        scratchPos.set(pt.x, pt.y + 0.15, pt.z);
        toys.setFireflyTarget(scratchPos);
      }
    }

    // 6. Direct Hand / Controller Petting, Tickling, Fingertip Bubble Popping & Bond Lv 4+ Interactive 3D High-Five!
    let nestHandledThisFrame = false;
    for (const h of [rightHand, leftHand]) {
      if (!h.tracked) continue;
      // Pop any floating soap bubble directly with bare fingertips!
      const handPop = bubbleSim.popNearPoint(h.tipPos.x, h.tipPos.y, h.tipPos.z, 0.055, true, null);
      if (handPop) {
        popBubbleWithJuice(handPop, 1);
        xrInput.pulseHaptics(h.side, 0.24, 24);
      }
      // Poke or tap interactive Cozy Floor Nest upgrades directly with bare fingertips (or ray pinch!)
      const nestPoke = eggNest.resolveHandPokeHotspot(h.tipPos);
      if (nestPoke && (h.speed > 0.04 || h.pinchJustStarted)) {
        if (handleNestHotspotActivation(nestPoke.kind, nestPoke.index)) {
          nestHandledThisFrame = true;
          xrInput.pulseHaptics(h.side, 0.28, 30);
        }
      } else if (h.pinchJustStarted && !heldItem) {
        raycaster.set(h.rayOrigin, h.rayDir);
        const nestHandled = toys.isFireflyActive()
          ? tryInteractNestCushionByRay(raycaster)
          : tryInteractNestByRay(raycaster);
        if (nestHandled) {
          nestHandledThisFrame = true;
          xrInput.pulseHaptics(h.side, 0.24, 28);
        }
      }
      let highFiveDone = false;
      for (let i = 0; i < activeSlots.length; i++) {
        const s = activeSlots[i];
        if (s.brain.isAwaitingHighFive() && s.brain.tryCompleteHighFive(h.tipPos)) {
          xrInput.pulseHaptics(h.side, 0.55, 60);
          highFiveDone = true;
          break;
        }
      }
      if (highFiveDone) continue;
      // Playdate 2.0 Quest 3 Jump-Ins: fingertip-touch OR empty-hand ray-pinch a sparring dino (3-Way High-Five)
      // or a waiting ground buddy during Fetch (Pass-Around Tap-to-Call)!
      if (isPlaydateActive()) {
        const directHitSlot =
          h.speed > 0.05 || h.pinchJustStarted ? (findActiveCompanionByPoint(h.tipPos)?.slot ?? null) : null;
        let rayHitSlot: CompanionSlot | null = null;
        if (!directHitSlot && h.pinchJustStarted && !quickRing.isVisible()) {
          raycaster.set(h.rayOrigin, h.rayDir);
          rayHitSlot = findActiveCompanionByPetRay(raycaster.ray)?.slot ?? findActiveCompanionByHitRay();
        }
        const jumpInSlot = directHitSlot ?? rayHitSlot;
        if (jumpInSlot) {
          if (jumpInSlot.brain.state === 'BUDDY_SPAR') {
            if (playdateDirector.trySparPlayerJumpIn(activeMembers, playerHeadWorld.x, playerHeadWorld.z)) {
              xrInput.pulseHaptics(h.side, 0.55, 60);
              nestHandledThisFrame = true;
              persistActiveRoster();
              continue;
            }
          }
          if (
            (Boolean(toys.getBallStimulus()?.active) || activeSlots.some((s) => s.brain.carryingBall)) &&
            !jumpInSlot.brain.carryingBall &&
            !jumpInSlot.brain.isFlyingSpecies()
          ) {
            playdateDirector.callPassToBuddy(jumpInSlot.speciesId);
            jumpInSlot.actor.pulseLeadFocusHalo(getSpeciesConfig(jumpInSlot.speciesId).accentHex);
            jumpInSlot.actor.getHeadWorldPosition(scratchPos);
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
            const hCfg = getSpeciesConfig(jumpInSlot.speciesId);
            audio.withSpeciesVoice(hCfg.voicePitchMultiplier, jumpInSlot.speciesId === 'ptero_mini', () =>
              audio.playChirp(0.95),
            );
            xrInput.pulseHaptics(h.side, 0.35, 40);
            showBondToast(`🎾 Passing next to ${getPetDisplayName(jumpInSlot.brain.profile, true)}!`, 1800, {
              tone: 'action',
              iconText: `🎾 ${speciesEmoji(jumpInSlot.speciesId)} ✨`,
            });
            nestHandledThisFrame = true;
            continue;
          }
        }
      }
      const hitPet = findActiveCompanionByPoint(h.tipPos);
      if (hitPet && hitPet.zone && (h.speed > 0.05 || h.pinching)) {
        if (hitPet.slot.speciesId !== roster.activeSpeciesId) {
          focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        hitPet.slot.brain.applyPetting(hitPet.zone, dt, h.speed * dt);
        if (isPlaydateActive()) {
          playdateDirector.notifyBuddyPetting(
            activeMembers,
            hitPet.slot.speciesId,
            playerHeadWorld.x,
            playerHeadWorld.z,
            roomWorld.playArea,
          );
        }
        const nowMs = performance.now();
        if (nowMs - lastPetHapticMs > 260) {
          lastPetHapticMs = nowMs;
          xrInput.pulseHaptics(h.side, hitPet.zone === 'belly' ? 0.35 : 0.2, 35);
        }
      }
    }

    // 6.4 Falconry Bare-Hand Clap Recall (or Playdate Gather & Group Pose when Playdate Mode is ON!)
    if (xrInput.clapJustDetected && !heldItem && isPlaydateActive()) {
      audio.unlock();
      xrInput.pulseHaptics('left', 0.45, 50);
      xrInput.pulseHaptics('right', 0.45, 50);
      triggerGatherPose();
    } else {
      const activePteroSlot = getActiveSlotBySpecies('ptero_mini');
      if (activePteroSlot && activePteroSlot.brain.isHatchedAndReady()) {
        const pteroBrain = activePteroSlot.brain;
        if (xrInput.clapJustDetected && !heldItem) {
          audio.unlock();
          audio.playClapSound();
          xrInput.pulseHaptics('left', 0.45, 50);
          xrInput.pulseHaptics('right', 0.45, 50);
          pteroBrain.triggerClapRecall(
            roomWorld.playArea,
            { x: playerHeadWorld.x, z: playerHeadWorld.z },
            playerHeadWorld.y,
          );
        }
      }
    }

    const activePteroSlot = getActiveSlotBySpecies('ptero_mini');
    if (activePteroSlot && activePteroSlot.brain.isHatchedAndReady()) {
      const pteroBrain = activePteroSlot.brain;
      if (!heldItem && !pteroBrain.perchedOnHand && !quickRing.isVisible()) {
        const swipeHand = rightHand.updraftJustSwiped
          ? rightHand
          : leftHand.updraftJustSwiped
            ? leftHand
            : null;
        if (swipeHand) {
          audio.unlock();
          gimmicks.activate('thermal', getGimmickCtx());
          toys.spawnThermal(swipeHand.palmPos.x, swipeHand.palmPos.z, nestPos.y);
          if (isPlaydateActive()) {
            playdateDirector.tryFlybyPlayerJumpIn(activeMembers);
          }
          audio.playThermalWhoosh();
          xrInput.pulseHaptics(swipeHand.side, 0.35, 55);
          particles.burstSparkles(swipeHand.palmPos, [0x8ef5e8, 0xffe49e, 0xffffff], 14);
        }
      }
    }

    // 6.5 Falconry Hand-Perch & Two-Hand Shuttle Detection on BOTH Left & Right Open Steady Palms!
    if (activePteroSlot && activePteroSlot.brain.isHatchedAndReady() && !heldItem) {
      const pteroBrain = activePteroSlot.brain;
      const rightOffered = rightHand.tracked && rightHand.perchOfferHeld && !quickRing.isVisible();
      const leftOffered = leftHand.tracked && leftHand.perchOfferHeld && !quickRing.isVisible();

      const rightStim: HandPerchStimulus | null = rightOffered
        ? {
            side: 'right',
            offered: true,
            x: rightHand.perchPos.x,
            y: rightHand.perchPos.y,
            z: rightHand.perchPos.z,
            facingYaw: Math.atan2(
              playerHeadWorld.x - rightHand.perchPos.x,
              playerHeadWorld.z - rightHand.perchPos.z,
            ),
            handSpeed: rightHand.speed,
            handVelY: rightHand.velocity.y,
          }
        : null;

      const leftStim: HandPerchStimulus | null = leftOffered
        ? {
            side: 'left',
            offered: true,
            x: leftHand.perchPos.x,
            y: leftHand.perchPos.y,
            z: leftHand.perchPos.z,
            facingYaw: Math.atan2(
              playerHeadWorld.x - leftHand.perchPos.x,
              playerHeadWorld.z - leftHand.perchPos.z,
            ),
            handSpeed: leftHand.speed,
            handVelY: leftHand.velocity.y,
          }
        : null;

      pteroBrain.setHandPerchOffers(leftStim, rightStim);

      // Show pulsing golden-amber invite ring on offered palm(s) EXCEPT the hand already being perched on!
      const pteroIncoming = pteroBrain.state === 'APPROACH_HAND_PERCH';
      const perchPulse = pteroIncoming
        ? 1.0 + Math.sin(performance.now() * 0.008) * 0.16
        : 1.0 + Math.sin(performance.now() * 0.004) * 0.05;
      const perchOpacity = pteroIncoming ? 0.78 : 0.45;
      arRightPerchRing.visible = Boolean(
        rightStim && !(pteroBrain.perchedOnHand && pteroBrain.perchedHandSide === 'right'),
      );
      if (arRightPerchRing.visible && rightStim) {
        arRightPerchRing.position.set(rightStim.x, rightStim.y + 0.005, rightStim.z);
        arRightPerchRing.scale.setScalar(perchPulse);
        (arRightPerchRing.material as THREE.MeshBasicMaterial).opacity = perchOpacity;
      }
      arLeftPerchRing.visible = Boolean(
        leftStim && !(pteroBrain.perchedOnHand && pteroBrain.perchedHandSide === 'left'),
      );
      if (arLeftPerchRing.visible && leftStim) {
        arLeftPerchRing.position.set(leftStim.x, leftStim.y + 0.005, leftStim.z);
        arLeftPerchRing.scale.setScalar(perchPulse);
        (arLeftPerchRing.material as THREE.MeshBasicMaterial).opacity = perchOpacity;
      }
    } else {
      activePteroSlot?.brain.setHandPerchOffers(null, null);
      arRightPerchRing.visible = false;
      arLeftPerchRing.visible = false;
    }

    // 6B. Bare-Hand Vertical "Shield Palm" Play-Spar Offer (auto-routes to active Baby Triceratops!)
    const activeTrikeSlot = getActiveSlotBySpecies('trike_baby');
    if (
      activeTrikeSlot &&
      activeTrikeSlot.brain.isHatchedAndReady() &&
      !quickRing.isVisible() &&
      !toys.isFireflyActive()
    ) {
      const sparHand =
        rightHand.tracked && rightHand.sparOfferHeld
          ? rightHand
          : leftHand.tracked && leftHand.sparOfferHeld
            ? leftHand
            : null;
      if (sparHand) {
        activeTrikeSlot.brain.setSparOfferStimulus({
          offered: true,
          side: sparHand.side,
          x: sparHand.palmPos.x,
          y: sparHand.palmPos.y,
          z: sparHand.palmPos.z,
        });
        arSparShieldRing.visible = true;
        arSparShieldRing.position.set(sparHand.palmPos.x, sparHand.palmPos.y, sparHand.palmPos.z);
        arSparShieldRing.lookAt(activeTrikeSlot.brain.x, sparHand.palmPos.y, activeTrikeSlot.brain.z);
        const charging =
          activeTrikeSlot.brain.state === 'SPAR_PREP' || activeTrikeSlot.brain.state === 'SPAR_CHARGE';
        const sparPulse = charging
          ? 1.08 + Math.sin(performance.now() * 0.0072) * 0.14
          : 1.0 + Math.sin(performance.now() * 0.005) * 0.06;
        arSparShieldRing.scale.setScalar(sparPulse);
        arSparShieldRing.material.opacity = charging ? 0.85 : 0.52;
      } else {
        activeTrikeSlot.brain.setSparOfferStimulus(null);
        arSparShieldRing.visible = false;
      }
    } else {
      activeTrikeSlot?.brain.setSparOfferStimulus(null);
      arSparShieldRing.visible = false;
    }

    // 7. Pinching toward floor, couch, high shelf, or vertical wall with empty hand beckons/roosts/wall-clings!
    if (
      !nestHandledThisFrame &&
      rightHand.tracked &&
      rightHand.pinchJustStarted &&
      !quickRing.isVisible() &&
      !toys.isFireflyActive() &&
      !brain.perchedOnHand
    ) {
      raycaster.set(rightHand.rayOrigin, rightHand.rayDir);
      const targets = brain.isFlyingSpecies()
        ? roomWorld.getAerialRaycastTargets()
        : roomWorld.getSurfaceRaycastTargets();
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
        if (isPlaydateActive()) {
          playdateDirector.notifyLeaderMove(
            activeMembers,
            roster.activeSpeciesId,
            pt.x,
            pt.z,
            roomWorld.playArea,
          );
        }
        particles.burstSparkles(pt, [0x62d9cb, 0xfbbf24], 8);
        audio.playUiPop(1.12);
      }
    }
  };

  // ---- Resize & Tablet Orientation Change Handler ----
  const handleViewportResize = (): void => {
    if (isArActive) {
      lastXrFbWidth = 0;
      lastXrFbHeight = 0;
      return;
    }
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (menuShowcaseActive) {
      const isPortraitNow = isShowcasePortraitStacked(window.innerWidth, window.innerHeight);
      const orientationChanged = isPortraitNow !== lastMenuPortraitMode;
      frameMenuShowcaseCamera();
      scheduleShowcaseCameraReframe();
      if (orientationChanged) {
        syncPlaydateUi();
      }
    }
  };
  window.addEventListener('resize', handleViewportResize);
  window.screen?.orientation?.addEventListener?.('change', handleViewportResize);

  const scratchHeadBubblePos = new THREE.Vector3();

  const processCompanionEvents = (slot: CompanionSlot, events: readonly BrainEvent[]): void => {
    const sBrain = slot.brain;
    const sActor = slot.actor;
    const sCfg = getSpeciesConfig(slot.speciesId);
    const isLead = slot.speciesId === roster.activeSpeciesId;
    let caughtFishMidAirThisFrame = false;

    const celebrateHerdTierUp = (
      res: { tierUp: boolean; tier: 'curious_playmates' | 'best_buddies' | 'pack_family' },
      x: number,
      y: number,
      z: number,
    ): void => {
      if (!res.tierUp) return;
      audio.playHerdTierFanfare();
      scratchPos.set(x, y + 0.14, z);
      particles.burstGoldenHearts(scratchPos, 10);
      const tierLabel = getHerdFamiliarityLabel(res.tier);
      showBondToast(`💛 ${tierLabel}! Your dinos are closer friends!`, 3400, {
        tone: 'celebration',
        iconText: '🐾 💛 ✨',
      });
    };

    const isUnderTableMuffled = sBrain.state === 'UNDER_HIDE' || sBrain.state === 'UNDER_PEEK';
    const soundY = sBrain.y + sCfg.baseHeightMeters * 0.68;
    audio.withSpeciesAndPosition(slot.speciesId, sBrain.x, soundY, sBrain.z, isUnderTableMuffled, () => {
      for (const ev of events) {
        if (ev.type === 'egg_tap') {
          eggNest.onEggTap(ev.progress);
          audio.playEggTap(ev.progress);
          scratchPos.set(nestPos.x, nestPos.y + 0.16, nestPos.z);
          particles.burstSparkles(scratchPos, [0xffe37d, 0xf6eed4], 8);
        } else if (ev.type === 'egg_wiggle_invite') {
          eggNest.triggerEggInviteWiggle(ev.eggTaps / Math.max(1, sCfg.eggTapsToHatch));
          if (isLead && !menuShowcaseActive) {
            audio.playEggWigglePeep(ev.eggTaps);
          }
        } else if (ev.type === 'egg_hatch') {
          eggNest.triggerHatchPop();
          audio.playHatchPop();
          xrInput.pulseHaptics('left', 0.42, 70);
          xrInput.pulseHaptics('right', 0.42, 70);
          scratchPos.set(nestPos.x, nestPos.y + 0.18, nestPos.z);
          particles.burstGoldenHearts(scratchPos, 8);
          particles.burstSparkles(scratchPos, [0xffe37d, 0x45b7aa, 0xf6eed4, 0xefea9e], 26);
          persistActiveRoster();
          syncPlaydateUi();
          if (canActivatePlaydate(roster) && !isPlaydateActive()) {
            showBondToast('🎉 Hatched! Tap 🐾 Playdate to bring your dinos together!', 3600, {
              tone: 'celebration',
              iconText: '🎉 🐾 ✨',
            });
          }
        } else if (ev.type === 'chirp') {
          if (isLead || audio.canPlayBuddyChirp()) {
            audio.playChirp(ev.energy);
          }
        } else if (ev.type === 'happy_hop') {
          scratchPos.set(sBrain.x, sBrain.y + 0.32, sBrain.z);
          particles.burstHearts(scratchPos, 4);
          if (
            winterSeasonActive &&
            (isSantaWearable(sBrain.profile.equippedHat) ||
              isSantaWearable(sBrain.profile.equippedNeck) ||
              isSantaWearable(sBrain.profile.equippedFace))
          ) {
            audio.playSleighBellJingle(true);
          }
        } else if (ev.type === 'footstep') {
          if (isLead) audio.playFootstep();
        } else if (ev.type === 'wing_flap') {
          audio.playWingFlap(ev.intensity);
        } else if (ev.type === 'hand_perch_land') {
          audio.playHandPerchTouchdown();
          xrInput.pulseHaptics(ev.side, 0.38, 65);
          scratchPos.set(sBrain.x, sBrain.y + 0.04, sBrain.z);
          particles.burstSparkles(scratchPos, [0xf4c97a, 0xffe37d, 0xffffff], 12);
          persistActiveRoster();
        } else if (ev.type === 'hand_shuttle_land') {
          audio.playHandPerchTouchdown();
          xrInput.pulseHaptics(ev.side, 0.55, 85);
          scratchPos.set(sBrain.x, sBrain.y + 0.08, sBrain.z);
          particles.burstGoldenHearts(scratchPos, 6);
          particles.burstSparkles(scratchPos, [0x62d9cb, 0xf4c97a, 0xffffff], 18);
          persistActiveRoster();
        } else if (ev.type === 'hand_perch_takeoff') {
          audio.playWingFlap(0.95);
          xrInput.pulseHaptics('right', 0.42, 50);
        } else if (ev.type === 'air_fish_catch') {
          caughtFishMidAirThisFrame = true;
          audio.playFishCatchSnap();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0xa6f0ff, 0xe8fbff, 0x62d9cb, 0xffe37d], 26);
          xrInput.pulseHaptics('right', 0.48, 70);
        } else if (ev.type === 'thermal_barrel_roll') {
          audio.playBarrelRollTrill();
          scratchPos.set(sBrain.x, sBrain.y + 0.14, sBrain.z);
          particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 24);
          persistActiveRoster();
        } else if (ev.type === 'clap_recall_shriek') {
          audio.playClapRecallShriek();
          scratchPos.set(sBrain.x, sBrain.y + 0.18, sBrain.z);
          particles.burstSparkles(scratchPos, [0xf4c97a, 0xffe37d, 0xffffff], 14);
        } else if (ev.type === 'hoop_pass') {
          toys.markHoopPassed(ev.hoopId);
          if (!toys.hasActiveHoops()) {
            gimmicks.recordUse('sky_hoops', getGimmickCtx(), 3);
          }
          audio.playHoopWhooshChime(ev.combo);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 24);
          xrInput.pulseHaptics('right', 0.45, 65);
          persistActiveRoster();
        } else if (ev.type === 'treasure_pickup') {
          toys.setTreasureCarriedByTalons(true);
          audio.playTreasureGlint();
          sActor.getTalonWorldPosition(scratchPos);
          particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 16);
        } else if (ev.type === 'treasure_deliver') {
          let deliverX = ev.x;
          let deliverZ = ev.z;
          if (!ev.toHand && isPlaydateActive()) {
            const buddyGift = playdateDirector.pickAmberBuddyTarget(
              activeMembers,
              slot.speciesId,
              roomWorld.playArea,
            );
            if (buddyGift) {
              deliverX = buddyGift.x;
              deliverZ = buddyGift.z;
              const buddySlot = getActiveSlotBySpecies(buddyGift.partnerId);
              buddySlot?.brain.awardBuddyBonus(6, true);
            }
          }
          toys.deliverTreasureAt(deliverX, ev.y, deliverZ, ev.toHand);
          gimmicks.enterRest('amber_treasure');
          audio.playTreasureDeliverChime();
          scratchPos.set(deliverX, ev.y, deliverZ);
          particles.burstGoldenHearts(scratchPos, 5);
          particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0x7ef2e4, 0xffffff], 22);
          xrInput.pulseHaptics('right', 0.5, 75);
          persistActiveRoster();
        } else if (ev.type === 'groom_preen') {
          if (ev.zone === 'frill' || ev.zone === 'horns') {
            audio.playFrillPurrRumble(ev.zone);
          } else if (ev.zone === 'dome' || ev.zone === 'long_neck') {
            audio.playBrachioNeckHug();
          } else {
            audio.playAvianPreenTrill(ev.zone);
          }
          sActor.getHeadWorldPosition(scratchPos);
          scratchPos.y += 0.04;
          particles.burstSparkles(
            scratchPos,
            ev.zone === 'frill' || ev.zone === 'horns'
              ? [0xd86e46, 0xf0c975, 0xffffff]
              : ev.zone === 'dome' || ev.zone === 'long_neck'
                ? [0x6da6f2, 0xa78bfa, 0xffe37d, 0xffffff]
                : [0xf4c97a, 0xffe49e, 0xffffff],
            10,
          );
          particles.burstHearts(scratchPos, 4);
          persistActiveRoster();
        } else if (ev.type === 'spar_paw_scrape') {
          audio.playSparPawScrape();
          scratchPos.set(sBrain.x, sBrain.y + 0.04, sBrain.z);
          particles.burstDustPuffs(scratchPos, 6, 0xe6c391);
        } else if (ev.type === 'spar_boop_hit') {
          audio.playSparBoop();
          audio.playChirp(0.95);
          xrInput.pulseHaptics(ev.side, 0.72, 95);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0xf0c975, 0xd86e46, 0xffffff], 22);
          particles.burstHearts(scratchPos, 5);
          showBondToast('🛡️ BOOP! Play-Spar!', 1800, {
            tone: 'action',
            iconText: '🛡️ 🦕 💥',
          });
          persistActiveRoster();
        } else if (ev.type === 'melon_nudge') {
          toys.nudgeMelon(ev.dirX, ev.dirZ);
          audio.playMelonRollNudge();
          if (isPlaydateActive()) {
            playdateDirector.notifyMelonBowlingStart(activeMembers, slot.speciesId, ev.x, ev.z);
          }
          scratchPos.set(ev.x, ev.y + 0.06, ev.z);
          particles.burstSparkles(scratchPos, [0x8ce076, 0xf0c975, 0xffffff], 14);
          persistActiveRoster();
        } else if (ev.type === 'melon_strike') {
          audio.playBowlingBlocksClatter(ev.pinsKnocked);
          scratchPos.set(ev.x, ev.y + 0.1, ev.z);
          particles.burstSparkles(
            scratchPos,
            ev.pinsKnocked >= 3 ? [0xffd84d, 0x8ce076, 0xd86e46, 0xffffff] : [0x8ce076, 0xf0c975],
            ev.pinsKnocked >= 3 ? 28 : 16,
          );
          showBondToast(
            ev.pinsKnocked >= 3
              ? '🎳 STRIKE!! All 3 Blocks Down!'
              : `🎳 Knocked ${ev.pinsKnocked} block${ev.pinsKnocked > 1 ? 's' : ''}!`,
            2200,
            {
              tone: ev.pinsKnocked >= 3 ? 'celebration' : 'action',
              iconText:
                ev.pinsKnocked >= 3
                  ? '🎳 💥 ✨'
                  : `${'🎳'.repeat(Math.min(3, Math.max(1, ev.pinsKnocked)))} ✨`,
            },
          );
          persistActiveRoster();
        } else if (ev.type === 'bubble_pop') {
          const popped = bubbleSim.popById(ev.bubbleId, false, slot.speciesId);
          if (popped) {
            popBubbleWithJuice(popped, ev.streak);
          } else {
            scratchPos.set(ev.x, ev.y, ev.z);
            particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, 12);
            audio.playBubblePop('medium', ev.streak);
          }
          persistActiveRoster();
        } else if (ev.type === 'thought_fulfilled') {
          slot.thoughtBubble.triggerFulfilledPop();
          audio.playThoughtFulfilledChime();
          sActor.getHeadWorldPosition(scratchPos);
          scratchPos.y += 0.12;
          particles.burstGoldenHearts(scratchPos, 7);
          particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0x9bf6ff], 14);
        } else if (ev.type === 'buddy_greet_chirp') {
          if (audio.canPlayBuddyChirp()) {
            audio.playChirp(0.85);
          }
          const herdRes = recordHerdCoopMoment(roster, slot.speciesId, ev.partnerId);
          celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstHearts(scratchPos, 5);
          persistActiveRoster();
        } else if (ev.type === 'buddy_spar_boop') {
          audio.playSparBoop();
          const herdRes = recordHerdCoopMoment(roster, slot.speciesId, ev.partnerId);
          celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstGoldenHearts(scratchPos, 6);
          particles.burstSparkles(scratchPos, [0xffd84d, 0xd86e46, 0x62d9cb, 0xffffff], 14);
        } else if (ev.type === 'buddy_ball_pass') {
          sActor.getMouthWorldPosition(scratchPos);
          gimmicks.activate('fetch_ball', getGimmickCtx(), { phase: 'active' });
          toys.launchBuddyPassBall(
            scratchPos.x,
            roomWorld.playArea.floorY,
            scratchPos.z,
            ev.toX,
            ev.toZ,
            ev.passStyle,
          );
          const rally = Math.max(1, playdateDirector.getBallPassRallyCount());
          audio.playPassBounceChime(rally);
          particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 14);
          const herdRes = recordHerdCoopMoment(roster, slot.speciesId, ev.receiverId);
          celebrateHerdTierUp(herdRes, scratchPos.x, scratchPos.y + 0.15, scratchPos.z);
          const recvCfg = getSpeciesConfig(ev.receiverId);
          showBondToast(`🎾 Dino Pass x${rally}! Over to ${recvCfg.shortName}!`, 1800, {
            tone: 'action',
            iconText: `🎾 ${speciesEmoji(slot.speciesId)} ${speciesEmoji(ev.receiverId)}`,
          });
          persistActiveRoster();
        } else if (ev.type === 'buddy_sky_boop_connect') {
          audio.playSkyBoopDuet();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstGoldenHearts(scratchPos, 8);
          particles.burstSparkles(scratchPos, [0x7aa4f0, 0xf5c84b, 0xffffff], 16);
          const herdRes = recordHerdCoopMoment(roster, slot.speciesId, ev.partnerId);
          celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
          showBondToast('🦒🦅 Sky-High Nose Boop!!', 2200, { tone: 'celebration', iconText: '🦒 🦅 💛' });
          persistActiveRoster();
        } else if (ev.type === 'buddy_spar_highfive') {
          audio.playHighFiveSlap();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstGoldenHearts(scratchPos, 8);
          particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xd86e46, 0xffffff], 18);
          const herdRes = recordHerdCoopMoment(roster, slot.speciesId, ev.partnerId);
          celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
          showBondToast('🙌 3-Way Play-Spar High-Five!!', 2200, {
            tone: 'celebration',
            iconText: '🙌 🦖 🦕',
          });
          persistActiveRoster();
        } else if (ev.type === 'buddy_flyby_turbo') {
          audio.playThermalWhoosh();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0x7ef2e4, 0xffe37d, 0xffffff], 22);
          showBondToast('🦅 Turbo Flyby Barrel-Roll!!', 2100, { tone: 'celebration', iconText: '🦅 🌪️ ✨' });
          persistActiveRoster();
        } else if (ev.type === 'buddy_band_riff') {
          if (ev.isSolo) {
            audio.withWorldSource(ev.x, ev.y, ev.z, false, () => {
              audio.playBandSpeciesRiff(slot.speciesId, ev.beatIndex, true);
            });
          } else if (!bandJamMusicActive) {
            audio.withWorldSource(ev.x, ev.y, ev.z, false, () => {
              audio.playBandSpeciesRiff(slot.speciesId, ev.beatIndex, false);
            });
          }
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstMusicalNotes(scratchPos, ev.isSolo ? 7 : 3, true);
          if (slot.speciesId === 'brachio_baby') {
            toys.spawnStompRipple(sBrain.x, roomWorld.playArea.floorY, sBrain.z);
          }
        } else if (ev.type === 'slow_pet_lullaby') {
          audio.playLullabyHum();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0xffe37d, 0xa78bfa, 0xffffff], 14);
          particles.burstGoldenHearts(scratchPos, 6);
          if (isPlaydateActive()) {
            playdateDirector.syncNapOffsets(activeMembers);
            playdateDirector.notifyContagiousYawn(activeMembers, slot.speciesId, true);
          }
          sBrain.toggleNap(roomWorld.playArea);
          showBondToast(
            isPlaydateActive()
              ? '🌙 Slow-Pet Lullaby… Cuddle-Pile Nap time!'
              : `🌙 Slow-Pet Lullaby… ${getPetDisplayName(sBrain.profile, true)} is drifting to sleep!`,
            2600,
            { tone: 'celebration', iconText: '🌙 🐾 💛' },
          );
          persistActiveRoster();
        } else if (ev.type === 'fast_tickle_giggle') {
          if (isPlaydateActive()) {
            const giggled = playdateDirector.notifyFastTickleGiggle(activeMembers, slot.speciesId);
            if (giggled > 0) {
              scratchPos.set(ev.x, ev.y, ev.z);
              particles.burstHearts(scratchPos, 7);
              showBondToast('😂 Contagious Tickle Giggles!!', 1900, {
                tone: 'celebration',
                iconText: '😂 🐾 💛',
              });
            }
          }
        } else if (ev.type === 'snow_brain_freeze') {
          snowballSim.popSnowball(ev.snowballId, { big: false, floorY: roomWorld.playArea.floorY });
          audio.playChomp(true);
          audio.playBrainFreezeShiver();
          scratchPos.set(ev.x, ev.y + 0.08, ev.z);
          particles.burstSnowFlurry(scratchPos, 14, false);
          showBondToast('🥶 BRAIN FREEZE!!', 1900, { tone: 'action', iconText: '🥶 ❄️' });
          persistActiveRoster();
        } else if (ev.type === 'snow_neck_catch') {
          snowballSim.popSnowball(ev.snowballId, { big: false, floorY: roomWorld.playArea.floorY });
          audio.playSnowPoof(false);
          audio.playBrachioPeekOrPuff(false);
          scratchPos.set(ev.x, ev.y + 0.08, ev.z);
          particles.burstSnowFlurry(scratchPos, 16, false);
          showBondToast('❄️ Frosty Neck Ring!!', 1900, { tone: 'action', iconText: '❄️ 🦕' });
          persistActiveRoster();
        } else if (ev.type === 'snow_frost_sneeze') {
          audio.playSneezeBlast();
          audio.playSnowPoof(false);
          sActor.getMouthWorldPosition(scratchPos);
          sActor.getForwardDirection(scratchDir);
          particles.burstFrostSneeze(scratchPos, scratchDir);
          if (ev.flingBack) {
            // T-Rex sneezes a playful snowball right back toward the player!
            scratchVel.set(playerHeadWorld.x - scratchPos.x, 0, playerHeadWorld.z - scratchPos.z);
            const dist = Math.max(0.6, Math.hypot(scratchVel.x, scratchVel.z));
            const ft = Math.min(0.75, Math.max(0.38, dist / 2.6));
            scratchVel.x /= ft;
            scratchVel.z /= ft;
            scratchVel.y = (playerHeadWorld.y - 0.1 - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
            snowballSim.throwSnowball(
              scratchPos.x,
              scratchPos.y,
              scratchPos.z,
              scratchVel.x,
              scratchVel.y,
              scratchVel.z,
              { owner: 'dino', sourceSpecies: slot.speciesId, canBuildSnowman: false },
            );
            audio.playSnowFling();
          }
          persistActiveRoster();
        } else if (ev.type === 'snow_kick') {
          snowballSim.kickSnowballToward(ev.snowballId, ev.targetX, ev.targetY, ev.targetZ, slot.speciesId);
          audio.playSnowFling();
          audio.playChirp(0.95);
          scratchPos.set(ev.x, ev.y + 0.06, ev.z);
          particles.burstSnowFlurry(scratchPos, 12, false);
          showBondToast('❄️ Snowball Fight! Incoming!!', 1800, {
            tone: 'action',
            iconText: '❄️ 🦖 💨',
          });
          persistActiveRoster();
        } else if (ev.type === 'snow_trike_push') {
          snowballSim.pushSnowballGrowing(ev.snowballId, ev.dirX, ev.dirZ, 1.72);
          audio.playSparBoop();
          audio.playSnowCrunchRoll();
          scratchPos.set(ev.x, ev.y + 0.06, ev.z);
          particles.burstSnowFlurry(scratchPos, 14, false);
          showBondToast('🦕 Giant Growing Snowball Roll!!', 2000, {
            tone: 'action',
            iconText: '🦕 ❄️ ⛄',
          });
          persistActiveRoster();
        } else if (ev.type === 'snow_horn_fling') {
          sActor.getHeadWorldPosition(scratchPos);
          scratchVel.set(ev.targetX - scratchPos.x, 0, ev.targetZ - scratchPos.z);
          const dist = Math.max(0.6, Math.hypot(scratchVel.x, scratchVel.z));
          const ft = Math.min(0.75, Math.max(0.38, dist / 2.8));
          scratchVel.x /= ft;
          scratchVel.z /= ft;
          scratchVel.y = (ev.targetY - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
          snowballSim.throwSnowball(
            scratchPos.x,
            scratchPos.y + 0.08,
            scratchPos.z,
            scratchVel.x,
            scratchVel.y,
            scratchVel.z,
            { owner: 'dino', sourceSpecies: slot.speciesId, canBuildSnowman: false },
          );
          audio.playSnowFling();
          audio.playChirp(0.92);
          particles.burstSnowFlurry(scratchPos, 14, false);
          showBondToast('🦕 Horn-Kebab FLING!! ❄️', 1900, {
            tone: 'action',
            iconText: '🦕 ❄️ 💨',
          });
          persistActiveRoster();
        } else if (ev.type === 'snow_bomber_grab') {
          snowballSim.attachToTalons(ev.snowballId, slot.speciesId);
          audio.playSnowCrunchRoll();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSnowFlurry(scratchPos, 10, false);
          showBondToast('🦅 Snowball Bomber taking off!! ❄️', 2000, {
            tone: 'action',
            iconText: '🦅 ❄️ ☁️',
          });
        } else if (ev.type === 'snow_bomber_drop') {
          snowballSim.dropFromTalons(slot.speciesId, ev.vx, ev.vz);
          if (isPlaydateActive()) {
            playdateDirector.advanceSnowBomberTarget(activeMembers.length);
          }
          audio.playSnowFling();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSnowFlurry(scratchPos, 12, false);
          persistActiveRoster();
        } else if (ev.type === 'snow_air_shred') {
          snowballSim.popSnowball(ev.snowballId, {
            big: true,
            fromShred: true,
            floorY: roomWorld.playArea.floorY,
          });
          audio.playSnowPoof(true);
          audio.playSleighBellJingle(true);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSnowCurtain(scratchPos);
          showBondToast('🦅 Mid-Air Snow Shred!! ✨❄️', 2100, {
            tone: 'action',
            iconText: '🦅 ❄️ ✨',
          });
          persistActiveRoster();
        } else if (ev.type === 'snowman_smash_impact') {
          snowballSim.smashSnowman(slot.speciesId);
          audio.playSnowmanSmash();
          xrInput.pulseHaptics('left', 0.45, 75);
          xrInput.pulseHaptics('right', 0.45, 75);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSnowmanExplosion(scratchPos);
          showBondToast('☃️💥 SNOWMAN SMASH!!', 2400, { tone: 'action', iconText: '☃️ 💥' });
          persistActiveRoster();
        } else if (ev.type === 'snow_buddy_shake') {
          audio.playGiggle();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSnowFlurry(scratchPos, 12, false);
          showBondToast('❄️ Snow Shake-Off!!', 1900, { tone: 'action', iconText: '❄️ ✨' });
          persistActiveRoster();
        } else if (ev.type === 'buddy_highfive_connect') {
          audio.playHighFiveSlap();
          const herdRes = recordHerdCoopMoment(roster, slot.speciesId, ev.partnerId);
          celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstGoldenHearts(scratchPos, 7);
          particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0x62d9cb, 0xffffff], 14);
          persistActiveRoster();
        } else if (ev.type === 'buddy_pose_ready') {
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0xffd84d, 0x9bf6ff, 0xff9ec4, 0xffffff], 14);
          persistActiveRoster();
        } else if (ev.type === 'high_roost_land') {
          audio.playHighRoostLand();
          scratchPos.set(sBrain.x, sBrain.y + 0.04, sBrain.z);
          particles.burstDustPuffs(scratchPos, 6, 0xf4e3c2);
          persistActiveRoster();
        } else if (ev.type === 'wall_cling_grab') {
          audio.playWallClawCling();
          scratchPos.set(sBrain.x, sBrain.y + 0.14, sBrain.z);
          particles.burstDustPuffs(scratchPos, 6, 0xe8dff0);
          xrInput.pulseHaptics('right', 0.3, 45);
          persistActiveRoster();
        } else if (ev.type === 'wall_cling_release') {
          audio.playWingFlap(0.85);
        } else if (ev.type === 'pet_purr') {
          audio.playPurr(slot.lastSnapshot?.boutProgress01 ?? 0);
          sActor.getHeadWorldPosition(scratchPos);
          scratchPos.y += 0.06;
          particles.burstHearts(scratchPos, 5);
          persistActiveRoster();
        } else if (ev.type === 'tickle_giggle') {
          audio.playGiggle();
          sActor.getHeadWorldPosition(scratchPos);
          particles.burstHearts(scratchPos, 6);
          persistActiveRoster();
        } else if (ev.type === 'treat_consumed') {
          if (caughtFishMidAirThisFrame) {
            // Mid-air fish catch: flash the silvery bitten tail-half wiggling out of Ptero's beak before gulp!
            toys.startMidAirFishSwallow(ev.treatId, slot.speciesId);
          } else {
            // Phased eating: claim treat so it stays visible through Bite #1 -> Bite #2 -> Final Gulp!
            const keepHeld = Boolean(
              ev.wasHeld &&
              heldItem &&
              heldItem.kind !== 'ball' &&
              heldItem.kind !== 'bubbles' &&
              heldItem.kind !== 'snowball',
            );
            toys.claimTreatForEating(ev.treatId, slot.speciesId, keepHeld);
          }
          if (isPlaydateActive()) {
            playdateDirector.notifyTreatEaten(activeMembers, slot.speciesId, toys.getActiveTreatCount() > 0);
          }
          persistActiveRoster();
        } else if (ev.type === 'treat_bite') {
          sActor.getMouthWorldPosition(scratchPos);
          sActor.getForwardDirection(scratchDir);
          audio.playTreatBite(ev.treat, ev.biteIndex, ev.totalBites, ev.slowChew);
          particles.burstFoodCrumbs(scratchPos, ev.treat, scratchDir, ev.isFinalBite ? 11 : 8);

          const isHoldingTreat =
            heldItem &&
            heldItem.kind !== 'ball' &&
            heldItem.kind !== 'bubbles' &&
            heldItem.kind !== 'snowball';

          if (ev.treat === 'pepper') {
            // Cheeky tip-bite: reveal fiery orange core & glowing seeds for the 0.33s realization beat before SNEEZING!
            toys.advanceTreatBite(ev.treatId, 1, !isHoldingTreat);
            particles.burstSparkles(scratchPos, [0xff5722, 0xffd166], 10);
            if (isHoldingTreat && heldItem) {
              xrInput.pulseHaptics(heldItem.side, 0.36, 48);
            }
          } else if (ev.isFinalBite) {
            // Final chomp vanishes the last tiny morsel right as jaws snap shut!
            toys.consumeTreat(ev.treatId);
            if (toys.getActiveTreatCount() === 0) {
              gimmicks.recordUse('treat', getGimmickCtx(), 4);
            }
            particles.burstSparkles(
              scratchPos,
              ev.treat === 'fern' || ev.treat === 'leaf_branch'
                ? [0x45b85a, 0x8ce06c, 0xffe37d]
                : [0xffe37d, 0x62d9cb, 0xff9ec4],
              10,
            );
            if (isHoldingTreat && heldItem) {
              xrInput.pulseHaptics(heldItem.side, 0.44, 58);
              heldItem = null;
            }
          } else {
            // Intermediate bite: switch to sculpted half-eaten / last-morsel mesh + elastic bite bounce!
            toys.advanceTreatBite(ev.treatId, ev.biteIndex, !isHoldingTreat);
            if (isHoldingTreat && heldItem) {
              xrInput.pulseHaptics(heldItem.side, 0.28, 36);
            }
          }
        } else if (ev.type === 'treat_gulp') {
          audio.playGulp(ev.slowChew);
          sActor.getHeadWorldPosition(scratchPos);
          scratchPos.y += 0.05;
          particles.burstHearts(scratchPos, ev.slowChew ? 4 : 3);
        } else if (ev.type === 'treat_eat_finished') {
          toys.finishEatenTreatsBy(slot.speciesId, false);
          if (ev.treat === 'pepper' && heldItem && heldItem.kind === 'pepper') {
            heldItem = null;
          }
        } else if (ev.type === 'sneeze_inhale') {
          audio.playSneezeInhale();
        } else if (ev.type === 'sneeze_blast') {
          audio.playSneezeBlast();
          xrInput.pulseHaptics('right', 0.36, 55);
          sActor.getMouthWorldPosition(scratchPos);
          sActor.getForwardDirection(scratchDir);
          particles.burstSneezePuff(scratchPos, scratchDir);
          if (isPlaydateActive()) {
            playdateDirector.notifyPepperSneeze(activeMembers, slot.speciesId);
          }
        } else if (ev.type === 'ball_pickup') {
          toys.setBallCarriedByDino(true);
          audio.playBallCatchYip();
          if (isPlaydateActive()) {
            const passPick = playdateDirector.pickBallPassReceiver(activeMembers, slot.speciesId);
            if (passPick) {
              sBrain.startBuddyPass(
                passPick.receiver.speciesId,
                passPick.receiver.brain.x,
                passPick.receiver.brain.z,
              );
              // Joyful receive-pass anticipation: receiver turns toward passer & cheers during the 0.42s wind-up!
              passPick.receiver.brain.startBuddyCheer(sBrain.x, sBrain.z, 0.42, slot.speciesId);
              const recvSlot = companions.get(passPick.receiver.speciesId);
              recvSlot?.actor.triggerMoodCheer();
            }
          }
        } else if (ev.type === 'ball_drop') {
          toys.dropBallAt(ev.x, roomWorld.playArea.floorY, ev.z);
          gimmicks.enterRest('fetch_ball');
          audio.playBallDropPlop();
          if (isPlaydateActive()) {
            playdateDirector.notifyBallReturned(activeMembers, slot.speciesId);
          }
          persistActiveRoster();
        } else if (ev.type === 'firefly_pounce') {
          toys.getFireflyPosition(scratchPos);
          particles.burstSparkles(scratchPos, [0xffe97d, 0x62d9cb, 0xffffff], 16);
          toys.nudgeFireflyPlayfully(roomWorld.playArea);
          audio.playFireflyChime();
          persistActiveRoster();
        } else if (ev.type === 'hop_jump') {
          audio.playHopBoing(ev.direction === 'up');
          scratchPos.set(sBrain.x, sBrain.y + 0.05, sBrain.z);
          particles.burstDustPuffs(scratchPos, 6, 0xe7dec8);
        } else if (ev.type === 'hop_land') {
          audio.playFootstep();
          scratchPos.set(sBrain.x, sBrain.y + 0.03, sBrain.z);
          particles.burstDustPuffs(scratchPos, 6, 0xe7dec8);
          if (livingRoomActor.root.visible && sBrain.y > 0.25 && sBrain.z < -1.0) {
            livingRoomController.triggerSympatheticPillowBounce();
          }
          persistActiveRoster();
        } else if (ev.type === 'hide_duck_in') {
          audio.playSneakyGiggle();
          scratchPos.set(ev.x, ev.y + 0.04, ev.z);
          particles.burstDustPuffs(scratchPos, 6, 0xd8c8f5);
        } else if (ev.type === 'hide_rustle_giggle') {
          if (isLead) audio.playSneakyGiggle();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstDustPuffs(scratchPos, 4, 0xd8c8f5);
        } else if (ev.type === 'perch_locator_chirp') {
          if (isLead || audio.canPlayBuddyChirp()) audio.playChirp(0.76);
        } else if (ev.type === 'target_unreachable') {
          audio.playConfusedQuestion();
          sActor.getHeadWorldPosition(scratchPos);
          particles.burstQuestionMarks(scratchPos, 2);
        } else if (ev.type === 'desire_started') {
          if (isLead) {
            audio.playDesireChime();
          }
        } else if (ev.type === 'quirk_emerged') {
          const qLabel = getPersonalityQuirkLabel(ev.quirk);
          audio.playWaveHello();
          sActor.getHeadWorldPosition(scratchPos);
          particles.burstGoldenHearts(scratchPos, 8);
          if (qLabel) {
            showBondToast(`✨ ${getPetDisplayName(sBrain.profile, true)} is a ${qLabel}!`, 3200, {
              tone: 'celebration',
              iconText: '✨ 💛',
            });
          }
        } else if (ev.type === 'hide_peek_out') {
          audio.playChirp(0.76);
          scratchPos.set(ev.x, ev.y + 0.08, ev.z);
          particles.burstSparkles(scratchPos, [0xa78bfa, 0xffe37d, 0xffffff], 8);
        } else if (ev.type === 'hide_peekaboo_pounce') {
          audio.playPeekabooPop();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0x62d9cb, 0xa78bfa, 0xffe37d, 0xffffff], 22);
          showBondToast('🙈 Peek-a-BOO!!', 2000, { tone: 'action', iconText: '🙈 👀 ✨' });
          persistActiveRoster();
        } else if (ev.type === 'trick_start') {
          sActor.getHeadWorldPosition(scratchPos);
          if (ev.trick === 'trick_rawr') {
            audio.playTinyRawr();
            particles.burstSparkles(scratchPos, [0xff8c42, 0xffd166, 0x62d9cb], 16);
          } else if (ev.trick === 'trick_spin') {
            audio.playSpinWhoosh();
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
          } else if (ev.trick === 'curious_tilt') {
            audio.playCuriousTilt();
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xf4eead], 8);
          } else if (ev.trick === 'yawn_stretch') {
            audio.playCozyYawn();
            particles.burstDustPuffs(scratchPos, 5, 0xf4eead);
            if (isPlaydateActive()) {
              playdateDirector.notifyContagiousYawn(activeMembers, slot.speciesId, false);
            }
          } else if (ev.trick === 'happy_dance') {
            audio.playDanceBeat();
            particles.burstMusicalNotes(scratchPos, 4, true);
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xffd166, 0xff9ec4, 0xffffff], 14);
          } else if (ev.trick === 'shy_peek') {
            audio.playPeekABoo();
            particles.burstHearts(scratchPos, 6);
          } else if (ev.trick === 'trick_serenade') {
            const partIdx = (activeSlots.findIndex((s) => s.speciesId === slot.speciesId) % 3) as 0 | 1 | 2;
            audio.playDinoSerenade(partIdx);
            particles.burstMusicalNotes(scratchPos, 8, true);
            if (isLead) {
              showBondToast(
                isPlaydateActive()
                  ? '🎵🎶 Dino 3-Part Harmony Chorus!!'
                  : `🎵 ${getPetDisplayName(sBrain.profile, true)} is singing a serenade!`,
                2400,
                {
                  tone: 'celebration',
                  iconText: isPlaydateActive() ? '🎵 🎶 🐾' : '🎵 🎶 ✨',
                },
              );
            }
          } else {
            audio.playHighFiveSlap();
            particles.burstHearts(scratchPos, 7);
          }
          persistActiveRoster();
        } else if (ev.type === 'surprise_emote') {
          sActor.getHeadWorldPosition(scratchPos);
          if (ev.emote === 'wave_hello') {
            audio.playWaveHello();
            particles.burstHearts(scratchPos, 6);
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
          } else if (ev.emote === 'silly_wiggle') {
            audio.playSillyWiggle();
            particles.burstSparkles(scratchPos, [0xff9ec4, 0xffd166, 0x62d9cb, 0xa78bfa], 18);
          } else if (ev.emote === 'playful_bow') {
            audio.playPlayfulBow();
            particles.burstSparkles(scratchPos, [0xffe37d, 0xf4c97a, 0xffffff], 16);
          } else {
            audio.playTailChase();
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xffd166, 0xff9ec4], 15);
          }
        } else if (ev.type === 'xylophone_note') {
          gimmicks.touchActivity('xylophone');
          toys.strikeXylophoneBar(ev.barIndex);
        } else if (ev.type === 'welcome_gift_start') {
          gimmicks.activate('welcome_gift', getGimmickCtx(), { phase: 'active', uses: 1 });
          toys.showWelcomeGiftCarried(ev.giftKind, sBrain.isFlyingSpecies());
        } else if (ev.type === 'welcome_gift_deliver') {
          toys.dropWelcomeGiftAt(ev.x, ev.y, ev.z);
          audio.playWelcomeGiftDrop();
          scratchPos.set(ev.x, ev.y + 0.08, ev.z);
          particles.burstGoldenHearts(scratchPos, 10);
          particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 18);
          showBondToast(
            `🎁 ${getPetDisplayName(sBrain.profile, true)} brought you a welcome-home gift!`,
            3200,
            { tone: 'celebration', iconText: '🎁 💛 ✨' },
          );
          persistActiveRoster();
        } else if (ev.type === 'brachio_table_peek') {
          audio.playBrachioPeekOrPuff(false);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0x6da6f2, 0xa78bfa, 0xffe37d], 14);
        } else if (ev.type === 'brachio_ring_catch') {
          gimmicks.recordUse('flower_ring', getGimmickCtx());
          audio.playBrachioRingCatch(ev.stackCount);
          xrInput.pulseHaptics('right', 0.4, 55);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 14 + ev.stackCount * 4);
          showBondToast(`⭕ Ring Catch! (${ev.stackCount}/3)`, 2200, {
            tone: 'action',
            iconText: `${'⭕'.repeat(Math.min(3, Math.max(1, ev.stackCount)))} ✨`,
          });
          persistActiveRoster();
        } else if (ev.type === 'tug_bite') {
          sActor.getMouthWorldPosition(scratchTugMouth);
          if (!ev.isBuddyTug) {
            gimmicks.activate('tug_rope', getGimmickCtx(), { phase: 'active' });
            toys.startTugPlayerPull(scratchTugMouth);
          }
          audio.playTugBite();
          xrInput.pulseHaptics('right', 0.48, 60);
          particles.burstSparkles(scratchTugMouth, [0xeb654b, 0xe6b56a, 0x42beb0], 14);
          if (isPlaydateActive()) {
            playdateDirector.notifyTugStart(activeMembers, slot.speciesId, sBrain.x, sBrain.z);
          }
        } else if (ev.type === 'tug_skid_dust') {
          scratchPos.set(ev.x, ev.y + 0.03, ev.z);
          particles.burstDustPuffs(scratchPos, 5);
        } else if (ev.type === 'tug_tumble_plop') {
          audio.playTugTumblePlop();
          scratchPos.set(ev.x, ev.y + 0.05, ev.z);
          particles.burstDustPuffs(scratchPos, 11);
          particles.burstSparkles(scratchPos, [0xffe37d, 0xeb654b, 0x62d9cb], 14);
          if (isPlaydateActive()) {
            playdateDirector.notifyTugTumble(activeMembers, slot.speciesId, ev.x, ev.z);
          }
        } else if (ev.type === 'tug_pop_win') {
          audio.playTugPopBoing();
          xrInput.pulseHaptics('right', 0.55, 70);
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstGoldenHearts(scratchPos, 6);
          particles.burstSparkles(scratchPos, [0xeb654b, 0xffe37d, 0x42beb0, 0xffffff], 22);
          showBondToast('🪢 BOING! You tugged it free!', 2300, {
            tone: 'celebration',
            iconText: '🪢 🦖 ✨',
          });
          persistActiveRoster();
        } else if (ev.type === 'tug_floor_pickup') {
          sActor.getMouthWorldPosition(scratchTugMouth);
          toys.startTugRexCarry(scratchTugMouth);
          audio.playTugBite();
        } else if (ev.type === 'tug_drop') {
          scratchPos.set(ev.x, ev.y, ev.z);
          toys.placeTugOnFloor(scratchPos, nestPos.y, sBrain.yaw);
          gimmicks.enterRest('tug_rope', { allowAutonomousTrigger: false });
          audio.playUiPop(0.95);
          particles.burstSparkles(scratchPos, [0xe6b56a, 0x42beb0], 8);
        } else if (ev.type === 'brachio_ring_shake') {
          audio.playBrachioRingShake();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstGoldenHearts(scratchPos, 8);
          particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b, 0xa78bfa], 24);
          showBondToast(`🌈 3-Ring Shake Celebration!!`, 2600, { tone: 'celebration', iconText: '🌈 ⭕ ✨' });
        } else if (ev.type === 'brachio_neck_hug') {
          audio.playBrachioNeckHug();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstHearts(scratchPos, 10);
        } else if (ev.type === 'brachio_stomp_beat') {
          audio.playBrachioStompBeat(ev.beat);
          xrInput.pulseHaptics('left', 0.28, 40);
          xrInput.pulseHaptics('right', 0.28, 40);
          toys.spawnStompRipple(ev.x, ev.y, ev.z);
          if (livingRoomActor.root.visible) {
            livingRoomController.triggerSympatheticPillowBounce();
          }
          scratchPos.set(ev.x, ev.y + 0.08, ev.z);
          particles.burstMusicalNotes(scratchPos, 3, true);
        } else if (ev.type === 'brachio_bubble_puff') {
          audio.playBrachioPeekOrPuff(true);
          for (let b = 0; b < 3; b++) {
            const spread = (b - 1) * 0.24;
            bubbleSim.spawnBubble(
              ev.x + Math.cos(sBrain.yaw) * spread * 0.35,
              ev.y + b * 0.04,
              ev.z - Math.sin(sBrain.yaw) * spread * 0.35,
              Math.sin(sBrain.yaw) * 0.42 + Math.cos(sBrain.yaw) * spread,
              0.2 + b * 0.04,
              Math.cos(sBrain.yaw) * 0.42 - Math.sin(sBrain.yaw) * spread,
              'giant',
              slot.speciesId,
            );
          }
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSparkles(scratchPos, [0x7dc4ff, 0xe8fbff, 0xa78bfa], 12);
        } else if (ev.type === 'snow_neck_shake') {
          audio.playSnowPoof(true);
          audio.playBrachioRingShake();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstSnowFlurry(scratchPos, 24, false);
        } else if (ev.type === 'tummy_rumble') {
          audio.playTummyRumble();
        } else if (ev.type === 'welcome_back') {
          audio.playWaveHello();
          sActor.getHeadWorldPosition(scratchPos);
          particles.burstHearts(scratchPos, 10);
          if (isLead) {
            overlay.setHint(`Welcome back! ${getPetDisplayName(sBrain.profile, false)} missed you!`);
          }
        } else if (ev.type === 'sleep_zzz') {
          if (isLead) audio.playSleepSigh();
          sActor.getHeadWorldPosition(scratchPos);
          scratchPos.y += 0.05;
          particles.spawnSleepZzz(scratchPos);
        } else if (ev.type === 'autonomous_nap_start') {
          if (isPlaydateActive()) {
            playdateDirector.syncNapOffsets(activeMembers);
            playdateDirector.notifyContagiousYawn(activeMembers, slot.speciesId, true);
          }
        } else if (ev.type === 'bond_xp_gained') {
          if (ev.earnedStamp || ev.fulfilledDesire || ev.moodMatch) {
            const nowMs = performance.now();
            if (ev.earnedStamp || nowMs - lastMoodMatchCueMs > 1800) {
              lastMoodMatchCueMs = nowMs;
              sActor.triggerMoodCheer();
              sActor.getHeadWorldPosition(scratchPos);
              if (ev.earnedStamp) {
                audio.playGoldenStampChime();
                xrInput.pulseHaptics('right', 0.36, 55);
                // Aim arcing Heart Sparks directly at the specific Stamp Medallion tablet on the Nest!
                const pillarIdx = ev.pillar ? ALL_BOND_PILLARS.indexOf(ev.pillar) : -1;
                if (pillarIdx >= 0) {
                  eggNest.getHotspotWorldPosition('stamp', pillarIdx, scratchStampTarget);
                  particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 8);
                } else {
                  particles.launchHeartSparkArc(scratchPos, nestPos, 8);
                }
                particles.burstGoldenHearts(scratchPos, 9);
                const pillarMeta = ev.pillar ? BOND_PILLAR_META[ev.pillar] : null;
                if (pillarMeta) {
                  const petName = getPetDisplayName(sBrain.profile, true);
                  const sparkSuffix = ev.usedReunionSpark ? ' ✨2×!' : '';
                  showBondToast(`${pillarMeta.emoji} ${petName} earned a Golden Stamp!${sparkSuffix}`, 2800, {
                    tone: 'celebration',
                    iconText: `${pillarMeta.emoji} ⭐${ev.usedReunionSpark ? '✨' : ''}`,
                  });
                }
              } else {
                audio.playMoodMatchChime();
                audio.playChirp(0.92);
                particles.burstGoldenHearts(scratchPos, 8);
                particles.burstSparkles(scratchPos, [0xffd84d, 0xfff4b0, 0x62d9cb], 10);
              }
              if (isLead) pulseBondBar();
            }
          } else if (ev.amount > 0) {
            // Gentle immediate confirmation for regular Extended-Play hearts (distinct from Golden Stamps!)
            sActor.getHeadWorldPosition(scratchPos);
            particles.burstHearts(scratchPos, 3);
            if (isLead) {
              audio.playWarmPlink(Math.floor(performance.now() * 0.004) % 5);
              pulseBondBar();
            }
          }
          persistActiveRoster();
        } else if (ev.type === 'happy_satiated') {
          const nowMs = performance.now();
          if (nowMs - lastSatiatedCueMs > 1600) {
            lastSatiatedCueMs = nowMs;
            sActor.getHeadWorldPosition(scratchPos);
            scratchPos.y += 0.08;
            particles.burstMusicalNotes(scratchPos, 5);
            audio.playContentedHum();
          }
        } else if (ev.type === 'tummy_full_decline') {
          toys.consumeTreat(ev.treatId);
          if (toys.getActiveTreatCount() === 0) {
            gimmicks.recordUse('treat', getGimmickCtx(), 4);
          }
          if (
            heldItem &&
            heldItem.kind !== 'ball' &&
            heldItem.kind !== 'bubbles' &&
            heldItem.kind !== 'snowball'
          ) {
            xrInput.pulseHaptics(heldItem.side, 0.2, 35);
            heldItem = null;
          }
          sActor.getHeadWorldPosition(scratchPos);
          scratchPos.y += 0.08;
          particles.burstMusicalNotes(scratchPos, 6);
          audio.playContentedHum();
          showBondToast(`😋 ${getPetDisplayName(sBrain.profile, true)}'s tummy is happily full!`, 2600, {
            tone: 'info',
            iconText: '😋 🎵',
          });
        } else if (ev.type === 'slow_chew_enjoy') {
          audio.playSlowChew();
        } else if (ev.type === 'reunion_spark_ready') {
          audio.playReunionSparkFanfare();
          sActor.getHeadWorldPosition(scratchPos);
          particles.burstGoldenHearts(scratchPos, 10);
          particles.launchHeartSparkArc(scratchPos, nestPos, 7);
          showBondToast(`✨ Welcome back! Golden Stamps shine 2× bright!`, 3200, {
            tone: 'celebration',
            iconText: '✨ 💛 💛',
          });
          persistActiveRoster();
        } else if (ev.type === 'milestone_unlocked') {
          audio.playMilestoneStickerChime();
          xrInput.pulseHaptics('right', 0.4, 60);
          sActor.getHeadWorldPosition(scratchPos);
          particles.burstGoldenHearts(scratchPos, 10);
          particles.launchHeartSparkArc(scratchPos, nestPos, 9);
          showBondToast(`${ev.milestone.emoji} Sticker: ${ev.milestone.label}!`, 3000, {
            tone: 'celebration',
            iconText: `${ev.milestone.emoji} ⭐`,
          });
          persistActiveRoster();
        } else if (ev.type === 'milestone_invitation') {
          audio.playMoodMatchChime();
          sActor.getHeadWorldPosition(scratchPos);
          particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0xffffff], 14);
          showBondToast(
            `${ev.milestone.emoji} Ready to grow! ${ev.milestone.hintBySpecies[slot.speciesId]}`,
            3600,
            { tone: 'info', iconText: `${ev.milestone.emoji} ✨` },
          );
        } else if (ev.type === 'bond_level_up') {
          audio.playLevelUpFanfare();
          xrInput.pulseHaptics('left', 0.46, 75);
          xrInput.pulseHaptics('right', 0.46, 75);
          scratchPos.set(sBrain.x, sBrain.y + 0.35, sBrain.z);
          particles.burstSparkles(scratchPos, [0xffd84d, 0x45b7aa, 0xffffff], 32);
          particles.burstGoldenHearts(scratchPos, 10);
          particles.launchHeartSparkArc(scratchPos, nestPos, 10);
          sActor.triggerLevelUpReveal(ev.unlockedWearables[0]);
          if (isLead) pulseBondBar();

          // Light up pulsing ✨ NEW breadcrumbs into 🎭 Fun -> Tab -> Unlocked item (and Quest 3 QuickRing!)
          const hasXyloUnlock = ev.level === 8;
          tabletHud.markNewUnlocks({
            tricks: ev.unlockedTricks,
            wearables: ev.unlockedWearables,
            xylophone: hasXyloUnlock,
          });
          overlay.markNewUnlocks({
            tricks: ev.unlockedTricks,
            wearables: ev.unlockedWearables,
            xylophone: hasXyloUnlock,
          });
          if (hasXyloUnlock) quickRing.triggerUnlockBeacon('xylophone');
          else if (ev.unlockedWearables.length > 0) quickRing.triggerUnlockBeacon('wearable');
          else if (ev.unlockedTricks.length > 0) quickRing.triggerUnlockBeacon('trick');

          const details = getLevelUnlockDetails(ev.level);
          const unlockedNames = [
            ...details.wearables.map((w) => w.label),
            ...details.tricks.map((t) => t.label),
          ];
          if (ev.level === 7) unlockedNames.push('Rainbow Ball', 'Gift Bringer');
          if (ev.level === 8) unlockedNames.push('Xylophone', 'Sparkle Trail');
          const unlockSuffix = unlockedNames.length > 0 ? ` • New: ${unlockedNames.join(', ')}!` : '';
          const preferDress = ev.unlockedWearables.length > 0;
          const preferPlay = ev.unlockedTricks.length > 0 || hasXyloUnlock;
          showBondToast(`💛 ${getPetDisplayName(sBrain.profile, true)} Lv ${ev.level}${unlockSuffix}`, 4200, {
            tone: 'celebration',
            iconText: `💛 Lv ${ev.level} ${preferDress ? '👑' : '🎪'} ✨`,
            actionLabel: preferDress ? '👑 Try On!' : preferPlay ? '🎪 Try It!' : undefined,
            onAction:
              preferDress || preferPlay
                ? () => {
                    const targetTab = preferDress ? 'dressup' : 'play';
                    if (tabletOverlayActive) tabletHud.openFunTab(targetTab);
                    else if (desktopInteractive) overlay.openDesktopFunTab(targetTab);
                  }
                : undefined,
          });
          persistActiveRoster();
        } else if (ev.type === 'keepsake_tier_up') {
          audio.playKeepsakeUnlockChime();
          scratchPos.set(nestPos.x, nestPos.y + 0.22, nestPos.z);
          particles.burstSparkles(scratchPos, [0xffd84d, 0xfff09e, 0x62d9cb], 24);
          sBrain.reactToNestInteraction('bloom', roomWorld.playArea);
          if (isLead) pulseBondBar();
          const ksLabel = ev.keepsake
            ? `${ev.keepsake.emoji} New Keepsake: ${ev.keepsake.label}!`
            : `✦ Cozy Keepsake #${ev.tier}!`;
          showBondToast(ksLabel, 3400, {
            tone: 'celebration',
            iconText: `${ev.keepsake?.emoji ?? '✦'} 🪺 ✨`,
          });
          persistActiveRoster();
        } else if (ev.type === 'high_five_connect') {
          sActor.triggerMoodCheer();
          audio.playHighFiveSlap();
          audio.playMoodMatchChime();
          scratchPos.set(ev.x, ev.y, ev.z);
          particles.burstGoldenHearts(scratchPos, 12);
          particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 18);
          if (isLead) pulseBondBar();
          persistActiveRoster();
        } else if (ev.type === 'daily_visit_bonus') {
          sActor.triggerMoodCheer();
          audio.playMoodMatchChime();
          sActor.getHeadWorldPosition(scratchPos);
          particles.burstGoldenHearts(scratchPos, 10);
          if (isLead) pulseBondBar();
          const sparkText =
            (ev.reunionBank ?? 0) > 0 ? ` ✨ Welcome-Back Spark Ready!` : ` A brand-new cozy day to play!`;
          showBondToast(`🌟 Day ${ev.visitDays} Together!${sparkText}`, 3200, {
            tone: 'celebration',
            iconText: (ev.reunionBank ?? 0) > 0 ? '🌟 💛 ✨' : '🌟 💛',
          });
          persistActiveRoster();
        }
      }
    });
  };

  // Pre-allocated zero-GC buffers for Cute Off-Screen Dino Indicator Bubbles (2D + Quest 3 3D)
  const offscreenTargetsPool: OffscreenDinoTarget[] = ALL_SPECIES_IDS.map((sid) => ({
    speciesId: sid,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    hatched: false,
    nickname: null,
    charmEmoji: null,
    lively: false,
    suppressed: false,
  }));
  const offscreenActiveTargets: OffscreenDinoTarget[] = [];
  const offscreenCamBasis: CameraBasis = {
    pos: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    right: { x: 1, y: 0, z: 0 },
    up: { x: 0, y: 1, z: 0 },
    tanHalfFovX: 0.72,
    tanHalfFovY: 0.48,
  };
  const offscreenViewport: ViewportSafeInsets = {
    width: 1280,
    height: 720,
    top: 86,
    bottom: 108,
    left: 48,
    right: 48,
  };
  const scratchOffscreenHead = new THREE.Vector3();

  // ---- Main Render & Simulation Loop ----
  let lastReadoutKey = '';
  renderer.setAnimationLoop((_time, xrFrame) => {
    frameTimer.update();
    const dt = Math.max(0, Math.min(frameTimer.getDelta(), 0.05));
    getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    audio.setListenerPose(
      scratchCamPos.x,
      scratchCamPos.y,
      scratchCamPos.z,
      scratchCamFwd.x,
      scratchCamFwd.y,
      scratchCamFwd.z,
      scratchCamRight.x,
      scratchCamRight.y,
      scratchCamRight.z,
    );

    if (isArActive && xrFrame) {
      const xrLight = xrLightEstimator.update(xrFrame, dt);
      if (xrLight) {
        lightingRig.setTargetLighting(xrLight, false);
      }
      lightingRig.setSphericalHarmonics(xrLightEstimator.getSphericalHarmonics());
      const refSpace = renderer.xr.getReferenceSpace();
      renderer.xr.getCamera().getWorldPosition(playerHeadWorld);
      if (refSpace) {
        if (isHandheldAr) {
          // Read true XR framebuffer dimensions from EITHER baseLayer (XRWebGLLayer) OR sub-camera viewport (XRProjectionLayer)!
          const baseLayer = xrFrame.session.renderState.baseLayer;
          const xrCamArr = renderer.xr.getCamera() as THREE.ArrayCamera;
          const subVp = (
            xrCamArr.cameras?.[0] as (THREE.PerspectiveCamera & { viewport?: THREE.Vector4 }) | undefined
          )?.viewport;
          const fbW =
            baseLayer && baseLayer.framebufferWidth > 0
              ? baseLayer.framebufferWidth
              : subVp && subVp.z > 0
                ? Math.round(subVp.z)
                : 0;
          const fbH =
            baseLayer && baseLayer.framebufferHeight > 0
              ? baseLayer.framebufferHeight
              : subVp && subVp.w > 0
                ? Math.round(subVp.w)
                : 0;

          if (fbW > 0 && fbH > 0) {
            if (fbW !== lastXrFbWidth || fbH !== lastXrFbHeight) {
              lastXrFbWidth = fbW;
              lastXrFbHeight = fbH;
              const rt = renderer.getRenderTarget();
              if (rt && (rt.width !== fbW || rt.height !== fbH)) {
                rt.width = fbW;
                rt.height = fbH;
                rt.viewport.set(0, 0, fbW, fbH);
                rt.scissor.set(0, 0, fbW, fbH);
              }
              renderer.setDrawingBufferSize(fbW, fbH, 1);
              renderer.setViewport(0, 0, fbW, fbH);
            }

            // Detect Chromium Android's fixed ARCore SurfaceView orientation mismatch and show a helpful hint once
            const winW = tabletHud.overlayRoot.clientWidth || window.innerWidth;
            const winH = tabletHud.overlayRoot.clientHeight || window.innerHeight;
            const mismatchNow =
              Math.abs(winW - winH) > 60 && Math.abs(fbW - fbH) > 60 && winW > winH !== fbW > fbH;
            if (mismatchNow !== xrOrientationMismatch) {
              xrOrientationMismatch = mismatchNow;
              updateTabletHint();
            }
          }

          roomWorld.syncFloorHitPlaneCenter(playerHeadWorld.x, playerHeadWorld.z);
          if (arNestPlaced || tabletScanningRoom) {
            syncNestFromXrAnchor(xrFrame, refSpace);
          }
          if (tabletScanningRoom) {
            roomWorld.updateHandheldSpatialData(
              xrFrame,
              refSpace,
              undefined,
              undefined,
              nestPos.x,
              nestPos.z,
              false,
              true,
            );
            const stats = roomWorld.getHandheldScanStats();
            const scanText = stats.hasData
              ? `Found ${stats.obstacleCount} obstacles • ${stats.hopSurfaceCount} hop spots • ${stats.floorTileCount} floor tiles`
              : 'Floor locked! Slowly pan around couches, tables & walls…';
            tabletHud.setRoomScanPhase(true, scanText);
            roomWorld.clearSavedRoomPreview();
            roomWorld.updateArHitTest(xrFrame, refSpace, false);
          } else {
            if (!tabletPlacingNest) {
              roomWorld.updateHandheldSpatialData(
                xrFrame,
                refSpace,
                brain.x,
                brain.z,
                nestPos.x,
                nestPos.z,
                false,
                false,
                fillSpatialExcludes(roster.activeSpeciesId),
              );
              roomWorld.clearSavedRoomPreview();
            }
            const reticleLocked = roomWorld.updateArHitTest(xrFrame, refSpace, tabletPlacingNest);
            if (tabletPlacingNest) {
              const placeVariant = tabletLockingFloorForScan
                ? 'lock_floor_for_scan'
                : savedRoomScan && !savedRoomAppliedInSession
                  ? 'align_saved_room'
                  : 'place';
              tabletHud.setPlacementMode(true, reticleLocked, placeVariant);

              // Show live translucent Ghost Room alignment preview when placing with a saved room!
              if (placeVariant === 'align_saved_room' && savedRoomScan) {
                getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
                const camYaw =
                  Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3
                    ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z)
                    : 0;
                if (reticleLocked && roomWorld.getReticlePosition(scratchReticle)) {
                  roomWorld.updateSavedRoomPreview(
                    savedRoomScan,
                    scratchReticle.x,
                    scratchReticle.y,
                    scratchReticle.z,
                    camYaw,
                  );
                } else {
                  const previewSpot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, 0, 1.25);
                  roomWorld.updateSavedRoomPreview(
                    savedRoomScan,
                    previewSpot.x,
                    previewSpot.y,
                    previewSpot.z,
                    camYaw,
                  );
                }
              } else {
                roomWorld.clearSavedRoomPreview();
              }
            }
          }
          // Close-up Screen-Perch for Mini Pterodactyl on Tablet AR (zero-GC reused stimulus)
          const canPerchTablet = getSpeciesConfig(brain.profile.speciesId).canPerchOnHand;
          if (
            canPerchTablet &&
            tabletScreenPerchOffered &&
            !tabletScanningRoom &&
            !tabletPlacingNest &&
            brain.isHatchedAndReady()
          ) {
            getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
            const perchPose = computeScreenPerchPose(scratchCamPos, scratchCamFwd, scratchCamUp, nestPos.y);
            tabletPerchStim.x = perchPose.x;
            tabletPerchStim.y = perchPose.y;
            tabletPerchStim.z = perchPose.z;
            tabletPerchStim.facingYaw = perchPose.facingYaw;
            brain.setHandPerchOffers(null, tabletPerchStim);
            arRightPerchRing.visible = !brain.perchedOnHand;
            if (arRightPerchRing.visible) {
              arRightPerchRing.position.set(perchPose.x, perchPose.y + 0.005, perchPose.z);
            }
          } else {
            brain.setHandPerchOffers(null, null);
            arRightPerchRing.visible = false;
          }
          arLeftPerchRing.visible = false;
          quickRing.setTargetPose(false);
        } else {
          // Meta Quest 3 Headset AR: consume Quest OS Room Mesh & Planes (incl. global mesh surface extraction!)
          questSessionElapsed += dt;
          const questDinoExcludes = fillSpatialExcludes();
          roomWorld.updateArSpatialData(xrFrame, refSpace, questDinoExcludes, brain.x, brain.z);
          if (questNeedsInitialPlacement && !questScanningRoom && !arNestPlaced) {
            placeQuestNestOnceInFront();
          } else if (
            shouldSnapQuestInitialFloor({
              isArActive,
              isHandheldAr,
              arNestPlaced,
              questFloorSnapped,
              hasQuestNativeFloor: roomWorld.hasQuestNativeFloorPlane(),
              currentNestY: nestPos.y,
              playAreaFloorY: roomWorld.playArea.floorY,
            })
          ) {
            // One-time vertical snap when Quest Space Setup reports the verified floor plane right after startup.
            questFloorSnapped = true;
            nestPos.y = roomWorld.playArea.floorY;
            eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
            roomWorld.syncShadowCatcherCenter(nestPos.x, nestPos.y, nestPos.z);
            for (let i = 0; i < activeSlots.length; i++) {
              activeSlots[i].brain.updateNestAnchor(nestPos.x, nestPos.y, nestPos.z);
            }
            roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
          } else if (arNestPlaced && !questFloorSnapped && roomWorld.hasQuestNativeFloorPlane()) {
            questFloorSnapped = true;
          }
          if (arNestPlaced) {
            syncNestFromXrAnchor(xrFrame, refSpace);
          }
          const hasQuestNative = roomWorld.hasQuestNativeSpatialData();

          // Automatic fallback hit-test scanner + saved room reload on Quest 3 when Space Setup is missing!
          if (!hasQuestNative) {
            if (
              !questScanningRoom &&
              !questFallbackAutoLoaded &&
              savedRoomScan &&
              questSessionElapsed >= 1.1
            ) {
              questFallbackAutoLoaded = true;
              getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
              const qYaw =
                Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3
                  ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z)
                  : 0;
              roomWorld.importLocalRoomScan(savedRoomScan, nestPos.x, nestPos.y, nestPos.z, qYaw);
            }
            roomWorld.updateHandheldSpatialData(
              xrFrame,
              refSpace,
              questScanningRoom ? undefined : brain.x,
              questScanningRoom ? undefined : brain.z,
              nestPos.x,
              nestPos.z,
              false,
              questScanningRoom,
              questScanningRoom ? undefined : questDinoExcludes,
            );
          }

          if (questScanningRoom) {
            getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
            const summary = roomWorld.getSpatialScanSummary();
            roomScanPanel3D.update(dt, playerHeadWorld, scratchCamFwd, {
              mode: summary.mode,
              obstacleCount: summary.obstacleCount,
              hopSurfaceCount: summary.hopSurfaceCount,
              roostCount: summary.roostCount,
              isQuestNative: summary.isQuestNative,
              canSaveFallback: !summary.isQuestNative && summary.hasData,
            });
          }

          roomWorld.updateArHitTest(
            xrFrame,
            refSpace,
            !questScanningRoom && !arNestPlaced && !questNeedsInitialPlacement && brain.state === 'EGG_IDLE',
          );
          processXrInteractions(xrFrame, refSpace, dt);
        }
      }
    } else if (isCameraArActive) {
      cameraAr.updateCamera(camera, dt);
      const camLight = cameraAr.sampleRoomLighting(camera, dt);
      if (camLight) {
        lightingRig.setTargetLighting(camLight, false);
      }
      camera.getWorldPosition(playerHeadWorld);
      roomWorld.syncFloorHitPlaneCenter(playerHeadWorld.x, playerHeadWorld.z);

      if (tabletPlacingNest) {
        raycaster.setFromCamera(cameraArCenterNdc, camera);
        const hits = raycaster.intersectObject(roomWorld.floorHitPlane, false);
        const pt = resolveTabletFloorPoint(hits, scratchReticle, 3.2);
        const dx = pt.x - playerHeadWorld.x;
        const dz = pt.z - playerHeadWorld.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.65 && dist > 1e-4) {
          pt.x = playerHeadWorld.x + (dx / dist) * 0.65;
          pt.z = playerHeadWorld.z + (dz / dist) * 0.65;
        }
        roomWorld.setManualReticlePosition(pt.x, 0.004, pt.z, true);
        tabletHud.setPlacementMode(true, true);
      } else {
        roomWorld.setManualReticlePosition(0, 0, 0, false);
      }

      const canPerchCameraAr = getSpeciesConfig(brain.profile.speciesId).canPerchOnHand;
      if (canPerchCameraAr && tabletScreenPerchOffered && !tabletPlacingNest && brain.isHatchedAndReady()) {
        getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
        const perchPose = computeScreenPerchPose(scratchCamPos, scratchCamFwd, scratchCamUp, nestPos.y);
        tabletPerchStim.x = perchPose.x;
        tabletPerchStim.y = perchPose.y;
        tabletPerchStim.z = perchPose.z;
        tabletPerchStim.facingYaw = perchPose.facingYaw;
        brain.setHandPerchOffers(null, tabletPerchStim);
        arRightPerchRing.visible = !brain.perchedOnHand;
        if (arRightPerchRing.visible) {
          arRightPerchRing.position.set(perchPose.x, perchPose.y + 0.005, perchPose.z);
          const perchPulse = 1.0 + Math.sin(performance.now() * 0.0068) * 0.09;
          arRightPerchRing.scale.setScalar(perchPulse);
        }
      } else {
        brain.setHandPerchOffers(null, null);
        arRightPerchRing.visible = false;
      }
      arLeftPerchRing.visible = false;
      desktopRightHand.group.visible = false;
      desktopLeftHand.group.visible = false;
      quickRing.setTargetPose(false);
    } else if (isPhotoPlayroomActive) {
      photoPlayroom.updateCamera(camera, window.innerWidth, window.innerHeight);
      camera.getWorldPosition(playerHeadWorld);

      const canPerchPhoto = getSpeciesConfig(brain.profile.speciesId).canPerchOnHand;
      if (canPerchPhoto && tabletScreenPerchOffered && !tabletPlacingNest && brain.isHatchedAndReady()) {
        getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
        const perchPose = computeScreenPerchPose(scratchCamPos, scratchCamFwd, scratchCamUp, nestPos.y);
        tabletPerchStim.x = perchPose.x;
        tabletPerchStim.y = perchPose.y;
        tabletPerchStim.z = perchPose.z;
        tabletPerchStim.facingYaw = perchPose.facingYaw;
        brain.setHandPerchOffers(null, tabletPerchStim);
        arRightPerchRing.visible = !brain.perchedOnHand;
        if (arRightPerchRing.visible) {
          arRightPerchRing.position.set(perchPose.x, perchPose.y + 0.005, perchPose.z);
          const perchPulse = 1.0 + Math.sin(performance.now() * 0.0068) * 0.09;
          arRightPerchRing.scale.setScalar(perchPulse);
        }
      } else {
        brain.setHandPerchOffers(null, null);
        arRightPerchRing.visible = false;
      }
      arLeftPerchRing.visible = false;
      desktopRightHand.group.visible = false;
      desktopLeftHand.group.visible = false;
      quickRing.setTargetPose(false);
    } else if (menuShowcaseActive) {
      controls.update();
      camera.getWorldPosition(playerHeadWorld);
      desktopRightHand.group.visible = false;
      desktopLeftHand.group.visible = false;
      arRightPerchRing.visible = false;
      arLeftPerchRing.visible = false;
      quickRing.setTargetPose(false);

      if (showcaseEmoteTimer > 0) {
        showcaseEmoteTimer = Math.max(0, showcaseEmoteTimer - dt);
        if (showcaseEmoteTimer === 0) {
          showcaseEmoteClip = 'idle';
        }
      } else {
        showcaseAutoEmoteTimer -= dt;
        if (showcaseAutoEmoteTimer <= 0) {
          showcaseAutoEmoteTimer = 4.6 + Math.random() * 2.2;
          const sid = roster.activeSpeciesId;
          showcaseEmoteClip =
            sid === 'trike_baby' ? 'spar_paw' : Math.random() < 0.55 ? 'curious_tilt' : 'happy_hop';
          showcaseEmoteTimer = showcaseEmoteClip === 'happy_hop' ? 0.95 : 1.25;
          showcaseClipNonce += 1;
        }
      }

      const isPteroHover = roster.activeSpeciesId === 'ptero_mini' && showcaseEmoteClip === 'fly_flap';
      if (isPteroHover) {
        showcaseHoverPhase = Math.min(1, showcaseHoverPhase + dt * 3.8);
      } else {
        showcaseHoverPhase = Math.max(0, showcaseHoverPhase - dt * 3.2);
      }
      const hoverLift =
        showcaseHoverPhase > 0.001
          ? Math.sin(showcaseHoverPhase * Math.PI * 0.5) * (0.16 + Math.sin(performance.now() * 0.01) * 0.025)
          : 0;

      menuShowcaseSnap.clip = showcaseEmoteClip;
      menuShowcaseSnap.clipNonce = showcaseClipNonce;
      menuShowcaseSnap.x = 0;
      menuShowcaseSnap.y = nestPos.y + hoverLift;
      menuShowcaseSnap.z = 0;
      menuShowcaseSnap.yaw = 0.22;
      menuShowcaseSnap.pitch = isPteroHover ? -0.1 : 0;
      menuShowcaseSnap.roll = 0;
      menuShowcaseSnap.scale = getPetScale(brain.profile);
      menuShowcaseSnap.airborneHeight = hoverLift;
      menuShowcaseSnap.isFlying = isPteroHover;
      menuShowcaseSnap.lookAtPlayer = true;

      syncBondVisuals();
      const show3dShowcase =
        roomWorld.mockRoomGroup.visible && !isArActive && !isCameraArActive && !isPhotoPlayroomActive;
      livingRoomActor.root.visible = show3dShowcase;
      if (show3dShowcase) {
        lightingRig.setQualityTier('living_room');
        lightingRig.setFixedShadowFrustum(LIVING_ROOM_SHADOW_BOUNDS);
        void livingRoomActor.ensureLoaded();
        livingRoomActor.setEarnedDailyStampCount(brain.profile.bondV3?.stampsToday?.length ?? 0);
        livingRoomController.step(dt, winterSeasonActive);
        const roomFrame = livingRoomActor.update(
          dt,
          performance.now() * 0.001,
          livingRoomController,
          winterSeasonActive,
        );
        desktopBg.copy(roomFrame.bgColor);
        if (scene.environment !== warmRoomEnvTex) scene.environment = warmRoomEnvTex;
        scene.environmentIntensity = roomFrame.envIntensity;
        scene.environmentRotation.set(0, 0, 0);
      } else {
        lightingRig.setFixedShadowFrustum(null);
        if (isPhotoPlayroomActive || desktopPhotoBackdropActive) {
          lightingRig.setQualityTier('high');
        }
        if (scene.environment !== arEnvTex) scene.environment = arEnvTex;
        scene.environmentIntensity = 0.44;
        scene.environmentRotation.set(0, lightingRig.getKeyLightAzimuthRad(), 0);
      }
      eggNest.update(dt);
      dinoActor.update(dt, menuShowcaseSnap, playerHeadWorld);
      particles.update(dt);
      lightingRig.update(dt, 0, nestPos.y, 0, 0.85);
      if (roomWorld.shadowCatcherGroup.visible) {
        const shStyle = lightingRig.getShadowCatcherStyle();
        roomWorld.setShadowCatcherStyle(shStyle.tintHex, shStyle.opacity);
        roomWorld.syncShadowCatcherCenter(0, nestPos.y, 0);
      }
      offscreenBubbleHud.hideAll();
      offscreenBubble3D.hideAll();
      renderer.render(scene, camera);
      return;
    } else {
      if (desktopPhotoBackdropActive) {
        photoPlayroom.updateCamera(camera, window.innerWidth, window.innerHeight);
      } else {
        controls.update();
      }
      camera.getWorldPosition(playerHeadWorld);
      const canPerchDesktop = getSpeciesConfig(brain.profile.speciesId).canPerchOnHand;
      if (tabletOverlayActive && canPerchDesktop && tabletScreenPerchOffered && brain.isHatchedAndReady()) {
        getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
        const perchPose = computeScreenPerchPose(scratchCamPos, scratchCamFwd, scratchCamUp, nestPos.y);
        tabletPerchStim.x = perchPose.x;
        tabletPerchStim.y = perchPose.y;
        tabletPerchStim.z = perchPose.z;
        tabletPerchStim.facingYaw = perchPose.facingYaw;
        brain.setHandPerchOffers(null, tabletPerchStim);
        arRightPerchRing.visible = !brain.perchedOnHand;
        if (arRightPerchRing.visible) {
          arRightPerchRing.position.set(perchPose.x, perchPose.y + 0.005, perchPose.z);
          const perchPulse = 1.0 + Math.sin(performance.now() * 0.0068) * 0.09;
          arRightPerchRing.scale.setScalar(perchPulse);
        }
        desktopRightHand.group.visible = false;
        desktopLeftHand.group.visible = false;
      } else {
        arRightPerchRing.visible = false;
        const rightOffer: HandPerchStimulus | null =
          canPerchDesktop && desktopRightHandOffered
            ? {
                side: 'right',
                offered: true,
                x: desktopRightHand.group.position.x,
                y: desktopRightHand.group.position.y,
                z: desktopRightHand.group.position.z,
                facingYaw: Math.atan2(
                  playerHeadWorld.x - desktopRightHand.group.position.x,
                  playerHeadWorld.z - desktopRightHand.group.position.z,
                ),
                handSpeed: 0,
                handVelY: 0,
              }
            : null;
        const leftOffer: HandPerchStimulus | null =
          canPerchDesktop && desktopLeftHandOffered
            ? {
                side: 'left',
                offered: true,
                x: desktopLeftHand.group.position.x,
                y: desktopLeftHand.group.position.y,
                z: desktopLeftHand.group.position.z,
                facingYaw: Math.atan2(
                  playerHeadWorld.x - desktopLeftHand.group.position.x,
                  playerHeadWorld.z - desktopLeftHand.group.position.z,
                ),
                handSpeed: 0,
                handVelY: 0,
              }
            : null;

        desktopRightHand.group.visible = Boolean(rightOffer);
        desktopRightHand.halo.visible = Boolean(
          rightOffer && !(brain.perchedOnHand && brain.perchedHandSide === 'right'),
        );
        desktopLeftHand.group.visible = Boolean(leftOffer);
        desktopLeftHand.halo.visible = Boolean(
          leftOffer && !(brain.perchedOnHand && brain.perchedHandSide === 'left'),
        );
        brain.setHandPerchOffers(leftOffer, rightOffer);
      }
    }

    // Step floating rainbow Soap Bubbles + soft self-pop sparkles
    bubbleSim.step(dt, roomWorld.playArea);
    const ambientPops = bubbleSim.drainPopEvents();
    for (let i = 0; i < ambientPops.length; i++) {
      const pop = ambientPops[i];
      if (!pop.byPlayer && !pop.bySpecies) {
        scratchPos.set(pop.x, pop.y, pop.z);
        particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, 5);
      }
    }
    bubbleRenderer.sync(dt, bubbleSim.getSlots());

    // Multi-Dino Playdate Mode: soft separation, species-specific trio chemistry, contagious chains & Gather Pose!
    if (activeMembers.length > 1) {
      const pdEvent = playdateDirector.step(dt, activeMembers, roomWorld.playArea);
      if (pdEvent?.type === 'buddy_flyby') {
        showBondToast('🦅 Low Flyby! Chasing Pterodactyl’s shadow!', 2100, {
          tone: 'action',
          iconText: '🦅 🐾 ✨',
        });
      } else if (pdEvent?.type === 'buddy_sky_boop') {
        showBondToast('🦒🦅 Sky-High Nose Boop incoming!', 1900, {
          tone: 'action',
          iconText: '🦒 🦅 ✨',
        });
      } else if (pdEvent?.type === 'gather_pose_wave') {
        showBondToast('📸 Everyone’s ready! Say rawr!!', 2200, {
          tone: 'celebration',
          iconText: '📸 🐾 ✨',
        });
      }
    }

    // Unified zero-GC GimmickCoordinator tick: enforces TTLs, Playdate ownership (Band Jam 2->1 drop!),
    // Melon Bowling passive rest when all pins are down, and gated stimulus emission!
    const frameGimmickCtx = getGimmickCtx();
    if (gimmicks.isActiveOrResting('band_jam') && !playdateDirector.isBandJamActive(activeMembers)) {
      gimmicks.dismiss('band_jam', 'expired', frameGimmickCtx);
    }
    if (gimmicks.getPhase('melon_bowling') === 'active' && !toys.hasStandingBowlingBlocks()) {
      gimmicks.enterRest('melon_bowling');
    }
    if (
      gimmicks.isActiveOrResting('bubbles') &&
      bubbleSim.getActiveCount() === 0 &&
      heldItem?.kind !== 'bubbles'
    ) {
      gimmicks.dismiss('bubbles', 'expired', frameGimmickCtx);
    }
    gimmicks.step(dt, frameGimmickCtx);
    gimmicks.clearEvents();

    // Arbitrate shared toys & route species-exclusive stimuli cleanly across all active companions!
    const thermalStim = gimmicks.canEmitStimulus('thermal') ? toys.getThermalStimulus() : null;
    const hoopStims = gimmicks.canEmitStimulus('sky_hoops') ? toys.getHoopStimuli() : EMPTY_HOOP_STIMS;
    const treasureStim = gimmicks.canEmitStimulus('amber_treasure') ? toys.getTreasureStimulus() : null;
    const ballStim = gimmicks.canEmitStimulus('fetch_ball') ? toys.getBallStimulus() : null;
    const fireflyStim = gimmicks.canEmitStimulus('firefly') ? toys.getFireflyStimulus() : null;
    const melonStim = gimmicks.canEmitStimulus('melon_bowling') ? toys.getMelonStimulus() : null;
    const flowerRingStim = gimmicks.canEmitStimulus('flower_ring') ? toys.getFlowerRingStimulus() : null;
    const tugRopeStim = gimmicks.canEmitStimulus('tug_rope') ? toys.getTugRopeStimulus() : null;
    const xyloStim = gimmicks.canEmitStimulus('xylophone') ? toys.getXylophoneStimulus() : null;
    const ballChaserId =
      ballStim && ballStim.active
        ? playdateDirector.pickBallChaser(activeMembers, ballStim.x, ballStim.z, roster.activeSpeciesId)
        : null;
    if (!ballStim || !ballStim.active) {
      playdateDirector.clearBallClaim();
    }

    // Feed Quest 3 held-toy world position so dinos eagerly eye-track held toys before throw!
    let heldToyTarget: { x: number; y: number; z: number } | null = null;
    if (
      heldItem &&
      (heldItem.kind === 'ball' ||
        heldItem.kind === 'amber' ||
        heldItem.kind === 'melon' ||
        heldItem.kind === 'flower_ring' ||
        heldItem.kind === 'tug_rope' ||
        heldItem.kind === 'snowball')
    ) {
      const activeHeldHand = heldItem.side === 'left' ? xrInput.left.snapshot : xrInput.right.snapshot;
      if (activeHeldHand.tracked) {
        heldToyTarget = {
          x: activeHeldHand.tipPos.x,
          y: activeHeldHand.tipPos.y,
          z: activeHeldHand.tipPos.z,
        };
      }
    }
    const nowBoutMs = performance.now();

    const playerPos2 = { x: playerHeadWorld.x, z: playerHeadWorld.z };
    let ballCarrierActor: DinoActor = dinoActor;
    let pteroTalonActor: DinoActor = dinoActor;
    let leadSnap: BrainSnapshot | null = null;

    const hidingForRoomScan = tabletLockingFloorForScan || tabletScanningRoom || questScanningRoom;
    const hidingNestAndDinos = shouldHideNestBeforeInitialPlacement({
      hidingForRoomScan,
      arNestPlaced,
      tabletPlacingNest,
      isArActive,
      isCameraArActive,
      questAwaitingInitialPlacement:
        isArActive && !isHandheldAr && questNeedsInitialPlacement && !arNestPlaced,
    });
    eggNest.root.visible = !hidingNestAndDinos;
    let maxNestBondLevel = brain.profile.bondLevel;
    for (let i = 0; i < activeSlots.length; i++) {
      const lv = activeSlots[i].brain.profile.bondLevel;
      if (lv > maxNestBondLevel) maxNestBondLevel = lv;
    }
    roomWorld.syncNestZone(
      nestPos.x,
      nestPos.z,
      maxNestBondLevel,
      !hidingNestAndDinos && !menuShowcaseActive,
    );

    // Continuous frame-loop petting for Desktop mouse & Tablet touch (smooth hold + stroke travel + 380ms rub-turnaround grace!)
    if (
      desktopInteractive &&
      !isArActive &&
      !menuShowcaseActive &&
      pointerIsDown &&
      desktopPettingActive &&
      overlay.getActiveTool() === 'hand' &&
      brain.isHatchedAndReady()
    ) {
      setRayFromPointer(desktopPetClientX, desktopPetClientY);
      const hitPet = findActiveCompanionByPetRay(raycaster.ray);
      const strokeTravelM = Math.min(0.08, desktopPetPendingStrokePx * 0.0024);
      desktopPetPendingStrokePx = 0;
      if (hitPet && hitPet.zone) {
        desktopPetLastSlot = hitPet.slot;
        desktopPetLastZone = hitPet.zone;
        desktopPetLastHitMs = nowBoutMs;
        hitPet.slot.brain.applyPetting(hitPet.zone, dt, strokeTravelM);
        if (isPlaydateActive()) {
          playdateDirector.notifyBuddyPetting(
            activeMembers,
            hitPet.slot.speciesId,
            playerHeadWorld.x,
            playerHeadWorld.z,
            roomWorld.playArea,
          );
        }
      } else if (
        desktopPetLastSlot &&
        activeSlots.includes(desktopPetLastSlot) &&
        strokeTravelM > 0.002 &&
        nowBoutMs - desktopPetLastHitMs <= 380
      ) {
        desktopPetLastSlot.brain.applyPetting(desktopPetLastZone, dt, strokeTravelM);
      }
    } else if (
      tabletOverlayActive &&
      !tabletScanningRoom &&
      !tabletPlacingNest &&
      tabletPettingActive &&
      tabletHud.getActiveTool() === 'hand' &&
      brain.isHatchedAndReady()
    ) {
      setRayFromTabletScreen(tabletPetClientX, tabletPetClientY);
      const hitPet = findActiveCompanionByPetRay(raycaster.ray);
      const strokeTravelM = Math.min(0.08, tabletPetPendingStrokePx * 0.0024);
      tabletPetPendingStrokePx = 0;
      if (hitPet && hitPet.zone) {
        tabletPetLastSlot = hitPet.slot;
        tabletPetLastZone = hitPet.zone;
        tabletPetLastHitMs = nowBoutMs;
        hitPet.slot.brain.applyPetting(hitPet.zone, dt, strokeTravelM);
        if (isPlaydateActive()) {
          playdateDirector.notifyBuddyPetting(
            activeMembers,
            hitPet.slot.speciesId,
            playerHeadWorld.x,
            playerHeadWorld.z,
            roomWorld.playArea,
          );
        }
      } else if (
        tabletPetLastSlot &&
        activeSlots.includes(tabletPetLastSlot) &&
        strokeTravelM > 0.002 &&
        nowBoutMs - tabletPetLastHitMs <= 380
      ) {
        tabletPetLastSlot.brain.applyPetting(tabletPetLastZone, dt, strokeTravelM);
      }
    }

    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (hidingNestAndDinos) {
        slot.actor.root.visible = false;
        slot.thoughtBubble.update(dt, scratchHeadBubblePos, 1, null);
        continue;
      }
      const sb = slot.brain;
      const isPtero = slot.speciesId === 'ptero_mini';
      const isTrike = slot.speciesId === 'trike_baby';
      const isBrachio = slot.speciesId === 'brachio_baby';

      // Playdate Picnic Scatter routes each species to its own favorite snack; single-treat fish still prioritizes Ptero!
      const treatStim = gimmicks.canEmitStimulus('treat')
        ? toys.getTreatStimulusForSpecies(slot.speciesId)
        : null;
      const allowTreat = !treatStim
        ? null
        : treatStim.type === 'fish' && treatStim.airborne && !isPtero && getActiveSlotBySpecies('ptero_mini')
          ? null
          : treatStim;
      sb.setTreatStimulus(allowTreat);
      sb.setThermalStimulus(isPtero ? thermalStim : null);
      sb.setHoopStimuli(isPtero ? hoopStims : EMPTY_HOOP_STIMS);
      sb.setTreasureStimulus(isPtero ? treasureStim : null);
      sb.setBallStimulus(ballStim && (!ballChaserId || ballChaserId === slot.speciesId) ? ballStim : null);
      sb.setHeldToyLookTarget(heldToyTarget);
      sb.setFireflyStimulus(fireflyStim);
      sb.setMelonStimulus(isTrike ? melonStim : null);
      sb.setFlowerRingStimulus(isBrachio ? flowerRingStim : null);
      sb.setTugRopeStimulus(slot.speciesId === 'rex_baby' ? tugRopeStim : null);
      sb.setXylophoneStimulus(xyloStim);

      let bubbleTarget: BubbleTarget | null = null;
      if (
        gimmicks.canEmitStimulus('bubbles') &&
        bubbleSim.getActiveCount() > 0 &&
        sb.canTrackOrChaseBubble()
      ) {
        bubbleTarget = bubbleSim.findTargetForSpecies(
          slot.speciesId,
          sb.x,
          sb.y,
          sb.z,
          roomWorld.playArea.floorY,
        );
      } else {
        bubbleSim.releaseClaimsFor(slot.speciesId);
      }
      sb.setBubbleStimulus(bubbleTarget);
      if (winterSeasonActive) {
        const snowAllowed = gimmicks.canEmitStimulus('snowball');
        const snowStim = snowAllowed
          ? snowballSim.getBestSnowballForSpecies(slot.speciesId, sb.x, sb.z)
          : null;
        const snowmanStim = snowAllowed ? snowballSim.getSnowmanStimulus() : null;
        // In Playdate Mode, Ptero rotates dive-bombing ground buddies with snow showers!
        let bomberTarget: { x: number; z: number } | null = null;
        if (snowAllowed && isPtero && isPlaydateActive()) {
          const picked = playdateDirector.pickSnowBomberBuddyTarget(activeMembers, 'ptero_mini');
          if (picked) {
            bomberTarget = { x: picked.x, z: picked.z };
          }
        }
        sb.setSnowStimuli(snowStim, snowmanStim, bomberTarget);
      }
      sb.setPlaydateActiveHint(isPlaydateActive());

      sb.update(dt, roomWorld.playArea, playerPos2);

      const evs = sb.drainEvents();
      if (evs.length > 0) {
        processCompanionEvents(slot, evs);
      }

      const slotSnap = sb.getSnapshot(roomWorld.playArea);
      slot.lastSnapshot = slotSnap;
      slot.actor.update(dt, slotSnap, playerHeadWorld);
      // Progressive tactile shimmer during active continuous petting/grooming bouts (OR = 4.76)
      if (
        slotSnap.boutProgress01 > 0.08 &&
        (slotSnap.state === 'PETTED' ||
          slotSnap.state === 'TICKLED' ||
          slotSnap.state === 'GROOMING_PREEN' ||
          slotSnap.state === 'NECK_HUG') &&
        nowBoutMs - lastBoutShimmerMs >= 280
      ) {
        lastBoutShimmerMs = nowBoutMs;
        slot.actor.getHeadWorldPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffb4c8, 0xffe066, 0xffffff], 3);
      }
      // Lv 8 Forever Legend rainbow-starlight trail during sprints, hops, tricks, stomp dances & flights!
      if (
        isSparkleTrailUnlocked(sb.profile.bondLevel) &&
        (slotSnap.isFlying ||
          slotSnap.clip === 'run' ||
          slotSnap.clip === 'happy_hop' ||
          slotSnap.clip === 'jump_up' ||
          slotSnap.clip === 'happy_dance' ||
          slotSnap.clip === 'trick_spin' ||
          slotSnap.state === 'STOMP_DANCE' ||
          slotSnap.state === 'RING_TOSS_CATCH' ||
          slotSnap.state === 'SURPRISE_EMOTE') &&
        Math.random() < dt * 13
      ) {
        particles.emitStarlightTrailMote(slotSnap);
      }
      slot.actor.getHeadWorldPosition(scratchHeadBubblePos);
      slot.thoughtBubble.update(
        dt,
        scratchHeadBubblePos,
        slotSnap.scale,
        slotSnap.thoughtBubble,
        slotSnap.thoughtBubbleIsGolden,
        slot.actor.getThoughtBubbleClearanceMeters(slotSnap.scale),
        slotSnap.thoughtBubbleSource,
      );

      if (sb.carryingBall) ballCarrierActor = slot.actor;
      if (isPtero) pteroTalonActor = slot.actor;
      if (slot.speciesId === roster.activeSpeciesId) {
        leadSnap = slotSnap;
      }
      // Subtle living touch: curving closely around the Lv 2+ nest rim makes the ferns sway gently!
      const nz = roomWorld.playArea.nestZone;
      if (
        nz &&
        sb.isHatchedAndReady() &&
        !sb.isFlyingState() &&
        sb.currentSurfaceId === null &&
        slotSnap.state !== 'SLEEPING' &&
        slotSnap.state !== 'IDLE'
      ) {
        const dNest = Math.hypot(sb.x - nz.x, sb.z - nz.z);
        if (dNest >= nz.radius - 0.02 && dNest <= nz.radius + 0.14) {
          eggNest.nudgePassingFernRustle(0.32);
        }
      }
    }

    const snap = leadSnap ?? brain.getSnapshot(roomWorld.playArea);
    syncBondVisuals();
    eggNest.update(dt);
    ballCarrierActor.getMouthWorldPosition(scratchMouth);
    pteroTalonActor.getTalonWorldPosition(scratchTalon);
    toys.update(dt, roomWorld.playArea, scratchMouth, scratchTalon);

    // Baby T-Rex Dino Tug-of-War Rope live flexing physics + Playdate Dino-vs-Dino tug chemistry!
    if (toys.isTugRopeActive()) {
      const rexSlot = getActiveSlotBySpecies('rex_baby');
      let rexMouthVec: THREE.Vector3 | null = null;
      if (rexSlot) {
        rexSlot.actor.getMouthWorldPosition(scratchTugMouth);
        rexMouthVec = scratchTugMouth;
      }
      const tugBuddySid = toys.getTugBuddySpecies();
      const tugBuddySlot = tugBuddySid ? getActiveSlotBySpecies(tugBuddySid) : undefined;
      let buddyMouthVec: THREE.Vector3 | null = null;
      if (tugBuddySlot) {
        tugBuddySlot.actor.getMouthWorldPosition(scratchTugBuddyMouth);
        buddyMouthVec = scratchTugBuddyMouth;
      }

      // Autonomous Playdate Dino-vs-Dino Tug (at most once per explicit player floor drop!)
      if (isPlaydateActive() && toys.isTugBuddyEligible() && rexMouthVec) {
        tugFloorIdleTimer += dt;
        if (tugFloorIdleTimer >= 1.4 && gimmicks.tryConsumeAutonomousRestTrigger('tug_rope')) {
          tugFloorIdleTimer = 0;
          toys.getTugFloorPosition(scratchPos);
          const pickedBuddy = playdateDirector.tryStartBuddyTug(activeMembers, scratchPos.x, scratchPos.z);
          if (pickedBuddy) {
            const bSlot = getActiveSlotBySpecies(pickedBuddy);
            if (bSlot) {
              gimmicks.activate('tug_rope', getGimmickCtx(), { phase: 'active' });
              bSlot.actor.getMouthWorldPosition(scratchTugBuddyMouth);
              toys.startTugBuddyPull(rexMouthVec, scratchTugBuddyMouth, pickedBuddy, 4.0);
              audio.playTugBite();
              showBondToast(
                `🪢 ${getPetDisplayName(rexSlot!.brain.profile, true)} & ${getPetDisplayName(bSlot.brain.profile, true)} Tug-of-War!`,
                2400,
                {
                  tone: 'action',
                  iconText: `🪢 🦖 ${speciesEmoji(pickedBuddy)}`,
                },
              );
            }
          }
        }
      } else {
        tugFloorIdleTimer = 0;
      }

      const tugEvents = toys.updateTugRope(
        dt,
        roomWorld.playArea.floorY,
        rexMouthVec,
        rexSlot?.brain.yaw ?? brain.yaw,
        buddyMouthVec,
      );
      for (let ti = 0; ti < tugEvents.length; ti++) {
        const tev = tugEvents[ti];
        if (tev.type === 'tug_creak') {
          audio.playTugGrowlCreak(tev.tension01);
          if (heldItem?.kind === 'tug_rope') {
            xrInput.pulseHaptics(heldItem.side, 0.25 + tev.intensity01 * 0.42, 48);
          }
        } else if (tev.type === 'tug_player_pop_win') {
          rexSlot?.brain.notifyTugPlayerPopWin();
        } else if (tev.type === 'tug_buddy_finish') {
          rexSlot?.brain.notifyTugRexTumbleWin();
          if (tugBuddySlot) {
            tugBuddySlot.brain.celebrateHop();
            tugBuddySlot.brain.awardBuddyBonus(10, false);
          }
          persistActiveRoster();
        }
      }
    } else {
      tugFloorIdleTimer = 0;
    }

    if (toys.hasActiveBandInstruments()) {
      activeBandLivePoses.length = 0;
      for (let i = 0; i < activeSlots.length && i < bandLivePosePool.length; i++) {
        const s = activeSlots[i];
        const snapS = s.lastSnapshot;
        if (
          !snapS ||
          (snapS.state !== 'BUDDY_BAND_JAM' && !(s.speciesId === 'ptero_mini' && snapS.state === 'TAKEOFF'))
        ) {
          continue;
        }
        const pose = bandLivePosePool[i];
        pose.speciesId = s.speciesId;
        pose.x = snapS.x;
        pose.y = snapS.y;
        pose.z = snapS.z;
        pose.yaw = snapS.yaw;
        pose.scale = snapS.scale;
        pose.arrived =
          snapS.state === 'BUDDY_BAND_JAM' &&
          snapS.clip !== 'walk' &&
          snapS.clip !== 'run' &&
          snapS.clip !== 'fly_flap';
        if (s.speciesId === 'ptero_mini') {
          s.actor.getMouthWorldPosition(bandMouthPosScratch);
          pose.mouthWorldPos = bandMouthPosScratch;
        } else {
          pose.mouthWorldPos = null;
        }
        activeBandLivePoses.push(pose);
      }
      toys.syncBandInstruments(dt, activeBandLivePoses, roomWorld.playArea.floorY);

      // Playdate 2.0: Live 120 BPM 4-Piece Storybook Acoustic Band Sequencer (zero-GC, spatially panned per dino!)
      if (bandJamMusicActive) {
        if (bandJamSoloTimer > 0) {
          bandJamSoloTimer = Math.max(0, bandJamSoloTimer - dt);
          if (bandJamSoloTimer === 0) bandJamSoloSpecies = null;
        }
        let anyArrived = false;
        for (let i = 0; i < activeBandLivePoses.length; i++) {
          if (activeBandLivePoses[i].arrived) {
            anyArrived = true;
            break;
          }
        }
        if (anyArrived) {
          bandJamStepAccum += dt;
          let stepsRun = 0;
          while (bandJamStepAccum >= BAND_JAM_STEP_SEC && stepsRun < 2) {
            bandJamStepAccum -= BAND_JAM_STEP_SEC;
            stepsRun++;
            const curStep = bandJamStepIndex;
            for (let i = 0; i < activeBandLivePoses.length; i++) {
              const p = activeBandLivePoses[i];
              if (!p.arrived) continue;
              const stepEv = getBandStepEvent(p.speciesId, curStep, bandJamSoloSpecies);
              if (!stepEv) continue;
              audio.withWorldSource(p.x, p.y + 0.24, p.z, false, () => {
                audio.playBandStep(stepEv);
              });
              if (stepEv.accent && curStep % 4 === 0) {
                toys.pulseBandInstrument(p.speciesId, false);
              }
              if (curStep % 8 === 0 && toys.getBandInstrumentPosition(p.speciesId, scratchPos)) {
                particles.burstMusicalNotes(scratchPos, 2, true);
              }
              if (p.speciesId === 'brachio_baby' && stepEv.bassHz && curStep % 8 === 0) {
                toys.spawnStompRipple(p.x, roomWorld.playArea.floorY, p.z);
              }
            }
            bandJamStepIndex = (curStep + 1) % BAND_JAM_TOTAL_STEPS;
          }
        }
      }
    }

    // Keep bitten treats anchored cleanly to each eating dino's mouth (and clean up any interrupted eats!)
    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      if (s.lastSnapshot?.state !== 'EATING') {
        toys.finishEatenTreatsBy(s.speciesId, false);
      }
      s.actor.getMouthWorldPosition(scratchPos);
      s.actor.getForwardDirection(scratchDir);
      toys.syncEatenTreatMouthAnchor(s.speciesId, scratchPos, scratchDir, dt);
    }

    if (winterSeasonActive && (snowballSim.hasActiveSnow() || heldItem?.kind === 'snowball')) {
      snowballSim.syncTalonCarried('ptero_mini', scratchTalon.x, scratchTalon.y, scratchTalon.z);
      snowActiveColliders.length = 0;
      for (let i = 0; i < activeSlots.length && i < snowDinoCollidersPool.length; i++) {
        const s = activeSlots[i];
        const c = snowDinoCollidersPool[i];
        c.speciesId = s.speciesId;
        c.x = s.brain.x;
        c.y = s.brain.y;
        c.z = s.brain.z;
        c.scale = getPetScale(s.brain.profile);
        c.isFlying = s.brain.isFlyingState();
        c.hatched = s.brain.isHatchedAndReady();
        snowActiveColliders.push(c);
      }
      const snowEvs: readonly SnowballEvent[] = snowballSim.step(
        dt,
        roomWorld.playArea,
        snowActiveColliders,
        playerHeadWorld,
      );
      for (let ei = 0; ei < snowEvs.length; ei++) {
        const sev = snowEvs[ei];
        if (sev.type === 'poof') {
          scratchPos.set(sev.x, sev.y, sev.z);
          if (sev.fromShred) {
            particles.burstSnowCurtain(scratchPos);
          } else {
            particles.burstSnowFlurry(scratchPos, sev.big ? 22 : 14, sev.big);
          }
          audio.withWorldSource(sev.x, sev.y, sev.z, false, () => {
            audio.playSnowPoof(sev.big);
          });
        } else if (sev.type === 'player_splash') {
          audio.playSnowPoof(false);
          audio.playSleighBellJingle(true);
          triggerFrostEdgeSplash();
          showBondToast(sev.fromBomber ? '❄️🦅 Snowball Bomber got you!!' : '❄️ Snowball SPLASH!!', 1800, {
            tone: 'action',
            iconText: sev.fromBomber ? '🦅 ❄️ 💥' : '❄️ 💥',
          });
        } else if (sev.type === 'dino_direct_hit') {
          const hitSlot = getActiveSlotBySpecies(sev.speciesId);
          if (hitSlot) {
            hitSlot.brain.onSnowballDirectHit(sev.snowballId, sev.highAirborne);
          }
        } else if (sev.type === 'giant_pop') {
          scratchPos.set(sev.x, sev.y, sev.z);
          particles.burstSnowFlurry(scratchPos, 30, true);
          audio.withWorldSource(sev.x, sev.y, sev.z, false, () => {
            audio.playSnowPoof(true);
            audio.playSleighBellJingle(true);
          });
          showBondToast('❄️💥 GIANT SNOWBALL POP!!', 2100, {
            tone: 'celebration',
            iconText: '❄️ 💥 ✨',
          });
        } else if (sev.type === 'snowman_stack') {
          audio.withWorldSource(sev.x, sev.y, sev.z, false, () => {
            audio.playSnowmanBuildChime(sev.stage);
          });
          scratchPos.set(sev.x, sev.y + 0.16, sev.z);
          particles.burstSnowFlurry(scratchPos, sev.stage >= 3 ? 24 : 12, sev.stage >= 3);
          showBondToast(
            sev.stage === 1
              ? '☃️ Snowman Base (1/3) — toss another snowball here!'
              : sev.stage === 2
                ? '☃️ Almost there (2/3) — 1 more snowball!'
                : '☃️ Mini Snowman Built!! Watch out — DINO SMASH incoming!!',
            2400,
            {
              tone: sev.stage >= 3 ? 'celebration' : 'action',
              iconText: sev.stage === 1 ? '⛄ ❄️' : sev.stage === 2 ? '⛄ 🧣' : '☃️ 🥕 ✨',
            },
          );
        } else if (sev.type === 'roll_trail') {
          scratchPos.set(sev.x, sev.y, sev.z);
          particles.burstSnowFlurry(scratchPos, 4, false);
          audio.withWorldSource(sev.x, sev.y, sev.z, false, () => {
            audio.playSnowCrunchRoll();
          });
        } else if (sev.type === 'buddy_splash') {
          const bSlot = getActiveSlotBySpecies(sev.speciesId);
          if (bSlot) {
            bSlot.brain.onSnowBuddySplash();
          }
        }
      }
      snowballRenderer.sync(snowballSim, dt);
    } else {
      snowballRenderer.sync(snowballSim, dt);
    }

    // Sync Quest 3 QuickRing3D live active-tool & Desire beacon without moving fixed clock angles!
    let ringDesireKind: QuickRingAction | null = null;
    if (
      snap.thoughtBubble &&
      (snap.thoughtBubbleSource === 'desire' || snap.thoughtBubbleSource === 'milestone')
    ) {
      const tb = snap.thoughtBubble;
      if (tb === 'food_berry') ringDesireKind = 'berry';
      else if (tb === 'food_fish') ringDesireKind = 'fish';
      else if (tb === 'food_fern') ringDesireKind = 'fern';
      else if (tb === 'food_leaves') ringDesireKind = 'leaf_branch';
      else if (tb === 'play_ball') ringDesireKind = 'ball';
      else if (tb === 'play_bubbles') ringDesireKind = 'bubbles';
      else if (tb === 'play_firefly') ringDesireKind = 'firefly';
      else if (tb === 'play_melon') ringDesireKind = 'melon';
      else if (tb === 'play_ring') ringDesireKind = 'flower_ring';
      else if (tb === 'play_tug_rope') ringDesireKind = 'tug_rope';
      else if (tb === 'play_sky_hoops') ringDesireKind = 'hoop';
      else if (tb === 'play_snowball') ringDesireKind = 'snowball';
      else if (tb === 'wearable_hat') ringDesireKind = 'wearable';
      else if (tb === 'trick_star' || tb === 'music_note') ringDesireKind = 'trick';
    }
    quickRing.setDesireBeacon(ringDesireKind);
    quickRing.setActiveTool((heldItem?.kind as QuickRingAction | undefined) ?? null);
    quickRing.update(dt);
    const activeParticleCam = getActiveTabletCamera();
    particles.update(dt, activeParticleCam.quaternion);

    // Optional Grown-Up Precautionary Cozy Break Timer: gently invites dinos into a cozy nest nap!
    const inActivePlaySession =
      !menuShowcaseActive &&
      (isArActive || isCameraArActive || isPhotoPlayroomActive || desktopInteractive || isTouchLivingRoom);
    if (!inActivePlaySession) {
      playSessionElapsedSec = 0;
      cozyBreakPromptedInSession = false;
    } else if (grownUpPrefs.breakTimerMin > 0 && !cozyBreakPromptedInSession) {
      playSessionElapsedSec += dt;
      if (playSessionElapsedSec >= grownUpPrefs.breakTimerMin * 60) {
        cozyBreakPromptedInSession = true;
        callDinosToBedtime();
        audio.playContentedHum();
        showBondToast('🌙 Sleepy dino! Great time for a 15-min eye break!', 5500, {
          tone: 'info',
          iconText: '🌙 💤 ✨',
        });
      }
    }

    if (desktopInteractive || tabletOverlayActive) {
      const poseReady = isPlaydateActive() && playdateDirector.isGatherPoseReady(activeMembers);
      overlay.setGatherPhotoReady(poseReady && !isArActive && !tabletOverlayActive);

      // Bi-directional Menu <-> Dino Synergy: Deep Desire Breadcrumbs + Live Portrait Micro-Badges!
      const desireTarget = getDesireActionTarget(snap.thoughtBubble, snap.thoughtBubbleSource, {
        speciesId: roster.activeSpeciesId,
        bondLevel: brain.profile.bondLevel,
      });
      if (tabletOverlayActive) {
        tabletHud.setDesireTarget(desireTarget);
        tabletHud.setRoomActionAvailability({
          hasCouch: roomWorld.playArea.hopSurfaces.length > 0,
          hasHighRoost: roomWorld.playArea.highRoosts.length > 0,
          hasWallCling: roomWorld.playArea.wallClings.length > 0,
        });
      } else if (desktopInteractive) {
        overlay.setDesireTarget(desireTarget);
      }
      for (let i = 0; i < activeSlots.length; i++) {
        const s = activeSlots[i];
        const sSnap = s.lastSnapshot ?? s.brain.getSnapshot(roomWorld.playArea);
        const badge = getPortraitMicroBadge({
          hatched: sSnap.state !== 'EGG_IDLE',
          state: sSnap.state,
          mood: sSnap.mood,
          thoughtBubble: sSnap.thoughtBubble,
          thoughtBubbleSource: sSnap.thoughtBubbleSource,
          tummyFullness01: sSnap.tummyFullness01,
        });
        if (tabletOverlayActive) tabletHud.setPortraitMicroBadge(s.speciesId, badge);
        if (desktopInteractive) overlay.setPortraitMicroBadge(s.speciesId, badge);
      }

      const activeToolKey = tabletOverlayActive ? tabletHud.getActiveTool() : overlay.getActiveTool();
      const key = `${brain.profile.speciesId}:${brain.profile.nickname ?? ''}:${activeSlots.length}:${snap.state}:${snap.mood}:${snap.currentSurfaceId ?? 'floor'}:${snap.roostLabel ?? ''}:${snap.isWallClinging}:${snap.isHandPerched}:${snap.perchedHandSide ?? ''}:${snap.groomZone ?? ''}:${snap.hoopCombo}:${desktopRightHandOffered}:${desktopLeftHandOffered}:${tabletScreenPerchOffered}:${tabletLockingFloorForScan}:${tabletScanningRoom}:${tabletPlacingNest}:${toys.isThermalActive()}:${brain.profile.bondLevel}:${brain.profile.bondXp}:${brain.profile.equippedHat ?? ''}:${brain.profile.equippedNeck ?? ''}:${brain.profile.equippedFace ?? ''}:${brain.profile.bondV3?.stampsToday?.length ?? 0}:${snap.pendingMilestone?.id ?? ''}:${snap.thoughtBubble ?? ''}:${activeToolKey}`;
      if (key !== lastReadoutKey) {
        lastReadoutKey = key;
        if (tabletOverlayActive) {
          updateTabletHint();
        } else {
          updateHintForState();
        }
      }
    }

    // ---- Cute Off-Screen Dino Indicator Bubbles (2D Screen Devices + Quest 3 Stereo 3D) ----
    const show2dBubbles =
      !hidingNestAndDinos && !tabletPlacingNest && (desktopInteractive || tabletOverlayActive);
    const showQuest3dBubbles = !hidingNestAndDinos && !questScanningRoom && isArActive && !isHandheldAr;
    if (show2dBubbles || showQuest3dBubbles) {
      offscreenActiveTargets.length = 0;
      for (let i = 0; i < activeSlots.length && i < offscreenTargetsPool.length; i++) {
        const slot = activeSlots[i];
        const slotSnap = slot.lastSnapshot ?? slot.brain.getSnapshot(roomWorld.playArea);
        const entry = offscreenTargetsPool[i];
        entry.speciesId = slot.speciesId;
        entry.hatched = slotSnap.state !== 'EGG_IDLE';
        entry.nickname = slot.brain.profile.nickname ?? null;
        entry.suppressed = slotSnap.isHandPerched;

        if (!entry.hatched) {
          entry.worldX = nestPos.x;
          entry.worldY = nestPos.y + 0.22;
          entry.worldZ = nestPos.z;
          entry.charmEmoji = null;
          entry.hasGoldenDesire = false;
          entry.lively = false;
        } else {
          slot.actor.getHeadWorldPosition(scratchOffscreenHead);
          entry.worldX = scratchOffscreenHead.x;
          entry.worldY = scratchOffscreenHead.y;
          entry.worldZ = scratchOffscreenHead.z;

          const charm = deriveOffscreenCharm({
            hatched: entry.hatched,
            state: slotSnap.state,
            mood: slotSnap.mood,
            carryingBall: slotSnap.carryingBall,
            carryingTreasure: slotSnap.carryingTreasure,
            isFlying: slotSnap.isFlying,
            roostLabel: slotSnap.roostLabel,
            isWallClinging: slotSnap.isWallClinging,
            thoughtBubble: slotSnap.thoughtBubble,
            thoughtBubbleSource: slotSnap.thoughtBubbleSource,
          });
          entry.charmEmoji = charm.charmEmoji ?? null;
          entry.hasGoldenDesire = charm.hasGoldenDesire;
          entry.lively =
            charm.hasGoldenDesire ||
            slotSnap.carryingBall ||
            slotSnap.carryingTreasure ||
            slotSnap.isFlying ||
            slotSnap.state === 'HAPPY_HOP' ||
            slotSnap.state === 'FETCH_CHASE' ||
            slotSnap.state === 'BUDDY_PLAY' ||
            slotSnap.state === 'BUBBLE_CHASE';
        }
        offscreenActiveTargets.push(entry);
      }

      if (show2dBubbles) {
        offscreenBubbleHud.mountInto(tabletOverlayActive ? tabletHud.overlayRoot : container);
        const activeCam = getActiveTabletCamera();
        activeCam.getWorldPosition(scratchCamPos);
        activeCam.getWorldDirection(scratchCamFwd);
        scratchCamUp.set(0, 1, 0).applyQuaternion(activeCam.quaternion).normalize();
        scratchCamRight.crossVectors(scratchCamFwd, scratchCamUp).normalize();
        if (scratchCamRight.lengthSq() < 1e-4) scratchCamRight.set(1, 0, 0);

        const m = activeCam.projectionMatrix.elements;
        const m0 = Math.abs(m[0]);
        const m5 = Math.abs(m[5]);
        offscreenCamBasis.pos.x = scratchCamPos.x;
        offscreenCamBasis.pos.y = scratchCamPos.y;
        offscreenCamBasis.pos.z = scratchCamPos.z;
        offscreenCamBasis.forward.x = scratchCamFwd.x;
        offscreenCamBasis.forward.y = scratchCamFwd.y;
        offscreenCamBasis.forward.z = scratchCamFwd.z;
        offscreenCamBasis.right.x = scratchCamRight.x;
        offscreenCamBasis.right.y = scratchCamRight.y;
        offscreenCamBasis.right.z = scratchCamRight.z;
        offscreenCamBasis.up.x = scratchCamUp.x;
        offscreenCamBasis.up.y = scratchCamUp.y;
        offscreenCamBasis.up.z = scratchCamUp.z;
        offscreenCamBasis.tanHalfFovX = m0 > 1e-4 ? 1 / m0 : 0.72;
        offscreenCamBasis.tanHalfFovY = m5 > 1e-4 ? 1 / m5 : 0.48;

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        offscreenViewport.width = vw;
        offscreenViewport.height = vh;
        offscreenViewport.top = tabletOverlayActive ? (vw < 520 ? 112 : 94) : 132;
        offscreenViewport.bottom = tabletOverlayActive ? (vw < 520 ? 104 : 114) : 118;
        offscreenViewport.left = vw < 520 ? 40 : 52;
        offscreenViewport.right = vw < 520 ? 40 : 52;

        offscreenBubbleHud.update(dt, true, offscreenActiveTargets, offscreenCamBasis, offscreenViewport);
        offscreenBubble3D.hideAll();
      } else {
        const xrHeadCam = renderer.xr.getCamera();
        xrHeadCam.getWorldPosition(scratchCamPos);
        xrHeadCam.getWorldDirection(scratchCamFwd);
        scratchCamUp.set(0, 1, 0).applyQuaternion(xrHeadCam.quaternion).normalize();
        scratchCamRight.crossVectors(scratchCamFwd, scratchCamUp).normalize();
        if (scratchCamRight.lengthSq() < 1e-4) scratchCamRight.set(1, 0, 0);

        offscreenCamBasis.pos.x = scratchCamPos.x;
        offscreenCamBasis.pos.y = scratchCamPos.y;
        offscreenCamBasis.pos.z = scratchCamPos.z;
        offscreenCamBasis.forward.x = scratchCamFwd.x;
        offscreenCamBasis.forward.y = scratchCamFwd.y;
        offscreenCamBasis.forward.z = scratchCamFwd.z;
        offscreenCamBasis.right.x = scratchCamRight.x;
        offscreenCamBasis.right.y = scratchCamRight.y;
        offscreenCamBasis.right.z = scratchCamRight.z;
        offscreenCamBasis.up.x = scratchCamUp.x;
        offscreenCamBasis.up.y = scratchCamUp.y;
        offscreenCamBasis.up.z = scratchCamUp.z;

        offscreenBubble3D.update(dt, true, offscreenActiveTargets, offscreenCamBasis);
        offscreenBubbleHud.hideAll();
      }
    } else {
      offscreenBubbleHud.hideAll();
      offscreenBubble3D.hideAll();
    }

    // ---- Adaptive Texel-Snapped Shadow Frustum & AR Shadow Catcher Sync (zero GC) ----
    let shadowMinX = nestPos.x;
    let shadowMaxX = nestPos.x;
    let shadowMinZ = nestPos.z;
    let shadowMaxZ = nestPos.z;
    for (let i = 0; i < activeSlots.length; i++) {
      const sb = activeSlots[i].brain;
      if (Number.isFinite(sb.x) && Number.isFinite(sb.z)) {
        if (sb.x < shadowMinX) shadowMinX = sb.x;
        if (sb.x > shadowMaxX) shadowMaxX = sb.x;
        if (sb.z < shadowMinZ) shadowMinZ = sb.z;
        if (sb.z > shadowMaxZ) shadowMaxZ = sb.z;
      }
    }
    const shadowCenterX = (shadowMinX + shadowMaxX) * 0.5;
    const shadowCenterZ = (shadowMinZ + shadowMaxZ) * 0.5;
    const shadowFocusRadius = Math.max(
      0.75,
      Math.hypot(shadowMaxX - shadowMinX, shadowMaxZ - shadowMinZ) * 0.5 + 0.55,
    );
    const shadowFloorY = Number.isFinite(roomWorld.playArea.floorY) ? roomWorld.playArea.floorY : nestPos.y;
    const show3dLivingRoom =
      roomWorld.mockRoomGroup.visible &&
      !isArActive &&
      !isCameraArActive &&
      !isPhotoPlayroomActive &&
      !desktopPhotoBackdropActive;
    livingRoomActor.root.visible = show3dLivingRoom;
    if (show3dLivingRoom) {
      lightingRig.setQualityTier('living_room');
      lightingRig.setFixedShadowFrustum(LIVING_ROOM_SHADOW_BOUNDS);
      void livingRoomActor.ensureLoaded();
      livingRoomActor.setEarnedDailyStampCount(brain.profile.bondV3?.stampsToday?.length ?? 0);
      livingRoomController.step(dt, winterSeasonActive);
      // Drive the back-left Vintage Record Player acoustic loop & floating musical notes!
      if (!bandJamMusicActive && livingRoomController.recordTrack !== 'off') {
        const beatNotes = livingRoomController.advanceRecordPlayerStep(dt, winterSeasonActive);
        if (beatNotes) {
          audio.withWorldSource(-1.46, 0.62, -1.88, false, () => {
            for (let ni = 0; ni < beatNotes.length; ni++) {
              const bn = beatNotes[ni];
              audio.playRecordBeatNote(bn.instrument, bn.freqHz, bn.duration, bn.gain);
            }
          });
        }
        if (livingRoomController.consumeRecordNoteParticlePulse(dt)) {
          scratchPos.set(-1.46, 0.72, -1.88);
          particles.burstMusicalNotes(scratchPos, 2, true);
        }
      }
      const roomFrame = livingRoomActor.update(
        dt,
        performance.now() * 0.001,
        livingRoomController,
        winterSeasonActive,
      );
      desktopBg.copy(roomFrame.bgColor);
      if (scene.environment !== warmRoomEnvTex) scene.environment = warmRoomEnvTex;
      scene.environmentIntensity = roomFrame.envIntensity;
      scene.environmentRotation.set(0, 0, 0);
    } else {
      if (livingRoomController.recordTrack !== 'off') {
        livingRoomController.stopRecordPlayer();
      }
      lightingRig.setFixedShadowFrustum(null);
      if (isPhotoPlayroomActive || desktopPhotoBackdropActive) {
        lightingRig.setQualityTier('high');
      }
      if (scene.environment !== arEnvTex) scene.environment = arEnvTex;
      scene.environmentIntensity = 0.44;
      scene.environmentRotation.set(0, lightingRig.getKeyLightAzimuthRad(), 0);
    }
    syncLivingRoomHudState();
    lightingRig.update(dt, shadowCenterX, shadowFloorY, shadowCenterZ, shadowFocusRadius);
    if (roomWorld.shadowCatcherGroup.visible) {
      const shStyle = lightingRig.getShadowCatcherStyle();
      roomWorld.setShadowCatcherStyle(shStyle.tintHex, shStyle.opacity);
      roomWorld.syncShadowCatcherCenter(shadowCenterX, shadowFloorY, shadowCenterZ);
    }

    renderer.render(scene, camera);
  });

  // Lazy local-calendar-day & offline satiation sync on tab visibility resume (immune to DST & setInterval drift!)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const now = new Date();
      for (const slot of companions.values()) {
        slot.brain.syncCalendarNow(now);
      }
      persistActiveRoster();
      syncBondVisuals();
      if (menuShowcaseActive && !isArActive && !isCameraArActive && !isPhotoPlayroomActive) {
        syncMenuShowcaseBackdrop({ userInitiated: false });
      }
    } else if (showcaseCamera.isActive()) {
      stopShowcaseCameraPreview(true);
    }
  });
}

bootstrap().catch((err) => {
  console.error('AR Dino Pet failed to initialize:', err);
});
