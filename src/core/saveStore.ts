import {
  createInitialProfile,
  createInitialProfileForSpecies,
  migrateProfileForBondThresholds,
  type PetProfile,
} from './petState.ts';
import { ALL_SPECIES_IDS, isValidSpeciesId, type SpeciesId } from './species.ts';

export const SAVE_STORAGE_KEY = 'ar_dino_pet.save.v1';

export type RosterDisplayMode = 'single' | 'all';

export interface PetRosterSave {
  activeSpeciesId: SpeciesId;
  /** Ready for future "Show All Dinos" multi-pet room mode. */
  displayMode: RosterDisplayMode;
  profiles: Record<SpeciesId, PetProfile>;
}

interface RosterSaveEnvelopeV2 {
  schemaVersion: 2;
  roster: PetRosterSave;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createInitialRoster(
  activeSpeciesId: SpeciesId = 'rex_baby',
  nowIso = new Date().toISOString(),
): PetRosterSave {
  const profiles = {} as Record<SpeciesId, PetProfile>;
  for (const sid of ALL_SPECIES_IDS) {
    profiles[sid] = createInitialProfileForSpecies(sid, nowIso);
  }
  return {
    activeSpeciesId,
    displayMode: 'single',
    profiles,
  };
}

/**
 * Loads the multi-species roster (v2), transparently migrating legacy single-pet v1 saves
 * so existing players never lose their Lagoon Teal Baby T-Rex progress!
 */
export function loadPetRoster(storage: StorageLike | null): PetRosterSave {
  const fallback = createInitialRoster();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as {
      schemaVersion?: number;
      profile?: Partial<PetProfile>;
      roster?: Partial<PetRosterSave>;
    };

    if (parsed.schemaVersion === 2 && parsed.roster) {
      const activeSpeciesId: SpeciesId = isValidSpeciesId(parsed.roster.activeSpeciesId)
        ? parsed.roster.activeSpeciesId
        : 'rex_baby';
      const displayMode: RosterDisplayMode = parsed.roster.displayMode === 'all' ? 'all' : 'single';
      const profiles = {} as Record<SpeciesId, PetProfile>;
      for (const sid of ALL_SPECIES_IDS) {
        const saved = parsed.roster.profiles?.[sid];
        const merged: PetProfile = {
          ...createInitialProfileForSpecies(sid),
          ...saved,
          speciesId: sid,
        };
        migrateProfileForBondThresholds(merged);
        profiles[sid] = merged;
      }
      return { activeSpeciesId, displayMode, profiles };
    }

    if (parsed.schemaVersion === 1 && parsed.profile) {
      const sid: SpeciesId = isValidSpeciesId(parsed.profile.speciesId)
        ? parsed.profile.speciesId
        : 'rex_baby';
      const migrated = createInitialRoster(sid);
      const merged: PetProfile = {
        ...createInitialProfileForSpecies(sid),
        ...parsed.profile,
        speciesId: sid,
      };
      migrateProfileForBondThresholds(merged);
      migrated.profiles[sid] = merged;
      return migrated;
    }

    return fallback;
  } catch {
    return fallback;
  }
}

export function savePetRoster(storage: StorageLike | null, roster: PetRosterSave): void {
  if (!storage) return;
  const nowIso = new Date().toISOString();
  const profiles = {} as Record<SpeciesId, PetProfile>;
  for (const sid of ALL_SPECIES_IDS) {
    const p = roster.profiles[sid] ?? createInitialProfileForSpecies(sid, nowIso);
    profiles[sid] = {
      ...p,
      speciesId: sid,
      lastSeenIso: sid === roster.activeSpeciesId ? nowIso : p.lastSeenIso,
    };
  }
  const envelope: RosterSaveEnvelopeV2 = {
    schemaVersion: 2,
    roster: {
      activeSpeciesId: roster.activeSpeciesId,
      displayMode: roster.displayMode,
      profiles,
    },
  };
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore private-browsing quota errors gracefully
  }
}

/**
 * Convenience helpers preserved for backward compatibility with single-profile callers & tests.
 */
export function loadPetProfile(storage: StorageLike | null): PetProfile {
  const roster = loadPetRoster(storage);
  return roster.profiles[roster.activeSpeciesId] ?? createInitialProfile();
}

export function savePetProfile(storage: StorageLike | null, profile: PetProfile): void {
  if (!storage) return;
  const roster = loadPetRoster(storage);
  const sid: SpeciesId = isValidSpeciesId(profile.speciesId) ? profile.speciesId : 'rex_baby';
  roster.activeSpeciesId = sid;
  roster.profiles[sid] = {
    ...profile,
    speciesId: sid,
  };
  savePetRoster(storage, roster);
}

export function clearPetProfile(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore gracefully
  }
}
