import { getSpeciesConfig, type SpeciesId } from '../domain/species.ts';
import { getPetScale, TRICK_CATALOG, type TrickId } from '../domain/petState.ts';
import { clampToPlayArea, findFloorPath, stepFloorSafe, type RoomPlayArea } from '../navigation/roomGraph.ts';
import { grantBond } from './bondAndThoughts.ts';
import {
  clampToCurrentSurface,
  faceToward,
  flyToward3D,
  followPath,
  initiateHopDown,
  isInsideNestBed,
  resetStuckTracker,
  sampleFlightPointInto,
  startTakeoff,
} from './locomotion.ts';
import type { BrainContext, StateStepFn } from './types.ts';

// ============================================================================
// Multi-Dino Playdate Commands & Helpers
// ============================================================================

export function startBuddyGreet(
  ctx: BrainContext,
  partnerId: SpeciesId,
  partnerX: number,
  partnerZ: number,
  durationSec = 1.88,
  awardXp = true,
  partnerY?: number,
): boolean {
  if (
    !ctx.isCalmForPlaydate() ||
    ctx.isMidJump() ||
    ctx.flight.perchedOnHand ||
    ctx.isFlyingState() ||
    ctx.flight.currentRoostId !== null ||
    ctx.state === 'WALL_CLINGING'
  ) {
    return false;
  }
  const p = ctx.playdate;
  ctx.core.wantNap = false;
  p.partnerId = partnerId;
  p.targetX = partnerX;
  p.targetZ = partnerZ;
  p.duration = durationSec;
  p.chirpSent = false;
  p.clip = 'buddy_boop';
  p.lookTarget = {
    x: partnerX,
    y: (partnerY ?? ctx.y) + getSpeciesConfig(partnerId).baseHeightMeters * 0.72,
    z: partnerZ,
  };
  ctx.clipNonce += 1;
  ctx.state = 'BUDDY_GREET';
  ctx.stateTimer = 0;
  ctx.nav.pathQueue = [];
  ctx.bond.activeThought = 'buddy_hi';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = Math.min(2.2, durationSec);
  ctx.moods.affection = Math.min(1, ctx.moods.affection + 0.12);
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.1);
  if (awardXp) {
    grantBond(ctx, 6, 'playdate');
  }
  return true;
}

export function startBuddyPlay(
  ctx: BrainContext,
  targetX: number,
  targetZ: number,
  area: RoomPlayArea,
  durationSec = 2.8,
): boolean {
  if (!ctx.isCalmForPlaydate() || ctx.isMidJump() || ctx.flight.perchedOnHand) return false;
  if (ctx.nav.currentSurfaceId !== null || ctx.isFlyingSpecies()) return false;
  const p = ctx.playdate;
  const safe = clampToPlayArea(area, targetX, targetZ);
  ctx.core.wantNap = false;
  p.targetX = safe.x;
  p.targetZ = safe.z;
  p.lookTarget = null;
  p.duration = durationSec;
  ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safe.x, safe.z);
  ctx.nav.isRunning = true;
  ctx.state = 'BUDDY_PLAY';
  ctx.stateTimer = 0;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.12);
  return true;
}

export function startBuddySpar(
  ctx: BrainContext,
  partnerId: SpeciesId,
  partnerX: number,
  partnerZ: number,
  area: RoomPlayArea,
): boolean {
  if (!ctx.isCalmForPairChemistry() || ctx.isMidJump() || ctx.flight.perchedOnHand) return false;
  if (ctx.isFlyingSpecies() || ctx.nav.currentSurfaceId !== null) return false;
  const p = ctx.playdate;
  ctx.core.wantNap = false;
  p.delayedReaction = null;
  p.partnerId = partnerId;
  p.targetX = partnerX;
  p.targetZ = partnerZ;
  const mid = clampToPlayArea(area, (ctx.x + partnerX) * 0.5, (ctx.z + partnerZ) * 0.5);
  p.sparMidX = mid.x;
  p.sparMidZ = mid.z;
  p.sparPhase = 0;
  p.sparBoopSent = false;
  p.lookTarget = {
    x: partnerX,
    y: ctx.y + getSpeciesConfig(partnerId).baseHeightMeters * 0.72,
    z: partnerZ,
  };
  ctx.nav.pathQueue = [];
  ctx.clipNonce += 1;
  ctx.state = 'BUDDY_SPAR';
  ctx.stateTimer = 0;
  ctx.bond.activeThought = 'buddy_spar';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 2.6;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.16);
  ctx.moods.affection = Math.min(1, ctx.moods.affection + 0.1);
  if (ctx.isTriceratops()) {
    ctx.pendingEvents.push({ type: 'spar_paw_scrape' });
  } else {
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.85 });
  }
  return true;
}

export function startBuddyFlyby(
  ctx: BrainContext,
  partnerId: SpeciesId,
  overX: number,
  overZ: number,
  exitX: number,
  exitZ: number,
  area: RoomPlayArea,
): boolean {
  if (!ctx.isFlyingSpecies() || !ctx.isHatchedAndReady() || ctx.flight.perchedOnHand) return false;
  if (ctx.state !== 'FLY_PATROL' && !ctx.isCalmRoam() && ctx.state !== 'HIGH_ROOSTED') {
    return false;
  }
  const p = ctx.playdate;
  ctx.core.wantNap = false;
  p.delayedReaction = null;
  p.partnerId = partnerId;
  const safeOver = clampToPlayArea(area, overX, overZ);
  const safeExit = clampToPlayArea(area, exitX, exitZ);
  p.flybyOver.x = safeOver.x;
  p.flybyOver.y = area.floorY + 0.72;
  p.flybyOver.z = safeOver.z;
  p.flybyExit.x = safeExit.x;
  p.flybyExit.y = area.floorY + 1.05;
  p.flybyExit.z = safeExit.z;
  p.flybyPassedOver = false;
  p.flybyTurboActive = false;
  ctx.bond.activeThought = 'buddy_hi';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 2.4;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.15);
  if (ctx.isFlyingState()) {
    ctx.state = 'BUDDY_FLYBY';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.94 });
  } else {
    startTakeoff(ctx, 'BUDDY_FLYBY');
  }
  return true;
}

export function startBuddyShadowChase(
  ctx: BrainContext,
  partnerId: SpeciesId,
  targetX: number,
  targetZ: number,
  targetY: number,
  area: RoomPlayArea,
  durationSec = 3.2,
): boolean {
  const ok = startBuddyPlay(ctx, targetX, targetZ, area, durationSec);
  if (!ok) return false;
  const p = ctx.playdate;
  p.partnerId = partnerId;
  p.lookTarget = { x: targetX, y: targetY, z: targetZ };
  ctx.bond.activeThought = 'buddy_hi';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 2.4;
  grantBond(ctx, 8, 'playdate');
  return true;
}

export function startBuddyCheer(
  ctx: BrainContext,
  targetX: number,
  targetZ: number,
  durationSec = 4.2,
  partnerId?: SpeciesId,
): boolean {
  if (!ctx.isCalmForPairChemistry() || ctx.isMidJump() || ctx.flight.perchedOnHand) return false;
  if (ctx.isFlyingSpecies()) return false;
  const p = ctx.playdate;
  ctx.core.wantNap = false;
  p.targetX = targetX;
  p.targetZ = targetZ;
  p.duration = durationSec;
  p.cheerClip = 'buddy_cheer';
  const lookY = partnerId ? ctx.y + getSpeciesConfig(partnerId).baseHeightMeters * 0.72 : ctx.y + 0.24;
  p.lookTarget = { x: targetX, y: lookY, z: targetZ };
  ctx.nav.pathQueue = [];
  ctx.clipNonce += 1;
  ctx.state = 'BUDDY_CHEER';
  ctx.stateTimer = 0;
  ctx.moods.curiosity = Math.min(1, ctx.moods.curiosity + 0.12);
  return true;
}

export function startBuddyParade(
  ctx: BrainContext,
  targetX: number,
  targetZ: number,
  area: RoomPlayArea,
  durationSec = 4.5,
): boolean {
  if (
    (!ctx.isCalmForPlaydate() && ctx.state !== 'FLY_PATROL') ||
    ctx.isMidJump() ||
    ctx.flight.perchedOnHand
  ) {
    return false;
  }
  if (!ctx.isFlyingSpecies() && ctx.nav.currentSurfaceId !== null) return false;
  const p = ctx.playdate;
  const safe = clampToPlayArea(area, targetX, targetZ);
  ctx.core.wantNap = false;
  p.targetX = safe.x;
  p.targetZ = safe.z;
  p.duration = durationSec;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.08);
  if (ctx.isFlyingSpecies()) {
    p.paradeFlying = true;
    p.paradeFlyTarget.x = safe.x;
    p.paradeFlyTarget.y = area.floorY + 1.05;
    p.paradeFlyTarget.z = safe.z;
    if (ctx.isFlyingState()) {
      ctx.state = 'BUDDY_PARADE';
      ctx.stateTimer = 0;
    } else {
      startTakeoff(ctx, 'BUDDY_PARADE');
    }
    return true;
  }
  p.paradeFlying = false;
  ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safe.x, safe.z);
  ctx.nav.isRunning = false;
  ctx.state = 'BUDDY_PARADE';
  ctx.stateTimer = 0;
  return true;
}

export function updateBuddyParadeTarget(
  ctx: BrainContext,
  targetX: number,
  targetZ: number,
  area: RoomPlayArea,
): void {
  if (ctx.state !== 'BUDDY_PARADE') return;
  const p = ctx.playdate;
  const safe = clampToPlayArea(area, targetX, targetZ);
  p.targetX = safe.x;
  p.targetZ = safe.z;
  if (p.paradeFlying) {
    p.paradeFlyTarget.x = safe.x;
    p.paradeFlyTarget.y = area.floorY + 1.05;
    p.paradeFlyTarget.z = safe.z;
  } else if (ctx.nav.repathTimer <= 0) {
    ctx.nav.repathTimer = 0.45;
    ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safe.x, safe.z);
  }
}

export function startBuddyGatherPose(
  ctx: BrainContext,
  slotX: number,
  slotY: number,
  slotZ: number,
  faceX: number,
  faceZ: number,
  area: RoomPlayArea,
  holdDurationSec = 6.5,
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING') return false;
  const p = ctx.playdate;
  ctx.core.wantNap = false;
  p.delayedReaction = null;
  p.chorusPendingTrick = null;
  ctx.core.activeFirefly = null;
  ctx.flight.perchedOnHand = false;
  ctx.flight.perchedHandSide = null;
  ctx.flight.activeWallCling = null;
  ctx.flight.currentRoostId = null;
  if (ctx.core.carryingBall) ctx.dropBallHere();

  const safe = clampToPlayArea(area, slotX, slotZ);
  p.gatherPoseSlot.x = safe.x;
  p.gatherPoseSlot.y = slotY;
  p.gatherPoseSlot.z = safe.z;
  p.gatherFaceX = faceX;
  p.gatherFaceZ = faceZ;
  p.gatherArrived = false;
  p.gatherHoldTimer = 0;
  p.gatherHoldDuration = holdDurationSec;
  p.gatherWaveEmote = null;
  p.gatherWaveDelay = 0;
  p.gatherWaveActive = false;
  ctx.bond.activeThought = 'buddy_party';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 3.2;

  if (ctx.isFlyingSpecies()) {
    p.gatherFlying = true;
    if (ctx.isFlyingState()) {
      ctx.state = 'BUDDY_GATHER_POSE';
      ctx.stateTimer = 0;
    } else {
      startTakeoff(ctx, 'BUDDY_GATHER_POSE');
    }
    return true;
  }

  p.gatherFlying = false;
  if (ctx.nav.currentSurfaceId !== null) {
    initiateHopDown(ctx, area, () => {
      ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safe.x, safe.z);
      ctx.nav.isRunning = true;
      ctx.state = 'BUDDY_GATHER_POSE';
      ctx.stateTimer = 0;
    });
    return true;
  }

  ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safe.x, safe.z);
  ctx.nav.isRunning = true;
  ctx.state = 'BUDDY_GATHER_POSE';
  ctx.stateTimer = 0;
  return true;
}

export function triggerGatherPoseWave(
  ctx: BrainContext,
  emote: 'photo_pose' | 'happy_dance' | 'curious_tilt',
  delaySec = 0,
): boolean {
  const p = ctx.playdate;
  if (ctx.state !== 'BUDDY_GATHER_POSE' || !p.gatherArrived) return false;
  p.gatherWaveEmote = emote;
  p.gatherWaveDelay = Math.max(0, delaySec);
  p.gatherWaveActive = false;
  p.gatherWaveElapsed = 0;
  return true;
}

export function updateSlowPetLullaby(ctx: BrainContext, dt: number, strokeTravelM: number): void {
  const p = ctx.playdate;
  if (p.slowPetCooldown > 0) return;
  const speed = dt > 1e-4 ? strokeTravelM / dt : 0;
  if (speed <= 0.45) {
    p.slowPetSec = Math.min(2.7, p.slowPetSec + dt);
    p.slowPetHumTimer -= dt;
    if (p.slowPetSec >= 0.9 && p.slowPetHumTimer <= 0) {
      p.slowPetHumTimer = 0.95;
      ctx.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
    }
    if (p.slowPetSec >= 2.6) {
      p.slowPetSec = 0;
      p.slowPetCooldown = 14.0;
      ctx.pendingEvents.push({
        type: 'slow_pet_lullaby',
        x: ctx.x,
        y: ctx.y + 0.28 * getPetScale(ctx.profile),
        z: ctx.z,
      });
    }
  } else if (speed > 0.72) {
    p.slowPetSec = Math.max(0, p.slowPetSec - dt * 1.2);
  }
}

export function startBuddyPass(
  ctx: BrainContext,
  receiverId: SpeciesId,
  targetX: number,
  targetZ: number,
): boolean {
  if (!ctx.isHatchedAndReady() || !ctx.core.carryingBall) return false;
  const p = ctx.playdate;
  p.passReceiverId = receiverId;
  p.passTargetX = targetX;
  p.passTargetZ = targetZ;
  p.passSent = false;
  p.lookTarget = {
    x: targetX,
    y: ctx.y + getSpeciesConfig(receiverId).baseHeightMeters * 0.72,
    z: targetZ,
  };
  ctx.nav.pathQueue = [];
  ctx.clipNonce += 1;
  ctx.state = 'BUDDY_PASS';
  ctx.stateTimer = 0;
  ctx.bond.activeThought = 'buddy_pass';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 1.6;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.14);
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
  return true;
}

export function startBuddyCuddleJoin(
  ctx: BrainContext,
  partnerId: SpeciesId,
  slotX: number,
  slotZ: number,
  lookX: number,
  lookZ: number,
  area: RoomPlayArea,
  durationSec = 4.6,
): boolean {
  if (!ctx.isCalmForPlaydate() || ctx.isMidJump() || ctx.flight.perchedOnHand) return false;
  if (ctx.isFlyingSpecies() || ctx.nav.currentSurfaceId !== null) return false;
  const p = ctx.playdate;
  const safe = clampToPlayArea(area, slotX, slotZ);
  ctx.core.wantNap = false;
  p.partnerId = partnerId;
  p.targetX = safe.x;
  p.targetZ = safe.z;
  p.cuddleLookX = lookX;
  p.cuddleLookZ = lookZ;
  p.cuddleArrived = Math.hypot(safe.x - ctx.x, safe.z - ctx.z) <= 0.24;
  p.duration = durationSec;
  p.lookTarget = {
    x: lookX,
    y: ctx.y + getSpeciesConfig(partnerId).baseHeightMeters * 0.72,
    z: lookZ,
  };
  ctx.nav.pathQueue = p.cuddleArrived ? [] : findFloorPath(area, ctx.x, ctx.z, safe.x, safe.z);
  ctx.nav.isRunning = false;
  ctx.clipNonce += 1;
  ctx.state = 'BUDDY_CUDDLE_JOIN';
  ctx.stateTimer = 0;
  ctx.bond.activeThought = 'pet_heart';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 2.6;
  ctx.moods.affection = Math.min(1, ctx.moods.affection + 0.14);
  return true;
}

export function startBuddyBandJam(
  ctx: BrainContext,
  slotX: number,
  slotY: number,
  slotZ: number,
  faceX: number,
  faceZ: number,
  area: RoomPlayArea,
  durationSec = 12.0,
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING') return false;
  const p = ctx.playdate;
  ctx.core.wantNap = false;
  p.delayedReaction = null;
  p.chorusPendingTrick = null;
  ctx.core.activeFirefly = null;
  ctx.flight.perchedOnHand = false;
  ctx.flight.perchedHandSide = null;
  ctx.flight.activeWallCling = null;
  ctx.flight.currentRoostId = null;
  if (ctx.core.carryingBall) ctx.dropBallHere();

  const safe = clampToPlayArea(area, slotX, slotZ);
  p.bandSlot.x = safe.x;
  p.bandSlot.y = slotY;
  p.bandSlot.z = safe.z;
  p.bandFaceX = faceX;
  p.bandFaceZ = faceZ;
  p.bandArrived = false;
  p.bandHoldTimer = 0;
  p.bandDuration = durationSec;
  p.bandRiffClip = null;
  p.bandRiffTimer = 0;
  ctx.bond.activeThought = 'buddy_band';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 3.4;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.16);

  if (ctx.isFlyingSpecies()) {
    p.bandFlying = true;
    if (ctx.isFlyingState()) {
      ctx.state = 'BUDDY_BAND_JAM';
      ctx.stateTimer = 0;
    } else {
      startTakeoff(ctx, 'BUDDY_BAND_JAM');
    }
    return true;
  }

  p.bandFlying = false;
  if (ctx.nav.currentSurfaceId !== null) {
    initiateHopDown(ctx, area, () => {
      ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safe.x, safe.z);
      ctx.nav.isRunning = true;
      ctx.state = 'BUDDY_BAND_JAM';
      ctx.stateTimer = 0;
    });
    return true;
  }

  ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safe.x, safe.z);
  ctx.nav.isRunning = true;
  ctx.state = 'BUDDY_BAND_JAM';
  ctx.stateTimer = 0;
  return true;
}

export function triggerBandBeat(ctx: BrainContext, beatIndex: number, isSolo = false): boolean {
  if (ctx.state !== 'BUDDY_BAND_JAM') return false;
  const p = ctx.playdate;
  p.bandHoldTimer = Math.max(0, p.bandHoldTimer - 2.6);
  p.bandBeatNonce += 1;
  if (isSolo) {
    if (ctx.isBrachiosaurus()) {
      p.bandRiffClip = 'stomp_dance';
      p.bandRiffTimer = 1.05;
    } else if (ctx.isTriceratops()) {
      p.bandRiffClip = 'spar_boop';
      p.bandRiffTimer = 0.92;
    } else if (ctx.isFlyingSpecies()) {
      p.bandRiffClip = 'band_jam';
      p.bandRiffTimer = 0.9;
    } else {
      p.bandRiffClip = 'trick_rawr';
      p.bandRiffTimer = 0.95;
    }
    ctx.clipNonce += 1;
  }
  ctx.bond.activeThought = 'buddy_band';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 2.6;
  ctx.pendingEvents.push({
    type: 'buddy_band_riff',
    beatIndex,
    isSolo,
    x: ctx.x,
    y: ctx.y + 0.3 * getPetScale(ctx.profile),
    z: ctx.z,
  });
  if (isSolo || beatIndex % 4 === 3) {
    grantBond(ctx, isSolo ? 8 : 6, 'playdate');
  }
  return true;
}

export function stopBuddyBandJam(ctx: BrainContext): void {
  if (ctx.state !== 'BUDDY_BAND_JAM') return;
  const p = ctx.playdate;
  p.bandRiffClip = null;
  p.bandRiffTimer = 0;
  if (p.bandFlying) {
    p.bandFlying = false;
    ctx.flight.flyWaypointsLeft = 2;
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
  } else {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.5;
  }
}

export function startBuddySkyBoop(
  ctx: BrainContext,
  partnerId: SpeciesId,
  targetX: number,
  targetY: number,
  targetZ: number,
  area: RoomPlayArea,
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.flight.perchedOnHand) return false;
  const p = ctx.playdate;
  if (ctx.isFlyingSpecies()) {
    if (ctx.state !== 'FLY_PATROL' && !ctx.isCalmRoam() && ctx.state !== 'HIGH_ROOSTED') {
      return false;
    }
    const safe = clampToPlayArea(area, targetX, targetZ);
    ctx.core.wantNap = false;
    p.partnerId = partnerId;
    p.skyBoopTarget.x = safe.x;
    p.skyBoopTarget.y = targetY;
    p.skyBoopTarget.z = safe.z;
    p.skyBoopFlying = true;
    p.skyBoopConnected = false;
    p.lookTarget = { x: safe.x, y: targetY, z: safe.z };
    ctx.bond.activeThought = 'buddy_hi';
    ctx.bond.thoughtSource = 'buddy';
    ctx.bond.thoughtVisibleTimer = 2.8;
    if (ctx.isFlyingState()) {
      ctx.state = 'BUDDY_SKY_BOOP';
      ctx.stateTimer = 0;
    } else {
      startTakeoff(ctx, 'BUDDY_SKY_BOOP');
    }
    return true;
  }

  if (!ctx.isCalmForPairChemistry() || ctx.nav.currentSurfaceId !== null) return false;
  ctx.core.wantNap = false;
  p.partnerId = partnerId;
  p.targetX = targetX;
  p.targetZ = targetZ;
  p.skyBoopTarget.x = targetX;
  p.skyBoopTarget.y = targetY;
  p.skyBoopTarget.z = targetZ;
  p.skyBoopFlying = false;
  p.skyBoopConnected = false;
  p.lookTarget = { x: targetX, y: targetY, z: targetZ };
  ctx.nav.pathQueue = [];
  ctx.clipNonce += 1;
  ctx.state = 'BUDDY_SKY_BOOP';
  ctx.stateTimer = 0;
  ctx.bond.activeThought = 'buddy_hi';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 2.8;
  return true;
}

export function triggerSparPlayerHighFive(ctx: BrainContext, playerX: number, playerZ: number): boolean {
  if (ctx.state !== 'BUDDY_SPAR') return false;
  const p = ctx.playdate;
  const partner = p.partnerId ?? (ctx.isTriceratops() ? 'rex_baby' : 'trike_baby');
  p.partnerId = null;
  p.lookTarget = null;
  ctx.core.activeTrick = 'trick_highfive';
  ctx.core.activeTrickDuration = 1.65;
  ctx.yaw = Math.atan2(playerX - ctx.x, playerZ - ctx.z);
  ctx.clipNonce += 1;
  ctx.state = 'TRICK';
  ctx.stateTimer = 0;
  ctx.bond.activeThought = 'buddy_party';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 2.2;
  grantBond(ctx, 12, 'playdate');
  ctx.pendingEvents.push({
    type: 'buddy_spar_highfive',
    partnerId: partner,
    x: ctx.x,
    y: ctx.y + 0.3 * getPetScale(ctx.profile),
    z: ctx.z,
  });
  return true;
}

export function triggerFlybyTurboBoost(ctx: BrainContext): boolean {
  const p = ctx.playdate;
  if (ctx.state !== 'BUDDY_FLYBY' || p.flybyTurboActive) return false;
  p.flybyTurboActive = true;
  grantBond(ctx, 10, 'playdate');
  ctx.pendingEvents.push({
    type: 'buddy_flyby_turbo',
    x: ctx.x,
    y: ctx.y + 0.14,
    z: ctx.z,
  });
  return true;
}

export function startBuddyFarewell(
  ctx: BrainContext,
  playerX: number,
  playerZ: number,
  durationSec = 0.85,
): void {
  if (!ctx.isHatchedAndReady()) return;
  const p = ctx.playdate;
  if (ctx.core.carryingBall) ctx.dropBallHere();
  ctx.core.wantNap = false;
  ctx.flight.perchedOnHand = false;
  ctx.flight.perchedHandSide = null;
  ctx.core.activeFirefly = null;
  ctx.nav.pathQueue = [];
  p.targetX = playerX;
  p.targetZ = playerZ;
  p.farewellDuration = Math.max(0.45, durationSec);
  ctx.clipNonce += 1;
  ctx.state = 'BUDDY_FAREWELL';
  ctx.stateTimer = 0;
  ctx.bond.activeThought = 'buddy_hi';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = p.farewellDuration;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.8 });
}

export function queueDelayedReaction(
  ctx: BrainContext,
  kind: 'yawn' | 'yawn_nap' | 'pepper_startle' | 'copycat_trick' | 'buddy_highfive',
  delaySec: number,
  opts?: { trick?: TrickId; partnerId?: SpeciesId; targetX?: number; targetZ?: number },
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING' || ctx.state === 'SLEEPING') {
    return false;
  }
  ctx.playdate.delayedReaction = {
    kind,
    timer: Math.max(0.01, delaySec),
    trick: opts?.trick,
    partnerId: opts?.partnerId,
    targetX: opts?.targetX,
    targetZ: opts?.targetZ,
  };
  return true;
}

export function performChorusNow(ctx: BrainContext, trickId: TrickId): boolean {
  const meta = TRICK_CATALOG.find((t) => t.id === trickId);
  if (!meta) return false;
  ctx.core.wantNap = false;
  ctx.core.activeTrick = trickId;
  ctx.core.activeTrickDuration = meta.durationSec;
  ctx.core.trickClipOverride = null;
  ctx.core.highFiveConnectedThisTrick = false;
  ctx.core.queuedComboTrick = null;
  ctx.clipNonce += 1;
  ctx.state = 'TRICK';
  ctx.stateTimer = 0;
  ctx.nav.pathQueue = [];
  resetStuckTracker(ctx);
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.16);
  grantBond(ctx, 6, 'playdate');
  ctx.pendingEvents.push({ type: 'trick_start', trick: trickId });
  return true;
}

export function triggerChorusEmote(ctx: BrainContext, trickId: TrickId, delaySec = 0): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING' || ctx.state === 'SLEEPING') {
    return false;
  }
  if (delaySec <= 0.01) {
    return performChorusNow(ctx, trickId);
  }
  ctx.playdate.chorusPendingTrick = trickId;
  ctx.playdate.chorusDelayTimer = delaySec;
  return true;
}

export function triggerBuddyHighFive(
  ctx: BrainContext,
  partnerId: SpeciesId,
  partnerX: number,
  partnerZ: number,
  delaySec = 0,
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.isFlyingSpecies()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING' || ctx.state === 'SLEEPING') {
    return false;
  }
  if (delaySec <= 0.01) {
    ctx.playdate.highFiveBuddyPartnerId = partnerId;
    ctx.playdate.highFiveBuddyTargetX = partnerX;
    ctx.playdate.highFiveBuddyTargetZ = partnerZ;
    ctx.playdate.highFiveBuddySent = false;
    return performChorusNow(ctx, 'trick_highfive');
  }
  return queueDelayedReaction(ctx, 'buddy_highfive', delaySec, {
    partnerId,
    targetX: partnerX,
    targetZ: partnerZ,
  });
}

export function awardBuddyBonus(ctx: BrainContext, amount = 5, triggerHop = true): void {
  if (!ctx.isHatchedAndReady()) return;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.1);
  ctx.moods.affection = Math.min(1, ctx.moods.affection + 0.08);
  grantBond(ctx, amount, 'playdate');
  if (triggerHop && ctx.isCalmForPlaydate() && !ctx.isMidJump() && !ctx.isFlyingState()) {
    ctx.clipNonce += 1;
    ctx.state = 'HAPPY_HOP';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'happy_hop' });
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.85 });
  } else if (triggerHop && ctx.isFlyingState()) {
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
  }
}

export function nudgeFloorPosition(ctx: BrainContext, dx: number, dz: number, area: RoomPlayArea): void {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.flight.perchedOnHand || ctx.isFlyingState()) {
    return;
  }
  if (
    ctx.state === 'WALL_CLINGING' ||
    ctx.state === 'HIGH_ROOSTED' ||
    ctx.state === 'SLEEPING' ||
    (area.nestZone && isInsideNestBed(ctx, area))
  ) {
    return;
  }
  if (ctx.nav.currentSurfaceId !== null) {
    const clamped = clampToCurrentSurface(ctx, area, ctx.x + dx, ctx.z + dz);
    ctx.x = clamped.x;
    ctx.z = clamped.z;
    return;
  }
  const stepped = stepFloorSafe(area, ctx.x, ctx.z, ctx.x + dx, ctx.z + dz);
  ctx.x = stepped.x;
  ctx.z = stepped.z;
}

// ============================================================================
// Playdate State Step Handlers (12 BUDDY_* states)
// ============================================================================

export const stepBuddyGreet: StateStepFn = (ctx, dt, _area, _playerPos, cfg) => {
  const p = ctx.playdate;
  faceToward(ctx, p.targetX, p.targetZ, dt, cfg.turnSpeedRadPerSec * 1.4);
  if (!p.chirpSent && ctx.stateTimer >= 0.22 && p.partnerId) {
    p.chirpSent = true;
    ctx.pendingEvents.push({
      type: 'buddy_greet_chirp',
      partnerId: p.partnerId,
      x: ctx.x,
      y: ctx.y + 0.28 * getPetScale(ctx.profile),
      z: ctx.z,
    });
  }
  if (ctx.stateTimer >= p.duration) {
    p.partnerId = null;
    p.lookTarget = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 2.0 + ctx.rng() * 2.0;
  }
};

export const stepBuddyPlay: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const p = ctx.playdate;
  const playStatus =
    ctx.nav.pathQueue.length === 0 ? 'arrived' : followPath(ctx, area, cfg.runSpeedMps * 0.96, dt, true);
  if (playStatus !== 'moving' || ctx.stateTimer >= p.duration) {
    ctx.nav.pathQueue = [];
    ctx.nav.isRunning = false;
    p.lookTarget = null;
    if (playStatus === 'stuck') {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
      ctx.nextActionDelay = 0.7;
    } else {
      ctx.clipNonce += 1;
      ctx.state = 'HAPPY_HOP';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({ type: 'happy_hop' });
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.88 });
    }
  }
};

export const stepBuddySpar: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const p = ctx.playdate;
  faceToward(ctx, p.targetX, p.targetZ, dt, cfg.turnSpeedRadPerSec * 1.9);
  if (p.sparPhase === 0 && ctx.stateTimer >= 1.15) {
    p.sparPhase = 1;
    ctx.clipNonce += 1;
  }
  if (p.sparPhase === 1) {
    const dx = p.sparMidX - ctx.x;
    const dz = p.sparMidZ - ctx.z;
    const distToMid = Math.hypot(dx, dz);
    if (distToMid > 0.27 && ctx.stateTimer < 1.55) {
      const stepDist = Math.min(distToMid - 0.27, cfg.runSpeedMps * 0.9 * dt);
      const stepped = stepFloorSafe(
        area,
        ctx.x,
        ctx.z,
        ctx.x + (dx / distToMid) * stepDist,
        ctx.z + (dz / distToMid) * stepDist,
      );
      ctx.x = stepped.x;
      ctx.z = stepped.z;
    }
    if (!p.sparBoopSent && ctx.stateTimer >= 1.52) {
      p.sparBoopSent = true;
      grantBond(ctx, 8, 'playdate');
      if (ctx.isTriceratops() && p.partnerId) {
        ctx.pendingEvents.push({
          type: 'buddy_spar_boop',
          partnerId: p.partnerId,
          x: p.sparMidX,
          y: ctx.y + 0.26 * getPetScale(ctx.profile),
          z: p.sparMidZ,
        });
      }
      const back = stepFloorSafe(
        area,
        ctx.x,
        ctx.z,
        ctx.x - Math.sin(ctx.yaw) * 0.08,
        ctx.z - Math.cos(ctx.yaw) * 0.08,
      );
      ctx.x = back.x;
      ctx.z = back.z;
    }
    if (ctx.stateTimer >= 2.15) {
      p.sparPhase = 2;
      ctx.clipNonce += 1;
      ctx.pendingEvents.push({ type: 'happy_hop' });
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    }
  } else if (p.sparPhase === 2 && ctx.stateTimer >= 3.18) {
    p.partnerId = null;
    p.lookTarget = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.8 + ctx.rng() * 1.6;
  }
};

export const stepBuddyFlyby: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const p = ctx.playdate;
  const f = ctx.flight;
  const target = p.flybyPassedOver ? p.flybyExit : p.flybyOver;
  const speed = cfg.flightSpeedMps * (p.flybyPassedOver ? 1.2 : 1.52);
  if (!p.flybyPassedOver && ctx.stateTimer < 0.08 && !f.aerialStunt.treasureWhooshSent) {
    f.aerialStunt.treasureWhooshSent = true;
    ctx.pendingEvents.push({ type: 'fish_dive_whoosh' });
  }
  const arrived = flyToward3D(ctx, area, target, speed, dt, p.flybyPassedOver);
  if (!p.flybyPassedOver) {
    const attBlend = 1 - Math.exp(-dt * 10);
    ctx.pitch += (0.34 - ctx.pitch) * attBlend;
  }
  if (!p.flybyPassedOver && (arrived || ctx.stateTimer >= 1.75)) {
    p.flybyPassedOver = true;
    f.aerialStunt.treasureWhooshSent = false;
    grantBond(ctx, 8, 'playdate');
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.95 });
  } else if (p.flybyPassedOver && (arrived || ctx.stateTimer >= 3.8)) {
    p.partnerId = null;
    p.flybyTurboActive = false;
    f.aerialStunt.treasureWhooshSent = false;
    f.flyWaypointsLeft = 2;
    f.flyGlideMode = true;
    f.flyGlideTimer = 1.6;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
  }
  if (p.flybyTurboActive) {
    ctx.roll = Math.sin(ctx.stateTimer * 7.5) * 1.15;
  }
};

export const stepBuddyCheer: StateStepFn = (ctx, dt, _area, _playerPos, cfg) => {
  const p = ctx.playdate;
  faceToward(ctx, p.targetX, p.targetZ, dt, cfg.turnSpeedRadPerSec * 1.5);
  if (ctx.stateTimer >= p.duration) {
    p.lookTarget = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.5 + ctx.rng() * 1.4;
  }
};

export const stepBuddyParade: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const p = ctx.playdate;
  const f = ctx.flight;
  if (p.paradeFlying) {
    const arrived = flyToward3D(ctx, area, p.paradeFlyTarget, cfg.flightSpeedMps * 1.08, dt, true);
    if (arrived || ctx.stateTimer >= p.duration) {
      p.paradeFlying = false;
      f.flyWaypointsLeft = 2;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    }
    return;
  }
  const distToTarget = Math.hypot(p.targetX - ctx.x, p.targetZ - ctx.z);
  const paradeStatus =
    distToTarget <= 0.22 || ctx.nav.pathQueue.length === 0
      ? 'arrived'
      : followPath(ctx, area, cfg.walkSpeedMps * 1.25, dt, distToTarget > 0.85);
  if (paradeStatus !== 'moving' || ctx.stateTimer >= p.duration) {
    ctx.nav.pathQueue = [];
    ctx.nav.isRunning = false;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.6 + ctx.rng() * 1.4;
  }
};

function stepGatherPoseWaveEmote(ctx: BrainContext, dt: number): void {
  const p = ctx.playdate;
  if (p.gatherWaveEmote !== null && !p.gatherWaveActive) {
    p.gatherWaveDelay -= dt;
    if (p.gatherWaveDelay <= 0) {
      p.gatherWaveActive = true;
      p.gatherWaveElapsed = 0;
      ctx.clipNonce += 1;
      if (p.gatherWaveEmote === 'photo_pose') {
        ctx.pendingEvents.push({ type: 'chirp', energy: 0.95 });
      } else {
        ctx.pendingEvents.push({ type: 'trick_start', trick: p.gatherWaveEmote });
      }
    }
  } else if (p.gatherWaveActive) {
    p.gatherWaveElapsed += dt;
    const waveDur = p.gatherWaveEmote === 'photo_pose' ? 2.02 : 1.48;
    if (p.gatherWaveElapsed >= waveDur) {
      p.gatherWaveActive = false;
      p.gatherWaveEmote = null;
      ctx.clipNonce += 1;
    }
  }
}

export const stepBuddyGatherPose: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const p = ctx.playdate;
  const f = ctx.flight;
  if (p.gatherFlying) {
    if (!p.gatherArrived) {
      const arrived = flyToward3D(ctx, area, p.gatherPoseSlot, cfg.flightSpeedMps * 1.35, dt, false);
      const dist3 = Math.hypot(
        p.gatherPoseSlot.x - ctx.x,
        p.gatherPoseSlot.y - ctx.y,
        p.gatherPoseSlot.z - ctx.z,
      );
      if (arrived || dist3 <= 0.16 || ctx.stateTimer >= 3.8) {
        p.gatherArrived = true;
        p.gatherHoldTimer = 0;
        grantBond(ctx, 10, 'playdate');
        ctx.pendingEvents.push({
          type: 'buddy_pose_ready',
          x: ctx.x,
          y: ctx.y + 0.18,
          z: ctx.z,
        });
        ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
      }
    } else {
      p.gatherHoldTimer += dt;
      const hoverBlend = 1 - Math.exp(-dt * 8);
      const bobY = p.gatherPoseSlot.y + Math.sin(p.gatherHoldTimer * 3.2) * 0.045;
      ctx.x += (p.gatherPoseSlot.x - ctx.x) * hoverBlend;
      ctx.y += (bobY - ctx.y) * hoverBlend;
      ctx.z += (p.gatherPoseSlot.z - ctx.z) * hoverBlend;
      ctx.pitch += (0 - ctx.pitch) * hoverBlend;
      ctx.roll += (0 - ctx.roll) * hoverBlend;
      faceToward(ctx, p.gatherFaceX, p.gatherFaceZ, dt, cfg.turnSpeedRadPerSec * 2.2);
      stepGatherPoseWaveEmote(ctx, dt);
      if (p.gatherHoldTimer >= p.gatherHoldDuration) {
        p.gatherFlying = false;
        p.gatherArrived = false;
        p.gatherWaveEmote = null;
        p.gatherWaveActive = false;
        f.flyWaypointsLeft = 2;
        sampleFlightPointInto(ctx, area, f.flyTarget);
        ctx.state = 'FLY_PATROL';
        ctx.stateTimer = 0;
      }
    }
    return;
  }

  if (!p.gatherArrived) {
    const dist = Math.hypot(p.gatherPoseSlot.x - ctx.x, p.gatherPoseSlot.z - ctx.z);
    const gatherStatus =
      dist <= 0.16 || ctx.nav.pathQueue.length === 0
        ? 'arrived'
        : followPath(ctx, area, cfg.runSpeedMps * 1.02, dt, dist > 0.45);
    if (gatherStatus !== 'moving' || ctx.stateTimer >= 4.2) {
      ctx.nav.pathQueue = [];
      ctx.nav.isRunning = false;
      p.gatherArrived = true;
      p.gatherHoldTimer = 0;
      grantBond(ctx, 10, 'playdate');
      ctx.pendingEvents.push({
        type: 'buddy_pose_ready',
        x: ctx.x,
        y: ctx.y + 0.28 * getPetScale(ctx.profile),
        z: ctx.z,
      });
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
    }
  } else {
    p.gatherHoldTimer += dt;
    faceToward(ctx, p.gatherFaceX, p.gatherFaceZ, dt, cfg.turnSpeedRadPerSec * 2.4);
    stepGatherPoseWaveEmote(ctx, dt);
    if (p.gatherHoldTimer >= p.gatherHoldDuration) {
      p.gatherArrived = false;
      p.gatherWaveEmote = null;
      p.gatherWaveActive = false;
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
      ctx.nextActionDelay = 1.8 + ctx.rng() * 1.4;
    }
  }
};

export const stepBuddyPass: StateStepFn = (ctx, dt, _area, _playerPos, cfg) => {
  const p = ctx.playdate;
  faceToward(ctx, p.passTargetX, p.passTargetZ, dt, cfg.turnSpeedRadPerSec * 2.4);
  if (!p.passSent && ctx.stateTimer >= 0.42) {
    p.passSent = true;
    ctx.core.carryingBall = false;
    ctx.core.ballDropCooldown = 1.5;
    const passStyle: 'bat' | 'nudge' | 'arc' | 'aerial' = ctx.isTriceratops()
      ? 'nudge'
      : ctx.isBrachiosaurus()
        ? 'arc'
        : ctx.isFlyingSpecies()
          ? 'aerial'
          : 'bat';
    if (p.passReceiverId) {
      ctx.pendingEvents.push({
        type: 'buddy_ball_pass',
        receiverId: p.passReceiverId,
        toX: p.passTargetX,
        toZ: p.passTargetZ,
        passStyle,
      });
    }
    grantBond(ctx, 8, 'playdate');
  }
  if (ctx.stateTimer >= 1.28) {
    p.passReceiverId = null;
    p.lookTarget = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.4 + ctx.rng() * 1.0;
  }
};

export const stepBuddyCuddleJoin: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const p = ctx.playdate;
  if (!p.cuddleArrived) {
    const dist = Math.hypot(p.targetX - ctx.x, p.targetZ - ctx.z);
    const status =
      dist <= 0.2 || ctx.nav.pathQueue.length === 0
        ? 'arrived'
        : followPath(ctx, area, cfg.walkSpeedMps * 1.15, dt, false);
    if (status !== 'moving' || ctx.stateTimer >= 3.2) {
      ctx.nav.pathQueue = [];
      p.cuddleArrived = true;
      ctx.clipNonce += 1;
      ctx.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
      grantBond(ctx, 6, 'playdate');
    }
  } else {
    faceToward(ctx, p.cuddleLookX, p.cuddleLookZ, dt, cfg.turnSpeedRadPerSec * 1.6);
  }
  if (ctx.stateTimer >= p.duration) {
    p.partnerId = null;
    p.lookTarget = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.8 + ctx.rng() * 1.4;
  }
};

export const stepBuddyBandJam: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const p = ctx.playdate;
  if (p.bandRiffTimer > 0) {
    p.bandRiffTimer = Math.max(0, p.bandRiffTimer - dt);
    if (p.bandRiffTimer === 0) {
      p.bandRiffClip = null;
      ctx.clipNonce += 1;
    }
  }
  if (p.bandFlying) {
    if (!p.bandArrived) {
      const arrived = flyToward3D(ctx, area, p.bandSlot, cfg.flightSpeedMps * 1.32, dt, false);
      const dist3 = Math.hypot(p.bandSlot.x - ctx.x, p.bandSlot.y - ctx.y, p.bandSlot.z - ctx.z);
      if (arrived || dist3 <= 0.16 || ctx.stateTimer >= 3.5) {
        p.bandArrived = true;
        p.bandHoldTimer = 0;
        ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
      }
    } else {
      p.bandHoldTimer += dt;
      const hoverBlend = 1 - Math.exp(-dt * 8);
      const bobY = p.bandSlot.y + Math.sin(p.bandHoldTimer * 3.8) * 0.05;
      ctx.x += (p.bandSlot.x - ctx.x) * hoverBlend;
      ctx.y += (bobY - ctx.y) * hoverBlend;
      ctx.z += (p.bandSlot.z - ctx.z) * hoverBlend;
      ctx.pitch += (0 - ctx.pitch) * hoverBlend;
      ctx.roll += (0 - ctx.roll) * hoverBlend;
      faceToward(ctx, p.bandFaceX, p.bandFaceZ, dt, cfg.turnSpeedRadPerSec * 2.4);
      if (p.bandHoldTimer >= p.bandDuration) {
        stopBuddyBandJam(ctx);
      }
    }
    return;
  }

  if (!p.bandArrived) {
    const dist = Math.hypot(p.bandSlot.x - ctx.x, p.bandSlot.z - ctx.z);
    const status =
      dist <= 0.18 || ctx.nav.pathQueue.length === 0
        ? 'arrived'
        : followPath(ctx, area, cfg.runSpeedMps * 1.0, dt, dist > 0.5);
    if (status !== 'moving' || ctx.stateTimer >= 3.8) {
      ctx.nav.pathQueue = [];
      ctx.nav.isRunning = false;
      p.bandArrived = true;
      p.bandHoldTimer = 0;
      ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
    }
  } else {
    p.bandHoldTimer += dt;
    faceToward(ctx, p.bandFaceX, p.bandFaceZ, dt, cfg.turnSpeedRadPerSec * 2.4);
    if (p.bandHoldTimer >= p.bandDuration) {
      stopBuddyBandJam(ctx);
    }
  }
};

export const stepBuddySkyBoop: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const p = ctx.playdate;
  const f = ctx.flight;
  if (p.skyBoopFlying) {
    const arrived = flyToward3D(ctx, area, p.skyBoopTarget, cfg.flightSpeedMps * 1.25, dt, false);
    const dist3 = Math.hypot(p.skyBoopTarget.x - ctx.x, p.skyBoopTarget.y - ctx.y, p.skyBoopTarget.z - ctx.z);
    if (!p.skyBoopConnected && (arrived || dist3 <= 0.24 || ctx.stateTimer >= 1.7)) {
      p.skyBoopConnected = true;
      ctx.clipNonce += 1;
      grantBond(ctx, 10, 'playdate');
      if (p.partnerId) {
        ctx.pendingEvents.push({
          type: 'buddy_sky_boop_connect',
          partnerId: p.partnerId,
          x: p.skyBoopTarget.x,
          y: p.skyBoopTarget.y,
          z: p.skyBoopTarget.z,
        });
      }
    }
    if (p.skyBoopConnected) {
      const hoverBlend = 1 - Math.exp(-dt * 6);
      ctx.y += (p.skyBoopTarget.y + Math.sin(ctx.stateTimer * 4.5) * 0.04 - ctx.y) * hoverBlend;
      faceToward(ctx, p.skyBoopTarget.x, p.skyBoopTarget.z, dt, cfg.turnSpeedRadPerSec * 2.0);
    }
    if (ctx.stateTimer >= 3.1) {
      p.partnerId = null;
      p.lookTarget = null;
      p.skyBoopFlying = false;
      f.flyWaypointsLeft = 2;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
    }
    return;
  }

  faceToward(ctx, p.targetX, p.targetZ, dt, cfg.turnSpeedRadPerSec * 1.8);
  if (!p.skyBoopConnected && ctx.stateTimer >= 1.45) {
    p.skyBoopConnected = true;
    grantBond(ctx, 10, 'playdate');
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
  }
  if (ctx.stateTimer >= 3.0) {
    p.partnerId = null;
    p.lookTarget = null;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.8 + ctx.rng() * 1.4;
  }
};

export const stepBuddyFarewell: StateStepFn = (ctx, dt, _area, _playerPos, cfg) => {
  const p = ctx.playdate;
  faceToward(ctx, p.targetX, p.targetZ, dt, cfg.turnSpeedRadPerSec * 2.6);
  if (ctx.stateTimer >= p.farewellDuration) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
  }
};
