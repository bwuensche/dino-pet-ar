import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateBondBout,
  pickDesireCategory,
  pickSuggestedVarietyCategory,
} from '../src/core/domain/bondingV3.ts';
import { getDesireDockSlot, getPortraitMicroBadge } from '../src/core/hud/kidMenu.ts';
import { deriveOffscreenCharm } from '../src/core/hud/offscreenIndicator.ts';
import { PetBrain } from '../src/core/brain/petBrain.ts';
import {
  createInitialMoods,
  createInitialProfileForSpecies,
  getDominantMood,
  getThoughtBubbleForDesire,
  getThoughtBubbleForMilestone,
  isThoughtFulfilledByCategory,
  stepCozyMoods,
} from '../src/core/domain/petState.ts';
import { createDefaultPlaypen } from '../src/core/navigation/roomGraph.ts';

describe('Dino Feedback System & Diegetic Telltales', () => {
  it('allows hungry and sleepy moods to surface cleanly instead of freezing on curiosity/playfulness', () => {
    const moods = createInitialMoods();
    moods.curiosity = 0.92;
    moods.playfulness = 0.95;
    moods.hunger = 0.88;
    expect(getDominantMood(moods)).toBe('hungry');

    moods.sleepiness = 0.92;
    expect(getDominantMood(moods)).toBe('sleepy');

    // Calm idle gently decays curiosity so dinos naturally cycle moods
    const idleMoods = createInitialMoods();
    idleMoods.curiosity = 0.9;
    stepCozyMoods(idleMoods, 10, false, false);
    expect(idleMoods.curiosity).toBeLessThan(0.9);
  });

  it('uses concrete non-overloaded icons and prevents false-positive ball Desire pops from bubbles', () => {
    expect(getThoughtBubbleForDesire('fireflies', 'rex_baby')).toBe('play_firefly');
    expect(getThoughtBubbleForDesire('hide_seek', 'rex_baby')).toBe('play_hide_seek');
    expect(getThoughtBubbleForDesire('aerial_melon', 'ptero_mini')).toBe('play_sky_hoops');
    expect(getThoughtBubbleForDesire('wearable', 'rex_baby')).toBe('wearable_hat');
    expect(getThoughtBubbleForMilestone('first_musical_heartbeat', 'rex_baby')).toBe('music_note');
    expect(getThoughtBubbleForMilestone('first_signature_triumph', 'ptero_mini')).toBe('play_hand_perch');

    expect(isThoughtFulfilledByCategory('play_ball', 'fetch')).toBe(true);
    expect(isThoughtFulfilledByCategory('play_ball', 'bubbles')).toBe(false);
    expect(isThoughtFulfilledByCategory('play_bubbles', 'bubbles')).toBe(true);
    expect(isThoughtFulfilledByCategory('play_bubbles', 'fetch')).toBe(false);
  });

  it('filters hide_seek out of Desires when no table hideout exists in the room', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    const picked = new Set<string>();
    for (let i = 0; i < 40; i++) {
      picked.add(
        pickDesireCategory(profile.bondV3, 'rex_baby', () => (i * 0.13) % 1, false, { hasHideout: false }),
      );
    }
    expect(picked.has('hide_seek')).toBe(false);
  });

  it('reports structured satiationReason and suggests a fresh game on variety_repeat', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    const v3 = profile.bondV3;
    // Stamp PLAY already earned + fill rolling W=6 buffer with 3 'fetch' bouts -> mVar === 0!
    v3.stampsToday.push('PLAY');
    v3.recentCategories = ['fetch', 'fetch', 'fetch'];
    v3.charges.fetch = 3;

    const res = evaluateBondBout(v3, 'fetch', {
      monotonicNowSec: 120,
      skipCalendarSync: true,
    });
    expect(res.satiated).toBe(true);
    expect(res.satiationReason).toBe('variety_repeat');

    const suggestion = pickSuggestedVarietyCategory(v3, 'rex_baby', 'fetch', false);
    expect(suggestion).not.toBe('fetch');
  });

  it('emits spontaneous egg_wiggle_invite lures while EGG_IDLE waits to be hatched', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.25);
    const area = createDefaultPlaypen();
    brain.drainEvents();

    let sawInvite = false;
    for (let i = 0; i < 160; i++) {
      brain.update(0.05, area, { x: 0, z: 1.2 });
      const evs = brain.drainEvents();
      if (evs.some((e) => e.type === 'egg_wiggle_invite')) {
        sawInvite = true;
        break;
      }
    }
    expect(sawInvite).toBe(true);
  });

  it('preserves Playdate thought bubbles across frames and does not falsely mark them golden', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
    const area = createDefaultPlaypen();
    // Settle out of HAPPY_HOP into IDLE
    for (let i = 0; i < 60; i++) brain.update(0.05, area, { x: 0, z: 1.5 });

    const started = brain.startBuddySpar('trike_baby', 0.5, 0.2, area);
    expect(started).toBe(true);
    brain.update(0.05, area, { x: 0, z: 1.5 });
    const snap = brain.getSnapshot(area);
    expect(snap.thoughtBubble).toBe('buddy_spar');
    expect(snap.thoughtBubbleSource).toBe('buddy');
    expect(snap.thoughtBubbleIsGolden).toBe(false);
  });

  it('triggers immediate Menu -> Dino anticipation perk-up and chirp', () => {
    const profile = createInitialProfileForSpecies('brachio_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);
    const area = createDefaultPlaypen();
    for (let i = 0; i < 60; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    brain.triggerMenuAnticipation('leaf_branch');
    const evs = brain.drainEvents();
    const snap = brain.getSnapshot(area);
    expect(snap.menuAnticipationActive).toBe(true);
    expect(evs.some((e) => e.type === 'menu_anticipation' && e.tool === 'leaf_branch')).toBe(true);
    expect(evs.some((e) => e.type === 'chirp')).toBe(true);
  });

  it('maps Desires to fixed Toy Dock slots, live Portrait Micro-Badges, and Offscreen Charms', () => {
    expect(getDesireDockSlot('food_fish', 'desire')).toBe('treats');
    expect(getDesireDockSlot('play_ring', 'milestone')).toBe('play_toy');
    expect(getDesireDockSlot('play_bubbles', 'desire')).toBe('magic');
    expect(getDesireDockSlot('pet_heart', 'desire')).toBe('hand');
    expect(getDesireDockSlot('music_note', 'milestone')).toBe('fun');
    // Ambient mood thoughts should NOT beacon dock slots
    expect(getDesireDockSlot('food_berry', 'mood')).toBeNull();

    expect(
      getPortraitMicroBadge({
        hatched: true,
        state: 'UNDER_PEEK',
        mood: 'playful',
        thoughtBubble: null,
        thoughtBubbleSource: null,
      }),
    ).toEqual({ emoji: '🙈', tone: 'hide' });

    expect(
      getPortraitMicroBadge({
        hatched: true,
        state: 'IDLE',
        mood: 'curious',
        thoughtBubble: 'food_berry',
        thoughtBubbleSource: 'desire',
      }),
    ).toEqual({ emoji: '🫐', tone: 'desire' });

    expect(
      deriveOffscreenCharm({
        hatched: true,
        state: 'UNDER_PEEK',
        mood: 'playful',
        carryingBall: false,
        carryingTreasure: false,
        isFlying: false,
        roostLabel: null,
        isWallClinging: false,
        thoughtBubble: null,
        thoughtBubbleSource: null,
      }),
    ).toEqual({ charmEmoji: '🙈', hasGoldenDesire: false });

    expect(
      deriveOffscreenCharm({
        hatched: true,
        state: 'IDLE',
        mood: 'curious',
        carryingBall: false,
        carryingTreasure: false,
        isFlying: false,
        roostLabel: null,
        isWallClinging: false,
        thoughtBubble: 'play_ball',
        thoughtBubbleSource: 'desire',
      }),
    ).toEqual({ charmEmoji: '⚽', hasGoldenDesire: true });
  });

  it('guardrail: AudioEngine routes 100% of cues through masterGain + limiter with zero per-tap buffer allocs', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/render/audioEngine.ts'), 'utf8');
    // Only the master bus setup (limiter + masterGain fallback) may ever connect directly to ctx.destination
    const destLines = src
      .split('\n')
      .filter((line) => /\.connect\(\s*this\.ctx!?\.\s*destination\s*\)/.test(line));
    expect(destLines.length).toBeGreaterThan(0);
    for (const line of destLines) {
      expect(line.trim()).toMatch(/^(limiter|masterGain)\.connect\(this\.ctx\.destination\);$/);
    }
    // playNestFernRustleCue must reuse noiseBuffer instead of allocating a new AudioBuffer per tap
    const worldUiCuesSrc = readFileSync(resolve(process.cwd(), 'src/render/audio/worldAndUiCues.ts'), 'utf8');
    const fernStart = worldUiCuesSrc.indexOf('export function playNestFernRustleCue');
    const blossomStart = worldUiCuesSrc.indexOf('export function playNestBlossomPopCue');
    expect(fernStart).toBeGreaterThanOrEqual(0);
    expect(blossomStart).toBeGreaterThan(fernStart);
    const fernBody = worldUiCuesSrc.slice(fernStart, blossomStart);
    expect(fernBody).not.toContain('createBuffer(');
  });

  it('guardrail: T-Rex Brain-Freeze emits snow_brain_freeze and Brachio preserves stacked rings on snow splash', () => {
    const area = createDefaultPlaypen();
    const rexProfile = createInitialProfileForSpecies('rex_baby');
    rexProfile.hatched = true;
    const rex = new PetBrain(rexProfile, { x: 0, z: 0 }, 0, () => 0.4);
    rex.state = 'IDLE';
    rex.setSnowStimuli(
      {
        id: 1,
        owner: 'player',
        mode: 'rolling',
        x: 0.08,
        y: 0.05,
        z: 0.08,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: 0.044,
        growing: false,
        carrierSpecies: null,
      },
      null,
      null,
    );
    rex.update(0.1, area, { x: 0, z: 1.5 });
    const rexEvents = rex.drainEvents();
    expect(rexEvents.some((e) => e.type === 'snow_brain_freeze')).toBe(true);
    expect(rexEvents.some((e) => e.type === 'snow_neck_catch')).toBe(false);

    const brachioProfile = createInitialProfileForSpecies('brachio_baby');
    brachioProfile.hatched = true;
    const brachio = new PetBrain(brachioProfile, { x: 0, z: 0 }, 0, () => 0.4);
    brachio.state = 'IDLE';
    brachio.setFlowerRingStimulus({ id: 7, active: true, x: 0.1, y: 0.4, z: 0.1, heldByUser: false });
    for (let i = 0; i < 12; i++) {
      brachio.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(brachio.getSnapshot(area).stackedRingsCount).toBe(1);
    brachio.onSnowBuddySplash();
    expect(brachio.getSnapshot(area).stackedRingsCount).toBe(1);
  });

  it('guardrail: photosensitive safety caps firefly, wearables, and AR shield pulses strictly <= 1.5 Hz', () => {
    const toysSrc = readFileSync(resolve(process.cwd(), 'src/render/toys.ts'), 'utf8');
    expect(toysSrc).not.toContain('fireflyClock * 24');
    const toysDir = resolve(process.cwd(), 'src/render/toys');
    for (const entry of readdirSync(toysDir)) {
      if (!entry.endsWith('.ts')) continue;
      const subSrc = readFileSync(resolve(toysDir, entry), 'utf8');
      expect(subSrc, `src/render/toys/${entry} must not use >1.5 Hz fireflyClock * 24`).not.toContain(
        'fireflyClock * 24',
      );
    }
    for (const rel of ['src/render/dinoActor.ts', 'src/render/wearableMount.ts']) {
      const src = readFileSync(resolve(process.cwd(), rel), 'utf8').replace(
        /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
        '',
      );
      expect(src, `${rel} must not use >1.5 Hz lively wearable freq`).not.toMatch(
        /const freq = lively \? 11\.5/,
      );
      expect(src, `${rel} must not use >1.5 Hz racing wearable freq`).not.toMatch(
        /const freq = racing \? 12\.0/,
      );
      expect(src, `${rel} must accumulate elapsedSec instead of raw performance.now()`).not.toContain(
        'performance.now()',
      );
    }
    const mainSrc = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
    expect(mainSrc).not.toContain('performance.now() * 0.011');
    const appDir = resolve(process.cwd(), 'src/app');
    for (const entry of readdirSync(appDir)) {
      if (!entry.endsWith('.ts')) continue;
      const appSrc = readFileSync(resolve(appDir, entry), 'utf8');
      expect(appSrc, `src/app/${entry} must not use >1.5 Hz performance.now() * 0.011`).not.toContain(
        'performance.now() * 0.011',
      );
    }
    // Brachiosaurus Groom button must be handled inside PlayroomActions.triggerDesktopGroom()
    const actionsSrc = readFileSync(resolve(appDir, 'playroomActions.ts'), 'utf8');
    const groomStart = actionsSrc.indexOf('public triggerDesktopGroom(');
    const sparStart = actionsSrc.indexOf('public triggerPlaySparAction(');
    expect(groomStart).toBeGreaterThan(-1);
    expect(sparStart).toBeGreaterThan(groomStart);
    const groomBlock = actionsSrc.slice(groomStart, sparStart);
    expect(groomBlock).toContain("case 'brachio_baby':");
  });

  it('Phase 2: syncs sneeze inhale/blast morph deflation, STOMP_DANCE loop beats, and XYLOPHONE_PLAY note nonces', () => {
    const area = createDefaultPlaypen();
    const rexProfile = createInitialProfileForSpecies('rex_baby');
    rexProfile.hatched = true;
    const rex = new PetBrain(rexProfile, { x: 0, z: 0 }, 0, () => 0.4);
    rex.state = 'SNEEZING';
    rex.update(0.4, area, { x: 0, z: 1.5 });
    expect(rex.getSnapshot(area).sneezeInhaling).toBe(true);
    let blasted = false;
    for (let i = 0; i < 16; i++) {
      rex.update(0.05, area, { x: 0, z: 1.5 });
      if (rex.drainEvents().some((e) => e.type === 'sneeze_blast')) {
        blasted = true;
        break;
      }
    }
    expect(blasted).toBe(true);
    // Cheeks must deflate right after sneeze blast!
    expect(rex.getSnapshot(area).sneezeInhaling).toBe(false);

    // Brachio STOMP_DANCE emits 4 beat-locked ripples synced to the 24f (1.00s) seamless stomp_dance loop
    const brachioProfile = createInitialProfileForSpecies('brachio_baby');
    brachioProfile.hatched = true;
    const brachio = new PetBrain(brachioProfile, { x: 0, z: 0 }, 0, () => 0.4);
    brachio.state = 'IDLE';
    expect(brachio.triggerStompDance()).toBe(true);
    const beatTimes: number[] = [];
    for (let step = 1; step <= 42; step++) {
      brachio.update(0.05, area, { x: 0, z: 1.5 });
      for (const ev of brachio.drainEvents()) {
        if (ev.type === 'brachio_stomp_beat') beatTimes.push(Number((step * 0.05).toFixed(2)));
      }
    }
    expect(beatTimes.length).toBe(4);
    expect(beatTimes[0]).toBeGreaterThanOrEqual(0.35);
    expect(beatTimes[3]).toBeLessThanOrEqual(2.05);
  });
});
