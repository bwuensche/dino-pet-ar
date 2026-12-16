import { getSpeciesConfig } from '../domain/species.ts';
import type { BubbleTarget } from '../sims/bubbleSim.ts';
import { getPersonalityQuirk, getProxemicOrbitRadius } from '../domain/bondingV3.ts';
import { getPendingMilestone, isGiftBringerUnlocked } from '../domain/bondProgression.ts';
import { getPetScale, TRICK_CATALOG, type TrickId } from '../domain/petState.ts';
import {
  clampToHopSurface,
  clampToPlayArea,
  findFloorPath,
  findFloorPathDetailed,
  findHighRoostAt,
  findHopSurfaceAt,
  findNearestWallCling,
  findTargetHopSurface,
  getHideoutById,
  getHopSurfaceById,
  getNestFrontEntryPoint,
  NEST_CUSHION_Y_OFFSET,
  nearestLaunchPoint,
  pickHideoutEntryFacing,
  pickNearestHideoutEntry,
  resolveBrachioSurfaceEdgeGoal,
  sampleHopSurfacePoint,
  sampleWanderPoint,
  stepFloorSafe,
  type HideoutSpot,
  type RoomPlayArea,
  type Vec2,
} from '../navigation/roomGraph.ts';
import { emitFullTummyDecline, grantBond, recordPlayerTouchContact } from './bondAndThoughts.ts';
import { recordMindEvent, stepSpicyPepperCaution, tryStartAutonomousMindActivity } from './mindHandlers.ts';
import {
  beginNestHopIn,
  beginNestHopOut,
  beginParabolicJump,
  clampToCurrentSurface,
  emitTargetUnreachable,
  faceToward,
  flyToward3D,
  followPath,
  getCurrentSupportY,
  getDinoOverheadCeilingY,
  initiateHopDown,
  isBallIgnored,
  isInsideNestBed,
  isNapTargetInsideNest,
  isTreatIgnored,
  resetStuckTracker,
  sampleFlightPointInto,
  shouldHopDownForTarget,
  shouldReplanToward,
  startTakeoff,
} from './locomotion.ts';
import {
  ALLOW_FROM_HAND_PERCH,
  getTreatEatingSpec,
  ONE_SHOT_STATE_DURATIONS,
  SLOW_CHEW_ANIM_SCALE,
  SURPRISE_EMOTE_CATALOG,
  SURPRISE_EMOTE_TIMING,
  type BallStimulus,
  type BrainContext,
  type BrainState,
  type FireflyStimulus,
  type GroomZone,
  type PetZone,
  type StateStepFn,
  type SurpriseEmoteId,
  type TreatStimulus,
  type TreatType,
  type WelcomeGiftKind,
  type WorldPoint3,
  type XylophoneStimulus,
} from './types.ts';

// Module-level scratch & constants (zero-GC hot loops)
const SCRATCH_CORE_PT: WorldPoint3 = { x: 0, y: 0, z: 0 };
const XYLOPHONE_PATTERNS: readonly (readonly number[])[] = [
  [0, 2, 4, 5, 4, 2],
  [0, 1, 2, 4, 2, 5],
  [5, 4, 2, 1, 0, 2],
];

// ============================================================================
// Core Interaction & Stimulus Commands
// ============================================================================

function advanceCareBout(
  ctx: BrainContext,
  dt: number,
  strokeTravelM: number,
  xp: number,
  category: 'pet' | 'groom',
): boolean {
  const b = ctx.bond;
  b.petBoutSec += dt;
  b.petBoutTravelM += strokeTravelM;
  b.petBoutIdleDecay = 4.5;
  if ((b.petBoutSec >= 0.55 && b.petBoutTravelM >= 0.08) || b.petBoutSec >= 0.75) {
    b.petBoutSec = 0;
    b.petBoutTravelM = 0;
    grantBond(ctx, xp, category, { milestoneTrigger: 'first_trust_touch' });
    return true;
  }
  return false;
}

export function applyPetting(
  ctx: BrainContext,
  zone: PetZone,
  dt: number,
  strokeTravelM = 0,
  touchWorldPos?: Readonly<WorldPoint3>,
): void {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.isFlyingState()) return;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING' || ctx.state === 'FIREFLY_POUNCE') return;

  if (ctx.state === 'UNDER_HIDE' || ctx.state === 'UNDER_PEEK') {
    ctx.triggerPeekabooPounceOut();
    return;
  }

  if (ctx.state === 'TABLE_PEEK') {
    ctx.celebrateHop();
    return;
  }

  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const safeTravelM = Number.isFinite(strokeTravelM) && strokeTravelM > 0 ? strokeTravelM : 0;
  recordPlayerTouchContact(ctx, zone, Math.min(1, 0.55 + safeTravelM * 4), touchWorldPos);

  const c = ctx.core;
  const b = ctx.bond;
  const p = ctx.playdate;

  if (ctx.state === 'SLEEPING') {
    b.restPresenceSec += safeDt * 1.5;
    ctx.moods.affection = Math.min(1, ctx.moods.affection + safeDt * 0.18);
    advanceCareBout(ctx, safeDt, safeTravelM, 12, 'pet');
    c.petFeedbackCooldown -= safeDt;
    if (c.petFeedbackCooldown <= 0) {
      c.petFeedbackCooldown = 1.2;
      ctx.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
    }
    if (!b.restAwardedThisNap && b.restPresenceSec >= 5.0) {
      b.restAwardedThisNap = true;
      grantBond(ctx, 16, 'rest', { milestoneTrigger: 'first_cozy_huddle' });
    }
    return;
  }

  c.wantNap = false;

  const isPteroGroom = ctx.isFlyingSpecies() && (zone === 'crest' || zone === 'wing');
  const isTrikeGroom = ctx.isTriceratops() && (zone === 'frill' || zone === 'horns');
  const isBrachioGroom = ctx.isBrachiosaurus() && (zone === 'dome' || zone === 'long_neck');
  if (isPteroGroom || isTrikeGroom || isBrachioGroom) {
    const groomZone: GroomZone = zone;
    c.petHoldTimer = Math.max(c.petHoldTimer, 0.9);
    ctx.gimmick.activeGroomZone = groomZone;
    if (ctx.state !== 'GROOMING_PREEN') {
      ctx.state = 'GROOMING_PREEN';
      ctx.stateTimer = 0;
      ctx.nav.pathQueue = [];
      ctx.nav.pendingHopTarget = null;
      c.petFeedbackCooldown = 0;
      b.triggeredGroomActive = false;
      b.triggeredGroomAwarded = false;
    }
    ctx.moods.affection = Math.min(1, ctx.moods.affection + safeDt * 0.32);
    ctx.moods.sleepiness = Math.max(0.05, ctx.moods.sleepiness - safeDt * 0.1);
    if (advanceCareBout(ctx, safeDt, safeTravelM, 14, 'groom')) {
      b.triggeredGroomAwarded = true;
    }
    c.petFeedbackCooldown -= safeDt;
    if (c.petFeedbackCooldown <= 0) {
      c.petFeedbackCooldown = 0.7;
      ctx.pendingEvents.push({ type: 'groom_preen', zone: groomZone });
    }
    ctx.updateSlowPetLullaby(safeDt, safeTravelM);
    return;
  }

  ctx.gimmick.activeGroomZone = null;
  b.triggeredGroomActive = false;
  b.triggeredGroomAwarded = false;
  c.petHoldTimer = 0.65;
  const nextState: BrainState = zone === 'belly' ? 'TICKLED' : 'PETTED';
  if (ctx.state !== nextState) {
    ctx.state = nextState;
    ctx.stateTimer = 0;
    ctx.nav.pathQueue = [];
    ctx.nav.pendingHopTarget = null;
    c.petFeedbackCooldown = 0;
  }

  ctx.moods.affection = Math.min(1, ctx.moods.affection + safeDt * 0.25);
  ctx.moods.sleepiness = Math.max(0.05, ctx.moods.sleepiness - safeDt * 0.1);
  if (zone === 'belly') {
    p.slowPetSec = Math.max(0, p.slowPetSec - safeDt * 1.4);
    if (p.fastTickleCooldown <= 0) {
      p.fastTickleSec += safeDt;
      if (p.fastTickleSec >= 0.85) {
        p.fastTickleSec = 0;
        p.fastTickleCooldown = 6.5;
        ctx.pendingEvents.push({
          type: 'fast_tickle_giggle',
          x: ctx.x,
          y: ctx.y + 0.26 * getPetScale(ctx.profile),
          z: ctx.z,
        });
      }
    }
  } else {
    ctx.updateSlowPetLullaby(safeDt, safeTravelM);
  }

  advanceCareBout(ctx, safeDt, safeTravelM, 12, 'pet');

  c.petFeedbackCooldown -= safeDt;
  if (c.petFeedbackCooldown <= 0) {
    c.petFeedbackCooldown = zone === 'belly' ? 0.6 : 0.72;
    if (zone === 'belly') {
      ctx.pendingEvents.push({ type: 'tickle_giggle' });
    } else {
      ctx.pendingEvents.push({ type: 'pet_purr', zone });
    }
  }
}

export function registerQuickPat(ctx: BrainContext, zone: PetZone = 'head'): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.isFlyingState()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING' || ctx.state === 'FIREFLY_POUNCE') return false;
  if (ctx.state === 'UNDER_HIDE' || ctx.state === 'UNDER_PEEK') return false;
  const prevEvents = ctx.pendingEvents.length;
  applyPetting(ctx, zone, 0.28, 0.05);
  for (let i = prevEvents; i < ctx.pendingEvents.length; i++) {
    const t = ctx.pendingEvents[i].type;
    if (t === 'bond_xp_gained' || t === 'happy_satiated' || t === 'thought_fulfilled') return true;
  }
  return false;
}

export function setTreatStimulus(ctx: BrainContext, treat: TreatStimulus | null): void {
  const c = ctx.core;
  const f = ctx.flight;
  const nowHeld = Boolean(treat?.held);
  if (nowHeld && !c.treatWasHeld) {
    c.treatHoldGrace = 0.4;
  }
  c.treatWasHeld = nowHeld;
  if (!treat || treat.held || !isTreatIgnored(ctx, treat)) {
    if (!treat || treat.held || (ctx.nav.ignoredTreatPos && !isTreatIgnored(ctx, treat))) {
      ctx.nav.ignoredTreatPos = null;
    }
  }
  if (isTreatIgnored(ctx, treat)) {
    c.activeTreat = null;
    return;
  }
  c.activeTreat = treat;
  if (!treat) {
    c.waitingForHeldTreat = false;
    f.seekingAirTreat = false;
    if (ctx.state === 'SEEK_TREAT' || ctx.state === 'AIR_FISH_INTERCEPT') {
      ctx.state = ctx.isFlyingSpecies() && ctx.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
      ctx.stateTimer = 0;
      ctx.nav.pathQueue = [];
    }
    return;
  }
  if (
    treat &&
    ctx.canEnterStimulus('treat', ALLOW_FROM_HAND_PERCH) &&
    (treat.held || ctx.nav.treatGiveUpCooldown <= 0)
  ) {
    c.wantNap = false;
    if (c.carryingBall) {
      ctx.dropBallHere();
    }
    if (ctx.isFlyingSpecies() && treat.type === 'fish' && treat.airborne && !treat.held) {
      if (ctx.state !== 'AIR_FISH_INTERCEPT') {
        const wasAirborne = ctx.isFlyingState() && !f.perchedOnHand;
        if (f.perchedOnHand) {
          f.perchedOnHand = false;
          f.perchedHandSide = null;
          f.handPerchCooldown = 1.6;
          ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
        }
        ctx.nav.currentSurfaceId = null;
        f.currentRoostId = null;
        f.activeWallCling = null;
        ctx.nav.pathQueue = [];
        ctx.nav.pendingHopTarget = null;
        f.seekingAirTreat = false;
        c.waitingForHeldTreat = false;
        f.boomerangPending = false;

        // Classify situational aerial maneuver from live 3D geometry!
        const dx = treat.x - ctx.x;
        const dy = treat.y - (ctx.y + 0.14);
        const dz = treat.z - ctx.z;
        const dist3 = Math.hypot(dx, dy, dz);
        f.fishInterceptStartY = ctx.y;
        f.fishDiveWhooshSent = false;
        f.fishCelebrateRollTimer = -1;
        // Natural bank-curve sign aligned with the turn direction from current heading
        const fwdX = Math.sin(ctx.yaw);
        const fwdZ = Math.cos(ctx.yaw);
        const crossY = fwdX * dz - fwdZ * dx;
        f.fishCurveSign = crossY >= 0 ? 1 : -1;

        if (wasAirborne && dist3 <= 0.66) {
          f.fishCatchStyle = 'hover_snatch';
          f.fishInterceptPhase = 'lunge_snap';
        } else if (wasAirborne && ctx.y > treat.y + 0.16) {
          f.fishCatchStyle = 'dive_stoop';
          f.fishInterceptPhase = 'dive_stoop';
        } else if (!wasAirborne || ctx.y < treat.y - 0.14) {
          f.fishCatchStyle = 'sky_leap';
          f.fishInterceptPhase = wasAirborne ? 'bank_pursuit' : 'takeoff_surge';
        } else {
          f.fishCatchStyle = 'bank_swoop';
          f.fishInterceptPhase = 'bank_pursuit';
        }

        ctx.state = 'AIR_FISH_INTERCEPT';
        ctx.stateTimer = 0;
        ctx.clipNonce += 1;
        resetStuckTracker(ctx);
        f.flapSoundTimer = 0.04;
        ctx.pendingEvents.push({ type: 'wing_flap', intensity: 1.0 });
        ctx.pendingEvents.push({ type: 'chirp', energy: 0.98 });
      }
      return;
    }
    if (f.perchedOnHand) {
      return;
    }
    // Gracefully pounce out from under a table before chasing a newly dropped treat so we never
    // run floor A* starting inside a solid table obstacle!
    if (ctx.state === 'UNDER_HIDE' || ctx.state === 'UNDER_PEEK') {
      triggerPeekabooPounceOut(ctx);
      return;
    }
    if (ctx.state === 'HIDE_POUNCE_OUT') {
      return;
    }
    if (ctx.state !== 'SEEK_TREAT' && ctx.state !== 'HOP_APPROACH' && ctx.state !== 'AIR_FISH_INTERCEPT') {
      ctx.state = 'SEEK_TREAT';
      ctx.stateTimer = 0;
      c.waitingForHeldTreat = false;
      resetStuckTracker(ctx);
    }
  }
}

export function setBallStimulus(ctx: BrainContext, ball: BallStimulus | null): void {
  const c = ctx.core;
  const f = ctx.flight;
  if (!ball || !ball.active || ball.carried || !isBallIgnored(ctx, ball)) {
    if (!ball || !ball.active || ball.carried || (ctx.nav.ignoredBallPos && !isBallIgnored(ctx, ball))) {
      ctx.nav.ignoredBallPos = null;
    }
  }
  if (isBallIgnored(ctx, ball)) {
    c.activeBall = null;
    return;
  }
  c.activeBall = ball;
  if (!ball || !ball.active) {
    c.carryingBall = false;
    c.playAction.fetchPhase = 'chase';
    c.playAction.fetchFlying = false;
    c.playAction.fetchDropDone = false;
    if (ctx.state === 'FETCH_CHASE' || ctx.state === 'FETCH_RETURN') {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
      resetStuckTracker(ctx);
    }
    return;
  }

  if (
    !ball.carried &&
    !c.carryingBall &&
    c.ballDropCooldown <= 0 &&
    ctx.canEnterStimulus('play_toy', ALLOW_FROM_HAND_PERCH)
  ) {
    if (f.perchedOnHand) {
      f.perchedOnHand = false;
      f.perchedHandSide = null;
      f.handPerchCooldown = 2.0;
      ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
    }
    c.wantNap = false;
    c.playAction.fetchPhase = 'chase';
    c.playAction.fetchTimer = 0;
    c.playAction.fetchFlying = false;
    c.playAction.fetchDropDone = false;
    ctx.state = 'FETCH_CHASE';
    ctx.stateTimer = 0;
    resetStuckTracker(ctx);
  }
}

export function setFireflyStimulus(ctx: BrainContext, firefly: FireflyStimulus | null): void {
  const c = ctx.core;
  c.activeFirefly = firefly;
  if (!firefly || !firefly.active) {
    c.playAction.fireflyPhase = 'stalk';
    if (ctx.state === 'FIREFLY_STALK') {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }

  if (ctx.nav.fireflyGiveUpCooldown <= 0 && ctx.canEnterStimulus('play_toy') && !ctx.flight.perchedOnHand) {
    c.wantNap = false;
    if (ctx.state !== 'FIREFLY_STALK') {
      c.playAction.fireflyPhase = 'stalk';
      c.playAction.pounceOutcome = 'pounce';
      c.playAction.whiffChecked = false;
      ctx.state = 'FIREFLY_STALK';
      ctx.stateTimer = 0;
    }
  }
}

export function setBubbleStimulus(ctx: BrainContext, target: BubbleTarget | null): void {
  const c = ctx.core;
  const safeTarget = target && target.spawnedBy === ctx.profile.speciesId ? null : target;
  c.activeBubble = safeTarget;
  if (!safeTarget) {
    if (ctx.state === 'BUBBLE_CHASE') {
      ctx.state = ctx.isFlyingSpecies() && ctx.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
      ctx.stateTimer = 0;
      ctx.nav.pathQueue = [];
    }
    return;
  }
  if (ctx.nav.bubbleGiveUpCooldown > 0 || !ctx.canEnterStimulus('ambient')) return;

  c.wantNap = false;
  if (ctx.isFlyingSpecies()) {
    c.bubbleChaseFlying = true;
    if (ctx.isFlyingState()) {
      ctx.state = 'BUBBLE_CHASE';
      ctx.stateTimer = 0;
    } else {
      startTakeoff(ctx, 'BUBBLE_CHASE');
    }
    return;
  }

  c.bubbleChaseFlying = false;
  ctx.state = 'BUBBLE_CHASE';
  ctx.stateTimer = 0;
  ctx.nav.repathTimer = 0;
}

export function hopToSurface(
  ctx: BrainContext,
  area: RoomPlayArea,
  surfaceId: string,
  desiredLanding?: Vec2,
  onLanded?: (() => void) | null,
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.isBrachiosaurus()) {
    return ctx.peekOverTableOrCouch(area, { x: ctx.x, z: ctx.z + 1.0 }, surfaceId);
  }
  const surface = getHopSurfaceById(area, surfaceId);
  if (!surface || surface.launchPoints.length === 0) return false;

  const landing = desiredLanding
    ? clampToHopSurface(surface, desiredLanding.x, desiredLanding.z)
    : sampleHopSurfacePoint(surface, ctx.rng);

  if (ctx.isFlyingSpecies()) {
    const f = ctx.flight;
    if (f.perchedOnHand) {
      f.perchedOnHand = false;
      f.perchedHandSide = null;
      f.handPerchCooldown = 1.6;
      ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
    }
    f.flyTarget.x = landing.x;
    f.flyTarget.y = surface.surfaceY;
    f.flyTarget.z = landing.z;
    f.flyDestinationSurfaceId = surface.id;
    if (ctx.isFlyingState()) {
      ctx.state = 'FLY_TO_TARGET';
      ctx.stateTimer = 0;
    } else {
      startTakeoff(ctx, 'FLY_TO_TARGET');
    }
    return true;
  }

  if (ctx.nav.currentSurfaceId === surface.id) {
    ctx.nav.pathQueue = [landing];
    ctx.nav.isRunning = false;
    ctx.state = 'APPROACH_PLAYER';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.7 });
    return true;
  }

  if (ctx.nav.currentSurfaceId !== null) {
    initiateHopDown(ctx, area, () => {
      hopToSurface(ctx, area, surfaceId, landing, onLanded);
    });
    return true;
  }

  const launch = nearestLaunchPoint(surface, ctx.x, ctx.z);
  ctx.nav.pendingHopTarget = {
    surfaceId: surface.id,
    launchPoint: launch,
    landingPoint: landing,
  };
  ctx.nav.hopLandingAction = onLanded ?? null;
  ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, launch.x, launch.z);
  ctx.nav.isRunning = Math.hypot(launch.x - ctx.x, launch.z - ctx.z) > 0.9;
  ctx.core.playAction.hopCoilTimer = 0;
  ctx.state = 'HOP_APPROACH';
  ctx.stateTimer = 0;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.85 });
  return true;
}

export function toggleNap(ctx: BrainContext, area?: RoomPlayArea): void {
  if (!ctx.isHatchedAndReady()) return;
  const c = ctx.core;
  const f = ctx.flight;
  const g = ctx.gimmick;
  const t = ctx.tug;
  const w = ctx.winter;
  const p = ctx.playdate;

  if (ctx.isMidJump()) {
    c.wantNap = true;
    ctx.nav.hopLandingAction = () => {
      toggleNap(ctx, area);
    };
    return;
  }
  if (ctx.state === 'SLEEPING') {
    c.wantNap = false;
    c.activeTrick = 'yawn_stretch';
    c.activeTrickDuration = 1.92;
    ctx.clipNonce += 1;
    ctx.state = 'TRICK';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'trick_start', trick: 'yawn_stretch' });
    return;
  }
  const wasUnderTable = ctx.state === 'UNDER_HIDE' || ctx.state === 'UNDER_PEEK';
  c.wantNap = true;
  c.activeFirefly = null;
  c.activeTreat = null;
  c.waitingForHeldTreat = false;
  f.seekingAirTreat = false;
  c.activeBall = null;
  f.activeThermal = null;
  f.activeHoops = [];
  f.activeTreasure = null;
  g.activeMelon = null;
  g.activeFlowerRing = null;
  t.activeTugRope = null;
  t.carryingTugRope = false;
  t.isBuddyPull = false;
  c.activeXylophone = null;
  c.activeBubble = null;
  w.activeSnowball = null;
  w.activeSnowman = null;
  if (!wasUnderTable) {
    ctx.hide.activeHideoutId = null;
  }
  f.carryingTreasure = false;
  w.carryingSnowballInTalons = false;
  f.boomerangPending = false;
  c.bubbleChaseFlying = false;
  c.xyloApproachFlying = false;
  w.snowmanSmashFlying = false;
  p.delayedReaction = null;
  p.chorusPendingTrick = null;
  ctx.nav.pendingHopTarget = null;
  ctx.nav.hopLandingAction = null;
  if (c.carryingBall) ctx.dropBallHere();
  resetStuckTracker(ctx);

  if (wasUnderTable) {
    triggerPeekabooPounceOut(ctx, area);
    return;
  }

  const targetX = ctx.nav.nestX + p.napOffsetX;
  const targetZ = ctx.nav.nestZ + p.napOffsetZ;
  const napInBowl = isNapTargetInsideNest(ctx, area);
  const resolveGroundNapGoal = (a?: RoomPlayArea): Vec2 => {
    if (!a) return { x: targetX, z: targetZ };
    if (napInBowl && a.nestZone) {
      return getNestFrontEntryPoint(a, a.nestZone, 0.06);
    }
    return clampToPlayArea(a, targetX, targetZ);
  };

  if (
    ctx.isFlyingSpecies() &&
    (ctx.isFlyingState() ||
      f.perchedOnHand ||
      ctx.state === 'WALL_CLINGING' ||
      f.currentRoostId !== null ||
      ctx.nav.currentSurfaceId !== null)
  ) {
    if (f.perchedOnHand) {
      f.perchedOnHand = false;
      f.perchedHandSide = null;
      f.handPerchCooldown = 2.0;
      ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
    }
    f.currentRoostId = null;
    f.activeWallCling = null;
    ctx.nav.currentSurfaceId = null;
    ctx.nav.pathQueue = [];
    const flyGoal = !napInBowl && area ? clampToPlayArea(area, targetX, targetZ) : { x: targetX, z: targetZ };
    f.flyTarget.x = flyGoal.x;
    f.flyTarget.y = area ? area.floorY + (napInBowl ? NEST_CUSHION_Y_OFFSET : 0) : ctx.y;
    f.flyTarget.z = flyGoal.z;
    f.flyDestinationSurfaceId = null;
    if (ctx.isFlyingState()) {
      f.landToHand = false;
      ctx.state = 'FLY_TO_TARGET';
      ctx.stateTimer = 0;
    } else {
      startTakeoff(ctx, 'FLY_TO_TARGET');
    }
    return;
  }

  if (ctx.nav.currentSurfaceId !== null && area) {
    initiateHopDown(ctx, area, () => {
      c.wantNap = true;
      const goal = resolveGroundNapGoal(area);
      ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, goal.x, goal.z);
      ctx.nav.isRunning = false;
      ctx.state = 'WANDER';
      ctx.stateTimer = 0;
    });
    return;
  }

  if (napInBowl && Math.hypot(ctx.x - targetX, ctx.z - targetZ) <= 0.24) {
    c.wantNap = false;
    ctx.nav.pathQueue = [];
    ctx.nav.isRunning = false;
    if (area) ctx.y = area.floorY + NEST_CUSHION_Y_OFFSET;
    ctx.state = 'SLEEPING';
    ctx.stateTimer = 0;
    c.zzzTimer = 0.8;
    return;
  }

  const groundGoal = resolveGroundNapGoal(area);
  ctx.nav.pathQueue = area ? findFloorPath(area, ctx.x, ctx.z, groundGoal.x, groundGoal.z) : [groundGoal];
  ctx.nav.isRunning = false;
  ctx.state = 'WANDER';
  ctx.stateTimer = 0;
}

export function reactToNestInteraction(
  ctx: BrainContext,
  kind: 'bloom' | 'melody' | 'pond_peek' | 'blossom_sneeze',
  area?: RoomPlayArea,
): void {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.state === 'SLEEPING') return;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING' || ctx.state === 'FETCH_CHASE') return;
  const c = ctx.core;

  switch (kind) {
    case 'melody':
      if (ctx.isFlyingState() || ctx.state === 'WALL_CLINGING') {
        ctx.pendingEvents.push({ type: 'chirp', energy: 0.95 });
        return;
      }
      c.activeTrick = 'happy_dance';
      c.activeTrickDuration = 1.9;
      ctx.clipNonce += 1;
      ctx.state = 'TRICK';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'trick_start', trick: 'happy_dance' });
      return;
    case 'blossom_sneeze':
      if (ctx.isFlyingState() || ctx.state === 'WALL_CLINGING') return;
      ctx.clipNonce += 1;
      ctx.state = 'SNEEZING';
      ctx.stateTimer = 0;
      c.sneezeInhaled = false;
      c.sneezeBlasted = false;
      return;
    case 'pond_peek': {
      const rawX = ctx.nav.nestX + 0.48;
      const rawZ = ctx.nav.nestZ + 0.36;
      const pt = area ? clampToPlayArea(area, rawX, rawZ) : { x: rawX, z: rawZ };
      const dist = Math.hypot(pt.x - ctx.x, pt.z - ctx.z);
      if (dist <= 0.42 || ctx.isFlyingState() || ctx.nav.currentSurfaceId !== null) {
        if (!ctx.isFlyingState()) {
          c.activeTrick = 'curious_tilt';
          c.activeTrickDuration = 1.35;
          ctx.clipNonce += 1;
          ctx.state = 'TRICK';
          ctx.stateTimer = 0;
          ctx.pendingEvents.push({ type: 'trick_start', trick: 'curious_tilt' });
        }
        return;
      }
      ctx.nav.approachGoalPos = { x: pt.x, z: pt.z };
      ctx.nav.pathQueue = area ? findFloorPath(area, ctx.x, ctx.z, pt.x, pt.z) : [{ x: pt.x, z: pt.z }];
      ctx.nav.isRunning = false;
      ctx.state = 'APPROACH_PLAYER';
      ctx.stateTimer = 0;
      return;
    }
    case 'bloom': {
      const distToNest = Math.hypot(ctx.nav.nestX - ctx.x, ctx.nav.nestZ - ctx.z);
      if (distToNest <= 0.78 || ctx.isFlyingState() || ctx.nav.currentSurfaceId !== null) {
        ctx.celebrateHop(false);
        return;
      }
      const ang = Math.atan2(ctx.z - ctx.nav.nestZ, ctx.x - ctx.nav.nestX);
      const rawGoalX = ctx.nav.nestX + Math.cos(ang) * 0.56;
      const rawGoalZ = ctx.nav.nestZ + Math.sin(ang) * 0.56;
      const goal = area ? clampToPlayArea(area, rawGoalX, rawGoalZ) : { x: rawGoalX, z: rawGoalZ };
      ctx.nav.approachGoalPos = { x: goal.x, z: goal.z };
      ctx.nav.pathQueue = area
        ? findFloorPath(area, ctx.x, ctx.z, goal.x, goal.z)
        : [{ x: goal.x, z: goal.z }];
      ctx.nav.isRunning = true;
      ctx.state = 'APPROACH_PLAYER';
      ctx.stateTimer = 0;
      return;
    }
  }
}

export function hideUnderTable(
  ctx: BrainContext,
  area: RoomPlayArea,
  playerPos: Vec2,
  hideoutId?: string,
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.isFlyingSpecies()) return false;
  if (ctx.isBrachiosaurus()) {
    return ctx.peekOverTableOrCouch(area, playerPos);
  }
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING') return false;

  if (ctx.state === 'UNDER_HIDE' || ctx.state === 'UNDER_PEEK') {
    triggerPeekabooPounceOut(ctx, area);
    return true;
  }

  const hideouts = area.hideouts ?? [];
  if (hideouts.length === 0) return false;

  let target: HideoutSpot | null = hideoutId ? getHideoutById(area, hideoutId) : null;
  if (!target) {
    let bestDist = Infinity;
    for (const h of hideouts) {
      const d = Math.hypot(h.hideX - ctx.x, h.hideZ - ctx.z);
      if (d < bestDist) {
        bestDist = d;
        target = h;
      }
    }
  }
  if (!target || target.entryPoints.length === 0) return false;

  ctx.core.wantNap = false;
  if (ctx.nav.currentSurfaceId !== null) {
    const targetId = target.id;
    initiateHopDown(ctx, area, () => {
      hideUnderTable(ctx, area, playerPos, targetId);
    });
    return true;
  }

  const entry = pickNearestHideoutEntry(target, ctx.x, ctx.z);
  const h = ctx.hide;
  h.activeHideoutId = target.id;
  h.entryOut.x = entry.outX;
  h.entryOut.z = entry.outZ;
  h.peekPos.x = entry.peekX;
  h.peekPos.z = entry.peekZ;
  h.spotPos.x = target.hideX;
  h.spotPos.z = target.hideZ;
  h.approachPhase = 'to_entry';
  ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, entry.outX, entry.outZ);
  ctx.nav.isRunning = Math.hypot(entry.outX - ctx.x, entry.outZ - ctx.z) > 0.75;
  ctx.state = 'HIDE_APPROACH';
  ctx.stateTimer = 0;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.78 });
  return true;
}

export function triggerPeekabooPounceOut(ctx: BrainContext, area?: RoomPlayArea): boolean {
  if (ctx.state !== 'UNDER_HIDE' && ctx.state !== 'UNDER_PEEK') return false;
  const h = ctx.hide;
  const hideout = area ? getHideoutById(area, h.activeHideoutId) : null;
  if (hideout && hideout.entryPoints.length > 0) {
    const nearest = pickNearestHideoutEntry(hideout, ctx.x, ctx.z);
    h.entryOut.x = nearest.outX;
    h.entryOut.z = nearest.outZ;
  }
  h.pounceStart.x = ctx.x;
  h.pounceStart.z = ctx.z;
  h.pounceEnd.x = h.entryOut.x;
  h.pounceEnd.z = h.entryOut.z;
  h.pounceProgress = 0;
  h.pounceClearedEdge = false;
  ctx.clipNonce += 1;
  ctx.state = 'HIDE_POUNCE_OUT';
  ctx.stateTimer = 0;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.96 });
  return true;
}

export function beckonTo(
  ctx: BrainContext,
  area: RoomPlayArea,
  targetX: number,
  targetZ: number,
  targetY?: number,
): void {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING') return;
  ctx.core.wantNap = false;

  if (ctx.state === 'UNDER_HIDE' || ctx.state === 'UNDER_PEEK') {
    triggerPeekabooPounceOut(ctx, area);
    return;
  }

  if (ctx.isFlyingSpecies() && targetY !== undefined && targetY > area.floorY + 0.7) {
    const highRoost = findHighRoostAt(area, targetX, targetY, targetZ, 0.16);
    if (highRoost) {
      ctx.commandHighRoost(area, highRoost.id, { x: targetX, z: targetZ });
      return;
    }
    const nearWall = findNearestWallCling(area, targetX, targetY, targetZ, 0.95);
    if (nearWall) {
      ctx.commandWallCling(area, {
        ...nearWall,
        y: Math.max(area.floorY + 1.15, Math.min(area.floorY + 2.05, targetY)),
      });
      return;
    }
  }

  const elevatedClick = targetY !== undefined && targetY > area.floorY + 0.16;
  const hitSurface = elevatedClick ? findHopSurfaceAt(area, targetX, targetZ, 0.08) : null;
  if (hitSurface) {
    hopToSurface(ctx, area, hitSurface.id, { x: targetX, z: targetZ });
    return;
  }

  const safeFloor = clampToPlayArea(area, targetX, targetZ);

  if (ctx.isFlyingSpecies()) {
    const f = ctx.flight;
    const dist = Math.hypot(safeFloor.x - ctx.x, safeFloor.z - ctx.z);
    if (dist < 0.24 && !ctx.isFlyingState() && !f.perchedOnHand && ctx.nav.currentSurfaceId === null) {
      celebrateHop(ctx);
      return;
    }
    if (f.perchedOnHand) {
      f.perchedOnHand = false;
      f.perchedHandSide = null;
      f.handPerchCooldown = 1.6;
      ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
    }
    f.flyTarget.x = safeFloor.x;
    f.flyTarget.y = area.floorY;
    f.flyTarget.z = safeFloor.z;
    f.flyDestinationSurfaceId = null;
    if (ctx.isFlyingState()) {
      ctx.state = 'FLY_TO_TARGET';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.8 });
    } else {
      startTakeoff(ctx, 'FLY_TO_TARGET');
    }
    return;
  }

  if (ctx.nav.currentSurfaceId !== null) {
    initiateHopDown(
      ctx,
      area,
      () => {
        beckonTo(ctx, area, safeFloor.x, safeFloor.z, area.floorY);
      },
      safeFloor,
    );
    return;
  }

  const dist = Math.hypot(safeFloor.x - ctx.x, safeFloor.z - ctx.z);
  if (dist < 0.22) {
    celebrateHop(ctx);
    return;
  }
  ctx.nav.approachGoalPos = { x: safeFloor.x, z: safeFloor.z };
  const pathRes = findFloorPathDetailed(area, ctx.x, ctx.z, safeFloor.x, safeFloor.z);
  ctx.nav.pathQueue = pathRes.path;
  ctx.nav.lastPathReachable = pathRes.reachable;
  ctx.nav.isRunning = dist > 1.1;
  ctx.state = 'APPROACH_PLAYER';
  ctx.stateTimer = 0;
  resetStuckTracker(ctx);
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.75 });
}

export function celebrateHop(ctx: BrainContext, awardBond = true): void {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return;
  if (ctx.state === 'UNDER_HIDE' || ctx.state === 'UNDER_PEEK') {
    triggerPeekabooPounceOut(ctx);
    return;
  }
  ctx.core.wantNap = false;
  ctx.clipNonce += 1;
  ctx.state = 'HAPPY_HOP';
  ctx.stateTimer = 0;
  ctx.nav.pathQueue = [];
  if (awardBond) {
    grantBond(ctx, 10, 'trick');
  }
  ctx.pendingEvents.push({ type: 'happy_hop' });
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.95 });
}

export function performTrick(ctx: BrainContext, trickId: TrickId, awardXp = true): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (!ctx.profile.unlockedTricks.includes(trickId)) return false;
  const meta = TRICK_CATALOG.find((t) => t.id === trickId);
  if (!meta) return false;
  const c = ctx.core;

  c.wantNap = false;
  c.activeTrick = trickId;
  c.activeTrickDuration = meta.durationSec;
  c.trickClipOverride = null;
  c.highFiveConnectedThisTrick = false;
  c.queuedComboTrick =
    awardXp &&
    ctx.profile.bondLevel >= 5 &&
    trickId === 'trick_spin' &&
    ctx.profile.unlockedTricks.includes('trick_rawr')
      ? 'trick_rawr'
      : null;
  ctx.clipNonce += 1;
  ctx.state = 'TRICK';
  ctx.stateTimer = 0;
  ctx.nav.pathQueue = [];
  resetStuckTracker(ctx);
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.15);
  if (awardXp) {
    if (trickId === 'trick_serenade') {
      grantBond(ctx, 15, 'serenade', { milestoneTrigger: 'first_melody_maker' });
    } else {
      grantBond(ctx, 12, 'trick');
    }
  }
  ctx.pendingEvents.push({ type: 'trick_start', trick: trickId });
  return true;
}

function pickSurpriseEmote(ctx: BrainContext, perched: boolean, distToPlayer: number): SurpriseEmoteId {
  const allowed = SURPRISE_EMOTE_CATALOG.filter((m) => !perched || m.allowWhilePerched);
  const nonRepeat = allowed.filter((m) => m.id !== ctx.core.lastSurpriseEmote);
  const pool = nonRepeat.length > 0 ? nonRepeat : allowed;
  if (distToPlayer < 2.2 && pool.some((m) => m.id === 'wave_hello') && ctx.rng() < 0.36) {
    return 'wave_hello';
  }
  return pool[Math.floor(ctx.rng() * pool.length)].id;
}

export function triggerSurpriseEmote(
  ctx: BrainContext,
  emoteOverride?: SurpriseEmoteId,
  distToPlayer = 1.6,
): boolean {
  if (
    !ctx.isHatchedAndReady() ||
    ctx.isMidJump() ||
    ctx.isFlyingState() ||
    ctx.state === 'SLEEPING' ||
    ctx.state === 'WALL_CLINGING'
  ) {
    return false;
  }
  const perched = ctx.flight.perchedOnHand || ctx.flight.currentRoostId !== null;
  const chosenId = emoteOverride ?? pickSurpriseEmote(ctx, perched, distToPlayer);
  const meta = SURPRISE_EMOTE_CATALOG.find((m) => m.id === chosenId);
  if (!meta) return false;
  if (perched && !meta.allowWhilePerched) {
    const fallback = pickSurpriseEmote(ctx, true, distToPlayer);
    return triggerSurpriseEmote(ctx, fallback, distToPlayer);
  }

  const c = ctx.core;
  c.wantNap = false;
  c.activeSurprise = meta.id;
  c.lastSurpriseEmote = meta.id;
  c.activeSurpriseDuration = meta.durationSec;
  c.surpriseCooldown =
    SURPRISE_EMOTE_TIMING.cooldownMinSec + ctx.rng() * SURPRISE_EMOTE_TIMING.cooldownRangeSec;
  ctx.clipNonce += 1;
  ctx.state = 'SURPRISE_EMOTE';
  ctx.stateTimer = 0;
  ctx.nav.pathQueue = [];
  resetStuckTracker(ctx);
  ctx.pendingEvents.push({ type: 'surprise_emote', emote: meta.id });
  return true;
}

export function pickWelcomeGiftKind(ctx: BrainContext): WelcomeGiftKind {
  const primary = getSpeciesConfig(ctx.profile.speciesId).welcomeGiftKind;
  if (ctx.profile.speciesId !== 'rex_baby') return primary;
  const roll = ctx.rng();
  if (roll < 0.45) return primary;
  if (roll < 0.78) return 'meadow_blossom';
  return 'sky_feather';
}

export function triggerWelcomeGift(ctx: BrainContext, area?: RoomPlayArea, playerPos?: Vec2): boolean {
  if (!ctx.isHatchedAndReady() || !isGiftBringerUnlocked(ctx.profile.bondLevel)) return false;
  const c = ctx.core;
  c.pendingWelcomeGift = false;
  c.welcomeGiftKind = pickWelcomeGiftKind(ctx);
  c.wantNap = false;
  c.carryingBall = false;
  ctx.flight.carryingTreasure = false;
  ctx.nav.currentSurfaceId = null;
  ctx.flight.currentRoostId = null;
  ctx.flight.activeWallCling = null;
  c.giftBringFlying = ctx.isFlyingSpecies();
  ctx.state = 'GIFT_BRING';
  ctx.stateTimer = 0;
  ctx.nav.pathQueue = [];
  resetStuckTracker(ctx);
  if (area && playerPos && !c.giftBringFlying) {
    const target = clampToPlayArea(area, playerPos.x, playerPos.z);
    ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, target.x, target.z);
  }
  ctx.pendingEvents.push({ type: 'welcome_gift_start', giftKind: c.welcomeGiftKind });
  return true;
}

export function setXylophoneStimulus(ctx: BrainContext, xylo: XylophoneStimulus | null): void {
  ctx.core.activeXylophone = xylo && xylo.active ? xylo : null;
  if (!ctx.core.activeXylophone && (ctx.state === 'XYLOPHONE_APPROACH' || ctx.state === 'XYLOPHONE_PLAY')) {
    ctx.state = ctx.isFlyingSpecies() && ctx.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
    ctx.stateTimer = 0;
    ctx.nav.pathQueue = [];
  }
}

export function inviteToXylophone(ctx: BrainContext, xylo: XylophoneStimulus, area: RoomPlayArea): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.flight.perchedOnHand) return false;
  if (
    ctx.state === 'EATING' ||
    ctx.state === 'SNEEZING' ||
    ctx.state === 'SEEK_TREAT' ||
    ctx.state === 'GIFT_BRING'
  ) {
    return false;
  }
  const c = ctx.core;
  c.activeXylophone = xylo;
  c.xylophoneCooldown = 0;
  c.wantNap = false;
  c.xyloApproachFlying = ctx.isFlyingSpecies();
  ctx.state = 'XYLOPHONE_APPROACH';
  ctx.stateTimer = 0;
  resetStuckTracker(ctx);
  const standDist = 0.28;
  const standX = xylo.x + Math.sin(xylo.yaw) * standDist;
  const standZ = xylo.z + Math.cos(xylo.yaw) * standDist;
  const goal = clampToPlayArea(area, standX, standZ);
  ctx.nav.pathQueue = c.xyloApproachFlying ? [] : findFloorPath(area, ctx.x, ctx.z, goal.x, goal.z);
  return true;
}

export function tryCompleteHighFive(ctx: BrainContext, worldPoint?: WorldPoint3): boolean {
  const c = ctx.core;
  if (ctx.state !== 'TRICK' || c.activeTrick !== 'trick_highfive') return false;
  if (c.highFiveConnectedThisTrick) return false;
  if (worldPoint) {
    const scale = getPetScale(ctx.profile);
    const pawY = ctx.y + 0.24 * scale;
    const dist = Math.hypot(worldPoint.x - ctx.x, worldPoint.y - pawY, worldPoint.z - ctx.z);
    if (dist > 0.36 * Math.max(0.85, scale)) return false;
  }
  c.highFiveConnectedThisTrick = true;
  ctx.moods.affection = Math.min(1, ctx.moods.affection + 0.22);
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.16);
  grantBond(ctx, 14, 'trick', { bypassModifiers: true, milestoneTrigger: 'first_signature_triumph' });
  const scale = getPetScale(ctx.profile);
  ctx.pendingEvents.push({
    type: 'high_five_connect',
    x: ctx.x + Math.sin(ctx.yaw) * 0.12 * scale,
    y: ctx.y + 0.26 * scale,
    z: ctx.z + Math.cos(ctx.yaw) * 0.12 * scale,
  });
  return true;
}

export function dropBallHere(ctx: BrainContext): void {
  if (!ctx.core.carryingBall) return;
  ctx.core.carryingBall = false;
  ctx.core.ballDropCooldown = 1.2;
  ctx.core.activeBall = null;
  const dropX = ctx.x + Math.sin(ctx.yaw) * 0.24;
  const dropZ = ctx.z + Math.cos(ctx.yaw) * 0.24;
  ctx.pendingEvents.push({ type: 'ball_drop', x: dropX, z: dropZ });
}

export function beginPhasedEating(
  ctx: BrainContext,
  treatType: TreatType,
  treatId: number | undefined,
  wasHeld: boolean,
  isFavHerb: boolean,
): void {
  const c = ctx.core;
  c.eatingTreatType = treatType;
  c.eatingTreatId = treatId ?? null;
  c.eatingTreatWasHeld = wasHeld;
  c.eatingBitesDone = 0;
  c.eatingGulpSent = false;
  c.slowChewActive = false;
  ctx.state = 'EATING';
  ctx.stateTimer = 0;
  ctx.clipNonce += 1;
  ctx.moods.hunger = Math.max(0.05, ctx.moods.hunger - (isFavHerb ? 0.45 : 0.35));
  grantBond(ctx, isFavHerb ? 16 : 14, 'feed');
  if (treatType === 'pepper') {
    c.slowChewActive = false;
  }
  ctx.pendingEvents.push({
    type: 'treat_consumed',
    treat: treatType,
    treatId,
    wasHeld,
  });
}

// ============================================================================
// Core State Step Handlers (30 states)
// ============================================================================

export const stepEggIdle: StateStepFn = (ctx, dt, _area, playerPos) => {
  ctx.yaw = Math.atan2(playerPos.x - ctx.x, playerPos.z - ctx.z);
  ctx.core.eggInviteTimer -= dt;
  if (ctx.core.eggInviteTimer <= 0) {
    ctx.core.eggInviteTimer = Math.max(2.6, 5.4 - ctx.core.eggTaps * 0.7) + ctx.rng() * 1.4;
    ctx.pendingEvents.push({ type: 'egg_wiggle_invite', eggTaps: ctx.core.eggTaps });
  }
};

export const stepEggHatching: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec);
  if (ctx.stateTimer >= cfg.hatchAnimDurationSec) {
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.7 });
    if (area.nestZone && isInsideNestBed(ctx, area)) {
      beginNestHopOut(ctx, area, playerPos);
    } else {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
      ctx.nextActionDelay = 2.0;
    }
  }
};

export const stepHappyHop: StateStepFn = (ctx, dt, _area, playerPos, cfg) => {
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec);
  if (ctx.stateTimer >= cfg.happyHopDurationSec) {
    ctx.state = ctx.flight.perchedOnHand
      ? 'HAND_PERCHED'
      : ctx.flight.currentRoostId !== null
        ? 'HIGH_ROOSTED'
        : 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = ctx.flight.currentRoostId !== null ? 3.2 + ctx.rng() * 2.2 : 1.8 + ctx.rng() * 1.8;
  }
};

export const stepTrick: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const c = ctx.core;
  const p = ctx.playdate;
  if (p.highFiveBuddyPartnerId !== null) {
    faceToward(ctx, p.highFiveBuddyTargetX, p.highFiveBuddyTargetZ, dt, cfg.turnSpeedRadPerSec * 1.8);
    if (!p.highFiveBuddySent && ctx.stateTimer >= 0.46) {
      p.highFiveBuddySent = true;
      grantBond(ctx, 10, 'playdate');
      ctx.pendingEvents.push({
        type: 'buddy_highfive_connect',
        partnerId: p.highFiveBuddyPartnerId,
        x: (ctx.x + p.highFiveBuddyTargetX) * 0.5,
        y: ctx.y + 0.32 * getPetScale(ctx.profile),
        z: (ctx.z + p.highFiveBuddyTargetZ) * 0.5,
      });
    }
  } else if (c.trickClipOverride === 'startle_giggle') {
    faceToward(ctx, p.targetX, p.targetZ, dt, cfg.turnSpeedRadPerSec * 1.8);
  } else {
    faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.1);
  }
  if (ctx.stateTimer >= c.activeTrickDuration) {
    const shouldCuddleNap = c.wantNap && c.activeTrick === 'yawn_stretch';
    p.highFiveBuddyPartnerId = null;
    p.highFiveBuddySent = false;
    c.trickClipOverride = null;
    p.lookTarget = null;
    if (c.queuedComboTrick) {
      const followUp = c.queuedComboTrick;
      c.queuedComboTrick = null;
      performTrick(ctx, followUp, false);
    } else if (shouldCuddleNap && !ctx.flight.perchedOnHand) {
      toggleNap(ctx, area);
    } else if (
      !ctx.flight.perchedOnHand &&
      area.nestZone &&
      c.activeTrick === 'yawn_stretch' &&
      isInsideNestBed(ctx, area)
    ) {
      beginNestHopOut(ctx, area, playerPos);
    } else {
      ctx.state = ctx.flight.perchedOnHand
        ? 'HAND_PERCHED'
        : ctx.flight.currentRoostId !== null
          ? 'HIGH_ROOSTED'
          : 'IDLE';
      ctx.stateTimer = 0;
      ctx.nextActionDelay =
        ctx.flight.currentRoostId !== null ? 3.2 + ctx.rng() * 2.2 : 1.8 + ctx.rng() * 1.5;
    }
  }
};

export const stepSurpriseEmote: StateStepFn = (ctx, dt, _area, playerPos, cfg) => {
  const c = ctx.core;
  if (c.activeSurprise !== 'tail_chase') {
    faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.15);
  }
  if (ctx.stateTimer >= c.activeSurpriseDuration) {
    c.activeSurprise = null;
    ctx.state = ctx.flight.perchedOnHand
      ? 'HAND_PERCHED'
      : ctx.flight.currentRoostId !== null
        ? 'HIGH_ROOSTED'
        : 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = ctx.flight.currentRoostId !== null ? 3.5 + ctx.rng() * 2.5 : 2.0 + ctx.rng() * 1.8;
  }
};

export const stepHopApproach: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const target = ctx.nav.pendingHopTarget;
  const pa = ctx.core.playAction;
  if (!target) {
    pa.hopCoilTimer = 0;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  const isHoppingDown = target.surfaceId === null;
  if (pa.hopCoilTimer > 0) {
    pa.hopCoilTimer += dt;
    faceToward(ctx, target.landingPoint.x, target.landingPoint.z, dt, cfg.turnSpeedRadPerSec * 2.4);
    if (pa.hopCoilTimer >= 0.28) {
      pa.hopCoilTimer = 0;
      const destSurf = getHopSurfaceById(area, target.surfaceId);
      beginParabolicJump(ctx, area, destSurf, target.landingPoint, destSurf ? 'up' : 'down');
    }
    return;
  }
  const hopStatus = followPath(
    ctx,
    area,
    ctx.nav.isRunning ? cfg.runSpeedMps : cfg.walkSpeedMps * 1.1,
    dt,
    ctx.nav.isRunning,
  );
  const distLaunch = Math.hypot(target.launchPoint.x - ctx.x, target.launchPoint.z - ctx.z);
  if (!isHoppingDown && (hopStatus === 'stuck' || (ctx.stateTimer > 6.5 && distLaunch > 0.5))) {
    const blockedX = target.launchPoint.x;
    const blockedZ = target.launchPoint.z;
    pa.hopCoilTimer = 0;
    ctx.nav.pendingHopTarget = null;
    ctx.nav.hopLandingAction = null;
    emitTargetUnreachable(ctx, 'surface', blockedX, blockedZ);
    return;
  }
  if (
    hopStatus === 'arrived' ||
    distLaunch <= 0.24 ||
    (isHoppingDown && (hopStatus === 'stuck' || ctx.stateTimer > 2.4)) ||
    ctx.stateTimer > 6.5
  ) {
    const destSurf = getHopSurfaceById(area, target.surfaceId);
    const dir: 'up' | 'down' = destSurf ? 'up' : 'down';
    if (dir === 'up' && !ctx.nav.hopIsNestTransition && ctx.stateTimer <= 6.2) {
      pa.hopCoilTimer = 0.001;
      ctx.nav.pathQueue = [];
      ctx.clipNonce += 1;
      faceToward(ctx, target.landingPoint.x, target.landingPoint.z, dt, cfg.turnSpeedRadPerSec * 2.4);
      return;
    }
    const landPt =
      dir === 'down'
        ? clampToPlayArea(area, target.landingPoint.x, target.landingPoint.z)
        : target.landingPoint;
    pa.hopCoilTimer = 0;
    beginParabolicJump(ctx, area, destSurf, landPt, dir);
  }
};

export const stepHopArc: StateStepFn = (ctx) => {
  const n = ctx.nav;
  const crouchLead = n.hopIsNestTransition ? 0.1 : 0.22;
  const landTail = n.hopIsNestTransition ? 0.08 : 0.12;
  const flightDur = Math.max(0.15, n.hopDuration - crouchLead - landTail);
  const u = Math.max(0, Math.min(1, (ctx.stateTimer - crouchLead) / flightDur));

  ctx.x = n.hopStart.x + (n.hopEnd.x - n.hopStart.x) * u;
  ctx.z = n.hopStart.z + (n.hopEnd.z - n.hopStart.z) * u;
  const baseLinearY = n.hopStart.y + (n.hopEnd.y - n.hopStart.y) * u;
  const peakBase = Math.max(n.hopStart.y, n.hopEnd.y) - baseLinearY;
  const arch = 4 * u * (1 - u) * (n.hopPeakExtra + peakBase * 0.35);
  ctx.y = baseLinearY + arch;

  if (ctx.stateTimer >= n.hopDuration) {
    const dir: 'up' | 'down' = ctx.state === 'HOP_UP' ? 'up' : 'down';
    const wasNestHop = n.hopIsNestTransition;
    n.hopIsNestTransition = false;
    ctx.x = n.hopEnd.x;
    ctx.y = n.hopEnd.y;
    ctx.z = n.hopEnd.z;
    n.currentSurfaceId = n.hopDestinationSurfaceId;
    n.elevatedWandersLeft = n.currentSurfaceId ? 2 : 0;
    ctx.pendingEvents.push({ type: 'hop_land', direction: dir });
    if (dir === 'up' && !wasNestHop) {
      grantBond(ctx, 12, 'explore');
    }

    const cb = n.hopLandingAction;
    n.hopLandingAction = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.6 + ctx.rng() * 1.4;
    cb?.();
  }
};

export const stepPettedOrTickled: StateStepFn = (ctx, dt, _area, playerPos, cfg) => {
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.7);
  ctx.core.petHoldTimer -= dt;
  if (ctx.core.petHoldTimer <= 0) {
    ctx.state = ctx.flight.perchedOnHand
      ? 'HAND_PERCHED'
      : ctx.flight.currentRoostId !== null
        ? 'HIGH_ROOSTED'
        : 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = ctx.flight.currentRoostId !== null ? 3.5 + ctx.rng() * 2.4 : 1.8 + ctx.rng() * 1.5;
  }
};

export const stepSeekTreat: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const c = ctx.core;
  const f = ctx.flight;
  if (!c.activeTreat) {
    c.waitingForHeldTreat = false;
    f.seekingAirTreat = false;
    ctx.state = f.perchedOnHand ? 'HAND_PERCHED' : 'IDLE';
    ctx.stateTimer = 0;
    return;
  }

  const treatSurf = !c.activeTreat.held
    ? findTargetHopSurface(area, c.activeTreat.x, c.activeTreat.y, c.activeTreat.z)
    : null;

  const pteroShouldFlyToTreat =
    ctx.isFlyingSpecies() &&
    !f.perchedOnHand &&
    ((c.activeTreat.held && c.activeTreat.y > area.floorY + 0.45) ||
      f.currentRoostId !== null ||
      ctx.state === 'WALL_CLINGING' ||
      (treatSurf !== null && ctx.nav.currentSurfaceId !== treatSurf.id) ||
      (ctx.y > area.floorY + 0.18 && ctx.nav.currentSurfaceId === null));

  if (pteroShouldFlyToTreat) {
    f.currentRoostId = null;
    f.activeWallCling = null;
    ctx.nav.currentSurfaceId = null;
    f.seekingAirTreat = true;
    c.waitingForHeldTreat = false;
    SCRATCH_CORE_PT.x = c.activeTreat.x;
    SCRATCH_CORE_PT.y = c.activeTreat.held
      ? Math.max(area.floorY + 0.25, c.activeTreat.y - 0.16)
      : Math.max(area.floorY + 0.16, c.activeTreat.y + 0.08);
    SCRATCH_CORE_PT.z = c.activeTreat.z;
    flyToward3D(ctx, area, SCRATCH_CORE_PT, cfg.flightSpeedMps * 1.15, dt, false);
    const dist3 = Math.hypot(
      c.activeTreat.x - ctx.x,
      c.activeTreat.y - (ctx.y + 0.18 * getPetScale(ctx.profile)),
      c.activeTreat.z - ctx.z,
    );
    const canEatNow = c.activeTreat.held ? c.treatHoldGrace <= 0 : true;
    if (dist3 <= 0.34 && canEatNow) {
      const consumedId = c.activeTreat.id;
      const offeredType = c.activeTreat.type;
      const wasHeld = c.activeTreat.held;
      f.seekingAirTreat = false;
      if (!wasHeld) {
        if (treatSurf) {
          const land = clampToHopSurface(treatSurf, ctx.x, ctx.z);
          ctx.x = land.x;
          ctx.z = land.z;
          ctx.y = treatSurf.surfaceY;
          ctx.nav.currentSurfaceId = treatSurf.id;
        } else {
          const land = clampToPlayArea(area, ctx.x, ctx.z);
          ctx.x = land.x;
          ctx.z = land.z;
          ctx.y = area.floorY;
        }
        ctx.pitch = 0;
        ctx.roll = 0;
      }
      c.activeTreat = null;
      c.treatWasHeld = false;
      if (offeredType !== 'pepper' && ctx.profile.bondV3.charges.feed < 1.0 - 1e-6) {
        emitFullTummyDecline(ctx, offeredType, consumedId);
        performTrick(ctx, 'curious_tilt', false);
        return;
      }
      beginPhasedEating(ctx, offeredType, consumedId, wasHeld, false);
    }
    return;
  }
  f.seekingAirTreat = false;

  // Hop-capable ground dinos hop straight up onto the coffee table / sofa / bench when a treat lands there!
  if (treatSurf && ctx.nav.currentSurfaceId !== treatSurf.id && !ctx.isBrachiosaurus()) {
    c.waitingForHeldTreat = false;
    hopToSurface(ctx, area, treatSurf.id, { x: c.activeTreat.x, z: c.activeTreat.z }, () => {
      if (ctx.core.activeTreat) {
        ctx.state = 'SEEK_TREAT';
        ctx.stateTimer = 0;
        resetStuckTracker(ctx);
      }
    });
    return;
  }

  if (shouldHopDownForTarget(ctx, area, c.activeTreat.x, c.activeTreat.y, c.activeTreat.z)) {
    c.waitingForHeldTreat = false;
    initiateHopDown(
      ctx,
      area,
      () => {
        if (ctx.core.activeTreat) {
          ctx.state = 'SEEK_TREAT';
          ctx.stateTimer = 0;
        }
      },
      { x: c.activeTreat.x, z: c.activeTreat.z },
    );
    return;
  }
  const isBrachioTableReach = ctx.isBrachiosaurus() && treatSurf !== null;
  const safeTreat =
    (isBrachioTableReach
      ? resolveBrachioSurfaceEdgeGoal(treatSurf, ctx.x, ctx.z, c.activeTreat.x, c.activeTreat.z)
      : null) ?? clampToCurrentSurface(ctx, area, c.activeTreat.x, c.activeTreat.z);
  const horizDist = Math.hypot(safeTreat.x - ctx.x, safeTreat.z - ctx.z);
  const realTreatDistNow = Math.hypot(c.activeTreat.x - ctx.x, c.activeTreat.z - ctx.z);
  const scale = getPetScale(ctx.profile);
  const isBrachioHighLeaves = ctx.isBrachiosaurus() && c.activeTreat.type === 'leaf_branch';
  const mouthReachMaxY =
    ctx.y +
    (isBrachioHighLeaves ? 0.92 : isBrachioTableReach ? 0.86 : ctx.isBrachiosaurus() ? 0.62 : 0.44) * scale;
  const withinVerticalReach = c.activeTreat.y <= mouthReachMaxY && c.activeTreat.y >= ctx.y - 0.14;
  const canEatHeld = !c.activeTreat.held || c.treatHoldGrace <= 0;

  faceToward(ctx, c.activeTreat.x, c.activeTreat.z, dt, cfg.turnSpeedRadPerSec * 1.3);

  const eatHorizDist = c.activeTreat.held ? 0.3 : 0.34;
  const inEatRange = isBrachioTableReach
    ? realTreatDistNow <= 0.8 * Math.max(0.95, scale) ||
      (horizDist <= 0.32 && realTreatDistNow <= 0.92 * Math.max(0.95, scale))
    : c.activeTreat.held
      ? horizDist <= eatHorizDist
      : realTreatDistNow <= eatHorizDist;
  if (inEatRange && withinVerticalReach && canEatHeld) {
    if (c.activeTreat.type === 'pepper' && stepSpicyPepperCaution(ctx, c.activeTreat.id ?? -1, dt)) {
      ctx.nav.pathQueue = [];
      return;
    }
    const consumedId = c.activeTreat.id;
    const offeredType = c.activeTreat.type;
    const wasHeld = c.activeTreat.held;
    c.waitingForHeldTreat = false;
    c.activeTreat = null;
    c.treatWasHeld = false;
    ctx.nav.pathQueue = [];

    const tummyFull = offeredType !== 'pepper' && ctx.profile.bondV3.charges.feed < 1.0 - 1e-6;
    if (tummyFull) {
      emitFullTummyDecline(ctx, offeredType, consumedId);
      performTrick(ctx, 'curious_tilt', false);
      return;
    }

    const isFavHerb =
      (ctx.isTriceratops() && offeredType === 'fern') ||
      (ctx.isBrachiosaurus() && offeredType === 'leaf_branch');
    beginPhasedEating(ctx, offeredType, consumedId, wasHeld, isFavHerb);
    return;
  }
  ctx.mind.pepperCautionTimer = 0;

  if (horizDist <= 0.42 && (!withinVerticalReach || !canEatHeld)) {
    c.waitingForHeldTreat = true;
    ctx.nav.pathQueue = [];
    c.heldTreatBegTimer += dt;
    if (c.heldTreatBegTimer >= 1.1) {
      c.heldTreatBegTimer = -1.6;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.82 });
    }
    return;
  }

  c.waitingForHeldTreat = false;
  c.heldTreatBegTimer = 0;
  if (shouldReplanToward(ctx, safeTreat.x, safeTreat.z)) {
    ctx.nav.repathTimer = 0.35;
    if (ctx.nav.currentSurfaceId === null) {
      const res = findFloorPathDetailed(area, ctx.x, ctx.z, safeTreat.x, safeTreat.z);
      ctx.nav.pathQueue = res.path;
      ctx.nav.lastPathReachable = res.reachable;
    } else {
      ctx.nav.pathQueue = [safeTreat];
      ctx.nav.lastPathReachable = true;
    }
  }
  const foodieBoost = getPersonalityQuirk(ctx.profile.bondV3) === 'foodie' ? 1.12 : 1.0;
  const speed = (horizDist > 0.85 ? cfg.runSpeedMps : cfg.walkSpeedMps * 1.15) * foodieBoost;
  const treatStatus = followPath(ctx, area, speed, dt, horizDist > 0.85);
  const realTreatDist = Math.hypot(c.activeTreat.x - ctx.x, c.activeTreat.z - ctx.z);
  const fallbackEatDist = isBrachioTableReach ? 0.92 * Math.max(0.95, scale) : 0.44;
  if (
    !c.activeTreat.held &&
    (treatStatus === 'stuck' ||
      (treatStatus === 'arrived' && (!ctx.nav.lastPathReachable || realTreatDist > eatHorizDist)) ||
      ctx.stateTimer > 7.0)
  ) {
    if (realTreatDist <= fallbackEatDist && withinVerticalReach && canEatHeld) {
      const consumedId = c.activeTreat.id;
      const offeredType = c.activeTreat.type;
      c.waitingForHeldTreat = false;
      c.activeTreat = null;
      c.treatWasHeld = false;
      ctx.nav.pathQueue = [];
      const fallbackFull = offeredType !== 'pepper' && ctx.profile.bondV3.charges.feed < 1.0 - 1e-6;
      if (fallbackFull) {
        emitFullTummyDecline(ctx, offeredType, consumedId);
        performTrick(ctx, 'curious_tilt', false);
        return;
      }
      const isFavHerb =
        (ctx.isTriceratops() && offeredType === 'fern') ||
        (ctx.isBrachiosaurus() && offeredType === 'leaf_branch');
      beginPhasedEating(ctx, offeredType, consumedId, false, isFavHerb);
    } else {
      ctx.nav.ignoredTreatPos = { x: c.activeTreat.x, z: c.activeTreat.z };
      ctx.nav.treatGiveUpCooldown = 3.5;
      const blockedX = c.activeTreat.x;
      const blockedZ = c.activeTreat.z;
      c.activeTreat = null;
      emitTargetUnreachable(ctx, 'treat', blockedX, blockedZ);
    }
  }
};

export const stepEating: StateStepFn = (ctx) => {
  const c = ctx.core;
  const spec = getTreatEatingSpec(c.eatingTreatType);
  const timeScale = c.slowChewActive ? 1 / SLOW_CHEW_ANIM_SCALE : 1.0;

  while (
    c.eatingBitesDone < spec.biteTimesSec.length &&
    ctx.stateTimer >= spec.biteTimesSec[c.eatingBitesDone] * timeScale
  ) {
    c.eatingBitesDone += 1;
    ctx.pendingEvents.push({
      type: 'treat_bite',
      treat: c.eatingTreatType,
      treatId: c.eatingTreatId ?? undefined,
      biteIndex: c.eatingBitesDone,
      totalBites: spec.totalBites,
      isFinalBite: c.eatingBitesDone >= spec.totalBites,
      slowChew: c.slowChewActive,
      wasHeld: c.eatingTreatWasHeld,
    });
  }

  if (!c.eatingGulpSent && spec.gulpTimeSec !== null && ctx.stateTimer >= spec.gulpTimeSec * timeScale) {
    c.eatingGulpSent = true;
    ctx.pendingEvents.push({
      type: 'treat_gulp',
      treat: c.eatingTreatType,
      treatId: c.eatingTreatId ?? undefined,
      slowChew: c.slowChewActive,
    });
  }

  const eatDuration = spec.totalDurationSec * timeScale;
  if (ctx.stateTimer >= eatDuration) {
    const finishedTreat = c.eatingTreatType;
    const finishedId = c.eatingTreatId ?? undefined;
    c.slowChewActive = false;
    c.eatingTreatId = null;
    c.eatingTreatWasHeld = false;
    ctx.pendingEvents.push({
      type: 'treat_eat_finished',
      treat: finishedTreat,
      treatId: finishedId,
    });
    if (finishedTreat === 'pepper') {
      ctx.state = 'SNEEZING';
      ctx.stateTimer = 0;
      c.sneezeInhaled = false;
      c.sneezeBlasted = false;
    } else if (ctx.flight.perchedOnHand) {
      ctx.state = 'HAND_PERCHED';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
    } else if (ctx.flight.currentRoostId !== null) {
      ctx.state = 'HIGH_ROOSTED';
      ctx.stateTimer = 0;
      ctx.nextActionDelay = 3.2 + ctx.rng() * 2.2;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
    } else {
      ctx.state = 'HAPPY_HOP';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'happy_hop' });
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
    }
  }
};

export const stepSneezing: StateStepFn = (ctx, _dt, area) => {
  const c = ctx.core;
  if (!c.sneezeInhaled && ctx.stateTimer >= 0.36) {
    c.sneezeInhaled = true;
    ctx.pendingEvents.push({ type: 'sneeze_inhale' });
  }
  if (!c.sneezeBlasted && ctx.stateTimer >= 0.71) {
    c.sneezeBlasted = true;
    recordMindEvent(ctx, 'sneeze_pepper', 'pepper');
    ctx.pendingEvents.push({ type: 'sneeze_blast' });
    if (ctx.flight.currentRoostId === null && !ctx.flight.perchedOnHand) {
      const recoilX = ctx.x - Math.sin(ctx.yaw) * 0.07;
      const recoilZ = ctx.z - Math.cos(ctx.yaw) * 0.07;
      const back =
        ctx.nav.currentSurfaceId === null
          ? stepFloorSafe(area, ctx.x, ctx.z, recoilX, recoilZ)
          : clampToCurrentSurface(ctx, area, recoilX, recoilZ);
      ctx.x = back.x;
      ctx.z = back.z;
    }
  }
  if (ctx.stateTimer >= ONE_SHOT_STATE_DURATIONS.SNEEZING) {
    ctx.state = ctx.flight.perchedOnHand
      ? 'HAND_PERCHED'
      : ctx.flight.currentRoostId !== null
        ? 'HIGH_ROOSTED'
        : 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = ctx.flight.currentRoostId !== null ? 3.2 + ctx.rng() * 2.2 : 1.6;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.85 });
  }
};

export const stepSleeping: StateStepFn = (ctx, dt, _area, playerPos) => {
  const c = ctx.core;
  const b = ctx.bond;
  c.zzzTimer += dt;
  if (c.zzzTimer >= 1.8) {
    c.zzzTimer = 0;
    ctx.pendingEvents.push({ type: 'sleep_zzz' });
  }
  const distSleep = Math.hypot(playerPos.x - ctx.x, playerPos.z - ctx.z);
  if (distSleep <= 2.4) {
    b.restPresenceSec += dt;
    if (!b.restAwardedThisNap && b.restPresenceSec >= 5.0) {
      b.restAwardedThisNap = true;
      grantBond(ctx, 16, 'rest', { milestoneTrigger: 'first_cozy_huddle' });
    }
  }
  if (ctx.moods.sleepiness <= 0.14 && ctx.stateTimer >= 8.0) {
    if (!b.restAwardedThisNap) {
      b.restAwardedThisNap = true;
      grantBond(ctx, 16, 'rest', { milestoneTrigger: 'first_cozy_huddle' });
    }
    performTrick(ctx, 'yawn_stretch', false);
  }
};

export const stepHideApproach: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const h = ctx.hide;
  const hideout = getHideoutById(area, h.activeHideoutId);
  if (!hideout) {
    h.activeHideoutId = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  if (h.approachPhase === 'to_entry') {
    const distEntry = Math.hypot(h.entryOut.x - ctx.x, h.entryOut.z - ctx.z);
    const hideStatus =
      distEntry <= 0.16 || ctx.nav.pathQueue.length === 0
        ? 'arrived'
        : followPath(
            ctx,
            area,
            ctx.nav.isRunning ? cfg.runSpeedMps * 0.92 : cfg.walkSpeedMps * 1.05,
            dt,
            ctx.nav.isRunning,
          );
    if (hideStatus === 'stuck' || (ctx.stateTimer > 5.0 && distEntry > 0.22)) {
      h.activeHideoutId = null;
      emitTargetUnreachable(ctx, 'hideout', hideout.hideX, hideout.hideZ);
      return;
    }
    if (hideStatus === 'arrived' || ctx.stateTimer > 5.0) {
      ctx.nav.pathQueue = [];
      ctx.nav.isRunning = false;
      h.approachPhase = 'duck_under';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({
        type: 'hide_duck_in',
        label: hideout.label,
        x: hideout.hideX,
        y: area.floorY,
        z: hideout.hideZ,
      });
    }
  } else {
    const dx = h.spotPos.x - ctx.x;
    const dz = h.spotPos.z - ctx.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.08 || ctx.stateTimer > 2.8) {
      ctx.x = h.spotPos.x;
      ctx.z = h.spotPos.z;
      ctx.state = 'UNDER_HIDE';
      ctx.stateTimer = 0;
      h.duration = 2.0 + ctx.rng() * 2.2;
    } else {
      const speedMult = h.crouchBlend < 0.5 ? 0.65 : 1.05;
      const step = Math.min(dist, cfg.walkSpeedMps * speedMult * dt);
      ctx.x += (dx / dist) * step;
      ctx.z += (dz / dist) * step;
      faceToward(ctx, h.spotPos.x, h.spotPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
    }
  }
};

export const stepUnderHide: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const h = ctx.hide;
  const hideout = getHideoutById(area, h.activeHideoutId);
  if (!hideout) {
    triggerPeekabooPounceOut(ctx, area);
    return;
  }
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.85);
  h.rustleTimer -= dt;
  if (h.rustleTimer <= 0) {
    h.rustleTimer = 2.1 + ctx.rng() * 1.1;
    ctx.pendingEvents.push({
      type: 'hide_rustle_giggle',
      x: ctx.x,
      y: area.floorY + 0.14,
      z: ctx.z,
    });
  }

  if (
    ctx.core.wantNap ||
    ctx.core.activeTreat ||
    (ctx.core.activeBall?.active && !ctx.core.activeBall.carried && ctx.core.ballDropCooldown <= 0) ||
    ctx.core.activeFirefly?.active ||
    ctx.core.activeBubble ||
    ctx.gimmick.activeMelon?.active ||
    ctx.tug.activeTugRope?.active ||
    ctx.winter.activeSnowball
  ) {
    triggerPeekabooPounceOut(ctx, area);
    return;
  }

  if (ctx.stateTimer >= h.duration) {
    const peekEdge = pickHideoutEntryFacing(hideout, playerPos.x, playerPos.z);
    h.entryOut.x = peekEdge.outX;
    h.entryOut.z = peekEdge.outZ;
    h.peekPos.x = peekEdge.peekX;
    h.peekPos.z = peekEdge.peekZ;
    h.peekDuration = 4.2 + ctx.rng() * 2.8;
    const standingH = cfg.baseHeightMeters * getPetScale(ctx.profile);
    const isLowTable = hideout.ceilingY - area.floorY < standingH + 0.12;
    h.peekClip = isLowTable ? 'stalk_crouch' : ctx.rng() < 0.6 ? 'shy_peek' : 'stalk_crouch';
    h.peekSwapped = false;
    ctx.clipNonce += 1;
    ctx.state = 'UNDER_PEEK';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({
      type: 'hide_peek_out',
      label: hideout.label,
      x: peekEdge.peekX,
      y: area.floorY + 0.16,
      z: peekEdge.peekZ,
    });
  }
};

export const stepUnderPeek: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const h = ctx.hide;
  const hideout = getHideoutById(area, h.activeHideoutId);
  if (!hideout) {
    triggerPeekabooPounceOut(ctx, area);
    return;
  }
  const dx = h.peekPos.x - ctx.x;
  const dz = h.peekPos.z - ctx.z;
  const dist = Math.hypot(dx, dz);
  if (dist > 0.025) {
    const step = Math.min(dist, cfg.walkSpeedMps * 0.55 * dt);
    ctx.x += (dx / dist) * step;
    ctx.z += (dz / dist) * step;
  }
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.15);

  if (!h.peekSwapped && ctx.stateTimer >= 1.58) {
    h.peekSwapped = true;
    const standingH = cfg.baseHeightMeters * getPetScale(ctx.profile);
    const isLowTable = hideout.ceilingY - area.floorY < standingH + 0.12;
    h.peekClip = isLowTable ? 'stalk_crouch' : h.peekClip === 'shy_peek' ? 'curious_tilt' : 'stalk_crouch';
    ctx.clipNonce += 1;
  } else if (h.peekSwapped && h.peekClip !== 'stalk_crouch' && ctx.stateTimer >= 3.0) {
    h.peekClip = 'stalk_crouch';
    ctx.clipNonce += 1;
  }

  const lureActive = Boolean(
    ctx.core.wantNap ||
    ctx.core.activeTreat ||
    (ctx.core.activeBall?.active && !ctx.core.activeBall.carried && ctx.core.ballDropCooldown <= 0) ||
    ctx.core.activeFirefly?.active ||
    ctx.core.activeBubble ||
    ctx.gimmick.activeMelon?.active ||
    ctx.tug.activeTugRope?.active ||
    ctx.winter.activeSnowball,
  );
  if (lureActive || ctx.stateTimer >= h.peekDuration) {
    triggerPeekabooPounceOut(ctx, area);
  }
};

export const stepHidePounceOut: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const h = ctx.hide;
  const pounceDuration = 0.8;
  h.pounceProgress = Math.min(1, h.pounceProgress + dt / pounceDuration);
  const t = h.pounceProgress;
  const ease = 1 - (1 - t) * (1 - t);
  ctx.x = h.pounceStart.x + (h.pounceEnd.x - h.pounceStart.x) * ease;
  ctx.z = h.pounceStart.z + (h.pounceEnd.z - h.pounceStart.z) * ease;
  const stillUnderRoof = getDinoOverheadCeilingY(ctx, area) !== null;
  if (!h.pounceClearedEdge && !stillUnderRoof && t >= 0.32) {
    h.pounceClearedEdge = true;
    ctx.clipNonce += 1;
  }
  if (stillUnderRoof || !h.pounceClearedEdge) {
    ctx.y = area.floorY;
  } else {
    const liftT = Math.max(0, Math.min(1, (t - 0.45) / 0.55));
    ctx.y = area.floorY + Math.sin(liftT * Math.PI) * 0.08;
  }
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 2.0);

  if (t >= 1) {
    ctx.y = area.floorY;
    h.activeHideoutId = null;
    h.pounceClearedEdge = false;
    h.cooldown = 26 + ctx.rng() * 18;
    grantBond(ctx, 18, 'hide_seek', { milestoneTrigger: 'first_signature_triumph' });
    ctx.pendingEvents.push({
      type: 'hide_peekaboo_pounce',
      x: ctx.x,
      y: ctx.y + 0.18,
      z: ctx.z,
    });
    if (ctx.core.wantNap) {
      toggleNap(ctx, area);
      return;
    }
    const waitingLure = Boolean(
      ctx.core.activeTreat ||
      (ctx.core.activeBall?.active && !ctx.core.activeBall.carried && ctx.core.ballDropCooldown <= 0) ||
      ctx.core.activeFirefly?.active ||
      ctx.gimmick.activeMelon?.active ||
      ctx.tug.activeTugRope?.active ||
      ctx.winter.activeSnowball,
    );
    if (waitingLure) {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
      ctx.nextActionDelay = 0;
      return;
    }
    ctx.clipNonce += 1;
    ctx.state = 'HAPPY_HOP';
    ctx.stateTimer = 0;
  }
};

export const stepIdle: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const c = ctx.core;
  if (c.pendingWelcomeGift && isGiftBringerUnlocked(ctx.profile.bondLevel)) {
    triggerWelcomeGift(ctx, area, playerPos);
    return;
  }
  if (
    c.activeTreat &&
    (c.activeTreat.held || (ctx.nav.treatGiveUpCooldown <= 0 && !isTreatIgnored(ctx, c.activeTreat)))
  ) {
    ctx.state = 'SEEK_TREAT';
    ctx.stateTimer = 0;
    resetStuckTracker(ctx);
    return;
  }
  if (
    c.activeBall?.active &&
    !c.activeBall.carried &&
    c.ballDropCooldown <= 0 &&
    !isBallIgnored(ctx, c.activeBall)
  ) {
    ctx.state = 'FETCH_CHASE';
    ctx.stateTimer = 0;
    resetStuckTracker(ctx);
    return;
  }
  if (c.activeFirefly?.active) {
    ctx.state = 'FIREFLY_STALK';
    ctx.stateTimer = 0;
    return;
  }
  if (c.activeXylophone?.active && c.xylophoneCooldown <= 0) {
    inviteToXylophone(ctx, c.activeXylophone, area);
    return;
  }
  if (Math.hypot(playerPos.x - ctx.x, playerPos.z - ctx.z) < 2.2) {
    faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.45);
  }
  if (ctx.moods.hunger >= 0.72 && ctx.bond.tummyRumbleCooldown <= 0) {
    ctx.bond.tummyRumbleCooldown = 22;
    ctx.pendingEvents.push({ type: 'tummy_rumble' });
  }
  if (ctx.moods.sleepiness >= 0.86 && ctx.stateTimer >= 1.2) {
    if (ctx.nav.currentSurfaceId !== null) {
      ctx.state = 'SLEEPING';
      ctx.stateTimer = 0;
      c.zzzTimer = 0.6;
    } else {
      toggleNap(ctx, area);
    }
    ctx.pendingEvents.push({ type: 'autonomous_nap_start' });
    return;
  }
  if (ctx.stateTimer >= ctx.nextActionDelay) {
    if (ctx.isFlyingSpecies() && ctx.rng() < 0.36) {
      ctx.flight.flyWaypointsLeft = 2 + Math.floor(ctx.rng() * 3);
      sampleFlightPointInto(ctx, area, ctx.flight.flyTarget);
      startTakeoff(ctx, 'FLY_PATROL');
    } else if (ctx.nav.currentSurfaceId !== null) {
      const surf = getHopSurfaceById(area, ctx.nav.currentSurfaceId);
      if (!surf || ctx.nav.elevatedWandersLeft <= 0) {
        initiateHopDown(ctx, area, null);
      } else {
        ctx.nav.elevatedWandersLeft -= 1;
        ctx.nav.pathQueue = [sampleHopSurfacePoint(surf, ctx.rng)];
        ctx.nav.isRunning = false;
        ctx.state = 'WANDER';
        ctx.stateTimer = 0;
      }
    } else if (ctx.rng() < 0.72 && tryStartAutonomousMindActivity(ctx, area, playerPos)) {
      return;
    } else if (area.hopSurfaces.length > 0 && ctx.rng() < 0.2) {
      const pick = area.hopSurfaces[Math.floor(ctx.rng() * area.hopSurfaces.length)];
      hopToSurface(ctx, area, pick.id);
    } else if (
      !ctx.isFlyingSpecies() &&
      (area.hideouts?.length ?? 0) > 0 &&
      ctx.hide.cooldown <= 0 &&
      ctx.rng() < (ctx.moods.playfulness >= 0.52 ? 0.24 : 0.14)
    ) {
      hideUnderTable(ctx, area, playerPos);
    } else if (ctx.moods.sleepiness >= 0.58 && ctx.rng() < 0.35) {
      performTrick(ctx, 'yawn_stretch', false);
    } else if (c.surpriseCooldown <= 0 && ctx.moods.sleepiness < 0.72) {
      if (ctx.rng() < SURPRISE_EMOTE_TIMING.idleChance) {
        const distToPlayer = Math.hypot(playerPos.x - ctx.x, playerPos.z - ctx.z);
        triggerSurpriseEmote(ctx, undefined, distToPlayer);
      } else {
        c.surpriseCooldown =
          SURPRISE_EMOTE_TIMING.missRetryMinSec + ctx.rng() * SURPRISE_EMOTE_TIMING.missRetryRangeSec;
        const pt = sampleWanderPoint(area, ctx.x, ctx.z, ctx.rng, ctx.nav.recentStuckSpot);
        ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, pt.x, pt.z);
        ctx.nav.isRunning = false;
        ctx.state = 'WANDER';
        ctx.stateTimer = 0;
      }
    } else {
      const distToPlayer = Math.hypot(playerPos.x - ctx.x, playerPos.z - ctx.z);
      const bondLv = ctx.profile.bondLevel;
      const orbitRadius = getProxemicOrbitRadius(bondLv);
      const quirk = getPersonalityQuirk(ctx.profile.bondV3);
      const pendingMs = getPendingMilestone(ctx.profile);

      if (
        distToPlayer > orbitRadius + 0.55 &&
        distToPlayer < 3.4 &&
        (pendingMs !== null || (bondLv >= 3 && ctx.rng() < (quirk === 'cuddlebug' ? 0.48 : 0.32)))
      ) {
        const ang = Math.atan2(ctx.z - playerPos.z, ctx.x - playerPos.x);
        const targetX = playerPos.x + Math.cos(ang) * orbitRadius;
        const targetZ = playerPos.z + Math.sin(ang) * orbitRadius;
        const clamped = clampToPlayArea(area, targetX, targetZ);
        ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, clamped.x, clamped.z);
        ctx.nav.isRunning = bondLv >= 4 && distToPlayer > 1.4;
        ctx.state = 'WANDER';
        ctx.stateTimer = 0;
      } else if (distToPlayer < 2.2 && bondLv === 1 && ctx.rng() < 0.16) {
        performTrick(ctx, 'shy_peek', false);
      } else if (
        distToPlayer < 2.3 &&
        bondLv >= 3 &&
        (ctx.moods.playfulness >= 0.58 || quirk === 'spark_chaser') &&
        ctx.rng() < 0.24
      ) {
        performTrick(ctx, ctx.rng() < 0.55 ? 'trick_spin' : 'happy_dance', false);
      } else if (distToPlayer < 2.2 && bondLv >= 2 && ctx.rng() < (quirk === 'showoff' ? 0.28 : 0.18)) {
        performTrick(ctx, 'happy_dance', false);
      } else if (distToPlayer < 2.2 && ctx.rng() < 0.24) {
        performTrick(ctx, 'curious_tilt', false);
      } else {
        const anchorX = bondLv >= 4 ? playerPos.x : ctx.x;
        const anchorZ = bondLv >= 4 ? playerPos.z : ctx.z;
        const pt = sampleWanderPoint(area, anchorX, anchorZ, ctx.rng, ctx.nav.recentStuckSpot);
        ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, pt.x, pt.z);
        const wantZoomie =
          (bondLv >= 5 && ctx.rng() < (quirk === 'spark_chaser' ? 0.48 : 0.35)) ||
          (ctx.moods.playfulness >= 0.64 && ctx.rng() < 0.42);
        const wantSniff =
          !wantZoomie && (ctx.moods.curiosity >= 0.56 || ctx.moods.hunger >= 0.58 || ctx.rng() < 0.28);
        ctx.nav.isRunning = wantZoomie;
        c.playAction.wanderStyle = wantZoomie ? 'zoomie' : wantSniff ? 'sniff' : 'normal';
        ctx.state = 'WANDER';
        ctx.stateTimer = 0;
      }
    }
  }
};

export const stepWanderOrApproach: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const pa = ctx.core.playAction;
  if (ctx.nav.pathQueue.length === 0) {
    pa.wanderStyle = 'normal';
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.8 + ctx.rng() * 2.0;
    return;
  }

  const recallMult =
    ctx.state === 'APPROACH_PLAYER'
      ? ctx.profile.bondLevel >= 5
        ? 1.15
        : ctx.profile.bondLevel >= 3
          ? 1.08
          : 1.0
      : pa.wanderStyle === 'sniff'
        ? 0.78
        : pa.wanderStyle === 'zoomie'
          ? 1.18
          : 1.0;
  const speed = (ctx.nav.isRunning ? cfg.runSpeedMps : cfg.walkSpeedMps) * recallMult;
  const moveStatus = followPath(ctx, area, speed, dt, ctx.nav.isRunning);
  if (moveStatus !== 'moving' || ctx.stateTimer > 12.0) {
    const wasApproach = ctx.state === 'APPROACH_PLAYER';
    const finishedStyle = pa.wanderStyle;
    pa.wanderStyle = 'normal';
    const closeToApproachGoal =
      ctx.nav.approachGoalPos !== null &&
      Math.hypot(ctx.nav.approachGoalPos.x - ctx.x, ctx.nav.approachGoalPos.z - ctx.z) <= 0.45;
    ctx.nav.approachGoalPos = null;
    ctx.nav.pathQueue = [];
    ctx.nav.isRunning = false;
    if (ctx.core.wantNap) {
      ctx.core.wantNap = false;
      const napTargetX = ctx.nav.nestX + ctx.playdate.napOffsetX;
      const napTargetZ = ctx.nav.nestZ + ctx.playdate.napOffsetZ;
      const napInBowl = isNapTargetInsideNest(ctx, area);
      const distToNestCenter = Math.hypot(ctx.x - napTargetX, ctx.z - napTargetZ);
      if (
        napInBowl &&
        area.nestZone &&
        distToNestCenter > 0.24 &&
        distToNestCenter <= area.nestZone.radius + 0.42
      ) {
        beginNestHopIn(ctx, area, { x: napTargetX, z: napTargetZ }, () => {
          ctx.state = 'SLEEPING';
          ctx.stateTimer = 0;
          ctx.core.zzzTimer = 0.8;
          const ex = area.nestZone?.entryDirX ?? 0;
          const ez = area.nestZone?.entryDirZ ?? 1;
          ctx.yaw = Math.atan2(ex, ez);
        });
      } else {
        if (napInBowl && distToNestCenter <= 0.34) {
          ctx.y = area.floorY + NEST_CUSHION_Y_OFFSET;
        } else if (!napInBowl) {
          ctx.yaw = Math.atan2(ctx.nav.nestX - ctx.x, ctx.nav.nestZ - ctx.z);
        }
        ctx.state = 'SLEEPING';
        ctx.stateTimer = 0;
        ctx.core.zzzTimer = 0.8;
      }
    } else if (wasApproach && (moveStatus === 'arrived' || closeToApproachGoal)) {
      celebrateHop(ctx, false);
    } else if (
      !wasApproach &&
      moveStatus === 'arrived' &&
      finishedStyle === 'zoomie' &&
      ctx.moods.playfulness >= 0.72
    ) {
      celebrateHop(ctx, false);
    } else {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
      ctx.nextActionDelay = moveStatus === 'stuck' ? 0.55 : 1.4 + ctx.rng() * 1.8;
      if (!wasApproach && moveStatus === 'arrived' && finishedStyle === 'sniff') {
        ctx.pendingEvents.push({ type: 'chirp', energy: 0.48 });
      }
    }
  }
};

export const stepBubbleChase: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const c = ctx.core;
  const f = ctx.flight;
  if (!c.activeBubble) {
    if (c.bubbleChaseFlying) {
      c.bubbleChaseFlying = false;
      f.flyWaypointsLeft = 1;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    } else {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
      ctx.nextActionDelay = 1.4;
    }
    return;
  }

  const bubble = c.activeBubble;
  if (ctx.isFlyingSpecies() && c.bubbleChaseFlying) {
    SCRATCH_CORE_PT.x = bubble.x;
    SCRATCH_CORE_PT.y = bubble.y;
    SCRATCH_CORE_PT.z = bubble.z;
    const preDist3 = Math.hypot(bubble.x - ctx.x, bubble.y - ctx.y, bubble.z - ctx.z);
    const wantSnap = preDist3 <= 0.56;
    if (wantSnap !== c.playAction.bubblePteroSnap) {
      c.playAction.bubblePteroSnap = wantSnap;
      if (wantSnap) ctx.clipNonce += 1;
    }
    flyToward3D(ctx, area, SCRATCH_CORE_PT, cfg.flightSpeedMps * (wantSnap ? 1.42 : 1.28), dt, false);
    const dist3 = Math.hypot(bubble.x - ctx.x, bubble.y - ctx.y, bubble.z - ctx.z);
    if (dist3 <= Math.max(0.28, bubble.radius + 0.22)) {
      c.playAction.bubblePteroSnap = false;
      f.fishCatchImpactNonce += 1;
      c.bubbleStreakCount = Math.min(4, c.bubbleStreakCount + 1);
      c.bubbleStreakTimer = 8.0;
      ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.14);
      ctx.bond.bubbleBurstPopCount += 1;
      ctx.bond.bubbleBurstResetTimer = 10.0;
      if (ctx.bond.bubbleBurstPopCount >= 3) {
        ctx.bond.bubbleBurstPopCount = 0;
        grantBond(ctx, 14, 'bubbles');
      }
      ctx.pendingEvents.push({
        type: 'bubble_pop',
        bubbleId: bubble.id,
        streak: c.bubbleStreakCount,
        x: bubble.x,
        y: bubble.y,
        z: bubble.z,
      });
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
      c.activeBubble = null;
      ctx.stateTimer = 0;
    } else if (ctx.stateTimer > 6.0) {
      c.playAction.bubblePteroSnap = false;
      c.activeBubble = null;
      c.bubbleChaseFlying = false;
      f.flyWaypointsLeft = 1;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    }
    return;
  }

  if (shouldHopDownForTarget(ctx, area, bubble.x, bubble.y, bubble.z)) {
    initiateHopDown(ctx, area, null, { x: bubble.x, z: bubble.z });
    return;
  }
  const safeGoal = clampToCurrentSurface(ctx, area, bubble.x, bubble.z);
  const horizDist = Math.hypot(safeGoal.x - ctx.x, safeGoal.z - ctx.z);
  const reachY = ctx.isTriceratops() ? 0.64 : ctx.isBrachiosaurus() ? 0.94 : 0.78;
  if (bubble.y > area.floorY + reachY + 0.12) {
    c.activeBubble = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.2;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.72 });
    return;
  }
  if (horizDist <= Math.max(0.32, bubble.radius + 0.25)) {
    c.bubblePopId = bubble.id;
    c.bubblePopPos.x = bubble.x;
    c.bubblePopPos.y = bubble.y;
    c.bubblePopPos.z = bubble.z;
    c.bubblePopSpawnedBy = bubble.spawnedBy ?? null;
    c.playAction.bubbleSizeTier = bubble.sizeTier;
    c.bubblePopDone = false;
    c.bubblePopStartY = ctx.y;
    ctx.nav.pathQueue = [];
    ctx.clipNonce += 1;
    ctx.state = 'BUBBLE_POP';
    ctx.stateTimer = 0;
    faceToward(ctx, bubble.x, bubble.z, dt, cfg.turnSpeedRadPerSec * 2.5);
    return;
  }
  if (shouldReplanToward(ctx, safeGoal.x, safeGoal.z)) {
    ctx.nav.repathTimer = 0.25;
    ctx.nav.pathQueue =
      ctx.nav.currentSurfaceId === null
        ? findFloorPath(area, ctx.x, ctx.z, safeGoal.x, safeGoal.z)
        : [safeGoal];
  }
  const bubbleStatus = followPath(ctx, area, cfg.runSpeedMps * 1.04, dt, true);
  if (bubbleStatus === 'stuck' || ctx.stateTimer > 5.5) {
    c.activeBubble = null;
    ctx.nav.bubbleGiveUpCooldown = 3.2;
    emitTargetUnreachable(ctx, 'bubble', bubble.x, bubble.z);
  }
};

export const stepBubblePop: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const c = ctx.core;
  const pa = c.playAction;
  faceToward(ctx, c.bubblePopPos.x, c.bubblePopPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  const popStyle = cfg.bubblePopStyle;
  const isGiantSurprise = popStyle !== 'puff_back' && pa.bubbleSizeTier === 'giant';
  const isSmallBoop = popStyle === 'leap_snap' && pa.bubbleSizeTier === 'small';
  const dur =
    popStyle === 'puff_back' ? 1.15 : isGiantSurprise ? 1.12 : popStyle === 'horn_boop' ? 0.72 : 0.78;
  const popMoment = popStyle === 'puff_back' ? 0.56 : 0.3;
  if (popStyle === 'leap_snap') {
    const hopSpan = isGiantSurprise ? 0.62 : dur;
    const u = Math.min(1, ctx.stateTimer / hopSpan);
    const rawHopH = isSmallBoop
      ? Math.min(0.11, Math.max(0.05, c.bubblePopPos.y - c.bubblePopStartY - 0.24))
      : Math.min(0.22, Math.max(0.08, c.bubblePopPos.y - c.bubblePopStartY - 0.22));
    const overheadCeil = getDinoOverheadCeilingY(ctx, area);
    const hopH = overheadCeil !== null ? 0 : rawHopH;
    ctx.y = c.bubblePopStartY + 4 * hopH * u * (1 - u);
  }
  if (!c.bubblePopDone && ctx.stateTimer >= popMoment) {
    c.bubblePopDone = true;
    c.bubblePuffSent = false;
    c.bubbleStreakCount = Math.min(4, c.bubbleStreakCount + 1);
    c.bubbleStreakTimer = 8.0;
    ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.14);
    ctx.bond.bubbleBurstPopCount += 1;
    ctx.bond.bubbleBurstResetTimer = 10.0;
    if (ctx.bond.bubbleBurstPopCount >= 3) {
      ctx.bond.bubbleBurstPopCount = 0;
      grantBond(ctx, 14, 'bubbles');
    }
    ctx.pendingEvents.push({
      type: 'bubble_pop',
      bubbleId: c.bubblePopId,
      streak: c.bubbleStreakCount,
      x: c.bubblePopPos.x,
      y: c.bubblePopPos.y,
      z: c.bubblePopPos.z,
    });
    if (isGiantSurprise) {
      ctx.clipNonce += 1;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.98 });
    } else {
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.94 });
    }
    c.activeBubble = null;
  }
  if (
    popStyle === 'puff_back' &&
    c.bubblePopDone &&
    !c.bubblePuffSent &&
    c.bubblePopSpawnedBy === null &&
    ctx.stateTimer >= 0.78
  ) {
    c.bubblePuffSent = true;
    ctx.pendingEvents.push({
      type: 'brachio_bubble_puff',
      x: ctx.x + Math.sin(ctx.yaw) * 0.16,
      y: ctx.y + 0.42 * getPetScale(ctx.profile),
      z: ctx.z + Math.cos(ctx.yaw) * 0.16,
    });
  }
  if (ctx.stateTimer >= dur) {
    ctx.y = getCurrentSupportY(ctx, area);
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 0.8 + ctx.rng() * 0.8;
  }
};

export const stepGiftBring: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const c = ctx.core;
  const deliverDist = 0.62;
  const dxP = playerPos.x - ctx.x;
  const dzP = playerPos.z - ctx.z;
  const distP = Math.hypot(dxP, dzP);
  if (distP <= deliverDist + 0.16 || ctx.stateTimer >= 5.2) {
    faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
    const dropX = ctx.x + Math.sin(ctx.yaw) * 0.24;
    const dropZ = ctx.z + Math.cos(ctx.yaw) * 0.24;
    ctx.y = getCurrentSupportY(ctx, area);
    c.giftBringFlying = false;
    ctx.pendingEvents.push({
      type: 'welcome_gift_deliver',
      giftKind: c.welcomeGiftKind,
      x: dropX,
      y: area.floorY,
      z: dropZ,
    });
    grantBond(ctx, 15, 'gift');
    celebrateHop(ctx, false);
    return;
  }
  const goalPt = clampToPlayArea(
    area,
    playerPos.x - (dxP / Math.max(0.01, distP)) * deliverDist,
    playerPos.z - (dzP / Math.max(0.01, distP)) * deliverDist,
  );
  if (c.giftBringFlying) {
    SCRATCH_CORE_PT.x = goalPt.x;
    SCRATCH_CORE_PT.y = area.floorY + 0.65;
    SCRATCH_CORE_PT.z = goalPt.z;
    flyToward3D(ctx, area, SCRATCH_CORE_PT, cfg.flightSpeedMps * 1.05, dt, false);
  } else {
    if (shouldReplanToward(ctx, goalPt.x, goalPt.z)) {
      ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, goalPt.x, goalPt.z);
      ctx.nav.repathTimer = 0.4;
    }
    const status = followPath(ctx, area, cfg.runSpeedMps * 0.92, dt, true);
    if (status === 'stuck') {
      ctx.stateTimer = 5.2;
    }
  }
};

export const stepXylophoneApproach: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const c = ctx.core;
  if (!c.activeXylophone?.active) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  const xylo = c.activeXylophone;
  const standX = xylo.x + Math.sin(xylo.yaw) * 0.28;
  const standZ = xylo.z + Math.cos(xylo.yaw) * 0.28;
  const goal = clampToPlayArea(area, standX, standZ);
  const dist = Math.hypot(goal.x - ctx.x, goal.z - ctx.z);
  if (dist <= 0.22 || ctx.stateTimer > 5.0) {
    c.xyloApproachFlying = false;
    ctx.y = area.floorY;
    ctx.nav.currentSurfaceId = null;
    ctx.state = 'XYLOPHONE_PLAY';
    ctx.stateTimer = 0;
    c.xyloNotesLeft = 4 + Math.floor(ctx.rng() * 3);
    c.xyloNoteTimer = 0.25;
    c.xyloMelodyStep = Math.floor(ctx.rng() * 3);
    ctx.clipNonce += 1;
    return;
  }
  if (c.xyloApproachFlying) {
    SCRATCH_CORE_PT.x = goal.x;
    SCRATCH_CORE_PT.y = area.floorY + 0.14;
    SCRATCH_CORE_PT.z = goal.z;
    const arrived = flyToward3D(ctx, area, SCRATCH_CORE_PT, cfg.flightSpeedMps, dt, false);
    if (arrived) {
      c.xyloApproachFlying = false;
      ctx.y = area.floorY;
    }
  } else {
    if (shouldReplanToward(ctx, goal.x, goal.z)) {
      ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, goal.x, goal.z);
      ctx.nav.repathTimer = 0.4;
    }
    const status = followPath(ctx, area, cfg.walkSpeedMps * 1.15, dt, false);
    if (status === 'stuck') {
      c.xylophoneCooldown = 10;
      emitTargetUnreachable(ctx, 'xylophone', xylo.x, xylo.z);
    }
  }
};

export const stepXylophonePlay: StateStepFn = (ctx, dt, _area, _playerPos, cfg) => {
  const c = ctx.core;
  if (!c.activeXylophone?.active) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  const xylo = c.activeXylophone;
  faceToward(ctx, xylo.x, xylo.z, dt, cfg.turnSpeedRadPerSec * 1.3);
  c.xyloNoteTimer -= dt;
  if (c.xyloNoteTimer <= 0) {
    if (c.xyloNotesLeft > 0) {
      const pat = XYLOPHONE_PATTERNS[c.xyloMelodyStep % XYLOPHONE_PATTERNS.length];
      const noteIdx = pat[(6 - c.xyloNotesLeft + pat.length) % pat.length];
      c.xyloNotesLeft -= 1;
      c.xyloNoteTimer = 0.38;
      c.xylophoneNoteNonce += 1;
      ctx.pendingEvents.push({
        type: 'xylophone_note',
        barIndex: noteIdx,
        x: xylo.x,
        y: xylo.y + 0.05,
        z: xylo.z,
      });
    } else {
      c.xylophoneCooldown = 12.0;
      ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.2);
      grantBond(ctx, 16, 'xylophone');
      celebrateHop(ctx, false);
    }
  }
};
