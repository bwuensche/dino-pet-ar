import type { SnowballStimulus, SnowmanStimulus } from '../sims/snowballSim.ts';
import { getPetScale } from '../domain/petState.ts';
import {
  clampToPlayArea,
  findFloorPath,
  findTargetHopSurface,
  resolveBrachioSurfaceEdgeGoal,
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
  sampleFlightPointInto,
  shouldHopDownForTarget,
  shouldReplanToward,
  startTakeoff,
} from './locomotion.ts';
import type { BrainContext, StateStepFn, WorldPoint3 } from './types.ts';

// Module-level scratch point for zero-GC aerial snowball/snowman targeting
const SCRATCH_SNOW_PT: WorldPoint3 = { x: 0, y: 0, z: 0 };

/**
 * Feeds active Winter Snowball & Mini AR Snowman stimuli into the pure-TS brain.
 */
export function setSnowStimuli(
  ctx: BrainContext,
  snowball: SnowballStimulus | null,
  snowman: SnowmanStimulus | null,
  bomberTarget: Vec2 | null = null,
): void {
  const w = ctx.winter;
  w.activeSnowball = snowball;
  w.activeSnowman = snowman;
  w.bomberTarget = bomberTarget;

  if (!snowman?.active && ctx.state === 'SNOWMAN_SMASH') {
    ctx.state = ctx.isFlyingSpecies() && ctx.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
    ctx.stateTimer = 0;
  }

  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return;

  // 1. Finished Stage-3 Mini AR Snowman takes joyous priority for a Snowman Smash!
  if (
    snowman?.active &&
    snowman.readyToSmash &&
    ctx.state !== 'SNOWMAN_SMASH' &&
    ctx.canEnterStimulus('play_toy')
  ) {
    ctx.core.wantNap = false;
    ctx.nav.pathQueue = [];
    ctx.nav.pendingHopTarget = null;
    w.snowmanSmashTarget.x = snowman.x;
    w.snowmanSmashTarget.y = snowman.y;
    w.snowmanSmashTarget.z = snowman.z;
    w.snowmanSmashPhase = 'prep';
    w.snowmanSmashHitSent = false;
    ctx.clipNonce += 1;
    if (ctx.isFlyingSpecies()) {
      w.snowmanSmashFlying = true;
      if (ctx.isFlyingState()) {
        ctx.state = 'SNOWMAN_SMASH';
        ctx.stateTimer = 0;
      } else {
        startTakeoff(ctx, 'SNOWMAN_SMASH');
      }
    } else {
      w.snowmanSmashFlying = false;
      ctx.state = 'SNOWMAN_SMASH';
      ctx.stateTimer = 0;
    }
    ctx.pendingEvents.push({ type: 'chirp', energy: 1.0 });
    return;
  }

  if (!snowball) {
    if (ctx.state === 'SNOW_CHASE' || ctx.state === 'SNOW_BOMBER_SWOOP') {
      ctx.state = ctx.isFlyingSpecies() && ctx.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }

  if (w.cooldown > 0 || !ctx.canEnterStimulus('play_toy')) return;

  if (ctx.isFlyingSpecies()) {
    if (!w.carryingSnowballInTalons && snowball.mode !== 'held' && snowball.mode !== 'talon_carried') {
      ctx.core.wantNap = false;
      ctx.nav.pathQueue = [];
      ctx.nav.pendingHopTarget = null;
      if (ctx.isFlyingState()) {
        ctx.state = 'SNOW_BOMBER_SWOOP';
        ctx.stateTimer = 0;
        ctx.pendingEvents.push({ type: 'chirp', energy: 0.95 });
      } else {
        startTakeoff(ctx, 'SNOW_BOMBER_SWOOP');
      }
    }
    return;
  }

  // Ground species chase rolling snowballs!
  if (snowball.mode === 'rolling' && !snowball.growing) {
    ctx.core.wantNap = false;
    ctx.nav.pathQueue = [];
    ctx.nav.pendingHopTarget = null;
    ctx.state = 'SNOW_CHASE';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
  }
}

export function onSnowballDirectHit(ctx: BrainContext, snowballId: number, highAirborne: boolean): void {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING' || ctx.state === 'SNOWMAN_SMASH') return;
  const w = ctx.winter;

  ctx.core.wantNap = false;
  ctx.nav.pathQueue = [];
  ctx.nav.pendingHopTarget = null;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.16);
  grantBond(ctx, 16, 'snowball', { milestoneTrigger: 'first_play_or_feed' });

  if (ctx.isFlyingSpecies()) {
    w.cooldown = 1.4;
    ctx.pendingEvents.push({
      type: 'snow_air_shred',
      snowballId,
      x: ctx.x,
      y: ctx.y + 0.12,
      z: ctx.z,
    });
    ctx.pendingEvents.push({ type: 'chirp', energy: 1.0 });
    if (!ctx.isFlyingState() && !ctx.flight.perchedOnHand && !highAirborne) {
      ctx.celebrateHop();
    }
    return;
  }

  if (ctx.isBrachiosaurus()) {
    w.reactKind = 'neck_snow_ring';
    w.reactPhase = 0;
    w.neckSnowVisible = true;
    w.snoutSnowVisible = false;
    w.hornSnowVisible = false;
    ctx.clipNonce += 1;
    ctx.state = 'SNOW_REACT';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.88 });
    return;
  }

  if (ctx.isTriceratops()) {
    w.reactKind = 'horn_kebab';
    w.reactPhase = 0;
    w.hornSnowVisible = true;
    w.snoutSnowVisible = false;
    ctx.clipNonce += 1;
    ctx.state = 'SNOW_REACT';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.85 });
    return;
  }

  w.reactKind = 'nose_boop';
  w.reactPhase = 0;
  w.snoutSnowVisible = true;
  w.hornSnowVisible = false;
  ctx.clipNonce += 1;
  ctx.state = 'SNOW_REACT';
  ctx.stateTimer = 0;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.82 });
}

export function onSnowBuddySplash(ctx: BrainContext): void {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.isFlyingState()) return;
  if (ctx.state === 'SNOW_REACT' || ctx.state === 'SNOWMAN_SMASH' || ctx.state === 'EATING') return;
  const w = ctx.winter;
  ctx.core.wantNap = false;
  ctx.nav.pathQueue = [];
  w.reactKind = 'buddy_shake';
  w.reactPhase = 0;
  w.snoutSnowVisible = false;
  w.hornSnowVisible = false;
  w.neckSnowVisible = false;
  ctx.clipNonce += 1;
  ctx.state = 'SNOW_REACT';
  ctx.stateTimer = 0;
  ctx.pendingEvents.push({ type: 'snow_buddy_shake', x: ctx.x, y: ctx.y + 0.25, z: ctx.z });
}

// ============================================================================
// Winter State Step Handlers (5 states)
// ============================================================================

export const stepSnowChase: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const w = ctx.winter;
  if (!w.activeSnowball || w.activeSnowball.mode === 'held') {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  const sb = w.activeSnowball;
  const sbSurf = findTargetHopSurface(area, sb.x, sb.y, sb.z);
  if (!ctx.isFlyingSpecies() && !ctx.isBrachiosaurus() && sbSurf && ctx.nav.currentSurfaceId !== sbSurf.id) {
    if (
      hopToSurface(ctx, area, sbSurf.id, { x: sb.x, z: sb.z }, () => {
        if (ctx.winter.activeSnowball && ctx.winter.activeSnowball.mode !== 'held') {
          ctx.state = 'SNOW_CHASE';
          ctx.stateTimer = 0;
          resetStuckTracker(ctx);
        }
      })
    ) {
      return;
    }
  }
  if (shouldHopDownForTarget(ctx, area, sb.x, sb.y, sb.z)) {
    initiateHopDown(
      ctx,
      area,
      () => {
        if (ctx.winter.activeSnowball && ctx.winter.activeSnowball.mode !== 'held') {
          ctx.state = 'SNOW_CHASE';
          ctx.stateTimer = 0;
        }
      },
      { x: sb.x, z: sb.z },
    );
    return;
  }

  const isBrachioTableReach = ctx.isBrachiosaurus() && sbSurf !== null;
  const safeGoal =
    (isBrachioTableReach ? resolveBrachioSurfaceEdgeGoal(sbSurf, ctx.x, ctx.z, sb.x, sb.z) : null) ??
    clampToCurrentSurface(ctx, area, sb.x, sb.z);
  const distToGoal = Math.hypot(safeGoal.x - ctx.x, safeGoal.z - ctx.z);
  const realDist = Math.hypot(sb.x - ctx.x, sb.z - ctx.z);
  const heightDiff = sb.y - ctx.y;
  const scale = getPetScale(ctx.profile);
  const brachioReachH = 0.92 * Math.max(0.95, scale);
  const brachioCloseEdgeH = 0.8 * Math.max(0.95, scale);
  const reach = ctx.isTriceratops() ? 0.34 : 0.32;
  const canInteractSnowball = isBrachioTableReach
    ? (realDist <= brachioCloseEdgeH || (distToGoal <= 0.32 && realDist <= brachioReachH)) &&
      heightDiff >= -0.1 &&
      heightDiff <= 0.88 * Math.max(0.95, scale)
    : realDist <= reach && Math.abs(heightDiff) <= 0.36;
  if (canInteractSnowball) {
    ctx.nav.pathQueue = [];
    faceToward(ctx, sb.x, sb.z, dt, cfg.turnSpeedRadPerSec * 2.5);
    ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.16);
    grantBond(ctx, 16, 'snowball', { milestoneTrigger: 'first_play_or_feed' });

    if (ctx.isBrachiosaurus()) {
      w.reactKind = 'neck_snow_ring';
      w.reactPhase = 0;
      w.neckSnowVisible = true;
      w.snoutSnowVisible = false;
      w.hornSnowVisible = false;
      ctx.clipNonce += 1;
      ctx.state = 'SNOW_REACT';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({
        type: 'snow_neck_catch',
        snowballId: sb.id,
        x: sb.x,
        y: sb.y,
        z: sb.z,
      });
      return;
    }

    if (ctx.isTriceratops()) {
      let dirX = sb.x - ctx.x;
      let dirZ = sb.z - ctx.z;
      if (w.activeSnowman?.active && !w.activeSnowman.readyToSmash) {
        dirX = w.activeSnowman.x - sb.x;
        dirZ = w.activeSnowman.z - sb.z;
      }
      const len = Math.hypot(dirX, dirZ) || 1;
      ctx.pendingEvents.push({
        type: 'snow_trike_push',
        snowballId: sb.id,
        dirX: dirX / len,
        dirZ: dirZ / len,
        x: sb.x,
        y: sb.y,
        z: sb.z,
      });
      w.cooldown = 2.4;
      ctx.clipNonce += 1;
      ctx.state = 'HAPPY_HOP';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'happy_hop' });
      return;
    }

    w.rexSnowToggle = !w.rexSnowToggle;
    if (w.rexSnowToggle) {
      w.reactKind = 'brain_freeze';
      w.reactPhase = 0;
      w.snoutSnowVisible = false;
      ctx.clipNonce += 1;
      ctx.state = 'SNOW_REACT';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({
        type: 'snow_brain_freeze',
        snowballId: sb.id,
        x: sb.x,
        y: sb.y,
        z: sb.z,
      });
    } else {
      ctx.pendingEvents.push({
        type: 'snow_kick',
        snowballId: sb.id,
        x: sb.x,
        y: sb.y,
        z: sb.z,
        targetX: playerPos.x,
        targetY: area.floorY + 1.05,
        targetZ: playerPos.z,
      });
      w.cooldown = 2.0;
      ctx.clipNonce += 1;
      ctx.state = 'HAPPY_HOP';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'happy_hop' });
    }
    return;
  }

  if (shouldReplanToward(ctx, safeGoal.x, safeGoal.z)) {
    ctx.nav.repathTimer = 0.25;
    ctx.nav.pathQueue =
      ctx.nav.currentSurfaceId === null
        ? findFloorPath(area, ctx.x, ctx.z, safeGoal.x, safeGoal.z)
        : [safeGoal];
  }
  const status = followPath(ctx, area, cfg.runSpeedMps * 1.08, dt, true);
  if (status === 'stuck' || ctx.stateTimer > 7.0) {
    w.cooldown = 3.2;
    emitTargetUnreachable(ctx, 'snowball', sb.x, sb.z);
  }
};

export const stepSnowReact: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const w = ctx.winter;
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  switch (w.reactKind) {
    case 'brain_freeze':
      if (ctx.stateTimer >= 0.65 && w.reactPhase === 0) {
        w.reactPhase = 1;
        w.reactActionSent = false;
        ctx.clipNonce += 1;
        ctx.pendingEvents.push({ type: 'sneeze_inhale' });
      } else if (ctx.stateTimer >= 1.45 && w.reactPhase === 1) {
        w.reactPhase = 2;
        w.reactActionSent = false;
        ctx.clipNonce += 1;
      } else if (w.reactPhase === 2 && !w.reactActionSent && ctx.stateTimer >= 2.16) {
        w.reactActionSent = true;
        ctx.pendingEvents.push({
          type: 'snow_frost_sneeze',
          x: ctx.x,
          y: ctx.y + 0.28 * getPetScale(ctx.profile),
          z: ctx.z,
          flingBack: false,
        });
      } else if (ctx.stateTimer >= 2.9) {
        w.cooldown = 1.8;
        ctx.celebrateHop();
      }
      break;
    case 'nose_boop':
      if (ctx.stateTimer >= 1.15 && w.reactPhase === 0) {
        w.reactPhase = 1;
        w.reactActionSent = false;
        ctx.clipNonce += 1;
        ctx.pendingEvents.push({ type: 'sneeze_inhale' });
      } else if (w.reactPhase === 1 && !w.reactActionSent && ctx.stateTimer >= 1.86) {
        w.reactActionSent = true;
        w.snoutSnowVisible = false;
        ctx.pendingEvents.push({
          type: 'snow_frost_sneeze',
          x: ctx.x,
          y: ctx.y + 0.28 * getPetScale(ctx.profile),
          z: ctx.z,
          flingBack: true,
        });
      } else if (ctx.stateTimer >= 2.6) {
        w.snoutSnowVisible = false;
        w.cooldown = 1.6;
        ctx.celebrateHop();
      }
      break;
    case 'horn_kebab':
      if (ctx.stateTimer >= 0.95 && w.reactPhase === 0) {
        w.reactPhase = 1;
        w.reactActionSent = false;
        ctx.clipNonce += 1;
        ctx.pendingEvents.push({ type: 'spar_paw_scrape' });
      } else if (ctx.stateTimer >= 1.55 && w.reactPhase === 1) {
        w.reactPhase = 2;
        w.reactActionSent = false;
        ctx.clipNonce += 1;
      } else if (w.reactPhase === 2 && !w.reactActionSent && ctx.stateTimer >= 1.83) {
        w.reactActionSent = true;
        w.hornSnowVisible = false;
        ctx.pendingEvents.push({
          type: 'snow_horn_fling',
          x: ctx.x,
          y: ctx.y + 0.28 * getPetScale(ctx.profile),
          z: ctx.z,
          targetX: playerPos.x,
          targetY: area.floorY + 1.1,
          targetZ: playerPos.z,
        });
      } else if (ctx.stateTimer >= 2.58) {
        w.hornSnowVisible = false;
        w.cooldown = 1.8;
        ctx.celebrateHop();
      }
      break;
    case 'neck_snow_ring':
      if (ctx.stateTimer >= 1.1 && w.reactPhase === 0) {
        w.reactPhase = 1;
        w.reactActionSent = false;
        ctx.clipNonce += 1;
      } else if (w.reactPhase === 1 && !w.reactActionSent && ctx.stateTimer >= 1.46) {
        w.reactActionSent = true;
        w.neckSnowVisible = false;
        ctx.pendingEvents.push({
          type: 'snow_neck_shake',
          x: ctx.x,
          y: ctx.y + 0.34 * getPetScale(ctx.profile),
          z: ctx.z,
        });
      } else if (ctx.stateTimer >= 2.55) {
        w.neckSnowVisible = false;
        w.cooldown = 1.7;
        ctx.celebrateHop();
      }
      break;
    case 'buddy_shake':
      if (ctx.stateTimer >= 1.05) {
        w.cooldown = 1.2;
        ctx.celebrateHop();
      }
      break;
  }
};

export const stepSnowBomberSwoop: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const w = ctx.winter;
  const f = ctx.flight;
  if (!w.activeSnowball || w.activeSnowball.mode === 'held') {
    f.flyWaypointsLeft = 1;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  const sb = w.activeSnowball;
  const speedSb = Math.hypot(sb.vx, sb.vy, sb.vz);
  const isHighFast = sb.mode === 'airborne' && sb.y > area.floorY + 0.52 && speedSb > 1.35;
  SCRATCH_SNOW_PT.x = sb.x + (isHighFast ? sb.vx * 0.14 : 0);
  SCRATCH_SNOW_PT.y = Math.max(area.floorY + 0.16, sb.y + 0.08);
  SCRATCH_SNOW_PT.z = sb.z + (isHighFast ? sb.vz * 0.14 : 0);
  flyToward3D(ctx, area, SCRATCH_SNOW_PT, cfg.flightSpeedMps * 1.45, dt, false);
  const dist3 = Math.hypot(sb.x - ctx.x, sb.y - ctx.y, sb.z - ctx.z);
  if (dist3 <= 0.34) {
    ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.18);
    grantBond(ctx, 18, 'snowball', { milestoneTrigger: 'first_play_or_feed' });
    if (isHighFast) {
      ctx.pendingEvents.push({
        type: 'snow_air_shred',
        snowballId: sb.id,
        x: sb.x,
        y: sb.y,
        z: sb.z,
      });
      ctx.pendingEvents.push({ type: 'chirp', energy: 1.0 });
      w.cooldown = 2.0;
      f.flyWaypointsLeft = 1;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    } else {
      w.carryingSnowballInTalons = true;
      w.bomberDropped = false;
      w.bomberDropTimer = 0;
      ctx.pendingEvents.push({
        type: 'snow_bomber_grab',
        snowballId: sb.id,
        x: sb.x,
        y: sb.y,
        z: sb.z,
      });
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.96 });
      ctx.state = 'SNOW_BOMBER_FLY';
      ctx.stateTimer = 0;
    }
    return;
  }
  if (ctx.stateTimer > 4.5) {
    w.cooldown = 1.6;
    f.flyWaypointsLeft = 1;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
  }
};

export const stepSnowBomberFly: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const w = ctx.winter;
  const f = ctx.flight;
  const dropAimX = w.bomberTarget ? w.bomberTarget.x : playerPos.x * 0.72 + area.centerX * 0.28;
  const dropAimZ = w.bomberTarget ? w.bomberTarget.z : playerPos.z * 0.72 + area.centerZ * 0.28;
  const safeAim = clampToPlayArea(area, dropAimX, dropAimZ);
  SCRATCH_SNOW_PT.x = safeAim.x;
  SCRATCH_SNOW_PT.y = area.floorY + 1.38;
  SCRATCH_SNOW_PT.z = safeAim.z;
  flyToward3D(ctx, area, SCRATCH_SNOW_PT, cfg.flightSpeedMps * 1.18, dt, false);
  const horiz = Math.hypot(SCRATCH_SNOW_PT.x - ctx.x, SCRATCH_SNOW_PT.z - ctx.z);
  const highEnough = ctx.y >= area.floorY + 1.12;
  if (!w.bomberDropped && ((horiz < 0.34 && highEnough) || ctx.stateTimer > 2.8)) {
    w.bomberDropped = true;
    w.carryingSnowballInTalons = false;
    w.bomberDropTimer = 0.65;
    ctx.pendingEvents.push({
      type: 'snow_bomber_drop',
      x: ctx.x,
      y: ctx.y - 0.08,
      z: ctx.z,
      vx: (safeAim.x - ctx.x) * 0.8,
      vz: (safeAim.z - ctx.z) * 0.8,
    });
    ctx.pendingEvents.push({ type: 'chirp', energy: 1.0 });
  }
  if (w.bomberDropped) {
    w.bomberDropTimer -= dt;
    if (w.bomberDropTimer <= 0) {
      w.cooldown = 2.6;
      f.flyWaypointsLeft = 1;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    }
  }
};

export const stepSnowmanSmash: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const w = ctx.winter;
  const f = ctx.flight;
  if (!w.activeSnowman?.active && !w.snowmanSmashHitSent) {
    ctx.state = w.snowmanSmashFlying ? 'FLY_PATROL' : 'IDLE';
    w.snowmanSmashFlying = false;
    ctx.stateTimer = 0;
    return;
  }
  const tx = w.snowmanSmashTarget.x;
  const ty = w.snowmanSmashTarget.y;
  const tz = w.snowmanSmashTarget.z;
  if (w.snowmanSmashFlying && ctx.isFlyingSpecies()) {
    SCRATCH_SNOW_PT.x = tx;
    SCRATCH_SNOW_PT.y = ty + 0.24;
    SCRATCH_SNOW_PT.z = tz;
    flyToward3D(ctx, area, SCRATCH_SNOW_PT, cfg.flightSpeedMps * 1.5, dt, false);
    if (!w.snowmanSmashHitSent && Math.hypot(tx - ctx.x, ty + 0.22 - ctx.y, tz - ctx.z) < 0.38) {
      w.snowmanSmashHitSent = true;
      ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.24);
      grantBond(ctx, 20, 'snowball', { milestoneTrigger: 'first_play_or_feed' });
      ctx.pendingEvents.push({ type: 'snowman_smash_impact', x: tx, y: ty + 0.2, z: tz });
      ctx.pendingEvents.push({ type: 'chirp', energy: 1.0 });
      w.cooldown = 2.5;
      w.snowmanSmashFlying = false;
      f.flyWaypointsLeft = 1;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    } else if (ctx.stateTimer > 4.5) {
      w.snowmanSmashFlying = false;
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    }
    return;
  }

  if (ctx.nav.currentSurfaceId !== null) {
    initiateHopDown(ctx, area, null);
    return;
  }
  switch (w.snowmanSmashPhase) {
    case 'prep':
      faceToward(ctx, tx, tz, dt, cfg.turnSpeedRadPerSec * 2.2);
      if (ctx.stateTimer >= 0.65) {
        w.snowmanSmashPhase = 'charge';
        ctx.stateTimer = 0;
        ctx.clipNonce += 1;
        ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, tx, tz);
        if (ctx.isTriceratops()) {
          ctx.pendingEvents.push({ type: 'spar_paw_scrape' });
        }
      }
      break;
    case 'charge': {
      const dist = Math.hypot(tx - ctx.x, tz - ctx.z);
      if (dist <= 0.42) {
        w.snowmanSmashPhase = 'celebrate';
        ctx.stateTimer = 0;
        ctx.clipNonce += 1;
        ctx.nav.pathQueue = [];
      } else {
        const status = followPath(ctx, area, cfg.runSpeedMps * 1.24, dt, true);
        if (status === 'stuck' || ctx.stateTimer > 4.0) {
          w.cooldown = 3.2;
          emitTargetUnreachable(ctx, 'snowball', tx, tz);
        }
      }
      break;
    }
    case 'celebrate':
      if (!w.snowmanSmashHitSent && ctx.stateTimer >= 0.3) {
        w.snowmanSmashHitSent = true;
        ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.25);
        grantBond(ctx, 20, 'snowball', { milestoneTrigger: 'first_play_or_feed' });
        ctx.pendingEvents.push({ type: 'snowman_smash_impact', x: tx, y: ty + 0.2, z: tz });
      }
      if (ctx.stateTimer >= (ctx.isBrachiosaurus() ? 1.0 : 0.92)) {
        w.cooldown = 2.4;
        ctx.celebrateHop();
      }
      break;
  }
};
