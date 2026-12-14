import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { CompanionPoolPort, SessionPort } from '../../src/app/playroomRuntime.ts';
import { PlayroomActions, type PlayroomActionsHost } from '../../src/app/playroomActions.ts';
import { PlayroomToySims } from '../../src/core/sims/playroomToysSim.ts';
import {
  ALL_GIMMICK_IDS,
  GimmickCoordinator,
  type DismissReason,
  type GimmickId,
} from '../../src/core/gameplay/gimmickCoordinator.ts';
import { PetBrain } from '../../src/core/brain/petBrain.ts';
import { addBondXp, BOND_XP_THRESHOLDS } from '../../src/core/domain/bondProgression.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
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

  const toySims = new PlayroomToySims();
  const fireflySpy = vi.spyOn(toySims.aerial, 'setFireflyActive');
  const placeXyloSpy = vi.spyOn(toySims.keepsakes, 'placeXylophone');
  const toys = {
    getXylophoneBarWorldPosition: (_idx: number, out: THREE.Vector3) => out.set(0.2, 0.06, 0.2),
  };

  let fireflyChimes = 0;
  const sleighBells: boolean[] = [];
  let warmPlinks = 0;
  const uiPops: Array<number | undefined> = [];
  let xyloIntroArpeggios = 0;
  const audio = {
    isMuted: () => false,
    setMuted: () => {},
    pushWorldSource: () => {},
    popWorldSource: () => {},
    toys: {
      playFireflyChime: () => {
        fireflyChimes++;
      },
      playBubblePop: () => {},
      playBubbleBlow: () => {},
      playBallBounce: () => {},
      playRainbowBallChime: () => {},
    },
    world: {
      playSleighBellJingle: (big: boolean) => {
        sleighBells.push(big);
      },
      playUiPop: (p?: number) => {
        uiPops.push(p);
      },
      playUiOpen: () => {},
      playUiMysteryShimmer: () => {},
    },
    vocals: {
      playChirp: () => {},
      playConfusedQuestion: () => {},
    },
    band: {
      playWarmPlink: () => {
        warmPlinks++;
      },
      playXylophoneBar: () => {},
      playXylophoneIntroArpeggio: () => {
        xyloIntroArpeggios++;
      },
    },
    gimmicks: {
      playClapSound: () => {},
      playThermalWhoosh: () => {},
      playHoopWhooshChime: () => {},
    },
  };

  const particles = {
    burstSparkles: () => {},
    burstMusicalNotes: () => {},
    burstSnowFlurry: () => {},
    spawnFireflyMote: () => {},
  };

  const clearedUnlocks: Array<[string, string | undefined]> = [];
  const toasts: string[] = [];
  const hud = {
    getActiveLayout: () => 'desktop' as const,
    getHandheldOverlayRoot: () => ({}) as HTMLElement,
    getActiveTool: () => 'hand' as const,
    setHint: () => {},
    setStateReadout: () => {},
    syncProfileUnlocks: () => {},
    setHandPerchOffered: () => {},
    setScreenPerchActive: () => {},
    setMuted: () => {},
    clearNewUnlockItem: (kind: string, id?: string) => {
      clearedUnlocks.push([kind, id]);
    },
    pulseBondBar: () => {},
    showCelebrationToast: (msg: string) => {
      toasts.push(msg);
    },
  };

  const teardown = {} as Record<GimmickId, (reason: DismissReason) => void>;
  for (const id of ALL_GIMMICK_IDS) {
    teardown[id] = () => {
      toySims.clearGimmick(id);
    };
  }
  const gimmicks = new GimmickCoordinator({ teardown });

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
  } as unknown as CompanionPoolPort;

  let screenPerchOffered = false;
  const session = {
    getMode: () => ({ kind: 'desktop_3d' as const, photoBackdrop: false }),
    isWebXrActive: () => false,
    isQuestXrActive: () => false,
    isHandheldXrActive: () => false,
    isDesktopInteractive: () => true,
    isHandheldOverlayActive: () => false,
    hasInteractive2dHud: () => true,
    isScreenPerchOffered: () => screenPerchOffered,
    syncScreenPerchOffer: (offered: boolean) => {
      screenPerchOffered = offered;
    },
    hasXrOrientationMismatch: () => false,
    isLockingFloorForScan: () => false,
    isTabletScanningRoom: () => false,
    isTabletPlacingNest: () => false,
    hasUnappliedSavedRoom: () => false,
    getActiveCameraBasis: () => {},
  } as unknown as SessionPort;

  const triggerFrostEdgeSplash = vi.fn<() => void>();
  const host: PlayroomActionsHost = {
    render: {
      container: {} as unknown as HTMLElement,
      controls: { target: new THREE.Vector3() } as unknown as PlayroomActionsHost['render']['controls'],
    },
    world: {
      roomWorld: {
        playArea: area,
        isDebugWireframeEnabled: () => false,
        getHandheldSpatialSummary: () => '',
      } as unknown as PlayroomActionsHost['world']['roomWorld'],
      toys: toys as unknown as PlayroomActionsHost['world']['toys'],
      toySims,
      particles: particles as unknown as PlayroomActionsHost['world']['particles'],
      audio: audio as unknown as PlayroomActionsHost['world']['audio'],
      playdateDirector: new PlaydateDirector(),
      playerHeadWorld: new THREE.Vector3(0, 1.3, 1.5),
      nestPos: { x: 0, y: 0, z: 0 },
      isWinterSeasonActive: () => opts?.winter ?? false,
    },
    ar: {
      guides: {
        desktopRightHand: { group: new THREE.Group(), halo: new THREE.Object3D() },
        desktopLeftHand: { group: new THREE.Group(), halo: new THREE.Object3D() },
        arRightPerchRing: new THREE.Mesh(),
        arLeftPerchRing: new THREE.Mesh(),
        arSparShieldRing: new THREE.Mesh(
          new THREE.RingGeometry(0.04, 0.05, 8),
          new THREE.MeshBasicMaterial(),
        ),
      },
    },
    overlays: { triggerFrostEdgeSplash },
    pool,
    bandJam: { trigger: () => {} },
    session,
    gimmicks,
    hud: hud as unknown as PlayroomActionsHost['hud'],
    stampCard: { root: {}, toggle: () => {} } as unknown as PlayroomActionsHost['stampCard'],
  };

  const actions = new PlayroomActions(host);
  return {
    actions,
    brain,
    gimmicks,
    pool,
    area,
    appliedWearables,
    sleighBells,
    uiPops,
    getXyloIntroArpeggios: () => xyloIntroArpeggios,
    triggerFrostEdgeSplash,
    clearedUnlocks,
    toasts,
    getFireflyActiveCalls: () => fireflySpy.mock.calls.length,
    getFireflyChimes: () => fireflyChimes,
    getPlaceXyloCalls: () => placeXyloSpy.mock.calls.length,
    getWarmPlinks: () => warmPlinks,
  };
}

describe('PlayroomActions behavioral contract', () => {
  it('routes 2D frost edge splash through ScreenOverlays port instead of raw DOM nodes', () => {
    const h = createActionsHarness({ winter: true });
    h.actions.triggerFrostEdgeSplash();
    expect(h.triggerFrostEdgeSplash).toHaveBeenCalledTimes(1);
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

    // Lv 1 species costume set equips all 3 slots and clears NEW badges through the unified HUD seam
    winter.actions.toggleCostumeSetAction('rescue_rex', 'desktop');
    expect(winter.brain.profile.equippedHat).toBe('rescue_helmet');
    expect(winter.brain.profile.equippedNeck).toBe('rescue_collar');
    expect(winter.brain.profile.equippedFace).toBe('rescue_visor');
    expect(winter.clearedUnlocks).toContainEqual(['wearable', 'rescue_helmet']);
    expect(winter.clearedUnlocks).toContainEqual(['wearable', 'rescue_collar']);
    expect(winter.clearedUnlocks).toContainEqual(['wearable', 'rescue_visor']);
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

  it('guards toggleXylophoneAction below Lv 8 and places + plays WebAudio intro arpeggio & toggles off at Lv 8', () => {
    const locked = createActionsHarness({ bondLevel: 3 });
    locked.actions.toggleXylophoneAction();
    expect(locked.getPlaceXyloCalls()).toBe(0);
    expect(locked.getWarmPlinks()).toBe(1);
    expect(locked.toasts.length).toBeGreaterThan(0);

    const unlocked = createActionsHarness({ bondLevel: 8 });
    unlocked.actions.toggleXylophoneAction();
    expect(unlocked.getPlaceXyloCalls()).toBe(1);
    expect(unlocked.getXyloIntroArpeggios()).toBe(1);

    // Calling again while active tucks it away cleanly via GimmickCoordinator
    unlocked.actions.toggleXylophoneAction();
    expect(unlocked.gimmicks.isActiveOrResting('xylophone')).toBe(false);
    expect(unlocked.uiPops).toContain(0.88);
  });
});
