import type { GimmickId } from '../domain/gimmickTypes.ts';
import { getSpeciesConfig } from '../domain/species.ts';
import {
  stepBubbleChase,
  stepBubblePop,
  stepEating,
  stepEggHatching,
  stepEggIdle,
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
  stepFetchChase,
  stepFetchReturn,
  stepFireflyPounce,
  stepFireflyStalk,
} from './fetchAndFireflyHandlers.ts';
import { stepAirFishCelebrate, stepAirFishIntercept } from './fishCatchHandlers.ts';
import {
  findHoopById,
  getTargetHandOffer,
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
  getAutonomousBeatClip,
  getAutonomousBeatLookAt,
  getSeekTreatClip,
  stepAutonomousBeat,
} from './mindHandlers.ts';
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
import type {
  BrainContext,
  BrainState,
  BrainStateTier,
  DinoClipName,
  StateMorphProfile,
  StateSpec,
  StateStepFn,
  WorldPoint3,
} from './types.ts';
import {
  stepSnowBomberFly,
  stepSnowBomberSwoop,
  stepSnowChase,
  stepSnowmanSmash,
  stepSnowReact,
} from './winterHandlers.ts';

// ----------------------------------------------------------------------------
// Shared zero-GC clip & look-at resolvers used by STATE_SPECS
// ----------------------------------------------------------------------------

interface StateSpecOpts {
  readonly isFlying?: boolean | ((ctx: BrainContext) => boolean);
  readonly activePlay?: boolean;
  readonly lookAtPlayer?: boolean;
  readonly getLookAt?: (ctx: BrainContext, out: WorldPoint3) => WorldPoint3 | null;
}

function spec(
  step: StateStepFn,
  tier: BrainStateTier,
  morphProfile: StateMorphProfile,
  clipOrFn: DinoClipName | ((ctx: BrainContext) => DinoClipName),
  opts?: StateSpecOpts,
): StateSpec {
  const getClip: (ctx: BrainContext) => DinoClipName =
    typeof clipOrFn === 'function' ? clipOrFn : () => clipOrFn;
  return {
    step,
    tier,
    isFlying: opts?.isFlying ?? false,
    activePlay: opts?.activePlay ?? false,
    lookAtPlayer: opts?.lookAtPlayer ?? false,
    morphProfile,
    getClip,
    getLookAt: opts?.getLookAt,
  };
}

const clipRunOrWalk = (ctx: BrainContext): DinoClipName => (ctx.nav.isRunning ? 'run' : 'walk');

function clipSnowReact(ctx: BrainContext): DinoClipName {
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
}

function clipSnowmanSmash(ctx: BrainContext): DinoClipName {
  if (ctx.winter.snowmanSmashFlying) return 'fly_flap';
  switch (ctx.winter.snowmanSmashPhase) {
    case 'prep':
      return ctx.isTriceratops() ? 'spar_paw' : 'stalk_crouch';
    case 'charge':
      return 'run';
    case 'celebrate':
      return ctx.isTriceratops() ? 'spar_boop' : ctx.isBrachiosaurus() ? 'stomp_dance' : 'pounce';
  }
}

function clipBuddySpar(ctx: BrainContext): DinoClipName {
  if (ctx.playdate.sparPhase === 0) return ctx.isTriceratops() ? 'spar_paw' : 'stalk_crouch';
  if (ctx.playdate.sparPhase === 1) return ctx.isTriceratops() ? 'spar_boop' : 'trick_rawr';
  return 'happy_hop';
}

function clipBuddyGatherPose(ctx: BrainContext): DinoClipName {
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
}

function clipBuddyBandJam(ctx: BrainContext): DinoClipName {
  if (ctx.playdate.bandFlying) {
    if (!ctx.playdate.bandArrived) return 'fly_flap';
    return ctx.playdate.bandRiffClip ?? 'band_jam';
  }
  if (!ctx.playdate.bandArrived) return ctx.nav.isRunning ? 'run' : 'walk';
  return ctx.playdate.bandRiffClip ?? 'band_jam';
}

function clipBuddySkyBoop(ctx: BrainContext): DinoClipName {
  if (ctx.playdate.skyBoopFlying) return ctx.playdate.skyBoopConnected ? 'sky_boop_hover' : 'fly_flap';
  return ctx.isBrachiosaurus() ? 'neck_stretch' : 'curious_tilt';
}

function setPt(out: WorldPoint3, x: number, y: number, z: number): WorldPoint3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

const lookAtHeldToy = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const t = ctx.core.heldToyLookTarget;
  return t ? setPt(out, t.x, t.y, t.z) : null;
};

const lookAtActiveTreat = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const t = ctx.core.activeTreat;
  return t ? setPt(out, t.x, t.y, t.z) : null;
};

const lookAtBall = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const b = ctx.core.activeBall;
  return b?.active ? setPt(out, b.x, b.y, b.z) : null;
};

const lookAtFirefly = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const f = ctx.core.activeFirefly;
  return f?.active ? setPt(out, f.x, f.y, f.z) : null;
};

const lookAtTreasure = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const t = ctx.flight.activeTreasure;
  return t?.active ? setPt(out, t.x, t.y, t.z) : null;
};

const lookAtHoop = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const hoop = findHoopById(ctx.flight.activeHoops, ctx.flight.targetHoopId);
  return hoop ? setPt(out, hoop.x, hoop.y, hoop.z) : null;
};

const lookAtTargetHand = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const targetHand = getTargetHandOffer(ctx);
  return targetHand?.offered ? setPt(out, targetHand.x, targetHand.y, targetHand.z) : null;
};

const lookAtSparTarget = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 =>
  setPt(out, ctx.gimmick.sparTarget.x, ctx.gimmick.sparTarget.y, ctx.gimmick.sparTarget.z);

const lookAtMelon = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const m = ctx.gimmick.activeMelon;
  return m?.active ? setPt(out, m.x, m.y, m.z) : null;
};

const lookAtBubble = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const b = ctx.core.activeBubble;
  return b ? setPt(out, b.x, b.y, b.z) : null;
};

const lookAtBubblePop = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 =>
  setPt(out, ctx.core.bubblePopPos.x, ctx.core.bubblePopPos.y, ctx.core.bubblePopPos.z);

const lookAtHopLanding = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const target = ctx.nav.pendingHopTarget;
  if (ctx.core.playAction.hopCoilTimer <= 0 || !target || target.surfaceId === null) return null;
  return setPt(out, target.landingPoint.x, ctx.y + 0.48, target.landingPoint.z);
};

const lookAtSnowball = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const s = ctx.winter.activeSnowball;
  return s ? setPt(out, s.x, s.y, s.z) : null;
};

const lookAtSnowmanSmash = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 =>
  setPt(
    out,
    ctx.winter.snowmanSmashTarget.x,
    ctx.winter.snowmanSmashTarget.y + 0.2,
    ctx.winter.snowmanSmashTarget.z,
  );

const lookAtBuddyTarget = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 => {
  const lt = ctx.playdate.lookTarget;
  return lt
    ? setPt(out, lt.x, lt.y, lt.z)
    : setPt(out, ctx.playdate.targetX, ctx.y + 0.25, ctx.playdate.targetZ);
};

const lookAtBuddyOptional = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const lt = ctx.playdate.lookTarget;
  return lt ? setPt(out, lt.x, lt.y, lt.z) : null;
};

const lookAtTrick = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  if (ctx.core.trickClipOverride === 'startle_giggle' && ctx.playdate.lookTarget) {
    const lt = ctx.playdate.lookTarget;
    return setPt(out, lt.x, lt.y, lt.z);
  }
  if (ctx.playdate.highFiveBuddyPartnerId !== null) {
    return setPt(
      out,
      ctx.playdate.highFiveBuddyTargetX,
      ctx.y + getSpeciesConfig(ctx.playdate.highFiveBuddyPartnerId).baseHeightMeters * 0.72,
      ctx.playdate.highFiveBuddyTargetZ,
    );
  }
  return null;
};

const lookAtXylophone = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const x = ctx.core.activeXylophone;
  return x?.active ? setPt(out, x.x, x.y + 0.05, x.z) : null;
};

const lookAtFlowerRing = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const r = ctx.gimmick.activeFlowerRing;
  return r?.active ? setPt(out, r.x, r.y, r.z) : null;
};

const lookAtTugRope = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  const r = ctx.tug.activeTugRope;
  return r?.active ? setPt(out, r.x, r.y, r.z) : null;
};

const lookAtTugPull = (ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null => {
  if (ctx.tug.isBuddyPull) return setPt(out, ctx.tug.buddyTargetX, ctx.y + 0.24, ctx.tug.buddyTargetZ);
  const r = ctx.tug.activeTugRope;
  return r?.active ? setPt(out, r.playerEndX, r.playerEndY, r.playerEndZ) : null;
};

// ----------------------------------------------------------------------------
// Single Compile-Time Exhaustive State Spec Table (All 79 BrainStates)
// ----------------------------------------------------------------------------

/**
 * Authoritative compile-time exhaustive descriptor table for EVERY `BrainState`.
 * Adding a new `BrainState` fails `tsc --noEmit` until its step handler, priority tier,
 * flight status, active-play flag, look-at rules, morph profile, and clip resolver are wired here.
 */
export const STATE_SPECS: Record<BrainState, StateSpec> = {
  // Core states (30)
  EGG_IDLE: spec(stepEggIdle, 'protected_care', 'neutral', 'idle'),
  EGG_HATCHING: spec(stepEggHatching, 'protected_care', 'neutral', 'hatch_pop', { lookAtPlayer: true }),
  IDLE: spec(stepIdle, 'calm', 'calm_mood', 'idle', { lookAtPlayer: true, getLookAt: lookAtHeldToy }),
  WANDER: spec(stepWanderOrApproach, 'calm', 'calm_mood', clipRunOrWalk, { getLookAt: lookAtHeldToy }),
  APPROACH_PLAYER: spec(stepWanderOrApproach, 'calm', 'calm_mood', clipRunOrWalk, {
    getLookAt: lookAtHeldToy,
  }),
  HAPPY_HOP: spec(stepHappyHop, 'calm', 'happy', 'happy_hop', { lookAtPlayer: true }),
  PETTED: spec(stepPettedOrTickled, 'protected_care', 'bliss_touch', 'pet_purr', { lookAtPlayer: true }),
  TICKLED: spec(stepPettedOrTickled, 'protected_care', 'bliss_touch', 'tickle_squirm', {
    lookAtPlayer: true,
  }),
  SEEK_TREAT: spec(stepSeekTreat, 'active_gimmick', 'neutral', getSeekTreatClip, {
    getLookAt: lookAtActiveTreat,
  }),
  EATING: spec(
    stepEating,
    'protected_care',
    'eating',
    (ctx) =>
      ctx.isBrachiosaurus() && ctx.core.eatingTreatType === 'leaf_branch' ? 'neck_stretch' : 'eat_chomp',
    { getLookAt: lookAtActiveTreat },
  ),
  SNEEZING: spec(stepSneezing, 'protected_care', 'neutral', 'sneeze_puff'),
  FETCH_CHASE: spec(
    stepFetchChase,
    'active_gimmick',
    'happy',
    (ctx) => {
      const pa = ctx.core.playAction;
      if (pa.fetchFlying) return pa.fetchPhase === 'air_snatch' ? 'fish_lunge_snap' : 'fly_flap';
      if (pa.fetchPhase === 'skid_brake') return 'stalk_crouch';
      if (pa.fetchPhase === 'air_snatch') return ctx.isBrachiosaurus() ? 'neck_stretch' : 'pounce';
      return 'run';
    },
    { isFlying: (ctx) => ctx.core.playAction.fetchFlying, activePlay: true, getLookAt: lookAtBall },
  ),
  FETCH_RETURN: spec(
    stepFetchReturn,
    'active_gimmick',
    'happy',
    (ctx) => {
      const pa = ctx.core.playAction;
      if (pa.fetchPhase === 'drop_bow') return 'playful_bow';
      return pa.fetchFlying ? 'fly_flap' : 'parade_march';
    },
    { isFlying: (ctx) => ctx.core.playAction.fetchFlying, activePlay: true, lookAtPlayer: true },
  ),
  FIREFLY_STALK: spec(
    stepFireflyStalk,
    'active_gimmick',
    'fierce_stalk',
    (ctx) => (ctx.core.playAction.fireflyPhase === 'nose_stare' ? 'curious_tilt' : 'stalk_crouch'),
    { activePlay: true, getLookAt: lookAtFirefly },
  ),
  FIREFLY_POUNCE: spec(
    stepFireflyPounce,
    'active_gimmick',
    'happy',
    (ctx) =>
      ctx.core.playAction.pounceOutcome === 'whiff'
        ? ctx.isRex()
          ? 'tug_tumble'
          : 'startle_giggle'
        : 'pounce',
    { activePlay: true, getLookAt: lookAtFirefly },
  ),
  HOP_APPROACH: spec(
    stepHopApproach,
    'protected_care',
    'neutral',
    (ctx) => (ctx.core.playAction.hopCoilTimer > 0 ? 'stalk_crouch' : clipRunOrWalk(ctx)),
    { getLookAt: lookAtHopLanding },
  ),
  HOP_UP: spec(stepHopArc, 'protected_care', 'neutral', 'jump_up', { activePlay: true }),
  HOP_DOWN: spec(stepHopArc, 'protected_care', 'neutral', 'jump_down'),
  HIDE_APPROACH: spec(stepHideApproach, 'active_gimmick', 'neutral', (ctx) =>
    ctx.hide.approachPhase === 'duck_under' ? 'stalk_crouch' : ctx.nav.isRunning ? 'run' : 'walk',
  ),
  UNDER_HIDE: spec(stepUnderHide, 'active_gimmick', 'neutral', 'stalk_crouch', { lookAtPlayer: true }),
  UNDER_PEEK: spec(stepUnderPeek, 'active_gimmick', 'peek', (ctx) => ctx.hide.peekClip, {
    lookAtPlayer: true,
  }),
  HIDE_POUNCE_OUT: spec(
    stepHidePounceOut,
    'active_gimmick',
    'neutral',
    (ctx) => (ctx.hide.pounceClearedEdge ? 'pounce' : 'stalk_crouch'),
    { lookAtPlayer: true },
  ),
  TRICK: spec(
    stepTrick,
    'protected_care',
    'trick',
    (ctx) =>
      ctx.core.trickClipOverride ??
      (ctx.core.activeTrick === 'trick_serenade' ? 'happy_dance' : ctx.core.activeTrick),
    { activePlay: true, lookAtPlayer: true, getLookAt: lookAtTrick },
  ),
  SURPRISE_EMOTE: spec(
    stepSurpriseEmote,
    'protected_care',
    'happy',
    (ctx) => ctx.core.activeSurprise ?? 'wave_hello',
  ),
  AUTONOMOUS_BEAT: spec(stepAutonomousBeat, 'calm', 'neutral', getAutonomousBeatClip, {
    lookAtPlayer: true,
    getLookAt: getAutonomousBeatLookAt,
  }),
  SLEEPING: spec(stepSleeping, 'protected_care', 'neutral', 'sleep_loop'),
  BUBBLE_CHASE: spec(
    stepBubbleChase,
    'active_gimmick',
    'neutral',
    (ctx) =>
      ctx.core.bubbleChaseFlying
        ? ctx.core.playAction.bubblePteroSnap
          ? 'fish_lunge_snap'
          : 'fly_flap'
        : 'run',
    { isFlying: (ctx) => ctx.core.bubbleChaseFlying, activePlay: true, getLookAt: lookAtBubble },
  ),
  BUBBLE_POP: spec(
    stepBubblePop,
    'active_gimmick',
    'happy',
    (ctx) => {
      if (ctx.isBrachiosaurus()) return 'neck_stretch';
      if (ctx.core.bubblePopDone && ctx.core.playAction.bubbleSizeTier === 'giant') {
        return 'startle_giggle';
      }
      return ctx.isTriceratops() ? 'spar_boop' : 'pounce';
    },
    { activePlay: true, getLookAt: lookAtBubblePop },
  ),
  XYLOPHONE_APPROACH: spec(
    stepXylophoneApproach,
    'active_gimmick',
    'neutral',
    (ctx) => (ctx.core.xyloApproachFlying ? 'fly_flap' : 'walk'),
    { isFlying: (ctx) => ctx.core.xyloApproachFlying, getLookAt: lookAtXylophone },
  ),
  XYLOPHONE_PLAY: spec(stepXylophonePlay, 'active_gimmick', 'happy', 'idle', { getLookAt: lookAtXylophone }),
  GIFT_BRING: spec(
    stepGiftBring,
    'protected_care',
    'happy',
    (ctx) => (ctx.core.giftBringFlying ? 'fly_flap' : 'run'),
    { isFlying: (ctx) => ctx.core.giftBringFlying, lookAtPlayer: true },
  ),

  // Flight & Aerial states (16)
  TAKEOFF: spec(stepTakeoff, 'protected_care', 'neutral', 'takeoff', { isFlying: true, activePlay: true }),
  FLY_PATROL: spec(
    stepFlyPatrol,
    'calm',
    'neutral',
    (ctx) => (ctx.flight.flyGlideMode ? 'fly_glide' : 'fly_flap'),
    { isFlying: true, activePlay: true },
  ),
  FLY_TO_TARGET: spec(stepFlyToTarget, 'calm', 'neutral', 'fly_flap', { isFlying: true, activePlay: true }),
  LANDING: spec(stepLanding, 'protected_care', 'neutral', 'land', { isFlying: true, activePlay: true }),
  APPROACH_HAND_PERCH: spec(
    stepApproachHandPerch,
    'active_gimmick',
    'neutral',
    (ctx) => {
      const hp = ctx.flight.aerialStunt.handPhase;
      return hp === 'flare' ? 'land' : hp === 'stoop' ? 'fish_dive_stoop' : 'fly_flap';
    },
    { isFlying: true, activePlay: true, getLookAt: lookAtTargetHand },
  ),
  HAND_PERCHED: spec(stepHandPerched, 'protected_care', 'calm_mood', 'hand_perch', { lookAtPlayer: true }),
  AIR_FISH_INTERCEPT: spec(
    stepAirFishIntercept,
    'active_gimmick',
    'fierce_stalk',
    (ctx) => {
      switch (ctx.flight.fishInterceptPhase) {
        case 'takeoff_surge':
          return 'takeoff';
        case 'dive_stoop':
          return 'fish_dive_stoop';
        case 'lunge_snap':
          return 'fish_lunge_snap';
        case 'bank_pursuit':
          return 'fly_flap';
      }
    },
    {
      isFlying: true,
      activePlay: true,
      getLookAt: lookAtActiveTreat,
    },
  ),
  AIR_FISH_CELEBRATE: spec(stepAirFishCelebrate, 'protected_care', 'happy', 'fish_gulp_soar', {
    isFlying: true,
    activePlay: true,
    lookAtPlayer: true,
  }),
  THERMAL_SOAR: spec(stepThermalSoar, 'active_gimmick', 'happy', 'fly_glide', {
    isFlying: true,
    activePlay: true,
  }),
  CLAP_RECALL: spec(stepClapRecall, 'protected_care', 'neutral', 'fly_flap', {
    isFlying: true,
    activePlay: true,
    lookAtPlayer: true,
  }),
  HOOP_RUN: spec(
    stepHoopRun,
    'active_gimmick',
    'happy',
    (ctx) => (ctx.flight.hoopPhase === 'thread' ? 'fish_dive_stoop' : 'fly_flap'),
    { isFlying: true, activePlay: true, getLookAt: lookAtHoop },
  ),
  TREASURE_SWOOP: spec(
    stepTreasureSwoop,
    'active_gimmick',
    'neutral',
    (ctx) => {
      const tp = ctx.flight.aerialStunt.treasurePhase;
      return tp === 'talon_snatch' ? 'talon_snatch' : tp === 'stoop' ? 'fish_dive_stoop' : 'fly_flap';
    },
    { isFlying: true, activePlay: true, getLookAt: lookAtTreasure },
  ),
  TREASURE_RETURN: spec(stepTreasureReturn, 'active_gimmick', 'neutral', 'fly_flap', {
    isFlying: true,
    activePlay: true,
  }),
  FLY_TO_ROOST: spec(stepFlyToRoost, 'calm', 'neutral', 'fly_flap', { isFlying: true, activePlay: true }),
  HIGH_ROOSTED: spec(stepHighRoosted, 'calm', 'calm_mood', 'hand_perch', { lookAtPlayer: true }),
  FLY_TO_WALL: spec(stepFlyToWall, 'calm', 'neutral', 'fly_flap', { isFlying: true, activePlay: true }),
  WALL_CLINGING: spec(stepWallClinging, 'calm', 'neutral', 'hand_perch', { lookAtPlayer: true }),

  // Species-Exclusive Gimmick states (16)
  GROOMING_PREEN: spec(
    stepGroomingPreen,
    'protected_care',
    'bliss_touch',
    (ctx) => (ctx.isTriceratops() ? 'frill_groom' : ctx.isBrachiosaurus() ? 'neck_hug' : 'pet_purr'),
    { lookAtPlayer: true },
  ),
  SPAR_PREP: spec(stepSparPrep, 'active_gimmick', 'fierce_spar', 'spar_paw', {
    activePlay: true,
    getLookAt: lookAtSparTarget,
  }),
  SPAR_CHARGE: spec(stepSparCharge, 'active_gimmick', 'fierce_spar', 'run', {
    activePlay: true,
    getLookAt: lookAtSparTarget,
  }),
  SPAR_BOOP: spec(stepSparBoop, 'active_gimmick', 'happy', 'spar_boop', {
    activePlay: true,
    getLookAt: lookAtSparTarget,
  }),
  MELON_CHASE: spec(stepMelonChase, 'active_gimmick', 'fierce_stalk', 'run', {
    activePlay: true,
    getLookAt: lookAtMelon,
  }),
  MELON_NUDGE: spec(
    stepMelonNudge,
    'active_gimmick',
    'happy',
    (ctx) =>
      ctx.gimmick.activeMelon?.targetBlockX !== undefined && ctx.stateTimer < 0.24 ? 'spar_paw' : 'spar_boop',
    { activePlay: true, getLookAt: lookAtMelon },
  ),
  TABLE_PEEK_APPROACH: spec(stepTablePeekApproach, 'active_gimmick', 'neutral', clipRunOrWalk),
  TABLE_PEEK: spec(stepTablePeek, 'active_gimmick', 'peek', 'table_peek', { lookAtPlayer: true }),
  RING_TOSS_CHASE: spec(stepRingTossChase, 'active_gimmick', 'neutral', clipRunOrWalk, {
    getLookAt: lookAtFlowerRing,
  }),
  RING_TOSS_CATCH: spec(stepRingTossCatch, 'active_gimmick', 'happy', (ctx) =>
    ctx.gimmick.ringShakeSent ? 'silly_wiggle' : 'ring_catch',
  ),
  NECK_HUG: spec(stepNeckHug, 'protected_care', 'bliss_touch', 'neck_hug', { lookAtPlayer: true }),
  STOMP_DANCE: spec(stepStompDance, 'protected_care', 'happy', 'stomp_dance', { lookAtPlayer: true }),
  TUG_APPROACH: spec(
    stepTugApproach,
    'active_gimmick',
    'tug_approach',
    (ctx) => (ctx.tug.stalkPhase ? 'stalk_crouch' : 'run'),
    { activePlay: true, getLookAt: lookAtTugRope },
  ),
  TUG_PULL: spec(
    stepTugPull,
    'active_gimmick',
    'tug_pull',
    (ctx) => (ctx.isRex() ? 'tug_pull' : ctx.isTriceratops() ? 'spar_paw' : 'stalk_crouch'),
    { activePlay: true, getLookAt: lookAtTugPull },
  ),
  TUG_TUMBLE: spec(
    stepTugTumble,
    'active_gimmick',
    'neutral',
    (ctx) => (ctx.isRex() ? 'tug_tumble' : 'happy_hop'),
    { activePlay: true, lookAtPlayer: true },
  ),
  TUG_RETURN: spec(stepTugReturn, 'active_gimmick', 'happy', 'walk', {
    activePlay: true,
    lookAtPlayer: true,
  }),

  // Winter Snowball & Snowman states (5)
  SNOW_CHASE: spec(stepSnowChase, 'active_gimmick', 'neutral', 'run', { getLookAt: lookAtSnowball }),
  SNOW_REACT: spec(stepSnowReact, 'active_gimmick', 'snow_react', clipSnowReact),
  SNOW_BOMBER_SWOOP: spec(stepSnowBomberSwoop, 'active_gimmick', 'neutral', 'fly_flap', {
    isFlying: true,
    activePlay: true,
    getLookAt: lookAtSnowball,
  }),
  SNOW_BOMBER_FLY: spec(stepSnowBomberFly, 'active_gimmick', 'neutral', 'fly_flap', {
    isFlying: true,
    activePlay: true,
  }),
  SNOWMAN_SMASH: spec(stepSnowmanSmash, 'active_gimmick', 'snowman_smash', clipSnowmanSmash, {
    isFlying: (ctx) => ctx.winter.snowmanSmashFlying,
    getLookAt: lookAtSnowmanSmash,
  }),

  // Multi-Dino Playdate states (12)
  BUDDY_GREET: spec(stepBuddyGreet, 'light_social', 'happy', (ctx) => ctx.playdate.clip, {
    getLookAt: lookAtBuddyTarget,
  }),
  BUDDY_PLAY: spec(stepBuddyPlay, 'light_social', 'happy', 'run', {
    activePlay: true,
    getLookAt: lookAtBuddyOptional,
  }),
  BUDDY_SPAR: spec(stepBuddySpar, 'coordinated_playdate', 'fierce_spar', clipBuddySpar, {
    activePlay: true,
    getLookAt: lookAtBuddyTarget,
  }),
  BUDDY_FLYBY: spec(
    stepBuddyFlyby,
    'coordinated_playdate',
    'neutral',
    (ctx) => (ctx.playdate.flybyPassedOver ? 'fly_glide' : 'fish_dive_stoop'),
    { isFlying: true, activePlay: true },
  ),
  BUDDY_CHEER: spec(stepBuddyCheer, 'light_social', 'happy', (ctx) => ctx.playdate.cheerClip, {
    getLookAt: lookAtBuddyTarget,
  }),
  BUDDY_PARADE: spec(
    stepBuddyParade,
    'light_social',
    'neutral',
    (ctx) => (ctx.playdate.paradeFlying ? 'parade_march' : ctx.nav.isRunning ? 'run' : 'parade_march'),
    { isFlying: (ctx) => ctx.playdate.paradeFlying, activePlay: true },
  ),
  BUDDY_GATHER_POSE: spec(stepBuddyGatherPose, 'coordinated_playdate', 'happy', clipBuddyGatherPose, {
    isFlying: (ctx) => ctx.playdate.gatherFlying,
    activePlay: true,
    lookAtPlayer: true,
  }),
  BUDDY_PASS: spec(stepBuddyPass, 'coordinated_playdate', 'happy', 'pass_toss', {
    activePlay: true,
    getLookAt: lookAtBuddyTarget,
  }),
  BUDDY_CUDDLE_JOIN: spec(
    stepBuddyCuddleJoin,
    'light_social',
    'happy',
    (ctx) => (ctx.playdate.cuddleArrived ? 'cuddle_nuzzle' : 'walk'),
    { getLookAt: lookAtBuddyTarget },
  ),
  BUDDY_BAND_JAM: spec(stepBuddyBandJam, 'coordinated_playdate', 'happy', clipBuddyBandJam, {
    isFlying: (ctx) => ctx.playdate.bandFlying,
    activePlay: true,
    lookAtPlayer: true,
  }),
  BUDDY_SKY_BOOP: spec(stepBuddySkyBoop, 'coordinated_playdate', 'happy', clipBuddySkyBoop, {
    isFlying: (ctx) => ctx.playdate.skyBoopFlying,
    activePlay: true,
    getLookAt: lookAtBuddyTarget,
  }),
  BUDDY_FAREWELL: spec(stepBuddyFarewell, 'coordinated_playdate', 'happy', 'wave_hello', {
    lookAtPlayer: true,
  }),
};

/** Derived O(1) priority lookup — single source of truth from `STATE_SPECS`. */
export const BRAIN_STATE_PRIORITY: Readonly<Record<BrainState, BrainStateTier>> = Object.fromEntries(
  (Object.keys(STATE_SPECS) as BrainState[]).map((state) => [state, STATE_SPECS[state].tier]),
) as Record<BrainState, BrainStateTier>;

/** Derived O(1) facial morph profile lookup — single source of truth from `STATE_SPECS`. */
export const BRAIN_STATE_MORPH_PROFILE: Readonly<Record<BrainState, StateMorphProfile>> = Object.fromEntries(
  (Object.keys(STATE_SPECS) as BrainState[]).map((state) => [state, STATE_SPECS[state].morphProfile]),
) as Record<BrainState, StateMorphProfile>;

export function isFlyingStateForBrain(ctx: BrainContext): boolean {
  const f = STATE_SPECS[ctx.state].isFlying;
  return typeof f === 'function' ? f(ctx) : f;
}

export function isActivePlayStateForBrain(ctx: BrainContext): boolean {
  return STATE_SPECS[ctx.state].activePlay || isFlyingStateForBrain(ctx);
}

export function getActiveClipForBrain(ctx: BrainContext): DinoClipName {
  return STATE_SPECS[ctx.state].getClip(ctx);
}

export function getLookAtForBrain(ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null {
  const fn = STATE_SPECS[ctx.state].getLookAt;
  return fn ? fn(ctx, out) : null;
}

// ----------------------------------------------------------------------------
// Compile-time exhaustive Gimmick Teardown Registry
// ----------------------------------------------------------------------------

const EMPTY_HOOPS: readonly [] = [];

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
    ctx.flight.activeHoops = EMPTY_HOOPS;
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
  treat: ['SEEK_TREAT', 'AIR_FISH_INTERCEPT', 'AIR_FISH_CELEBRATE'],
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
