import type { BondLevel } from './bondingV3.ts';
import type { SeasonalTag } from './seasons.ts';
import type { SpeciesId } from './species.ts';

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

/** Structural slice of `PetProfile` used by wearable equip/toggle/cycle logic (zero cycle with `petState.ts`). */
export interface WearableProfileSlice {
  speciesId: SpeciesId;
  unlockedWearables: string[];
  equippedHat: string | null;
  equippedNeck: string | null;
  equippedFace: string | null;
}

export interface EffectiveOutfit {
  hat: WearableId | null;
  neck: WearableId | null;
  face: WearableId | null;
}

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

export const WEARABLE_BY_ID: Record<WearableId, WearableMeta> = Object.assign(
  Object.create(null) as Record<WearableId, WearableMeta>,
  Object.fromEntries(WEARABLE_CATALOG.map((w) => [w.id, w])),
);

export function isValidWearableId(wearableId: string | null | undefined): wearableId is WearableId {
  return typeof wearableId === 'string' && Object.hasOwn(WEARABLE_BY_ID, wearableId);
}

function getWearableMeta(wearableId: string | null | undefined): WearableMeta | undefined {
  return isValidWearableId(wearableId) ? WEARABLE_BY_ID[wearableId] : undefined;
}

export function isSantaWearable(wearableId: string | null | undefined): boolean {
  return getWearableMeta(wearableId)?.seasonal === 'winter';
}

export function isWearableSeasonallyAvailable(wearableId: string, winterActive: boolean): boolean {
  if (isSantaWearable(wearableId)) return winterActive;
  return true;
}

/**
 * Non-destructively hides seasonal wearables (e.g. Winter Santa set) outside their active season
 * while preserving the player's saved outfit preferences until next winter!
 */
export function getEffectiveEquippedWearable(
  equipped: string | null | undefined,
  winterActive: boolean,
): WearableId | null {
  const meta = getWearableMeta(equipped);
  if (!meta) return null;
  if (meta.seasonal === 'winter' && !winterActive) return null;
  return meta.id;
}

export function getEffectiveOutfit(
  profile: Pick<WearableProfileSlice, 'equippedHat' | 'equippedNeck' | 'equippedFace'>,
  winterActive: boolean,
): EffectiveOutfit {
  return {
    hat: getEffectiveEquippedWearable(profile.equippedHat, winterActive),
    neck: getEffectiveEquippedWearable(profile.equippedNeck, winterActive),
    face: getEffectiveEquippedWearable(profile.equippedFace, winterActive),
  };
}

export function hasEffectiveSantaWearable(
  profile: Pick<WearableProfileSlice, 'equippedHat' | 'equippedNeck' | 'equippedFace'>,
  winterActive: boolean,
): boolean {
  if (!winterActive) return false;
  const outfit = getEffectiveOutfit(profile, winterActive);
  return isSantaWearable(outfit.hat) || isSantaWearable(outfit.neck) || isSantaWearable(outfit.face);
}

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
  return getWearableMeta(wearableId)?.hatClearanceExtraM ?? 0;
}

export function getWearableCrouchHatExtraM(wearableId: string | null | undefined): number {
  return getWearableMeta(wearableId)?.crouchHatExtraM ?? 0;
}

export function getWearableShowcaseHatExtraM(wearableId: string | null | undefined): number {
  if (!wearableId) return 0;
  if (wearableId === 'crown') return WEARABLE_BY_ID.golden_crown.showcaseHatExtraM ?? 0.05;
  return getWearableMeta(wearableId)?.showcaseHatExtraM ?? 0;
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

export function getVisibleWearables(winterActive: boolean, speciesId?: SpeciesId): WearableMeta[] {
  return WEARABLE_CATALOG.filter((w) => {
    if (speciesId && w.speciesOnly && w.speciesOnly !== speciesId) return false;
    return isWearableSeasonallyAvailable(w.id, winterActive);
  });
}

export function toggleEquipWearable(
  profile: WearableProfileSlice,
  id: WearableId,
  winterActive = true,
): boolean {
  if (!isWearableSeasonallyAvailable(id, winterActive)) return false;
  const meta = getWearableMeta(id);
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

export function isCostumeSetEquipped(
  profile: WearableProfileSlice,
  set: CostumeSetMeta,
  winterActive = true,
): boolean {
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
  profile: WearableProfileSlice,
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
export function clearAllWearables(profile: WearableProfileSlice): boolean {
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
export function cycleUnlockedWearable(profile: WearableProfileSlice, winterActive = true): WearableId | null {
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

  const effective = getEffectiveOutfit(profile, winterActive);
  const idx = presets.findIndex(
    (p) => p.hat === effective.hat && p.neck === effective.neck && p.face === effective.face,
  );
  const next = presets[(idx + 1) % presets.length];
  profile.equippedHat = next.hat;
  profile.equippedNeck = next.neck;
  profile.equippedFace = next.face;
  return next.primary;
}
