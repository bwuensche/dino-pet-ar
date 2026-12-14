import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { InputDirector, type InputDirectorHost } from '../../src/app/inputDirector.ts';
import type { CompanionSlotView, CompanionZoneHit } from '../../src/app/xrInteractionController.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';

function createInputHarness(opts?: {
  winter?: boolean;
  hitsNestCushion?: boolean;
  hitFloorBall?: boolean;
  tugReleaseResult?: 'rex_tumble_win' | 'dropped' | 'none';
  isBrachio?: boolean;
}) {
  const profile = createInitialProfileForSpecies('rex_baby');
  profile.hatched = true;
  const playArea = createDefaultPlaypen();

  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial(),
  );
  floorMesh.updateMatrixWorld(true);

  const activateNestHotspot = vi.fn<() => boolean>(() => true);
  const hitsNestCushionByRay = vi.fn<() => boolean>(() => opts?.hitsNestCushion ?? false);
  const dismissGimmick = vi.fn<() => void>();
  const enterRest = vi.fn<() => void>();
  const throwSnowball = vi.fn<() => void>();
  const beckonTo = vi.fn<() => void>();
  const applyPetting = vi.fn<() => void>();
  const notifyTugRexTumbleWin = vi.fn<() => void>();
  const selectDesktopTool = vi.fn<() => void>();
  const setOverlayActiveTool = vi.fn<() => void>();
  const showBondToast = vi.fn<() => void>();
  const triggerBrachioTablePeekAction = vi.fn<() => void>();

  const capturedPetRaycasters: THREE.Raycaster[] = [];
  let petRayHitActive = true;

  const rexSlot = {
    speciesId: 'rex_baby' as const,
    brain: {
      state: 'IDLE' as const,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      profile,
      carryingBall: false,
      perchedOnHand: false,
      isHatchedAndReady: () => true,
      isFlyingSpecies: () => false,
      isRex: () => true,
      isBrachiosaurus: () => opts?.isBrachio ?? false,
      isTriceratops: () => false,
      beckonTo,
      applyPetting,
      notifyTugRexTumbleWin,
      tryCompleteHighFive: () => false,
      registerQuickPat: () => false,
      celebrateHop: vi.fn<() => void>(),
    },
    actor: {
      hitTarget: new THREE.Object3D(),
      pulseLeadFocusHalo: vi.fn<() => void>(),
      getHeadWorldPosition: (out: THREE.Vector3) => out.set(0, 0.3, 0),
    },
  } as unknown as CompanionSlotView;

  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 50);
  cam.position.set(0, 1.4, 2.2);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld(true);

  const host = {
    renderer: {
      domElement: { addEventListener: vi.fn<() => void>(), removeEventListener: vi.fn<() => void>() },
    },
    camera: cam,
    controls: { enabled: true, target: new THREE.Vector3(), update: vi.fn<() => void>() },
    desktopHud: {
      getActiveTool: () => 'hand',
      setActiveTool: setOverlayActiveTool,
      setHint: vi.fn<() => void>(),
      closePopovers: vi.fn<() => void>(),
      setHandPerchOffered: vi.fn<() => void>(),
      setRoomDebugLabel: vi.fn<() => void>(),
    },
    handheldHud: {
      overlayRoot: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
        clientHeight: 720,
      },
      touchStage: { addEventListener: vi.fn<() => void>(), removeEventListener: vi.fn<() => void>() },
      getActiveTool: () => 'hand',
      setActiveTool: vi.fn<() => void>(),
      setHint: vi.fn<() => void>(),
      setDrawerOpen: vi.fn<() => void>(),
      setPlacementMode: vi.fn<() => void>(),
    },
    roomWorld: {
      playArea,
      floorHitPlane: floorMesh,
      getSurfaceRaycastTargets: () => [floorMesh],
      getAerialRaycastTargets: () => [],
      ensureArPlaypenIncludes: vi.fn<() => void>(),
      isDebugWireframeEnabled: () => false,
      setDebugWireframe: vi.fn<() => void>(),
    },
    eggNest: { eggTapTarget: new THREE.Object3D() },
    worldHotspots: {
      hitsNestCushionByRay,
      activateNestHotspot,
      tryInteractNestByRay: () => false,
      tryInteractLivingRoomByRay: () => false,
    },
    toys: {
      hitTestXylophoneRay: () => null,
      tryCollectWelcomeGiftRay: () => false,
      hitTestTambourine: () => false,
      hitTestBandInstrument: () => null,
      hitTestBallRay: () => opts?.hitFloorBall ?? false,
      hitTestFloorTugRope: () => false,
      getBallPosition: (out: THREE.Vector3) => out.set(0, 0.1, 0),
      getBallStimulus: () => null,
      releaseTugPlayer: () => opts?.tugReleaseResult ?? 'none',
      isFireflyActive: () => false,
      hasActiveBandInstruments: () => false,
      isTambourineActive: () => false,
    },
    toySims: {
      bubbles: { popById: () => null },
      snowball: { throwSnowball },
    },
    bubbleRenderer: { raycastBubbleId: () => null },
    particles: {
      burstSparkles: vi.fn<() => void>(),
      burstGoldenHearts: vi.fn<() => void>(),
      burstSnowFlurry: vi.fn<() => void>(),
    },
    audio: {
      unlock: vi.fn<() => void>(),
      playUiPop: vi.fn<() => void>(),
      playChirp: vi.fn<() => void>(),
      playSnowFling: vi.fn<() => void>(),
    },
    gimmicks: {
      activate: vi.fn<() => void>(),
      dismiss: dismissGimmick,
      enterRest,
      touchActivity: vi.fn<() => void>(),
      recordUse: vi.fn<() => void>(),
    },
    playdateDirector: {
      notifyBuddyPetting: vi.fn<() => void>(),
      notifyLeaderMove: vi.fn<() => void>(),
    },
    cameraAr: { isGyroActive: () => true, applyTouchLook: vi.fn<() => void>() },
    photoPlayroom: { getCalibration: () => null, getImageDataUrl: () => null },
    storage: null,
    playerHeadWorld: new THREE.Vector3(0, 1.4, 2.2),
    nestPos: { x: 0, y: 0, z: -0.5 },
    getRoster: () => ({ activeSpeciesId: 'rex_baby', displayMode: 'single' }),
    getLeadBrain: () => rexSlot.brain,
    getLeadActor: () => rexSlot.actor,
    getActiveSlots: () => [rexSlot],
    getActiveMembers: () => [],
    getActiveSlotBySpecies: (sid: string) => (sid === 'rex_baby' ? rexSlot : null),
    findActiveCompanionByPetRay: (rc: THREE.Raycaster, out?: CompanionZoneHit) => {
      capturedPetRaycasters.push(rc);
      if (!petRayHitActive) return null;
      if (out) {
        out.slot = rexSlot;
        out.zone = 'head';
        return out;
      }
      return { slot: rexSlot, zone: 'head' };
    },
    findActiveCompanionByHitRay: () => null,
    isDesktopInteractive: () => true,
    isMenuShowcaseActive: () => false,
    isArActive: () => false,
    isTabletOverlayActive: () => false,
    isTouchLivingRoom: () => false,
    isCameraArActive: () => false,
    isPhotoPlayroomActive: () => false,
    isDesktopPhotoBackdropActive: () => false,
    isTabletScanningRoom: () => false,
    isTabletPlacingNest: () => false,
    setTabletPlacingNest: vi.fn<() => void>(),
    isPlaydateActive: () => false,
    isWinterSeasonActive: () => opts?.winter ?? false,
    getSavedPhotoRoom: () => null,
    syncPhotoRoomLibraryState: vi.fn<() => void>(),
    getActiveTabletCamera: () => cam,
    getActiveCameraBasis: (
      pos: THREE.Vector3,
      fwd: THREE.Vector3,
      right: THREE.Vector3,
      up: THREE.Vector3,
    ) => {
      pos.set(0, 1.4, 2.2);
      fwd.set(0, 0, -1);
      right.set(1, 0, 0);
      up.set(0, 1, 0);
    },
    getGimmickCtx: () => ({}),
    clearDesktopHandPerchOffers: vi.fn<() => void>(),
    clearTabletScreenPerchOffer: vi.fn<() => void>(),
    toggleDesktopHandPerch: vi.fn<() => boolean>(() => false),
    triggerDesktopClapRecall: vi.fn<() => void>(),
    spawnDesktopThermal: vi.fn<() => void>(),
    spawnDesktopHoops: vi.fn<() => void>(),
    triggerDesktopGroom: vi.fn<() => void>(),
    triggerDesktopHighRoost: vi.fn<() => void>(),
    triggerDesktopWallCling: vi.fn<() => void>(),
    triggerPlaySparAction: vi.fn<() => void>(),
    spawnMelonBowlingAction: vi.fn<() => void>(),
    triggerBrachioTablePeekAction,
    triggerBrachioNeckHugAction: vi.fn<() => void>(),
    triggerBrachioStompDanceAction: vi.fn<() => void>(),
    togglePlaydateMode: vi.fn<() => Promise<boolean>>(async () => false),
    triggerBandJam: vi.fn<() => void>(),
    hitBandJamBeat: vi.fn<() => void>(),
    triggerPicnicScatter: vi.fn<() => void>(),
    triggerGatherPose: vi.fn<() => void>(),
    toggleXylophoneAction: vi.fn<() => void>(),
    cycleRoomTimeOfDay: vi.fn<() => void>(),
    selectDesktopTool,
    applySelectedTool: vi.fn<() => void>(),
    triggerMenuShowcaseGreet: vi.fn<() => void>(),
    spawnTabletThermal: vi.fn<() => void>(),
    confirmTabletNestPlacement: vi.fn<() => void>(),
    focusLeadSpecies: vi.fn<() => void>(),
    popBubbleWithJuice: vi.fn<() => void>(),
    spawnBubbleFountain: vi.fn<() => void>(),
    showBondToast,
    persistActiveRoster: vi.fn<() => void>(),
    updateHintForState: vi.fn<() => void>(),
    updateTabletHint: vi.fn<() => void>(),
    nowMs: () => 1000,
  } as unknown as InputDirectorHost;

  return {
    director: new InputDirector(host),
    rexSlot,
    activateNestHotspot,
    hitsNestCushionByRay,
    dismissGimmick,
    enterRest,
    throwSnowball,
    beckonTo,
    applyPetting,
    notifyTugRexTumbleWin,
    selectDesktopTool,
    setOverlayActiveTool,
    showBondToast,
    triggerBrachioTablePeekAction,
    capturedPetRaycasters,
    setPetRayHitActive: (active: boolean) => {
      petRayHitActive = active;
    },
  };
}

describe('InputDirector (src/app/inputDirector.ts)', () => {
  it('honors nest cushion taps over active non-hand tools, skips cushion raycast on hand, and guards off-season snowball', () => {
    const downRay = new THREE.Raycaster(
      new THREE.Vector3(0, 1.4, 2.2),
      new THREE.Vector3(0, -0.6, -0.8).normalize(),
    );

    // 1. Active non-hand tool ('firefly') hitting nest cushion routes to bedtime cushion!
    const cushionH = createInputHarness({ hitsNestCushion: true });
    cushionH.director.handleToolOrHandTap('desktop', 'firefly', downRay);
    expect(cushionH.hitsNestCushionByRay).toHaveBeenCalledTimes(1);
    expect(cushionH.activateNestHotspot).toHaveBeenCalledWith('cushion', 0);

    // 2. 'hand' tool skips the cushion override raycast completely and picks up floor ball cleanly
    const handH = createInputHarness({ hitsNestCushion: true, hitFloorBall: true });
    handH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(handH.hitsNestCushionByRay).not.toHaveBeenCalled();
    expect(handH.dismissGimmick).toHaveBeenCalledWith('fetch_ball', 'manual_toggle', expect.anything());
    expect(handH.selectDesktopTool).toHaveBeenCalledWith('ball');

    // 3. Off-season 'snowball' returns early without throwing snow OR falling through to 'hand' beckoning!
    const snowH = createInputHarness({ winter: false, hitFloorBall: true });
    snowH.director.handleToolOrHandTap('desktop', 'snowball', downRay);
    expect(snowH.throwSnowball).not.toHaveBeenCalled();
    expect(snowH.dismissGimmick).not.toHaveBeenCalled();
    expect(snowH.beckonTo).not.toHaveBeenCalled();
  });

  it('clamps distant floor hits and projects above-horizon rays onto floorY in resolveTabletFloorPoint', () => {
    const h = createInputHarness();
    const out = new THREE.Vector3();

    // Distant floor hit (> 4.0m away from camera at z=2.2) is clamped to maxDist
    const farHit = [{ point: new THREE.Vector3(0, 0, -10) }] as unknown as THREE.Intersection[];
    h.director.resolveTabletFloorPoint(farHit, out, 3.0);
    expect(Math.hypot(out.x - 0, out.z - 2.2)).toBeCloseTo(3.0, 2);

    // Horizon ray with zero floor hits projects ~1.55m forward onto floorY
    h.director.resolveTabletFloorPoint([], out, 4.5, new THREE.Vector3(0, 0.25, -1).normalize());
    expect(out.y).toBe(0);
    expect(out.z).toBeCloseTo(2.2 - 1.55, 2);
  });

  it('enforces species & winter gating on keyboard shortcuts and transitions tug-rope release states cleanly', () => {
    // Non-Brachio cannot trigger 'd' (flower_ring) and non-winter cannot trigger 'o' (snowball)
    const rexH = createInputHarness({ isBrachio: false, winter: false, tugReleaseResult: 'rex_tumble_win' });
    expect(rexH.director.handleKeyPress('d')).toBe(false);
    expect(rexH.director.handleKeyPress('o')).toBe(false);
    expect(rexH.selectDesktopTool).not.toHaveBeenCalled();

    // Rex wins tug-of-war -> notifies Rex brain + shows toast
    rexH.director.handleTugPlayerRelease();
    expect(rexH.notifyTugRexTumbleWin).toHaveBeenCalledTimes(1);
    expect(rexH.showBondToast).toHaveBeenCalledTimes(1);

    // Brachio CAN select 'd' (flower_ring), and dropped tug-rope enters rest cleanly
    const brachioH = createInputHarness({ isBrachio: true, tugReleaseResult: 'dropped' });
    expect(brachioH.director.handleKeyPress('d')).toBe(true);
    expect(brachioH.selectDesktopTool).toHaveBeenCalledWith('flower_ring');
    brachioH.director.handleTugPlayerRelease();
    expect(brachioH.enterRest).toHaveBeenCalledWith('tug_rope', { allowAutonomousTrigger: true });
  });

  it('passes its own live raycaster into findActiveCompanionByPetRay during continuous petting strokes', () => {
    const h = createInputHarness();
    const downRay = new THREE.Raycaster(
      new THREE.Vector3(0, 1.4, 2.2),
      new THREE.Vector3(0, -0.5, -0.86).normalize(),
    );

    // Direct hand tap hitting companion invokes findActiveCompanionByPetRay with the caller's exact raycaster
    h.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(h.capturedPetRaycasters).toHaveLength(1);
    expect(h.capturedPetRaycasters[0]).toBe(downRay);
  });
});
