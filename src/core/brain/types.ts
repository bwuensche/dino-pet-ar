import { getSpeciesConfig, type SpeciesConfig, type SpeciesId } from '../species.ts';
import type { BubbleTarget } from '../bubbles.ts';
import type { SnowballStimulus, SnowmanStimulus } from '../snowballs.ts';
import type { BrainStimulusPriority } from '../gimmickCoordinator.ts';
import type {
  BondMilestoneId,
  BondMilestoneMeta,
  BondPillar,
  BondV3Category,
  KeepsakeMeta,
  PetPersonalityQuirk,
  SatiationReason,
} from '../bondingV3.ts';
import {
  getWearableCrouchHatExtraM,
  type BondLevel,
  type MoodScores,
  type PetMood,
  type PetProfile,
  type ThoughtBubbleKind,
  type ThoughtBubbleSource,
  type TrickId,
  type WearableId,
} from '../petState.ts';
import type {
  HighRoostSpot,
  ObstacleClearanceResult,
  RoomPlayArea,
  Vec2,
  WallClingSpot,
} from '../roomGraph.ts';

export type BrainState =
  | 'EGG_IDLE'
  | 'EGG_HATCHING'
  | 'IDLE'
  | 'WANDER'
  | 'APPROACH_PLAYER'
  | 'HAPPY_HOP'
  | 'PETTED'
  | 'TICKLED'
  | 'SEEK_TREAT'
  | 'EATING'
  | 'SNEEZING'
  | 'FETCH_CHASE'
  | 'FETCH_RETURN'
  | 'FIREFLY_STALK'
  | 'FIREFLY_POUNCE'
  | 'HOP_APPROACH'
  | 'HOP_UP'
  | 'HOP_DOWN'
  | 'HIDE_APPROACH'
  | 'UNDER_HIDE'
  | 'UNDER_PEEK'
  | 'HIDE_POUNCE_OUT'
  | 'TRICK'
  | 'SLEEPING'
  | 'TAKEOFF'
  | 'FLY_PATROL'
  | 'FLY_TO_TARGET'
  | 'LANDING'
  | 'APPROACH_HAND_PERCH'
  | 'HAND_PERCHED'
  | 'AIR_FISH_INTERCEPT'
  | 'THERMAL_SOAR'
  | 'CLAP_RECALL'
  | 'HOOP_RUN'
  | 'TREASURE_SWOOP'
  | 'TREASURE_RETURN'
  | 'GROOMING_PREEN'
  | 'FLY_TO_ROOST'
  | 'HIGH_ROOSTED'
  | 'FLY_TO_WALL'
  | 'WALL_CLINGING'
  | 'SPAR_PREP'
  | 'SPAR_CHARGE'
  | 'SPAR_BOOP'
  | 'MELON_CHASE'
  | 'MELON_NUDGE'
  | 'BUBBLE_CHASE'
  | 'BUBBLE_POP'
  | 'BUDDY_GREET'
  | 'BUDDY_PLAY'
  | 'BUDDY_SPAR'
  | 'BUDDY_FLYBY'
  | 'BUDDY_CHEER'
  | 'BUDDY_PARADE'
  | 'BUDDY_GATHER_POSE'
  | 'BUDDY_PASS'
  | 'BUDDY_CUDDLE_JOIN'
  | 'BUDDY_BAND_JAM'
  | 'BUDDY_SKY_BOOP'
  | 'BUDDY_FAREWELL'
  | 'SNOW_CHASE'
  | 'SNOW_REACT'
  | 'SNOW_BOMBER_SWOOP'
  | 'SNOW_BOMBER_FLY'
  | 'SNOWMAN_SMASH'
  | 'XYLOPHONE_APPROACH'
  | 'XYLOPHONE_PLAY'
  | 'GIFT_BRING'
  | 'SURPRISE_EMOTE'
  | 'TABLE_PEEK_APPROACH'
  | 'TABLE_PEEK'
  | 'RING_TOSS_CHASE'
  | 'RING_TOSS_CATCH'
  | 'NECK_HUG'
  | 'STOMP_DANCE'
  | 'TUG_APPROACH'
  | 'TUG_PULL'
  | 'TUG_TUMBLE'
  | 'TUG_RETURN';

export type BrainStateTier =
  | 'calm'
  | 'light_social'
  | 'active_gimmick'
  | 'coordinated_playdate'
  | 'protected_care';

/**
 * Exhaustive interruptibility classification for EVERY `BrainState`.
 * Replaces 12 diverging hand-written denylists across `set*Stimulus()` so adding a new
 * `BrainState` without classifying its priority tier fails TypeScript compilation immediately!
 */
export const BRAIN_STATE_PRIORITY: Record<BrainState, BrainStateTier> = {
  // Calm baseline & perches — freely interruptible by ambient, toys, treats, and direct commands
  IDLE: 'calm',
  WANDER: 'calm',
  APPROACH_PLAYER: 'calm',
  HAPPY_HOP: 'calm',
  FLY_PATROL: 'calm',
  FLY_TO_TARGET: 'calm',
  FLY_TO_ROOST: 'calm',
  HIGH_ROOSTED: 'calm',
  FLY_TO_WALL: 'calm',
  WALL_CLINGING: 'calm',

  // Light autonomous Playdate social states — protected from ambient bubbles/xylophone, interruptible by player throws
  BUDDY_GREET: 'light_social',
  BUDDY_PLAY: 'light_social',
  BUDDY_CHEER: 'light_social',
  BUDDY_PARADE: 'light_social',
  BUDDY_CUDDLE_JOIN: 'light_social',

  // Active gimmick / toy states — never hijacked by ambient bubbles or competing lower-priority toys
  SEEK_TREAT: 'active_gimmick',
  AIR_FISH_INTERCEPT: 'active_gimmick',
  FETCH_CHASE: 'active_gimmick',
  FETCH_RETURN: 'active_gimmick',
  FIREFLY_STALK: 'active_gimmick',
  FIREFLY_POUNCE: 'active_gimmick',
  HIDE_APPROACH: 'active_gimmick',
  UNDER_HIDE: 'active_gimmick',
  UNDER_PEEK: 'active_gimmick',
  HIDE_POUNCE_OUT: 'active_gimmick',
  APPROACH_HAND_PERCH: 'active_gimmick',
  THERMAL_SOAR: 'active_gimmick',
  HOOP_RUN: 'active_gimmick',
  TREASURE_SWOOP: 'active_gimmick',
  TREASURE_RETURN: 'active_gimmick',
  SPAR_PREP: 'active_gimmick',
  SPAR_CHARGE: 'active_gimmick',
  SPAR_BOOP: 'active_gimmick',
  MELON_CHASE: 'active_gimmick',
  MELON_NUDGE: 'active_gimmick',
  BUBBLE_CHASE: 'active_gimmick',
  BUBBLE_POP: 'active_gimmick',
  SNOW_CHASE: 'active_gimmick',
  SNOW_REACT: 'active_gimmick',
  SNOW_BOMBER_SWOOP: 'active_gimmick',
  SNOW_BOMBER_FLY: 'active_gimmick',
  SNOWMAN_SMASH: 'active_gimmick',
  XYLOPHONE_APPROACH: 'active_gimmick',
  XYLOPHONE_PLAY: 'active_gimmick',
  TABLE_PEEK_APPROACH: 'active_gimmick',
  TABLE_PEEK: 'active_gimmick',
  RING_TOSS_CHASE: 'active_gimmick',
  RING_TOSS_CATCH: 'active_gimmick',
  TUG_APPROACH: 'active_gimmick',
  TUG_PULL: 'active_gimmick',
  TUG_TUMBLE: 'active_gimmick',
  TUG_RETURN: 'active_gimmick',

  // Coordinated multi-dino Playdate choreography — never hijacked by ambient toys/throws
  BUDDY_SPAR: 'coordinated_playdate',
  BUDDY_FLYBY: 'coordinated_playdate',
  BUDDY_SKY_BOOP: 'coordinated_playdate',
  BUDDY_PASS: 'coordinated_playdate',
  BUDDY_BAND_JAM: 'coordinated_playdate',
  BUDDY_GATHER_POSE: 'coordinated_playdate',
  BUDDY_FAREWELL: 'coordinated_playdate',

  // Protected care, sleep, eating, transitions & direct emotes
  EGG_IDLE: 'protected_care',
  EGG_HATCHING: 'protected_care',
  EATING: 'protected_care',
  SNEEZING: 'protected_care',
  PETTED: 'protected_care',
  TICKLED: 'protected_care',
  GROOMING_PREEN: 'protected_care',
  NECK_HUG: 'protected_care',
  HAND_PERCHED: 'protected_care',
  SLEEPING: 'protected_care',
  TRICK: 'protected_care',
  SURPRISE_EMOTE: 'protected_care',
  STOMP_DANCE: 'protected_care',
  GIFT_BRING: 'protected_care',
  CLAP_RECALL: 'protected_care',
  HOP_APPROACH: 'protected_care',
  HOP_UP: 'protected_care',
  HOP_DOWN: 'protected_care',
  TAKEOFF: 'protected_care',
  LANDING: 'protected_care',
};

export type TakeoffNextState =
  | 'FLY_PATROL'
  | 'FLY_TO_TARGET'
  | 'APPROACH_HAND_PERCH'
  | 'THERMAL_SOAR'
  | 'CLAP_RECALL'
  | 'HOOP_RUN'
  | 'TREASURE_SWOOP'
  | 'FLY_TO_ROOST'
  | 'FLY_TO_WALL'
  | 'BUBBLE_CHASE'
  | 'BUDDY_FLYBY'
  | 'BUDDY_PARADE'
  | 'BUDDY_GATHER_POSE'
  | 'BUDDY_BAND_JAM'
  | 'BUDDY_SKY_BOOP'
  | 'SNOW_BOMBER_SWOOP'
  | 'SNOWMAN_SMASH';

export type SurpriseEmoteId = 'wave_hello' | 'silly_wiggle' | 'playful_bow' | 'tail_chase';

export interface SurpriseEmoteMeta {
  id: SurpriseEmoteId;
  durationSec: number;
  allowWhilePerched: boolean;
}

/**
 * Rare spontaneous kid-delight animations authored across all 4 species.
 * Triggered organically on a generous cooldown (~48–90 s) during calm moments so each one feels like a happy surprise!
 */
export const SURPRISE_EMOTE_CATALOG: readonly SurpriseEmoteMeta[] = [
  { id: 'wave_hello', durationSec: 1.67, allowWhilePerched: true },
  { id: 'silly_wiggle', durationSec: 1.83, allowWhilePerched: true },
  { id: 'playful_bow', durationSec: 1.75, allowWhilePerched: true },
  { id: 'tail_chase', durationSec: 1.92, allowWhilePerched: false },
] as const;

export const SURPRISE_EMOTE_TIMING = {
  initialMinSec: 24,
  initialRangeSec: 18,
  cooldownMinSec: 48,
  cooldownRangeSec: 42,
  missRetryMinSec: 8,
  missRetryRangeSec: 10,
  idleChance: 0.42,
  perchChance: 0.35,
} as const;

/** Pre-allocated option object for zero-GC `canEnterStimulus()` checks in hot setters. */
export const ALLOW_FROM_HAND_PERCH = { allowFromHandPerch: true } as const;

/**
 * Single source of truth for one-shot state durations verified against authored `.glb` clips
 * in `tests/petBrainInvariants.test.ts` (Invariant 4).
 */
export const ONE_SHOT_STATE_DURATIONS = {
  SNEEZING: 1.52,
  TAKEOFF: 0.78,
  LANDING: 0.76,
  TUG_TUMBLE: 2.0,
} as const;

export type DinoClipName =
  | 'idle'
  | 'walk'
  | 'run'
  | 'happy_hop'
  | 'hatch_pop'
  | 'pet_purr'
  | 'tickle_squirm'
  | 'eat_chomp'
  | 'sneeze_puff'
  | 'stalk_crouch'
  | 'pounce'
  | 'sleep_loop'
  | 'jump_up'
  | 'jump_down'
  | 'trick_rawr'
  | 'trick_spin'
  | 'trick_highfive'
  | 'curious_tilt'
  | 'yawn_stretch'
  | 'happy_dance'
  | 'shy_peek'
  | 'wave_hello'
  | 'silly_wiggle'
  | 'playful_bow'
  | 'tail_chase'
  | 'fly_flap'
  | 'fly_glide'
  | 'takeoff'
  | 'land'
  | 'hand_perch'
  | 'spar_paw'
  | 'spar_boop'
  | 'frill_groom'
  | 'neck_stretch'
  | 'neck_hug'
  | 'ring_catch'
  | 'stomp_dance'
  | 'table_peek'
  | 'band_jam'
  | 'buddy_boop'
  | 'buddy_cheer'
  | 'parade_march'
  | 'photo_pose'
  | 'startle_giggle'
  | 'cuddle_nuzzle'
  | 'pass_toss'
  | 'sky_boop_hover'
  | 'tug_pull'
  | 'tug_tumble';

export type PetZone = 'head' | 'chin' | 'belly' | 'crest' | 'wing' | 'frill' | 'horns' | 'dome' | 'long_neck';
export type GroomZone = 'crest' | 'wing' | 'frill' | 'horns' | 'dome' | 'long_neck';
export type TreatType = 'berry' | 'biscuit' | 'pepper' | 'fish' | 'fern' | 'leaf_branch';

/** Playback speed scale for Treat #3 blissful slow-chew (shared by PetBrain timers & DinoActor mixer!). */
export const SLOW_CHEW_ANIM_SCALE = 0.68;

export interface TreatEatingSpec {
  /** Number of visual bites before final consumption (3 for berry/biscuit/fern/leaf_branch, 2 for ground fish, 1 for pepper). */
  totalBites: number;
  /** Unscaled timestamps (seconds, synced to 24fps f8/f19/f31!) when each chomp snap lands. */
  biteTimesSec: readonly number[];
  /** Unscaled timestamp (seconds, synced to 24fps f35!) when happy gulp plays (null for pepper -> sneeze). */
  gulpTimeSec: number | null;
  /** Unscaled total EATING state duration (seconds). */
  totalDurationSec: number;
}

const PEPPER_EATING_SPEC: TreatEatingSpec = {
  totalBites: 1,
  biteTimesSec: [0.29],
  gulpTimeSec: null,
  totalDurationSec: 0.62,
};

const FISH_EATING_SPEC: TreatEatingSpec = {
  totalBites: 2,
  biteTimesSec: [0.29, 0.75],
  gulpTimeSec: 0.92,
  totalDurationSec: 1.28,
};

const STANDARD_EATING_SPEC: TreatEatingSpec = {
  totalBites: 3,
  biteTimesSec: [0.29, 0.75, 1.25],
  gulpTimeSec: 1.42,
  totalDurationSec: 1.96,
};

/**
 * Pure-TS phased eating timeline synced directly to the 48-frame 24fps `eat_chomp` / `neck_stretch` clips
 * across all 4 species (f8 = 0.29s, f19 = 0.75s, f31 = 1.25s, f35 = 1.42s, f48 = 1.96s).
 */
export function getTreatEatingSpec(treat: TreatType): TreatEatingSpec {
  if (treat === 'pepper') return PEPPER_EATING_SPEC;
  if (treat === 'fish') return FISH_EATING_SPEC;
  return STANDARD_EATING_SPEC;
}

export type HandPerchSide = 'left' | 'right';
export type BondActivityCategory =
  | 'hatch'
  | 'pet'
  | 'groom'
  | 'feed'
  | 'fetch'
  | 'tug_rope'
  | 'firefly'
  | 'trick'
  | 'wearable'
  | 'explore'
  | 'flight'
  | 'falconry'
  | 'spar'
  | 'bowling'
  | 'bubbles'
  | 'snowball'
  | 'hide_seek'
  | 'playdate'
  | 'rest'
  | 'visit'
  | 'serenade'
  | 'xylophone'
  | 'gift';

export type WelcomeGiftKind = 'star_pebble' | 'meadow_blossom' | 'sky_feather' | 'cloud_blossom';

export interface FlowerRingStimulus {
  id: number;
  active: boolean;
  heldByUser: boolean;
  x: number;
  y: number;
  z: number;
}

export interface XylophoneStimulus {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface WorldPoint3 {
  x: number;
  y: number;
  z: number;
}

export interface TreatStimulus {
  /** Optional pool slot ID (used by Playdate Picnic Snack Scatter so each dino consumes its own treat!). */
  id?: number;
  type: TreatType;
  x: number;
  y: number;
  z: number;
  held: boolean;
  /** True while tossed through the air (enables Pterodactyl mid-air swoop-catch!). */
  airborne?: boolean;
  vx?: number;
  vy?: number;
  vz?: number;
}

export interface ThermalStimulus {
  active: boolean;
  x: number;
  z: number;
  baseY: number;
  topY: number;
  radius: number;
}

export interface HoopStimulus {
  id: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  radius: number;
  passed: boolean;
}

export interface TreasureStimulus {
  active: boolean;
  carriedByTalons: boolean;
  heldByUser: boolean;
  x: number;
  y: number;
  z: number;
}

export interface BallStimulus {
  active: boolean;
  carried: boolean;
  x: number;
  y: number;
  z: number;
}

export interface FireflyStimulus {
  active: boolean;
  x: number;
  y: number;
  z: number;
}

export interface HandPerchStimulus {
  side?: HandPerchSide;
  offered: boolean;
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  handSpeed: number;
  handVelY: number;
}

export interface SparOfferStimulus {
  offered: boolean;
  side?: HandPerchSide;
  x: number;
  y: number;
  z: number;
}

export interface MelonStimulus {
  active: boolean;
  heldByUser: boolean;
  x: number;
  y: number;
  z: number;
  moving: boolean;
  /** Optional target center of standing Bowling Blocks so the Triceratops aims its head-nudge! */
  targetBlockX?: number;
  targetBlockZ?: number;
}

export interface TugRopeStimulus {
  active: boolean;
  mode: 'held_invite' | 'floor_rest' | 'tug_player' | 'tug_buddy' | 'carried_rex';
  x: number;
  y: number;
  z: number;
  playerEndX: number;
  playerEndY: number;
  playerEndZ: number;
  tension01: number;
  liftFactor01: number;
  isBuddyTug?: boolean;
}

export type UnreachableTargetKind =
  | 'treat'
  | 'ball'
  | 'melon'
  | 'bubble'
  | 'ring'
  | 'snowball'
  | 'surface'
  | 'hideout'
  | 'xylophone'
  | 'tug_rope';

export type BrainEvent =
  | { type: 'egg_tap'; progress: number; taps: number; required: number }
  | { type: 'egg_hatch' }
  | { type: 'chirp'; energy: number }
  | { type: 'happy_hop' }
  | { type: 'footstep' }
  | { type: 'wing_flap'; intensity: number }
  | { type: 'hand_perch_land'; side: HandPerchSide }
  | { type: 'hand_shuttle_land'; side: HandPerchSide }
  | { type: 'hand_perch_takeoff' }
  | { type: 'air_fish_catch'; x: number; y: number; z: number; treatId?: number }
  | { type: 'thermal_barrel_roll' }
  | { type: 'clap_recall_shriek' }
  | { type: 'hoop_pass'; hoopId: number; combo: number; x: number; y: number; z: number }
  | { type: 'treasure_pickup' }
  | { type: 'treasure_deliver'; toHand: boolean; x: number; y: number; z: number }
  | { type: 'groom_preen'; zone: GroomZone }
  | { type: 'high_roost_land'; label: string }
  | { type: 'wall_cling_grab'; label: string }
  | { type: 'wall_cling_release' }
  | {
      type: 'bond_xp_gained';
      amount: number;
      category: BondActivityCategory;
      moodMatch: boolean;
      varietyBonus: boolean;
      earnedStamp?: boolean;
      pillar?: BondPillar;
      usedReunionSpark?: boolean;
      reunionBp?: number;
      fulfilledDesire?: boolean;
      v3Category?: BondV3Category;
    }
  | {
      type: 'bond_level_up';
      level: BondLevel;
      title: string;
      unlockedTricks: TrickId[];
      unlockedWearables: WearableId[];
      unlockedFeatures?: string[];
    }
  | { type: 'keepsake_tier_up'; tier: number; keepsake?: KeepsakeMeta | null }
  | {
      type: 'happy_satiated';
      category: BondV3Category;
      tummyFull?: boolean;
      reason?: SatiationReason | null;
      suggestedCategory?: BondV3Category;
    }
  | { type: 'tummy_full_decline'; treat: TreatType; treatId?: number }
  | { type: 'slow_chew_enjoy'; treat: TreatType }
  | { type: 'reunion_spark_ready'; reunionBank: number; daysAway: number }
  | { type: 'milestone_unlocked'; milestone: BondMilestoneMeta }
  | { type: 'milestone_invitation'; milestone: BondMilestoneMeta }
  | { type: 'high_five_connect'; x: number; y: number; z: number }
  | { type: 'daily_visit_bonus'; visitDays: number; bonusXp: number; reunionBank?: number }
  | { type: 'pet_purr'; zone: PetZone }
  | { type: 'tickle_giggle' }
  | { type: 'treat_consumed'; treat: TreatType; treatId?: number; wasHeld?: boolean }
  | {
      type: 'treat_bite';
      treat: TreatType;
      treatId?: number;
      biteIndex: number;
      totalBites: number;
      isFinalBite: boolean;
      slowChew: boolean;
      wasHeld: boolean;
    }
  | { type: 'treat_gulp'; treat: TreatType; treatId?: number; slowChew: boolean }
  | { type: 'treat_eat_finished'; treat: TreatType; treatId?: number }
  | { type: 'sneeze_inhale' }
  | { type: 'sneeze_blast' }
  | { type: 'ball_pickup' }
  | { type: 'ball_drop'; x: number; z: number }
  | { type: 'firefly_pounce' }
  | { type: 'hop_jump'; direction: 'up' | 'down'; surfaceLabel: string }
  | { type: 'hop_land'; direction: 'up' | 'down' }
  | { type: 'hide_duck_in'; label: string; x: number; y: number; z: number }
  | { type: 'hide_peek_out'; label: string; x: number; y: number; z: number }
  | { type: 'hide_peekaboo_pounce'; x: number; y: number; z: number }
  | { type: 'trick_start'; trick: TrickId }
  | { type: 'tummy_rumble' }
  | { type: 'welcome_back' }
  | { type: 'sleep_zzz' }
  | { type: 'autonomous_nap_start' }
  | { type: 'spar_paw_scrape' }
  | { type: 'spar_boop_hit'; side: HandPerchSide; x: number; y: number; z: number }
  | { type: 'melon_nudge'; dirX: number; dirZ: number; x: number; y: number; z: number }
  | { type: 'melon_strike'; pinsKnocked: number; x: number; y: number; z: number }
  | { type: 'bubble_pop'; bubbleId: number; streak: number; x: number; y: number; z: number }
  | { type: 'thought_fulfilled'; kind: ThoughtBubbleKind }
  | { type: 'buddy_greet_chirp'; partnerId: SpeciesId; x: number; y: number; z: number }
  | { type: 'buddy_spar_boop'; partnerId: SpeciesId; x: number; y: number; z: number }
  | { type: 'buddy_highfive_connect'; partnerId: SpeciesId; x: number; y: number; z: number }
  | { type: 'buddy_pose_ready'; x: number; y: number; z: number }
  | {
      type: 'buddy_ball_pass';
      receiverId: SpeciesId;
      toX: number;
      toZ: number;
      passStyle: 'bat' | 'nudge' | 'arc' | 'aerial';
    }
  | { type: 'buddy_sky_boop_connect'; partnerId: SpeciesId; x: number; y: number; z: number }
  | { type: 'buddy_spar_highfive'; partnerId: SpeciesId; x: number; y: number; z: number }
  | { type: 'buddy_flyby_turbo'; x: number; y: number; z: number }
  | { type: 'buddy_band_riff'; beatIndex: number; isSolo: boolean; x: number; y: number; z: number }
  | { type: 'slow_pet_lullaby'; x: number; y: number; z: number }
  | { type: 'fast_tickle_giggle'; x: number; y: number; z: number }
  | { type: 'snow_brain_freeze'; snowballId: number; x: number; y: number; z: number }
  | { type: 'snow_frost_sneeze'; x: number; y: number; z: number; flingBack: boolean }
  | {
      type: 'snow_kick';
      snowballId: number;
      x: number;
      y: number;
      z: number;
      targetX: number;
      targetY: number;
      targetZ: number;
    }
  | {
      type: 'snow_trike_push';
      snowballId: number;
      dirX: number;
      dirZ: number;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'snow_horn_fling';
      x: number;
      y: number;
      z: number;
      targetX: number;
      targetY: number;
      targetZ: number;
    }
  | { type: 'snow_bomber_grab'; snowballId: number; x: number; y: number; z: number }
  | { type: 'snow_bomber_drop'; x: number; y: number; z: number; vx: number; vz: number }
  | { type: 'snow_air_shred'; snowballId: number; x: number; y: number; z: number }
  | { type: 'snowman_smash_impact'; x: number; y: number; z: number }
  | { type: 'snow_buddy_shake'; x: number; y: number; z: number }
  | { type: 'xylophone_note'; barIndex: number; x: number; y: number; z: number }
  | { type: 'welcome_gift_start'; giftKind: WelcomeGiftKind }
  | { type: 'welcome_gift_deliver'; giftKind: WelcomeGiftKind; x: number; y: number; z: number }
  | { type: 'surprise_emote'; emote: SurpriseEmoteId }
  | { type: 'brachio_table_peek'; label: string; x: number; y: number; z: number }
  | { type: 'brachio_ring_catch'; ringId: number; stackCount: number; x: number; y: number; z: number }
  | { type: 'brachio_ring_shake'; count: number; x: number; y: number; z: number }
  | { type: 'brachio_neck_hug'; x: number; y: number; z: number }
  | { type: 'brachio_stomp_beat'; beat: number; x: number; y: number; z: number }
  | { type: 'brachio_bubble_puff'; x: number; y: number; z: number }
  | { type: 'snow_neck_shake'; x: number; y: number; z: number }
  | { type: 'snow_neck_catch'; snowballId: number; x: number; y: number; z: number }
  | { type: 'egg_wiggle_invite'; eggTaps: number }
  | {
      type: 'target_unreachable';
      targetKind: UnreachableTargetKind;
      x: number;
      z: number;
    }
  | { type: 'tug_bite'; isBuddyTug: boolean; x: number; y: number; z: number }
  | { type: 'tug_skid_dust'; x: number; y: number; z: number }
  | { type: 'tug_tumble_plop'; x: number; y: number; z: number }
  | { type: 'tug_pop_win'; x: number; y: number; z: number }
  | { type: 'tug_floor_pickup'; x: number; y: number; z: number }
  | { type: 'tug_drop'; x: number; y: number; z: number }
  | { type: 'desire_started'; category: BondV3Category; kind: ThoughtBubbleKind }
  | { type: 'hide_rustle_giggle'; x: number; y: number; z: number }
  | { type: 'perch_locator_chirp'; x: number; y: number; z: number }
  | { type: 'quirk_emerged'; quirk: PetPersonalityQuirk }
  | { type: 'menu_anticipation'; tool: string };

export interface BrainSnapshot {
  state: BrainState;
  clip: DinoClipName;
  /** Monotonic counter incremented when a one-shot animation is explicitly triggered so repeats restart cleanly. */
  clipNonce: number;
  mood: PetMood;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Flight climb/dive pitch in radians (0 when grounded or perched). */
  pitch: number;
  /** Flight turn bank/roll in radians (0 when grounded or perched). */
  roll: number;
  scale: number;
  eggTapProgress: number;
  carryingBall: boolean;
  carryingTugRope: boolean;
  tugTension01: number;
  tugLift01: number;
  carryingTreasure: boolean;
  carryingSnowballInTalons: boolean;
  snoutSnowVisible: boolean;
  hornSnowVisible: boolean;
  neckSnowVisible: boolean;
  stackedRingsCount: number;
  currentSurfaceId: string | null;
  /** Height in meters above the supporting surface (used to soften contact shadow while leaping/flying). */
  airborneHeight: number;
  isFlying: boolean;
  isHandPerched: boolean;
  perchedHandSide: HandPerchSide | null;
  roostLabel: string | null;
  isWallClinging: boolean;
  wallNormalX: number;
  wallNormalZ: number;
  groomZone: GroomZone | null;
  hoopCombo: number;
  /** True when tucked or peeking beneath a table/desk hideout. */
  isUnderTable: boolean;
  /** Smooth 0..1 crouch compression blend so the dino fits comfortably under low coffee tables! */
  underTableCrouch: number;
  /** World Y height of any overhead furniture underside directly above the dino (or null in open air). */
  overheadCeilingY: number | null;
  hideoutLabel: string | null;
  /** Zero-text diegetic Thought Bubble icon currently pulsing above the dino's head (or null). */
  thoughtBubble: ThoughtBubbleKind | null;
  /** True when the active Thought Bubble is an Expressive Desire or Guided Milestone Invitation! */
  thoughtBubbleIsGolden: boolean;
  /** Semantic source of the active Thought Bubble so UI & 3D rendering frame Desires, Milestones, Moods, Full-Tummy, Confused, and Playdate distinctly. */
  thoughtBubbleSource: ThoughtBubbleSource | null;
  /** Active Expressive Desire category (or null) for Dock/QuickRing beaconing. */
  activeDesireCategory: BondV3Category | null;
  /** Non-null when BP is ready for the next Heart Stage and awaiting its Guided First Moment. */
  pendingMilestone: BondMilestoneMeta | null;
  /** Dominant mood intensity (0.05..1.0) for procedural posture, breathing & morph modulation. */
  moodIntensity: number;
  /** 0..1 tummy fullness indicator (1 = cozily full after 3 treats). */
  tummyFullness01: number;
  /** 0..1 live progress of an active petting/grooming/bubble/rest bout for rising shimmer cues. */
  boutProgress01: number;
  /** True when standing politely under a held treat waiting for the player to lower it to snout height. */
  waitingForHeldTreat: boolean;
  /** True when holding a paw up waiting for the player to tap a High-Five. */
  awaitingHighFive: boolean;
  /** Active gift kind while walking over in GIFT_BRING (or null). */
  carryingGiftKind: WelcomeGiftKind | null;
  /** Emergent personality quirk (or null before 6 bouts). */
  quirk: PetPersonalityQuirk | null;
  /** True when Welcome-Back Reunion Spark bonus bank is ready for 2x Golden Stamps. */
  hasReunionSpark: boolean;
  /** True during Treat #3 blissful slow-chew. */
  isSlowChewing: boolean;
  /** Active treat type currently being eaten (or null outside EATING). */
  eatingTreatType: TreatType | null;
  /** Active treat slot ID currently being eaten (or null outside EATING). */
  eatingTreatId: number | null;
  /** Current visual bite progress during EATING: 0 = whole, 1 = after bite 1, 2 = after bite 2, 3 = swallowed. */
  eatingBiteStage: number;
  /** True after the happy gulp beat inside EATING (drives blissful crescent-eye settle). */
  eatingGulping: boolean;
  /** True briefly during Treat #4 cute puffed-cheek full-tummy decline. */
  fullTummyDeclineActive: boolean;
  /** True briefly right after a kid taps a tool in the Dock for instant character perk-up. */
  menuAnticipationActive: boolean;
  /** Currently performing trick ID when in TRICK state (e.g. 'trick_serenade' for procedural singing!). */
  activeTrick: TrickId | null;
  /** Currently performing rare spontaneous surprise emote (or null). */
  activeSurprise: SurpriseEmoteId | null;
  /** True strictly during sneeze inhale before the ACHOO blast (so cheeks deflate cleanly on blast!). */
  sneezeInhaling: boolean;
  /** Active Winter SNOW_REACT comedy kind & phase for dedicated cold-shiver / shake overlays. */
  snowReactKind: 'brain_freeze' | 'nose_boop' | 'horn_kebab' | 'neck_snow_ring' | 'buddy_shake' | null;
  snowReactPhase: number;
  /** Active SNOWMAN_SMASH phase for fierce prep/charge vs joyful impact morphs. */
  snowmanSmashPhase: 'prep' | 'charge' | 'celebrate' | null;
  /** Monotonic note strike counter in XYLOPHONE_PLAY for smooth procedural head-pecks (zero clip snap!). */
  xylophoneNoteNonce: number;
  /** Monotonic beat counter in BUDDY_BAND_JAM for smooth damped beat-bounce overlays (zero clip snap!). */
  bandBeatNonce: number;
  /** 0..1 calm rhythm buildup from Slow-Pet Lullaby strokes (soft ~0.4 Hz breathing + golden lullaby glow). */
  slowPetCalm01: number;
  /** 0..1 wave-bye departure fade progress when dismissed from a custom Playdate session. */
  buddyFarewellProgress01: number;
  lookAtPlayer: boolean;
  lookAtWorldPoint: WorldPoint3 | null;
}

export interface UnderFurnitureCrouchFit {
  /** Horizontal (X/Z) scale multiplier relative to baseScale (includes uniform ducking when clearance is tight). */
  scaleXZ: number;
  /** Vertical (Y) scale multiplier relative to baseScale — keeps peak dino+hat height strictly below ceiling! */
  scaleY: number;
  /** Extra forward ducking pitch (radians, >= 0) to apply gently on neck/head under low furniture. */
  headDuckPitchRad: number;
  /** Maximum upward lookAt pitch (radians) so looking up at a standing player never tilts head/hat into a tabletop. */
  maxLookUpPitchRad: number;
  /** True when compressed beneath an overhead surface (suppresses vertical cheer hops & level-up bounce). */
  suppressVerticalBounce: boolean;
}

/**
 * Pure-TS vertical clearance solver ensuring NO part of the dino (skull, frill, animation hip-lift,
 * or tall equipped hat like Wizard Hat / Santa Hat) can ever pop up through an overhead tabletop!
 */
export function computeUnderFurnitureCrouch(
  speciesId: SpeciesId,
  clip: DinoClipName,
  baseScale: number,
  crouchBlend: number,
  overheadCeilingY: number | null,
  footY: number,
  equippedHatId: WearableId | null,
  isHidingOrPeeking: boolean,
): UnderFurnitureCrouchFit {
  const blend = Number.isFinite(crouchBlend) ? Math.max(0, Math.min(1, crouchBlend)) : 0;
  if (blend <= 0.001) {
    return {
      scaleXZ: 1,
      scaleY: 1,
      headDuckPitchRad: 0,
      maxLookUpPitchRad: 0.48,
      suppressVerticalBounce: false,
    };
  }

  const safeScale = Number.isFinite(baseScale) && baseScale > 0.1 ? baseScale : 1;
  const crouchGeom = getSpeciesConfig(speciesId).crouchGeometry;
  const hatExtra = getWearableCrouchHatExtraM(equippedHatId);
  const bodyAndHatLocal = Math.max(
    crouchGeom.bareHeightLocal,
    crouchGeom.hatBaseY + hatExtra * crouchGeom.hatSocketScale,
  );

  let animHeadroom = 0.022;
  if (clip === 'shy_peek') animHeadroom = 0.056;
  else if (
    clip === 'pounce' ||
    clip === 'happy_hop' ||
    clip === 'trick_rawr' ||
    clip === 'happy_dance' ||
    clip === 'jump_up' ||
    clip === 'jump_down'
  ) {
    animHeadroom = 0.065;
  } else if (clip === 'stalk_crouch') {
    animHeadroom = crouchGeom.stalkHeadroom;
  } else if (clip === 'run') {
    animHeadroom = 0.04;
  }

  const naturalPeakM = (bodyAndHatLocal + animHeadroom) * safeScale;
  let targetTotalY = 0.83;
  if (overheadCeilingY !== null && Number.isFinite(overheadCeilingY)) {
    // Keep at least 2.5 cm clean air gap beneath the furniture underside!
    const clearanceM = Math.max(0.16, overheadCeilingY - footY - 0.025);
    const fitRatio = clearanceM / Math.max(0.15, naturalPeakM);
    targetTotalY = isHidingOrPeeking ? Math.min(0.86, fitRatio) : Math.min(1.0, fitRatio);
  }
  targetTotalY = Math.max(0.35, Math.min(1.0, targetTotalY));

  // Absorb up to 22% into a cute cozy crouch squat, then use proportional uniform scaling so
  // even a Bond Lv 8 dino wearing a tall Wizard Hat stays adorable & proportional under low tables!
  const squatY = Math.max(0.78, targetTotalY);
  const squatXZ = 1 + (1 - squatY) * 0.22;
  const uniform = targetTotalY / squatY;

  const scaleY = 1 + (targetTotalY - 1) * blend;
  const scaleXZ = 1 + (squatXZ * uniform - 1) * blend;
  const compressAmt = Math.max(0, 1 - scaleY);

  return {
    scaleXZ,
    scaleY,
    headDuckPitchRad: compressAmt > 0.02 ? Math.min(0.22, compressAmt * 0.65) : 0,
    maxLookUpPitchRad: compressAmt > 0.02 ? 0.48 - 0.36 * blend : 0.48,
    suppressVerticalBounce: blend > 0.08 && targetTotalY < 0.98,
  };
}

export function normalizeAngle(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function isValidHandOffer(offer: HandPerchStimulus | null): offer is HandPerchStimulus {
  return Boolean(
    offer &&
    Number.isFinite(offer.x) &&
    Number.isFinite(offer.y) &&
    Number.isFinite(offer.z) &&
    Number.isFinite(offer.facingYaw) &&
    Number.isFinite(offer.handSpeed) &&
    Number.isFinite(offer.handVelY),
  );
}

export function isValidArea(area: RoomPlayArea): boolean {
  return (
    Number.isFinite(area.centerX) &&
    Number.isFinite(area.centerZ) &&
    Number.isFinite(area.halfWidth) &&
    Number.isFinite(area.halfDepth) &&
    Number.isFinite(area.floorY) &&
    area.halfWidth > 0.2 &&
    area.halfDepth > 0.2
  );
}

// ============================================================================
// Grouped Pre-Allocated Transient State Bags (Allocated ONCE, Reset In-Place!)
// ============================================================================

export interface HideState {
  activeHideoutId: string | null;
  approachPhase: 'to_entry' | 'duck_under';
  entryOut: Vec2;
  peekPos: Vec2;
  spotPos: Vec2;
  duration: number;
  peekDuration: number;
  cooldown: number;
  pounceStart: Vec2;
  pounceEnd: Vec2;
  pounceProgress: number;
  pounceClearedEdge: boolean;
  crouchBlend: number;
  lastOverheadCeilingY: number | null;
  peekClip: DinoClipName;
  peekSwapped: boolean;
  rustleTimer: number;
}

export function createHideState(): HideState {
  const s: HideState = {
    activeHideoutId: null,
    approachPhase: 'to_entry',
    entryOut: { x: 0, z: 0 },
    peekPos: { x: 0, z: 0 },
    spotPos: { x: 0, z: 0 },
    duration: 3.0,
    peekDuration: 5.5,
    cooldown: 0,
    pounceStart: { x: 0, z: 0 },
    pounceEnd: { x: 0, z: 0 },
    pounceProgress: 0,
    pounceClearedEdge: false,
    crouchBlend: 0,
    lastOverheadCeilingY: null,
    peekClip: 'shy_peek',
    peekSwapped: false,
    rustleTimer: 2.1,
  };
  return s;
}

export function resetHideState(s: HideState): void {
  s.activeHideoutId = null;
  s.approachPhase = 'to_entry';
  s.entryOut.x = 0;
  s.entryOut.z = 0;
  s.peekPos.x = 0;
  s.peekPos.z = 0;
  s.spotPos.x = 0;
  s.spotPos.z = 0;
  s.duration = 3.0;
  s.peekDuration = 5.5;
  s.cooldown = 0;
  s.pounceStart.x = 0;
  s.pounceStart.z = 0;
  s.pounceEnd.x = 0;
  s.pounceEnd.z = 0;
  s.pounceProgress = 0;
  s.pounceClearedEdge = false;
  s.crouchBlend = 0;
  s.lastOverheadCeilingY = null;
  s.peekClip = 'shy_peek';
  s.peekSwapped = false;
  s.rustleTimer = 2.1;
}

export interface FlightState {
  perchedOnHand: boolean;
  perchedHandSide: HandPerchSide | null;
  activeHandPerch: HandPerchStimulus | null;
  handOffers: { left: HandPerchStimulus | null; right: HandPerchStimulus | null };
  readonly handOfferLeftScratch: HandPerchStimulus;
  readonly handOfferRightScratch: HandPerchStimulus;
  targetPerchSide: HandPerchSide;
  wasHandShuttle: boolean;
  shuttleCooldown: number;
  otherHandOfferedOnLand: boolean;
  boomerangPending: boolean;
  activeThermal: ThermalStimulus | null;
  thermalAngle: number;
  thermalBarrelRolled: boolean;
  thermalRollTimer: number;
  clapRecallTarget: WorldPoint3;
  handPerchCooldown: number;
  flyTarget: WorldPoint3;
  flyWaypointsLeft: number;
  flyGlideMode: boolean;
  flyGlideTimer: number;
  flapSoundTimer: number;
  takeoffNextState: TakeoffNextState;
  takeoffStartY: number;
  landStart: WorldPoint3;
  landEnd: WorldPoint3;
  landDestinationSurfaceId: string | null;
  landToHand: boolean;
  flyDestinationSurfaceId: string | null;
  seekingAirTreat: boolean;
  currentRoostId: string | null;
  targetRoost: HighRoostSpot | null;
  roostCycleIdx: number;
  activeWallCling: WallClingSpot | null;
  wallClingCycleIdx: number;
  wallClingDuration: number;
  activeHoops: HoopStimulus[];
  targetHoopId: number;
  hoopPhase: 'align' | 'thread';
  hoopSideSign: number;
  hoopCombo: number;
  hoopComboTimer: number;
  activeTreasure: TreasureStimulus | null;
  carryingTreasure: boolean;
  treasureDeliverCooldown: number;
  perchChirpTimer: number;
}

export function createFlightState(): FlightState {
  return {
    perchedOnHand: false,
    perchedHandSide: null,
    activeHandPerch: null,
    handOffers: { left: null, right: null },
    handOfferLeftScratch: {
      side: 'left',
      offered: false,
      x: 0,
      y: 0,
      z: 0,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    },
    handOfferRightScratch: {
      side: 'right',
      offered: false,
      x: 0,
      y: 0,
      z: 0,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    },
    targetPerchSide: 'right',
    wasHandShuttle: false,
    shuttleCooldown: 0,
    otherHandOfferedOnLand: false,
    boomerangPending: false,
    activeThermal: null,
    thermalAngle: 0,
    thermalBarrelRolled: false,
    thermalRollTimer: -1,
    clapRecallTarget: { x: 0, y: 1.15, z: 0 },
    handPerchCooldown: 0,
    flyTarget: { x: 0, y: 1.1, z: 0 },
    flyWaypointsLeft: 0,
    flyGlideMode: false,
    flyGlideTimer: 0,
    flapSoundTimer: 0,
    takeoffNextState: 'FLY_PATROL',
    takeoffStartY: 0,
    landStart: { x: 0, y: 0, z: 0 },
    landEnd: { x: 0, y: 0, z: 0 },
    landDestinationSurfaceId: null,
    landToHand: false,
    flyDestinationSurfaceId: null,
    seekingAirTreat: false,
    currentRoostId: null,
    targetRoost: null,
    roostCycleIdx: 0,
    activeWallCling: null,
    wallClingCycleIdx: 0,
    wallClingDuration: 6.5,
    activeHoops: [],
    targetHoopId: -1,
    hoopPhase: 'align',
    hoopSideSign: 1,
    hoopCombo: 0,
    hoopComboTimer: 0,
    activeTreasure: null,
    carryingTreasure: false,
    treasureDeliverCooldown: 0,
    perchChirpTimer: 3.6,
  };
}

export function resetFlightState(s: FlightState): void {
  s.perchedOnHand = false;
  s.perchedHandSide = null;
  s.activeHandPerch = null;
  s.handOffers.left = null;
  s.handOffers.right = null;
  s.handOfferLeftScratch.side = 'left';
  s.handOfferLeftScratch.offered = false;
  s.handOfferLeftScratch.x = 0;
  s.handOfferLeftScratch.y = 0;
  s.handOfferLeftScratch.z = 0;
  s.handOfferLeftScratch.facingYaw = 0;
  s.handOfferLeftScratch.handSpeed = 0;
  s.handOfferLeftScratch.handVelY = 0;
  s.handOfferRightScratch.side = 'right';
  s.handOfferRightScratch.offered = false;
  s.handOfferRightScratch.x = 0;
  s.handOfferRightScratch.y = 0;
  s.handOfferRightScratch.z = 0;
  s.handOfferRightScratch.facingYaw = 0;
  s.handOfferRightScratch.handSpeed = 0;
  s.handOfferRightScratch.handVelY = 0;
  s.targetPerchSide = 'right';
  s.wasHandShuttle = false;
  s.shuttleCooldown = 0;
  s.otherHandOfferedOnLand = false;
  s.boomerangPending = false;
  s.activeThermal = null;
  s.thermalAngle = 0;
  s.thermalBarrelRolled = false;
  s.thermalRollTimer = -1;
  s.clapRecallTarget.x = 0;
  s.clapRecallTarget.y = 1.15;
  s.clapRecallTarget.z = 0;
  s.handPerchCooldown = 0;
  s.flyTarget.x = 0;
  s.flyTarget.y = 1.1;
  s.flyTarget.z = 0;
  s.flyWaypointsLeft = 0;
  s.flyGlideMode = false;
  s.flyGlideTimer = 0;
  s.flapSoundTimer = 0;
  s.takeoffNextState = 'FLY_PATROL';
  s.takeoffStartY = 0;
  s.landStart.x = 0;
  s.landStart.y = 0;
  s.landStart.z = 0;
  s.landEnd.x = 0;
  s.landEnd.y = 0;
  s.landEnd.z = 0;
  s.landDestinationSurfaceId = null;
  s.landToHand = false;
  s.flyDestinationSurfaceId = null;
  s.seekingAirTreat = false;
  s.currentRoostId = null;
  s.targetRoost = null;
  s.roostCycleIdx = 0;
  s.activeWallCling = null;
  s.wallClingCycleIdx = 0;
  s.wallClingDuration = 6.5;
  s.activeHoops = [];
  s.targetHoopId = -1;
  s.hoopPhase = 'align';
  s.hoopSideSign = 1;
  s.hoopCombo = 0;
  s.hoopComboTimer = 0;
  s.activeTreasure = null;
  s.carryingTreasure = false;
  s.treasureDeliverCooldown = 0;
  s.perchChirpTimer = 3.6;
}

export interface SpeciesGimmickState {
  activeGroomZone: GroomZone | null;
  sparTarget: WorldPoint3;
  sparSide: HandPerchSide;
  sparOneShot: boolean;
  sparOfferHeld: boolean;
  sparCooldown: number;
  sparPawEventSent: boolean;
  sparBoopSent: boolean;
  activeMelon: MelonStimulus | null;
  melonNudgeCooldown: number;
  melonNudgeSent: boolean;
  melonPushDirX: number;
  melonPushDirZ: number;
  tablePeekStandPos: Vec2;
  tablePeekLookTarget: WorldPoint3;
  tablePeekLabel: string;
  activeFlowerRing: FlowerRingStimulus | null;
  stackedRingsCount: number;
  ringCatchCooldown: number;
  ringCatchSent: boolean;
  ringShakeSent: boolean;
  ringCatchId: number;
  neckHugDuration: number;
  neckHugHeartSent: boolean;
  stompBeatCount: number;
  stompBeatTimer: number;
}

export function createSpeciesGimmickState(): SpeciesGimmickState {
  return {
    activeGroomZone: null,
    sparTarget: { x: 0, y: 0.3, z: 0 },
    sparSide: 'right',
    sparOneShot: false,
    sparOfferHeld: false,
    sparCooldown: 0,
    sparPawEventSent: false,
    sparBoopSent: false,
    activeMelon: null,
    melonNudgeCooldown: 0,
    melonNudgeSent: false,
    melonPushDirX: 0,
    melonPushDirZ: 1,
    tablePeekStandPos: { x: 0, z: 0 },
    tablePeekLookTarget: { x: 0, y: 0.5, z: 0 },
    tablePeekLabel: 'table',
    activeFlowerRing: null,
    stackedRingsCount: 0,
    ringCatchCooldown: 0,
    ringCatchSent: false,
    ringShakeSent: false,
    ringCatchId: 0,
    neckHugDuration: 2.4,
    neckHugHeartSent: false,
    stompBeatCount: 0,
    stompBeatTimer: 0,
  };
}

export function resetSpeciesGimmickState(s: SpeciesGimmickState): void {
  s.activeGroomZone = null;
  s.sparTarget.x = 0;
  s.sparTarget.y = 0.3;
  s.sparTarget.z = 0;
  s.sparSide = 'right';
  s.sparOneShot = false;
  s.sparOfferHeld = false;
  s.sparCooldown = 0;
  s.sparPawEventSent = false;
  s.sparBoopSent = false;
  s.activeMelon = null;
  s.melonNudgeCooldown = 0;
  s.melonNudgeSent = false;
  s.melonPushDirX = 0;
  s.melonPushDirZ = 1;
  s.tablePeekStandPos.x = 0;
  s.tablePeekStandPos.z = 0;
  s.tablePeekLookTarget.x = 0;
  s.tablePeekLookTarget.y = 0.5;
  s.tablePeekLookTarget.z = 0;
  s.tablePeekLabel = 'table';
  s.activeFlowerRing = null;
  s.stackedRingsCount = 0;
  s.ringCatchCooldown = 0;
  s.ringCatchSent = false;
  s.ringShakeSent = false;
  s.ringCatchId = 0;
  s.neckHugDuration = 2.4;
  s.neckHugHeartSent = false;
  s.stompBeatCount = 0;
  s.stompBeatTimer = 0;
}

export interface TugState {
  carryingTugRope: boolean;
  activeTugRope: TugRopeStimulus | null;
  cooldown: number;
  stalkPhase: boolean;
  stalkTimer: number;
  skidDustTimer: number;
  tumblePlopSent: boolean;
  isBuddyPull: boolean;
  buddyTargetX: number;
  buddyTargetZ: number;
  buddyDuration: number;
}

export function createTugState(): TugState {
  return {
    carryingTugRope: false,
    activeTugRope: null,
    cooldown: 0,
    stalkPhase: false,
    stalkTimer: 0,
    skidDustTimer: 0,
    tumblePlopSent: false,
    isBuddyPull: false,
    buddyTargetX: 0,
    buddyTargetZ: 0,
    buddyDuration: 4.2,
  };
}

export function resetTugState(s: TugState): void {
  s.carryingTugRope = false;
  s.activeTugRope = null;
  s.cooldown = 0;
  s.stalkPhase = false;
  s.stalkTimer = 0;
  s.skidDustTimer = 0;
  s.tumblePlopSent = false;
  s.isBuddyPull = false;
  s.buddyTargetX = 0;
  s.buddyTargetZ = 0;
  s.buddyDuration = 4.2;
}

export interface WinterState {
  carryingSnowballInTalons: boolean;
  activeSnowball: SnowballStimulus | null;
  activeSnowman: SnowmanStimulus | null;
  bomberTarget: Vec2 | null;
  cooldown: number;
  reactKind: 'brain_freeze' | 'nose_boop' | 'horn_kebab' | 'neck_snow_ring' | 'buddy_shake';
  reactPhase: number;
  reactActionSent: boolean;
  rexSnowToggle: boolean;
  snoutSnowVisible: boolean;
  hornSnowVisible: boolean;
  neckSnowVisible: boolean;
  bomberDropTimer: number;
  bomberDropped: boolean;
  snowmanSmashPhase: 'prep' | 'charge' | 'celebrate';
  snowmanSmashFlying: boolean;
  snowmanSmashTarget: WorldPoint3;
  snowmanSmashHitSent: boolean;
}

export function createWinterState(): WinterState {
  return {
    carryingSnowballInTalons: false,
    activeSnowball: null,
    activeSnowman: null,
    bomberTarget: null,
    cooldown: 0,
    reactKind: 'brain_freeze',
    reactPhase: 0,
    reactActionSent: false,
    rexSnowToggle: false,
    snoutSnowVisible: false,
    hornSnowVisible: false,
    neckSnowVisible: false,
    bomberDropTimer: 0,
    bomberDropped: false,
    snowmanSmashPhase: 'prep',
    snowmanSmashFlying: false,
    snowmanSmashTarget: { x: 0, y: 0, z: 0 },
    snowmanSmashHitSent: false,
  };
}

export function resetWinterState(s: WinterState): void {
  s.carryingSnowballInTalons = false;
  s.activeSnowball = null;
  s.activeSnowman = null;
  s.bomberTarget = null;
  s.cooldown = 0;
  s.reactKind = 'brain_freeze';
  s.reactPhase = 0;
  s.reactActionSent = false;
  s.rexSnowToggle = false;
  s.snoutSnowVisible = false;
  s.hornSnowVisible = false;
  s.neckSnowVisible = false;
  s.bomberDropTimer = 0;
  s.bomberDropped = false;
  s.snowmanSmashPhase = 'prep';
  s.snowmanSmashFlying = false;
  s.snowmanSmashTarget.x = 0;
  s.snowmanSmashTarget.y = 0;
  s.snowmanSmashTarget.z = 0;
  s.snowmanSmashHitSent = false;
}

export interface DelayedPlaydateReaction {
  kind: 'yawn' | 'yawn_nap' | 'pepper_startle' | 'copycat_trick' | 'buddy_highfive';
  timer: number;
  trick?: TrickId;
  partnerId?: SpeciesId;
  targetX?: number;
  targetZ?: number;
}

export interface PlaydateState {
  partnerId: SpeciesId | null;
  targetX: number;
  targetZ: number;
  duration: number;
  clip: DinoClipName;
  chirpSent: boolean;
  lookTarget: WorldPoint3 | null;
  sparPhase: 0 | 1 | 2;
  sparBoopSent: boolean;
  sparMidX: number;
  sparMidZ: number;
  flybyOver: WorldPoint3;
  flybyExit: WorldPoint3;
  flybyPassedOver: boolean;
  flybyTurboActive: boolean;
  cheerClip: DinoClipName;
  paradeFlying: boolean;
  paradeFlyTarget: WorldPoint3;
  gatherPoseSlot: WorldPoint3;
  gatherFaceX: number;
  gatherFaceZ: number;
  gatherArrived: boolean;
  gatherHoldTimer: number;
  gatherHoldDuration: number;
  gatherFlying: boolean;
  gatherWaveEmote: 'photo_pose' | 'happy_dance' | 'curious_tilt' | null;
  gatherWaveDelay: number;
  gatherWaveActive: boolean;
  gatherWaveElapsed: number;
  delayedReaction: DelayedPlaydateReaction | null;
  highFiveBuddyPartnerId: SpeciesId | null;
  highFiveBuddyTargetX: number;
  highFiveBuddyTargetZ: number;
  highFiveBuddySent: boolean;
  chorusPendingTrick: TrickId | null;
  chorusDelayTimer: number;
  napOffsetX: number;
  napOffsetZ: number;
  passReceiverId: SpeciesId | null;
  passTargetX: number;
  passTargetZ: number;
  passSent: boolean;
  cuddleArrived: boolean;
  cuddleLookX: number;
  cuddleLookZ: number;
  bandSlot: WorldPoint3;
  bandFaceX: number;
  bandFaceZ: number;
  bandFlying: boolean;
  bandArrived: boolean;
  bandHoldTimer: number;
  bandDuration: number;
  bandRiffClip: DinoClipName | null;
  bandRiffTimer: number;
  bandBeatNonce: number;
  skyBoopTarget: WorldPoint3;
  skyBoopFlying: boolean;
  skyBoopConnected: boolean;
  farewellDuration: number;
  slowPetSec: number;
  slowPetCooldown: number;
  slowPetHumTimer: number;
  fastTickleSec: number;
  fastTickleCooldown: number;
}

export function createPlaydateState(): PlaydateState {
  return {
    partnerId: null,
    targetX: 0,
    targetZ: 0,
    duration: 1.88,
    clip: 'buddy_boop',
    chirpSent: false,
    lookTarget: null,
    sparPhase: 0,
    sparBoopSent: false,
    sparMidX: 0,
    sparMidZ: 0,
    flybyOver: { x: 0, y: 0.72, z: 0 },
    flybyExit: { x: 0, y: 0.95, z: 0 },
    flybyPassedOver: false,
    flybyTurboActive: false,
    cheerClip: 'buddy_cheer',
    paradeFlying: false,
    paradeFlyTarget: { x: 0, y: 1.05, z: 0 },
    gatherPoseSlot: { x: 0, y: 0, z: 0 },
    gatherFaceX: 0,
    gatherFaceZ: 1,
    gatherArrived: false,
    gatherHoldTimer: 0,
    gatherHoldDuration: 6.5,
    gatherFlying: false,
    gatherWaveEmote: null,
    gatherWaveDelay: 0,
    gatherWaveActive: false,
    gatherWaveElapsed: 0,
    delayedReaction: null,
    highFiveBuddyPartnerId: null,
    highFiveBuddyTargetX: 0,
    highFiveBuddyTargetZ: 0,
    highFiveBuddySent: false,
    chorusPendingTrick: null,
    chorusDelayTimer: 0,
    napOffsetX: 0,
    napOffsetZ: 0,
    passReceiverId: null,
    passTargetX: 0,
    passTargetZ: 0,
    passSent: false,
    cuddleArrived: false,
    cuddleLookX: 0,
    cuddleLookZ: 0,
    bandSlot: { x: 0, y: 0, z: 0 },
    bandFaceX: 0,
    bandFaceZ: 0,
    bandFlying: false,
    bandArrived: false,
    bandHoldTimer: 0,
    bandDuration: 11.0,
    bandRiffClip: null,
    bandRiffTimer: 0,
    bandBeatNonce: 0,
    skyBoopTarget: { x: 0, y: 0, z: 0 },
    skyBoopFlying: false,
    skyBoopConnected: false,
    farewellDuration: 0.85,
    slowPetSec: 0,
    slowPetCooldown: 0,
    slowPetHumTimer: 0,
    fastTickleSec: 0,
    fastTickleCooldown: 0,
  };
}

export function resetPlaydateState(s: PlaydateState): void {
  s.partnerId = null;
  s.targetX = 0;
  s.targetZ = 0;
  s.duration = 1.88;
  s.clip = 'buddy_boop';
  s.chirpSent = false;
  s.lookTarget = null;
  s.sparPhase = 0;
  s.sparBoopSent = false;
  s.sparMidX = 0;
  s.sparMidZ = 0;
  s.flybyOver.x = 0;
  s.flybyOver.y = 0.72;
  s.flybyOver.z = 0;
  s.flybyExit.x = 0;
  s.flybyExit.y = 0.95;
  s.flybyExit.z = 0;
  s.flybyPassedOver = false;
  s.flybyTurboActive = false;
  s.cheerClip = 'buddy_cheer';
  s.paradeFlying = false;
  s.paradeFlyTarget.x = 0;
  s.paradeFlyTarget.y = 1.05;
  s.paradeFlyTarget.z = 0;
  s.gatherPoseSlot.x = 0;
  s.gatherPoseSlot.y = 0;
  s.gatherPoseSlot.z = 0;
  s.gatherFaceX = 0;
  s.gatherFaceZ = 1;
  s.gatherArrived = false;
  s.gatherHoldTimer = 0;
  s.gatherHoldDuration = 6.5;
  s.gatherFlying = false;
  s.gatherWaveEmote = null;
  s.gatherWaveDelay = 0;
  s.gatherWaveActive = false;
  s.gatherWaveElapsed = 0;
  s.delayedReaction = null;
  s.highFiveBuddyPartnerId = null;
  s.highFiveBuddyTargetX = 0;
  s.highFiveBuddyTargetZ = 0;
  s.highFiveBuddySent = false;
  s.chorusPendingTrick = null;
  s.chorusDelayTimer = 0;
  s.napOffsetX = 0;
  s.napOffsetZ = 0;
  s.passReceiverId = null;
  s.passTargetX = 0;
  s.passTargetZ = 0;
  s.passSent = false;
  s.cuddleArrived = false;
  s.cuddleLookX = 0;
  s.cuddleLookZ = 0;
  s.bandSlot.x = 0;
  s.bandSlot.y = 0;
  s.bandSlot.z = 0;
  s.bandFaceX = 0;
  s.bandFaceZ = 0;
  s.bandFlying = false;
  s.bandArrived = false;
  s.bandHoldTimer = 0;
  s.bandDuration = 11.0;
  s.bandRiffClip = null;
  s.bandRiffTimer = 0;
  s.bandBeatNonce = 0;
  s.skyBoopTarget.x = 0;
  s.skyBoopTarget.y = 0;
  s.skyBoopTarget.z = 0;
  s.skyBoopFlying = false;
  s.skyBoopConnected = false;
  s.farewellDuration = 0.85;
  s.slowPetSec = 0;
  s.slowPetCooldown = 0;
  s.slowPetHumTimer = 0;
  s.fastTickleSec = 0;
  s.fastTickleCooldown = 0;
}

export interface CoreInteractionState {
  eggTaps: number;
  eggInviteTimer: number;
  petHoldTimer: number;
  petFeedbackCooldown: number;
  activeTreat: TreatStimulus | null;
  treatWasHeld: boolean;
  treatHoldGrace: number;
  waitingForHeldTreat: boolean;
  eatingTreatType: TreatType;
  eatingTreatId: number | null;
  eatingTreatWasHeld: boolean;
  eatingBitesDone: number;
  eatingGulpSent: boolean;
  slowChewActive: boolean;
  fullTummyDeclineTimer: number;
  menuAnticipationTimer: number;
  heldToyLookTarget: WorldPoint3 | null;
  heldTreatBegTimer: number;
  sneezeInhaled: boolean;
  sneezeBlasted: boolean;
  activeBall: BallStimulus | null;
  carryingBall: boolean;
  ballDropCooldown: number;
  activeFirefly: FireflyStimulus | null;
  pounceStartX: number;
  pounceStartZ: number;
  pounceTargetX: number;
  pounceTargetZ: number;
  pounceCooldown: number;
  zzzTimer: number;
  wantNap: boolean;
  activeBubble: BubbleTarget | null;
  bubblePopId: number;
  bubblePopPos: WorldPoint3;
  bubblePopDone: boolean;
  bubblePopStartY: number;
  bubbleChaseFlying: boolean;
  bubblePuffSent: boolean;
  bubblePopSpawnedBy: SpeciesId | null;
  bubbleStreakCount: number;
  bubbleStreakTimer: number;
  activeTrick: TrickId;
  activeTrickDuration: number;
  trickClipOverride: DinoClipName | null;
  trickCycleIdx: number;
  highFiveConnectedThisTrick: boolean;
  queuedComboTrick: TrickId | null;
  activeSurprise: SurpriseEmoteId | null;
  activeSurpriseDuration: number;
  lastSurpriseEmote: SurpriseEmoteId | null;
  surpriseCooldown: number;
  pendingWelcomeGift: boolean;
  welcomeGiftKind: WelcomeGiftKind;
  giftBringFlying: boolean;
  activeXylophone: XylophoneStimulus | null;
  xylophoneCooldown: number;
  xyloNotesLeft: number;
  xyloNoteTimer: number;
  xyloMelodyStep: number;
  xylophoneNoteNonce: number;
  xyloApproachFlying: boolean;
}

export function createCoreInteractionState(rng: () => number): CoreInteractionState {
  const s: CoreInteractionState = {
    eggTaps: 0,
    eggInviteTimer: 3.8,
    petHoldTimer: 0,
    petFeedbackCooldown: 0,
    activeTreat: null,
    treatWasHeld: false,
    treatHoldGrace: 0,
    waitingForHeldTreat: false,
    eatingTreatType: 'berry',
    eatingTreatId: null,
    eatingTreatWasHeld: false,
    eatingBitesDone: 0,
    eatingGulpSent: false,
    slowChewActive: false,
    fullTummyDeclineTimer: 0,
    menuAnticipationTimer: 0,
    heldToyLookTarget: null,
    heldTreatBegTimer: 0,
    sneezeInhaled: false,
    sneezeBlasted: false,
    activeBall: null,
    carryingBall: false,
    ballDropCooldown: 0,
    activeFirefly: null,
    pounceStartX: 0,
    pounceStartZ: 0,
    pounceTargetX: 0,
    pounceTargetZ: 0,
    pounceCooldown: 0,
    zzzTimer: 0,
    wantNap: false,
    activeBubble: null,
    bubblePopId: -1,
    bubblePopPos: { x: 0, y: 0.3, z: 0 },
    bubblePopDone: false,
    bubblePopStartY: 0,
    bubbleChaseFlying: false,
    bubblePuffSent: false,
    bubblePopSpawnedBy: null,
    bubbleStreakCount: 0,
    bubbleStreakTimer: 0,
    activeTrick: 'trick_rawr',
    activeTrickDuration: 1.3,
    trickClipOverride: null,
    trickCycleIdx: 0,
    highFiveConnectedThisTrick: false,
    queuedComboTrick: null,
    activeSurprise: null,
    activeSurpriseDuration: 1.75,
    lastSurpriseEmote: null,
    surpriseCooldown: SURPRISE_EMOTE_TIMING.initialMinSec + rng() * SURPRISE_EMOTE_TIMING.initialRangeSec,
    pendingWelcomeGift: false,
    welcomeGiftKind: 'star_pebble',
    giftBringFlying: false,
    activeXylophone: null,
    xylophoneCooldown: 0,
    xyloNotesLeft: 0,
    xyloNoteTimer: 0,
    xyloMelodyStep: 0,
    xylophoneNoteNonce: 0,
    xyloApproachFlying: false,
  };
  return s;
}

export function resetCoreInteractionState(s: CoreInteractionState, rng: () => number): void {
  s.eggTaps = 0;
  s.eggInviteTimer = 3.8;
  s.petHoldTimer = 0;
  s.petFeedbackCooldown = 0;
  s.activeTreat = null;
  s.treatWasHeld = false;
  s.treatHoldGrace = 0;
  s.waitingForHeldTreat = false;
  s.eatingTreatType = 'berry';
  s.eatingTreatId = null;
  s.eatingTreatWasHeld = false;
  s.eatingBitesDone = 0;
  s.eatingGulpSent = false;
  s.slowChewActive = false;
  s.fullTummyDeclineTimer = 0;
  s.menuAnticipationTimer = 0;
  s.heldToyLookTarget = null;
  s.heldTreatBegTimer = 0;
  s.sneezeInhaled = false;
  s.sneezeBlasted = false;
  s.activeBall = null;
  s.carryingBall = false;
  s.ballDropCooldown = 0;
  s.activeFirefly = null;
  s.pounceStartX = 0;
  s.pounceStartZ = 0;
  s.pounceTargetX = 0;
  s.pounceTargetZ = 0;
  s.pounceCooldown = 0;
  s.zzzTimer = 0;
  s.wantNap = false;
  s.activeBubble = null;
  s.bubblePopId = -1;
  s.bubblePopPos.x = 0;
  s.bubblePopPos.y = 0.3;
  s.bubblePopPos.z = 0;
  s.bubblePopDone = false;
  s.bubblePopStartY = 0;
  s.bubbleChaseFlying = false;
  s.bubblePuffSent = false;
  s.bubblePopSpawnedBy = null;
  s.bubbleStreakCount = 0;
  s.bubbleStreakTimer = 0;
  s.activeTrick = 'trick_rawr';
  s.activeTrickDuration = 1.3;
  s.trickClipOverride = null;
  s.trickCycleIdx = 0;
  s.highFiveConnectedThisTrick = false;
  s.queuedComboTrick = null;
  s.activeSurprise = null;
  s.activeSurpriseDuration = 1.75;
  s.lastSurpriseEmote = null;
  s.surpriseCooldown = SURPRISE_EMOTE_TIMING.initialMinSec + rng() * SURPRISE_EMOTE_TIMING.initialRangeSec;
  s.pendingWelcomeGift = false;
  s.welcomeGiftKind = 'star_pebble';
  s.giftBringFlying = false;
  s.activeXylophone = null;
  s.xylophoneCooldown = 0;
  s.xyloNotesLeft = 0;
  s.xyloNoteTimer = 0;
  s.xyloMelodyStep = 0;
  s.xylophoneNoteNonce = 0;
  s.xyloApproachFlying = false;
}

export interface PendingHopTarget {
  surfaceId: string | null;
  launchPoint: Vec2;
  landingPoint: Vec2;
}

export interface NavState {
  currentSurfaceId: string | null;
  nestX: number;
  nestZ: number;
  hopIsNestTransition: boolean;
  pendingHopTarget: PendingHopTarget | null;
  hopStart: WorldPoint3;
  hopEnd: WorldPoint3;
  hopDuration: number;
  hopPeakExtra: number;
  hopDestinationSurfaceId: string | null;
  hopLandingAction: (() => void) | null;
  elevatedWandersLeft: number;
  pathQueue: Vec2[];
  isRunning: boolean;
  stepAccum: number;
  repathTimer: number;
  stuckTimer: number;
  stuckReplanCount: number;
  stuckAnchorX: number;
  stuckAnchorZ: number;
  netWindowTimer: number;
  netWindowAnchorX: number;
  netWindowAnchorZ: number;
  blockedPathStreak: number;
  recentStuckSpot: { x: number; z: number; radius: number } | null;
  recentStuckTimer: number;
  readonly lookaheadScratch: Vec2;
  lastTrackedState: BrainState;
  lastPathReachable: boolean;
  treatGiveUpCooldown: number;
  fireflyGiveUpCooldown: number;
  bubbleGiveUpCooldown: number;
  ignoredTreatPos: Vec2 | null;
  ignoredBallPos: Vec2 | null;
  approachGoalPos: Vec2 | null;
  readonly clrScratch: ObstacleClearanceResult;
  readonly airPushScratch: Vec2;
}

export function createNavState(nestX: number, nestZ: number): NavState {
  return {
    currentSurfaceId: null,
    nestX,
    nestZ,
    hopIsNestTransition: false,
    pendingHopTarget: null,
    hopStart: { x: 0, y: 0, z: 0 },
    hopEnd: { x: 0, y: 0, z: 0 },
    hopDuration: 0.72,
    hopPeakExtra: 0.22,
    hopDestinationSurfaceId: null,
    hopLandingAction: null,
    elevatedWandersLeft: 0,
    pathQueue: [],
    isRunning: false,
    stepAccum: 0,
    repathTimer: 0,
    stuckTimer: 0,
    stuckReplanCount: 0,
    stuckAnchorX: nestX,
    stuckAnchorZ: nestZ,
    netWindowTimer: 0,
    netWindowAnchorX: nestX,
    netWindowAnchorZ: nestZ,
    blockedPathStreak: 0,
    recentStuckSpot: null,
    recentStuckTimer: 0,
    lookaheadScratch: { x: 0, z: 0 },
    lastTrackedState: 'EGG_IDLE',
    lastPathReachable: true,
    treatGiveUpCooldown: 0,
    fireflyGiveUpCooldown: 0,
    bubbleGiveUpCooldown: 0,
    ignoredTreatPos: null,
    ignoredBallPos: null,
    approachGoalPos: null,
    clrScratch: { clearance: 0, nx: 0, nz: 0 },
    airPushScratch: { x: 0, z: 0 },
  };
}

export function resetNavState(s: NavState, nestX: number, nestZ: number): void {
  s.currentSurfaceId = null;
  s.nestX = nestX;
  s.nestZ = nestZ;
  s.hopIsNestTransition = false;
  s.pendingHopTarget = null;
  s.hopStart.x = 0;
  s.hopStart.y = 0;
  s.hopStart.z = 0;
  s.hopEnd.x = 0;
  s.hopEnd.y = 0;
  s.hopEnd.z = 0;
  s.hopDuration = 0.72;
  s.hopPeakExtra = 0.22;
  s.hopDestinationSurfaceId = null;
  s.hopLandingAction = null;
  s.elevatedWandersLeft = 0;
  s.pathQueue.length = 0;
  s.isRunning = false;
  s.stepAccum = 0;
  s.repathTimer = 0;
  s.stuckTimer = 0;
  s.stuckReplanCount = 0;
  s.stuckAnchorX = nestX;
  s.stuckAnchorZ = nestZ;
  s.netWindowTimer = 0;
  s.netWindowAnchorX = nestX;
  s.netWindowAnchorZ = nestZ;
  s.blockedPathStreak = 0;
  s.recentStuckSpot = null;
  s.recentStuckTimer = 0;
  s.lookaheadScratch.x = 0;
  s.lookaheadScratch.z = 0;
  s.lastTrackedState = 'EGG_IDLE';
  s.lastPathReachable = true;
  s.treatGiveUpCooldown = 0;
  s.fireflyGiveUpCooldown = 0;
  s.bubbleGiveUpCooldown = 0;
  s.ignoredTreatPos = null;
  s.ignoredBallPos = null;
  s.approachGoalPos = null;
  s.clrScratch.clearance = 0;
  s.clrScratch.nx = 0;
  s.clrScratch.nz = 0;
  s.airPushScratch.x = 0;
  s.airPushScratch.z = 0;
}

export interface BondRuntimeState {
  bondClockSec: number;
  lastCategoryBoutSec: Partial<Record<BondV3Category, number>>;
  petBoutSec: number;
  petBoutTravelM: number;
  petBoutIdleDecay: number;
  triggeredGroomActive: boolean;
  triggeredGroomAwarded: boolean;
  bubbleBurstPopCount: number;
  bubbleBurstResetTimer: number;
  restPresenceSec: number;
  restAwardedThisNap: boolean;
  activeDesireCategory: BondV3Category | null;
  desireCooldownTimer: number;
  desireElapsedSec: number;
  lastMilestonePrompted: BondMilestoneId | null;
  playdateActiveHint: boolean;
  fetchStreakCount: number;
  fetchStreakTimer: number;
  fireflyStreakCount: number;
  fireflyStreakTimer: number;
  tummyRumbleCooldown: number;
  activeThought: ThoughtBubbleKind | null;
  thoughtSource: ThoughtBubbleSource | null;
  thoughtVisibleTimer: number;
  thoughtCooldownTimer: number;
  recentThoughtKind: ThoughtBubbleKind | null;
  recentThoughtSource: ThoughtBubbleSource | null;
  recentThoughtGraceTimer: number;
  playThoughtToggle: boolean;
  readonly moodThoughtCooldowns: Record<PetMood, number>;
  lastKnownQuirk: PetPersonalityQuirk | null;
}

export function createBondRuntimeState(): BondRuntimeState {
  return {
    bondClockSec: 0,
    lastCategoryBoutSec: {},
    petBoutSec: 0,
    petBoutTravelM: 0,
    petBoutIdleDecay: 0,
    triggeredGroomActive: false,
    triggeredGroomAwarded: false,
    bubbleBurstPopCount: 0,
    bubbleBurstResetTimer: 0,
    restPresenceSec: 0,
    restAwardedThisNap: false,
    activeDesireCategory: null,
    desireCooldownTimer: 22.0,
    desireElapsedSec: 0,
    lastMilestonePrompted: null,
    playdateActiveHint: false,
    fetchStreakCount: 0,
    fetchStreakTimer: 0,
    fireflyStreakCount: 0,
    fireflyStreakTimer: 0,
    tummyRumbleCooldown: 12,
    activeThought: null,
    thoughtSource: null,
    thoughtVisibleTimer: 0,
    thoughtCooldownTimer: 4.5,
    recentThoughtKind: null,
    recentThoughtSource: null,
    recentThoughtGraceTimer: 0,
    playThoughtToggle: false,
    moodThoughtCooldowns: {
      curious: 0,
      playful: 0,
      hungry: 0,
      sleepy: 0,
      affectionate: 0,
    },
    lastKnownQuirk: null,
  };
}

export function resetBondRuntimeState(s: BondRuntimeState): void {
  s.bondClockSec = 0;
  for (const key of Object.keys(s.lastCategoryBoutSec)) {
    delete s.lastCategoryBoutSec[key as BondV3Category];
  }
  s.petBoutSec = 0;
  s.petBoutTravelM = 0;
  s.petBoutIdleDecay = 0;
  s.triggeredGroomActive = false;
  s.triggeredGroomAwarded = false;
  s.bubbleBurstPopCount = 0;
  s.bubbleBurstResetTimer = 0;
  s.restPresenceSec = 0;
  s.restAwardedThisNap = false;
  s.activeDesireCategory = null;
  s.desireCooldownTimer = 22.0;
  s.desireElapsedSec = 0;
  s.lastMilestonePrompted = null;
  s.playdateActiveHint = false;
  s.fetchStreakCount = 0;
  s.fetchStreakTimer = 0;
  s.fireflyStreakCount = 0;
  s.fireflyStreakTimer = 0;
  s.tummyRumbleCooldown = 12;
  s.activeThought = null;
  s.thoughtSource = null;
  s.thoughtVisibleTimer = 0;
  s.thoughtCooldownTimer = 4.5;
  s.recentThoughtKind = null;
  s.recentThoughtSource = null;
  s.recentThoughtGraceTimer = 0;
  s.playThoughtToggle = false;
  s.moodThoughtCooldowns.curious = 0;
  s.moodThoughtCooldowns.playful = 0;
  s.moodThoughtCooldowns.hungry = 0;
  s.moodThoughtCooldowns.sleepy = 0;
  s.moodThoughtCooldowns.affectionate = 0;
  s.lastKnownQuirk = null;
}

/**
 * Internal zero-allocation context implemented directly by `PetBrain` (`this` IS `ctx`).
 * Allows all `src/core/brain/*.ts` modules to operate cleanly in an acyclic DAG with
 * zero wrapper allocations per frame.
 */
export interface BrainContext {
  readonly profile: PetProfile;
  readonly moods: MoodScores;
  state: BrainState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  stateTimer: number;
  nextActionDelay: number;
  clipNonce: number;
  pendingEvents: BrainEvent[];
  readonly rng: () => number;

  readonly hide: HideState;
  readonly flight: FlightState;
  readonly gimmick: SpeciesGimmickState;
  readonly tug: TugState;
  readonly winter: WinterState;
  readonly playdate: PlaydateState;
  readonly core: CoreInteractionState;
  readonly nav: NavState;
  readonly bond: BondRuntimeState;

  // Pure state & capability predicates
  isHatchedAndReady(): boolean;
  isFlyingSpecies(): boolean;
  isRex(): boolean;
  isTriceratops(): boolean;
  isBrachiosaurus(): boolean;
  isFlyingState(): boolean;
  isMidJump(): boolean;
  canEnterStimulus(priority: BrainStimulusPriority, opts?: { allowFromHandPerch?: boolean }): boolean;
  isCalmForPlaydate(): boolean;
  isCalmForPairChemistry(): boolean;

  // Narrow cross-domain transition primitives (keeps all 5 handler files acyclic!)
  celebrateHop(awardBond?: boolean): void;
  performTrick(trickId: TrickId, awardXp?: boolean): boolean;
  dropBallHere(): void;
  beginPhasedEating(
    treatType: TreatType,
    treatId: number | undefined,
    wasHeld: boolean,
    isFavHerb: boolean,
  ): void;
  triggerSurpriseEmote(emoteOverride?: SurpriseEmoteId, distToPlayer?: number): boolean;
  triggerPeekabooPounceOut(area?: RoomPlayArea): boolean;
  peekOverTableOrCouch(area: RoomPlayArea, playerPos: Vec2, surfaceId?: string): boolean;
  commandHighRoost(area: RoomPlayArea, preferredRoostId?: string, desiredSpot?: Vec2): boolean;
  commandWallCling(area: RoomPlayArea, preferredSpot?: WallClingSpot): boolean;
  applyPetting(zone: PetZone, dt: number, strokeTravelM?: number): void;
  updateSlowPetLullaby(dt: number, strokeTravelM: number): void;
  notifyTugRexTumbleWin(): void;
}

export type StateStepFn = (
  ctx: BrainContext,
  dt: number,
  area: RoomPlayArea,
  playerPos: Vec2,
  cfg: SpeciesConfig,
) => void;
