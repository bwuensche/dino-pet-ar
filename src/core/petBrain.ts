import { getSpeciesConfig, type SpeciesId } from './species.ts';
import type { BubbleTarget } from './bubbles.ts';
import type { SnowballStimulus, SnowmanStimulus } from './snowballs.ts';
import { GIMMICK_CATALOG, type BrainStimulusPriority, type GimmickId } from './gimmickCoordinator.ts';
import {
  BOND_MILESTONES,
  BOND_V3_CONSTANTS,
  evaluateBondBout,
  getPersonalityQuirk,
  getProxemicOrbitRadius,
  mapLegacyBondCategory,
  pickDesireCategory,
  pickSuggestedVarietyCategory,
  refillCharges,
  syncBondV3CalendarAndOfflineRefill,
  type BondMilestoneId,
  type BondMilestoneMeta,
  type BondPillar,
  type BondV3Category,
  type KeepsakeMeta,
  type PetPersonalityQuirk,
  type SatiationReason,
} from './bondingV3.ts';
import {
  addBondXp,
  completeBondMilestone,
  createInitialMoods,
  getDominantMood,
  getLevelUnlockDetails,
  getMoodScore,
  getPendingMilestone,
  getPetScale,
  getThoughtBubbleForDesire,
  getThoughtBubbleForMilestone,
  getThoughtBubbleForMood,
  isGiftBringerUnlocked,
  isReturningAfterBreak,
  isThoughtFulfilledByCategory,
  recordDailyVisit,
  stepCozyMoods,
  syncUnlocksForLevel,
  TRICK_CATALOG,
  type BondLevel,
  type MoodScores,
  type PetMood,
  type PetProfile,
  type ThoughtBubbleKind,
  type ThoughtBubbleSource,
  type TrickId,
  type WearableId,
} from './petState.ts';
import {
  clampToHighRoost,
  clampToHopSurface,
  clampToPlayArea,
  findFloorPath,
  findFloorPathDetailed,
  findHighRoostAt,
  findHopSurfaceAt,
  findNearestWallCling,
  getAirspaceSteerPush,
  getBodyOverheadClearanceY,
  getHideoutById,
  getHighRoostById,
  getHopSurfaceById,
  getNestFrontEntryPoint,
  getObstacleClearanceAndNormal,
  hasClearFloorLine,
  isAirspaceClear,
  isPointInNestZone,
  isPointOnHopSurface,
  isPointReachable,
  isPointWalkable,
  NEST_CUSHION_Y_OFFSET,
  nearestLaunchPoint,
  pickHideoutEntryFacing,
  pickNearestHideoutEntry,
  sampleHopSurfacePoint,
  sampleWanderPoint,
  stepFloorSafe,
  type HideoutSpot,
  type HighRoostSpot,
  type HopSurface,
  type ObstacleClearanceResult,
  type RoomPlayArea,
  type Vec2,
  type WallClingSpot,
} from './roomGraph.ts';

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

export type SurpriseEmoteId = 'wave_hello' | 'silly_wiggle' | 'playful_bow' | 'tail_chase';

export interface SurpriseEmoteMeta {
  id: SurpriseEmoteId;
  durationSec: number;
  allowWhilePerched: boolean;
}

/**
 * Rare spontaneous kid-delight animations authored across all 3 species.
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

/**
 * Pure-TS phased eating timeline synced directly to the 48-frame 24fps `eat_chomp` / `neck_stretch` clips
 * across all 4 species (f8 = 0.29s, f19 = 0.75s, f31 = 1.25s, f35 = 1.42s, f48 = 1.96s).
 */
export function getTreatEatingSpec(treat: TreatType): TreatEatingSpec {
  if (treat === 'pepper') {
    return {
      totalBites: 1,
      biteTimesSec: [0.29],
      gulpTimeSec: null,
      totalDurationSec: 0.62,
    };
  }
  if (treat === 'fish') {
    return {
      totalBites: 2,
      biteTimesSec: [0.29, 0.75],
      gulpTimeSec: 0.92,
      totalDurationSec: 1.28,
    };
  }
  return {
    totalBites: 3,
    biteTimesSec: [0.29, 0.75, 1.25],
    gulpTimeSec: 1.42,
    totalDurationSec: 1.96,
  };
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
      targetKind:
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
  const bareHeightLocal =
    speciesId === 'rex_baby'
      ? 0.415
      : speciesId === 'trike_baby'
        ? 0.342
        : speciesId === 'brachio_baby'
          ? 0.465
          : 0.296;
  const hatBaseY =
    speciesId === 'rex_baby'
      ? 0.376
      : speciesId === 'trike_baby'
        ? 0.262
        : speciesId === 'brachio_baby'
          ? 0.454
          : 0.242;
  const hatSocketScale =
    speciesId === 'rex_baby'
      ? 1.0
      : speciesId === 'trike_baby'
        ? 0.86
        : speciesId === 'brachio_baby'
          ? 0.88
          : 0.56;
  let hatExtra = 0;
  if (equippedHatId === 'wizard_hat') hatExtra = 0.132;
  else if (equippedHatId === 'santa_hat') hatExtra = 0.106;
  else if (equippedHatId === 'explorer_hat') hatExtra = 0.062;
  else if (equippedHatId === 'golden_crown') hatExtra = 0.054;
  const bodyAndHatLocal = Math.max(bareHeightLocal, hatBaseY + hatExtra * hatSocketScale);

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
    animHeadroom = speciesId === 'trike_baby' ? 0.042 : 0.026;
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

function normalizeAngle(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function isValidHandOffer(offer: HandPerchStimulus | null): offer is HandPerchStimulus {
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

function isValidArea(area: RoomPlayArea): boolean {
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

export class PetBrain {
  public readonly profile: PetProfile;
  public readonly moods: MoodScores;
  public state: BrainState;
  public x = 0;
  public y = 0;
  public z = 0;
  public yaw = 0;
  public pitch = 0;
  public roll = 0;
  public carryingBall = false;
  public carryingTreasure = false;
  public currentSurfaceId: string | null = null;
  public activeHideoutId: string | null = null;
  public perchedOnHand = false;
  public perchedHandSide: HandPerchSide | null = null;

  // Under-Table Hide & Peek-a-Boo Lurk state (ground dinos ducking under tables & desks!)
  private hideApproachPhase: 'to_entry' | 'duck_under' = 'to_entry';
  private hideEntryOut: Vec2 = { x: 0, z: 0 };
  private hidePeekPos: Vec2 = { x: 0, z: 0 };
  private hideSpotPos: Vec2 = { x: 0, z: 0 };
  private hideDuration = 3.0;
  private hidePeekDuration = 5.5;
  private hideCooldown = 0;
  private hidePounceStart: Vec2 = { x: 0, z: 0 };
  private hidePounceEnd: Vec2 = { x: 0, z: 0 };
  private hidePounceProgress = 0;
  private hidePounceClearedEdge = false;
  private hideCrouchBlend = 0;
  private lastOverheadCeilingY: number | null = null;
  private hidePeekClip: DinoClipName = 'shy_peek';
  private hidePeekSwapped = false;

  private nestX: number;
  private nestZ: number;
  private hopIsNestTransition = false;
  private eggTaps = 0;
  private stateTimer = 0;
  private nextActionDelay = 2.5;
  private stepAccum = 0;
  private pathQueue: Vec2[] = [];
  private isRunning = false;
  private pendingEvents: BrainEvent[] = [];
  private rng: () => number;

  // Flight, Falconry Two-Hand Shuttle, Thermal Updrafts & Clap Recall state (flying species such as ptero_mini!)
  private activeHandPerch: HandPerchStimulus | null = null;
  private handOffers: { left: HandPerchStimulus | null; right: HandPerchStimulus | null } = {
    left: null,
    right: null,
  };
  private targetPerchSide: HandPerchSide = 'right';
  private wasHandShuttle = false;
  private shuttleCooldown = 0;
  private otherHandOfferedOnLand = false;
  private boomerangPending = false;
  private activeThermal: ThermalStimulus | null = null;
  private thermalAngle = 0;
  private thermalBarrelRolled = false;
  private thermalRollTimer = -1;
  private clapRecallTarget: WorldPoint3 = { x: 0, y: 1.15, z: 0 };
  private handPerchCooldown = 0;
  private flyTarget: WorldPoint3 = { x: 0, y: 1.1, z: 0 };
  private flyWaypointsLeft = 0;
  private flyGlideMode = false;
  private flyGlideTimer = 0;
  private flapSoundTimer = 0;
  private takeoffNextState:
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
    | 'SNOWMAN_SMASH' = 'FLY_PATROL';
  private takeoffStartY = 0;
  private landStart: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private landEnd: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private landDestinationSurfaceId: string | null = null;
  private landToHand = false;
  private flyDestinationSurfaceId: string | null = null;
  private seekingAirTreat = false;

  // #5 High-Altitude Roosting & Wing-Claw Wall Clinging state
  public currentRoostId: string | null = null;
  private targetRoost: HighRoostSpot | null = null;
  private roostCycleIdx = 0;
  private activeWallCling: WallClingSpot | null = null;
  private wallClingCycleIdx = 0;
  private wallClingDuration = 6.5;

  // #3 Sky Hoops, #6 Shiny Amber Scavenger & #7 Wing-Stretch/Crest Grooming state
  private activeHoops: HoopStimulus[] = [];
  private targetHoopId = -1;
  private hoopPhase: 'align' | 'thread' = 'align';
  private hoopSideSign = 1;
  private hoopCombo = 0;
  private hoopComboTimer = 0;
  private activeTreasure: TreasureStimulus | null = null;
  private treasureDeliverCooldown = 0;
  private activeGroomZone: GroomZone | null = null;

  // Baby Triceratops signature state: Palm Play-Spar Boop & Prehistoric Melon Bowling!
  private sparTarget: WorldPoint3 = { x: 0, y: 0.3, z: 0 };
  private sparSide: HandPerchSide = 'right';
  private sparOneShot = false;
  private sparOfferHeld = false;
  private sparCooldown = 0;
  private sparPawEventSent = false;
  private sparBoopSent = false;
  private activeMelon: MelonStimulus | null = null;
  private melonNudgeCooldown = 0;
  private melonNudgeSent = false;
  private melonPushDirX = 0;
  private melonPushDirZ = 1;

  // Winter Snowball & Mini AR Snowman gimmick state (all 3 species!)
  public carryingSnowballInTalons = false;
  private activeSnowball: SnowballStimulus | null = null;
  private activeSnowman: SnowmanStimulus | null = null;
  private snowBomberTarget: Vec2 | null = null;
  private snowCooldown = 0;
  private snowReactKind: 'brain_freeze' | 'nose_boop' | 'horn_kebab' | 'neck_snow_ring' | 'buddy_shake' =
    'brain_freeze';
  private snowReactPhase = 0;
  private rexSnowToggle = false;
  private snoutSnowVisible = false;
  private hornSnowVisible = false;
  private neckSnowVisible = false;

  // Baby Brachiosaurus exclusive gimmicks: Over-Table Peek, Flower Ring-Toss, Neck Hug & Stomp Dance!
  private tablePeekStandPos: Vec2 = { x: 0, z: 0 };
  private tablePeekLookTarget: WorldPoint3 = { x: 0, y: 0.5, z: 0 };
  private tablePeekLabel = 'table';
  private activeFlowerRing: FlowerRingStimulus | null = null;
  private stackedRingsCount = 0;
  private ringCatchCooldown = 0;

  // Baby T-Rex signature gimmick: Dino Tug-of-War Rope (+ Playdate Dino-vs-Dino tug!)
  public carryingTugRope = false;
  private activeTugRope: TugRopeStimulus | null = null;
  private tugCooldown = 0;
  private tugStalkPhase = false;
  private tugStalkTimer = 0;
  private tugSkidDustTimer = 0;
  private tugTumblePlopSent = false;
  private tugIsBuddyPull = false;
  private tugBuddyTargetX = 0;
  private tugBuddyTargetZ = 0;
  private tugBuddyDuration = 4.2;
  private ringCatchSent = false;
  private ringShakeSent = false;
  private ringCatchId = 0;
  private neckHugDuration = 2.4;
  private neckHugHeartSent = false;
  private stompBeatCount = 0;
  private stompBeatTimer = 0;
  private snowBomberDropTimer = 0;
  private snowBomberDropped = false;
  private snowmanSmashPhase: 'prep' | 'charge' | 'celebrate' = 'prep';
  private snowmanSmashFlying = false;
  private snowmanSmashTarget: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private snowmanSmashHitSent = false;

  // M2 interaction timers & active stimuli
  private petHoldTimer = 0;
  private petFeedbackCooldown = 0;
  private activeTreat: TreatStimulus | null = null;
  private treatWasHeld = false;
  private treatHoldGrace = 0;
  private waitingForHeldTreat = false;
  private eatingTreatType: TreatType = 'berry';
  private eatingTreatId: number | null = null;
  private eatingTreatWasHeld = false;
  private eatingBitesDone = 0;
  private eatingGulpSent = false;
  private sneezeInhaled = false;
  private sneezeBlasted = false;
  private activeBall: BallStimulus | null = null;
  private activeFirefly: FireflyStimulus | null = null;
  private pounceStartX = 0;
  private pounceStartZ = 0;
  private pounceTargetX = 0;
  private pounceTargetZ = 0;
  private pounceCooldown = 0;
  private ballDropCooldown = 0;
  private zzzTimer = 0;
  private wantNap = false;

  // M3 Couch/Table Hopping state
  private pendingHopTarget: { surfaceId: string | null; launchPoint: Vec2; landingPoint: Vec2 } | null = null;
  private hopStart: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private hopEnd: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private hopDuration = 0.72;
  private hopPeakExtra = 0.22;
  private hopDestinationSurfaceId: string | null = null;
  private hopLandingAction: (() => void) | null = null;
  private elevatedWandersLeft = 0;
  private repathTimer = 0;
  private stuckTimer = 0;
  private stuckReplanCount = 0;
  private stuckAnchorX = 0;
  private stuckAnchorZ = 0;
  private netWindowTimer = 0;
  private netWindowAnchorX = 0;
  private netWindowAnchorZ = 0;
  private blockedPathStreak = 0;
  private recentStuckSpot: { x: number; z: number; radius: number } | null = null;
  private recentStuckTimer = 0;
  private readonly lookaheadScratch: Vec2 = { x: 0, z: 0 };
  private lastTrackedState: BrainState = 'EGG_IDLE';
  private lastPathReachable = true;
  private treatGiveUpCooldown = 0;
  private fireflyGiveUpCooldown = 0;
  private bubbleGiveUpCooldown = 0;
  private ignoredTreatPos: Vec2 | null = null;
  private ignoredBallPos: Vec2 | null = null;
  private approachGoalPos: Vec2 | null = null;
  private readonly clrScratch: ObstacleClearanceResult = { clearance: 0, nx: 0, nz: 0 };
  private readonly airPushScratch: Vec2 = { x: 0, z: 0 };

  // M4+ Tricks, Emotes & Cozy Mood cues
  private activeTrick: TrickId = 'trick_rawr';
  private activeTrickDuration = 1.3;
  private trickClipOverride: DinoClipName | null = null;
  private trickCycleIdx = 0;
  private clipNonce = 0;
  private tummyRumbleCooldown = 12;

  // Bond v3 ("Heart Moments & Cozy Rhythm") monotonic clock, bout hygiene, desires & milestones
  private bondClockSec = 0;
  private lastCategoryBoutSec: Partial<Record<BondV3Category, number>> = {};
  private petBoutSec = 0;
  private petBoutTravelM = 0;
  private petBoutIdleDecay = 0;
  private triggeredGroomActive = false;
  private triggeredGroomAwarded = false;
  private bubbleBurstPopCount = 0;
  private bubbleBurstResetTimer = 0;
  private restPresenceSec = 0;
  private restAwardedThisNap = false;
  private activeDesireCategory: BondV3Category | null = null;
  private desireCooldownTimer = 22.0; // First cozy Desire appears quickly (~22s), then every 180-240s!
  private lastMilestonePrompted: BondMilestoneId | null = null;
  private playdateActiveHint = false;
  private fetchStreakCount = 0;
  private fetchStreakTimer = 0;
  private fireflyStreakCount = 0;
  private fireflyStreakTimer = 0;
  private highFiveConnectedThisTrick = false;
  private queuedComboTrick: TrickId | null = null;

  // Floating Soap Bubbles chasing & popping state (all 3 species!)
  private activeBubble: BubbleTarget | null = null;
  private bubblePopId = -1;
  private bubblePopPos: WorldPoint3 = { x: 0, y: 0.3, z: 0 };
  private bubblePopDone = false;
  private bubblePopStartY = 0;
  private bubbleChaseFlying = false;
  private bubbleStreakCount = 0;
  private bubbleStreakTimer = 0;

  // Diegetic zero-text Thought Bubble pulse state
  private activeThought: ThoughtBubbleKind | null = null;
  private thoughtVisibleTimer = 0;
  private thoughtCooldownTimer = 4.5;
  private recentThoughtKind: ThoughtBubbleKind | null = null;
  private recentThoughtSource: ThoughtBubbleSource | null = null;
  private recentThoughtGraceTimer = 0;
  private playThoughtToggle = false;
  // Per-mood ambient thought suppression after the player satisfies that mood (prevents pet_heart/play loops
  // when petting/playing boosts affection/playfulness to 1.0 while keeping warm facial expressions intact!).
  private readonly moodThoughtCooldowns: Record<PetMood, number> = {
    curious: 0,
    playful: 0,
    hungry: 0,
    sleepy: 0,
    affectionate: 0,
  };

  // Multi-Dino Playdate Mode buddy chemistry state
  private buddyPartnerId: SpeciesId | null = null;
  private buddyTargetX = 0;
  private buddyTargetZ = 0;
  private buddyDuration = 1.88;
  private buddyClip: DinoClipName = 'buddy_boop';
  private buddyChirpSent = false;
  private buddyLookTarget: WorldPoint3 | null = null;
  private buddySparPhase: 0 | 1 | 2 = 0;
  private buddySparBoopSent = false;
  private buddySparMidX = 0;
  private buddySparMidZ = 0;
  private buddyFlybyOver: WorldPoint3 = { x: 0, y: 0.72, z: 0 };
  private buddyFlybyExit: WorldPoint3 = { x: 0, y: 0.95, z: 0 };
  private buddyFlybyPassedOver = false;
  private buddyCheerClip: DinoClipName = 'buddy_cheer';
  private buddyParadeFlying = false;
  private buddyParadeFlyTarget: WorldPoint3 = { x: 0, y: 1.05, z: 0 };
  private gatherPoseSlot: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private gatherFaceX = 0;
  private gatherFaceZ = 1;
  private gatherArrived = false;
  private gatherHoldTimer = 0;
  private gatherHoldDuration = 6.5;
  private gatherFlying = false;
  private gatherWaveEmote: 'photo_pose' | 'happy_dance' | 'curious_tilt' | null = null;
  private gatherWaveDelay = 0;
  private gatherWaveActive = false;
  private delayedReaction: {
    kind: 'yawn' | 'yawn_nap' | 'pepper_startle' | 'copycat_trick' | 'buddy_highfive';
    timer: number;
    trick?: TrickId;
    partnerId?: SpeciesId;
    targetX?: number;
    targetZ?: number;
  } | null = null;
  private highFiveBuddyPartnerId: SpeciesId | null = null;
  private highFiveBuddyTargetX = 0;
  private highFiveBuddyTargetZ = 0;
  private highFiveBuddySent = false;
  private chorusPendingTrick: TrickId | null = null;
  private chorusDelayTimer = 0;
  private napOffsetX = 0;
  private napOffsetZ = 0;

  // Lv 7+ Welcome-Home Gift Bringer & Lv 8 Interactive Floor Mini-Xylophone state
  private pendingWelcomeGift = false;
  private welcomeGiftKind: WelcomeGiftKind = 'star_pebble';
  private giftBringFlying = false;
  private activeXylophone: XylophoneStimulus | null = null;
  private xylophoneCooldown = 0;
  private xyloNotesLeft = 0;
  private xyloNoteTimer = 0;
  private xyloMelodyStep = 0;
  private xylophoneNoteNonce = 0;
  private snowReactActionSent = false;
  private gatherWaveElapsed = 0;
  private bubblePuffSent = false;
  private bubblePopSpawnedBy: SpeciesId | null = null;
  private xyloApproachFlying = false;

  // Rare spontaneous kid-delight surprise animations (wave, wiggle dance, playful bow, tail chase!)
  private activeSurprise: SurpriseEmoteId | null = null;
  private activeSurpriseDuration = 1.75;
  private lastSurpriseEmote: SurpriseEmoteId | null = null;
  private surpriseCooldown = 30;

  // Kid-legible diegetic telltales & anticipation timers
  private thoughtSource: ThoughtBubbleSource | null = null;
  private desireElapsedSec = 0;
  private lastKnownQuirk: PetPersonalityQuirk | null = null;
  private eggInviteTimer = 3.8;
  private hideRustleTimer = 2.1;
  private perchChirpTimer = 3.6;
  private slowChewActive = false;
  private fullTummyDeclineTimer = 0;
  private menuAnticipationTimer = 0;
  private heldToyLookTarget: WorldPoint3 | null = null;
  private heldTreatBegTimer = 0;

  // Playdate 2.0 state (Pass-Around Fetch, Group Cuddle + Slow-Pet Lullaby, Band Jam, Sky Boop, Wave-Bye!)
  private buddyPassReceiverId: SpeciesId | null = null;
  private buddyPassTargetX = 0;
  private buddyPassTargetZ = 0;
  private buddyPassSent = false;
  private buddyCuddleArrived = false;
  private buddyCuddleLookX = 0;
  private buddyCuddleLookZ = 0;
  private buddyBandSlot: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private buddyBandFaceX = 0;
  private buddyBandFaceZ = 0;
  private buddyBandFlying = false;
  private buddyBandArrived = false;
  private buddyBandHoldTimer = 0;
  private buddyBandDuration = 11.0;
  private buddyBandRiffClip: DinoClipName | null = null;
  private buddyBandRiffTimer = 0;
  private bandBeatNonce = 0;
  private buddySkyBoopTarget: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private buddySkyBoopFlying = false;
  private buddySkyBoopConnected = false;
  private buddyFlybyTurboActive = false;
  private buddyFarewellDuration = 0.85;
  private slowPetSec = 0;
  private slowPetCooldown = 0;
  private slowPetHumTimer = 0;
  private fastTickleSec = 0;
  private fastTickleCooldown = 0;

  constructor(
    profile: PetProfile,
    nestPos: Vec2 = { x: 0, z: 0 },
    floorY = 0,
    rng: () => number = Math.random,
    nowMs = Date.now(),
  ) {
    this.profile = profile;
    syncUnlocksForLevel(this.profile);
    this.moods = createInitialMoods();
    this.rng = rng;
    this.nestX = nestPos.x;
    this.nestZ = nestPos.z;
    this.hopIsNestTransition = false;
    this.surpriseCooldown =
      SURPRISE_EMOTE_TIMING.initialMinSec + this.rng() * SURPRISE_EMOTE_TIMING.initialRangeSec;
    this.x = nestPos.x;
    this.y = floorY;
    this.z = nestPos.z;
    this.state = profile.hatched ? 'HAPPY_HOP' : 'EGG_IDLE';
    if (profile.hatched) {
      this.pendingEvents.push({ type: 'happy_hop' });
      this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
      if (isReturningAfterBreak(profile, nowMs)) {
        this.pendingEvents.push({ type: 'welcome_back' });
        if (isGiftBringerUnlocked(profile.bondLevel)) {
          this.pendingWelcomeGift = true;
          this.welcomeGiftKind = this.pickWelcomeGiftKind();
        }
      }
      const nowDate = new Date(nowMs);
      const v3Sync = syncBondV3CalendarAndOfflineRefill(this.profile.bondV3, nowDate, true);
      if (v3Sync.reunionAdded > 0 || (v3Sync.isNewDay && this.profile.bondV3.reunionBank > 0)) {
        this.pendingEvents.push({
          type: 'reunion_spark_ready',
          reunionBank: this.profile.bondV3.reunionBank,
          daysAway: Math.max(2, v3Sync.daysAway),
        });
      }
      const visit = recordDailyVisit(this.profile, nowDate);
      if (visit.awardBonus) {
        this.pendingEvents.push({
          type: 'daily_visit_bonus',
          visitDays: visit.visitDays,
          bonusXp: v3Sync.reunionAdded,
          reunionBank: this.profile.bondV3.reunionBank,
        });
      }
    }
  }

  /** Inform PetBrain whether Playdate Mode is currently active (for Desire Bubble category selection). */
  public setPlaydateActiveHint(active: boolean): void {
    this.playdateActiveHint = active;
  }

  /** Lazy calendar-day & offline charge sync (call on tab visibility resume). */
  public syncCalendarNow(now = new Date()): void {
    if (!this.profile.hatched) return;
    const sync = syncBondV3CalendarAndOfflineRefill(this.profile.bondV3, now, true);
    if (sync.reunionAdded > 0) {
      this.pendingEvents.push({
        type: 'reunion_spark_ready',
        reunionBank: this.profile.bondV3.reunionBank,
        daysAway: sync.daysAway,
      });
    }
  }

  /** Called when player equips a wearable — triggers proud twirl + Bonding v3 `wearable` bout (15m recharge). */
  public notifyWearableEquipped(): void {
    if (!this.isHatchedAndReady()) return;
    this.grantBond(12, 'wearable');
    if (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'HAND_PERCHED') {
      this.clipNonce += 1;
      this.state = 'HAPPY_HOP';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'happy_hop' });
      this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    }
  }

  public setNestPosition(x: number, y: number, z: number): void {
    this.nestX = x;
    this.nestZ = z;
    this.x = x;
    this.y = y;
    this.z = z;
    this.currentSurfaceId = null;
    this.hopIsNestTransition = false;
    this.pathQueue = [];
    this.pendingHopTarget = null;
    this.resetStuckTracker();
  }

  /**
   * Updates only the home nest anchor coordinates (e.g. when a WebXR `XRAnchor` compensates
   * for subtle SLAM tracking drift) without teleporting an active roaming/perched dino.
   * Unhatched eggs (`EGG_IDLE`) stay seated cleanly inside the nest.
   */
  public updateNestAnchor(x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    this.nestX = x;
    this.nestZ = z;
    if (this.state === 'EGG_IDLE') {
      this.x = x;
      this.y = y;
      this.z = z;
    }
  }

  private emitTargetUnreachable(
    targetKind:
      | 'treat'
      | 'ball'
      | 'melon'
      | 'bubble'
      | 'ring'
      | 'snowball'
      | 'surface'
      | 'hideout'
      | 'xylophone'
      | 'tug_rope',
    x: number,
    z: number,
  ): void {
    this.pathQueue = [];
    this.isRunning = false;
    this.resetStuckTracker();
    this.activeThought = 'confused_blocked';
    this.thoughtSource = 'confused';
    this.thoughtVisibleTimer = 3.0;
    this.pendingEvents.push({
      type: 'target_unreachable',
      targetKind,
      x,
      z,
    });
    this.performTrick('curious_tilt', false);
  }

  private resetStuckTracker(): void {
    this.stuckTimer = 0;
    this.stuckReplanCount = 0;
    this.stuckAnchorX = this.x;
    this.stuckAnchorZ = this.z;
    this.netWindowTimer = 0;
    this.netWindowAnchorX = this.x;
    this.netWindowAnchorZ = this.z;
    this.blockedPathStreak = 0;
    this.lastTrackedState = this.state;
    this.lastPathReachable = true;
  }

  private isTreatIgnored(treat: TreatStimulus | null): boolean {
    if (!treat || treat.held || !this.ignoredTreatPos) return false;
    return Math.hypot(treat.x - this.ignoredTreatPos.x, treat.z - this.ignoredTreatPos.z) < 0.35;
  }

  private isBallIgnored(ball: BallStimulus | null): boolean {
    if (!ball || !ball.active || ball.carried || !this.ignoredBallPos) return false;
    return Math.hypot(ball.x - this.ignoredBallPos.x, ball.z - this.ignoredBallPos.z) < 0.35;
  }

  public tapEgg(): boolean {
    if (this.state !== 'EGG_IDLE') return false;
    const cfg = getSpeciesConfig(this.profile.speciesId);
    this.eggTaps += 1;
    const progress = Math.min(1, this.eggTaps / cfg.eggTapsToHatch);
    this.pendingEvents.push({
      type: 'egg_tap',
      progress,
      taps: this.eggTaps,
      required: cfg.eggTapsToHatch,
    });

    if (this.eggTaps >= cfg.eggTapsToHatch) {
      this.state = 'EGG_HATCHING';
      this.stateTimer = 0;
      this.profile.hatched = true;
      recordDailyVisit(this.profile);
      syncBondV3CalendarAndOfflineRefill(this.profile.bondV3, new Date(), true);
      completeBondMilestone(this.profile, 'first_hello');
      this.grantBond(25, 'hatch', { bypassModifiers: true });
      this.pendingEvents.push({ type: 'egg_hatch' });
      return true;
    }
    return false;
  }

  public resetToEgg(nestPos: Vec2, floorY: number): void {
    this.profile.hatched = false;
    this.eggTaps = 0;
    this.carryingBall = false;
    this.carryingTreasure = false;
    this.currentSurfaceId = null;
    this.perchedOnHand = false;
    this.perchedHandSide = null;
    this.activeHandPerch = null;
    this.handOffers.left = null;
    this.handOffers.right = null;
    this.targetPerchSide = 'right';
    this.wasHandShuttle = false;
    this.shuttleCooldown = 0;
    this.otherHandOfferedOnLand = false;
    this.boomerangPending = false;
    this.activeThermal = null;
    this.thermalBarrelRolled = false;
    this.thermalRollTimer = -1;
    this.activeHoops = [];
    this.targetHoopId = -1;
    this.hoopCombo = 0;
    this.hoopComboTimer = 0;
    this.activeTreasure = null;
    this.treasureDeliverCooldown = 0;
    this.activeGroomZone = null;
    this.sparOneShot = false;
    this.sparOfferHeld = false;
    this.sparCooldown = 0;
    this.sparPawEventSent = false;
    this.sparBoopSent = false;
    this.activeMelon = null;
    this.melonNudgeCooldown = 0;
    this.melonNudgeSent = false;
    this.carryingSnowballInTalons = false;
    this.activeSnowball = null;
    this.activeSnowman = null;
    this.snowBomberTarget = null;
    this.snowCooldown = 0;
    this.snoutSnowVisible = false;
    this.hornSnowVisible = false;
    this.neckSnowVisible = false;
    this.activeFlowerRing = null;
    this.stackedRingsCount = 0;
    this.ringCatchCooldown = 0;
    this.carryingTugRope = false;
    this.activeTugRope = null;
    this.tugCooldown = 0;
    this.tugStalkPhase = false;
    this.tugStalkTimer = 0;
    this.tugSkidDustTimer = 0;
    this.tugTumblePlopSent = false;
    this.tugIsBuddyPull = false;
    this.ringCatchSent = false;
    this.ringShakeSent = false;
    this.snowBomberDropped = false;
    this.snowmanSmashFlying = false;
    this.snowmanSmashHitSent = false;
    this.currentRoostId = null;
    this.targetRoost = null;
    this.activeWallCling = null;
    this.handPerchCooldown = 0;
    this.seekingAirTreat = false;
    this.pitch = 0;
    this.roll = 0;
    this.activeTreat = null;
    this.activeBall = null;
    this.activeFirefly = null;
    this.activeBubble = null;
    this.bubblePopId = -1;
    this.bubblePuffSent = false;
    this.bubblePopSpawnedBy = null;
    this.bubbleChaseFlying = false;
    this.activeSurprise = null;
    this.lastSurpriseEmote = null;
    this.surpriseCooldown =
      SURPRISE_EMOTE_TIMING.initialMinSec + this.rng() * SURPRISE_EMOTE_TIMING.initialRangeSec;
    this.bubbleStreakCount = 0;
    this.bubbleStreakTimer = 0;
    this.activeThought = null;
    this.thoughtSource = null;
    this.thoughtVisibleTimer = 0;
    this.recentThoughtKind = null;
    this.recentThoughtSource = null;
    this.recentThoughtGraceTimer = 0;
    this.moodThoughtCooldowns.curious = 0;
    this.moodThoughtCooldowns.playful = 0;
    this.moodThoughtCooldowns.hungry = 0;
    this.moodThoughtCooldowns.sleepy = 0;
    this.moodThoughtCooldowns.affectionate = 0;
    this.desireElapsedSec = 0;
    this.eggInviteTimer = 3.8;
    this.fullTummyDeclineTimer = 0;
    this.menuAnticipationTimer = 0;
    this.slowChewActive = false;
    this.eatingTreatId = null;
    this.eatingTreatWasHeld = false;
    this.eatingBitesDone = 0;
    this.eatingGulpSent = false;
    this.heldToyLookTarget = null;
    this.buddyPartnerId = null;
    this.buddyLookTarget = null;
    this.buddyParadeFlying = false;
    this.gatherArrived = false;
    this.gatherFlying = false;
    this.gatherWaveEmote = null;
    this.gatherWaveActive = false;
    this.delayedReaction = null;
    this.highFiveBuddyPartnerId = null;
    this.chorusPendingTrick = null;
    this.chorusDelayTimer = 0;
    this.pendingWelcomeGift = false;
    this.giftBringFlying = false;
    this.activeXylophone = null;
    this.xylophoneCooldown = 0;
    this.xyloNotesLeft = 0;
    this.xyloNoteTimer = 0;
    this.xyloApproachFlying = false;
    this.wantNap = false;
    this.pendingHopTarget = null;
    this.hopLandingAction = null;
    this.activeHideoutId = null;
    this.hideApproachPhase = 'to_entry';
    this.hideCooldown = 0;
    this.hidePounceProgress = 0;
    this.hidePounceClearedEdge = false;
    this.hideCrouchBlend = 0;
    this.lastOverheadCeilingY = null;
    this.hidePeekSwapped = false;
    this.state = 'EGG_IDLE';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.treatGiveUpCooldown = 0;
    this.fireflyGiveUpCooldown = 0;
    this.bubbleGiveUpCooldown = 0;
    this.ignoredTreatPos = null;
    this.ignoredBallPos = null;
    this.approachGoalPos = null;
    this.nestX = nestPos.x;
    this.nestZ = nestPos.z;
    this.hopIsNestTransition = false;
    this.surpriseCooldown =
      SURPRISE_EMOTE_TIMING.initialMinSec + this.rng() * SURPRISE_EMOTE_TIMING.initialRangeSec;
    this.x = nestPos.x;
    this.y = floorY;
    this.z = nestPos.z;
    this.resetStuckTracker();
  }

  public isHatchedAndReady(): boolean {
    return this.state !== 'EGG_IDLE' && this.state !== 'EGG_HATCHING';
  }

  public isFlyingSpecies(): boolean {
    return getSpeciesConfig(this.profile.speciesId).locomotionMode === 'flying';
  }

  public isRex(): boolean {
    return this.profile.speciesId === 'rex_baby';
  }

  public isTriceratops(): boolean {
    return this.profile.speciesId === 'trike_baby';
  }

  public isBrachiosaurus(): boolean {
    return this.profile.speciesId === 'brachio_baby';
  }

  public isFlyingState(): boolean {
    return (
      this.state === 'TAKEOFF' ||
      this.state === 'FLY_PATROL' ||
      this.state === 'FLY_TO_TARGET' ||
      this.state === 'APPROACH_HAND_PERCH' ||
      this.state === 'LANDING' ||
      this.state === 'AIR_FISH_INTERCEPT' ||
      this.state === 'THERMAL_SOAR' ||
      this.state === 'CLAP_RECALL' ||
      this.state === 'HOOP_RUN' ||
      this.state === 'TREASURE_SWOOP' ||
      this.state === 'TREASURE_RETURN' ||
      this.state === 'FLY_TO_ROOST' ||
      this.state === 'FLY_TO_WALL' ||
      (this.state === 'BUBBLE_CHASE' && this.bubbleChaseFlying) ||
      this.state === 'BUDDY_FLYBY' ||
      (this.state === 'BUDDY_PARADE' && this.buddyParadeFlying) ||
      (this.state === 'BUDDY_GATHER_POSE' && this.gatherFlying) ||
      (this.state === 'BUDDY_BAND_JAM' && this.buddyBandFlying) ||
      (this.state === 'BUDDY_SKY_BOOP' && this.buddySkyBoopFlying) ||
      this.state === 'SNOW_BOMBER_SWOOP' ||
      this.state === 'SNOW_BOMBER_FLY' ||
      (this.state === 'SNOWMAN_SMASH' && this.snowmanSmashFlying) ||
      (this.state === 'GIFT_BRING' && this.giftBringFlying) ||
      (this.state === 'XYLOPHONE_APPROACH' && this.xyloApproachFlying)
    );
  }

  private isMidJump(): boolean {
    return this.state === 'HOP_UP' || this.state === 'HOP_DOWN';
  }

  private getTargetHandOffer(): HandPerchStimulus | null {
    const primary = this.handOffers[this.targetPerchSide];
    if (primary?.offered) return primary;
    const altSide: HandPerchSide = this.targetPerchSide === 'right' ? 'left' : 'right';
    const alt = this.handOffers[altSide];
    if (alt?.offered) {
      this.targetPerchSide = altSide;
      return alt;
    }
    return this.activeHandPerch?.offered ? this.activeHandPerch : null;
  }

  private getBestOfferedHand(): { side: HandPerchSide; offer: HandPerchStimulus } | null {
    const left = this.handOffers.left?.offered ? this.handOffers.left : null;
    const right = this.handOffers.right?.offered ? this.handOffers.right : null;
    if (left && right) {
      const dL = Math.hypot(left.x - this.x, left.y - this.y, left.z - this.z);
      const dR = Math.hypot(right.x - this.x, right.y - this.y, right.z - this.z);
      return dL + 0.04 < dR ? { side: 'left', offer: left } : { side: 'right', offer: right };
    }
    if (right) return { side: 'right', offer: right };
    if (left) return { side: 'left', offer: left };
    return null;
  }

  /**
   * Feeds a single falconry hand-perch offer (backward-compatible wrapper around setHandPerchOffers).
   */
  public setHandPerchStimulus(perch: HandPerchStimulus | null): void {
    const side: HandPerchSide = perch?.side ?? 'right';
    if (side === 'left') {
      this.setHandPerchOffers(perch, null);
    } else {
      this.setHandPerchOffers(null, perch);
    }
  }

  /**
   * Feeds BOTH left and right falconry hand-perch offers into the pure-TS brain.
   * Supports landing on either hand AND Two-Hand Falconry Shuttling from one hand straight onto the other!
   */
  public setHandPerchOffers(left: HandPerchStimulus | null, right: HandPerchStimulus | null): void {
    this.handOffers.left = isValidHandOffer(left) ? { ...left, side: 'left' } : null;
    this.handOffers.right = isValidHandOffer(right) ? { ...right, side: 'right' } : null;
    const best = this.getBestOfferedHand();
    this.activeHandPerch = best ? best.offer : null;

    const cfg = getSpeciesConfig(this.profile.speciesId);
    if (!cfg.canPerchOnHand || !this.isHatchedAndReady()) return;

    // Two-Hand Shuttle: when perched on one hand, holding out the OTHER hand >= 32cm away makes it hop-fly across!
    if (this.perchedOnHand && this.perchedHandSide && this.state === 'HAND_PERCHED') {
      const curSide = this.perchedHandSide;
      const otherSide: HandPerchSide = curSide === 'right' ? 'left' : 'right';
      const curOffer = this.handOffers[curSide];
      const otherOffer = this.handOffers[otherSide];

      if (!otherOffer?.offered) {
        this.otherHandOfferedOnLand = false;
      } else if (curOffer && this.shuttleCooldown <= 0 && !this.otherHandOfferedOnLand) {
        const handDist = Math.hypot(
          otherOffer.x - curOffer.x,
          otherOffer.y - curOffer.y,
          otherOffer.z - curOffer.z,
        );
        if (handDist >= 0.32) {
          this.perchedOnHand = false;
          this.perchedHandSide = null;
          this.targetPerchSide = otherSide;
          this.wasHandShuttle = true;
          this.boomerangPending = false;
          this.state = 'APPROACH_HAND_PERCH';
          this.stateTimer = 0;
          this.flapSoundTimer = 0.05;
          this.pendingEvents.push({ type: 'hand_perch_takeoff' });
          this.pendingEvents.push({ type: 'wing_flap', intensity: 0.85 });
          this.pendingEvents.push({ type: 'chirp', energy: 0.96 });
          return;
        }
      }
      return;
    }

    if (!best) {
      if (this.state === 'APPROACH_HAND_PERCH') {
        this.state = this.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }

    if (
      best &&
      !this.perchedOnHand &&
      this.handPerchCooldown <= 0 &&
      this.canEnterStimulus('player_direct')
    ) {
      this.targetPerchSide = best.side;
      this.wasHandShuttle = false;
      this.boomerangPending = false;
      this.wantNap = false;
      this.seekingAirTreat = false;
      this.pathQueue = [];
      this.pendingHopTarget = null;
      if (this.isFlyingState()) {
        this.state = 'APPROACH_HAND_PERCH';
        this.stateTimer = 0;
        this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
      } else {
        this.startTakeoff('APPROACH_HAND_PERCH');
      }
    }
  }

  /**
   * Feeds a live rising thermal air column (conjured via upward palm sweep in Quest 3 or Thermal button on Desktop).
   * Flying species bank into the spiral, lock wings wide in fly_glide, soar upward, and do a 360° barrel roll!
   */
  public setThermalStimulus(thermal: ThermalStimulus | null): void {
    const valid = Boolean(
      thermal?.active &&
      Number.isFinite(thermal.x) &&
      Number.isFinite(thermal.z) &&
      Number.isFinite(thermal.baseY) &&
      Number.isFinite(thermal.topY) &&
      Number.isFinite(thermal.radius),
    );
    this.activeThermal = valid ? thermal : null;
    if (!this.activeThermal) {
      if (this.state === 'THERMAL_SOAR') {
        this.state = this.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
        this.stateTimer = 0;
        this.thermalRollTimer = -1;
      }
      return;
    }
    if (!this.isFlyingSpecies() || !this.canEnterStimulus('play_toy')) return;

    if (this.state !== 'THERMAL_SOAR') {
      this.wantNap = false;
      this.boomerangPending = false;
      this.thermalAngle = Math.atan2(this.z - this.activeThermal.z, this.x - this.activeThermal.x);
      this.thermalBarrelRolled = false;
      this.thermalRollTimer = -1;
      if (this.isFlyingState()) {
        this.state = 'THERMAL_SOAR';
        this.stateTimer = 0;
        this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
      } else {
        this.startTakeoff('THERMAL_SOAR');
      }
    }
  }

  /**
   * Falconry Clap Recall: triggers an answering raptor shriek and an urgent swoop back to the player
   * (or straight onto an offered hand if one is held out!).
   */
  public triggerClapRecall(area: RoomPlayArea, playerPos: Vec2, playerEyeY?: number): boolean {
    if (!this.isFlyingSpecies() || !this.isHatchedAndReady() || this.isMidJump()) return false;
    this.wantNap = false;
    this.handPerchCooldown = 0;
    this.boomerangPending = false;
    this.seekingAirTreat = false;

    if (this.perchedOnHand) {
      // Already perched on the player's hand — respond with an enthusiastic shriek!
      this.pendingEvents.push({ type: 'clap_recall_shriek' });
      return true;
    }

    this.pendingEvents.push({ type: 'clap_recall_shriek' });
    const bestHand = this.getBestOfferedHand();
    if (bestHand) {
      this.targetPerchSide = bestHand.side;
      this.wasHandShuttle = false;
      if (this.isFlyingState()) {
        this.state = 'APPROACH_HAND_PERCH';
        this.stateTimer = 0;
      } else {
        this.startTakeoff('APPROACH_HAND_PERCH');
      }
      return true;
    }

    const toDinoX = this.x - playerPos.x;
    const toDinoZ = this.z - playerPos.z;
    const dist = Math.hypot(toDinoX, toDinoZ);
    const dirX = dist > 0.08 ? toDinoX / dist : 0;
    const dirZ = dist > 0.08 ? toDinoZ / dist : -1;
    const clamped = clampToPlayArea(area, playerPos.x + dirX * 0.58, playerPos.z + dirZ * 0.58);
    const targetY = Math.min(
      area.floorY + 1.38,
      Math.max(area.floorY + 0.92, (playerEyeY ?? area.floorY + 1.45) - 0.3),
    );
    this.clapRecallTarget = { x: clamped.x, y: targetY, z: clamped.z };

    if (this.isFlyingState()) {
      this.state = 'CLAP_RECALL';
      this.stateTimer = 0;
    } else {
      this.startTakeoff('CLAP_RECALL');
    }
    return true;
  }

  /**
   * Commands a flying species to launch into graceful 3D room flight (or launch off the hand).
   */
  public commandTakeoff(area: RoomPlayArea): boolean {
    if (!this.isFlyingSpecies() || !this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'FLY_PATROL' || this.state === 'TAKEOFF') return false;
    const wasHand = this.perchedOnHand;
    this.perchedOnHand = false;
    this.perchedHandSide = null;
    this.boomerangPending = false;
    if (wasHand) {
      this.handPerchCooldown = 2.4;
      this.pendingEvents.push({ type: 'hand_perch_takeoff' });
    }
    this.wantNap = false;
    this.seekingAirTreat = false;
    this.flyWaypointsLeft = 3 + Math.floor(this.rng() * 3);
    this.flyTarget = this.sampleFlightPoint(area);
    this.startTakeoff('FLY_PATROL');
    return true;
  }

  private startTakeoff(
    nextState:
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
      | 'SNOWMAN_SMASH',
  ): void {
    this.currentSurfaceId = null;
    this.currentRoostId = null;
    this.activeWallCling = nextState === 'FLY_TO_WALL' ? this.activeWallCling : null;
    this.perchedOnHand = false;
    this.perchedHandSide = null;
    this.pathQueue = [];
    this.pendingHopTarget = null;
    this.takeoffNextState = nextState;
    this.takeoffStartY = this.y;
    this.clipNonce += 1;
    this.state = 'TAKEOFF';
    this.stateTimer = 0;
    this.flapSoundTimer = 0.08;
    this.pendingEvents.push({ type: 'wing_flap', intensity: 0.95 });
    this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
  }

  /**
   * #5 High-Altitude Roosting: commands a flying species to soar up and perch on a high wall shelf,
   * cabinet, sofa back, or scanned Quest 3 tall furniture (> 0.72m) and survey the room like a hawk!
   */
  public commandHighRoost(area: RoomPlayArea, preferredRoostId?: string, desiredSpot?: Vec2): boolean {
    if (!this.isFlyingSpecies() || !this.isHatchedAndReady() || this.isMidJump()) return false;
    if (area.highRoosts.length === 0) return false;

    let roost = preferredRoostId ? getHighRoostById(area, preferredRoostId) : null;
    if (!roost) {
      roost = area.highRoosts[this.roostCycleIdx % area.highRoosts.length];
      this.roostCycleIdx = (this.roostCycleIdx + 1) % area.highRoosts.length;
    }

    const spot = desiredSpot
      ? clampToHighRoost(roost, desiredSpot.x, desiredSpot.z)
      : { x: roost.x, z: roost.z };
    this.targetRoost = { ...roost, x: spot.x, z: spot.z };
    this.wantNap = false;
    this.boomerangPending = false;
    if (this.perchedOnHand) {
      this.perchedOnHand = false;
      this.perchedHandSide = null;
      this.handPerchCooldown = 1.6;
      this.pendingEvents.push({ type: 'hand_perch_takeoff' });
    }
    if (this.state === 'WALL_CLINGING') {
      this.pendingEvents.push({ type: 'wall_cling_release' });
    }
    this.activeWallCling = null;
    this.currentRoostId = null;

    if (this.isFlyingState()) {
      this.state = 'FLY_TO_ROOST';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.88 });
    } else {
      this.startTakeoff('FLY_TO_ROOST');
    }
    return true;
  }

  /**
   * #5 Wing-Claw Wall Clinging: commands a flying species to swoop over and hook its 3 wing-wrist claws
   * briefly onto a vertical wall or window frame, surveying the room from up high!
   */
  public commandWallCling(area: RoomPlayArea, preferredSpot?: WallClingSpot): boolean {
    if (!this.isFlyingSpecies() || !this.isHatchedAndReady() || this.isMidJump()) return false;
    if (!preferredSpot && area.wallClings.length === 0) return false;

    const spot = preferredSpot ?? area.wallClings[this.wallClingCycleIdx % area.wallClings.length];
    if (!preferredSpot) {
      this.wallClingCycleIdx = (this.wallClingCycleIdx + 1) % area.wallClings.length;
    }

    this.activeWallCling = spot;
    this.wallClingDuration = 5.5 + this.rng() * 2.5;
    this.wantNap = false;
    this.boomerangPending = false;
    if (this.perchedOnHand) {
      this.perchedOnHand = false;
      this.perchedHandSide = null;
      this.handPerchCooldown = 1.6;
      this.pendingEvents.push({ type: 'hand_perch_takeoff' });
    }
    this.currentRoostId = null;

    if (this.isFlyingState()) {
      this.state = 'FLY_TO_WALL';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    } else {
      this.startTakeoff('FLY_TO_WALL');
    }
    return true;
  }

  private startLanding(target: WorldPoint3, destSurfaceId: string | null, toHand: boolean): void {
    this.landStart = { x: this.x, y: this.y, z: this.z };
    this.landEnd = { x: target.x, y: target.y, z: target.z };
    this.landDestinationSurfaceId = destSurfaceId;
    this.landToHand = toHand;
    this.clipNonce += 1;
    this.state = 'LANDING';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'wing_flap', intensity: 0.72 });
  }

  private sampleFlightPoint(area: RoomPlayArea): WorldPoint3 {
    const cfg = getSpeciesConfig(this.profile.speciesId);
    const pad = Math.max(area.margin, 0.36);
    const spanX = Math.max(0.25, area.halfWidth - pad);
    const spanZ = Math.max(0.25, area.halfDepth - pad);
    const minX = area.centerX - spanX;
    const maxX = area.centerX + spanX;
    const minZ = area.centerZ - spanZ;
    const maxZ = area.centerZ + spanZ;
    const minY = area.floorY + cfg.cruiseMinHeightM;
    const maxY = area.floorY + cfg.cruiseMaxHeightM;

    let bestX = area.centerX + (this.x >= area.centerX ? -spanX * 0.55 : spanX * 0.55);
    let bestZ = area.centerZ + (this.z >= area.centerZ ? -spanZ * 0.55 : spanZ * 0.55);
    let bestY = minY + this.rng() * Math.max(0.1, maxY - minY);

    for (let attempt = 0; attempt < 18; attempt++) {
      const cx = minX + this.rng() * (maxX - minX);
      const cz = minZ + this.rng() * (maxZ - minZ);
      const cy = minY + this.rng() * Math.max(0.1, maxY - minY);
      if (Math.hypot(cx - this.x, cz - this.z) < 0.72) continue;
      if (!isAirspaceClear(area, cx, cy, cz, 0.32)) continue;
      if (attempt < 12 && !isPointReachable(area, cx, cz)) continue;
      bestX = cx;
      bestZ = cz;
      bestY = cy;
      break;
    }
    return { x: bestX, y: bestY, z: bestZ };
  }

  /**
   * Feeds active floating Sky Hoops into the pure-TS brain.
   * Flying species automatically align and glide through unpassed hoops in combos!
   */
  public setHoopStimuli(hoops: HoopStimulus[]): void {
    this.activeHoops = hoops;
    if (hoops.length === 0) {
      if (this.state === 'HOOP_RUN') {
        this.targetHoopId = -1;
        this.state = this.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }
    if (!this.isFlyingSpecies() || !this.canEnterStimulus('play_toy')) return;
    const nextHoop = hoops.find((h) => !h.passed);
    if (!nextHoop) return;

    if (
      this.state === 'IDLE' ||
      this.state === 'WANDER' ||
      this.state === 'FLY_PATROL' ||
      this.state === 'FLY_TO_TARGET'
    ) {
      this.beginHoopApproach(nextHoop);
      if (this.isFlyingState()) {
        this.state = 'HOOP_RUN';
        this.stateTimer = 0;
        this.pendingEvents.push({ type: 'chirp', energy: 0.94 });
      } else {
        this.startTakeoff('HOOP_RUN');
      }
    }
  }

  private beginHoopApproach(hoop: HoopStimulus): void {
    this.targetHoopId = hoop.id;
    this.hoopPhase = 'align';
    const dot = (this.x - hoop.x) * hoop.nx + (this.y - hoop.y) * hoop.ny + (this.z - hoop.z) * hoop.nz;
    this.hoopSideSign = dot >= 0 ? 1 : -1;
    this.wantNap = false;
    this.boomerangPending = false;
  }

  /**
   * Feeds a Glinting Prehistoric Amber Stone into the pure-TS brain.
   * Flying species swoop down, snatch it in their talons, and deliver it straight to an offered palm or Cozy Nest!
   */
  public setTreasureStimulus(treasure: TreasureStimulus | null): void {
    this.activeTreasure = treasure;
    if (!treasure || !treasure.active) {
      this.carryingTreasure = false;
      if (this.state === 'TREASURE_SWOOP' || this.state === 'TREASURE_RETURN') {
        this.state = this.isFlyingSpecies() ? 'FLY_PATROL' : 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }

    if (
      !this.isFlyingSpecies() ||
      !this.isHatchedAndReady() ||
      this.isMidJump() ||
      treasure.carriedByTalons ||
      treasure.heldByUser ||
      this.carryingTreasure ||
      this.treasureDeliverCooldown > 0
    ) {
      return;
    }

    if (this.canEnterStimulus('play_toy', { allowFromHandPerch: true })) {
      if (this.perchedOnHand) {
        this.perchedOnHand = false;
        this.perchedHandSide = null;
        this.handPerchCooldown = 1.6;
        this.pendingEvents.push({ type: 'hand_perch_takeoff' });
      }
      this.wantNap = false;
      this.boomerangPending = false;
      if (this.isFlyingState()) {
        this.state = 'TREASURE_SWOOP';
        this.stateTimer = 0;
        this.pendingEvents.push({ type: 'chirp', energy: 0.94 });
      } else {
        this.startTakeoff('TREASURE_SWOOP');
      }
    }
  }

  /**
   * Direct one-click trigger for species-specific grooming:
   * - Mini Pterodactyl: Wing-Stretch & Crest-Display Grooming (`crest` / `wing`)
   * - Baby Triceratops: Frill-Edge & Horn-Base Scratching (`frill` / `horns`)
   */
  public triggerGroomPreen(zone?: GroomZone): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.isFlyingState()) {
      return false;
    }
    if (this.isFlyingSpecies()) {
      const targetZone: GroomZone = zone === 'wing' ? 'wing' : 'crest';
      this.applyPetting(targetZone, 0.08);
      this.petHoldTimer = 1.65;
      this.triggeredGroomActive = true;
      this.triggeredGroomAwarded = false;
      return true;
    }
    if (this.isTriceratops()) {
      const targetZone: GroomZone = zone === 'horns' ? 'horns' : 'frill';
      this.applyPetting(targetZone, 0.08);
      this.petHoldTimer = 1.75;
      this.triggeredGroomActive = true;
      this.triggeredGroomAwarded = false;
      return true;
    }
    if (this.isBrachiosaurus()) {
      const targetZone: GroomZone = zone === 'dome' ? 'dome' : 'long_neck';
      this.applyPetting(targetZone, 0.08);
      this.petHoldTimer = 1.85;
      this.triggeredGroomActive = true;
      this.triggeredGroomAwarded = false;
      return true;
    }
    return false;
  }

  /**
   * Baby Brachiosaurus Over-Table / Over-Couch Peek!
   * Trots right beside a scanned coffee table or couch and cranes its long neck over the top edge to peek!
   */
  public peekOverTableOrCouch(area: RoomPlayArea, playerPos: Vec2, surfaceId?: string): boolean {
    if (!this.isBrachiosaurus() || !this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING') return false;

    if (this.state === 'TABLE_PEEK') {
      this.celebrateHop();
      return true;
    }

    const surfaces = area.hopSurfaces ?? [];
    let chosen: HopSurface | null = surfaceId ? getHopSurfaceById(area, surfaceId) : null;
    if (!chosen && surfaces.length > 0) {
      let bestDist = Infinity;
      for (const s of surfaces) {
        if (s.launchPoints.length === 0) continue;
        const lp = nearestLaunchPoint(s, this.x, this.z);
        const d = Math.hypot(lp.x - this.x, lp.z - this.z);
        if (d < bestDist) {
          bestDist = d;
          chosen = s;
        }
      }
    }

    if (chosen && chosen.launchPoints.length > 0) {
      let bestLp = chosen.launchPoints[0];
      let bestScore = Infinity;
      for (const lp of chosen.launchPoints) {
        const dMe = Math.hypot(lp.x - this.x, lp.z - this.z);
        const dPlayer = Math.hypot(lp.x - playerPos.x, lp.z - playerPos.z);
        const score = dMe - Math.min(1.2, dPlayer) * 0.35;
        if (score < bestScore) {
          bestScore = score;
          bestLp = lp;
        }
      }
      this.tablePeekStandPos = clampToPlayArea(area, bestLp.x, bestLp.z);
      this.tablePeekLookTarget = {
        x: (chosen.minX + chosen.maxX) * 0.5,
        y: Math.max(area.floorY + 0.38, chosen.surfaceY + 0.14),
        z: (chosen.minZ + chosen.maxZ) * 0.5,
      };
      this.tablePeekLabel = chosen.label || 'table';
    } else {
      const dx = playerPos.x - this.x;
      const dz = playerPos.z - this.z;
      const dist = Math.hypot(dx, dz) || 1;
      const stand = clampToPlayArea(
        area,
        this.x + (dx / dist) * Math.min(0.45, dist * 0.35),
        this.z + (dz / dist) * Math.min(0.45, dist * 0.35),
      );
      this.tablePeekStandPos = stand;
      this.tablePeekLookTarget = { x: playerPos.x, y: area.floorY + 0.65, z: playerPos.z };
      this.tablePeekLabel = 'room';
    }

    this.wantNap = false;
    this.pathQueue = findFloorPath(area, this.x, this.z, this.tablePeekStandPos.x, this.tablePeekStandPos.z);
    this.isRunning = Math.hypot(this.tablePeekStandPos.x - this.x, this.tablePeekStandPos.z - this.z) > 0.85;
    this.state = 'TABLE_PEEK_APPROACH';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
    return true;
  }

  /**
   * Feeds a tossed Pastel Flower Ring into Baby Brachiosaurus's Long-Neck Ring-Toss game!
   * Brachio runs/leans in to catch & stack up to 3 glowing flower rings right around its long neck!
   */
  public setFlowerRingStimulus(ring: FlowerRingStimulus | null): void {
    this.activeFlowerRing = ring;
    if (!ring || !ring.active) {
      if (this.state === 'RING_TOSS_CHASE') {
        this.state = 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }
    if (
      !this.isBrachiosaurus() ||
      !this.isHatchedAndReady() ||
      this.isMidJump() ||
      ring.heldByUser ||
      this.ringCatchCooldown > 0
    ) {
      return;
    }
    if (
      this.state === 'IDLE' ||
      this.state === 'WANDER' ||
      this.state === 'APPROACH_PLAYER' ||
      this.state === 'HAPPY_HOP' ||
      this.state === 'TABLE_PEEK'
    ) {
      this.wantNap = false;
      this.pathQueue = [];
      this.ringCatchSent = false;
      this.ringShakeSent = false;
      this.ringCatchId = ring.id;
      this.state = 'RING_TOSS_CHASE';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    }
  }

  /** Cozy Long-Neck Hug! Brachio leans its curving soft neck lovingly into you with warm bassy purr-hums. */
  public triggerNeckHug(): boolean {
    if (!this.isBrachiosaurus() || !this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING') return false;
    this.wantNap = false;
    this.pathQueue = [];
    this.neckHugDuration = 2.4;
    this.neckHugHeartSent = false;
    this.clipNonce += 1;
    this.state = 'NECK_HUG';
    this.stateTimer = 0;
    this.moods.affection = Math.min(1, this.moods.affection + 0.24);
    this.grantBond(14, 'groom', { milestoneTrigger: 'first_trust_touch' });
    this.pendingEvents.push({
      type: 'brachio_neck_hug',
      x: this.x,
      y: this.y + 0.34 * getPetScale(this.profile),
      z: this.z,
    });
    return true;
  }

  /** Gentle-Giant Stomp Dance! Playful rhythmic alternating foot stomps rippling starlight floor rings! */
  public triggerStompDance(): boolean {
    if (!this.isBrachiosaurus() || !this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING') return false;
    this.wantNap = false;
    this.pathQueue = [];
    this.stompBeatCount = 0;
    // Synced to the seamless 24f (1.00s) stomp_dance loop: f10 = 0.375s (Left), f22 = 0.875s (Right)!
    this.stompBeatTimer = 0.375;
    this.clipNonce += 1;
    this.state = 'STOMP_DANCE';
    this.stateTimer = 0;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.22);
    this.grantBond(16, 'trick', { milestoneTrigger: 'first_signature_triumph' });
    this.pendingEvents.push({ type: 'chirp', energy: 0.96 });
    return true;
  }

  /**
   * Feeds a live Quest 3 open vertical "shield palm" offer to invite Baby Triceratops Play-Spar!
   * Hold your flat vertical palm near the Triceratops -> it scrapes its foot, lowers its frill,
   * charges playfully, and gently boops your palm with a comic recoil hop!
   */
  public setSparOfferStimulus(offer: SparOfferStimulus | null): void {
    const valid = Boolean(
      offer &&
      offer.offered &&
      Number.isFinite(offer.x) &&
      Number.isFinite(offer.y) &&
      Number.isFinite(offer.z),
    );
    this.sparOfferHeld = valid;
    if (!valid || !offer) {
      if (!this.sparOneShot && (this.state === 'SPAR_PREP' || this.state === 'SPAR_CHARGE')) {
        this.state = 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }
    if (!this.isTriceratops() || !this.isHatchedAndReady() || this.isMidJump()) return;

    this.sparTarget = { x: offer.x, y: offer.y, z: offer.z };
    this.sparSide = offer.side ?? 'right';

    if (
      this.sparCooldown <= 0 &&
      (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'APPROACH_PLAYER')
    ) {
      const dist = Math.hypot(offer.x - this.x, offer.z - this.z);
      if (dist >= 0.25 && dist <= 2.2) {
        this.beginPlaySpar(offer.x, offer.y, offer.z, this.sparSide, false);
      }
    }
  }

  /**
   * One-tap trigger for Baby Triceratops Palm Play-Spar Boop (Android Tablet, iOS, or Desktop Preview!).
   */
  public triggerPlaySpar(
    targetX: number,
    targetY: number,
    targetZ: number,
    side: HandPerchSide = 'right',
  ): boolean {
    if (!this.isTriceratops() || !this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING') return false;
    this.beginPlaySpar(targetX, targetY, targetZ, side, true);
    return true;
  }

  private beginPlaySpar(x: number, y: number, z: number, side: HandPerchSide, oneShot: boolean): void {
    this.sparTarget = { x, y, z };
    this.sparSide = side;
    this.sparOneShot = oneShot;
    this.sparPawEventSent = false;
    this.sparBoopSent = false;
    this.wantNap = false;
    this.pathQueue = [];
    this.pendingHopTarget = null;
    this.state = 'SPAR_PREP';
    this.stateTimer = 0;
    this.clipNonce += 1;
    this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
  }

  /**
   * Feeds the active Prehistoric Bowling Melon into the pure-TS brain.
   * Baby Triceratops trots over, lowers its frill, and nudges the melon straight toward the Bowling Blocks!
   */
  public setMelonStimulus(melon: MelonStimulus | null): void {
    this.activeMelon = melon;
    if (!melon || !melon.active) {
      if (this.state === 'MELON_CHASE' || this.state === 'MELON_NUDGE') {
        this.state = 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }
    if (
      !this.isTriceratops() ||
      !this.canEnterStimulus('play_toy') ||
      melon.heldByUser ||
      this.melonNudgeCooldown > 0
    ) {
      return;
    }
    // Never chase/re-nudge a resting melon after all bowling pins are already cleared!
    if (melon.targetBlockX === undefined || melon.targetBlockZ === undefined) {
      return;
    }
    if (!melon.moving) {
      this.wantNap = false;
      this.pathQueue = [];
      this.pendingHopTarget = null;
      this.melonNudgeSent = false;
      this.state = 'MELON_CHASE';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
    }
  }

  /**
   * Feeds the active Dino Tug-of-War Rope into Baby T-Rex's pure-TS brain.
   * When held/wiggled near Rex, Rex stalks, clamps on, and plays live Tug-of-War!
   */
  public setTugRopeStimulus(rope: TugRopeStimulus | null): void {
    this.activeTugRope = rope;
    if (!rope || !rope.active) {
      if (this.state === 'TUG_APPROACH' || this.state === 'TUG_PULL' || this.state === 'TUG_RETURN') {
        this.carryingTugRope = false;
        this.tugIsBuddyPull = false;
        this.state = 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }
    if (!this.isRex() || !this.isHatchedAndReady() || this.isMidJump() || this.tugCooldown > 0) {
      return;
    }
    if (rope.mode !== 'held_invite') {
      return;
    }
    if (
      this.state === 'IDLE' ||
      this.state === 'WANDER' ||
      this.state === 'APPROACH_PLAYER' ||
      this.state === 'HAPPY_HOP'
    ) {
      this.wantNap = false;
      this.pathQueue = [];
      this.pendingHopTarget = null;
      this.tugStalkPhase = false;
      this.tugStalkTimer = 0;
      this.tugIsBuddyPull = false;
      this.state = 'TUG_APPROACH';
      this.stateTimer = 0;
      this.activeThought = 'play_tug_rope';
      this.thoughtSource = 'mood';
      this.thoughtVisibleTimer = 2.4;
      this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    }
  }

  /** Called when the player pulls taut enough to pop the rope free with a rubbery BOING! */
  public notifyTugPlayerPopWin(): void {
    if (!this.isHatchedAndReady()) return;
    this.carryingTugRope = false;
    this.tugIsBuddyPull = false;
    this.tugCooldown = 1.25;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.22);
    this.grantBond(20, 'tug_rope', { milestoneTrigger: 'first_signature_triumph' });
    this.pendingEvents.push({
      type: 'tug_pop_win',
      x: this.x,
      y: this.y + 0.26 * getPetScale(this.profile),
      z: this.z,
    });
    this.celebrateHop();
  }

  /** Called when the player lets go mid-tug -> Rex tumbles backward onto its rump with the rope! */
  public notifyTugRexTumbleWin(): void {
    if (!this.isHatchedAndReady()) return;
    this.carryingTugRope = true;
    this.tugIsBuddyPull = false;
    this.tugTumblePlopSent = false;
    this.pathQueue = [];
    this.pendingHopTarget = null;
    this.clipNonce += 1;
    this.state = 'TUG_TUMBLE';
    this.stateTimer = 0;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.24);
    this.grantBond(22, 'tug_rope', { milestoneTrigger: 'first_signature_triumph' });
    this.pendingEvents.push({ type: 'chirp', energy: 0.96 });
  }

  /** Starts a Playdate Dino-vs-Dino Tug-of-War pull on either Rex or a participating ground buddy! */
  public startBuddyTug(partnerX: number, partnerZ: number, durationSec = 4.2): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.isFlyingSpecies()) return false;
    this.wantNap = false;
    this.pathQueue = [];
    this.pendingHopTarget = null;
    this.tugIsBuddyPull = true;
    this.tugBuddyTargetX = partnerX;
    this.tugBuddyTargetZ = partnerZ;
    this.tugBuddyDuration = Math.max(2.6, Math.min(5.6, durationSec));
    this.tugSkidDustTimer = 0.28;
    this.clipNonce += 1;
    this.state = 'TUG_PULL';
    this.stateTimer = 0;
    this.activeThought = 'play_tug_rope';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 2.6;
    this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    return true;
  }

  /** Cleanly exits any active tug state (e.g., when switching tools or tucking into bed). */
  public stopTugCleanly(): void {
    this.clearGimmick('tug_rope');
  }

  /**
   * Unified stimulus interruptibility check backed by exhaustive `BRAIN_STATE_PRIORITY`.
   * Guarantees protected care (`SLEEPING`, `EATING`, `TRICK`), coordinated Playdate choreography
   * (`BUDDY_BAND_JAM`, `BUDDY_GATHER_POSE`, `BUDDY_SPAR`, etc.), and active gimmicks (`TUG_PULL`)
   * are never hijacked by lower-priority stimuli.
   */
  public canEnterStimulus(priority: BrainStimulusPriority, opts?: { allowFromHandPerch?: boolean }): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (opts?.allowFromHandPerch && this.state === 'HAND_PERCHED') return true;
    const tier = BRAIN_STATE_PRIORITY[this.state];
    if (priority === 'ambient') return tier === 'calm';
    if (priority === 'play_toy' || priority === 'player_direct') {
      return tier === 'calm' || tier === 'light_social';
    }
    if (priority === 'treat' || priority === 'group_event') {
      return tier === 'calm' || tier === 'light_social' || tier === 'active_gimmick';
    }
    return true;
  }

  /**
   * Single atomic teardown primitive called by `GimmickCoordinator.dismiss()` across every companion.
   * Clears stimulus refs, resets carry/lock flags, cancels pending `TAKEOFF` targets for the dismissed
   * gimmick, and cleanly exits any matching `BrainState` to `IDLE` or `FLY_PATROL`.
   */
  public clearGimmick(id: GimmickId): void {
    const ownedStates = GIMMICK_CATALOG[id].brainStates;

    switch (id) {
      case 'treat':
        this.activeTreat = null;
        this.waitingForHeldTreat = false;
        this.seekingAirTreat = false;
        break;
      case 'fetch_ball':
        this.activeBall = null;
        this.carryingBall = false;
        break;
      case 'firefly':
        this.activeFirefly = null;
        break;
      case 'bubbles':
        this.activeBubble = null;
        this.bubblePopId = -1;
        this.bubblePuffSent = false;
        this.bubblePopSpawnedBy = null;
        this.bubbleChaseFlying = false;
        break;
      case 'tug_rope':
        this.activeTugRope = null;
        this.carryingTugRope = false;
        this.tugIsBuddyPull = false;
        this.tugStalkPhase = false;
        this.tugStalkTimer = 0;
        if (ownedStates.includes(this.state)) {
          this.tugCooldown = Math.max(this.tugCooldown, 0.6);
        }
        break;
      case 'thermal':
        this.activeThermal = null;
        this.thermalBarrelRolled = false;
        this.thermalRollTimer = -1;
        break;
      case 'sky_hoops':
        this.activeHoops = [];
        this.targetHoopId = -1;
        break;
      case 'amber_treasure':
        this.activeTreasure = null;
        this.carryingTreasure = false;
        break;
      case 'hand_perch':
        this.activeHandPerch = null;
        this.handOffers.left = null;
        this.handOffers.right = null;
        this.perchedOnHand = false;
        this.perchedHandSide = null;
        this.otherHandOfferedOnLand = false;
        this.boomerangPending = false;
        break;
      case 'melon_bowling':
        this.activeMelon = null;
        this.melonNudgeSent = false;
        break;
      case 'flower_ring':
        this.activeFlowerRing = null;
        this.ringCatchSent = false;
        this.ringShakeSent = false;
        break;
      case 'snowball':
        this.activeSnowball = null;
        this.activeSnowman = null;
        this.snowBomberTarget = null;
        this.carryingSnowballInTalons = false;
        this.snowBomberDropped = false;
        this.snowmanSmashFlying = false;
        this.snowmanSmashHitSent = false;
        this.snoutSnowVisible = false;
        this.hornSnowVisible = false;
        this.neckSnowVisible = false;
        break;
      case 'xylophone':
        this.activeXylophone = null;
        break;
      case 'welcome_gift':
        this.pendingWelcomeGift = false;
        this.giftBringFlying = false;
        break;
      case 'play_spar':
        this.sparOfferHeld = false;
        this.sparOneShot = false;
        break;
      case 'table_hide':
        this.activeHideoutId = null;
        this.hideCrouchBlend = 0;
        break;
      case 'band_jam':
      case 'table_peek':
      case 'neck_hug':
      case 'stomp_dance':
      case 'clap_recall':
      case 'gather_pose':
      case 'party_chorus':
      case 'trick':
        break;
    }

    // Cancel pending airborne takeoff if it was heading into the dismissed gimmick
    if (this.state === 'TAKEOFF' && ownedStates.includes(this.takeoffNextState)) {
      this.takeoffNextState = 'FLY_PATROL';
    }

    if (ownedStates.includes(this.state)) {
      const keepFlying = this.isFlyingSpecies() && this.isFlyingState();
      this.state = keepFlying ? 'FLY_PATROL' : 'IDLE';
      this.stateTimer = 0;
      this.pathQueue = [];
      this.pendingHopTarget = null;
      this.resetStuckTracker();
    }
  }

  /**
   * Called when the rolling Prehistoric Melon knocks over 1–3 Soft Bowling Blocks!
   * Awards scaling bowling Bond XP (+14 / +20 / +28 XP!) and makes the Triceratops celebrate!
   */
  public notifyMelonStrike(pinsKnocked: number, x: number, y: number, z: number): void {
    if (!this.isHatchedAndReady() || pinsKnocked <= 0) return;
    const clamped = Math.min(3, Math.max(1, Math.round(pinsKnocked)));
    const xp = clamped >= 3 ? 28 : clamped === 2 ? 20 : 14;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.14 * clamped);
    this.grantBond(xp, 'bowling');
    this.pendingEvents.push({ type: 'melon_strike', pinsKnocked: clamped, x, y, z });
    if (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'MELON_CHASE') {
      this.celebrateHop();
    }
  }

  /**
   * Feeds active Winter Snowball & Mini AR Snowman stimuli into the pure-TS brain.
   * - Baby T-Rex: alternates Brain-Freeze Chomp (icy sneeze!) & Puppy Snow-Kick back!
   * - Baby Triceratops: head-pushes snowballs into giant growing snow boulders!
   * - Mini Pterodactyl: swoops to snatch snowballs in talons (Snowball Bomber!) or shreds high throws!
   * - Any hatched dino: excitedly charges/pounces through a finished Stage-3 Mini AR Snowman!
   */
  public setSnowStimuli(
    snowball: SnowballStimulus | null,
    snowman: SnowmanStimulus | null,
    bomberTarget: Vec2 | null = null,
  ): void {
    this.activeSnowball = snowball;
    this.activeSnowman = snowman;
    this.snowBomberTarget = bomberTarget;

    if (!snowman?.active && this.state === 'SNOWMAN_SMASH') {
      this.state = this.isFlyingSpecies() && this.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
      this.stateTimer = 0;
    }

    if (!this.isHatchedAndReady() || this.isMidJump()) return;

    // 1. Finished Stage-3 Mini AR Snowman takes joyous priority for a Snowman Smash!
    if (
      snowman?.active &&
      snowman.readyToSmash &&
      this.state !== 'SNOWMAN_SMASH' &&
      this.canEnterStimulus('play_toy')
    ) {
      this.wantNap = false;
      this.pathQueue = [];
      this.pendingHopTarget = null;
      this.snowmanSmashTarget = { x: snowman.x, y: snowman.y, z: snowman.z };
      this.snowmanSmashPhase = 'prep';
      this.snowmanSmashHitSent = false;
      this.clipNonce += 1;
      if (this.isFlyingSpecies()) {
        this.snowmanSmashFlying = true;
        if (this.isFlyingState()) {
          this.state = 'SNOWMAN_SMASH';
          this.stateTimer = 0;
        } else {
          this.startTakeoff('SNOWMAN_SMASH');
        }
      } else {
        this.snowmanSmashFlying = false;
        this.state = 'SNOWMAN_SMASH';
        this.stateTimer = 0;
      }
      this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
      return;
    }

    if (!snowball) {
      if (this.state === 'SNOW_CHASE' || this.state === 'SNOW_BOMBER_SWOOP') {
        if (this.isFlyingSpecies() && this.isFlyingState()) {
          this.state = 'FLY_PATROL';
        } else {
          this.state = 'IDLE';
        }
        this.stateTimer = 0;
      }
      return;
    }

    if (this.snowCooldown > 0) return;

    const calmGround =
      this.state === 'IDLE' ||
      this.state === 'WANDER' ||
      this.state === 'APPROACH_PLAYER' ||
      this.state === 'HAPPY_HOP';
    const calmAir =
      this.state === 'FLY_PATROL' ||
      this.state === 'HIGH_ROOSTED' ||
      this.state === 'WALL_CLINGING' ||
      calmGround;

    if (this.isFlyingSpecies()) {
      if (
        calmAir &&
        !this.carryingSnowballInTalons &&
        snowball.mode !== 'held' &&
        snowball.mode !== 'talon_carried'
      ) {
        this.wantNap = false;
        this.pathQueue = [];
        this.pendingHopTarget = null;
        if (this.isFlyingState()) {
          this.state = 'SNOW_BOMBER_SWOOP';
          this.stateTimer = 0;
          this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
        } else {
          this.startTakeoff('SNOW_BOMBER_SWOOP');
        }
      }
      return;
    }

    // Ground species (Baby T-Rex & Baby Triceratops) chase rolling snowballs!
    if (calmGround && snowball.mode === 'rolling' && !snowball.growing) {
      this.wantNap = false;
      this.pathQueue = [];
      this.pendingHopTarget = null;
      this.state = 'SNOW_CHASE';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    }
  }

  /** Called when a thrown player snowball directly boops a dino! */
  public onSnowballDirectHit(snowballId: number, highAirborne: boolean): void {
    if (!this.isHatchedAndReady() || this.isMidJump()) return;
    if (this.state === 'EATING' || this.state === 'SNEEZING' || this.state === 'SNOWMAN_SMASH') return;

    this.wantNap = false;
    this.pathQueue = [];
    this.pendingHopTarget = null;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.16);
    this.grantBond(16, 'snowball', { milestoneTrigger: 'first_play_or_feed' });

    if (this.isFlyingSpecies()) {
      // Mini Pterodactyl Mid-Air Snow Shred! Slices through the snowball in a glittering snow curtain!
      this.snowCooldown = 1.4;
      this.pendingEvents.push({
        type: 'snow_air_shred',
        snowballId,
        x: this.x,
        y: this.y + 0.12,
        z: this.z,
      });
      this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
      if (!this.isFlyingState() && !this.perchedOnHand && !highAirborne) {
        this.celebrateHop();
      }
      return;
    }

    if (this.isBrachiosaurus()) {
      // Baby Brachiosaurus Frosty Neck Snow-Ring! Catches snowball around long neck -> shakes snow shower!
      this.snowReactKind = 'neck_snow_ring';
      this.snowReactPhase = 0;
      this.neckSnowVisible = true;
      this.snoutSnowVisible = false;
      this.hornSnowVisible = false;
      this.clipNonce += 1;
      this.state = 'SNOW_REACT';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.88 });
      return;
    }

    if (this.isTriceratops()) {
      // Baby Triceratops Horn-Kebab Fling! Snowball sticks on nose horn -> tilt -> shake -> FLING back!
      this.snowReactKind = 'horn_kebab';
      this.snowReactPhase = 0;
      this.hornSnowVisible = true;
      this.snoutSnowVisible = false;
      this.clipNonce += 1;
      this.state = 'SNOW_REACT';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
      return;
    }

    // Baby T-Rex Snow-on-the-Snoot! Puff of snow sticks on snout -> curious tilt -> frosty ACHOO + fling back!
    this.snowReactKind = 'nose_boop';
    this.snowReactPhase = 0;
    this.snoutSnowVisible = true;
    this.hornSnowVisible = false;
    this.clipNonce += 1;
    this.state = 'SNOW_REACT';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'chirp', energy: 0.82 });
  }

  /** Called in Playdate Mode when a snowball / bomber drop splashes near a ground buddy! */
  public onSnowBuddySplash(): void {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.isFlyingState()) return;
    if (this.state === 'SNOW_REACT' || this.state === 'SNOWMAN_SMASH' || this.state === 'EATING') return;
    this.wantNap = false;
    this.pathQueue = [];
    this.snowReactKind = 'buddy_shake';
    this.snowReactPhase = 0;
    this.snoutSnowVisible = false;
    this.hornSnowVisible = false;
    this.neckSnowVisible = false;
    this.clipNonce += 1;
    this.state = 'SNOW_REACT';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'snow_buddy_shake', x: this.x, y: this.y + 0.25, z: this.z });
  }

  public applyPetting(zone: PetZone, dt: number, strokeTravelM = 0): void {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.isFlyingState()) return;
    if (this.state === 'EATING' || this.state === 'SNEEZING' || this.state === 'FIREFLY_POUNCE') return;

    if (this.state === 'UNDER_HIDE' || this.state === 'UNDER_PEEK') {
      this.triggerPeekabooPounceOut();
      return;
    }

    if (this.state === 'TABLE_PEEK') {
      this.celebrateHop();
      return;
    }

    // Gentle stroke while sleeping counts toward Cozy Rest presence AND Care & Cuddle without waking the dino!
    if (this.state === 'SLEEPING') {
      this.restPresenceSec += dt * 1.5;
      this.moods.affection = Math.min(1, this.moods.affection + dt * 0.18);
      this.petBoutSec += dt;
      this.petBoutTravelM += Math.max(0, strokeTravelM);
      this.petBoutIdleDecay = 4.5;
      const completedSleepPet =
        (this.petBoutSec >= 0.55 && this.petBoutTravelM >= 0.08) || this.petBoutSec >= 0.75;
      if (completedSleepPet) {
        this.petBoutSec = 0;
        this.petBoutTravelM = 0;
        this.grantBond(12, 'pet', { milestoneTrigger: 'first_trust_touch' });
      }
      this.petFeedbackCooldown -= dt;
      if (this.petFeedbackCooldown <= 0) {
        this.petFeedbackCooldown = 1.2;
        this.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
      }
      if (!this.restAwardedThisNap && this.restPresenceSec >= 5.0) {
        this.restAwardedThisNap = true;
        this.grantBond(16, 'rest', { milestoneTrigger: 'first_cozy_huddle' });
      }
      return;
    }

    this.wantNap = false;

    // #7 Species-Specific Grooming: Pterodactyl (`crest`/`wing`), Triceratops (`frill`/`horns`), or Brachio (`dome`/`long_neck`)!
    // Shares the unified Care & Cuddle bout timer (`petBoutSec`) with head/chin/belly petting so stroking
    // naturally across a dino's head, neck, frill, dome, and body never splits or resets bout progress!
    const isPteroGroom = this.isFlyingSpecies() && (zone === 'crest' || zone === 'wing');
    const isTrikeGroom = this.isTriceratops() && (zone === 'frill' || zone === 'horns');
    const isBrachioGroom = this.isBrachiosaurus() && (zone === 'dome' || zone === 'long_neck');
    if (isPteroGroom || isTrikeGroom || isBrachioGroom) {
      const groomZone: GroomZone = zone;
      this.petHoldTimer = Math.max(this.petHoldTimer, 0.9);
      this.activeGroomZone = groomZone;
      if (this.state !== 'GROOMING_PREEN') {
        this.state = 'GROOMING_PREEN';
        this.stateTimer = 0;
        this.pathQueue = [];
        this.pendingHopTarget = null;
        this.petFeedbackCooldown = 0;
        this.triggeredGroomActive = false;
        this.triggeredGroomAwarded = false;
      }
      this.moods.affection = Math.min(1, this.moods.affection + dt * 0.32);
      this.moods.sleepiness = Math.max(0.05, this.moods.sleepiness - dt * 0.1);
      // Unified Care & Cuddle bout gating (defeats single-frame grazes while rewarding natural ~0.55–0.75s strokes):
      this.petBoutSec += dt;
      this.petBoutTravelM += Math.max(0, strokeTravelM);
      this.petBoutIdleDecay = 4.5;
      const completedGroomBout =
        (this.petBoutSec >= 0.55 && this.petBoutTravelM >= 0.08) || this.petBoutSec >= 0.75;
      if (completedGroomBout) {
        this.petBoutSec = 0;
        this.petBoutTravelM = 0;
        this.triggeredGroomAwarded = true;
        this.grantBond(14, 'groom', { milestoneTrigger: 'first_trust_touch' });
      }
      this.petFeedbackCooldown -= dt;
      if (this.petFeedbackCooldown <= 0) {
        this.petFeedbackCooldown = 0.7;
        this.pendingEvents.push({ type: 'groom_preen', zone: groomZone });
      }
      this.updateSlowPetLullaby(dt, strokeTravelM);
      return;
    }

    this.activeGroomZone = null;
    this.triggeredGroomActive = false;
    this.triggeredGroomAwarded = false;
    this.petHoldTimer = 0.65;
    const nextState: BrainState = zone === 'belly' ? 'TICKLED' : 'PETTED';
    if (this.state !== nextState) {
      this.state = nextState;
      this.stateTimer = 0;
      this.pathQueue = [];
      this.pendingHopTarget = null;
      this.petFeedbackCooldown = 0;
    }

    this.moods.affection = Math.min(1, this.moods.affection + dt * 0.25);
    this.moods.sleepiness = Math.max(0.05, this.moods.sleepiness - dt * 0.1);
    if (zone === 'belly') {
      this.slowPetSec = Math.max(0, this.slowPetSec - dt * 1.4);
      if (this.fastTickleCooldown <= 0) {
        this.fastTickleSec += dt;
        if (this.fastTickleSec >= 0.85) {
          this.fastTickleSec = 0;
          this.fastTickleCooldown = 6.5;
          this.pendingEvents.push({
            type: 'fast_tickle_giggle',
            x: this.x,
            y: this.y + 0.26 * getPetScale(this.profile),
            z: this.z,
          });
        }
      }
    } else {
      this.updateSlowPetLullaby(dt, strokeTravelM);
    }

    // Unified Care & Cuddle bout gating (defeats single-frame grazes & Quest 3 static hand jitter):
    // Requires >= 0.55s stroke with >= 0.08m travel (or >= 0.75s continuous gentle rub/hold, 4.5s multi-stroke grace).
    this.petBoutSec += dt;
    this.petBoutTravelM += Math.max(0, strokeTravelM);
    this.petBoutIdleDecay = 4.5;
    const completedPetBout =
      (this.petBoutSec >= 0.55 && this.petBoutTravelM >= 0.08) || this.petBoutSec >= 0.75;
    if (completedPetBout) {
      this.petBoutSec = 0;
      this.petBoutTravelM = 0;
      this.grantBond(12, 'pet', {
        milestoneTrigger: 'first_trust_touch',
      });
    }

    this.petFeedbackCooldown -= dt;
    if (this.petFeedbackCooldown <= 0) {
      this.petFeedbackCooldown = zone === 'belly' ? 0.6 : 0.72;
      if (zone === 'belly') {
        this.pendingEvents.push({ type: 'tickle_giggle' });
      } else {
        this.pendingEvents.push({ type: 'pet_purr', zone });
      }
    }
  }

  /**
   * Registers a gentle quick pat/tap from the Pet (hand) tool.
   * A single accidental click does not complete a bout (0.28s < 0.55s), while 2+ deliberate pats
   * within the 4.5s grace window complete a Care & Cuddle bout and earn the CARE_TOUCH Cozy Stamp!
   */
  public registerQuickPat(zone: PetZone = 'head'): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.isFlyingState()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING' || this.state === 'FIREFLY_POUNCE') return false;
    if (this.state === 'UNDER_HIDE' || this.state === 'UNDER_PEEK') return false;
    const prevEvents = this.pendingEvents.length;
    this.applyPetting(zone, 0.28, 0.05);
    for (let i = prevEvents; i < this.pendingEvents.length; i++) {
      const t = this.pendingEvents[i].type;
      if (t === 'bond_xp_gained' || t === 'happy_satiated' || t === 'thought_fulfilled') return true;
    }
    return false;
  }

  public setTreatStimulus(treat: TreatStimulus | null): void {
    const nowHeld = Boolean(treat?.held);
    if (nowHeld && !this.treatWasHeld) {
      // Brief grace window when user first grabs a treat so it never vanishes on the grab frame
      this.treatHoldGrace = 0.4;
    }
    this.treatWasHeld = nowHeld;
    if (!treat || treat.held || !this.isTreatIgnored(treat)) {
      if (!treat || treat.held || (this.ignoredTreatPos && !this.isTreatIgnored(treat))) {
        this.ignoredTreatPos = null;
      }
    }
    if (this.isTreatIgnored(treat)) {
      this.activeTreat = null;
      return;
    }
    this.activeTreat = treat;
    if (!treat) {
      this.waitingForHeldTreat = false;
      this.seekingAirTreat = false;
      if (this.state === 'SEEK_TREAT' || this.state === 'AIR_FISH_INTERCEPT') {
        this.state = this.isFlyingSpecies() && this.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
        this.stateTimer = 0;
        this.pathQueue = [];
      }
      return;
    }
    if (
      treat &&
      this.state !== 'HAPPY_HOP' &&
      this.canEnterStimulus('treat', { allowFromHandPerch: true }) &&
      (treat.held || this.treatGiveUpCooldown <= 0)
    ) {
      this.wantNap = false;
      if (this.carryingBall) {
        this.dropBallHere();
      }
      // Mid-Air Fish Catch: tossed airborne fish triggers instant predictive 3D dive-intercept for flying species!
      if (this.isFlyingSpecies() && treat.type === 'fish' && treat.airborne && !treat.held) {
        if (this.state !== 'AIR_FISH_INTERCEPT') {
          if (this.perchedOnHand) {
            this.perchedOnHand = false;
            this.perchedHandSide = null;
            this.handPerchCooldown = 1.6;
            this.pendingEvents.push({ type: 'hand_perch_takeoff' });
          }
          this.currentSurfaceId = null;
          this.pathQueue = [];
          this.pendingHopTarget = null;
          this.seekingAirTreat = false;
          this.waitingForHeldTreat = false;
          this.boomerangPending = false;
          this.state = 'AIR_FISH_INTERCEPT';
          this.stateTimer = 0;
          this.resetStuckTracker();
          this.flapSoundTimer = 0.04;
          this.pendingEvents.push({ type: 'wing_flap', intensity: 1.0 });
          this.pendingEvents.push({ type: 'chirp', energy: 0.98 });
        }
        return;
      }
      if (this.perchedOnHand) {
        // Stay perched on player's hand while accepting treats held near its beak!
        return;
      }
      if (
        this.state !== 'SEEK_TREAT' &&
        this.state !== 'HOP_APPROACH' &&
        this.state !== 'AIR_FISH_INTERCEPT'
      ) {
        this.state = 'SEEK_TREAT';
        this.stateTimer = 0;
        this.waitingForHeldTreat = false;
        this.resetStuckTracker();
      }
    }
  }

  public setBallStimulus(ball: BallStimulus | null): void {
    if (!ball || !ball.active || ball.carried || !this.isBallIgnored(ball)) {
      if (!ball || !ball.active || ball.carried || (this.ignoredBallPos && !this.isBallIgnored(ball))) {
        this.ignoredBallPos = null;
      }
    }
    if (this.isBallIgnored(ball)) {
      this.activeBall = null;
      return;
    }
    this.activeBall = ball;
    if (!ball || !ball.active) {
      this.carryingBall = false;
      if (this.state === 'FETCH_CHASE' || this.state === 'FETCH_RETURN') {
        this.state = 'IDLE';
        this.stateTimer = 0;
        this.resetStuckTracker();
      }
      return;
    }

    if (
      !ball.carried &&
      !this.carryingBall &&
      this.ballDropCooldown <= 0 &&
      this.state !== 'HAPPY_HOP' &&
      this.canEnterStimulus('play_toy', { allowFromHandPerch: true })
    ) {
      if (this.perchedOnHand) {
        this.perchedOnHand = false;
        this.perchedHandSide = null;
        this.handPerchCooldown = 2.0;
        this.pendingEvents.push({ type: 'hand_perch_takeoff' });
      }
      this.wantNap = false;
      this.state = 'FETCH_CHASE';
      this.stateTimer = 0;
      this.resetStuckTracker();
    }
  }

  public setFireflyStimulus(firefly: FireflyStimulus | null): void {
    this.activeFirefly = firefly;
    if (!firefly || !firefly.active) {
      if (this.state === 'FIREFLY_STALK') {
        this.state = 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }

    if (this.fireflyGiveUpCooldown <= 0 && this.canEnterStimulus('play_toy') && !this.perchedOnHand) {
      this.wantNap = false;
      if (this.state !== 'FIREFLY_STALK') {
        this.state = 'FIREFLY_STALK';
        this.stateTimer = 0;
      }
    }
  }

  /**
   * Command the dino to playfully hop onto an elevated HopSurface (couch, coffee table, bed),
   * or hop back down to the floor if already perched on it!
   */
  public hopToSurface(area: RoomPlayArea, surfaceId: string, desiredLanding?: Vec2): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    // Grounded Gentle Giant: Baby Brachiosaurus stays on the floor and peeks OVER couches/tables instead!
    if (this.isBrachiosaurus()) {
      return this.peekOverTableOrCouch(area, { x: this.x, z: this.z + 1.0 }, surfaceId);
    }
    const surface = getHopSurfaceById(area, surfaceId);
    if (!surface || surface.launchPoints.length === 0) return false;

    const landing = desiredLanding
      ? clampToHopSurface(surface, desiredLanding.x, desiredLanding.z)
      : sampleHopSurfacePoint(surface, this.rng);

    // Flying species swoop gracefully straight up to perch on the couch/table!
    if (this.isFlyingSpecies()) {
      if (this.perchedOnHand) {
        this.perchedOnHand = false;
        this.perchedHandSide = null;
        this.handPerchCooldown = 1.6;
        this.pendingEvents.push({ type: 'hand_perch_takeoff' });
      }
      this.flyTarget = { x: landing.x, y: surface.surfaceY, z: landing.z };
      this.flyDestinationSurfaceId = surface.id;
      if (this.isFlyingState()) {
        this.state = 'FLY_TO_TARGET';
        this.stateTimer = 0;
      } else {
        this.startTakeoff('FLY_TO_TARGET');
      }
      return true;
    }

    // Already on this elevated surface: just walk right over to the landing point!
    if (this.currentSurfaceId === surface.id) {
      this.pathQueue = [landing];
      this.isRunning = false;
      this.state = 'APPROACH_PLAYER';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.7 });
      return true;
    }

    // Perched on a *different* surface: hop down first, then chain hopping up!
    if (this.currentSurfaceId !== null) {
      this.initiateHopDown(area, () => {
        this.hopToSurface(area, surfaceId, landing);
      });
      return true;
    }

    // On floor: run A* path to nearest launch point, then jump up onto the surface!
    const launch = nearestLaunchPoint(surface, this.x, this.z);
    this.pendingHopTarget = {
      surfaceId: surface.id,
      launchPoint: launch,
      landingPoint: landing,
    };
    this.hopLandingAction = null;
    this.pathQueue = findFloorPath(area, this.x, this.z, launch.x, launch.z);
    this.isRunning = Math.hypot(launch.x - this.x, launch.z - this.z) > 0.9;
    this.state = 'HOP_APPROACH';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
    return true;
  }

  public hopDownToFloor(area: RoomPlayArea, onLanded?: () => void): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.currentSurfaceId === null) {
      onLanded?.();
      return false;
    }
    this.initiateHopDown(area, onLanded ?? null);
    return true;
  }

  /**
   * Returns true when the dino is currently perched on an elevated furniture surface and a floor/off-surface
   * target (`ball`, `treat`, `melon`, `firefly`, `bubble`, or `player`) requires hopping down first!
   * Checks BOTH horizontal surface footprint AND vertical height so low ottomans (16–22 cm) and bouncing balls
   * ALWAYS trigger a clean hop-down instead of pacing along the obstacle edge!
   */
  private shouldHopDownForTarget(area: RoomPlayArea, tx: number, ty: number, tz: number): boolean {
    if (this.currentSurfaceId === null) return false;
    const surf = getHopSurfaceById(area, this.currentSurfaceId);
    if (!surf) return true;
    if (!isPointOnHopSurface(surf, tx, tz, 0.14)) return true;
    return ty < surf.surfaceY - 0.08;
  }

  private initiateHopDown(area: RoomPlayArea, onLanded: (() => void) | null, preferTarget?: Vec2): void {
    const surface = getHopSurfaceById(area, this.currentSurfaceId);
    if (!surface) {
      const safeLand = clampToPlayArea(
        area,
        preferTarget ? preferTarget.x : this.x,
        preferTarget ? preferTarget.z : this.z,
      );
      if (this.y > area.floorY + 0.08) {
        this.hopLandingAction = onLanded;
        this.beginParabolicJump(area, null, safeLand, 'down');
      } else {
        this.currentSurfaceId = null;
        this.y = area.floorY;
        onLanded?.();
      }
      return;
    }

    const landingFloor =
      surface.launchPoints.length > 0
        ? nearestLaunchPoint(
            surface,
            preferTarget ? preferTarget.x : this.x,
            preferTarget ? preferTarget.z : this.z,
          )
        : clampToPlayArea(
            area,
            preferTarget ? preferTarget.x : this.x,
            preferTarget ? preferTarget.z : this.z,
          );
    // Walk to the furniture edge closest to the chosen floor landing spot, then jump down!
    const edgePoint = clampToHopSurface(surface, landingFloor.x, landingFloor.z);
    this.hopLandingAction = onLanded;

    // If already near the jump-off edge, launch smoothly right away instead of stalling in HOP_APPROACH!
    if (Math.hypot(edgePoint.x - this.x, edgePoint.z - this.z) <= 0.26) {
      this.beginParabolicJump(area, null, landingFloor, 'down');
      return;
    }

    this.pendingHopTarget = {
      surfaceId: null,
      launchPoint: edgePoint,
      landingPoint: landingFloor,
    };
    this.pathQueue = [edgePoint];
    this.isRunning = false;
    this.state = 'HOP_APPROACH';
    this.stateTimer = 0;
    this.resetStuckTracker();
  }

  private beginParabolicJump(
    area: RoomPlayArea,
    targetSurface: HopSurface | null,
    landingPt: Vec2,
    direction: 'up' | 'down',
  ): void {
    this.hopIsNestTransition = false;
    this.hopStart = { x: this.x, y: this.y, z: this.z };
    const endY = targetSurface ? targetSurface.surfaceY : area.floorY;
    this.hopEnd = { x: landingPt.x, y: endY, z: landingPt.z };
    this.hopDestinationSurfaceId = targetSurface ? targetSurface.id : null;
    this.hopDuration = direction === 'up' ? 0.74 : 0.64;
    this.hopPeakExtra = direction === 'up' ? 0.24 : 0.16;
    this.state = direction === 'up' ? 'HOP_UP' : 'HOP_DOWN';
    this.stateTimer = 0;
    this.pendingHopTarget = null;
    this.pathQueue = [];
    this.yaw = Math.atan2(this.hopEnd.x - this.hopStart.x, this.hopEnd.z - this.hopStart.z);
    this.pendingEvents.push({
      type: 'hop_jump',
      direction,
      surfaceLabel: targetSurface?.label ?? 'floor',
    });
    this.pendingEvents.push({ type: 'chirp', energy: direction === 'up' ? 0.92 : 0.7 });
  }

  /**
   * Returns true when this dino is grounded inside the Cozy Floor Nest bed footprint
   * (used to seat sleeping/hatching dinos cleanly on the leaf cushion and trigger rim-clearing hops out).
   */
  public isInsideNestBed(area?: RoomPlayArea | null): boolean {
    if (
      this.isFlyingState() ||
      this.perchedOnHand ||
      this.currentSurfaceId !== null ||
      this.currentRoostId !== null ||
      this.state === 'WALL_CLINGING'
    ) {
      return false;
    }
    const nz = area?.nestZone;
    const cx = nz ? nz.x : this.nestX;
    const cz = nz ? nz.z : this.nestZ;
    const r = nz ? nz.radius - 0.02 : 0.34;
    const dx = this.x - cx;
    const dz = this.z - cz;
    return dx * dx + dz * dz < r * r;
  }

  /** True when this dino's assigned nap slot is inside the center nest bowl rather than the outer cuddle arc. */
  private isNapTargetInsideNest(area?: RoomPlayArea | null): boolean {
    const offR = Math.hypot(this.napOffsetX, this.napOffsetZ);
    const thresh = area?.nestZone ? area.nestZone.radius - 0.04 : 0.22;
    return offR < thresh;
  }

  /** Crisp parabolic mini-hop over the open front mossy rim into the cozy center leaf bed. */
  private beginNestHopIn(area: RoomPlayArea, landPt: Vec2, onLanded: () => void): void {
    this.hopIsNestTransition = true;
    this.hopStart = { x: this.x, y: this.y, z: this.z };
    this.hopEnd = { x: landPt.x, y: area.floorY + NEST_CUSHION_Y_OFFSET, z: landPt.z };
    this.hopDestinationSurfaceId = null;
    this.hopDuration = 0.5;
    this.hopPeakExtra = 0.14;
    this.hopLandingAction = onLanded;
    this.state = 'HOP_UP';
    this.stateTimer = 0;
    this.pendingHopTarget = null;
    this.pathQueue = [];
    this.isRunning = false;
    this.yaw = Math.atan2(this.hopEnd.x - this.hopStart.x, this.hopEnd.z - this.hopStart.z);
    this.pendingEvents.push({ type: 'hop_jump', direction: 'up', surfaceLabel: 'nest' });
    this.pendingEvents.push({ type: 'chirp', energy: 0.65 });
  }

  /** Crisp parabolic mini-hop out of the Cozy Floor Nest over the open front rim onto walkable floor. */
  private beginNestHopOut(
    area: RoomPlayArea,
    preferToward?: Vec2 | null,
    onLanded?: (() => void) | null,
  ): void {
    const fallbackZone = area.nestZone ?? {
      x: this.nestX,
      z: this.nestZ,
      radius: 0.42,
      entryDirX: 0,
      entryDirZ: 1,
    };
    const exitPt = getNestFrontEntryPoint(area, fallbackZone, 0.08, preferToward);
    this.hopIsNestTransition = true;
    this.hopStart = { x: this.x, y: this.y, z: this.z };
    this.hopEnd = { x: exitPt.x, y: area.floorY, z: exitPt.z };
    this.hopDestinationSurfaceId = null;
    this.hopDuration = 0.44;
    this.hopPeakExtra = 0.13;
    this.hopLandingAction = onLanded ?? null;
    this.state = 'HOP_DOWN';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.isRunning = false;
    this.yaw = Math.atan2(this.hopEnd.x - this.hopStart.x, this.hopEnd.z - this.hopStart.z);
    this.pendingEvents.push({ type: 'hop_jump', direction: 'down', surfaceLabel: 'floor' });
  }

  public isHeadingToSleep(): boolean {
    return this.state === 'SLEEPING' || this.wantNap || this.delayedReaction?.kind === 'yawn_nap';
  }

  public toggleNap(area?: RoomPlayArea): void {
    if (!this.isHatchedAndReady()) return;
    if (this.isMidJump()) {
      this.wantNap = true;
      this.hopLandingAction = () => {
        this.toggleNap(area);
      };
      return;
    }
    if (this.state === 'SLEEPING') {
      this.wantNap = false;
      this.activeTrick = 'yawn_stretch';
      this.activeTrickDuration = 1.92;
      this.clipNonce += 1;
      this.state = 'TRICK';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'trick_start', trick: 'yawn_stretch' });
      return;
    }
    this.wantNap = true;
    this.activeFirefly = null;
    this.activeTreat = null;
    this.waitingForHeldTreat = false;
    this.seekingAirTreat = false;
    this.activeBall = null;
    this.activeThermal = null;
    this.activeHoops = [];
    this.activeTreasure = null;
    this.activeMelon = null;
    this.activeFlowerRing = null;
    this.activeTugRope = null;
    this.carryingTugRope = false;
    this.tugIsBuddyPull = false;
    this.activeXylophone = null;
    this.activeBubble = null;
    this.activeSnowball = null;
    this.activeSnowman = null;
    this.activeHideoutId = null;
    this.carryingTreasure = false;
    this.carryingSnowballInTalons = false;
    this.boomerangPending = false;
    this.bubbleChaseFlying = false;
    this.xyloApproachFlying = false;
    this.snowmanSmashFlying = false;
    this.delayedReaction = null;
    this.chorusPendingTrick = null;
    this.pendingHopTarget = null;
    this.hopLandingAction = null;
    if (this.carryingBall) this.dropBallHere();
    this.resetStuckTracker();

    const targetX = this.nestX + this.napOffsetX;
    const targetZ = this.nestZ + this.napOffsetZ;
    const napInBowl = this.isNapTargetInsideNest(area);
    const resolveGroundNapGoal = (a?: RoomPlayArea): Vec2 => {
      if (!a) return { x: targetX, z: targetZ };
      if (napInBowl && a.nestZone) {
        return getNestFrontEntryPoint(a, a.nestZone, 0.06);
      }
      return clampToPlayArea(a, targetX, targetZ);
    };

    if (
      this.isFlyingSpecies() &&
      (this.isFlyingState() ||
        this.perchedOnHand ||
        this.state === 'WALL_CLINGING' ||
        this.currentRoostId !== null ||
        this.currentSurfaceId !== null)
    ) {
      if (this.perchedOnHand) {
        this.perchedOnHand = false;
        this.perchedHandSide = null;
        this.handPerchCooldown = 2.0;
        this.pendingEvents.push({ type: 'hand_perch_takeoff' });
      }
      this.currentRoostId = null;
      this.activeWallCling = null;
      this.currentSurfaceId = null;
      this.pathQueue = [];
      const flyGoal =
        !napInBowl && area ? clampToPlayArea(area, targetX, targetZ) : { x: targetX, z: targetZ };
      this.flyTarget = {
        x: flyGoal.x,
        y: area ? area.floorY + (napInBowl ? NEST_CUSHION_Y_OFFSET : 0) : this.y,
        z: flyGoal.z,
      };
      this.flyDestinationSurfaceId = null;
      if (this.isFlyingState()) {
        this.landToHand = false;
        this.state = 'FLY_TO_TARGET';
        this.stateTimer = 0;
      } else {
        this.startTakeoff('FLY_TO_TARGET');
      }
      return;
    }

    if (this.currentSurfaceId !== null && area) {
      // Hop down to floor first, then walk to Cozy Nest entrance / cuddle spot to sleep!
      this.initiateHopDown(area, () => {
        this.wantNap = true;
        const g = resolveGroundNapGoal(area);
        this.pathQueue = findFloorPath(area, this.x, this.z, g.x, g.z);
        this.isRunning = false;
        this.state = 'WANDER';
        this.stateTimer = 0;
      });
      return;
    }

    // If already standing right inside the cozy nest bowl, curl up right away without stepping out & back in!
    if (napInBowl && Math.hypot(this.x - targetX, this.z - targetZ) <= 0.24) {
      this.wantNap = false;
      this.pathQueue = [];
      this.isRunning = false;
      if (area) this.y = area.floorY + NEST_CUSHION_Y_OFFSET;
      this.state = 'SLEEPING';
      this.stateTimer = 0;
      this.zzzTimer = 0.8;
      return;
    }

    const groundGoal = resolveGroundNapGoal(area);
    this.pathQueue = area ? findFloorPath(area, this.x, this.z, groundGoal.x, groundGoal.z) : [groundGoal];
    this.isRunning = false;
    this.state = 'WANDER';
    this.stateTimer = 0;
  }

  /**
   * Gentle Bedtime Tuck-In soothe while napping in the Cozy Floor Nest:
   * boosts affection and cozy rest presence with a contented purr & `zZz` without waking the dino!
   */
  public sootheSleepingInNest(): boolean {
    if (!this.isHatchedAndReady() || this.state !== 'SLEEPING') return false;
    this.restPresenceSec += 2.2;
    this.moods.affection = Math.min(1, this.moods.affection + 0.16);
    this.moodThoughtCooldowns.affectionate = Math.max(this.moodThoughtCooldowns.affectionate, 60);
    this.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
    this.pendingEvents.push({ type: 'sleep_zzz' });
    return true;
  }

  /**
   * Diegetic Stamp Medallion Hint: tapping an unlit Daily Stamp on the 3D Cozy Floor Nest
   * makes the dino pop up the matching species-aware pictorial Thought Bubble!
   */
  public showStampHintBubble(pillar: BondPillar): ThoughtBubbleKind | null {
    if (!this.isHatchedAndReady()) return null;
    const sp = this.profile.speciesId;
    let kind: ThoughtBubbleKind;
    switch (pillar) {
      case 'CARE_TOUCH':
        kind = 'pet_heart';
        break;
      case 'FEED':
        kind =
          sp === 'ptero_mini'
            ? 'food_fish'
            : sp === 'trike_baby'
              ? 'food_fern'
              : sp === 'brachio_baby'
                ? 'food_leaves'
                : 'food_berry';
        break;
      case 'PLAY':
        kind =
          sp === 'ptero_mini'
            ? 'play_bubbles'
            : sp === 'trike_baby'
              ? 'play_melon'
              : sp === 'brachio_baby'
                ? 'play_ring'
                : 'play_ball';
        break;
      case 'EXPRESS':
        kind = 'trick_star';
        break;
      case 'COZY_SOCIAL':
        kind = 'sleep_moon';
        break;
    }
    this.activeThought = kind;
    this.thoughtSource = 'stamp_hint';
    this.thoughtVisibleTimer = 5.5;
    this.pendingEvents.push({ type: 'chirp', energy: 0.72 });
    return kind;
  }

  /**
   * Bi-directional Menu -> Dino anticipation: when a kid taps a toy or treat in the Dock
   * (or opens Dress-Up), the dino immediately perks up toward the camera with a happy chirp (<= 50 ms!).
   */
  public triggerMenuAnticipation(tool: string): void {
    if (!this.isHatchedAndReady()) return;
    if (this.state === 'SLEEPING') return;
    this.menuAnticipationTimer = 0.85;
    this.pendingEvents.push({ type: 'menu_anticipation', tool });
    if (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'HAND_PERCHED') {
      this.pendingEvents.push({ type: 'chirp', energy: 0.76 });
    }
  }

  /**
   * Optional gaze cue when a player holds a toy (ball, ring, melon, amber, snowball) preparing to throw,
   * so the dino eagerly tracks the held toy with its head and eyes!
   */
  public setHeldToyLookTarget(target: WorldPoint3 | null): void {
    if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.y) || !Number.isFinite(target.z)) {
      this.heldToyLookTarget = null;
      return;
    }
    if (!this.heldToyLookTarget) {
      this.heldToyLookTarget = { x: target.x, y: target.y, z: target.z };
    } else {
      this.heldToyLookTarget.x = target.x;
      this.heldToyLookTarget.y = target.y;
      this.heldToyLookTarget.z = target.z;
    }
  }

  /**
   * Celebratory / playful reaction to interactive Cozy Floor Nest events:
   * - `bloom`: trots near the nest & hops joyfully for a newly sprouted Lv 2–8 Nest Bloom
   * - `melody`: bobs happily to a 3-note Musical Toadstool melody
   * - `pond_peek`: trots over to peer curiously into the Lv 7 Wishing Pond
   * - `blossom_sneeze`: cute pollen sniff-sneeze when Lv 4 blossoms puff nearby
   */
  public reactToNestInteraction(
    kind: 'bloom' | 'melody' | 'pond_peek' | 'blossom_sneeze',
    area?: RoomPlayArea,
  ): void {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.state === 'SLEEPING') return;
    if (this.state === 'EATING' || this.state === 'SNEEZING' || this.state === 'FETCH_CHASE') return;

    if (kind === 'melody') {
      if (this.isFlyingState() || this.state === 'WALL_CLINGING') {
        this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
        return;
      }
      this.activeTrick = 'happy_dance';
      this.activeTrickDuration = 1.9;
      this.clipNonce += 1;
      this.state = 'TRICK';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'trick_start', trick: 'happy_dance' });
      return;
    }

    if (kind === 'blossom_sneeze') {
      if (this.isFlyingState() || this.state === 'WALL_CLINGING') return;
      this.clipNonce += 1;
      this.state = 'SNEEZING';
      this.stateTimer = 0;
      this.sneezeInhaled = false;
      this.sneezeBlasted = false;
      return;
    }

    if (kind === 'pond_peek') {
      const rawX = this.nestX + 0.48;
      const rawZ = this.nestZ + 0.36;
      const pt = area ? clampToPlayArea(area, rawX, rawZ) : { x: rawX, z: rawZ };
      const dist = Math.hypot(pt.x - this.x, pt.z - this.z);
      if (dist <= 0.42 || this.isFlyingState() || this.currentSurfaceId !== null) {
        if (!this.isFlyingState()) {
          this.activeTrick = 'curious_tilt';
          this.activeTrickDuration = 1.35;
          this.clipNonce += 1;
          this.state = 'TRICK';
          this.stateTimer = 0;
          this.pendingEvents.push({ type: 'trick_start', trick: 'curious_tilt' });
        }
        return;
      }
      this.approachGoalPos = { x: pt.x, z: pt.z };
      this.pathQueue = area ? findFloorPath(area, this.x, this.z, pt.x, pt.z) : [{ x: pt.x, z: pt.z }];
      this.isRunning = false;
      this.state = 'APPROACH_PLAYER';
      this.stateTimer = 0;
      return;
    }

    // kind === 'bloom': celebrate newly sprouted Nest Upgrade!
    const distToNest = Math.hypot(this.nestX - this.x, this.nestZ - this.z);
    if (distToNest <= 0.78 || this.isFlyingState() || this.currentSurfaceId !== null) {
      this.celebrateHop(false);
      return;
    }
    const ang = Math.atan2(this.z - this.nestZ, this.x - this.nestX);
    const rawGoalX = this.nestX + Math.cos(ang) * 0.56;
    const rawGoalZ = this.nestZ + Math.sin(ang) * 0.56;
    const goal = area ? clampToPlayArea(area, rawGoalX, rawGoalZ) : { x: rawGoalX, z: rawGoalZ };
    this.approachGoalPos = { x: goal.x, z: goal.z };
    this.pathQueue = area ? findFloorPath(area, this.x, this.z, goal.x, goal.z) : [{ x: goal.x, z: goal.z }];
    this.isRunning = true;
    this.state = 'APPROACH_PLAYER';
    this.stateTimer = 0;
  }

  public isUnderTableState(): boolean {
    return (
      this.state === 'UNDER_HIDE' ||
      this.state === 'UNDER_PEEK' ||
      this.state === 'HIDE_POUNCE_OUT' ||
      (this.state === 'HIDE_APPROACH' && this.hideApproachPhase === 'duck_under')
    );
  }

  /**
   * Checks whether any part of this grounded dino (center, snout, or tail) is currently beneath
   * a verified `HideoutSpot` or `openUnderneath` furniture tabletop, returning the lowest underside Y.
   */
  private getDinoOverheadCeilingY(area: RoomPlayArea): number | null {
    if (
      !this.isHatchedAndReady() ||
      this.isMidJump() ||
      this.isFlyingState() ||
      this.perchedOnHand ||
      this.currentSurfaceId !== null ||
      this.state === 'WALL_CLINGING'
    ) {
      return null;
    }

    const scale = getPetScale(this.profile);
    // Add a directional forward lookahead so a walking/running dino finishes ducking BEFORE its snout/hat
    // reaches a tabletop rim (while staying completely upright when walking parallel beside a table!).
    const moveLookahead = this.isRunning ? 0.18 : 0.12;
    const frontExtent =
      (this.isTriceratops() ? 0.28 : this.isFlyingSpecies() ? 0.19 : 0.16) * scale + moveLookahead;
    const backExtent = (this.isTriceratops() ? 0.31 : this.isFlyingSpecies() ? 0.14 : 0.24) * scale;
    const bodyPad = (this.isTriceratops() ? 0.11 : 0.09) * scale;

    let ceilY = getBodyOverheadClearanceY(area, this.x, this.z, this.yaw, frontExtent, backExtent, bodyPad);
    if (
      this.state === 'UNDER_HIDE' ||
      this.state === 'UNDER_PEEK' ||
      (this.state === 'HIDE_APPROACH' && this.hideApproachPhase === 'duck_under')
    ) {
      const activeHideout = getHideoutById(area, this.activeHideoutId);
      if (activeHideout && (ceilY === null || activeHideout.ceilingY < ceilY)) {
        ceilY = activeHideout.ceilingY;
      }
    }

    return ceilY !== null && ceilY > this.y + 0.04 ? ceilY : null;
  }

  /**
   * Sends a ground dino to scamper under a table/desk hideout, disappear beneath the tabletop,
   * and playfully lurk/peek out at you! Calling again while hidden triggers a joyful Peek-a-Boo pounce!
   */
  public hideUnderTable(area: RoomPlayArea, playerPos: Vec2, hideoutId?: string): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.isFlyingSpecies()) return false;
    // Grounded Gentle Giant: Baby Brachiosaurus peeks OVER tables & couches instead of hiding underneath!
    if (this.isBrachiosaurus()) {
      return this.peekOverTableOrCouch(area, playerPos);
    }
    if (this.state === 'EATING' || this.state === 'SNEEZING') return false;

    if (this.state === 'UNDER_HIDE' || this.state === 'UNDER_PEEK') {
      this.triggerPeekabooPounceOut(area);
      return true;
    }

    const hideouts = area.hideouts ?? [];
    if (hideouts.length === 0) return false;

    let target: HideoutSpot | null = hideoutId ? getHideoutById(area, hideoutId) : null;
    if (!target) {
      let bestDist = Infinity;
      for (const h of hideouts) {
        const d = Math.hypot(h.hideX - this.x, h.hideZ - this.z);
        if (d < bestDist) {
          bestDist = d;
          target = h;
        }
      }
    }
    if (!target || target.entryPoints.length === 0) return false;

    this.wantNap = false;
    if (this.currentSurfaceId !== null) {
      const targetId = target.id;
      this.initiateHopDown(area, () => {
        this.hideUnderTable(area, playerPos, targetId);
      });
      return true;
    }

    const entry = pickNearestHideoutEntry(target, this.x, this.z);
    this.activeHideoutId = target.id;
    this.hideEntryOut = { x: entry.outX, z: entry.outZ };
    this.hidePeekPos = { x: entry.peekX, z: entry.peekZ };
    this.hideSpotPos = { x: target.hideX, z: target.hideZ };
    this.hideApproachPhase = 'to_entry';
    this.pathQueue = findFloorPath(area, this.x, this.z, entry.outX, entry.outZ);
    this.isRunning = Math.hypot(entry.outX - this.x, entry.outZ - this.z) > 0.75;
    this.state = 'HIDE_APPROACH';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'chirp', energy: 0.78 });
    return true;
  }

  /** Springs playfully out from beneath the table in a Peek-a-Boo ambush pounce! */
  public triggerPeekabooPounceOut(area?: RoomPlayArea): boolean {
    if (this.state !== 'UNDER_HIDE' && this.state !== 'UNDER_PEEK') return false;
    const hideout = area ? getHideoutById(area, this.activeHideoutId) : null;
    if (hideout && hideout.entryPoints.length > 0) {
      const nearest = pickNearestHideoutEntry(hideout, this.x, this.z);
      this.hideEntryOut = { x: nearest.outX, z: nearest.outZ };
    }
    this.hidePounceStart = { x: this.x, z: this.z };
    this.hidePounceEnd = { x: this.hideEntryOut.x, z: this.hideEntryOut.z };
    this.hidePounceProgress = 0;
    this.hidePounceClearedEdge = false;
    this.clipNonce += 1;
    this.state = 'HIDE_POUNCE_OUT';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'chirp', energy: 0.96 });
    return true;
  }

  public beckonTo(area: RoomPlayArea, targetX: number, targetZ: number, targetY?: number): void {
    if (!this.isHatchedAndReady() || this.isMidJump()) return;
    if (this.state === 'EATING' || this.state === 'SNEEZING') return;
    this.wantNap = false;

    if (this.state === 'UNDER_HIDE' || this.state === 'UNDER_PEEK') {
      this.triggerPeekabooPounceOut(area);
      return;
    }

    // Check if the user tapped on a High-Altitude Roost (wall shelf, sofa back, tall cabinet > 0.72m!)
    if (this.isFlyingSpecies() && targetY !== undefined && targetY > area.floorY + 0.7) {
      const highRoost = findHighRoostAt(area, targetX, targetY, targetZ, 0.16);
      if (highRoost) {
        this.commandHighRoost(area, highRoost.id, { x: targetX, z: targetZ });
        return;
      }
      const nearWall = findNearestWallCling(area, targetX, targetY, targetZ, 0.95);
      if (nearWall) {
        this.commandWallCling(area, {
          ...nearWall,
          y: Math.max(area.floorY + 1.15, Math.min(area.floorY + 2.05, targetY)),
        });
        return;
      }
    }

    // Check if the user tapped on an elevated HopSurface (e.g. sofa or coffee table!)
    const elevatedClick = targetY !== undefined && targetY > area.floorY + 0.16;
    const hitSurface = elevatedClick ? findHopSurfaceAt(area, targetX, targetZ, 0.08) : null;
    if (hitSurface) {
      this.hopToSurface(area, hitSurface.id, { x: targetX, z: targetZ });
      return;
    }

    const safeFloor = clampToPlayArea(area, targetX, targetZ);

    // Flying species take wing and fly directly to beckoned spots (unless already right next to it on the floor)!
    if (this.isFlyingSpecies()) {
      const dist = Math.hypot(safeFloor.x - this.x, safeFloor.z - this.z);
      if (dist < 0.24 && !this.isFlyingState() && !this.perchedOnHand && this.currentSurfaceId === null) {
        this.celebrateHop();
        return;
      }
      if (this.perchedOnHand) {
        this.perchedOnHand = false;
        this.perchedHandSide = null;
        this.handPerchCooldown = 1.6;
        this.pendingEvents.push({ type: 'hand_perch_takeoff' });
      }
      this.flyTarget = { x: safeFloor.x, y: area.floorY, z: safeFloor.z };
      this.flyDestinationSurfaceId = null;
      if (this.isFlyingState()) {
        this.state = 'FLY_TO_TARGET';
        this.stateTimer = 0;
        this.pendingEvents.push({ type: 'chirp', energy: 0.8 });
      } else {
        this.startTakeoff('FLY_TO_TARGET');
      }
      return;
    }

    // User tapped on the floor: if currently perched on couch/table, hop down on the side facing the tap!
    if (this.currentSurfaceId !== null) {
      this.initiateHopDown(
        area,
        () => {
          this.beckonTo(area, safeFloor.x, safeFloor.z, area.floorY);
        },
        safeFloor,
      );
      return;
    }

    const dist = Math.hypot(safeFloor.x - this.x, safeFloor.z - this.z);
    if (dist < 0.22) {
      this.celebrateHop();
      return;
    }
    this.approachGoalPos = { x: safeFloor.x, z: safeFloor.z };
    const pathRes = findFloorPathDetailed(area, this.x, this.z, safeFloor.x, safeFloor.z);
    this.pathQueue = pathRes.path;
    this.lastPathReachable = pathRes.reachable;
    this.isRunning = dist > 1.1;
    this.state = 'APPROACH_PLAYER';
    this.stateTimer = 0;
    this.resetStuckTracker();
    this.pendingEvents.push({ type: 'chirp', energy: 0.75 });
  }

  public celebrateHop(awardBond = true): void {
    if (!this.isHatchedAndReady() || this.isMidJump()) return;
    if (this.state === 'UNDER_HIDE' || this.state === 'UNDER_PEEK') {
      this.triggerPeekabooPounceOut();
      return;
    }
    this.wantNap = false;
    this.clipNonce += 1;
    this.state = 'HAPPY_HOP';
    this.stateTimer = 0;
    this.pathQueue = [];
    if (awardBond) {
      this.grantBond(10, 'trick');
    }
    this.pendingEvents.push({ type: 'happy_hop' });
    this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
  }

  public performTrick(trickId: TrickId, awardXp = true): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (!this.profile.unlockedTricks.includes(trickId)) return false;
    const meta = TRICK_CATALOG.find((t) => t.id === trickId);
    if (!meta) return false;

    this.wantNap = false;
    this.activeTrick = trickId;
    this.activeTrickDuration = meta.durationSec;
    this.trickClipOverride = null;
    this.highFiveConnectedThisTrick = false;
    // Bond Lv 5 signature combo celebration: Spin chains right into Tiny Rawr on ground dinos!
    this.queuedComboTrick =
      awardXp &&
      this.profile.bondLevel >= 5 &&
      trickId === 'trick_spin' &&
      this.profile.unlockedTricks.includes('trick_rawr')
        ? 'trick_rawr'
        : null;
    this.clipNonce += 1;
    this.state = 'TRICK';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.resetStuckTracker();
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.15);
    if (awardXp) {
      if (trickId === 'trick_serenade') {
        this.grantBond(15, 'serenade', { milestoneTrigger: 'first_melody_maker' });
      } else {
        this.grantBond(12, 'trick');
      }
    }
    this.pendingEvents.push({ type: 'trick_start', trick: trickId });
    return true;
  }

  private pickSurpriseEmote(perched: boolean, distToPlayer: number): SurpriseEmoteId {
    const allowed = SURPRISE_EMOTE_CATALOG.filter((m) => !perched || m.allowWhilePerched);
    const nonRepeat = allowed.filter((m) => m.id !== this.lastSurpriseEmote);
    const pool = nonRepeat.length > 0 ? nonRepeat : allowed;
    // Gentle friendly boost to waving hello when standing close to the kid!
    if (distToPlayer < 2.2 && pool.some((m) => m.id === 'wave_hello') && this.rng() < 0.36) {
      return 'wave_hello';
    }
    return pool[Math.floor(this.rng() * pool.length)].id;
  }

  /**
   * Plays one of the rare spontaneous surprise animations (friendly wave, goofy wiggle dance,
   * playful bow, or tail chase). Resets the generous surprise cooldown so moments stay special!
   */
  public triggerSurpriseEmote(emoteOverride?: SurpriseEmoteId, distToPlayer = 1.6): boolean {
    if (
      !this.isHatchedAndReady() ||
      this.isMidJump() ||
      this.isFlyingState() ||
      this.state === 'SLEEPING' ||
      this.state === 'WALL_CLINGING'
    ) {
      return false;
    }
    const perched = this.perchedOnHand || this.currentRoostId !== null;
    const chosenId = emoteOverride ?? this.pickSurpriseEmote(perched, distToPlayer);
    const meta = SURPRISE_EMOTE_CATALOG.find((m) => m.id === chosenId);
    if (!meta) return false;
    if (perched && !meta.allowWhilePerched) {
      const fallback = this.pickSurpriseEmote(true, distToPlayer);
      return this.triggerSurpriseEmote(fallback, distToPlayer);
    }

    this.wantNap = false;
    this.activeSurprise = meta.id;
    this.lastSurpriseEmote = meta.id;
    this.activeSurpriseDuration = meta.durationSec;
    this.surpriseCooldown =
      SURPRISE_EMOTE_TIMING.cooldownMinSec + this.rng() * SURPRISE_EMOTE_TIMING.cooldownRangeSec;
    this.clipNonce += 1;
    this.state = 'SURPRISE_EMOTE';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.resetStuckTracker();
    this.pendingEvents.push({ type: 'surprise_emote', emote: meta.id });
    return true;
  }

  public getSurpriseCooldownRemaining(): number {
    return this.surpriseCooldown;
  }

  private pickWelcomeGiftKind(): WelcomeGiftKind {
    if (this.profile.speciesId === 'ptero_mini') return 'sky_feather';
    if (this.profile.speciesId === 'trike_baby') return 'meadow_blossom';
    if (this.profile.speciesId === 'brachio_baby') return 'cloud_blossom';
    const roll = this.rng();
    if (roll < 0.45) return 'star_pebble';
    if (roll < 0.78) return 'meadow_blossom';
    return 'sky_feather';
  }

  /**
   * Triggers Lv 7+ Welcome-Home Gift Bringer delivery immediately (or queues if returning).
   * The dino trots or swoops up to the player carrying a sparkling gift and drops it at their feet!
   */
  public triggerWelcomeGift(area?: RoomPlayArea, playerPos?: Vec2): boolean {
    if (!this.isHatchedAndReady() || !isGiftBringerUnlocked(this.profile.bondLevel)) return false;
    this.pendingWelcomeGift = false;
    this.welcomeGiftKind = this.pickWelcomeGiftKind();
    this.wantNap = false;
    this.carryingBall = false;
    this.carryingTreasure = false;
    this.currentSurfaceId = null;
    this.currentRoostId = null;
    this.activeWallCling = null;
    this.giftBringFlying = this.isFlyingSpecies();
    this.state = 'GIFT_BRING';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.resetStuckTracker();
    if (area && playerPos && !this.giftBringFlying) {
      const target = clampToPlayArea(area, playerPos.x, playerPos.z);
      this.pathQueue = findFloorPath(area, this.x, this.z, target.x, target.z);
    }
    this.pendingEvents.push({ type: 'welcome_gift_start', giftKind: this.welcomeGiftKind });
    return true;
  }

  /** Feeds the active Lv 8 Floor Mini-Xylophone stimulus so calm dinos trot/swoop over to play! */
  public setXylophoneStimulus(xylo: XylophoneStimulus | null): void {
    this.activeXylophone = xylo && xylo.active ? xylo : null;
    if (!this.activeXylophone && (this.state === 'XYLOPHONE_APPROACH' || this.state === 'XYLOPHONE_PLAY')) {
      this.state = this.isFlyingSpecies() && this.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
      this.stateTimer = 0;
      this.pathQueue = [];
    }
  }

  /** Directly invites this dino to trot or swoop over and play a melody on the Floor Mini-Xylophone! */
  public inviteToXylophone(xylo: XylophoneStimulus, area: RoomPlayArea): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.perchedOnHand) return false;
    if (
      this.state === 'EATING' ||
      this.state === 'SNEEZING' ||
      this.state === 'SEEK_TREAT' ||
      this.state === 'GIFT_BRING'
    ) {
      return false;
    }
    this.activeXylophone = xylo;
    this.xylophoneCooldown = 0;
    this.wantNap = false;
    this.xyloApproachFlying = this.isFlyingSpecies();
    this.state = 'XYLOPHONE_APPROACH';
    this.stateTimer = 0;
    this.resetStuckTracker();
    const standDist = 0.28;
    const standX = xylo.x + Math.sin(xylo.yaw) * standDist;
    const standZ = xylo.z + Math.cos(xylo.yaw) * standDist;
    const goal = clampToPlayArea(area, standX, standZ);
    this.pathQueue = this.xyloApproachFlying ? [] : findFloorPath(area, this.x, this.z, goal.x, goal.z);
    return true;
  }

  /**
   * Bond Lv 4+ Interactive 3D High-Five:
   * While the dino is performing `trick_highfive`, touching near its raised paw/head
   * completes the high-five with a celebratory slap, golden hearts, and bonus XP!
   */
  public tryCompleteHighFive(worldPoint?: WorldPoint3): boolean {
    if (this.state !== 'TRICK' || this.activeTrick !== 'trick_highfive') return false;
    if (this.highFiveConnectedThisTrick) return false;
    if (worldPoint) {
      const scale = getPetScale(this.profile);
      const pawY = this.y + 0.24 * scale;
      const dist = Math.hypot(worldPoint.x - this.x, worldPoint.y - pawY, worldPoint.z - this.z);
      if (dist > 0.36 * Math.max(0.85, scale)) return false;
    }
    this.highFiveConnectedThisTrick = true;
    this.moods.affection = Math.min(1, this.moods.affection + 0.22);
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.16);
    this.grantBond(14, 'trick', { bypassModifiers: true, milestoneTrigger: 'first_signature_triumph' });
    const scale = getPetScale(this.profile);
    this.pendingEvents.push({
      type: 'high_five_connect',
      x: this.x + Math.sin(this.yaw) * 0.12 * scale,
      y: this.y + 0.26 * scale,
      z: this.z + Math.cos(this.yaw) * 0.12 * scale,
    });
    return true;
  }

  public isAwaitingHighFive(): boolean {
    return (
      this.state === 'TRICK' && this.activeTrick === 'trick_highfive' && !this.highFiveConnectedThisTrick
    );
  }

  public cycleAndPerformTrick(): TrickId | null {
    const unlocked = this.profile.unlockedTricks as TrickId[];
    if (unlocked.length === 0) {
      this.celebrateHop();
      return null;
    }
    const pick = unlocked[this.trickCycleIdx % unlocked.length];
    this.trickCycleIdx = (this.trickCycleIdx + 1) % unlocked.length;
    this.performTrick(pick);
    return pick;
  }

  public drainEvents(): BrainEvent[] {
    if (this.pendingEvents.length === 0) return [];
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  /**
   * Feeds the best reachable floating Soap Bubble target for this species.
   * Ground dinos chase low bubbles (T-Rex leap-snaps, Triceratops horn-boops);
   * flying Pterodactyls take wing and swoop through ceiling bubbles!
   */
  /** True while performing a coordinated Playdate choreography that ambient toys should not hijack. */
  public isInCoordinatedPlaydateState(): boolean {
    return (
      this.state === 'BUDDY_SPAR' ||
      this.state === 'BUDDY_SKY_BOOP' ||
      this.state === 'BUDDY_FLYBY' ||
      this.state === 'BUDDY_PASS' ||
      this.state === 'BUDDY_BAND_JAM' ||
      this.state === 'BUDDY_GATHER_POSE' ||
      this.state === 'BUDDY_FAREWELL'
    );
  }

  public isBallDropCoolingDown(): boolean {
    return this.ballDropCooldown > 0;
  }

  /** True if this dino is currently eligible to start chasing a newly available Soap Bubble. */
  public canStartBubbleChase(): boolean {
    return this.bubbleGiveUpCooldown <= 0 && this.canEnterStimulus('ambient');
  }

  /** True if main.ts should query BubbleSim for a target (either actively chasing or ready to start). */
  public canTrackOrChaseBubble(): boolean {
    return this.state === 'BUBBLE_CHASE' || this.canStartBubbleChase();
  }

  public setBubbleStimulus(target: BubbleTarget | null): void {
    // Never chase bubbles puffed by this same species (defense-in-depth against self-puff loops!)
    const safeTarget = target && target.spawnedBy === this.profile.speciesId ? null : target;
    this.activeBubble = safeTarget;
    if (!safeTarget) {
      if (this.state === 'BUBBLE_CHASE') {
        this.state = this.isFlyingSpecies() && this.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
        this.stateTimer = 0;
        this.pathQueue = [];
      }
      return;
    }
    if (!this.canStartBubbleChase()) return;

    this.wantNap = false;
    if (this.isFlyingSpecies()) {
      this.bubbleChaseFlying = true;
      if (this.isFlyingState()) {
        this.state = 'BUBBLE_CHASE';
        this.stateTimer = 0;
      } else {
        this.startTakeoff('BUBBLE_CHASE');
      }
      return;
    }

    this.bubbleChaseFlying = false;
    this.state = 'BUBBLE_CHASE';
    this.stateTimer = 0;
    this.repathTimer = 0;
  }

  public isCalmForPlaydate(): boolean {
    return (
      this.isHatchedAndReady() &&
      (this.state === 'IDLE' ||
        this.state === 'WANDER' ||
        this.state === 'HIGH_ROOSTED' ||
        this.state === 'BUDDY_CHEER' ||
        this.state === 'BUDDY_PARADE')
    );
  }

  public isCalmForPairChemistry(): boolean {
    return (
      this.isHatchedAndReady() &&
      (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'HIGH_ROOSTED')
    );
  }

  public setNapOffset(offsetX: number, offsetZ: number): void {
    this.napOffsetX = offsetX;
    this.napOffsetZ = offsetZ;
  }

  public startBuddyGreet(
    partnerId: SpeciesId,
    partnerX: number,
    partnerZ: number,
    durationSec = 1.88,
    awardXp = true,
    partnerY?: number,
  ): boolean {
    if (!this.isCalmForPlaydate() || this.isMidJump() || this.perchedOnHand || this.isFlyingState()) {
      return false;
    }
    this.wantNap = false;
    this.buddyPartnerId = partnerId;
    this.buddyTargetX = partnerX;
    this.buddyTargetZ = partnerZ;
    this.buddyDuration = durationSec;
    this.buddyChirpSent = false;
    this.buddyClip = 'buddy_boop';
    this.buddyLookTarget = {
      x: partnerX,
      y: (partnerY ?? this.y) + getSpeciesConfig(partnerId).baseHeightMeters * 0.72,
      z: partnerZ,
    };
    this.clipNonce += 1;
    this.state = 'BUDDY_GREET';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.activeThought = 'buddy_hi';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = Math.min(2.2, durationSec);
    this.moods.affection = Math.min(1, this.moods.affection + 0.12);
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.1);
    if (awardXp) {
      this.grantBond(6, 'playdate');
    }
    return true;
  }

  public startBuddyPlay(targetX: number, targetZ: number, area: RoomPlayArea, durationSec = 2.8): boolean {
    if (!this.isCalmForPlaydate() || this.isMidJump() || this.perchedOnHand) return false;
    if (this.currentSurfaceId !== null || this.isFlyingSpecies()) return false;
    const safe = clampToPlayArea(area, targetX, targetZ);
    this.wantNap = false;
    this.buddyTargetX = safe.x;
    this.buddyTargetZ = safe.z;
    this.buddyLookTarget = null;
    this.buddyDuration = durationSec;
    this.pathQueue = findFloorPath(area, this.x, this.z, safe.x, safe.z);
    this.isRunning = true;
    this.state = 'BUDDY_PLAY';
    this.stateTimer = 0;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.12);
    return true;
  }

  /**
   * Pillar 1.1 — T-Rex ↔ Triceratops friendly Play-Spar Duel!
   * Phase 0: Prep (Trike spar_paw / Rex stalk_crouch) -> Phase 1: Dash & Boop -> Phase 2: Giggle Hop!
   */
  public startBuddySpar(
    partnerId: SpeciesId,
    partnerX: number,
    partnerZ: number,
    area: RoomPlayArea,
  ): boolean {
    if (!this.isCalmForPairChemistry() || this.isMidJump() || this.perchedOnHand) return false;
    if (this.isFlyingSpecies() || this.currentSurfaceId !== null) return false;
    this.wantNap = false;
    this.delayedReaction = null;
    this.buddyPartnerId = partnerId;
    this.buddyTargetX = partnerX;
    this.buddyTargetZ = partnerZ;
    const mid = clampToPlayArea(area, (this.x + partnerX) * 0.5, (this.z + partnerZ) * 0.5);
    this.buddySparMidX = mid.x;
    this.buddySparMidZ = mid.z;
    this.buddySparPhase = 0;
    this.buddySparBoopSent = false;
    this.buddyLookTarget = {
      x: partnerX,
      y: this.y + getSpeciesConfig(partnerId).baseHeightMeters * 0.72,
      z: partnerZ,
    };
    this.pathQueue = [];
    this.clipNonce += 1;
    this.state = 'BUDDY_SPAR';
    this.stateTimer = 0;
    this.activeThought = 'buddy_spar';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 2.6;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.16);
    this.moods.affection = Math.min(1, this.moods.affection + 0.1);
    if (this.isTriceratops()) {
      this.pendingEvents.push({ type: 'spar_paw_scrape' });
    } else {
      this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
    }
    return true;
  }

  /**
   * Pillar 1.2 — Mini Pterodactyl low overhead flyby swoop teasing a ground buddy!
   */
  public startBuddyFlyby(
    partnerId: SpeciesId,
    overX: number,
    overZ: number,
    exitX: number,
    exitZ: number,
    area: RoomPlayArea,
  ): boolean {
    if (!this.isFlyingSpecies() || !this.isHatchedAndReady() || this.perchedOnHand) return false;
    if (
      this.state !== 'FLY_PATROL' &&
      this.state !== 'IDLE' &&
      this.state !== 'WANDER' &&
      this.state !== 'HIGH_ROOSTED'
    ) {
      return false;
    }
    this.wantNap = false;
    this.delayedReaction = null;
    this.buddyPartnerId = partnerId;
    const safeOver = clampToPlayArea(area, overX, overZ);
    const safeExit = clampToPlayArea(area, exitX, exitZ);
    this.buddyFlybyOver = { x: safeOver.x, y: area.floorY + 0.72, z: safeOver.z };
    this.buddyFlybyExit = { x: safeExit.x, y: area.floorY + 1.05, z: safeExit.z };
    this.buddyFlybyPassedOver = false;
    this.buddyFlybyTurboActive = false;
    this.activeThought = 'buddy_hi';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 2.4;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.15);
    if (this.isFlyingState()) {
      this.state = 'BUDDY_FLYBY';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.94 });
    } else {
      this.startTakeoff('BUDDY_FLYBY');
    }
    return true;
  }

  /**
   * Ground buddy chases underneath a low-swooping Mini Pterodactyl while gazing skyward!
   */
  public startBuddyShadowChase(
    partnerId: SpeciesId,
    targetX: number,
    targetZ: number,
    targetY: number,
    area: RoomPlayArea,
    durationSec = 3.2,
  ): boolean {
    const ok = this.startBuddyPlay(targetX, targetZ, area, durationSec);
    if (!ok) return false;
    this.buddyPartnerId = partnerId;
    this.buddyLookTarget = { x: targetX, y: targetY, z: targetZ };
    this.activeThought = 'buddy_hi';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 2.4;
    this.grantBond(8, 'playdate');
    return true;
  }

  public updateBuddyLookTarget(x: number, y: number, z: number): void {
    this.buddyLookTarget = { x, y, z };
  }

  /**
   * Pillar 1.3 — Melon Bowling Cheer Squad: watches Trike line up and bowl!
   */
  public startBuddyCheer(
    targetX: number,
    targetZ: number,
    durationSec = 4.2,
    partnerId?: SpeciesId,
  ): boolean {
    if (!this.isCalmForPairChemistry() || this.isMidJump() || this.perchedOnHand) return false;
    if (this.isFlyingSpecies()) return false;
    this.wantNap = false;
    this.buddyTargetX = targetX;
    this.buddyTargetZ = targetZ;
    this.buddyDuration = durationSec;
    this.buddyCheerClip = 'buddy_cheer';
    const lookY = partnerId ? this.y + getSpeciesConfig(partnerId).baseHeightMeters * 0.72 : this.y + 0.24;
    this.buddyLookTarget = { x: targetX, y: lookY, z: targetZ };
    this.pathQueue = [];
    this.clipNonce += 1;
    this.state = 'BUDDY_CHEER';
    this.stateTimer = 0;
    this.moods.curiosity = Math.min(1, this.moods.curiosity + 0.12);
    return true;
  }

  /**
   * Pillar 2.1 — Follow-the-Leader Parade (Conga Line / Ptero aerial escort)!
   */
  public startBuddyParade(targetX: number, targetZ: number, area: RoomPlayArea, durationSec = 4.5): boolean {
    if (
      (!this.isCalmForPlaydate() && this.state !== 'FLY_PATROL') ||
      this.isMidJump() ||
      this.perchedOnHand
    ) {
      return false;
    }
    if (this.currentSurfaceId !== null) return false;
    const safe = clampToPlayArea(area, targetX, targetZ);
    this.wantNap = false;
    this.buddyTargetX = safe.x;
    this.buddyTargetZ = safe.z;
    this.buddyDuration = durationSec;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.08);
    if (this.isFlyingSpecies()) {
      this.buddyParadeFlying = true;
      this.buddyParadeFlyTarget = { x: safe.x, y: area.floorY + 1.05, z: safe.z };
      if (this.isFlyingState()) {
        this.state = 'BUDDY_PARADE';
        this.stateTimer = 0;
      } else {
        this.startTakeoff('BUDDY_PARADE');
      }
      return true;
    }
    this.buddyParadeFlying = false;
    this.pathQueue = findFloorPath(area, this.x, this.z, safe.x, safe.z);
    this.isRunning = false;
    this.state = 'BUDDY_PARADE';
    this.stateTimer = 0;
    return true;
  }

  public updateBuddyParadeTarget(targetX: number, targetZ: number, area: RoomPlayArea): void {
    if (this.state !== 'BUDDY_PARADE') return;
    const safe = clampToPlayArea(area, targetX, targetZ);
    this.buddyTargetX = safe.x;
    this.buddyTargetZ = safe.z;
    if (this.buddyParadeFlying) {
      this.buddyParadeFlyTarget = { x: safe.x, y: area.floorY + 1.05, z: safe.z };
    } else if (this.repathTimer <= 0) {
      this.repathTimer = 0.45;
      this.pathQueue = findFloorPath(area, this.x, this.z, safe.x, safe.z);
    }
  }

  /**
   * Pillar 3.2 — Gather Herd & Group Pose Mode!
   * Moves ground dinos into front semicircle spots and flies Ptero into a centered aerial pose.
   */
  public startBuddyGatherPose(
    slotX: number,
    slotY: number,
    slotZ: number,
    faceX: number,
    faceZ: number,
    area: RoomPlayArea,
    holdDurationSec = 6.5,
  ): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING') return false;
    this.wantNap = false;
    this.delayedReaction = null;
    this.chorusPendingTrick = null;
    this.activeFirefly = null;
    this.perchedOnHand = false;
    this.perchedHandSide = null;
    this.activeWallCling = null;
    this.currentRoostId = null;
    if (this.carryingBall) this.dropBallHere();

    const safe = clampToPlayArea(area, slotX, slotZ);
    this.gatherPoseSlot = { x: safe.x, y: slotY, z: safe.z };
    this.gatherFaceX = faceX;
    this.gatherFaceZ = faceZ;
    this.gatherArrived = false;
    this.gatherHoldTimer = 0;
    this.gatherHoldDuration = holdDurationSec;
    this.gatherWaveEmote = null;
    this.gatherWaveDelay = 0;
    this.gatherWaveActive = false;
    this.activeThought = 'buddy_party';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 3.2;

    if (this.isFlyingSpecies()) {
      this.gatherFlying = true;
      if (this.isFlyingState()) {
        this.state = 'BUDDY_GATHER_POSE';
        this.stateTimer = 0;
      } else {
        this.startTakeoff('BUDDY_GATHER_POSE');
      }
      return true;
    }

    this.gatherFlying = false;
    if (this.currentSurfaceId !== null) {
      this.initiateHopDown(area, () => {
        this.pathQueue = findFloorPath(area, this.x, this.z, safe.x, safe.z);
        this.isRunning = true;
        this.state = 'BUDDY_GATHER_POSE';
        this.stateTimer = 0;
      });
      return true;
    }

    this.pathQueue = findFloorPath(area, this.x, this.z, safe.x, safe.z);
    this.isRunning = true;
    this.state = 'BUDDY_GATHER_POSE';
    this.stateTimer = 0;
    return true;
  }

  public isGatherPoseArrived(): boolean {
    return this.state === 'BUDDY_GATHER_POSE' && this.gatherArrived;
  }

  public isHeadingToGatherPose(): boolean {
    return (
      this.state === 'BUDDY_GATHER_POSE' ||
      (this.state === 'TAKEOFF' && this.takeoffNextState === 'BUDDY_GATHER_POSE')
    );
  }

  public triggerGatherPoseWave(emote: 'photo_pose' | 'happy_dance' | 'curious_tilt', delaySec = 0): boolean {
    if (this.state !== 'BUDDY_GATHER_POSE' || !this.gatherArrived) return false;
    this.gatherWaveEmote = emote;
    this.gatherWaveDelay = Math.max(0, delaySec);
    this.gatherWaveActive = false;
    this.gatherWaveElapsed = 0;
    return true;
  }

  /**
   * Slow-Pet Lullaby (inspired by E7 Slow Light): calm, steady petting (< ~0.42 m/s or gentle hold)
   * builds up a warm soothing rhythm that curls the dino (and huddled Playdate buddies) into a Cozy Nap!
   */
  private updateSlowPetLullaby(dt: number, strokeTravelM: number): void {
    if (this.slowPetCooldown > 0) return;
    const speed = dt > 1e-4 ? strokeTravelM / dt : 0;
    if (speed <= 0.45) {
      this.slowPetSec = Math.min(2.7, this.slowPetSec + dt);
      this.slowPetHumTimer -= dt;
      if (this.slowPetSec >= 0.9 && this.slowPetHumTimer <= 0) {
        this.slowPetHumTimer = 0.95;
        this.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
      }
      if (this.slowPetSec >= 2.6) {
        this.slowPetSec = 0;
        this.slowPetCooldown = 14.0;
        this.pendingEvents.push({
          type: 'slow_pet_lullaby',
          x: this.x,
          y: this.y + 0.28 * getPetScale(this.profile),
          z: this.z,
        });
      }
    } else if (speed > 0.72) {
      this.slowPetSec = Math.max(0, this.slowPetSec - dt * 1.2);
    }
  }

  /**
   * Playdate 2.0 — Dino Pass-Around Fetch: after catching the Fetch Ball, telegraphs (>= 350ms)
   * looking at a buddy and launches a species-styled pass toward them!
   */
  public startBuddyPass(receiverId: SpeciesId, targetX: number, targetZ: number): boolean {
    if (!this.isHatchedAndReady() || !this.carryingBall) return false;
    this.buddyPassReceiverId = receiverId;
    this.buddyPassTargetX = targetX;
    this.buddyPassTargetZ = targetZ;
    this.buddyPassSent = false;
    this.buddyLookTarget = {
      x: targetX,
      y: this.y + getSpeciesConfig(receiverId).baseHeightMeters * 0.72,
      z: targetZ,
    };
    this.pathQueue = [];
    this.clipNonce += 1;
    this.state = 'BUDDY_PASS';
    this.stateTimer = 0;
    this.activeThought = 'buddy_pass';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 1.6;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.14);
    this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
    return true;
  }

  /**
   * Playdate 2.0 — Group Cuddle Chain: trots beside a petted buddy and leans in for multi-dino petting!
   */
  public startBuddyCuddleJoin(
    partnerId: SpeciesId,
    slotX: number,
    slotZ: number,
    lookX: number,
    lookZ: number,
    area: RoomPlayArea,
    durationSec = 4.6,
  ): boolean {
    if (!this.isCalmForPlaydate() || this.isMidJump() || this.perchedOnHand) return false;
    if (this.isFlyingSpecies() || this.currentSurfaceId !== null) return false;
    const safe = clampToPlayArea(area, slotX, slotZ);
    this.wantNap = false;
    this.buddyPartnerId = partnerId;
    this.buddyTargetX = safe.x;
    this.buddyTargetZ = safe.z;
    this.buddyCuddleLookX = lookX;
    this.buddyCuddleLookZ = lookZ;
    this.buddyCuddleArrived = Math.hypot(safe.x - this.x, safe.z - this.z) <= 0.24;
    this.buddyDuration = durationSec;
    this.buddyLookTarget = {
      x: lookX,
      y: this.y + getSpeciesConfig(partnerId).baseHeightMeters * 0.72,
      z: lookZ,
    };
    this.pathQueue = this.buddyCuddleArrived ? [] : findFloorPath(area, this.x, this.z, safe.x, safe.z);
    this.isRunning = false;
    this.clipNonce += 1;
    this.state = 'BUDDY_CUDDLE_JOIN';
    this.stateTimer = 0;
    this.activeThought = 'pet_heart';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 2.6;
    this.moods.affection = Math.min(1, this.moods.affection + 0.14);
    return true;
  }

  /**
   * Playdate 2.0 — Player-Conducted Dino Band Jam: gathers buddies into a musical arc facing the tambourine!
   */
  public startBuddyBandJam(
    slotX: number,
    slotY: number,
    slotZ: number,
    faceX: number,
    faceZ: number,
    area: RoomPlayArea,
    durationSec = 12.0,
  ): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING') return false;
    this.wantNap = false;
    this.delayedReaction = null;
    this.chorusPendingTrick = null;
    this.activeFirefly = null;
    this.perchedOnHand = false;
    this.perchedHandSide = null;
    this.activeWallCling = null;
    this.currentRoostId = null;
    if (this.carryingBall) this.dropBallHere();

    const safe = clampToPlayArea(area, slotX, slotZ);
    this.buddyBandSlot = { x: safe.x, y: slotY, z: safe.z };
    this.buddyBandFaceX = faceX;
    this.buddyBandFaceZ = faceZ;
    this.buddyBandArrived = false;
    this.buddyBandHoldTimer = 0;
    this.buddyBandDuration = durationSec;
    this.buddyBandRiffClip = null;
    this.buddyBandRiffTimer = 0;
    this.activeThought = 'buddy_band';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 3.4;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.16);

    if (this.isFlyingSpecies()) {
      this.buddyBandFlying = true;
      if (this.isFlyingState()) {
        this.state = 'BUDDY_BAND_JAM';
        this.stateTimer = 0;
      } else {
        this.startTakeoff('BUDDY_BAND_JAM');
      }
      return true;
    }

    this.buddyBandFlying = false;
    if (this.currentSurfaceId !== null) {
      this.initiateHopDown(area, () => {
        this.pathQueue = findFloorPath(area, this.x, this.z, safe.x, safe.z);
        this.isRunning = true;
        this.state = 'BUDDY_BAND_JAM';
        this.stateTimer = 0;
      });
      return true;
    }

    this.pathQueue = findFloorPath(area, this.x, this.z, safe.x, safe.z);
    this.isRunning = true;
    this.state = 'BUDDY_BAND_JAM';
    this.stateTimer = 0;
    return true;
  }

  /**
   * Triggers a rhythmic species beat/solo riff during Dino Band Jam (extending hold cleanly!).
   */
  public triggerBandBeat(beatIndex: number, isSolo = false): boolean {
    if (this.state !== 'BUDDY_BAND_JAM') return false;
    this.buddyBandHoldTimer = Math.max(0, this.buddyBandHoldTimer - 2.6);
    this.bandBeatNonce += 1;
    // Keep every dino playing its custom `band_jam` instrument loop on normal beats;
    // fire an expressive species flourish on player-tapped Solo Riffs!
    if (isSolo) {
      if (this.isBrachiosaurus()) {
        this.buddyBandRiffClip = 'stomp_dance';
        this.buddyBandRiffTimer = 1.05;
      } else if (this.isTriceratops()) {
        this.buddyBandRiffClip = 'spar_boop';
        this.buddyBandRiffTimer = 0.92;
      } else if (this.isFlyingSpecies()) {
        this.buddyBandRiffClip = 'band_jam';
        this.buddyBandRiffTimer = 0.9;
      } else {
        this.buddyBandRiffClip = 'trick_rawr';
        this.buddyBandRiffTimer = 0.95;
      }
      this.clipNonce += 1;
    }
    this.activeThought = 'buddy_band';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 2.6;
    this.pendingEvents.push({
      type: 'buddy_band_riff',
      beatIndex,
      isSolo,
      x: this.x,
      y: this.y + 0.3 * getPetScale(this.profile),
      z: this.z,
    });
    if (isSolo || beatIndex % 4 === 3) {
      this.grantBond(isSolo ? 8 : 6, 'playdate');
    }
    return true;
  }

  public stopBuddyBandJam(): void {
    if (this.state !== 'BUDDY_BAND_JAM') return;
    this.buddyBandRiffClip = null;
    this.buddyBandRiffTimer = 0;
    if (this.buddyBandFlying) {
      this.buddyBandFlying = false;
      this.flyWaypointsLeft = 2;
      this.state = 'FLY_PATROL';
      this.stateTimer = 0;
    } else {
      this.state = 'IDLE';
      this.stateTimer = 0;
      this.nextActionDelay = 1.5;
    }
  }

  /**
   * Playdate 2.0 — Brachio ↔ Ptero "Sky-High Nose Boop": Ptero swoops to Brachio's dome height
   * while Brachio gently stretches its neck for an airborne snout-boop & duet trill!
   */
  public startBuddySkyBoop(
    partnerId: SpeciesId,
    targetX: number,
    targetY: number,
    targetZ: number,
    area: RoomPlayArea,
  ): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.perchedOnHand) return false;
    if (this.isFlyingSpecies()) {
      if (
        this.state !== 'FLY_PATROL' &&
        this.state !== 'IDLE' &&
        this.state !== 'WANDER' &&
        this.state !== 'HIGH_ROOSTED'
      ) {
        return false;
      }
      const safe = clampToPlayArea(area, targetX, targetZ);
      this.wantNap = false;
      this.buddyPartnerId = partnerId;
      this.buddySkyBoopTarget = { x: safe.x, y: targetY, z: safe.z };
      this.buddySkyBoopFlying = true;
      this.buddySkyBoopConnected = false;
      this.buddyLookTarget = { x: safe.x, y: targetY, z: safe.z };
      this.activeThought = 'buddy_hi';
      this.thoughtSource = 'buddy';
      this.thoughtVisibleTimer = 2.8;
      if (this.isFlyingState()) {
        this.state = 'BUDDY_SKY_BOOP';
        this.stateTimer = 0;
      } else {
        this.startTakeoff('BUDDY_SKY_BOOP');
      }
      return true;
    }

    if (!this.isCalmForPairChemistry() || this.currentSurfaceId !== null) return false;
    this.wantNap = false;
    this.buddyPartnerId = partnerId;
    this.buddyTargetX = targetX;
    this.buddyTargetZ = targetZ;
    this.buddySkyBoopTarget = { x: targetX, y: targetY, z: targetZ };
    this.buddySkyBoopFlying = false;
    this.buddySkyBoopConnected = false;
    this.buddyLookTarget = { x: targetX, y: targetY, z: targetZ };
    this.pathQueue = [];
    this.clipNonce += 1;
    this.state = 'BUDDY_SKY_BOOP';
    this.stateTimer = 0;
    this.activeThought = 'buddy_hi';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 2.8;
    return true;
  }

  /**
   * Playdate 2.0 — Player Jump-In during Rex ↔ Trike Play-Spar: turns the duel into a 3-way Victory High-Five!
   */
  public triggerSparPlayerHighFive(playerX: number, playerZ: number): boolean {
    if (this.state !== 'BUDDY_SPAR') return false;
    const partner = this.buddyPartnerId ?? (this.isTriceratops() ? 'rex_baby' : 'trike_baby');
    this.buddyPartnerId = null;
    this.buddyLookTarget = null;
    this.activeTrick = 'trick_highfive';
    this.activeTrickDuration = 1.65;
    this.yaw = Math.atan2(playerX - this.x, playerZ - this.z);
    this.clipNonce += 1;
    this.state = 'TRICK';
    this.stateTimer = 0;
    this.activeThought = 'buddy_party';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = 2.2;
    this.grantBond(12, 'playdate');
    this.pendingEvents.push({
      type: 'buddy_spar_highfive',
      partnerId: partner,
      x: this.x,
      y: this.y + 0.3 * getPetScale(this.profile),
      z: this.z,
    });
    return true;
  }

  /**
   * Playdate 2.0 — Player Jump-In during Ptero Low Flyby: Thermal or Bubbles boost Ptero into a Turbo Barrel-Roll!
   */
  public triggerFlybyTurboBoost(): boolean {
    if (this.state !== 'BUDDY_FLYBY' || this.buddyFlybyTurboActive) return false;
    this.buddyFlybyTurboActive = true;
    this.grantBond(10, 'playdate');
    this.pendingEvents.push({
      type: 'buddy_flyby_turbo',
      x: this.x,
      y: this.y + 0.14,
      z: this.z,
    });
    return true;
  }

  /**
   * Playdate 2.0 — Gentle wave-bye departure animation when a player removes a buddy from the room.
   */
  public startBuddyFarewell(playerX: number, playerZ: number, durationSec = 0.85): void {
    if (!this.isHatchedAndReady()) return;
    if (this.carryingBall) this.dropBallHere();
    this.wantNap = false;
    this.perchedOnHand = false;
    this.perchedHandSide = null;
    this.activeFirefly = null;
    this.pathQueue = [];
    this.buddyTargetX = playerX;
    this.buddyTargetZ = playerZ;
    this.buddyFarewellDuration = Math.max(0.45, durationSec);
    this.clipNonce += 1;
    this.state = 'BUDDY_FAREWELL';
    this.stateTimer = 0;
    this.activeThought = 'buddy_hi';
    this.thoughtSource = 'buddy';
    this.thoughtVisibleTimer = this.buddyFarewellDuration;
    this.pendingEvents.push({ type: 'chirp', energy: 0.8 });
  }

  /**
   * Queues a staggered social reaction (Contagious Yawn -> Cuddle Nap, Pepper Startle,
   * Copycat Trick, or Buddy High-Five) so multi-dino reactions ripple organically!
   */
  public queueDelayedReaction(
    kind: 'yawn' | 'yawn_nap' | 'pepper_startle' | 'copycat_trick' | 'buddy_highfive',
    delaySec: number,
    opts?: { trick?: TrickId; partnerId?: SpeciesId; targetX?: number; targetZ?: number },
  ): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING' || this.state === 'SLEEPING') {
      return false;
    }
    this.delayedReaction = {
      kind,
      timer: Math.max(0.01, delaySec),
      trick: opts?.trick,
      partnerId: opts?.partnerId,
      targetX: opts?.targetX,
      targetZ: opts?.targetZ,
    };
    return true;
  }

  public triggerChorusEmote(trickId: TrickId, delaySec = 0): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING' || this.state === 'SLEEPING') {
      return false;
    }
    if (delaySec <= 0.01) {
      return this.performChorusNow(trickId);
    }
    this.chorusPendingTrick = trickId;
    this.chorusDelayTimer = delaySec;
    return true;
  }

  /** Faces a nearby buddy during `trick_highfive` for a Buddy High-Five connect burst! */
  public triggerBuddyHighFive(
    partnerId: SpeciesId,
    partnerX: number,
    partnerZ: number,
    delaySec = 0,
  ): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.isFlyingSpecies()) return false;
    if (this.state === 'EATING' || this.state === 'SNEEZING' || this.state === 'SLEEPING') {
      return false;
    }
    if (delaySec <= 0.01) {
      this.highFiveBuddyPartnerId = partnerId;
      this.highFiveBuddyTargetX = partnerX;
      this.highFiveBuddyTargetZ = partnerZ;
      this.highFiveBuddySent = false;
      return this.performChorusNow('trick_highfive');
    }
    return this.queueDelayedReaction('buddy_highfive', delaySec, {
      partnerId,
      targetX: partnerX,
      targetZ: partnerZ,
    });
  }

  private performChorusNow(trickId: TrickId): boolean {
    // Allow Playdate Chorus even if a buddy is still Bond Lv 1 (celebrates together!)
    const meta = TRICK_CATALOG.find((t) => t.id === trickId);
    if (!meta) return false;
    this.wantNap = false;
    this.activeTrick = trickId;
    this.activeTrickDuration = meta.durationSec;
    this.trickClipOverride = null;
    this.highFiveConnectedThisTrick = false;
    this.queuedComboTrick = null;
    this.clipNonce += 1;
    this.state = 'TRICK';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.resetStuckTracker();
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.16);
    this.grantBond(6, 'playdate');
    this.pendingEvents.push({ type: 'trick_start', trick: trickId });
    return true;
  }

  public awardBuddyBonus(amount = 5, triggerHop = true): void {
    if (!this.isHatchedAndReady()) return;
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.1);
    this.moods.affection = Math.min(1, this.moods.affection + 0.08);
    this.grantBond(amount, 'playdate');
    if (triggerHop && this.isCalmForPlaydate() && !this.isMidJump() && !this.isFlyingState()) {
      this.clipNonce += 1;
      this.state = 'HAPPY_HOP';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'happy_hop' });
      this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
    } else if (triggerHop && this.isFlyingState()) {
      this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
    }
  }

  /**
   * Gentle personal-space separation push called by PlaydateDirector so multiple dinos
   * never clip meshes through each other while respecting room walls and obstacles.
   */
  public nudgeFloorPosition(dx: number, dz: number, area: RoomPlayArea): void {
    if (!this.isHatchedAndReady() || this.isMidJump() || this.perchedOnHand || this.isFlyingState()) {
      return;
    }
    if (
      this.state === 'WALL_CLINGING' ||
      this.state === 'HIGH_ROOSTED' ||
      this.state === 'SLEEPING' ||
      (area.nestZone && this.isInsideNestBed(area))
    ) {
      return;
    }
    if (this.currentSurfaceId !== null) {
      const clamped = this.clampToCurrentSurface(area, this.x + dx, this.z + dz);
      this.x = clamped.x;
      this.z = clamped.z;
      return;
    }
    const stepped = stepFloorSafe(area, this.x, this.z, this.x + dx, this.z + dz);
    this.x = stepped.x;
    this.z = stepped.z;
  }

  private isCalmForThoughtBubble(): boolean {
    return (
      this.isHatchedAndReady() &&
      (this.state === 'IDLE' ||
        this.state === 'WANDER' ||
        this.state === 'APPROACH_PLAYER' ||
        this.state === 'HIGH_ROOSTED' ||
        this.state === 'WALL_CLINGING' ||
        this.state === 'HAND_PERCHED')
    );
  }

  private isPlaydateBubbleState(): boolean {
    return (
      this.state === 'BUDDY_GREET' ||
      this.state === 'BUDDY_SPAR' ||
      this.state === 'BUDDY_FLYBY' ||
      this.state === 'BUDDY_PLAY' ||
      this.state === 'BUDDY_GATHER_POSE' ||
      this.state === 'BUDDY_PASS' ||
      this.state === 'BUDDY_CUDDLE_JOIN' ||
      this.state === 'BUDDY_BAND_JAM' ||
      this.state === 'BUDDY_SKY_BOOP' ||
      this.state === 'BUDDY_FAREWELL'
    );
  }

  private updateThoughtBubble(dt: number, hasHideout: boolean): void {
    if (this.moodThoughtCooldowns.curious > 0) {
      this.moodThoughtCooldowns.curious = Math.max(0, this.moodThoughtCooldowns.curious - dt);
    }
    if (this.moodThoughtCooldowns.playful > 0) {
      this.moodThoughtCooldowns.playful = Math.max(0, this.moodThoughtCooldowns.playful - dt);
    }
    if (this.moodThoughtCooldowns.hungry > 0) {
      this.moodThoughtCooldowns.hungry = Math.max(0, this.moodThoughtCooldowns.hungry - dt);
    }
    if (this.moodThoughtCooldowns.sleepy > 0) {
      this.moodThoughtCooldowns.sleepy = Math.max(0, this.moodThoughtCooldowns.sleepy - dt);
    }
    if (this.moodThoughtCooldowns.affectionate > 0) {
      this.moodThoughtCooldowns.affectionate = Math.max(0, this.moodThoughtCooldowns.affectionate - dt);
    }

    if (this.recentThoughtGraceTimer > 0) {
      this.recentThoughtGraceTimer = Math.max(0, this.recentThoughtGraceTimer - dt);
      if (this.recentThoughtGraceTimer === 0) {
        this.recentThoughtKind = null;
        this.recentThoughtSource = null;
      }
    }

    // Advance Expressive Desire cooldown timer monotonically (180..240s between Desires, max 4/day)
    if (this.activeDesireCategory === null && this.desireCooldownTimer > 0) {
      this.desireCooldownTimer = Math.max(0, this.desireCooldownTimer - dt);
    }

    // Rotate stale unfulfilled Desires after 105s so they never starve other moods/desires
    if (this.activeDesireCategory !== null) {
      this.desireElapsedSec += dt;
      if (this.desireElapsedSec >= 105) {
        this.activeDesireCategory = null;
        this.desireElapsedSec = 0;
        this.desireCooldownTimer = 45 + this.rng() * 30;
      }
    }

    // Preserve Playdate social bubbles AND transient full_tummy / confused tells across action states!
    if (
      this.isPlaydateBubbleState() ||
      this.thoughtSource === 'full_tummy' ||
      this.thoughtSource === 'confused'
    ) {
      if (this.thoughtVisibleTimer > 0) {
        this.thoughtVisibleTimer = Math.max(0, this.thoughtVisibleTimer - dt);
        if (this.thoughtVisibleTimer === 0) {
          this.activeThought = null;
          this.thoughtSource = null;
        }
      }
      return;
    }

    if (!this.isCalmForThoughtBubble()) {
      if (this.activeThought) {
        this.recentThoughtKind = this.activeThought;
        this.recentThoughtSource = this.thoughtSource;
        this.recentThoughtGraceTimer = 4.0;
        if (this.thoughtSource !== 'desire' && this.thoughtSource !== 'milestone') {
          this.thoughtCooldownTimer = Math.max(this.thoughtCooldownTimer, 5.0);
        }
        this.activeThought = null;
        this.thoughtSource = null;
        this.thoughtVisibleTimer = 0;
      }
      return;
    }

    if (this.activeThought) {
      this.thoughtVisibleTimer -= dt;
      if (this.thoughtVisibleTimer <= 0) {
        this.recentThoughtKind = this.activeThought;
        this.recentThoughtSource = this.thoughtSource;
        this.recentThoughtGraceTimer = 4.0;
        this.activeThought = null;
        this.thoughtSource = null;
        this.thoughtCooldownTimer = 10.0 + this.rng() * 5.0;
      }
      return;
    }

    this.thoughtCooldownTimer -= dt;
    if (this.thoughtCooldownTimer <= 0) {
      // Priority 1: Guided Milestone Invitation when BP is ready for the next Heart Stage!
      const pending = getPendingMilestone(this.profile);
      if (pending) {
        this.activeThought = getThoughtBubbleForMilestone(pending.id, this.profile.speciesId);
        this.thoughtSource = 'milestone';
        this.thoughtVisibleTimer = 5.8;
        if (this.lastMilestonePrompted !== pending.id) {
          this.lastMilestonePrompted = pending.id;
          this.pendingEvents.push({ type: 'milestone_invitation', milestone: pending });
        }
        return;
      }

      // Priority 2: Expressive Desire Bubble (+15 BP flat, max 4/day, min 180s interval)
      if (
        this.activeDesireCategory === null &&
        this.desireCooldownTimer <= 0 &&
        this.profile.bondV3.desiresRewardedToday < BOND_V3_CONSTANTS.desireMaxPerDay
      ) {
        this.activeDesireCategory = pickDesireCategory(
          this.profile.bondV3,
          this.profile.speciesId,
          this.rng,
          this.playdateActiveHint,
          { hasHideout },
        );
        this.desireElapsedSec = 0;
        const desireKind = getThoughtBubbleForDesire(this.activeDesireCategory, this.profile.speciesId);
        this.pendingEvents.push({
          type: 'desire_started',
          category: this.activeDesireCategory,
          kind: desireKind,
        });
      }

      if (this.activeDesireCategory !== null) {
        this.activeThought = getThoughtBubbleForDesire(this.activeDesireCategory, this.profile.speciesId);
        this.thoughtSource = 'desire';
        this.thoughtVisibleTimer = 5.4;
        return;
      }

      // Priority 3: Cozy mood ambient thought bubble (skip moods recently satisfied by the player!)
      const pickedMood = this.pickUnsatisfiedAmbientMood();
      if (pickedMood !== null) {
        this.playThoughtToggle = !this.playThoughtToggle;
        this.activeThought = getThoughtBubbleForMood(
          pickedMood,
          this.profile.speciesId,
          this.playThoughtToggle,
        );
        this.thoughtSource = 'mood';
        this.thoughtVisibleTimer = 4.2;
      } else {
        this.thoughtCooldownTimer = 4.0;
      }
    }
  }

  private pickUnsatisfiedAmbientMood(): PetMood | null {
    let bestMood: PetMood | null = null;
    let bestWeight = -1;
    const consider = (mood: PetMood, score: number, weight: number): void => {
      if (this.moodThoughtCooldowns[mood] > 0 || score < 0.56) return;
      if (weight > bestWeight) {
        bestWeight = weight;
        bestMood = mood;
      }
    };
    const sleepScore = this.moods.sleepiness;
    consider('sleepy', sleepScore, sleepScore + (sleepScore >= 0.7 ? 0.09 : 0));
    const hungerScore = this.moods.hunger;
    consider('hungry', hungerScore, hungerScore + (hungerScore >= 0.7 ? 0.08 : 0));
    consider('affectionate', this.moods.affection, this.moods.affection);
    consider('playful', this.moods.playfulness, this.moods.playfulness);
    consider('curious', this.moods.curiosity, this.moods.curiosity);
    return bestMood;
  }

  private recordMoodSatisfaction(v3Category: BondV3Category): void {
    switch (v3Category) {
      case 'pet':
      case 'groom':
        this.moodThoughtCooldowns.affectionate = Math.max(this.moodThoughtCooldowns.affectionate, 90);
        break;
      case 'fetch':
      case 'bubbles':
      case 'fireflies':
      case 'aerial_melon':
      case 'hide_seek':
        this.moodThoughtCooldowns.playful = Math.max(this.moodThoughtCooldowns.playful, 45);
        break;
      case 'trick':
      case 'wearable':
        this.moodThoughtCooldowns.curious = Math.max(this.moodThoughtCooldowns.curious, 40);
        break;
      case 'rest':
        this.moodThoughtCooldowns.sleepy = Math.max(this.moodThoughtCooldowns.sleepy, 60);
        break;
      case 'feed':
        this.moodThoughtCooldowns.hungry = Math.max(this.moodThoughtCooldowns.hungry, 45);
        break;
      case 'playdate':
        this.moodThoughtCooldowns.affectionate = Math.max(this.moodThoughtCooldowns.affectionate, 45);
        this.moodThoughtCooldowns.playful = Math.max(this.moodThoughtCooldowns.playful, 35);
        break;
    }
  }

  private tryFulfillNonDesireThoughtBubble(v3Category: BondV3Category): boolean {
    const currentThought =
      this.activeThought ?? (this.recentThoughtGraceTimer > 0 ? this.recentThoughtKind : null);
    const currentSource =
      this.activeThought !== null
        ? this.thoughtSource
        : this.recentThoughtGraceTimer > 0
          ? this.recentThoughtSource
          : null;
    if (
      currentThought !== null &&
      currentSource !== 'desire' &&
      currentSource !== 'milestone' &&
      isThoughtFulfilledByCategory(currentThought, v3Category)
    ) {
      this.activeThought = null;
      this.thoughtSource = null;
      this.thoughtVisibleTimer = 0;
      this.recentThoughtKind = null;
      this.recentThoughtSource = null;
      this.recentThoughtGraceTimer = 0;
      this.thoughtCooldownTimer = 14 + this.rng() * 5;
      this.pendingEvents.push({ type: 'thought_fulfilled', kind: currentThought });
      return true;
    }
    return false;
  }

  private inferMilestoneForCategory(
    rawCategory: BondActivityCategory,
    v3Category: BondV3Category,
  ): BondMilestoneId | null {
    const done = this.profile.bondV3.completedMilestones;
    const stampsCount = this.profile.bondV3.stampsToday.length;
    if (this.profile.bondLevel >= 7 && !done.includes('first_golden_rhythm')) {
      if (
        stampsCount >= 4 ||
        rawCategory === 'fetch' ||
        rawCategory === 'serenade' ||
        rawCategory === 'xylophone'
      ) {
        return 'first_golden_rhythm';
      }
    }
    if (this.profile.bondLevel >= 6 && !done.includes('first_melody_maker')) {
      if (rawCategory === 'serenade' || rawCategory === 'xylophone' || v3Category === 'playdate') {
        return 'first_melody_maker';
      }
    }
    if (
      this.profile.bondLevel >= 5 &&
      done.includes('first_cozy_huddle') &&
      !done.includes('first_musical_heartbeat')
    ) {
      if (stampsCount >= 3 || v3Category === 'trick' || v3Category === 'feed') {
        return 'first_musical_heartbeat';
      }
    }

    switch (v3Category) {
      case 'feed':
      case 'fetch':
      case 'bubbles':
      case 'fireflies':
        return 'first_play_or_feed';
      case 'pet':
      case 'groom':
        return 'first_trust_touch';
      case 'aerial_melon':
        if (rawCategory === 'falconry' || rawCategory === 'spar') {
          // Falconry hand-perch & Trike Play-Spar satisfy both Trust Touch (Lv 3) & Signature Triumph (Lv 4)!
          return done.includes('first_trust_touch') ? 'first_signature_triumph' : 'first_trust_touch';
        }
        return done.includes('first_play_or_feed') ? 'first_signature_triumph' : 'first_play_or_feed';
      case 'hide_seek':
        return 'first_signature_triumph';
      case 'rest':
      case 'playdate':
        return 'first_cozy_huddle';
      default:
        return null;
    }
  }

  private emitMilestoneAndLevelEvents(
    milestoneId: BondMilestoneId | null | undefined,
    xpRes: ReturnType<typeof addBondXp>,
  ): void {
    let leveledUp = xpRes.leveledUp;
    let newLevel = xpRes.newLevel;
    let keepsakeTierUp = xpRes.keepsakeTierUp;
    let newestKeepsake = xpRes.newestKeepsake;

    if (milestoneId) {
      const mRes = completeBondMilestone(this.profile, milestoneId);
      if (mRes.completedNew) {
        const foundMeta = BOND_MILESTONES.find((m) => m.id === milestoneId) ?? BOND_MILESTONES[0];
        this.pendingEvents.push({ type: 'milestone_unlocked', milestone: foundMeta });
        if (this.thoughtSource === 'milestone' || this.recentThoughtSource === 'milestone') {
          const fulfilledKind =
            this.activeThought ??
            this.recentThoughtKind ??
            getThoughtBubbleForMilestone(milestoneId, this.profile.speciesId);
          this.activeThought = null;
          this.thoughtSource = null;
          this.thoughtVisibleTimer = 0;
          this.recentThoughtKind = null;
          this.recentThoughtSource = null;
          this.recentThoughtGraceTimer = 0;
          this.thoughtCooldownTimer = 14 + this.rng() * 5;
          this.pendingEvents.push({ type: 'thought_fulfilled', kind: fulfilledKind });
        }
      }
      if (mRes.leveledUp) {
        leveledUp = true;
        newLevel = mRes.newLevel;
      }
      if (mRes.keepsakeTierUp !== null) {
        keepsakeTierUp = mRes.keepsakeTierUp;
        newestKeepsake = mRes.newestKeepsake;
      }
    }

    if (leveledUp) {
      this.lastMilestonePrompted = null;
      const details = getLevelUnlockDetails(newLevel);
      const unlockedFeatures: string[] = [];
      if (newLevel === 7) {
        unlockedFeatures.push('rainbow_ball', 'gift_bringer');
      } else if (newLevel === 8) {
        unlockedFeatures.push('xylophone', 'sparkle_trail');
      }
      this.pendingEvents.push({
        type: 'bond_level_up',
        level: newLevel,
        title: details.title,
        unlockedTricks: details.tricks.map((t) => t.id),
        unlockedWearables: details.wearables.map((w) => w.id),
        unlockedFeatures: unlockedFeatures.length > 0 ? unlockedFeatures : undefined,
      });
    } else if (xpRes.pendingMilestone && this.lastMilestonePrompted !== xpRes.pendingMilestone.id) {
      this.lastMilestonePrompted = xpRes.pendingMilestone.id;
      this.pendingEvents.push({
        type: 'milestone_invitation',
        milestone: xpRes.pendingMilestone,
      });
    }

    if (keepsakeTierUp !== null) {
      this.pendingEvents.push({
        type: 'keepsake_tier_up',
        tier: keepsakeTierUp,
        keepsake: newestKeepsake,
      });
    }
  }

  private grantBond(
    baseXp: number,
    category: BondActivityCategory,
    opts?: { bypassModifiers?: boolean; milestoneTrigger?: BondMilestoneId },
  ): void {
    const v3Category = mapLegacyBondCategory(category);
    const inferredMilestone = opts?.milestoneTrigger ?? this.inferMilestoneForCategory(category, v3Category);

    if (opts?.bypassModifiers) {
      const res = addBondXp(this.profile, baseXp, { requireMilestones: true });
      this.pendingEvents.push({
        type: 'bond_xp_gained',
        amount: Math.round(baseXp),
        category,
        moodMatch: false,
        varietyBonus: false,
        v3Category,
      });
      this.emitMilestoneAndLevelEvents(inferredMilestone, res);
      return;
    }

    // Both 'pet' and 'groom' belong to Care & Cuddle and share the exact same tactile petting gesture
    // (e.g. stroking Brachio's dome/neck, Trike's frill/horns, or Ptero's crest/wings), so either fulfills
    // a golden pet_heart ('pet') or groom_brush ('groom') Desire seamlessly!
    const matchesDesire =
      this.activeDesireCategory !== null &&
      (this.activeDesireCategory === v3Category ||
        ((this.activeDesireCategory === 'pet' || this.activeDesireCategory === 'groom') &&
          (v3Category === 'pet' || v3Category === 'groom')));

    const bout = evaluateBondBout(this.profile.bondV3, v3Category, {
      monotonicNowSec: this.bondClockSec,
      lastCategoryBoutSec: this.lastCategoryBoutSec,
      matchesActiveDesire: matchesDesire,
      now: new Date(),
    });

    // Record ambient mood satisfaction for every completed bout (even when satiated or on cooldown)
    // so petting/playing never traps the dino in a self-reinforcing pet_heart / play mood bubble loop!
    this.recordMoodSatisfaction(v3Category);

    if (bout.slowChewCue) {
      this.slowChewActive = true;
      this.pendingEvents.push({ type: 'slow_chew_enjoy', treat: this.eatingTreatType });
    }

    // Even if satiated or on cooldown, fulfilling a matching ambient/stamp-hint Thought Bubble
    // or completing a Guided Memory Milestone still works seamlessly!
    if (bout.onCooldown) {
      this.tryFulfillNonDesireThoughtBubble(v3Category);
      if (inferredMilestone && !this.profile.bondV3.completedMilestones.includes(inferredMilestone)) {
        const res = addBondXp(this.profile, 0, { requireMilestones: true });
        this.emitMilestoneAndLevelEvents(inferredMilestone, res);
      }
      return;
    }

    if (bout.satiated || bout.totalBp <= 0) {
      const fulfilledThought = this.tryFulfillNonDesireThoughtBubble(v3Category);
      let suggestedCategory: BondV3Category | undefined;
      if (bout.satiationReason === 'variety_repeat') {
        suggestedCategory = pickSuggestedVarietyCategory(
          this.profile.bondV3,
          this.profile.speciesId,
          v3Category,
        );
        if (!fulfilledThought) {
          this.activeThought = getThoughtBubbleForDesire(suggestedCategory, this.profile.speciesId);
          this.thoughtSource = 'stamp_hint';
          this.thoughtVisibleTimer = 4.6;
        }
      }
      this.pendingEvents.push({
        type: 'happy_satiated',
        category: v3Category,
        tummyFull: bout.tummyFullCue,
        reason: bout.satiationReason,
        suggestedCategory,
      });
      if (inferredMilestone && !this.profile.bondV3.completedMilestones.includes(inferredMilestone)) {
        const res = addBondXp(this.profile, 0, { requireMilestones: true });
        this.emitMilestoneAndLevelEvents(inferredMilestone, res);
      }
      return;
    }

    if (bout.fulfilledDesire) {
      this.activeDesireCategory = null;
      this.desireElapsedSec = 0;
      this.desireCooldownTimer =
        BOND_V3_CONSTANTS.desireMinIntervalSec +
        this.rng() * (BOND_V3_CONSTANTS.desireMaxIntervalSec - BOND_V3_CONSTANTS.desireMinIntervalSec);
    }

    const res = addBondXp(this.profile, bout.totalBp, { requireMilestones: true });

    // Surface emergent personality quirk once it crystallizes!
    const nextQuirk = getPersonalityQuirk(this.profile.bondV3);
    if (nextQuirk && nextQuirk !== this.lastKnownQuirk) {
      const hadQuirk = this.lastKnownQuirk !== null;
      this.lastKnownQuirk = nextQuirk;
      if (!hadQuirk) {
        this.pendingEvents.push({ type: 'quirk_emerged', quirk: nextQuirk });
      }
    }

    // Celebrate whenever the player fulfills an active or freshly faded Thought Bubble!
    // Guard: if a golden Desire Bubble is active, only pop it when the Desire itself was fulfilled
    // (never falsely pop a Ball Desire when blowing Bubbles!).
    if (bout.fulfilledDesire) {
      const currentThought =
        this.activeThought ?? (this.recentThoughtGraceTimer > 0 ? this.recentThoughtKind : null);
      const fulfilledKind = currentThought ?? getThoughtBubbleForDesire(v3Category, this.profile.speciesId);
      this.activeThought = null;
      this.thoughtSource = null;
      this.thoughtVisibleTimer = 0;
      this.recentThoughtKind = null;
      this.recentThoughtSource = null;
      this.recentThoughtGraceTimer = 0;
      this.thoughtCooldownTimer = 14 + this.rng() * 5;
      this.pendingEvents.push({ type: 'thought_fulfilled', kind: fulfilledKind });
    } else {
      this.tryFulfillNonDesireThoughtBubble(v3Category);
    }

    this.pendingEvents.push({
      type: 'bond_xp_gained',
      amount: bout.totalBp,
      category,
      moodMatch: bout.fulfilledDesire || bout.earnedStamp,
      varietyBonus: bout.actionBp > 0 && !bout.earnedStamp,
      earnedStamp: bout.earnedStamp,
      pillar: bout.pillar,
      usedReunionSpark: bout.usedReunionSpark,
      reunionBp: bout.reunionBp,
      fulfilledDesire: bout.fulfilledDesire,
      v3Category,
    });

    this.emitMilestoneAndLevelEvents(inferredMilestone, res);
  }

  private dropBallHere(): void {
    if (!this.carryingBall) return;
    this.carryingBall = false;
    this.ballDropCooldown = 1.2;
    this.activeBall = null;
    const dropX = this.x + Math.sin(this.yaw) * 0.24;
    const dropZ = this.z + Math.cos(this.yaw) * 0.24;
    this.pendingEvents.push({ type: 'ball_drop', x: dropX, z: dropZ });
  }

  private getCurrentSupportY(area: RoomPlayArea): number {
    const roost = getHighRoostById(area, this.currentRoostId);
    if (roost) return roost.y;
    const surf = getHopSurfaceById(area, this.currentSurfaceId);
    if (surf) return surf.surfaceY;
    if (
      this.isInsideNestBed(area) &&
      (this.state === 'SLEEPING' ||
        this.state === 'EGG_HATCHING' ||
        this.state === 'TRICK' ||
        this.state === 'PETTED' ||
        this.state === 'TICKLED' ||
        this.state === 'HAPPY_HOP')
    ) {
      return area.floorY + NEST_CUSHION_Y_OFFSET;
    }
    return area.floorY;
  }

  public update(dtRaw: number, area: RoomPlayArea, playerPos: Vec2): void {
    const dt = Number.isFinite(dtRaw) ? Math.min(Math.max(dtRaw, 0), 0.05) : 0;
    if (!isValidArea(area)) {
      this.sanitizePose(null);
      return;
    }
    const safePlayerPos: Vec2 =
      Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z)
        ? playerPos
        : { x: area.centerX, z: area.centerZ + 1.2 };
    const cfg = getSpeciesConfig(this.profile.speciesId);
    this.sanitizePose(area);

    if (this.state !== this.lastTrackedState) {
      this.resetStuckTracker();
    }

    // Gentle continuous self-extrication: if a live room scan overlaps the dino's current floor spot,
    // glide smoothly at walking speed (~0.95 m/s) back onto walkable floor — NEVER warp across the room,
    // and never freeze silently when deeper than 0.75 m inside an expanded scan!
    // (When sitting inside the Cozy Floor Nest bed, we handle exit via a clean front-rim mini-hop instead
    // of sliding sideways through the twig basket!)
    if (
      this.isHatchedAndReady() &&
      !this.isMidJump() &&
      !this.isFlyingState() &&
      !this.perchedOnHand &&
      this.currentSurfaceId === null &&
      !this.isUnderTableState() &&
      this.state !== 'WALL_CLINGING'
    ) {
      if (!isPointWalkable(area, this.x, this.z, true)) {
        const freed = clampToPlayArea(area, this.x, this.z);
        const exDx = freed.x - this.x;
        const exDz = freed.z - this.z;
        const exDist = Math.hypot(exDx, exDz);
        if (exDist > 1e-4) {
          const slideStep = Math.min(exDist, Math.min(0.035, 0.95 * dt));
          this.x += (exDx / exDist) * slideStep;
          this.z += (exDz / exDist) * slideStep;
        } else {
          const clr = getObstacleClearanceAndNormal(area, this.x, this.z, this.clrScratch);
          if (clr.nx !== 0 || clr.nz !== 0) {
            const slideStep = Math.min(0.035, 0.95 * dt);
            this.x += clr.nx * slideStep;
            this.z += clr.nz * slideStep;
          }
        }
      } else if (area.nestZone && isPointInNestZone(area.nestZone, this.x, this.z, -0.02)) {
        const restingInBed =
          this.state === 'SLEEPING' ||
          this.state === 'PETTED' ||
          this.state === 'TICKLED' ||
          this.state === 'TRICK' ||
          this.state === 'SURPRISE_EMOTE' ||
          this.state === 'HAPPY_HOP' ||
          this.state === 'EATING' ||
          this.state === 'SNEEZING';
        if (!restingInBed && !this.wantNap) {
          const resumeState = this.state;
          const resumeRun = this.isRunning;
          const resumeGoal =
            this.pathQueue.length > 0 ? { ...this.pathQueue[this.pathQueue.length - 1] } : null;
          const preferToward = resumeGoal ?? safePlayerPos;
          const shouldResume = resumeState !== 'IDLE';
          this.beginNestHopOut(
            area,
            preferToward,
            shouldResume
              ? () => {
                  this.state = resumeState;
                  this.stateTimer = 0;
                  this.isRunning = resumeRun;
                  if (resumeGoal) {
                    this.pathQueue = findFloorPath(area, this.x, this.z, resumeGoal.x, resumeGoal.z);
                  }
                }
              : null,
          );
          return;
        }
      }
    }

    // If the elevated surface ID shifted or vanished during a live room re-bake, re-adopt any overlapping
    // HopSurface first; if truly gone, hop smoothly down to walkable floor instead of dropping inside a solid box!
    if (this.currentSurfaceId !== null && !getHopSurfaceById(area, this.currentSurfaceId)) {
      const replacement = findHopSurfaceAt(area, this.x, this.z, 0.22);
      if (replacement) {
        this.currentSurfaceId = replacement.id;
      } else if (this.isHatchedAndReady() && !this.isMidJump() && !this.isFlyingState()) {
        const safeLand = clampToPlayArea(area, this.x, this.z);
        this.beginParabolicJump(area, null, safeLand, 'down');
      } else {
        this.currentSurfaceId = null;
      }
    }
    if (this.currentRoostId !== null && !getHighRoostById(area, this.currentRoostId)) {
      this.currentRoostId = null;
    }

    if (this.handPerchCooldown > 0) this.handPerchCooldown = Math.max(0, this.handPerchCooldown - dt);
    if (this.shuttleCooldown > 0) this.shuttleCooldown = Math.max(0, this.shuttleCooldown - dt);
    if (this.ringCatchCooldown > 0) this.ringCatchCooldown = Math.max(0, this.ringCatchCooldown - dt);
    if (this.treasureDeliverCooldown > 0) {
      this.treasureDeliverCooldown = Math.max(0, this.treasureDeliverCooldown - dt);
    }
    if (this.xylophoneCooldown > 0) {
      this.xylophoneCooldown = Math.max(0, this.xylophoneCooldown - dt);
    }
    if (this.hoopComboTimer > 0) {
      this.hoopComboTimer = Math.max(0, this.hoopComboTimer - dt);
      if (this.hoopComboTimer === 0) this.hoopCombo = 0;
    }

    // Keep perched flying dino glued smoothly to the player's moving hand, and launch on flick or hand-drop!
    if (this.perchedOnHand) {
      const perch = this.perchedHandSide ? this.handOffers[this.perchedHandSide] : this.activeHandPerch;
      const flickedUp = Boolean(perch && (perch.handVelY > 0.72 || perch.handSpeed > 1.25));
      const shouldLaunch = !perch || !perch.offered || flickedUp;

      if (shouldLaunch) {
        this.perchedOnHand = false;
        this.perchedHandSide = null;
        this.boomerangPending = flickedUp;
        this.handPerchCooldown = flickedUp ? 1.55 : 2.0;
        this.pendingEvents.push({ type: 'hand_perch_takeoff' });
        this.flyWaypointsLeft = flickedUp ? 1 : 2 + Math.floor(this.rng() * 3);
        this.flyTarget = this.sampleFlightPoint(area);
        this.startTakeoff('FLY_PATROL');
      } else {
        const followBlend = 1 - Math.exp(-dt * 18);
        this.x += (perch.x - this.x) * followBlend;
        this.y += (perch.y - this.y) * followBlend;
        this.z += (perch.z - this.z) * followBlend;
      }
    } else if (
      !this.isMidJump() &&
      !this.isFlyingState() &&
      !this.seekingAirTreat &&
      this.state !== 'WALL_CLINGING' &&
      this.state !== 'BUBBLE_POP' &&
      this.state !== 'HIDE_POUNCE_OUT'
    ) {
      this.y = this.getCurrentSupportY(area);
    }

    // Decay flight pitch/roll back to level whenever grounded or perched (preserve wall-cling pitch!)
    if (!this.isFlyingState() && !this.seekingAirTreat && this.state !== 'WALL_CLINGING') {
      const levelBlend = 1 - Math.exp(-dt * 10);
      this.pitch += (0 - this.pitch) * levelBlend;
      this.roll += (0 - this.roll) * levelBlend;
    }

    this.bondClockSec += dt;
    if (this.profile.hatched) {
      refillCharges(this.profile.bondV3, dt);
    }
    if (this.petBoutIdleDecay > 0) {
      this.petBoutIdleDecay = Math.max(0, this.petBoutIdleDecay - dt);
      if (this.petBoutIdleDecay === 0) {
        this.petBoutSec = 0;
        this.petBoutTravelM = 0;
      }
    }
    if (this.bubbleBurstResetTimer > 0) {
      this.bubbleBurstResetTimer = Math.max(0, this.bubbleBurstResetTimer - dt);
      if (this.bubbleBurstResetTimer === 0) {
        this.bubbleBurstPopCount = 0;
      }
    }
    if (this.state !== 'SLEEPING') {
      this.restPresenceSec = 0;
      this.restAwardedThisNap = false;
    }
    this.stateTimer += dt;
    if (this.pounceCooldown > 0) this.pounceCooldown = Math.max(0, this.pounceCooldown - dt);
    if (this.hideCooldown > 0) this.hideCooldown = Math.max(0, this.hideCooldown - dt);
    if (
      this.surpriseCooldown > 0 &&
      this.profile.hatched &&
      this.state !== 'EGG_IDLE' &&
      this.state !== 'EGG_HATCHING' &&
      this.state !== 'SLEEPING' &&
      this.state !== 'SURPRISE_EMOTE'
    ) {
      this.surpriseCooldown = Math.max(0, this.surpriseCooldown - dt);
    }
    const overheadCeil = this.getDinoOverheadCeilingY(area);
    const targetCrouch = overheadCeil !== null ? 1.0 : 0.0;
    if (overheadCeil !== null) {
      this.lastOverheadCeilingY = overheadCeil;
    }
    const crouchRate = targetCrouch > this.hideCrouchBlend ? 18.0 : 8.5;
    this.hideCrouchBlend += (targetCrouch - this.hideCrouchBlend) * (1 - Math.exp(-dt * crouchRate));
    if (overheadCeil === null && this.hideCrouchBlend < 0.015) {
      this.hideCrouchBlend = 0;
      this.lastOverheadCeilingY = null;
    }
    if (this.ballDropCooldown > 0) this.ballDropCooldown = Math.max(0, this.ballDropCooldown - dt);
    if (this.treatGiveUpCooldown > 0) this.treatGiveUpCooldown = Math.max(0, this.treatGiveUpCooldown - dt);
    if (this.fireflyGiveUpCooldown > 0)
      this.fireflyGiveUpCooldown = Math.max(0, this.fireflyGiveUpCooldown - dt);
    if (this.bubbleGiveUpCooldown > 0)
      this.bubbleGiveUpCooldown = Math.max(0, this.bubbleGiveUpCooldown - dt);
    if (this.sparCooldown > 0) this.sparCooldown = Math.max(0, this.sparCooldown - dt);
    if (this.melonNudgeCooldown > 0) this.melonNudgeCooldown = Math.max(0, this.melonNudgeCooldown - dt);
    if (this.snowCooldown > 0) this.snowCooldown = Math.max(0, this.snowCooldown - dt);
    if (this.treatHoldGrace > 0) this.treatHoldGrace = Math.max(0, this.treatHoldGrace - dt);
    if (this.repathTimer > 0) this.repathTimer = Math.max(0, this.repathTimer - dt);
    if (this.recentStuckTimer > 0) {
      this.recentStuckTimer = Math.max(0, this.recentStuckTimer - dt);
      if (this.recentStuckTimer === 0) {
        this.recentStuckSpot = null;
      }
    }
    if (this.tummyRumbleCooldown > 0) this.tummyRumbleCooldown = Math.max(0, this.tummyRumbleCooldown - dt);
    if (this.fetchStreakTimer > 0) {
      this.fetchStreakTimer = Math.max(0, this.fetchStreakTimer - dt);
      if (this.fetchStreakTimer === 0) this.fetchStreakCount = 0;
    }
    if (this.fireflyStreakTimer > 0) {
      this.fireflyStreakTimer = Math.max(0, this.fireflyStreakTimer - dt);
      if (this.fireflyStreakTimer === 0) this.fireflyStreakCount = 0;
    }
    if (this.bubbleStreakTimer > 0) {
      this.bubbleStreakTimer = Math.max(0, this.bubbleStreakTimer - dt);
      if (this.bubbleStreakTimer === 0) this.bubbleStreakCount = 0;
    }
    if (this.chorusPendingTrick !== null) {
      this.chorusDelayTimer -= dt;
      if (this.chorusDelayTimer <= 0) {
        const queued = this.chorusPendingTrick;
        this.chorusPendingTrick = null;
        this.performChorusNow(queued);
      }
    }
    if (this.delayedReaction !== null) {
      this.delayedReaction.timer -= dt;
      if (this.delayedReaction.timer <= 0) {
        const reaction = this.delayedReaction;
        this.delayedReaction = null;
        const canReact =
          !this.isMidJump() &&
          !this.perchedOnHand &&
          (this.isCalmForPlaydate() ||
            this.state === 'BUDDY_CUDDLE_JOIN' ||
            (reaction.kind === 'yawn_nap' && this.state === 'FLY_PATROL'));
        if (canReact) {
          if (reaction.kind === 'yawn_nap' && this.isFlyingState()) {
            this.toggleNap(area);
          } else if (reaction.kind === 'yawn' || reaction.kind === 'yawn_nap') {
            if (this.performChorusNow('yawn_stretch')) {
              if (reaction.kind === 'yawn_nap') {
                this.wantNap = true;
              }
            }
          } else if (reaction.kind === 'pepper_startle') {
            if (reaction.targetX !== undefined && reaction.targetZ !== undefined) {
              this.buddyTargetX = reaction.targetX;
              this.buddyTargetZ = reaction.targetZ;
              const partnerY = reaction.partnerId
                ? this.y + getSpeciesConfig(reaction.partnerId).baseHeightMeters * 0.72
                : this.y + 0.25;
              this.buddyLookTarget = { x: reaction.targetX, y: partnerY, z: reaction.targetZ };
            }
            if (this.performChorusNow('shy_peek')) {
              this.trickClipOverride = 'startle_giggle';
              this.activeTrickDuration = 1.88;
            }
          } else if (reaction.kind === 'copycat_trick' && reaction.trick) {
            this.performChorusNow(reaction.trick);
          } else if (reaction.kind === 'buddy_highfive' && reaction.partnerId) {
            this.highFiveBuddyPartnerId = reaction.partnerId;
            this.highFiveBuddyTargetX = reaction.targetX ?? this.x;
            this.highFiveBuddyTargetZ = reaction.targetZ ?? this.z;
            this.highFiveBuddySent = false;
            this.performChorusNow('trick_highfive');
          }
        }
      }
    }

    if (this.isHatchedAndReady()) {
      const activePlay =
        this.state === 'FETCH_CHASE' ||
        this.state === 'FETCH_RETURN' ||
        this.state === 'FIREFLY_STALK' ||
        this.state === 'FIREFLY_POUNCE' ||
        this.state === 'SPAR_PREP' ||
        this.state === 'SPAR_CHARGE' ||
        this.state === 'SPAR_BOOP' ||
        this.state === 'MELON_CHASE' ||
        this.state === 'MELON_NUDGE' ||
        this.state === 'TUG_APPROACH' ||
        this.state === 'TUG_PULL' ||
        this.state === 'TUG_TUMBLE' ||
        this.state === 'TUG_RETURN' ||
        this.state === 'BUBBLE_CHASE' ||
        this.state === 'BUBBLE_POP' ||
        this.state === 'BUDDY_PLAY' ||
        this.state === 'BUDDY_SPAR' ||
        this.state === 'BUDDY_FLYBY' ||
        this.state === 'BUDDY_PARADE' ||
        this.state === 'BUDDY_GATHER_POSE' ||
        this.state === 'BUDDY_PASS' ||
        this.state === 'BUDDY_BAND_JAM' ||
        this.state === 'BUDDY_SKY_BOOP' ||
        this.state === 'TRICK' ||
        this.state === 'HOP_UP' ||
        this.isFlyingState();
      stepCozyMoods(this.moods, dt, this.state === 'SLEEPING', activePlay);
      this.updateThoughtBubble(dt, (area.hideouts?.length ?? 0) > 0);
    }
    if (this.fullTummyDeclineTimer > 0) {
      this.fullTummyDeclineTimer = Math.max(0, this.fullTummyDeclineTimer - dt);
    }
    if (this.menuAnticipationTimer > 0) {
      this.menuAnticipationTimer = Math.max(0, this.menuAnticipationTimer - dt);
    }
    if (this.tugCooldown > 0) {
      this.tugCooldown = Math.max(0, this.tugCooldown - dt);
    }
    if (this.slowPetCooldown > 0) {
      this.slowPetCooldown = Math.max(0, this.slowPetCooldown - dt);
    }
    if (this.fastTickleCooldown > 0) {
      this.fastTickleCooldown = Math.max(0, this.fastTickleCooldown - dt);
    }
    if (this.state !== 'PETTED' && this.state !== 'GROOMING_PREEN') {
      this.slowPetSec = Math.max(0, this.slowPetSec - dt * 0.8);
    }
    if (this.state !== 'TICKLED') {
      this.fastTickleSec = Math.max(0, this.fastTickleSec - dt * 1.1);
    }

    switch (this.state) {
      case 'EGG_IDLE':
        this.yaw = Math.atan2(playerPos.x - this.x, playerPos.z - this.z);
        this.eggInviteTimer -= dt;
        if (this.eggInviteTimer <= 0) {
          // Faster playful wiggle-peeps as the egg gets closer to hatching!
          this.eggInviteTimer = Math.max(2.6, 5.4 - this.eggTaps * 0.7) + this.rng() * 1.4;
          this.pendingEvents.push({ type: 'egg_wiggle_invite', eggTaps: this.eggTaps });
        }
        break;

      case 'EGG_HATCHING':
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec);
        if (this.stateTimer >= cfg.hatchAnimDurationSec) {
          this.pendingEvents.push({ type: 'chirp', energy: 0.7 });
          if (area.nestZone && this.isInsideNestBed(area)) {
            this.beginNestHopOut(area, safePlayerPos);
          } else {
            this.state = 'IDLE';
            this.stateTimer = 0;
            this.nextActionDelay = 2.0;
          }
        }
        break;

      case 'HAPPY_HOP':
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec);
        if (this.stateTimer >= cfg.happyHopDurationSec) {
          this.state = this.perchedOnHand ? 'HAND_PERCHED' : 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 1.8;
        }
        break;

      case 'TRICK':
        if (this.highFiveBuddyPartnerId !== null) {
          this.faceToward(
            this.highFiveBuddyTargetX,
            this.highFiveBuddyTargetZ,
            dt,
            cfg.turnSpeedRadPerSec * 1.8,
          );
          if (!this.highFiveBuddySent && this.stateTimer >= 0.46) {
            this.highFiveBuddySent = true;
            this.grantBond(10, 'playdate');
            this.pendingEvents.push({
              type: 'buddy_highfive_connect',
              partnerId: this.highFiveBuddyPartnerId,
              x: (this.x + this.highFiveBuddyTargetX) * 0.5,
              y: this.y + 0.32 * getPetScale(this.profile),
              z: (this.z + this.highFiveBuddyTargetZ) * 0.5,
            });
          }
        } else if (this.trickClipOverride === 'startle_giggle') {
          this.faceToward(this.buddyTargetX, this.buddyTargetZ, dt, cfg.turnSpeedRadPerSec * 1.8);
        } else {
          this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.1);
        }
        if (this.stateTimer >= this.activeTrickDuration) {
          const shouldCuddleNap = this.wantNap && this.activeTrick === 'yawn_stretch';
          this.highFiveBuddyPartnerId = null;
          this.highFiveBuddySent = false;
          this.trickClipOverride = null;
          this.buddyLookTarget = null;
          if (this.queuedComboTrick) {
            const followUp = this.queuedComboTrick;
            this.queuedComboTrick = null;
            this.performTrick(followUp, false);
          } else if (shouldCuddleNap && !this.perchedOnHand) {
            this.toggleNap(area);
          } else if (
            !this.perchedOnHand &&
            area.nestZone &&
            this.activeTrick === 'yawn_stretch' &&
            this.isInsideNestBed(area)
          ) {
            this.beginNestHopOut(area, safePlayerPos);
          } else {
            this.state = this.perchedOnHand ? 'HAND_PERCHED' : 'IDLE';
            this.stateTimer = 0;
            this.nextActionDelay = 1.8 + this.rng() * 1.5;
          }
        }
        break;

      case 'SURPRISE_EMOTE': {
        // Keep friendly eye-oriented waves/bows/wiggles aimed toward the kid (stay steady during tail_chase!).
        if (this.activeSurprise !== 'tail_chase') {
          this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.15);
        }
        if (this.stateTimer >= this.activeSurpriseDuration) {
          this.activeSurprise = null;
          this.state = this.perchedOnHand
            ? 'HAND_PERCHED'
            : this.currentRoostId !== null
              ? 'HIGH_ROOSTED'
              : 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay =
            this.currentRoostId !== null ? 3.5 + this.rng() * 2.5 : 2.0 + this.rng() * 1.8;
        }
        break;
      }

      case 'TAKEOFF': {
        const dur = 0.78;
        const u = Math.min(1, this.stateTimer / dur);
        const eased = 1 - Math.pow(1 - u, 2);
        const targetLiftY = Math.min(
          area.floorY + cfg.cruiseMaxHeightM,
          Math.max(this.takeoffStartY + 0.42, area.floorY + 0.65),
        );
        this.y = this.takeoffStartY + (targetLiftY - this.takeoffStartY) * eased;
        this.pitch = -0.26 * (1 - u * 0.4);
        this.roll *= Math.exp(-dt * 8);
        const targetHand = this.getTargetHandOffer();
        if (this.takeoffNextState === 'APPROACH_HAND_PERCH' && targetHand) {
          this.faceToward(targetHand.x, targetHand.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        } else if (this.takeoffNextState === 'FLY_TO_TARGET') {
          this.faceToward(this.flyTarget.x, this.flyTarget.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        } else if (this.takeoffNextState === 'CLAP_RECALL') {
          this.faceToward(this.clapRecallTarget.x, this.clapRecallTarget.z, dt, cfg.turnSpeedRadPerSec * 1.5);
        } else if (this.takeoffNextState === 'THERMAL_SOAR' && this.activeThermal?.active) {
          this.faceToward(this.activeThermal.x, this.activeThermal.z, dt, cfg.turnSpeedRadPerSec * 1.3);
        } else if (this.takeoffNextState === 'FLY_TO_ROOST' && this.targetRoost) {
          this.faceToward(this.targetRoost.x, this.targetRoost.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        } else if (this.takeoffNextState === 'FLY_TO_WALL' && this.activeWallCling) {
          this.faceToward(this.activeWallCling.x, this.activeWallCling.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        } else if (this.takeoffNextState === 'BUBBLE_CHASE' && this.activeBubble) {
          this.faceToward(this.activeBubble.x, this.activeBubble.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        } else if (this.takeoffNextState === 'BUDDY_FLYBY') {
          this.faceToward(this.buddyFlybyOver.x, this.buddyFlybyOver.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        } else if (this.takeoffNextState === 'BUDDY_PARADE') {
          this.faceToward(
            this.buddyParadeFlyTarget.x,
            this.buddyParadeFlyTarget.z,
            dt,
            cfg.turnSpeedRadPerSec * 1.3,
          );
        } else if (this.takeoffNextState === 'BUDDY_GATHER_POSE') {
          this.faceToward(this.gatherPoseSlot.x, this.gatherPoseSlot.z, dt, cfg.turnSpeedRadPerSec * 1.5);
        } else if (this.takeoffNextState === 'BUDDY_BAND_JAM') {
          this.faceToward(this.buddyBandSlot.x, this.buddyBandSlot.z, dt, cfg.turnSpeedRadPerSec * 1.5);
        } else if (this.takeoffNextState === 'BUDDY_SKY_BOOP') {
          this.faceToward(
            this.buddySkyBoopTarget.x,
            this.buddySkyBoopTarget.z,
            dt,
            cfg.turnSpeedRadPerSec * 1.6,
          );
        }
        if (this.stateTimer >= dur) {
          this.state = this.takeoffNextState;
          this.stateTimer = 0;
          this.flyGlideMode = false;
          this.flyGlideTimer = 1.2 + this.rng() * 1.4;
          if (this.state === 'FLY_PATROL' && this.flyWaypointsLeft <= 0) {
            this.flyWaypointsLeft = 2 + Math.floor(this.rng() * 3);
            this.flyTarget = this.sampleFlightPoint(area);
          }
        }
        break;
      }

      case 'FLY_PATROL': {
        const bestHand = this.getBestOfferedHand();
        if (bestHand && cfg.canPerchOnHand && this.handPerchCooldown <= 0) {
          this.targetPerchSide = bestHand.side;
          this.wasHandShuttle = false;
          this.boomerangPending = false;
          this.state = 'APPROACH_HAND_PERCH';
          this.stateTimer = 0;
          break;
        }
        // If a newly scanned wall/tall cabinet blocked the active flight target, pick a fresh clear waypoint immediately!
        if (!isAirspaceClear(area, this.flyTarget.x, this.flyTarget.y, this.flyTarget.z, 0.24)) {
          this.flyTarget = this.sampleFlightPoint(area);
        }
        const reached = this.flyToward3D(area, this.flyTarget, cfg.flightSpeedMps, dt, true);
        if (reached || this.stateTimer > 7.5) {
          this.flyWaypointsLeft -= 1;
          this.stateTimer = 0;
          if (this.boomerangPending && bestHand && cfg.canPerchOnHand) {
            // Boomerang return straight onto the player's still-offered palm after a joyful room loop!
            this.boomerangPending = false;
            this.handPerchCooldown = 0;
            this.targetPerchSide = bestHand.side;
            this.wasHandShuttle = false;
            this.state = 'APPROACH_HAND_PERCH';
            break;
          }
          if (this.flyWaypointsLeft <= 0) {
            this.boomerangPending = false;
            // Pick a natural hawk-like landing spot: High Roost (35%), Wall Cling (22%), Couch/Table (23%), or Floor/Nest (20%)!
            const roll = this.rng();
            if (area.highRoosts.length > 0 && roll < 0.35) {
              const roost = area.highRoosts[Math.floor(this.rng() * area.highRoosts.length)];
              this.targetRoost = roost;
              this.state = 'FLY_TO_ROOST';
              this.stateTimer = 0;
            } else if (area.wallClings.length > 0 && roll < 0.57) {
              this.activeWallCling = area.wallClings[Math.floor(this.rng() * area.wallClings.length)];
              this.wallClingDuration = 5.5 + this.rng() * 2.5;
              this.state = 'FLY_TO_WALL';
              this.stateTimer = 0;
            } else if (area.hopSurfaces.length > 0 && roll < 0.8) {
              const surf = area.hopSurfaces[Math.floor(this.rng() * area.hopSurfaces.length)];
              const pt = sampleHopSurfacePoint(surf, this.rng);
              this.flyTarget = { x: pt.x, y: surf.surfaceY, z: pt.z };
              this.flyDestinationSurfaceId = surf.id;
              this.state = 'FLY_TO_TARGET';
            } else {
              const pt = sampleWanderPoint(area, this.nestX, this.nestZ, this.rng);
              this.flyTarget = { x: pt.x, y: area.floorY, z: pt.z };
              this.flyDestinationSurfaceId = null;
              this.state = 'FLY_TO_TARGET';
            }
          } else {
            this.flyTarget = this.sampleFlightPoint(area);
          }
        }
        break;
      }

      case 'FLY_TO_TARGET': {
        const bestHand = this.getBestOfferedHand();
        if (!this.wantNap && bestHand && cfg.canPerchOnHand && this.handPerchCooldown <= 0) {
          this.targetPerchSide = bestHand.side;
          this.wasHandShuttle = false;
          this.state = 'APPROACH_HAND_PERCH';
          this.stateTimer = 0;
          break;
        }
        const nestArchClearance = this.wantNap && this.isNapTargetInsideNest(area) ? 0.44 : 0.24;
        const approachPt: WorldPoint3 = {
          x: this.flyTarget.x,
          y: this.flyTarget.y + nestArchClearance,
          z: this.flyTarget.z,
        };
        const arrived = this.flyToward3D(area, approachPt, cfg.flightSpeedMps * 1.05, dt, false);
        if (arrived || this.stateTimer > 8.0) {
          this.startLanding(this.flyTarget, this.flyDestinationSurfaceId, false);
        }
        break;
      }

      case 'APPROACH_HAND_PERCH': {
        const perch = this.getTargetHandOffer();
        if (!perch || !perch.offered) {
          this.wasHandShuttle = false;
          this.flyWaypointsLeft = 2;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        const approachPt: WorldPoint3 = {
          x: perch.x,
          y: perch.y + 0.16,
          z: perch.z,
        };
        const dist3 = Math.hypot(approachPt.x - this.x, approachPt.y - this.y, approachPt.z - this.z);
        const speed = dist3 < 0.45 ? cfg.flightSpeedMps * 0.72 : cfg.flightSpeedMps * 1.18;
        const arrived = this.flyToward3D(area, approachPt, speed, dt, false);
        if (arrived || dist3 < 0.16) {
          this.startLanding({ x: perch.x, y: perch.y, z: perch.z }, null, true);
        }
        break;
      }

      case 'LANDING': {
        const dur = 0.76;
        const perch = this.landToHand ? this.getTargetHandOffer() : null;
        // Track live hand position while flaring down onto the player's palm!
        if (this.landToHand) {
          if (!perch || !perch.offered) {
            this.wasHandShuttle = false;
            this.flyWaypointsLeft = 2;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
            break;
          }
          this.landEnd.x = perch.x;
          this.landEnd.y = perch.y;
          this.landEnd.z = perch.z;
        }

        const u = Math.min(1, this.stateTimer / dur);
        const eased = 1 - Math.pow(1 - u, 3);
        this.x = this.landStart.x + (this.landEnd.x - this.landStart.x) * eased;
        this.y = this.landStart.y + (this.landEnd.y - this.landStart.y) * eased;
        this.z = this.landStart.z + (this.landEnd.z - this.landStart.z) * eased;
        this.pitch = 0.2 * (1 - u);
        this.roll *= Math.exp(-dt * 10);

        if (this.landToHand && perch) {
          const diff = normalizeAngle(perch.facingYaw - this.yaw);
          const maxTurn = cfg.turnSpeedRadPerSec * 1.8 * dt;
          this.yaw = normalizeAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
        }

        if (this.stateTimer >= dur) {
          this.x = this.landEnd.x;
          this.y = this.landEnd.y;
          this.z = this.landEnd.z;
          this.pitch = 0;
          this.roll = 0;
          if (this.landToHand) {
            const landedSide = this.targetPerchSide;
            const otherSide: HandPerchSide = landedSide === 'right' ? 'left' : 'right';
            this.perchedOnHand = true;
            this.perchedHandSide = landedSide;
            this.shuttleCooldown = 0.7;
            this.otherHandOfferedOnLand = Boolean(this.handOffers[otherSide]?.offered);
            this.currentSurfaceId = null;
            this.state = 'HAND_PERCHED';
            this.stateTimer = 0;
            const didShuttle = this.wasHandShuttle;
            this.wasHandShuttle = false;
            this.grantBond(didShuttle ? 18 : 14, 'falconry');
            this.pendingEvents.push({ type: 'hand_perch_land', side: landedSide });
            if (didShuttle) {
              this.pendingEvents.push({ type: 'hand_shuttle_land', side: landedSide });
            }
            this.pendingEvents.push({ type: 'chirp', energy: 0.96 });
          } else {
            this.perchedOnHand = false;
            this.perchedHandSide = null;
            this.currentSurfaceId = this.landDestinationSurfaceId;
            this.elevatedWandersLeft = this.currentSurfaceId ? 1 : 0;
            this.pendingEvents.push({ type: 'hop_land', direction: this.currentSurfaceId ? 'up' : 'down' });
            if (this.wantNap && this.currentSurfaceId === null) {
              const targetX = this.nestX + this.napOffsetX;
              const targetZ = this.nestZ + this.napOffsetZ;
              const napInBowl = this.isNapTargetInsideNest(area);
              if (Math.hypot(targetX - this.x, targetZ - this.z) <= 0.36) {
                this.wantNap = false;
                if (napInBowl) this.y = area.floorY + NEST_CUSHION_Y_OFFSET;
                this.state = 'SLEEPING';
                this.stateTimer = 0;
                this.zzzTimer = 0.8;
              } else {
                const napGoal =
                  napInBowl && area.nestZone
                    ? getNestFrontEntryPoint(area, area.nestZone, 0.06)
                    : clampToPlayArea(area, targetX, targetZ);
                this.pathQueue = findFloorPath(area, this.x, this.z, napGoal.x, napGoal.z);
                this.isRunning = false;
                this.state = 'WANDER';
                this.stateTimer = 0;
              }
            } else {
              this.state = 'IDLE';
              this.stateTimer = 0;
              this.nextActionDelay = 2.0 + this.rng() * 2.2;
            }
          }
        }
        break;
      }

      case 'AIR_FISH_INTERCEPT': {
        const treat = this.activeTreat;
        if (!treat || treat.type !== 'fish') {
          this.flyWaypointsLeft = 2;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        if (!treat.airborne && this.y <= area.floorY + 0.34) {
          this.state = 'SEEK_TREAT';
          this.stateTimer = 0;
          break;
        }

        const beakY = this.y + 0.14;
        const actualDist = Math.hypot(treat.x - this.x, treat.y - beakY, treat.z - this.z);
        const interceptSpeed = cfg.flightSpeedMps * 1.82;
        const leadTime = treat.airborne ? Math.min(0.42, actualDist / Math.max(0.6, interceptSpeed)) : 0;
        const aimPt: WorldPoint3 = {
          x: treat.x + (treat.vx ?? 0) * leadTime,
          y: Math.max(
            area.floorY + 0.16,
            treat.y + (treat.vy ?? 0) * leadTime - 0.5 * 4.0 * leadTime * leadTime - 0.1,
          ),
          z: treat.z + (treat.vz ?? 0) * leadTime,
        };
        this.flyToward3D(area, aimPt, interceptSpeed, dt, false);

        const postDist = Math.hypot(treat.x - this.x, treat.y - (this.y + 0.14), treat.z - this.z);
        if (postDist <= 0.42 || actualDist <= 0.42) {
          const catchX = treat.x;
          const catchY = treat.y;
          const catchZ = treat.z;
          const caughtTreatId = treat.id;
          this.activeTreat = null;
          this.treatWasHeld = false;
          if (this.profile.bondV3.charges.feed < 1.0 - 1e-6) {
            this.fullTummyDeclineTimer = 1.65;
            this.activeThought = 'full_tummy';
            this.thoughtSource = 'full_tummy';
            this.thoughtVisibleTimer = 3.6;
            this.pendingEvents.push({
              type: 'tummy_full_decline',
              treat: 'fish',
              treatId: caughtTreatId,
            });
            this.pendingEvents.push({
              type: 'happy_satiated',
              category: 'feed',
              tummyFull: true,
              reason: 'bucket_empty',
            });
            this.flyWaypointsLeft = 1;
            this.flyGlideMode = true;
            this.flyGlideTimer = 1.6;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
            break;
          }
          this.moods.hunger = Math.max(0.05, this.moods.hunger - 0.42);
          this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.22);
          this.grantBond(20, 'feed', { milestoneTrigger: 'first_signature_triumph' });
          this.pendingEvents.push({
            type: 'air_fish_catch',
            x: catchX,
            y: catchY,
            z: catchZ,
            treatId: caughtTreatId,
          });
          this.pendingEvents.push({ type: 'treat_consumed', treat: 'fish', treatId: caughtTreatId });
          this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
          this.flyWaypointsLeft = 2;
          this.flyGlideMode = true;
          this.flyGlideTimer = 2.0;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
        }
        break;
      }

      case 'THERMAL_SOAR': {
        const thermal = this.activeThermal;
        if (!thermal || !thermal.active) {
          this.thermalRollTimer = -1;
          this.flyWaypointsLeft = 2;
          this.flyGlideMode = true;
          this.flyGlideTimer = 1.6;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        const bestHand = this.getBestOfferedHand();
        if (bestHand && cfg.canPerchOnHand && this.handPerchCooldown <= 0) {
          this.thermalRollTimer = -1;
          this.targetPerchSide = bestHand.side;
          this.wasHandShuttle = false;
          this.state = 'APPROACH_HAND_PERCH';
          this.stateTimer = 0;
          break;
        }

        const angularSpeed = 2.15;
        this.thermalAngle += angularSpeed * dt;
        const orbitR = Math.max(0.36, thermal.radius * 0.85);
        const orbitX = thermal.x + Math.cos(this.thermalAngle) * orbitR;
        const orbitZ = thermal.z + Math.sin(this.thermalAngle) * orbitR;

        const pull = 1 - Math.exp(-dt * 4.5);
        const nextX = this.x + (orbitX - this.x) * pull;
        const nextZ = this.z + (orbitZ - this.z) * pull;
        const wallPad = Math.max(area.margin, 0.28);
        const spanX = Math.max(0.25, area.halfWidth - wallPad);
        const spanZ = Math.max(0.25, area.halfDepth - wallPad);
        this.x = Math.max(area.centerX - spanX, Math.min(area.centerX + spanX, nextX));
        this.z = Math.max(area.centerZ - spanZ, Math.min(area.centerZ + spanZ, nextZ));

        const ceilingY = Math.min(area.floorY + 2.15, thermal.topY);
        if (this.y < ceilingY) {
          this.y = Math.min(ceilingY, this.y + 0.38 * dt);
        }

        const tangentYaw = Math.atan2(-Math.sin(this.thermalAngle), Math.cos(this.thermalAngle));
        const yawDiff = normalizeAngle(tangentYaw - this.yaw);
        const maxTurn = cfg.turnSpeedRadPerSec * 1.45 * dt;
        this.yaw = normalizeAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, yawDiff)));

        // Celebratory 360° barrel roll near the top of the thermal updraft!
        if (!this.thermalBarrelRolled && this.y >= ceilingY - 0.38 && this.stateTimer >= 1.0) {
          this.thermalBarrelRolled = true;
          this.thermalRollTimer = 0;
          this.grantBond(14, 'flight');
          this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.18);
          this.pendingEvents.push({ type: 'thermal_barrel_roll' });
          this.pendingEvents.push({ type: 'chirp', energy: 0.98 });
        }

        const attBlend = 1 - Math.exp(-dt * 8);
        this.pitch += (-0.15 - this.pitch) * attBlend;
        if (this.thermalRollTimer >= 0) {
          this.thermalRollTimer += dt;
          const rollDur = 0.72;
          const u = Math.min(1, this.thermalRollTimer / rollDur);
          this.roll = -0.44 + u * Math.PI * 2;
          if (u >= 1) {
            this.thermalRollTimer = -1;
            this.roll = -0.44;
          }
        } else {
          this.roll += (-0.44 - this.roll) * attBlend;
        }
        break;
      }

      case 'CLAP_RECALL': {
        const bestHand = this.getBestOfferedHand();
        if (bestHand && cfg.canPerchOnHand) {
          this.targetPerchSide = bestHand.side;
          this.wasHandShuttle = false;
          this.state = 'APPROACH_HAND_PERCH';
          this.stateTimer = 0;
          break;
        }
        const dist = Math.hypot(
          this.clapRecallTarget.x - this.x,
          this.clapRecallTarget.y - this.y,
          this.clapRecallTarget.z - this.z,
        );
        if (dist > 0.22) {
          this.flyToward3D(area, this.clapRecallTarget, cfg.flightSpeedMps * 1.48, dt, false);
        } else {
          // Hover eagerly right in front of the player waiting for an outstretched hand!
          this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
          this.pitch += (0.06 - this.pitch) * (1 - Math.exp(-dt * 8));
          this.roll *= Math.exp(-dt * 8);
          this.y = this.clapRecallTarget.y + Math.sin(this.stateTimer * 5.2) * 0.035;
          this.flapSoundTimer -= dt;
          if (this.flapSoundTimer <= 0) {
            this.flapSoundTimer = 0.48;
            this.pendingEvents.push({ type: 'wing_flap', intensity: 0.72 });
          }
        }
        if (this.stateTimer >= 4.5) {
          this.flyWaypointsLeft = 2;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
        }
        break;
      }

      case 'HOOP_RUN': {
        let hoop = this.activeHoops.find((h) => h.id === this.targetHoopId && !h.passed);
        if (!hoop) {
          hoop = this.activeHoops.find((h) => !h.passed);
          if (hoop) {
            this.beginHoopApproach(hoop);
          } else {
            this.flyWaypointsLeft = 2;
            this.flyGlideMode = true;
            this.flyGlideTimer = 1.6;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
            break;
          }
        }

        const entryPt: WorldPoint3 = {
          x: hoop.x + hoop.nx * (0.48 * this.hoopSideSign),
          y: Math.max(area.floorY + 0.35, hoop.y + hoop.ny * (0.48 * this.hoopSideSign)),
          z: hoop.z + hoop.nz * (0.48 * this.hoopSideSign),
        };
        const exitPt: WorldPoint3 = {
          x: hoop.x - hoop.nx * (0.48 * this.hoopSideSign),
          y: Math.max(area.floorY + 0.35, hoop.y - hoop.ny * (0.48 * this.hoopSideSign)),
          z: hoop.z - hoop.nz * (0.48 * this.hoopSideSign),
        };

        if (this.hoopPhase === 'align') {
          const distEntry = Math.hypot(entryPt.x - this.x, entryPt.y - this.y, entryPt.z - this.z);
          const arrivedEntry = this.flyToward3D(area, entryPt, cfg.flightSpeedMps * 1.35, dt, false);
          if (arrivedEntry || distEntry <= 0.28 || this.stateTimer > 2.6) {
            this.hoopPhase = 'thread';
            this.stateTimer = 0;
          }
        } else {
          this.flyGlideMode = true;
          this.flyToward3D(area, exitPt, cfg.flightSpeedMps * 1.52, dt, false);
          this.flyGlideMode = true;
          const distCenter = Math.hypot(hoop.x - this.x, hoop.y - this.y, hoop.z - this.z);
          const sideNow =
            (this.x - hoop.x) * hoop.nx + (this.y - hoop.y) * hoop.ny + (this.z - hoop.z) * hoop.nz;
          const crossedPlane = sideNow * this.hoopSideSign <= 0.04 && distCenter <= hoop.radius * 1.25;
          if (distCenter <= Math.max(0.24, hoop.radius * 0.86) || crossedPlane || this.stateTimer > 2.2) {
            this.hoopCombo += 1;
            this.hoopComboTimer = 6.5;
            this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.16);
            this.grantBond(14 + Math.min(14, (this.hoopCombo - 1) * 3), 'flight');
            this.pendingEvents.push({
              type: 'hoop_pass',
              hoopId: hoop.id,
              combo: this.hoopCombo,
              x: hoop.x,
              y: hoop.y,
              z: hoop.z,
            });
            this.pendingEvents.push({ type: 'chirp', energy: 0.98 });

            const next = this.activeHoops.find((h) => !h.passed && h.id !== hoop.id);
            if (next) {
              this.beginHoopApproach(next);
              this.stateTimer = 0;
            } else {
              this.targetHoopId = -1;
              this.flyWaypointsLeft = 2;
              this.flyGlideMode = true;
              this.flyGlideTimer = 1.8;
              this.flyTarget = this.sampleFlightPoint(area);
              this.state = 'FLY_PATROL';
              this.stateTimer = 0;
            }
          }
        }
        break;
      }

      case 'TREASURE_SWOOP': {
        const treasure = this.activeTreasure;
        if (!treasure || !treasure.active || treasure.heldByUser) {
          this.flyWaypointsLeft = 2;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        const grabPt: WorldPoint3 = {
          x: treasure.x,
          y: Math.max(area.floorY + 0.16, treasure.y + 0.12),
          z: treasure.z,
        };
        this.flyToward3D(area, grabPt, cfg.flightSpeedMps * 1.44, dt, false);
        const dist = Math.hypot(grabPt.x - this.x, grabPt.y - this.y, grabPt.z - this.z);
        if (dist <= 0.3 || this.stateTimer > 6.5) {
          this.carryingTreasure = true;
          this.state = 'TREASURE_RETURN';
          this.stateTimer = 0;
          this.pendingEvents.push({ type: 'treasure_pickup' });
          this.pendingEvents.push({ type: 'wing_flap', intensity: 0.96 });
          this.pendingEvents.push({ type: 'chirp', energy: 0.94 });
        }
        break;
      }

      case 'TREASURE_RETURN': {
        if (!this.carryingTreasure) {
          this.flyWaypointsLeft = 2;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        const bestHand = this.getBestOfferedHand();
        const dropTarget: WorldPoint3 = bestHand
          ? { x: bestHand.offer.x, y: bestHand.offer.y + 0.22, z: bestHand.offer.z }
          : { x: this.nestX, y: area.floorY + 0.32, z: this.nestZ };
        this.flyToward3D(area, dropTarget, cfg.flightSpeedMps * 1.24, dt, false);
        const dist = Math.hypot(dropTarget.x - this.x, dropTarget.y - this.y, dropTarget.z - this.z);
        if (dist <= 0.28 || this.stateTimer > 7.5) {
          const toHand = Boolean(bestHand);
          this.carryingTreasure = false;
          this.treasureDeliverCooldown = 3.2;
          this.moods.affection = Math.min(1, this.moods.affection + 0.22);
          this.grantBond(toHand ? 20 : 16, 'falconry');
          this.pendingEvents.push({
            type: 'treasure_deliver',
            toHand,
            x: bestHand ? bestHand.offer.x : this.nestX,
            y: bestHand ? bestHand.offer.y + 0.04 : area.floorY + 0.06,
            z: bestHand ? bestHand.offer.z : this.nestZ,
          });
          this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
          if (bestHand && cfg.canPerchOnHand) {
            this.targetPerchSide = bestHand.side;
            this.wasHandShuttle = false;
            this.state = 'APPROACH_HAND_PERCH';
            this.stateTimer = 0;
          } else {
            this.flyWaypointsLeft = 2;
            this.flyGlideMode = true;
            this.flyGlideTimer = 1.6;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          }
        }
        break;
      }

      case 'GROOMING_PREEN': {
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.65);
        this.petHoldTimer -= dt;
        // One-click Groom triggers (Fun drawer / keyboard) advance the unified bout smoothly so they earn CARE_TOUCH BP/Stamps/Desires!
        if (this.triggeredGroomActive && !this.triggeredGroomAwarded) {
          this.petBoutSec += dt;
          this.petBoutIdleDecay = 4.5;
          if (this.petBoutSec >= 0.75 || this.petHoldTimer <= 0) {
            this.triggeredGroomAwarded = true;
            this.petBoutSec = 0;
            this.petBoutTravelM = 0;
            this.grantBond(14, 'groom', { milestoneTrigger: 'first_trust_touch' });
          }
        }
        if (this.petHoldTimer <= 0) {
          this.activeGroomZone = null;
          this.triggeredGroomActive = false;
          this.triggeredGroomAwarded = false;
          this.state = this.perchedOnHand ? 'HAND_PERCHED' : this.currentRoostId ? 'HIGH_ROOSTED' : 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 2.0 + this.rng() * 1.6;
        }
        break;
      }

      case 'SPAR_PREP': {
        // Baby Triceratops lowers its frill, faces your offered palm, and scrapes its front foot twice!
        if (!this.sparOneShot && !this.sparOfferHeld) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        this.faceToward(this.sparTarget.x, this.sparTarget.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        if (!this.sparPawEventSent && this.stateTimer >= 0.28) {
          this.sparPawEventSent = true;
          this.pendingEvents.push({ type: 'spar_paw_scrape' });
        }
        if (this.stateTimer >= 0.98) {
          this.state = 'SPAR_CHARGE';
          this.stateTimer = 0;
          this.repathTimer = 0;
        }
        break;
      }

      case 'SPAR_CHARGE': {
        if (!this.sparOneShot && !this.sparOfferHeld) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        const safeGoal = this.clampToCurrentSurface(area, this.sparTarget.x, this.sparTarget.z);
        const dist = Math.hypot(safeGoal.x - this.x, safeGoal.z - this.z);
        const stopDist = 0.28 * getPetScale(this.profile);
        if (dist <= stopDist + 0.08 || this.stateTimer >= 2.2) {
          this.faceToward(this.sparTarget.x, this.sparTarget.z, dt, cfg.turnSpeedRadPerSec * 2.5);
          this.pathQueue = [];
          this.sparBoopSent = false;
          this.clipNonce += 1;
          this.state = 'SPAR_BOOP';
          this.stateTimer = 0;
          break;
        }
        this.moveToward(area, safeGoal.x, safeGoal.z, cfg.runSpeedMps * 1.18, dt, true);
        break;
      }

      case 'SPAR_BOOP': {
        this.faceToward(this.sparTarget.x, this.sparTarget.z, dt, cfg.turnSpeedRadPerSec * 1.2);
        if (!this.sparBoopSent && this.stateTimer >= 0.26) {
          this.sparBoopSent = true;
          this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.22);
          this.moods.affection = Math.min(1, this.moods.affection + 0.12);
          this.grantBond(18, 'spar');
          const boopX = this.x + Math.sin(this.yaw) * 0.24 * getPetScale(this.profile);
          const boopZ = this.z + Math.cos(this.yaw) * 0.24 * getPetScale(this.profile);
          this.pendingEvents.push({
            type: 'spar_boop_hit',
            side: this.sparSide,
            x: boopX,
            y: this.y + 0.22 * getPetScale(this.profile),
            z: boopZ,
          });
        }
        // Gentle comic recoil hop backward right after booping the palm!
        if (this.stateTimer >= 0.3 && this.stateTimer <= 0.65) {
          const backX = this.x - Math.sin(this.yaw) * 0.26 * dt;
          const backZ = this.z - Math.cos(this.yaw) * 0.26 * dt;
          const safeBack =
            this.currentSurfaceId === null
              ? stepFloorSafe(area, this.x, this.z, backX, backZ)
              : this.clampToCurrentSurface(area, backX, backZ);
          this.x = safeBack.x;
          this.z = safeBack.z;
        }
        if (this.stateTimer >= 1.1) {
          this.sparOneShot = false;
          this.sparCooldown = 2.4;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.6 + this.rng() * 1.4;
        }
        break;
      }

      case 'MELON_CHASE': {
        const melon = this.activeMelon;
        if (!melon || !melon.active || melon.heldByUser) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        if (this.shouldHopDownForTarget(area, melon.x, melon.y, melon.z)) {
          this.initiateHopDown(
            area,
            () => {
              if (this.activeMelon?.active) {
                this.state = 'MELON_CHASE';
                this.stateTimer = 0;
              }
            },
            { x: melon.x, z: melon.z },
          );
          break;
        }

        // Compute ideal bowling push direction: toward standing Bowling Blocks if present, else away from player!
        let dirX = melon.x - this.x;
        let dirZ = melon.z - this.z;
        if (melon.targetBlockX !== undefined && melon.targetBlockZ !== undefined) {
          dirX = melon.targetBlockX - melon.x;
          dirZ = melon.targetBlockZ - melon.z;
        } else {
          dirX = melon.x - safePlayerPos.x;
          dirZ = melon.z - safePlayerPos.z;
        }
        const dirLen = Math.hypot(dirX, dirZ);
        if (dirLen > 0.05) {
          dirX /= dirLen;
          dirZ /= dirLen;
        } else {
          dirX = Math.sin(this.yaw);
          dirZ = Math.cos(this.yaw);
        }
        this.melonPushDirX = dirX;
        this.melonPushDirZ = dirZ;

        // Approach the launch point neatly behind the melon so the Triceratops bowls it straight!
        const behind = clampToPlayArea(area, melon.x - dirX * 0.28, melon.z - dirZ * 0.28);
        const distToMelon = Math.hypot(melon.x - this.x, melon.z - this.z);
        const distToBehind = Math.hypot(behind.x - this.x, behind.z - this.z);

        if (distToBehind <= 0.18 || (distToMelon <= 0.34 && this.stateTimer > 1.2) || this.stateTimer > 5.0) {
          this.pathQueue = [];
          this.melonNudgeSent = false;
          this.clipNonce += 1;
          this.state = 'MELON_NUDGE';
          this.stateTimer = 0;
          break;
        }
        if (this.shouldReplanToward(behind.x, behind.z)) {
          this.repathTimer = 0.35;
          this.pathQueue = findFloorPath(area, this.x, this.z, behind.x, behind.z);
        }
        const melonStatus = this.followPath(area, cfg.runSpeedMps * 0.96, dt, true);
        if (melonStatus === 'stuck') {
          if (distToMelon <= 0.5) {
            this.pathQueue = [];
            this.melonNudgeSent = false;
            this.clipNonce += 1;
            this.state = 'MELON_NUDGE';
            this.stateTimer = 0;
          } else {
            this.melonNudgeCooldown = 3.2;
            this.emitTargetUnreachable('melon', melon.x, melon.z);
          }
        }
        break;
      }

      case 'MELON_NUDGE': {
        const melon = this.activeMelon;
        if (!melon || !melon.active) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        this.faceToward(melon.x, melon.z, dt, cfg.turnSpeedRadPerSec * 2.2);
        if (!this.melonNudgeSent && this.stateTimer >= 0.3) {
          this.melonNudgeSent = true;
          this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.18);
          if (melon.targetBlockX === undefined) {
            this.grantBond(12, 'bowling');
          }
          this.pendingEvents.push({
            type: 'melon_nudge',
            dirX: this.melonPushDirX,
            dirZ: this.melonPushDirZ,
            x: melon.x,
            y: melon.y,
            z: melon.z,
          });
        }
        if (this.stateTimer >= 1.05) {
          this.melonNudgeCooldown = 2.6;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.6 + this.rng() * 1.4;
        }
        break;
      }

      case 'FLY_TO_ROOST': {
        const roost = this.targetRoost;
        if (!roost) {
          this.flyWaypointsLeft = 2;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        const approachPt: WorldPoint3 = { x: roost.x, y: roost.y + 0.14, z: roost.z };
        const arrived = this.flyToward3D(area, approachPt, cfg.flightSpeedMps * 1.18, dt, false, true);
        const dist = Math.hypot(approachPt.x - this.x, approachPt.y - this.y, approachPt.z - this.z);
        if (arrived || dist <= 0.18 || this.stateTimer > 6.5) {
          this.x = roost.x;
          this.y = roost.y;
          this.z = roost.z;
          this.pitch = 0;
          this.roll = 0;
          this.currentRoostId = roost.id;
          this.currentSurfaceId = null;
          this.state = 'HIGH_ROOSTED';
          this.stateTimer = 0;
          this.nextActionDelay = 5.5 + this.rng() * 3.5;
          this.grantBond(12, 'explore');
          this.pendingEvents.push({ type: 'high_roost_land', label: roost.label });
          this.pendingEvents.push({ type: 'chirp', energy: 0.88 });
        }
        break;
      }

      case 'HIGH_ROOSTED': {
        // Survey the living room vigilantly like a perched hawk, looking toward the player!
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.75);
        this.perchChirpTimer -= dt;
        if (this.perchChirpTimer <= 0) {
          this.perchChirpTimer = 3.6 + this.rng() * 2.0;
          this.pendingEvents.push({ type: 'perch_locator_chirp', x: this.x, y: this.y, z: this.z });
        }
        const bestHand = this.getBestOfferedHand();
        if (bestHand && cfg.canPerchOnHand && this.handPerchCooldown <= 0) {
          this.targetPerchSide = bestHand.side;
          this.wasHandShuttle = false;
          this.startTakeoff('APPROACH_HAND_PERCH');
          break;
        }
        if (this.stateTimer >= this.nextActionDelay) {
          this.flyWaypointsLeft = 2 + Math.floor(this.rng() * 2);
          this.flyTarget = this.sampleFlightPoint(area);
          this.startTakeoff('FLY_PATROL');
        } else if (this.surpriseCooldown <= 0 && this.stateTimer >= 2.2) {
          if (this.rng() < SURPRISE_EMOTE_TIMING.perchChance) {
            const distToPlayer = Math.hypot(playerPos.x - this.x, playerPos.z - this.z);
            this.triggerSurpriseEmote(undefined, distToPlayer);
          } else {
            this.surpriseCooldown =
              SURPRISE_EMOTE_TIMING.missRetryMinSec + this.rng() * SURPRISE_EMOTE_TIMING.missRetryRangeSec;
          }
        }
        break;
      }

      case 'FLY_TO_WALL': {
        const wc = this.activeWallCling;
        if (!wc) {
          this.flyWaypointsLeft = 2;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        const clingPt: WorldPoint3 = {
          x: wc.x + wc.nx * 0.14,
          y: wc.y - 0.04,
          z: wc.z + wc.nz * 0.14,
        };
        const arrived = this.flyToward3D(area, clingPt, cfg.flightSpeedMps * 1.22, dt, false, true);
        const dist = Math.hypot(clingPt.x - this.x, clingPt.y - this.y, clingPt.z - this.z);
        if (arrived || dist <= 0.2 || this.stateTimer > 6.5) {
          this.x = clingPt.x;
          this.y = clingPt.y;
          this.z = clingPt.z;
          this.yaw = Math.atan2(wc.nx, wc.nz);
          this.pitch = 0.14;
          this.roll = 0;
          this.currentSurfaceId = null;
          this.currentRoostId = null;
          this.state = 'WALL_CLINGING';
          this.stateTimer = 0;
          this.grantBond(14, 'explore');
          this.pendingEvents.push({ type: 'wall_cling_grab', label: wc.label });
          this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
        }
        break;
      }

      case 'WALL_CLINGING': {
        const wc = this.activeWallCling;
        if (!wc) {
          this.flyWaypointsLeft = 2;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        // Keep snugly hooked onto the vertical wall / window frame while surveying the room!
        this.x = wc.x + wc.nx * 0.14;
        this.y = wc.y - 0.04;
        this.z = wc.z + wc.nz * 0.14;
        this.perchChirpTimer -= dt;
        if (this.perchChirpTimer <= 0) {
          this.perchChirpTimer = 3.8 + this.rng() * 2.0;
          this.pendingEvents.push({ type: 'perch_locator_chirp', x: this.x, y: this.y, z: this.z });
        }
        const targetYaw = Math.atan2(wc.nx, wc.nz);
        const diff = normalizeAngle(targetYaw - this.yaw);
        this.yaw = normalizeAngle(this.yaw + diff * (1 - Math.exp(-dt * 12)));
        this.pitch = 0.14;
        this.roll *= Math.exp(-dt * 10);

        const bestHand = this.getBestOfferedHand();
        if (bestHand && cfg.canPerchOnHand && this.handPerchCooldown <= 0) {
          this.activeWallCling = null;
          this.targetPerchSide = bestHand.side;
          this.wasHandShuttle = false;
          this.pendingEvents.push({ type: 'wall_cling_release' });
          this.state = 'APPROACH_HAND_PERCH';
          this.stateTimer = 0;
          break;
        }

        if (this.stateTimer >= this.wallClingDuration) {
          this.activeWallCling = null;
          this.pendingEvents.push({ type: 'wall_cling_release' });
          this.pendingEvents.push({ type: 'wing_flap', intensity: 0.85 });
          this.flyWaypointsLeft = 2 + Math.floor(this.rng() * 2);
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
        }
        break;
      }

      case 'HAND_PERCHED': {
        // Face player's eyes lovingly while perched on their outstretched hand!
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.9);
        // Accept a treat brought close to its beak with the player's other hand!
        if (this.activeTreat && (!this.activeTreat.held || this.treatHoldGrace <= 0)) {
          const dist3 = Math.hypot(
            this.activeTreat.x - this.x,
            this.activeTreat.y - (this.y + 0.2 * getPetScale(this.profile)),
            this.activeTreat.z - this.z,
          );
          if (dist3 <= 0.28) {
            const consumedId = this.activeTreat.id;
            const offeredType = this.activeTreat.type;
            this.activeTreat = null;
            this.treatWasHeld = false;
            if (offeredType !== 'pepper' && this.profile.bondV3.charges.feed < 1.0 - 1e-6) {
              this.fullTummyDeclineTimer = 1.65;
              this.activeThought = 'full_tummy';
              this.thoughtSource = 'full_tummy';
              this.thoughtVisibleTimer = 3.6;
              this.pendingEvents.push({
                type: 'tummy_full_decline',
                treat: offeredType,
                treatId: consumedId,
              });
              this.pendingEvents.push({
                type: 'happy_satiated',
                category: 'feed',
                tummyFull: true,
                reason: 'bucket_empty',
              });
              break;
            }
            this.beginPhasedEating(offeredType, consumedId, true, false);
          }
        } else if (this.surpriseCooldown <= 0 && this.stateTimer >= 2.4) {
          // Rare adorable hand-perched surprise (e.g., cheeky wing-wave right on your palm!)
          if (this.rng() < SURPRISE_EMOTE_TIMING.perchChance) {
            this.triggerSurpriseEmote(undefined, 0.5);
          } else {
            this.surpriseCooldown =
              SURPRISE_EMOTE_TIMING.missRetryMinSec + this.rng() * SURPRISE_EMOTE_TIMING.missRetryRangeSec;
          }
        }
        break;
      }

      case 'HOP_APPROACH': {
        if (!this.pendingHopTarget) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        const hopStatus = this.followPath(
          area,
          this.isRunning ? cfg.runSpeedMps : cfg.walkSpeedMps * 1.1,
          dt,
          this.isRunning,
        );
        const distLaunch = Math.hypot(
          this.pendingHopTarget.launchPoint.x - this.x,
          this.pendingHopTarget.launchPoint.z - this.z,
        );
        const isHoppingDown = this.pendingHopTarget.surfaceId === null;
        if (!isHoppingDown && (hopStatus === 'stuck' || (this.stateTimer > 6.5 && distLaunch > 0.5))) {
          // Could not reach floor launch spot cleanly — abort hop-up with diegetic `?` tell!
          const blockedX = this.pendingHopTarget.launchPoint.x;
          const blockedZ = this.pendingHopTarget.launchPoint.z;
          this.pendingHopTarget = null;
          this.hopLandingAction = null;
          this.emitTargetUnreachable('surface', blockedX, blockedZ);
          break;
        }
        if (
          hopStatus === 'arrived' ||
          distLaunch <= 0.24 ||
          (isHoppingDown && (hopStatus === 'stuck' || this.stateTimer > 2.4)) ||
          this.stateTimer > 6.5
        ) {
          const destSurf = getHopSurfaceById(area, this.pendingHopTarget.surfaceId);
          const dir: 'up' | 'down' = destSurf ? 'up' : 'down';
          const landPt =
            dir === 'down'
              ? clampToPlayArea(
                  area,
                  this.pendingHopTarget.landingPoint.x,
                  this.pendingHopTarget.landingPoint.z,
                )
              : this.pendingHopTarget.landingPoint;
          this.beginParabolicJump(area, destSurf, landPt, dir);
        }
        break;
      }

      case 'HOP_UP':
      case 'HOP_DOWN': {
        const crouchLead = this.hopIsNestTransition ? 0.1 : 0.22;
        const landTail = this.hopIsNestTransition ? 0.08 : 0.12;
        const flightDur = Math.max(0.15, this.hopDuration - crouchLead - landTail);
        const u = Math.max(0, Math.min(1, (this.stateTimer - crouchLead) / flightDur));

        this.x = this.hopStart.x + (this.hopEnd.x - this.hopStart.x) * u;
        this.z = this.hopStart.z + (this.hopEnd.z - this.hopStart.z) * u;
        const baseLinearY = this.hopStart.y + (this.hopEnd.y - this.hopStart.y) * u;
        const peakBase = Math.max(this.hopStart.y, this.hopEnd.y) - baseLinearY;
        const arch = 4 * u * (1 - u) * (this.hopPeakExtra + peakBase * 0.35);
        this.y = baseLinearY + arch;

        if (this.stateTimer >= this.hopDuration) {
          const dir: 'up' | 'down' = this.state === 'HOP_UP' ? 'up' : 'down';
          const wasNestHop = this.hopIsNestTransition;
          this.hopIsNestTransition = false;
          this.x = this.hopEnd.x;
          this.y = this.hopEnd.y;
          this.z = this.hopEnd.z;
          this.currentSurfaceId = this.hopDestinationSurfaceId;
          this.elevatedWandersLeft = this.currentSurfaceId ? 2 : 0;
          this.pendingEvents.push({ type: 'hop_land', direction: dir });
          if (dir === 'up' && !wasNestHop) {
            this.grantBond(12, 'explore');
          }

          const cb = this.hopLandingAction;
          this.hopLandingAction = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.6 + this.rng() * 1.4;
          cb?.();
        }
        break;
      }

      case 'PETTED':
      case 'TICKLED':
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.7);
        this.petHoldTimer -= dt;
        if (this.petHoldTimer <= 0) {
          this.state = this.perchedOnHand ? 'HAND_PERCHED' : 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 1.5;
        }
        break;

      case 'SEEK_TREAT': {
        if (!this.activeTreat) {
          this.waitingForHeldTreat = false;
          this.seekingAirTreat = false;
          this.state = this.perchedOnHand ? 'HAND_PERCHED' : 'IDLE';
          this.stateTimer = 0;
          break;
        }

        // Flying species can fly right up in 3D to snatch a treat held up in your hand!
        if (
          this.isFlyingSpecies() &&
          this.activeTreat.held &&
          this.activeTreat.y > area.floorY + 0.45 &&
          !this.perchedOnHand
        ) {
          this.seekingAirTreat = true;
          this.waitingForHeldTreat = false;
          const hoverTarget: WorldPoint3 = {
            x: this.activeTreat.x,
            y: Math.max(area.floorY + 0.25, this.activeTreat.y - 0.16),
            z: this.activeTreat.z,
          };
          this.flyToward3D(area, hoverTarget, cfg.flightSpeedMps * 1.1, dt, false);
          const dist3 = Math.hypot(
            this.activeTreat.x - this.x,
            this.activeTreat.y - (this.y + 0.18 * getPetScale(this.profile)),
            this.activeTreat.z - this.z,
          );
          if (dist3 <= 0.3 && this.treatHoldGrace <= 0) {
            const consumedId = this.activeTreat.id;
            const offeredType = this.activeTreat.type;
            const wasHeld = this.activeTreat.held;
            this.seekingAirTreat = false;
            this.activeTreat = null;
            this.treatWasHeld = false;
            if (offeredType !== 'pepper' && this.profile.bondV3.charges.feed < 1.0 - 1e-6) {
              this.fullTummyDeclineTimer = 1.65;
              this.activeThought = 'full_tummy';
              this.thoughtSource = 'full_tummy';
              this.thoughtVisibleTimer = 3.6;
              this.pendingEvents.push({
                type: 'tummy_full_decline',
                treat: offeredType,
                treatId: consumedId,
              });
              this.pendingEvents.push({
                type: 'happy_satiated',
                category: 'feed',
                tummyFull: true,
                reason: 'bucket_empty',
              });
              this.performTrick('curious_tilt', false);
              break;
            }
            this.beginPhasedEating(offeredType, consumedId, wasHeld, false);
          }
          break;
        }
        this.seekingAirTreat = false;

        if (this.shouldHopDownForTarget(area, this.activeTreat.x, this.activeTreat.y, this.activeTreat.z)) {
          this.waitingForHeldTreat = false;
          this.initiateHopDown(
            area,
            () => {
              if (this.activeTreat) {
                this.state = 'SEEK_TREAT';
                this.stateTimer = 0;
              }
            },
            { x: this.activeTreat.x, z: this.activeTreat.z },
          );
          break;
        }
        const safeTreat = this.clampToCurrentSurface(area, this.activeTreat.x, this.activeTreat.z);
        const horizDist = Math.hypot(safeTreat.x - this.x, safeTreat.z - this.z);
        const scale = getPetScale(this.profile);
        const isBrachioHighLeaves = this.isBrachiosaurus() && this.activeTreat.type === 'leaf_branch';
        const mouthReachMaxY =
          this.y + (isBrachioHighLeaves ? 0.92 : this.isBrachiosaurus() ? 0.62 : 0.44) * scale;
        const withinVerticalReach =
          this.activeTreat.y <= mouthReachMaxY && this.activeTreat.y >= this.y - 0.14;
        const canEatHeld = !this.activeTreat.held || this.treatHoldGrace <= 0;

        this.faceToward(this.activeTreat.x, this.activeTreat.z, dt, cfg.turnSpeedRadPerSec * 1.3);

        // Require true 3D mouth proximity so a treat held up at chest height is NEVER eaten telekinetically!
        const eatHorizDist = this.activeTreat.held ? 0.3 : 0.34;
        if (horizDist <= eatHorizDist && withinVerticalReach && canEatHeld) {
          const consumedId = this.activeTreat.id;
          const offeredType = this.activeTreat.type;
          const wasHeld = this.activeTreat.held;
          this.waitingForHeldTreat = false;
          this.activeTreat = null;
          this.treatWasHeld = false;
          this.pathQueue = [];

          // Happy Fullness diegetic satiation: after 3 treats (feed charge < 1.0), non-pepper snacks
          // trigger a cute puffed-cheek happy decline + full-tummy bubble (never looks sleepy, zero penalty!).
          const tummyFull = offeredType !== 'pepper' && this.profile.bondV3.charges.feed < 1.0 - 1e-6;
          if (tummyFull) {
            this.fullTummyDeclineTimer = 1.65;
            this.activeThought = 'full_tummy';
            this.thoughtSource = 'full_tummy';
            this.thoughtVisibleTimer = 3.6;
            this.pendingEvents.push({
              type: 'tummy_full_decline',
              treat: offeredType,
              treatId: consumedId,
            });
            this.pendingEvents.push({
              type: 'happy_satiated',
              category: 'feed',
              tummyFull: true,
              reason: 'bucket_empty',
            });
            this.performTrick('curious_tilt', false);
            break;
          }

          const isFavHerb =
            (this.isTriceratops() && offeredType === 'fern') ||
            (this.isBrachiosaurus() && offeredType === 'leaf_branch');
          this.beginPhasedEating(offeredType, consumedId, wasHeld, isFavHerb);
          break;
        }

        // If treat is held high in the user's hand and dino is already right underneath, stop politely & gaze up!
        if (horizDist <= 0.42 && (!withinVerticalReach || !canEatHeld)) {
          this.waitingForHeldTreat = true;
          this.pathQueue = [];
          this.heldTreatBegTimer += dt;
          if (this.heldTreatBegTimer >= 1.1) {
            this.heldTreatBegTimer = -1.6;
            this.pendingEvents.push({ type: 'chirp', energy: 0.82 });
          }
          break;
        }

        this.waitingForHeldTreat = false;
        this.heldTreatBegTimer = 0;
        if (this.shouldReplanToward(safeTreat.x, safeTreat.z)) {
          this.repathTimer = 0.35;
          if (this.currentSurfaceId === null) {
            const res = findFloorPathDetailed(area, this.x, this.z, safeTreat.x, safeTreat.z);
            this.pathQueue = res.path;
            this.lastPathReachable = res.reachable;
          } else {
            this.pathQueue = [safeTreat];
            this.lastPathReachable = true;
          }
        }
        const foodieBoost = getPersonalityQuirk(this.profile.bondV3) === 'foodie' ? 1.12 : 1.0;
        const speed = (horizDist > 0.85 ? cfg.runSpeedMps : cfg.walkSpeedMps * 1.15) * foodieBoost;
        const treatStatus = this.followPath(area, speed, dt, horizDist > 0.85);
        const realTreatDist = Math.hypot(this.activeTreat.x - this.x, this.activeTreat.z - this.z);
        // Zero dead zone: if stuck/unreachable/timed-out, either eat within snout reach (<= 0.44m) or give up cleanly!
        if (
          !this.activeTreat.held &&
          (treatStatus === 'stuck' ||
            (treatStatus === 'arrived' && (!this.lastPathReachable || realTreatDist > eatHorizDist)) ||
            this.stateTimer > 7.0)
        ) {
          if (realTreatDist <= 0.44 && withinVerticalReach && canEatHeld) {
            const consumedId = this.activeTreat.id;
            const offeredType = this.activeTreat.type;
            this.waitingForHeldTreat = false;
            this.activeTreat = null;
            this.treatWasHeld = false;
            this.pathQueue = [];
            const fallbackFull = offeredType !== 'pepper' && this.profile.bondV3.charges.feed < 1.0 - 1e-6;
            if (fallbackFull) {
              this.fullTummyDeclineTimer = 1.65;
              this.activeThought = 'full_tummy';
              this.thoughtSource = 'full_tummy';
              this.thoughtVisibleTimer = 3.6;
              this.pendingEvents.push({
                type: 'tummy_full_decline',
                treat: offeredType,
                treatId: consumedId,
              });
              this.pendingEvents.push({
                type: 'happy_satiated',
                category: 'feed',
                tummyFull: true,
                reason: 'bucket_empty',
              });
              this.performTrick('curious_tilt', false);
              break;
            }
            const isFavHerb =
              (this.isTriceratops() && offeredType === 'fern') ||
              (this.isBrachiosaurus() && offeredType === 'leaf_branch');
            this.beginPhasedEating(offeredType, consumedId, false, isFavHerb);
          } else {
            this.ignoredTreatPos = { x: this.activeTreat.x, z: this.activeTreat.z };
            this.treatGiveUpCooldown = 3.5;
            const blockedX = this.activeTreat.x;
            const blockedZ = this.activeTreat.z;
            this.activeTreat = null;
            this.pathQueue = [];
            this.resetStuckTracker();
            this.activeThought = 'confused_blocked';
            this.thoughtSource = 'confused';
            this.thoughtVisibleTimer = 3.0;
            this.pendingEvents.push({
              type: 'target_unreachable',
              targetKind: 'treat',
              x: blockedX,
              z: blockedZ,
            });
            this.performTrick('curious_tilt', false);
          }
        }
        break;
      }

      case 'EATING': {
        const spec = getTreatEatingSpec(this.eatingTreatType);
        const timeScale = this.slowChewActive ? 1 / SLOW_CHEW_ANIM_SCALE : 1.0;

        // Emit frame-accurate bite events synced to 48-frame 24fps eat_chomp / neck_stretch jaw snaps!
        while (
          this.eatingBitesDone < spec.biteTimesSec.length &&
          this.stateTimer >= spec.biteTimesSec[this.eatingBitesDone] * timeScale
        ) {
          this.eatingBitesDone += 1;
          this.pendingEvents.push({
            type: 'treat_bite',
            treat: this.eatingTreatType,
            treatId: this.eatingTreatId ?? undefined,
            biteIndex: this.eatingBitesDone,
            totalBites: spec.totalBites,
            isFinalBite: this.eatingBitesDone >= spec.totalBites,
            slowChew: this.slowChewActive,
            wasHeld: this.eatingTreatWasHeld,
          });
        }

        // Emit happy gulp beat right on f35 skyward swallow toss!
        if (
          !this.eatingGulpSent &&
          spec.gulpTimeSec !== null &&
          this.stateTimer >= spec.gulpTimeSec * timeScale
        ) {
          this.eatingGulpSent = true;
          this.pendingEvents.push({
            type: 'treat_gulp',
            treat: this.eatingTreatType,
            treatId: this.eatingTreatId ?? undefined,
            slowChew: this.slowChewActive,
          });
        }

        const eatDuration = spec.totalDurationSec * timeScale;
        if (this.stateTimer >= eatDuration) {
          const finishedTreat = this.eatingTreatType;
          const finishedId = this.eatingTreatId ?? undefined;
          this.slowChewActive = false;
          this.eatingTreatId = null;
          this.eatingTreatWasHeld = false;
          this.pendingEvents.push({
            type: 'treat_eat_finished',
            treat: finishedTreat,
            treatId: finishedId,
          });
          if (finishedTreat === 'pepper') {
            this.state = 'SNEEZING';
            this.stateTimer = 0;
            this.sneezeInhaled = false;
            this.sneezeBlasted = false;
          } else if (this.perchedOnHand) {
            this.state = 'HAND_PERCHED';
            this.stateTimer = 0;
            this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
          } else {
            this.state = 'HAPPY_HOP';
            this.stateTimer = 0;
            this.pendingEvents.push({ type: 'happy_hop' });
            this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
          }
        }
        break;
      }

      case 'SNEEZING': {
        // Synced across all 4 species: inhale at 0.36s, ACHOO blast right on f18 (0.71s)!
        if (!this.sneezeInhaled && this.stateTimer >= 0.36) {
          this.sneezeInhaled = true;
          this.pendingEvents.push({ type: 'sneeze_inhale' });
        }
        if (!this.sneezeBlasted && this.stateTimer >= 0.71) {
          this.sneezeBlasted = true;
          this.pendingEvents.push({ type: 'sneeze_blast' });
          const recoilX = this.x - Math.sin(this.yaw) * 0.07;
          const recoilZ = this.z - Math.cos(this.yaw) * 0.07;
          const back =
            this.currentSurfaceId === null
              ? stepFloorSafe(area, this.x, this.z, recoilX, recoilZ)
              : this.clampToCurrentSurface(area, recoilX, recoilZ);
          this.x = back.x;
          this.z = back.z;
        }
        if (this.stateTimer >= 1.52) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.6;
          this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
        }
        break;
      }

      case 'FETCH_CHASE': {
        if (!this.activeBall || !this.activeBall.active || this.activeBall.carried) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        if (this.shouldHopDownForTarget(area, this.activeBall.x, this.activeBall.y, this.activeBall.z)) {
          this.initiateHopDown(
            area,
            () => {
              if (this.activeBall?.active && !this.activeBall.carried) {
                this.state = 'FETCH_CHASE';
                this.stateTimer = 0;
              }
            },
            { x: this.activeBall.x, z: this.activeBall.z },
          );
          break;
        }
        const safeBall = this.clampToCurrentSurface(area, this.activeBall.x, this.activeBall.z);
        const dist = Math.hypot(safeBall.x - this.x, safeBall.z - this.z);
        const realBallDist = Math.hypot(this.activeBall.x - this.x, this.activeBall.z - this.z);
        if (realBallDist <= 0.32 && Math.abs(this.activeBall.y - this.y) < 0.3) {
          this.carryingBall = true;
          this.pathQueue = [];
          this.state = 'FETCH_RETURN';
          this.stateTimer = 0;
          this.pendingEvents.push({ type: 'ball_pickup' });
          this.pendingEvents.push({ type: 'chirp', energy: 0.8 });
          break;
        }
        if (this.shouldReplanToward(safeBall.x, safeBall.z)) {
          this.repathTimer = 0.25;
          if (this.currentSurfaceId === null) {
            const res = findFloorPathDetailed(area, this.x, this.z, safeBall.x, safeBall.z);
            this.pathQueue = res.path;
            this.lastPathReachable = res.reachable;
          } else {
            this.pathQueue = [safeBall];
            this.lastPathReachable = true;
          }
        }
        const ballStatus = this.followPath(area, cfg.runSpeedMps * 1.1, dt, true);
        // Zero dead zone: on stuck, unreachable edge, or timeout, grab if within snout reach (<= 0.44m)
        // or give up cleanly with one curious head-tilt (never hang at 0.30–0.42 m!).
        if (
          ballStatus === 'stuck' ||
          (ballStatus === 'arrived' && (!this.lastPathReachable || (dist <= 0.2 && realBallDist > 0.32))) ||
          this.stateTimer > 7.5
        ) {
          if (realBallDist <= 0.44 && Math.abs(this.activeBall.y - this.y) < 0.32) {
            this.carryingBall = true;
            this.pathQueue = [];
            this.state = 'FETCH_RETURN';
            this.stateTimer = 0;
            this.pendingEvents.push({ type: 'ball_pickup' });
            this.pendingEvents.push({ type: 'chirp', energy: 0.8 });
          } else {
            const bx = this.activeBall.x;
            const bz = this.activeBall.z;
            this.ignoredBallPos = { x: bx, z: bz };
            this.ballDropCooldown = 3.5;
            this.pathQueue = [];
            this.resetStuckTracker();
            this.activeThought = 'confused_blocked';
            this.thoughtSource = 'confused';
            this.thoughtVisibleTimer = 3.0;
            this.pendingEvents.push({
              type: 'target_unreachable',
              targetKind: 'ball',
              x: bx,
              z: bz,
            });
            this.performTrick('curious_tilt', false);
          }
        }
        break;
      }

      case 'FETCH_RETURN': {
        if (!this.carryingBall) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        // If dino picked up a ball on top of a couch/table, hop down toward the player to return it!
        if (this.currentSurfaceId !== null) {
          this.initiateHopDown(
            area,
            () => {
              if (this.carryingBall) {
                this.state = 'FETCH_RETURN';
                this.stateTimer = 0;
              }
            },
            safePlayerPos,
          );
          break;
        }
        const toDinoX = this.x - playerPos.x;
        const toDinoZ = this.z - playerPos.z;
        const len = Math.max(0.01, Math.hypot(toDinoX, toDinoZ));
        const goal = clampToPlayArea(
          area,
          playerPos.x + (toDinoX / len) * 0.65,
          playerPos.z + (toDinoZ / len) * 0.65,
        );
        const dist = Math.hypot(goal.x - this.x, goal.z - this.z);

        const finishFetchReturn = (): void => {
          this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 2);
          this.dropBallHere();
          // Fetch return streak (gives ground dinos exciting combo progression alongside Pterodactyl Sky Hoops!)
          this.fetchStreakCount = this.fetchStreakTimer > 0 ? Math.min(3, this.fetchStreakCount + 1) : 1;
          this.fetchStreakTimer = 18.0;
          const fetchBaseXp = 16 + (this.fetchStreakCount - 1) * 4; // 16 -> 20 -> 24
          this.grantBond(fetchBaseXp, 'fetch');
          this.state = 'HAPPY_HOP';
          this.stateTimer = 0;
          this.pendingEvents.push({ type: 'happy_hop' });
          this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
        };

        if (dist <= 0.22 || this.stateTimer > 8.0) {
          finishFetchReturn();
          break;
        }
        if (this.shouldReplanToward(goal.x, goal.z)) {
          this.repathTimer = 0.35;
          this.pathQueue = findFloorPath(area, this.x, this.z, goal.x, goal.z);
        }
        const returnStatus = this.followPath(area, cfg.walkSpeedMps * 1.25, dt, false);
        if (returnStatus === 'stuck') {
          finishFetchReturn();
        }
        break;
      }

      case 'FIREFLY_STALK': {
        if (!this.activeFirefly || !this.activeFirefly.active) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }

        // If Firefly hovers over an elevated couch/table, hop up eagerly to chase it!
        const flySurf =
          this.activeFirefly.y > area.floorY + 0.28
            ? findHopSurfaceAt(area, this.activeFirefly.x, this.activeFirefly.z, 0.08)
            : null;
        if (flySurf && this.currentSurfaceId !== flySurf.id) {
          this.hopToSurface(area, flySurf.id, { x: this.activeFirefly.x, z: this.activeFirefly.z });
          break;
        }
        if (
          !flySurf &&
          this.shouldHopDownForTarget(area, this.activeFirefly.x, this.activeFirefly.y, this.activeFirefly.z)
        ) {
          this.initiateHopDown(
            area,
            () => {
              if (this.activeFirefly?.active) {
                this.state = 'FIREFLY_STALK';
                this.stateTimer = 0;
              }
            },
            { x: this.activeFirefly.x, z: this.activeFirefly.z },
          );
          break;
        }

        const safeFly = this.clampToCurrentSurface(area, this.activeFirefly.x, this.activeFirefly.z);
        const dist = Math.hypot(safeFly.x - this.x, safeFly.z - this.z);
        this.faceToward(this.activeFirefly.x, this.activeFirefly.z, dt, cfg.turnSpeedRadPerSec * 1.2);

        if (dist > 0.56) {
          if (this.shouldReplanToward(safeFly.x, safeFly.z)) {
            this.repathTimer = 0.3;
            this.pathQueue =
              this.currentSurfaceId === null
                ? findFloorPath(area, this.x, this.z, safeFly.x, safeFly.z)
                : [safeFly];
          }
          const stalkStatus = this.followPath(area, cfg.walkSpeedMps * 0.55, dt, false);
          if (stalkStatus === 'stuck') {
            this.fireflyGiveUpCooldown = 3.5;
            this.emitTargetUnreachable('ball', this.activeFirefly.x, this.activeFirefly.z);
          }
        } else if (this.stateTimer >= 0.95 && this.pounceCooldown <= 0) {
          this.state = 'FIREFLY_POUNCE';
          this.stateTimer = 0;
          this.pounceStartX = this.x;
          this.pounceStartZ = this.z;
          const lungeDist = Math.min(0.36, Math.max(0.18, dist - 0.1));
          const lungeGoal = this.clampToCurrentSurface(
            area,
            this.x + Math.sin(this.yaw) * lungeDist,
            this.z + Math.cos(this.yaw) * lungeDist,
          );
          this.pounceTargetX = lungeGoal.x;
          this.pounceTargetZ = lungeGoal.z;
          this.pounceCooldown = 1.6;
          // Firefly Pounce streak (10 -> 14 -> 18 -> 22)
          this.fireflyStreakCount =
            this.fireflyStreakTimer > 0 ? Math.min(4, this.fireflyStreakCount + 1) : 1;
          this.fireflyStreakTimer = 10.0;
          const pounceXp = 10 + (this.fireflyStreakCount - 1) * 4;
          this.grantBond(pounceXp, 'firefly');
          this.pendingEvents.push({ type: 'firefly_pounce' });
          this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
        }
        break;
      }

      case 'FIREFLY_POUNCE': {
        const lungeT = Math.max(0, Math.min(1, (this.stateTimer - 0.14) / 0.44));
        const eased = 1 - Math.pow(1 - lungeT, 2);
        const targetPx = this.pounceStartX + (this.pounceTargetX - this.pounceStartX) * eased;
        const targetPz = this.pounceStartZ + (this.pounceTargetZ - this.pounceStartZ) * eased;
        const safePounce =
          this.currentSurfaceId === null
            ? stepFloorSafe(area, this.x, this.z, targetPx, targetPz)
            : this.clampToCurrentSurface(area, targetPx, targetPz);
        this.x = safePounce.x;
        this.z = safePounce.z;

        if (this.stateTimer >= 0.92) {
          if (this.activeFirefly?.active) {
            this.state = 'FIREFLY_STALK';
            this.stateTimer = 0;
          } else {
            this.state = 'IDLE';
            this.stateTimer = 0;
            this.nextActionDelay = 1.8;
          }
        }
        break;
      }

      case 'SLEEPING': {
        this.zzzTimer += dt;
        if (this.zzzTimer >= 1.8) {
          this.zzzTimer = 0;
          this.pendingEvents.push({ type: 'sleep_zzz' });
        }
        // Cozy Rest Presence: staying nearby (<= 2.2m) for >= 5s awards the Cozy Rest bout & Lv 5 milestone!
        const distSleep = Math.hypot(safePlayerPos.x - this.x, safePlayerPos.z - this.z);
        if (distSleep <= 2.4) {
          this.restPresenceSec += dt;
          if (!this.restAwardedThisNap && this.restPresenceSec >= 5.0) {
            this.restAwardedThisNap = true;
            this.grantBond(16, 'rest', { milestoneTrigger: 'first_cozy_huddle' });
          }
        }
        // Wake naturally once well rested, awarding a cozy "Well Rested" bond bonus if not yet awarded!
        if (this.moods.sleepiness <= 0.14 && this.stateTimer >= 8.0) {
          if (!this.restAwardedThisNap) {
            this.restAwardedThisNap = true;
            this.grantBond(16, 'rest', { milestoneTrigger: 'first_cozy_huddle' });
          }
          this.performTrick('yawn_stretch', false);
        }
        break;
      }

      case 'HIDE_APPROACH': {
        const hideout = getHideoutById(area, this.activeHideoutId);
        if (!hideout) {
          this.activeHideoutId = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        if (this.hideApproachPhase === 'to_entry') {
          const distEntry = Math.hypot(this.hideEntryOut.x - this.x, this.hideEntryOut.z - this.z);
          const hideStatus =
            distEntry <= 0.16 || this.pathQueue.length === 0
              ? 'arrived'
              : this.followPath(
                  area,
                  this.isRunning ? cfg.runSpeedMps * 0.92 : cfg.walkSpeedMps * 1.05,
                  dt,
                  this.isRunning,
                );
          if (hideStatus === 'stuck' || (this.stateTimer > 5.0 && distEntry > 0.22)) {
            // Abort hideout cleanly with diegetic `?` tell instead of cutting through table legs/walls!
            this.activeHideoutId = null;
            this.emitTargetUnreachable('hideout', hideout.hideX, hideout.hideZ);
            break;
          }
          if (hideStatus === 'arrived' || this.stateTimer > 5.0) {
            this.pathQueue = [];
            this.isRunning = false;
            this.hideApproachPhase = 'duck_under';
            this.stateTimer = 0;
            this.pendingEvents.push({
              type: 'hide_duck_in',
              label: hideout.label,
              x: hideout.hideX,
              y: area.floorY,
              z: hideout.hideZ,
            });
          }
        } else {
          // Duck directly beneath the tabletop toward the tucked-in center `(hideX, hideZ)`!
          const dx = this.hideSpotPos.x - this.x;
          const dz = this.hideSpotPos.z - this.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= 0.08 || this.stateTimer > 2.2) {
            this.x = this.hideSpotPos.x;
            this.z = this.hideSpotPos.z;
            this.state = 'UNDER_HIDE';
            this.stateTimer = 0;
            this.hideDuration = 2.0 + this.rng() * 2.2;
          } else {
            // Let the dino finish ducking down before scooting under the rim so its head/hat never clips the edge!
            const speedMult = this.hideCrouchBlend < 0.85 ? 0.35 : 0.9;
            const step = Math.min(dist, cfg.walkSpeedMps * speedMult * dt);
            this.x += (dx / dist) * step;
            this.z += (dz / dist) * step;
            this.faceToward(this.hideSpotPos.x, this.hideSpotPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
          }
        }
        break;
      }

      case 'UNDER_HIDE': {
        const hideout = getHideoutById(area, this.activeHideoutId);
        if (!hideout) {
          this.triggerPeekabooPounceOut(area);
          break;
        }
        // Tucked completely beneath the tabletop — face gently toward the player's side!
        this.faceToward(safePlayerPos.x, safePlayerPos.z, dt, cfg.turnSpeedRadPerSec * 0.85);
        this.hideRustleTimer -= dt;
        if (this.hideRustleTimer <= 0) {
          this.hideRustleTimer = 2.1 + this.rng() * 1.1;
          this.pendingEvents.push({
            type: 'hide_rustle_giggle',
            x: this.x,
            y: area.floorY + 0.14,
            z: this.z,
          });
        }

        // If user tosses a ball, treat, firefly, or melon, spring out playfully!
        if (
          this.activeTreat ||
          (this.activeBall?.active && !this.activeBall.carried && this.ballDropCooldown <= 0) ||
          this.activeFirefly?.active ||
          this.activeMelon?.active
        ) {
          this.triggerPeekabooPounceOut(area);
          break;
        }

        if (this.stateTimer >= this.hideDuration) {
          const peekEdge = pickHideoutEntryFacing(hideout, safePlayerPos.x, safePlayerPos.z);
          this.hideEntryOut = { x: peekEdge.outX, z: peekEdge.outZ };
          this.hidePeekPos = { x: peekEdge.peekX, z: peekEdge.peekZ };
          this.hidePeekDuration = 4.2 + this.rng() * 2.8;
          const standingH = cfg.baseHeightMeters * getPetScale(this.profile);
          const isLowTable = hideout.ceilingY - area.floorY < standingH + 0.12;
          // Under low coffee tables, stay low with stalk_crouch/curious_tilt instead of rearing up in shy_peek!
          this.hidePeekClip = isLowTable ? 'stalk_crouch' : this.rng() < 0.6 ? 'shy_peek' : 'stalk_crouch';
          this.hidePeekSwapped = false;
          this.clipNonce += 1;
          this.state = 'UNDER_PEEK';
          this.stateTimer = 0;
          this.pendingEvents.push({
            type: 'hide_peek_out',
            label: hideout.label,
            x: peekEdge.peekX,
            y: area.floorY + 0.16,
            z: peekEdge.peekZ,
          });
        }
        break;
      }

      case 'UNDER_PEEK': {
        const hideout = getHideoutById(area, this.activeHideoutId);
        if (!hideout) {
          this.triggerPeekabooPounceOut(area);
          break;
        }
        // Scoot smoothly right up to the front edge beneath the tabletop and lurk/peek at the player!
        const dx = this.hidePeekPos.x - this.x;
        const dz = this.hidePeekPos.z - this.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.025) {
          const step = Math.min(dist, cfg.walkSpeedMps * 0.55 * dt);
          this.x += (dx / dist) * step;
          this.z += (dz / dist) * step;
        }
        this.faceToward(safePlayerPos.x, safePlayerPos.z, dt, cfg.turnSpeedRadPerSec * 1.15);

        if (!this.hidePeekSwapped && this.stateTimer >= 1.58) {
          this.hidePeekSwapped = true;
          const standingH = cfg.baseHeightMeters * getPetScale(this.profile);
          const isLowTable = hideout.ceilingY - area.floorY < standingH + 0.12;
          this.hidePeekClip = isLowTable
            ? 'stalk_crouch'
            : this.hidePeekClip === 'shy_peek'
              ? 'curious_tilt'
              : 'stalk_crouch';
          this.clipNonce += 1;
        } else if (this.hidePeekSwapped && this.hidePeekClip !== 'stalk_crouch' && this.stateTimer >= 3.0) {
          // Return to looping stalk_crouch instead of freezing on the final frame of curious_tilt!
          this.hidePeekClip = 'stalk_crouch';
          this.clipNonce += 1;
        }

        const lureActive = Boolean(
          this.activeTreat ||
          (this.activeBall?.active && !this.activeBall.carried && this.ballDropCooldown <= 0) ||
          this.activeFirefly?.active ||
          this.activeMelon?.active,
        );
        if (lureActive || this.stateTimer >= this.hidePeekDuration) {
          this.triggerPeekabooPounceOut(area);
        }
        break;
      }

      case 'HIDE_POUNCE_OUT': {
        const pounceDuration = 0.8;
        this.hidePounceProgress = Math.min(1, this.hidePounceProgress + dt / pounceDuration);
        const t = this.hidePounceProgress;
        const ease = 1 - (1 - t) * (1 - t);
        this.x = this.hidePounceStart.x + (this.hidePounceEnd.x - this.hidePounceStart.x) * ease;
        this.z = this.hidePounceStart.z + (this.hidePounceEnd.z - this.hidePounceStart.z) * ease;
        // Stay strictly on the floor & crouched while ANY part of the dino is still beneath the tabletop;
        // ONLY spring into the joyful mini-hop arc AFTER clearing the table edge!
        const stillUnderRoof = this.getDinoOverheadCeilingY(area) !== null;
        if (!this.hidePounceClearedEdge && !stillUnderRoof && t >= 0.32) {
          this.hidePounceClearedEdge = true;
          this.clipNonce += 1;
        }
        if (stillUnderRoof || !this.hidePounceClearedEdge) {
          this.y = area.floorY;
        } else {
          const liftT = Math.max(0, Math.min(1, (t - 0.45) / 0.55));
          this.y = area.floorY + Math.sin(liftT * Math.PI) * 0.08;
        }
        this.faceToward(safePlayerPos.x, safePlayerPos.z, dt, cfg.turnSpeedRadPerSec * 2.0);

        if (t >= 1) {
          this.y = area.floorY;
          this.activeHideoutId = null;
          this.hidePounceClearedEdge = false;
          this.hideCooldown = 26 + this.rng() * 18;
          this.grantBond(18, 'hide_seek', { milestoneTrigger: 'first_signature_triumph' });
          this.pendingEvents.push({
            type: 'hide_peekaboo_pounce',
            x: this.x,
            y: this.y + 0.18,
            z: this.z,
          });
          this.clipNonce += 1;
          this.state = 'HAPPY_HOP';
          this.stateTimer = 0;
        }
        break;
      }

      case 'IDLE':
        if (this.pendingWelcomeGift && isGiftBringerUnlocked(this.profile.bondLevel)) {
          this.triggerWelcomeGift(area, safePlayerPos);
          break;
        }
        if (
          this.activeTreat &&
          (this.activeTreat.held || (this.treatGiveUpCooldown <= 0 && !this.isTreatIgnored(this.activeTreat)))
        ) {
          this.state = 'SEEK_TREAT';
          this.stateTimer = 0;
          this.resetStuckTracker();
          break;
        }
        if (
          this.activeBall?.active &&
          !this.activeBall.carried &&
          this.ballDropCooldown <= 0 &&
          !this.isBallIgnored(this.activeBall)
        ) {
          this.state = 'FETCH_CHASE';
          this.stateTimer = 0;
          this.resetStuckTracker();
          break;
        }
        if (this.activeFirefly?.active) {
          this.state = 'FIREFLY_STALK';
          this.stateTimer = 0;
          break;
        }
        if (this.activeXylophone?.active && this.xylophoneCooldown <= 0) {
          this.inviteToXylophone(this.activeXylophone, area);
          break;
        }
        if (Math.hypot(playerPos.x - this.x, playerPos.z - this.z) < 2.2) {
          this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.45);
        }
        if (this.moods.hunger >= 0.72 && this.tummyRumbleCooldown <= 0) {
          this.tummyRumbleCooldown = 22;
          this.pendingEvents.push({ type: 'tummy_rumble' });
        }
        if (this.moods.sleepiness >= 0.86 && this.stateTimer >= 1.2) {
          // Cozy autonomous nap: curl up right on the couch or trot to Cozy Floor Nest!
          if (this.currentSurfaceId !== null) {
            this.state = 'SLEEPING';
            this.stateTimer = 0;
            this.zzzTimer = 0.6;
          } else {
            this.toggleNap(area);
          }
          this.pendingEvents.push({ type: 'autonomous_nap_start' });
          break;
        }
        if (this.stateTimer >= this.nextActionDelay) {
          // Flying species love taking off to soar gracefully around the living room!
          if (this.isFlyingSpecies() && this.rng() < 0.62) {
            this.flyWaypointsLeft = 2 + Math.floor(this.rng() * 3);
            this.flyTarget = this.sampleFlightPoint(area);
            this.startTakeoff('FLY_PATROL');
          } else if (this.currentSurfaceId !== null) {
            // If perched on a couch/table: explore up top or playfully hop back down
            const surf = getHopSurfaceById(area, this.currentSurfaceId);
            if (!surf || this.elevatedWandersLeft <= 0) {
              this.initiateHopDown(area, null);
            } else {
              this.elevatedWandersLeft -= 1;
              this.pathQueue = [sampleHopSurfacePoint(surf, this.rng)];
              this.isRunning = false;
              this.state = 'WANDER';
              this.stateTimer = 0;
            }
          } else if (area.hopSurfaces.length > 0 && this.rng() < 0.2) {
            // Playfully hop onto a couch or table autonomously!
            const pick = area.hopSurfaces[Math.floor(this.rng() * area.hopSurfaces.length)];
            this.hopToSurface(area, pick.id);
          } else if (
            !this.isFlyingSpecies() &&
            (area.hideouts?.length ?? 0) > 0 &&
            this.hideCooldown <= 0 &&
            this.rng() < (this.moods.playfulness >= 0.52 ? 0.24 : 0.14)
          ) {
            // Adorable autonomous under-table hideout & Peek-a-Boo lurking!
            this.hideUnderTable(area, safePlayerPos);
          } else if (this.moods.sleepiness >= 0.58 && this.rng() < 0.35) {
            // Cozy sleepy stretch & big baby yawn!
            this.performTrick('yawn_stretch', false);
          } else if (this.surpriseCooldown <= 0 && this.moods.sleepiness < 0.72) {
            // Rare spontaneous surprise moment (friendly wave, silly wiggle dance, playful bow, or tail chase!)
            if (this.rng() < SURPRISE_EMOTE_TIMING.idleChance) {
              const distToPlayer = Math.hypot(playerPos.x - this.x, playerPos.z - this.z);
              this.triggerSurpriseEmote(undefined, distToPlayer);
            } else {
              this.surpriseCooldown =
                SURPRISE_EMOTE_TIMING.missRetryMinSec + this.rng() * SURPRISE_EMOTE_TIMING.missRetryRangeSec;
              const pt = sampleWanderPoint(area, this.x, this.z, this.rng, this.recentStuckSpot);
              this.pathQueue = findFloorPath(area, this.x, this.z, pt.x, pt.z);
              this.isRunning = false;
              this.state = 'WANDER';
              this.stateTimer = 0;
            }
          } else {
            const distToPlayer = Math.hypot(playerPos.x - this.x, playerPos.z - this.z);
            const bondLv = this.profile.bondLevel;
            const orbitRadius = getProxemicOrbitRadius(bondLv);
            const quirk = getPersonalityQuirk(this.profile.bondV3);
            const pendingMs = getPendingMilestone(this.profile);

            // Progressive Lv 1->5 Proxemics: higher-bond dinos naturally close personal space to orbit near you
            // (or trot closer to deliver a Guided Milestone Invitation!).
            if (
              distToPlayer > orbitRadius + 0.55 &&
              distToPlayer < 3.4 &&
              (pendingMs !== null || (bondLv >= 3 && this.rng() < (quirk === 'cuddlebug' ? 0.48 : 0.32)))
            ) {
              const ang = Math.atan2(this.z - safePlayerPos.z, this.x - safePlayerPos.x);
              const targetX = safePlayerPos.x + Math.cos(ang) * orbitRadius;
              const targetZ = safePlayerPos.z + Math.sin(ang) * orbitRadius;
              const clamped = clampToPlayArea(area, targetX, targetZ);
              this.pathQueue = findFloorPath(area, this.x, this.z, clamped.x, clamped.z);
              this.isRunning = bondLv >= 4 && distToPlayer > 1.4;
              this.state = 'WANDER';
              this.stateTimer = 0;
            } else if (distToPlayer < 2.2 && bondLv === 1 && this.rng() < 0.16) {
              // Bond Lv 1 (Curious Hatchling): adorable shy peek when you're close!
              this.performTrick('shy_peek', false);
            } else if (
              distToPlayer < 2.3 &&
              bondLv >= 3 &&
              (this.moods.playfulness >= 0.58 || quirk === 'spark_chaser') &&
              this.rng() < 0.24
            ) {
              // Bond Lv 3+ (Trusted Friend): invites play with an excited spin or happy dance!
              this.performTrick(this.rng() < 0.55 ? 'trick_spin' : 'happy_dance', false);
            } else if (
              distToPlayer < 2.2 &&
              bondLv >= 2 &&
              this.rng() < (quirk === 'showoff' ? 0.28 : 0.18)
            ) {
              // Bond Lv 2+ (Playful Pal): bursts into an eager little happy dance!
              this.performTrick('happy_dance', false);
            } else if (distToPlayer < 2.2 && this.rng() < 0.24) {
              // Adorable autonomous puppy head-tilt while looking at the player!
              this.performTrick('curious_tilt', false);
            } else {
              // Higher-bond dinos bias wandering closer to their proxemic comfort zone around the player!
              const anchorX = bondLv >= 4 ? safePlayerPos.x : this.x;
              const anchorZ = bondLv >= 4 ? safePlayerPos.z : this.z;
              const pt = sampleWanderPoint(area, anchorX, anchorZ, this.rng, this.recentStuckSpot);
              this.pathQueue = findFloorPath(area, this.x, this.z, pt.x, pt.z);
              // Bond Level 5 occasional joyful zoomies burst!
              this.isRunning = bondLv >= 5 && this.rng() < (quirk === 'spark_chaser' ? 0.45 : 0.35);
              this.state = 'WANDER';
              this.stateTimer = 0;
            }
          }
        }
        break;

      case 'WANDER':
      case 'APPROACH_PLAYER': {
        if (this.pathQueue.length === 0) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 2.0;
          break;
        }

        // Bond Lv 3+ brings noticeably brisker recall when running over to the player!
        const recallMult =
          this.state === 'APPROACH_PLAYER'
            ? this.profile.bondLevel >= 5
              ? 1.15
              : this.profile.bondLevel >= 3
                ? 1.08
                : 1.0
            : 1.0;
        const speed = (this.isRunning ? cfg.runSpeedMps : cfg.walkSpeedMps) * recallMult;
        const moveStatus = this.followPath(area, speed, dt, this.isRunning);
        if (moveStatus !== 'moving' || this.stateTimer > 12.0) {
          const wasApproach = this.state === 'APPROACH_PLAYER';
          const closeToApproachGoal =
            this.approachGoalPos !== null &&
            Math.hypot(this.approachGoalPos.x - this.x, this.approachGoalPos.z - this.z) <= 0.45;
          this.approachGoalPos = null;
          this.pathQueue = [];
          this.isRunning = false;
          if (this.wantNap) {
            this.wantNap = false;
            const napTargetX = this.nestX + this.napOffsetX;
            const napTargetZ = this.nestZ + this.napOffsetZ;
            const napInBowl = this.isNapTargetInsideNest(area);
            const distToNestCenter = Math.hypot(this.x - napTargetX, this.z - napTargetZ);
            if (
              napInBowl &&
              area.nestZone &&
              distToNestCenter > 0.24 &&
              distToNestCenter <= area.nestZone.radius + 0.42
            ) {
              this.beginNestHopIn(area, { x: napTargetX, z: napTargetZ }, () => {
                this.state = 'SLEEPING';
                this.stateTimer = 0;
                this.zzzTimer = 0.8;
                // Face gently out the open front of the nest so sleepy face stays adorable and visible!
                const ex = area.nestZone?.entryDirX ?? 0;
                const ez = area.nestZone?.entryDirZ ?? 1;
                this.yaw = Math.atan2(ex, ez);
              });
            } else {
              if (napInBowl && distToNestCenter <= 0.34) {
                this.y = area.floorY + NEST_CUSHION_Y_OFFSET;
              } else if (!napInBowl) {
                // Outer Playdate cuddle buddies face warmly toward the cozy nest!
                this.yaw = Math.atan2(this.nestX - this.x, this.nestZ - this.z);
              }
              this.state = 'SLEEPING';
              this.stateTimer = 0;
              this.zzzTimer = 0.8;
            }
          } else if (wasApproach && (moveStatus === 'arrived' || closeToApproachGoal)) {
            // Plain floor beckon arrival hops cheerfully without auto-farming trick XP!
            this.celebrateHop(false);
          } else {
            this.state = 'IDLE';
            this.stateTimer = 0;
            // If stuck/interrupted, pick a fresh direction quickly instead of sitting idle for 4 seconds!
            this.nextActionDelay = moveStatus === 'stuck' ? 0.55 : 1.4 + this.rng() * 1.8;
          }
        }
        break;
      }

      case 'BUBBLE_CHASE': {
        if (!this.activeBubble) {
          if (this.bubbleChaseFlying) {
            this.bubbleChaseFlying = false;
            this.flyWaypointsLeft = 1;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          } else {
            this.state = 'IDLE';
            this.stateTimer = 0;
            this.nextActionDelay = 1.4;
          }
          break;
        }

        const bubble = this.activeBubble;
        if (this.isFlyingSpecies() && this.bubbleChaseFlying) {
          const targetPt: WorldPoint3 = { x: bubble.x, y: bubble.y, z: bubble.z };
          this.flyToward3D(area, targetPt, cfg.flightSpeedMps * 1.28, dt, false);
          const dist3 = Math.hypot(bubble.x - this.x, bubble.y - this.y, bubble.z - this.z);
          if (dist3 <= Math.max(0.28, bubble.radius + 0.22)) {
            this.bubbleStreakCount = Math.min(4, this.bubbleStreakCount + 1);
            this.bubbleStreakTimer = 8.0;
            this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.14);
            // Input-hygiene bout gating: require >= 3 bubbles popped in a burst to earn a Bubbles bout!
            this.bubbleBurstPopCount += 1;
            this.bubbleBurstResetTimer = 10.0;
            if (this.bubbleBurstPopCount >= 3) {
              this.bubbleBurstPopCount = 0;
              this.grantBond(14, 'bubbles');
            }
            this.pendingEvents.push({
              type: 'bubble_pop',
              bubbleId: bubble.id,
              streak: this.bubbleStreakCount,
              x: bubble.x,
              y: bubble.y,
              z: bubble.z,
            });
            this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
            this.activeBubble = null;
            this.stateTimer = 0;
          } else if (this.stateTimer > 6.0) {
            this.activeBubble = null;
            this.bubbleChaseFlying = false;
            this.flyWaypointsLeft = 1;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          }
          break;
        }

        // Ground species (Baby T-Rex leap-snap & Baby Triceratops horn-boop!)
        if (this.shouldHopDownForTarget(area, bubble.x, bubble.y, bubble.z)) {
          this.initiateHopDown(area, null, { x: bubble.x, z: bubble.z });
          break;
        }
        const safeGoal = this.clampToCurrentSurface(area, bubble.x, bubble.z);
        const horizDist = Math.hypot(safeGoal.x - this.x, safeGoal.z - this.z);
        const reachY = this.isTriceratops() ? 0.64 : this.isBrachiosaurus() ? 0.94 : 0.78;
        if (bubble.y > area.floorY + reachY + 0.12) {
          // Floated out of ground reach — gaze up with a cute chirp & return to idle!
          this.activeBubble = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.2;
          this.pendingEvents.push({ type: 'chirp', energy: 0.72 });
          break;
        }
        if (horizDist <= Math.max(0.32, bubble.radius + 0.25)) {
          this.bubblePopId = bubble.id;
          this.bubblePopPos = { x: bubble.x, y: bubble.y, z: bubble.z };
          this.bubblePopSpawnedBy = bubble.spawnedBy ?? null;
          this.bubblePopDone = false;
          this.bubblePopStartY = this.y;
          this.pathQueue = [];
          this.clipNonce += 1;
          this.state = 'BUBBLE_POP';
          this.stateTimer = 0;
          this.faceToward(bubble.x, bubble.z, dt, cfg.turnSpeedRadPerSec * 2.5);
          break;
        }
        if (this.shouldReplanToward(safeGoal.x, safeGoal.z)) {
          this.repathTimer = 0.25;
          this.pathQueue =
            this.currentSurfaceId === null
              ? findFloorPath(area, this.x, this.z, safeGoal.x, safeGoal.z)
              : [safeGoal];
        }
        const bubbleStatus = this.followPath(area, cfg.runSpeedMps * 1.04, dt, true);
        if (bubbleStatus === 'stuck' || this.stateTimer > 5.5) {
          this.activeBubble = null;
          this.bubbleGiveUpCooldown = 3.2;
          this.emitTargetUnreachable('bubble', bubble.x, bubble.z);
        }
        break;
      }

      case 'BUBBLE_POP': {
        this.faceToward(this.bubblePopPos.x, this.bubblePopPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        const dur = this.isBrachiosaurus() ? 1.15 : this.isTriceratops() ? 0.72 : 0.78;
        const popMoment = this.isBrachiosaurus() ? 0.56 : this.isTriceratops() ? 0.3 : 0.3;
        // Cute upward leap arc for Baby T-Rex snapping a mid-low bubble (suppressed beneath overhead tables!)
        if (!this.isTriceratops() && !this.isBrachiosaurus()) {
          const u = Math.min(1, this.stateTimer / dur);
          const rawHopH = Math.min(0.22, Math.max(0.08, this.bubblePopPos.y - this.bubblePopStartY - 0.22));
          const hopH = overheadCeil !== null ? 0 : rawHopH;
          this.y = this.bubblePopStartY + 4 * hopH * u * (1 - u);
        }
        if (!this.bubblePopDone && this.stateTimer >= popMoment) {
          this.bubblePopDone = true;
          this.bubblePuffSent = false;
          this.bubbleStreakCount = Math.min(4, this.bubbleStreakCount + 1);
          this.bubbleStreakTimer = 8.0;
          this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.14);
          // Input-hygiene bout gating: require >= 3 bubbles popped in a burst to earn a Bubbles bout!
          this.bubbleBurstPopCount += 1;
          this.bubbleBurstResetTimer = 10.0;
          if (this.bubbleBurstPopCount >= 3) {
            this.bubbleBurstPopCount = 0;
            this.grantBond(14, 'bubbles');
          }
          this.pendingEvents.push({
            type: 'bubble_pop',
            bubbleId: this.bubblePopId,
            streak: this.bubbleStreakCount,
            x: this.bubblePopPos.x,
            y: this.bubblePopPos.y,
            z: this.bubblePopPos.z,
          });
          this.pendingEvents.push({ type: 'chirp', energy: 0.94 });
          this.activeBubble = null;
        }
        // Extra-silly Baby Brachiosaurus comedy: puffs 3 giant bubbles right on neck_stretch f20 (0.78s) puff_cheeks beat!
        // Only puff back from player/ambient bubbles (never recursively from dino-puffed bubbles).
        if (
          this.isBrachiosaurus() &&
          this.bubblePopDone &&
          !this.bubblePuffSent &&
          this.bubblePopSpawnedBy === null &&
          this.stateTimer >= 0.78
        ) {
          this.bubblePuffSent = true;
          this.pendingEvents.push({
            type: 'brachio_bubble_puff',
            x: this.x + Math.sin(this.yaw) * 0.16,
            y: this.y + 0.42 * getPetScale(this.profile),
            z: this.z + Math.cos(this.yaw) * 0.16,
          });
        }
        if (this.stateTimer >= dur) {
          this.y = this.getCurrentSupportY(area);
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 0.8 + this.rng() * 0.8;
        }
        break;
      }

      case 'BUDDY_GREET': {
        this.faceToward(this.buddyTargetX, this.buddyTargetZ, dt, cfg.turnSpeedRadPerSec * 1.4);
        if (!this.buddyChirpSent && this.stateTimer >= 0.22 && this.buddyPartnerId) {
          this.buddyChirpSent = true;
          this.pendingEvents.push({
            type: 'buddy_greet_chirp',
            partnerId: this.buddyPartnerId,
            x: this.x,
            y: this.y + 0.28 * getPetScale(this.profile),
            z: this.z,
          });
        }
        if (this.stateTimer >= this.buddyDuration) {
          this.buddyPartnerId = null;
          this.buddyLookTarget = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 2.0 + this.rng() * 2.0;
        }
        break;
      }

      case 'BUDDY_PLAY': {
        const playStatus =
          this.pathQueue.length === 0 ? 'arrived' : this.followPath(area, cfg.runSpeedMps * 0.96, dt, true);
        if (playStatus !== 'moving' || this.stateTimer >= this.buddyDuration) {
          this.pathQueue = [];
          this.isRunning = false;
          this.buddyLookTarget = null;
          if (playStatus === 'stuck') {
            this.state = 'IDLE';
            this.stateTimer = 0;
            this.nextActionDelay = 0.7;
          } else {
            this.clipNonce += 1;
            this.state = 'HAPPY_HOP';
            this.stateTimer = 0;
            this.pendingEvents.push({ type: 'happy_hop' });
            this.pendingEvents.push({ type: 'chirp', energy: 0.88 });
          }
        }
        break;
      }

      case 'BUDDY_SPAR': {
        // Phase 0 (0..1.15s): Prep (Trike spar_paw / Rex stalk_crouch)
        // Phase 1 (1.15..2.15s): Dash in to safe 0.50m spacing & playful boop!
        // Phase 2 (2.15..3.20s): Joyful giggle hop!
        this.faceToward(this.buddyTargetX, this.buddyTargetZ, dt, cfg.turnSpeedRadPerSec * 1.9);
        if (this.buddySparPhase === 0 && this.stateTimer >= 1.15) {
          this.buddySparPhase = 1;
          this.clipNonce += 1;
        }
        if (this.buddySparPhase === 1) {
          // Step briskly toward midpoint while stopping safely >= 0.27m from midpoint (>= 0.54m pair separation)
          const dx = this.buddySparMidX - this.x;
          const dz = this.buddySparMidZ - this.z;
          const distToMid = Math.hypot(dx, dz);
          if (distToMid > 0.27 && this.stateTimer < 1.55) {
            const stepDist = Math.min(distToMid - 0.27, cfg.runSpeedMps * 0.9 * dt);
            const stepped = stepFloorSafe(
              area,
              this.x,
              this.z,
              this.x + (dx / distToMid) * stepDist,
              this.z + (dz / distToMid) * stepDist,
            );
            this.x = stepped.x;
            this.z = stepped.z;
          }
          if (!this.buddySparBoopSent && this.stateTimer >= 1.52) {
            this.buddySparBoopSent = true;
            this.grantBond(8, 'playdate');
            if (this.isTriceratops() && this.buddyPartnerId) {
              this.pendingEvents.push({
                type: 'buddy_spar_boop',
                partnerId: this.buddyPartnerId,
                x: this.buddySparMidX,
                y: this.y + 0.26 * getPetScale(this.profile),
                z: this.buddySparMidZ,
              });
            }
            // Comic tiny bounce recoil!
            const back = stepFloorSafe(
              area,
              this.x,
              this.z,
              this.x - Math.sin(this.yaw) * 0.08,
              this.z - Math.cos(this.yaw) * 0.08,
            );
            this.x = back.x;
            this.z = back.z;
          }
          if (this.stateTimer >= 2.15) {
            this.buddySparPhase = 2;
            this.clipNonce += 1;
            this.pendingEvents.push({ type: 'happy_hop' });
            this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
          }
        } else if (this.buddySparPhase === 2 && this.stateTimer >= 3.18) {
          this.buddyPartnerId = null;
          this.buddyLookTarget = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 1.6;
        }
        break;
      }

      case 'BUDDY_FLYBY': {
        const target = this.buddyFlybyPassedOver ? this.buddyFlybyExit : this.buddyFlybyOver;
        const speed = cfg.flightSpeedMps * (this.buddyFlybyPassedOver ? 1.18 : 1.32);
        const arrived = this.flyToward3D(area, target, speed, dt, this.buddyFlybyPassedOver);
        if (!this.buddyFlybyPassedOver && (arrived || this.stateTimer >= 1.75)) {
          this.buddyFlybyPassedOver = true;
          this.grantBond(8, 'playdate');
          this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
        } else if (this.buddyFlybyPassedOver && (arrived || this.stateTimer >= 3.8)) {
          this.buddyPartnerId = null;
          this.buddyFlybyTurboActive = false;
          this.flyWaypointsLeft = 2;
          this.flyGlideMode = true;
          this.flyGlideTimer = 1.6;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
        }
        if (this.buddyFlybyTurboActive) {
          this.roll = Math.sin(this.stateTimer * 7.5) * 1.15;
        }
        break;
      }

      case 'BUDDY_CHEER': {
        this.faceToward(this.buddyTargetX, this.buddyTargetZ, dt, cfg.turnSpeedRadPerSec * 1.5);
        if (this.stateTimer >= this.buddyDuration) {
          this.buddyLookTarget = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.5 + this.rng() * 1.4;
        }
        break;
      }

      case 'BUDDY_PARADE': {
        if (this.buddyParadeFlying) {
          const arrived = this.flyToward3D(
            area,
            this.buddyParadeFlyTarget,
            cfg.flightSpeedMps * 1.08,
            dt,
            true,
          );
          if (arrived || this.stateTimer >= this.buddyDuration) {
            this.buddyParadeFlying = false;
            this.flyWaypointsLeft = 2;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          }
          break;
        }
        const distToTarget = Math.hypot(this.buddyTargetX - this.x, this.buddyTargetZ - this.z);
        const paradeStatus =
          distToTarget <= 0.22 || this.pathQueue.length === 0
            ? 'arrived'
            : this.followPath(area, cfg.walkSpeedMps * 1.25, dt, distToTarget > 0.85);
        if (paradeStatus !== 'moving' || this.stateTimer >= this.buddyDuration) {
          this.pathQueue = [];
          this.isRunning = false;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.6 + this.rng() * 1.4;
        }
        break;
      }

      case 'BUDDY_GATHER_POSE': {
        if (this.gatherFlying) {
          if (!this.gatherArrived) {
            const arrived = this.flyToward3D(area, this.gatherPoseSlot, cfg.flightSpeedMps * 1.35, dt, false);
            const dist3 = Math.hypot(
              this.gatherPoseSlot.x - this.x,
              this.gatherPoseSlot.y - this.y,
              this.gatherPoseSlot.z - this.z,
            );
            if (arrived || dist3 <= 0.16 || this.stateTimer >= 3.8) {
              this.gatherArrived = true;
              this.gatherHoldTimer = 0;
              this.grantBond(10, 'playdate');
              this.pendingEvents.push({
                type: 'buddy_pose_ready',
                x: this.x,
                y: this.y + 0.18,
                z: this.z,
              });
              this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
            }
          } else {
            this.gatherHoldTimer += dt;
            const hoverBlend = 1 - Math.exp(-dt * 8);
            const bobY = this.gatherPoseSlot.y + Math.sin(this.gatherHoldTimer * 3.2) * 0.045;
            this.x += (this.gatherPoseSlot.x - this.x) * hoverBlend;
            this.y += (bobY - this.y) * hoverBlend;
            this.z += (this.gatherPoseSlot.z - this.z) * hoverBlend;
            this.pitch += (0 - this.pitch) * hoverBlend;
            this.roll += (0 - this.roll) * hoverBlend;
            this.faceToward(this.gatherFaceX, this.gatherFaceZ, dt, cfg.turnSpeedRadPerSec * 2.2);
            if (this.gatherWaveEmote !== null && !this.gatherWaveActive) {
              this.gatherWaveDelay -= dt;
              if (this.gatherWaveDelay <= 0) {
                this.gatherWaveActive = true;
                this.gatherWaveElapsed = 0;
                this.clipNonce += 1;
                if (this.gatherWaveEmote === 'photo_pose') {
                  this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
                } else {
                  this.pendingEvents.push({ type: 'trick_start', trick: this.gatherWaveEmote });
                }
              }
            } else if (this.gatherWaveActive) {
              this.gatherWaveElapsed += dt;
              const waveDur = this.gatherWaveEmote === 'photo_pose' ? 2.02 : 1.48;
              if (this.gatherWaveElapsed >= waveDur) {
                this.gatherWaveActive = false;
                this.gatherWaveEmote = null;
                this.clipNonce += 1;
              }
            }
            if (this.gatherHoldTimer >= this.gatherHoldDuration) {
              this.gatherFlying = false;
              this.gatherArrived = false;
              this.gatherWaveEmote = null;
              this.gatherWaveActive = false;
              this.flyWaypointsLeft = 2;
              this.flyTarget = this.sampleFlightPoint(area);
              this.state = 'FLY_PATROL';
              this.stateTimer = 0;
            }
          }
          break;
        }

        // Ground dino Gather & Group Pose!
        if (!this.gatherArrived) {
          const dist = Math.hypot(this.gatherPoseSlot.x - this.x, this.gatherPoseSlot.z - this.z);
          const gatherStatus =
            dist <= 0.16 || this.pathQueue.length === 0
              ? 'arrived'
              : this.followPath(area, cfg.runSpeedMps * 1.02, dt, dist > 0.45);
          if (gatherStatus !== 'moving' || this.stateTimer >= 4.2) {
            this.pathQueue = [];
            this.isRunning = false;
            this.gatherArrived = true;
            this.gatherHoldTimer = 0;
            this.grantBond(10, 'playdate');
            this.pendingEvents.push({
              type: 'buddy_pose_ready',
              x: this.x,
              y: this.y + 0.28 * getPetScale(this.profile),
              z: this.z,
            });
            this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
          }
        } else {
          this.gatherHoldTimer += dt;
          this.faceToward(this.gatherFaceX, this.gatherFaceZ, dt, cfg.turnSpeedRadPerSec * 2.4);
          if (this.gatherWaveEmote !== null && !this.gatherWaveActive) {
            this.gatherWaveDelay -= dt;
            if (this.gatherWaveDelay <= 0) {
              this.gatherWaveActive = true;
              this.gatherWaveElapsed = 0;
              this.clipNonce += 1;
              if (this.gatherWaveEmote === 'photo_pose') {
                this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
              } else {
                this.pendingEvents.push({ type: 'trick_start', trick: this.gatherWaveEmote });
              }
            }
          } else if (this.gatherWaveActive) {
            this.gatherWaveElapsed += dt;
            // Return smoothly to breathing idle once the one-shot group pose completes (zero freeze!)
            const waveDur = this.gatherWaveEmote === 'photo_pose' ? 2.02 : 1.48;
            if (this.gatherWaveElapsed >= waveDur) {
              this.gatherWaveActive = false;
              this.gatherWaveEmote = null;
              this.clipNonce += 1;
            }
          }
          if (this.gatherHoldTimer >= this.gatherHoldDuration) {
            this.gatherArrived = false;
            this.gatherWaveEmote = null;
            this.gatherWaveActive = false;
            this.state = 'IDLE';
            this.stateTimer = 0;
            this.nextActionDelay = 1.8 + this.rng() * 1.4;
          }
        }
        break;
      }

      case 'BUDDY_PASS': {
        // >= 350ms anticipation telegraph looking straight at the buddy before launching a species-styled pass!
        this.faceToward(this.buddyPassTargetX, this.buddyPassTargetZ, dt, cfg.turnSpeedRadPerSec * 2.4);
        if (!this.buddyPassSent && this.stateTimer >= 0.42) {
          this.buddyPassSent = true;
          this.carryingBall = false;
          this.ballDropCooldown = 1.5;
          const passStyle: 'bat' | 'nudge' | 'arc' | 'aerial' = this.isTriceratops()
            ? 'nudge'
            : this.isBrachiosaurus()
              ? 'arc'
              : this.isFlyingSpecies()
                ? 'aerial'
                : 'bat';
          if (this.buddyPassReceiverId) {
            this.pendingEvents.push({
              type: 'buddy_ball_pass',
              receiverId: this.buddyPassReceiverId,
              toX: this.buddyPassTargetX,
              toZ: this.buddyPassTargetZ,
              passStyle,
            });
          }
          this.grantBond(8, 'playdate');
        }
        if (this.stateTimer >= 1.28) {
          this.buddyPassReceiverId = null;
          this.buddyLookTarget = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.4 + this.rng() * 1.0;
        }
        break;
      }

      case 'BUDDY_CUDDLE_JOIN': {
        if (!this.buddyCuddleArrived) {
          const dist = Math.hypot(this.buddyTargetX - this.x, this.buddyTargetZ - this.z);
          const status =
            dist <= 0.2 || this.pathQueue.length === 0
              ? 'arrived'
              : this.followPath(area, cfg.walkSpeedMps * 1.15, dt, false);
          if (status !== 'moving' || this.stateTimer >= 3.2) {
            this.pathQueue = [];
            this.buddyCuddleArrived = true;
            this.clipNonce += 1;
            this.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
            this.grantBond(6, 'playdate');
          }
        } else {
          this.faceToward(this.buddyCuddleLookX, this.buddyCuddleLookZ, dt, cfg.turnSpeedRadPerSec * 1.6);
        }
        if (this.stateTimer >= this.buddyDuration) {
          this.buddyPartnerId = null;
          this.buddyLookTarget = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 1.4;
        }
        break;
      }

      case 'BUDDY_BAND_JAM': {
        if (this.buddyBandRiffTimer > 0) {
          this.buddyBandRiffTimer = Math.max(0, this.buddyBandRiffTimer - dt);
          if (this.buddyBandRiffTimer === 0) {
            this.buddyBandRiffClip = null;
            this.clipNonce += 1;
          }
        }
        if (this.buddyBandFlying) {
          if (!this.buddyBandArrived) {
            const arrived = this.flyToward3D(area, this.buddyBandSlot, cfg.flightSpeedMps * 1.32, dt, false);
            const dist3 = Math.hypot(
              this.buddyBandSlot.x - this.x,
              this.buddyBandSlot.y - this.y,
              this.buddyBandSlot.z - this.z,
            );
            if (arrived || dist3 <= 0.16 || this.stateTimer >= 3.5) {
              this.buddyBandArrived = true;
              this.buddyBandHoldTimer = 0;
              this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
            }
          } else {
            this.buddyBandHoldTimer += dt;
            const hoverBlend = 1 - Math.exp(-dt * 8);
            const bobY = this.buddyBandSlot.y + Math.sin(this.buddyBandHoldTimer * 3.8) * 0.05;
            this.x += (this.buddyBandSlot.x - this.x) * hoverBlend;
            this.y += (bobY - this.y) * hoverBlend;
            this.z += (this.buddyBandSlot.z - this.z) * hoverBlend;
            this.pitch += (0 - this.pitch) * hoverBlend;
            this.roll += (0 - this.roll) * hoverBlend;
            this.faceToward(this.buddyBandFaceX, this.buddyBandFaceZ, dt, cfg.turnSpeedRadPerSec * 2.4);
            if (this.buddyBandHoldTimer >= this.buddyBandDuration) {
              this.stopBuddyBandJam();
            }
          }
          break;
        }

        if (!this.buddyBandArrived) {
          const dist = Math.hypot(this.buddyBandSlot.x - this.x, this.buddyBandSlot.z - this.z);
          const status =
            dist <= 0.18 || this.pathQueue.length === 0
              ? 'arrived'
              : this.followPath(area, cfg.runSpeedMps * 1.0, dt, dist > 0.5);
          if (status !== 'moving' || this.stateTimer >= 3.8) {
            this.pathQueue = [];
            this.isRunning = false;
            this.buddyBandArrived = true;
            this.buddyBandHoldTimer = 0;
            this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
          }
        } else {
          this.buddyBandHoldTimer += dt;
          this.faceToward(this.buddyBandFaceX, this.buddyBandFaceZ, dt, cfg.turnSpeedRadPerSec * 2.4);
          if (this.buddyBandHoldTimer >= this.buddyBandDuration) {
            this.stopBuddyBandJam();
          }
        }
        break;
      }

      case 'BUDDY_SKY_BOOP': {
        if (this.buddySkyBoopFlying) {
          const arrived = this.flyToward3D(
            area,
            this.buddySkyBoopTarget,
            cfg.flightSpeedMps * 1.25,
            dt,
            false,
          );
          const dist3 = Math.hypot(
            this.buddySkyBoopTarget.x - this.x,
            this.buddySkyBoopTarget.y - this.y,
            this.buddySkyBoopTarget.z - this.z,
          );
          if (!this.buddySkyBoopConnected && (arrived || dist3 <= 0.24 || this.stateTimer >= 1.7)) {
            this.buddySkyBoopConnected = true;
            this.clipNonce += 1;
            this.grantBond(10, 'playdate');
            if (this.buddyPartnerId) {
              this.pendingEvents.push({
                type: 'buddy_sky_boop_connect',
                partnerId: this.buddyPartnerId,
                x: this.buddySkyBoopTarget.x,
                y: this.buddySkyBoopTarget.y,
                z: this.buddySkyBoopTarget.z,
              });
            }
          }
          if (this.buddySkyBoopConnected) {
            const hoverBlend = 1 - Math.exp(-dt * 6);
            this.y +=
              (this.buddySkyBoopTarget.y + Math.sin(this.stateTimer * 4.5) * 0.04 - this.y) * hoverBlend;
            this.faceToward(
              this.buddySkyBoopTarget.x,
              this.buddySkyBoopTarget.z,
              dt,
              cfg.turnSpeedRadPerSec * 2.0,
            );
          }
          if (this.stateTimer >= 3.1) {
            this.buddyPartnerId = null;
            this.buddyLookTarget = null;
            this.buddySkyBoopFlying = false;
            this.flyWaypointsLeft = 2;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          }
          break;
        }

        // Ground side (Brachiosaurus): turns and gently stretches neck up to meet Ptero for an airborne nose-boop!
        this.faceToward(this.buddyTargetX, this.buddyTargetZ, dt, cfg.turnSpeedRadPerSec * 1.8);
        if (!this.buddySkyBoopConnected && this.stateTimer >= 1.45) {
          this.buddySkyBoopConnected = true;
          this.grantBond(10, 'playdate');
          this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
        }
        if (this.stateTimer >= 3.0) {
          this.buddyPartnerId = null;
          this.buddyLookTarget = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 1.4;
        }
        break;
      }

      case 'BUDDY_FAREWELL': {
        this.faceToward(this.buddyTargetX, this.buddyTargetZ, dt, cfg.turnSpeedRadPerSec * 2.6);
        if (this.stateTimer >= this.buddyFarewellDuration) {
          this.state = 'IDLE';
          this.stateTimer = 0;
        }
        break;
      }

      case 'SNOW_CHASE': {
        if (!this.activeSnowball || this.activeSnowball.mode === 'held') {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        if (this.currentSurfaceId !== null) {
          this.initiateHopDown(area, null);
          break;
        }
        const sb = this.activeSnowball;
        const dist = Math.hypot(sb.x - this.x, sb.z - this.z);
        const reach = this.isTriceratops() ? 0.34 : 0.32;
        if (dist <= reach) {
          this.pathQueue = [];
          this.faceToward(sb.x, sb.z, dt, cfg.turnSpeedRadPerSec * 2.5);
          this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.16);
          this.grantBond(16, 'snowball', { milestoneTrigger: 'first_play_or_feed' });

          if (this.isBrachiosaurus()) {
            // Baby Brachiosaurus scoops/catches the rolling snowball as a frosty Neck Snow-Ring & shakes snow shower!
            this.snowReactKind = 'neck_snow_ring';
            this.snowReactPhase = 0;
            this.neckSnowVisible = true;
            this.snoutSnowVisible = false;
            this.hornSnowVisible = false;
            this.clipNonce += 1;
            this.state = 'SNOW_REACT';
            this.stateTimer = 0;
            this.pendingEvents.push({
              type: 'snow_neck_catch',
              snowballId: sb.id,
              x: sb.x,
              y: sb.y,
              z: sb.z,
            });
            break;
          }

          if (this.isTriceratops()) {
            // Baby Triceratops: Bulldoze snowball into a Giant Growing Snowball!
            // Aim toward an open room direction (or toward an existing partial Snowman mound!)
            let dirX = sb.x - this.x;
            let dirZ = sb.z - this.z;
            if (this.activeSnowman?.active && !this.activeSnowman.readyToSmash) {
              dirX = this.activeSnowman.x - sb.x;
              dirZ = this.activeSnowman.z - sb.z;
            }
            const len = Math.hypot(dirX, dirZ) || 1;
            this.pendingEvents.push({
              type: 'snow_trike_push',
              snowballId: sb.id,
              dirX: dirX / len,
              dirZ: dirZ / len,
              x: sb.x,
              y: sb.y,
              z: sb.z,
            });
            this.snowCooldown = 2.4;
            this.clipNonce += 1;
            this.state = 'HAPPY_HOP';
            this.stateTimer = 0;
            this.pendingEvents.push({ type: 'happy_hop' });
            break;
          }

          // Baby T-Rex alternates between hilarious Brain-Freeze Chomp & Puppy Kick-Back!
          this.rexSnowToggle = !this.rexSnowToggle;
          if (this.rexSnowToggle) {
            this.snowReactKind = 'brain_freeze';
            this.snowReactPhase = 0;
            this.snoutSnowVisible = false;
            this.clipNonce += 1;
            this.state = 'SNOW_REACT';
            this.stateTimer = 0;
            this.pendingEvents.push({
              type: 'snow_brain_freeze',
              snowballId: sb.id,
              x: sb.x,
              y: sb.y,
              z: sb.z,
            });
          } else {
            // Puppy Snow-Kick back toward the player (Snowball Fight!)
            this.pendingEvents.push({
              type: 'snow_kick',
              snowballId: sb.id,
              x: sb.x,
              y: sb.y,
              z: sb.z,
              targetX: safePlayerPos.x,
              targetY: area.floorY + 1.05,
              targetZ: safePlayerPos.z,
            });
            this.snowCooldown = 2.0;
            this.clipNonce += 1;
            this.state = 'HAPPY_HOP';
            this.stateTimer = 0;
            this.pendingEvents.push({ type: 'happy_hop' });
          }
          break;
        }

        const safeGoal = clampToPlayArea(area, sb.x, sb.z);
        if (this.repathTimer <= 0 || this.pathQueue.length === 0) {
          this.repathTimer = 0.25;
          this.pathQueue = findFloorPath(area, this.x, this.z, safeGoal.x, safeGoal.z);
        }
        const status = this.followPath(area, cfg.runSpeedMps * 1.08, dt, true);
        if (status === 'stuck' || this.stateTimer > 5.0) {
          this.snowCooldown = 3.2;
          this.emitTargetUnreachable('snowball', sb.x, sb.z);
        }
        break;
      }

      case 'SNOW_REACT': {
        this.faceToward(safePlayerPos.x, safePlayerPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        if (this.snowReactKind === 'brain_freeze') {
          // Phase 0 (0..0.65s): chomp snowball -> Phase 1 (0.65..1.45s): cold brain-freeze shiver -> Phase 2 (1.45..2.90s): frosty ACHOO synced on f18 (+0.71s = 2.16s)!
          if (this.stateTimer >= 0.65 && this.snowReactPhase === 0) {
            this.snowReactPhase = 1;
            this.snowReactActionSent = false;
            this.clipNonce += 1;
            this.pendingEvents.push({ type: 'sneeze_inhale' });
          } else if (this.stateTimer >= 1.45 && this.snowReactPhase === 1) {
            this.snowReactPhase = 2;
            this.snowReactActionSent = false;
            this.clipNonce += 1;
          } else if (this.snowReactPhase === 2 && !this.snowReactActionSent && this.stateTimer >= 2.16) {
            this.snowReactActionSent = true;
            this.pendingEvents.push({
              type: 'snow_frost_sneeze',
              x: this.x,
              y: this.y + 0.28 * getPetScale(this.profile),
              z: this.z,
              flingBack: false,
            });
          } else if (this.stateTimer >= 2.9) {
            this.snowCooldown = 1.8;
            this.celebrateHop();
          }
        } else if (this.snowReactKind === 'nose_boop') {
          // Snow puff stuck on T-Rex snout -> curious tilt (0..1.15s) -> frosty sneeze synced on f18 (+0.71s = 1.86s)!
          if (this.stateTimer >= 1.15 && this.snowReactPhase === 0) {
            this.snowReactPhase = 1;
            this.snowReactActionSent = false;
            this.clipNonce += 1;
            this.pendingEvents.push({ type: 'sneeze_inhale' });
          } else if (this.snowReactPhase === 1 && !this.snowReactActionSent && this.stateTimer >= 1.86) {
            this.snowReactActionSent = true;
            this.snoutSnowVisible = false;
            this.pendingEvents.push({
              type: 'snow_frost_sneeze',
              x: this.x,
              y: this.y + 0.28 * getPetScale(this.profile),
              z: this.z,
              flingBack: true,
            });
          } else if (this.stateTimer >= 2.6) {
            this.snoutSnowVisible = false;
            this.snowCooldown = 1.6;
            this.celebrateHop();
          }
        } else if (this.snowReactKind === 'horn_kebab') {
          // Snowball stuck on Trike's nose horn -> curious tilt (0..0.95s) -> frill paw scrape (0.95..1.55s) -> FLING synced on spar_boop f7 (+0.28s = 1.83s)!
          if (this.stateTimer >= 0.95 && this.snowReactPhase === 0) {
            this.snowReactPhase = 1;
            this.snowReactActionSent = false;
            this.clipNonce += 1;
            this.pendingEvents.push({ type: 'spar_paw_scrape' });
          } else if (this.stateTimer >= 1.55 && this.snowReactPhase === 1) {
            this.snowReactPhase = 2;
            this.snowReactActionSent = false;
            this.clipNonce += 1;
          } else if (this.snowReactPhase === 2 && !this.snowReactActionSent && this.stateTimer >= 1.83) {
            this.snowReactActionSent = true;
            this.hornSnowVisible = false;
            this.pendingEvents.push({
              type: 'snow_horn_fling',
              x: this.x,
              y: this.y + 0.28 * getPetScale(this.profile),
              z: this.z,
              targetX: safePlayerPos.x,
              targetY: area.floorY + 1.1,
              targetZ: safePlayerPos.z,
            });
          } else if (this.stateTimer >= 2.58) {
            this.hornSnowVisible = false;
            this.snowCooldown = 1.8;
            this.celebrateHop();
          }
        } else if (this.snowReactKind === 'neck_snow_ring') {
          // Frosty snow ring caught around Brachio's long neck -> curious tilt (0..1.10s) -> joyful snow shower shake synced at +0.36s!
          if (this.stateTimer >= 1.1 && this.snowReactPhase === 0) {
            this.snowReactPhase = 1;
            this.snowReactActionSent = false;
            this.clipNonce += 1;
          } else if (this.snowReactPhase === 1 && !this.snowReactActionSent && this.stateTimer >= 1.46) {
            this.snowReactActionSent = true;
            this.neckSnowVisible = false;
            this.pendingEvents.push({
              type: 'snow_neck_shake',
              x: this.x,
              y: this.y + 0.34 * getPetScale(this.profile),
              z: this.z,
            });
          } else if (this.stateTimer >= 2.55) {
            this.neckSnowVisible = false;
            this.snowCooldown = 1.7;
            this.celebrateHop();
          }
        } else {
          // Playdate buddy snow shake-off!
          if (this.stateTimer >= 1.05) {
            this.snowCooldown = 1.2;
            this.celebrateHop();
          }
        }
        break;
      }

      case 'SNOW_BOMBER_SWOOP': {
        if (!this.activeSnowball || this.activeSnowball.mode === 'held') {
          this.flyWaypointsLeft = 1;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
          break;
        }
        const sb = this.activeSnowball;
        const speedSb = Math.hypot(sb.vx, sb.vy, sb.vz);
        const isHighFast = sb.mode === 'airborne' && sb.y > area.floorY + 0.52 && speedSb > 1.35;
        const targetPt: WorldPoint3 = {
          x: sb.x + (isHighFast ? sb.vx * 0.14 : 0),
          y: Math.max(area.floorY + 0.16, sb.y + 0.08),
          z: sb.z + (isHighFast ? sb.vz * 0.14 : 0),
        };
        this.flyToward3D(area, targetPt, cfg.flightSpeedMps * 1.45, dt, false);
        const dist3 = Math.hypot(sb.x - this.x, sb.y - this.y, sb.z - this.z);
        if (dist3 <= 0.34) {
          this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.18);
          this.grantBond(18, 'snowball', { milestoneTrigger: 'first_play_or_feed' });
          if (isHighFast) {
            // Mid-Air Snow Shred into glittering falling snow curtain!
            this.pendingEvents.push({
              type: 'snow_air_shred',
              snowballId: sb.id,
              x: sb.x,
              y: sb.y,
              z: sb.z,
            });
            this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
            this.snowCooldown = 2.0;
            this.flyWaypointsLeft = 1;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          } else {
            // Snatch in talons -> Cheeky Snowball Bomber climb!
            this.carryingSnowballInTalons = true;
            this.snowBomberDropped = false;
            this.snowBomberDropTimer = 0;
            this.pendingEvents.push({
              type: 'snow_bomber_grab',
              snowballId: sb.id,
              x: sb.x,
              y: sb.y,
              z: sb.z,
            });
            this.pendingEvents.push({ type: 'chirp', energy: 0.96 });
            this.state = 'SNOW_BOMBER_FLY';
            this.stateTimer = 0;
          }
          break;
        }
        if (this.stateTimer > 4.5) {
          this.snowCooldown = 1.6;
          this.flyWaypointsLeft = 1;
          this.flyTarget = this.sampleFlightPoint(area);
          this.state = 'FLY_PATROL';
          this.stateTimer = 0;
        }
        break;
      }

      case 'SNOW_BOMBER_FLY': {
        // Climb high right over a Playdate ground buddy (or in front of the player!) and drop the snowball!
        const dropAimX = this.snowBomberTarget
          ? this.snowBomberTarget.x
          : safePlayerPos.x * 0.72 + area.centerX * 0.28;
        const dropAimZ = this.snowBomberTarget
          ? this.snowBomberTarget.z
          : safePlayerPos.z * 0.72 + area.centerZ * 0.28;
        const safeAim = clampToPlayArea(area, dropAimX, dropAimZ);
        const dropTarget: WorldPoint3 = {
          x: safeAim.x,
          y: area.floorY + 1.38,
          z: safeAim.z,
        };
        this.flyToward3D(area, dropTarget, cfg.flightSpeedMps * 1.18, dt, false);
        const horiz = Math.hypot(dropTarget.x - this.x, dropTarget.z - this.z);
        const highEnough = this.y >= area.floorY + 1.12;
        if (!this.snowBomberDropped && ((horiz < 0.34 && highEnough) || this.stateTimer > 2.8)) {
          this.snowBomberDropped = true;
          this.carryingSnowballInTalons = false;
          this.snowBomberDropTimer = 0.65;
          this.pendingEvents.push({
            type: 'snow_bomber_drop',
            x: this.x,
            y: this.y - 0.08,
            z: this.z,
            vx: (safeAim.x - this.x) * 0.8,
            vz: (safeAim.z - this.z) * 0.8,
          });
          this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
        }
        if (this.snowBomberDropped) {
          this.snowBomberDropTimer -= dt;
          if (this.snowBomberDropTimer <= 0) {
            this.snowCooldown = 2.6;
            this.flyWaypointsLeft = 1;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          }
        }
        break;
      }

      case 'SNOWMAN_SMASH': {
        if (!this.activeSnowman?.active && !this.snowmanSmashHitSent) {
          this.state = this.snowmanSmashFlying ? 'FLY_PATROL' : 'IDLE';
          this.snowmanSmashFlying = false;
          this.stateTimer = 0;
          break;
        }
        const tx = this.snowmanSmashTarget.x;
        const ty = this.snowmanSmashTarget.y;
        const tz = this.snowmanSmashTarget.z;
        if (this.snowmanSmashFlying && this.isFlyingSpecies()) {
          // Mini Pterodactyl dive-bombs straight through the Snowman!
          const divePt: WorldPoint3 = { x: tx, y: ty + 0.24, z: tz };
          this.flyToward3D(area, divePt, cfg.flightSpeedMps * 1.5, dt, false);
          if (!this.snowmanSmashHitSent && Math.hypot(tx - this.x, ty + 0.22 - this.y, tz - this.z) < 0.38) {
            this.snowmanSmashHitSent = true;
            this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.24);
            this.grantBond(20, 'snowball', { milestoneTrigger: 'first_play_or_feed' });
            this.pendingEvents.push({ type: 'snowman_smash_impact', x: tx, y: ty + 0.2, z: tz });
            this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
            this.snowCooldown = 2.5;
            this.snowmanSmashFlying = false;
            this.flyWaypointsLeft = 1;
            this.flyTarget = this.sampleFlightPoint(area);
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          } else if (this.stateTimer > 4.5) {
            this.snowmanSmashFlying = false;
            this.state = 'FLY_PATROL';
            this.stateTimer = 0;
          }
          break;
        }

        // Ground dinos: crouch/paw anticipation (0.65s) -> joyful sprint & pounce/charge straight through!
        if (this.currentSurfaceId !== null) {
          this.initiateHopDown(area, null);
          break;
        }
        if (this.snowmanSmashPhase === 'prep') {
          this.faceToward(tx, tz, dt, cfg.turnSpeedRadPerSec * 2.2);
          if (this.stateTimer >= 0.65) {
            this.snowmanSmashPhase = 'charge';
            this.stateTimer = 0;
            this.clipNonce += 1;
            this.pathQueue = findFloorPath(area, this.x, this.z, tx, tz);
            if (this.isTriceratops()) {
              this.pendingEvents.push({ type: 'spar_paw_scrape' });
            }
          }
        } else if (this.snowmanSmashPhase === 'charge') {
          const dist = Math.hypot(tx - this.x, tz - this.z);
          if (dist <= 0.42) {
            // Start smash lunge/boop/stomp clip FIRST, then burst snowman right on the strike beat (+0.30s)!
            this.snowmanSmashPhase = 'celebrate';
            this.stateTimer = 0;
            this.clipNonce += 1;
            this.pathQueue = [];
          } else {
            const status = this.followPath(area, cfg.runSpeedMps * 1.24, dt, true);
            if (status === 'stuck' || this.stateTimer > 4.0) {
              this.snowCooldown = 3.2;
              this.emitTargetUnreachable('snowball', tx, tz);
            }
          }
        } else {
          // Smash pounce/boop/stomp impact beat (+0.30s anticipation) -> full follow-through -> triumphant Happy Hop!
          if (!this.snowmanSmashHitSent && this.stateTimer >= 0.3) {
            this.snowmanSmashHitSent = true;
            this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.25);
            this.grantBond(20, 'snowball', { milestoneTrigger: 'first_play_or_feed' });
            this.pendingEvents.push({ type: 'snowman_smash_impact', x: tx, y: ty + 0.2, z: tz });
          }
          if (this.stateTimer >= (this.isBrachiosaurus() ? 1.0 : 0.92)) {
            this.snowCooldown = 2.4;
            this.celebrateHop();
          }
        }
        break;
      }

      case 'TABLE_PEEK_APPROACH': {
        const dist = Math.hypot(this.tablePeekStandPos.x - this.x, this.tablePeekStandPos.z - this.z);
        if (dist <= 0.24 || this.stateTimer > 4.8) {
          this.pathQueue = [];
          this.clipNonce += 1;
          this.state = 'TABLE_PEEK';
          this.stateTimer = 0;
          this.moods.curiosity = Math.min(1, this.moods.curiosity + 0.16);
          this.grantBond(18, 'hide_seek', { milestoneTrigger: 'first_signature_triumph' });
          this.pendingEvents.push({
            type: 'brachio_table_peek',
            label: this.tablePeekLabel,
            x: this.x,
            y: this.y + 0.44 * getPetScale(this.profile),
            z: this.z,
          });
          break;
        }
        const status = this.followPath(area, cfg.walkSpeedMps * 1.35, dt, this.isRunning);
        if (status === 'stuck') {
          this.pathQueue = [];
          this.clipNonce += 1;
          this.state = 'TABLE_PEEK';
          this.stateTimer = 0;
          this.grantBond(18, 'hide_seek', { milestoneTrigger: 'first_signature_triumph' });
          this.pendingEvents.push({
            type: 'brachio_table_peek',
            label: this.tablePeekLabel,
            x: this.x,
            y: this.y + 0.44 * getPetScale(this.profile),
            z: this.z,
          });
        }
        break;
      }

      case 'TABLE_PEEK': {
        this.faceToward(
          this.tablePeekLookTarget.x,
          this.tablePeekLookTarget.z,
          dt,
          cfg.turnSpeedRadPerSec * 1.4,
        );
        if (this.stateTimer >= 4.2) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.4 + this.rng() * 1.2;
        }
        break;
      }

      case 'RING_TOSS_CHASE': {
        if (!this.activeFlowerRing || !this.activeFlowerRing.active || this.activeFlowerRing.heldByUser) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        const ring = this.activeFlowerRing;
        const safeGoal = clampToPlayArea(area, ring.x, ring.z);
        const dist = Math.hypot(safeGoal.x - this.x, safeGoal.z - this.z);
        if (dist <= 0.42 || this.stateTimer > 4.2) {
          this.pathQueue = [];
          this.ringCatchId = ring.id;
          this.ringCatchSent = false;
          this.ringShakeSent = false;
          this.clipNonce += 1;
          this.state = 'RING_TOSS_CATCH';
          this.stateTimer = 0;
          this.faceToward(ring.x, ring.z, dt, cfg.turnSpeedRadPerSec * 2.2);
          break;
        }
        if (this.shouldReplanToward(safeGoal.x, safeGoal.z)) {
          this.repathTimer = 0.28;
          this.pathQueue = findFloorPath(area, this.x, this.z, safeGoal.x, safeGoal.z);
        }
        const status = this.followPath(area, cfg.runSpeedMps * 1.05, dt, true);
        if (status === 'stuck') {
          this.ringCatchCooldown = 3.2;
          this.emitTargetUnreachable('ring', ring.x, ring.z);
        }
        break;
      }

      case 'RING_TOSS_CATCH': {
        this.faceToward(safePlayerPos.x, safePlayerPos.z, dt, cfg.turnSpeedRadPerSec * 1.3);
        if (!this.ringCatchSent && this.stateTimer >= 0.48) {
          this.ringCatchSent = true;
          this.stackedRingsCount = Math.min(3, this.stackedRingsCount + 1);
          this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.18);
          this.grantBond(18, 'bowling', {
            milestoneTrigger: this.stackedRingsCount >= 2 ? 'first_signature_triumph' : 'first_play_or_feed',
          });
          this.pendingEvents.push({
            type: 'brachio_ring_catch',
            ringId: this.ringCatchId,
            stackCount: this.stackedRingsCount,
            x: this.x,
            y: this.y + 0.3 * getPetScale(this.profile),
            z: this.z,
          });
        }
        if (this.stackedRingsCount >= 3 && !this.ringShakeSent && this.stateTimer >= 1.15) {
          this.ringShakeSent = true;
          this.clipNonce += 1;
          const popped = this.stackedRingsCount;
          this.stackedRingsCount = 0;
          this.pendingEvents.push({
            type: 'brachio_ring_shake',
            count: popped,
            x: this.x,
            y: this.y + 0.34 * getPetScale(this.profile),
            z: this.z,
          });
        }
        if (this.stateTimer >= (this.ringShakeSent ? 2.1 : 1.35)) {
          this.ringCatchCooldown = 1.1;
          this.celebrateHop();
        }
        break;
      }

      case 'NECK_HUG': {
        this.faceToward(safePlayerPos.x, safePlayerPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
        if (!this.neckHugHeartSent && this.stateTimer >= 0.9) {
          this.neckHugHeartSent = true;
          this.pendingEvents.push({ type: 'pet_purr', zone: 'long_neck' });
        }
        if (this.stateTimer >= this.neckHugDuration) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.2;
        }
        break;
      }

      case 'STOMP_DANCE': {
        this.faceToward(safePlayerPos.x, safePlayerPos.z, dt, cfg.turnSpeedRadPerSec * 1.3);
        this.stompBeatTimer -= dt;
        if (this.stompBeatTimer <= 0 && this.stompBeatCount < 4) {
          this.stompBeatCount += 1;
          // 0.375s, 0.875s, 1.375s, 1.875s -> 100% beat-locked to 24f (1.00s) looping stomp_dance!
          this.stompBeatTimer = 0.5;
          this.pendingEvents.push({
            type: 'brachio_stomp_beat',
            beat: this.stompBeatCount,
            x: this.x,
            y: this.y,
            z: this.z,
          });
        }
        if (this.stateTimer >= 2.05) {
          this.celebrateHop();
        }
        break;
      }

      case 'TUG_APPROACH': {
        const rope = this.activeTugRope;
        if (!rope || !rope.active || rope.mode !== 'held_invite') {
          this.tugStalkPhase = false;
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        if (this.shouldHopDownForTarget(area, rope.x, rope.y, rope.z)) {
          this.initiateHopDown(
            area,
            () => {
              if (this.activeTugRope?.active && this.activeTugRope.mode === 'held_invite') {
                this.state = 'TUG_APPROACH';
                this.stateTimer = 0;
              }
            },
            { x: rope.x, z: rope.z },
          );
          break;
        }
        const safeGoal = clampToPlayArea(area, rope.x, rope.z);
        const dist = Math.hypot(safeGoal.x - this.x, safeGoal.z - this.z);
        const biteRange = 0.44;
        if (dist <= biteRange) {
          this.pathQueue = [];
          this.faceToward(rope.x, rope.z, dt, cfg.turnSpeedRadPerSec * 2.4);
          // Crisp >= 340 ms stalking crouch telegraph before clamping onto the player's rope!
          if (!this.tugStalkPhase) {
            this.tugStalkPhase = true;
            this.tugStalkTimer = 0;
            this.clipNonce += 1;
          }
          this.tugStalkTimer += dt;
          if (this.tugStalkTimer >= 0.34) {
            this.tugStalkPhase = false;
            this.tugSkidDustTimer = 0.22;
            this.clipNonce += 1;
            this.state = 'TUG_PULL';
            this.stateTimer = 0;
            this.pendingEvents.push({
              type: 'tug_bite',
              isBuddyTug: false,
              x: rope.x,
              y: rope.y,
              z: rope.z,
            });
          }
          break;
        }
        this.tugStalkPhase = false;
        if (this.shouldReplanToward(safeGoal.x, safeGoal.z)) {
          this.repathTimer = 0.24;
          this.pathQueue = findFloorPath(area, this.x, this.z, safeGoal.x, safeGoal.z);
        }
        const status = this.followPath(area, cfg.runSpeedMps * 1.05, dt, true);
        if (status === 'stuck') {
          this.tugCooldown = 2.6;
          this.emitTargetUnreachable('tug_rope', rope.x, rope.z);
        }
        break;
      }

      case 'TUG_PULL': {
        if (this.tugIsBuddyPull) {
          this.faceToward(this.tugBuddyTargetX, this.tugBuddyTargetZ, dt, cfg.turnSpeedRadPerSec * 2.2);
          this.tugSkidDustTimer -= dt;
          if (this.tugSkidDustTimer <= 0) {
            this.tugSkidDustTimer = 0.52;
            this.pendingEvents.push({ type: 'tug_skid_dust', x: this.x, y: area.floorY, z: this.z });
          }
          if (this.stateTimer >= this.tugBuddyDuration) {
            this.tugIsBuddyPull = false;
            this.tugCooldown = 1.6;
            if (this.isRex()) {
              this.notifyTugRexTumbleWin();
            } else {
              this.celebrateHop();
            }
          }
          break;
        }

        const rope = this.activeTugRope;
        if (!rope || !rope.active || rope.mode !== 'tug_player') {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        this.faceToward(rope.playerEndX, rope.playerEndZ, dt, cfg.turnSpeedRadPerSec * 2.6);

        // When player pulls hard past taut threshold, Rex digs in & skids gently across the floor with dust puffs!
        const dx = rope.playerEndX - this.x;
        const dz = rope.playerEndZ - this.z;
        const horizDist = Math.hypot(dx, dz);
        if (rope.tension01 > 0.42 && horizDist > 0.36) {
          const skidSpeed = (0.16 + (rope.tension01 - 0.42) * 0.46) * dt;
          const step = stepFloorSafe(
            area,
            this.x,
            this.z,
            this.x + (dx / horizDist) * skidSpeed,
            this.z + (dz / horizDist) * skidSpeed,
          );
          this.x = step.x;
          this.z = step.z;
          this.tugSkidDustTimer -= dt;
          if (this.tugSkidDustTimer <= 0) {
            this.tugSkidDustTimer = 0.36;
            this.pendingEvents.push({ type: 'tug_skid_dust', x: this.x, y: area.floorY, z: this.z });
          }
        }
        break;
      }

      case 'TUG_TUMBLE': {
        // Scoot backward cleanly onto rump during f5..f14 (0.18s..0.54s) of 48f tug_tumble!
        if (this.stateTimer >= 0.18 && this.stateTimer <= 0.54) {
          const backSpeed = 0.46 * dt;
          const step = stepFloorSafe(
            area,
            this.x,
            this.z,
            this.x - Math.sin(this.yaw) * backSpeed,
            this.z - Math.cos(this.yaw) * backSpeed,
          );
          this.x = step.x;
          this.z = step.z;
        }
        if (!this.tugTumblePlopSent && this.stateTimer >= 0.5) {
          this.tugTumblePlopSent = true;
          this.pendingEvents.push({ type: 'tug_tumble_plop', x: this.x, y: area.floorY, z: this.z });
        }
        // Exact 2.00s match to 48f tug_tumble -> immediately trot proudly to player with trophy rope!
        if (this.stateTimer >= 2.0) {
          this.pathQueue = [];
          this.state = 'TUG_RETURN';
          this.stateTimer = 0;
        }
        break;
      }

      case 'TUG_RETURN': {
        const toDinoX = this.x - safePlayerPos.x;
        const toDinoZ = this.z - safePlayerPos.z;
        const len = Math.max(0.01, Math.hypot(toDinoX, toDinoZ));
        const dropTarget = clampToPlayArea(
          area,
          safePlayerPos.x + (toDinoX / len) * 0.58,
          safePlayerPos.z + (toDinoZ / len) * 0.58,
        );
        const dist = Math.hypot(dropTarget.x - this.x, dropTarget.z - this.z);
        if (dist <= 0.24 || this.stateTimer >= 3.6) {
          this.pathQueue = [];
          this.carryingTugRope = false;
          this.tugCooldown = 1.4;
          const dropX = this.x + Math.sin(this.yaw) * 0.16;
          const dropZ = this.z + Math.cos(this.yaw) * 0.16;
          this.pendingEvents.push({ type: 'tug_drop', x: dropX, y: area.floorY, z: dropZ });
          this.celebrateHop();
          break;
        }
        if (this.shouldReplanToward(dropTarget.x, dropTarget.z)) {
          this.repathTimer = 0.3;
          this.pathQueue = findFloorPath(area, this.x, this.z, dropTarget.x, dropTarget.z);
        }
        const status = this.followPath(area, cfg.walkSpeedMps * 1.15, dt, false);
        if (status === 'stuck') {
          this.carryingTugRope = false;
          this.tugCooldown = 1.8;
          this.pendingEvents.push({ type: 'tug_drop', x: this.x, y: area.floorY, z: this.z });
          this.celebrateHop();
        }
        break;
      }

      case 'GIFT_BRING': {
        // Lv 7+ Welcome-Home Gift Bringer: trots or swoops up to the player & drops a sparkling gift at their feet!
        const deliverDist = 0.62;
        const dxP = safePlayerPos.x - this.x;
        const dzP = safePlayerPos.z - this.z;
        const distP = Math.hypot(dxP, dzP);
        if (distP <= deliverDist + 0.16 || this.stateTimer >= 5.2) {
          this.faceToward(safePlayerPos.x, safePlayerPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
          const dropX = this.x + Math.sin(this.yaw) * 0.24;
          const dropZ = this.z + Math.cos(this.yaw) * 0.24;
          this.y = this.getCurrentSupportY(area);
          this.giftBringFlying = false;
          this.pendingEvents.push({
            type: 'welcome_gift_deliver',
            giftKind: this.welcomeGiftKind,
            x: dropX,
            y: area.floorY,
            z: dropZ,
          });
          this.grantBond(15, 'gift');
          this.celebrateHop(false);
          break;
        }
        const goalPt = clampToPlayArea(
          area,
          safePlayerPos.x - (dxP / Math.max(0.01, distP)) * deliverDist,
          safePlayerPos.z - (dzP / Math.max(0.01, distP)) * deliverDist,
        );
        if (this.giftBringFlying) {
          this.flyToward3D(
            area,
            { x: goalPt.x, y: area.floorY + 0.65, z: goalPt.z },
            cfg.flightSpeedMps * 1.05,
            dt,
            false,
          );
        } else {
          if (this.shouldReplanToward(goalPt.x, goalPt.z)) {
            this.pathQueue = findFloorPath(area, this.x, this.z, goalPt.x, goalPt.z);
            this.repathTimer = 0.4;
          }
          const status = this.followPath(area, cfg.runSpeedMps * 0.92, dt, true);
          if (status === 'stuck') {
            this.stateTimer = 5.2; // Deliver gracefully right here if blocked!
          }
        }
        break;
      }

      case 'XYLOPHONE_APPROACH': {
        if (!this.activeXylophone?.active) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        const xylo = this.activeXylophone;
        const standX = xylo.x + Math.sin(xylo.yaw) * 0.28;
        const standZ = xylo.z + Math.cos(xylo.yaw) * 0.28;
        const goal = clampToPlayArea(area, standX, standZ);
        const dist = Math.hypot(goal.x - this.x, goal.z - this.z);
        if (dist <= 0.22 || this.stateTimer > 5.0) {
          this.xyloApproachFlying = false;
          this.y = area.floorY;
          this.currentSurfaceId = null;
          this.state = 'XYLOPHONE_PLAY';
          this.stateTimer = 0;
          this.xyloNotesLeft = 4 + Math.floor(this.rng() * 3); // 4..6 playful melody notes!
          this.xyloNoteTimer = 0.25;
          this.xyloMelodyStep = Math.floor(this.rng() * 3);
          this.clipNonce += 1;
          break;
        }
        if (this.xyloApproachFlying) {
          const arrived = this.flyToward3D(
            area,
            { x: goal.x, y: area.floorY + 0.14, z: goal.z },
            cfg.flightSpeedMps,
            dt,
            false,
          );
          if (arrived) {
            this.xyloApproachFlying = false;
            this.y = area.floorY;
          }
        } else {
          if (this.shouldReplanToward(goal.x, goal.z)) {
            this.pathQueue = findFloorPath(area, this.x, this.z, goal.x, goal.z);
            this.repathTimer = 0.4;
          }
          const status = this.followPath(area, cfg.walkSpeedMps * 1.15, dt, false);
          if (status === 'stuck') {
            this.xylophoneCooldown = 10;
            this.emitTargetUnreachable('xylophone', xylo.x, xylo.z);
          }
        }
        break;
      }

      case 'XYLOPHONE_PLAY': {
        if (!this.activeXylophone?.active) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        const xylo = this.activeXylophone;
        this.faceToward(xylo.x, xylo.z, dt, cfg.turnSpeedRadPerSec * 1.3);
        this.xyloNoteTimer -= dt;
        if (this.xyloNoteTimer <= 0) {
          if (this.xyloNotesLeft > 0) {
            const patterns = [
              [0, 2, 4, 5, 4, 2],
              [0, 1, 2, 4, 2, 5],
              [5, 4, 2, 1, 0, 2],
            ];
            const pat = patterns[this.xyloMelodyStep % patterns.length];
            const noteIdx = pat[(6 - this.xyloNotesLeft + pat.length) % pat.length];
            this.xyloNotesLeft -= 1;
            this.xyloNoteTimer = 0.38;
            this.xylophoneNoteNonce += 1;
            this.pendingEvents.push({
              type: 'xylophone_note',
              barIndex: noteIdx,
              x: xylo.x,
              y: xylo.y + 0.05,
              z: xylo.z,
            });
          } else {
            this.xylophoneCooldown = 12.0;
            this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.2);
            this.grantBond(16, 'xylophone');
            this.celebrateHop(false);
          }
        }
        break;
      }
    }

    this.sanitizePose(area);
    this.lastTrackedState = this.state;
    // Keep reference to safePlayerPos so unused-var lint never trips
    void safePlayerPos;
  }

  /**
   * Self-healing pose invariant: guarantees the dino can NEVER get stuck at NaN/Infinity
   * or vanish outside the room even if WebXR delivers a corrupted frame or empty mesh Box3.
   */
  private sanitizePose(area: RoomPlayArea | null): void {
    const safeX = area ? area.centerX : this.nestX;
    const safeZ = area ? area.centerZ : this.nestZ;
    const safeFloorY = area ? area.floorY : 0;
    const maxTether = area ? Math.max(6.5, Math.hypot(area.halfWidth, area.halfDepth) + 2.5) : 6.5;

    const badPos =
      !Number.isFinite(this.x) ||
      !Number.isFinite(this.y) ||
      !Number.isFinite(this.z) ||
      Math.hypot(this.x - safeX, this.z - safeZ) > maxTether ||
      this.y < safeFloorY - 0.6 ||
      this.y > safeFloorY + 3.4;

    if (badPos) {
      this.x = Number.isFinite(this.nestX) ? this.nestX : safeX;
      this.z = Number.isFinite(this.nestZ) ? this.nestZ : safeZ;
      this.y = this.isFlyingSpecies() ? safeFloorY + 0.95 : safeFloorY;
      this.perchedOnHand = false;
      this.perchedHandSide = null;
      this.currentRoostId = null;
      this.activeWallCling = null;
      if (this.isHatchedAndReady()) {
        this.state = this.isFlyingSpecies() ? 'FLY_PATROL' : 'IDLE';
        this.stateTimer = 0;
      }
    }
    if (!Number.isFinite(this.yaw)) this.yaw = 0;
    if (!Number.isFinite(this.pitch)) this.pitch = 0;
    if (!Number.isFinite(this.roll)) this.roll = 0;
  }

  private clampToCurrentSurface(area: RoomPlayArea, x: number, z: number): Vec2 {
    const surf = getHopSurfaceById(area, this.currentSurfaceId);
    if (surf) return clampToHopSurface(surf, x, z);
    return clampToPlayArea(area, x, z);
  }

  /**
   * Only triggers a periodic chase replan when `pathQueue` is empty OR the moving target drifted
   * `> 0.16 m` from our current final waypoint (prevents 4 Hz A* path resets from twitching around corners!).
   */
  private shouldReplanToward(goalX: number, goalZ: number): boolean {
    if (this.pathQueue.length === 0) return true;
    if (this.repathTimer > 0) return false;
    const curLast = this.pathQueue[this.pathQueue.length - 1];
    return Math.hypot(goalX - curLast.x, goalZ - curLast.z) > 0.16;
  }

  /**
   * Pure-pursuit lookahead carrot along `this.pathQueue` (zero GC):
   * prevents corner-waypoint orbiting while NEVER cutting across an obstacle corner (`hasClearFloorLine` guard)!
   */
  private computeLookaheadTarget(area: RoomPlayArea, lookaheadM = 0.26): Vec2 {
    const q = this.pathQueue;
    if (q.length === 1) {
      this.lookaheadScratch.x = q[0].x;
      this.lookaheadScratch.z = q[0].z;
      return this.lookaheadScratch;
    }

    // Prune intermediate waypoint ONLY when close OR clearly passed with unobstructed line to next waypoint!
    while (q.length > 1) {
      const a = q[0];
      const b = q[1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLen2 = abx * abx + abz * abz;
      if (abLen2 < 1e-4) {
        q.shift();
        continue;
      }
      const dToA = Math.hypot(a.x - this.x, a.z - this.z);
      const proj = ((this.x - a.x) * abx + (this.z - a.z) * abz) / abLen2;
      if (dToA <= 0.16 || (proj >= 0.2 && dToA <= 0.3 && hasClearFloorLine(area, this.x, this.z, b.x, b.z))) {
        q.shift();
        continue;
      }
      break;
    }

    if (q.length === 1) {
      this.lookaheadScratch.x = q[0].x;
      this.lookaheadScratch.z = q[0].z;
      return this.lookaheadScratch;
    }

    // Walk `lookaheadM` forward along segments starting from current position -> q[0] -> q[1] ...
    // If advancing past q[0] onto a turn would cut across an obstacle corner, aim directly at q[0]!
    let rem = lookaheadM;
    let px = this.x;
    let pz = this.z;
    for (let i = 0; i < q.length; i++) {
      const wp = q[i];
      const sx = wp.x - px;
      const sz = wp.z - pz;
      const segLen = Math.hypot(sx, sz);
      if (segLen >= rem && segLen > 1e-4) {
        const t = rem / segLen;
        const candX = px + sx * t;
        const candZ = pz + sz * t;
        if (i === 0 || hasClearFloorLine(area, this.x, this.z, candX, candZ)) {
          this.lookaheadScratch.x = candX;
          this.lookaheadScratch.z = candZ;
        } else {
          this.lookaheadScratch.x = q[0].x;
          this.lookaheadScratch.z = q[0].z;
        }
        return this.lookaheadScratch;
      }
      rem -= segLen;
      px = wp.x;
      pz = wp.z;
    }

    const last = q[q.length - 1];
    if (hasClearFloorLine(area, this.x, this.z, last.x, last.z)) {
      this.lookaheadScratch.x = last.x;
      this.lookaheadScratch.z = last.z;
    } else {
      this.lookaheadScratch.x = q[0].x;
      this.lookaheadScratch.z = q[0].z;
    }
    return this.lookaheadScratch;
  }

  private followPath(
    area: RoomPlayArea,
    speed: number,
    dt: number,
    fast: boolean,
  ): 'moving' | 'arrived' | 'stuck' {
    // 1. Short-horizon no-progress stuck detector (5 cm displacement resets timer)
    if (Math.hypot(this.x - this.stuckAnchorX, this.z - this.stuckAnchorZ) >= 0.05) {
      this.stuckAnchorX = this.x;
      this.stuckAnchorZ = this.z;
      this.stuckTimer = 0;
      this.stuckReplanCount = 0;
    } else if (this.pathQueue.length > 0 && dt > 0) {
      this.stuckTimer += dt;
    }

    // 2. Rolling net-displacement window (0.85s): catches ±5cm corner oscillation/jitter that would
    //    otherwise keep resetting `stuckTimer` without making real forward progress!
    let netProgressStalled = false;
    if (this.pathQueue.length > 0 && dt > 0) {
      this.netWindowTimer += dt;
      if (this.netWindowTimer >= 0.85) {
        const netMoved = Math.hypot(this.x - this.netWindowAnchorX, this.z - this.netWindowAnchorZ);
        this.netWindowTimer = 0;
        this.netWindowAnchorX = this.x;
        this.netWindowAnchorZ = this.z;
        if (netMoved < 0.11) {
          netProgressStalled = true;
        }
      }
    }

    while (this.pathQueue.length > 0) {
      const next = this.pathQueue[0];
      const dist = Math.hypot(next.x - this.x, next.z - this.z);
      const tol = this.pathQueue.length > 1 ? 0.17 : 0.13;
      if (dist <= tol) {
        this.pathQueue.shift();
        this.stuckTimer = 0;
        this.blockedPathStreak = 0;
        continue;
      }

      // Stuck / no-progress recovery: if wedged against a rotated corner or oscillating in place,
      // gently ease toward walkable floor (zero warping!), force an immediate A* replan, or return 'stuck' cleanly!
      if (this.currentSurfaceId === null && (this.stuckTimer >= 0.5 || netProgressStalled)) {
        this.stuckTimer = 0;
        netProgressStalled = false;
        this.stuckReplanCount += 1;
        this.recentStuckSpot = { x: this.x, z: this.z, radius: 0.65 };
        this.recentStuckTimer = 5.0;
        if (!isPointWalkable(area, this.x, this.z)) {
          const freed = clampToPlayArea(area, this.x, this.z);
          const fdx = freed.x - this.x;
          const fdz = freed.z - this.z;
          const fd = Math.hypot(fdx, fdz);
          if (fd > 1e-4) {
            const stepOut = Math.min(fd, Math.min(0.035, Math.max(0.03, 0.95 * dt)));
            this.x += (fdx / fd) * stepOut;
            this.z += (fdz / fd) * stepOut;
          }
        }
        if (this.stuckReplanCount >= 3) {
          this.pathQueue = [];
          return 'stuck';
        }
        const finalGoal = this.pathQueue[this.pathQueue.length - 1];
        const res = findFloorPathDetailed(area, this.x, this.z, finalGoal.x, finalGoal.z);
        this.lastPathReachable = res.reachable;
        this.pathQueue = res.path;
        this.repathTimer = 0.35;
        this.blockedPathStreak = 0;
        if (this.pathQueue.length === 0) return 'stuck';
        const lastWp = this.pathQueue[this.pathQueue.length - 1];
        if (!res.reachable && Math.hypot(lastWp.x - this.x, lastWp.z - this.z) <= 0.22) {
          this.pathQueue = [];
          return 'stuck';
        }
        const freshNext = this.pathQueue[0];
        if (Math.hypot(freshNext.x - this.x, freshNext.z - this.z) <= 0.13) {
          this.pathQueue.shift();
          continue;
        }
        const carrot = this.computeLookaheadTarget(area, 0.26);
        this.moveToward(area, carrot.x, carrot.z, speed, dt, fast);
        return 'moving';
      }

      // If Quest 3 / ARCore updated the room mesh mid-walk and an obstacle blocks the active segment,
      // apply 2-tick hysteresis so 1-frame scan-edge jitter never causes left/right path flip-flopping!
      if (this.currentSurfaceId === null && dist > 0.14) {
        if (!hasClearFloorLine(area, this.x, this.z, next.x, next.z)) {
          this.blockedPathStreak += 1;
          if (this.repathTimer <= 0 && this.blockedPathStreak >= 2) {
            this.repathTimer = 0.4;
            this.blockedPathStreak = 0;
            const finalGoal = this.pathQueue[this.pathQueue.length - 1];
            const res = findFloorPathDetailed(area, this.x, this.z, finalGoal.x, finalGoal.z);
            this.lastPathReachable = res.reachable;
            this.pathQueue = res.path;
            if (this.pathQueue.length === 0) return 'arrived';
            const freshNext = this.pathQueue[0];
            if (Math.hypot(freshNext.x - this.x, freshNext.z - this.z) <= 0.13) {
              this.pathQueue.shift();
              continue;
            }
            const carrot = this.computeLookaheadTarget(area, 0.26);
            this.moveToward(area, carrot.x, carrot.z, speed, dt, fast);
            return 'moving';
          }
        } else {
          this.blockedPathStreak = 0;
        }
      }

      const carrot = this.currentSurfaceId === null ? this.computeLookaheadTarget(area, 0.26) : next;
      this.moveToward(area, carrot.x, carrot.z, speed, dt, fast);
      return 'moving';
    }
    return 'arrived';
  }

  private moveToward(
    area: RoomPlayArea,
    tx: number,
    tz: number,
    maxSpeed: number,
    dt: number,
    fast: boolean,
  ): void {
    const cfg = getSpeciesConfig(this.profile.speciesId);
    const dx = tx - this.x;
    const dz = tz - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return;

    let steerX = dx / dist;
    let steerZ = dz / dist;

    // Gentle wall-glancing steering: nudge away smoothly when close (< 11 cm) AND heading into the obstacle,
    // breaking corner deadlocks without fighting parallel hallway walking!
    if (this.currentSurfaceId === null) {
      const clr = getObstacleClearanceAndNormal(area, this.x, this.z, this.clrScratch);
      if (clr.clearance < 0.11 && (clr.nx !== 0 || clr.nz !== 0)) {
        const intoWall = steerX * clr.nx + steerZ * clr.nz;
        if (intoWall < -0.15) {
          const pushWeight = Math.min(0.45, ((0.11 - Math.max(-0.04, clr.clearance)) / 0.11) * 0.38);
          steerX += clr.nx * pushWeight;
          steerZ += clr.nz * pushWeight;
          const sLen = Math.hypot(steerX, steerZ);
          if (sLen > 1e-4) {
            steerX /= sLen;
            steerZ /= sLen;
          }
        }
      }
    }

    const desiredYaw = Math.atan2(steerX, steerZ);
    const diff = normalizeAngle(desiredYaw - this.yaw);
    const turnBoost = Math.abs(diff) > 0.85 ? 1.7 : 1.25;
    const maxTurn = cfg.turnSpeedRadPerSec * (fast ? Math.max(1.45, turnBoost) : turnBoost) * dt;
    this.yaw = normalizeAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));

    // Blend movement direction toward `steer` (not purely lagged `this.yaw`) so tight corners never
    // wedge the dino nose-first while `stepFloorSafe` slides sideways!
    const alignFactor = Math.max(0.32, Math.cos(Math.min(Math.abs(diff), Math.PI * 0.5)));
    const step = Math.min(dist, maxSpeed * alignFactor * dt);
    const yawDirX = Math.sin(this.yaw);
    const yawDirZ = Math.cos(this.yaw);
    const moveDirX = yawDirX * 0.45 + steerX * 0.55;
    const moveDirZ = yawDirZ * 0.45 + steerZ * 0.55;
    const mdLen = Math.hypot(moveDirX, moveDirZ);
    const dirX = mdLen > 1e-4 ? moveDirX / mdLen : steerX;
    const dirZ = mdLen > 1e-4 ? moveDirZ / mdLen : steerZ;

    const candX = this.x + dirX * step;
    const candZ = this.z + dirZ * step;
    const nextPos =
      this.currentSurfaceId === null
        ? stepFloorSafe(area, this.x, this.z, candX, candZ)
        : this.clampToCurrentSurface(area, candX, candZ);
    const actualDx = nextPos.x - this.x;
    const actualDz = nextPos.z - this.z;
    const moved = Math.hypot(actualDx, actualDz);
    this.x = nextPos.x;
    this.z = nextPos.z;

    // Velocity-driven yaw alignment: when sliding along a rotated wall/corner, softly turn visual yaw
    // toward actual travel direction so the dino smoothly curves around furniture instead of staring into it!
    if (moved > 0.004 && this.currentSurfaceId === null) {
      const actualYaw = Math.atan2(actualDx, actualDz);
      const slideDiff = normalizeAngle(actualYaw - this.yaw);
      this.yaw = normalizeAngle(this.yaw + Math.max(-maxTurn * 0.75, Math.min(maxTurn * 0.75, slideDiff)));
    }

    this.stepAccum += moved;
    const stride = fast ? 0.22 : 0.18;
    if (this.stepAccum >= stride) {
      this.stepAccum -= stride;
      this.pendingEvents.push({ type: 'footstep' });
    }
  }

  private flyToward3D(
    area: RoomPlayArea,
    target: WorldPoint3,
    speed: number,
    dt: number,
    allowGlide: boolean,
    allowWallEdge = false,
  ): boolean {
    const cfg = getSpeciesConfig(this.profile.speciesId);
    let dx = target.x - this.x;
    let dy = target.y - this.y;
    let dz = target.z - this.z;
    const dist3 = Math.hypot(dx, dy, dz);
    if (dist3 <= 0.14) return true;

    // 3D wall & tall-obstacle awareness: gracefully bank away from scanned walls and tall shelves!
    if (!allowWallEdge) {
      const push = getAirspaceSteerPush(area, this.x, this.y, this.z, 0.44, this.airPushScratch);
      if (push.x !== 0 || push.z !== 0) {
        const horizScale = Math.max(0.45, Math.min(1.4, dist3));
        dx += push.x * horizScale * 0.75;
        dz += push.z * horizScale * 0.75;
      }
    }

    const steerDist3 = Math.hypot(dx, dy, dz);
    const horizDist = Math.hypot(dx, dz);

    let yawDelta = 0;
    if (horizDist > 0.04) {
      const desiredYaw = Math.atan2(dx, dz);
      const diff = normalizeAngle(desiredYaw - this.yaw);
      const maxTurn = cfg.turnSpeedRadPerSec * 1.15 * dt;
      yawDelta = Math.max(-maxTurn, Math.min(maxTurn, diff));
      this.yaw = normalizeAngle(this.yaw + yawDelta);
    }

    const yawRate = dt > 1e-4 ? yawDelta / dt : 0;
    const targetRoll = Math.max(-0.52, Math.min(0.52, -yawRate * 0.24));
    const targetPitch = Math.max(-0.34, Math.min(0.34, -Math.atan2(dy, Math.max(0.15, horizDist)) * 0.55));
    const attBlend = 1 - Math.exp(-dt * 8);
    this.roll += (targetRoll - this.roll) * attBlend;
    this.pitch += (targetPitch - this.pitch) * attBlend;

    const step = Math.min(dist3, speed * dt);
    const invD = 1 / Math.max(1e-4, steerDist3);
    let nextX = this.x + dx * invD * step;
    let nextY = this.y + dy * invD * step;
    let nextZ = this.z + dz * invD * step;

    const wallPad = Math.max(area.margin, 0.28);
    const spanX = allowWallEdge ? area.halfWidth + 0.35 : Math.max(0.25, area.halfWidth - wallPad);
    const spanZ = allowWallEdge ? area.halfDepth + 0.35 : Math.max(0.25, area.halfDepth - wallPad);
    nextX = Math.max(area.centerX - spanX, Math.min(area.centerX + spanX, nextX));
    nextZ = Math.max(area.centerZ - spanZ, Math.min(area.centerZ + spanZ, nextZ));
    nextY = Math.max(area.floorY + 0.14, Math.min(area.floorY + 2.35, nextY));

    // Hard wall-plane containment + obstacle deflection when not intentionally landing on a wall/roost
    if (!allowWallEdge) {
      const walls = area.wallPlanes;
      if (walls && walls.length > 0) {
        const flightWallPad = 0.26;
        for (let i = 0; i < walls.length; i++) {
          const w = walls[i];
          if (nextY < w.minY - 0.1 || nextY > w.maxY + 0.15) continue;
          const wx = nextX - w.cx;
          const wz = nextZ - w.cz;
          const tang = Math.abs(-wx * w.nz + wz * w.nx);
          if (tang > w.halfSpan + flightWallPad * 0.5) continue;
          const norm = wx * w.nx + wz * w.nz;
          if (norm < flightWallPad && norm > -(0.28 + flightWallPad)) {
            const push = flightWallPad - norm;
            nextX += w.nx * push;
            nextZ += w.nz * push;
          }
        }
      }
      if (
        !isAirspaceClear(area, nextX, nextY, nextZ, 0.22) &&
        isAirspaceClear(area, this.x, this.y, this.z, 0.22)
      ) {
        // Gently climb over medium obstacles or slide along the tangent push instead of clipping!
        const push = getAirspaceSteerPush(area, nextX, nextY, nextZ, 0.44, this.airPushScratch);
        const pLen = Math.hypot(push.x, push.z);
        if (pLen > 1e-4) {
          const nx = push.x / pLen;
          const nz = push.z / pLen;
          const tx = -nz;
          const tz = nx;
          const moveX = nextX - this.x;
          const moveZ = nextZ - this.z;
          const proj = moveX * tx + moveZ * tz;
          const slideX = this.x + tx * proj + nx * 0.015;
          const slideZ = this.z + tz * proj + nz * 0.015;
          if (isAirspaceClear(area, slideX, nextY, slideZ, 0.2)) {
            nextX = slideX;
            nextZ = slideZ;
          } else if (nextY < area.floorY + 2.05) {
            nextX = this.x + nx * step * 0.35;
            nextZ = this.z + nz * step * 0.35;
            nextY = Math.min(area.floorY + 2.25, this.y + step * 0.65);
          } else {
            nextX = this.x;
            nextZ = this.z;
          }
        }
      }
    }

    this.x = nextX;
    this.z = nextZ;
    this.y = nextY;

    // Alternate natural soaring glides with rhythmic wingbeats during cruise flight
    if (allowGlide) {
      this.flyGlideTimer -= dt;
      if (this.flyGlideTimer <= 0) {
        this.flyGlideMode = !this.flyGlideMode && dy <= 0.12;
        this.flyGlideTimer = this.flyGlideMode ? 1.1 + this.rng() * 1.1 : 1.5 + this.rng() * 1.4;
      }
      if (dy > 0.2) {
        this.flyGlideMode = false;
      }
    } else {
      this.flyGlideMode = false;
    }

    if (!this.flyGlideMode) {
      this.flapSoundTimer -= dt;
      if (this.flapSoundTimer <= 0) {
        this.flapSoundTimer = 0.56;
        this.pendingEvents.push({ type: 'wing_flap', intensity: dy > 0.15 ? 0.85 : 0.62 });
      }
    }

    return Math.hypot(target.x - this.x, target.y - this.y, target.z - this.z) <= 0.15;
  }

  private faceToward(targetX: number, targetZ: number, dt: number, turnSpeed: number): void {
    const desired = Math.atan2(targetX - this.x, targetZ - this.z);
    const diff = normalizeAngle(desired - this.yaw);
    const maxTurn = turnSpeed * dt;
    this.yaw = normalizeAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
  }

  private beginPhasedEating(
    treatType: TreatType,
    treatId: number | undefined,
    wasHeld: boolean,
    isFavHerb: boolean,
  ): void {
    this.eatingTreatType = treatType;
    this.eatingTreatId = treatId ?? null;
    this.eatingTreatWasHeld = wasHeld;
    this.eatingBitesDone = 0;
    this.eatingGulpSent = false;
    this.slowChewActive = false;
    this.state = 'EATING';
    this.stateTimer = 0;
    this.clipNonce += 1;
    this.moods.hunger = Math.max(0.05, this.moods.hunger - (isFavHerb ? 0.45 : 0.35));
    this.grantBond(isFavHerb ? 16 : 14, 'feed');
    if (treatType === 'pepper') {
      this.slowChewActive = false;
    }
    this.pendingEvents.push({
      type: 'treat_consumed',
      treat: treatType,
      treatId,
      wasHeld,
    });
  }

  public getActiveClip(): DinoClipName {
    switch (this.state) {
      case 'EGG_HATCHING':
        return 'hatch_pop';
      case 'HAPPY_HOP':
        return 'happy_hop';
      case 'HOP_UP':
        return 'jump_up';
      case 'HOP_DOWN':
        return 'jump_down';
      case 'TAKEOFF':
        return 'takeoff';
      case 'LANDING':
        return 'land';
      case 'FLY_PATROL':
        return this.flyGlideMode ? 'fly_glide' : 'fly_flap';
      case 'THERMAL_SOAR':
        return 'fly_glide';
      case 'HOOP_RUN':
        return this.hoopPhase === 'thread' ? 'fly_glide' : 'fly_flap';
      case 'FLY_TO_TARGET':
      case 'APPROACH_HAND_PERCH':
      case 'AIR_FISH_INTERCEPT':
      case 'CLAP_RECALL':
      case 'TREASURE_SWOOP':
      case 'TREASURE_RETURN':
      case 'FLY_TO_ROOST':
      case 'FLY_TO_WALL':
      case 'SNOW_BOMBER_SWOOP':
      case 'SNOW_BOMBER_FLY':
        return 'fly_flap';
      case 'HAND_PERCHED':
      case 'HIGH_ROOSTED':
      case 'WALL_CLINGING':
        return 'hand_perch';
      case 'TRICK':
        if (this.trickClipOverride) return this.trickClipOverride;
        return this.activeTrick === 'trick_serenade' ? 'happy_dance' : this.activeTrick;
      case 'SURPRISE_EMOTE':
        return this.activeSurprise ?? 'wave_hello';
      case 'GIFT_BRING':
        return this.giftBringFlying ? 'fly_flap' : 'run';
      case 'XYLOPHONE_APPROACH':
        return this.xyloApproachFlying ? 'fly_flap' : 'walk';
      case 'XYLOPHONE_PLAY':
        // Stay on breathing looping idle while DinoActor layers a smooth damped head-peck per xylophoneNoteNonce (zero 0-frame clip snap!)
        return 'idle';
      case 'PETTED':
        return 'pet_purr';
      case 'GROOMING_PREEN':
        return this.isTriceratops() ? 'frill_groom' : this.isBrachiosaurus() ? 'neck_hug' : 'pet_purr';
      case 'TABLE_PEEK_APPROACH':
      case 'RING_TOSS_CHASE':
        return this.isRunning ? 'run' : 'walk';
      case 'TABLE_PEEK':
        return 'table_peek';
      case 'RING_TOSS_CATCH':
        return this.ringShakeSent ? 'silly_wiggle' : 'ring_catch';
      case 'NECK_HUG':
        return 'neck_hug';
      case 'STOMP_DANCE':
        return 'stomp_dance';
      case 'TUG_APPROACH':
        return this.tugStalkPhase ? 'stalk_crouch' : 'run';
      case 'TUG_PULL':
        if (this.isRex()) return 'tug_pull';
        return this.isTriceratops() ? 'spar_paw' : 'stalk_crouch';
      case 'TUG_TUMBLE':
        return this.isRex() ? 'tug_tumble' : 'happy_hop';
      case 'TUG_RETURN':
        return 'walk';
      case 'SPAR_PREP':
        return 'spar_paw';
      case 'SPAR_CHARGE':
      case 'MELON_CHASE':
        return 'run';
      case 'SPAR_BOOP':
      case 'MELON_NUDGE':
        return 'spar_boop';
      case 'BUBBLE_CHASE':
        return this.bubbleChaseFlying ? 'fly_flap' : 'run';
      case 'BUBBLE_POP':
        return this.isTriceratops() ? 'spar_boop' : this.isBrachiosaurus() ? 'neck_stretch' : 'pounce';
      case 'SNOW_CHASE':
        return 'run';
      case 'SNOW_REACT':
        if (this.snowReactKind === 'brain_freeze') {
          if (this.snowReactPhase === 0) return 'eat_chomp';
          if (this.snowReactPhase === 1) return 'idle';
          return 'sneeze_puff';
        }
        if (this.snowReactKind === 'nose_boop') {
          return this.snowReactPhase === 0 ? 'curious_tilt' : 'sneeze_puff';
        }
        if (this.snowReactKind === 'horn_kebab') {
          if (this.snowReactPhase === 0) return 'curious_tilt';
          if (this.snowReactPhase === 1) return 'spar_paw';
          return 'spar_boop';
        }
        if (this.snowReactKind === 'neck_snow_ring') {
          return this.snowReactPhase === 0 ? 'curious_tilt' : 'silly_wiggle';
        }
        return 'idle';
      case 'SNOWMAN_SMASH':
        if (this.snowmanSmashFlying) return 'fly_flap';
        if (this.snowmanSmashPhase === 'prep') {
          return this.isTriceratops() ? 'spar_paw' : 'stalk_crouch';
        }
        if (this.snowmanSmashPhase === 'charge') return 'run';
        return this.isTriceratops() ? 'spar_boop' : this.isBrachiosaurus() ? 'stomp_dance' : 'pounce';
      case 'BUDDY_GREET':
        return this.buddyClip;
      case 'BUDDY_PLAY':
        return 'run';
      case 'BUDDY_SPAR':
        if (this.buddySparPhase === 0) {
          return this.isTriceratops() ? 'spar_paw' : 'stalk_crouch';
        }
        if (this.buddySparPhase === 1) {
          return this.isTriceratops() ? 'spar_boop' : 'trick_rawr';
        }
        return 'happy_hop';
      case 'BUDDY_FLYBY':
        return this.buddyFlybyPassedOver ? 'fly_glide' : 'fly_flap';
      case 'BUDDY_CHEER':
        return this.buddyCheerClip;
      case 'BUDDY_PARADE':
        if (this.buddyParadeFlying) return 'parade_march';
        return this.isRunning ? 'run' : 'parade_march';
      case 'BUDDY_GATHER_POSE':
        if (this.gatherFlying) {
          if (this.gatherArrived && this.gatherWaveActive && this.gatherWaveEmote === 'photo_pose') {
            return 'photo_pose';
          }
          return 'fly_flap';
        }
        if (!this.gatherArrived) return this.isRunning ? 'run' : 'walk';
        if (this.gatherWaveActive && this.gatherWaveEmote) return this.gatherWaveEmote;
        return 'idle';
      case 'BUDDY_PASS':
        return 'pass_toss';
      case 'BUDDY_CUDDLE_JOIN':
        return this.buddyCuddleArrived ? 'cuddle_nuzzle' : 'walk';
      case 'BUDDY_BAND_JAM':
        if (this.buddyBandFlying) {
          if (!this.buddyBandArrived) return 'fly_flap';
          return this.buddyBandRiffClip ?? 'band_jam';
        }
        if (!this.buddyBandArrived) return this.isRunning ? 'run' : 'walk';
        return this.buddyBandRiffClip ?? 'band_jam';
      case 'BUDDY_SKY_BOOP':
        if (this.buddySkyBoopFlying) {
          return this.buddySkyBoopConnected ? 'sky_boop_hover' : 'fly_flap';
        }
        return this.isBrachiosaurus() ? 'neck_stretch' : 'curious_tilt';
      case 'BUDDY_FAREWELL':
        return 'wave_hello';
      case 'TICKLED':
        return 'tickle_squirm';
      case 'EATING':
        return this.isBrachiosaurus() && this.eatingTreatType === 'leaf_branch'
          ? 'neck_stretch'
          : 'eat_chomp';
      case 'SNEEZING':
        return 'sneeze_puff';
      case 'FIREFLY_STALK':
        return 'stalk_crouch';
      case 'FIREFLY_POUNCE':
        return 'pounce';
      case 'SLEEPING':
        return 'sleep_loop';
      case 'FETCH_CHASE':
        return 'run';
      case 'SEEK_TREAT':
        if (this.seekingAirTreat) return 'fly_flap';
        return this.waitingForHeldTreat ? 'idle' : 'run';
      case 'FETCH_RETURN':
        return 'walk';
      case 'HIDE_APPROACH':
        return this.hideApproachPhase === 'duck_under' ? 'stalk_crouch' : this.isRunning ? 'run' : 'walk';
      case 'UNDER_HIDE':
        return 'stalk_crouch';
      case 'UNDER_PEEK':
        return this.hidePeekClip;
      case 'HIDE_POUNCE_OUT':
        return this.hidePounceClearedEdge ? 'pounce' : 'stalk_crouch';
      case 'HOP_APPROACH':
      case 'WANDER':
      case 'APPROACH_PLAYER':
        return this.isRunning ? 'run' : 'walk';
      case 'EGG_IDLE':
      case 'IDLE':
      default:
        return 'idle';
    }
  }

  public getSnapshot(area?: RoomPlayArea): BrainSnapshot {
    const cfg = getSpeciesConfig(this.profile.speciesId);
    let lookAtWorldPoint: WorldPoint3 | null = null;
    if (
      (this.state === 'SEEK_TREAT' || this.state === 'EATING' || this.state === 'AIR_FISH_INTERCEPT') &&
      this.activeTreat
    ) {
      lookAtWorldPoint = { x: this.activeTreat.x, y: this.activeTreat.y, z: this.activeTreat.z };
    } else if (this.state === 'FETCH_CHASE' && this.activeBall?.active) {
      lookAtWorldPoint = { x: this.activeBall.x, y: this.activeBall.y, z: this.activeBall.z };
    } else if (
      (this.state === 'FIREFLY_STALK' || this.state === 'FIREFLY_POUNCE') &&
      this.activeFirefly?.active
    ) {
      lookAtWorldPoint = { x: this.activeFirefly.x, y: this.activeFirefly.y, z: this.activeFirefly.z };
    } else if (this.state === 'TREASURE_SWOOP' && this.activeTreasure?.active) {
      lookAtWorldPoint = { x: this.activeTreasure.x, y: this.activeTreasure.y, z: this.activeTreasure.z };
    } else if (this.state === 'HOOP_RUN') {
      const hoop = this.activeHoops.find((h) => h.id === this.targetHoopId);
      if (hoop) {
        lookAtWorldPoint = { x: hoop.x, y: hoop.y, z: hoop.z };
      }
    } else if (this.state === 'APPROACH_HAND_PERCH') {
      const targetHand = this.getTargetHandOffer();
      if (targetHand?.offered) {
        lookAtWorldPoint = { x: targetHand.x, y: targetHand.y, z: targetHand.z };
      }
    } else if (this.state === 'SPAR_PREP' || this.state === 'SPAR_CHARGE' || this.state === 'SPAR_BOOP') {
      lookAtWorldPoint = { x: this.sparTarget.x, y: this.sparTarget.y, z: this.sparTarget.z };
    } else if ((this.state === 'MELON_CHASE' || this.state === 'MELON_NUDGE') && this.activeMelon?.active) {
      lookAtWorldPoint = { x: this.activeMelon.x, y: this.activeMelon.y, z: this.activeMelon.z };
    } else if (this.state === 'BUBBLE_CHASE' && this.activeBubble) {
      lookAtWorldPoint = { x: this.activeBubble.x, y: this.activeBubble.y, z: this.activeBubble.z };
    } else if (this.state === 'BUBBLE_POP') {
      lookAtWorldPoint = { x: this.bubblePopPos.x, y: this.bubblePopPos.y, z: this.bubblePopPos.z };
    } else if ((this.state === 'SNOW_CHASE' || this.state === 'SNOW_BOMBER_SWOOP') && this.activeSnowball) {
      lookAtWorldPoint = { x: this.activeSnowball.x, y: this.activeSnowball.y, z: this.activeSnowball.z };
    } else if (this.state === 'SNOWMAN_SMASH') {
      lookAtWorldPoint = {
        x: this.snowmanSmashTarget.x,
        y: this.snowmanSmashTarget.y + 0.2,
        z: this.snowmanSmashTarget.z,
      };
    } else if (
      this.state === 'BUDDY_GREET' ||
      this.state === 'BUDDY_SPAR' ||
      this.state === 'BUDDY_CHEER' ||
      this.state === 'BUDDY_PASS' ||
      this.state === 'BUDDY_CUDDLE_JOIN' ||
      this.state === 'BUDDY_SKY_BOOP'
    ) {
      lookAtWorldPoint = this.buddyLookTarget ?? {
        x: this.buddyTargetX,
        y: this.y + 0.25,
        z: this.buddyTargetZ,
      };
    } else if (this.state === 'BUDDY_PLAY' && this.buddyLookTarget) {
      lookAtWorldPoint = this.buddyLookTarget;
    } else if (
      this.state === 'TRICK' &&
      this.trickClipOverride === 'startle_giggle' &&
      this.buddyLookTarget
    ) {
      lookAtWorldPoint = this.buddyLookTarget;
    } else if (this.state === 'TRICK' && this.highFiveBuddyPartnerId !== null) {
      lookAtWorldPoint = {
        x: this.highFiveBuddyTargetX,
        y: this.y + getSpeciesConfig(this.highFiveBuddyPartnerId).baseHeightMeters * 0.72,
        z: this.highFiveBuddyTargetZ,
      };
    } else if (
      (this.state === 'XYLOPHONE_APPROACH' || this.state === 'XYLOPHONE_PLAY') &&
      this.activeXylophone?.active
    ) {
      lookAtWorldPoint = {
        x: this.activeXylophone.x,
        y: this.activeXylophone.y + 0.05,
        z: this.activeXylophone.z,
      };
    } else if (this.state === 'RING_TOSS_CHASE' && this.activeFlowerRing?.active) {
      lookAtWorldPoint = {
        x: this.activeFlowerRing.x,
        y: this.activeFlowerRing.y,
        z: this.activeFlowerRing.z,
      };
    } else if (this.state === 'TUG_APPROACH' && this.activeTugRope?.active) {
      lookAtWorldPoint = {
        x: this.activeTugRope.x,
        y: this.activeTugRope.y,
        z: this.activeTugRope.z,
      };
    } else if (this.state === 'TUG_PULL') {
      if (this.tugIsBuddyPull) {
        lookAtWorldPoint = {
          x: this.tugBuddyTargetX,
          y: this.y + 0.24,
          z: this.tugBuddyTargetZ,
        };
      } else if (this.activeTugRope?.active) {
        lookAtWorldPoint = {
          x: this.activeTugRope.playerEndX,
          y: this.activeTugRope.playerEndY,
          z: this.activeTugRope.playerEndZ,
        };
      }
    } else if (
      this.heldToyLookTarget &&
      (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'APPROACH_PLAYER')
    ) {
      lookAtWorldPoint = this.heldToyLookTarget;
    }

    const supportY = area ? this.getCurrentSupportY(area) : 0;
    const isWallClinging = this.state === 'WALL_CLINGING' && this.activeWallCling !== null;
    const activeRoost = area ? getHighRoostById(area, this.currentRoostId) : null;
    const airborneHeight = this.isMidJump()
      ? Math.max(0, this.y - Math.min(this.hopStart.y, this.hopEnd.y))
      : this.perchedOnHand || isWallClinging
        ? 0
        : Math.max(0, this.y - supportY);

    const activeHideout = area ? getHideoutById(area, this.activeHideoutId) : null;
    const isUnderTable = this.isUnderTableState();
    const liveOverheadCeilingY = area ? this.getDinoOverheadCeilingY(area) : null;
    const overheadCeilingY =
      liveOverheadCeilingY ?? (this.hideCrouchBlend > 0.01 ? this.lastOverheadCeilingY : null);
    const dominantMood = getDominantMood(this.moods);
    const moodIntensity = getMoodScore(this.moods, dominantMood);
    const tummyFullness01 = Math.max(0, Math.min(1, 1 - this.profile.bondV3.charges.feed / 3));
    const boutProgress01 =
      this.state === 'PETTED' || this.state === 'TICKLED' || this.state === 'GROOMING_PREEN'
        ? Math.min(1, this.petBoutSec / 0.75)
        : this.state === 'SLEEPING' && this.restPresenceSec > 0
          ? Math.min(1, this.restPresenceSec / 5.0)
          : this.bubbleBurstPopCount > 0
            ? Math.min(1, this.bubbleBurstPopCount / 3)
            : 0;
    const thoughtSource = this.activeThought ? this.thoughtSource : null;
    const thoughtBubbleIsGolden =
      this.activeThought !== null && (thoughtSource === 'desire' || thoughtSource === 'milestone');

    return {
      state: this.state,
      clip: this.getActiveClip(),
      clipNonce: this.clipNonce,
      mood: dominantMood,
      moodIntensity,
      tummyFullness01,
      boutProgress01,
      waitingForHeldTreat: this.waitingForHeldTreat,
      awaitingHighFive: this.isAwaitingHighFive(),
      carryingGiftKind: this.state === 'GIFT_BRING' ? this.welcomeGiftKind : null,
      quirk: getPersonalityQuirk(this.profile.bondV3),
      hasReunionSpark: this.profile.bondV3.reunionBank > 0,
      isSlowChewing: this.state === 'EATING' && this.slowChewActive,
      eatingTreatType: this.state === 'EATING' ? this.eatingTreatType : null,
      eatingTreatId: this.state === 'EATING' ? this.eatingTreatId : null,
      eatingBiteStage: this.state === 'EATING' ? this.eatingBitesDone : 0,
      eatingGulping: this.state === 'EATING' && this.eatingGulpSent,
      fullTummyDeclineActive: this.fullTummyDeclineTimer > 0,
      menuAnticipationActive: this.menuAnticipationTimer > 0,
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      pitch: this.pitch,
      roll: this.roll,
      scale: getPetScale(this.profile),
      eggTapProgress: Math.min(1, this.eggTaps / cfg.eggTapsToHatch),
      carryingBall: this.carryingBall,
      carryingTugRope: this.carryingTugRope,
      tugTension01:
        this.state === 'TUG_PULL'
          ? this.tugIsBuddyPull
            ? 0.68
            : (this.activeTugRope?.tension01 ?? 0.45)
          : 0,
      tugLift01:
        this.state === 'TUG_PULL' && !this.tugIsBuddyPull ? (this.activeTugRope?.liftFactor01 ?? 0) : 0,
      carryingTreasure: this.carryingTreasure,
      carryingSnowballInTalons: this.carryingSnowballInTalons,
      snoutSnowVisible: this.snoutSnowVisible,
      hornSnowVisible: this.hornSnowVisible,
      neckSnowVisible: this.neckSnowVisible,
      stackedRingsCount: this.stackedRingsCount,
      currentSurfaceId: this.currentSurfaceId,
      airborneHeight,
      isFlying: this.isFlyingState() || this.seekingAirTreat,
      isHandPerched: this.perchedOnHand,
      perchedHandSide: this.perchedHandSide,
      roostLabel: activeRoost?.label ?? (isWallClinging ? (this.activeWallCling?.label ?? 'wall') : null),
      isWallClinging,
      wallNormalX: isWallClinging ? this.activeWallCling!.nx : 0,
      wallNormalZ: isWallClinging ? this.activeWallCling!.nz : 0,
      groomZone: this.state === 'GROOMING_PREEN' ? this.activeGroomZone : null,
      hoopCombo: this.hoopCombo,
      isUnderTable,
      underTableCrouch: this.hideCrouchBlend,
      overheadCeilingY,
      hideoutLabel: activeHideout?.label ?? null,
      thoughtBubble: this.activeThought,
      thoughtBubbleIsGolden,
      thoughtBubbleSource: thoughtSource,
      activeDesireCategory: this.activeDesireCategory,
      pendingMilestone: getPendingMilestone(this.profile),
      activeTrick: this.state === 'TRICK' ? this.activeTrick : null,
      activeSurprise: this.state === 'SURPRISE_EMOTE' ? this.activeSurprise : null,
      sneezeInhaling:
        (this.state === 'SNEEZING' && !this.sneezeBlasted) ||
        (this.state === 'SNOW_REACT' &&
          !this.snowReactActionSent &&
          ((this.snowReactKind === 'brain_freeze' && this.snowReactPhase === 2) ||
            (this.snowReactKind === 'nose_boop' && this.snowReactPhase === 1))),
      snowReactKind: this.state === 'SNOW_REACT' ? this.snowReactKind : null,
      snowReactPhase: this.state === 'SNOW_REACT' ? this.snowReactPhase : 0,
      snowmanSmashPhase: this.state === 'SNOWMAN_SMASH' ? this.snowmanSmashPhase : null,
      xylophoneNoteNonce: this.xylophoneNoteNonce,
      bandBeatNonce: this.bandBeatNonce,
      slowPetCalm01: Math.max(0, Math.min(1, this.slowPetSec / 2.6)),
      buddyFarewellProgress01:
        this.state === 'BUDDY_FAREWELL'
          ? Math.max(0, Math.min(1, this.stateTimer / Math.max(0.1, this.buddyFarewellDuration)))
          : 0,
      lookAtPlayer:
        lookAtWorldPoint === null &&
        (this.state === 'IDLE' ||
          this.state === 'HAND_PERCHED' ||
          this.state === 'HIGH_ROOSTED' ||
          this.state === 'WALL_CLINGING' ||
          this.state === 'CLAP_RECALL' ||
          this.state === 'GROOMING_PREEN' ||
          this.state === 'EGG_HATCHING' ||
          this.state === 'HAPPY_HOP' ||
          this.state === 'TRICK' ||
          this.state === 'PETTED' ||
          this.state === 'TICKLED' ||
          this.state === 'FETCH_RETURN' ||
          this.state === 'UNDER_HIDE' ||
          this.state === 'UNDER_PEEK' ||
          this.state === 'HIDE_POUNCE_OUT' ||
          this.state === 'BUDDY_GATHER_POSE' ||
          this.state === 'BUDDY_BAND_JAM' ||
          this.state === 'BUDDY_FAREWELL' ||
          this.state === 'TABLE_PEEK' ||
          this.state === 'NECK_HUG' ||
          this.state === 'STOMP_DANCE' ||
          this.state === 'TUG_TUMBLE' ||
          this.state === 'TUG_RETURN' ||
          this.state === 'GIFT_BRING'),
      lookAtWorldPoint,
    };
  }
}
