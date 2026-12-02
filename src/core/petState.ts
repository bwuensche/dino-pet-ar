import { getSpeciesConfig, type SpeciesId } from './species.ts';

export type PetMood = 'curious' | 'playful' | 'hungry' | 'sleepy' | 'affectionate';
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
  { id: 'happy_dance', label: 'Happy Dance', unlockLevel: 2, durationSec: 1.50 },
  { id: 'trick_spin', label: 'Happy Spin', unlockLevel: 3, durationSec: 1.12 },
  { id: 'trick_highfive', label: 'High-Five', unlockLevel: 4, durationSec: 1.20 },
] as const;

export const WEARABLE_CATALOG: readonly WearableMeta[] = [
  { id: 'cozy_scarf', label: 'Cozy Scarf', slot: 'neck', unlockLevel: 2, nodeName: 'wearable_cozy_scarf' },
  { id: 'explorer_hat', label: 'Explorer Hat', slot: 'hat', unlockLevel: 3, nodeName: 'wearable_explorer_hat' },
  { id: 'bow_tie', label: 'Bow Tie', slot: 'neck', unlockLevel: 4, nodeName: 'wearable_bow_tie' },
  { id: 'golden_crown', label: 'Golden Crown', slot: 'hat', unlockLevel: 5, nodeName: 'wearable_golden_crown' },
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
  hatched: boolean;
  bondXp: number;
  bondLevel: BondLevel;
  unlockedTricks: string[];
  unlockedWearables: string[];
  equippedHat: string | null;
  equippedNeck: string | null;
  dominantHand: 'right' | 'left';
  lastSeenIso: string;
}

export const BOND_XP_THRESHOLDS: Record<BondLevel, number> = {
  1: 0,
  2: 100,
  3: 260,
  4: 500,
  5: 850,
};

const LEVEL_UNLOCKS: Record<BondLevel, { tricks: TrickId[]; wearables: WearableId[] }> = {
  1: { tricks: ['curious_tilt', 'yawn_stretch', 'shy_peek'], wearables: [] },
  2: { tricks: ['trick_rawr', 'happy_dance'], wearables: ['cozy_scarf'] },
  3: { tricks: ['trick_spin'], wearables: ['explorer_hat'] },
  4: { tricks: ['trick_highfive'], wearables: ['bow_tie'] },
  5: { tricks: [], wearables: ['golden_crown'] },
};

export function createInitialProfile(
  nowIsoOrSpecies: string = new Date().toISOString(),
  speciesIdOverride?: SpeciesId,
): PetProfile {
  // Backward-compatible signature: createInitialProfile(nowIso) OR createInitialProfile(nowIso, 'ptero_mini')
  const speciesId: SpeciesId = speciesIdOverride ?? 'rex_baby';
  return {
    speciesId,
    hatched: false,
    bondXp: 0,
    bondLevel: 1,
    unlockedTricks: ['curious_tilt', 'yawn_stretch', 'shy_peek'],
    unlockedWearables: [],
    equippedHat: null,
    equippedNeck: null,
    dominantHand: 'right',
    lastSeenIso: nowIsoOrSpecies,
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

export function addBondXp(profile: PetProfile, deltaXp: number): { leveledUp: boolean; newLevel: BondLevel } {
  const prevLevel = profile.bondLevel;
  profile.bondXp = Math.max(0, profile.bondXp + Math.max(0, deltaXp));
  const nextLevel = computeBondLevel(profile.bondXp);
  profile.bondLevel = nextLevel;
  syncUnlocksForLevel(profile);
  return { leveledUp: nextLevel > prevLevel, newLevel: nextLevel };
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

/**
 * One-tap wearable outfit cycle for the Quest 3 Palm-Up 3D Quick Ring (cycles unlocked wearables).
 */
export function cycleUnlockedWearable(profile: PetProfile): WearableId | null {
  const unlocked = WEARABLE_CATALOG.filter((w) => profile.unlockedWearables.includes(w.id));
  if (unlocked.length === 0) return null;

  // Find currently active wearable index and advance to next (or clear all after last)
  const currentId = profile.equippedHat ?? profile.equippedNeck;
  const idx = currentId ? unlocked.findIndex((w) => w.id === currentId) : -1;
  if (idx === unlocked.length - 1) {
    profile.equippedHat = null;
    profile.equippedNeck = null;
    return null;
  }

  const next = unlocked[idx + 1];
  if (next.slot === 'hat') {
    profile.equippedHat = next.id;
  } else {
    profile.equippedNeck = next.id;
  }
  return next.id;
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
export function stepCozyMoods(moods: MoodScores, dt: number, isSleeping: boolean, isActivePlay: boolean): void {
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
