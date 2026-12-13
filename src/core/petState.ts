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
  type BondV3State,
  type KeepsakeMeta,
} from './bondingV3.ts';
export { MAX_BOND_LEVEL, type BondLevel };
import { getSpeciesConfig, type SpeciesId } from './species.ts';
import { isWearableSeasonallyAvailable, type SeasonalTag } from './seasons.ts';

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
export type WearableId =
  // Species-tailored Lv 1 Signature Costumes (always available, non-seasonal)
  | 'rescue_helmet'
  | 'rescue_collar'
  | 'rescue_visor'
  | 'courier_cap'
  | 'courier_satchel'
  | 'courier_specs'
  | 'sheriff_hat'
  | 'sheriff_bandana'
  | 'sheriff_mask'
  | 'stargazer_beret'
  | 'stargazer_collar'
  | 'stargazer_specs'
  // Universal shared wearables (Bond Lv 2..8)
  | 'cozy_scarf'
  | 'explorer_hat'
  | 'bow_tie'
  | 'golden_crown'
  | 'star_shades'
  | 'superhero_cape'
  | 'wizard_hat'
  | 'aviator_goggles'
  // Seasonal Winter Santa outfit (Lv 1, Dec-Feb / ?winter=1)
  | 'santa_hat'
  | 'santa_cloak'
  | 'santa_beard';
export type WearableSlot = 'hat' | 'neck' | 'face';
export type CostumeSetId =
  | 'rescue_rex'
  | 'sky_courier'
  | 'sheriff_bumpy'
  | 'stargazer_cloud'
  | 'winter_santa';

export interface TrickMeta {
  id: TrickId;
  label: string;
  unlockLevel: BondLevel;
  durationSec: number;
}

export type WearableAnchorBone = 'socket_hat' | 'socket_neck' | 'face_bridge' | 'jaw_beard';

export interface WearableMeta {
  id: WearableId;
  label: string;
  slot: WearableSlot;
  unlockLevel: BondLevel;
  nodeName: string;
  seasonal?: SeasonalTag;
  /** When set, this tailored piece belongs exclusively to one dinosaur species. */
  speciesOnly?: SpeciesId;
  /** Extra Thought Bubble vertical clearance above headBone (meters at scale 1.0) for `slot: 'hat'`. */
  hatClearanceExtraM?: number;
  /** Extra under-furniture crouch height (meters at scale 1.0) for `slot: 'hat'`. */
  crouchHatExtraM?: number;
  /** Extra Entry Showcase framing headroom (meters at scale 1.0) for `slot: 'hat'`. */
  showcaseHatExtraM?: number;
  /** Anatomical mount target (defaults by slot unless overridden, e.g. `jaw_beard` for `santa_beard`). */
  anchorBone?: WearableAnchorBone;
}

export interface CostumeSetMeta {
  id: CostumeSetId;
  label: string;
  shortLabel: string;
  emoji: string;
  hat: WearableId;
  neck: WearableId;
  face: WearableId;
  speciesOnly?: SpeciesId;
  seasonal?: SeasonalTag;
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

export const WEARABLE_CATALOG: readonly WearableMeta[] = [
  // Species-tailored Lv 1 Signature Costumes (always available, non-seasonal)
  // Baby T-Rex — Rescue Rex
  {
    id: 'rescue_helmet',
    label: 'Fire Helmet',
    slot: 'hat',
    unlockLevel: 1,
    nodeName: 'wearable_rescue_helmet',
    speciesOnly: 'rex_baby',
    hatClearanceExtraM: 0.072,
    crouchHatExtraM: 0.068,
    showcaseHatExtraM: 0.065,
  },
  {
    id: 'rescue_collar',
    label: 'Rescue Coat',
    slot: 'neck',
    unlockLevel: 1,
    nodeName: 'wearable_rescue_collar',
    speciesOnly: 'rex_baby',
  },
  {
    id: 'rescue_visor',
    label: 'Rescue Visor',
    slot: 'face',
    unlockLevel: 1,
    nodeName: 'wearable_rescue_visor',
    speciesOnly: 'rex_baby',
  },
  // Mini Pterodactyl — Sky-Mail Courier
  {
    id: 'courier_cap',
    label: 'Mail Cap',
    slot: 'hat',
    unlockLevel: 1,
    nodeName: 'wearable_courier_cap',
    speciesOnly: 'ptero_mini',
    hatClearanceExtraM: 0.042,
    crouchHatExtraM: 0.042,
    showcaseHatExtraM: 0.04,
  },
  {
    id: 'courier_satchel',
    label: 'Mail Pouch',
    slot: 'neck',
    unlockLevel: 1,
    nodeName: 'wearable_courier_satchel',
    speciesOnly: 'ptero_mini',
  },
  {
    id: 'courier_specs',
    label: 'Sky Specs',
    slot: 'face',
    unlockLevel: 1,
    nodeName: 'wearable_courier_specs',
    speciesOnly: 'ptero_mini',
  },
  // Baby Triceratops — Sheriff Bumpy
  {
    id: 'sheriff_hat',
    label: 'Sheriff Hat',
    slot: 'hat',
    unlockLevel: 1,
    nodeName: 'wearable_sheriff_hat',
    speciesOnly: 'trike_baby',
    hatClearanceExtraM: 0.062,
    crouchHatExtraM: 0.062,
    showcaseHatExtraM: 0.06,
  },
  {
    id: 'sheriff_bandana',
    label: 'Ranch Saddle',
    slot: 'neck',
    unlockLevel: 1,
    nodeName: 'wearable_sheriff_bandana',
    speciesOnly: 'trike_baby',
  },
  {
    id: 'sheriff_mask',
    label: 'Ranger Mask',
    slot: 'face',
    unlockLevel: 1,
    nodeName: 'wearable_sheriff_mask',
    speciesOnly: 'trike_baby',
  },
  // Baby Brachiosaurus — Stargazer Cloud
  {
    id: 'stargazer_beret',
    label: 'Star Beret',
    slot: 'hat',
    unlockLevel: 1,
    nodeName: 'wearable_stargazer_beret',
    speciesOnly: 'brachio_baby',
    hatClearanceExtraM: 0.068,
    crouchHatExtraM: 0.064,
    showcaseHatExtraM: 0.06,
  },
  {
    id: 'stargazer_collar',
    label: 'Star Collar',
    slot: 'neck',
    unlockLevel: 1,
    nodeName: 'wearable_stargazer_collar',
    speciesOnly: 'brachio_baby',
  },
  {
    id: 'stargazer_specs',
    label: 'Moon Specs',
    slot: 'face',
    unlockLevel: 1,
    nodeName: 'wearable_stargazer_specs',
    speciesOnly: 'brachio_baby',
  },
  // Universal shared wearables (Bond Lv 2..8 — fixed stable order!)
  { id: 'cozy_scarf', label: 'Cozy Scarf', slot: 'neck', unlockLevel: 2, nodeName: 'wearable_cozy_scarf' },
  {
    id: 'explorer_hat',
    label: 'Explorer Hat',
    slot: 'hat',
    unlockLevel: 3,
    nodeName: 'wearable_explorer_hat',
    hatClearanceExtraM: 0.055,
    crouchHatExtraM: 0.062,
    showcaseHatExtraM: 0.07,
  },
  { id: 'bow_tie', label: 'Bow Tie', slot: 'neck', unlockLevel: 4, nodeName: 'wearable_bow_tie' },
  {
    id: 'golden_crown',
    label: 'Golden Crown',
    slot: 'hat',
    unlockLevel: 5,
    nodeName: 'wearable_golden_crown',
    hatClearanceExtraM: 0.048,
    crouchHatExtraM: 0.054,
    showcaseHatExtraM: 0.05,
  },
  {
    id: 'star_shades',
    label: 'Star Shades',
    slot: 'face',
    unlockLevel: 6,
    nodeName: 'wearable_star_shades',
  },
  {
    id: 'superhero_cape',
    label: 'Hero Cape',
    slot: 'neck',
    unlockLevel: 7,
    nodeName: 'wearable_superhero_cape',
  },
  {
    id: 'wizard_hat',
    label: 'Wizard Hat',
    slot: 'hat',
    unlockLevel: 8,
    nodeName: 'wearable_wizard_hat',
    hatClearanceExtraM: 0.115,
    crouchHatExtraM: 0.132,
    showcaseHatExtraM: 0.13,
  },
  {
    id: 'aviator_goggles',
    label: 'Aviator Goggles',
    slot: 'face',
    unlockLevel: 8,
    nodeName: 'wearable_aviator_goggles',
  },
  // Seasonal Winter Santa set (trailing so Winter toggling causes zero reflow of universal items!)
  {
    id: 'santa_hat',
    label: 'Santa Hat',
    slot: 'hat',
    unlockLevel: 1,
    nodeName: 'wearable_santa_hat',
    seasonal: 'winter',
    hatClearanceExtraM: 0.095,
    crouchHatExtraM: 0.106,
    showcaseHatExtraM: 0.11,
  },
  {
    id: 'santa_cloak',
    label: 'Santa Cloak',
    slot: 'neck',
    unlockLevel: 1,
    nodeName: 'wearable_santa_cloak',
    seasonal: 'winter',
  },
  {
    id: 'santa_beard',
    label: 'Santa Beard',
    slot: 'face',
    unlockLevel: 1,
    nodeName: 'wearable_santa_beard',
    seasonal: 'winter',
    anchorBone: 'jaw_beard',
  },
] as const;

export const WEARABLE_BY_ID: Record<WearableId, WearableMeta> = Object.fromEntries(
  WEARABLE_CATALOG.map((w) => [w.id, w]),
) as Record<WearableId, WearableMeta>;

export function getWearableAnchorBone(meta: WearableMeta): WearableAnchorBone {
  if (meta.anchorBone) return meta.anchorBone;
  switch (meta.slot) {
    case 'hat':
      return 'socket_hat';
    case 'neck':
      return 'socket_neck';
    case 'face':
      return 'face_bridge';
  }
}

export function getWearableHatClearanceM(wearableId: string | null | undefined): number {
  if (!wearableId || !(wearableId in WEARABLE_BY_ID)) return 0;
  return WEARABLE_BY_ID[wearableId as WearableId].hatClearanceExtraM ?? 0;
}

export function getWearableCrouchHatExtraM(wearableId: string | null | undefined): number {
  if (!wearableId || !(wearableId in WEARABLE_BY_ID)) return 0;
  return WEARABLE_BY_ID[wearableId as WearableId].crouchHatExtraM ?? 0;
}

export function getWearableShowcaseHatExtraM(wearableId: string | null | undefined): number {
  if (!wearableId) return 0;
  if (wearableId === 'crown') return WEARABLE_BY_ID.golden_crown.showcaseHatExtraM ?? 0.05;
  if (!(wearableId in WEARABLE_BY_ID)) return 0;
  return WEARABLE_BY_ID[wearableId as WearableId].showcaseHatExtraM ?? 0;
}

export const COSTUME_SETS: readonly CostumeSetMeta[] = [
  {
    id: 'rescue_rex',
    label: 'Rescue Rex',
    shortLabel: 'Rescue',
    emoji: '🚒',
    hat: 'rescue_helmet',
    neck: 'rescue_collar',
    face: 'rescue_visor',
    speciesOnly: 'rex_baby',
  },
  {
    id: 'sky_courier',
    label: 'Sky Courier',
    shortLabel: 'Courier',
    emoji: '✉️',
    hat: 'courier_cap',
    neck: 'courier_satchel',
    face: 'courier_specs',
    speciesOnly: 'ptero_mini',
  },
  {
    id: 'sheriff_bumpy',
    label: 'Sheriff Bumpy',
    shortLabel: 'Sheriff',
    emoji: '🤠',
    hat: 'sheriff_hat',
    neck: 'sheriff_bandana',
    face: 'sheriff_mask',
    speciesOnly: 'trike_baby',
  },
  {
    id: 'stargazer_cloud',
    label: 'Stargazer',
    shortLabel: 'Stargazer',
    emoji: '🔭',
    hat: 'stargazer_beret',
    neck: 'stargazer_collar',
    face: 'stargazer_specs',
    speciesOnly: 'brachio_baby',
  },
  {
    id: 'winter_santa',
    label: 'Santa Set',
    shortLabel: 'Santa',
    emoji: '🎅',
    hat: 'santa_hat',
    neck: 'santa_cloak',
    face: 'santa_beard',
    seasonal: 'winter',
  },
] as const;

export function getSpeciesSignatureWearables(speciesId: SpeciesId): WearableId[] {
  return WEARABLE_CATALOG.filter((w) => w.speciesOnly === speciesId).map((w) => w.id);
}

export function isWearableAvailableForSpecies(
  meta: WearableMeta,
  speciesId: SpeciesId,
  winterActive: boolean,
): boolean {
  if (meta.speciesOnly && meta.speciesOnly !== speciesId) return false;
  return isWearableSeasonallyAvailable(meta.id, winterActive);
}

export function getAvailableCostumeSets(speciesId: SpeciesId, winterActive: boolean): CostumeSetMeta[] {
  return COSTUME_SETS.filter((set) => {
    if (set.speciesOnly && set.speciesOnly !== speciesId) return false;
    if (set.seasonal === 'winter' && !winterActive) return false;
    return true;
  });
}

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

export function getVisibleWearables(winterActive: boolean, speciesId?: SpeciesId): WearableMeta[] {
  return WEARABLE_CATALOG.filter((w) => {
    if (speciesId && w.speciesOnly && w.speciesOnly !== speciesId) return false;
    return isWearableSeasonallyAvailable(w.id, winterActive);
  });
}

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

const LEVEL_UNLOCKS: Record<BondLevel, { tricks: TrickId[]; wearables: WearableId[] }> = {
  1: {
    tricks: ['curious_tilt', 'yawn_stretch', 'shy_peek'],
    wearables: ['santa_hat', 'santa_cloak', 'santa_beard'],
  },
  2: { tricks: ['trick_rawr', 'happy_dance'], wearables: ['cozy_scarf'] },
  3: { tricks: ['trick_spin'], wearables: ['explorer_hat'] },
  4: { tricks: ['trick_highfive'], wearables: ['bow_tie'] },
  5: { tricks: [], wearables: ['golden_crown'] },
  6: { tricks: ['trick_serenade'], wearables: ['star_shades'] },
  7: { tricks: [], wearables: ['superhero_cape'] },
  8: { tricks: [], wearables: ['wizard_hat', 'aviator_goggles'] },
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
  /** Non-null when BP is ready for the next level and waiting for its Guided First-Moment Milestone! */
  pendingMilestone: BondMilestoneMeta | null;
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

function computeGatedBondLevel(profile: PetProfile, requireMilestones: boolean): BondLevel {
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

export function toggleEquipWearable(profile: PetProfile, id: WearableId, winterActive = true): boolean {
  if (!isWearableSeasonallyAvailable(id, winterActive)) return false;
  const meta = WEARABLE_CATALOG.find((w) => w.id === id);
  if (!meta) return false;
  if (meta.speciesOnly && meta.speciesOnly !== profile.speciesId) return false;
  if (!profile.unlockedWearables.includes(id)) return false;

  if (meta.slot === 'hat') {
    profile.equippedHat = profile.equippedHat === id ? null : id;
  } else if (meta.slot === 'face') {
    profile.equippedFace = profile.equippedFace === id ? null : id;
  } else {
    profile.equippedNeck = profile.equippedNeck === id ? null : id;
  }
  return true;
}

export function isCostumeSetEquipped(profile: PetProfile, set: CostumeSetMeta, winterActive = true): boolean {
  if (set.speciesOnly && set.speciesOnly !== profile.speciesId) return false;
  if (set.seasonal === 'winter' && !winterActive) return false;
  return (
    profile.equippedHat === set.hat && profile.equippedNeck === set.neck && profile.equippedFace === set.face
  );
}

/**
 * 1-tap full-costume toggle (equips all 3 tailored pieces at once, or takes all 3 off if already wearing the set).
 */
export function toggleCostumeSet(
  profile: PetProfile,
  setId: CostumeSetId,
  winterActive = true,
): { changed: boolean; equipped: boolean; set: CostumeSetMeta | null } {
  const set = COSTUME_SETS.find((s) => s.id === setId) ?? null;
  if (!set) return { changed: false, equipped: false, set: null };
  if (set.speciesOnly && set.speciesOnly !== profile.speciesId) {
    return { changed: false, equipped: false, set: null };
  }
  if (set.seasonal === 'winter' && !winterActive) {
    return { changed: false, equipped: false, set: null };
  }
  if (
    !profile.unlockedWearables.includes(set.hat) ||
    !profile.unlockedWearables.includes(set.neck) ||
    !profile.unlockedWearables.includes(set.face)
  ) {
    return { changed: false, equipped: false, set: null };
  }
  if (isCostumeSetEquipped(profile, set, winterActive)) {
    profile.equippedHat = null;
    profile.equippedNeck = null;
    profile.equippedFace = null;
    return { changed: true, equipped: false, set };
  }
  profile.equippedHat = set.hat;
  profile.equippedNeck = set.neck;
  profile.equippedFace = set.face;
  return { changed: true, equipped: true, set };
}

/** Instant zero-friction 1-tap clear for all 3 wearable slots. */
export function clearAllWearables(profile: PetProfile): boolean {
  if (!profile.equippedHat && !profile.equippedNeck && !profile.equippedFace) return false;
  profile.equippedHat = null;
  profile.equippedNeck = null;
  profile.equippedFace = null;
  return true;
}

interface OutfitPreset {
  hat: WearableId | null;
  neck: WearableId | null;
  face: WearableId | null;
  primary: WearableId | null;
}

/**
 * One-tap wearable outfit cycle for the Quest 3 Palm-Up 3D Quick Ring.
 * Leads with the dino's tailored 3-slot Signature Costume (and Winter Santa Set in Winter!)
 * followed by curated universal highlights & clean Off step so kids never have to tap 14+ times!
 */
export function cycleUnlockedWearable(profile: PetProfile, winterActive = true): WearableId | null {
  const unlocked = WEARABLE_CATALOG.filter(
    (w) =>
      isWearableAvailableForSpecies(w, profile.speciesId, winterActive) &&
      profile.unlockedWearables.includes(w.id),
  );
  if (unlocked.length === 0) return null;

  const presets: OutfitPreset[] = [];
  const seenKeys = new Set<string>();
  const pushPreset = (p: OutfitPreset): void => {
    const key = `${p.hat ?? ''}|${p.neck ?? ''}|${p.face ?? ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    presets.push(p);
  };

  // 1. Lead with full 3-slot Costume Sets (Species Signature Costume first, then Winter Santa if active!)
  for (const set of getAvailableCostumeSets(profile.speciesId, winterActive)) {
    if (
      profile.unlockedWearables.includes(set.hat) &&
      profile.unlockedWearables.includes(set.neck) &&
      profile.unlockedWearables.includes(set.face)
    ) {
      pushPreset({ hat: set.hat, neck: set.neck, face: set.face, primary: set.hat });
    }
  }

  // 2. Universal unlocked highlights (single & curated combos so cycling stays brisk on Quest 3)
  const universals = unlocked.filter((w) => !w.speciesOnly && !w.seasonal);
  for (const w of universals) {
    pushPreset({
      hat: w.slot === 'hat' ? w.id : null,
      neck: w.slot === 'neck' ? w.id : null,
      face: w.slot === 'face' ? w.id : null,
      primary: w.id,
    });
  }

  const uHats = universals.filter((w) => w.slot === 'hat');
  const uNecks = universals.filter((w) => w.slot === 'neck');
  const uFaces = universals.filter((w) => w.slot === 'face');
  if (uHats.length > 0 && uNecks.length > 0) {
    const topHat = uHats[uHats.length - 1];
    const topNeck = uNecks[uNecks.length - 1];
    const topFace = uFaces.length > 0 ? uFaces[uFaces.length - 1] : null;
    pushPreset({ hat: topHat.id, neck: topNeck.id, face: topFace?.id ?? null, primary: topHat.id });
  }

  // 3. Final clean clear step
  pushPreset({ hat: null, neck: null, face: null, primary: null });

  const effectiveHat =
    profile.equippedHat && isWearableSeasonallyAvailable(profile.equippedHat as WearableId, winterActive)
      ? profile.equippedHat
      : null;
  const effectiveNeck =
    profile.equippedNeck && isWearableSeasonallyAvailable(profile.equippedNeck as WearableId, winterActive)
      ? profile.equippedNeck
      : null;
  const effectiveFace =
    profile.equippedFace && isWearableSeasonallyAvailable(profile.equippedFace as WearableId, winterActive)
      ? profile.equippedFace
      : null;
  const idx = presets.findIndex(
    (p) => p.hat === effectiveHat && p.neck === effectiveNeck && p.face === effectiveFace,
  );
  const next = presets[(idx + 1) % presets.length];
  profile.equippedHat = next.hat;
  profile.equippedNeck = next.neck;
  profile.equippedFace = next.face;
  return next.primary;
}

export function getPetScale(profile: PetProfile): number {
  const cfg = getSpeciesConfig(profile.speciesId);
  return cfg.scaleByBondLevel[profile.bondLevel];
}

export function getDominantMood(moods: MoodScores): PetMood {
  // Give urgent physiological moods (hunger / sleepiness >= 0.70) a gentle tie-break boost
  // so a hungry or sleepy dino is never permanently masked by capped curiosity/playfulness.
  const hungerWeight = moods.hunger + (moods.hunger >= 0.7 ? 0.08 : 0);
  const sleepWeight = moods.sleepiness + (moods.sleepiness >= 0.7 ? 0.09 : 0);
  const candidates: Array<[PetMood, number]> = [
    ['sleepy', sleepWeight],
    ['hungry', hungerWeight],
    ['affectionate', moods.affection],
    ['playful', moods.playfulness],
    ['curious', moods.curiosity],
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
      if (speciesId === 'brachio_baby') return 'food_leaves';
      return 'food_berry';
    case 'playful':
      if (preferBubblesForPlay || speciesId === 'ptero_mini') return 'play_bubbles';
      if (speciesId === 'trike_baby') return 'play_melon';
      if (speciesId === 'brachio_baby') return 'play_ring';
      if (speciesId === 'rex_baby') return 'play_tug_rope';
      return 'play_ball';
    case 'affectionate':
      return 'pet_heart';
    case 'sleepy':
      return 'sleep_moon';
    case 'curious':
      return 'curious_sparkle';
  }
}

export function getThoughtBubbleForDesire(category: BondV3Category, speciesId: SpeciesId): ThoughtBubbleKind {
  switch (category) {
    case 'feed':
      if (speciesId === 'ptero_mini') return 'food_fish';
      if (speciesId === 'trike_baby') return 'food_fern';
      if (speciesId === 'brachio_baby') return 'food_leaves';
      return 'food_berry';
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
      if (speciesId === 'trike_baby') return 'play_melon';
      if (speciesId === 'brachio_baby') return 'play_ring';
      if (speciesId === 'ptero_mini') return 'play_sky_hoops';
      return 'play_tug_rope';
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
  switch (milestoneId) {
    case 'first_play_or_feed':
      return getThoughtBubbleForDesire('feed', speciesId);
    case 'first_trust_touch':
      return speciesId === 'rex_baby' ? 'pet_heart' : 'groom_brush';
    case 'first_signature_triumph':
      if (speciesId === 'trike_baby') return 'play_melon';
      if (speciesId === 'brachio_baby') return 'play_ring';
      if (speciesId === 'ptero_mini') return 'play_hand_perch';
      return 'play_tug_rope';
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
