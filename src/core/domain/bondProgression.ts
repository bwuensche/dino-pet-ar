import {
  BOND_V3_CONSTANTS,
  createInitialBondV3State,
  getMilestoneForLevel,
  getMilestonesUpToLevel,
  MAX_BOND_LEVEL,
  normalizeBondV3State,
  syncKeepsakesCount,
  type BondLevel,
  type BondMilestoneId,
  type BondMilestoneMeta,
  type BondV3Category,
  type KeepsakeMeta,
} from './bondingV3.ts';
import {
  sanitizePetNickname,
  TRICK_CATALOG,
  type PetProfile,
  type TrickId,
  type TrickMeta,
} from './petState.ts';
import {
  getSpeciesSignatureWearables,
  WEARABLE_CATALOG,
  type WearableId,
  type WearableMeta,
} from './wearables.ts';

export type BondUnlockFeature = 'rainbow_ball' | 'gift_bringer' | 'xylophone' | 'sparkle_trail';

/**
 * Bonding System v3 ("Heart Moments & Cozy Rhythm") Heart Stage thresholds (Lv 1..8):
 * - Lv 1 -> 2: 160 BP (Day 1 cozy milestone: 5-15 min of varied play!)
 * - Lv 2 -> 3: 550 BP (~2-3 days daily or Weekend 1-2)
 * - Lv 3 -> 4: 1,250 BP (~4-5 days daily or Weekend 2-3)
 * - Lv 4 -> 5: 2,400 BP (~8-12 days daily, or ~4 weekends with Reunion Spark!)
 * - Lv 5 -> 6: 3,800 BP (~2 weeks daily — Starlight Buddy: Star Shades 3rd slot, Sing-Along, Mushroom Nest!)
 * - Lv 6 -> 7: 5,500 BP (~3 weeks daily — Harmony Pal: Hero Cape, Rainbow Ball, Gift Bringer, Pond Nest!)
 * - Lv 7 -> 8: 7,500 BP (~4-5 weeks daily — Forever Legend: Mini-Xylophone, Wizard Hat, Goggles, Aurora Nest!)
 */
export const BOND_XP_THRESHOLDS: Record<BondLevel, number> = {
  1: 0,
  2: 160,
  3: 550,
  4: 1250,
  5: 2400,
  6: 3800,
  7: 5500,
  8: 7500,
};

export const KEEPSAKE_STEP_XP = BOND_V3_CONSTANTS.keepsakeStepBp;

export const BOND_LEVEL_TITLES: Record<BondLevel, string> = {
  1: 'Curious Hatchling',
  2: 'Playful Pal',
  3: 'Trusted Friend',
  4: 'Close Companion',
  5: 'Soul Dino',
  6: 'Starlight Buddy',
  7: 'Harmony Pal',
  8: 'Forever Legend',
};

export const BOND_LEVEL_BONUSES: Record<BondLevel, string> = {
  1: 'Core toys, cozy nest & shy glances',
  2: 'Fern nest decor, play-bows & eager dances',
  3: 'Glowing pebbles, close orbit & trusting touch',
  4: 'Blossom nest, near-play greetings & High-Five!',
  5: 'Amber crystal nest, feet snuggles & combo roars!',
  6: 'Glowing mushrooms, Star Shades (3rd slot!) & Dino Sing-Along!',
  7: 'Wishing pond, Hero Cape, Musical Rainbow Ball & Gift Bringer!',
  8: 'Starlight Aurora Nest, Mini-Xylophone, Wizard Hat, Goggles & Sparkle Trail!',
};

export const LEVEL_UNLOCKS: Record<
  BondLevel,
  {
    readonly tricks: readonly TrickId[];
    readonly wearables: readonly WearableId[];
    readonly features: readonly BondUnlockFeature[];
  }
> = {
  1: {
    tricks: ['curious_tilt', 'yawn_stretch', 'shy_peek'],
    wearables: ['santa_hat', 'santa_cloak', 'santa_beard'],
    features: [],
  },
  2: { tricks: ['trick_rawr', 'happy_dance'], wearables: ['cozy_scarf'], features: [] },
  3: { tricks: ['trick_spin'], wearables: ['explorer_hat'], features: [] },
  4: { tricks: ['trick_highfive'], wearables: ['bow_tie'], features: [] },
  5: { tricks: [], wearables: ['golden_crown'], features: [] },
  6: { tricks: ['trick_serenade'], wearables: ['star_shades'], features: [] },
  7: { tricks: [], wearables: ['superhero_cape'], features: ['rainbow_ball', 'gift_bringer'] },
  8: {
    tricks: [],
    wearables: ['wizard_hat', 'aviator_goggles'],
    features: ['xylophone', 'sparkle_trail'],
  },
};

export function isMusicalRainbowBallUnlocked(bondLevel: BondLevel): boolean {
  return bondLevel >= 7;
}

export function isGiftBringerUnlocked(bondLevel: BondLevel): boolean {
  return bondLevel >= 7;
}

export function isXylophoneUnlocked(bondLevel: BondLevel): boolean {
  return bondLevel >= 8;
}

export function isSparkleTrailUnlocked(bondLevel: BondLevel): boolean {
  return bondLevel >= 8;
}

export interface BondProgressInfo {
  level: BondLevel;
  title: string;
  xp: number;
  currentLevelFloor: number;
  nextLevelThreshold: number | null;
  xpInLevel: number;
  xpForNextLevel: number;
  progress01: number;
  isMaxLevel: boolean;
  keepsakeTier: number;
  /** Non-null when BP is ready for the next level and waiting for its Guided First-Moment Milestone! */
  pendingMilestone: BondMilestoneMeta | null;
}

export interface LevelUnlockDetails {
  level: BondLevel;
  title: string;
  tricks: TrickMeta[];
  wearables: WearableMeta[];
  features: readonly BondUnlockFeature[];
  bonusLabel: string;
}

export function computeBondLevel(xp: number): BondLevel {
  if (xp >= BOND_XP_THRESHOLDS[8]) return 8;
  if (xp >= BOND_XP_THRESHOLDS[7]) return 7;
  if (xp >= BOND_XP_THRESHOLDS[6]) return 6;
  if (xp >= BOND_XP_THRESHOLDS[5]) return 5;
  if (xp >= BOND_XP_THRESHOLDS[4]) return 4;
  if (xp >= BOND_XP_THRESHOLDS[3]) return 3;
  if (xp >= BOND_XP_THRESHOLDS[2]) return 2;
  return 1;
}

export function computeKeepsakeTier(xp: number): number {
  const excess = xp - BOND_XP_THRESHOLDS[5];
  if (excess < KEEPSAKE_STEP_XP) return 0;
  return Math.floor(excess / KEEPSAKE_STEP_XP);
}

export function getPendingMilestone(profile: PetProfile): BondMilestoneMeta | null {
  if (!profile.hatched || profile.bondLevel >= MAX_BOND_LEVEL) return null;
  const nextLevel = (profile.bondLevel + 1) as BondLevel;
  if (profile.bondXp < BOND_XP_THRESHOLDS[nextLevel]) return null;
  const milestone = getMilestoneForLevel(nextLevel);
  const completed = profile.bondV3?.completedMilestones ?? [];
  return completed.includes(milestone.id) ? null : milestone;
}

export function getBondProgress(profile: PetProfile): BondProgressInfo {
  const level = profile.bondLevel;
  const xp = Math.max(0, Math.floor(profile.bondXp));
  const title = BOND_LEVEL_TITLES[level];
  const keepsakeTier = computeKeepsakeTier(xp);
  const pendingMilestone = getPendingMilestone(profile);

  if (level >= MAX_BOND_LEVEL) {
    const excess = Math.max(0, xp - BOND_XP_THRESHOLDS[MAX_BOND_LEVEL]);
    const inTier = excess % KEEPSAKE_STEP_XP;
    return {
      level,
      title,
      xp,
      currentLevelFloor: BOND_XP_THRESHOLDS[MAX_BOND_LEVEL],
      nextLevelThreshold: null,
      xpInLevel: inTier,
      xpForNextLevel: KEEPSAKE_STEP_XP,
      progress01: Math.min(1, inTier / KEEPSAKE_STEP_XP),
      isMaxLevel: true,
      keepsakeTier,
      pendingMilestone: null,
    };
  }

  const nextLevel = (level + 1) as BondLevel;
  const floor = BOND_XP_THRESHOLDS[level];
  const ceil = BOND_XP_THRESHOLDS[nextLevel];
  const span = Math.max(1, ceil - floor);
  const inLevel = Math.max(0, xp - floor);
  return {
    level,
    title,
    xp,
    currentLevelFloor: floor,
    nextLevelThreshold: ceil,
    xpInLevel: Math.min(span, inLevel),
    xpForNextLevel: span,
    progress01: Math.max(0, Math.min(1, inLevel / span)),
    isMaxLevel: false,
    keepsakeTier: level >= 5 ? keepsakeTier : 0,
    pendingMilestone,
  };
}

export function getLevelUnlockDetails(level: BondLevel): LevelUnlockDetails {
  const raw = LEVEL_UNLOCKS[level];
  const tricks = raw.tricks
    .map((id) => TRICK_CATALOG.find((t) => t.id === id))
    .filter((t): t is TrickMeta => t !== undefined);
  const wearables = raw.wearables
    .map((id) => WEARABLE_CATALOG.find((w) => w.id === id))
    .filter((w): w is WearableMeta => w !== undefined);
  return {
    level,
    title: BOND_LEVEL_TITLES[level],
    tricks,
    wearables,
    features: raw.features,
    bonusLabel: BOND_LEVEL_BONUSES[level],
  };
}

export function syncUnlocksForLevel(profile: PetProfile): void {
  // Always ensure the active species' tailored 3-slot Lv 1 signature costume is unlocked!
  for (const w of getSpeciesSignatureWearables(profile.speciesId)) {
    if (!profile.unlockedWearables.includes(w)) profile.unlockedWearables.push(w);
  }
  for (let lv = 1; lv <= profile.bondLevel; lv++) {
    const unlocks = LEVEL_UNLOCKS[lv as BondLevel];
    for (const t of unlocks.tricks) {
      if (!profile.unlockedTricks.includes(t)) profile.unlockedTricks.push(t);
    }
    for (const w of unlocks.wearables) {
      if (!profile.unlockedWearables.includes(w)) profile.unlockedWearables.push(w);
    }
  }
}

/**
 * Lossless save migration when XP thresholds increase (v1/v2 -> v3):
 * NEVER downgrades a saved Bond Level or removes unlocked tricks/wearables;
 * bumps 140..159 Lv-2 saves safely to 160 BP, lifts bondXp to at least the saved level's floor,
 * and retroactively grants completed milestones for already-reached Heart Stages!
 */
export function migrateProfileForBondThresholds(profile: PetProfile, now = new Date()): void {
  const rawLevel: number = profile.bondLevel;
  const clampedLevel: BondLevel =
    rawLevel >= 8
      ? 8
      : rawLevel >= 7
        ? 7
        : rawLevel >= 6
          ? 6
          : rawLevel >= 5
            ? 5
            : rawLevel >= 4
              ? 4
              : rawLevel >= 3
                ? 3
                : rawLevel >= 2
                  ? 2
                  : 1;
  const floorXp = BOND_XP_THRESHOLDS[clampedLevel];
  let safeXp = Number.isFinite(profile.bondXp) ? Math.max(0, profile.bondXp) : 0;
  // Smooth v2 -> v3 Level 2 migration: bump 140..159 up to 160 BP so nobody drops below Lv 2!
  if (!profile.bondV3 && safeXp >= 140 && safeXp < BOND_XP_THRESHOLDS[2]) {
    safeXp = BOND_XP_THRESHOLDS[2];
  }
  profile.bondXp = Math.max(safeXp, floorXp);
  const computed = computeBondLevel(profile.bondXp);
  profile.bondLevel = computed > clampedLevel ? computed : clampedLevel;
  if (typeof profile.equippedFace !== 'string') {
    profile.equippedFace = null;
  }
  if (!Number.isFinite(profile.visitDays) || profile.visitDays < 0) {
    profile.visitDays = profile.hatched ? 1 : 0;
  }
  if (typeof profile.lastVisitDay !== 'string') {
    profile.lastVisitDay = null;
  }
  profile.nickname = sanitizePetNickname(profile.nickname);
  const keepsakeCount = computeKeepsakeTier(profile.bondXp);
  profile.bondV3 = normalizeBondV3State(
    profile.bondV3,
    profile.bondLevel,
    profile.hatched,
    profile.speciesId,
    keepsakeCount,
    now,
  );
  syncUnlocksForLevel(profile);
}

export function computeGatedBondLevel(profile: PetProfile, requireMilestones: boolean): BondLevel {
  const rawTarget = computeBondLevel(profile.bondXp);
  if (!requireMilestones) return rawTarget;
  const completed = profile.bondV3?.completedMilestones ?? [];
  let level: BondLevel = profile.bondLevel;
  while (level < rawTarget) {
    const next = (level + 1) as BondLevel;
    const req = getMilestoneForLevel(next);
    if (completed.includes(req.id)) {
      level = next;
    } else {
      break;
    }
  }
  return level;
}

export function addBondXp(
  profile: PetProfile,
  deltaXp: number,
  opts?: { requireMilestones?: boolean },
): {
  leveledUp: boolean;
  newLevel: BondLevel;
  keepsakeTierUp: number | null;
  newestKeepsake: KeepsakeMeta | null;
  pendingMilestone: BondMilestoneMeta | null;
} {
  if (!profile.bondV3) {
    profile.bondV3 = createInitialBondV3State(new Date(), profile.hatched);
  }
  const prevLevel = profile.bondLevel;
  const prevKeepsake = computeKeepsakeTier(profile.bondXp);
  const deltaSafe = Math.max(0, Math.round(deltaXp * 10) / 10);
  profile.bondXp = Math.max(0, Math.round((profile.bondXp + deltaSafe) * 10) / 10);

  const requireMilestones = opts?.requireMilestones === true;
  const computed = computeGatedBondLevel(profile, requireMilestones);
  const nextLevel: BondLevel = computed > prevLevel ? computed : prevLevel;
  profile.bondLevel = nextLevel;

  if (!requireMilestones) {
    for (const m of getMilestonesUpToLevel(nextLevel, profile.hatched || nextLevel > 1)) {
      if (!profile.bondV3.completedMilestones.includes(m)) {
        profile.bondV3.completedMilestones.push(m);
      }
    }
  }

  syncUnlocksForLevel(profile);
  const nextKeepsake = computeKeepsakeTier(profile.bondXp);
  let newestKeepsake: KeepsakeMeta | null = null;
  if (nextLevel >= 5 && nextKeepsake > prevKeepsake) {
    newestKeepsake = syncKeepsakesCount(profile.bondV3, profile.speciesId, nextKeepsake);
  }

  return {
    leveledUp: nextLevel > prevLevel,
    newLevel: nextLevel,
    keepsakeTierUp: nextLevel >= 5 && nextKeepsake > prevKeepsake ? nextKeepsake : null,
    newestKeepsake,
    pendingMilestone: getPendingMilestone(profile),
  };
}

/**
 * Records a Shared Memory Milestone ("First Moment") and immediately advances any
 * banked Heart Stage level-up waiting on that milestone!
 */
export function completeBondMilestone(
  profile: PetProfile,
  milestoneId: BondMilestoneId,
): {
  completedNew: boolean;
  leveledUp: boolean;
  newLevel: BondLevel;
  keepsakeTierUp: number | null;
  newestKeepsake: KeepsakeMeta | null;
} {
  if (!profile.bondV3) {
    profile.bondV3 = createInitialBondV3State(new Date(), profile.hatched);
  }
  const completedNew = !profile.bondV3.completedMilestones.includes(milestoneId);
  if (completedNew) {
    profile.bondV3.completedMilestones.push(milestoneId);
  }
  const prevLevel = profile.bondLevel;
  const prevKeepsakeCount = profile.bondV3.keepsakes.length;
  const computed = computeGatedBondLevel(profile, true);
  const nextLevel: BondLevel = computed > prevLevel ? computed : prevLevel;
  profile.bondLevel = nextLevel;
  syncUnlocksForLevel(profile);

  let keepsakeTierUp: number | null = null;
  let newestKeepsake: KeepsakeMeta | null = null;
  if (nextLevel >= 5) {
    const tier = computeKeepsakeTier(profile.bondXp);
    if (tier > prevKeepsakeCount) {
      newestKeepsake = syncKeepsakesCount(profile.bondV3, profile.speciesId, tier);
      keepsakeTierUp = tier;
    }
  }

  return {
    completedNew,
    leveledUp: nextLevel > prevLevel,
    newLevel: nextLevel,
    keepsakeTierUp,
    newestKeepsake,
  };
}

/**
 * Pure domain inference mapping a completed care/play activity onto the Guided First-Moment
 * Milestone it fulfills for the current profile progression state.
 */
export function inferMilestoneForCategory(
  profile: Pick<PetProfile, 'bondLevel' | 'bondV3'>,
  rawCategory: string,
  v3Category: BondV3Category,
): BondMilestoneId | null {
  const done = profile.bondV3.completedMilestones;
  const stampsCount = profile.bondV3.stampsToday.length;
  if (profile.bondLevel >= 7 && !done.includes('first_golden_rhythm')) {
    if (
      stampsCount >= 4 ||
      rawCategory === 'fetch' ||
      rawCategory === 'serenade' ||
      rawCategory === 'xylophone'
    ) {
      return 'first_golden_rhythm';
    }
  }
  if (profile.bondLevel >= 6 && !done.includes('first_melody_maker')) {
    if (rawCategory === 'serenade' || rawCategory === 'xylophone' || v3Category === 'playdate') {
      return 'first_melody_maker';
    }
  }
  if (
    profile.bondLevel >= 5 &&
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
