import { describe, expect, it } from 'vitest';
import {
  getDockSlotForTool,
  getMagicTools,
  getNextMysteryTrick,
  getNextMysteryWearable,
  getPlayToysForSpecies,
  getTreatToolsForSpecies,
  resolvePrimaryPlayMode,
  SPECIES_UI_THEME,
} from '../src/core/kidMenu.ts';
import { createInitialProfileForSpecies, TRICK_CATALOG, WEARABLE_CATALOG } from '../src/core/petState.ts';
import { ALL_SPECIES_IDS } from '../src/core/species.ts';

describe('Kid-Friendly Menu Core Logic (kidMenu.ts)', () => {
  it('places every species signature treat and play toy first in its fixed tray', () => {
    expect(getTreatToolsForSpecies('rex_baby')[0]).toBe('biscuit');
    expect(getTreatToolsForSpecies('ptero_mini')[0]).toBe('fish');
    expect(getTreatToolsForSpecies('trike_baby')[0]).toBe('fern');
    expect(getTreatToolsForSpecies('brachio_baby')[0]).toBe('leaf_branch');

    expect(getPlayToysForSpecies('rex_baby')).toEqual(['ball']);
    expect(getPlayToysForSpecies('ptero_mini')[0]).toBe('amber');
    expect(getPlayToysForSpecies('trike_baby')[0]).toBe('melon');
    expect(getPlayToysForSpecies('brachio_baby')[0]).toBe('flower_ring');
  });

  it('maps every tool deterministically to a fixed 4-slot toy category (anti-hold-over permanence)', () => {
    expect(getDockSlotForTool('hand')).toBe('hand');
    for (const sid of ALL_SPECIES_IDS) {
      for (const treat of getTreatToolsForSpecies(sid)) {
        expect(getDockSlotForTool(treat)).toBe('treats');
      }
      for (const toy of getPlayToysForSpecies(sid)) {
        expect(getDockSlotForTool(toy)).toBe('play_toy');
      }
    }
    for (const magic of getMagicTools(true)) {
      expect(getDockSlotForTool(magic)).toBe('magic');
    }
    expect(getMagicTools(false)).toEqual(['bubbles', 'firefly']);
    expect(getMagicTools(true)).toEqual(['bubbles', 'firefly', 'snowball']);
  });

  it('provides full 4-species UI color themes', () => {
    for (const sid of ALL_SPECIES_IDS) {
      expect(SPECIES_UI_THEME[sid]).toBeDefined();
      expect(SPECIES_UI_THEME[sid].accentHex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(SPECIES_UI_THEME[sid].ringHex3D).toBeGreaterThan(0);
    }
  });

  it('collapses locked tricks & wearables into a single Next Surprise mystery teaser', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    expect(getNextMysteryTrick(profile)).toBeNull(); // unhatched
    expect(getNextMysteryWearable(profile, false)).toBeNull();

    profile.hatched = true;
    const firstTrick = getNextMysteryTrick(profile);
    expect(firstTrick).not.toBeNull();
    expect(firstTrick?.unlockLevel).toBeGreaterThanOrEqual(2);
    expect(firstTrick?.remainingLockedCount).toBeGreaterThan(1);

    const firstWearable = getNextMysteryWearable(profile, false);
    expect(firstWearable).not.toBeNull();
    expect(firstWearable?.unlockLevel).toBe(2);

    // Unlocking everything removes the mystery tile cleanly
    profile.bondLevel = 8;
    profile.unlockedTricks = TRICK_CATALOG.map((t) => t.id);
    profile.unlockedWearables = WEARABLE_CATALOG.map((w) => w.id);
    expect(getNextMysteryTrick(profile)).toBeNull();
    expect(getNextMysteryWearable(profile, true)).toBeNull();
  });

  it('resolves the single hero play CTA cleanly across devices, remembered choice, and Little Explorer mode', () => {
    const questCaps = {
      arSupported: true,
      cameraArSupported: false,
      isAppleMobile: false,
      isHandheldLikely: false,
      isQuestHeadset: true,
    };
    const iosCaps = {
      arSupported: false,
      cameraArSupported: true,
      isAppleMobile: true,
      isHandheldLikely: true,
      isQuestHeadset: false,
    };
    const desktopCaps = {
      arSupported: false,
      cameraArSupported: false,
      isAppleMobile: false,
      isHandheldLikely: false,
      isQuestHeadset: false,
    };

    // Quest 3 never falls into Photo Room
    expect(resolvePrimaryPlayMode('photo_room', questCaps, true)).toBe('webxr_ar');
    expect(resolvePrimaryPlayMode('room_3d', questCaps, false)).toBe('desktop');

    // iOS defaults to saved Photo Room or Camera AR; Little Explorer prefers hands-free flat modes!
    expect(resolvePrimaryPlayMode('auto', iosCaps, false, false)).toBe('camera_ar');
    expect(resolvePrimaryPlayMode('auto', iosCaps, true, false)).toBe('photo_room');
    expect(resolvePrimaryPlayMode('auto', iosCaps, false, true)).toBe('touch_room');
    expect(resolvePrimaryPlayMode('auto', iosCaps, true, true)).toBe('photo_room');

    // Remembered mode wins on Desktop
    expect(resolvePrimaryPlayMode('auto', desktopCaps, false)).toBe('desktop');
    expect(resolvePrimaryPlayMode('photo_room', desktopCaps, true)).toBe('photo_room');
  });
});
