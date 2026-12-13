import { describe, expect, it } from 'vitest';
import {
  AutoHideHintController,
  buildDinoDetailsModel,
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
  getOrderedWearablesBySlot,
  getPlayToysForSpecies,
  getTreatToolsForSpecies,
  HINT_AUTO_HIDE_MS,
  KID_TOOL_META,
  resolvePrimaryPlayMode,
  resolveShowcaseBackdropMode,
  SPECIES_UI_THEME,
  WEARABLE_SLOT_ORDER,
  type KidToolId,
} from '../../../src/core/hud/kidMenu.ts';
import {
  clearAllWearables,
  COSTUME_SETS,
  createInitialProfileForSpecies,
  getAvailableCostumeSets,
  getSpeciesSignatureWearables,
  isCostumeSetEquipped,
  migrateProfileForBondThresholds,
  toggleCostumeSet,
  toggleEquipWearable,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
} from '../../../src/core/domain/petState.ts';
import { ALL_SPECIES_IDS } from '../../../src/core/domain/species.ts';
import {
  getActionIconHtml,
  getCostumeSetIconHtml,
  getToolIconHtml,
  getTrickIconHtml,
  getWearableIconHtml,
  type HudActionIconId,
} from '../../../src/ui/itemIcons.ts';

describe('Kid-Friendly Menu Core Logic (kidMenu.ts)', () => {
  it('places every species signature treat and play toy first in its fixed tray', () => {
    expect(getTreatToolsForSpecies('rex_baby')[0]).toBe('biscuit');
    expect(getTreatToolsForSpecies('ptero_mini')[0]).toBe('fish');
    expect(getTreatToolsForSpecies('trike_baby')[0]).toBe('fern');
    expect(getTreatToolsForSpecies('brachio_baby')[0]).toBe('leaf_branch');

    expect(getPlayToysForSpecies('rex_baby')).toEqual(['tug_rope', 'ball']);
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

    // Selecting 3D Room on tablets/phones resolves to touch_room even when a saved room photo exists
    const androidTabletCaps = {
      arSupported: true,
      cameraArSupported: true,
      isAppleMobile: false,
      isHandheldLikely: true,
      isQuestHeadset: false,
    };
    expect(resolvePrimaryPlayMode('room_3d', androidTabletCaps, true, false)).toBe('touch_room');
    expect(resolvePrimaryPlayMode('room_3d', androidTabletCaps, true, true)).toBe('touch_room');
    expect(resolvePrimaryPlayMode('room_3d', iosCaps, true, true)).toBe('touch_room');
  });

  it('matches the Entry Screen showcase background to the selected mode pill', () => {
    // 3D Room (touch_room / desktop) ALWAYS shows the 3D Living Room even if a saved photo exists
    expect(resolveShowcaseBackdropMode('touch_room', true, true)).toBe('living_room');
    expect(resolveShowcaseBackdropMode('desktop', true, true)).toBe('living_room');

    // Photo Room shows the saved room photo when available, falling back to living_room if none saved yet
    expect(resolveShowcaseBackdropMode('photo_room', true, true)).toBe('photo');
    expect(resolveShowcaseBackdropMode('photo_room', false, true)).toBe('living_room');

    // Live AR (WebXR / Camera AR) previews the live camera when supported, falling back cleanly on Quest/non-camera devices
    expect(resolveShowcaseBackdropMode('webxr_ar', true, true)).toBe('camera');
    expect(resolveShowcaseBackdropMode('camera_ar', true, true)).toBe('camera');
    expect(resolveShowcaseBackdropMode('webxr_ar', true, false)).toBe('living_room');
    expect(resolveShowcaseBackdropMode('camera_ar', false, false)).toBe('living_room');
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
    for (const s of COSTUME_SETS) {
      allRendered.push(getCostumeSetIconHtml(s.id));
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

  it('unlocks each species 3-slot signature costume at Lv 1 year-round and enforces species exclusivity', () => {
    for (const sid of ALL_SPECIES_IDS) {
      const profile = createInitialProfileForSpecies(sid);
      const sigIds = getSpeciesSignatureWearables(sid);
      expect(sigIds).toHaveLength(3);
      for (const id of sigIds) {
        expect(profile.unlockedWearables).toContain(id);
        // Available year-round (outside winter too!)
        expect(toggleEquipWearable(profile, id, false)).toBe(true);
      }

      // Cross-species pieces are rejected cleanly
      const otherSpecies = ALL_SPECIES_IDS.find((s) => s !== sid)!;
      const otherPiece = getSpeciesSignatureWearables(otherSpecies)[0];
      expect(toggleEquipWearable(profile, otherPiece, true)).toBe(false);

      // Existing legacy saves automatically receive their species' 3 Lv 1 signature pieces on migration!
      const legacyProfile = createInitialProfileForSpecies(sid);
      legacyProfile.unlockedWearables = [];
      migrateProfileForBondThresholds(legacyProfile);
      for (const id of sigIds) {
        expect(legacyProfile.unlockedWearables).toContain(id);
      }

      // 1-tap Full Costume Set equips all 3 slots, toggles off cleanly, and Clear All empties all slots
      const setsOffSeason = getAvailableCostumeSets(sid, false);
      expect(setsOffSeason).toHaveLength(1);
      expect(setsOffSeason[0].speciesOnly).toBe(sid);

      const setsWinter = getAvailableCostumeSets(sid, true);
      expect(setsWinter).toHaveLength(2);
      expect(setsWinter[0].speciesOnly).toBe(sid);
      expect(setsWinter[1].id).toBe('winter_santa');

      clearAllWearables(profile);
      const equipRes = toggleCostumeSet(profile, setsOffSeason[0].id, false);
      expect(equipRes.changed).toBe(true);
      expect(equipRes.equipped).toBe(true);
      expect(isCostumeSetEquipped(profile, setsOffSeason[0], false)).toBe(true);

      const unequipRes = toggleCostumeSet(profile, setsOffSeason[0].id, false);
      expect(unequipRes.changed).toBe(true);
      expect(unequipRes.equipped).toBe(false);
      expect(profile.equippedHat).toBeNull();
      expect(profile.equippedNeck).toBeNull();
      expect(profile.equippedFace).toBeNull();
    }
  });

  it('preserves Spatial Permanence in 3-row Dress-Up ordering across species switches and Winter toggles', () => {
    const baseline = getOrderedWearablesBySlot('rex_baby', false);
    for (const sid of ALL_SPECIES_IDS) {
      const offSeason = getOrderedWearablesBySlot(sid, false);
      const winter = getOrderedWearablesBySlot(sid, true);

      for (const slot of WEARABLE_SLOT_ORDER) {
        // Col 0 is always the active species' tailored piece
        expect(offSeason[slot][0]?.speciesOnly).toBe(sid);
        expect(winter[slot][0]?.speciesOnly).toBe(sid);

        // Universal wearables stay at IDENTICAL column indices across all species & both seasons!
        const baseUniversals = baseline[slot].slice(1).map((w) => w.id);
        const offUniversals = offSeason[slot].slice(1).map((w) => w.id);
        const winterUniversals = winter[slot].slice(1, 1 + baseUniversals.length).map((w) => w.id);
        expect(offUniversals).toEqual(baseUniversals);
        expect(winterUniversals).toEqual(baseUniversals);

        // Winter Santa piece appends strictly at the tail (zero reflow of universal slots!)
        expect(winter[slot].length).toBe(offSeason[slot].length + 1);
        expect(winter[slot][winter[slot].length - 1]?.seasonal).toBe('winter');
      }
    }
  });

  it('auto-hides hint messages after a few seconds unless replaced by a new message', () => {
    let nowMs = 0;
    let nextId = 1;
    const timers = new Map<number, { fireAt: number; fn: () => void }>();
    const renders: Array<{ text: string; visible: boolean }> = [];

    const advance = (ms: number) => {
      nowMs += ms;
      for (const [id, entry] of Array.from(timers.entries())) {
        if (entry.fireAt <= nowMs) {
          timers.delete(id);
          entry.fn();
        }
      }
    };

    const ctrl = new AutoHideHintController({
      setTimeout: (fn, ms) => {
        const id = nextId++;
        timers.set(id, { fireAt: nowMs + ms, fn });
        return id;
      },
      clearTimeout: (id) => {
        timers.delete(id);
      },
      onRender: (text, visible) => {
        renders.push({ text, visible });
      },
    });

    // Queued while inactive (Entry Screen): does not display or start auto-hide countdown yet
    ctrl.setHint('Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!');
    expect(ctrl.isVisible()).toBe(false);
    expect(timers.size).toBe(0);

    // Entering playroom activates the queued message and starts the auto-hide timer
    ctrl.setActive(true);
    expect(ctrl.isVisible()).toBe(true);
    expect(renders.at(-1)).toEqual({
      text: 'Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!',
      visible: true,
    });

    // Duplicate re-emission of the same text (e.g. from unrelated mood/XP HUD ticks) is ignored
    advance(HINT_AUTO_HIDE_MS - 500);
    ctrl.setHint('Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!');
    expect(ctrl.isVisible()).toBe(true);

    // Once the countdown completes without a replacement message, the banner fades out
    advance(500);
    expect(ctrl.isVisible()).toBe(false);
    expect(renders.at(-1)?.visible).toBe(false);

    // Further duplicate re-emissions of the same text do NOT pop the faded banner back up
    ctrl.setHint('Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!');
    expect(ctrl.isVisible()).toBe(false);

    // A new replacement message immediately appears and starts a fresh countdown
    ctrl.setHint('Boing! Hopping up onto the furniture!');
    expect(ctrl.isVisible()).toBe(true);
    advance(HINT_AUTO_HIDE_MS - 1000);
    expect(ctrl.isVisible()).toBe(true);

    // Replacing it before expiry resets the timer for the next message
    ctrl.setHint('Perched up high! Click the floor to hop down, or pet & play up here!');
    advance(1500);
    expect(ctrl.isVisible()).toBe(true);
    advance(HINT_AUTO_HIDE_MS - 1500);
    expect(ctrl.isVisible()).toBe(false);

    // Persistent system hints stay visible until replaced by a normal auto-hiding hint
    ctrl.setHint('📱 Rotate back, or tap ✖️ & Start AR to switch orientation', { persist: true });
    expect(ctrl.isVisible()).toBe(true);
    advance(HINT_AUTO_HIDE_MS * 3);
    expect(ctrl.isVisible()).toBe(true);

    ctrl.setHint('🤚 Rub dino to pet • Tap floor to call over!');
    expect(ctrl.isVisible()).toBe(true);
    advance(HINT_AUTO_HIDE_MS);
    expect(ctrl.isVisible()).toBe(false);

    // Returning to menu and re-entering re-shows the current hint with a fresh countdown
    ctrl.setActive(false);
    expect(ctrl.isVisible()).toBe(false);
    ctrl.setActive(true);
    expect(ctrl.isVisible()).toBe(true);
    advance(HINT_AUTO_HIDE_MS);
    expect(ctrl.isVisible()).toBe(false);
  });

  it('builds a player-friendly Dino Details view model with growth, next unlocks, open stamp tips & personality', () => {
    const trike = createInitialProfileForSpecies('trike_baby');
    trike.hatched = true;
    trike.bondLevel = 2;
    trike.bondXp = 260;
    trike.visitDays = 3;
    trike.unlockedTricks = ['curious_tilt', 'yawn_stretch', 'shy_peek', 'trick_rawr', 'happy_dance'];
    trike.unlockedWearables = ['sheriff_hat', 'sheriff_bandana', 'sheriff_mask', 'cozy_scarf'];
    trike.bondV3.stampsToday = ['FEED', 'PLAY', 'EXPRESS', 'COZY_SOCIAL'];
    trike.bondV3.softPoolToday = 118;
    trike.bondV3.pillarTotals = {
      CARE_TOUCH: 3,
      FEED: 5,
      PLAY: 11,
      EXPRESS: 2,
      COZY_SOCIAL: 1,
    };

    const details = buildDinoDetailsModel(trike, false);
    expect(details.sizeLabel).toBe('31 cm tall');
    expect(details.sizeSubLabel).toBe('Grows to 40 cm');
    expect(details.daysTogetherLabel).toBe('3 days');
    expect(details.tricksUnlocked).toBe(5);
    expect(details.tricksTotal).toBe(TRICK_CATALOG.length);
    expect(details.wearablesUnlocked).toBe(4);
    expect(details.wearablesTotal).toBe(11); // 3 signature + 8 universal (off-season)

    // Next Heart Stage preview (Lv 3 · Trusted Friend)
    expect(details.nextStage).not.toBeNull();
    expect(details.nextStage?.level).toBe(3);
    expect(details.nextStage?.title).toBe('Trusted Friend');
    expect(details.nextStage?.rewards.map((r) => r.label)).toEqual(['Happy Spin', 'Explorer Hat']);
    expect(details.nextStage?.tip).toContain('frill');

    // Today's Guide translates missing stamps & daily play mood into plain English (no internal keys!)
    expect(details.today.stampsEarned).toBe(4);
    expect(details.today.openStamps).toHaveLength(1);
    expect(details.today.openStamps[0]?.pillar).toBe('CARE_TOUCH');
    expect(details.today.openStamps[0]?.hint).toContain('frill');
    expect(details.today.playMoodText).not.toMatch(/aerial_melon|softPool|118\/140/i);

    // Personality & favorite moments
    expect(details.personality.quirkLabel).toBe('Spark-Chaser');
    expect(details.personality.summaryText).toContain('Spark-Chaser');
    expect(details.personality.totalMoments).toBe(22);
    const playBar = details.personality.pillars.find((p) => p.pillar === 'PLAY');
    expect(playBar?.isTop).toBe(true);
    expect(playBar?.barPct).toBe(100);
    expect(details.highlights).toHaveLength(4);

    // Flyer sizing uses wingspan + Winter wardrobe count includes Santa set
    const ptero = createInitialProfileForSpecies('ptero_mini');
    ptero.hatched = true;
    ptero.bondLevel = 8;
    ptero.bondXp = 7750;
    ptero.bondV3.keepsakes = ['ptero_amber_pendant'];
    const pteroDetails = buildDinoDetailsModel(ptero, true);
    expect(pteroDetails.sizeLabel).toContain('cm span');
    expect(pteroDetails.sizeSubLabel).toBe('Full grown!');
    expect(pteroDetails.wearablesTotal).toBe(14); // 3 signature + 8 universal + 3 winter Santa
    expect(pteroDetails.nextStage).toBeNull();
    expect(pteroDetails.maxStageKeepsakes?.collected).toBe(1);
    expect(pteroDetails.maxStageKeepsakes?.total).toBe(24);
  });
});
