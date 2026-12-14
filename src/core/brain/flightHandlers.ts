import { getSpeciesConfig, type SpeciesConfig } from '../domain/species.ts';
import { getPetScale } from '../domain/petState.ts';
import {
  clampToHighRoost,
  clampToPlayArea,
  findFloorPath,
  getHighRoostById,
  getNestFrontEntryPoint,
  isAirspaceClear,
  NEST_CUSHION_Y_OFFSET,
  sampleHopSurfacePoint,
  sampleWanderPoint,
  type RoomPlayArea,
  type Vec2,
  type WallClingSpot,
} from '../navigation/roomGraph.ts';
import { emitFullTummyDecline, grantBond } from './bondAndThoughts.ts';
import {
  faceToward,
  flyToward3D,
  isNapTargetInsideNest,
  sampleFlightPointInto,
  startLanding,
  startTakeoff,
} from './locomotion.ts';
import {
  ALLOW_FROM_HAND_PERCH,
  isValidHandOffer,
  normalizeAngle,
  ONE_SHOT_STATE_DURATIONS,
  SURPRISE_EMOTE_TIMING,
  type BrainContext,
  type HandPerchSide,
  type HandPerchStimulus,
  type HoopStimulus,
  type StateStepFn,
  type ThermalStimulus,
  type TreasureStimulus,
  type WorldPoint3,
} from './types.ts';

// Module-level scratch points for zero-GC 3D flight approach targets
const SCRATCH_PT_A: WorldPoint3 = { x: 0, y: 0, z: 0 };
const SCRATCH_PT_B: WorldPoint3 = { x: 0, y: 0, z: 0 };
const SCRATCH_HAND_RESULT: { side: HandPerchSide; offer: HandPerchStimulus } = {
  side: 'right',
  offer: { offered: false, x: 0, y: 0, z: 0, facingYaw: 0, handSpeed: 0, handVelY: 0 },
};

export function getTargetHandOffer(ctx: BrainContext): HandPerchStimulus | null {
  const f = ctx.flight;
  const primary = f.handOffers[f.targetPerchSide];
  if (primary?.offered) return primary;
  const altSide: HandPerchSide = f.targetPerchSide === 'right' ? 'left' : 'right';
  const alt = f.handOffers[altSide];
  if (alt?.offered) {
    f.targetPerchSide = altSide;
    return alt;
  }
  return f.activeHandPerch?.offered ? f.activeHandPerch : null;
}

export function findHoopById(hoops: readonly HoopStimulus[], id: number): HoopStimulus | null {
  for (let i = 0; i < hoops.length; i++) {
    if (hoops[i].id === id) return hoops[i];
  }
  return null;
}

function findUnpassedHoop(hoops: readonly HoopStimulus[], excludeId = -1): HoopStimulus | null {
  for (let i = 0; i < hoops.length; i++) {
    const h = hoops[i];
    if (!h.passed && h.id !== excludeId) return h;
  }
  return null;
}

function getBestOfferedHand(ctx: BrainContext): { side: HandPerchSide; offer: HandPerchStimulus } | null {
  const f = ctx.flight;
  const left = f.handOffers.left?.offered ? f.handOffers.left : null;
  const right = f.handOffers.right?.offered ? f.handOffers.right : null;
  if (left && right) {
    const dL = Math.hypot(left.x - ctx.x, left.y - ctx.y, left.z - ctx.z);
    const dR = Math.hypot(right.x - ctx.x, right.y - ctx.y, right.z - ctx.z);
    if (dL + 0.04 < dR) {
      SCRATCH_HAND_RESULT.side = 'left';
      SCRATCH_HAND_RESULT.offer = left;
    } else {
      SCRATCH_HAND_RESULT.side = 'right';
      SCRATCH_HAND_RESULT.offer = right;
    }
    return SCRATCH_HAND_RESULT;
  }
  if (right) {
    SCRATCH_HAND_RESULT.side = 'right';
    SCRATCH_HAND_RESULT.offer = right;
    return SCRATCH_HAND_RESULT;
  }
  if (left) {
    SCRATCH_HAND_RESULT.side = 'left';
    SCRATCH_HAND_RESULT.offer = left;
    return SCRATCH_HAND_RESULT;
  }
  return null;
}

export function setHandPerchOffers(
  ctx: BrainContext,
  left: HandPerchStimulus | null,
  right: HandPerchStimulus | null,
): void {
  const f = ctx.flight;
  if (isValidHandOffer(left)) {
    const s = f.handOfferLeftScratch;
    s.side = 'left';
    s.offered = left.offered;
    s.x = left.x;
    s.y = left.y;
    s.z = left.z;
    s.facingYaw = left.facingYaw;
    s.handSpeed = left.handSpeed;
    s.handVelY = left.handVelY;
    f.handOffers.left = s;
  } else {
    f.handOffers.left = null;
  }
  if (isValidHandOffer(right)) {
    const s = f.handOfferRightScratch;
    s.side = 'right';
    s.offered = right.offered;
    s.x = right.x;
    s.y = right.y;
    s.z = right.z;
    s.facingYaw = right.facingYaw;
    s.handSpeed = right.handSpeed;
    s.handVelY = right.handVelY;
    f.handOffers.right = s;
  } else {
    f.handOffers.right = null;
  }
  const best = getBestOfferedHand(ctx);
  f.activeHandPerch = best ? best.offer : null;

  const cfg = getSpeciesConfig(ctx.profile.speciesId);
  if (!cfg.canPerchOnHand || !ctx.isHatchedAndReady()) return;

  // Two-Hand Shuttle: when perched on one hand, holding out the OTHER hand >= 32cm away makes it hop-fly across!
  if (f.perchedOnHand && f.perchedHandSide && ctx.state === 'HAND_PERCHED') {
    const curSide = f.perchedHandSide;
    const otherSide: HandPerchSide = curSide === 'right' ? 'left' : 'right';
    const curOffer = f.handOffers[curSide];
    const otherOffer = f.handOffers[otherSide];

    if (!otherOffer?.offered) {
      f.otherHandOfferedOnLand = false;
    } else if (curOffer && f.shuttleCooldown <= 0 && !f.otherHandOfferedOnLand) {
      const handDist = Math.hypot(
        otherOffer.x - curOffer.x,
        otherOffer.y - curOffer.y,
        otherOffer.z - curOffer.z,
      );
      if (handDist >= 0.32) {
        f.perchedOnHand = false;
        f.perchedHandSide = null;
        f.targetPerchSide = otherSide;
        f.wasHandShuttle = true;
        f.boomerangPending = false;
        ctx.state = 'APPROACH_HAND_PERCH';
        ctx.stateTimer = 0;
        f.flapSoundTimer = 0.05;
        ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
        ctx.pendingEvents.push({ type: 'wing_flap', intensity: 0.85 });
        ctx.pendingEvents.push({ type: 'chirp', energy: 0.96 });
        return;
      }
    }
    return;
  }

  if (!best) {
    if (ctx.state === 'APPROACH_HAND_PERCH') {
      ctx.state = ctx.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }

  if (best && !f.perchedOnHand && f.handPerchCooldown <= 0 && ctx.canEnterStimulus('player_direct')) {
    f.targetPerchSide = best.side;
    f.wasHandShuttle = false;
    f.boomerangPending = false;
    ctx.core.wantNap = false;
    f.seekingAirTreat = false;
    ctx.nav.pathQueue = [];
    ctx.nav.pendingHopTarget = null;
    if (ctx.isFlyingState()) {
      ctx.state = 'APPROACH_HAND_PERCH';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    } else {
      startTakeoff(ctx, 'APPROACH_HAND_PERCH');
    }
  }
}

export function setThermalStimulus(ctx: BrainContext, thermal: ThermalStimulus | null): void {
  const f = ctx.flight;
  const valid = Boolean(
    thermal?.active &&
    Number.isFinite(thermal.x) &&
    Number.isFinite(thermal.z) &&
    Number.isFinite(thermal.baseY) &&
    Number.isFinite(thermal.topY) &&
    Number.isFinite(thermal.radius),
  );
  f.activeThermal = valid ? thermal : null;
  if (!f.activeThermal) {
    if (ctx.state === 'THERMAL_SOAR') {
      ctx.state = ctx.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
      ctx.stateTimer = 0;
      f.thermalRollTimer = -1;
    }
    return;
  }
  if (!ctx.isFlyingSpecies() || !ctx.canEnterStimulus('play_toy')) return;

  if (ctx.state !== 'THERMAL_SOAR') {
    ctx.core.wantNap = false;
    f.boomerangPending = false;
    f.thermalAngle = Math.atan2(ctx.z - f.activeThermal.z, ctx.x - f.activeThermal.x);
    f.thermalBarrelRolled = false;
    f.thermalRollTimer = -1;
    if (ctx.isFlyingState()) {
      ctx.state = 'THERMAL_SOAR';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.95 });
    } else {
      startTakeoff(ctx, 'THERMAL_SOAR');
    }
  }
}

export function triggerClapRecall(
  ctx: BrainContext,
  area: RoomPlayArea,
  playerPos: Vec2,
  playerEyeY?: number,
): boolean {
  if (!ctx.isFlyingSpecies() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  const f = ctx.flight;
  ctx.core.wantNap = false;
  f.handPerchCooldown = 0;
  f.boomerangPending = false;
  f.seekingAirTreat = false;

  if (f.perchedOnHand) {
    ctx.pendingEvents.push({ type: 'clap_recall_shriek' });
    return true;
  }

  ctx.pendingEvents.push({ type: 'clap_recall_shriek' });
  const bestHand = getBestOfferedHand(ctx);
  if (bestHand) {
    f.targetPerchSide = bestHand.side;
    f.wasHandShuttle = false;
    if (ctx.isFlyingState()) {
      ctx.state = 'APPROACH_HAND_PERCH';
      ctx.stateTimer = 0;
    } else {
      startTakeoff(ctx, 'APPROACH_HAND_PERCH');
    }
    return true;
  }

  const toDinoX = ctx.x - playerPos.x;
  const toDinoZ = ctx.z - playerPos.z;
  const dist = Math.hypot(toDinoX, toDinoZ);
  const dirX = dist > 0.08 ? toDinoX / dist : 0;
  const dirZ = dist > 0.08 ? toDinoZ / dist : -1;
  const clamped = clampToPlayArea(area, playerPos.x + dirX * 0.58, playerPos.z + dirZ * 0.58);
  const targetY = Math.min(
    area.floorY + 1.38,
    Math.max(area.floorY + 0.92, (playerEyeY ?? area.floorY + 1.45) - 0.3),
  );
  f.clapRecallTarget.x = clamped.x;
  f.clapRecallTarget.y = targetY;
  f.clapRecallTarget.z = clamped.z;

  if (ctx.isFlyingState()) {
    ctx.state = 'CLAP_RECALL';
    ctx.stateTimer = 0;
  } else {
    startTakeoff(ctx, 'CLAP_RECALL');
  }
  return true;
}

export function commandTakeoff(ctx: BrainContext, area: RoomPlayArea): boolean {
  if (!ctx.isFlyingSpecies() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'FLY_PATROL' || ctx.state === 'TAKEOFF') return false;
  const f = ctx.flight;
  const wasHand = f.perchedOnHand;
  f.perchedOnHand = false;
  f.perchedHandSide = null;
  f.boomerangPending = false;
  if (wasHand) {
    f.handPerchCooldown = 2.4;
    ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
  }
  ctx.core.wantNap = false;
  f.seekingAirTreat = false;
  f.flyWaypointsLeft = 3 + Math.floor(ctx.rng() * 3);
  sampleFlightPointInto(ctx, area, f.flyTarget);
  startTakeoff(ctx, 'FLY_PATROL');
  return true;
}

export function commandHighRoost(
  ctx: BrainContext,
  area: RoomPlayArea,
  preferredRoostId?: string,
  desiredSpot?: Vec2,
): boolean {
  if (!ctx.isFlyingSpecies() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (area.highRoosts.length === 0) return false;
  const f = ctx.flight;

  let roost = preferredRoostId ? getHighRoostById(area, preferredRoostId) : null;
  if (!roost) {
    roost = area.highRoosts[f.roostCycleIdx % area.highRoosts.length];
    f.roostCycleIdx = (f.roostCycleIdx + 1) % area.highRoosts.length;
  }

  const spot = desiredSpot
    ? clampToHighRoost(roost, desiredSpot.x, desiredSpot.z)
    : { x: roost.x, z: roost.z };
  f.targetRoost = { ...roost, x: spot.x, z: spot.z };
  ctx.core.wantNap = false;
  f.boomerangPending = false;
  if (f.perchedOnHand) {
    f.perchedOnHand = false;
    f.perchedHandSide = null;
    f.handPerchCooldown = 1.6;
    ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
  }
  if (ctx.state === 'WALL_CLINGING') {
    ctx.pendingEvents.push({ type: 'wall_cling_release' });
  }
  f.activeWallCling = null;
  f.currentRoostId = null;

  if (ctx.isFlyingState()) {
    ctx.state = 'FLY_TO_ROOST';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.88 });
  } else {
    startTakeoff(ctx, 'FLY_TO_ROOST');
  }
  return true;
}

export function commandWallCling(
  ctx: BrainContext,
  area: RoomPlayArea,
  preferredSpot?: WallClingSpot,
): boolean {
  if (!ctx.isFlyingSpecies() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (!preferredSpot && area.wallClings.length === 0) return false;
  const f = ctx.flight;

  const spot = preferredSpot ?? area.wallClings[f.wallClingCycleIdx % area.wallClings.length];
  if (!preferredSpot) {
    f.wallClingCycleIdx = (f.wallClingCycleIdx + 1) % area.wallClings.length;
  }

  f.activeWallCling = spot;
  f.wallClingDuration = 5.5 + ctx.rng() * 2.5;
  ctx.core.wantNap = false;
  f.boomerangPending = false;
  if (f.perchedOnHand) {
    f.perchedOnHand = false;
    f.perchedHandSide = null;
    f.handPerchCooldown = 1.6;
    ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
  }
  f.currentRoostId = null;

  if (ctx.isFlyingState()) {
    ctx.state = 'FLY_TO_WALL';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
  } else {
    startTakeoff(ctx, 'FLY_TO_WALL');
  }
  return true;
}

function beginHoopApproach(ctx: BrainContext, hoop: HoopStimulus): void {
  const f = ctx.flight;
  f.targetHoopId = hoop.id;
  f.hoopPhase = 'align';
  const dot = (ctx.x - hoop.x) * hoop.nx + (ctx.y - hoop.y) * hoop.ny + (ctx.z - hoop.z) * hoop.nz;
  f.hoopSideSign = dot >= 0 ? 1 : -1;
  ctx.core.wantNap = false;
  f.boomerangPending = false;
}

export function setHoopStimuli(ctx: BrainContext, hoops: readonly HoopStimulus[]): void {
  const f = ctx.flight;
  f.activeHoops = hoops;
  if (hoops.length === 0) {
    if (ctx.state === 'HOOP_RUN') {
      f.targetHoopId = -1;
      ctx.state = ctx.isFlyingState() ? 'FLY_PATROL' : 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }
  if (!ctx.isFlyingSpecies() || !ctx.canEnterStimulus('play_toy')) return;
  const nextHoop = findUnpassedHoop(hoops);
  if (!nextHoop) return;

  beginHoopApproach(ctx, nextHoop);
  if (ctx.isFlyingState()) {
    ctx.state = 'HOOP_RUN';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.94 });
  } else {
    startTakeoff(ctx, 'HOOP_RUN');
  }
}

export function setTreasureStimulus(ctx: BrainContext, treasure: TreasureStimulus | null): void {
  const f = ctx.flight;
  f.activeTreasure = treasure;
  if (!treasure || !treasure.active) {
    f.carryingTreasure = false;
    if (ctx.state === 'TREASURE_SWOOP' || ctx.state === 'TREASURE_RETURN') {
      ctx.state = ctx.isFlyingSpecies() ? 'FLY_PATROL' : 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }

  if (
    !ctx.isFlyingSpecies() ||
    !ctx.isHatchedAndReady() ||
    ctx.isMidJump() ||
    treasure.carriedByTalons ||
    treasure.heldByUser ||
    f.carryingTreasure ||
    f.treasureDeliverCooldown > 0
  ) {
    return;
  }

  if (ctx.canEnterStimulus('play_toy', ALLOW_FROM_HAND_PERCH)) {
    if (f.perchedOnHand) {
      f.perchedOnHand = false;
      f.perchedHandSide = null;
      f.handPerchCooldown = 1.6;
      ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
    }
    ctx.core.wantNap = false;
    f.boomerangPending = false;
    f.aerialStunt.treasurePhase = 'approach';
    f.aerialStunt.treasureWhooshSent = false;
    if (ctx.isFlyingState()) {
      ctx.state = 'TREASURE_SWOOP';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.94 });
    } else {
      startTakeoff(ctx, 'TREASURE_SWOOP');
    }
  }
}

// ============================================================================
// Flight State Step Handlers (16 states)
// ============================================================================

export const stepTakeoff: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const dur = ONE_SHOT_STATE_DURATIONS.TAKEOFF;
  const u = Math.min(1, ctx.stateTimer / dur);
  const eased = 1 - Math.pow(1 - u, 2);
  const targetLiftY = Math.min(
    area.floorY + cfg.cruiseMaxHeightM,
    Math.max(f.takeoffStartY + 0.42, area.floorY + 0.65),
  );
  ctx.y = f.takeoffStartY + (targetLiftY - f.takeoffStartY) * eased;
  ctx.pitch = -0.26 * (1 - u * 0.4);
  ctx.roll *= Math.exp(-dt * 8);
  const targetHand = getTargetHandOffer(ctx);
  if (f.takeoffNextState === 'APPROACH_HAND_PERCH' && targetHand) {
    faceToward(ctx, targetHand.x, targetHand.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  } else if (f.takeoffNextState === 'FLY_TO_TARGET') {
    faceToward(ctx, f.flyTarget.x, f.flyTarget.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  } else if (f.takeoffNextState === 'CLAP_RECALL') {
    faceToward(ctx, f.clapRecallTarget.x, f.clapRecallTarget.z, dt, cfg.turnSpeedRadPerSec * 1.5);
  } else if (f.takeoffNextState === 'THERMAL_SOAR' && f.activeThermal?.active) {
    faceToward(ctx, f.activeThermal.x, f.activeThermal.z, dt, cfg.turnSpeedRadPerSec * 1.3);
  } else if (f.takeoffNextState === 'FLY_TO_ROOST' && f.targetRoost) {
    faceToward(ctx, f.targetRoost.x, f.targetRoost.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  } else if (f.takeoffNextState === 'FLY_TO_WALL' && f.activeWallCling) {
    faceToward(ctx, f.activeWallCling.x, f.activeWallCling.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  } else if (f.takeoffNextState === 'BUBBLE_CHASE' && ctx.core.activeBubble) {
    faceToward(ctx, ctx.core.activeBubble.x, ctx.core.activeBubble.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  } else if (f.takeoffNextState === 'BUDDY_FLYBY') {
    faceToward(ctx, ctx.playdate.flybyOver.x, ctx.playdate.flybyOver.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  } else if (f.takeoffNextState === 'BUDDY_PARADE') {
    faceToward(
      ctx,
      ctx.playdate.paradeFlyTarget.x,
      ctx.playdate.paradeFlyTarget.z,
      dt,
      cfg.turnSpeedRadPerSec * 1.3,
    );
  } else if (f.takeoffNextState === 'BUDDY_GATHER_POSE') {
    faceToward(
      ctx,
      ctx.playdate.gatherPoseSlot.x,
      ctx.playdate.gatherPoseSlot.z,
      dt,
      cfg.turnSpeedRadPerSec * 1.5,
    );
  } else if (f.takeoffNextState === 'BUDDY_BAND_JAM') {
    faceToward(ctx, ctx.playdate.bandSlot.x, ctx.playdate.bandSlot.z, dt, cfg.turnSpeedRadPerSec * 1.5);
  } else if (f.takeoffNextState === 'BUDDY_SKY_BOOP') {
    faceToward(
      ctx,
      ctx.playdate.skyBoopTarget.x,
      ctx.playdate.skyBoopTarget.z,
      dt,
      cfg.turnSpeedRadPerSec * 1.6,
    );
  }
  if (ctx.stateTimer >= dur) {
    ctx.state = f.takeoffNextState;
    ctx.stateTimer = 0;
    f.flyGlideMode = false;
    f.flyGlideTimer = 1.2 + ctx.rng() * 1.4;
    if (ctx.state === 'FLY_PATROL' && f.flyWaypointsLeft <= 0) {
      f.flyWaypointsLeft = 2 + Math.floor(ctx.rng() * 3);
      sampleFlightPointInto(ctx, area, f.flyTarget);
    }
  }
};

export const stepFlyPatrol: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const bestHand = getBestOfferedHand(ctx);
  if (bestHand && cfg.canPerchOnHand && f.handPerchCooldown <= 0) {
    f.targetPerchSide = bestHand.side;
    f.wasHandShuttle = false;
    f.boomerangPending = false;
    ctx.state = 'APPROACH_HAND_PERCH';
    ctx.stateTimer = 0;
    return;
  }
  if (!isAirspaceClear(area, f.flyTarget.x, f.flyTarget.y, f.flyTarget.z, 0.24)) {
    sampleFlightPointInto(ctx, area, f.flyTarget);
  }
  const reached = flyToward3D(ctx, area, f.flyTarget, cfg.flightSpeedMps, dt, true);
  // Complete any celebratory Sky Hoop finale 360° corkscrew roll cleanly in flight!
  if (f.aerialStunt.hoopRollTimer >= 0) {
    f.aerialStunt.hoopRollTimer += dt;
    const rp = Math.min(1, f.aerialStunt.hoopRollTimer / 0.56);
    ctx.roll = rp * rp * (3 - 2 * rp) * Math.PI * 2 * f.aerialStunt.hoopRollSign;
    if (rp >= 1) {
      f.aerialStunt.hoopRollTimer = -1;
      ctx.roll = 0;
    }
  }
  if (reached || ctx.stateTimer > 7.5) {
    f.flyWaypointsLeft -= 1;
    ctx.stateTimer = 0;
    if (f.boomerangPending && bestHand && cfg.canPerchOnHand) {
      f.boomerangPending = false;
      f.handPerchCooldown = 0;
      f.targetPerchSide = bestHand.side;
      f.wasHandShuttle = false;
      ctx.state = 'APPROACH_HAND_PERCH';
      return;
    }
    if (f.flyWaypointsLeft <= 0) {
      f.boomerangPending = false;
      const roll = ctx.rng();
      if (area.highRoosts.length > 0 && roll < 0.35) {
        f.targetRoost = area.highRoosts[Math.floor(ctx.rng() * area.highRoosts.length)];
        ctx.state = 'FLY_TO_ROOST';
        ctx.stateTimer = 0;
      } else if (area.wallClings.length > 0 && roll < 0.57) {
        f.activeWallCling = area.wallClings[Math.floor(ctx.rng() * area.wallClings.length)];
        f.wallClingDuration = 5.5 + ctx.rng() * 2.5;
        ctx.state = 'FLY_TO_WALL';
        ctx.stateTimer = 0;
      } else if (area.hopSurfaces.length > 0 && roll < 0.8) {
        const surf = area.hopSurfaces[Math.floor(ctx.rng() * area.hopSurfaces.length)];
        const pt = sampleHopSurfacePoint(surf, ctx.rng);
        f.flyTarget.x = pt.x;
        f.flyTarget.y = surf.surfaceY;
        f.flyTarget.z = pt.z;
        f.flyDestinationSurfaceId = surf.id;
        ctx.state = 'FLY_TO_TARGET';
      } else {
        const pt = sampleWanderPoint(area, ctx.nav.nestX, ctx.nav.nestZ, ctx.rng);
        f.flyTarget.x = pt.x;
        f.flyTarget.y = area.floorY;
        f.flyTarget.z = pt.z;
        f.flyDestinationSurfaceId = null;
        ctx.state = 'FLY_TO_TARGET';
      }
    } else {
      sampleFlightPointInto(ctx, area, f.flyTarget);
    }
  }
};

export const stepFlyToTarget: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const bestHand = getBestOfferedHand(ctx);
  if (!ctx.core.wantNap && bestHand && cfg.canPerchOnHand && f.handPerchCooldown <= 0) {
    f.targetPerchSide = bestHand.side;
    f.wasHandShuttle = false;
    ctx.state = 'APPROACH_HAND_PERCH';
    ctx.stateTimer = 0;
    return;
  }
  const nestArchClearance = ctx.core.wantNap && isNapTargetInsideNest(ctx, area) ? 0.44 : 0.24;
  SCRATCH_PT_A.x = f.flyTarget.x;
  SCRATCH_PT_A.y = f.flyTarget.y + nestArchClearance;
  SCRATCH_PT_A.z = f.flyTarget.z;
  const arrived = flyToward3D(ctx, area, SCRATCH_PT_A, cfg.flightSpeedMps * 1.05, dt, false);
  if (arrived || ctx.stateTimer > 8.0) {
    startLanding(ctx, f.flyTarget, f.flyDestinationSurfaceId, false);
  }
};

export const stepApproachHandPerch: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const perch = getTargetHandOffer(ctx);
  if (!perch || !perch.offered) {
    f.wasHandShuttle = false;
    f.aerialStunt.handPhase = 'cruise';
    f.flyWaypointsLeft = 2;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  SCRATCH_PT_A.x = perch.x;
  SCRATCH_PT_A.y = perch.y + 0.16;
  SCRATCH_PT_A.z = perch.z;
  const dist3 = Math.hypot(SCRATCH_PT_A.x - ctx.x, SCRATCH_PT_A.y - ctx.y, SCRATCH_PT_A.z - ctx.z);

  // Distance-timed falcon approach: stoop down from high above, then air-brake flare inside 0.58m!
  const nextHandPhase = dist3 <= 0.58 ? 'flare' : ctx.y > perch.y + 0.36 && dist3 > 0.72 ? 'stoop' : 'cruise';
  if (nextHandPhase !== f.aerialStunt.handPhase) {
    f.aerialStunt.handPhase = nextHandPhase;
    if (nextHandPhase === 'flare') ctx.clipNonce += 1;
  }
  const speed =
    nextHandPhase === 'flare'
      ? cfg.flightSpeedMps * 0.68
      : nextHandPhase === 'stoop'
        ? cfg.flightSpeedMps * 1.42
        : cfg.flightSpeedMps * 1.18;
  const arrived = flyToward3D(ctx, area, SCRATCH_PT_A, speed, dt, false);
  const attBlend = 1 - Math.exp(-dt * 10);
  if (nextHandPhase === 'flare') {
    ctx.pitch += (-0.22 - ctx.pitch) * attBlend;
    ctx.roll += (0 - ctx.roll) * attBlend;
  } else if (nextHandPhase === 'stoop') {
    ctx.pitch += (0.42 - ctx.pitch) * attBlend;
  }
  if (arrived || dist3 < 0.16) {
    f.aerialStunt.handPhase = 'cruise';
    SCRATCH_PT_B.x = perch.x;
    SCRATCH_PT_B.y = perch.y;
    SCRATCH_PT_B.z = perch.z;
    startLanding(ctx, SCRATCH_PT_B, null, true);
  }
};

export const stepLanding: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const dur = ONE_SHOT_STATE_DURATIONS.LANDING;
  const perch = f.landToHand ? getTargetHandOffer(ctx) : null;
  if (f.landToHand) {
    if (!perch || !perch.offered) {
      f.wasHandShuttle = false;
      f.flyWaypointsLeft = 2;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
      return;
    }
    f.landEnd.x = perch.x;
    f.landEnd.y = perch.y;
    f.landEnd.z = perch.z;
  }

  const u = Math.min(1, ctx.stateTimer / dur);
  const eased = 1 - Math.pow(1 - u, 3);
  ctx.x = f.landStart.x + (f.landEnd.x - f.landStart.x) * eased;
  ctx.y = f.landStart.y + (f.landEnd.y - f.landStart.y) * eased;
  ctx.z = f.landStart.z + (f.landEnd.z - f.landStart.z) * eased;
  ctx.pitch = 0.2 * (1 - u);
  ctx.roll *= Math.exp(-dt * 10);

  if (f.landToHand && perch) {
    const diff = normalizeAngle(perch.facingYaw - ctx.yaw);
    const maxTurn = cfg.turnSpeedRadPerSec * 1.8 * dt;
    ctx.yaw = normalizeAngle(ctx.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
  }

  if (ctx.stateTimer >= dur) {
    ctx.x = f.landEnd.x;
    ctx.y = f.landEnd.y;
    ctx.z = f.landEnd.z;
    ctx.pitch = 0;
    ctx.roll = 0;
    if (f.landToHand) {
      const landedSide = f.targetPerchSide;
      const otherSide: HandPerchSide = landedSide === 'right' ? 'left' : 'right';
      f.perchedOnHand = true;
      f.perchedHandSide = landedSide;
      f.shuttleCooldown = 0.7;
      f.otherHandOfferedOnLand = Boolean(f.handOffers[otherSide]?.offered);
      ctx.nav.currentSurfaceId = null;
      ctx.state = 'HAND_PERCHED';
      ctx.stateTimer = 0;
      const didShuttle = f.wasHandShuttle;
      f.wasHandShuttle = false;
      grantBond(ctx, didShuttle ? 18 : 14, 'falconry');
      ctx.pendingEvents.push({ type: 'hand_perch_land', side: landedSide });
      if (didShuttle) {
        ctx.pendingEvents.push({ type: 'hand_shuttle_land', side: landedSide });
      }
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.96 });
    } else {
      f.perchedOnHand = false;
      f.perchedHandSide = null;
      ctx.nav.currentSurfaceId = f.landDestinationSurfaceId;
      ctx.nav.elevatedWandersLeft = ctx.nav.currentSurfaceId ? 1 : 0;
      ctx.pendingEvents.push({ type: 'hop_land', direction: ctx.nav.currentSurfaceId ? 'up' : 'down' });
      if (ctx.core.wantNap && ctx.nav.currentSurfaceId === null) {
        const targetX = ctx.nav.nestX + ctx.playdate.napOffsetX;
        const targetZ = ctx.nav.nestZ + ctx.playdate.napOffsetZ;
        const napInBowl = isNapTargetInsideNest(ctx, area);
        if (Math.hypot(targetX - ctx.x, targetZ - ctx.z) <= 0.36) {
          ctx.core.wantNap = false;
          if (napInBowl) ctx.y = area.floorY + NEST_CUSHION_Y_OFFSET;
          ctx.state = 'SLEEPING';
          ctx.stateTimer = 0;
          ctx.core.zzzTimer = 0.8;
        } else {
          const napGoal =
            napInBowl && area.nestZone
              ? getNestFrontEntryPoint(area, area.nestZone, 0.06)
              : clampToPlayArea(area, targetX, targetZ);
          ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, napGoal.x, napGoal.z);
          ctx.nav.isRunning = false;
          ctx.state = 'WANDER';
          ctx.stateTimer = 0;
        }
      } else {
        ctx.state = 'IDLE';
        ctx.stateTimer = 0;
        ctx.nextActionDelay = 2.0 + ctx.rng() * 2.2;
      }
    }
  }
};

export const stepThermalSoar: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const thermal = f.activeThermal;
  if (!thermal || !thermal.active) {
    f.thermalRollTimer = -1;
    f.flyWaypointsLeft = 2;
    f.flyGlideMode = true;
    f.flyGlideTimer = 1.6;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  const bestHand = getBestOfferedHand(ctx);
  if (bestHand && cfg.canPerchOnHand && f.handPerchCooldown <= 0) {
    f.thermalRollTimer = -1;
    f.targetPerchSide = bestHand.side;
    f.wasHandShuttle = false;
    ctx.state = 'APPROACH_HAND_PERCH';
    ctx.stateTimer = 0;
    return;
  }

  const angularSpeed = 2.15;
  f.thermalAngle += angularSpeed * dt;
  const orbitR = Math.max(0.36, thermal.radius * 0.85);
  const orbitX = thermal.x + Math.cos(f.thermalAngle) * orbitR;
  const orbitZ = thermal.z + Math.sin(f.thermalAngle) * orbitR;

  const pull = 1 - Math.exp(-dt * 4.5);
  const nextX = ctx.x + (orbitX - ctx.x) * pull;
  const nextZ = ctx.z + (orbitZ - ctx.z) * pull;
  const wallPad = Math.max(area.margin, 0.28);
  const spanX = Math.max(0.25, area.halfWidth - wallPad);
  const spanZ = Math.max(0.25, area.halfDepth - wallPad);
  ctx.x = Math.max(area.centerX - spanX, Math.min(area.centerX + spanX, nextX));
  ctx.z = Math.max(area.centerZ - spanZ, Math.min(area.centerZ + spanZ, nextZ));

  const ceilingY = Math.min(area.floorY + 2.15, thermal.topY);
  if (ctx.y < ceilingY) {
    ctx.y = Math.min(ceilingY, ctx.y + 0.38 * dt);
  }

  const tangentYaw = Math.atan2(-Math.sin(f.thermalAngle), Math.cos(f.thermalAngle));
  const yawDiff = normalizeAngle(tangentYaw - ctx.yaw);
  const maxTurn = cfg.turnSpeedRadPerSec * 1.45 * dt;
  ctx.yaw = normalizeAngle(ctx.yaw + Math.max(-maxTurn, Math.min(maxTurn, yawDiff)));

  if (!f.thermalBarrelRolled && ctx.y >= ceilingY - 0.38 && ctx.stateTimer >= 1.0) {
    f.thermalBarrelRolled = true;
    f.thermalRollTimer = 0;
    grantBond(ctx, 14, 'flight');
    ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.18);
    ctx.pendingEvents.push({ type: 'thermal_barrel_roll' });
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.98 });
  }

  const attBlend = 1 - Math.exp(-dt * 8);
  ctx.pitch += (-0.15 - ctx.pitch) * attBlend;
  if (f.thermalRollTimer >= 0) {
    f.thermalRollTimer += dt;
    const rollDur = 0.72;
    const u = Math.min(1, f.thermalRollTimer / rollDur);
    ctx.roll = -0.44 + u * Math.PI * 2;
    if (u >= 1) {
      f.thermalRollTimer = -1;
      ctx.roll = -0.44;
    }
  } else {
    ctx.roll += (-0.44 - ctx.roll) * attBlend;
  }
};

export const stepClapRecall: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const f = ctx.flight;
  const bestHand = getBestOfferedHand(ctx);
  if (bestHand && cfg.canPerchOnHand) {
    f.targetPerchSide = bestHand.side;
    f.wasHandShuttle = false;
    ctx.state = 'APPROACH_HAND_PERCH';
    ctx.stateTimer = 0;
    return;
  }
  const dist = Math.hypot(
    f.clapRecallTarget.x - ctx.x,
    f.clapRecallTarget.y - ctx.y,
    f.clapRecallTarget.z - ctx.z,
  );
  if (dist > 0.22) {
    flyToward3D(ctx, area, f.clapRecallTarget, cfg.flightSpeedMps * 1.48, dt, false);
  } else {
    faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
    ctx.pitch += (0.06 - ctx.pitch) * (1 - Math.exp(-dt * 8));
    ctx.roll *= Math.exp(-dt * 8);
    ctx.y = f.clapRecallTarget.y + Math.sin(ctx.stateTimer * 5.2) * 0.035;
    f.flapSoundTimer -= dt;
    if (f.flapSoundTimer <= 0) {
      f.flapSoundTimer = 0.48;
      ctx.pendingEvents.push({ type: 'wing_flap', intensity: 0.72 });
    }
  }
  if (ctx.stateTimer >= 4.5) {
    f.flyWaypointsLeft = 2;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
  }
};

export const stepHoopRun: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  let hoop: HoopStimulus | null = null;
  for (let i = 0; i < f.activeHoops.length; i++) {
    const h = f.activeHoops[i];
    if (h.id === f.targetHoopId && !h.passed) {
      hoop = h;
      break;
    }
  }
  if (!hoop) {
    hoop = findUnpassedHoop(f.activeHoops);
    if (hoop) {
      beginHoopApproach(ctx, hoop);
    } else {
      f.flyWaypointsLeft = 2;
      f.flyGlideMode = true;
      f.flyGlideTimer = 1.6;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
      return;
    }
  }

  SCRATCH_PT_A.x = hoop.x + hoop.nx * (0.48 * f.hoopSideSign);
  SCRATCH_PT_A.y = Math.max(area.floorY + 0.35, hoop.y + hoop.ny * (0.48 * f.hoopSideSign));
  SCRATCH_PT_A.z = hoop.z + hoop.nz * (0.48 * f.hoopSideSign);

  SCRATCH_PT_B.x = hoop.x - hoop.nx * (0.48 * f.hoopSideSign);
  SCRATCH_PT_B.y = Math.max(area.floorY + 0.35, hoop.y - hoop.ny * (0.48 * f.hoopSideSign));
  SCRATCH_PT_B.z = hoop.z - hoop.nz * (0.48 * f.hoopSideSign);

  if (f.hoopPhase === 'align') {
    const distEntry = Math.hypot(SCRATCH_PT_A.x - ctx.x, SCRATCH_PT_A.y - ctx.y, SCRATCH_PT_A.z - ctx.z);
    const arrivedEntry = flyToward3D(ctx, area, SCRATCH_PT_A, cfg.flightSpeedMps * 1.38, dt, false);
    if (arrivedEntry || distEntry <= 0.28 || ctx.stateTimer > 2.6) {
      f.hoopPhase = 'thread';
      ctx.stateTimer = 0;
    }
  } else {
    f.flyGlideMode = true;
    flyToward3D(ctx, area, SCRATCH_PT_B, cfg.flightSpeedMps * 1.62, dt, false);
    f.flyGlideMode = true;
    // Escalating Sky Hoop combo stunts: Hoop #1 crisp knife-edge wing-dip -> Hoop #2 dramatic bank-carve -> Hoop #3+ full 360° corkscrew!
    const attBlend = 1 - Math.exp(-dt * 12);
    const stuntSign = f.hoopSideSign >= 0 ? 1 : -1;
    if (f.aerialStunt.hoopRollTimer >= 0) {
      f.aerialStunt.hoopRollTimer += dt;
      const rp = Math.min(1, f.aerialStunt.hoopRollTimer / 0.56);
      ctx.roll = rp * rp * (3 - 2 * rp) * Math.PI * 2 * f.aerialStunt.hoopRollSign;
      if (rp >= 1) {
        f.aerialStunt.hoopRollTimer = -1;
        ctx.roll = 0;
      }
    } else if (f.hoopCombo === 0) {
      ctx.roll += (0.82 * stuntSign - ctx.roll) * attBlend;
    } else if (f.hoopCombo === 1) {
      ctx.roll += (-1.45 * stuntSign - ctx.roll) * attBlend;
    }

    const distCenter = Math.hypot(hoop.x - ctx.x, hoop.y - ctx.y, hoop.z - ctx.z);
    const sideNow = (ctx.x - hoop.x) * hoop.nx + (ctx.y - hoop.y) * hoop.ny + (ctx.z - hoop.z) * hoop.nz;
    const crossedPlane = sideNow * f.hoopSideSign <= 0.04 && distCenter <= hoop.radius * 1.25;
    if (distCenter <= Math.max(0.24, hoop.radius * 0.86) || crossedPlane || ctx.stateTimer > 2.2) {
      f.hoopCombo += 1;
      f.hoopComboTimer = 6.5;
      ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.16);
      grantBond(ctx, 14 + Math.min(14, (f.hoopCombo - 1) * 3), 'flight');
      ctx.pendingEvents.push({
        type: 'hoop_pass',
        hoopId: hoop.id,
        combo: f.hoopCombo,
        x: hoop.x,
        y: hoop.y,
        z: hoop.z,
      });
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.98 });
      if (f.hoopCombo >= 3) {
        // Grand finale 360° corkscrew barrel roll + celebratory trill!
        f.aerialStunt.hoopRollTimer = 0;
        f.aerialStunt.hoopRollSign = stuntSign;
        ctx.pendingEvents.push({ type: 'thermal_barrel_roll' });
      }

      const next = findUnpassedHoop(f.activeHoops, hoop.id);
      if (next) {
        beginHoopApproach(ctx, next);
        ctx.stateTimer = 0;
      } else {
        f.targetHoopId = -1;
        f.flyWaypointsLeft = 2;
        f.flyGlideMode = true;
        f.flyGlideTimer = 1.8;
        sampleFlightPointInto(ctx, area, f.flyTarget);
        ctx.state = 'FLY_PATROL';
        ctx.stateTimer = 0;
      }
    }
  }
};

export const stepTreasureSwoop: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const treasure = f.activeTreasure;
  if (!treasure || !treasure.active || treasure.heldByUser) {
    f.aerialStunt.treasurePhase = 'approach';
    f.aerialStunt.treasureWhooshSent = false;
    f.flyWaypointsLeft = 2;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  SCRATCH_PT_A.x = treasure.x;
  SCRATCH_PT_A.y = Math.max(area.floorY + 0.16, treasure.y + 0.12);
  SCRATCH_PT_A.z = treasure.z;
  const dist = Math.hypot(SCRATCH_PT_A.x - ctx.x, SCRATCH_PT_A.y - ctx.y, SCRATCH_PT_A.z - ctx.z);

  // Osprey swoop choreography: high falcon stoop -> talons-forward skim snatch (`talon_snatch`)!
  if (dist <= 0.68) {
    if (f.aerialStunt.treasurePhase !== 'talon_snatch') {
      f.aerialStunt.treasurePhase = 'talon_snatch';
      ctx.clipNonce += 1;
    }
  } else if (ctx.y > treasure.y + 0.32) {
    if (f.aerialStunt.treasurePhase !== 'stoop') {
      f.aerialStunt.treasurePhase = 'stoop';
    }
    if (!f.aerialStunt.treasureWhooshSent) {
      f.aerialStunt.treasureWhooshSent = true;
      ctx.pendingEvents.push({ type: 'fish_dive_whoosh' });
    }
  } else {
    f.aerialStunt.treasurePhase = 'approach';
  }

  const speedMul =
    f.aerialStunt.treasurePhase === 'stoop'
      ? 1.78
      : f.aerialStunt.treasurePhase === 'talon_snatch'
        ? 1.56
        : 1.44;
  flyToward3D(ctx, area, SCRATCH_PT_A, cfg.flightSpeedMps * speedMul, dt, false);
  const attBlend = 1 - Math.exp(-dt * 10);
  if (f.aerialStunt.treasurePhase === 'stoop') {
    ctx.pitch += (0.48 - ctx.pitch) * attBlend;
  } else if (f.aerialStunt.treasurePhase === 'talon_snatch') {
    ctx.pitch += (-0.16 - ctx.pitch) * attBlend;
    ctx.roll += (0 - ctx.roll) * attBlend;
  }

  const postDist = Math.hypot(SCRATCH_PT_A.x - ctx.x, SCRATCH_PT_A.y - ctx.y, SCRATCH_PT_A.z - ctx.z);
  if (postDist <= 0.32 || dist <= 0.3 || ctx.stateTimer > 6.5) {
    f.aerialStunt.treasurePhase = 'approach';
    f.aerialStunt.treasureWhooshSent = false;
    f.carryingTreasure = true;
    f.fishCatchImpactNonce += 1;
    ctx.state = 'TREASURE_RETURN';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'treasure_pickup' });
    ctx.pendingEvents.push({ type: 'wing_flap', intensity: 0.96 });
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.94 });
  }
};

export const stepTreasureReturn: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  if (!f.carryingTreasure) {
    f.flyWaypointsLeft = 2;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  const bestHand = getBestOfferedHand(ctx);
  if (bestHand) {
    SCRATCH_PT_A.x = bestHand.offer.x;
    SCRATCH_PT_A.y = bestHand.offer.y + 0.22;
    SCRATCH_PT_A.z = bestHand.offer.z;
  } else {
    SCRATCH_PT_A.x = ctx.nav.nestX;
    SCRATCH_PT_A.y = area.floorY + 0.32;
    SCRATCH_PT_A.z = ctx.nav.nestZ;
  }
  flyToward3D(ctx, area, SCRATCH_PT_A, cfg.flightSpeedMps * 1.24, dt, false);
  const dist = Math.hypot(SCRATCH_PT_A.x - ctx.x, SCRATCH_PT_A.y - ctx.y, SCRATCH_PT_A.z - ctx.z);
  if (dist <= 0.28 || ctx.stateTimer > 7.5) {
    const toHand = Boolean(bestHand);
    f.carryingTreasure = false;
    f.treasureDeliverCooldown = 3.2;
    ctx.moods.affection = Math.min(1, ctx.moods.affection + 0.22);
    grantBond(ctx, toHand ? 20 : 16, 'falconry');
    ctx.pendingEvents.push({
      type: 'treasure_deliver',
      toHand,
      x: bestHand ? bestHand.offer.x : ctx.nav.nestX,
      y: bestHand ? bestHand.offer.y + 0.04 : area.floorY + 0.06,
      z: bestHand ? bestHand.offer.z : ctx.nav.nestZ,
    });
    ctx.pendingEvents.push({ type: 'chirp', energy: 1.0 });
    if (bestHand && cfg.canPerchOnHand) {
      f.targetPerchSide = bestHand.side;
      f.wasHandShuttle = false;
      ctx.state = 'APPROACH_HAND_PERCH';
      ctx.stateTimer = 0;
    } else {
      f.flyWaypointsLeft = 2;
      f.flyGlideMode = true;
      f.flyGlideTimer = 1.6;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    }
  }
};

export const stepFlyToRoost: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const roost = f.targetRoost;
  if (!roost) {
    f.flyWaypointsLeft = 2;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  SCRATCH_PT_A.x = roost.x;
  SCRATCH_PT_A.y = roost.y + 0.14;
  SCRATCH_PT_A.z = roost.z;
  const arrived = flyToward3D(ctx, area, SCRATCH_PT_A, cfg.flightSpeedMps * 1.18, dt, false, true);
  const dist = Math.hypot(SCRATCH_PT_A.x - ctx.x, SCRATCH_PT_A.y - ctx.y, SCRATCH_PT_A.z - ctx.z);
  if (arrived || dist <= 0.18 || ctx.stateTimer > 6.5) {
    ctx.x = roost.x;
    ctx.y = roost.y;
    ctx.z = roost.z;
    ctx.pitch = 0;
    ctx.roll = 0;
    f.currentRoostId = roost.id;
    ctx.nav.currentSurfaceId = null;
    ctx.state = 'HIGH_ROOSTED';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 5.5 + ctx.rng() * 3.5;
    grantBond(ctx, 12, 'explore');
    ctx.pendingEvents.push({ type: 'high_roost_land', label: roost.label });
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.88 });
  }
};

export const stepHighRoosted: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const f = ctx.flight;
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.75);
  f.perchChirpTimer -= dt;
  if (f.perchChirpTimer <= 0) {
    f.perchChirpTimer = 3.6 + ctx.rng() * 2.0;
    ctx.pendingEvents.push({ type: 'perch_locator_chirp', x: ctx.x, y: ctx.y, z: ctx.z });
  }
  const bestHand = getBestOfferedHand(ctx);
  if (bestHand && cfg.canPerchOnHand && f.handPerchCooldown <= 0) {
    f.targetPerchSide = bestHand.side;
    f.wasHandShuttle = false;
    startTakeoff(ctx, 'APPROACH_HAND_PERCH');
    return;
  }
  if (ctx.stateTimer >= ctx.nextActionDelay) {
    f.flyWaypointsLeft = 2 + Math.floor(ctx.rng() * 2);
    sampleFlightPointInto(ctx, area, f.flyTarget);
    startTakeoff(ctx, 'FLY_PATROL');
  } else if (ctx.core.surpriseCooldown <= 0 && ctx.stateTimer >= 2.2) {
    if (ctx.rng() < SURPRISE_EMOTE_TIMING.perchChance) {
      const distToPlayer = Math.hypot(playerPos.x - ctx.x, playerPos.z - ctx.z);
      ctx.triggerSurpriseEmote(undefined, distToPlayer);
    } else {
      ctx.core.surpriseCooldown =
        SURPRISE_EMOTE_TIMING.missRetryMinSec + ctx.rng() * SURPRISE_EMOTE_TIMING.missRetryRangeSec;
    }
  }
};

export const stepFlyToWall: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const wc = f.activeWallCling;
  if (!wc) {
    f.flyWaypointsLeft = 2;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  SCRATCH_PT_A.x = wc.x + wc.nx * 0.14;
  SCRATCH_PT_A.y = wc.y - 0.04;
  SCRATCH_PT_A.z = wc.z + wc.nz * 0.14;
  const arrived = flyToward3D(ctx, area, SCRATCH_PT_A, cfg.flightSpeedMps * 1.22, dt, false, true);
  const dist = Math.hypot(SCRATCH_PT_A.x - ctx.x, SCRATCH_PT_A.y - ctx.y, SCRATCH_PT_A.z - ctx.z);
  if (arrived || dist <= 0.2 || ctx.stateTimer > 6.5) {
    ctx.x = SCRATCH_PT_A.x;
    ctx.y = SCRATCH_PT_A.y;
    ctx.z = SCRATCH_PT_A.z;
    ctx.yaw = Math.atan2(wc.nx, wc.nz);
    ctx.pitch = 0.14;
    ctx.roll = 0;
    ctx.nav.currentSurfaceId = null;
    f.currentRoostId = null;
    ctx.state = 'WALL_CLINGING';
    ctx.stateTimer = 0;
    grantBond(ctx, 14, 'explore');
    ctx.pendingEvents.push({ type: 'wall_cling_grab', label: wc.label });
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
  }
};

export const stepWallClinging: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const wc = f.activeWallCling;
  if (!wc) {
    f.flyWaypointsLeft = 2;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  ctx.x = wc.x + wc.nx * 0.14;
  ctx.y = wc.y - 0.04;
  ctx.z = wc.z + wc.nz * 0.14;
  f.perchChirpTimer -= dt;
  if (f.perchChirpTimer <= 0) {
    f.perchChirpTimer = 3.8 + ctx.rng() * 2.0;
    ctx.pendingEvents.push({ type: 'perch_locator_chirp', x: ctx.x, y: ctx.y, z: ctx.z });
  }
  const targetYaw = Math.atan2(wc.nx, wc.nz);
  const diff = normalizeAngle(targetYaw - ctx.yaw);
  ctx.yaw = normalizeAngle(ctx.yaw + diff * (1 - Math.exp(-dt * 12)));
  ctx.pitch = 0.14;
  ctx.roll *= Math.exp(-dt * 10);

  const bestHand = getBestOfferedHand(ctx);
  if (bestHand && cfg.canPerchOnHand && f.handPerchCooldown <= 0) {
    f.activeWallCling = null;
    f.targetPerchSide = bestHand.side;
    f.wasHandShuttle = false;
    ctx.pendingEvents.push({ type: 'wall_cling_release' });
    ctx.state = 'APPROACH_HAND_PERCH';
    ctx.stateTimer = 0;
    return;
  }

  if (ctx.stateTimer >= f.wallClingDuration) {
    f.activeWallCling = null;
    ctx.pendingEvents.push({ type: 'wall_cling_release' });
    ctx.pendingEvents.push({ type: 'wing_flap', intensity: 0.85 });
    f.flyWaypointsLeft = 2 + Math.floor(ctx.rng() * 2);
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
  }
};

export const stepHandPerched: StateStepFn = (ctx, dt, _area, playerPos, cfg: SpeciesConfig) => {
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.9);
  if (ctx.core.activeTreat && (!ctx.core.activeTreat.held || ctx.core.treatHoldGrace <= 0)) {
    const dist3 = Math.hypot(
      ctx.core.activeTreat.x - ctx.x,
      ctx.core.activeTreat.y - (ctx.y + 0.2 * getPetScale(ctx.profile)),
      ctx.core.activeTreat.z - ctx.z,
    );
    if (dist3 <= 0.28) {
      const consumedId = ctx.core.activeTreat.id;
      const offeredType = ctx.core.activeTreat.type;
      ctx.core.activeTreat = null;
      ctx.core.treatWasHeld = false;
      if (offeredType !== 'pepper' && ctx.profile.bondV3.charges.feed < 1.0 - 1e-6) {
        emitFullTummyDecline(ctx, offeredType, consumedId);
        return;
      }
      ctx.beginPhasedEating(offeredType, consumedId, true, false);
    }
  } else if (ctx.core.surpriseCooldown <= 0 && ctx.stateTimer >= 2.4) {
    if (ctx.rng() < SURPRISE_EMOTE_TIMING.perchChance) {
      ctx.triggerSurpriseEmote(undefined, 0.5);
    } else {
      ctx.core.surpriseCooldown =
        SURPRISE_EMOTE_TIMING.missRetryMinSec + ctx.rng() * SURPRISE_EMOTE_TIMING.missRetryRangeSec;
    }
  }
};
