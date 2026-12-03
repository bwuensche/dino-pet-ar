import { getSpeciesConfig, type SpeciesId } from './species.ts';

export type PetMood = 'curious' | 'playful' | 'hungry' | 'sleepy' | 'affectionate';
export type ThoughtBubbleKind =
  | 'food_berry'
  | 'food_fish'
  | 'food_fern'
  | 'play_ball'
  | 'play_bubbles'
  | 'play_melon'
  | 'pet_heart'
  | 'sleep_moon'
  | 'curious_sparkle'
  | 'buddy_hi'
  | 'buddy_spar'
  | 'buddy_party';
export type BondLevel = 1 | 2 | 3 | 4 | 5;
export type TrickId =
  | 'curious_tilt'
  | 'yawn_stretch'
  | 'shy_peek'
  | 'trick_rawr'
  | 'happy_dance'
  | 'trick_spin'
  | 'trick_highfive';
export type WearableId = 'cozy_scarf' | 'explorer_hat' | 'bow_tie' | 'golden_crown';
export type WearableSlot = 'hat' | 'neck';

export interface TrickMeta {
  id: TrickId;
  label: string;
  unlockLevel: BondLevel;
  durationSec: number;
}

export interface WearableMeta {
  id: WearableId;
  label: string;
  slot: WearableSlot;
  unlockLevel: BondLevel;
  nodeName: string;
}

export const TRICK_CATALOG: readonly TrickMeta[] = [
  { id: 'curious_tilt', label: 'Curious Tilt', unlockLevel: 1, durationSec: 1.35 },
  { id: 'yawn_stretch', label: 'Yawn Stretch', unlockLevel: 1, durationSec: 1.92 },
  { id: 'shy_peek', label: 'Peek-a-Boo', unlockLevel: 1, durationSec: 1.58 },
  { id: 'trick_rawr', label: 'Tiny Rawr', unlockLevel: 2, durationSec: 1.35 },
  { id: 'happy_dance', label: 'Happy Dance', unlockLevel: 2, durationSec: 1.5 },
  { id: 'trick_spin', label: 'Happy Spin', unlockLevel: 3, durationSec: 1.12 },
  { id: 'trick_highfive', label: 'High-Five', unlockLevel: 4, durationSec: 1.2 },
] as const;

export const WEARABLE_CATALOG: readonly WearableMeta[] = [
  { id: 'cozy_scarf', label: 'Cozy Scarf', slot: 'neck', unlockLevel: 2, nodeName: 'wearable_cozy_scarf' },
  {
    id: 'explorer_hat',
    label: 'Explorer Hat',
    slot: 'hat',
    unlockLevel: 3,
    nodeName: 'wearable_explorer_hat',
  },
  { id: 'bow_tie', label: 'Bow Tie', slot: 'neck', unlockLevel: 4, nodeName: 'wearable_bow_tie' },
  {
    id: 'golden_crown',
    label: 'Golden Crown',
    slot: 'hat',
    unlockLevel: 5,
    nodeName: 'wearable_golden_crown',
  },
] as const;

export interface MoodScores {
  curiosity: number;
  playfulness: number;
  hunger: number;
  sleepiness: number;
  affection: number;
}

export interface PetProfile {
  speciesId: SpeciesId;
  /** Optional kid-chosen nickname (e.g. "Chompy", "Sky", "Bumpy"), null/undefined uses species name. */
  nickname?: string | null;
  hatched: boolean;
  bondXp: number;
  bondLevel: BondLevel;
  unlockedTricks: string[];
  unlockedWearables: string[];
  equippedHat: string | null;
  equippedNeck: string | null;
  dominantHand: 'right' | 'left';
  lastSeenIso: string;
  /** Total unique calendar days visited with this dino (never resets on missed days!). */
  visitDays: number;
  /** ISO calendar date (YYYY-MM-DD) of the most recent recorded visit. */
  lastVisitDay: string | null;
}

export const MAX_PET_NICKNAME_LENGTH = 16;

export const PET_NICKNAME_PRESETS: Record<SpeciesId, readonly string[]> = {
  rex_baby: ['Chompy', 'Pip', 'Rexy', 'Sprout', 'Mochi'],
  ptero_mini: ['Sky', 'Zippy', 'Sunny', 'Cloud', 'Pebble'],
  trike_baby: ['Bumpy', 'Taco', 'Cinnamon', 'Ziggy', 'Nugget'],
};

export function sanitizePetNickname(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  return Array.from(cleaned).slice(0, MAX_PET_NICKNAME_LENGTH).join('');
}

export function getPetDisplayName(
  profile: Pick<PetProfile, 'speciesId' | 'nickname'> | null | undefined,
  preferShort = true,
): string {
  const nick = sanitizePetNickname(profile?.nickname);
  if (nick) return nick;
  const cfg = getSpeciesConfig(profile?.speciesId ?? 'rex_baby');
  return preferShort ? cfg.shortName : cfg.displayName;
}

/**
 * Slower multi-session Bond curve with a fast, rewarding Level 2 milestone:
 * - Lv 1 -> 2: 140 XP (~1.5-2.5 min for a quick early achievement!)
 * - Lv 2 -> 3: +410 XP (550 total)
 * - Lv 3 -> 4: +700 XP (1,250 total)
 * - Lv 4 -> 5: +1,150 XP (2,400 total; ~25-45 min varied play across cozy sessions)
 */
export const BOND_XP_THRESHOLDS: Record<BondLevel, number> = {
  1: 0,
  2: 140,
  3: 550,
  4: 1250,
  5: 2400,
};

export const KEEPSAKE_STEP_XP = 400;

export const BOND_LEVEL_TITLES: Record<BondLevel, string> = {
  1: 'Hatchling',
  2: 'Curious Buddy',
  3: 'Playful Pal',
  4: 'Best Friend',
  5: 'Living Room Legend',
};

export const BOND_LEVEL_BONUSES: Record<BondLevel, string> = {
  1: 'Core toys & cozy nest',
  2: 'Fern nest decor & eager dances',
  3: 'Glowing pebbles, brisk recall & play invites',
  4: 'Blossom nest & interactive High-Five!',
  5: 'Amber crystal nest, zoomies & combo roars!',
};

const LEVEL_UNLOCKS: Record<BondLevel, { tricks: TrickId[]; wearables: WearableId[] }> = {
  1: { tricks: ['curious_tilt', 'yawn_stretch', 'shy_peek'], wearables: [] },
  2: { tricks: ['trick_rawr', 'happy_dance'], wearables: ['cozy_scarf'] },
  3: { tricks: ['trick_spin'], wearables: ['explorer_hat'] },
  4: { tricks: ['trick_highfive'], wearables: ['bow_tie'] },
  5: { tricks: [], wearables: ['golden_crown'] },
};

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
}

export interface LevelUnlockDetails {
  level: BondLevel;
  title: string;
  tricks: TrickMeta[];
  wearables: WearableMeta[];
  bonusLabel: string;
}

export function createInitialProfile(
  nowIsoOrSpecies: string = new Date().toISOString(),
  speciesIdOverride?: SpeciesId,
): PetProfile {
  // Backward-compatible signature: createInitialProfile(nowIso) OR createInitialProfile(nowIso, 'ptero_mini')
  const speciesId: SpeciesId = speciesIdOverride ?? 'rex_baby';
  return {
    speciesId,
    nickname: null,
    hatched: false,
    bondXp: 0,
    bondLevel: 1,
    unlockedTricks: ['curious_tilt', 'yawn_stretch', 'shy_peek'],
    unlockedWearables: [],
    equippedHat: null,
    equippedNeck: null,
    dominantHand: 'right',
    lastSeenIso: nowIsoOrSpecies,
    visitDays: 0,
    lastVisitDay: null,
  };
}

export function createInitialProfileForSpecies(
  speciesId: SpeciesId,
  nowIso = new Date().toISOString(),
): PetProfile {
  return createInitialProfile(nowIso, speciesId);
}

export function createInitialMoods(): MoodScores {
  return {
    curiosity: 0.72,
    playfulness: 0.65,
    hunger: 0.25,
    sleepiness: 0.15,
    affection: 0.55,
  };
}

export function computeBondLevel(xp: number): BondLevel {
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

export function getBondProgress(profile: PetProfile): BondProgressInfo {
  const level = profile.bondLevel;
  const xp = Math.max(0, Math.floor(profile.bondXp));
  const title = BOND_LEVEL_TITLES[level];
  const keepsakeTier = computeKeepsakeTier(xp);

  if (level >= 5) {
    const excess = Math.max(0, xp - BOND_XP_THRESHOLDS[5]);
    const inTier = excess % KEEPSAKE_STEP_XP;
    return {
      level,
      title,
      xp,
      currentLevelFloor: BOND_XP_THRESHOLDS[5],
      nextLevelThreshold: null,
      xpInLevel: inTier,
      xpForNextLevel: KEEPSAKE_STEP_XP,
      progress01: Math.min(1, inTier / KEEPSAKE_STEP_XP),
      isMaxLevel: true,
      keepsakeTier,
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
    keepsakeTier: 0,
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
    bonusLabel: BOND_LEVEL_BONUSES[level],
  };
}

export function syncUnlocksForLevel(profile: PetProfile): void {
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
 * Lossless save migration when XP thresholds increase:
 * NEVER downgrades a saved Bond Level or removes unlocked tricks/wearables;
 * instead lifts bondXp to at least the floor of the saved Bond Level!
 */
export function migrateProfileForBondThresholds(profile: PetProfile): void {
  const rawLevel: number = profile.bondLevel;
  const clampedLevel: BondLevel =
    rawLevel >= 5 ? 5 : rawLevel >= 4 ? 4 : rawLevel >= 3 ? 3 : rawLevel >= 2 ? 2 : 1;
  const floorXp = BOND_XP_THRESHOLDS[clampedLevel];
  const safeXp = Number.isFinite(profile.bondXp) ? Math.max(0, profile.bondXp) : 0;
  profile.bondXp = Math.max(safeXp, floorXp);
  const computed = computeBondLevel(profile.bondXp);
  profile.bondLevel = computed > clampedLevel ? computed : clampedLevel;
  if (!Number.isFinite(profile.visitDays) || profile.visitDays < 0) {
    profile.visitDays = profile.hatched ? 1 : 0;
  }
  if (typeof profile.lastVisitDay !== 'string') {
    profile.lastVisitDay = null;
  }
  profile.nickname = sanitizePetNickname(profile.nickname);
  syncUnlocksForLevel(profile);
}

export function formatCalendarDay(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Records a non-punishing daily cozy visit. Never resets on missed days!
 * Awards a joyful +20 XP welcome bonus on each new calendar day after the initial day.
 */
export function recordDailyVisit(
  profile: PetProfile,
  now = new Date(),
): { isNewDay: boolean; visitDays: number; awardBonus: boolean } {
  if (!profile.hatched) {
    return { isNewDay: false, visitDays: profile.visitDays, awardBonus: false };
  }
  const today = formatCalendarDay(now);
  if (profile.lastVisitDay === today) {
    return { isNewDay: false, visitDays: profile.visitDays, awardBonus: false };
  }
  const hadPriorVisit = profile.lastVisitDay !== null || profile.visitDays > 0;
  profile.lastVisitDay = today;
  profile.visitDays = Math.max(0, profile.visitDays) + 1;
  return {
    isNewDay: true,
    visitDays: profile.visitDays,
    awardBonus: hadPriorVisit,
  };
}

export function addBondXp(
  profile: PetProfile,
  deltaXp: number,
): { leveledUp: boolean; newLevel: BondLevel; keepsakeTierUp: number | null } {
  const prevLevel = profile.bondLevel;
  const prevKeepsake = computeKeepsakeTier(profile.bondXp);
  profile.bondXp = Math.max(0, profile.bondXp + Math.max(0, Math.round(deltaXp)));
  const computed = computeBondLevel(profile.bondXp);
  const nextLevel: BondLevel = computed > prevLevel ? computed : prevLevel;
  profile.bondLevel = nextLevel;
  syncUnlocksForLevel(profile);
  const nextKeepsake = computeKeepsakeTier(profile.bondXp);
  return {
    leveledUp: nextLevel > prevLevel,
    newLevel: nextLevel,
    keepsakeTierUp: nextKeepsake > prevKeepsake ? nextKeepsake : null,
  };
}

export function toggleEquipWearable(profile: PetProfile, id: WearableId): boolean {
  if (!profile.unlockedWearables.includes(id)) return false;
  const meta = WEARABLE_CATALOG.find((w) => w.id === id);
  if (!meta) return false;

  if (meta.slot === 'hat') {
    profile.equippedHat = profile.equippedHat === id ? null : id;
  } else {
    profile.equippedNeck = profile.equippedNeck === id ? null : id;
  }
  return true;
}

interface OutfitPreset {
  hat: WearableId | null;
  neck: WearableId | null;
  primary: WearableId | null;
}

/**
 * One-tap wearable outfit cycle for the Quest 3 Palm-Up 3D Quick Ring.
 * Cleanly visits every unlocked single wearable, every unlocked hat+neck combo,
 * and finally clears both slots without ever getting stuck on a single slot!
 */
export function cycleUnlockedWearable(profile: PetProfile): WearableId | null {
  const unlocked = WEARABLE_CATALOG.filter((w) => profile.unlockedWearables.includes(w.id));
  if (unlocked.length === 0) return null;

  const presets: OutfitPreset[] = [];
  for (const w of unlocked) {
    presets.push({
      hat: w.slot === 'hat' ? w.id : null,
      neck: w.slot === 'neck' ? w.id : null,
      primary: w.id,
    });
  }

  const hats = unlocked.filter((w) => w.slot === 'hat');
  const necks = unlocked.filter((w) => w.slot === 'neck');
  for (const h of hats) {
    for (const n of necks) {
      presets.push({ hat: h.id, neck: n.id, primary: h.id });
    }
  }
  presets.push({ hat: null, neck: null, primary: null });

  const idx = presets.findIndex((p) => p.hat === profile.equippedHat && p.neck === profile.equippedNeck);
  const next = presets[(idx + 1) % presets.length];
  profile.equippedHat = next.hat;
  profile.equippedNeck = next.neck;
  return next.primary;
}

export function getPetScale(profile: PetProfile): number {
  const cfg = getSpeciesConfig(profile.speciesId);
  return cfg.scaleByBondLevel[profile.bondLevel];
}

export function getDominantMood(moods: MoodScores): PetMood {
  const candidates: Array<[PetMood, number]> = [
    ['curious', moods.curiosity],
    ['playful', moods.playfulness],
    ['hungry', moods.hunger],
    ['sleepy', moods.sleepiness],
    ['affectionate', moods.affection],
  ];
  candidates.sort((a, b) => b[1] - a[1]);
  return candidates[0][0];
}

export function getMoodScore(moods: MoodScores, mood: PetMood): number {
  switch (mood) {
    case 'curious':
      return moods.curiosity;
    case 'playful':
      return moods.playfulness;
    case 'hungry':
      return moods.hunger;
    case 'sleepy':
      return moods.sleepiness;
    case 'affectionate':
      return moods.affection;
    default:
      return moods.curiosity;
  }
}

/**
 * Maps a dino's dominant mood + species into a zero-text diegetic Thought Bubble icon
 * so even young pre-readers immediately understand what their companion craves!
 */
export function getThoughtBubbleForMood(
  mood: PetMood,
  speciesId: SpeciesId,
  preferBubblesForPlay = false,
): ThoughtBubbleKind {
  switch (mood) {
    case 'hungry':
      if (speciesId === 'ptero_mini') return 'food_fish';
      if (speciesId === 'trike_baby') return 'food_fern';
      return 'food_berry';
    case 'playful':
      if (preferBubblesForPlay || speciesId === 'ptero_mini') return 'play_bubbles';
      if (speciesId === 'trike_baby') return 'play_melon';
      return 'play_ball';
    case 'affectionate':
      return 'pet_heart';
    case 'sleepy':
      return 'sleep_moon';
    case 'curious':
    default:
      return 'curious_sparkle';
  }
}

export function isThoughtFulfilledByCategory(kind: ThoughtBubbleKind, category: string): boolean {
  switch (kind) {
    case 'food_berry':
    case 'food_fish':
    case 'food_fern':
      return category === 'feed';
    case 'play_ball':
    case 'play_bubbles':
    case 'play_melon':
      return (
        category === 'fetch' ||
        category === 'bubbles' ||
        category === 'firefly' ||
        category === 'trick' ||
        category === 'flight' ||
        category === 'spar' ||
        category === 'bowling'
      );
    case 'pet_heart':
      return category === 'pet';
    case 'sleep_moon':
      return category === 'rest' || category === 'pet';
    case 'curious_sparkle':
      return category === 'explore' || category === 'falconry' || category === 'firefly';
    case 'buddy_hi':
    case 'buddy_spar':
    case 'buddy_party':
      return category === 'playdate';
    default:
      return false;
  }
}

export function isReturningAfterBreak(profile: PetProfile, nowMs = Date.now()): boolean {
  if (!profile.hatched || !profile.lastSeenIso) return false;
  const prevMs = Date.parse(profile.lastSeenIso);
  if (Number.isNaN(prevMs)) return false;
  return nowMs - prevMs >= 5 * 60 * 1000;
}

function clamp01(v: number): number {
  return Math.max(0.05, Math.min(1.0, v));
}

/**
 * Gentle, cozy, non-punishing mood drift during live play.
 * Never punishes or makes the dino sad; simply creates charming natural rhythms!
 */
export function stepCozyMoods(
  moods: MoodScores,
  dt: number,
  isSleeping: boolean,
  isActivePlay: boolean,
): void {
  if (isSleeping) {
    moods.sleepiness = clamp01(moods.sleepiness - dt * 0.08);
    moods.playfulness = clamp01(moods.playfulness + dt * 0.03);
    moods.curiosity = clamp01(moods.curiosity + dt * 0.02);
    return;
  }

  // Gentle real-time cozy rhythm (~2-3 minutes of play gradually brings out hunger or sleepiness)
  moods.hunger = clamp01(moods.hunger + dt * (isActivePlay ? 0.008 : 0.0035));
  moods.sleepiness = clamp01(moods.sleepiness + dt * (isActivePlay ? 0.006 : 0.003));
  if (isActivePlay) {
    moods.playfulness = clamp01(moods.playfulness + dt * 0.04);
    moods.curiosity = clamp01(moods.curiosity + dt * 0.015);
  } else {
    moods.playfulness = clamp01(moods.playfulness - dt * 0.004);
    moods.affection = clamp01(moods.affection - dt * 0.003);
  }
}
