import { describe, expect, it } from 'vitest';
import {
  ALL_BOND_V3_CATEGORIES,
  BOND_V3_CATEGORY_CONFIG,
  createInitialBondV3State,
  evaluateBondBout,
  getHerdFamiliarityTier,
  getHerdPairKey,
  getLocalDayIndex,
  getPersonalityQuirk,
  getProxemicOrbitRadius,
  pickSuggestedVarietyCategory,
  refillCharges,
  SPECIES_KEEPSAKES,
  syncBondV3CalendarAndOfflineRefill,
  type BondV3Category,
} from '../../../src/core/domain/bondingV3.ts';
import {
  addBondXp,
  BOND_XP_THRESHOLDS,
  completeBondMilestone,
  getBondProgress,
  getPendingMilestone,
  inferMilestoneForCategory,
  isGiftBringerUnlocked,
  isMusicalRainbowBallUnlocked,
  isSparkleTrailUnlocked,
  isXylophoneUnlocked,
  KEEPSAKE_STEP_XP,
} from '../../../src/core/domain/bondProgression.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { cycleUnlockedWearable, toggleEquipWearable } from '../../../src/core/domain/wearables.ts';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import {
  getActivePlayerProfile,
  loadPlayerProfiles,
  SAVE_STORAGE_KEY,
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

describe('Bonding System v3: Anti-Exploit Math, Pacing & Guided Milestones', () => {
  it('crushes A/B ping-pong exploit (pet <-> trick every 8s) and flatlines to 0.0 BP by action #7', () => {
    const start = new Date(2026, 11, 5, 10, 0, 0);
    const state = createInitialBondV3State(start, true);
    const lastBout: Partial<Record<BondV3Category, number>> = {};

    let total = 0;
    const gains: number[] = [];
    for (let i = 0; i < 10; i++) {
      const tSec = i * 8;
      if (i > 0) refillCharges(state, 8);
      const cat: BondV3Category = i % 2 === 0 ? 'pet' : 'trick';
      const res = evaluateBondBout(state, cat, {
        monotonicNowSec: tSec,
        lastCategoryBoutSec: lastBout,
        matchesActiveDesire: i === 0,
        skipCalendarSync: true,
      });
      gains.push(res.totalBp);
      total = Math.round((total + res.totalBp) * 10) / 10;
    }

    // Matches the deterministic trace: Action 1 (+55.0), Action 2 (+42.5), tapering #3-#6, 0.0 on #7..#10!
    expect(gains[0]).toBe(55);
    expect(gains[1]).toBe(42.5);
    expect(gains[2]).toBe(7.2);
    expect(gains[3]).toBe(8.4);
    expect(gains[4]).toBe(1.4);
    expect(gains[5]).toBe(1.7);
    expect(gains[6]).toBe(0);
    expect(gains[7]).toBe(0);
    expect(gains[8]).toBe(0);
    expect(gains[9]).toBe(0);
    expect(total).toBeCloseTo(116.2, 1);
    expect(total).toBeLessThan(BOND_XP_THRESHOLDS[2]); // Cannot even rush Level 2!
  });

  it('stops rapid 2s A/B ping-pong and 1s pet-tick spam via cooldowns, rolling W=6, and zero-floor satiation', () => {
    const start = new Date(2026, 11, 5, 10, 0, 0);
    const state = createInitialBondV3State(start, true);
    const lastBout: Partial<Record<BondV3Category, number>> = {};

    let total = 0;
    // 15 minutes of frantic 1-second petting ticks (900 attempts)
    for (let s = 0; s < 900; s++) {
      if (s > 0) refillCharges(state, 1);
      const res = evaluateBondBout(state, 'pet', {
        monotonicNowSec: s,
        lastCategoryBoutSec: lastBout,
        skipCalendarSync: true,
      });
      total += res.totalBp;
    }

    // Single-category pet spam stays far below Lv 2 even over 15 solid minutes!
    expect(total).toBeLessThan(120);
    expect(state.stampsToday).toEqual(['CARE_TOUCH']);
  });

  it('triggers slowChewCue on Treat #3 and tummyFullCue + 0 BP satiation on Treat #4', () => {
    const start = new Date(2026, 11, 5, 10, 0, 0);
    const state = createInitialBondV3State(start, true);
    const lastBout: Partial<Record<BondV3Category, number>> = {};

    const r1 = evaluateBondBout(state, 'feed', {
      monotonicNowSec: 0,
      lastCategoryBoutSec: lastBout,
      skipCalendarSync: true,
    });
    const r2 = evaluateBondBout(state, 'feed', {
      monotonicNowSec: 10,
      lastCategoryBoutSec: lastBout,
      skipCalendarSync: true,
    });
    const r3 = evaluateBondBout(state, 'feed', {
      monotonicNowSec: 20,
      lastCategoryBoutSec: lastBout,
      skipCalendarSync: true,
    });
    const r4 = evaluateBondBout(state, 'feed', {
      monotonicNowSec: 30,
      lastCategoryBoutSec: lastBout,
      skipCalendarSync: true,
    });

    expect(r1.earnedStamp).toBe(true);
    expect(r1.slowChewCue).toBe(false);
    expect(r2.slowChewCue).toBe(false);
    expect(r3.slowChewCue).toBe(true);
    expect(r3.tummyFullCue).toBe(false);
    expect(r4.tummyFullCue).toBe(true);
    expect(r4.satiated).toBe(true);
    expect(r4.totalBp).toBe(0);
  });

  it('enforces the hard 325 BP normal single-day ceiling even across a 60-minute all-12-category marathon', () => {
    const start = new Date(2026, 11, 5, 10, 0, 0);
    const state = createInitialBondV3State(start, true);
    const lastBout: Partial<Record<BondV3Category, number>> = {};

    let total = 0;
    let desiresHit = 0;
    // Rotate through all 12 categories every 25 seconds for a full 60 minutes (144 bouts)
    for (let i = 0; i < 144; i++) {
      if (i > 0) refillCharges(state, 25);
      const cat = ALL_BOND_V3_CATEGORIES[i % ALL_BOND_V3_CATEGORIES.length];
      const matchesDesire = i % 10 === 0 && desiresHit < 8;
      const res = evaluateBondBout(state, cat, {
        monotonicNowSec: i * 25,
        lastCategoryBoutSec: lastBout,
        matchesActiveDesire: matchesDesire,
        skipCalendarSync: true,
      });
      if (res.fulfilledDesire) desiresHit += 1;
      total += res.totalBp;
    }

    expect(state.stampsToday.length).toBe(5);
    expect(state.desiresRewardedToday).toBe(4);
    expect(state.softPoolToday).toBeLessThanOrEqual(140);
    expect(total).toBeLessThanOrEqual(325.001);
    expect(total).toBeGreaterThanOrEqual(310); // Full varied day reaches right near the 325 BP ceiling!
  });

  it('applies cross-category synergies (Play digests Feed +0.30, Rest refreshes Play +0.25)', () => {
    const state = createInitialBondV3State(new Date(2026, 11, 5, 10, 0, 0), true);
    state.charges.feed = 1.0;
    state.charges.fetch = 1.5;

    evaluateBondBout(state, 'bubbles', { monotonicNowSec: 0, skipCalendarSync: true });
    expect(state.charges.feed).toBeCloseTo(1.3, 2);

    evaluateBondBout(state, 'rest', { monotonicNowSec: 30, skipCalendarSync: true });
    expect(state.charges.fetch).toBeCloseTo(1.75, 2);
  });

  it('banks Welcome-Back Reunion Spark across missed days (capped at +125 BP) and doubles Golden Stamps', () => {
    const day1 = new Date(2026, 11, 5, 10, 0, 0);
    const state = createInitialBondV3State(day1, true);

    // Return 6 days later (5 missed days -> +125 BP max Reunion Spark!)
    const day7 = new Date(2026, 11, 11, 10, 0, 0);
    const sync = syncBondV3CalendarAndOfflineRefill(state, day7, true);
    expect(sync.isNewDay).toBe(true);
    expect(sync.daysAway).toBe(6);
    expect(sync.reunionAdded).toBe(125);
    expect(state.reunionBank).toBe(125);

    // Earning a Golden Stamp draws +25 BP Reunion Spark -> +50 BP Stamp!
    const res = evaluateBondBout(state, 'pet', { monotonicNowSec: 0, skipCalendarSync: true });
    expect(res.stampBp).toBe(25);
    expect(res.reunionBp).toBe(25);
    expect(res.usedReunionSpark).toBe(true);
    expect(state.reunionBank).toBe(100);
  });

  it('handles DST-safe local days and backward device clock adjustments with zero penalty or reset', () => {
    const day2 = new Date(2026, 11, 6, 12, 0, 0);
    const state = createInitialBondV3State(day2, true);
    evaluateBondBout(state, 'pet', { monotonicNowSec: 0, skipCalendarSync: true });
    expect(state.stampsToday).toEqual(['CARE_TOUCH']);

    // Device clock jumps backward 2 days (travel / tinkering): preserves current day state, no double-stamps, no negative charges!
    const earlier = new Date(2026, 11, 4, 12, 0, 0);
    const syncBack = syncBondV3CalendarAndOfflineRefill(state, earlier, true);
    expect(syncBack.isNewDay).toBe(false);
    expect(state.stampsToday).toEqual(['CARE_TOUCH']);
    expect(state.charges.pet).toBeGreaterThanOrEqual(0);
    expect(state.charges.pet).toBeLessThanOrEqual(BOND_V3_CATEGORY_CONFIG.pet.maxCharges);

    // DST spring-forward boundary check (consecutive local dates always increment by exactly 1)
    const beforeDst = new Date(2026, 2, 28, 23, 30, 0);
    const afterDst = new Date(2026, 2, 29, 4, 30, 0);
    expect(getLocalDayIndex(afterDst) - getLocalDayIndex(beforeDst)).toBe(1);
  });

  it('banks BP safely behind Guided Memory Milestones and levels up immediately once the First Moment completes', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    profile.bondV3.completedMilestones = ['first_hello'];

    // Earn 220 BP (> Lv 2 threshold 160) without completing first_play_or_feed yet
    const r1 = addBondXp(profile, 220, { requireMilestones: true });
    expect(r1.leveledUp).toBe(false);
    expect(profile.bondLevel).toBe(1);
    expect(profile.bondXp).toBe(220); // Zero wasted progress!
    expect(getPendingMilestone(profile)?.id).toBe('first_play_or_feed');
    expect(getBondProgress(profile).pendingMilestone?.id).toBe('first_play_or_feed');

    // Completing the Guided Milestone immediately unlocks Lv 2 and preserves all 220 banked BP!
    const mRes = completeBondMilestone(profile, 'first_play_or_feed');
    expect(mRes.completedNew).toBe(true);
    expect(mRes.leveledUp).toBe(true);
    expect(mRes.newLevel).toBe(2);
    expect(profile.bondLevel).toBe(2);
    expect(profile.bondXp).toBe(220);
    expect(profile.unlockedWearables).toContain('cozy_scarf');
    expect(getPendingMilestone(profile)).toBeNull();
  });

  it('migrates legacy v2 saves (140..159 Lv 2 & high-level saves) losslessly into v3 with retroactive milestones', () => {
    const storage = createMemoryStorage();
    const legacyV2 = {
      schemaVersion: 2,
      roster: {
        activeSpeciesId: 'rex_baby',
        displayMode: 'single',
        profiles: {
          rex_baby: {
            speciesId: 'rex_baby',
            hatched: true,
            bondXp: 145,
            bondLevel: 2,
            unlockedTricks: ['curious_tilt', 'yawn_stretch', 'shy_peek', 'trick_rawr', 'happy_dance'],
            unlockedWearables: ['cozy_scarf'],
            equippedHat: null,
            equippedNeck: 'cozy_scarf',
            dominantHand: 'right',
            lastSeenIso: new Date().toISOString(),
            visitDays: 2,
            lastVisitDay: '2026-12-04',
          },
          ptero_mini: {
            speciesId: 'ptero_mini',
            hatched: true,
            bondXp: 2400 + KEEPSAKE_STEP_XP * 2,
            bondLevel: 5,
            unlockedTricks: [],
            unlockedWearables: [],
            equippedHat: 'golden_crown',
            equippedNeck: null,
            dominantHand: 'right',
            lastSeenIso: new Date().toISOString(),
            visitDays: 10,
            lastVisitDay: '2026-12-04',
          },
        },
      },
    };
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacyV2));

    const loaded = getActivePlayerProfile(loadPlayerProfiles(storage)).roster;
    // Rex at 145 XP Lv 2 gets bumped smoothly to 160 BP and keeps Lv 2 + retroactive Lv 1 & Lv 2 milestones
    expect(loaded.profiles.rex_baby.bondLevel).toBe(2);
    expect(loaded.profiles.rex_baby.bondXp).toBe(160);
    expect(loaded.profiles.rex_baby.bondV3.completedMilestones).toContain('first_hello');
    expect(loaded.profiles.rex_baby.bondV3.completedMilestones).toContain('first_play_or_feed');

    // Ptero at Lv 5 + 2 keepsakes gets all 5 milestones + 2 named species keepsakes!
    expect(loaded.profiles.ptero_mini.bondLevel).toBe(5);
    expect(loaded.profiles.ptero_mini.bondV3.completedMilestones.length).toBe(5);
    expect(loaded.profiles.ptero_mini.bondV3.keepsakes.length).toBe(2);

    // Pure domain milestone inference covers Lv 2..8 milestones without needing PetBrain
    const p = createInitialProfileForSpecies('rex_baby');
    expect(inferMilestoneForCategory(p, 'feed', 'feed')).toBe('first_play_or_feed');
    expect(inferMilestoneForCategory(p, 'pet', 'pet')).toBe('first_trust_touch');
    expect(inferMilestoneForCategory(p, 'hide_seek', 'hide_seek')).toBe('first_signature_triumph');
    expect(inferMilestoneForCategory(p, 'rest', 'rest')).toBe('first_cozy_huddle');
    p.bondLevel = 7;
    expect(inferMilestoneForCategory(p, 'fetch', 'fetch')).toBe('first_golden_rhythm');
  });

  it('derives proxemic orbit radii, emergent personality quirks, and pairwise herd familiarity tiers', () => {
    expect(getProxemicOrbitRadius(1)).toBeGreaterThan(getProxemicOrbitRadius(3));
    expect(getProxemicOrbitRadius(3)).toBeGreaterThan(getProxemicOrbitRadius(5));

    const state = createInitialBondV3State(new Date(), true);
    expect(getPersonalityQuirk(state)).toBeNull();
    state.pillarTotals.CARE_TOUCH = 7;
    expect(getPersonalityQuirk(state)).toBe('cuddlebug');

    expect(getHerdPairKey('trike_baby', 'rex_baby')).toBe('rex_baby+trike_baby');
    expect(getHerdPairKey('rex_baby', 'trike_baby')).toBe('rex_baby+trike_baby');
    expect(getHerdFamiliarityTier(0)).toBe('curious_playmates');
    expect(getHerdFamiliarityTier(3)).toBe('best_buddies');
    expect(getHerdFamiliarityTier(7)).toBe('pack_family');
  });

  it('unlocks Lv 6..8 Starlight Harmony stages, 3rd face wearable slot, Sing-Along, Rainbow Ball, Gift Bringer & Xylophone', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    profile.bondV3.completedMilestones = [
      'first_hello',
      'first_play_or_feed',
      'first_trust_touch',
      'first_signature_triumph',
      'first_cozy_huddle',
    ];

    // Advance cleanly to Lv 6 -> unlocks Star Shades (face slot) & Dino Sing-Along!
    addBondXp(profile, BOND_XP_THRESHOLDS[6], { requireMilestones: true });
    expect(profile.bondLevel).toBe(5);
    expect(getPendingMilestone(profile)?.id).toBe('first_musical_heartbeat');
    completeBondMilestone(profile, 'first_musical_heartbeat');
    expect(profile.bondLevel).toBe(6);
    expect(profile.unlockedTricks).toContain('trick_serenade');
    expect(profile.unlockedWearables).toContain('star_shades');
    expect(isMusicalRainbowBallUnlocked(profile.bondLevel)).toBe(false);
    expect(isGiftBringerUnlocked(profile.bondLevel)).toBe(false);

    // Advance to Lv 7 -> Hero Cape, Musical Rainbow Ball & Welcome-Home Gift Bringer!
    addBondXp(profile, BOND_XP_THRESHOLDS[7] - profile.bondXp, { requireMilestones: true });
    expect(getPendingMilestone(profile)?.id).toBe('first_melody_maker');
    completeBondMilestone(profile, 'first_melody_maker');
    expect(profile.bondLevel).toBe(7);
    expect(profile.unlockedWearables).toContain('superhero_cape');
    expect(isMusicalRainbowBallUnlocked(profile.bondLevel)).toBe(true);
    expect(isGiftBringerUnlocked(profile.bondLevel)).toBe(true);
    expect(isXylophoneUnlocked(profile.bondLevel)).toBe(false);

    // Advance to Lv 8 -> Wizard Hat, Aviator Goggles, Floor Mini-Xylophone & Sparkle Trail!
    addBondXp(profile, BOND_XP_THRESHOLDS[8] - profile.bondXp, { requireMilestones: true });
    expect(getPendingMilestone(profile)?.id).toBe('first_golden_rhythm');
    completeBondMilestone(profile, 'first_golden_rhythm');
    expect(profile.bondLevel).toBe(8);
    expect(getBondProgress(profile).isMaxLevel).toBe(true);
    expect(profile.unlockedWearables).toContain('wizard_hat');
    expect(profile.unlockedWearables).toContain('aviator_goggles');
    expect(isXylophoneUnlocked(profile.bondLevel)).toBe(true);
    expect(isSparkleTrailUnlocked(profile.bondLevel)).toBe(true);
    expect(getProxemicOrbitRadius(8)).toBeLessThan(getProxemicOrbitRadius(5));

    // Equip all 3 wearable slots simultaneously (hat + neck + face)!
    expect(toggleEquipWearable(profile, 'wizard_hat')).toBe(true);
    expect(toggleEquipWearable(profile, 'superhero_cape')).toBe(true);
    expect(toggleEquipWearable(profile, 'star_shades')).toBe(true);
    expect(profile.equippedHat).toBe('wizard_hat');
    expect(profile.equippedNeck).toBe('superhero_cape');
    expect(profile.equippedFace).toBe('star_shades');

    // Quick Ring cycler visits 3-slot combo and clears all three cleanly!
    let sawTrio = false;
    let sawClear = false;
    for (let i = 0; i < 30; i++) {
      cycleUnlockedWearable(profile, false);
      if (profile.equippedHat && profile.equippedNeck && profile.equippedFace) sawTrio = true;
      if (!profile.equippedHat && !profile.equippedNeck && !profile.equippedFace) {
        sawClear = true;
        break;
      }
    }
    expect(sawTrio).toBe(true);
    expect(sawClear).toBe(true);
  });

  it('runs Lv 7+ Welcome-Home Gift Bringer, Lv 6 Dino Sing-Along & Lv 8 Floor Mini-Xylophone in PetBrain', () => {
    const area = createDefaultPlaypen();
    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    addBondXp(profile, BOND_XP_THRESHOLDS[8]);
    // Simulate returning after a 15-minute break
    const nowMs = Date.now();
    profile.lastSeenIso = new Date(nowMs - 15 * 60 * 1000).toISOString();

    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5, nowMs);
    const bootEvs = brain.drainEvents();
    expect(bootEvs.some((e) => e.type === 'welcome_back')).toBe(true);

    // Step through initial greeting hop -> automatically enters GIFT_BRING and delivers gift!
    let sawGiftStart = false;
    let sawGiftDeliver = false;
    for (let i = 0; i < 160; i++) {
      brain.update(0.05, area, { x: 0.4, z: 0.8 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'welcome_gift_start') sawGiftStart = true;
        if (ev.type === 'welcome_gift_deliver') sawGiftDeliver = true;
      }
      if (sawGiftDeliver) break;
    }
    expect(sawGiftStart).toBe(true);
    expect(sawGiftDeliver).toBe(true);

    // Perform Lv 6 Dino Sing-Along -> plays happy_dance clip & exposes activeTrick='trick_serenade'
    expect(brain.performTrick('trick_serenade')).toBe(true);
    const snap = brain.getSnapshot(area);
    expect(snap.activeTrick).toBe('trick_serenade');
    expect(snap.clip).toBe('happy_dance');

    // Invite dino to Lv 8 Floor Mini-Xylophone -> plays pentatonic xylophone_note events!
    brain.state = 'IDLE';
    const xylo = { active: true, x: 0.3, y: 0, z: 0.4, yaw: 0 };
    expect(brain.inviteToXylophone(xylo, area)).toBe(true);
    let xyloNotes = 0;
    for (let i = 0; i < 200; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'xylophone_note') xyloNotes++;
      }
      if (xyloNotes >= 4) break;
    }
    expect(xyloNotes).toBeGreaterThanOrEqual(4);
  });

  it('provides 24 unique named keepsakes per species so Lv 7, Lv 8, and Forever Legend never run dry', () => {
    const speciesIds = ['rex_baby', 'ptero_mini', 'trike_baby', 'brachio_baby'] as const;
    for (const sid of speciesIds) {
      const catalog = SPECIES_KEEPSAKES[sid];
      expect(catalog.length, `${sid} should have 24 named keepsakes covering Lv 5..8+`).toBe(24);
      const uniqueIds = new Set(catalog.map((k) => k.id));
      expect(uniqueIds.size).toBe(24);

      // Lv 7 (5,650 BP -> tier 13) and Lv 8 (7,650 BP -> tier 21) both award named keepsakes!
      const lv7Profile = createInitialProfileForSpecies(sid);
      lv7Profile.hatched = true;
      addBondXp(lv7Profile, 5650, { requireMilestones: false });
      expect(lv7Profile.bondLevel).toBe(7);
      expect(lv7Profile.bondV3.keepsakes.length).toBe(13);

      const lv8Profile = createInitialProfileForSpecies(sid);
      lv8Profile.hatched = true;
      addBondXp(lv8Profile, 7650, { requireMilestones: false });
      expect(lv8Profile.bondLevel).toBe(8);
      expect(lv8Profile.bondV3.keepsakes.length).toBe(21);
    }
  });

  it('never blocks active Desires on short per-category cooldown and never suggests pet<->groom on variety_repeat', () => {
    const start = new Date(2026, 11, 5, 10, 0, 0);
    const state = createInitialBondV3State(start, true);
    state.stampsToday = ['CARE_TOUCH', 'FEED', 'PLAY', 'EXPRESS', 'COZY_SOCIAL'];
    const lastBout: Partial<Record<BondV3Category, number>> = {};

    // First pet bout sets lastBout.pet = 10s
    const first = evaluateBondBout(state, 'pet', {
      monotonicNowSec: 10,
      lastCategoryBoutSec: lastBout,
      skipCalendarSync: true,
    });
    expect(first.onCooldown).toBe(false);

    // 2s later without Desire: still blocked by 6s minCooldownSec anti-spam!
    const spam = evaluateBondBout(state, 'pet', {
      monotonicNowSec: 12,
      lastCategoryBoutSec: lastBout,
      matchesActiveDesire: false,
      skipCalendarSync: true,
    });
    expect(spam.onCooldown).toBe(true);
    expect(spam.totalBp).toBe(0);

    // 2s later WITH a newly active golden Desire: succeeds immediately!
    const desire = evaluateBondBout(state, 'pet', {
      monotonicNowSec: 12,
      lastCategoryBoutSec: lastBout,
      matchesActiveDesire: true,
      skipCalendarSync: true,
    });
    expect(desire.onCooldown).toBe(false);
    expect(desire.fulfilledDesire).toBe(true);
    expect(desire.desireBp).toBe(15);

    // Variety repeat on 'groom' never suggests 'pet' (and vice versa), even if other charges are low!
    const repeatState = createInitialBondV3State(start, true);
    repeatState.stampsToday = ['FEED', 'PLAY', 'EXPRESS', 'COZY_SOCIAL']; // CARE_TOUCH unstamped!
    repeatState.charges.aerial_melon = 0;
    repeatState.charges.feed = 0;
    repeatState.charges.bubbles = 0;
    repeatState.charges.fetch = 0;
    repeatState.charges.trick = 0;
    expect(pickSuggestedVarietyCategory(repeatState, 'trike_baby', 'groom')).not.toBe('pet');
    expect(pickSuggestedVarietyCategory(repeatState, 'trike_baby', 'pet')).not.toBe('groom');
  });
});
