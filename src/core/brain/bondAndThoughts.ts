import {
  BOND_MILESTONES,
  BOND_V3_CONSTANTS,
  evaluateBondBout,
  getPersonalityQuirk,
  mapLegacyBondCategory,
  pickDesireCategory,
  pickSuggestedVarietyCategory,
  type BondMilestoneId,
  type BondPillar,
  type BondV3Category,
} from '../domain/bondingV3.ts';
import { copyContactSignal, type BodyContactSignal, type BodyZoneId } from '../domain/dinoBody.ts';
import {
  clampToHopSurface,
  clampToPlayArea,
  getHopSurfaceById,
  stepFloorSafe,
  type RoomPlayArea,
} from '../navigation/roomGraph.ts';
import { clampToCurrentSurface, isInsideNestBed } from './locomotion.ts';
import {
  addBondXp,
  completeBondMilestone,
  getLevelUnlockDetails,
  getPendingMilestone,
  inferMilestoneForCategory,
} from '../domain/bondProgression.ts';
import {
  getMoodScore,
  getThoughtBubbleForDesire,
  getThoughtBubbleForMilestone,
  getThoughtBubbleForMood,
  getThoughtBubbleForStampPillar,
  isThoughtFulfilledByCategory,
  MOOD_PRIORITY_ORDER,
  scoreMoodWithUrgency,
  type PetMood,
  type ThoughtBubbleKind,
} from '../domain/petState.ts';
import type { BondActivityCategory, BrainContext, PetZone, TreatType, WorldPoint3 } from './types.ts';

function isCalmForThoughtBubble(ctx: BrainContext): boolean {
  return (
    ctx.isHatchedAndReady() &&
    (ctx.state === 'IDLE' ||
      ctx.state === 'WANDER' ||
      ctx.state === 'APPROACH_PLAYER' ||
      ctx.state === 'AUTONOMOUS_BEAT' ||
      ctx.state === 'HIGH_ROOSTED' ||
      ctx.state === 'WALL_CLINGING' ||
      ctx.state === 'HAND_PERCHED')
  );
}

function isPlaydateBubbleState(ctx: BrainContext): boolean {
  return (
    ctx.state === 'BUDDY_GREET' ||
    ctx.state === 'BUDDY_SPAR' ||
    ctx.state === 'BUDDY_FLYBY' ||
    ctx.state === 'BUDDY_PLAY' ||
    ctx.state === 'BUDDY_GATHER_POSE' ||
    ctx.state === 'BUDDY_PASS' ||
    ctx.state === 'BUDDY_CUDDLE_JOIN' ||
    ctx.state === 'BUDDY_BAND_JAM' ||
    ctx.state === 'BUDDY_SKY_BOOP' ||
    ctx.state === 'BUDDY_FAREWELL'
  );
}

function clearFulfilledThought(ctx: BrainContext, kind: ThoughtBubbleKind): void {
  const b = ctx.bond;
  b.activeThought = null;
  b.thoughtSource = null;
  b.thoughtVisibleTimer = 0;
  b.recentThoughtKind = null;
  b.recentThoughtSource = null;
  b.recentThoughtGraceTimer = 0;
  b.thoughtCooldownTimer = 14 + ctx.rng() * 5;
  ctx.pendingEvents.push({ type: 'thought_fulfilled', kind });
}

/**
 * Diegetic Stamp Medallion Hint: tapping an unlit Daily Stamp on the 3D Cozy Floor Nest
 * makes the dino pop up the matching species-aware pictorial Thought Bubble!
 */
export function showStampHintBubble(ctx: BrainContext, pillar: BondPillar): ThoughtBubbleKind | null {
  if (!ctx.isHatchedAndReady()) return null;
  const kind = getThoughtBubbleForStampPillar(pillar, ctx.profile.speciesId);
  ctx.bond.activeThought = kind;
  ctx.bond.thoughtSource = 'stamp_hint';
  ctx.bond.thoughtVisibleTimer = 5.5;
  ctx.pendingEvents.push({ type: 'chirp', energy: 0.72 });
  return kind;
}

function pickUnsatisfiedAmbientMood(ctx: BrainContext): PetMood | null {
  let bestMood: PetMood | null = null;
  let bestWeight = -1;
  const cd = ctx.bond.moodThoughtCooldowns;

  for (let i = 0; i < MOOD_PRIORITY_ORDER.length; i++) {
    const mood = MOOD_PRIORITY_ORDER[i];
    if (cd[mood] > 0) continue;
    if (getMoodScore(ctx.moods, mood) < 0.56) continue;
    const weight = scoreMoodWithUrgency(ctx.moods, mood);
    if (weight > bestWeight) {
      bestWeight = weight;
      bestMood = mood;
    }
  }
  return bestMood;
}

function recordMoodSatisfaction(ctx: BrainContext, v3Category: BondV3Category): void {
  const cd = ctx.bond.moodThoughtCooldowns;
  switch (v3Category) {
    case 'pet':
    case 'groom':
      cd.affectionate = Math.max(cd.affectionate, 90);
      break;
    case 'fetch':
    case 'bubbles':
    case 'fireflies':
    case 'aerial_melon':
    case 'hide_seek':
      cd.playful = Math.max(cd.playful, 45);
      break;
    case 'trick':
    case 'wearable':
      cd.curious = Math.max(cd.curious, 40);
      break;
    case 'rest':
      cd.sleepy = Math.max(cd.sleepy, 60);
      break;
    case 'feed':
      cd.hungry = Math.max(cd.hungry, 45);
      break;
    case 'playdate':
      cd.affectionate = Math.max(cd.affectionate, 45);
      cd.playful = Math.max(cd.playful, 35);
      break;
  }
}

function tryFulfillNonDesireThoughtBubble(ctx: BrainContext, v3Category: BondV3Category): boolean {
  const b = ctx.bond;
  const currentThought = b.activeThought ?? (b.recentThoughtGraceTimer > 0 ? b.recentThoughtKind : null);
  const currentSource =
    b.activeThought !== null ? b.thoughtSource : b.recentThoughtGraceTimer > 0 ? b.recentThoughtSource : null;
  if (
    currentThought !== null &&
    currentSource !== 'desire' &&
    currentSource !== 'milestone' &&
    isThoughtFulfilledByCategory(currentThought, v3Category)
  ) {
    clearFulfilledThought(ctx, currentThought);
    return true;
  }
  return false;
}

export function updateThoughtBubble(ctx: BrainContext, dt: number, hasHideout: boolean): void {
  const b = ctx.bond;
  const cd = b.moodThoughtCooldowns;
  if (cd.curious > 0) cd.curious = Math.max(0, cd.curious - dt);
  if (cd.playful > 0) cd.playful = Math.max(0, cd.playful - dt);
  if (cd.hungry > 0) cd.hungry = Math.max(0, cd.hungry - dt);
  if (cd.sleepy > 0) cd.sleepy = Math.max(0, cd.sleepy - dt);
  if (cd.affectionate > 0) cd.affectionate = Math.max(0, cd.affectionate - dt);

  if (b.recentThoughtGraceTimer > 0) {
    b.recentThoughtGraceTimer = Math.max(0, b.recentThoughtGraceTimer - dt);
    if (b.recentThoughtGraceTimer === 0) {
      b.recentThoughtKind = null;
      b.recentThoughtSource = null;
    }
  }

  // Advance Expressive Desire cooldown timer monotonically (180..240s between Desires, max 4/day)
  if (b.activeDesireCategory === null && b.desireCooldownTimer > 0) {
    b.desireCooldownTimer = Math.max(0, b.desireCooldownTimer - dt);
  }

  // Rotate stale unfulfilled Desires after 105s so they never starve other moods/desires
  if (b.activeDesireCategory !== null) {
    b.desireElapsedSec += dt;
    if (b.desireElapsedSec >= 105) {
      b.activeDesireCategory = null;
      b.desireElapsedSec = 0;
      b.desireCooldownTimer = 45 + ctx.rng() * 30;
    }
  }

  // Preserve Playdate social bubbles AND transient full_tummy / confused tells across action states!
  if (isPlaydateBubbleState(ctx) || b.thoughtSource === 'full_tummy' || b.thoughtSource === 'confused') {
    if (b.thoughtVisibleTimer > 0) {
      b.thoughtVisibleTimer = Math.max(0, b.thoughtVisibleTimer - dt);
      if (b.thoughtVisibleTimer === 0) {
        b.activeThought = null;
        b.thoughtSource = null;
      }
    }
    return;
  }

  if (!isCalmForThoughtBubble(ctx)) {
    if (b.activeThought) {
      b.recentThoughtKind = b.activeThought;
      b.recentThoughtSource = b.thoughtSource;
      b.recentThoughtGraceTimer = 4.0;
      if (b.thoughtSource !== 'desire' && b.thoughtSource !== 'milestone') {
        b.thoughtCooldownTimer = Math.max(b.thoughtCooldownTimer, 5.0);
      }
      b.activeThought = null;
      b.thoughtSource = null;
      b.thoughtVisibleTimer = 0;
    }
    return;
  }

  if (b.activeThought) {
    b.thoughtVisibleTimer -= dt;
    if (b.thoughtVisibleTimer <= 0) {
      b.recentThoughtKind = b.activeThought;
      b.recentThoughtSource = b.thoughtSource;
      b.recentThoughtGraceTimer = 4.0;
      b.activeThought = null;
      b.thoughtSource = null;
      b.thoughtCooldownTimer = 10.0 + ctx.rng() * 5.0;
    }
    return;
  }

  b.thoughtCooldownTimer -= dt;
  const freshDesireReady =
    b.activeDesireCategory === null &&
    b.desireCooldownTimer <= 0 &&
    ctx.profile.bondV3.desiresRewardedToday < BOND_V3_CONSTANTS.desireMaxPerDay;
  if (b.thoughtCooldownTimer <= 0 || (freshDesireReady && b.thoughtCooldownTimer <= 6.0)) {
    // Priority 1: Guided Milestone Invitation when BP is ready for the next Heart Stage!
    const pending = getPendingMilestone(ctx.profile);
    if (pending) {
      b.activeThought = getThoughtBubbleForMilestone(pending.id, ctx.profile.speciesId);
      b.thoughtSource = 'milestone';
      b.thoughtVisibleTimer = 5.8;
      if (b.lastMilestonePrompted !== pending.id) {
        b.lastMilestonePrompted = pending.id;
        ctx.pendingEvents.push({ type: 'milestone_invitation', milestone: pending });
      }
      return;
    }

    // Priority 2: Expressive Desire Bubble (+15 BP flat, max 4/day, min 180s interval)
    if (freshDesireReady) {
      b.activeDesireCategory = pickDesireCategory(
        ctx.profile.bondV3,
        ctx.profile.speciesId,
        ctx.rng,
        b.playdateActiveHint,
        { hasHideout },
      );
      b.desireElapsedSec = 0;
      const desireKind = getThoughtBubbleForDesire(b.activeDesireCategory, ctx.profile.speciesId);
      ctx.pendingEvents.push({
        type: 'desire_started',
        category: b.activeDesireCategory,
        kind: desireKind,
      });
    }

    if (b.activeDesireCategory !== null) {
      b.activeThought = getThoughtBubbleForDesire(b.activeDesireCategory, ctx.profile.speciesId);
      b.thoughtSource = 'desire';
      b.thoughtVisibleTimer = 5.4;
      return;
    }

    if (b.thoughtCooldownTimer > 0) return;

    // Priority 3: Cozy mood ambient thought bubble (skip moods recently satisfied by the player!)
    const pickedMood = pickUnsatisfiedAmbientMood(ctx);
    if (pickedMood !== null) {
      b.playThoughtToggle = !b.playThoughtToggle;
      b.activeThought = getThoughtBubbleForMood(pickedMood, ctx.profile.speciesId, b.playThoughtToggle);
      b.thoughtSource = 'mood';
      b.thoughtVisibleTimer = 4.2;
    } else {
      b.thoughtCooldownTimer = 4.0;
    }
  }
}

function emitMilestoneAndLevelEvents(
  ctx: BrainContext,
  milestoneId: BondMilestoneId | null | undefined,
  xpRes: ReturnType<typeof addBondXp>,
): void {
  const b = ctx.bond;
  let leveledUp = xpRes.leveledUp;
  let newLevel = xpRes.newLevel;
  let keepsakeTierUp = xpRes.keepsakeTierUp;
  let newestKeepsake = xpRes.newestKeepsake;

  if (milestoneId) {
    const mRes = completeBondMilestone(ctx.profile, milestoneId);
    if (mRes.completedNew) {
      const foundMeta = BOND_MILESTONES.find((m) => m.id === milestoneId) ?? BOND_MILESTONES[0];
      ctx.pendingEvents.push({ type: 'milestone_unlocked', milestone: foundMeta });
      if (b.thoughtSource === 'milestone' || b.recentThoughtSource === 'milestone') {
        const fulfilledKind =
          b.activeThought ??
          b.recentThoughtKind ??
          getThoughtBubbleForMilestone(milestoneId, ctx.profile.speciesId);
        clearFulfilledThought(ctx, fulfilledKind);
      }
    }
    if (mRes.leveledUp) {
      leveledUp = true;
      newLevel = mRes.newLevel;
    }
    if (mRes.keepsakeTierUp !== null) {
      keepsakeTierUp = mRes.keepsakeTierUp;
      newestKeepsake = mRes.newestKeepsake;
    }
  }

  if (leveledUp) {
    b.lastMilestonePrompted = null;
    const details = getLevelUnlockDetails(newLevel);
    ctx.pendingEvents.push({
      type: 'bond_level_up',
      level: newLevel,
      title: details.title,
      unlockedTricks: details.tricks.map((t) => t.id),
      unlockedWearables: details.wearables.map((w) => w.id),
      unlockedFeatures: details.features.length > 0 ? [...details.features] : undefined,
    });
  } else if (xpRes.pendingMilestone && b.lastMilestonePrompted !== xpRes.pendingMilestone.id) {
    b.lastMilestonePrompted = xpRes.pendingMilestone.id;
    ctx.pendingEvents.push({
      type: 'milestone_invitation',
      milestone: xpRes.pendingMilestone,
    });
  }

  if (keepsakeTierUp !== null) {
    ctx.pendingEvents.push({
      type: 'keepsake_tier_up',
      tier: keepsakeTierUp,
      keepsake: newestKeepsake,
    });
  }
}

export function grantBond(
  ctx: BrainContext,
  baseXp: number,
  category: BondActivityCategory,
  opts?: { bypassModifiers?: boolean; milestoneTrigger?: BondMilestoneId },
): void {
  const b = ctx.bond;
  const v3Category = mapLegacyBondCategory(category);
  const inferredMilestone =
    opts?.milestoneTrigger ?? inferMilestoneForCategory(ctx.profile, category, v3Category);

  if (opts?.bypassModifiers) {
    const res = addBondXp(ctx.profile, baseXp, { requireMilestones: true });
    ctx.pendingEvents.push({
      type: 'bond_xp_gained',
      amount: Math.round(baseXp),
      category,
      moodMatch: false,
      varietyBonus: false,
      v3Category,
    });
    emitMilestoneAndLevelEvents(ctx, inferredMilestone, res);
    return;
  }

  // Both 'pet' and 'groom' belong to Care & Cuddle and share the exact same tactile petting gesture
  const matchesDesire =
    b.activeDesireCategory !== null &&
    (b.activeDesireCategory === v3Category ||
      ((b.activeDesireCategory === 'pet' || b.activeDesireCategory === 'groom') &&
        (v3Category === 'pet' || v3Category === 'groom')));

  const bout = evaluateBondBout(ctx.profile.bondV3, v3Category, {
    monotonicNowSec: b.bondClockSec,
    lastCategoryBoutSec: b.lastCategoryBoutSec,
    matchesActiveDesire: matchesDesire,
    now: new Date(),
  });

  // Record ambient mood satisfaction for every completed bout (even when satiated or on cooldown)
  recordMoodSatisfaction(ctx, v3Category);

  if (bout.slowChewCue) {
    ctx.core.slowChewActive = true;
    ctx.pendingEvents.push({ type: 'slow_chew_enjoy', treat: ctx.core.eatingTreatType });
  }

  if (bout.onCooldown) {
    tryFulfillNonDesireThoughtBubble(ctx, v3Category);
    if (inferredMilestone && !ctx.profile.bondV3.completedMilestones.includes(inferredMilestone)) {
      const res = addBondXp(ctx.profile, 0, { requireMilestones: true });
      emitMilestoneAndLevelEvents(ctx, inferredMilestone, res);
    }
    return;
  }

  if (bout.satiated || bout.totalBp <= 0) {
    const fulfilledThought = tryFulfillNonDesireThoughtBubble(ctx, v3Category);
    let suggestedCategory: BondV3Category | undefined;
    if (bout.satiationReason === 'variety_repeat') {
      suggestedCategory = pickSuggestedVarietyCategory(ctx.profile.bondV3, ctx.profile.speciesId, v3Category);
      if (!fulfilledThought) {
        b.activeThought = getThoughtBubbleForDesire(suggestedCategory, ctx.profile.speciesId);
        b.thoughtSource = 'stamp_hint';
        b.thoughtVisibleTimer = 4.6;
      }
    }
    ctx.pendingEvents.push({
      type: 'happy_satiated',
      category: v3Category,
      tummyFull: bout.tummyFullCue,
      reason: bout.satiationReason,
      suggestedCategory,
    });
    if (inferredMilestone && !ctx.profile.bondV3.completedMilestones.includes(inferredMilestone)) {
      const res = addBondXp(ctx.profile, 0, { requireMilestones: true });
      emitMilestoneAndLevelEvents(ctx, inferredMilestone, res);
    }
    return;
  }

  if (bout.fulfilledDesire) {
    b.activeDesireCategory = null;
    b.desireElapsedSec = 0;
    b.desireCooldownTimer =
      BOND_V3_CONSTANTS.desireMinIntervalSec +
      ctx.rng() * (BOND_V3_CONSTANTS.desireMaxIntervalSec - BOND_V3_CONSTANTS.desireMinIntervalSec);
  }

  const res = addBondXp(ctx.profile, bout.totalBp, { requireMilestones: true });

  // Surface emergent personality quirk once it crystallizes!
  const nextQuirk = getPersonalityQuirk(ctx.profile.bondV3);
  if (nextQuirk && nextQuirk !== b.lastKnownQuirk) {
    const hadQuirk = b.lastKnownQuirk !== null;
    b.lastKnownQuirk = nextQuirk;
    if (!hadQuirk) {
      ctx.pendingEvents.push({ type: 'quirk_emerged', quirk: nextQuirk });
    }
  }

  if (bout.fulfilledDesire) {
    const currentThought = b.activeThought ?? (b.recentThoughtGraceTimer > 0 ? b.recentThoughtKind : null);
    const fulfilledKind = currentThought ?? getThoughtBubbleForDesire(v3Category, ctx.profile.speciesId);
    clearFulfilledThought(ctx, fulfilledKind);
  } else {
    tryFulfillNonDesireThoughtBubble(ctx, v3Category);
  }

  ctx.pendingEvents.push({
    type: 'bond_xp_gained',
    amount: bout.totalBp,
    category,
    moodMatch: bout.fulfilledDesire || bout.earnedStamp,
    varietyBonus: bout.actionBp > 0 && !bout.earnedStamp,
    earnedStamp: bout.earnedStamp,
    pillar: bout.pillar,
    usedReunionSpark: bout.usedReunionSpark,
    reunionBp: bout.reunionBp,
    fulfilledDesire: bout.fulfilledDesire,
    v3Category,
  });

  emitMilestoneAndLevelEvents(ctx, inferredMilestone, res);
}

/**
 * Shared cozy full-tummy decline cue emitted when a dino has exhausted its 3-treat feed bucket.
 */
export function emitFullTummyDecline(
  ctx: BrainContext,
  treatType: TreatType,
  treatId: number | undefined,
): void {
  ctx.core.fullTummyDeclineTimer = 1.65;
  ctx.bond.activeThought = 'full_tummy';
  ctx.bond.thoughtSource = 'full_tummy';
  ctx.bond.thoughtVisibleTimer = 3.6;
  ctx.pendingEvents.push({
    type: 'tummy_full_decline',
    treat: treatType,
    treatId,
  });
  ctx.pendingEvents.push({
    type: 'happy_satiated',
    category: 'feed',
    tummyFull: true,
    reason: 'bucket_empty',
  });
}

// ============================================================================
// Peer Displacement & Unified Body Contact Signal Intake
// ============================================================================

const CONTACT_HOLD_SEC = 0.52;
const CONTACT_EVENT_COOLDOWN_SEC = 0.65;

export function mapPetZoneToBodyZone(zone: PetZone, localDirX = 1): BodyZoneId {
  switch (zone) {
    case 'head':
    case 'chin':
    case 'crest':
    case 'frill':
    case 'horns':
    case 'dome':
      return 'head';
    case 'long_neck':
      return 'neck';
    case 'wing':
      return localDirX >= 0 ? 'wing_left' : 'wing_right';
    case 'belly':
      return 'torso';
  }
}

export function applyPeerDisplacement(
  ctx: BrainContext,
  dx: number,
  dz: number,
  dy: number,
  area: RoomPlayArea,
  allowAnchoredEscape = false,
): void {
  // Roost Containment Invariant (LEARNINGS.md §1.2): NEVER displace a roosted, wall-clinging, or hand-perched dino!
  if (
    !ctx.isHatchedAndReady() ||
    ctx.flight.perchedOnHand ||
    ctx.flight.currentRoostId !== null ||
    ctx.state === 'HIGH_ROOSTED' ||
    ctx.state === 'WALL_CLINGING'
  ) {
    return;
  }
  if (!allowAnchoredEscape && (ctx.state === 'SLEEPING' || (area.nestZone && isInsideNestBed(ctx, area)))) {
    return;
  }

  if (ctx.isFlyingState()) {
    const f = ctx.flight;
    if (ctx.state === 'LANDING' && f.landToHand) return;
    const pad = Math.max(area.margin, 0.24);
    const spanX = Math.max(0.25, area.halfWidth - pad);
    const spanZ = Math.max(0.25, area.halfDepth - pad);
    const nextX = Math.max(area.centerX - spanX, Math.min(area.centerX + spanX, ctx.x + dx));
    const nextZ = Math.max(area.centerZ - spanZ, Math.min(area.centerZ + spanZ, ctx.z + dz));
    const nextY = Math.max(area.floorY + 0.14, Math.min(area.floorY + 2.35, ctx.y + dy));
    const movedX = nextX - ctx.x;
    const movedZ = nextZ - ctx.z;
    const movedY = nextY - ctx.y;
    ctx.x = nextX;
    ctx.z = nextZ;
    ctx.y = nextY;
    if (ctx.state === 'LANDING') {
      f.landStart.x += movedX;
      f.landStart.z += movedZ;
      const safeEnd = clampToPlayArea(area, f.landEnd.x + movedX, f.landEnd.z + movedZ);
      f.landEnd.x = safeEnd.x;
      f.landEnd.z = safeEnd.z;
    } else if (ctx.state === 'TAKEOFF' && movedY > 0) {
      f.takeoffStartY += movedY;
    }
    return;
  }

  if (ctx.isMidJump()) {
    const n = ctx.nav;
    const destSurf = getHopSurfaceById(area, n.hopDestinationSurfaceId);
    // Use `clampToHopSurface(destSurf, ...)` directly (during HOP_UP `currentSurfaceId` is still null until landing!)
    const nextEnd = destSurf
      ? clampToHopSurface(destSurf, n.hopEnd.x + dx, n.hopEnd.z + dz)
      : stepFloorSafe(area, n.hopEnd.x, n.hopEnd.z, n.hopEnd.x + dx, n.hopEnd.z + dz);
    const shiftX = nextEnd.x - n.hopEnd.x;
    const shiftZ = nextEnd.z - n.hopEnd.z;
    n.hopStart.x += shiftX;
    n.hopStart.z += shiftZ;
    n.hopEnd.x = nextEnd.x;
    n.hopEnd.z = nextEnd.z;
    ctx.x += shiftX;
    ctx.z += shiftZ;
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

export function receiveBodyContact(ctx: BrainContext, signal: Readonly<BodyContactSignal>): void {
  const c = ctx.playdate.contact;
  if (signal.phase === 'exit') {
    if (c.signal.otherSpeciesId === signal.otherSpeciesId) c.signal.phase = 'exit';
    return;
  }

  const incomingPriority = (signal.phase === 'enter' ? 2 : 1) + signal.intensity;
  const shouldAdopt = incomingPriority >= c.framePriority;

  if (shouldAdopt) {
    const prevNonce = c.signal.nonce;
    copyContactSignal(c.signal, signal);
    c.signal.nonce = signal.phase === 'enter' ? prevNonce + 1 : prevNonce;
    c.timer = CONTACT_HOLD_SEC;
    c.framePriority = incomingPriority;
  }

  if (signal.phase === 'enter' && c.cooldown <= 0) {
    c.cooldown = CONTACT_EVENT_COOLDOWN_SEC;
    ctx.pendingEvents.push({
      type: 'dino_contact',
      source: signal.source,
      kind: signal.kind,
      myZone: signal.myZone,
      otherZone: signal.otherZone,
      otherSpeciesId: signal.otherSpeciesId,
      intensity: signal.intensity,
      x: signal.worldX,
      y: signal.worldY,
      z: signal.worldZ,
    });
  }
}

export function recordPlayerTouchContact(
  ctx: BrainContext,
  zone: PetZone,
  intensity = 0.65,
  touchWorldPos?: Readonly<WorldPoint3>,
): void {
  const c = ctx.playdate.contact;
  const sig = c.signal;
  const isFresh = c.timer <= 0.05 || sig.source !== 'player';
  let localDirX = 0;
  let localDirZ = 1;
  let wx = ctx.x;
  let wy = ctx.y + 0.25;
  let wz = ctx.z;
  if (touchWorldPos) {
    wx = touchWorldPos.x;
    wy = touchWorldPos.y;
    wz = touchWorldPos.z;
    const dx = wx - ctx.x;
    const dz = wz - ctx.z;
    const sinY = Math.sin(ctx.yaw);
    const cosY = Math.cos(ctx.yaw);
    const rawZ = dx * sinY + dz * cosY;
    const rawX = dx * cosY - dz * sinY;
    const len = Math.hypot(rawX, rawZ);
    if (len > 1e-4) {
      localDirX = rawX / len;
      localDirZ = rawZ / len;
    }
  }
  const myZone = mapPetZoneToBodyZone(zone, localDirX);
  const clampedIntensity = Math.max(0.15, Math.min(1, intensity));
  sig.source = 'player';
  sig.phase = isFresh ? 'enter' : 'stay';
  sig.kind = 'player_touch';
  sig.myZone = myZone;
  sig.otherZone = null;
  sig.otherSpeciesId = null;
  sig.localDirX = localDirX;
  sig.localDirZ = localDirZ;
  sig.worldX = wx;
  sig.worldY = wy;
  sig.worldZ = wz;
  sig.intensity = clampedIntensity;
  if (isFresh) {
    sig.nonce += 1;
    if (c.cooldown <= 0) {
      c.cooldown = CONTACT_EVENT_COOLDOWN_SEC;
      ctx.pendingEvents.push({
        type: 'dino_contact',
        source: 'player',
        kind: 'player_touch',
        myZone,
        otherZone: null,
        otherSpeciesId: null,
        intensity: clampedIntensity,
        x: wx,
        y: wy,
        z: wz,
      });
    }
  }
  c.timer = CONTACT_HOLD_SEC;
  c.framePriority = (isFresh ? 2 : 1) + clampedIntensity;
}

export function stepContactTimers(ctx: BrainContext, dt: number): void {
  const c = ctx.playdate.contact;
  c.framePriority = 0;
  if (c.cooldown > 0) c.cooldown = Math.max(0, c.cooldown - dt);
  if (c.timer > 0) {
    c.timer = Math.max(0, c.timer - dt);
    const decay = Math.min(1, c.timer / CONTACT_HOLD_SEC);
    c.signal.intensity = Math.min(c.signal.intensity, decay);
    if (c.timer === 0) {
      c.signal.intensity = 0;
      c.signal.phase = 'exit';
    }
  }
}

export function getActiveContactReaction(ctx: BrainContext): Readonly<BodyContactSignal> | null {
  const c = ctx.playdate.contact;
  return c.timer > 0 && c.signal.intensity > 0.02 ? c.signal : null;
}
