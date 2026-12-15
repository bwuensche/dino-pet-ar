import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import './style.css';
import { parseAnimReviewParams } from './core/platform/animReviewParams.ts';
import { isHandheldTouchDevice } from './core/platform/cameraArMath.ts';
import {
  clearAdaptiveQualityTier,
  loadAdaptiveQualityTier,
} from './core/persistence/adaptiveQualityStore.ts';
import { GimmickCoordinator } from './core/gameplay/gimmickCoordinator.ts';
import {
  clearGrownUpPrefs,
  loadGrownUpPrefs as loadStoredGrownUpPrefs,
  persistGrownUpPrefs as persistStoredGrownUpPrefs,
} from './core/persistence/grownUpPrefsStore.ts';
import { CozyBreakTimer, resolveWebGlAntialias } from './core/platform/sessionState.ts';
import {
  AdaptiveQualityBridge,
  preloadDeferredPlayroomAssets,
  resolveBootDisplayCaps,
} from './app/adaptiveQualityBridge.ts';
import { LivingRoomController, resolveInitialTimeOfDay } from './core/gameplay/livingRoom.ts';
import { NestInteractionController } from './core/gameplay/nestInteractions.ts';
import { PetBrain } from './core/brain/petBrain.ts';
import {
  addBondXp,
  BOND_XP_THRESHOLDS,
  isMusicalRainbowBallUnlocked,
  isXylophoneUnlocked,
} from './core/domain/bondProgression.ts';
import type { BondLevel } from './core/domain/petState.ts';
import { getEffectiveOutfit } from './core/domain/wearables.ts';
import { PlaydateDirector } from './core/gameplay/playdateDirector.ts';
import {
  clearPlayerProfiles,
  getActivePlayerProfile,
  loadPlayerProfiles,
} from './core/persistence/saveStore.ts';
import { isWinterSeason } from './core/domain/seasons.ts';
import type { ShowcaseStageRect } from './core/hud/showcaseCamera.ts';
import { PlayroomToySims } from './core/sims/playroomToysSim.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig } from './core/domain/species.ts';
import { AudioEngine } from './render/audio/audioEngine.ts';
import { BubbleRenderer } from './render/toys/bubbleRenderer.ts';
import { DinoActor } from './render/dino/dinoActor.ts';
import { EggNestActor } from './render/scene/eggNestActor.ts';
import { createProductionGimmickAdapter } from './render/toys/gimmickAdapter.ts';
import { initSharedGltfLoaders } from './render/scene/gltfLoaders.ts';
import { SceneLightingRig } from './render/scene/lightingRig.ts';
import { createWarmLivingRoomEnvironment, LivingRoomActor } from './render/scene/livingRoomActor.ts';
import { ParticlePool } from './render/scene/particlePool.ts';
import { SharedPrototypeRegistry } from './render/scene/sharedPrototypeRegistry.ts';
import { SnowballRenderer } from './render/toys/snowballRenderer.ts';
import { ToyManager } from './render/toys/toyManager.ts';
import { OffscreenBubble3D } from './render/xrUi/offscreenBubble3D.ts';
import { QuickRing3D } from './render/xrUi/quickRing3D.ts';
import { RoomScanPanel3D } from './render/xrUi/roomScanPanel3D.ts';
import { ThoughtBubble3D } from './render/xrUi/thoughtBubble3D.ts';
import { EntryScreen } from './ui/entryScreen.ts';
import { OffscreenBubbleHud } from './ui/offscreenBubbleHud.ts';
import { PhotoPlayroomModal } from './ui/photoPlayroomModal.ts';
import { PlayroomHud } from './ui/playroomHud.ts';
import { PwaInstallController } from './ui/pwaController.ts';
import { ScreenOverlays } from './ui/screenOverlays.ts';
import { StampCardModal } from './ui/stampCardModal.ts';
import { CameraArSession } from './xr/sessions/cameraArSession.ts';
import { XrInputAdapter } from './xr/inputAdapter.ts';
import { PhotoPlayroomSession } from './xr/sessions/photoPlayroomSession.ts';
import { RoomWorld } from './xr/spatial/roomWorld.ts';
import { XrLightEstimator } from './xr/sessions/xrLightEstimator.ts';
import { probeXrCapabilities } from './xr/sessions/xrSession.ts';
import { BandJamController } from './app/bandJamController.ts';
import { BrainEventRouter } from './app/brainEventRouter.ts';
import { CompanionPool } from './app/companionPool.ts';
import { InputDirector } from './app/inputDirector.ts';
import { PlayroomActions } from './app/playroomActions.ts';
import { PlayroomLoop } from './app/playroomLoop.ts';
import {
  createPerchAndSparGuides,
  createPlayroomRuntime,
  type CompanionSlot,
} from './app/playroomRuntime.ts';
import { SessionController } from './app/sessionController.ts';
import { WorldHotspotController } from './app/worldHotspots.ts';
import { XrInteractionController } from './app/xrInteractionController.ts';

async function bootstrap(): Promise<void> {
  const bootStartMs = performance.now();
  const bootParams = new URLSearchParams(window.location.search);
  const perfBenchParam = bootParams.get('perfBench');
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

  const isHandheldBoot =
    bootParams.get('tabletUi') === '1' ||
    bootParams.get('iosPreview') === '1' ||
    isHandheldTouchDevice({
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      platform: typeof navigator !== 'undefined' ? navigator.platform : '',
      maxTouchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
      coarsePointer:
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches,
    });
  const storage = typeof window !== 'undefined' ? window.localStorage : null;
  const bootCores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : null;
  const initialSavedTier = isHandheldBoot ? (loadAdaptiveQualityTier(storage) ?? 0) : 0;
  const bootCaps = resolveBootDisplayCaps(
    window.devicePixelRatio,
    isHandheldBoot,
    bootCores,
    initialSavedTier,
  );

  const renderer = new THREE.WebGLRenderer({
    antialias: resolveWebGlAntialias({
      devicePixelRatio: window.devicePixelRatio,
      isHandheldDevice: isHandheldBoot,
    }),
    alpha: true,
    powerPreference: 'high-performance',
  });
  const applyDisplayCaps = (handheld: boolean, rig?: SceneLightingRig): void => {
    const caps = resolveBootDisplayCaps(window.devicePixelRatio, handheld, bootCores, initialSavedTier);
    renderer.setPixelRatio(caps.pixelRatio);
    if (rig) rig.setMaxShadowMapSize(caps.maxShadowMapSize);
  };
  applyDisplayCaps(isHandheldBoot);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  container.appendChild(renderer.domElement);
  initSharedGltfLoaders(renderer);
  const scene = new THREE.Scene();
  const desktopBg = new THREE.Color(0xdbe8e6);
  scene.background = desktopBg;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const arEnvTex = pmrem.fromScene(roomEnv, 0.04, 0.1, 100, { size: 128 }).texture;
  roomEnv.dispose();
  const warmRoomEnvTex = createWarmLivingRoomEnvironment(renderer, pmrem);
  pmrem.dispose();
  const pmremDoneMs = performance.now();
  scene.environment = warmRoomEnvTex;
  scene.environmentIntensity = 0.5;
  const lightingRig = new SceneLightingRig(scene, renderer);
  applyDisplayCaps(isHandheldBoot, lightingRig);
  const xrLightEstimator = new XrLightEstimator();
  const livingRoomController = new LivingRoomController(resolveInitialTimeOfDay(window.location.search));
  const nestInteractions = new NestInteractionController();
  const livingRoomActor = new LivingRoomActor({ lightHost: scene });
  livingRoomActor.setReducedAmbientFx(bootCaps.reducedAmbientFx);
  scene.add(livingRoomActor.root);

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

  // ---- Persistence, Core Sims, Scene Actors & Initial glTF Load ----
  const profilesState = loadPlayerProfiles(storage);
  const initialRoster = getActivePlayerProfile(profilesState).roster;
  if (qaBondLevelOverride !== null) {
    for (const sid of ALL_SPECIES_IDS) {
      const p = initialRoster.profiles[sid];
      if (!p) continue;
      p.hatched = true;
      const targetXp = BOND_XP_THRESHOLDS[qaBondLevelOverride];
      if (p.bondXp < targetXp) addBondXp(p, targetXp - p.bondXp);
    }
  }
  const initialSpeciesCfg = getSpeciesConfig(initialRoster.activeSpeciesId);
  const roomWorld = new RoomWorld(scene);
  const nestPos = { x: 0, y: 0, z: 0 };
  const playerHeadWorld = new THREE.Vector3();
  const initialBrain = new PetBrain(
    initialRoster.profiles[initialRoster.activeSpeciesId],
    { x: nestPos.x, z: nestPos.z },
    nestPos.y,
  );
  const toySims = new PlayroomToySims();
  const playdateDirector = new PlaydateDirector();
  const audio = new AudioEngine();
  audio.setSpecies(initialRoster.activeSpeciesId);
  const prototypes = new SharedPrototypeRegistry();
  const particles = new ParticlePool(scene);
  const eggNest = new EggNestActor(scene);
  const initialDinoActor = new DinoActor(scene, { prototypes, mobileBalanced: isHandheldBoot });
  initialDinoActor.setReducedShadowDetail(bootCaps.reducedShadowDetail);
  const initialThoughtBubble = new ThoughtBubble3D(scene);
  const bubbleRenderer = new BubbleRenderer(scene, toySims.bubbles);
  const toys = new ToyManager(scene, { prototypes, toySims });
  const xrInput = new XrInputAdapter();
  eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);

  const initialOutfit = getEffectiveOutfit(initialBrain.profile, winterSeasonActive);
  const needsWearablesAtBoot = Boolean(initialOutfit.hat || initialOutfit.neck || initialOutfit.face);
  const deferNestUpgrades = initialBrain.profile.bondLevel < 2 && qaBondLevelOverride === null;
  const [, , , probedCapabilities] = await Promise.all([
    needsWearablesAtBoot ? prototypes.loadWearables() : Promise.resolve(),
    eggNest.load(undefined, undefined, { deferUpgrades: deferNestUpgrades }),
    initialDinoActor.load(initialSpeciesCfg.modelPath, initialRoster.activeSpeciesId),
    probeXrCapabilities(),
  ]);
  const assetsLoadedMs = performance.now();
  initialDinoActor.mountSharedPrototypes();
  if (needsWearablesAtBoot) {
    initialDinoActor.applyWearables(initialOutfit.hat, initialOutfit.neck, initialOutfit.face);
  }
  const snowballRenderer = new SnowballRenderer(scene, prototypes, toySims.snowball);
  const initialSlot: CompanionSlot = {
    speciesId: initialRoster.activeSpeciesId,
    brain: initialBrain,
    actor: initialDinoActor,
    thoughtBubble: initialThoughtBubble,
    lastSnapshot: null,
  };
  eggNest.setSpeciesTint(initialSpeciesCfg.eggTintHex);
  eggNest.setHatchedImmediate(initialBrain.profile.hatched);
  eggNest.setWinterSeason(winterSeasonActive);

  const quickRing = new QuickRing3D(scene, prototypes);
  quickRing.setSpeciesMode(initialRoster.activeSpeciesId);
  quickRing.setWinterMode(winterSeasonActive);
  quickRing.setXylophoneUnlocked(isXylophoneUnlocked(initialBrain.profile.bondLevel));
  toys.setMusicalRainbowBallEnabled(isMusicalRainbowBallUnlocked(initialBrain.profile.bondLevel));

  const roomScanPanel3D = new RoomScanPanel3D(scene);
  const offscreenBubble3D = new OffscreenBubble3D(scene);
  const guides = createPerchAndSparGuides(scene);

  // ---- Preferences, URL Flags & Platform Adapters ----
  const cameraAr = new CameraArSession(container);
  const photoPlayroom = new PhotoPlayroomSession(container);
  const cozyBreakTimer = new CozyBreakTimer();
  const grownUpPrefs = loadStoredGrownUpPrefs(storage);
  const persistGrownUpPrefs = (): void => persistStoredGrownUpPrefs(storage, grownUpPrefs);
  audio.setMasterVolume(grownUpPrefs.volume01);

  const tabletUiPreviewParam = bootParams.get('tabletUi') === '1';
  const iosPreviewParam = bootParams.get('iosPreview') === '1';
  const photoRoomParam = bootParams.get('photoRoom') === '1';
  const littleExplorerParam = bootParams.get('littleExplorer');
  if (littleExplorerParam === '1') grownUpPrefs.littleExplorerMode = true;
  else if (littleExplorerParam === '0') grownUpPrefs.littleExplorerMode = false;

  const stampCard = new StampCardModal(document.body);
  stampCard.setWinterSeason(winterSeasonActive);
  const screenOverlays = new ScreenOverlays(container);
  const pwaController = new PwaInstallController();
  let getShowcaseStageRect: (() => ShowcaseStageRect | null) | null = null;
  let playroomLoop: PlayroomLoop | null = null;

  // ---- Shared PlayroomRuntime Seam (`src/app/playroomRuntime.ts`) ----
  const runtime = createPlayroomRuntime({
    render: { renderer, scene, camera, controls, container, desktopBg, storage },
    world: {
      roomWorld,
      eggNest,
      nestInteractions,
      toys,
      toySims,
      bubbleRenderer,
      snowballRenderer,
      particles,
      audio,
      playdateDirector,
      nestPos,
      playerHeadWorld,
      isWinterSeasonActive: () => winterSeasonActive,
    },
    livingRoom: { livingRoomActor, livingRoomController },
    ar: {
      lightingRig,
      quickRing,
      roomScanPanel3D,
      xrInput,
      xrLightEstimator,
      cameraAr,
      photoPlayroom,
      guides,
    },
    overlays: screenOverlays,
  });
  runtime.stampCard = stampCard;

  const warmUpShaders = async (targetObj: THREE.Object3D): Promise<void> => {
    if (typeof renderer.compileAsync !== 'function') return;
    try {
      const activeCam = runtime.session.isWebXrActive() ? renderer.xr.getCamera() : camera;
      await renderer.compileAsync(targetObj, activeCam, scene);
    } catch {
      // Non-fatal: WebGL falls back cleanly to lazy compilation on first draw
    }
  };
  livingRoomActor.setOnLoaded(() => {
    roomWorld.setMockRoomFallbackVisualsVisible(false);
    renderer.shadowMap.needsUpdate = true;
    void warmUpShaders(livingRoomActor.root);
  });

  let adaptiveQualityRef: AdaptiveQualityBridge | null = null;
  const session = new SessionController(runtime, {
    getShowcaseStageRect: () => getShowcaseStageRect?.() ?? null,
    onPhotoPreferredInMenu: () => {
      grownUpPrefs.preferredPlayMode = 'photo_room';
      persistGrownUpPrefs();
      entryScreen.setPreferredPlayMode('photo_room');
    },
    closeOverlaysForModeExit: () => stampCard.close(),
    onSyncViewportPixelRatio: (forceHandheld) => adaptiveQualityRef?.syncPixelRatioNow(forceHandheld),
  });
  runtime.session = session;
  void warmUpShaders(initialDinoActor.root);
  void warmUpShaders(eggNest.root);

  const actions = new PlayroomActions(runtime);
  runtime.actions = actions;

  const pool = new CompanionPool(runtime, {
    profilesState,
    qaBondLevelOverride,
    initialSlot,
    prototypes,
    warmUpShaders,
    mobileBalancedSkin: isHandheldBoot,
  });
  runtime.pool = pool;

  const bandJam = new BandJamController(runtime);
  runtime.bandJam = bandJam;

  const gimmicks = new GimmickCoordinator(
    createProductionGimmickAdapter({
      toys,
      toySims,
      playdateDirector,
      isBandJamActive: () => playdateDirector.isBandJamActive(pool.activeMembers),
      isHeldGimmick: (id): boolean => xrInteractions.isHoldingGimmick(id),
      clearTugInputState: () => {
        inputDirector.clearTugDragState();
        playroomLoop?.resetTugIdleTimer();
      },
      clearHandPerchOffers: () => actions.clearHandPerchOffersState(),
      stopBandJam: (playFinale) => {
        playdateDirector.stopBandJam(pool.activeMembers);
        bandJam.stop(playFinale);
      },
      clearHeldInputIfMatches: (id) => xrInteractions.clearHeldItemForGimmick(id),
    }),
  );
  runtime.gimmicks = gimmicks;

  // ---- DOM Modals, Entry Screen & Unified Playroom HUD ----
  const photoPlayroomModal = new PhotoPlayroomModal(container, session.buildPhotoModalCallbacks());
  runtime.photoPlayroomModal = photoPlayroomModal;
  const sharedHudCallbacks = actions.buildSharedHudCallbacks();

  const hud = new PlayroomHud(
    container,
    pool.roster.activeSpeciesId,
    actions.buildPlayroomHudCallbacks({
      onDesktopMenuReturned: () => pwaController.checkForUpdate(),
    }),
  );
  runtime.hud = hud;

  const entryScreen = new EntryScreen(container, pool.roster.activeSpeciesId, {
    ...sharedHudCallbacks,
    onSelectProfile: async (id) => pool.switchPlayerProfile(id),
    onCreateProfile: async (input) => pool.handleCreateProfile(input),
    onUpdateProfile: (id, patch) => pool.handleUpdateProfile(id, patch),
    onDeleteProfile: async (id) => pool.handleDeleteProfile(id),
    onRenamePet: (sid, name) => pool.handleRenamePet(sid, name),
    onShowcaseGreet: () => session.triggerMenuShowcaseGreet(true),
    onEnterAr: async () => session.startArSession(false, false),
    onEnterArWithRoomScan: async () => {
      if (tabletUiPreviewParam && !capabilities.arSupported) session.enterTouchLivingRoom(true);
      else await session.startArSession(false, true);
    },
    onEnterCameraAr: async () => session.startCameraArSession(),
    onOpenPhotoPlayroom: () => session.openPhotoPlayroomModal(false),
    onLaunchSavedPhotoRoom: () => session.launchSavedPhotoRoom(),
    onEnterTouchRoom: () => session.enterTouchLivingRoom(),
    onEnterDesktop: () =>
      tabletUiPreviewParam ? session.enterTouchLivingRoom() : session.enterDesktopPlay(),
    onResetEgg: (sid) => {
      pool.resetEgg(sid);
    },
    onTriggerNativeInstall: () => pwaController.triggerNativeInstall(),
    onApplyPwaUpdate: () => pwaController.applyUpdate(),
    onSetMasterVolume: (v) => {
      grownUpPrefs.volume01 = Math.max(0.1, Math.min(1, v));
      audio.setMasterVolume(grownUpPrefs.volume01);
      persistGrownUpPrefs();
    },
    onSetBreakTimerMin: (min) => {
      grownUpPrefs.breakTimerMin = min;
      cozyBreakTimer.reset();
      persistGrownUpPrefs();
    },
    onSetLittleExplorerMode: (enabled) => {
      grownUpPrefs.littleExplorerMode = enabled;
      hud.setLittleExplorerMode(enabled);
      stampCard.setLittleExplorerMode(enabled);
      offscreenBubbleHud.setLittleExplorerMode(enabled);
      persistGrownUpPrefs();
      session.syncMenuShowcaseBackdrop({ userInitiated: false });
    },
    onSetPreferredPlayMode: (mode) => {
      grownUpPrefs.preferredPlayMode = mode;
      persistGrownUpPrefs();
      session.syncMenuShowcaseBackdrop({ userInitiated: true });
    },
    onClearSavedRoomScans: () => session.clearSavedRoomData(false),
    onClearAllPhotoRooms: () => session.clearAllPhotoRoomsData(),
    onResetAllDeviceData: () => {
      session.clearSavedRoomData(false);
      session.clearAllPhotoRoomsData();
      clearPlayerProfiles(storage);
      clearGrownUpPrefs(storage);
      clearAdaptiveQualityTier(storage);
      window.location.reload();
    },
    onShowToast: (text, dur, opts) => hud.showCelebrationToast(text, dur, opts),
  });
  runtime.entryScreen = entryScreen;
  entryScreen.syncGrownUpPrefs(grownUpPrefs);
  pwaController.subscribe((s) => entryScreen.syncPwaInstallState(s));
  hud.setWinterMode(winterSeasonActive);
  hud.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);
  stampCard.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);
  getShowcaseStageRect = () => entryScreen.getShowcaseStageRect();
  entryScreen.observeShowcaseStageResize(() => session.scheduleShowcaseCameraReframe());

  const offscreenBubbleHud = new OffscreenBubbleHud(container, (sid) =>
    pool.callDinoFromOffscreenBubble(sid),
  );
  offscreenBubbleHud.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);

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
  const isHandheldDevice = capabilities.isHandheldLikely || tabletUiPreviewParam || iosPreviewParam;
  session.setHandheldDevice(isHandheldDevice);
  applyDisplayCaps(isHandheldDevice, lightingRig);
  session.setCanPreviewShowcaseCamera(
    capabilities.cameraArSupported && !(capabilities.arSupported && !capabilities.isHandheldLikely),
  );
  entryScreen.syncPlayerProfiles(profilesState);
  entryScreen.syncRoster(pool.roster);
  hud.syncRosterNames(pool.roster);
  entryScreen.setCapabilities(capabilities);
  entryScreen.setScanRoomPreviewEnabled(tabletUiPreviewParam);
  entryScreen.syncSavedRoom(session.getSavedRoomScan());
  const initialSavedPhotoRoom = session.getSavedPhotoRoom();
  entryScreen.syncSavedPhotoRoom(initialSavedPhotoRoom, session.getPhotoRoomLibrary().rooms.length);
  hud.setPhotoBackdropState(Boolean(initialSavedPhotoRoom), false);

  // ---- World Hotspots, Input Directors, Event Router & 6-Phase Loop ----
  const worldHotspots = new WorldHotspotController(runtime);
  runtime.hotspots = worldHotspots;

  const inputDirector = new InputDirector(runtime);
  runtime.input = inputDirector;

  const xrInteractions = new XrInteractionController(runtime);
  runtime.xr = xrInteractions;

  const brainEventRouter = new BrainEventRouter(runtime);
  runtime.brainEvents = brainEventRouter;

  const adaptiveQuality = new AdaptiveQualityBridge({
    renderer,
    lightingRig,
    particles,
    getMode: () => session.getMode(),
    isHandheldDevice,
    hardwareConcurrency: bootCores,
    storage,
    onReducedShadowDetailChange: (reduced) => {
      pool.setReducedShadowDetail(reduced);
      toys.setAccessoryShadowsEnabled(!reduced);
      snowballRenderer.setAccessoryShadowsEnabled(!reduced);
    },
    onReducedAmbientFxChange: (reduced) => livingRoomActor.setReducedAmbientFx(reduced),
  });
  adaptiveQualityRef = adaptiveQuality;
  adaptiveQuality.syncInitial();
  playroomLoop = new PlayroomLoop(runtime, {
    warmRoomEnvTex,
    arEnvTex,
    offscreenBubbleHud,
    offscreenBubble3D,
    cozyBreakTimer,
    grownUpPrefs,
    onBeforeRender: (frameDeltaMs) => adaptiveQuality.onBeforeRender(frameDeltaMs),
  });
  // Attach listeners & start showcase/render loop only after every controller is initialized (zero TDZ race!)
  session.attach();
  inputDirector.attach();
  xrInteractions.attachControllers();
  session.frameMenuShowcaseCamera();
  session.scheduleShowcaseCameraReframe();
  session.syncMenuShowcaseBackdrop();
  pool.syncPlaydateUi();
  if (photoRoomParam) photoPlayroomModal.open(session.getPhotoRoomLibrary());
  const loopStartMs = performance.now();
  let trueFirstFrameMs: number | null = null;
  if (perfBenchParam) {
    playroomLoop.frameMetricsObserver = () => {
      if (trueFirstFrameMs === null) trueFirstFrameMs = performance.now();
    };
  }
  playroomLoop.start();
  const backgroundAssetsTask = preloadDeferredPlayroomAssets({
    toys,
    prototypes,
    snowballRenderer,
    quickRing,
    eggNest,
    getCompanionSlots: () => pool.companions.values(),
    getEffectiveOutfit,
    needsWearablesAtBoot,
    deferNestUpgrades,
    winterSeasonActive,
  });
  if (perfBenchParam) {
    const loopRef = playroomLoop;
    void import('./dev/perfBenchHarness.ts').then(({ attachPerfBenchHarness }) =>
      attachPerfBenchHarness(
        {
          renderer,
          bootMarks: {
            bootStartMs,
            pmremDoneMs,
            assetsLoadedMs,
            loopStartMs,
            firstFrameMs: trueFirstFrameMs,
          },
          getModeKind: () => session.getMode().kind,
          getActiveCompanionCount: () => pool.activeSlots.length,
          getShadowMapSize: () => lightingRig.keyLight.shadow.mapSize.x,
          getShadowQualityTier: () => lightingRig.getQualityTier(),
          getAdaptiveQualityTier: () => adaptiveQuality.getTier(),
          getOverlayHost: () => (session.isHandheldXrActive() ? hud.getHandheldOverlayRoot() : document.body),
          setFrameObserver: (cb) => {
            loopRef.frameMetricsObserver = cb;
          },
          enterPlaydateStressScene: async () => {
            await backgroundAssetsTask;
            for (const sid of ALL_SPECIES_IDS) {
              const p = pool.roster.profiles[sid];
              if (p) {
                p.hatched = true;
                if (p.bondXp < BOND_XP_THRESHOLDS[8]) addBondXp(p, BOND_XP_THRESHOLDS[8] - p.bondXp);
              }
            }
            if (!session.isActivePlay()) {
              if (isHandheldDevice) session.enterTouchLivingRoom();
              else session.enterDesktopPlay();
            }
            await pool.inviteAllPlaydateFriends();
            pool.syncBondVisuals();
          },
          triggerStressToysAndBand: () => {
            actions.spawnBubbleFountain(0, 0.72, 0.25, 10, 0, 0.14, -0.05, false);
            toySims.aerial.setFireflyActive(true, 0.35, 0.88, -0.25);
            bandJam.trigger();
          },
          returnToShowcase: () => session.exitPlayToMenu(),
        },
        perfBenchParam,
      ),
    );
  }
  if (bootParams.get('aiDebug') === '1') {
    void import('./dev/aiDebugOverlay.ts')
      .then((m) => m.mountAiDebugOverlay(pool, playdateDirector))
      .catch(() => {});
  }
}
bootstrap().catch((err) => console.error('AR Dino Pet failed to initialize:', err));
