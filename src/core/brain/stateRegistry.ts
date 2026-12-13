import type { GimmickId } from '../domain/gimmickTypes.ts';
import {
  stepBubbleChase,
  stepBubblePop,
  stepEating,
  stepEggHatching,
  stepEggIdle,
  stepFetchChase,
  stepFetchReturn,
  stepFireflyPounce,
  stepFireflyStalk,
  stepGiftBring,
  stepHappyHop,
  stepHideApproach,
  stepHidePounceOut,
  stepHopApproach,
  stepHopArc,
  stepIdle,
  stepPettedOrTickled,
  stepSeekTreat,
  stepSleeping,
  stepSneezing,
  stepSurpriseEmote,
  stepTrick,
  stepUnderHide,
  stepUnderPeek,
  stepWanderOrApproach,
  stepXylophoneApproach,
  stepXylophonePlay,
} from './coreStateHandlers.ts';
import {
  stepAirFishIntercept,
  stepApproachHandPerch,
  stepClapRecall,
  stepFlyPatrol,
  stepFlyToRoost,
  stepFlyToTarget,
  stepFlyToWall,
  stepHandPerched,
  stepHighRoosted,
  stepHoopRun,
  stepLanding,
  stepTakeoff,
  stepThermalSoar,
  stepTreasureReturn,
  stepTreasureSwoop,
  stepWallClinging,
} from './flightHandlers.ts';
import { resetStuckTracker } from './locomotion.ts';
import {
  stepBuddyBandJam,
  stepBuddyCheer,
  stepBuddyCuddleJoin,
  stepBuddyFarewell,
  stepBuddyFlyby,
  stepBuddyGatherPose,
  stepBuddyGreet,
  stepBuddyParade,
  stepBuddyPass,
  stepBuddyPlay,
  stepBuddySkyBoop,
  stepBuddySpar,
} from './playdateHandlers.ts';
import {
  stepGroomingPreen,
  stepMelonChase,
  stepMelonNudge,
  stepNeckHug,
  stepRingTossCatch,
  stepRingTossChase,
  stepSparBoop,
  stepSparCharge,
  stepSparPrep,
  stepStompDance,
  stepTablePeek,
  stepTablePeekApproach,
  stepTugApproach,
  stepTugPull,
  stepTugReturn,
  stepTugTumble,
} from './speciesGimmickHandlers.ts';
import type { BrainContext, BrainState, DinoClipName, StateStepFn } from './types.ts';
import {
  stepSnowBomberFly,
  stepSnowBomberSwoop,
  stepSnowChase,
  stepSnowmanSmash,
  stepSnowReact,
} from './winterHandlers.ts';

/**
 * Compile-time exhaustive O(1) dispatch table for EVERY `BrainState`.
 * Replaces the monolithic 4,099-LOC `update()` switch — adding a new `BrainState`
 * fails `tsc --noEmit` immediately until its handler is wired here!
 */
export const STATE_HANDLERS: Record<BrainState, StateStepFn> = {
  // Core states (30)
  EGG_IDLE: stepEggIdle,
  EGG_HATCHING: stepEggHatching,
  IDLE: stepIdle,
  WANDER: stepWanderOrApproach,
  APPROACH_PLAYER: stepWanderOrApproach,
  HAPPY_HOP: stepHappyHop,
  PETTED: stepPettedOrTickled,
  TICKLED: stepPettedOrTickled,
  SEEK_TREAT: stepSeekTreat,
  EATING: stepEating,
  SNEEZING: stepSneezing,
  FETCH_CHASE: stepFetchChase,
  FETCH_RETURN: stepFetchReturn,
  FIREFLY_STALK: stepFireflyStalk,
  FIREFLY_POUNCE: stepFireflyPounce,
  HOP_APPROACH: stepHopApproach,
  HOP_UP: stepHopArc,
  HOP_DOWN: stepHopArc,
  HIDE_APPROACH: stepHideApproach,
  UNDER_HIDE: stepUnderHide,
  UNDER_PEEK: stepUnderPeek,
  HIDE_POUNCE_OUT: stepHidePounceOut,
  TRICK: stepTrick,
  SURPRISE_EMOTE: stepSurpriseEmote,
  SLEEPING: stepSleeping,
  BUBBLE_CHASE: stepBubbleChase,
  BUBBLE_POP: stepBubblePop,
  XYLOPHONE_APPROACH: stepXylophoneApproach,
  XYLOPHONE_PLAY: stepXylophonePlay,
  GIFT_BRING: stepGiftBring,

  // Flight & Aerial states (16)
  TAKEOFF: stepTakeoff,
  FLY_PATROL: stepFlyPatrol,
  FLY_TO_TARGET: stepFlyToTarget,
  LANDING: stepLanding,
  APPROACH_HAND_PERCH: stepApproachHandPerch,
  HAND_PERCHED: stepHandPerched,
  AIR_FISH_INTERCEPT: stepAirFishIntercept,
  THERMAL_SOAR: stepThermalSoar,
  CLAP_RECALL: stepClapRecall,
  HOOP_RUN: stepHoopRun,
  TREASURE_SWOOP: stepTreasureSwoop,
  TREASURE_RETURN: stepTreasureReturn,
  FLY_TO_ROOST: stepFlyToRoost,
  HIGH_ROOSTED: stepHighRoosted,
  FLY_TO_WALL: stepFlyToWall,
  WALL_CLINGING: stepWallClinging,

  // Species-Exclusive Gimmick states (16)
  GROOMING_PREEN: stepGroomingPreen,
  SPAR_PREP: stepSparPrep,
  SPAR_CHARGE: stepSparCharge,
  SPAR_BOOP: stepSparBoop,
  MELON_CHASE: stepMelonChase,
  MELON_NUDGE: stepMelonNudge,
  TABLE_PEEK_APPROACH: stepTablePeekApproach,
  TABLE_PEEK: stepTablePeek,
  RING_TOSS_CHASE: stepRingTossChase,
  RING_TOSS_CATCH: stepRingTossCatch,
  NECK_HUG: stepNeckHug,
  STOMP_DANCE: stepStompDance,
  TUG_APPROACH: stepTugApproach,
  TUG_PULL: stepTugPull,
  TUG_TUMBLE: stepTugTumble,
  TUG_RETURN: stepTugReturn,

  // Winter Snowball & Snowman states (5)
  SNOW_CHASE: stepSnowChase,
  SNOW_REACT: stepSnowReact,
  SNOW_BOMBER_SWOOP: stepSnowBomberSwoop,
  SNOW_BOMBER_FLY: stepSnowBomberFly,
  SNOWMAN_SMASH: stepSnowmanSmash,

  // Multi-Dino Playdate states (12)
  BUDDY_GREET: stepBuddyGreet,
  BUDDY_PLAY: stepBuddyPlay,
  BUDDY_SPAR: stepBuddySpar,
  BUDDY_FLYBY: stepBuddyFlyby,
  BUDDY_CHEER: stepBuddyCheer,
  BUDDY_PARADE: stepBuddyParade,
  BUDDY_GATHER_POSE: stepBuddyGatherPose,
  BUDDY_PASS: stepBuddyPass,
  BUDDY_CUDDLE_JOIN: stepBuddyCuddleJoin,
  BUDDY_BAND_JAM: stepBuddyBandJam,
  BUDDY_SKY_BOOP: stepBuddySkyBoop,
  BUDDY_FAREWELL: stepBuddyFarewell,
};

/**
 * Compile-time exhaustive clip resolver mapping every `BrainState` to its active NLA clip.
 */
export function getActiveClipForBrain(ctx: BrainContext): DinoClipName {
  switch (ctx.state) {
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
      return ctx.flight.flyGlideMode ? 'fly_glide' : 'fly_flap';
    case 'THERMAL_SOAR':
      return 'fly_glide';
    case 'HOOP_RUN':
      return ctx.flight.hoopPhase === 'thread' ? 'fly_glide' : 'fly_flap';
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
      if (ctx.core.trickClipOverride) return ctx.core.trickClipOverride;
      return ctx.core.activeTrick === 'trick_serenade' ? 'happy_dance' : ctx.core.activeTrick;
    case 'SURPRISE_EMOTE':
      return ctx.core.activeSurprise ?? 'wave_hello';
    case 'GIFT_BRING':
      return ctx.core.giftBringFlying ? 'fly_flap' : 'run';
    case 'XYLOPHONE_APPROACH':
      return ctx.core.xyloApproachFlying ? 'fly_flap' : 'walk';
    case 'XYLOPHONE_PLAY':
      return 'idle';
    case 'PETTED':
      return 'pet_purr';
    case 'GROOMING_PREEN':
      return ctx.isTriceratops() ? 'frill_groom' : ctx.isBrachiosaurus() ? 'neck_hug' : 'pet_purr';
    case 'TABLE_PEEK_APPROACH':
    case 'RING_TOSS_CHASE':
      return ctx.nav.isRunning ? 'run' : 'walk';
    case 'TABLE_PEEK':
      return 'table_peek';
    case 'RING_TOSS_CATCH':
      return ctx.gimmick.ringShakeSent ? 'silly_wiggle' : 'ring_catch';
    case 'NECK_HUG':
      return 'neck_hug';
    case 'STOMP_DANCE':
      return 'stomp_dance';
    case 'TUG_APPROACH':
      return ctx.tug.stalkPhase ? 'stalk_crouch' : 'run';
    case 'TUG_PULL':
      if (ctx.isRex()) return 'tug_pull';
      return ctx.isTriceratops() ? 'spar_paw' : 'stalk_crouch';
    case 'TUG_TUMBLE':
      return ctx.isRex() ? 'tug_tumble' : 'happy_hop';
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
      return ctx.core.bubbleChaseFlying ? 'fly_flap' : 'run';
    case 'BUBBLE_POP':
      return ctx.isTriceratops() ? 'spar_boop' : ctx.isBrachiosaurus() ? 'neck_stretch' : 'pounce';
    case 'SNOW_CHASE':
      return 'run';
    case 'SNOW_REACT':
      switch (ctx.winter.reactKind) {
        case 'brain_freeze':
          if (ctx.winter.reactPhase === 0) return 'eat_chomp';
          if (ctx.winter.reactPhase === 1) return 'idle';
          return 'sneeze_puff';
        case 'nose_boop':
          return ctx.winter.reactPhase === 0 ? 'curious_tilt' : 'sneeze_puff';
        case 'horn_kebab':
          if (ctx.winter.reactPhase === 0) return 'curious_tilt';
          if (ctx.winter.reactPhase === 1) return 'spar_paw';
          return 'spar_boop';
        case 'neck_snow_ring':
          return ctx.winter.reactPhase === 0 ? 'curious_tilt' : 'silly_wiggle';
        case 'buddy_shake':
          return 'idle';
      }
    case 'SNOWMAN_SMASH':
      if (ctx.winter.snowmanSmashFlying) return 'fly_flap';
      switch (ctx.winter.snowmanSmashPhase) {
        case 'prep':
          return ctx.isTriceratops() ? 'spar_paw' : 'stalk_crouch';
        case 'charge':
          return 'run';
        case 'celebrate':
          return ctx.isTriceratops() ? 'spar_boop' : ctx.isBrachiosaurus() ? 'stomp_dance' : 'pounce';
      }
    case 'BUDDY_GREET':
      return ctx.playdate.clip;
    case 'BUDDY_PLAY':
      return 'run';
    case 'BUDDY_SPAR':
      if (ctx.playdate.sparPhase === 0) {
        return ctx.isTriceratops() ? 'spar_paw' : 'stalk_crouch';
      }
      if (ctx.playdate.sparPhase === 1) {
        return ctx.isTriceratops() ? 'spar_boop' : 'trick_rawr';
      }
      return 'happy_hop';
    case 'BUDDY_FLYBY':
      return ctx.playdate.flybyPassedOver ? 'fly_glide' : 'fly_flap';
    case 'BUDDY_CHEER':
      return ctx.playdate.cheerClip;
    case 'BUDDY_PARADE':
      if (ctx.playdate.paradeFlying) return 'parade_march';
      return ctx.nav.isRunning ? 'run' : 'parade_march';
    case 'BUDDY_GATHER_POSE':
      if (ctx.playdate.gatherFlying) {
        if (
          ctx.playdate.gatherArrived &&
          ctx.playdate.gatherWaveActive &&
          ctx.playdate.gatherWaveEmote === 'photo_pose'
        ) {
          return 'photo_pose';
        }
        return 'fly_flap';
      }
      if (!ctx.playdate.gatherArrived) return ctx.nav.isRunning ? 'run' : 'walk';
      if (ctx.playdate.gatherWaveActive && ctx.playdate.gatherWaveEmote) return ctx.playdate.gatherWaveEmote;
      return 'idle';
    case 'BUDDY_PASS':
      return 'pass_toss';
    case 'BUDDY_CUDDLE_JOIN':
      return ctx.playdate.cuddleArrived ? 'cuddle_nuzzle' : 'walk';
    case 'BUDDY_BAND_JAM':
      if (ctx.playdate.bandFlying) {
        if (!ctx.playdate.bandArrived) return 'fly_flap';
        return ctx.playdate.bandRiffClip ?? 'band_jam';
      }
      if (!ctx.playdate.bandArrived) return ctx.nav.isRunning ? 'run' : 'walk';
      return ctx.playdate.bandRiffClip ?? 'band_jam';
    case 'BUDDY_SKY_BOOP':
      if (ctx.playdate.skyBoopFlying) {
        return ctx.playdate.skyBoopConnected ? 'sky_boop_hover' : 'fly_flap';
      }
      return ctx.isBrachiosaurus() ? 'neck_stretch' : 'curious_tilt';
    case 'BUDDY_FAREWELL':
      return 'wave_hello';
    case 'TICKLED':
      return 'tickle_squirm';
    case 'EATING':
      return ctx.isBrachiosaurus() && ctx.core.eatingTreatType === 'leaf_branch'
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
      if (ctx.flight.seekingAirTreat) return 'fly_flap';
      return ctx.core.waitingForHeldTreat ? 'idle' : 'run';
    case 'FETCH_RETURN':
      return 'walk';
    case 'HIDE_APPROACH':
      return ctx.hide.approachPhase === 'duck_under' ? 'stalk_crouch' : ctx.nav.isRunning ? 'run' : 'walk';
    case 'UNDER_HIDE':
      return 'stalk_crouch';
    case 'UNDER_PEEK':
      return ctx.hide.peekClip;
    case 'HIDE_POUNCE_OUT':
      return ctx.hide.pounceClearedEdge ? 'pounce' : 'stalk_crouch';
    case 'HOP_APPROACH':
    case 'WANDER':
    case 'APPROACH_PLAYER':
      return ctx.nav.isRunning ? 'run' : 'walk';
    case 'EGG_IDLE':
    case 'IDLE':
      return 'idle';
  }
}

/**
 * Compile-time exhaustive teardown handlers for EVERY `GimmickId` in `GIMMICK_CATALOG`.
 */
export const CLEAR_GIMMICK_HANDLERS: Record<
  GimmickId,
  (ctx: BrainContext, ownedStates: readonly BrainState[]) => void
> = {
  treat: (ctx) => {
    ctx.core.activeTreat = null;
    ctx.core.waitingForHeldTreat = false;
    ctx.flight.seekingAirTreat = false;
  },
  fetch_ball: (ctx) => {
    ctx.core.activeBall = null;
    ctx.core.carryingBall = false;
  },
  firefly: (ctx) => {
    ctx.core.activeFirefly = null;
  },
  bubbles: (ctx) => {
    ctx.core.activeBubble = null;
    ctx.core.bubblePopId = -1;
    ctx.core.bubblePuffSent = false;
    ctx.core.bubblePopSpawnedBy = null;
    ctx.core.bubbleChaseFlying = false;
  },
  tug_rope: (ctx, ownedStates) => {
    ctx.tug.activeTugRope = null;
    ctx.tug.carryingTugRope = false;
    ctx.tug.isBuddyPull = false;
    ctx.tug.stalkPhase = false;
    ctx.tug.stalkTimer = 0;
    if (ownedStates.includes(ctx.state)) {
      ctx.tug.cooldown = Math.max(ctx.tug.cooldown, 0.6);
    }
  },
  thermal: (ctx) => {
    ctx.flight.activeThermal = null;
    ctx.flight.thermalBarrelRolled = false;
    ctx.flight.thermalRollTimer = -1;
  },
  sky_hoops: (ctx) => {
    ctx.flight.activeHoops = [];
    ctx.flight.targetHoopId = -1;
  },
  amber_treasure: (ctx) => {
    ctx.flight.activeTreasure = null;
    ctx.flight.carryingTreasure = false;
  },
  hand_perch: (ctx) => {
    ctx.flight.activeHandPerch = null;
    ctx.flight.handOffers.left = null;
    ctx.flight.handOffers.right = null;
    ctx.flight.perchedOnHand = false;
    ctx.flight.perchedHandSide = null;
    ctx.flight.otherHandOfferedOnLand = false;
    ctx.flight.boomerangPending = false;
  },
  melon_bowling: (ctx) => {
    ctx.gimmick.activeMelon = null;
    ctx.gimmick.melonNudgeSent = false;
  },
  flower_ring: (ctx) => {
    ctx.gimmick.activeFlowerRing = null;
    ctx.gimmick.ringCatchSent = false;
    ctx.gimmick.ringShakeSent = false;
  },
  snowball: (ctx) => {
    ctx.winter.activeSnowball = null;
    ctx.winter.activeSnowman = null;
    ctx.winter.bomberTarget = null;
    ctx.winter.carryingSnowballInTalons = false;
    ctx.winter.bomberDropped = false;
    ctx.winter.snowmanSmashFlying = false;
    ctx.winter.snowmanSmashHitSent = false;
    ctx.winter.snoutSnowVisible = false;
    ctx.winter.hornSnowVisible = false;
    ctx.winter.neckSnowVisible = false;
  },
  xylophone: (ctx) => {
    ctx.core.activeXylophone = null;
    ctx.core.xyloApproachFlying = false;
  },
  welcome_gift: (ctx) => {
    ctx.core.pendingWelcomeGift = false;
    ctx.core.giftBringFlying = false;
  },
  play_spar: (ctx) => {
    ctx.gimmick.sparOfferHeld = false;
    ctx.gimmick.sparOneShot = false;
  },
  table_hide: (ctx) => {
    ctx.hide.activeHideoutId = null;
    ctx.hide.crouchBlend = 0;
  },
  band_jam: (ctx) => {
    ctx.playdate.bandFlying = false;
    ctx.playdate.bandArrived = false;
    ctx.playdate.bandRiffClip = null;
    ctx.playdate.bandRiffTimer = 0;
  },
  table_peek: () => {},
  neck_hug: () => {},
  stomp_dance: () => {},
  clap_recall: () => {},
  gather_pose: (ctx) => {
    ctx.playdate.gatherFlying = false;
    ctx.playdate.gatherArrived = false;
    ctx.playdate.gatherWaveEmote = null;
    ctx.playdate.gatherWaveActive = false;
  },
  party_chorus: (ctx) => {
    ctx.playdate.chorusPendingTrick = null;
    ctx.playdate.chorusDelayTimer = 0;
  },
  trick: (ctx) => {
    ctx.core.queuedComboTrick = null;
    ctx.core.trickClipOverride = null;
    ctx.playdate.highFiveBuddyPartnerId = null;
    ctx.playdate.highFiveBuddySent = false;
  },
};

/**
 * Single authoritative mapping from every `GimmickId` to the `PetBrain` states it owns.
 * Referenced both by `clearGimmickInBrain()` and by `GIMMICK_CATALOG[id].brainStates` so
 * `core/brain/` stays strictly acyclic with zero import from `gimmickCoordinator.ts`.
 */
export const GIMMICK_OWNED_BRAIN_STATES: Record<GimmickId, readonly BrainState[]> = {
  treat: ['SEEK_TREAT', 'AIR_FISH_INTERCEPT'],
  fetch_ball: ['FETCH_CHASE', 'FETCH_RETURN'],
  firefly: ['FIREFLY_STALK', 'FIREFLY_POUNCE'],
  bubbles: ['BUBBLE_CHASE', 'BUBBLE_POP'],
  tug_rope: ['TUG_APPROACH', 'TUG_PULL', 'TUG_TUMBLE', 'TUG_RETURN'],
  thermal: ['THERMAL_SOAR'],
  sky_hoops: ['HOOP_RUN'],
  amber_treasure: ['TREASURE_SWOOP', 'TREASURE_RETURN'],
  hand_perch: ['APPROACH_HAND_PERCH', 'HAND_PERCHED'],
  melon_bowling: ['MELON_CHASE', 'MELON_NUDGE'],
  flower_ring: ['RING_TOSS_CHASE', 'RING_TOSS_CATCH'],
  snowball: ['SNOW_CHASE', 'SNOW_REACT', 'SNOW_BOMBER_SWOOP', 'SNOW_BOMBER_FLY', 'SNOWMAN_SMASH'],
  xylophone: ['XYLOPHONE_APPROACH', 'XYLOPHONE_PLAY'],
  welcome_gift: ['GIFT_BRING'],
  band_jam: ['BUDDY_BAND_JAM'],
  play_spar: ['SPAR_PREP', 'SPAR_CHARGE', 'SPAR_BOOP'],
  table_hide: ['HIDE_APPROACH', 'UNDER_HIDE', 'UNDER_PEEK', 'HIDE_POUNCE_OUT'],
  table_peek: ['TABLE_PEEK_APPROACH', 'TABLE_PEEK'],
  neck_hug: ['NECK_HUG'],
  stomp_dance: ['STOMP_DANCE'],
  clap_recall: ['CLAP_RECALL'],
  gather_pose: ['BUDDY_GATHER_POSE'],
  party_chorus: ['TRICK'],
  trick: ['TRICK'],
};

/**
 * Single atomic teardown primitive called by `GimmickCoordinator.dismiss()` across every companion.
 */
export function clearGimmickInBrain(ctx: BrainContext, id: GimmickId): void {
  const ownedStates = GIMMICK_OWNED_BRAIN_STATES[id];
  const wasHandPerched = ctx.state === 'HAND_PERCHED';
  const keepFlying = ctx.isFlyingSpecies() && (ctx.isFlyingState() || wasHandPerched);

  CLEAR_GIMMICK_HANDLERS[id](ctx, ownedStates);

  if (ctx.state === 'TAKEOFF' && ownedStates.includes(ctx.flight.takeoffNextState)) {
    ctx.flight.takeoffNextState = 'FLY_PATROL';
  }

  if (ownedStates.includes(ctx.state)) {
    if (keepFlying) {
      ctx.state = 'FLY_PATROL';
      ctx.flight.flyWaypointsLeft = Math.max(1, ctx.flight.flyWaypointsLeft);
      if (wasHandPerched) {
        ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
      }
    } else {
      ctx.state = 'IDLE';
    }
    ctx.stateTimer = 0;
    ctx.nav.pathQueue = [];
    ctx.nav.pendingHopTarget = null;
    resetStuckTracker(ctx);
  }
}
