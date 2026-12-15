import { getPetScale } from '../domain/petState.ts';
import {
  clampToPlayArea,
  findFloorPath,
  getHopSurfaceById,
  nearestLaunchPoint,
  stepFloorSafe,
  type HopSurface,
  type RoomPlayArea,
  type Vec2,
} from '../navigation/roomGraph.ts';
import { grantBond } from './bondAndThoughts.ts';
import {
  clampToCurrentSurface,
  emitTargetUnreachable,
  faceToward,
  followPath,
  initiateHopDown,
  moveToward,
  shouldHopDownForTarget,
  shouldReplanToward,
} from './locomotion.ts';
import {
  ONE_SHOT_STATE_DURATIONS,
  type BrainContext,
  type FlowerRingStimulus,
  type GroomZone,
  type HandPerchSide,
  type MelonStimulus,
  type SparOfferStimulus,
  type StateStepFn,
  type TugRopeStimulus,
} from './types.ts';

// ============================================================================
// Species-Exclusive Gimmick Commands & Stimulus Setters
// ============================================================================

export function triggerGroomPreen(ctx: BrainContext, zone?: GroomZone): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.isFlyingState()) {
    return false;
  }
  if (ctx.isFlyingSpecies()) {
    const targetZone: GroomZone = zone === 'wing' ? 'wing' : 'crest';
    ctx.applyPetting(targetZone, 0.08);
    ctx.core.petHoldTimer = 1.65;
    ctx.bond.triggeredGroomActive = true;
    ctx.bond.triggeredGroomAwarded = false;
    return true;
  }
  if (ctx.isTriceratops()) {
    const targetZone: GroomZone = zone === 'horns' ? 'horns' : 'frill';
    ctx.applyPetting(targetZone, 0.08);
    ctx.core.petHoldTimer = 1.75;
    ctx.bond.triggeredGroomActive = true;
    ctx.bond.triggeredGroomAwarded = false;
    return true;
  }
  if (ctx.isBrachiosaurus()) {
    const targetZone: GroomZone = zone === 'dome' ? 'dome' : 'long_neck';
    ctx.applyPetting(targetZone, 0.08);
    ctx.core.petHoldTimer = 1.85;
    ctx.bond.triggeredGroomActive = true;
    ctx.bond.triggeredGroomAwarded = false;
    return true;
  }
  return false;
}

export function peekOverTableOrCouch(
  ctx: BrainContext,
  area: RoomPlayArea,
  playerPos: Vec2,
  surfaceId?: string,
): boolean {
  if (!ctx.isBrachiosaurus() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING') return false;

  if (ctx.state === 'TABLE_PEEK') {
    ctx.celebrateHop();
    return true;
  }

  const g = ctx.gimmick;
  const surfaces = area.hopSurfaces ?? [];
  let chosen: HopSurface | null = surfaceId ? getHopSurfaceById(area, surfaceId) : null;
  if (!chosen && surfaces.length > 0) {
    let bestDist = Infinity;
    for (const s of surfaces) {
      if (s.launchPoints.length === 0) continue;
      const lp = nearestLaunchPoint(s, ctx.x, ctx.z);
      const d = Math.hypot(lp.x - ctx.x, lp.z - ctx.z);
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
      const dMe = Math.hypot(lp.x - ctx.x, lp.z - ctx.z);
      const dPlayer = Math.hypot(lp.x - playerPos.x, lp.z - playerPos.z);
      const score = dMe - Math.min(1.2, dPlayer) * 0.35;
      if (score < bestScore) {
        bestScore = score;
        bestLp = lp;
      }
    }
    const stand = clampToPlayArea(area, bestLp.x, bestLp.z);
    g.tablePeekStandPos.x = stand.x;
    g.tablePeekStandPos.z = stand.z;
    g.tablePeekLookTarget.x = (chosen.minX + chosen.maxX) * 0.5;
    g.tablePeekLookTarget.y = Math.max(area.floorY + 0.38, chosen.surfaceY + 0.14);
    g.tablePeekLookTarget.z = (chosen.minZ + chosen.maxZ) * 0.5;
    g.tablePeekLabel = chosen.label || 'table';
  } else {
    const dx = playerPos.x - ctx.x;
    const dz = playerPos.z - ctx.z;
    const dist = Math.hypot(dx, dz) || 1;
    const stand = clampToPlayArea(
      area,
      ctx.x + (dx / dist) * Math.min(0.45, dist * 0.35),
      ctx.z + (dz / dist) * Math.min(0.45, dist * 0.35),
    );
    g.tablePeekStandPos.x = stand.x;
    g.tablePeekStandPos.z = stand.z;
    g.tablePeekLookTarget.x = playerPos.x;
    g.tablePeekLookTarget.y = area.floorY + 0.65;
    g.tablePeekLookTarget.z = playerPos.z;
    g.tablePeekLabel = 'room';
  }

  ctx.core.wantNap = false;
  ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, g.tablePeekStandPos.x, g.tablePeekStandPos.z);
  ctx.nav.isRunning = Math.hypot(g.tablePeekStandPos.x - ctx.x, g.tablePeekStandPos.z - ctx.z) > 0.85;
  ctx.state = 'TABLE_PEEK_APPROACH';
  ctx.stateTimer = 0;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.85 });
  return true;
}

export function setFlowerRingStimulus(ctx: BrainContext, ring: FlowerRingStimulus | null): void {
  const g = ctx.gimmick;
  g.activeFlowerRing = ring;
  if (!ring || !ring.active) {
    if (ctx.state === 'RING_TOSS_CHASE') {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }
  if (!ctx.isBrachiosaurus() || ring.heldByUser || g.ringCatchCooldown > 0) {
    return;
  }
  if (
    ctx.canEnterStimulus('play_toy') ||
    (ctx.isHatchedAndReady() && !ctx.isMidJump() && ctx.state === 'TABLE_PEEK')
  ) {
    ctx.core.wantNap = false;
    ctx.nav.pathQueue = [];
    g.ringCatchSent = false;
    g.ringShakeSent = false;
    g.ringCatchId = ring.id;
    ctx.state = 'RING_TOSS_CHASE';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
  }
}

export function triggerNeckHug(ctx: BrainContext): boolean {
  if (!ctx.isBrachiosaurus() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING') return false;
  const g = ctx.gimmick;
  ctx.core.wantNap = false;
  ctx.nav.pathQueue = [];
  g.neckHugDuration = 2.4;
  g.neckHugHeartSent = false;
  ctx.clipNonce += 1;
  ctx.state = 'NECK_HUG';
  ctx.stateTimer = 0;
  ctx.moods.affection = Math.min(1, ctx.moods.affection + 0.24);
  grantBond(ctx, 14, 'groom', { milestoneTrigger: 'first_trust_touch' });
  ctx.pendingEvents.push({
    type: 'brachio_neck_hug',
    x: ctx.x,
    y: ctx.y + 0.34 * getPetScale(ctx.profile),
    z: ctx.z,
  });
  return true;
}

export function triggerStompDance(ctx: BrainContext): boolean {
  if (!ctx.isBrachiosaurus() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING') return false;
  const g = ctx.gimmick;
  ctx.core.wantNap = false;
  ctx.nav.pathQueue = [];
  g.stompBeatCount = 0;
  // Synced to the seamless 24f (1.00s) stomp_dance loop: f10 = 0.375s (Left), f22 = 0.875s (Right)!
  g.stompBeatTimer = 0.375;
  ctx.clipNonce += 1;
  ctx.state = 'STOMP_DANCE';
  ctx.stateTimer = 0;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.22);
  grantBond(ctx, 16, 'trick', { milestoneTrigger: 'first_signature_triumph' });
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.96 });
  return true;
}

function beginPlaySpar(
  ctx: BrainContext,
  x: number,
  y: number,
  z: number,
  side: HandPerchSide,
  oneShot: boolean,
): void {
  const g = ctx.gimmick;
  g.sparTarget.x = x;
  g.sparTarget.y = y;
  g.sparTarget.z = z;
  g.sparSide = side;
  g.sparOneShot = oneShot;
  g.sparPawEventSent = false;
  g.sparBoopSent = false;
  ctx.core.wantNap = false;
  ctx.nav.pathQueue = [];
  ctx.nav.pendingHopTarget = null;
  ctx.state = 'SPAR_PREP';
  ctx.stateTimer = 0;
  ctx.clipNonce += 1;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
}

export function setSparOfferStimulus(ctx: BrainContext, offer: SparOfferStimulus | null): void {
  const g = ctx.gimmick;
  const valid = Boolean(
    offer &&
    offer.offered &&
    Number.isFinite(offer.x) &&
    Number.isFinite(offer.y) &&
    Number.isFinite(offer.z),
  );
  g.sparOfferHeld = valid;
  if (!valid || !offer) {
    if (!g.sparOneShot && (ctx.state === 'SPAR_PREP' || ctx.state === 'SPAR_CHARGE')) {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }
  if (!ctx.isTriceratops() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return;

  g.sparTarget.x = offer.x;
  g.sparTarget.y = offer.y;
  g.sparTarget.z = offer.z;
  g.sparSide = offer.side ?? 'right';

  if (g.sparCooldown <= 0 && ctx.canEnterStimulus('player_direct')) {
    const dist = Math.hypot(offer.x - ctx.x, offer.z - ctx.z);
    if (dist >= 0.25 && dist <= 2.2) {
      beginPlaySpar(ctx, offer.x, offer.y, offer.z, g.sparSide, false);
    }
  }
}

export function triggerPlaySpar(
  ctx: BrainContext,
  targetX: number,
  targetY: number,
  targetZ: number,
  side: HandPerchSide = 'right',
): boolean {
  if (!ctx.isTriceratops() || !ctx.isHatchedAndReady() || ctx.isMidJump()) return false;
  if (ctx.state === 'EATING' || ctx.state === 'SNEEZING') return false;
  beginPlaySpar(ctx, targetX, targetY, targetZ, side, true);
  return true;
}

export function setMelonStimulus(ctx: BrainContext, melon: MelonStimulus | null): void {
  const g = ctx.gimmick;
  g.activeMelon = melon;
  if (!melon || !melon.active) {
    if (ctx.state === 'MELON_CHASE' || ctx.state === 'MELON_NUDGE') {
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }
  if (
    !ctx.isTriceratops() ||
    !ctx.canEnterStimulus('play_toy') ||
    melon.heldByUser ||
    g.melonNudgeCooldown > 0
  ) {
    return;
  }
  if (melon.targetBlockX === undefined || melon.targetBlockZ === undefined) {
    return;
  }
  if (!melon.moving) {
    ctx.core.wantNap = false;
    ctx.nav.pathQueue = [];
    ctx.nav.pendingHopTarget = null;
    g.melonNudgeSent = false;
    ctx.state = 'MELON_CHASE';
    ctx.stateTimer = 0;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
  }
}

export function notifyMelonStrike(
  ctx: BrainContext,
  pinsKnocked: number,
  x: number,
  y: number,
  z: number,
): void {
  if (!ctx.isHatchedAndReady() || pinsKnocked <= 0) return;
  const clamped = Math.min(3, Math.max(1, Math.round(pinsKnocked)));
  const xp = clamped >= 3 ? 28 : clamped === 2 ? 20 : 14;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.14 * clamped);
  grantBond(ctx, xp, 'bowling');
  ctx.pendingEvents.push({ type: 'melon_strike', pinsKnocked: clamped, x, y, z });
  const canReact =
    ctx.state === 'IDLE' ||
    ctx.state === 'WANDER' ||
    ctx.state === 'MELON_CHASE' ||
    (ctx.state === 'MELON_NUDGE' && ctx.gimmick.melonNudgeSent);
  if (!canReact) return;
  if (clamped >= 2) {
    const isFullStrike = clamped >= 3;
    ctx.state = 'TRICK';
    ctx.stateTimer = 0;
    ctx.core.activeTrick = isFullStrike ? 'happy_dance' : 'curious_tilt';
    ctx.core.trickClipOverride = isFullStrike ? 'trick_spin' : null;
    ctx.core.activeTrickDuration = isFullStrike ? 1.25 : 1.2;
    ctx.clipNonce += 1;
    if (isFullStrike) ctx.pendingEvents.push({ type: 'happy_hop' });
    ctx.pendingEvents.push({ type: 'chirp', energy: isFullStrike ? 1.0 : 0.72 });
  } else {
    ctx.celebrateHop();
  }
}

export function setTugRopeStimulus(ctx: BrainContext, rope: TugRopeStimulus | null): void {
  const t = ctx.tug;
  t.activeTugRope = rope;
  if (!rope || !rope.active) {
    if (ctx.state === 'TUG_APPROACH' || ctx.state === 'TUG_PULL' || ctx.state === 'TUG_RETURN') {
      t.carryingTugRope = false;
      t.isBuddyPull = false;
      ctx.state = 'IDLE';
      ctx.stateTimer = 0;
    }
    return;
  }
  if (!ctx.isRex() || t.cooldown > 0 || rope.mode !== 'held_invite') {
    return;
  }
  if (ctx.canEnterStimulus('play_toy')) {
    ctx.core.wantNap = false;
    ctx.nav.pathQueue = [];
    ctx.nav.pendingHopTarget = null;
    t.stalkPhase = false;
    t.stalkTimer = 0;
    t.isBuddyPull = false;
    ctx.state = 'TUG_APPROACH';
    ctx.stateTimer = 0;
    ctx.bond.activeThought = 'play_tug_rope';
    ctx.bond.thoughtSource = 'mood';
    ctx.bond.thoughtVisibleTimer = 2.4;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
  }
}

export function notifyTugPlayerPopWin(ctx: BrainContext): void {
  if (!ctx.isHatchedAndReady()) return;
  const t = ctx.tug;
  t.carryingTugRope = false;
  t.isBuddyPull = false;
  t.cooldown = 1.25;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.22);
  grantBond(ctx, 20, 'tug_rope', { milestoneTrigger: 'first_signature_triumph' });
  ctx.pendingEvents.push({
    type: 'tug_pop_win',
    x: ctx.x,
    y: ctx.y + 0.26 * getPetScale(ctx.profile),
    z: ctx.z,
  });
  ctx.celebrateHop();
}

export function notifyTugRexTumbleWin(ctx: BrainContext): void {
  if (!ctx.isHatchedAndReady()) return;
  const t = ctx.tug;
  t.carryingTugRope = true;
  t.isBuddyPull = false;
  t.tumblePlopSent = false;
  ctx.nav.pathQueue = [];
  ctx.nav.pendingHopTarget = null;
  ctx.clipNonce += 1;
  ctx.state = 'TUG_TUMBLE';
  ctx.stateTimer = 0;
  ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.24);
  grantBond(ctx, 22, 'tug_rope', { milestoneTrigger: 'first_signature_triumph' });
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.96 });
}

export function startBuddyTug(
  ctx: BrainContext,
  partnerX: number,
  partnerZ: number,
  durationSec = 4.2,
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.isFlyingSpecies()) return false;
  const t = ctx.tug;
  ctx.core.wantNap = false;
  ctx.nav.pathQueue = [];
  ctx.nav.pendingHopTarget = null;
  t.isBuddyPull = true;
  t.buddyTargetX = partnerX;
  t.buddyTargetZ = partnerZ;
  t.buddyDuration = Math.max(2.6, Math.min(5.6, durationSec));
  t.skidDustTimer = 0.28;
  ctx.clipNonce += 1;
  ctx.state = 'TUG_PULL';
  ctx.stateTimer = 0;
  ctx.bond.activeThought = 'play_tug_rope';
  ctx.bond.thoughtSource = 'buddy';
  ctx.bond.thoughtVisibleTimer = 2.6;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
  return true;
}

// ============================================================================
// Species Gimmick State Step Handlers (16 states)
// ============================================================================

export const stepGroomingPreen: StateStepFn = (ctx, dt, _area, playerPos, cfg) => {
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.65);
  ctx.core.petHoldTimer -= dt;
  if (ctx.bond.triggeredGroomActive && !ctx.bond.triggeredGroomAwarded) {
    ctx.bond.petBoutSec += dt;
    ctx.bond.petBoutIdleDecay = 4.5;
    if (ctx.bond.petBoutSec >= 0.75 || ctx.core.petHoldTimer <= 0) {
      ctx.bond.triggeredGroomAwarded = true;
      ctx.bond.petBoutSec = 0;
      ctx.bond.petBoutTravelM = 0;
      grantBond(ctx, 14, 'groom', { milestoneTrigger: 'first_trust_touch' });
    }
  }
  if (ctx.core.petHoldTimer <= 0) {
    ctx.gimmick.activeGroomZone = null;
    ctx.bond.triggeredGroomActive = false;
    ctx.bond.triggeredGroomAwarded = false;
    ctx.state = ctx.flight.perchedOnHand
      ? 'HAND_PERCHED'
      : ctx.flight.currentRoostId
        ? 'HIGH_ROOSTED'
        : 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 2.0 + ctx.rng() * 1.6;
  }
};

export const stepSparPrep: StateStepFn = (ctx, dt, _area, _playerPos, cfg) => {
  const g = ctx.gimmick;
  if (!g.sparOneShot && !g.sparOfferHeld) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  faceToward(ctx, g.sparTarget.x, g.sparTarget.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  if (!g.sparPawEventSent && ctx.stateTimer >= 0.28) {
    g.sparPawEventSent = true;
    ctx.pendingEvents.push({ type: 'spar_paw_scrape' });
  }
  if (ctx.stateTimer >= 0.98) {
    ctx.state = 'SPAR_CHARGE';
    ctx.stateTimer = 0;
    ctx.nav.repathTimer = 0;
  }
};

export const stepSparCharge: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const g = ctx.gimmick;
  if (!g.sparOneShot && !g.sparOfferHeld) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  const safeGoal = clampToCurrentSurface(ctx, area, g.sparTarget.x, g.sparTarget.z);
  const dist = Math.hypot(safeGoal.x - ctx.x, safeGoal.z - ctx.z);
  const stopDist = 0.28 * getPetScale(ctx.profile);
  if (dist <= stopDist + 0.08 || ctx.stateTimer >= 2.2) {
    faceToward(ctx, g.sparTarget.x, g.sparTarget.z, dt, cfg.turnSpeedRadPerSec * 2.5);
    ctx.nav.pathQueue = [];
    g.sparBoopSent = false;
    ctx.clipNonce += 1;
    ctx.state = 'SPAR_BOOP';
    ctx.stateTimer = 0;
    return;
  }
  moveToward(ctx, area, safeGoal.x, safeGoal.z, cfg.runSpeedMps * 1.18, dt, true);
};

export const stepSparBoop: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const g = ctx.gimmick;
  faceToward(ctx, g.sparTarget.x, g.sparTarget.z, dt, cfg.turnSpeedRadPerSec * 1.2);
  if (!g.sparBoopSent && ctx.stateTimer >= 0.26) {
    g.sparBoopSent = true;
    ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.22);
    ctx.moods.affection = Math.min(1, ctx.moods.affection + 0.12);
    grantBond(ctx, 18, 'spar');
    const boopX = ctx.x + Math.sin(ctx.yaw) * 0.24 * getPetScale(ctx.profile);
    const boopZ = ctx.z + Math.cos(ctx.yaw) * 0.24 * getPetScale(ctx.profile);
    ctx.pendingEvents.push({
      type: 'spar_boop_hit',
      side: g.sparSide,
      x: boopX,
      y: ctx.y + 0.22 * getPetScale(ctx.profile),
      z: boopZ,
    });
  }
  if (ctx.stateTimer >= 0.3 && ctx.stateTimer <= 0.65) {
    const backX = ctx.x - Math.sin(ctx.yaw) * 0.26 * dt;
    const backZ = ctx.z - Math.cos(ctx.yaw) * 0.26 * dt;
    const safeBack =
      ctx.nav.currentSurfaceId === null
        ? stepFloorSafe(area, ctx.x, ctx.z, backX, backZ)
        : clampToCurrentSurface(ctx, area, backX, backZ);
    ctx.x = safeBack.x;
    ctx.z = safeBack.z;
  }
  if (ctx.stateTimer >= 1.1) {
    g.sparOneShot = false;
    g.sparCooldown = 2.4;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.6 + ctx.rng() * 1.4;
  }
};

export const stepMelonChase: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const g = ctx.gimmick;
  const melon = g.activeMelon;
  if (!melon || !melon.active || melon.heldByUser) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  if (shouldHopDownForTarget(ctx, area, melon.x, melon.y, melon.z)) {
    initiateHopDown(
      ctx,
      area,
      () => {
        if (ctx.gimmick.activeMelon?.active) {
          ctx.state = 'MELON_CHASE';
          ctx.stateTimer = 0;
        }
      },
      { x: melon.x, z: melon.z },
    );
    return;
  }

  let dirX = melon.x - ctx.x;
  let dirZ = melon.z - ctx.z;
  if (melon.targetBlockX !== undefined && melon.targetBlockZ !== undefined) {
    dirX = melon.targetBlockX - melon.x;
    dirZ = melon.targetBlockZ - melon.z;
  } else {
    dirX = melon.x - playerPos.x;
    dirZ = melon.z - playerPos.z;
  }
  const dirLen = Math.hypot(dirX, dirZ);
  if (dirLen > 0.05) {
    dirX /= dirLen;
    dirZ /= dirLen;
  } else {
    dirX = Math.sin(ctx.yaw);
    dirZ = Math.cos(ctx.yaw);
  }
  g.melonPushDirX = dirX;
  g.melonPushDirZ = dirZ;

  const behind = clampToPlayArea(area, melon.x - dirX * 0.28, melon.z - dirZ * 0.28);
  const distToMelon = Math.hypot(melon.x - ctx.x, melon.z - ctx.z);
  const distToBehind = Math.hypot(behind.x - ctx.x, behind.z - ctx.z);

  if (distToBehind <= 0.18 || (distToMelon <= 0.34 && ctx.stateTimer > 1.2) || ctx.stateTimer > 5.0) {
    ctx.nav.pathQueue = [];
    g.melonNudgeSent = false;
    ctx.core.playAction.melonAimSent = false;
    ctx.clipNonce += 1;
    ctx.state = 'MELON_NUDGE';
    ctx.stateTimer = 0;
    return;
  }
  if (shouldReplanToward(ctx, behind.x, behind.z)) {
    ctx.nav.repathTimer = 0.35;
    ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, behind.x, behind.z);
  }
  const melonStatus = followPath(ctx, area, cfg.runSpeedMps * 0.96, dt, true);
  if (melonStatus === 'stuck') {
    if (distToMelon <= 0.5) {
      ctx.nav.pathQueue = [];
      g.melonNudgeSent = false;
      ctx.core.playAction.melonAimSent = false;
      ctx.clipNonce += 1;
      ctx.state = 'MELON_NUDGE';
      ctx.stateTimer = 0;
    } else {
      g.melonNudgeCooldown = 3.2;
      emitTargetUnreachable(ctx, 'melon', melon.x, melon.z);
    }
  }
};

export const stepMelonNudge: StateStepFn = (ctx, dt, _area, _playerPos, cfg) => {
  const g = ctx.gimmick;
  const pa = ctx.core.playAction;
  const melon = g.activeMelon;
  if (!melon || !melon.active) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  faceToward(ctx, melon.x, melon.z, dt, cfg.turnSpeedRadPerSec * 2.2);
  const hasPins = melon.targetBlockX !== undefined;
  if (hasPins && !pa.melonAimSent) {
    pa.melonAimSent = true;
    ctx.pendingEvents.push({ type: 'spar_paw_scrape' });
  }
  if (hasPins && ctx.stateTimer >= 0.24 && ctx.stateTimer - dt < 0.24) {
    ctx.clipNonce += 1;
  }
  const nudgeAt = hasPins ? 0.42 : 0.3;
  if (!g.melonNudgeSent && ctx.stateTimer >= nudgeAt) {
    g.melonNudgeSent = true;
    ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.18);
    if (!hasPins) {
      grantBond(ctx, 12, 'bowling');
    }
    ctx.pendingEvents.push({
      type: 'melon_nudge',
      dirX: g.melonPushDirX,
      dirZ: g.melonPushDirZ,
      x: melon.x,
      y: melon.y,
      z: melon.z,
    });
  }
  if (ctx.stateTimer >= (hasPins ? 1.15 : 1.05)) {
    g.melonNudgeCooldown = 2.6;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.6 + ctx.rng() * 1.4;
  }
};

export const stepTablePeekApproach: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const g = ctx.gimmick;
  const dist = Math.hypot(g.tablePeekStandPos.x - ctx.x, g.tablePeekStandPos.z - ctx.z);
  if (dist <= 0.24 || ctx.stateTimer > 4.8) {
    ctx.nav.pathQueue = [];
    ctx.clipNonce += 1;
    ctx.state = 'TABLE_PEEK';
    ctx.stateTimer = 0;
    ctx.moods.curiosity = Math.min(1, ctx.moods.curiosity + 0.16);
    grantBond(ctx, 18, 'hide_seek', { milestoneTrigger: 'first_signature_triumph' });
    ctx.pendingEvents.push({
      type: 'brachio_table_peek',
      label: g.tablePeekLabel,
      x: ctx.x,
      y: ctx.y + 0.44 * getPetScale(ctx.profile),
      z: ctx.z,
    });
    return;
  }
  const status = followPath(ctx, area, cfg.walkSpeedMps * 1.35, dt, ctx.nav.isRunning);
  if (status === 'stuck') {
    ctx.nav.pathQueue = [];
    ctx.clipNonce += 1;
    ctx.state = 'TABLE_PEEK';
    ctx.stateTimer = 0;
    grantBond(ctx, 18, 'hide_seek', { milestoneTrigger: 'first_signature_triumph' });
    ctx.pendingEvents.push({
      type: 'brachio_table_peek',
      label: g.tablePeekLabel,
      x: ctx.x,
      y: ctx.y + 0.44 * getPetScale(ctx.profile),
      z: ctx.z,
    });
  }
};

export const stepTablePeek: StateStepFn = (ctx, dt, _area, _playerPos, cfg) => {
  const g = ctx.gimmick;
  faceToward(ctx, g.tablePeekLookTarget.x, g.tablePeekLookTarget.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  if (ctx.stateTimer >= 4.2) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.4 + ctx.rng() * 1.2;
  }
};

export const stepRingTossChase: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const g = ctx.gimmick;
  if (!g.activeFlowerRing || !g.activeFlowerRing.active || g.activeFlowerRing.heldByUser) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  const ring = g.activeFlowerRing;
  const safeGoal = clampToPlayArea(area, ring.x, ring.z);
  const dist = Math.hypot(safeGoal.x - ctx.x, safeGoal.z - ctx.z);
  if (dist <= 0.42 || ctx.stateTimer > 4.2) {
    ctx.nav.pathQueue = [];
    g.ringCatchId = ring.id;
    g.ringCatchSent = false;
    g.ringShakeSent = false;
    ctx.clipNonce += 1;
    ctx.state = 'RING_TOSS_CATCH';
    ctx.stateTimer = 0;
    faceToward(ctx, ring.x, ring.z, dt, cfg.turnSpeedRadPerSec * 2.2);
    return;
  }
  if (shouldReplanToward(ctx, safeGoal.x, safeGoal.z)) {
    ctx.nav.repathTimer = 0.28;
    ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safeGoal.x, safeGoal.z);
  }
  const status = followPath(ctx, area, cfg.runSpeedMps * 1.05, dt, true);
  if (status === 'stuck') {
    g.ringCatchCooldown = 3.2;
    emitTargetUnreachable(ctx, 'ring', ring.x, ring.z);
  }
};

export const stepRingTossCatch: StateStepFn = (ctx, dt, _area, playerPos, cfg) => {
  const g = ctx.gimmick;
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.3);
  if (!g.ringCatchSent && ctx.stateTimer >= 0.48) {
    g.ringCatchSent = true;
    g.stackedRingsCount = Math.min(3, g.stackedRingsCount + 1);
    ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.18);
    grantBond(ctx, 18, 'bowling', {
      milestoneTrigger: g.stackedRingsCount >= 2 ? 'first_signature_triumph' : 'first_play_or_feed',
    });
    ctx.pendingEvents.push({
      type: 'brachio_ring_catch',
      ringId: g.ringCatchId,
      stackCount: g.stackedRingsCount,
      x: ctx.x,
      y: ctx.y + 0.3 * getPetScale(ctx.profile),
      z: ctx.z,
    });
  }
  if (g.stackedRingsCount >= 3 && !g.ringShakeSent && ctx.stateTimer >= 1.15) {
    g.ringShakeSent = true;
    ctx.clipNonce += 1;
    const popped = g.stackedRingsCount;
    g.stackedRingsCount = 0;
    ctx.pendingEvents.push({
      type: 'brachio_ring_shake',
      count: popped,
      x: ctx.x,
      y: ctx.y + 0.34 * getPetScale(ctx.profile),
      z: ctx.z,
    });
  }
  if (ctx.stateTimer >= (g.ringShakeSent ? 2.1 : 1.35)) {
    g.ringCatchCooldown = 1.1;
    ctx.celebrateHop();
  }
};

export const stepNeckHug: StateStepFn = (ctx, dt, _area, playerPos, cfg) => {
  const g = ctx.gimmick;
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.4);
  if (!g.neckHugHeartSent && ctx.stateTimer >= 0.9) {
    g.neckHugHeartSent = true;
    ctx.pendingEvents.push({ type: 'pet_purr', zone: 'long_neck' });
  }
  if (ctx.stateTimer >= g.neckHugDuration) {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.2;
  }
};

export const stepStompDance: StateStepFn = (ctx, dt, _area, playerPos, cfg) => {
  const g = ctx.gimmick;
  faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.3);
  g.stompBeatTimer -= dt;
  if (g.stompBeatTimer <= 0 && g.stompBeatCount < 4) {
    g.stompBeatCount += 1;
    g.stompBeatTimer = 0.5;
    ctx.pendingEvents.push({
      type: 'brachio_stomp_beat',
      beat: g.stompBeatCount,
      x: ctx.x,
      y: ctx.y,
      z: ctx.z,
    });
  }
  if (ctx.stateTimer >= 2.05) {
    ctx.celebrateHop();
  }
};

export const stepTugApproach: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const t = ctx.tug;
  const rope = t.activeTugRope;
  if (!rope || !rope.active || rope.mode !== 'held_invite') {
    t.stalkPhase = false;
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  if (shouldHopDownForTarget(ctx, area, rope.x, rope.y, rope.z)) {
    initiateHopDown(
      ctx,
      area,
      () => {
        if (ctx.tug.activeTugRope?.active && ctx.tug.activeTugRope.mode === 'held_invite') {
          ctx.state = 'TUG_APPROACH';
          ctx.stateTimer = 0;
        }
      },
      { x: rope.x, z: rope.z },
    );
    return;
  }
  const safeGoal = clampToPlayArea(area, rope.x, rope.z);
  const dist = Math.hypot(safeGoal.x - ctx.x, safeGoal.z - ctx.z);
  const biteRange = 0.44;
  if (dist <= biteRange) {
    ctx.nav.pathQueue = [];
    faceToward(ctx, rope.x, rope.z, dt, cfg.turnSpeedRadPerSec * 2.4);
    if (!t.stalkPhase) {
      t.stalkPhase = true;
      t.stalkTimer = 0;
      ctx.clipNonce += 1;
    }
    t.stalkTimer += dt;
    if (t.stalkTimer >= 0.34) {
      t.stalkPhase = false;
      t.skidDustTimer = 0.22;
      ctx.clipNonce += 1;
      ctx.state = 'TUG_PULL';
      ctx.stateTimer = 0;
      ctx.pendingEvents.push({
        type: 'tug_bite',
        isBuddyTug: false,
        x: rope.x,
        y: rope.y,
        z: rope.z,
      });
    }
    return;
  }
  t.stalkPhase = false;
  if (shouldReplanToward(ctx, safeGoal.x, safeGoal.z)) {
    ctx.nav.repathTimer = 0.24;
    ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, safeGoal.x, safeGoal.z);
  }
  const status = followPath(ctx, area, cfg.runSpeedMps * 1.05, dt, true);
  if (status === 'stuck') {
    t.cooldown = 2.6;
    emitTargetUnreachable(ctx, 'tug_rope', rope.x, rope.z);
  }
};

export const stepTugPull: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const t = ctx.tug;
  if (t.isBuddyPull) {
    faceToward(ctx, t.buddyTargetX, t.buddyTargetZ, dt, cfg.turnSpeedRadPerSec * 2.2);
    t.skidDustTimer -= dt;
    if (t.skidDustTimer <= 0) {
      t.skidDustTimer = 0.52;
      ctx.pendingEvents.push({ type: 'tug_skid_dust', x: ctx.x, y: area.floorY, z: ctx.z });
    }
    if (ctx.stateTimer >= t.buddyDuration) {
      t.isBuddyPull = false;
      t.cooldown = 1.6;
      if (ctx.isRex()) {
        ctx.notifyTugRexTumbleWin();
      } else {
        ctx.celebrateHop();
      }
    }
    return;
  }

  const rope = t.activeTugRope;
  if (!rope || !rope.active || rope.mode !== 'tug_player') {
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    return;
  }
  faceToward(ctx, rope.playerEndX, rope.playerEndZ, dt, cfg.turnSpeedRadPerSec * 2.6);

  const dx = rope.playerEndX - ctx.x;
  const dz = rope.playerEndZ - ctx.z;
  const horizDist = Math.hypot(dx, dz);
  if (rope.tension01 > 0.42 && horizDist > 0.36) {
    const skidSpeed = (0.16 + (rope.tension01 - 0.42) * 0.46) * dt;
    const step = stepFloorSafe(
      area,
      ctx.x,
      ctx.z,
      ctx.x + (dx / horizDist) * skidSpeed,
      ctx.z + (dz / horizDist) * skidSpeed,
    );
    ctx.x = step.x;
    ctx.z = step.z;
    t.skidDustTimer -= dt;
    if (t.skidDustTimer <= 0) {
      t.skidDustTimer = 0.36;
      ctx.pendingEvents.push({ type: 'tug_skid_dust', x: ctx.x, y: area.floorY, z: ctx.z });
    }
  }
};

export const stepTugTumble: StateStepFn = (ctx, dt, area) => {
  const t = ctx.tug;
  if (ctx.stateTimer >= 0.18 && ctx.stateTimer <= 0.54) {
    const backSpeed = 0.46 * dt;
    const step = stepFloorSafe(
      area,
      ctx.x,
      ctx.z,
      ctx.x - Math.sin(ctx.yaw) * backSpeed,
      ctx.z - Math.cos(ctx.yaw) * backSpeed,
    );
    ctx.x = step.x;
    ctx.z = step.z;
  }
  if (!t.tumblePlopSent && ctx.stateTimer >= 0.5) {
    t.tumblePlopSent = true;
    ctx.pendingEvents.push({ type: 'tug_tumble_plop', x: ctx.x, y: area.floorY, z: ctx.z });
  }
  if (ctx.stateTimer >= ONE_SHOT_STATE_DURATIONS.TUG_TUMBLE) {
    ctx.nav.pathQueue = [];
    ctx.state = 'TUG_RETURN';
    ctx.stateTimer = 0;
  }
};

export const stepTugReturn: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const t = ctx.tug;
  const toDinoX = ctx.x - playerPos.x;
  const toDinoZ = ctx.z - playerPos.z;
  const len = Math.max(0.01, Math.hypot(toDinoX, toDinoZ));
  const dropTarget = clampToPlayArea(
    area,
    playerPos.x + (toDinoX / len) * 0.58,
    playerPos.z + (toDinoZ / len) * 0.58,
  );
  const dist = Math.hypot(dropTarget.x - ctx.x, dropTarget.z - ctx.z);
  if (dist <= 0.24 || ctx.stateTimer >= 3.6) {
    ctx.nav.pathQueue = [];
    t.carryingTugRope = false;
    t.cooldown = 1.4;
    const dropX = ctx.x + Math.sin(ctx.yaw) * 0.16;
    const dropZ = ctx.z + Math.cos(ctx.yaw) * 0.16;
    ctx.pendingEvents.push({ type: 'tug_drop', x: dropX, y: area.floorY, z: dropZ });
    ctx.celebrateHop();
    return;
  }
  if (shouldReplanToward(ctx, dropTarget.x, dropTarget.z)) {
    ctx.nav.repathTimer = 0.3;
    ctx.nav.pathQueue = findFloorPath(area, ctx.x, ctx.z, dropTarget.x, dropTarget.z);
  }
  const status = followPath(ctx, area, cfg.walkSpeedMps * 1.15, dt, false);
  if (status === 'stuck') {
    t.carryingTugRope = false;
    t.cooldown = 1.8;
    ctx.pendingEvents.push({ type: 'tug_drop', x: ctx.x, y: area.floorY, z: ctx.z });
    ctx.celebrateHop();
  }
};
