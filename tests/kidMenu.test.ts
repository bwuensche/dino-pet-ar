import { describe, expect, it } from 'vitest';
import {
  formatLittleExplorerActionIcon,
  formatLittleExplorerBondBadge,
  formatLittleExplorerToast,
  getDesireActionTarget,
  getDesireDockSlot,
  getThoughtBubbleEmoji,
  getDockSlotForTool,
  getMagicTools,
  getNextMysteryTrick,
  getNextMysteryWearable,
  getPlayToysForSpecies,
  getTreatToolsForSpecies,
  KID_TOOL_META,
  resolvePrimaryPlayMode,
  SPECIES_UI_THEME,
  type KidToolId,
} from '../src/core/kidMenu.ts';
import { createInitialProfileForSpecies, TRICK_CATALOG, WEARABLE_CATALOG } from '../src/core/petState.ts';
import { ALL_SPECIES_IDS } from '../src/core/species.ts';
import {
  getActionIconHtml,
  getToolIconHtml,
  getTrickIconHtml,
  getWearableIconHtml,
  type HudActionIconId,
} from '../src/ui/itemIcons.ts';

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

  it('provides accurate item-matched icons without misleading emojis or SVG gradient-ID collisions', () => {
    // Brachio Flower Ring must render a ring SVG (not a lone cherry blossom flower!)
    const ringIcon = getToolIconHtml('flower_ring');
    expect(ringIcon).toContain('<svg');
    expect(ringIcon).toContain('fill="none"');
    expect(KID_TOOL_META.flower_ring.emoji).not.toBe('🌸');
    expect(KID_TOOL_META.ball.emoji).not.toBe('⚾');

    // Every tool, wearable, trick, and custom HUD action returns a non-empty icon without <defs>/url(#...) ID leaks
    const allRendered: string[] = [];
    for (const toolId of Object.keys(KID_TOOL_META) as KidToolId[]) {
      allRendered.push(getToolIconHtml(toolId));
    }
    for (const w of WEARABLE_CATALOG) {
      allRendered.push(getWearableIconHtml(w.id));
    }
    for (const t of TRICK_CATALOG) {
      allRendered.push(getTrickIconHtml(t.id));
    }
    const actions: HudActionIconId[] = [
      'xylophone',
      'hoops',
      'stomp_dance',
      'groom',
      'table_hide',
      'happy_hop',
      'perch_hand',
      'perch_hand_left',
      'clap_recall',
      'thermal',
      'takeoff',
      'high_roost',
      'wall_cling',
      'play_spar',
      'melon_bowl',
      'table_peek',
      'neck_hug',
      'cozy_nap',
      'hop_couch',
      'picnic',
      'gather_pose',
      'party_dance',
    ];
    for (const a of actions) {
      allRendered.push(getActionIconHtml(a));
    }
    for (const html of allRendered) {
      expect(html.trim().length).toBeGreaterThan(0);
      expect(html).not.toContain('<defs');
      expect(html).not.toContain('url(#');
    }

    // Ensure mismatched human/animal/piano/snorkel placeholders are replaced with item-accurate SVGs
    expect(getWearableIconHtml('santa_hat')).toContain('<svg');
    expect(getWearableIconHtml('santa_cloak')).toContain('<svg');
    expect(getWearableIconHtml('santa_beard')).toContain('<svg');
    expect(getWearableIconHtml('explorer_hat')).toContain('<svg');
    expect(getWearableIconHtml('bow_tie')).toContain('<svg');
    expect(getWearableIconHtml('star_shades')).toContain('<svg');
    expect(getWearableIconHtml('superhero_cape')).toContain('<svg');
    expect(getWearableIconHtml('wizard_hat')).toContain('<svg');
    expect(getWearableIconHtml('aviator_goggles')).toContain('<svg');
    expect(getTrickIconHtml('trick_rawr')).toContain('<svg');
    expect(getTrickIconHtml('happy_dance')).toContain('<svg');
    expect(getTrickIconHtml('trick_spin')).toContain('<svg');
    expect(getTrickIconHtml('trick_highfive')).toContain('<svg');
    expect(getTrickIconHtml('curious_tilt')).toContain('<svg');
    expect(getTrickIconHtml('yawn_stretch')).toContain('<svg');
    expect(getTrickIconHtml('shy_peek')).toContain('<svg');
    expect(getTrickIconHtml('trick_serenade')).toContain('<svg');
    expect(getActionIconHtml('xylophone')).toContain('<svg');
    expect(getActionIconHtml('table_hide')).toContain('<svg');
    expect(getActionIconHtml('happy_hop')).toContain('<svg');
    expect(getActionIconHtml('perch_hand')).toContain('<svg');
    expect(getActionIconHtml('thermal')).toContain('<svg');
    expect(getActionIconHtml('play_spar')).toContain('<svg');
    expect(getActionIconHtml('table_peek')).toContain('<svg');
    expect(getActionIconHtml('neck_hug')).toContain('<svg');
  });

  it('maps deep Desire breadcrumbs from Thought Bubbles to fixed Dock, Mini-Tray toys, and Fun Drawer actions', () => {
    expect(getDesireActionTarget('food_fish', 'desire')).toEqual({ dockSlot: 'treats', trayTool: 'fish' });
    expect(getDesireActionTarget('play_melon', 'desire')).toEqual({
      dockSlot: 'play_toy',
      trayTool: 'melon',
    });
    expect(getDesireActionTarget('play_ring', 'milestone')).toEqual({
      dockSlot: 'play_toy',
      trayTool: 'flower_ring',
    });
    expect(getDesireActionTarget('play_snowball', 'desire')).toEqual({
      dockSlot: 'magic',
      trayTool: 'snowball',
    });
    expect(getDesireActionTarget('play_hide_seek', 'desire')).toEqual({
      dockSlot: 'fun',
      funTab: 'play',
      funAction: 'table_hide',
    });
    expect(getDesireActionTarget('play_sky_hoops', 'desire')).toEqual({
      dockSlot: 'fun',
      funTab: 'play',
      funAction: 'hoops',
    });
    expect(getDesireActionTarget('wearable_hat', 'desire')).toEqual({
      dockSlot: 'fun',
      funTab: 'dressup',
      funAction: 'dressup_any',
    });
    expect(getDesireActionTarget('groom_brush', 'desire')).toEqual({
      dockSlot: 'hand',
      funTab: 'play',
      funAction: 'groom',
    });
    // Species- and level-aware Desire/Milestone routing never points pre-readers at hidden buttons!
    expect(getDesireActionTarget('play_hide_seek', 'desire', { speciesId: 'brachio_baby' })).toEqual({
      dockSlot: 'fun',
      funTab: 'play',
      funAction: 'brachio_peek',
    });
    expect(getDesireActionTarget('music_note', 'milestone', { bondLevel: 5 })).toEqual({
      dockSlot: 'fun',
      funTab: 'play',
      funAction: 'trick_any',
    });
    expect(getDesireActionTarget('music_note', 'milestone', { bondLevel: 6 })).toEqual({
      dockSlot: 'fun',
      funTab: 'play',
      funAction: 'trick_serenade',
    });
    expect(getDesireActionTarget('music_note', 'milestone', { bondLevel: 8 })).toEqual({
      dockSlot: 'fun',
      funTab: 'play',
      funAction: 'xylophone',
    });
    // Distinct 2D micro-badge emojis for firefly, grooming, and curiosity (no '✨' overload)
    expect(getThoughtBubbleEmoji('play_firefly')).not.toBe(getThoughtBubbleEmoji('curious_sparkle'));
    expect(getThoughtBubbleEmoji('groom_brush')).not.toBe(getThoughtBubbleEmoji('curious_sparkle'));
    expect(getThoughtBubbleEmoji('play_firefly')).not.toBe(getThoughtBubbleEmoji('groom_brush'));

    // Non-desire ambient mood bubbles never trigger golden dock beacons
    expect(getDesireActionTarget('food_berry', 'mood')).toBeNull();
    expect(getDesireDockSlot('play_sky_hoops', 'desire')).toBe('fun');
  });

  it('guarantees zero ASCII words or digits leak into Little Explorer toasts, action CTAs, and bond badges', () => {
    const samples: Array<[string, string | undefined]> = [
      ['Single Dino Mode — T-Rex', undefined],
      ['🥚 Hatch 2+ eggs for Playdate! (1/4)', '🥚🐾 1/4'],
      ['⭕ Ring Catch! (2/3)', '⭕ 2/3 ✨'],
      ['💛 Chompy Lv 3 • Unlocked Crown!', '💛 🌟 👑'],
      ['Pure English With No Emoji', undefined],
    ];
    for (const [text, iconText] of samples) {
      const formatted = formatLittleExplorerToast(text, iconText);
      expect(formatted.length).toBeGreaterThan(0);
      expect(formatted).not.toMatch(/[A-Za-z0-9]/);
    }

    expect(formatLittleExplorerActionIcon('👑 Try On!')).toBe('👑 ▶');
    expect(formatLittleExplorerActionIcon('🎪 Try It!')).toBe('🎪 ▶');
    expect(formatLittleExplorerActionIcon('Try Now')).toBe('✨ ▶');
    expect(formatLittleExplorerActionIcon('👑 Try On!')).not.toMatch(/[A-Za-z0-9]/);

    const badges = [
      formatLittleExplorerBondBadge({ hatched: false, level: 1 }),
      formatLittleExplorerBondBadge({ hatched: true, level: 2, stampsCount: 0 }),
      formatLittleExplorerBondBadge({ hatched: true, level: 3, stampsCount: 2 }),
      formatLittleExplorerBondBadge({ hatched: true, level: 4, pendingMilestoneEmoji: '🎾' }),
      formatLittleExplorerBondBadge({ hatched: true, level: 8, keepsakeTier: 3 }),
    ];
    for (const b of badges) {
      expect(b.length).toBeGreaterThan(0);
      expect(b).not.toMatch(/[A-Za-z0-9]/);
    }
  });
});
