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
import {
  addBondXp,
  completeBondMilestone,
  getLevelUnlockDetails,
  getPendingMilestone,
  getThoughtBubbleForDesire,
  getThoughtBubbleForMilestone,
  getThoughtBubbleForMood,
  isThoughtFulfilledByCategory,
  type PetMood,
  type ThoughtBubbleKind,
} from '../domain/petState.ts';
import type { BondActivityCategory, BrainContext, TreatType } from './types.ts';

function isCalmForThoughtBubble(ctx: BrainContext): boolean {
  return (
    ctx.isHatchedAndReady() &&
    (ctx.state === 'IDLE' ||
      ctx.state === 'WANDER' ||
      ctx.state === 'APPROACH_PLAYER' ||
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

/**
 * Diegetic Stamp Medallion Hint: tapping an unlit Daily Stamp on the 3D Cozy Floor Nest
 * makes the dino pop up the matching species-aware pictorial Thought Bubble!
 */
export function showStampHintBubble(ctx: BrainContext, pillar: BondPillar): ThoughtBubbleKind | null {
  if (!ctx.isHatchedAndReady()) return null;
  const sp = ctx.profile.speciesId;
  let kind: ThoughtBubbleKind;
  switch (pillar) {
    case 'CARE_TOUCH':
      kind = 'pet_heart';
      break;
    case 'FEED':
      kind =
        sp === 'ptero_mini'
          ? 'food_fish'
          : sp === 'trike_baby'
            ? 'food_fern'
            : sp === 'brachio_baby'
              ? 'food_leaves'
              : 'food_berry';
      break;
    case 'PLAY':
      kind =
        sp === 'ptero_mini'
          ? 'play_bubbles'
          : sp === 'trike_baby'
            ? 'play_melon'
            : sp === 'brachio_baby'
              ? 'play_ring'
              : 'play_ball';
      break;
    case 'EXPRESS':
      kind = 'trick_star';
      break;
    case 'COZY_SOCIAL':
      kind = 'sleep_moon';
      break;
  }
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

  const sleepScore = ctx.moods.sleepiness;
  if (cd.sleepy <= 0 && sleepScore >= 0.56) {
    const w = sleepScore + (sleepScore >= 0.7 ? 0.09 : 0);
    if (w > bestWeight) {
      bestWeight = w;
      bestMood = 'sleepy';
    }
  }
  const hungerScore = ctx.moods.hunger;
  if (cd.hungry <= 0 && hungerScore >= 0.56) {
    const w = hungerScore + (hungerScore >= 0.7 ? 0.08 : 0);
    if (w > bestWeight) {
      bestWeight = w;
      bestMood = 'hungry';
    }
  }
  if (cd.affectionate <= 0 && ctx.moods.affection >= 0.56 && ctx.moods.affection > bestWeight) {
    bestWeight = ctx.moods.affection;
    bestMood = 'affectionate';
  }
  if (cd.playful <= 0 && ctx.moods.playfulness >= 0.56 && ctx.moods.playfulness > bestWeight) {
    bestWeight = ctx.moods.playfulness;
    bestMood = 'playful';
  }
  if (cd.curious <= 0 && ctx.moods.curiosity >= 0.56 && ctx.moods.curiosity > bestWeight) {
    bestWeight = ctx.moods.curiosity;
    bestMood = 'curious';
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
    b.activeThought = null;
    b.thoughtSource = null;
    b.thoughtVisibleTimer = 0;
    b.recentThoughtKind = null;
    b.recentThoughtSource = null;
    b.recentThoughtGraceTimer = 0;
    b.thoughtCooldownTimer = 14 + ctx.rng() * 5;
    ctx.pendingEvents.push({ type: 'thought_fulfilled', kind: currentThought });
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
  if (b.thoughtCooldownTimer <= 0) {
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
    if (
      b.activeDesireCategory === null &&
      b.desireCooldownTimer <= 0 &&
      ctx.profile.bondV3.desiresRewardedToday < BOND_V3_CONSTANTS.desireMaxPerDay
    ) {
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

function inferMilestoneForCategory(
  ctx: BrainContext,
  rawCategory: BondActivityCategory,
  v3Category: BondV3Category,
): BondMilestoneId | null {
  const done = ctx.profile.bondV3.completedMilestones;
  const stampsCount = ctx.profile.bondV3.stampsToday.length;
  if (ctx.profile.bondLevel >= 7 && !done.includes('first_golden_rhythm')) {
    if (
      stampsCount >= 4 ||
      rawCategory === 'fetch' ||
      rawCategory === 'serenade' ||
      rawCategory === 'xylophone'
    ) {
      return 'first_golden_rhythm';
    }
  }
  if (ctx.profile.bondLevel >= 6 && !done.includes('first_melody_maker')) {
    if (rawCategory === 'serenade' || rawCategory === 'xylophone' || v3Category === 'playdate') {
      return 'first_melody_maker';
    }
  }
  if (
    ctx.profile.bondLevel >= 5 &&
    done.includes('first_cozy_huddle') &&
    !done.includes('first_musical_heartbeat')
  ) {
    if (stampsCount >= 3 || v3Category === 'trick' || v3Category === 'feed') {
      return 'first_musical_heartbeat';
    }
  }

  switch (v3Category) {
    case 'feed':
    case 'fetch':
    case 'bubbles':
    case 'fireflies':
      return 'first_play_or_feed';
    case 'pet':
    case 'groom':
      return 'first_trust_touch';
    case 'aerial_melon':
      if (rawCategory === 'falconry' || rawCategory === 'spar') {
        return done.includes('first_trust_touch') ? 'first_signature_triumph' : 'first_trust_touch';
      }
      return done.includes('first_play_or_feed') ? 'first_signature_triumph' : 'first_play_or_feed';
    case 'hide_seek':
      return 'first_signature_triumph';
    case 'rest':
    case 'playdate':
      return 'first_cozy_huddle';
    case 'trick':
    case 'wearable':
      return null;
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
        b.activeThought = null;
        b.thoughtSource = null;
        b.thoughtVisibleTimer = 0;
        b.recentThoughtKind = null;
        b.recentThoughtSource = null;
        b.recentThoughtGraceTimer = 0;
        b.thoughtCooldownTimer = 14 + ctx.rng() * 5;
        ctx.pendingEvents.push({ type: 'thought_fulfilled', kind: fulfilledKind });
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
    const unlockedFeatures: string[] = [];
    if (newLevel === 7) {
      unlockedFeatures.push('rainbow_ball', 'gift_bringer');
    } else if (newLevel === 8) {
      unlockedFeatures.push('xylophone', 'sparkle_trail');
    }
    ctx.pendingEvents.push({
      type: 'bond_level_up',
      level: newLevel,
      title: details.title,
      unlockedTricks: details.tricks.map((t) => t.id),
      unlockedWearables: details.wearables.map((w) => w.id),
      unlockedFeatures: unlockedFeatures.length > 0 ? unlockedFeatures : undefined,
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
  const inferredMilestone = opts?.milestoneTrigger ?? inferMilestoneForCategory(ctx, category, v3Category);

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
    b.activeThought = null;
    b.thoughtSource = null;
    b.thoughtVisibleTimer = 0;
    b.recentThoughtKind = null;
    b.recentThoughtSource = null;
    b.recentThoughtGraceTimer = 0;
    b.thoughtCooldownTimer = 14 + ctx.rng() * 5;
    ctx.pendingEvents.push({ type: 'thought_fulfilled', kind: fulfilledKind });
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
