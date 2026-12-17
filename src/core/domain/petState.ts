import {
  createInitialBondV3State,
  formatLocalDayKey,
  MAX_BOND_LEVEL,
  type BondLevel,
  type BondMilestoneId,
  type BondPillar,
  type BondV3Category,
  type BondV3State,
} from './bondingV3.ts';
import { getSpeciesConfig, type SpeciesId } from './species.ts';
import { getSpeciesSignatureWearables } from './wearables.ts';

export { MAX_BOND_LEVEL, type BondLevel };

export type PetMood = 'curious' | 'playful' | 'hungry' | 'sleepy' | 'affectionate';

export type ThoughtBubbleSource =
  | 'mood'
  | 'desire'
  | 'milestone'
  | 'stamp_hint'
  | 'buddy'
  | 'full_tummy'
  | 'confused';

export type ThoughtBubbleKind =
  | 'food_berry'
  | 'food_fish'
  | 'food_fern'
  | 'food_leaves'
  | 'play_ball'
  | 'play_bubbles'
  | 'play_melon'
  | 'play_ring'
  | 'play_tug_rope'
  | 'play_toy_basket'
  | 'pet_heart'
  | 'sleep_moon'
  | 'curious_sparkle'
  | 'buddy_hi'
  | 'buddy_spar'
  | 'buddy_party'
  | 'trick_star'
  | 'groom_brush'
  | 'full_tummy'
  | 'confused_blocked'
  | 'play_firefly'
  | 'play_hide_seek'
  | 'play_sky_hoops'
  | 'play_hand_perch'
  | 'music_note'
  | 'wearable_hat'
  | 'play_snowball'
  | 'buddy_pass'
  | 'buddy_band';

export type TrickId =
  | 'curious_tilt'
  | 'yawn_stretch'
  | 'shy_peek'
  | 'trick_rawr'
  | 'happy_dance'
  | 'trick_spin'
  | 'trick_highfive'
  | 'trick_serenade';

export interface TrickMeta {
  id: TrickId;
  label: string;
  unlockLevel: BondLevel;
  durationSec: number;
}

export const TRICK_CATALOG: readonly TrickMeta[] = [
  { id: 'curious_tilt', label: 'Curious Tilt', unlockLevel: 1, durationSec: 1.35 },
  { id: 'yawn_stretch', label: 'Yawn Stretch', unlockLevel: 1, durationSec: 1.92 },
  { id: 'shy_peek', label: 'Peek-a-Boo', unlockLevel: 1, durationSec: 1.58 },
  { id: 'trick_rawr', label: 'Tiny Rawr', unlockLevel: 2, durationSec: 1.35 },
  { id: 'happy_dance', label: 'Happy Dance', unlockLevel: 2, durationSec: 1.5 },
  { id: 'trick_spin', label: 'Happy Spin', unlockLevel: 3, durationSec: 1.12 },
  { id: 'trick_highfive', label: 'High-Five', unlockLevel: 4, durationSec: 1.2 },
  { id: 'trick_serenade', label: 'Sing-Along', unlockLevel: 6, durationSec: 2.35 },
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
  equippedFace: string | null;
  dominantHand: 'right' | 'left';
  lastSeenIso: string;
  /** Total unique calendar days visited with this dino (never resets on missed days!). */
  visitDays: number;
  /** ISO calendar date (YYYY-MM-DD) of the most recent recorded visit. */
  lastVisitDay: string | null;
  /** Bonding System v3 state (Daily Golden Stamps, Reunion Spark, Satiation Buckets, Milestones, Keepsakes). */
  bondV3: BondV3State;
}

export const MAX_PET_NICKNAME_LENGTH = 16;

export const PET_NICKNAME_PRESETS: Record<SpeciesId, readonly string[]> = {
  rex_baby: ['Chompy', 'Pip', 'Rexy', 'Sprout', 'Mochi'],
  ptero_mini: ['Sky', 'Zippy', 'Sunny', 'Cloud', 'Pebble'],
  trike_baby: ['Bumpy', 'Taco', 'Cinnamon', 'Ziggy', 'Nugget'],
  brachio_baby: ['Cloud', 'Noodle', 'Bluebell', 'Pip', 'Bramble'],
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

export function createInitialProfile(
  nowIsoOrSpecies: string = new Date().toISOString(),
  speciesIdOverride?: SpeciesId,
): PetProfile {
  // Backward-compatible signature: createInitialProfile(nowIso) OR createInitialProfile(nowIso, 'ptero_mini')
  const speciesId: SpeciesId = speciesIdOverride ?? 'rex_baby';
  const parsedMs = Date.parse(nowIsoOrSpecies);
  const nowDate = Number.isNaN(parsedMs) ? new Date() : new Date(parsedMs);
  return {
    speciesId,
    nickname: null,
    hatched: false,
    bondXp: 0,
    bondLevel: 1,
    unlockedTricks: ['curious_tilt', 'yawn_stretch', 'shy_peek'],
    unlockedWearables: [
      ...getSpeciesSignatureWearables(speciesId),
      'santa_hat',
      'santa_cloak',
      'santa_beard',
    ],
    equippedHat: null,
    equippedNeck: null,
    equippedFace: null,
    dominantHand: 'right',
    lastSeenIso: nowIsoOrSpecies,
    visitDays: 0,
    lastVisitDay: null,
    bondV3: createInitialBondV3State(nowDate, false),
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
  const today = formatLocalDayKey(now);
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

export function getPetScale(profile: PetProfile): number {
  const cfg = getSpeciesConfig(profile.speciesId);
  return cfg.scaleByBondLevel[profile.bondLevel];
}

export const MOOD_PRIORITY_ORDER: readonly PetMood[] = [
  'sleepy',
  'hungry',
  'affectionate',
  'playful',
  'curious',
] as const;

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
  }
}

/**
 * Computes a mood's tie-break weight, giving urgent physiological moods (`hunger` / `sleepiness >= 0.70`)
 * a gentle boost so a hungry or sleepy dino is never permanently masked by capped curiosity/playfulness.
 */
export function scoreMoodWithUrgency(moods: MoodScores, mood: PetMood): number {
  const base = getMoodScore(moods, mood);
  if (mood === 'sleepy' && base >= 0.7) return base + 0.09;
  if (mood === 'hungry' && base >= 0.7) return base + 0.08;
  return base;
}

export function getDominantMood(moods: MoodScores): PetMood {
  let bestMood: PetMood = MOOD_PRIORITY_ORDER[0];
  let bestWeight = -1;
  for (let i = 0; i < MOOD_PRIORITY_ORDER.length; i++) {
    const mood = MOOD_PRIORITY_ORDER[i];
    const weight = scoreMoodWithUrgency(moods, mood);
    if (weight > bestWeight) {
      bestWeight = weight;
      bestMood = mood;
    }
  }
  return bestMood;
}

export interface SpeciesThoughtBubbles {
  readonly feed: ThoughtBubbleKind;
  readonly playfulMood: ThoughtBubbleKind;
  readonly signatureDesire: ThoughtBubbleKind;
  readonly trustMilestone: ThoughtBubbleKind;
  readonly signatureMilestone: ThoughtBubbleKind;
  readonly stampPlay: ThoughtBubbleKind;
}

/**
 * Single declarative species-aware Thought Bubble table shared across ambient moods,
 * Expressive Desires, Guided Milestones, and Daily Stamp hints.
 */
export const SPECIES_THOUGHT_BUBBLES: Record<SpeciesId, SpeciesThoughtBubbles> = {
  rex_baby: {
    feed: 'food_berry',
    playfulMood: 'play_tug_rope',
    signatureDesire: 'play_tug_rope',
    trustMilestone: 'pet_heart',
    signatureMilestone: 'play_tug_rope',
    stampPlay: 'play_ball',
  },
  ptero_mini: {
    feed: 'food_fish',
    playfulMood: 'play_bubbles',
    signatureDesire: 'play_sky_hoops',
    trustMilestone: 'groom_brush',
    signatureMilestone: 'play_hand_perch',
    stampPlay: 'play_bubbles',
  },
  trike_baby: {
    feed: 'food_fern',
    playfulMood: 'play_melon',
    signatureDesire: 'play_melon',
    trustMilestone: 'groom_brush',
    signatureMilestone: 'play_melon',
    stampPlay: 'play_melon',
  },
  brachio_baby: {
    feed: 'food_leaves',
    playfulMood: 'play_ring',
    signatureDesire: 'play_ring',
    trustMilestone: 'groom_brush',
    signatureMilestone: 'play_ring',
    stampPlay: 'play_ring',
  },
};

/**
 * Maps a dino's dominant mood + species into a zero-text diegetic Thought Bubble icon
 * so even young pre-readers immediately understand what their companion craves!
 */
export function getThoughtBubbleForMood(
  mood: PetMood,
  speciesId: SpeciesId,
  preferBubblesForPlay = false,
): ThoughtBubbleKind {
  const table = SPECIES_THOUGHT_BUBBLES[speciesId];
  switch (mood) {
    case 'hungry':
      return table.feed;
    case 'playful':
      return preferBubblesForPlay ? 'play_bubbles' : table.playfulMood;
    case 'affectionate':
      return 'pet_heart';
    case 'sleepy':
      return 'sleep_moon';
    case 'curious':
      return 'curious_sparkle';
  }
}

export function getThoughtBubbleForDesire(category: BondV3Category, speciesId: SpeciesId): ThoughtBubbleKind {
  const table = SPECIES_THOUGHT_BUBBLES[speciesId];
  switch (category) {
    case 'feed':
      return table.feed;
    case 'pet':
      return 'pet_heart';
    case 'groom':
      return 'groom_brush';
    case 'fetch':
      return 'play_ball';
    case 'bubbles':
      return 'play_bubbles';
    case 'fireflies':
      return 'play_firefly';
    case 'aerial_melon':
      return table.signatureDesire;
    case 'hide_seek':
      return 'play_hide_seek';
    case 'trick':
      return 'trick_star';
    case 'wearable':
      return 'wearable_hat';
    case 'rest':
      return 'sleep_moon';
    case 'playdate':
      return 'buddy_party';
  }
}

export function getThoughtBubbleForMilestone(
  milestoneId: BondMilestoneId,
  speciesId: SpeciesId,
): ThoughtBubbleKind {
  const table = SPECIES_THOUGHT_BUBBLES[speciesId];
  switch (milestoneId) {
    case 'first_play_or_feed':
      return table.feed;
    case 'first_trust_touch':
      return table.trustMilestone;
    case 'first_signature_triumph':
      return table.signatureMilestone;
    case 'first_cozy_huddle':
      return 'sleep_moon';
    case 'first_musical_heartbeat':
    case 'first_melody_maker':
      return 'music_note';
    case 'first_golden_rhythm':
      return 'play_ball';
    case 'first_hello':
      return 'curious_sparkle';
  }
}

export function getThoughtBubbleForStampPillar(pillar: BondPillar, speciesId: SpeciesId): ThoughtBubbleKind {
  const table = SPECIES_THOUGHT_BUBBLES[speciesId];
  switch (pillar) {
    case 'CARE_TOUCH':
      return 'pet_heart';
    case 'FEED':
      return table.feed;
    case 'PLAY':
      return table.stampPlay;
    case 'EXPRESS':
      return 'trick_star';
    case 'COZY_SOCIAL':
      return 'sleep_moon';
  }
}

export function isThoughtFulfilledByCategory(kind: ThoughtBubbleKind, category: string): boolean {
  switch (kind) {
    case 'food_berry':
    case 'food_fish':
    case 'food_fern':
    case 'food_leaves':
      return category === 'feed';
    case 'play_ball':
      return category === 'fetch';
    case 'play_bubbles':
      return category === 'bubbles';
    case 'play_melon':
      return category === 'aerial_melon' || category === 'bowling' || category === 'spar';
    case 'play_ring':
      return category === 'aerial_melon' || category === 'fetch';
    case 'play_tug_rope':
      return category === 'aerial_melon' || category === 'tug_rope' || category === 'fetch';
    case 'play_toy_basket':
      return category === 'fetch' || category === 'bubbles' || category === 'pet';
    case 'play_firefly':
      return category === 'fireflies' || category === 'firefly';
    case 'play_hide_seek':
      return category === 'hide_seek';
    case 'play_sky_hoops':
    case 'play_hand_perch':
      return category === 'aerial_melon' || category === 'flight' || category === 'falconry';
    case 'play_snowball':
      return category === 'aerial_melon' || category === 'bubbles' || category === 'fetch';
    case 'pet_heart':
      return category === 'pet' || category === 'groom';
    case 'groom_brush':
      return category === 'groom' || category === 'pet';
    case 'trick_star':
      return category === 'trick';
    case 'music_note':
      return category === 'trick';
    case 'wearable_hat':
      return category === 'wearable';
    case 'sleep_moon':
      return category === 'rest';
    case 'curious_sparkle':
      return (
        category === 'explore' ||
        category === 'falconry' ||
        category === 'firefly' ||
        category === 'fireflies' ||
        category === 'aerial_melon' ||
        category === 'hide_seek'
      );
    case 'buddy_hi':
    case 'buddy_spar':
    case 'buddy_party':
    case 'buddy_band':
    case 'buddy_pass':
      return category === 'playdate';
    case 'confused_blocked':
    case 'full_tummy':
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
    moods.playfulness = Math.min(0.95, clamp01(moods.playfulness + dt * 0.032));
    moods.curiosity = Math.min(0.92, clamp01(moods.curiosity + dt * 0.012));
  } else {
    moods.playfulness = clamp01(moods.playfulness - dt * 0.005);
    moods.curiosity = clamp01(moods.curiosity - dt * 0.005);
    moods.affection = clamp01(moods.affection - dt * 0.003);
  }
}
