import { describe, expect, it } from 'vitest';
import {
  evaluateBloomScale,
  NestInteractionController,
  PILLAR_TO_HINT_ICON,
  TOADSTOOL_NOTE_FREQS_HZ,
  type NestTapContext,
} from '../src/core/nestInteractions.ts';
import { PetBrain } from '../src/core/petBrain.ts';
import { createInitialProfileForSpecies } from '../src/core/petState.ts';

function makeCtx(overrides: Partial<NestTapContext> = {}): NestTapContext {
  return {
    hatched: true,
    bondLevel: 8,
    keepsakeCount: 5,
    stampsToday: ['CARE_TOUCH'],
    dinoState: 'IDLE',
    dinoDistToNestM: 0.45,
    nowSec: 10,
    ...overrides,
  };
}

describe('NestInteractionController & Bloom Ceremony', () => {
  it('evaluates elastic spring overshoot for sprouting Nest Bloom animations', () => {
    expect(evaluateBloomScale(0)).toBe(0);
    expect(evaluateBloomScale(1)).toBe(1);
    // Mid-bloom overshoots softly > 1.0 for Pixar bounce feel
    const mid = evaluateBloomScale(0.42);
    expect(mid).toBeGreaterThan(1.02);
    expect(mid).toBeLessThan(1.25);
    // Staggered item stays 0 until its delay passes
    expect(evaluateBloomScale(0.18, 0.25)).toBe(0);
    expect(evaluateBloomScale(1.0, 0.25)).toBe(1);
  });

  it('handles Bedtime Tuck-In call, sleep soothing, and wake-up ritual cleanly', () => {
    const ctrl = new NestInteractionController();

    // Awake dino -> calls dino to nest for cozy nap
    const call = ctrl.handleHotspotTap('cushion', 0, makeCtx({ dinoState: 'IDLE', nowSec: 10 }));
    expect(call).toEqual({ type: 'tuck_in_call' });
    expect(ctrl.cushionFluffTimer).toBeGreaterThan(0);

    // Cooldown prevents accidental rapid double-tap
    expect(ctrl.handleHotspotTap('cushion', 0, makeCtx({ dinoState: 'IDLE', nowSec: 10.2 }))).toBeNull();

    // First gentle pat while napping soothes the dino
    const soothe = ctrl.handleHotspotTap('cushion', 0, makeCtx({ dinoState: 'SLEEPING', nowSec: 12 }));
    expect(soothe).toEqual({ type: 'tuck_in_soothe' });

    // Second pat within 5.5s wakes the dino cleanly with a yawn-stretch
    const wake = ctrl.handleHotspotTap('cushion', 0, makeCtx({ dinoState: 'SLEEPING', nowSec: 14 }));
    expect(wake).toEqual({ type: 'wake_up_call' });
  });

  it('gates Toy-Box upgrades by Bond Level and triggers musical toadstool melody dance', () => {
    const ctrl = new NestInteractionController();

    // Locked at Lv 1
    expect(ctrl.handleHotspotTap('ferns', 0, makeCtx({ bondLevel: 1, nowSec: 10 }))).toBeNull();
    expect(ctrl.handleHotspotTap('blossoms', 0, makeCtx({ bondLevel: 3, nowSec: 10 }))).toBeNull();
    expect(ctrl.handleHotspotTap('mushroom', 0, makeCtx({ bondLevel: 5, nowSec: 10 }))).toBeNull();
    expect(ctrl.handleHotspotTap('pond', 0, makeCtx({ bondLevel: 6, nowSec: 10 }))).toBeNull();
    expect(ctrl.handleHotspotTap('aurora', 0, makeCtx({ bondLevel: 7, nowSec: 10 }))).toBeNull();

    // Unlocked Lv 2 ferns pop fireflies
    expect(ctrl.handleHotspotTap('ferns', 0, makeCtx({ bondLevel: 2, nowSec: 11 }))).toEqual({
      type: 'fern_fireflies',
      count: 3,
    });

    // Unlocked Lv 4 blossoms puff petals & tickle nearby dino
    expect(
      ctrl.handleHotspotTap('blossoms', 0, makeCtx({ bondLevel: 4, dinoDistToNestM: 0.4, nowSec: 12 })),
    ).toEqual({
      type: 'blossom_petals',
      triggerSniffSneeze: true,
    });

    // Unlocked Lv 6 musical toadstools play pentatonic notes and spark a dance on the 3rd note!
    const n0 = ctrl.handleHotspotTap('mushroom', 0, makeCtx({ bondLevel: 6, nowSec: 13.0 }));
    const n1 = ctrl.handleHotspotTap('mushroom', 2, makeCtx({ bondLevel: 6, nowSec: 13.4 }));
    const n2 = ctrl.handleHotspotTap('mushroom', 4, makeCtx({ bondLevel: 6, nowSec: 13.8 }));
    expect(n0).toEqual({
      type: 'mushroom_note',
      index: 0,
      freqHz: TOADSTOOL_NOTE_FREQS_HZ[0],
      melodyDance: false,
    });
    expect(n1).toEqual({
      type: 'mushroom_note',
      index: 2,
      freqHz: TOADSTOOL_NOTE_FREQS_HZ[2],
      melodyDance: false,
    });
    expect(n2).toEqual({
      type: 'mushroom_note',
      index: 4,
      freqHz: TOADSTOOL_NOTE_FREQS_HZ[4],
      melodyDance: true,
    });

    // Lv 7 Wishing Pond spawns a wishing bubble with sensible cooldown
    expect(ctrl.handleHotspotTap('pond', 0, makeCtx({ bondLevel: 7, nowSec: 15 }))).toEqual({
      type: 'pond_wish',
      spawnWishingBubble: true,
    });
    expect(ctrl.handleHotspotTap('pond', 0, makeCtx({ bondLevel: 7, nowSec: 16.5 }))).toEqual({
      type: 'pond_wish',
      spawnWishingBubble: false,
    });

    // Lv 8 Starlight Vine Arch chimes
    expect(ctrl.handleHotspotTap('aurora', 0, makeCtx({ bondLevel: 8, nowSec: 17 }))).toEqual({
      type: 'aurora_chime',
    });
  });

  it('supports diegetic Stamp Medallion hints and Keepsake Treasure Nook chimes', () => {
    const ctrl = new NestInteractionController();

    const earned = ctrl.handleHotspotTap('stamp', 0, makeCtx({ stampsToday: ['CARE_TOUCH'], nowSec: 10 }));
    expect(earned).toEqual({
      type: 'stamp_tap',
      index: 0,
      pillar: 'CARE_TOUCH',
      alreadyEarned: true,
      hintIcon: PILLAR_TO_HINT_ICON.CARE_TOUCH,
    });

    const unlit = ctrl.handleHotspotTap('stamp', 1, makeCtx({ stampsToday: ['CARE_TOUCH'], nowSec: 10.5 }));
    expect(unlit).toEqual({
      type: 'stamp_tap',
      index: 1,
      pillar: 'FEED',
      alreadyEarned: false,
      hintIcon: 'berry',
    });

    // Keepsake nook locked when 0 keepsakes, chimes when >= 1
    expect(ctrl.handleHotspotTap('keepsake_nook', 0, makeCtx({ keepsakeCount: 0, nowSec: 11 }))).toBeNull();
    expect(ctrl.handleHotspotTap('keepsake_nook', 0, makeCtx({ keepsakeCount: 3, nowSec: 12 }))).toEqual({
      type: 'keepsake_chime',
      visibleCharms: 3,
    });
  });

  it('snaps initial unlocks immediately and sprouts newly reached tiers smoothly during play', () => {
    const ctrl = new NestInteractionController();

    // Boot at Lv 3: tiers 2 and 3 snap to 1 immediately with zero unwanted ceremony
    const boot = ctrl.syncProgression(true, 3, 0);
    expect(boot.newlyBloomedTier).toBeNull();
    expect(ctrl.tierBloom[2]).toBe(1);
    expect(ctrl.tierBloom[3]).toBe(1);
    expect(ctrl.tierBloom[4]).toBe(0);

    // Mid-session level up to Lv 4 -> triggers Nest Bloom Ceremony!
    const lvUp = ctrl.syncProgression(true, 4, 0);
    expect(lvUp.newlyBloomedTier).toBe(4);
    expect(ctrl.activeBloomTier).toBe(4);
    expect(ctrl.tierBloom[4]).toBeGreaterThan(0);
    expect(ctrl.tierBloom[4]).toBeLessThan(0.05);

    // Advance 1.5s -> Lv 4 completes blooming to 1.0
    for (let i = 0; i < 20; i++) ctrl.update(0.08);
    expect(ctrl.tierBloom[4]).toBe(1);
    expect(ctrl.activeBloomTier).toBeNull();
  });

  it('wires PetBrain species-aware stamp hint bubbles, sleep soothing, and nest reactions', () => {
    const pteroProfile = createInitialProfileForSpecies('ptero_mini');
    pteroProfile.hatched = true;
    const pteroBrain = new PetBrain(pteroProfile, { x: 0, z: 0 }, 0);
    expect(pteroBrain.showStampHintBubble('FEED')).toBe('food_fish');
    expect(pteroBrain.showStampHintBubble('PLAY')).toBe('play_bubbles');

    const brachioProfile = createInitialProfileForSpecies('brachio_baby');
    brachioProfile.hatched = true;
    const brachioBrain = new PetBrain(brachioProfile, { x: 0, z: 0 }, 0);
    expect(brachioBrain.showStampHintBubble('FEED')).toBe('food_leaves');
    expect(brachioBrain.showStampHintBubble('PLAY')).toBe('play_ring');

    // Melody dance reaction enters TRICK (happy_dance)
    brachioBrain.state = 'IDLE';
    brachioBrain.reactToNestInteraction('melody');
    expect(brachioBrain.state).toBe('TRICK');

    // Blossom pollen sniff-sneeze reaction enters SNEEZING
    brachioBrain.state = 'IDLE';
    brachioBrain.reactToNestInteraction('blossom_sneeze');
    expect(brachioBrain.state).toBe('SNEEZING');

    // Soothe while napping keeps dino asleep and emits purr + zZz
    brachioBrain.state = 'SLEEPING';
    expect(brachioBrain.sootheSleepingInNest()).toBe(true);
    expect(brachioBrain.state).toBe('SLEEPING');
  });
});
