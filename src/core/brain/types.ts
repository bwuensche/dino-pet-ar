import { getSpeciesConfig, type SpeciesConfig, type SpeciesId } from '../domain/species.ts';
import {
  createContactRuntimeScratch,
  createPeerNavScratch,
  resetContactRuntimeScratch,
  resetPeerNavScratch,
  type BodyContactSignal,
  type ContactRuntimeScratch,
  type DinoContactEventPayload,
  type PeerDinoBody,
  type PeerNavScratch,
} from '../domain/dinoBody.ts';
import type {
  FireflyStimulus,
  HoopStimulus,
  ThermalStimulus,
  TreasureStimulus,
} from '../sims/aerialToySim.ts';
import type { MelonStimulus } from '../sims/bowlingSim.ts';
import type { BubbleTarget } from '../sims/bubbleSim.ts';
import type { BallStimulus } from '../sims/fetchBallSim.ts';
import type { FlowerRingStimulus } from '../sims/flowerRingSim.ts';
import type { WelcomeGiftKind, XylophoneStimulus } from '../sims/keepsakeToySim.ts';
import type { SnowballStimulus, SnowmanStimulus } from '../sims/snowballSim.ts';
import type { TreatStimulus } from '../sims/treatPoolSim.ts';
import type { TugRopeStimulus } from '../sims/tugRopeSim.ts';
import type { BrainStimulusPriority, TreatType } from '../domain/gimmickTypes.ts';
import type {
  BondMilestoneId,
  BondMilestoneMeta,
  BondPillar,
  BondV3Category,
  KeepsakeMeta,
  PetPersonalityQuirk,
  SatiationReason,
} from '../domain/bondingV3.ts';
import type {
  BondLevel,
  MoodScores,
  PetMood,
  PetProfile,
  ThoughtBubbleKind,
  ThoughtBubbleSource,
  TrickId,
} from '../domain/petState.ts';
import { getWearableCrouchHatExtraM, type WearableId } from '../domain/wearables.ts';
import type {
  ActivityId,
  BeatPropAction,
  BeatSparkleStyle,
  MindClipName,
  MindEnvironmentSnapshot,
  MindMorphMood,
  MindRuntimeState,
} from '../mind/types.ts';
import type {
  HighRoostSpot,
  ObstacleClearanceResult,
  RoomPlayArea,
  Vec2,
  WallClingSpot,
} from '../navigation/roomGraph.ts';

export type {
  BallStimulus,
  FireflyStimulus,
  FlowerRingStimulus,
  HoopStimulus,
  MelonStimulus,
  ThermalStimulus,
  TreasureStimulus,
  TreatStimulus,
  TreatType,
  TugRopeStimulus,
  WelcomeGiftKind,
  XylophoneStimulus,
};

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
  | 'AIR_FISH_CELEBRATE'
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
  | 'TUG_RETURN'
  | 'AUTONOMOUS_BEAT';

export type BrainStateTier =
  | 'calm'
  | 'light_social'
  | 'active_gimmick'
  | 'coordinated_playdate'
  | 'protected_care';

export type StateMorphProfile =
  | 'neutral'
  | 'happy'
  | 'peek'
  | 'calm_mood'
  | 'bliss_touch'
  | 'fierce_stalk'
  | 'fierce_spar'
  | 'eating'
  | 'snow_react'
  | 'snowman_smash'
  | 'trick'
  | 'tug_pull'
  | 'tug_approach';

/**
 * Authoritative descriptor for one of `PetBrain`'s 79 behavioral states.
 * Single source of truth for step behavior, priority tier, flight status,
 * active-play mood energy, look-at rules, NLA clip resolution, and facial morph profile.
 */
export interface StateSpec {
  readonly step: StateStepFn;
  readonly tier: BrainStateTier;
  readonly isFlying: boolean | ((ctx: BrainContext) => boolean);
  readonly activePlay: boolean;
  readonly lookAtPlayer: boolean;
  readonly morphProfile: StateMorphProfile;
  readonly getClip: (ctx: BrainContext) => DinoClipName;
  readonly getLookAt?: (ctx: BrainContext, out: WorldPoint3) => WorldPoint3 | null;
}

/**
 * Single pre-allocated bundle of per-frame toy, hand, and environment stimuli passed
 * into `PetBrain.update(dt, area, inputs)`. Reuse one instance per companion via
 * `createBrainFrameInputs()` for strictly zero-GC simulation ticks.
 */
export interface BrainFrameInputs {
  /** Player head/camera floor-projected position `(x, z)`. */
  playerPos: Vec2;
  /** World-space position of a toy held in the player's hand for curious gaze tracking. */
  heldToyLookTarget: WorldPoint3 | null;
  /** Optional left/right falconry palm-perch offers (`undefined` leaves prior XR hand offers untouched). */
  leftHandPerch?: HandPerchStimulus | null;
  rightHandPerch?: HandPerchStimulus | null;
  /** Optional vertical shield-palm Play-Spar offer (`undefined` leaves prior XR spar offer untouched). */
  sparOffer?: SparOfferStimulus | null;
  treat: TreatStimulus | null;
  ball: BallStimulus | null;
  firefly: FireflyStimulus | null;
  bubble: BubbleTarget | null;
  thermal: ThermalStimulus | null;
  hoops: readonly HoopStimulus[];
  treasure: TreasureStimulus | null;
  melon: MelonStimulus | null;
  flowerRing: FlowerRingStimulus | null;
  tugRope: TugRopeStimulus | null;
  xylophone: XylophoneStimulus | null;
  /** When true, applies winter snowball / snowman / bomber stimuli this tick. */
  winterActive: boolean;
  snowball: SnowballStimulus | null;
  snowman: SnowmanStimulus | null;
  snowBomberTarget: Vec2 | null;
  /** Whether Multi-Dino Playdate Mode is currently active (for Desire Bubble selection). */
  playdateActive: boolean;
  /** Optional room ambience, idle-toy & player-presence snapshot for DinoMind. */
  mindEnv?: MindEnvironmentSnapshot;
  peers?: readonly PeerDinoBody[];
}

const EMPTY_FRAME_HOOPS: readonly HoopStimulus[] = [];

export function resetBrainFrameInputs(inputs: BrainFrameInputs): void {
  inputs.playerPos.x = 0;
  inputs.playerPos.z = 1.5;
  inputs.heldToyLookTarget = null;
  inputs.leftHandPerch = undefined;
  inputs.rightHandPerch = undefined;
  inputs.sparOffer = undefined;
  inputs.treat = null;
  inputs.ball = null;
  inputs.firefly = null;
  inputs.bubble = null;
  inputs.thermal = null;
  inputs.hoops = EMPTY_FRAME_HOOPS;
  inputs.treasure = null;
  inputs.melon = null;
  inputs.flowerRing = null;
  inputs.tugRope = null;
  inputs.xylophone = null;
  inputs.winterActive = false;
  inputs.snowball = null;
  inputs.snowman = null;
  inputs.snowBomberTarget = null;
  inputs.playdateActive = false;
  inputs.mindEnv = undefined;
  inputs.peers = undefined;
}

export function createBrainFrameInputs(): BrainFrameInputs {
  const inputs = { playerPos: { x: 0, z: 1.5 } } as BrainFrameInputs;
  resetBrainFrameInputs(inputs);
  return inputs;
}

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
  | MindClipName
  | 'hatch_pop'
  | 'tickle_squirm'
  | 'eat_chomp'
  | 'sneeze_puff'
  | 'sleep_loop'
  | 'jump_up'
  | 'jump_down'
  | 'trick_highfive'
  | 'fly_flap'
  | 'fly_glide'
  | 'takeoff'
  | 'land'
  | 'hand_perch'
  | 'neck_hug'
  | 'ring_catch'
  | 'band_jam'
  | 'parade_march'
  | 'photo_pose'
  | 'pass_toss'
  | 'sky_boop_hover'
  | 'fish_dive_stoop'
  | 'fish_lunge_snap'
  | 'fish_gulp_soar'
  | 'talon_snatch'
  | 'tug_pull'
  | 'tug_tumble';

export type PetZone = 'head' | 'chin' | 'belly' | 'crest' | 'wing' | 'frill' | 'horns' | 'dome' | 'long_neck';
export type GroomZone = 'crest' | 'wing' | 'frill' | 'horns' | 'dome' | 'long_neck';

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

export interface WorldPoint3 {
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

export type FishCatchStyle = 'dive_stoop' | 'sky_leap' | 'bank_swoop' | 'hover_snatch';
export type FishInterceptPhase = 'takeoff_surge' | 'dive_stoop' | 'bank_pursuit' | 'lunge_snap';
export type PlayFlourishKind =
  | 'none'
  | 'butt_wiggle'
  | 'skid_brake'
  | 'nose_stare'
  | 'bubble_surprise'
  | 'bubble_puff_inhale'
  | 'hop_coil'
  | 'bowl_watch'
  | 'sniff_explore';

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
  | { type: 'air_fish_catch'; x: number; y: number; z: number; treatId?: number; style?: FishCatchStyle }
  | { type: 'fish_dive_whoosh' }
  | { type: 'fish_gulp_toss'; x: number; y: number; z: number }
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
  | { type: 'fetch_skid_brake'; x: number; y: number; z: number }
  | { type: 'firefly_pounce' }
  | { type: 'firefly_whiff_giggle'; x: number; y: number; z: number }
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
  | { type: 'mind_beat_fx'; style: Exclude<BeatSparkleStyle, 'none'>; x: number; y: number; z: number }
  | {
      type: 'mind_prop_poke';
      action: Exclude<BeatPropAction, 'none'>;
      x: number;
      y: number;
      z: number;
      fromX: number;
      fromZ: number;
      toPlayerX: number;
      toPlayerZ: number;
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
  | { type: 'menu_anticipation'; tool: string }
  | DinoContactEventPayload;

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
  /** Playback speed multiplier for urgent aerial fish-catch wingbeats (1.0 outside fish intercept). */
  fishCatchAnimScale: number;
  /** Monotonic counter incremented on each mid-air fish catch impact for snappy elastic wing-surge pop. */
  fishCatchImpactNonce: number;
  /** Situational procedural play flourish for fetch skid-brakes & firefly butt-wiggle / snout-stare comedy. */
  playFlourish: PlayFlourishKind;
  /** 0..1 calm rhythm buildup from Slow-Pet Lullaby strokes (soft ~0.4 Hz breathing + golden lullaby glow). */
  slowPetCalm01: number;
  /** 0..1 wave-bye departure fade progress when dismissed from a custom Playdate session. */
  buddyFarewellProgress01: number;
  beatMorphMood: MindMorphMood | null;
  activeMindActivityId: ActivityId | null;
  contactReaction: Readonly<BodyContactSignal> | null;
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

// Grouped Pre-Allocated Transient State Bags (Allocated ONCE, Reset In-Place!)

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

function pt2(x = 0, z = 0): Vec2 {
  return { x, z };
}
function pt3(x = 0, y = 0, z = 0): WorldPoint3 {
  return { x, y, z };
}

export function createHideState(): HideState {
  const s = {
    entryOut: pt2(),
    peekPos: pt2(),
    spotPos: pt2(),
    pounceStart: pt2(),
    pounceEnd: pt2(),
  } as HideState;
  resetHideState(s);
  return s;
}

function setPt2(p: Vec2, x = 0, z = 0): void {
  p.x = x;
  p.z = z;
}
function setPt3(p: WorldPoint3, x = 0, y = 0, z = 0): void {
  p.x = x;
  p.y = y;
  p.z = z;
}

export function resetHideState(s: HideState): void {
  s.activeHideoutId = null;
  s.approachPhase = 'to_entry';
  setPt2(s.entryOut);
  setPt2(s.peekPos);
  setPt2(s.spotPos);
  s.duration = 3.0;
  s.peekDuration = 5.5;
  s.cooldown = 0;
  setPt2(s.pounceStart);
  setPt2(s.pounceEnd);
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
  activeHoops: readonly HoopStimulus[];
  targetHoopId: number;
  hoopPhase: 'align' | 'thread';
  hoopSideSign: number;
  hoopCombo: number;
  hoopComboTimer: number;
  activeTreasure: TreasureStimulus | null;
  carryingTreasure: boolean;
  treasureDeliverCooldown: number;
  perchChirpTimer: number;
  fishCatchStyle: FishCatchStyle;
  fishInterceptPhase: FishInterceptPhase;
  fishInterceptStartY: number;
  fishCurveSign: number;
  fishDiveWhooshSent: boolean;
  fishCelebrateTarget: WorldPoint3;
  fishCelebrateGulpSent: boolean;
  fishCelebrateRollSent: boolean;
  fishCelebrateRollTimer: number;
  fishCelebrateChirpSent: boolean;
  fishCatchImpactNonce: number;
  aerialStunt: {
    handPhase: 'cruise' | 'stoop' | 'flare';
    hoopRollTimer: number;
    hoopRollSign: number;
    treasurePhase: 'approach' | 'stoop' | 'talon_snatch';
    treasureWhooshSent: boolean;
  };
}

const HAND_OFFER_ZERO = {
  offered: false,
  x: 0,
  y: 0,
  z: 0,
  facingYaw: 0,
  handSpeed: 0,
  handVelY: 0,
} as const;
const AERIAL_STUNT_DEFAULTS = {
  handPhase: 'cruise',
  hoopRollTimer: -1,
  hoopRollSign: 1,
  treasurePhase: 'approach',
  treasureWhooshSent: false,
} as const;
const PLAY_ACTION_DEFAULTS = {
  fetchPhase: 'chase' as 'chase' | 'skid_brake' | 'air_snatch' | 'drop_bow',
  fetchTimer: 0,
  fetchFlying: false,
  fetchDropDone: false,
  fireflyPhase: 'stalk' as 'stalk' | 'butt_wiggle' | 'nose_stare',
  pounceOutcome: 'pounce' as 'pounce' | 'whiff',
  whiffChecked: false,
  bubbleSizeTier: 'medium' as 'small' | 'medium' | 'giant',
  bubblePteroSnap: false,
  hopCoilTimer: 0,
  wanderStyle: 'normal' as 'normal' | 'sniff' | 'zoomie',
  melonAimSent: false,
};
export type PlayActionState = typeof PLAY_ACTION_DEFAULTS;

function createHandOfferScratch(side: HandPerchSide): HandPerchStimulus {
  return { side, ...HAND_OFFER_ZERO };
}

function resetHandOfferScratch(o: HandPerchStimulus, side: HandPerchSide): void {
  Object.assign(o, HAND_OFFER_ZERO);
  o.side = side;
}

export function createFlightState(): FlightState {
  const s = {
    handOffers: { left: null, right: null },
    handOfferLeftScratch: createHandOfferScratch('left'),
    handOfferRightScratch: createHandOfferScratch('right'),
    clapRecallTarget: pt3(0, 1.15, 0),
    flyTarget: pt3(0, 1.1, 0),
    landStart: pt3(),
    landEnd: pt3(),
    fishCelebrateTarget: pt3(0, 0.72, 0),
    aerialStunt: { ...AERIAL_STUNT_DEFAULTS },
  } as FlightState;
  resetFlightState(s);
  return s;
}

export function resetFlightState(s: FlightState): void {
  s.perchedOnHand = false;
  s.perchedHandSide = null;
  s.activeHandPerch = null;
  s.handOffers.left = null;
  s.handOffers.right = null;
  resetHandOfferScratch(s.handOfferLeftScratch, 'left');
  resetHandOfferScratch(s.handOfferRightScratch, 'right');
  s.targetPerchSide = 'right';
  s.wasHandShuttle = false;
  s.shuttleCooldown = 0;
  s.otherHandOfferedOnLand = false;
  s.boomerangPending = false;
  s.activeThermal = null;
  s.thermalAngle = 0;
  s.thermalBarrelRolled = false;
  s.thermalRollTimer = -1;
  setPt3(s.clapRecallTarget, 0, 1.15, 0);
  s.handPerchCooldown = 0;
  setPt3(s.flyTarget, 0, 1.1, 0);
  s.flyWaypointsLeft = 0;
  s.flyGlideMode = false;
  s.flyGlideTimer = 0;
  s.flapSoundTimer = 0;
  s.takeoffNextState = 'FLY_PATROL';
  s.takeoffStartY = 0;
  setPt3(s.landStart);
  setPt3(s.landEnd);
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
  s.activeHoops = EMPTY_FRAME_HOOPS;
  s.targetHoopId = -1;
  s.hoopPhase = 'align';
  s.hoopSideSign = 1;
  s.hoopCombo = 0;
  s.hoopComboTimer = 0;
  s.activeTreasure = null;
  s.carryingTreasure = false;
  s.treasureDeliverCooldown = 0;
  s.perchChirpTimer = 3.6;
  s.fishCatchStyle = 'bank_swoop';
  s.fishInterceptPhase = 'bank_pursuit';
  s.fishInterceptStartY = 0;
  s.fishCurveSign = 1;
  s.fishDiveWhooshSent = false;
  setPt3(s.fishCelebrateTarget, 0, 0.72, 0);
  s.fishCelebrateGulpSent = false;
  s.fishCelebrateRollSent = false;
  s.fishCelebrateRollTimer = -1;
  s.fishCelebrateChirpSent = false;
  s.fishCatchImpactNonce = 0;
  Object.assign(s.aerialStunt, AERIAL_STUNT_DEFAULTS);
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
  const s = {
    sparTarget: pt3(0, 0.3, 0),
    tablePeekStandPos: pt2(),
    tablePeekLookTarget: pt3(0, 0.5, 0),
  } as SpeciesGimmickState;
  resetSpeciesGimmickState(s);
  return s;
}

export function resetSpeciesGimmickState(s: SpeciesGimmickState): void {
  s.activeGroomZone = null;
  setPt3(s.sparTarget, 0, 0.3, 0);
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
  setPt2(s.tablePeekStandPos);
  setPt3(s.tablePeekLookTarget, 0, 0.5, 0);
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

const TUG_DEFAULTS = {
  carryingTugRope: false,
  activeTugRope: null as TugRopeStimulus | null,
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
export type TugState = typeof TUG_DEFAULTS;

export function createTugState(): TugState {
  return { ...TUG_DEFAULTS };
}

export function resetTugState(s: TugState): void {
  Object.assign(s, TUG_DEFAULTS);
}

const WINTER_DEFAULTS = {
  carryingSnowballInTalons: false,
  activeSnowball: null as SnowballStimulus | null,
  activeSnowman: null as SnowmanStimulus | null,
  bomberTarget: null as Vec2 | null,
  cooldown: 0,
  reactKind: 'brain_freeze' as 'brain_freeze' | 'nose_boop' | 'horn_kebab' | 'neck_snow_ring' | 'buddy_shake',
  reactPhase: 0,
  reactActionSent: false,
  rexSnowToggle: false,
  snoutSnowVisible: false,
  hornSnowVisible: false,
  neckSnowVisible: false,
  bomberDropTimer: 0,
  bomberDropped: false,
  snowmanSmashPhase: 'prep' as 'prep' | 'charge' | 'celebrate',
  snowmanSmashFlying: false,
  snowmanSmashHitSent: false,
};
export type WinterState = typeof WINTER_DEFAULTS & { snowmanSmashTarget: WorldPoint3 };

export function createWinterState(): WinterState {
  return { ...WINTER_DEFAULTS, snowmanSmashTarget: pt3() };
}

export function resetWinterState(s: WinterState): void {
  Object.assign(s, WINTER_DEFAULTS);
  setPt3(s.snowmanSmashTarget);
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
  readonly contact: ContactRuntimeScratch;
}

export function createPlaydateState(): PlaydateState {
  const s = {
    flybyOver: pt3(0, 0.72, 0),
    flybyExit: pt3(0, 0.95, 0),
    paradeFlyTarget: pt3(0, 1.05, 0),
    gatherPoseSlot: pt3(),
    bandSlot: pt3(),
    skyBoopTarget: pt3(),
    contact: createContactRuntimeScratch(),
  } as PlaydateState;
  resetPlaydateState(s);
  return s;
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
  setPt3(s.flybyOver, 0, 0.72, 0);
  setPt3(s.flybyExit, 0, 0.95, 0);
  s.flybyPassedOver = false;
  s.flybyTurboActive = false;
  s.cheerClip = 'buddy_cheer';
  s.paradeFlying = false;
  setPt3(s.paradeFlyTarget, 0, 1.05, 0);
  setPt3(s.gatherPoseSlot);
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
  setPt3(s.bandSlot);
  s.bandFaceX = 0;
  s.bandFaceZ = 0;
  s.bandFlying = false;
  s.bandArrived = false;
  s.bandHoldTimer = 0;
  s.bandDuration = 11.0;
  s.bandRiffClip = null;
  s.bandRiffTimer = 0;
  s.bandBeatNonce = 0;
  setPt3(s.skyBoopTarget);
  s.skyBoopFlying = false;
  s.skyBoopConnected = false;
  s.farewellDuration = 0.85;
  s.slowPetSec = 0;
  s.slowPetCooldown = 0;
  s.slowPetHumTimer = 0;
  s.fastTickleSec = 0;
  s.fastTickleCooldown = 0;
  resetContactRuntimeScratch(s.contact);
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
  playAction: PlayActionState;
}

export function createCoreInteractionState(rng: () => number): CoreInteractionState {
  const s = {
    bubblePopPos: { x: 0, y: 0.3, z: 0 },
    playAction: { ...PLAY_ACTION_DEFAULTS },
  } as CoreInteractionState;
  resetCoreInteractionState(s, rng);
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
  setPt3(s.bubblePopPos, 0, 0.3, 0);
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
  Object.assign(s.playAction, PLAY_ACTION_DEFAULTS);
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
  readonly peerNav: PeerNavScratch;
}

export function createNavState(nestX: number, nestZ: number): NavState {
  const s = {
    hopStart: pt3(),
    hopEnd: pt3(),
    pathQueue: [] as Vec2[],
    lookaheadScratch: pt2(),
    clrScratch: { clearance: 0, nx: 0, nz: 0 },
    airPushScratch: pt2(),
    peerNav: createPeerNavScratch(),
  } as NavState;
  resetNavState(s, nestX, nestZ);
  return s;
}

export function resetNavState(s: NavState, nestX: number, nestZ: number): void {
  s.currentSurfaceId = null;
  s.nestX = nestX;
  s.nestZ = nestZ;
  s.hopIsNestTransition = false;
  s.pendingHopTarget = null;
  setPt3(s.hopStart);
  setPt3(s.hopEnd);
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
  setPt2(s.lookaheadScratch);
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
  setPt2(s.airPushScratch);
  resetPeerNavScratch(s.peerNav);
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

const ZERO_MOOD_COOLDOWNS = { curious: 0, playful: 0, hungry: 0, sleepy: 0, affectionate: 0 } as const;

export function createBondRuntimeState(): BondRuntimeState {
  const s = {
    lastCategoryBoutSec: {},
    moodThoughtCooldowns: { ...ZERO_MOOD_COOLDOWNS },
  } as BondRuntimeState;
  resetBondRuntimeState(s);
  return s;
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
  Object.assign(s.moodThoughtCooldowns, ZERO_MOOD_COOLDOWNS);
  s.lastKnownQuirk = null;
}

/**
 * Internal zero-allocation context owned privately by `PetBrain` and passed to
 * `src/core/brain/*.ts` modules so the 9 mutable state bags stay encapsulated.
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
  readonly mind: MindRuntimeState;

  // Pure state & capability predicates
  isHatchedAndReady(): boolean;
  isFlyingSpecies(): boolean;
  isRex(): boolean;
  isTriceratops(): boolean;
  isBrachiosaurus(): boolean;
  isFlyingState(): boolean;
  isMidJump(): boolean;
  canEnterStimulus(priority: BrainStimulusPriority, opts?: { allowFromHandPerch?: boolean }): boolean;
  isCalmRoam(): boolean;
  isCalmForPlaydate(): boolean;
  isCalmForPairChemistry(): boolean;
  // Narrow cross-domain transition primitives (keeps handler files acyclic)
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
  applyPetting(zone: PetZone, dt: number, strokeTravelM?: number, touchPos?: Readonly<WorldPoint3>): void;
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
