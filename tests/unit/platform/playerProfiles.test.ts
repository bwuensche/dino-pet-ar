import { describe, expect, it } from 'vitest';
import { getPetDisplayName, sanitizePetNickname } from '../../../src/core/domain/petState.ts';
import {
  clearPlayerProfiles,
  createInitialPlayerProfiles,
  createPlayerProfile,
  deletePlayerProfile,
  getActivePlayerProfile,
  loadPlayerProfiles,
  MAX_PLAYER_PROFILES,
  SAVE_STORAGE_KEY,
  savePlayerProfiles,
  setActivePlayerProfile,
  updatePlayerProfile,
  type StorageLike,
} from '../../../src/core/persistence/saveStore.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Kid Profiles & Custom Dino Nicknames (schemaVersion 3)', () => {
  it('losslessly migrates legacy v1 single-pet saves into Profile #1', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        profile: {
          speciesId: 'rex_baby',
          hatched: true,
          bondXp: 610,
          bondLevel: 3,
          equippedHat: 'explorer_hat',
        },
      }),
    );

    const state = loadPlayerProfiles(storage);
    expect(state.profiles).toHaveLength(1);
    const first = getActivePlayerProfile(state);
    expect(first.name).toBe('Player 1');
    expect(first.roster.activeSpeciesId).toBe('rex_baby');
    expect(first.roster.profiles.rex_baby.hatched).toBe(true);
    expect(first.roster.profiles.rex_baby.bondLevel).toBe(3);
    expect(first.roster.profiles.rex_baby.equippedHat).toBe('explorer_hat');
    expect(first.roster.profiles.ptero_mini.hatched).toBe(false);
  });

  it('losslessly migrates v2 multi-species roster saves into Profile #1', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        roster: {
          activeSpeciesId: 'ptero_mini',
          displayMode: 'all',
          profiles: {
            rex_baby: { hatched: true, bondXp: 200, bondLevel: 2 },
            ptero_mini: { hatched: true, bondXp: 1300, bondLevel: 4, equippedNeck: 'bow_tie' },
          },
        },
      }),
    );

    const state = loadPlayerProfiles(storage);
    const active = getActivePlayerProfile(state);
    expect(active.roster.activeSpeciesId).toBe('ptero_mini');
    expect(active.roster.displayMode).toBe('all');
    expect(active.roster.profiles.ptero_mini.bondLevel).toBe(4);
    expect(active.roster.profiles.ptero_mini.equippedNeck).toBe('bow_tie');
    expect(active.roster.profiles.rex_baby.hatched).toBe(true);
  });

  it('isolates 3-dino rosters across sibling kid profiles and persists cleanly', () => {
    const storage = createMemoryStorage();
    const state = createInitialPlayerProfiles('2026-12-03T12:00:00.000Z');
    updatePlayerProfile(state, state.activeProfileId, {
      name: 'Mia',
      avatar: 'rainbow',
      colorHex: '#e86a8c',
    });
    const mia = getActivePlayerProfile(state);
    mia.roster.profiles.rex_baby.hatched = true;
    mia.roster.profiles.rex_baby.bondXp = 580;
    mia.roster.profiles.rex_baby.bondLevel = 3;
    mia.roster.profiles.rex_baby.nickname = 'Chompy';

    const leo = createPlayerProfile(state, { name: 'Leo', avatar: 'rocket', colorHex: '#4f9be8' });
    expect(leo).not.toBeNull();
    expect(state.activeProfileId).toBe(leo!.id);
    leo!.roster.activeSpeciesId = 'trike_baby';
    leo!.roster.profiles.trike_baby.hatched = true;
    leo!.roster.profiles.trike_baby.nickname = 'Bumpy';

    savePlayerProfiles(storage, state);

    const reloaded = loadPlayerProfiles(storage);
    expect(reloaded.profiles).toHaveLength(2);
    expect(getActivePlayerProfile(reloaded).name).toBe('Leo');
    expect(getActivePlayerProfile(reloaded).roster.profiles.rex_baby.hatched).toBe(false);
    expect(getActivePlayerProfile(reloaded).roster.profiles.trike_baby.nickname).toBe('Bumpy');

    // Saving active kid (Leo) keeps sibling profile (Mia) completely intact
    const leoRoster = getActivePlayerProfile(reloaded).roster;
    leoRoster.profiles.ptero_mini.hatched = true;
    savePlayerProfiles(storage, reloaded);

    const afterRosterSave = loadPlayerProfiles(storage);
    const miaReloaded = afterRosterSave.profiles.find((p) => p.name === 'Mia');
    expect(miaReloaded?.roster.profiles.rex_baby.nickname).toBe('Chompy');
    expect(miaReloaded?.roster.profiles.rex_baby.bondLevel).toBe(3);
    expect(miaReloaded?.roster.profiles.ptero_mini.hatched).toBe(false);

    // clearPlayerProfiles wipes persisted profiles cleanly
    clearPlayerProfiles(storage);
    const cleared = loadPlayerProfiles(storage);
    expect(cleared.profiles).toHaveLength(1);
    expect(getActivePlayerProfile(cleared).name).toBe('Player 1');
  });

  it('enforces max 6 profiles, auto-names blank names, and refuses deleting the last profile', () => {
    const state = createInitialPlayerProfiles();
    expect(deletePlayerProfile(state, state.activeProfileId)).toBe(false);

    for (let i = 2; i <= MAX_PLAYER_PROFILES; i++) {
      const created = createPlayerProfile(state, { name: '   ' });
      expect(created).not.toBeNull();
      expect(created!.name).toBe(`Player ${i}`);
    }
    expect(state.profiles).toHaveLength(MAX_PLAYER_PROFILES);
    expect(createPlayerProfile(state, { name: 'Overflow' })).toBeNull();

    const activeBeforeDelete = state.activeProfileId;
    expect(deletePlayerProfile(state, activeBeforeDelete)).toBe(true);
    expect(state.profiles).toHaveLength(MAX_PLAYER_PROFILES - 1);
    expect(state.profiles.some((p) => p.id === state.activeProfileId)).toBe(true);

    const firstId = state.profiles[0].id;
    expect(setActivePlayerProfile(state, firstId)?.id).toBe(firstId);
  });

  it('sanitizes optional custom pet nicknames cleanly', () => {
    expect(sanitizePetNickname('   Chompy   Rex   ')).toBe('Chompy Rex');
    expect(sanitizePetNickname('   ')).toBeNull();
    expect(sanitizePetNickname(null)).toBeNull();
    expect(sanitizePetNickname('SuperLongDinoNameBeyondSixteenChars')?.length).toBe(16);

    expect(getPetDisplayName({ speciesId: 'rex_baby', nickname: 'Pip' }, true)).toBe('Pip');
    expect(getPetDisplayName({ speciesId: 'rex_baby', nickname: null }, true)).toBe('Baby T-Rex');
    expect(getPetDisplayName({ speciesId: 'trike_baby', nickname: '' }, false)).toBe(
      'Sunset Terracotta Baby Triceratops',
    );
  });

  it('round-trips every PetRosterSave schema key without dropping optional fields (LEARNINGS §1.4)', () => {
    const storage = createMemoryStorage();
    const state = createInitialPlayerProfiles('2026-12-13T10:00:00.000Z');
    const active = getActivePlayerProfile(state);
    active.roster.activeSpeciesId = 'brachio_baby';
    active.roster.displayMode = 'all';
    active.roster.playdateMembers = ['brachio_baby', 'rex_baby', 'ptero_mini'];
    active.roster.herdFamiliarity = { 'brachio_baby+rex_baby': 5, 'ptero_mini+rex_baby': 3 };
    active.roster.profiles.brachio_baby.hatched = true;
    active.roster.profiles.rex_baby.hatched = true;
    active.roster.profiles.ptero_mini.hatched = true;

    savePlayerProfiles(storage, state);
    const reloaded = getActivePlayerProfile(loadPlayerProfiles(storage)).roster;

    expect(new Set(Object.keys(reloaded))).toEqual(new Set(Object.keys(active.roster)));
    expect(reloaded.activeSpeciesId).toBe('brachio_baby');
    expect(reloaded.displayMode).toBe('all');
    expect(reloaded.playdateMembers).toEqual(['brachio_baby', 'rex_baby', 'ptero_mini']);
    expect(reloaded.herdFamiliarity).toEqual({ 'brachio_baby+rex_baby': 5, 'ptero_mini+rex_baby': 3 });
  });
});
