import { getHerdFamiliarityTier, getHerdPairKey, type HerdFamiliarityTier } from '../domain/bondingV3.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from '../domain/species.ts';
import type { PetRosterSave } from '../persistence/saveStore.ts';

export interface PlaydateSelectionState {
  mode: 'single' | 'custom' | 'all';
  activeIds: SpeciesId[];
  hatchedIds: SpeciesId[];
  leadId: SpeciesId;
  isMulti: boolean;
}

/**
 * Returns every species in the roster whose egg has been hatched.
 */
export function getHatchedSpeciesIds(roster: PetRosterSave): SpeciesId[] {
  const out: SpeciesId[] = [];
  for (const sid of ALL_SPECIES_IDS) {
    if (roster.profiles[sid]?.hatched) {
      out.push(sid);
    }
  }
  return out;
}

/**
 * Records a synchronized Co-op Playdate moment between two species, advancing Pairwise Herd Familiarity
 * (0-2 Curious Playmates -> 3-6 Best Buddies -> 7+ Pack Family) without passive solo XP farming!
 */
export function recordHerdCoopMoment(
  roster: PetRosterSave,
  a: SpeciesId,
  b: SpeciesId,
): { pairKey: string; count: number; tier: HerdFamiliarityTier; tierUp: boolean } {
  if (a === b) {
    return { pairKey: getHerdPairKey(a, b), count: 0, tier: 'curious_playmates', tierUp: false };
  }
  if (!roster.herdFamiliarity) {
    roster.herdFamiliarity = {};
  }
  const pairKey = getHerdPairKey(a, b);
  const prev = roster.herdFamiliarity[pairKey] ?? 0;
  const prevTier = getHerdFamiliarityTier(prev);
  const next = prev + 1;
  roster.herdFamiliarity[pairKey] = next;
  const nextTier = getHerdFamiliarityTier(next);
  return { pairKey, count: next, tier: nextTier, tierUp: nextTier !== prevTier };
}

export function getHerdFamiliarityBetween(
  roster: PetRosterSave,
  a: SpeciesId,
  b: SpeciesId,
): { count: number; tier: HerdFamiliarityTier } {
  const count = roster.herdFamiliarity?.[getHerdPairKey(a, b)] ?? 0;
  return { count, tier: getHerdFamiliarityTier(count) };
}

/** Playdate Mode requires at least 2 hatched companions so dinos can actually play together! */
export function canActivatePlaydate(roster: PetRosterSave): boolean {
  return getHatchedSpeciesIds(roster).length >= 2;
}

/**
 * Resolves which species should be live in the room right now:
 * - Single Mode (or if the currently selected species is still an unhatched egg): [activeSpeciesId]
 * - Playdate 'all' Mode (>= 2 hatched dinos): all hatched species!
 * - Playdate 'custom' Mode: chosen hatched subset (always including activeSpeciesId when hatched).
 */
export function getActiveCompanionIds(roster: PetRosterSave): SpeciesId[] {
  const activeProfile = roster.profiles[roster.activeSpeciesId];
  if (roster.displayMode === 'single' || !activeProfile?.hatched) {
    return [roster.activeSpeciesId];
  }
  const hatched = getHatchedSpeciesIds(roster);
  if (hatched.length < 2) {
    return [roster.activeSpeciesId];
  }
  if (roster.displayMode === 'all') {
    return hatched;
  }
  // Custom subset: keep canonical species order, validate hatched, and guarantee lead is included
  const requested = new Set<SpeciesId>(roster.playdateMembers ?? []);
  requested.add(roster.activeSpeciesId);
  const chosen = hatched.filter((sid) => requested.has(sid));
  if (chosen.length < 2) {
    return [roster.activeSpeciesId];
  }
  return chosen;
}

export function getPlaydateSelectionState(roster: PetRosterSave): PlaydateSelectionState {
  const hatchedIds = getHatchedSpeciesIds(roster);
  const activeIds = getActiveCompanionIds(roster);
  const isMulti = activeIds.length >= 2;
  const mode: 'single' | 'custom' | 'all' = !isMulti
    ? 'single'
    : activeIds.length >= hatchedIds.length
      ? 'all'
      : 'custom';
  return {
    mode,
    activeIds,
    hatchedIds,
    leadId: roster.activeSpeciesId,
    isMulti,
  };
}

/**
 * Invites or dismisses a single hatched dino in the current Playdate session!
 * - Never dismisses the last remaining companion in the room.
 * - Automatically shifts `activeSpeciesId` if the current Lead Dino is dismissed.
 * - Automatically collapses to `displayMode: 'single'` at 1 dino or `'all'` when all hatched are active.
 */
export function togglePlaydateMember(
  roster: PetRosterSave,
  speciesId: SpeciesId,
): {
  changed: boolean;
  invited: SpeciesId | null;
  removed: SpeciesId | null;
  activeIds: SpeciesId[];
} {
  if (!roster.profiles[speciesId]?.hatched) {
    return { changed: false, invited: null, removed: null, activeIds: getActiveCompanionIds(roster) };
  }
  const hatched = getHatchedSpeciesIds(roster);
  const current = getActiveCompanionIds(roster).filter((sid) => roster.profiles[sid]?.hatched);
  const isCurrentlyIn = current.includes(speciesId);

  if (isCurrentlyIn) {
    if (current.length <= 1) {
      return { changed: false, invited: null, removed: null, activeIds: current };
    }
    const next = current.filter((sid) => sid !== speciesId);
    if (roster.activeSpeciesId === speciesId) {
      roster.activeSpeciesId = next[0];
    }
    roster.playdateMembers = next;
    roster.displayMode = next.length <= 1 ? 'single' : next.length >= hatched.length ? 'all' : 'custom';
    return { changed: true, invited: null, removed: speciesId, activeIds: getActiveCompanionIds(roster) };
  }

  // Inviting a hatched friend into the session!
  const nextSet = new Set<SpeciesId>(current);
  if (!roster.profiles[roster.activeSpeciesId]?.hatched && hatched.length > 0) {
    roster.activeSpeciesId = speciesId;
  }
  nextSet.add(speciesId);
  const next = hatched.filter((sid) => nextSet.has(sid));
  roster.playdateMembers = next;
  roster.displayMode = next.length <= 1 ? 'single' : next.length >= hatched.length ? 'all' : 'custom';
  return { changed: true, invited: speciesId, removed: null, activeIds: getActiveCompanionIds(roster) };
}

export function setPlaydateAll(roster: PetRosterSave): SpeciesId[] {
  const hatched = getHatchedSpeciesIds(roster);
  if (hatched.length < 2) {
    roster.displayMode = 'single';
    roster.playdateMembers = [roster.activeSpeciesId];
    return getActiveCompanionIds(roster);
  }
  if (!roster.profiles[roster.activeSpeciesId]?.hatched) {
    roster.activeSpeciesId = hatched[0];
  }
  roster.displayMode = 'all';
  roster.playdateMembers = [...hatched];
  return getActiveCompanionIds(roster);
}

export function setPlaydateSolo(roster: PetRosterSave, speciesId?: SpeciesId): SpeciesId[] {
  if (speciesId && roster.profiles[speciesId]) {
    roster.activeSpeciesId = speciesId;
  }
  roster.displayMode = 'single';
  roster.playdateMembers = [roster.activeSpeciesId];
  return getActiveCompanionIds(roster);
}
