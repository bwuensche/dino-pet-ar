import { describe, expect, it } from 'vitest';
import { SPECIES_AUDIO_PROFILES } from '../../src/core/audio/audioDesign.ts';
import { SPECIES_UI_THEME } from '../../src/core/hud/kidMenu.ts';
import {
  COSTUME_SETS,
  getWearableAnchorBone,
  getWearableCrouchHatExtraM,
  getWearableHatClearanceM,
  getWearableShowcaseHatExtraM,
  PET_NICKNAME_PRESETS,
  WEARABLE_BY_ID,
  WEARABLE_CATALOG,
} from '../../src/core/domain/petState.ts';
import { isSantaWearable } from '../../src/core/domain/seasons.ts';
import { getShowcaseHatExtraHeightM } from '../../src/core/hud/showcaseCamera.ts';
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
      expect(getShowcaseHatExtraHeightM(hat.id)).toBe(getWearableShowcaseHatExtraM(hat.id));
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
});
