import { describe, expect, it } from 'vitest';
import { SPECIES_AUDIO_PROFILES } from '../../src/core/audio/audioDesign.ts';
import { SPECIES_UI_THEME } from '../../src/core/hud/kidMenu.ts';
import { PET_NICKNAME_PRESETS } from '../../src/core/domain/petState.ts';
import {
  COSTUME_SETS,
  getEffectiveEquippedWearable,
  getEffectiveOutfit,
  getWearableAnchorBone,
  getWearableCrouchHatExtraM,
  getWearableHatClearanceM,
  getWearableShowcaseHatExtraM,
  hasEffectiveSantaWearable,
  isSantaWearable,
  isValidWearableId,
  toggleEquipWearable,
  WEARABLE_BY_ID,
  WEARABLE_CATALOG,
  type WearableId,
} from '../../src/core/domain/wearables.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, SPECIES_REGISTRY } from '../../src/core/domain/species.ts';
import {
  BIOLOGICAL_SKIN_PROFILES,
  SPECIES_RENDER_PROFILES,
} from '../../src/render/dino/speciesRenderProfiles.ts';

describe('Species & Wearable Single-Source-of-Truth Registry Contracts', () => {
  it('covers every SpeciesId exhaustively across core, UI theme, audio, nicknames, and Three.js render profiles', () => {
    for (const speciesId of ALL_SPECIES_IDS) {
      const cfg = getSpeciesConfig(speciesId);
      expect(SPECIES_REGISTRY[speciesId]).toBe(cfg);
      expect(cfg.emoji.length).toBeGreaterThan(0);
      expect(cfg.compactShortName.length).toBeGreaterThan(0);
      expect(cfg.bandInstrumentNode.startsWith('inst_')).toBe(true);
      expect(cfg.crouchGeometry.bareHeightLocal).toBeGreaterThan(0.2);
      expect(cfg.crouchGeometry.hatSocketScale).toBeGreaterThan(0.4);

      const renderProfile = SPECIES_RENDER_PROFILES[speciesId];
      expect(renderProfile.cullRadiusM).toBeGreaterThan(0.5);
      expect(renderProfile.hatSocketScale).toBe(cfg.crouchGeometry.hatSocketScale);
      expect(renderProfile.thoughtBubbleBaseY).toBeGreaterThan(0.1);
      expect(renderProfile.contactShadowScale).toBeGreaterThan(0.5);
      expect(BIOLOGICAL_SKIN_PROFILES[speciesId]).toBe(renderProfile.biologicalSkin);
      expect(renderProfile.biologicalSkin.bodyMaterials.length).toBeGreaterThan(0);

      expect(SPECIES_UI_THEME[speciesId]).toBeDefined();
      expect(SPECIES_AUDIO_PROFILES[speciesId]).toBeDefined();
      expect(PET_NICKNAME_PRESETS[speciesId].length).toBeGreaterThan(0);
    }
  });

  it('indexes every WearableMeta in WEARABLE_BY_ID and gives every hat positive clearance heights', () => {
    expect(Object.keys(WEARABLE_BY_ID)).toHaveLength(WEARABLE_CATALOG.length);

    for (const meta of WEARABLE_CATALOG) {
      expect(WEARABLE_BY_ID[meta.id]).toBe(meta);
      expect(meta.nodeName.startsWith('wearable_')).toBe(true);
      expect(['socket_hat', 'socket_neck', 'face_bridge', 'jaw_beard']).toContain(
        getWearableAnchorBone(meta),
      );
      // Winter seasonal metadata in WEARABLE_CATALOG must stay 100% synced with isSantaWearable()
      expect(isSantaWearable(meta.id)).toBe(meta.seasonal === 'winter');
    }

    const hats = WEARABLE_CATALOG.filter((meta) => meta.slot === 'hat');
    expect(hats.length).toBeGreaterThan(0);
    for (const hat of hats) {
      expect(
        getWearableHatClearanceM(hat.id),
        `Hat wearable "${hat.id}" must declare positive hatClearanceExtraM`,
      ).toBeGreaterThan(0);
      expect(
        getWearableCrouchHatExtraM(hat.id),
        `Hat wearable "${hat.id}" must declare positive crouchHatExtraM`,
      ).toBeGreaterThan(0);
      expect(
        getWearableShowcaseHatExtraM(hat.id),
        `Hat wearable "${hat.id}" must declare positive showcaseHatExtraM`,
      ).toBeGreaterThan(0);
    }
  });

  it('validates every CostumeSetMeta references valid hat, neck, and face wearables with matching slots', () => {
    for (const set of COSTUME_SETS) {
      expect(WEARABLE_BY_ID[set.hat].slot).toBe('hat');
      expect(WEARABLE_BY_ID[set.neck].slot).toBe('neck');
      expect(WEARABLE_BY_ID[set.face].slot).toBe('face');
    }
    const speciesSets = COSTUME_SETS.filter((set) => set.speciesOnly !== undefined);
    expect(speciesSets.length).toBeGreaterThan(0);
    for (const set of speciesSets) {
      expect(WEARABLE_BY_ID[set.hat].speciesOnly).toBe(set.speciesOnly);
      expect(WEARABLE_BY_ID[set.neck].speciesOnly).toBe(set.speciesOnly);
      expect(WEARABLE_BY_ID[set.face].speciesOnly).toBe(set.speciesOnly);
    }
  });

  it('computes effective outfit and Santa presence from WEARABLE_BY_ID winter metadata', () => {
    const santaProfile = {
      equippedHat: 'santa_hat',
      equippedNeck: 'santa_cloak',
      equippedFace: 'santa_beard',
    };
    expect(getEffectiveOutfit(santaProfile, true)).toEqual({
      hat: 'santa_hat',
      neck: 'santa_cloak',
      face: 'santa_beard',
    });
    expect(hasEffectiveSantaWearable(santaProfile, true)).toBe(true);
    expect(getEffectiveOutfit(santaProfile, false)).toEqual({
      hat: null,
      neck: null,
      face: null,
    });
    expect(hasEffectiveSantaWearable(santaProfile, false)).toBe(false);

    const mixedProfile = {
      equippedHat: 'santa_hat',
      equippedNeck: 'cozy_scarf',
      equippedFace: 'star_shades',
    };
    expect(getEffectiveOutfit(mixedProfile, false)).toEqual({
      hat: null,
      neck: 'cozy_scarf',
      face: 'star_shades',
    });
    expect(hasEffectiveSantaWearable(mixedProfile, true)).toBe(true);
    expect(hasEffectiveSantaWearable(mixedProfile, false)).toBe(false);
  });

  it('rejects Object.prototype keys and unknown persisted wearable IDs across all lookup helpers', () => {
    expect(Object.getPrototypeOf(WEARABLE_BY_ID)).toBeNull();
    const untrustedKeys = ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__', 'unknown_id'];

    for (const key of untrustedKeys) {
      expect(isValidWearableId(key)).toBe(false);
      expect(getEffectiveEquippedWearable(key, true)).toBeNull();
      expect(getEffectiveEquippedWearable(key, false)).toBeNull();
      expect(isSantaWearable(key)).toBe(false);
      expect(getWearableHatClearanceM(key)).toBe(0);
      expect(getWearableCrouchHatExtraM(key)).toBe(0);
      expect(getWearableShowcaseHatExtraM(key)).toBe(0);

      const profile = {
        speciesId: 'rex_baby' as const,
        unlockedWearables: [key],
        equippedHat: null,
        equippedNeck: null,
        equippedFace: null,
      };
      expect(toggleEquipWearable(profile, key as WearableId, true)).toBe(false);
    }

    const corruptProfile = {
      equippedHat: 'toString',
      equippedNeck: 'constructor',
      equippedFace: '__proto__',
    };
    expect(getEffectiveOutfit(corruptProfile, true)).toEqual({
      hat: null,
      neck: null,
      face: null,
    });
    expect(hasEffectiveSantaWearable(corruptProfile, true)).toBe(false);
  });
});
