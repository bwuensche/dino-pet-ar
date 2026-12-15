/**
 * Situation-Aware Fetch Ball & Firefly Chaser Handlers (`src/core/brain/fetchAndFireflyHandlers.ts`).
 *
 * Upgrades the two core all-species play toys with responsive Pixar/Nintendo personality:
 *  - **Fetch Ball:** Wall-ricochet cartoon heel-skid brake & tail-whip pivot, ground mid-air bounce
 *    snatches, Pterodactyl aerial dive-and-lunge ball catches, proud prancing returns (`parade_march`),
 *    and playful drop-bow deliveries (`playful_bow`).
 *  - **Firefly Chaser:** Low creeping stalk, kitten butt-wiggle wind-up, cross-eyed snout-stare
 *    comedy freeze when the firefly hovers on the dino's nose, and comical near-miss whiff giggles
 *    when the player zips the firefly upward mid-pounce!
 *
 * Pure TypeScript (zero Three.js/DOM imports), strictly zero-GC per frame.
 */

import { getPetScale } from '../domain/petState.ts';
import {
  clampToPlayArea,
  findFloorPath,
  findFloorPathDetailed,
  findHopSurfaceAt,
  findTargetHopSurface,
  resolveBrachioSurfaceEdgeGoal,
  stepFloorSafe,
  type Vec2,
} from '../navigation/roomGraph.ts';
import { grantBond } from './bondAndThoughts.ts';
import { hopToSurface } from './coreStateHandlers.ts';
import {
  clampToCurrentSurface,
  emitTargetUnreachable,
  faceToward,
  flyToward3D,
  followPath,
  initiateHopDown,
  resetStuckTracker,
  shouldHopDownForTarget,
  shouldReplanToward,
  startTakeoff,
} from './locomotion.ts';
import type { BrainContext, PlayFlourishKind, StateStepFn, WorldPoint3 } from './types.ts';

const SCRATCH_AIR_BALL: WorldPoint3 = { x: 0, y: 0, z: 0 };

function resetFetchAction(ctx: BrainContext): void {
  const pa = ctx.core.playAction;
  pa.fetchPhase = 'chase';
  pa.fetchTimer = 0;
  pa.fetchFlying = false;
  pa.fetchDropDone = false;
}

function finishFetchDelivery(ctx: BrainContext, dt: number, playerPos: Vec2, turnSpeed: number): void {
  faceToward(ctx, playerPos.x, playerPos.z, dt, turnSpeed * 2);
  if (!ctx.core.playAction.fetchDropDone) {
    ctx.dropBallHere();
    ctx.core.playAction.fetchDropDone = true;
  }
  ctx.core.playAction.fetchPhase = 'chase';
  ctx.core.playAction.fetchFlying = false;
  ctx.core.playAction.fetchTimer = 0;
  ctx.bond.fetchStreakCount = ctx.bond.fetchStreakTimer > 0 ? Math.min(3, ctx.bond.fetchStreakCount + 1) : 1;
  ctx.bond.fetchStreakTimer = 18.0;
  const fetchBaseXp = 16 + (ctx.bond.fetchStreakCount - 1) * 4;
  grantBond(ctx, fetchBaseXp, 'fetch');
  ctx.state = 'HAPPY_HOP';
  ctx.stateTimer = 0;
  ctx.pendingEvents.push({ type: 'happy_hop' });
  ctx.pendingEvents.push({ type: 'chirp', energy: 1.0 });
}

export const stepFetchChase: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const c = ctx.core;
  const pa = c.playAction;
  if (!c.activeBall || !c.activeBall.active || c.activeBall.carried) {
    resetFetchAction(ctx);
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }

  // Pterodactyl Aerial Fetch: swoop & snatch bouncing or far fetch balls right out of mid-air!
  if (ctx.isFlyingSpecies()) {
    const ballAirborne = c.activeBall.y > area.floorY + 0.16;
    const horizDist = Math.hypot(c.activeBall.x - ctx.x, c.activeBall.z - ctx.z);
    if (!pa.fetchFlying && (ballAirborne || ctx.y > area.floorY + 0.16 || horizDist > 1.15)) {
      pa.fetchFlying = true;
      ctx.nav.currentSurfaceId = null;
      ctx.flight.currentRoostId = null;
      ctx.nav.pathQueue = [];
      ctx.pendingEvents.push({ type: 'wing_flap', intensity: 0.95 });
    }
    if (pa.fetchFlying) {
      SCRATCH_AIR_BALL.x = c.activeBall.x;
      SCRATCH_AIR_BALL.y = Math.max(area.floorY + 0.16, c.activeBall.y);
      SCRATCH_AIR_BALL.z = c.activeBall.z;
      const dist3 = Math.hypot(
        SCRATCH_AIR_BALL.x - ctx.x,
        SCRATCH_AIR_BALL.y - (ctx.y + 0.12),
        SCRATCH_AIR_BALL.z - ctx.z,
      );
      if (dist3 <= 0.62 && pa.fetchPhase !== 'air_snatch') {
        pa.fetchPhase = 'air_snatch';
        ctx.clipNonce += 1;
      } else if (dist3 > 0.72 && pa.fetchPhase === 'air_snatch') {
        pa.fetchPhase = 'chase';
      }
      const speed = cfg.flightSpeedMps * (pa.fetchPhase === 'air_snatch' ? 1.72 : 1.56);
      flyToward3D(ctx, area, SCRATCH_AIR_BALL, speed, dt, false);
      const postDist3 = Math.hypot(
        c.activeBall.x - ctx.x,
        c.activeBall.y - (ctx.y + 0.12),
        c.activeBall.z - ctx.z,
      );
      if (postDist3 <= 0.36 || ctx.stateTimer > 6.5) {
        if (postDist3 <= 0.44) {
          c.carryingBall = true;
          pa.fetchPhase = 'chase';
          pa.fetchDropDone = false;
          ctx.flight.fishCatchImpactNonce += 1;
          ctx.state = 'FETCH_RETURN';
          ctx.stateTimer = 0;
          ctx.pendingEvents.push({ type: 'ball_pickup' });
          ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
        } else {
          resetFetchAction(ctx);
          ctx.nav.ignoredBallPos = { x: c.activeBall.x, z: c.activeBall.z };
          c.ballDropCooldown = 3.5;
          emitTargetUnreachable(ctx, 'ball', c.activeBall.x, c.activeBall.z);
        }
      }
      return;
    }
  }

  // Hop-capable ground dinos hop up onto furniture when a ball rests/bounces on top!
  const ballSurf = findTargetHopSurface(area, c.activeBall.x, c.activeBall.y, c.activeBall.z);
  if (
    !ctx.isFlyingSpecies() &&
    !ctx.isBrachiosaurus() &&
    ballSurf &&
    ctx.nav.currentSurfaceId !== ballSurf.id
  ) {
    if (
      hopToSurface(ctx, area, ballSurf.id, { x: c.activeBall.x, z: c.activeBall.z }, () => {
        if (ctx.core.activeBall?.active && !ctx.core.activeBall.carried) {
          ctx.state = 'FETCH_CHASE';
          ctx.stateTimer = 0;
          resetStuckTracker(ctx);
        }
      })
    ) {
      return;
    }
  }

  if (shouldHopDownForTarget(ctx, area, c.activeBall.x, c.activeBall.y, c.activeBall.z)) {
    initiateHopDown(
      ctx,
      area,
      () => {
        if (ctx.core.activeBall?.active && !ctx.core.activeBall.carried) {
          ctx.state = 'FETCH_CHASE';
          ctx.stateTimer = 0;
        }
      },
      { x: c.activeBall.x, z: c.activeBall.z },
    );
    return;
  }

  const isBrachioTableReach = ctx.isBrachiosaurus() && ballSurf !== null;
  const safeBall =
    (isBrachioTableReach
      ? resolveBrachioSurfaceEdgeGoal(ballSurf, ctx.x, ctx.z, c.activeBall.x, c.activeBall.z)
      : null) ?? clampToCurrentSurface(ctx, area, c.activeBall.x, c.activeBall.z);
  const dist = Math.hypot(safeBall.x - ctx.x, safeBall.z - ctx.z);
  const realBallDist = Math.hypot(c.activeBall.x - ctx.x, c.activeBall.z - ctx.z);
  const ballHeightAboveDino = c.activeBall.y - ctx.y;
  const scale = getPetScale(ctx.profile);
  const brachioReachH = 0.92 * Math.max(0.95, scale);
  const brachioReachY = 0.88 * Math.max(0.95, scale);

  // Cartoon wall-ricochet heel-skid brake when the ball reverses behind a sprinting dino!
  if (pa.fetchPhase === 'skid_brake') {
    pa.fetchTimer += dt;
    faceToward(ctx, c.activeBall.x, c.activeBall.z, dt, cfg.turnSpeedRadPerSec * 2.5);
    // Gentle forward momentum slide decaying smoothly to zero during the brake
    const slide = Math.max(0, 1 - pa.fetchTimer / 0.32) * 0.28 * dt;
    const slid = stepFloorSafe(
      area,
      ctx.x,
      ctx.z,
      ctx.x + Math.sin(ctx.yaw) * slide,
      ctx.z + Math.cos(ctx.yaw) * slide,
    );
    ctx.x = slid.x;
    ctx.z = slid.z;
    if (pa.fetchTimer >= 0.32) {
      pa.fetchPhase = 'chase';
      pa.fetchTimer = 0;
      ctx.nav.repathTimer = 0;
    }
    return;
  }

  // Trigger heel-skid brake when sprinting fast and a wall bounce flings the ball sharply behind us
  if (
    pa.fetchPhase === 'chase' &&
    ctx.stateTimer > 0.35 &&
    realBallDist > 0.48 &&
    ctx.nav.currentSurfaceId === null
  ) {
    const fwdX = Math.sin(ctx.yaw);
    const fwdZ = Math.cos(ctx.yaw);
    const toBallDot = (fwdX * (c.activeBall.x - ctx.x) + fwdZ * (c.activeBall.z - ctx.z)) / realBallDist;
    if (toBallDot < -0.35) {
      pa.fetchPhase = 'skid_brake';
      pa.fetchTimer = 0;
      ctx.nav.pathQueue = [];
      ctx.pendingEvents.push({ type: 'fetch_skid_brake', x: ctx.x, y: ctx.y + 0.04, z: ctx.z });
      return;
    }
  }

  // Ground mid-air bounce snatch (or Brachiosaurus long-neck furniture edge reach)!
  const reachY = isBrachioTableReach ? brachioReachY : ctx.isBrachiosaurus() ? 0.56 : 0.42;
  const wantsNeckReach =
    isBrachioTableReach &&
    dist <= 0.36 &&
    realBallDist <= brachioReachH &&
    ballHeightAboveDino >= 0 &&
    ballHeightAboveDino <= reachY;
  if (
    wantsNeckReach ||
    (realBallDist <= 0.54 && ballHeightAboveDino > 0.16 && ballHeightAboveDino <= reachY)
  ) {
    if (pa.fetchPhase !== 'air_snatch') {
      pa.fetchPhase = 'air_snatch';
      pa.fetchTimer = 0;
      ctx.clipNonce += 1;
    }
    if (wantsNeckReach) {
      pa.fetchTimer += dt;
      faceToward(ctx, c.activeBall.x, c.activeBall.z, dt, cfg.turnSpeedRadPerSec * 2.2);
    }
  } else if (pa.fetchPhase === 'air_snatch' && (realBallDist > 0.65 || ballHeightAboveDino <= 0.12)) {
    pa.fetchPhase = 'chase';
  }

  const catchYAllowance = pa.fetchPhase === 'air_snatch' ? reachY : 0.3;
  const brachioCloseEdgeH = 0.8 * Math.max(0.95, scale);
  const inCatchRange = isBrachioTableReach
    ? (realBallDist <= brachioCloseEdgeH || (dist <= 0.28 && realBallDist <= brachioReachH)) &&
      ballHeightAboveDino >= -0.08 &&
      ballHeightAboveDino <= reachY
    : realBallDist <= 0.34 && Math.abs(ballHeightAboveDino) < catchYAllowance;
  if (inCatchRange) {
    c.carryingBall = true;
    pa.fetchPhase = 'chase';
    pa.fetchDropDone = false;
    ctx.nav.pathQueue = [];
    ctx.state = 'FETCH_RETURN';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'ball_pickup' });
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.88 });
    return;
  }

  if (shouldReplanToward(ctx, safeBall.x, safeBall.z)) {
    ctx.nav.repathTimer = 0.25;
    if (ctx.nav.currentSurfaceId === null) {
      const res = findFloorPathDetailed(area, ctx.x, ctx.z, safeBall.x, safeBall.z);
      ctx.nav.pathQueue = res.path;
      ctx.nav.lastPathReachable = res.reachable;
    } else {
      ctx.nav.pathQueue = [safeBall];
      ctx.nav.lastPathReachable = true;
    }
  }
  const ballStatus = followPath(ctx, area, cfg.runSpeedMps * 1.12, dt, true);
  const fallbackDistH = isBrachioTableReach ? brachioReachH : 0.44;
  const fallbackDistY = isBrachioTableReach ? reachY : 0.34;
  if (
    ballStatus === 'stuck' ||
    (ballStatus === 'arrived' &&
      (!ctx.nav.lastPathReachable ||
        (dist <= 0.2 && realBallDist > (isBrachioTableReach ? brachioReachH : 0.34)))) ||
    ctx.stateTimer > 7.5
  ) {
    if (realBallDist <= fallbackDistH && Math.abs(ballHeightAboveDino) <= fallbackDistY) {
      c.carryingBall = true;
      pa.fetchPhase = 'chase';
      pa.fetchDropDone = false;
      ctx.nav.pathQueue = [];
      ctx.state = 'FETCH_RETURN';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'ball_pickup' });
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.8 });
    } else {
      const bx = c.activeBall.x;
      const bz = c.activeBall.z;
      resetFetchAction(ctx);
      ctx.nav.ignoredBallPos = { x: bx, z: bz };
      c.ballDropCooldown = 3.5;
      emitTargetUnreachable(ctx, 'ball', bx, bz);
    }
  }
};

export const stepFetchReturn: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const pa = ctx.core.playAction;

  // Brief playful drop-bow beat at the player's feet before releasing ball & popping into HAPPY_HOP!
  if (pa.fetchPhase === 'drop_bow') {
    pa.fetchTimer += dt;
    faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 2.2);
    if (pa.fetchTimer >= 0.32) {
      finishFetchDelivery(ctx, dt, playerPos, cfg.turnSpeedRadPerSec);
    }
    return;
  }

  if (!ctx.core.carryingBall) {
    resetFetchAction(ctx);
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }

  // Pterodactyl aerial ball delivery swoop!
  if (pa.fetchFlying && ctx.isFlyingSpecies()) {
    const toDinoX = ctx.x - playerPos.x;
    const toDinoZ = ctx.z - playerPos.z;
    const len = Math.max(0.01, Math.hypot(toDinoX, toDinoZ));
    const goal = clampToPlayArea(
      area,
      playerPos.x + (toDinoX / len) * 0.65,
      playerPos.z + (toDinoZ / len) * 0.65,
    );
    SCRATCH_AIR_BALL.x = goal.x;
    SCRATCH_AIR_BALL.y = area.floorY + 0.24;
    SCRATCH_AIR_BALL.z = goal.z;
    const arrived = flyToward3D(ctx, area, SCRATCH_AIR_BALL, cfg.flightSpeedMps * 1.24, dt, false);
    const dist = Math.hypot(goal.x - ctx.x, goal.z - ctx.z);
    if (arrived || dist <= 0.28 || ctx.stateTimer > 6.5) {
      ctx.y = area.floorY;
      ctx.pitch = 0;
      ctx.roll = 0;
      pa.fetchFlying = false;
      pa.fetchPhase = 'drop_bow';
      pa.fetchTimer = 0;
      ctx.clipNonce += 1;
    }
    return;
  }

  if (ctx.nav.currentSurfaceId !== null) {
    initiateHopDown(
      ctx,
      area,
      () => {
        if (ctx.core.carryingBall) {
          ctx.state = 'FETCH_RETURN';
          ctx.stateTimer = 0;
        }
      },
      playerPos,
    );
    return;
  }
  const toDinoX = ctx.x - playerPos.x;
  const toDinoZ = ctx.z - playerPos.z;
  const len = Math.max(0.01, Math.hypot(toDinoX, toDinoZ));
  const goal = clampToPlayArea(
    area,
    playerPos.x + (toDinoX / len) * 0.65,
    playerPos.z + (toDinoZ / len) * 0.65,
  );
  const dist = Math.hypot(goal.x - ctx.x, goal.z - ctx.z);

  if (dist <= 0.22 || ctx.stateTimer > 8.0) {
    pa.fetchPhase = 'drop_bow';
    pa.fetchTimer = 0;
    ctx.clipNonce += 1;
    return;
  }
  if (shouldReplanToward(ctx, goal.x, goal.z)) {
    ctx.nav.repathTimer = 0.35;
    ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, goal.x, goal.z);
  }
  const returnStatus = followPath(ctx, area, cfg.walkSpeedMps * 1.28, dt, false);
  if (returnStatus === 'stuck') {
    finishFetchDelivery(ctx, dt, playerPos, cfg.turnSpeedRadPerSec);
  }
};

export const stepFireflyStalk: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const c = ctx.core;
  const pa = c.playAction;
  if (!c.activeFirefly || !c.activeFirefly.active) {
    pa.fireflyPhase = 'stalk';
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }

  if (ctx.isFlyingSpecies() && (ctx.flight.currentRoostId !== null || ctx.flight.activeWallCling !== null)) {
    const landPt = clampToPlayArea(area, c.activeFirefly.x, c.activeFirefly.z);
    ctx.flight.flyTarget.x = landPt.x;
    ctx.flight.flyTarget.y = area.floorY;
    ctx.flight.flyTarget.z = landPt.z;
    ctx.flight.flyDestinationSurfaceId = null;
    startTakeoff(ctx, 'FLY_TO_TARGET');
    return;
  }

  const flySurf =
    c.activeFirefly.y > area.floorY + 0.28
      ? findHopSurfaceAt(area, c.activeFirefly.x, c.activeFirefly.z, 0.08)
      : null;
  if (flySurf && ctx.nav.currentSurfaceId !== flySurf.id) {
    hopToSurface(ctx, area, flySurf.id, { x: c.activeFirefly.x, z: c.activeFirefly.z }, () => {
      if (ctx.core.activeFirefly?.active) {
        ctx.state = 'FIREFLY_STALK';
        ctx.stateTimer = 0;
      }
    });
    return;
  }
  if (
    !flySurf &&
    shouldHopDownForTarget(ctx, area, c.activeFirefly.x, c.activeFirefly.y, c.activeFirefly.z)
  ) {
    initiateHopDown(
      ctx,
      area,
      () => {
        if (ctx.core.activeFirefly?.active) {
          ctx.state = 'FIREFLY_STALK';
          ctx.stateTimer = 0;
        }
      },
      { x: c.activeFirefly.x, z: c.activeFirefly.z },
    );
    return;
  }

  const safeFly = clampToCurrentSurface(ctx, area, c.activeFirefly.x, c.activeFirefly.z);
  const dist = Math.hypot(safeFly.x - ctx.x, safeFly.z - ctx.z);
  faceToward(ctx, c.activeFirefly.x, c.activeFirefly.z, dt, cfg.turnSpeedRadPerSec * 1.25);

  if (dist > 0.56) {
    pa.fireflyPhase = 'stalk';
    if (shouldReplanToward(ctx, safeFly.x, safeFly.z)) {
      ctx.nav.repathTimer = 0.3;
      ctx.nav.pathQueue =
        ctx.nav.currentSurfaceId === null
          ? findFloorPath(area, ctx.x, ctx.z, safeFly.x, safeFly.z)
          : [safeFly];
    }
    const stalkStatus = followPath(ctx, area, cfg.walkSpeedMps * 0.55, dt, false);
    if (stalkStatus === 'stuck') {
      pa.fireflyPhase = 'stalk';
      ctx.nav.fireflyGiveUpCooldown = 3.5;
      emitTargetUnreachable(ctx, 'ball', c.activeFirefly.x, c.activeFirefly.z);
    }
    return;
  }

  // Situational close-range comedy: hovering right on snout -> adorable cross-eyed nose-stare!
  // Otherwise in strike zone -> authentic kitten butt-wiggle wind-up coil!
  const flyHeightRel = c.activeFirefly.y - ctx.y;
  const isOnSnout = dist <= 0.26 && flyHeightRel >= 0.08 && flyHeightRel <= cfg.baseHeightMeters * 1.15;
  const nextPhase = isOnSnout ? 'nose_stare' : 'butt_wiggle';
  if (nextPhase !== pa.fireflyPhase) {
    pa.fireflyPhase = nextPhase;
    if (nextPhase === 'nose_stare') {
      ctx.clipNonce += 1;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.45 });
    }
  }

  const readySec = nextPhase === 'nose_stare' ? 0.72 : 0.92;
  if (ctx.stateTimer >= readySec && c.pounceCooldown <= 0) {
    pa.fireflyPhase = 'stalk';
    pa.pounceOutcome = 'pounce';
    pa.whiffChecked = false;
    ctx.state = 'FIREFLY_POUNCE';
    ctx.stateTimer = 0;
    ctx.clipNonce += 1;
    c.pounceStartX = ctx.x;
    c.pounceStartZ = ctx.z;
    const lungeDist = Math.min(0.36, Math.max(0.18, dist - 0.1));
    const lungeGoal = clampToCurrentSurface(
      ctx,
      area,
      ctx.x + Math.sin(ctx.yaw) * lungeDist,
      ctx.z + Math.cos(ctx.yaw) * lungeDist,
    );
    c.pounceTargetX = lungeGoal.x;
    c.pounceTargetZ = lungeGoal.z;
    c.pounceCooldown = 1.6;
    ctx.bond.fireflyStreakCount =
      ctx.bond.fireflyStreakTimer > 0 ? Math.min(4, ctx.bond.fireflyStreakCount + 1) : 1;
    ctx.bond.fireflyStreakTimer = 10.0;
    const pounceXp = 10 + (ctx.bond.fireflyStreakCount - 1) * 4;
    grantBond(ctx, pounceXp, 'firefly');
    ctx.pendingEvents.push({ type: 'firefly_pounce' });
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.95 });
  }
};

export const stepFireflyPounce: StateStepFn = (ctx, _dt, area) => {
  const c = ctx.core;
  const pa = c.playAction;

  if (pa.pounceOutcome === 'pounce') {
    const lungeT = Math.max(0, Math.min(1, (ctx.stateTimer - 0.14) / 0.42));
    const eased = 1 - Math.pow(1 - lungeT, 2);
    const targetPx = c.pounceStartX + (c.pounceTargetX - c.pounceStartX) * eased;
    const targetPz = c.pounceStartZ + (c.pounceTargetZ - c.pounceStartZ) * eased;
    const safePounce =
      ctx.nav.currentSurfaceId === null
        ? stepFloorSafe(area, ctx.x, ctx.z, targetPx, targetPz)
        : clampToCurrentSurface(ctx, area, targetPx, targetPz);
    ctx.x = safePounce.x;
    ctx.z = safePounce.z;

    // Check at landing apex if player playfully zipped the firefly up/away -> comical whiff giggle!
    if (!pa.whiffChecked && ctx.stateTimer >= 0.46) {
      pa.whiffChecked = true;
      const fly = c.activeFirefly;
      if (fly?.active) {
        const missHoriz = Math.hypot(fly.x - ctx.x, fly.z - ctx.z);
        const missHigh = fly.y - ctx.y;
        if (missHoriz > 0.56 || missHigh > 0.62) {
          pa.pounceOutcome = 'whiff';
          ctx.clipNonce += 1;
          ctx.pendingEvents.push({ type: 'firefly_whiff_giggle', x: ctx.x, y: ctx.y + 0.08, z: ctx.z });
        }
      }
    }
  }

  const endSec = pa.pounceOutcome === 'whiff' ? 1.15 : 0.92;
  if (ctx.stateTimer >= endSec) {
    pa.pounceOutcome = 'pounce';
    pa.whiffChecked = false;
    if (c.activeFirefly?.active) {
      ctx.state = 'FIREFLY_STALK';
      ctx.stateTimer = 0;
    } else {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
      ctx.nextActionDelay = 1.8;
    }
  }
};

/** Derives the active situational procedural play flourish for `DinoActor` & `facialMorphSolver`. */
export function resolvePlayFlourish(ctx: BrainContext): PlayFlourishKind {
  const st = ctx.state;
  const c = ctx.core;
  const pa = c.playAction;
  if (st === 'FETCH_CHASE') return pa.fetchPhase === 'skid_brake' ? 'skid_brake' : 'none';
  if (st === 'FIREFLY_STALK') return pa.fireflyPhase !== 'stalk' ? pa.fireflyPhase : 'none';
  if (st === 'BUBBLE_POP') {
    if (ctx.isBrachiosaurus() && c.bubblePopDone && !c.bubblePuffSent && c.bubblePopSpawnedBy === null) {
      return 'bubble_puff_inhale';
    }
    if (!ctx.isBrachiosaurus() && c.bubblePopDone && pa.bubbleSizeTier === 'giant') {
      return 'bubble_surprise';
    }
    return 'none';
  }
  if (st === 'HOP_APPROACH') return pa.hopCoilTimer > 0 ? 'hop_coil' : 'none';
  if (st === 'MELON_NUDGE') return ctx.gimmick.melonNudgeSent ? 'bowl_watch' : 'none';
  if (st === 'WANDER' || st === 'AUTONOMOUS_BEAT') {
    return pa.wanderStyle === 'sniff' ? 'sniff_explore' : 'none';
  }
  return 'none';
}
