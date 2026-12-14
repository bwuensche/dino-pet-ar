import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompanionPool } from '../../src/app/companionPool.ts';
import { PlayroomActions, type PlayroomActionsHost } from '../../src/app/playroomActions.ts';
import type { SessionController } from '../../src/app/sessionController.ts';
import { PlayroomToySims } from '../../src/core/sims/playroomToysSim.ts';
import {
  ALL_GIMMICK_IDS,
  GimmickCoordinator,
  type DismissReason,
  type GimmickId,
} from '../../src/core/gameplay/gimmickCoordinator.ts';
import { PetBrain } from '../../src/core/brain/petBrain.ts';
import {
  addBondXp,
  BOND_XP_THRESHOLDS,
  createInitialProfileForSpecies,
} from '../../src/core/domain/petState.ts';
import { PlaydateDirector } from '../../src/core/gameplay/playdateDirector.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';
import type { SpeciesId } from '../../src/core/domain/species.ts';

function createActionsHarness(opts?: {
  speciesId?: SpeciesId;
  hatched?: boolean;
  bondLevel?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  winter?: boolean;
}) {
  const speciesId = opts?.speciesId ?? 'rex_baby';
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = opts?.hatched ?? true;
  if (opts?.bondLevel && opts.bondLevel > 1) {
    addBondXp(profile, BOND_XP_THRESHOLDS[opts.bondLevel]);
  }
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
  const area = createDefaultPlaypen();

  const appliedWearables: Array<[string | null, string | null, string | null]> = [];
  const actor = {
    applyWearables: (hat: string | null, neck: string | null, face: string | null) => {
      appliedWearables.push([hat, neck, face]);
    },
    getHeadWorldPosition: (out: THREE.Vector3) => out.set(0, 0.35, 0),
    getForwardDirection: (out: THREE.Vector3) => out.set(0, 0, 1),
  };

  let xyloActive = false;
  let fireflyActiveCalls = 0;
  let placeXyloCalls = 0;
  const toys = {
    setFireflyActive: () => {
      fireflyActiveCalls++;
    },
    isXylophoneActive: () => xyloActive,
    placeXylophone: () => {
      xyloActive = true;
      placeXyloCalls++;
    },
    getXylophoneStimulus: () => ({ x: 0.2, y: 0, z: 0.2, yaw: 0 }),
    hasActiveHoops: () => false,
    spawnThermal: () => {},
    spawnHoopCourse: () => {},
    spawnHoop: () => {},
    spawnMelonBowlingLane: () => {},
  };

  let fireflyChimes = 0;
  const sleighBells: boolean[] = [];
  let warmPlinks = 0;
  const uiPops: Array<number | undefined> = [];
  const xyloBars: number[] = [];
  const audio = {
    unlock: () => {},
    isMuted: () => false,
    setMuted: () => {},
    playFireflyChime: () => {
      fireflyChimes++;
    },
    playSleighBellJingle: (big: boolean) => {
      sleighBells.push(big);
    },
    playChirp: () => {},
    playWarmPlink: () => {
      warmPlinks++;
    },
    playUiPop: (p?: number) => {
      uiPops.push(p);
    },
    playXylophoneBar: (bar: number) => {
      xyloBars.push(bar);
    },
    playBubblePop: () => {},
    playBubbleBlow: () => {},
    withWorldSource: (_x: number, _y: number, _z: number, _h: boolean, fn: () => void) => fn(),
  };

  const particles = {
    burstSparkles: () => {},
    burstMusicalNotes: () => {},
    burstSnowFlurry: () => {},
    spawnFireflyMote: () => {},
  };

  const overlayClearedUnlocks: Array<[string, string | undefined]> = [];
  const overlayToasts: string[] = [];
  const overlay = {
    getActiveTool: () => 'hand' as const,
    setHint: () => {},
    setStateReadout: () => {},
    syncProfileUnlocks: () => {},
    setHandPerchOffered: () => {},
    setMuted: () => {},
    clearNewUnlockItem: (kind: string, id?: string) => {
      overlayClearedUnlocks.push([kind, id]);
    },
    pulseBondBar: () => {},
    showCelebrationToast: (msg: string) => {
      overlayToasts.push(msg);
    },
  };

  const tabletClearedUnlocks: Array<[string, string | undefined]> = [];
  const tabletHud = {
    getActiveTool: () => 'hand' as const,
    setHint: () => {},
    syncProfileUnlocks: () => {},
    setScreenPerchActive: () => {},
    setMuted: () => {},
    clearNewUnlockItem: (kind: string, id?: string) => {
      tabletClearedUnlocks.push([kind, id]);
    },
    pulseBondBar: () => {},
    showCelebrationToast: () => {},
    overlayRoot: {} as HTMLElement,
  };

  let actions!: PlayroomActions;
  const teardown = {} as Record<GimmickId, (reason: DismissReason) => void>;
  for (const id of ALL_GIMMICK_IDS) {
    teardown[id] = () => {
      if (id === 'xylophone') xyloActive = false;
    };
  }
  const gimmicks = new GimmickCoordinator({
    teardown,
    cancelScopedAudio: (id) => {
      actions.cancelGimmickAudioTimers(id);
    },
  });

  const pool = {
    roster: {
      activeSpeciesId: speciesId,
      displayMode: 'single' as const,
      profiles: { [speciesId]: profile },
    },
    brain,
    actor,
    activeSlots: [{ speciesId, brain, actor }],
    activeMembers: [{ speciesId, brain }],
    isPlaydateActive: () => false,
    getActiveSlotBySpecies: (sid: SpeciesId) => (sid === speciesId ? { speciesId, brain, actor } : null),
    getGimmickCtx: () => ({
      activeBrains: [brain],
      activeSpeciesIds: [speciesId],
      leadSpeciesId: speciesId,
      isPlaydateActive: false,
    }),
    persistActiveRoster: () => {},
    callDinosToBedtime: () => {},
  } as unknown as CompanionPool;

  const session = {
    isArActive: false,
    isHandheldAr: false,
    desktopInteractive: true,
    tabletOverlayActive: false,
    tabletScreenPerchOffered: false,
    isPhotoPlayroomActive: false,
    isCameraArActive: false,
    isTouchLivingRoom: false,
    xrOrientationMismatch: false,
    tabletLockingFloorForScan: false,
    tabletScanningRoom: false,
    tabletPlacingNest: false,
    savedRoomScan: null,
    savedRoomAppliedInSession: false,
    getActiveCameraBasis: () => {},
  } as unknown as SessionController;

  const host: PlayroomActionsHost = {
    container: {} as unknown as HTMLElement,
    controls: { target: new THREE.Vector3() } as unknown as PlayroomActionsHost['controls'],
    roomWorld: {
      playArea: area,
      isDebugWireframeEnabled: () => false,
      getHandheldSpatialSummary: () => '',
    } as unknown as PlayroomActionsHost['roomWorld'],
    toys: toys as unknown as PlayroomActionsHost['toys'],
    toySims: new PlayroomToySims(),
    particles: particles as unknown as PlayroomActionsHost['particles'],
    audio: audio as unknown as PlayroomActionsHost['audio'],
    playdateDirector: new PlaydateDirector(),
    desktopRightHand: { group: new THREE.Group(), halo: new THREE.Object3D() },
    desktopLeftHand: { group: new THREE.Group(), halo: new THREE.Object3D() },
    arRightPerchRing: new THREE.Mesh(),
    arLeftPerchRing: new THREE.Mesh(),
    playerHeadWorld: new THREE.Vector3(0, 1.3, 1.5),
    nestPos: { x: 0, y: 0, z: 0 },
    getPool: () => pool,
    getSession: () => session,
    getGimmicks: () => gimmicks,
    getDesktopHud: () => overlay as unknown as ReturnType<PlayroomActionsHost['getDesktopHud']>,
    getHandheldHud: () => tabletHud as unknown as ReturnType<PlayroomActionsHost['getHandheldHud']>,
    getStampCard: () =>
      ({ root: {}, toggle: () => {} }) as unknown as ReturnType<PlayroomActionsHost['getStampCard']>,
    isWinterSeasonActive: () => opts?.winter ?? false,
  };

  actions = new PlayroomActions(host);
  return {
    actions,
    brain,
    gimmicks,
    pool,
    area,
    appliedWearables,
    sleighBells,
    uiPops,
    xyloBars,
    overlayClearedUnlocks,
    tabletClearedUnlocks,
    overlayToasts,
    getFireflyActiveCalls: () => fireflyActiveCalls,
    getFireflyChimes: () => fireflyChimes,
    getPlaceXyloCalls: () => placeXyloCalls,
    getWarmPlinks: () => warmPlinks,
  };
}

describe('PlayroomActions behavioral contract', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('cancels scoped gimmick audio timers immediately on cancelGimmickAudioTimers or gimmick dismiss', () => {
    vi.useFakeTimers();
    const h = createActionsHarness();
    h.gimmicks.activate('xylophone', h.pool.getGimmickCtx());

    const fired: number[] = [];
    h.actions.scheduleGimmickAudio('xylophone', 90, () => fired.push(1));
    h.actions.scheduleGimmickAudio('xylophone', 180, () => fired.push(2));

    vi.advanceTimersByTime(100);
    expect(fired).toEqual([1]);

    // Dismissing xylophone cancels the remaining 180ms note!
    h.gimmicks.dismiss('xylophone', 'manual_toggle', h.pool.getGimmickCtx());
    vi.advanceTimersByTime(200);
    expect(fired).toEqual([1]);
  });

  it('applySelectedTool activates firefly with chime and triggers menu_anticipation on hatched dinos', () => {
    const h = createActionsHarness({ speciesId: 'rex_baby', hatched: true });

    h.actions.applySelectedTool('firefly');

    expect(h.gimmicks.isActiveOrResting('firefly')).toBe(true);
    expect(h.getFireflyActiveCalls()).toBe(1);
    expect(h.getFireflyChimes()).toBe(1);
    const events = h.brain.drainEvents();
    expect(events.some((e) => e.type === 'menu_anticipation' && e.tool === 'firefly')).toBe(true);

    // Selecting 'hand' dismisses firefly and emits no menu_anticipation
    h.actions.applySelectedTool('hand');
    expect(h.gimmicks.isActiveOrResting('firefly')).toBe(false);
    expect(h.brain.drainEvents().some((e) => e.type === 'menu_anticipation')).toBe(false);
  });

  it('enforces winter seasonal guard on Santa wearables and equips/clears 3-piece costume sets across both HUDs', () => {
    // Off-season: santa_hat is blocked
    const offSeason = createActionsHarness({ speciesId: 'rex_baby', winter: false });
    offSeason.actions.toggleWearableAction('santa_hat', 'desktop');
    expect(offSeason.brain.profile.equippedHat).toBeNull();
    expect(offSeason.sleighBells).toHaveLength(0);

    // Winter season: santa_hat equips with sleigh bell jingle
    const winter = createActionsHarness({ speciesId: 'rex_baby', winter: true });
    winter.actions.toggleWearableAction('santa_hat', 'desktop');
    expect(winter.brain.profile.equippedHat).toBe('santa_hat');
    expect(winter.sleighBells).toEqual([false]);
    expect(winter.appliedWearables.at(-1)).toEqual(['santa_hat', null, null]);

    // Lv 1 species costume set equips all 3 slots and clears NEW badges on both overlay and tabletHud
    winter.actions.toggleCostumeSetAction('rescue_rex', 'desktop');
    expect(winter.brain.profile.equippedHat).toBe('rescue_helmet');
    expect(winter.brain.profile.equippedNeck).toBe('rescue_collar');
    expect(winter.brain.profile.equippedFace).toBe('rescue_visor');
    expect(winter.overlayClearedUnlocks).toContainEqual(['wearable', 'rescue_helmet']);
    expect(winter.tabletClearedUnlocks).toContainEqual(['wearable', 'rescue_helmet']);
  });

  it('routes triggerDesktopGroom to species-specific alternating zones including brachio_baby', () => {
    const ptero = createActionsHarness({ speciesId: 'ptero_mini' });
    ptero.actions.triggerDesktopGroom();
    expect(ptero.brain.state).toBe('GROOMING_PREEN');
    expect(ptero.brain.getSnapshot(ptero.area).groomZone).toBe('crest');
    ptero.actions.triggerDesktopGroom();
    expect(ptero.brain.getSnapshot(ptero.area).groomZone).toBe('wing');

    const trike = createActionsHarness({ speciesId: 'trike_baby' });
    trike.actions.triggerDesktopGroom();
    expect(trike.brain.getSnapshot(trike.area).groomZone).toBe('frill');
    trike.actions.triggerDesktopGroom();
    expect(trike.brain.getSnapshot(trike.area).groomZone).toBe('horns');

    const brachio = createActionsHarness({ speciesId: 'brachio_baby' });
    brachio.actions.triggerDesktopGroom();
    expect(brachio.brain.state).toBe('GROOMING_PREEN');
    expect(brachio.brain.getSnapshot(brachio.area).groomZone).toBe('long_neck');
    brachio.actions.triggerDesktopGroom();
    expect(brachio.brain.getSnapshot(brachio.area).groomZone).toBe('dome');
  });

  it('guards toggleXylophoneAction below Lv 8 and places + schedules arpeggio & toggles off at Lv 8', () => {
    vi.useFakeTimers();

    const locked = createActionsHarness({ bondLevel: 3 });
    locked.actions.toggleXylophoneAction();
    expect(locked.getPlaceXyloCalls()).toBe(0);
    expect(locked.getWarmPlinks()).toBe(1);
    expect(locked.overlayToasts.length).toBeGreaterThan(0);

    const unlocked = createActionsHarness({ bondLevel: 8 });
    unlocked.actions.toggleXylophoneAction();
    expect(unlocked.getPlaceXyloCalls()).toBe(1);
    expect(unlocked.xyloBars).toEqual([0]);
    vi.advanceTimersByTime(200);
    expect(unlocked.xyloBars).toEqual([0, 2, 4]);

    // Calling again while active tucks it away cleanly via GimmickCoordinator
    unlocked.actions.toggleXylophoneAction();
    expect(unlocked.gimmicks.isActiveOrResting('xylophone')).toBe(false);
    expect(unlocked.uiPops).toContain(0.88);
  });
});
