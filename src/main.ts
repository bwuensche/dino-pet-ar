import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import './style.css';
import { parseAnimReviewParams } from './core/animReviewParams.ts';
import { BubbleSim } from './core/bubbles.ts';
import { GimmickCoordinator } from './core/gimmickCoordinator.ts';
import {
  clearGrownUpPrefs,
  CozyBreakTimer,
  loadGrownUpPrefs as loadStoredGrownUpPrefs,
  persistGrownUpPrefs as persistStoredGrownUpPrefs,
} from './core/grownUpPrefs.ts';
import { LivingRoomController, resolveInitialTimeOfDay } from './core/livingRoom.ts';
import { PetBrain } from './core/petBrain.ts';
import {
  addBondXp,
  BOND_XP_THRESHOLDS,
  isMusicalRainbowBallUnlocked,
  isXylophoneUnlocked,
  type BondLevel,
} from './core/petState.ts';
import { PlaydateDirector } from './core/playdateDirector.ts';
import { getActivePlayerProfile, loadPlayerProfiles, SAVE_STORAGE_KEY } from './core/saveStore.ts';
import { getEffectiveEquippedWearable, isWinterSeason } from './core/seasons.ts';
import type { ShowcaseStageRect } from './core/showcaseCamera.ts';
import { SnowballSim } from './core/snowballs.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig } from './core/species.ts';
import { AudioEngine } from './render/audioEngine.ts';
import { BubbleRenderer } from './render/bubbleRenderer.ts';
import { DinoActor } from './render/dinoActor.ts';
import { EggNestActor } from './render/eggNestActor.ts';
import { createProductionGimmickAdapter } from './render/gimmickAdapter.ts';
import { initSharedGltfLoaders } from './render/gltfLoaders.ts';
import { SceneLightingRig } from './render/lightingRig.ts';
import { createWarmLivingRoomEnvironment, LivingRoomActor } from './render/livingRoomActor.ts';
import { ParticlePool } from './render/particles.ts';
import { SnowballRenderer } from './render/snowballRenderer.ts';
import { ToyManager } from './render/toys.ts';
import { OffscreenBubble3D } from './render/xrUi/offscreenBubble3D.ts';
import { QuickRing3D } from './render/xrUi/quickRing.ts';
import { RoomScanPanel3D } from './render/xrUi/roomScanPanel3D.ts';
import { ThoughtBubble3D } from './render/xrUi/thoughtBubble.ts';
import { EntryOverlay } from './ui/entryOverlay.ts';
import { OffscreenBubbleHud } from './ui/offscreenBubbleHud.ts';
import { PhotoPlayroomModal } from './ui/photoPlayroomModal.ts';
import { PwaInstallController } from './ui/pwaController.ts';
import { StampCardModal } from './ui/stampCardModal.ts';
import { TabletArHud } from './ui/tabletArHud.ts';
import { CameraArSession } from './xr/cameraArSession.ts';
import { XrInputAdapter } from './xr/inputAdapter.ts';
import { PhotoPlayroomSession } from './xr/photoPlayroomSession.ts';
import { RoomWorld } from './xr/roomWorld.ts';
import { XrLightEstimator } from './xr/xrLightEstimator.ts';
import { probeXrCapabilities } from './xr/xrSession.ts';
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
  const bubbleSim = new BubbleSim();
  const snowballSim = new SnowballSim();
  const playdateDirector = new PlaydateDirector();
  const audio = new AudioEngine();
  audio.setSpecies(initialRoster.activeSpeciesId);
  const particles = new ParticlePool(scene);
  const eggNest = new EggNestActor(scene);
  const initialDinoActor = new DinoActor(scene);
  const initialThoughtBubble = new ThoughtBubble3D(scene);
  const bubbleRenderer = new BubbleRenderer(scene);
  const toys = new ToyManager(scene);
  const xrInput = new XrInputAdapter();
  eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);

  const [, , , probedCapabilities] = await Promise.all([
    eggNest.load(),
    initialDinoActor.load(initialSpeciesCfg.modelPath, initialRoster.activeSpeciesId),
    toys.load(),
    probeXrCapabilities(),
  ]);
  const snowballRenderer = new SnowballRenderer(scene, toys);
  initialDinoActor.setPropMeshPrototypes(toys.getMountedPropPrototypes());
  await initialDinoActor.loadWearables();
  initialDinoActor.applyWearables(
    getEffectiveEquippedWearable(initialBrain.profile.equippedHat, winterSeasonActive),
    getEffectiveEquippedWearable(initialBrain.profile.equippedNeck, winterSeasonActive),
    getEffectiveEquippedWearable(initialBrain.profile.equippedFace, winterSeasonActive),
  );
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

  const quickRing = new QuickRing3D(scene, toys, initialDinoActor);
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
    bubbleSim,
    bubbleRenderer,
    snowballSim,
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
    getOverlay: () => overlay,
    getTabletHud: () => tabletHud,
    getPhotoPlayroomModal: () => photoPlayroomModal,
    getShowcaseStageRect: () => getShowcaseStageRect?.() ?? null,
    clearHeldItem: () => xrInteractions.clearHeldItem(),
    showBondToast: (msg, dur, opts) => actions.showBondToast(msg, dur, opts),
    updateHintForState: () => actions.updateHintForState(),
    updateTabletHint: () => actions.updateTabletHint(),
    onPhotoPreferredInMenu: () => {
      grownUpPrefs.preferredPlayMode = 'photo_room';
      persistGrownUpPrefs();
      overlay.setPreferredPlayMode('photo_room');
    },
    closeOverlaysForModeExit: () => stampCard.close(),
  });
  void warmUpShaders(scene);

  const actions: PlayroomActions = new PlayroomActions({
    ...shared,
    getPool: () => pool,
    getSession: () => session,
    getGimmicks: () => gimmicks,
    getOverlay: () => overlay,
    getTabletHud: () => tabletHud,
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
    wearableSourceActor: initialDinoActor,
    getOverlay: () => overlay,
    getTabletHud: () => tabletHud,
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

  const gimmicks = new GimmickCoordinator(
    createProductionGimmickAdapter({
      toys,
      bubbleSim,
      snowballSim,
      playdateDirector,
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

  // ---- DOM Modals & Cross-Platform HUD Views ----
  const photoPlayroomModal = new PhotoPlayroomModal(container, session.buildPhotoModalCallbacks());

  const overlay: EntryOverlay = new EntryOverlay(container, pool.roster.activeSpeciesId, {
    ...actions.buildSharedHudCallbacks('desktop'),
    onSelectProfile: async (id) => pool.switchPlayerProfile(id),
    onCreateProfile: async (input) => pool.handleCreateProfile(input),
    onUpdateProfile: (id, patch) => pool.handleUpdateProfile(id, patch),
    onDeleteProfile: async (id) => pool.handleDeleteProfile(id),
    onRenamePet: (sid, name) => pool.handleRenamePet(sid, name),
    onShowcaseGreet: () => session.triggerMenuShowcaseGreet(true),
    onToggleHandPerch: (side) => actions.toggleDesktopHandPerch(side),
    onSpawnThermal: () => actions.spawnDesktopThermal(),
    onSpawnHoops: () => actions.spawnDesktopHoops(),
    onSelectTool: (tool) => actions.selectDesktopTool(tool),
    onEnterAr: async () => session.startArSession(false, false),
    onEnterArWithRoomScan: async () => {
      if (tabletUiPreviewParam && !capabilities.arSupported) {
        session.enterTouchLivingRoom(true);
        return;
      }
      await session.startArSession(false, true);
    },
    onEnterCameraAr: async () => session.startCameraArSession(),
    onOpenPhotoPlayroom: () => session.openPhotoPlayroomModal(false),
    onLaunchSavedPhotoRoom: () => session.launchSavedPhotoRoom(),
    onEnterTouchRoom: () => session.enterTouchLivingRoom(),
    onEnterDesktop: () => {
      if (tabletUiPreviewParam) session.enterTouchLivingRoom();
      else session.enterDesktopPlay();
    },
    onResetEgg: (sid) => {
      audio.unlock();
      pool.resetEgg(sid);
    },
    onToggleRoomDebug: () => session.toggleRoomDebugWireframe(false),
    onTogglePhotoBackdrop: () => session.toggleDesktopPhotoBackdrop(),
    onShowMenu: () => {
      session.exitPlayToMenu({ resetCameraFov: true });
      pwaController.checkForUpdate();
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
      tabletHud.setLittleExplorerMode(enabled);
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
  });
  overlay.syncGrownUpPrefs(grownUpPrefs);
  pwaController.subscribe((s) => overlay.syncPwaInstallState(s));

  const tabletHud: TabletArHud = new TabletArHud(container, pool.roster.activeSpeciesId, {
    ...actions.buildSharedHudCallbacks('tablet'),
    onSelectTool: (tool) => {
      actions.applySelectedTool(tool);
      actions.updateTabletHint();
    },
    onToggleScreenPerch: () => actions.toggleTabletScreenPerch(),
    onSpawnThermal: () => actions.spawnTabletThermal(),
    onSpawnHoops: () => actions.spawnTabletHoops(),
    onStartMoveNest: () => session.toggleTabletMoveNest(),
    onConfirmPlaceNest: () => session.confirmOrDismissTabletNestPlacement(),
    onFinishRoomScan: () => session.finishTabletRoomScan(),
    onToggleRoomScan: () => session.toggleRoomDebugWireframe(true),
    onClearSavedRoom: () => session.clearSavedRoomData(true),
    onEditPhotoRoom: () => session.openPhotoPlayroomModal(false),
    onTogglePhotoBackdrop: () => session.toggleTabletPhotoBackdrop(),
    onSnapCameraPlayroom: () => session.snapCameraToPhotoPlayroom(),
    onResetEgg: () => {
      audio.unlock();
      pool.resetEgg();
      actions.updateTabletHint();
    },
    onExitAr: () => session.exitActivePlaySession(),
  });
  overlay.setWinterMode(winterSeasonActive);
  tabletHud.setWinterMode(winterSeasonActive);
  tabletHud.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);
  stampCard.setLittleExplorerMode(grownUpPrefs.littleExplorerMode);
  getShowcaseStageRect = () => overlay.getShowcaseStageRect();
  overlay.observeShowcaseStageResize(() => session.scheduleShowcaseCameraReframe());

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
  overlay.syncPlayerProfiles(profilesState);
  overlay.syncRoster(pool.roster);
  overlay.setCapabilities(capabilities);
  overlay.setScanRoomPreviewEnabled(tabletUiPreviewParam);
  overlay.syncSavedRoom(session.savedRoomScan);
  overlay.syncSavedPhotoRoom(session.savedPhotoRoom, session.photoRoomLibrary.rooms.length);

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
    overlay,
    tabletHud,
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
        tabletHud.markNewUnlocks(payload);
        overlay.markNewUnlocks(payload);
      },
      openFunTab: (targetTab) => {
        if (session.tabletOverlayActive) tabletHud.openFunTab(targetTab);
        else if (session.desktopInteractive) overlay.openDesktopFunTab(targetTab);
      },
      setHint: (text) => overlay.setHint(text),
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
    overlay,
    tabletHud,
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
