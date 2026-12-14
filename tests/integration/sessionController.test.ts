import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompanionPoolPort, CompanionSlot } from '../../src/app/playroomRuntime.ts';
import { SessionController, type SessionControllerHost } from '../../src/app/sessionController.ts';
import {
  ALL_GIMMICK_IDS,
  GimmickCoordinator,
  type DismissReason,
  type GimmickId,
} from '../../src/core/gameplay/gimmickCoordinator.ts';
import { LivingRoomController } from '../../src/core/gameplay/livingRoom.ts';
import { PetBrain } from '../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
import {
  DEFAULT_PHOTO_LIGHTING,
  type PhotoRoomCalibration,
} from '../../src/core/spatial/photoRoomScanner.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';
import type { StorageLike } from '../../src/core/persistence/saveStore.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makeFakeCalibration(): PhotoRoomCalibration {
  return {
    imageWidth: 1280,
    imageHeight: 720,
    horizonY: 0.44,
    floorLineY: 0.62,
    cameraHeightM: 1.05,
    cameraFovDeg: 54,
    nestU: 0.5,
    nestV: 0.78,
    zones: [],
    lighting: { ...DEFAULT_PHOTO_LIGHTING },
  };
}

function createSessionHarness(opts?: {
  cameraArStartError?: Error;
  xrSetSessionError?: Error;
  withPlaydateBuddy?: boolean;
  resolvedPrimaryMode?: 'living_room' | 'camera_ar' | 'webxr_ar' | 'photo_room';
  deferCameraArStarts?: boolean;
  deferXrRequest?: boolean;
}) {
  const storage = createMemoryStorage();
  const profile = createInitialProfileForSpecies('rex_baby');
  profile.hatched = true;
  const nestPos = { x: 0, y: 0, z: 0 };
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
  const slot: CompanionSlot = {
    speciesId: 'rex_baby',
    brain,
    actor: {
      triggerMoodCheer: () => {},
      getHeadWorldPosition: (out: THREE.Vector3) => out.set(0, 0.3, 0),
    } as unknown as CompanionSlot['actor'],
    thoughtBubble: { root: new THREE.Group() } as unknown as CompanionSlot['thoughtBubble'],
    lastSnapshot: null,
  };

  const activeSlots: CompanionSlot[] = [slot];
  const activeMembers: Array<{ speciesId: 'rex_baby' | 'trike_baby'; brain: PetBrain }> = [
    { speciesId: 'rex_baby', brain },
  ];
  let buddyBrain: PetBrain | null = null;
  if (opts?.withPlaydateBuddy) {
    const trikeProfile = createInitialProfileForSpecies('trike_baby');
    trikeProfile.hatched = true;
    buddyBrain = new PetBrain(trikeProfile, { x: 1.5, z: -1.8 }, 0.3, () => 0.4);
    activeSlots.push({
      speciesId: 'trike_baby',
      brain: buddyBrain,
      actor: {
        triggerMoodCheer: () => {},
        getHeadWorldPosition: (out: THREE.Vector3) => out.set(1.5, 0.6, -1.8),
      } as unknown as CompanionSlot['actor'],
      thoughtBubble: { root: new THREE.Group() } as unknown as CompanionSlot['thoughtBubble'],
      lastSnapshot: null,
    });
    activeMembers.push({ speciesId: 'trike_baby', brain: buddyBrain });
  }

  const pool = {
    roster: {
      activeSpeciesId: 'rex_baby' as const,
      displayMode: opts?.withPlaydateBuddy ? ('playdate' as const) : ('single' as const),
      profiles: { rex_baby: profile },
    },
    brain,
    actor: slot.actor,
    activeSlots,
    activeMembers,
    isPlaydateActive: () => activeSlots.length > 1,
    getGimmickCtx: () => ({
      activeBrains: activeSlots.map((s) => s.brain),
      activeSpeciesIds: activeSlots.map((s) => s.speciesId),
      leadSpeciesId: 'rex_baby' as const,
      isPlaydateActive: activeSlots.length > 1,
    }),
    syncActiveCompanions: async () => {},
    syncPlaydateUi: () => {},
    syncCalendarNow: () => {},
  } as unknown as CompanionPoolPort;

  const dismissedGimmicks: Array<{ id: GimmickId; reason: DismissReason }> = [];
  const teardown = {} as Record<GimmickId, (reason: DismissReason) => void>;
  for (const id of ALL_GIMMICK_IDS) {
    teardown[id] = (reason) => {
      dismissedGimmicks.push({ id, reason });
    };
  }
  const gimmicks = new GimmickCoordinator({ teardown });
  const callOrder: string[] = [];

  let showcaseStartCount = 0;
  let showcaseStopCount = 0;
  const showcaseCamera = {
    active: false,
    start: async () => {
      showcaseStartCount++;
      callOrder.push('showcaseCamera.start');
      showcaseCamera.active = true;
      return true;
    },
    stop: () => {
      showcaseStopCount++;
      callOrder.push('showcaseCamera.stop');
      showcaseCamera.active = false;
    },
    isActive: () => showcaseCamera.active,
    markPermissionGranted: () => {},
  };

  const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.05, 30);
  const clearViewOffsetSpy = vi.spyOn(camera, 'clearViewOffset');

  const pixelRatios: number[] = [];
  const foveations: number[] = [];
  const drawingBufferResizes: Array<{ w: number; h: number }> = [];
  let xrEndCallCount = 0;
  let clearHeldItemCount = 0;
  let tabletHintCount = 0;
  let hasQuestNativeFloor = false;
  let hasQuestNativeSpatial = false;
  const scheduledAnchors: Array<{ x: number; y: number; z: number }> = [];
  const renderer = {
    setPixelRatio: (r: number) => {
      pixelRatios.push(r);
    },
    setSize: () => {},
    getRenderTarget: () => null,
    setDrawingBufferSize: (w: number, h: number) => {
      drawingBufferResizes.push({ w, h });
    },
    setViewport: () => {},
    xr: {
      setSession: async () => {
        if (opts?.xrSetSessionError) throw opts.xrSetSessionError;
      },
      setFoveation: (f: number) => {
        foveations.push(f);
      },
      getSession: () => null,
      getCamera: () => camera,
    },
  } as unknown as THREE.WebGLRenderer;

  const controls = {
    enabled: true,
    target: new THREE.Vector3(),
    update: () => {},
  } as unknown as SessionControllerHost['render']['controls'];

  const qualityTiers: string[] = [];
  const shCalls: Array<unknown> = [];
  const lightingRig = {
    setQualityTier: (tier: string) => {
      qualityTiers.push(tier);
    },
    setTargetLighting: () => {},
    setSphericalHarmonics: (sh: unknown) => {
      shCalls.push(sh);
    },
  };

  const area = createDefaultPlaypen();
  const debugWireframes: boolean[] = [];
  const roomWorld = {
    playArea: area,
    mockRoomGroup: new THREE.Group(),
    configureDesktopPlayArea: () => {},
    configureArMode: () => {},
    configurePhotoPlayroom: () => ({ nestPos: { x: 0, y: 0, z: -1.1 } }),
    recenterArNestPreservingScan: () => {},
    clearSavedRoomPreview: () => {},
    clearSavedRoomBaseline: () => {},
    setDebugWireframe: (enabled: boolean) => {
      debugWireframes.push(enabled);
    },
    isDebugWireframeEnabled: () => false,
    setShadowCatcherEnabled: () => {},
    setShadowCatcherStyle: () => {},
    syncShadowCatcherCenter: () => {},
    syncFloorHitPlaneCenter: () => {},
    syncNestZone: () => {},
    setNestAnchorXZ: () => {},
    scheduleNestAnchor: (x: number, y: number, z: number) => {
      scheduledAnchors.push({ x, y, z });
    },
    updateNestAnchor: () => false,
    updateNestAnchorCoordsOnly: () => {},
    clearNestAnchor: () => {},
    hasActiveNestAnchor: () => false,
    hasQuestNativeFloorPlane: () => hasQuestNativeFloor,
    hasQuestNativeSpatialData: () => hasQuestNativeSpatial,
    hasHandheldScanData: () => false,
    updateArSpatialData: () => {},
    updateHandheldSpatialData: () => {},
    updateArHitTest: () => false,
    updateSavedRoomPreview: () => {},
    getSpatialScanSummary: () => ({
      mode: 'quest_native' as const,
      obstacleCount: 0,
      hopSurfaceCount: 0,
      roostCount: 0,
      isQuestNative: true,
      hasData: false,
    }),
    pinHandheldScan: () => {},
    setNavigationMapLocked: () => {},
    pauseHandheldDepth: () => {},
    resumeHandheldDepth: () => {},
    ensureHitTest: async () => {},
    resetReticleCache: () => {},
    getReticlePosition: () => false,
    setManualReticlePosition: () => {},
    exportLocalRoomScan: () => ({
      schemaVersion: 2,
      savedAt: Date.now(),
      obstacles: [],
      depthCells: [],
      hopSurfaces: [],
      walls: [],
      hideouts: [],
      highRoosts: [],
    }),
    importLocalRoomScan: () => ({ obstacleCount: 0, hopSurfaceCount: 0 }),
    getHandheldScanStats: () => ({ obstacleCount: 0, hopSurfaceCount: 0, floorTileCount: 0, hasData: false }),
    getHandheldSpatialSummary: () => '0 obstacles',
  };

  const entryScreen = {
    getResolvedPrimaryMode: () => opts?.resolvedPrimaryMode ?? ('living_room' as const),
    showMenu: () => {},
    hideMenu: () => {},
    syncRoster: () => {},
    syncSavedRoom: () => {},
    syncSavedPhotoRoom: () => {},
  };

  const overlayRoot = { clientWidth: 1280, clientHeight: 720 } as unknown as HTMLElement;
  const hud = {
    getHandheldOverlayRoot: () => overlayRoot,
    show: () => {},
    setActiveLayout: () => {},
    setModeConfig: () => {},
    setActiveSpecies: () => {},
    setActiveTool: () => {},
    setMuted: () => {},
    setScreenPerchActive: () => {},
    setRoomDebugActive: () => {},
    setRoomScanPhase: () => {},
    setHasSavedRoom: () => {},
    setPhotoBackdropState: () => {},
    syncRosterNames: () => {},
    syncProfileUnlocks: () => {},
    setPlacementMode: () => {},
    setTimeOfDayState: () => {},
    setHint: () => {},
    showCelebrationToast: () => {},
  };

  let cameraArSeq = 0;
  let cameraArActive = false;
  let cameraArStarting = false;
  let cameraArStopCount = 0;
  const pendingCameraArResolvers: Array<() => void> = [];
  const cameraAr = {
    isActive: () => cameraArActive,
    isStarting: () => cameraArStarting,
    start: async (): Promise<{ gyroActive: boolean; cancelled?: boolean }> => {
      callOrder.push('cameraAr.start');
      if (cameraArActive) {
        return { gyroActive: true };
      }
      const seq = ++cameraArSeq;
      cameraArStarting = true;
      try {
        if (opts?.deferCameraArStarts) {
          await new Promise<void>((resolve) => {
            pendingCameraArResolvers.push(resolve);
          });
        }
        if (seq !== cameraArSeq) {
          return { gyroActive: false, cancelled: true };
        }
        if (opts?.cameraArStartError) throw opts.cameraArStartError;
        cameraArActive = true;
        return { gyroActive: true };
      } finally {
        if (cameraArSeq === seq) {
          cameraArStarting = false;
        }
      }
    },
    stop: () => {
      cameraArStopCount++;
      callOrder.push('cameraAr.stop');
      cameraArSeq += 1;
      cameraArStarting = false;
      cameraArActive = false;
    },
    getEyeHeight: () => 1.15,
    getVideoElement: () => null,
    recenterYaw: () => {},
  };

  const photoPlayroom = {
    start: () => {},
    stop: () => {},
    showShowcaseBackdrop: () => {},
    updateCamera: () => {},
  };

  const xrLightEstimator = {
    attachToSession: async () => {},
    detach: () => {},
  };

  let xrIsHandheld = false;
  let endListeners: Array<() => void> = [];
  const makeFakeXrSession = (handheld: boolean): XRSession => {
    xrIsHandheld = handheld;
    endListeners = [];
    return {
      domOverlayState: handheld ? { type: 'screen' } : null,
      addEventListener: (ev: string, fn: () => void) => {
        if (ev === 'end') endListeners.push(fn);
      },
      end: async () => {
        xrEndCallCount++;
        for (const fn of endListeners) fn();
      },
    } as unknown as XRSession;
  };

  let nextXrSession: XRSession = makeFakeXrSession(false);

  const container = {
    style: {
      setProperty: () => {},
      removeProperty: () => {},
    },
  } as unknown as HTMLElement;

  let modalOpen = false;
  const pendingXrResolvers: Array<() => void> = [];
  const photoPlayroomModal = {
    isOpen: () => modalOpen,
    open: () => {
      modalOpen = true;
    },
    close: () => {
      modalOpen = false;
    },
  };

  const host: SessionControllerHost = {
    render: {
      renderer,
      scene: new THREE.Scene(),
      camera,
      controls,
      container,
      desktopBg: new THREE.Color(0xdbe8e6),
      storage,
    },
    world: {
      roomWorld: roomWorld as unknown as SessionControllerHost['world']['roomWorld'],
      eggNest: {
        root: new THREE.Group(),
        setPosition: () => {},
        setHatchedImmediate: () => {},
      } as unknown as SessionControllerHost['world']['eggNest'],
      particles: {
        burstSparkles: () => {},
        burstHearts: () => {},
      } as unknown as SessionControllerHost['world']['particles'],
      audio: {
        unlock: () => {},
        isMuted: () => false,
        vocals: { playChirp: () => {}, playTinyRawr: () => {}, playCuriousTilt: () => {} },
        world: { playRoomClockChime: () => {} },
        band: { playDanceBeat: () => {} },
        gimmicks: {
          playSparBoop: () => {},
          playSparPawScrape: () => {},
          playBrachioStompBeat: () => {},
          playBrachioPeekOrPuff: () => {},
          playWingFlap: () => {},
        },
      } as unknown as SessionControllerHost['world']['audio'],
      nestPos,
      isWinterSeasonActive: () => false,
    },
    livingRoom: {
      livingRoomController: new LivingRoomController('morning'),
    },
    ar: {
      lightingRig: lightingRig as unknown as SessionControllerHost['ar']['lightingRig'],
      quickRing: { setTargetPose: () => {} } as unknown as SessionControllerHost['ar']['quickRing'],
      roomScanPanel3D: {
        setVisible: () => {},
        update: () => {},
      } as unknown as SessionControllerHost['ar']['roomScanPanel3D'],
      cameraAr: cameraAr as unknown as SessionControllerHost['ar']['cameraAr'],
      photoPlayroom: photoPlayroom as unknown as SessionControllerHost['ar']['photoPlayroom'],
      xrLightEstimator: xrLightEstimator as unknown as SessionControllerHost['ar']['xrLightEstimator'],
      guides: {
        arRightPerchRing: new THREE.Mesh(),
        arLeftPerchRing: new THREE.Mesh(),
        arSparShieldRing: new THREE.Mesh(
          new THREE.RingGeometry(0.04, 0.05, 8),
          new THREE.MeshBasicMaterial(),
        ),
        desktopRightHand: { group: new THREE.Group(), halo: new THREE.Object3D() },
        desktopLeftHand: { group: new THREE.Group(), halo: new THREE.Object3D() },
      },
    },
    pool,
    gimmicks,
    actions: {
      showBondToast: () => {},
      updateHintForState: () => {},
      updateTabletHint: () => {
        tabletHintCount++;
      },
    },
    xr: {
      clearHeldItem: () => {
        clearHeldItemCount++;
      },
    },
    entryScreen: entryScreen as unknown as SessionControllerHost['entryScreen'],
    hud: hud as unknown as SessionControllerHost['hud'],
    photoPlayroomModal: photoPlayroomModal as unknown as SessionControllerHost['photoPlayroomModal'],
  };

  const session = new SessionController(host, {
    getShowcaseStageRect: () => null,
    requestXrSession: async () => {
      if (opts?.deferXrRequest) {
        await new Promise<void>((resolve) => {
          pendingXrResolvers.push(resolve);
        });
      }
      return nextXrSession;
    },
    detectHandheldXrSession: () => xrIsHandheld,
    createShowcaseCamera: () => showcaseCamera,
    nowMs: () => 1000,
  });
  return {
    session,
    pool,
    brain,
    buddyBrain,
    nestPos,
    area,
    gimmicks,
    dismissedGimmicks,
    camera,
    clearViewOffsetSpy,
    pixelRatios,
    foveations,
    drawingBufferResizes,
    scheduledAnchors,
    qualityTiers,
    shCalls,
    debugWireframes,
    callOrder,
    overlayRoot,
    showcaseCamera,
    cameraAr,
    photoPlayroomModal,
    resolveNextCameraArStart: () => {
      const fn = pendingCameraArResolvers.shift();
      if (!fn) throw new Error('No pending cameraAr start to resolve');
      fn();
    },
    resolveNextXrRequest: () => {
      const fn = pendingXrResolvers.shift();
      if (!fn) throw new Error('No pending XR request to resolve');
      fn();
    },
    setQuestNativeFloor: (enabled: boolean) => {
      hasQuestNativeFloor = enabled;
    },
    setQuestNativeSpatial: (enabled: boolean) => {
      hasQuestNativeSpatial = enabled;
    },
    getTabletHintCount: () => tabletHintCount,
    getShowcaseStartCount: () => showcaseStartCount,
    getShowcaseStopCount: () => showcaseStopCount,
    getCameraArStopCount: () => cameraArStopCount,
    getXrEndCallCount: () => xrEndCallCount,
    getClearHeldItemCount: () => clearHeldItemCount,
    setNextXrSession: (handheld: boolean) => {
      nextXrSession = makeFakeXrSession(handheld);
      return nextXrSession;
    },
    triggerXrEnd: () => {
      for (const fn of endListeners) fn();
    },
  };
}

describe('SessionController mode transitions & hardware guardrails', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 3,
      addEventListener: () => {},
      removeEventListener: () => {},
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('transitions menu_showcase -> desktop_3d -> photo_playroom -> menu_showcase cleanly with clearViewOffset and non-hijacked 3D room', () => {
    const h = createSessionHarness();
    expect(h.session.getMode().kind).toBe('menu_showcase');

    // Enter Desktop 3D Room: stops showcase camera, clears view offset, stays in desktop_3d (never hijacked)
    h.session.enterDesktopPlay();
    expect(h.session.getMode()).toEqual({ kind: 'desktop_3d', photoBackdrop: false });
    expect(h.getShowcaseStopCount()).toBeGreaterThan(0);
    expect(h.clearViewOffsetSpy).toHaveBeenCalled();
    expect(h.session.isDesktopInteractive()).toBe(true);
    expect(h.session.isMenuShowcaseActive()).toBe(false);

    // Launch Photo Playroom
    h.session.startPhotoPlayroomSession('data:image/jpeg;base64,AAA', makeFakeCalibration(), {
      name: 'Living Room',
    });
    expect(h.session.getMode()).toEqual({ kind: 'photo_playroom', placingNest: false });
    expect(h.session.isDesktopInteractive()).toBe(false);
    expect(h.session.isHandheldOverlayActive()).toBe(true);
    expect(h.session.getSavedPhotoRoom()).not.toBeNull();

    // Return via exitActivePlaySession() -> menu_showcase with zero stale flags & restored lighting
    h.session.exitActivePlaySession();
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isHandheldOverlayActive()).toBe(false);
    expect(h.qualityTiers).toContain('high');

    // Re-entering Desktop 3D Room even with a savedPhotoRoom stays in desktop_3d (photoBackdrop: false) with 52° FOV!
    h.session.enterDesktopPlay();
    expect(h.session.getMode()).toEqual({ kind: 'desktop_3d', photoBackdrop: false });
    expect(h.session.uses3DLivingRoom()).toBe(true);
    expect(h.camera.fov).toBe(52);
  });

  it('camera_ar stops showcaseCamera BEFORE cameraAr.start(), applies 1.5x DPR thermal cap, and restores on exit', async () => {
    const h = createSessionHarness();
    await h.session.startCameraArSession();

    expect(h.session.getMode()).toEqual({ kind: 'camera_ar', nestPlaced: false, placingNest: true });
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(true);
    expect(h.session.requiresThermalCap()).toBe(true);
    expect(h.pixelRatios).toContain(1.5);
    expect(h.qualityTiers).toContain('quest_stereo');
    expect(h.camera.fov).toBe(58);
    expect(h.clearViewOffsetSpy).toHaveBeenCalled();
    const stopIdx = h.callOrder.indexOf('showcaseCamera.stop');
    const startIdx = h.callOrder.indexOf('cameraAr.start');
    expect(stopIdx).toBeGreaterThan(-1);
    expect(startIdx).toBeGreaterThan(stopIdx);

    h.session.stopCameraArSession();
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isLiveAr()).toBe(false);
    expect(h.session.isTabletPlacingNest()).toBe(false);
    expect(h.qualityTiers.at(-1)).toBe('high');
    expect(h.pixelRatios.at(-1)).toBe(2);
  });

  it('xr_handheld transitions through lock_floor -> scanning -> ready with 1.5x DPR cap and clean exit', async () => {
    const h = createSessionHarness();
    h.setNextXrSession(true);

    await h.session.startArSession(false, true);
    expect(h.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'lock_floor',
      nestPlaced: false,
      hasDomOverlay: true,
    });
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(true);
    expect(h.pixelRatios).toContain(1.5);
    expect(h.foveations).toHaveLength(0);

    // Step 1/2 -> Step 2/2 scanning
    h.session.confirmTabletNestPlacement();
    expect(h.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'scanning',
      nestPlaced: false,
      hasDomOverlay: true,
    });
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(true);

    // Finish scan -> ready
    h.session.finishTabletRoomScan();
    expect(h.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'ready',
      nestPlaced: true,
      hasDomOverlay: true,
    });
    expect(h.session.isArNestPlaced()).toBe(true);
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(false);

    // XR end resets all state cleanly back to menu_showcase
    h.triggerXrEnd();
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isWebXrActive()).toBe(false);
    expect(h.session.isHandheldXrActive()).toBe(false);
    expect(h.session.isLockingFloorForScan()).toBe(false);
    expect(h.session.isTabletScanningRoom()).toBe(false);
    expect(h.session.isArNestPlaced()).toBe(false);
  });

  it('xr_quest enables setFoveation(0.75), transitions placing -> ready, and clears XR state on end', async () => {
    const h = createSessionHarness();
    h.setNextXrSession(false);

    await h.session.startArSession(false, false);
    expect(h.session.getMode()).toEqual({
      kind: 'xr_quest',
      scanPhase: 'placing',
      nestPlaced: false,
    });
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(true);
    expect(h.foveations).toEqual([0.75]);

    h.session.placeQuestNestAtReticle(new THREE.Vector3(0.2, 0, -1.2));
    expect(h.session.getMode()).toEqual({
      kind: 'xr_quest',
      scanPhase: 'ready',
      nestPlaced: true,
    });
    expect(h.session.isArNestPlaced()).toBe(true);
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(false);

    h.triggerXrEnd();
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isWebXrActive()).toBe(false);
    expect(h.shCalls).toContain(null);
    expect(h.qualityTiers.at(-1)).toBe('high');
  });

  it('exitPlayToMenu clears Touch Living Room preview scan state & desktop photo backdrop cleanly', () => {
    const h = createSessionHarness();
    h.session.enterTouchLivingRoom(true);
    expect(h.session.getMode()).toEqual({
      kind: 'touch_3d',
      photoBackdrop: false,
      scanPhase: 'lock_floor',
    });
    expect(h.session.isLockingFloorForScan()).toBe(true);
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(true);

    h.session.exitPlayToMenu({ clearXrDebug: true, resetCameraFov: true });
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isLockingFloorForScan()).toBe(false);
    expect(h.session.isTabletScanningRoom()).toBe(false);
    expect(h.session.isTabletPlacingNest()).toBe(false);
    expect(h.debugWireframes.at(-1)).toBe(false);
  });

  it('enterTouchLivingRoom transitions gimmicks, clears held items, and resets ALL Playdate buddies nest positions', () => {
    const h = createSessionHarness({ withPlaydateBuddy: true });
    const leadNestSpy = vi.spyOn(h.brain, 'setNestPosition');
    const buddyNestSpy = vi.spyOn(h.buddyBrain!, 'setNestPosition');
    h.brain.setNestPosition(1.2, 0.2, -1.4);
    h.buddyBrain!.setNestPosition(1.2, 0.2, -1.4);
    h.gimmicks.activate('firefly', h.pool.getGimmickCtx());

    h.session.enterTouchLivingRoom(false);

    expect(h.dismissedGimmicks.some((d) => d.id === 'firefly' && d.reason === 'session_change')).toBe(true);
    expect(h.getClearHeldItemCount()).toBeGreaterThan(0);
    expect(leadNestSpy).toHaveBeenLastCalledWith(0, 0, 0);
    expect(buddyNestSpy).toHaveBeenLastCalledWith(0, 0, 0);
    expect(Math.hypot(h.buddyBrain!.x, h.buddyBrain!.z)).toBeLessThan(0.5);
    expect(h.buddyBrain!.y).toBe(0);
  });

  it('startCameraArSession rolls back cleanly on permission denial without mutating DPR, lighting quality, or mode', async () => {
    const h = createSessionHarness({ cameraArStartError: new Error('NotAllowedError') });

    await expect(h.session.startCameraArSession()).rejects.toThrow('NotAllowedError');

    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isLiveAr()).toBe(false);
    expect(h.pixelRatios).toHaveLength(0);
    expect(h.qualityTiers).not.toContain('quest_stereo');
  });

  it('startArSession rolls back XR state on post-request failure and setTabletPlacingNest syncs PlaySessionMode', async () => {
    const hFail = createSessionHarness({ xrSetSessionError: new Error('XR context lost') });
    hFail.setNextXrSession(false);

    await expect(hFail.session.startArSession(false, false)).rejects.toThrow('XR context lost');

    expect(hFail.session.isWebXrActive()).toBe(false);
    expect(hFail.session.hasActiveXrSession()).toBe(false);
    expect(hFail.session.getMode().kind).toBe('menu_showcase');
    expect(hFail.getXrEndCallCount()).toBe(1);

    // setTabletPlacingNest updates canonical PlaySessionMode immediately via bindings
    const hHand = createSessionHarness();
    hHand.setNextXrSession(true);
    await hHand.session.startArSession(false, false);
    hHand.session.confirmTabletNestPlacement();
    expect(hHand.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'ready',
      nestPlaced: true,
      hasDomOverlay: true,
    });
    hHand.session.setTabletPlacingNest(true);
    expect(hHand.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'placing',
      nestPlaced: true,
      hasDomOverlay: true,
    });
    expect(hHand.session.shouldHideEntitiesForPlacement()).toBe(false);
    hHand.session.setTabletPlacingNest(false);
    expect(hHand.session.isTabletPlacingNest()).toBe(false);
    expect(hHand.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'ready',
      nestPlaced: true,
      hasDomOverlay: true,
    });
  });

  it('stepXrFrame on Quest 3 auto-places nest on frame 1 and allows at most ONE native floor snap', async () => {
    const h = createSessionHarness();
    h.setNextXrSession(false);
    await h.session.startArSession(false, false);

    const fakeXrFrame = {
      session: { renderState: { baseLayer: null } },
    } as unknown as XRFrame;
    const fakeRefSpace = {} as XRReferenceSpace;
    const headPos = new THREE.Vector3(0, 1.5, 0);

    // Frame 1: auto-places nest in front of player (placing -> ready)
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(true);
    expect(h.session.stepXrFrame(fakeXrFrame, fakeRefSpace, 0.016, headPos)).toBe('quest');
    expect(h.session.getMode()).toEqual({
      kind: 'xr_quest',
      scanPhase: 'ready',
      nestPlaced: true,
    });
    expect(h.session.shouldHideEntitiesForPlacement()).toBe(false);
    expect(h.nestPos.y).toBe(0);

    // Frame 2: Quest Space Setup reports verified floor at -0.06 m -> snaps ONCE!
    h.setQuestNativeFloor(true);
    h.area.floorY = -0.06;
    const anchorsBefore = h.scheduledAnchors.length;
    h.session.stepXrFrame(fakeXrFrame, fakeRefSpace, 0.016, headPos);
    expect(h.nestPos.y).toBeCloseTo(-0.06, 5);
    expect(h.scheduledAnchors.length).toBe(anchorsBefore + 1);

    // Frame 3: Subsequent floorY noise (-0.09 m) must NEVER bounce the placed nest vertically
    h.area.floorY = -0.09;
    h.session.stepXrFrame(fakeXrFrame, fakeRefSpace, 0.016, headPos);
    expect(h.nestPos.y).toBeCloseTo(-0.06, 5);
    expect(h.scheduledAnchors.length).toBe(anchorsBefore + 1);
  });

  it('stepXrFrame on Handheld AR syncs framebuffer dimensions once and detects orientation mismatch', async () => {
    const h = createSessionHarness();
    h.setNextXrSession(true);
    await h.session.startArSession(true, false);

    // Landscape overlay (1280x720) with portrait XR framebuffer (720x1280) -> orientation mismatch!
    const fakeXrFrame = {
      session: { renderState: { baseLayer: { framebufferWidth: 720, framebufferHeight: 1280 } } },
    } as unknown as XRFrame;
    const fakeRefSpace = {} as XRReferenceSpace;
    const headPos = new THREE.Vector3(0, 1.2, 0);

    const hintsBefore = h.getTabletHintCount();
    expect(h.session.stepXrFrame(fakeXrFrame, fakeRefSpace, 0.016, headPos)).toBe('handheld');
    expect(h.drawingBufferResizes).toEqual([{ w: 720, h: 1280 }]);
    expect(h.session.hasXrOrientationMismatch()).toBe(true);
    expect(h.getTabletHintCount()).toBe(hintsBefore + 1);

    // Identical framebuffer next frame does NOT re-resize or spam hints
    h.session.stepXrFrame(fakeXrFrame, fakeRefSpace, 0.016, headPos);
    expect(h.drawingBufferResizes).toHaveLength(1);
    expect(h.getTabletHintCount()).toBe(hintsBefore + 1);
  });

  it('stepShowcaseFrame advances emote timer & resets to idle, and syncScreenPerchOffer resets on mode exit', () => {
    const h = createSessionHarness();
    const out = {
      clip: 'idle' as ReturnType<typeof h.pool.brain.getSnapshot>['clip'],
      clipNonce: 0,
      hoverLift: 0,
      isPteroHover: false,
    };

    h.session.triggerMenuShowcaseGreet(false);
    h.session.stepShowcaseFrame(0.05, 'rex_baby', 1000, out);
    expect(out.clip).not.toBe('idle');

    h.session.stepShowcaseFrame(2.5, 'rex_baby', 3500, out);
    expect(out.clip).toBe('idle');

    h.session.enterTouchLivingRoom(false);
    h.session.syncScreenPerchOffer(true);
    expect(h.session.isScreenPerchOffered()).toBe(true);
    h.session.exitPlayToMenu();
    expect(h.session.isScreenPerchOffered()).toBe(false);
  });

  it('superseded startCameraArSession() never launches ShowcaseCameraPreview concurrently with the winning start()', async () => {
    const h = createSessionHarness({
      resolvedPrimaryMode: 'camera_ar',
      deferCameraArStarts: true,
    });
    h.session.setCanPreviewShowcaseCamera(true);

    const call1 = h.session.startCameraArSession();
    const call2 = h.session.startCameraArSession();
    expect(h.cameraAr.isStarting()).toBe(true);

    // Call 1 resolves first as { cancelled: true } while Call 2 is still starting
    h.resolveNextCameraArStart();
    await call1;

    expect(h.cameraAr.isStarting()).toBe(true);
    expect(h.getShowcaseStartCount()).toBe(0);
    expect(h.showcaseCamera.isActive()).toBe(false);

    // Even an external syncMenuShowcaseBackdrop() while Call 2 is in flight must not start showcaseCamera
    h.session.syncMenuShowcaseBackdrop({ userInitiated: false });
    expect(h.getShowcaseStartCount()).toBe(0);
    expect(h.showcaseCamera.isActive()).toBe(false);

    // Winning Call 2 resolves cleanly into camera_ar with zero concurrent showcase stream
    h.resolveNextCameraArStart();
    await call2;

    expect(h.session.getMode()).toEqual({ kind: 'camera_ar', nestPlaced: false, placingNest: true });
    expect(h.cameraAr.isActive()).toBe(true);
    expect(h.getShowcaseStartCount()).toBe(0);
    expect(h.showcaseCamera.isActive()).toBe(false);
  });

  it('entering any competing mode while cameraAr.start() is pending cancels it and prevents late-resolving mode hijack', async () => {
    // 1. Photo Playroom
    {
      const h = createSessionHarness({ resolvedPrimaryMode: 'camera_ar', deferCameraArStarts: true });
      h.session.setCanPreviewShowcaseCamera(true);
      const pending = h.session.startCameraArSession();
      h.session.startPhotoPlayroomSession('data:image/jpeg;base64,AAA', makeFakeCalibration(), {
        name: 'Living Room',
      });
      expect(h.cameraAr.isStarting()).toBe(false);
      h.resolveNextCameraArStart();
      await pending;
      expect(h.session.getMode().kind).toBe('photo_playroom');
      expect(h.cameraAr.isActive()).toBe(false);
      expect(h.getShowcaseStartCount()).toBe(0);
    }

    // 2. Touch 3D Living Room
    {
      const h = createSessionHarness({ resolvedPrimaryMode: 'camera_ar', deferCameraArStarts: true });
      h.session.setCanPreviewShowcaseCamera(true);
      const pending = h.session.startCameraArSession();
      h.session.enterTouchLivingRoom(false);
      expect(h.cameraAr.isStarting()).toBe(false);
      h.resolveNextCameraArStart();
      await pending;
      expect(h.session.getMode().kind).toBe('touch_3d');
      expect(h.cameraAr.isActive()).toBe(false);
      expect(h.getShowcaseStartCount()).toBe(0);
    }

    // 3. Desktop 3D Living Room
    {
      const h = createSessionHarness({ resolvedPrimaryMode: 'camera_ar', deferCameraArStarts: true });
      h.session.setCanPreviewShowcaseCamera(true);
      const pending = h.session.startCameraArSession();
      h.session.enterDesktopPlay();
      expect(h.cameraAr.isStarting()).toBe(false);
      h.resolveNextCameraArStart();
      await pending;
      expect(h.session.getMode().kind).toBe('desktop_3d');
      expect(h.cameraAr.isActive()).toBe(false);
      expect(h.getShowcaseStartCount()).toBe(0);
    }

    // 4. Photo Playroom Modal (with camera viewfinder)
    {
      const h = createSessionHarness({ resolvedPrimaryMode: 'camera_ar', deferCameraArStarts: true });
      h.session.setCanPreviewShowcaseCamera(true);
      const pending = h.session.startCameraArSession();
      h.session.openPhotoPlayroomModal(true);
      expect(h.cameraAr.isStarting()).toBe(false);
      expect(h.photoPlayroomModal.isOpen()).toBe(true);
      h.resolveNextCameraArStart();
      await pending;
      expect(h.session.getMode().kind).toBe('menu_showcase');
      expect(h.cameraAr.isActive()).toBe(false);
      expect(h.getShowcaseStartCount()).toBe(0);
    }

    // 5. WebXR AR Session (even while requestXrSession is still pending)
    {
      const h = createSessionHarness({
        resolvedPrimaryMode: 'camera_ar',
        deferCameraArStarts: true,
        deferXrRequest: true,
      });
      h.session.setCanPreviewShowcaseCamera(true);
      h.setNextXrSession(false);

      const pendingCameraAr = h.session.startCameraArSession();
      const pendingXr = h.session.startArSession(false, false);
      expect(h.cameraAr.isStarting()).toBe(false);

      // Cancelled cameraAr resolves while requestXrSession is still awaiting OS permission
      h.resolveNextCameraArStart();
      await pendingCameraAr;
      expect(h.getShowcaseStartCount()).toBe(0);
      expect(h.showcaseCamera.isActive()).toBe(false);

      // WebXR session resolves cleanly into xr_quest
      h.resolveNextXrRequest();
      await pendingXr;
      expect(h.session.getMode().kind).toBe('xr_quest');
      expect(h.cameraAr.isActive()).toBe(false);
      expect(h.getShowcaseStartCount()).toBe(0);
    }
  });
});
