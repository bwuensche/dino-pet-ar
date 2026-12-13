import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompanionPool, CompanionSlot } from '../../src/app/companionPool.ts';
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
  } as unknown as CompanionPool;

  const dismissedGimmicks: Array<{ id: GimmickId; reason: DismissReason }> = [];
  const teardown = {} as Record<GimmickId, (reason: DismissReason) => void>;
  for (const id of ALL_GIMMICK_IDS) {
    teardown[id] = (reason) => {
      dismissedGimmicks.push({ id, reason });
    };
  }
  const gimmicks = new GimmickCoordinator({ teardown });
  const callOrder: string[] = [];

  let showcaseStopCount = 0;
  const showcaseCamera = {
    active: false,
    start: async () => {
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
  let xrEndCallCount = 0;
  let clearHeldItemCount = 0;
  const renderer = {
    setPixelRatio: (r: number) => {
      pixelRatios.push(r);
    },
    setSize: () => {},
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
  } as unknown as SessionControllerHost['controls'];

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
    syncNestZone: () => {},
    setNestAnchorXZ: () => {},
    scheduleNestAnchor: () => {},
    clearNestAnchor: () => {},
    hasActiveNestAnchor: () => false,
    hasQuestNativeFloorPlane: () => false,
    hasQuestNativeSpatialData: () => false,
    hasHandheldScanData: () => false,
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
    getHandheldScanStats: () => ({ obstacleCount: 0, hopSurfaceCount: 0 }),
    getHandheldSpatialSummary: () => '0 obstacles',
  };

  const overlay = {
    getResolvedPrimaryMode: () => 'living_room' as const,
    showMenu: () => {},
    hideMenu: () => {},
    show: () => {},
    syncRoster: () => {},
    syncRosterNames: () => {},
    syncSavedRoom: () => {},
    syncSavedPhotoRoom: () => {},
    setPhotoBackdropState: () => {},
    setRoomDebugLabel: () => {},
    setTimeOfDayState: () => {},
  };

  const tabletHud = {
    overlayRoot: {} as HTMLElement,
    show: () => {},
    setModeConfig: () => {},
    setActiveSpecies: () => {},
    setActiveTool: () => {},
    setMuted: () => {},
    setScreenPerchActive: () => {},
    setRoomScanActive: () => {},
    setRoomScanPhase: () => {},
    setHasSavedRoom: () => {},
    syncProfileUnlocks: () => {},
    setPlacementMode: () => {},
    setTimeOfDayState: () => {},
    setHint: () => {},
    showCelebrationToast: () => {},
  };

  const cameraAr = {
    start: async () => {
      callOrder.push('cameraAr.start');
      if (opts?.cameraArStartError) throw opts.cameraArStartError;
    },
    stop: () => {},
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

  const host: SessionControllerHost = {
    renderer,
    scene: new THREE.Scene(),
    camera,
    controls,
    container,
    desktopBg: new THREE.Color(0xdbe8e6),
    storage,
    roomWorld: roomWorld as unknown as SessionControllerHost['roomWorld'],
    lightingRig: lightingRig as unknown as SessionControllerHost['lightingRig'],
    livingRoomController: new LivingRoomController('morning'),
    eggNest: {
      root: new THREE.Group(),
      setPosition: () => {},
      setHatchedImmediate: () => {},
    } as unknown as SessionControllerHost['eggNest'],
    particles: {
      burstSparkles: () => {},
      burstHearts: () => {},
    } as unknown as SessionControllerHost['particles'],
    audio: {
      unlock: () => {},
      isMuted: () => false,
      playChirp: () => {},
      playRoomClockChime: () => {},
    } as unknown as SessionControllerHost['audio'],
    quickRing: { setTargetPose: () => {} } as unknown as SessionControllerHost['quickRing'],
    roomScanPanel3D: { setVisible: () => {} } as unknown as SessionControllerHost['roomScanPanel3D'],
    arRightPerchRing: new THREE.Mesh(),
    arLeftPerchRing: new THREE.Mesh(),
    cameraAr: cameraAr as unknown as SessionControllerHost['cameraAr'],
    photoPlayroom: photoPlayroom as unknown as SessionControllerHost['photoPlayroom'],
    xrLightEstimator: xrLightEstimator as unknown as SessionControllerHost['xrLightEstimator'],
    nestPos,
    getPool: () => pool,
    getGimmicks: () => gimmicks,
    getEntryScreen: () => overlay as unknown as ReturnType<SessionControllerHost['getEntryScreen']>,
    getDesktopHud: () => overlay as unknown as ReturnType<SessionControllerHost['getDesktopHud']>,
    getHandheldHud: () => tabletHud as unknown as ReturnType<SessionControllerHost['getHandheldHud']>,
    getPhotoPlayroomModal: () =>
      ({ isOpen: () => false, open: () => {} }) as unknown as ReturnType<
        SessionControllerHost['getPhotoPlayroomModal']
      >,
    getShowcaseStageRect: () => null,
    clearHeldItem: () => {
      clearHeldItemCount++;
    },
    isWinterSeasonActive: () => false,
    showBondToast: () => {},
    updateHintForState: () => {},
    updateTabletHint: () => {},
    requestXrSession: async () => nextXrSession,
    detectHandheldXrSession: () => xrIsHandheld,
    createShowcaseCamera: () => showcaseCamera,
    nowMs: () => 1000,
  };

  const session = new SessionController(host);
  return {
    session,
    pool,
    brain,
    buddyBrain,
    gimmicks,
    dismissedGimmicks,
    camera,
    clearViewOffsetSpy,
    pixelRatios,
    foveations,
    qualityTiers,
    shCalls,
    debugWireframes,
    callOrder,
    getShowcaseStopCount: () => showcaseStopCount,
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
    expect(h.session.desktopInteractive).toBe(true);
    expect(h.session.menuShowcaseActive).toBe(false);

    // Launch Photo Playroom
    h.session.startPhotoPlayroomSession('data:image/jpeg;base64,AAA', makeFakeCalibration(), {
      name: 'Living Room',
    });
    expect(h.session.getMode().kind).toBe('photo_playroom');
    expect(h.session.isPhotoPlayroomActive).toBe(true);
    expect(h.session.desktopInteractive).toBe(false);
    expect(h.session.savedPhotoRoom).not.toBeNull();

    // Return via exitActivePlaySession() -> menu_showcase with zero stale flags & restored lighting
    h.session.exitActivePlaySession();
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isPhotoPlayroomActive).toBe(false);
    expect(h.session.tabletOverlayActive).toBe(false);
    expect(h.qualityTiers).toContain('high');

    // Re-entering Desktop 3D Room even with a savedPhotoRoom stays in desktop_3d (photoBackdrop: false) with 52° FOV!
    h.session.enterDesktopPlay();
    expect(h.session.getMode()).toEqual({ kind: 'desktop_3d', photoBackdrop: false });
    expect(h.session.isPhotoPlayroomActive).toBe(false);
    expect(h.camera.fov).toBe(52);
  });

  it('camera_ar stops showcaseCamera BEFORE cameraAr.start(), applies 1.5x DPR thermal cap, and restores on exit', async () => {
    const h = createSessionHarness();
    await h.session.startCameraArSession();

    expect(h.session.getMode()).toEqual({ kind: 'camera_ar', nestPlaced: false });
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
    expect(h.session.isCameraArActive).toBe(false);
    expect(h.session.tabletPlacingNest).toBe(false);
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
    });
    expect(h.pixelRatios).toContain(1.5);
    expect(h.foveations).toHaveLength(0);

    // Step 1/2 -> Step 2/2 scanning
    h.session.confirmTabletNestPlacement();
    expect(h.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'scanning',
      nestPlaced: false,
    });

    // Finish scan -> ready
    h.session.finishTabletRoomScan();
    expect(h.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'ready',
      nestPlaced: true,
    });
    expect(h.session.arNestPlaced).toBe(true);

    // XR end resets all flags cleanly back to menu_showcase
    h.triggerXrEnd();
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isArActive).toBe(false);
    expect(h.session.isHandheldAr).toBe(false);
    expect(h.session.tabletLockingFloorForScan).toBe(false);
    expect(h.session.tabletScanningRoom).toBe(false);
    expect(h.session.arNestPlaced).toBe(false);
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
    expect(h.foveations).toEqual([0.75]);

    h.session.placeQuestNestAtReticle(new THREE.Vector3(0.2, 0, -1.2));
    expect(h.session.getMode()).toEqual({
      kind: 'xr_quest',
      scanPhase: 'ready',
      nestPlaced: true,
    });
    expect(h.session.arNestPlaced).toBe(true);

    h.triggerXrEnd();
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isArActive).toBe(false);
    expect(h.session.questNeedsInitialPlacement).toBe(false);
    expect(h.shCalls).toContain(null);
    expect(h.qualityTiers.at(-1)).toBe('high');
  });

  it('exitPlayToMenu clears Touch Living Room preview scan flags & desktop photo backdrop cleanly', () => {
    const h = createSessionHarness();
    h.session.enterTouchLivingRoom(true);
    expect(h.session.tabletLockingFloorForScan).toBe(true);
    expect(h.session.isTouchLivingRoom).toBe(true);

    h.session.exitPlayToMenu({ clearXrDebug: true, resetCameraFov: true });
    expect(h.session.getMode().kind).toBe('menu_showcase');
    expect(h.session.isTouchLivingRoom).toBe(false);
    expect(h.session.tabletLockingFloorForScan).toBe(false);
    expect(h.session.tabletScanningRoom).toBe(false);
    expect(h.session.tabletPlacingNest).toBe(false);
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
    expect(h.session.isCameraArActive).toBe(false);
    expect(h.pixelRatios).toHaveLength(0);
    expect(h.qualityTiers).not.toContain('quest_stereo');
  });

  it('startArSession rolls back XR state on post-request failure and setTabletPlacingNest syncs PlaySessionMode', async () => {
    const hFail = createSessionHarness({ xrSetSessionError: new Error('XR context lost') });
    hFail.setNextXrSession(false);

    await expect(hFail.session.startArSession(false, false)).rejects.toThrow('XR context lost');

    expect(hFail.session.isArActive).toBe(false);
    expect(hFail.session.activeXrSession).toBeNull();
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
    });
    hHand.session.getBindings().setTabletPlacingNest(true);
    expect(hHand.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'placing',
      nestPlaced: true,
    });
    hHand.session.getBindings().setTabletPlacingNest(false);
    expect(hHand.session.tabletPlacingNest).toBe(false);
    expect(hHand.session.getMode()).toEqual({
      kind: 'xr_handheld',
      scanPhase: 'ready',
      nestPlaced: true,
    });
  });
});
