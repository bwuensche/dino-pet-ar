import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import './style.css';
import { parseAnimReviewParams } from './core/platform/animReviewParams.ts';
import { GimmickCoordinator } from './core/gameplay/gimmickCoordinator.ts';
import {
  clearGrownUpPrefs,
  CozyBreakTimer,
  loadGrownUpPrefs as loadStoredGrownUpPrefs,
  persistGrownUpPrefs as persistStoredGrownUpPrefs,
} from './core/persistence/grownUpPrefsStore.ts';
import { LivingRoomController, resolveInitialTimeOfDay } from './core/gameplay/livingRoom.ts';
import { PetBrain } from './core/brain/petBrain.ts';
import {
  addBondXp,
  BOND_XP_THRESHOLDS,
  isMusicalRainbowBallUnlocked,
  isXylophoneUnlocked,
  type BondLevel,
} from './core/domain/petState.ts';
import { PlaydateDirector } from './core/gameplay/playdateDirector.ts';
import {
  getActivePlayerProfile,
  loadPlayerProfiles,
  SAVE_STORAGE_KEY,
} from './core/persistence/saveStore.ts';
import { getEffectiveEquippedWearable, isWinterSeason } from './core/domain/seasons.ts';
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
import { StampCardModal } from './ui/stampCardModal.ts';
import { CameraArSession } from './xr/sessions/cameraArSession.ts';
import { XrInputAdapter } from './xr/inputAdapter.ts';
import { PhotoPlayroomSession } from './xr/sessions/photoPlayroomSession.ts';
import { RoomWorld } from './xr/spatial/roomWorld.ts';
import { XrLightEstimator } from './xr/sessions/xrLightEstimator.ts';
import { probeXrCapabilities } from './xr/sessions/xrSession.ts';
import { BrainEventRouter } from './app/brainEventRouter.ts';
import { CompanionPool, type CompanionSlot } from './app/companionPool.ts';
import { InputDirector } from './app/inputDirector.ts';
import { PlayroomActions } from './app/playroomActions.ts';
import { createPerchAndSparGuides, PlayroomLoop } from './app/playroomLoop.ts';
import { SessionController } from './app/sessionController.ts';
import { WorldHotspotController } from './app/worldHotspots.ts';
import { XrInteractionController } from './app/xrInteractionController.ts';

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
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  container.appendChild(renderer.domElement);
  initSharedGltfLoaders(renderer);

  // ---- Scene, IBL Environments, Lighting & Orbit Controls ----
  const scene = new THREE.Scene();
  const desktopBg = new THREE.Color(0xdbe8e6);
  scene.background = desktopBg;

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
  const storage = typeof window !== 'undefined' ? window.localStorage : null;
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
  const initialDinoActor = new DinoActor(scene, { prototypes });
  const initialThoughtBubble = new ThoughtBubble3D(scene);
  const bubbleRenderer = new BubbleRenderer(scene, toySims.bubbles);
  const toys = new ToyManager(scene, { prototypes, toySims });
  const xrInput = new XrInputAdapter();
  eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);

  const [, , , , probedCapabilities] = await Promise.all([
    prototypes.loadAll(),
    eggNest.load(),
    initialDinoActor.load(initialSpeciesCfg.modelPath, initialRoster.activeSpeciesId),
    toys.load(),
    probeXrCapabilities(),
  ]);
  initialDinoActor.mountSharedPrototypes();
  initialDinoActor.applyWearables(
    getEffectiveEquippedWearable(initialBrain.profile.equippedHat, winterSeasonActive),
    getEffectiveEquippedWearable(initialBrain.profile.equippedNeck, winterSeasonActive),
    getEffectiveEquippedWearable(initialBrain.profile.equippedFace, winterSeasonActive),
  );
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
  const pwaController = new PwaInstallController();
  let getShowcaseStageRect: (() => ShowcaseStageRect | null) | null = null;
  let playroomLoop: PlayroomLoop | null = null;

  const warmUpShaders = async (targetObj: THREE.Object3D): Promise<void> => {
    if (typeof renderer.compileAsync !== 'function') return;
    try {
      const activeCam = session.isArActive ? renderer.xr.getCamera() : camera;
      await renderer.compileAsync(targetObj, activeCam, scene);
    } catch {
      // Non-fatal: WebGL falls back cleanly to lazy compilation on first draw
    }
  };
  livingRoomActor.setOnLoaded(() => {
    roomWorld.setMockRoomFallbackVisualsVisible(false);
    void warmUpShaders(livingRoomActor.root);
  });

  // Shared boot-time scene & subsystem singletons passed into `src/app/` deep modules
  const shared = {
    renderer,
    scene,
    camera,
    controls,
    container,
    desktopBg,
    storage,
    roomWorld,
    lightingRig,
    livingRoomActor,
    livingRoomController,
    eggNest,
    toys,
    toySims,
    bubbleRenderer,
    snowballRenderer,
    particles,
    audio,
    playdateDirector,
    quickRing,
    roomScanPanel3D,
    xrInput,
    xrLightEstimator,
    cameraAr,
    photoPlayroom,
    playerHeadWorld,
    nestPos,
    ...guides,
    isWinterSeasonActive: () => winterSeasonActive,
  };

  // ---- Deep Orchestrators (`src/app/`) ----
  const session: SessionController = new SessionController({
    ...shared,
    getPool: () => pool,
    getGimmicks: () => gimmicks,
    getEntryScreen: () => entryScreen,
    getDesktopHud: () => desktopHud,
    getHandheldHud: () => handheldHud,
    getPhotoPlayroomModal: () => photoPlayroomModal,
    getShowcaseStageRect: () => getShowcaseStageRect?.() ?? null,
    clearHeldItem: () => xrInteractions.clearHeldItem(),
    showBondToast: (msg, dur, opts) => actions.showBondToast(msg, dur, opts),
    updateHintForState: () => actions.updateHintForState(),
    updateTabletHint: () => actions.updateTabletHint(),
    onPhotoPreferredInMenu: () => {
      grownUpPrefs.preferredPlayMode = 'photo_room';
      persistGrownUpPrefs();
      entryScreen.setPreferredPlayMode('photo_room');
    },
    closeOverlaysForModeExit: () => stampCard.close(),
  });
  void warmUpShaders(scene);

  const actions: PlayroomActions = new PlayroomActions({
    ...shared,
    getPool: () => pool,
    getSession: () => session,
    getGimmicks: () => gimmicks,
    getEntryScreen: () => entryScreen,
    getDesktopHud: () => desktopHud,
    getHandheldHud: () => handheldHud,
    getStampCard: () => stampCard,
  });
  actions.bindToyCallbacks();

  const sessionBindings = session.getBindings();
  const actionBindings = actions.getBindings();

  const pool: CompanionPool = new CompanionPool({
    ...shared,
    ...sessionBindings,
    ...actionBindings,
    profilesState,
    qaBondLevelOverride,
    initialSlot,
    prototypes,
    getEntryScreen: () => entryScreen,
    getDesktopHud: () => desktopHud,
    getHandheldHud: () => handheldHud,
    getStampCard: () => stampCard,
    getGimmicks: () => gimmicks,
    clearHeldItem: () => xrInteractions.clearHeldItem(),
    clearTabletScreenPerchOffer: () => session.syncScreenPerchOffer(false),
    warmUpShaders,
    onShowcaseSpeciesChanged: () => {
      session.showcaseEmoteCursor = 0;
      session.frameMenuShowcaseCamera();
      session.scheduleShowcaseCameraReframe();
      session.triggerMenuShowcaseGreet(true);
    },
  });
  const poolBindings = pool.getBindings();

  const gimmicks: GimmickCoordinator = new GimmickCoordinator(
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
        pool.stopBandJamMusic(playFinale);
      },
      clearHeldInputIfMatches: (id) => xrInteractions.clearHeldItemForGimmick(id),
      cancelScopedAudio: (id, reason) => {
        actions.cancelGimmickAudioTimers(id);
        if (id === 'band_jam') {
          pool.stopBandJamMusic(reason === 'expired' || reason === 'manual_toggle');
        }
      },
    }),
  );

  // ---- DOM Modals, Entry Screen & Unified Playroom HUDs ----
  const photoPlayroomModal = new PhotoPlayroomModal(container, session.buildPhotoModalCallbacks());
  const sharedDesktopCallbacks = actions.buildSharedHudCallbacks('desktop');

  const desktopHud = new PlayroomHud(
    container,
    pool.roster.activeSpeciesId,
    'desktop',
    actions.buildPlayroomHudCallbacks('desktop', {
      onDesktopMenuReturned: () => pwaController.checkForUpdate(),
    }),
  );
  const handheldHud = new PlayroomHud(
    container,
    pool.roster.activeSpeciesId,
    'handheld',
    actions.buildPlayroomHudCallbacks('handheld'),
  );

  const entryScreen = new EntryScreen(container, pool.roster.activeSpeciesId, {
    ...sharedDesktopCallbacks,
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
      audio.unlock();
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
      desktopHud.setLittleExplorerMode(enabled);
      handheldHud.setLittleExplorerMode(enabled);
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
      try {
        storage?.removeItem(SAVE_STORAGE_KEY);
        clearGrownUpPrefs(storage);
      } catch {
        // Ignore storage errors
      }
      window.location.reload();
    },
    onShowToast: (text, dur, opts) => desktopHud.showCelebrationToast(text, dur, opts),
  });
  entryScreen.syncGrownUpPrefs(grownUpPrefs);
  pwaController.subscribe((s) => entryScreen.syncPwaInstallState(s));
  desktopHud.setWinterMode(winterSeasonActive);
  handheldHud.setWinterMode(winterSeasonActive);
  desktopHud.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);
  handheldHud.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);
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
  session.canPreviewShowcaseCamera =
    capabilities.cameraArSupported && !(capabilities.arSupported && !capabilities.isHandheldLikely);
  entryScreen.syncPlayerProfiles(profilesState);
  entryScreen.syncRoster(pool.roster);
  desktopHud.syncRosterNames(pool.roster);
  entryScreen.setCapabilities(capabilities);
  entryScreen.setScanRoomPreviewEnabled(tabletUiPreviewParam);
  entryScreen.syncSavedRoom(session.savedRoomScan);
  entryScreen.syncSavedPhotoRoom(session.savedPhotoRoom, session.photoRoomLibrary.rooms.length);
  desktopHud.setPhotoBackdropState(Boolean(session.savedPhotoRoom), false);

  // ---- World Hotspots, Input Directors, Event Router & 6-Phase Loop ----
  const worldHotspots = new WorldHotspotController({
    ...shared,
    ...poolBindings,
    ...sessionBindings,
    ...actionBindings,
    gimmicks,
    getRoomPlayArea: () => roomWorld.playArea,
    refreshHints: () => {
      actions.updateHintForState();
      actions.updateTabletHint();
    },
    nowSec: () => performance.now() * 0.001,
  });

  const inputDirector = new InputDirector({
    ...shared,
    ...poolBindings,
    ...sessionBindings,
    ...actionBindings,
    desktopHud,
    handheldHud,
    worldHotspots,
    gimmicks,
    clearTabletScreenPerchOffer: () => session.syncScreenPerchOffer(false),
  });

  const xrInteractions = new XrInteractionController({
    ...shared,
    ...poolBindings,
    ...sessionBindings,
    ...actionBindings,
    worldHotspots,
    gimmicks,
    handleTugPlayerRelease: () => inputDirector.handleTugPlayerRelease(),
  });

  const brainEventRouter = new BrainEventRouter({
    ...shared,
    ...poolBindings,
    ...sessionBindings,
    ...actionBindings,
    gimmicks,
    isLivingRoomVisible: () => livingRoomActor.root.visible,
    hud: {
      markNewUnlocks: (payload) => {
        handheldHud.markNewUnlocks(payload);
        desktopHud.markNewUnlocks(payload);
      },
      openFunTab: (targetTab) => {
        if (session.tabletOverlayActive) handheldHud.openFunTab(targetTab);
        else if (session.desktopInteractive) desktopHud.openFunTab(targetTab);
      },
      setHint: (text) => desktopHud.setHint(text),
      pulseBondBar: actionBindings.pulseBondBar,
      showBondToast: actionBindings.showBondToast,
    },
    getRoomPlayArea: () => roomWorld.playArea,
    getHeldItem: () => xrInteractions.getHeldItem(),
    clearHeldItem: () => xrInteractions.clearHeldItem(),
    nowMs: () => performance.now(),
  });

  playroomLoop = new PlayroomLoop({
    ...shared,
    ...actionBindings,
    warmRoomEnvTex,
    arEnvTex,
    gimmicks,
    offscreenBubbleHud,
    offscreenBubble3D,
    desktopHud,
    handheldHud,
    pool,
    session,
    inputDirector,
    xrInteractions,
    brainEventRouter,
    cozyBreakTimer,
    grownUpPrefs,
  });

  // Attach listeners & start showcase/render loop only after every controller is initialized (zero TDZ race!)
  session.attach();
  inputDirector.attach();
  xrInteractions.attachControllers();
  session.frameMenuShowcaseCamera();
  session.scheduleShowcaseCameraReframe();
  session.syncMenuShowcaseBackdrop();
  pool.syncPlaydateUi();
  if (photoRoomParam) photoPlayroomModal.open(session.photoRoomLibrary);
  playroomLoop.start();
}

bootstrap().catch((err) => {
  console.error('AR Dino Pet failed to initialize:', err);
});
