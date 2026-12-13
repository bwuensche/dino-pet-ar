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
  type GimmickId,
  type GimmickTransitionContext,
} from './core/gimmickCoordinator.ts';
import { createProductionGimmickAdapter } from './render/gimmickAdapter.ts';
import { BandJamSequencer } from './core/bandJamSequencer.ts';
import {
  clearGrownUpPrefs,
  CozyBreakTimer,
  loadGrownUpPrefs as loadStoredGrownUpPrefs,
  persistGrownUpPrefs as persistStoredGrownUpPrefs,
} from './core/grownUpPrefs.ts';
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
import { getHerdFamiliarityLabel } from './core/bondingV3.ts';
import {
  addBondXp,
  BOND_XP_THRESHOLDS,
  clearAllWearables,
  createInitialProfileForSpecies,
  getBondProgress,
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
import { getDesireActionTarget, getPortraitMicroBadge, resolveShowcaseBackdropMode } from './core/kidMenu.ts';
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
import { photoLightingToEstimatedRoomLighting, type PhotoRoomCalibration } from './core/photoRoomScanner.ts';
import { DEFAULT_AR_FALLBACK_LIGHTING } from './core/lightEstimation.ts';
import {
  deriveOffscreenCharm,
  type CameraBasis,
  type ViewportSafeInsets,
} from './core/offscreenIndicator.ts';
import { computeForwardFloorSpot, computeScreenPerchPose } from './core/tabletGestures.ts';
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
import {
  getLivingRoomAtmosphere,
  LIVING_ROOM_SHADOW_BOUNDS,
  LivingRoomController,
  resolveInitialTimeOfDay,
  ROOM_TIME_OF_DAY_META,
  ROOM_TIME_OF_DAY_ORDER,
} from './core/livingRoom.ts';
import { isHandheldArSession, probeXrCapabilities, requestArSession } from './xr/xrSession.ts';
import { XrLightEstimator } from './xr/xrLightEstimator.ts';
import { CameraArSession, ShowcaseCameraPreview } from './xr/cameraArSession.ts';
import { captureAndScanVideoFrame, PhotoPlayroomSession } from './xr/photoPlayroomSession.ts';
import { RoomWorld } from './xr/roomWorld.ts';
import { XrInputAdapter } from './xr/inputAdapter.ts';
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
import { ThoughtBubble3D } from './render/xrUi/thoughtBubble.ts';
import { OffscreenBubble3D } from './render/xrUi/offscreenBubble3D.ts';
import { QuickRing3D, type QuickRingAction } from './render/xrUi/quickRing.ts';
import { RoomScanPanel3D } from './render/xrUi/roomScanPanel3D.ts';
import { EntryOverlay } from './ui/entryOverlay.ts';
import { TabletArHud } from './ui/tabletArHud.ts';
import { PhotoPlayroomModal } from './ui/photoPlayroomModal.ts';
import { StampCardModal } from './ui/stampCardModal.ts';
import { OffscreenBubbleHud } from './ui/offscreenBubbleHud.ts';
import { PwaInstallController } from './ui/pwaController.ts';
import type { CelebrationToastOptions, DesktopTool } from './core/kidMenu.ts';
import type { OffscreenDinoTarget } from './core/offscreenIndicator.ts';
import { BrainEventRouter, BUBBLE_RAINBOW_COLORS } from './app/brainEventRouter.ts';
import { InputDirector } from './app/inputDirector.ts';
import { WorldHotspotController } from './app/worldHotspots.ts';
import { XrInteractionController, type CompanionZoneHit } from './app/xrInteractionController.ts';

const EMPTY_HOOP_STIMS: ReturnType<ToyManager['getHoopStimuli']> = [];

function speciesEmoji(sid: SpeciesId): string {
  return getSpeciesConfig(sid).emoji;
}

async function bootstrap(): Promise<void> {
  const bootParams = new URLSearchParams(window.location.search);
  const winterSeasonActive = isWinterSeason(new Date(), window.location.search);
  const rawQaBond = Number(bootParams.get('bondLevel'));
  const qaBondLevelOverride: BondLevel | null =
    Number.isInteger(rawQaBond) && rawQaBond >= 1 && rawQaBond <= 8 ? (rawQaBond as BondLevel) : null;
  if (bootParams.get('testground') === '1') {
    const { launchSpatialTestGround } = await import('./dev/spatialTestGround.ts');
    launchSpatialTestGround();
    return;
  }
  const animReviewTarget = parseAnimReviewParams(window.location.search);
  if (animReviewTarget.active) {
    const { launchAnimReviewStudio } = await import('./dev/animReviewStudio.ts');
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
  const cozyBreakTimer = new CozyBreakTimer();
  const grownUpPrefs = loadStoredGrownUpPrefs(storage);
  const persistGrownUpPrefs = (): void => {
    persistStoredGrownUpPrefs(storage, grownUpPrefs);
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

  const companionHitBuf: THREE.Intersection[] = [];

  const findActiveCompanionByPetRay = (
    rc: THREE.Raycaster,
    out?: CompanionZoneHit,
  ): CompanionZoneHit | null => {
    const ray = rc.ray;
    // Check Lead Dino first, then buddies against fine bone-bound pet/groom zones
    const leadZone = dinoActor.raycastPetZone(ray);
    const leadSlot = companions.get(roster.activeSpeciesId);
    if (leadZone && leadSlot && activeSlots.includes(leadSlot)) {
      if (out) {
        out.slot = leadSlot;
        out.zone = leadZone;
        return out;
      }
      return { slot: leadSlot, zone: leadZone };
    }
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (slot === leadSlot || !slot.brain.isHatchedAndReady()) continue;
      const z = slot.actor.raycastPetZone(ray);
      if (z) {
        if (out) {
          out.slot = slot;
          out.zone = z;
          return out;
        }
        return { slot, zone: z };
      }
    }
    // Forgiving body fallback via each dino's hitTarget using caller's raycaster (never stale local raycaster!)
    let bestSlot: CompanionSlot | null = null;
    let bestDist = Infinity;
    let bestHitY = 0;
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      companionHitBuf.length = 0;
      rc.intersectObject(slot.actor.hitTarget, false, companionHitBuf);
      if (companionHitBuf.length > 0 && companionHitBuf[0].distance < bestDist) {
        bestDist = companionHitBuf[0].distance;
        bestSlot = slot;
        bestHitY = companionHitBuf[0].point.y;
      }
    }
    if (bestSlot) {
      const scale = bestSlot.actor.root.scale.y;
      const fallbackZone = bestHitY > bestSlot.brain.y + 0.22 * scale ? 'head' : 'belly';
      if (out) {
        out.slot = bestSlot;
        out.zone = fallbackZone;
        return out;
      }
      return { slot: bestSlot, zone: fallbackZone };
    }
    return null;
  };

  const findActiveCompanionByHitRay = (rc: THREE.Raycaster = raycaster): CompanionSlot | null => {
    let best: CompanionSlot | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      companionHitBuf.length = 0;
      rc.intersectObject(slot.actor.hitTarget, false, companionHitBuf);
      if (companionHitBuf.length > 0 && companionHitBuf[0].distance < bestDist) {
        bestDist = companionHitBuf[0].distance;
        best = slot;
      }
    }
    return best;
  };

  const findActiveCompanionByPoint = (
    worldPoint: THREE.Vector3,
    out?: CompanionZoneHit,
  ): CompanionZoneHit | null => {
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      const z = slot.actor.hitTestPointZone(worldPoint);
      if (z) {
        if (out) {
          out.slot = slot;
          out.zone = z;
          return out;
        }
        return { slot, zone: z };
      }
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
  const bandJamSequencer = new BandJamSequencer();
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
    const wasActive = bandJamSequencer.stop();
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
      bandJamSequencer.start();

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
    if (!bandJamSequencer.triggerBeat(performance.now(), soloSpeciesId)) return;
    audio.unlock();
    const beatNum = playdateDirector.getBandBeatCount() + 1;
    const isAccent = soloSpeciesId !== null || beatNum % 4 === 0;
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
      xrInteractions.clearHeldItem();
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
    xrInteractions.clearHeldItem();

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
        inputDirector.clearTugDragState();
        tugFloorIdleTimer = 0;
      },
      clearHandPerchOffers: clearHandPerchOffersState,
      stopBandJam: (playFinale) => {
        playdateDirector.stopBandJam(activeMembers);
        stopBandJamMusic(playFinale);
      },
      clearHeldInputIfMatches: (id) => {
        xrInteractions.clearHeldItemForGimmick(id);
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
    xrInteractions.clearHeldItem();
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
      xrInteractions.clearHeldItem();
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
    xrInteractions.clearHeldItem();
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
      xrInteractions.clearHeldItem();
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
    xrInteractions.clearHeldItem();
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
    xrInteractions.clearHeldItem();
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
    xrInteractions.clearHeldItem();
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
    xrInteractions.clearHeldItem();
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
      cozyBreakTimer.reset();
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
        clearGrownUpPrefs(storage);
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

  // ---- Reusable Scratch Objects (Zero Per-Frame Allocations) ----
  const raycaster = new THREE.Raycaster();
  const cameraArCenterNdc = new THREE.Vector2(0, 0);
  const playerHeadWorld = new THREE.Vector3();
  const scratchPos = new THREE.Vector3();
  const scratchDir = new THREE.Vector3();
  const scratchMouth = new THREE.Vector3();
  const scratchTalon = new THREE.Vector3();
  const scratchReticle = new THREE.Vector3();
  const scratchCarryPos = new THREE.Vector3();
  const scratchTugMouth = new THREE.Vector3();
  const scratchTugBuddyMouth = new THREE.Vector3();
  const frameTimer = new THREE.Timer();
  frameTimer.connect(document);
  let lastBoutShimmerMs = 0;

  const worldHotspots = new WorldHotspotController({
    audio,
    particles,
    eggNest,
    livingRoomActor,
    livingRoomController,
    toys,
    bubbleSim,
    gimmicks,
    nestPos,
    getLeadBrain: () => brain,
    getActiveSlots: () => activeSlots,
    getRoomPlayArea: () => roomWorld.playArea,
    isPlaydateActive,
    isWinterSeasonActive: () => winterSeasonActive,
    isBandJamMusicActive: () => bandJamSequencer.isActive(),
    stopBandJamMusic,
    getGimmickCtx,
    callDinosToBedtime,
    spawnBubbleFountain,
    restoreDefaultLighting,
    syncLivingRoomHudState,
    showBondToast,
    persistActiveRoster,
    refreshHints: () => {
      updateHintForState();
      updateTabletHint();
    },
    nowSec: () => performance.now() * 0.001,
  });

  // ---- Unified Desktop & Handheld Touch Input Director ----
  const inputDirector = new InputDirector({
    renderer,
    camera,
    controls,
    overlay,
    tabletHud,
    roomWorld,
    eggNest,
    worldHotspots,
    toys,
    bubbleSim,
    bubbleRenderer,
    snowballSim,
    particles,
    audio,
    gimmicks,
    playdateDirector,
    cameraAr,
    photoPlayroom,
    storage,
    playerHeadWorld,
    nestPos,
    getRoster: () => roster,
    getLeadBrain: () => brain,
    getLeadActor: () => dinoActor,
    getActiveSlots: () => activeSlots,
    getActiveMembers: () => activeMembers,
    getActiveSlotBySpecies,
    findActiveCompanionByPetRay,
    findActiveCompanionByHitRay,
    isDesktopInteractive: () => desktopInteractive,
    isMenuShowcaseActive: () => menuShowcaseActive,
    isArActive: () => isArActive,
    isTabletOverlayActive: () => tabletOverlayActive,
    isTouchLivingRoom: () => isTouchLivingRoom,
    isCameraArActive: () => isCameraArActive,
    isPhotoPlayroomActive: () => isPhotoPlayroomActive,
    isDesktopPhotoBackdropActive: () => desktopPhotoBackdropActive,
    isTabletScanningRoom: () => tabletScanningRoom,
    isTabletPlacingNest: () => tabletPlacingNest,
    setTabletPlacingNest: (placing) => {
      tabletPlacingNest = placing;
    },
    isPlaydateActive,
    isWinterSeasonActive: () => winterSeasonActive,
    getSavedPhotoRoom: () => savedPhotoRoom,
    syncPhotoRoomLibraryState,
    getActiveTabletCamera,
    getActiveCameraBasis,
    getGimmickCtx,
    clearDesktopHandPerchOffers: () => {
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
    },
    clearTabletScreenPerchOffer: () => {
      tabletScreenPerchOffered = false;
      tabletHud.setScreenPerchActive(false);
    },
    toggleDesktopHandPerch,
    triggerDesktopClapRecall,
    spawnDesktopThermal,
    spawnDesktopHoops,
    triggerDesktopGroom,
    triggerDesktopHighRoost,
    triggerDesktopWallCling,
    triggerPlaySparAction,
    spawnMelonBowlingAction,
    triggerBrachioTablePeekAction,
    triggerBrachioNeckHugAction,
    triggerBrachioStompDanceAction,
    togglePlaydateMode,
    triggerBandJam,
    hitBandJamBeat,
    triggerPicnicScatter,
    triggerGatherPose,
    toggleXylophoneAction,
    cycleRoomTimeOfDay,
    selectDesktopTool,
    applySelectedTool,
    triggerMenuShowcaseGreet,
    spawnTabletThermal,
    confirmTabletNestPlacement,
    focusLeadSpecies,
    popBubbleWithJuice,
    spawnBubbleFountain,
    showBondToast,
    persistActiveRoster,
    updateHintForState,
    updateTabletHint,
  });
  inputDirector.attach();

  // ---- Quest 3 AR Hand Tracking + Touch Plus Frame Interaction Controller ----
  const xrInteractions = new XrInteractionController({
    renderer,
    scene,
    xrInput,
    quickRing,
    roomScanPanel3D,
    roomWorld,
    eggNest,
    worldHotspots,
    toys,
    bubbleSim,
    snowballSim,
    particles,
    audio,
    gimmicks,
    playdateDirector,
    playerHeadWorld,
    nestPos,
    arRightPerchRing,
    arLeftPerchRing,
    arSparShieldRing,
    getRoster: () => roster,
    getLeadBrain: () => brain,
    getLeadActor: () => dinoActor,
    getActiveSlots: () => activeSlots,
    getActiveMembers: () => activeMembers,
    getActiveSlotBySpecies,
    findActiveCompanionByPoint,
    findActiveCompanionByPetRay,
    findActiveCompanionByHitRay,
    isArActive: () => isArActive,
    isTabletOverlayActive: () => tabletOverlayActive,
    isArNestPlaced: () => arNestPlaced,
    placeQuestNestAtReticle: (reticle) => {
      arNestPlaced = true;
      questNeedsInitialPlacement = false;
      questFloorSnapped = roomWorld.hasQuestNativeFloorPlane();
      nestPos.x = reticle.x;
      nestPos.z = reticle.z;
      if (roomWorld.hasQuestNativeSpatialData()) {
        // Keep Quest 3 native Space Setup intact and never let a slightly noisy hit-test sink the egg below the floor plane!
        const floorY = roomWorld.playArea.floorY;
        nestPos.y = Math.abs(reticle.y - floorY) <= 0.25 ? Math.max(reticle.y, floorY) : reticle.y;
        roomWorld.setNestAnchorXZ(nestPos.x, nestPos.z);
      } else {
        nestPos.y = reticle.y;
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
    },
    isPlaydateActive,
    isWinterSeasonActive: () => winterSeasonActive,
    isQuestScanningRoom: () => questScanningRoom,
    getQuestPanelPokeLockUntilMs: () => questPanelPokeLockUntilMs,
    getGimmickCtx,
    finishQuestRoomScan,
    markQuestEggAnchorPlaced: () => {
      if (!arNestPlaced) {
        arNestPlaced = true;
        questNeedsInitialPlacement = false;
        questFloorSnapped = roomWorld.hasQuestNativeFloorPlane();
        roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
      }
    },
    focusLeadSpecies,
    switchSpecies,
    togglePlaydateMode,
    togglePlaydateMemberInRoom,
    triggerPicnicScatter,
    triggerGatherPose,
    triggerBandJam,
    hitBandJamBeat,
    toggleXylophoneAction,
    spawnMelonBowlingAction,
    triggerBrachioStompDanceAction,
    handleTugPlayerRelease: () => inputDirector.handleTugPlayerRelease(),
    popBubbleWithJuice,
    spawnBubbleFountain,
    showBondToast,
    persistActiveRoster,
  });
  xrInteractions.attachControllers();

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

  const brainEventRouter = new BrainEventRouter({
    audio,
    particles,
    eggNest,
    toys,
    bubbleSim,
    snowballSim,
    playdateDirector,
    gimmicks,
    xrInput,
    livingRoomController,
    isLivingRoomVisible: () => livingRoomActor.root.visible,
    quickRing,
    hud: {
      markNewUnlocks: (payload) => {
        tabletHud.markNewUnlocks(payload);
        overlay.markNewUnlocks(payload);
      },
      openFunTab: (targetTab) => {
        if (tabletOverlayActive) tabletHud.openFunTab(targetTab);
        else if (desktopInteractive) overlay.openDesktopFunTab(targetTab);
      },
      setHint: (text) => overlay.setHint(text),
      pulseBondBar,
      showBondToast,
    },
    nestPos,
    playerHeadWorld,
    getRoomPlayArea: () => roomWorld.playArea,
    getRoster: () => roster,
    getActiveMembers: () => activeMembers,
    getActiveSlots: () => activeSlots,
    getCompanionBySpecies: (sid) => companions.get(sid),
    getActiveSlotBySpecies,
    isPlaydateActive,
    isWinterSeasonActive: () => winterSeasonActive,
    isMenuShowcaseActive: () => menuShowcaseActive,
    isBandJamMusicActive: () => bandJamSequencer.isActive(),
    getHeldItem: () => xrInteractions.getHeldItem(),
    clearHeldItem: () => {
      xrInteractions.clearHeldItem();
    },
    getGimmickCtx,
    popBubbleWithJuice,
    syncPlaydateUi,
    persistActiveRoster,
    nowMs: () => performance.now(),
  });

  const processCompanionEvents = (slot: CompanionSlot, events: readonly BrainEvent[]): void => {
    brainEventRouter.dispatch(slot, events);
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

  // Hoisted zero-GC Band Jam step handler (allocated once outside setAnimationLoop!)
  const onBandJamStep = (
    p: BandInstrumentLivePose,
    stepEv: Parameters<AudioEngine['playBandStep']>[0],
    curStep: number,
  ): void => {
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
  };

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
          xrInteractions.processFrame(xrFrame, refSpace, dt);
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
        const pt = inputDirector.resolveTabletFloorPoint(hits, scratchReticle, 3.2, raycaster.ray.direction);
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
    const currentHeldItem = xrInteractions.getHeldItem();
    if (
      gimmicks.isActiveOrResting('bubbles') &&
      bubbleSim.getActiveCount() === 0 &&
      currentHeldItem?.kind !== 'bubbles'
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
      currentHeldItem &&
      (currentHeldItem.kind === 'ball' ||
        currentHeldItem.kind === 'amber' ||
        currentHeldItem.kind === 'melon' ||
        currentHeldItem.kind === 'flower_ring' ||
        currentHeldItem.kind === 'tug_rope' ||
        currentHeldItem.kind === 'snowball')
    ) {
      const activeHeldHand = currentHeldItem.side === 'left' ? xrInput.left.snapshot : xrInput.right.snapshot;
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
    inputDirector.stepPettingStrokes(dt, nowBoutMs);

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
          if (currentHeldItem?.kind === 'tug_rope') {
            xrInput.pulseHaptics(currentHeldItem.side, 0.25 + tev.intensity01 * 0.42, 48);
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
      bandJamSequencer.step(dt, activeBandLivePoses, onBandJamStep);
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

    if (winterSeasonActive && (snowballSim.hasActiveSnow() || currentHeldItem?.kind === 'snowball')) {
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
    quickRing.setActiveTool((currentHeldItem?.kind as QuickRingAction | undefined) ?? null);
    quickRing.update(dt);
    const activeParticleCam = getActiveTabletCamera();
    particles.update(dt, activeParticleCam.quaternion);

    // Optional Grown-Up Precautionary Cozy Break Timer: gently invites dinos into a cozy nest nap! (zero-GC)
    const inActivePlaySession =
      !menuShowcaseActive &&
      (isArActive || isCameraArActive || isPhotoPlayroomActive || desktopInteractive || isTouchLivingRoom);
    if (cozyBreakTimer.step(dt, inActivePlaySession, grownUpPrefs.breakTimerMin)) {
      callDinosToBedtime();
      audio.playContentedHum();
      showBondToast('🌙 Sleepy dino! Great time for a 15-min eye break!', 5500, {
        tone: 'info',
        iconText: '🌙 💤 ✨',
      });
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
      if (!bandJamSequencer.isActive() && livingRoomController.recordTrack !== 'off') {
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
