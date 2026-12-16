import { computeFlightPeerSteer, computePeerAvoidanceSteer } from '../domain/dinoBody.ts';
import { getSpeciesConfig } from '../domain/species.ts';
import { getPetScale } from '../domain/petState.ts';
import {
  clampToHopSurface,
  clampToPlayArea,
  findFloorPathDetailed,
  getAirspaceSteerPush,
  getBodyOverheadClearanceY,
  getHideoutById,
  getHighRoostById,
  getHopSurfaceById,
  getNestFrontEntryPoint,
  getObstacleClearanceAndNormal,
  getOverheadClearanceY,
  hasClearFloorLine,
  isAirspaceClear,
  isPointOnHopSurface,
  isPointReachable,
  isPointWalkable,
  NEST_CUSHION_Y_OFFSET,
  nearestLaunchPoint,
  stepFloorSafe,
  type HopSurface,
  type RoomPlayArea,
  type Vec2,
} from '../navigation/roomGraph.ts';
import {
  normalizeAngle,
  type BallStimulus,
  type BrainContext,
  type TakeoffNextState,
  type TreatStimulus,
  type UnreachableTargetKind,
  type WorldPoint3,
} from './types.ts';

/**
 * Self-healing pose invariant: guarantees the dino can NEVER get stuck at NaN/Infinity
 * or vanish outside the room even if WebXR delivers a corrupted frame or empty mesh Box3.
 */
export function sanitizePose(ctx: BrainContext, area: RoomPlayArea | null): void {
  const safeX = area ? area.centerX : ctx.nav.nestX;
  const safeZ = area ? area.centerZ : ctx.nav.nestZ;
  const safeFloorY = area ? area.floorY : 0;
  const maxTether = area ? Math.max(6.5, Math.hypot(area.halfWidth, area.halfDepth) + 2.5) : 6.5;

  const badPos =
    !Number.isFinite(ctx.x) ||
    !Number.isFinite(ctx.y) ||
    !Number.isFinite(ctx.z) ||
    Math.hypot(ctx.x - safeX, ctx.z - safeZ) > maxTether ||
    ctx.y < safeFloorY - 0.6 ||
    ctx.y > safeFloorY + 3.4;

  if (badPos) {
    ctx.x = Number.isFinite(ctx.nav.nestX) ? ctx.nav.nestX : safeX;
    ctx.z = Number.isFinite(ctx.nav.nestZ) ? ctx.nav.nestZ : safeZ;
    ctx.y = ctx.isFlyingSpecies() ? safeFloorY + 0.95 : safeFloorY;
    ctx.flight.perchedOnHand = false;
    ctx.flight.perchedHandSide = null;
    ctx.flight.currentRoostId = null;
    ctx.flight.activeWallCling = null;
    if (ctx.isHatchedAndReady()) {
      ctx.state = ctx.isFlyingSpecies() ? 'FLY_PATROL' : 'IDLE';
      ctx.stateTimer = 0;
    }
  }
  if (!Number.isFinite(ctx.yaw)) ctx.yaw = 0;
  if (!Number.isFinite(ctx.pitch)) ctx.pitch = 0;
  if (!Number.isFinite(ctx.roll)) ctx.roll = 0;
}

export function resetStuckTracker(ctx: BrainContext): void {
  ctx.nav.stuckTimer = 0;
  ctx.nav.stuckReplanCount = 0;
  ctx.nav.stuckAnchorX = ctx.x;
  ctx.nav.stuckAnchorZ = ctx.z;
  ctx.nav.netWindowTimer = 0;
  ctx.nav.netWindowAnchorX = ctx.x;
  ctx.nav.netWindowAnchorZ = ctx.z;
  ctx.nav.blockedPathStreak = 0;
  ctx.nav.lastTrackedState = ctx.state;
  ctx.nav.lastPathReachable = true;
}

export function emitTargetUnreachable(
  ctx: BrainContext,
  targetKind: UnreachableTargetKind,
  x: number,
  z: number,
): void {
  ctx.nav.pathQueue = [];
  ctx.nav.isRunning = false;
  resetStuckTracker(ctx);
  ctx.bond.activeThought = 'confused_blocked';
  ctx.bond.thoughtSource = 'confused';
  ctx.bond.thoughtVisibleTimer = 3.0;
  ctx.pendingEvents.push({
    type: 'target_unreachable',
    targetKind,
    x,
    z,
  });
  ctx.performTrick('curious_tilt', false);
}

export function isTreatIgnored(ctx: BrainContext, treat: TreatStimulus | null): boolean {
  if (!treat || treat.held || !ctx.nav.ignoredTreatPos) return false;
  return Math.hypot(treat.x - ctx.nav.ignoredTreatPos.x, treat.z - ctx.nav.ignoredTreatPos.z) < 0.35;
}

export function isBallIgnored(ctx: BrainContext, ball: BallStimulus | null): boolean {
  if (!ball || !ball.active || ball.carried || !ctx.nav.ignoredBallPos) return false;
  return Math.hypot(ball.x - ctx.nav.ignoredBallPos.x, ball.z - ctx.nav.ignoredBallPos.z) < 0.35;
}

export function clampToCurrentSurface(ctx: BrainContext, area: RoomPlayArea, x: number, z: number): Vec2 {
  const surf = getHopSurfaceById(area, ctx.nav.currentSurfaceId);
  if (surf) return clampToHopSurface(surf, x, z);
  return clampToPlayArea(area, x, z);
}

/**
 * Only triggers a periodic chase replan when `pathQueue` is empty OR the moving target drifted
 * `> 0.16 m` from our current final waypoint (prevents 4 Hz A* path resets from twitching around corners!).
 */
export function shouldReplanToward(ctx: BrainContext, goalX: number, goalZ: number): boolean {
  if (ctx.nav.pathQueue.length === 0) return true;
  if (ctx.nav.repathTimer > 0) return false;
  const curLast = ctx.nav.pathQueue[ctx.nav.pathQueue.length - 1];
  return Math.hypot(goalX - curLast.x, goalZ - curLast.z) > 0.16;
}

/**
 * Pure-pursuit lookahead carrot along `ctx.nav.pathQueue` (zero GC):
 * prevents corner-waypoint orbiting while NEVER cutting across an obstacle corner (`hasClearFloorLine` guard)!
 */
function computeLookaheadTarget(ctx: BrainContext, area: RoomPlayArea, lookaheadM = 0.26): Vec2 {
  const q = ctx.nav.pathQueue;
  if (q.length === 1) {
    ctx.nav.lookaheadScratch.x = q[0].x;
    ctx.nav.lookaheadScratch.z = q[0].z;
    return ctx.nav.lookaheadScratch;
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
    const dToA = Math.hypot(a.x - ctx.x, a.z - ctx.z);
    const proj = ((ctx.x - a.x) * abx + (ctx.z - a.z) * abz) / abLen2;
    if (dToA <= 0.16 || (proj >= 0.2 && dToA <= 0.3 && hasClearFloorLine(area, ctx.x, ctx.z, b.x, b.z))) {
      q.shift();
      continue;
    }
    break;
  }

  if (q.length === 1) {
    ctx.nav.lookaheadScratch.x = q[0].x;
    ctx.nav.lookaheadScratch.z = q[0].z;
    return ctx.nav.lookaheadScratch;
  }

  // Walk `lookaheadM` forward along segments starting from current position -> q[0] -> q[1] ...
  // If advancing past q[0] onto a turn would cut across an obstacle corner, aim directly at q[0]!
  let rem = lookaheadM;
  let px = ctx.x;
  let pz = ctx.z;
  for (let i = 0; i < q.length; i++) {
    const wp = q[i];
    const sx = wp.x - px;
    const sz = wp.z - pz;
    const segLen = Math.hypot(sx, sz);
    if (segLen >= rem && segLen > 1e-4) {
      const t = rem / segLen;
      const candX = px + sx * t;
      const candZ = pz + sz * t;
      if (i === 0 || hasClearFloorLine(area, ctx.x, ctx.z, candX, candZ)) {
        ctx.nav.lookaheadScratch.x = candX;
        ctx.nav.lookaheadScratch.z = candZ;
      } else {
        ctx.nav.lookaheadScratch.x = q[0].x;
        ctx.nav.lookaheadScratch.z = q[0].z;
      }
      return ctx.nav.lookaheadScratch;
    }
    rem -= segLen;
    px = wp.x;
    pz = wp.z;
  }

  const last = q[q.length - 1];
  if (hasClearFloorLine(area, ctx.x, ctx.z, last.x, last.z)) {
    ctx.nav.lookaheadScratch.x = last.x;
    ctx.nav.lookaheadScratch.z = last.z;
  } else {
    ctx.nav.lookaheadScratch.x = q[0].x;
    ctx.nav.lookaheadScratch.z = q[0].z;
  }
  return ctx.nav.lookaheadScratch;
}

export function followPath(
  ctx: BrainContext,
  area: RoomPlayArea,
  speed: number,
  dt: number,
  fast: boolean,
): 'moving' | 'arrived' | 'stuck' {
  // 1. Short-horizon no-progress stuck detector (5 cm displacement resets timer)
  if (Math.hypot(ctx.x - ctx.nav.stuckAnchorX, ctx.z - ctx.nav.stuckAnchorZ) >= 0.05) {
    ctx.nav.stuckAnchorX = ctx.x;
    ctx.nav.stuckAnchorZ = ctx.z;
    ctx.nav.stuckTimer = 0;
    ctx.nav.stuckReplanCount = 0;
  } else if (ctx.nav.pathQueue.length > 0 && dt > 0) {
    ctx.nav.stuckTimer += dt;
  }

  // 2. Rolling net-displacement window (0.85s): catches ±5cm corner oscillation/jitter that would
  //    otherwise keep resetting `stuckTimer` without making real forward progress!
  let netProgressStalled = false;
  if (ctx.nav.pathQueue.length > 0 && dt > 0) {
    ctx.nav.netWindowTimer += dt;
    if (ctx.nav.netWindowTimer >= 0.85) {
      const netMoved = Math.hypot(ctx.x - ctx.nav.netWindowAnchorX, ctx.z - ctx.nav.netWindowAnchorZ);
      ctx.nav.netWindowTimer = 0;
      ctx.nav.netWindowAnchorX = ctx.x;
      ctx.nav.netWindowAnchorZ = ctx.z;
      if (netMoved < 0.11) {
        netProgressStalled = true;
      }
    }
  }

  while (ctx.nav.pathQueue.length > 0) {
    const next = ctx.nav.pathQueue[0];
    const dist = Math.hypot(next.x - ctx.x, next.z - ctx.z);
    const tol = ctx.nav.pathQueue.length > 1 ? 0.17 : 0.13;
    if (dist <= tol) {
      ctx.nav.pathQueue.shift();
      ctx.nav.stuckTimer = 0;
      ctx.nav.blockedPathStreak = 0;
      continue;
    }

    // Stuck / no-progress recovery: if wedged against a rotated corner or oscillating in place,
    // gently ease toward walkable floor (zero warping!), force an immediate A* replan, or return 'stuck' cleanly!
    if (ctx.nav.currentSurfaceId === null && (ctx.nav.stuckTimer >= 0.5 || netProgressStalled)) {
      ctx.nav.stuckTimer = 0;
      netProgressStalled = false;
      ctx.nav.stuckReplanCount += 1;
      if (ctx.nav.recentStuckSpot) {
        ctx.nav.recentStuckSpot.x = ctx.x;
        ctx.nav.recentStuckSpot.z = ctx.z;
        ctx.nav.recentStuckSpot.radius = 0.65;
      } else {
        ctx.nav.recentStuckSpot = { x: ctx.x, z: ctx.z, radius: 0.65 };
      }
      ctx.nav.recentStuckTimer = 5.0;
      if (!isPointWalkable(area, ctx.x, ctx.z)) {
        const freed = clampToPlayArea(area, ctx.x, ctx.z);
        const fdx = freed.x - ctx.x;
        const fdz = freed.z - ctx.z;
        const fd = Math.hypot(fdx, fdz);
        if (fd > 1e-4) {
          const stepOut = Math.min(fd, Math.min(0.035, Math.max(0.03, 0.95 * dt)));
          ctx.x += (fdx / fd) * stepOut;
          ctx.z += (fdz / fd) * stepOut;
        }
      }
      if (ctx.nav.stuckReplanCount >= 3) {
        ctx.nav.pathQueue = [];
        return 'stuck';
      }
      const finalGoal = ctx.nav.pathQueue[ctx.nav.pathQueue.length - 1];
      const res = findFloorPathDetailed(area, ctx.x, ctx.z, finalGoal.x, finalGoal.z);
      ctx.nav.lastPathReachable = res.reachable;
      ctx.nav.pathQueue = res.path;
      ctx.nav.repathTimer = 0.35;
      ctx.nav.blockedPathStreak = 0;
      if (ctx.nav.pathQueue.length === 0) return 'stuck';
      const lastWp = ctx.nav.pathQueue[ctx.nav.pathQueue.length - 1];
      if (!res.reachable && Math.hypot(lastWp.x - ctx.x, lastWp.z - ctx.z) <= 0.22) {
        ctx.nav.pathQueue = [];
        return 'stuck';
      }
      const freshNext = ctx.nav.pathQueue[0];
      if (Math.hypot(freshNext.x - ctx.x, freshNext.z - ctx.z) <= 0.13) {
        ctx.nav.pathQueue.shift();
        continue;
      }
      const carrot = computeLookaheadTarget(ctx, area, 0.26);
      moveToward(ctx, area, carrot.x, carrot.z, speed, dt, fast);
      return 'moving';
    }

    // If Quest 3 / ARCore updated the room mesh mid-walk and an obstacle blocks the active segment,
    // apply 2-tick hysteresis so 1-frame scan-edge jitter never causes left/right path flip-flopping!
    if (ctx.nav.currentSurfaceId === null && dist > 0.14) {
      if (!hasClearFloorLine(area, ctx.x, ctx.z, next.x, next.z)) {
        ctx.nav.blockedPathStreak += 1;
        if (ctx.nav.repathTimer <= 0 && ctx.nav.blockedPathStreak >= 2) {
          ctx.nav.repathTimer = 0.4;
          ctx.nav.blockedPathStreak = 0;
          const finalGoal = ctx.nav.pathQueue[ctx.nav.pathQueue.length - 1];
          const res = findFloorPathDetailed(area, ctx.x, ctx.z, finalGoal.x, finalGoal.z);
          ctx.nav.lastPathReachable = res.reachable;
          ctx.nav.pathQueue = res.path;
          if (ctx.nav.pathQueue.length === 0) return 'arrived';
          const freshNext = ctx.nav.pathQueue[0];
          if (Math.hypot(freshNext.x - ctx.x, freshNext.z - ctx.z) <= 0.13) {
            ctx.nav.pathQueue.shift();
            continue;
          }
          const carrot = computeLookaheadTarget(ctx, area, 0.26);
          moveToward(ctx, area, carrot.x, carrot.z, speed, dt, fast);
          return 'moving';
        }
      } else {
        ctx.nav.blockedPathStreak = 0;
      }
    }

    const carrot = ctx.nav.currentSurfaceId === null ? computeLookaheadTarget(ctx, area, 0.26) : next;
    moveToward(ctx, area, carrot.x, carrot.z, speed, dt, fast);
    return 'moving';
  }
  return 'arrived';
}

export function moveToward(
  ctx: BrainContext,
  area: RoomPlayArea,
  tx: number,
  tz: number,
  maxSpeed: number,
  dt: number,
  fast: boolean,
): void {
  const cfg = getSpeciesConfig(ctx.profile.speciesId);
  const dx = tx - ctx.x;
  const dz = tz - ctx.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return;

  let steerX = dx / dist;
  let steerZ = dz / dist;

  // Gentle wall-glancing steering: nudge away smoothly when close (< 11 cm) AND heading into the obstacle,
  // breaking corner deadlocks without fighting parallel hallway walking!
  if (ctx.nav.currentSurfaceId === null) {
    const clr = getObstacleClearanceAndNormal(area, ctx.x, ctx.z, ctx.nav.clrScratch);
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

  let peerSpeedScale = 1;
  const pn = ctx.nav.peerNav;
  if (pn.peers.length > 1) {
    const crouchY = ctx.hide.crouchBlend > 0.1 ? 0.68 : 1;
    const ps = computePeerAvoidanceSteer(
      ctx.profile.speciesId,
      ctx,
      getPetScale(ctx.profile),
      crouchY,
      steerX,
      steerZ,
      pn,
    );
    steerX = ps.steerX;
    steerZ = ps.steerZ;
    peerSpeedScale = ps.speedScale;
  }

  const desiredYaw = Math.atan2(steerX, steerZ);
  const diff = normalizeAngle(desiredYaw - ctx.yaw);
  const turnBoost = Math.abs(diff) > 0.85 ? 1.7 : 1.25;
  const maxTurn = cfg.turnSpeedRadPerSec * (fast ? Math.max(1.45, turnBoost) : turnBoost) * dt;
  ctx.yaw = normalizeAngle(ctx.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));

  // Blend movement direction toward `steer` (not purely lagged `ctx.yaw`) so tight corners never
  // wedge the dino nose-first while `stepFloorSafe` slides sideways!
  const alignFactor = Math.max(0.32, Math.cos(Math.min(Math.abs(diff), Math.PI * 0.5)));
  const step = Math.min(dist, maxSpeed * alignFactor * peerSpeedScale * dt);
  const yawDirX = Math.sin(ctx.yaw);
  const yawDirZ = Math.cos(ctx.yaw);
  const moveDirX = yawDirX * 0.45 + steerX * 0.55;
  const moveDirZ = yawDirZ * 0.45 + steerZ * 0.55;
  const mdLen = Math.hypot(moveDirX, moveDirZ);
  const dirX = mdLen > 1e-4 ? moveDirX / mdLen : steerX;
  const dirZ = mdLen > 1e-4 ? moveDirZ / mdLen : steerZ;

  const candX = ctx.x + dirX * step;
  const candZ = ctx.z + dirZ * step;
  const nextPos =
    ctx.nav.currentSurfaceId === null
      ? stepFloorSafe(area, ctx.x, ctx.z, candX, candZ)
      : clampToCurrentSurface(ctx, area, candX, candZ);
  const actualDx = nextPos.x - ctx.x;
  const actualDz = nextPos.z - ctx.z;
  const moved = Math.hypot(actualDx, actualDz);
  ctx.x = nextPos.x;
  ctx.z = nextPos.z;

  // Velocity-driven yaw alignment: when sliding along a rotated wall/corner, softly turn visual yaw
  // toward actual travel direction so the dino smoothly curves around furniture instead of staring into it!
  if (moved > 0.004 && ctx.nav.currentSurfaceId === null) {
    const actualYaw = Math.atan2(actualDx, actualDz);
    const slideDiff = normalizeAngle(actualYaw - ctx.yaw);
    ctx.yaw = normalizeAngle(ctx.yaw + Math.max(-maxTurn * 0.75, Math.min(maxTurn * 0.75, slideDiff)));
  }

  ctx.nav.stepAccum += moved;
  const stride = fast ? 0.22 : 0.18;
  if (ctx.nav.stepAccum >= stride) {
    ctx.nav.stepAccum -= stride;
    ctx.pendingEvents.push({ type: 'footstep' });
  }
}

export function flyToward3D(
  ctx: BrainContext,
  area: RoomPlayArea,
  target: WorldPoint3,
  speed: number,
  dt: number,
  allowGlide: boolean,
  allowWallEdge = false,
): boolean {
  const cfg = getSpeciesConfig(ctx.profile.speciesId);
  let dx = target.x - ctx.x;
  let dy = target.y - ctx.y;
  let dz = target.z - ctx.z;
  const dist3 = Math.hypot(dx, dy, dz);
  if (dist3 <= 0.14) return true;

  // 3D wall & tall-obstacle awareness + proactive peer avoidance (climb over tall buddies like Brachio!)
  if (!allowWallEdge) {
    const push = getAirspaceSteerPush(area, ctx.x, ctx.y, ctx.z, 0.44, ctx.nav.airPushScratch);
    if (push.x !== 0 || push.z !== 0) {
      const horizScale = Math.max(0.45, Math.min(1.4, dist3));
      dx += push.x * horizScale * 0.75;
      dz += push.z * horizScale * 0.75;
    }
  }
  if (ctx.nav.peerNav.peers.length > 1) {
    const fp = computeFlightPeerSteer(ctx.profile.speciesId, ctx, getPetScale(ctx.profile), ctx.nav.peerNav);
    dx += fp.pushX;
    dy += fp.pushY;
    dz += fp.pushZ;
  }

  const steerDist3 = Math.hypot(dx, dy, dz);
  const horizDist = Math.hypot(dx, dz);

  let yawDelta = 0;
  if (horizDist > 0.04) {
    const desiredYaw = Math.atan2(dx, dz);
    const diff = normalizeAngle(desiredYaw - ctx.yaw);
    const maxTurn = cfg.turnSpeedRadPerSec * 1.15 * dt;
    yawDelta = Math.max(-maxTurn, Math.min(maxTurn, diff));
    ctx.yaw = normalizeAngle(ctx.yaw + yawDelta);
  }

  const yawRate = dt > 1e-4 ? yawDelta / dt : 0;
  const targetRoll = Math.max(-0.52, Math.min(0.52, -yawRate * 0.24));
  const targetPitch = Math.max(-0.34, Math.min(0.34, -Math.atan2(dy, Math.max(0.15, horizDist)) * 0.55));
  const attBlend = 1 - Math.exp(-dt * 8);
  ctx.roll += (targetRoll - ctx.roll) * attBlend;
  ctx.pitch += (targetPitch - ctx.pitch) * attBlend;

  const step = Math.min(dist3, speed * dt);
  const invD = 1 / Math.max(1e-4, steerDist3);
  let nextX = ctx.x + dx * invD * step;
  let nextY = ctx.y + dy * invD * step;
  let nextZ = ctx.z + dz * invD * step;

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
      isAirspaceClear(area, ctx.x, ctx.y, ctx.z, 0.22)
    ) {
      // Gently climb over medium obstacles or slide along the tangent push instead of clipping!
      const push = getAirspaceSteerPush(area, nextX, nextY, nextZ, 0.44, ctx.nav.airPushScratch);
      const pLen = Math.hypot(push.x, push.z);
      if (pLen > 1e-4) {
        const nx = push.x / pLen;
        const nz = push.z / pLen;
        const tx = -nz;
        const tz = nx;
        const moveX = nextX - ctx.x;
        const moveZ = nextZ - ctx.z;
        const proj = moveX * tx + moveZ * tz;
        const slideX = ctx.x + tx * proj + nx * 0.015;
        const slideZ = ctx.z + tz * proj + nz * 0.015;
        if (isAirspaceClear(area, slideX, nextY, slideZ, 0.2)) {
          nextX = slideX;
          nextZ = slideZ;
        } else if (nextY < area.floorY + 2.05) {
          nextX = ctx.x + nx * step * 0.35;
          nextZ = ctx.z + nz * step * 0.35;
          nextY = Math.min(area.floorY + 2.25, ctx.y + step * 0.65);
        } else {
          nextX = ctx.x;
          nextZ = ctx.z;
        }
      }
    }
  }

  ctx.x = nextX;
  ctx.z = nextZ;
  ctx.y = nextY;

  // Alternate natural soaring glides with rhythmic wingbeats during cruise flight
  if (allowGlide) {
    ctx.flight.flyGlideTimer -= dt;
    if (ctx.flight.flyGlideTimer <= 0) {
      ctx.flight.flyGlideMode = !ctx.flight.flyGlideMode && dy <= 0.12;
      ctx.flight.flyGlideTimer = ctx.flight.flyGlideMode ? 1.1 + ctx.rng() * 1.1 : 1.5 + ctx.rng() * 1.4;
    }
    if (dy > 0.2) {
      ctx.flight.flyGlideMode = false;
    }
  } else {
    ctx.flight.flyGlideMode = false;
  }

  if (!ctx.flight.flyGlideMode) {
    ctx.flight.flapSoundTimer -= dt;
    if (ctx.flight.flapSoundTimer <= 0) {
      ctx.flight.flapSoundTimer = 0.56;
      ctx.pendingEvents.push({ type: 'wing_flap', intensity: dy > 0.15 ? 0.85 : 0.62 });
    }
  }

  return Math.hypot(target.x - ctx.x, target.y - ctx.y, target.z - ctx.z) <= 0.15;
}

export function faceToward(
  ctx: BrainContext,
  targetX: number,
  targetZ: number,
  dt: number,
  turnSpeed: number,
): void {
  const desired = Math.atan2(targetX - ctx.x, targetZ - ctx.z);
  const diff = normalizeAngle(desired - ctx.yaw);
  const maxTurn = turnSpeed * dt;
  ctx.yaw = normalizeAngle(ctx.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
}

export function isInsideNestBed(ctx: BrainContext, area?: RoomPlayArea | null): boolean {
  if (
    ctx.isFlyingState() ||
    ctx.flight.perchedOnHand ||
    ctx.nav.currentSurfaceId !== null ||
    ctx.flight.currentRoostId !== null ||
    ctx.state === 'WALL_CLINGING'
  ) {
    return false;
  }
  const nz = area?.nestZone;
  const cx = nz ? nz.x : ctx.nav.nestX;
  const cz = nz ? nz.z : ctx.nav.nestZ;
  const r = nz ? nz.radius - 0.02 : 0.34;
  const dx = ctx.x - cx;
  const dz = ctx.z - cz;
  return dx * dx + dz * dz < r * r;
}

export function isNapTargetInsideNest(ctx: BrainContext, area?: RoomPlayArea | null): boolean {
  const offR = Math.hypot(ctx.playdate.napOffsetX, ctx.playdate.napOffsetZ);
  const thresh = area?.nestZone ? area.nestZone.radius - 0.04 : 0.22;
  return offR < thresh;
}

export function getCurrentSupportY(ctx: BrainContext, area: RoomPlayArea): number {
  const roost = getHighRoostById(area, ctx.flight.currentRoostId);
  if (roost) return roost.y;
  const surf = getHopSurfaceById(area, ctx.nav.currentSurfaceId);
  if (surf) return surf.surfaceY;
  if (
    isInsideNestBed(ctx, area) &&
    (ctx.state === 'SLEEPING' ||
      ctx.state === 'EGG_HATCHING' ||
      ctx.state === 'TRICK' ||
      ctx.state === 'PETTED' ||
      ctx.state === 'TICKLED' ||
      ctx.state === 'HAPPY_HOP')
  ) {
    return area.floorY + NEST_CUSHION_Y_OFFSET;
  }
  return area.floorY;
}

/**
 * Checks whether any part of this grounded dino (center, snout, or tail) is currently beneath
 * a verified `openUnderneath` tabletop or (while hiding/peeking/exiting) a `HideoutSpot`,
 * returning the lowest underside Y.
 *
 * Prevents phantom crouching outside solid-obstacle tables (`openUnderneath !== true`) when
 * dinos are simply walking around the room or chasing toys nearby!
 */
export function getDinoOverheadCeilingY(ctx: BrainContext, area: RoomPlayArea): number | null {
  if (
    !ctx.isHatchedAndReady() ||
    ctx.isMidJump() ||
    ctx.isFlyingState() ||
    ctx.flight.perchedOnHand ||
    ctx.nav.currentSurfaceId !== null ||
    ctx.flight.currentRoostId !== null ||
    ctx.state === 'HIGH_ROOSTED' ||
    ctx.state === 'WALL_CLINGING'
  ) {
    return null;
  }

  const isUnderTableFlow =
    ctx.state === 'UNDER_HIDE' ||
    ctx.state === 'UNDER_PEEK' ||
    ctx.state === 'HIDE_POUNCE_OUT' ||
    (ctx.state === 'HIDE_APPROACH' && ctx.hide.approachPhase === 'duck_under');

  const scale = getPetScale(ctx.profile);
  const moveLookahead = ctx.nav.isRunning ? 0.18 : 0.12;
  const frontExtent =
    (ctx.isTriceratops() ? 0.28 : ctx.isFlyingSpecies() ? 0.19 : 0.16) * scale + moveLookahead;
  const backExtent = (ctx.isTriceratops() ? 0.31 : ctx.isFlyingSpecies() ? 0.14 : 0.24) * scale;
  const bodyPad = (ctx.isTriceratops() ? 0.11 : 0.09) * scale;

  // Use full 3-point snout/tail lookahead against openUnderneath tables (and against all hideouts
  // during explicit under-table hide/peek/pounce states). Outside hideout states, only check
  // solid-obstacle hideouts if the dino's center is physically beneath the tabletop!
  let ceilY = getBodyOverheadClearanceY(
    area,
    ctx.x,
    ctx.z,
    ctx.yaw,
    frontExtent,
    backExtent,
    bodyPad,
    isUnderTableFlow,
  );
  if (!isUnderTableFlow) {
    const centerHideCeil = getOverheadClearanceY(area, ctx.x, ctx.z, 0.02, true);
    if (centerHideCeil !== null && (ceilY === null || centerHideCeil < ceilY)) {
      ceilY = centerHideCeil;
    }
  }
  if (
    ctx.state === 'UNDER_HIDE' ||
    ctx.state === 'UNDER_PEEK' ||
    (ctx.state === 'HIDE_APPROACH' && ctx.hide.approachPhase === 'duck_under')
  ) {
    const activeHideout = getHideoutById(area, ctx.hide.activeHideoutId);
    if (activeHideout && (ceilY === null || activeHideout.ceilingY < ceilY)) {
      ceilY = activeHideout.ceilingY;
    }
  }

  return ceilY !== null && ceilY > ctx.y + 0.04 ? ceilY : null;
}

/**
 * Returns the `HopSurface` a toy or treat is resting/bouncing directly on top of (e.g. coffee table,
 * sofa, or window bench), or `null` for floor or high-airborne targets.
 */
export function shouldHopDownForTarget(
  ctx: BrainContext,
  area: RoomPlayArea,
  tx: number,
  ty: number,
  tz: number,
): boolean {
  if (ctx.nav.currentSurfaceId === null) return false;
  const surf = getHopSurfaceById(area, ctx.nav.currentSurfaceId);
  if (!surf) return true;
  if (!isPointOnHopSurface(surf, tx, tz, 0.14)) return true;
  return ty < surf.surfaceY - 0.08;
}

export function beginParabolicJump(
  ctx: BrainContext,
  area: RoomPlayArea,
  targetSurface: HopSurface | null,
  landingPt: Vec2,
  direction: 'up' | 'down',
): void {
  ctx.nav.hopIsNestTransition = false;
  ctx.nav.hopStart.x = ctx.x;
  ctx.nav.hopStart.y = ctx.y;
  ctx.nav.hopStart.z = ctx.z;
  const endY = targetSurface ? targetSurface.surfaceY : area.floorY;
  ctx.nav.hopEnd.x = landingPt.x;
  ctx.nav.hopEnd.y = endY;
  ctx.nav.hopEnd.z = landingPt.z;
  ctx.nav.hopDestinationSurfaceId = targetSurface ? targetSurface.id : null;
  ctx.nav.hopDuration = direction === 'up' ? 0.74 : 0.64;
  ctx.nav.hopPeakExtra = direction === 'up' ? 0.24 : 0.16;
  ctx.state = direction === 'up' ? 'HOP_UP' : 'HOP_DOWN';
  ctx.stateTimer = 0;
  ctx.nav.pendingHopTarget = null;
  ctx.nav.pathQueue = [];
  ctx.yaw = Math.atan2(ctx.nav.hopEnd.x - ctx.nav.hopStart.x, ctx.nav.hopEnd.z - ctx.nav.hopStart.z);
  ctx.pendingEvents.push({
    type: 'hop_jump',
    direction,
    surfaceLabel: targetSurface?.label ?? 'floor',
  });
  ctx.pendingEvents.push({ type: 'chirp', energy: direction === 'up' ? 0.92 : 0.7 });
}

export function initiateHopDown(
  ctx: BrainContext,
  area: RoomPlayArea,
  onLanded: (() => void) | null,
  preferTarget?: Vec2,
): void {
  const surface = getHopSurfaceById(area, ctx.nav.currentSurfaceId);
  if (!surface) {
    const safeLand = clampToPlayArea(
      area,
      preferTarget ? preferTarget.x : ctx.x,
      preferTarget ? preferTarget.z : ctx.z,
    );
    if (ctx.y > area.floorY + 0.08) {
      ctx.nav.hopLandingAction = onLanded;
      beginParabolicJump(ctx, area, null, safeLand, 'down');
    } else {
      ctx.nav.currentSurfaceId = null;
      ctx.y = area.floorY;
      onLanded?.();
    }
    return;
  }

  const landingFloor =
    surface.launchPoints.length > 0
      ? nearestLaunchPoint(
          surface,
          preferTarget ? preferTarget.x : ctx.x,
          preferTarget ? preferTarget.z : ctx.z,
        )
      : clampToPlayArea(area, preferTarget ? preferTarget.x : ctx.x, preferTarget ? preferTarget.z : ctx.z);
  const edgePoint = clampToHopSurface(surface, landingFloor.x, landingFloor.z);
  ctx.nav.hopLandingAction = onLanded;

  if (Math.hypot(edgePoint.x - ctx.x, edgePoint.z - ctx.z) <= 0.26) {
    beginParabolicJump(ctx, area, null, landingFloor, 'down');
    return;
  }

  ctx.nav.pendingHopTarget = {
    surfaceId: null,
    launchPoint: edgePoint,
    landingPoint: landingFloor,
  };
  ctx.nav.pathQueue = [edgePoint];
  ctx.nav.isRunning = false;
  ctx.state = 'HOP_APPROACH';
  ctx.stateTimer = 0;
  resetStuckTracker(ctx);
}

/** Crisp parabolic mini-hop over the open front mossy rim into the cozy center leaf bed. */
export function beginNestHopIn(
  ctx: BrainContext,
  area: RoomPlayArea,
  landPt: Vec2,
  onLanded: () => void,
): void {
  ctx.nav.hopIsNestTransition = true;
  ctx.nav.hopStart.x = ctx.x;
  ctx.nav.hopStart.y = ctx.y;
  ctx.nav.hopStart.z = ctx.z;
  ctx.nav.hopEnd.x = landPt.x;
  ctx.nav.hopEnd.y = area.floorY + NEST_CUSHION_Y_OFFSET;
  ctx.nav.hopEnd.z = landPt.z;
  ctx.nav.hopDestinationSurfaceId = null;
  ctx.nav.hopDuration = 0.5;
  ctx.nav.hopPeakExtra = 0.14;
  ctx.nav.hopLandingAction = onLanded;
  ctx.state = 'HOP_UP';
  ctx.stateTimer = 0;
  ctx.nav.pendingHopTarget = null;
  ctx.nav.pathQueue = [];
  ctx.nav.isRunning = false;
  ctx.yaw = Math.atan2(ctx.nav.hopEnd.x - ctx.nav.hopStart.x, ctx.nav.hopEnd.z - ctx.nav.hopStart.z);
  ctx.pendingEvents.push({ type: 'hop_jump', direction: 'up', surfaceLabel: 'nest' });
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.65 });
}

/** Crisp parabolic mini-hop out of the Cozy Floor Nest over the open front rim onto walkable floor. */
export function beginNestHopOut(
  ctx: BrainContext,
  area: RoomPlayArea,
  preferToward?: Vec2 | null,
  onLanded?: (() => void) | null,
): void {
  const fallbackZone = area.nestZone ?? {
    x: ctx.nav.nestX,
    z: ctx.nav.nestZ,
    radius: 0.42,
    entryDirX: 0,
    entryDirZ: 1,
  };
  const exitPt = getNestFrontEntryPoint(area, fallbackZone, 0.08, preferToward);
  ctx.nav.hopIsNestTransition = true;
  ctx.nav.hopStart.x = ctx.x;
  ctx.nav.hopStart.y = ctx.y;
  ctx.nav.hopStart.z = ctx.z;
  ctx.nav.hopEnd.x = exitPt.x;
  ctx.nav.hopEnd.y = area.floorY;
  ctx.nav.hopEnd.z = exitPt.z;
  ctx.nav.hopDestinationSurfaceId = null;
  ctx.nav.hopDuration = 0.44;
  ctx.nav.hopPeakExtra = 0.13;
  ctx.nav.hopLandingAction = onLanded ?? null;
  ctx.state = 'HOP_DOWN';
  ctx.stateTimer = 0;
  ctx.nav.pathQueue = [];
  ctx.nav.isRunning = false;
  ctx.yaw = Math.atan2(ctx.nav.hopEnd.x - ctx.nav.hopStart.x, ctx.nav.hopEnd.z - ctx.nav.hopStart.z);
  ctx.pendingEvents.push({ type: 'hop_jump', direction: 'down', surfaceLabel: 'floor' });
}

export function sampleFlightPointInto(ctx: BrainContext, area: RoomPlayArea, out: WorldPoint3): WorldPoint3 {
  const cfg = getSpeciesConfig(ctx.profile.speciesId);
  const pad = Math.max(area.margin, 0.36);
  const spanX = Math.max(0.25, area.halfWidth - pad);
  const spanZ = Math.max(0.25, area.halfDepth - pad);
  const minX = area.centerX - spanX;
  const maxX = area.centerX + spanX;
  const minZ = area.centerZ - spanZ;
  const maxZ = area.centerZ + spanZ;
  const minY = area.floorY + cfg.cruiseMinHeightM;
  const maxY = area.floorY + cfg.cruiseMaxHeightM;

  let bestX = area.centerX + (ctx.x >= area.centerX ? -spanX * 0.55 : spanX * 0.55);
  let bestZ = area.centerZ + (ctx.z >= area.centerZ ? -spanZ * 0.55 : spanZ * 0.55);
  let bestY = minY + ctx.rng() * Math.max(0.1, maxY - minY);

  for (let attempt = 0; attempt < 18; attempt++) {
    const cx = minX + ctx.rng() * (maxX - minX);
    const cz = minZ + ctx.rng() * (maxZ - minZ);
    const cy = minY + ctx.rng() * Math.max(0.1, maxY - minY);
    if (Math.hypot(cx - ctx.x, cz - ctx.z) < 0.72) continue;
    if (!isAirspaceClear(area, cx, cy, cz, 0.32)) continue;
    if (attempt < 12 && !isPointReachable(area, cx, cz)) continue;
    bestX = cx;
    bestZ = cz;
    bestY = cy;
    break;
  }
  out.x = bestX;
  out.y = bestY;
  out.z = bestZ;
  return out;
}

export function startTakeoff(ctx: BrainContext, nextState: TakeoffNextState): void {
  ctx.nav.currentSurfaceId = null;
  ctx.flight.currentRoostId = null;
  ctx.flight.activeWallCling = nextState === 'FLY_TO_WALL' ? ctx.flight.activeWallCling : null;
  ctx.flight.perchedOnHand = false;
  ctx.flight.perchedHandSide = null;
  ctx.nav.pathQueue = [];
  ctx.nav.pendingHopTarget = null;
  ctx.flight.takeoffNextState = nextState;
  ctx.flight.takeoffStartY = ctx.y;
  ctx.clipNonce += 1;
  ctx.state = 'TAKEOFF';
  ctx.stateTimer = 0;
  ctx.flight.flapSoundTimer = 0.08;
  ctx.pendingEvents.push({ type: 'wing_flap', intensity: 0.95 });
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.85 });
}

export function startLanding(
  ctx: BrainContext,
  target: WorldPoint3,
  destSurfaceId: string | null,
  toHand: boolean,
): void {
  ctx.flight.landStart.x = ctx.x;
  ctx.flight.landStart.y = ctx.y;
  ctx.flight.landStart.z = ctx.z;
  ctx.flight.landEnd.x = target.x;
  ctx.flight.landEnd.y = target.y;
  ctx.flight.landEnd.z = target.z;
  ctx.flight.landDestinationSurfaceId = destSurfaceId;
  ctx.flight.landToHand = toHand;
  ctx.clipNonce += 1;
  ctx.state = 'LANDING';
  ctx.stateTimer = 0;
  ctx.pendingEvents.push({ type: 'wing_flap', intensity: 0.72 });
}
