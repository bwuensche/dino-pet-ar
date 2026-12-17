import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  BRAIN_EVENT_HANDLERS,
  BrainEventRouter,
  type BrainEventHost,
} from '../../src/app/brainEventRouter.ts';
import type { CompanionSlot, HeldItem } from '../../src/app/playroomRuntime.ts';
import { BOND_MILESTONES } from '../../src/core/domain/bondingV3.ts';
import { GimmickCoordinator } from '../../src/core/gameplay/gimmickCoordinator.ts';
import { resolveToastDisplay } from '../../src/core/hud/hudState.ts';
import type { BrainEvent } from '../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';
import { createInitialRoster } from '../../src/core/persistence/saveStore.ts';
import type { SpeciesId } from '../../src/core/domain/species.ts';

function createRecordingProxy(log: string[], prefix: string): Record<string, unknown> {
  return new Proxy(
    {},
    {
      get(_target, prop: string) {
        if (
          prefix === 'audio' &&
          (prop === 'world' || prop === 'vocals' || prop === 'toys' || prop === 'gimmicks' || prop === 'band')
        ) {
          return createRecordingProxy(log, `${prefix}.${prop}`);
        }
        if (prop === 'hasActiveHoops') return () => false;
        if (prop === 'getActiveTreatCount') return () => 0;
        if (prop === 'getBallPassRallyCount') return () => 2;
        if (prop === 'notifyFastTickleGiggle') return () => 1;
        if (prop === 'pickAmberBuddyTarget') return () => null;
        if (prop === 'pickBallPassReceiver') return () => null;
        if (prop === 'popById') return () => null;
        if (prop === 'getHotspotWorldPosition') {
          return (_kind: string, _idx: number, out: THREE.Vector3) => out.set(0.1, 0.05, 0.1);
        }
        return (..._args: unknown[]) => {
          log.push(`${prefix}.${prop}`);
        };
      },
    },
  );
}

function createTestSlot(speciesId: SpeciesId = 'rex_baby'): CompanionSlot {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  return {
    speciesId,
    brain: {
      state: 'IDLE',
      x: 0.2,
      y: 0,
      z: 0.3,
      yaw: 0,
      profile,
      isFlyingSpecies: () => speciesId === 'ptero_mini',
      awardBuddyBonus: vi.fn<CompanionSlot['brain']['awardBuddyBonus']>(),
      startBuddyPass: vi.fn<CompanionSlot['brain']['startBuddyPass']>(),
      startBuddyCheer: vi.fn<CompanionSlot['brain']['startBuddyCheer']>(),
      toggleNap: vi.fn<CompanionSlot['brain']['toggleNap']>(),
      reactToNestInteraction: vi.fn<CompanionSlot['brain']['reactToNestInteraction']>(),
    },
    actor: {
      getHeadWorldPosition: (out: THREE.Vector3) => out.set(0.2, 0.35, 0.3),
      getMouthWorldPosition: (out: THREE.Vector3) => out.set(0.2, 0.3, 0.4),
      getTalonWorldPosition: (out: THREE.Vector3) => out.set(0.2, 0.05, 0.3),
      getForwardDirection: (out: THREE.Vector3) => out.set(0, 0, 1),
      triggerMoodCheer: vi.fn<CompanionSlot['actor']['triggerMoodCheer']>(),
      triggerLevelUpReveal: vi.fn<CompanionSlot['actor']['triggerLevelUpReveal']>(),
    },
    thoughtBubble: {
      triggerFulfilledPop: vi.fn<CompanionSlot['thoughtBubble']['triggerFulfilledPop']>(),
    },
    lastSnapshot: { boutProgress01: 0.5 },
  } as unknown as CompanionSlot;
}

function createHarness(opts?: { playdateActive?: boolean; menuShowcaseActive?: boolean }) {
  const calls: string[] = [];
  const toasts: Array<{ msg: string; iconText?: string; actionLabel?: string; onAction?: () => void }> = [];
  const openedTabs: string[] = [];
  const markedUnlocks: Array<{ tricks: string[]; wearables: string[]; xylophone: boolean }> = [];
  const beacons: string[] = [];
  const haptics: Array<{ side: string; intensity?: number; ms?: number }> = [];
  const roster = createInitialRoster('rex_baby');
  roster.profiles.rex_baby.hatched = true;
  const playArea = createDefaultPlaypen();
  let heldItem: HeldItem = null;
  let now = 10_000;

  const gimmicks = new GimmickCoordinator({
    teardown: Object.fromEntries(
      [
        'treat',
        'fetch_ball',
        'firefly',
        'bubbles',
        'tug_rope',
        'thermal',
        'sky_hoops',
        'amber_treasure',
        'hand_perch',
        'melon_bowling',
        'flower_ring',
        'snowball',
        'xylophone',
        'welcome_gift',
        'band_jam',
        'play_spar',
        'table_hide',
        'table_peek',
        'neck_hug',
        'stomp_dance',
        'clap_recall',
        'gather_pose',
        'party_chorus',
        'trick',
      ].map((id) => [id, () => undefined]),
    ) as unknown as ConstructorParameters<typeof GimmickCoordinator>[0]['teardown'],
    clearHeldInputIfMatches: () => undefined,
  });

  const slot = createTestSlot('rex_baby');

  const host: BrainEventHost = {
    world: {
      roomWorld: { playArea } as unknown as BrainEventHost['world']['roomWorld'],
      audio: createRecordingProxy(calls, 'audio') as unknown as BrainEventHost['world']['audio'],
      particles: createRecordingProxy(calls, 'particles') as unknown as BrainEventHost['world']['particles'],
      eggNest: createRecordingProxy(calls, 'eggNest') as unknown as BrainEventHost['world']['eggNest'],
      toys: createRecordingProxy(calls, 'toys') as unknown as BrainEventHost['world']['toys'],
      toySims: {
        bubbles: createRecordingProxy(calls, 'bubbleSim'),
        snowball: createRecordingProxy(calls, 'snowballSim'),
        treats: createRecordingProxy(calls, 'treatsSim'),
        bowling: createRecordingProxy(calls, 'bowlingSim'),
        tugRope: createRecordingProxy(calls, 'tugRopeSim'),
        fetchBall: createRecordingProxy(calls, 'fetchBallSim'),
        aerial: Object.assign(createRecordingProxy(calls, 'aerialSim'), {
          fireflyPos: { x: 0.2, y: 0.2, z: 0.2 },
        }),
        flowerRing: createRecordingProxy(calls, 'flowerRingSim'),
        keepsakes: createRecordingProxy(calls, 'keepsakesSim'),
      } as unknown as BrainEventHost['world']['toySims'],
      playdateDirector: createRecordingProxy(
        calls,
        'playdateDirector',
      ) as unknown as BrainEventHost['world']['playdateDirector'],
      nestPos: { x: 0, y: 0, z: 0 },
      playerHeadWorld: new THREE.Vector3(0, 1.5, 1.2),
      isWinterSeasonActive: () => true,
    },
    livingRoom: {
      livingRoomActor: {
        root: { visible: true },
      } as unknown as BrainEventHost['livingRoom']['livingRoomActor'],
      livingRoomController: {
        triggerSympatheticPillowBounce: () => {
          calls.push('livingRoom.pillowBounce');
        },
      } as unknown as BrainEventHost['livingRoom']['livingRoomController'],
    },
    ar: {
      xrInput: {
        pulseHaptics: (side: string, intensity?: number, ms?: number) => {
          haptics.push({ side, intensity, ms });
        },
      } as unknown as BrainEventHost['ar']['xrInput'],
      quickRing: {
        triggerUnlockBeacon: (action: string) => {
          beacons.push(action);
        },
      } as unknown as BrainEventHost['ar']['quickRing'],
    },
    gimmicks,
    pool: {
      roster,
      activeSlots: [slot],
      activeMembers: [],
      companions: new Map<SpeciesId, CompanionSlot>(),
      getActiveSlotBySpecies: () => null,
      isPlaydateActive: () => opts?.playdateActive ?? false,
      getGimmickCtx: () => ({
        activeBrains: [],
        activeSpeciesIds: ['rex_baby'],
        leadSpeciesId: 'rex_baby',
        isPlaydateActive: opts?.playdateActive ?? false,
      }),
      syncPlaydateUi: () => {
        calls.push('host.syncPlaydateUi');
      },
      persistActiveRoster: () => {
        calls.push('host.persistActiveRoster');
      },
    },
    bandJam: {
      isActive: () => false,
    },
    session: {
      isMenuShowcaseActive: () => opts?.menuShowcaseActive ?? false,
      hasInteractive2dHud: () => true,
    },
    actions: {
      popBubbleWithJuice: () => {
        calls.push('host.popBubbleWithJuice');
      },
      pulseBondBar: () => {
        calls.push('hud.pulseBondBar');
      },
      strikeXylophoneBar: () => {
        calls.push('actions.strikeXylophoneBar');
        return true;
      },
      showBondToast: (msg, _dur, optsToast) => {
        toasts.push({
          msg,
          iconText: optsToast?.iconText,
          actionLabel: optsToast?.actionLabel,
          onAction: optsToast?.onAction,
        });
      },
    },
    xr: {
      getHeldItem: () => heldItem,
      clearHeldItem: () => {
        heldItem = null;
        calls.push('host.clearHeldItem');
      },
    },
    hud: {
      markNewUnlocks: (payload) => {
        markedUnlocks.push({
          tricks: payload.tricks ?? [],
          wearables: payload.wearables ?? [],
          xylophone: payload.xylophone ?? false,
        });
      },
      openFunTab: (tab) => {
        openedTabs.push(tab);
      },
      setHint: (text) => {
        calls.push(`hud.hint:${text}`);
      },
    },
    nowMs: () => now,
  };

  return {
    router: new BrainEventRouter(host),
    host,
    slot,
    calls,
    toasts,
    openedTabs,
    markedUnlocks,
    beacons,
    haptics,
    roster,
    setHeldItem: (
      next: { kind: NonNullable<HeldItem>['kind']; side: NonNullable<HeldItem>['side'] } | null,
    ) => {
      heldItem = next
        ? {
            kind: next.kind,
            side: next.side,
            mode: 'pinch',
            heldElapsed: 0,
            lostTrackTime: 0,
            bubbleEmitTimer: 0,
          }
        : null;
    },
    advanceNow: (deltaMs: number) => {
      now += deltaMs;
    },
  };
}

/**
 * Exhaustively typed fixture table covering EVERY `BrainEvent` union member.
 * Adding a new `BrainEvent` variant to `src/core/brain/petBrain.ts` fails `tsc` here until tested!
 */
const ALL_BRAIN_EVENT_FIXTURES: { [K in BrainEvent['type']]: Extract<BrainEvent, { type: K }> } = {
  egg_tap: { type: 'egg_tap', progress: 0.5, taps: 2, required: 4 },
  egg_hatch: { type: 'egg_hatch' },
  egg_wiggle_invite: { type: 'egg_wiggle_invite', eggTaps: 1 },
  chirp: { type: 'chirp', energy: 0.8 },
  happy_hop: { type: 'happy_hop' },
  footstep: { type: 'footstep' },
  wing_flap: { type: 'wing_flap', intensity: 0.7 },
  hand_perch_land: { type: 'hand_perch_land', side: 'right' },
  hand_shuttle_land: { type: 'hand_shuttle_land', side: 'left' },
  hand_perch_takeoff: { type: 'hand_perch_takeoff' },
  air_fish_catch: { type: 'air_fish_catch', x: 0, y: 1, z: 0, treatId: 1, style: 'dive_stoop' },
  fish_dive_whoosh: { type: 'fish_dive_whoosh' },
  fish_gulp_toss: { type: 'fish_gulp_toss', x: 0, y: 0.9, z: 0 },
  thermal_barrel_roll: { type: 'thermal_barrel_roll' },
  clap_recall_shriek: { type: 'clap_recall_shriek' },
  hoop_pass: { type: 'hoop_pass', hoopId: 1, combo: 2, x: 0, y: 1, z: 0 },
  treasure_pickup: { type: 'treasure_pickup' },
  treasure_deliver: { type: 'treasure_deliver', toHand: false, x: 0, y: 0.1, z: 0 },
  groom_preen: { type: 'groom_preen', zone: 'crest' },
  high_roost_land: { type: 'high_roost_land', label: 'Shelf' },
  wall_cling_grab: { type: 'wall_cling_grab', label: 'Wall' },
  wall_cling_release: { type: 'wall_cling_release' },
  bond_xp_gained: {
    type: 'bond_xp_gained',
    amount: 25,
    category: 'pet',
    moodMatch: true,
    varietyBonus: false,
    earnedStamp: true,
    pillar: 'CARE_TOUCH',
    usedReunionSpark: true,
  },
  bond_level_up: {
    type: 'bond_level_up',
    level: 3,
    title: 'Playful Pal',
    unlockedTricks: ['trick_spin'],
    unlockedWearables: ['explorer_hat'],
  },
  keepsake_tier_up: { type: 'keepsake_tier_up', tier: 1, keepsake: null },
  happy_satiated: { type: 'happy_satiated', category: 'pet' },
  tummy_full_decline: { type: 'tummy_full_decline', treat: 'berry', treatId: 1 },
  slow_chew_enjoy: { type: 'slow_chew_enjoy', treat: 'berry' },
  reunion_spark_ready: { type: 'reunion_spark_ready', reunionBank: 50, daysAway: 2 },
  milestone_unlocked: { type: 'milestone_unlocked', milestone: BOND_MILESTONES[0] },
  milestone_invitation: { type: 'milestone_invitation', milestone: BOND_MILESTONES[0] },
  high_five_connect: { type: 'high_five_connect', x: 0, y: 0.3, z: 0 },
  daily_visit_bonus: { type: 'daily_visit_bonus', visitDays: 3, bonusXp: 25, reunionBank: 25 },
  pet_purr: { type: 'pet_purr', zone: 'head' },
  tickle_giggle: { type: 'tickle_giggle' },
  treat_consumed: { type: 'treat_consumed', treat: 'berry', treatId: 1, wasHeld: false },
  treat_bite: {
    type: 'treat_bite',
    treat: 'berry',
    treatId: 1,
    biteIndex: 2,
    totalBites: 3,
    isFinalBite: true,
    slowChew: false,
    wasHeld: true,
  },
  treat_gulp: { type: 'treat_gulp', treat: 'berry', treatId: 1, slowChew: false },
  treat_eat_finished: { type: 'treat_eat_finished', treat: 'berry', treatId: 1 },
  sneeze_inhale: { type: 'sneeze_inhale' },
  sneeze_blast: { type: 'sneeze_blast' },
  ball_pickup: { type: 'ball_pickup' },
  ball_drop: { type: 'ball_drop', x: 0.1, z: 0.2 },
  fetch_skid_brake: { type: 'fetch_skid_brake', x: 0.1, y: 0.04, z: 0.2 },
  firefly_pounce: { type: 'firefly_pounce' },
  firefly_whiff_giggle: { type: 'firefly_whiff_giggle', x: 0.1, y: 0.08, z: 0.2 },
  hop_jump: { type: 'hop_jump', direction: 'up', surfaceLabel: 'Couch' },
  hop_land: { type: 'hop_land', direction: 'up' },
  hide_duck_in: { type: 'hide_duck_in', label: 'Table', x: 0, y: 0, z: 0 },
  hide_peek_out: { type: 'hide_peek_out', label: 'Table', x: 0, y: 0, z: 0 },
  hide_peekaboo_pounce: { type: 'hide_peekaboo_pounce', x: 0, y: 0.1, z: 0 },
  trick_start: { type: 'trick_start', trick: 'trick_rawr' },
  tummy_rumble: { type: 'tummy_rumble' },
  welcome_back: { type: 'welcome_back' },
  sleep_zzz: { type: 'sleep_zzz' },
  autonomous_nap_start: { type: 'autonomous_nap_start' },
  spar_paw_scrape: { type: 'spar_paw_scrape' },
  spar_boop_hit: { type: 'spar_boop_hit', side: 'right', x: 0, y: 0.2, z: 0 },
  melon_nudge: { type: 'melon_nudge', dirX: 1, dirZ: 0, x: 0, y: 0.1, z: 0 },
  melon_strike: { type: 'melon_strike', pinsKnocked: 3, x: 0, y: 0.1, z: 0 },
  bubble_pop: { type: 'bubble_pop', bubbleId: 1, streak: 2, x: 0, y: 0.4, z: 0 },
  thought_fulfilled: { type: 'thought_fulfilled', kind: 'pet_heart' },
  buddy_greet_chirp: { type: 'buddy_greet_chirp', partnerId: 'trike_baby', x: 0, y: 0.2, z: 0 },
  buddy_spar_boop: { type: 'buddy_spar_boop', partnerId: 'trike_baby', x: 0, y: 0.2, z: 0 },
  buddy_highfive_connect: { type: 'buddy_highfive_connect', partnerId: 'trike_baby', x: 0, y: 0.2, z: 0 },
  buddy_pose_ready: { type: 'buddy_pose_ready', x: 0, y: 0.2, z: 0 },
  buddy_ball_pass: {
    type: 'buddy_ball_pass',
    receiverId: 'trike_baby',
    toX: 0.5,
    toZ: 0.5,
    passStyle: 'arc',
  },
  buddy_sky_boop_connect: { type: 'buddy_sky_boop_connect', partnerId: 'brachio_baby', x: 0, y: 0.5, z: 0 },
  buddy_spar_highfive: { type: 'buddy_spar_highfive', partnerId: 'trike_baby', x: 0, y: 0.2, z: 0 },
  buddy_flyby_turbo: { type: 'buddy_flyby_turbo', x: 0, y: 0.8, z: 0 },
  buddy_band_riff: { type: 'buddy_band_riff', beatIndex: 0, isSolo: true, x: 0, y: 0.2, z: 0 },
  dino_contact: {
    type: 'dino_contact',
    source: 'dino',
    kind: 'flank_brush',
    myZone: 'torso',
    otherZone: 'torso',
    otherSpeciesId: 'trike_baby',
    intensity: 0.5,
    x: 0,
    y: 0.2,
    z: 0,
  },
  slow_pet_lullaby: { type: 'slow_pet_lullaby', x: 0, y: 0.2, z: 0 },
  fast_tickle_giggle: { type: 'fast_tickle_giggle', x: 0, y: 0.2, z: 0 },
  snow_brain_freeze: { type: 'snow_brain_freeze', snowballId: 1, x: 0, y: 0.2, z: 0 },
  snow_frost_sneeze: { type: 'snow_frost_sneeze', x: 0, y: 0.2, z: 0, flingBack: true },
  snow_kick: {
    type: 'snow_kick',
    snowballId: 1,
    x: 0,
    y: 0.1,
    z: 0,
    targetX: 0,
    targetY: 1,
    targetZ: 1,
  },
  snow_trike_push: { type: 'snow_trike_push', snowballId: 1, dirX: 1, dirZ: 0, x: 0, y: 0.1, z: 0 },
  snow_horn_fling: {
    type: 'snow_horn_fling',
    x: 0,
    y: 0.2,
    z: 0,
    targetX: 0,
    targetY: 1,
    targetZ: 1,
  },
  snow_bomber_grab: { type: 'snow_bomber_grab', snowballId: 1, x: 0, y: 0.2, z: 0 },
  snow_bomber_drop: { type: 'snow_bomber_drop', x: 0, y: 1.0, z: 0, vx: 0.2, vz: 0.2 },
  snow_air_shred: { type: 'snow_air_shred', snowballId: 1, x: 0, y: 1.0, z: 0 },
  snowman_smash_impact: { type: 'snowman_smash_impact', x: 0, y: 0.2, z: 0 },
  snow_buddy_shake: { type: 'snow_buddy_shake', x: 0, y: 0.2, z: 0 },
  snow_neck_shake: { type: 'snow_neck_shake', x: 0, y: 0.3, z: 0 },
  snow_neck_catch: { type: 'snow_neck_catch', snowballId: 1, x: 0, y: 0.3, z: 0 },
  xylophone_note: { type: 'xylophone_note', barIndex: 2, x: 0, y: 0.1, z: 0 },
  welcome_gift_start: { type: 'welcome_gift_start', giftKind: 'star_pebble' },
  welcome_gift_deliver: { type: 'welcome_gift_deliver', giftKind: 'star_pebble', x: 0, y: 0.1, z: 0 },
  surprise_emote: { type: 'surprise_emote', emote: 'wave_hello' },
  brachio_table_peek: { type: 'brachio_table_peek', label: 'Table', x: 0, y: 0.6, z: 0 },
  brachio_ring_catch: { type: 'brachio_ring_catch', ringId: 1, stackCount: 2, x: 0, y: 0.4, z: 0 },
  brachio_ring_shake: { type: 'brachio_ring_shake', count: 3, x: 0, y: 0.4, z: 0 },
  brachio_neck_hug: { type: 'brachio_neck_hug', x: 0, y: 0.4, z: 0 },
  brachio_stomp_beat: { type: 'brachio_stomp_beat', beat: 1, x: 0, y: 0, z: 0 },
  brachio_bubble_puff: { type: 'brachio_bubble_puff', x: 0, y: 0.4, z: 0 },
  target_unreachable: { type: 'target_unreachable', targetKind: 'ball', x: 1, z: 1 },
  tug_bite: { type: 'tug_bite', isBuddyTug: false, x: 0, y: 0.2, z: 0 },
  tug_skid_dust: { type: 'tug_skid_dust', x: 0, y: 0, z: 0 },
  tug_tumble_plop: { type: 'tug_tumble_plop', x: 0, y: 0.1, z: 0 },
  tug_pop_win: { type: 'tug_pop_win', x: 0, y: 0.2, z: 0 },
  tug_floor_pickup: { type: 'tug_floor_pickup', x: 0, y: 0.1, z: 0 },
  tug_drop: { type: 'tug_drop', x: 0, y: 0.1, z: 0 },
  basket_duck_play: { type: 'basket_duck_play', carryNow: false, dirX: 1, dirZ: 0, x: 0.3, y: 0, z: 0.2 },
  basket_balloon_bat: { type: 'basket_balloon_bat', towardX: 0, towardZ: 1.2, x: 0.3, y: 0.5, z: 0.2 },
  basket_jack_poke: { type: 'basket_jack_poke', x: 0.3, y: 0.1, z: 0.2 },
  basket_plush_pickup: { type: 'basket_plush_pickup', x: 0.3, y: 0.05, z: 0.2 },
  basket_toy_drop: { type: 'basket_toy_drop', kind: 'cuddle_plush', atNest: true, x: 0.1, y: 0, z: 0.1 },
  desire_started: { type: 'desire_started', category: 'pet', kind: 'pet_heart' },
  hide_rustle_giggle: { type: 'hide_rustle_giggle', x: 0, y: 0.1, z: 0 },
  perch_locator_chirp: { type: 'perch_locator_chirp', x: 0, y: 1.0, z: 0 },
  quirk_emerged: { type: 'quirk_emerged', quirk: 'cuddlebug' },
  menu_anticipation: { type: 'menu_anticipation', tool: 'ball' },
  mind_beat_fx: { type: 'mind_beat_fx', style: 'sparkle', x: 0, y: 0.3, z: 0 },
  mind_prop_poke: {
    type: 'mind_prop_poke',
    action: 'nudge_idle_ball',
    x: 0.4,
    y: 0.05,
    z: 0.4,
    fromX: 0.2,
    fromZ: 0.2,
    toPlayerX: 0,
    toPlayerZ: 1.5,
  },
};

describe('BrainEventRouter exhaustive dispatch & event contracts', () => {
  it('registers and cleanly dispatches all 115 BrainEvent variants without throwing and produces Little Explorer-safe toasts', () => {
    const allEvents = Object.values(ALL_BRAIN_EVENT_FIXTURES);
    expect(Object.keys(BRAIN_EVENT_HANDLERS)).toHaveLength(115);
    expect(allEvents).toHaveLength(115);

    const h = createHarness();
    for (const ev of allEvents) {
      h.advanceNow(2500);
      expect(() => h.router.dispatch(h.slot, [ev])).not.toThrow();
    }

    // Also exercise conditional toast branches (Playdate egg_hatch, fast_tickle_giggle, trick_serenade)
    h.roster.profiles.trike_baby.hatched = true;
    h.advanceNow(2500);
    h.router.dispatch(h.slot, [{ type: 'egg_hatch' }, { type: 'trick_start', trick: 'trick_serenade' }]);
    const playdateHarness = createHarness({ playdateActive: true });
    playdateHarness.advanceNow(2500);
    playdateHarness.router.dispatch(playdateHarness.slot, [
      { type: 'fast_tickle_giggle', x: 0, y: 0.2, z: 0 },
      { type: 'trick_start', trick: 'trick_serenade' },
    ]);

    const capturedToasts = [...h.toasts, ...playdateHarness.toasts];
    expect(h.toasts.length).toBeGreaterThan(0);
    expect(capturedToasts.length).toBeGreaterThan(h.toasts.length);

    const forbiddenLittleExplorerRe = /[A-Za-z0-9]|\u20E3/;
    for (const t of capturedToasts) {
      expect(t.iconText, `Toast "${t.msg}" must provide a non-empty iconText`).toBeTruthy();
      expect(
        t.iconText!,
        `Toast iconText "${t.iconText}" for "${t.msg}" must contain zero ASCII letters/digits/keycaps`,
      ).not.toMatch(forbiddenLittleExplorerRe);

      const resolved = resolveToastDisplay(
        {
          text: t.msg,
          durationMs: 2500,
          opts: { iconText: t.iconText, actionLabel: t.actionLabel, onAction: t.onAction },
        },
        true,
      );
      expect(resolved.message.length).toBeGreaterThan(0);
      expect(
        resolved.message,
        `Little Explorer toast message "${resolved.message}" for "${t.msg}" must contain zero ASCII letters/digits/keycaps`,
      ).not.toMatch(forbiddenLittleExplorerRe);
      expect(
        resolved.actionLabel ?? '',
        `Little Explorer actionLabel "${resolved.actionLabel ?? ''}" for "${t.msg}" must contain zero ASCII letters/digits/keycaps`,
      ).not.toMatch(forbiddenLittleExplorerRe);
    }
  });

  it('wires menu_anticipation to head sparkle burst + species chirp when non-idle (never silently dropped)', () => {
    const h = createHarness();
    // In IDLE, PetBrain already emits a companion chirp, so menu_anticipation sparks without double-chirping
    h.router.dispatch(h.slot, [{ type: 'menu_anticipation', tool: 'ball' }]);
    expect(h.calls).toContain('particles.burstSparkles');
    expect(h.calls).not.toContain('audio.vocals.playChirp');

    // In non-idle active states (e.g., HAPPY_HOP), menu_anticipation also plays a subtle species chirp
    const active = createHarness();
    active.slot.brain.state = 'HAPPY_HOP';
    active.router.dispatch(active.slot, [{ type: 'menu_anticipation', tool: 'ball' }]);
    expect(active.calls).toContain('audio.vocals.playChirp');
    expect(active.calls).toContain('particles.burstSparkles');

    // Suppressed during menu showcase so menu idle previews stay calm
    const showcase = createHarness({ menuShowcaseActive: true });
    showcase.slot.brain.state = 'HAPPY_HOP';
    showcase.router.dispatch(showcase.slot, [{ type: 'menu_anticipation', tool: 'ball' }]);
    expect(showcase.calls).not.toContain('audio.vocals.playChirp');
    expect(showcase.calls).not.toContain('particles.burstSparkles');
  });

  it('clears held consumable treats on final treat_bite/tummy_full_decline without clearing non-treat toys', () => {
    const h = createHarness();
    h.setHeldItem({ kind: 'berry', side: 'right' });
    h.router.dispatch(h.slot, [ALL_BRAIN_EVENT_FIXTURES.treat_bite]);
    expect(h.calls).toContain('treatsSim.consumeTreat');
    expect(h.calls).toContain('host.clearHeldItem');
    expect(h.haptics.some((hp) => hp.side === 'right')).toBe(true);

    const h2 = createHarness();
    h2.setHeldItem({ kind: 'berry', side: 'left' });
    h2.router.dispatch(h2.slot, [ALL_BRAIN_EVENT_FIXTURES.tummy_full_decline]);
    expect(h2.calls).toContain('host.clearHeldItem');
    expect(h2.haptics.some((hp) => hp.side === 'left')).toBe(true);

    // Explicit allowlist regression guard: holding tug_rope / melon / flower_ring / amber / tambourine must NOT be cleared
    for (const nonTreat of ['tug_rope', 'melon', 'flower_ring', 'amber', 'tambourine'] as const) {
      const h3 = createHarness();
      h3.setHeldItem({ kind: nonTreat, side: 'right' });
      h3.router.dispatch(h3.slot, [ALL_BRAIN_EVENT_FIXTURES.treat_bite]);
      h3.router.dispatch(h3.slot, [ALL_BRAIN_EVENT_FIXTURES.tummy_full_decline]);
      expect(h3.calls, `Held "${nonTreat}" must not be cleared as a consumable treat`).not.toContain(
        'host.clearHeldItem',
      );
    }
  });

  it('triggers unlock beacons, NEW badges, and CTA tab navigation on bond_level_up', () => {
    const h = createHarness();
    h.router.dispatch(h.slot, [ALL_BRAIN_EVENT_FIXTURES.bond_level_up]);
    expect(h.markedUnlocks).toEqual([
      { tricks: ['trick_spin'], wearables: ['explorer_hat'], xylophone: false },
    ]);
    expect(h.beacons).toEqual(['wearable']);
    expect(h.toasts).toHaveLength(1);
    expect(h.toasts[0].actionLabel).toBe('👑 Try On!');
    h.toasts[0].onAction?.();
    expect(h.openedTabs).toEqual(['dressup']);
  });

  it('throttles rapid happy_satiated cues to > 1600 ms intervals', () => {
    const h = createHarness();
    h.router.dispatch(h.slot, [ALL_BRAIN_EVENT_FIXTURES.happy_satiated]);
    h.advanceNow(500);
    h.router.dispatch(h.slot, [ALL_BRAIN_EVENT_FIXTURES.happy_satiated]);
    expect(h.calls.filter((c) => c === 'audio.vocals.playContentedHum')).toHaveLength(1);

    h.advanceNow(1500);
    h.router.dispatch(h.slot, [ALL_BRAIN_EVENT_FIXTURES.happy_satiated]);
    expect(h.calls.filter((c) => c === 'audio.vocals.playContentedHum')).toHaveLength(2);
  });
});
