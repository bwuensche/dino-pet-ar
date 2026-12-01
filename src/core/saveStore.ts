import { createInitialProfile, type PetProfile } from './petState.ts';

export const SAVE_STORAGE_KEY = 'ar_dino_pet.save.v1';

export interface SaveEnvelope {
  schemaVersion: 1;
  profile: PetProfile;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function loadPetProfile(storage: StorageLike | null): PetProfile {
  if (!storage) return createInitialProfile();
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return createInitialProfile();
    const parsed = JSON.parse(raw) as Partial<SaveEnvelope>;
    if (parsed.schemaVersion !== 1 || !parsed.profile) {
      return createInitialProfile();
    }
    return {
      ...createInitialProfile(),
      ...parsed.profile,
    };
  } catch {
    return createInitialProfile();
  }
}

export function savePetProfile(storage: StorageLike | null, profile: PetProfile): void {
  if (!storage) return;
  const envelope: SaveEnvelope = {
    schemaVersion: 1,
    profile: {
      ...profile,
      lastSeenIso: new Date().toISOString(),
    },
  };
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore private-browsing quota errors gracefully
  }
}

export function clearPetProfile(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(SAVE_STORAGE_KEY);
  } catch {
    // Ignore gracefully
  }
}
