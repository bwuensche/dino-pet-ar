import {
  createInitialProfile,
  createInitialProfileForSpecies,
  migrateProfileForBondThresholds,
  type PetProfile,
} from '../domain/petState.ts';
import { ALL_SPECIES_IDS, isValidSpeciesId, type SpeciesId } from '../domain/species.ts';

export const SAVE_STORAGE_KEY = 'ar_dino_pet.save.v1';
export const MAX_PLAYER_PROFILES = 6;
export const MAX_PLAYER_NAME_LENGTH = 16;

export type RosterDisplayMode = 'single' | 'custom' | 'all';

export type ProfileAvatarId = 'dino' | 'egg' | 'rainbow' | 'star' | 'rocket' | 'flower' | 'fox' | 'crown';

export interface ProfileAvatarMeta {
  id: ProfileAvatarId;
  emoji: string;
  label: string;
}

export const PROFILE_AVATARS: readonly ProfileAvatarMeta[] = [
  { id: 'dino', emoji: '🦖', label: 'Dino' },
  { id: 'egg', emoji: '🐣', label: 'Hatchling' },
  { id: 'rainbow', emoji: '🌈', label: 'Rainbow' },
  { id: 'star', emoji: '⭐', label: 'Star' },
  { id: 'rocket', emoji: '🚀', label: 'Rocket' },
  { id: 'flower', emoji: '🌸', label: 'Blossom' },
  { id: 'fox', emoji: '🦊', label: 'Fox' },
  { id: 'crown', emoji: '👑', label: 'Crown' },
] as const;

export const PROFILE_COLORS: readonly string[] = [
  '#35a99c', // Lagoon Teal
  '#f0a830', // Sunny Gold
  '#e86a8c', // Berry Pink
  '#4f9be8', // Sky Blue
  '#d4633c', // Sunset Terracotta
  '#56b870', // Mint Leaf
] as const;

export interface PetRosterSave {
  activeSpeciesId: SpeciesId;
  /** Simultaneous multi-pet Playdate room mode ('all' = all hatched, 'custom' = chosen subset, 'single' = solo). */
  displayMode: RosterDisplayMode;
  /** Ordered subset of species invited into the current session when displayMode === 'custom'. */
  playdateMembers?: SpeciesId[];
  profiles: Record<SpeciesId, PetProfile>;
  /** Pairwise Herd Familiarity counts per canonical species pair (e.g. "ptero_mini+rex_baby"). */
  herdFamiliarity?: Record<string, number>;
}

export interface PlayerProfile {
  id: string;
  name: string;
  avatar: ProfileAvatarId;
  colorHex: string;
  createdAtIso: string;
  roster: PetRosterSave;
}

export interface PlayerProfilesSave {
  activeProfileId: string;
  profiles: PlayerProfile[];
}

interface ProfilesSaveEnvelopeV3 {
  schemaVersion: 3;
  activeProfileId: string;
  profiles: PlayerProfile[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function isValidProfileAvatarId(value: unknown): value is ProfileAvatarId {
  return typeof value === 'string' && PROFILE_AVATARS.some((a) => a.id === value);
}

export function getProfileAvatarEmoji(avatar: ProfileAvatarId): string {
  return PROFILE_AVATARS.find((a) => a.id === avatar)?.emoji ?? '🦖';
}

export function sanitizePlayerName(raw: string | null | undefined, fallbackName = 'Player 1'): string {
  if (typeof raw !== 'string') return fallbackName;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return fallbackName;
  return Array.from(cleaned).slice(0, MAX_PLAYER_NAME_LENGTH).join('');
}

function sanitizeProfileColor(raw: unknown, index = 0): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  return PROFILE_COLORS[index % PROFILE_COLORS.length] ?? '#35a99c';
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
    herdFamiliarity: {},
  };
}

function sanitizePlaydateMembers(raw: unknown): SpeciesId[] {
  if (!Array.isArray(raw)) return [];
  const out: SpeciesId[] = [];
  for (const item of raw) {
    if (isValidSpeciesId(item) && !out.includes(item)) {
      out.push(item);
    }
  }
  return out;
}

function normalizeDisplayMode(raw: unknown): RosterDisplayMode {
  if (raw === 'all' || raw === 'custom') return raw;
  return 'single';
}

function normalizeRoster(raw: Partial<PetRosterSave> | null | undefined, nowIso: string): PetRosterSave {
  const activeSpeciesId: SpeciesId = isValidSpeciesId(raw?.activeSpeciesId)
    ? raw.activeSpeciesId
    : 'rex_baby';
  const displayMode: RosterDisplayMode = normalizeDisplayMode(raw?.displayMode);
  const playdateMembers = sanitizePlaydateMembers(raw?.playdateMembers);
  const profiles = {} as Record<SpeciesId, PetProfile>;
  for (const sid of ALL_SPECIES_IDS) {
    const saved = raw?.profiles?.[sid];
    const initial = createInitialProfileForSpecies(sid, nowIso);
    const merged: PetProfile = {
      ...initial,
      ...saved,
      speciesId: sid,
      // Keep bondV3 undefined when migrating legacy saves so v2 -> v3 migration runs cleanly!
      bondV3: saved?.bondV3 as PetProfile['bondV3'],
    };
    migrateProfileForBondThresholds(merged);
    profiles[sid] = merged;
  }
  const herdFamiliarity: Record<string, number> = {};
  if (raw?.herdFamiliarity && typeof raw.herdFamiliarity === 'object') {
    for (const [key, val] of Object.entries(raw.herdFamiliarity)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        herdFamiliarity[key] = Math.floor(val);
      }
    }
  }
  return {
    activeSpeciesId,
    displayMode,
    playdateMembers,
    profiles,
    herdFamiliarity,
  } satisfies Required<PetRosterSave>;
}

export function createDefaultPlayerProfile(
  options?: {
    id?: string;
    name?: string;
    avatar?: ProfileAvatarId;
    colorHex?: string;
    roster?: PetRosterSave;
    nowIso?: string;
  },
  index = 0,
): PlayerProfile {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const fallbackName = `Player ${index + 1}`;
  return {
    id: options?.id?.trim() || `kid_${index + 1}`,
    name: sanitizePlayerName(options?.name, fallbackName),
    avatar: isValidProfileAvatarId(options?.avatar)
      ? options.avatar
      : (PROFILE_AVATARS[index % PROFILE_AVATARS.length]?.id ?? 'dino'),
    colorHex: sanitizeProfileColor(options?.colorHex, index),
    createdAtIso: nowIso,
    roster: options?.roster
      ? normalizeRoster(options.roster, nowIso)
      : createInitialRoster('rex_baby', nowIso),
  };
}

export function createInitialPlayerProfiles(nowIso = new Date().toISOString()): PlayerProfilesSave {
  const first = createDefaultPlayerProfile({ id: 'kid_1', name: 'Player 1', nowIso }, 0);
  return {
    activeProfileId: first.id,
    profiles: [first],
  };
}

export function getActivePlayerProfile(state: PlayerProfilesSave): PlayerProfile {
  const found = state.profiles.find((p) => p.id === state.activeProfileId);
  if (found) return found;
  if (state.profiles.length > 0) {
    state.activeProfileId = state.profiles[0].id;
    return state.profiles[0];
  }
  const fallback = createDefaultPlayerProfile({ id: 'kid_1', name: 'Player 1' }, 0);
  state.profiles = [fallback];
  state.activeProfileId = fallback.id;
  return fallback;
}

function generateNextProfileId(existing: readonly PlayerProfile[]): string {
  const used = new Set(existing.map((p) => p.id));
  for (let i = 1; i <= 99; i++) {
    const candidate = `kid_${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `kid_${Date.now()}`;
}

export function createPlayerProfile(
  state: PlayerProfilesSave,
  input: {
    name?: string;
    avatar?: ProfileAvatarId;
    colorHex?: string;
    nowIso?: string;
  } = {},
): PlayerProfile | null {
  if (state.profiles.length >= MAX_PLAYER_PROFILES) return null;
  const idx = state.profiles.length;
  const nowIso = input.nowIso ?? new Date().toISOString();
  const profile = createDefaultPlayerProfile(
    {
      id: generateNextProfileId(state.profiles),
      name: sanitizePlayerName(input.name, `Player ${idx + 1}`),
      avatar: input.avatar,
      colorHex: input.colorHex,
      nowIso,
    },
    idx,
  );
  state.profiles.push(profile);
  state.activeProfileId = profile.id;
  return profile;
}

export function updatePlayerProfile(
  state: PlayerProfilesSave,
  profileId: string,
  patch: {
    name?: string;
    avatar?: ProfileAvatarId;
    colorHex?: string;
  },
): PlayerProfile | null {
  const idx = state.profiles.findIndex((p) => p.id === profileId);
  if (idx === -1) return null;
  const target = state.profiles[idx];
  if (patch.name !== undefined) {
    target.name = sanitizePlayerName(patch.name, target.name);
  }
  if (patch.avatar !== undefined && isValidProfileAvatarId(patch.avatar)) {
    target.avatar = patch.avatar;
  }
  if (patch.colorHex !== undefined) {
    target.colorHex = sanitizeProfileColor(patch.colorHex, idx);
  }
  return target;
}

export function setActivePlayerProfile(state: PlayerProfilesSave, profileId: string): PlayerProfile | null {
  const target = state.profiles.find((p) => p.id === profileId);
  if (!target) return null;
  state.activeProfileId = target.id;
  return target;
}

/**
 * Deletes a kid profile if at least one other profile remains.
 * Returns false if deletion was refused (unknown id or last remaining profile).
 */
export function deletePlayerProfile(state: PlayerProfilesSave, profileId: string): boolean {
  if (state.profiles.length <= 1) return false;
  const idx = state.profiles.findIndex((p) => p.id === profileId);
  if (idx === -1) return false;
  state.profiles.splice(idx, 1);
  if (state.activeProfileId === profileId) {
    const nextIdx = Math.min(idx, state.profiles.length - 1);
    state.activeProfileId = state.profiles[nextIdx].id;
  }
  return true;
}

/**
 * Loads all kid profiles (schemaVersion 3), transparently migrating legacy v1 (single pet)
 * and v2 (single multi-species roster) saves into Profile #1 with zero progress loss!
 */
export function loadPlayerProfiles(
  storage: StorageLike | null,
  nowIso = new Date().toISOString(),
): PlayerProfilesSave {
  const fallback = createInitialPlayerProfiles(nowIso);
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as {
      schemaVersion?: number;
      activeProfileId?: string;
      profiles?: Array<Partial<PlayerProfile>>;
      profile?: Partial<PetProfile>;
      roster?: Partial<PetRosterSave>;
    };

    if (parsed.schemaVersion === 3 && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
      const seenIds = new Set<string>();
      const normalized: PlayerProfile[] = [];
      const limit = Math.min(parsed.profiles.length, MAX_PLAYER_PROFILES);
      for (let i = 0; i < limit; i++) {
        const entry = parsed.profiles[i];
        const rawId = typeof entry?.id === 'string' && entry.id.trim() ? entry.id.trim() : `kid_${i + 1}`;
        const safeId = seenIds.has(rawId) ? generateNextProfileId(normalized) : rawId;
        seenIds.add(safeId);
        normalized.push({
          id: safeId,
          name: sanitizePlayerName(entry?.name, `Player ${i + 1}`),
          avatar: isValidProfileAvatarId(entry?.avatar)
            ? entry.avatar
            : (PROFILE_AVATARS[i % PROFILE_AVATARS.length]?.id ?? 'dino'),
          colorHex: sanitizeProfileColor(entry?.colorHex, i),
          createdAtIso: typeof entry?.createdAtIso === 'string' ? entry.createdAtIso : nowIso,
          roster: normalizeRoster(entry?.roster, nowIso),
        });
      }
      const activeProfileId =
        typeof parsed.activeProfileId === 'string' && normalized.some((p) => p.id === parsed.activeProfileId)
          ? parsed.activeProfileId
          : normalized[0].id;
      return { activeProfileId, profiles: normalized };
    }

    if (parsed.schemaVersion === 2 && parsed.roster) {
      const migratedRoster = normalizeRoster(parsed.roster, nowIso);
      const first = createDefaultPlayerProfile(
        {
          id: 'kid_1',
          name: 'Player 1',
          avatar: 'dino',
          colorHex: PROFILE_COLORS[0],
          roster: migratedRoster,
          nowIso,
        },
        0,
      );
      return { activeProfileId: first.id, profiles: [first] };
    }

    if (parsed.schemaVersion === 1 && parsed.profile) {
      const sid: SpeciesId = isValidSpeciesId(parsed.profile.speciesId)
        ? parsed.profile.speciesId
        : 'rex_baby';
      const migratedRoster = createInitialRoster(sid, nowIso);
      const merged: PetProfile = {
        ...createInitialProfileForSpecies(sid, nowIso),
        ...parsed.profile,
        speciesId: sid,
      };
      migrateProfileForBondThresholds(merged);
      migratedRoster.profiles[sid] = merged;
      const first = createDefaultPlayerProfile(
        {
          id: 'kid_1',
          name: 'Player 1',
          avatar: 'dino',
          colorHex: PROFILE_COLORS[0],
          roster: migratedRoster,
          nowIso,
        },
        0,
      );
      return { activeProfileId: first.id, profiles: [first] };
    }

    return fallback;
  } catch {
    return fallback;
  }
}

export function savePlayerProfiles(storage: StorageLike | null, state: PlayerProfilesSave): void {
  if (!storage) return;
  const nowIso = new Date().toISOString();
  const active = getActivePlayerProfile(state);
  const profiles: PlayerProfile[] = state.profiles.slice(0, MAX_PLAYER_PROFILES).map((p, idx) => {
    const isActive = p.id === active.id;
    const normalizedProfiles = {} as Record<SpeciesId, PetProfile>;
    for (const sid of ALL_SPECIES_IDS) {
      const pet = p.roster.profiles[sid] ?? createInitialProfileForSpecies(sid, nowIso);
      normalizedProfiles[sid] = {
        ...pet,
        speciesId: sid,
        lastSeenIso: isActive && sid === p.roster.activeSpeciesId ? nowIso : pet.lastSeenIso,
      };
    }
    return {
      id: p.id,
      name: sanitizePlayerName(p.name, `Player ${idx + 1}`),
      avatar: isValidProfileAvatarId(p.avatar) ? p.avatar : 'dino',
      colorHex: sanitizeProfileColor(p.colorHex, idx),
      createdAtIso: p.createdAtIso || nowIso,
      roster: {
        activeSpeciesId: isValidSpeciesId(p.roster.activeSpeciesId) ? p.roster.activeSpeciesId : 'rex_baby',
        displayMode: normalizeDisplayMode(p.roster.displayMode),
        playdateMembers: sanitizePlaydateMembers(p.roster.playdateMembers),
        profiles: normalizedProfiles,
        herdFamiliarity: p.roster.herdFamiliarity ? { ...p.roster.herdFamiliarity } : {},
      } satisfies Required<PetRosterSave>,
    };
  });

  const envelope: ProfilesSaveEnvelopeV3 = {
    schemaVersion: 3,
    activeProfileId: active.id,
    profiles,
  };
  try {
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore private-browsing quota errors gracefully
  }
}

/**
 * Loads the active kid's multi-species roster (transparently migrating v1/v2 → v3).
 */
export function loadPetRoster(storage: StorageLike | null): PetRosterSave {
  const all = loadPlayerProfiles(storage);
  return getActivePlayerProfile(all).roster;
}

/**
 * Persists the active kid's multi-species roster while keeping sibling profiles untouched.
 */
export function savePetRoster(storage: StorageLike | null, roster: PetRosterSave): void {
  if (!storage) return;
  const all = loadPlayerProfiles(storage);
  const active = getActivePlayerProfile(all);
  active.roster = roster;
  savePlayerProfiles(storage, all);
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
