import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  evaluateBloomScale,
  NestInteractionController,
  PILLAR_TO_HINT_ICON,
  TOADSTOOL_NOTE_FREQS_HZ,
  type NestTapContext,
} from '../../../src/core/gameplay/nestInteractions.ts';
import { EggNestActor } from '../../../src/render/scene/eggNestActor.ts';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import {
  createDefaultPlaypen,
  findFloorPath,
  isPointWalkable,
  NEST_CUSHION_Y_OFFSET,
  NEST_RADIUS_UPGRADED,
  sampleWanderPoint,
  setPlayAreaNestZone,
  stepFloorSafe,
} from '../../../src/core/navigation/roomGraph.ts';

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

  it('clamps nudgeFernRustle and resolves EggNestActor.hitTestHotspot via zero-GC scratch hit', () => {
    const ctrl = new NestInteractionController();
    ctrl.nudgeFernRustle(0.32);
    expect(ctrl.fernRustleTimer).toBeCloseTo(0.32, 6);
    // Does not overwrite an active rustle timer >= 0.08
    ctrl.nudgeFernRustle(0.45);
    expect(ctrl.fernRustleTimer).toBeCloseTo(0.32, 6);
    for (let i = 0; i < 3; i++) ctrl.update(0.1);
    expect(ctrl.fernRustleTimer).toBeCloseTo(0.02, 6);
    ctrl.nudgeFernRustle(0.99);
    expect(ctrl.fernRustleTimer).toBeCloseTo(0.45, 6);

    const scene = new THREE.Scene();
    const nest = new EggNestActor(scene);
    nest.setHatchedImmediate(true);
    nest.setBondVisuals(true, 2, 0.5, 0, [], false);
    nest.root.updateMatrixWorld(true);

    const ray = new THREE.Raycaster(new THREE.Vector3(0, 1.0, 0), new THREE.Vector3(0, -1, 0));
    const hit1 = nest.hitTestHotspot(ray);
    expect(hit1).toEqual({ kind: 'cushion', index: 0 });
    const hit2 = nest.hitTestHotspot(ray);
    expect(hit2).toBe(hit1); // Zero-GC scratch instance reused!

    nest.dispose();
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

  it('transitions a firefly-chasing dino cleanly into nest SLEEPING once bedtime dismisses ongoing gimmicks', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const rexProfile = createInitialProfileForSpecies('rex_baby');
    rexProfile.hatched = true;
    const rex = new PetBrain(rexProfile, { x: 0, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    rex.x = 0.75;
    rex.z = 0.45;

    // Active firefly pulls dino into FIREFLY_STALK
    rex.setFireflyStimulus({ active: true, x: 1.1, y: 0.16, z: 0.8 });
    expect(rex.state).toBe('FIREFLY_STALK');
    expect(rex.isHeadingToSleep()).toBe(false);

    // Bedtime tuck-in dismisses the firefly and sends the dino to sleep in the Cozy Nest
    rex.setFireflyStimulus(null);
    rex.toggleNap(area);
    expect(rex.isHeadingToSleep()).toBe(true);
    expect(rex.state).toBe('WANDER');

    for (let i = 0; i < 160; i++) {
      rex.setFireflyStimulus(null);
      rex.update(0.05, area, { x: 0, z: 1.8 });
      if (rex.getSnapshot(area).state === 'SLEEPING') break;
    }
    expect(rex.getSnapshot(area).state).toBe('SLEEPING');
    expect(Math.hypot(rex.x, rex.z)).toBeLessThan(0.35);
  });

  it('flies a soaring pterodactyl straight down to the nest to sleep on toggleNap', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const pteroProfile = createInitialProfileForSpecies('ptero_mini');
    pteroProfile.hatched = true;
    const ptero = new PetBrain(pteroProfile, { x: 0, z: 0 }, 0, () => 0.5);
    ptero.state = 'FLY_PATROL';
    ptero.x = 0.9;
    ptero.y = 1.25;
    ptero.z = -0.6;

    // Active thermal updraft pulls ptero into THERMAL_SOAR
    ptero.setThermalStimulus({ active: true, x: 0.9, z: -0.6, baseY: 0.08, topY: 2.0, radius: 0.5 });
    expect(ptero.state).toBe('THERMAL_SOAR');

    // Bedtime dismisses thermal and calls ptero down to the nest
    ptero.setThermalStimulus(null);
    ptero.toggleNap(area);
    expect(ptero.isHeadingToSleep()).toBe(true);
    expect(ptero.state).toBe('FLY_TO_TARGET');

    for (let i = 0; i < 200; i++) {
      ptero.setThermalStimulus(null);
      ptero.update(0.05, area, { x: 0, z: 1.8 });
      if (ptero.getSnapshot(area).state === 'SLEEPING') break;
    }
    expect(ptero.getSnapshot(area).state).toBe('SLEEPING');
    expect(ptero.y).toBeCloseTo(area.floorY + NEST_CUSHION_Y_OFFSET, 3);
    expect(Math.hypot(ptero.x, ptero.z)).toBeLessThan(0.4);
  });

  it('curves normal floor paths, wander samples & sliding steps cleanly around the circular NestZone', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    setPlayAreaNestZone(area, 0, 0, 8, true);

    expect(area.nestZone?.radius).toBe(NEST_RADIUS_UPGRADED);
    expect(isPointWalkable(area, 0, 0)).toBe(false);
    expect(isPointWalkable(area, 0.25, 0.15)).toBe(false);
    expect(isPointWalkable(area, 0, 0.56)).toBe(true);

    // Walking straight from behind the Lv 8 Vine Arch (-Z) to front (+Z) curves smoothly around the nest!
    const path = findFloorPath(area, 0, -1.2, 0, 1.2);
    expect(path.length).toBeGreaterThanOrEqual(2);
    let prev = { x: 0, z: -1.2 };
    for (const wp of path) {
      for (let s = 1; s <= 12; s++) {
        const t = s / 12;
        const px = prev.x + (wp.x - prev.x) * t;
        const pz = prev.z + (wp.z - prev.z) * t;
        expect(Math.hypot(px, pz)).toBeGreaterThanOrEqual(NEST_RADIUS_UPGRADED - 0.025);
      }
      prev = wp;
    }

    // Wandering never chooses a destination inside the nest sanctuary
    let seed = 17;
    const rng = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x80000000;
    };
    for (let i = 0; i < 20; i++) {
      const pt = sampleWanderPoint(area, 0.65, 0.65, rng);
      expect(Math.hypot(pt.x, pt.z)).toBeGreaterThanOrEqual(NEST_RADIUS_UPGRADED - 0.001);
    }

    // Sliding step approaching the rim glides tangentially instead of entering the twigs
    const slid = stepFloorSafe(area, 0.08, NEST_RADIUS_UPGRADED + 0.03, 0.0, NEST_RADIUS_UPGRADED - 0.06);
    expect(Math.hypot(slid.x, slid.z)).toBeGreaterThanOrEqual(NEST_RADIUS_UPGRADED - 0.001);
  });

  it('routes bedtime around the back vine arch to the open front rim, hops cleanly into the leaf cushion, and hops out on wake-up', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    setPlayAreaNestZone(area, 0, 0, 8, true);

    const rexProfile = createInitialProfileForSpecies('rex_baby');
    rexProfile.hatched = true;
    const rex = new PetBrain(rexProfile, { x: 0, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    rex.x = 0.0;
    rex.z = -1.05; // Directly behind the Lv 8 Vine Arch!

    rex.toggleNap(area);
    expect(rex.state).toBe('WANDER');

    let sawHopIn = false;
    let peakHopInY = 0;
    let enteredFromFront = false;
    let clippedWhileWalking = false;

    for (let i = 0; i < 260; i++) {
      rex.update(0.05, area, { x: 0, z: 1.7 });
      const st = rex.getSnapshot(area).state;
      if (st === 'WANDER' && Math.hypot(rex.x, rex.z) < NEST_RADIUS_UPGRADED - 0.04) {
        clippedWhileWalking = true;
      }
      if (st === 'HOP_UP') {
        if (!sawHopIn && rex.z > 0.25) {
          enteredFromFront = true;
        }
        sawHopIn = true;
        if (rex.y > peakHopInY) peakHopInY = rex.y;
      }
      if (st === 'SLEEPING') break;
    }

    expect(clippedWhileWalking).toBe(false);
    expect(sawHopIn).toBe(true);
    expect(enteredFromFront).toBe(true);
    expect(peakHopInY).toBeGreaterThan(area.floorY + 0.11);
    expect(rex.getSnapshot(area).state).toBe('SLEEPING');
    expect(Math.hypot(rex.x, rex.z)).toBeLessThan(0.15);
    expect(rex.y).toBeCloseTo(area.floorY + NEST_CUSHION_Y_OFFSET, 3);

    // Now wake up: stretches cozily in bed, then hops cleanly out over the front rim onto walkable floor!
    rex.toggleNap(area);
    expect(rex.getSnapshot(area).state).toBe('TRICK');
    let sawHopOut = false;
    let peakHopOutY = 0;
    for (let i = 0; i < 120; i++) {
      rex.update(0.05, area, { x: 0, z: 1.7 });
      const st = rex.getSnapshot(area).state;
      if (st === 'HOP_DOWN') {
        sawHopOut = true;
        if (rex.y > peakHopOutY) peakHopOutY = rex.y;
      }
      if (sawHopOut && st === 'IDLE') break;
    }
    expect(sawHopOut).toBe(true);
    expect(peakHopOutY).toBeGreaterThan(area.floorY + 0.1);
    expect(rex.getSnapshot(area).state).toBe('IDLE');
    expect(Math.hypot(rex.x, rex.z)).toBeGreaterThanOrEqual(NEST_RADIUS_UPGRADED);
    expect(rex.y).toBeCloseTo(area.floorY, 3);
  });

  it('hops a freshly hatched dino cleanly over the front nest rim onto the living room floor', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    setPlayAreaNestZone(area, 0, 0, 1, true);

    const rexProfile = createInitialProfileForSpecies('rex_baby');
    rexProfile.hatched = false;
    const rex = new PetBrain(rexProfile, { x: 0, z: 0 }, 0, () => 0.5);
    expect(rex.getSnapshot(area).state).toBe('EGG_IDLE');

    for (let t = 0; t < 4; t++) rex.tapEgg();
    expect(rex.getSnapshot(area).state).toBe('EGG_HATCHING');

    let sawHopOut = false;
    for (let i = 0; i < 90; i++) {
      rex.update(0.05, area, { x: 0, z: 1.6 });
      const st = rex.getSnapshot(area).state;
      if (st === 'HOP_DOWN') sawHopOut = true;
      if (sawHopOut && st === 'IDLE') break;
    }
    expect(sawHopOut).toBe(true);
    expect(rex.getSnapshot(area).state).toBe('IDLE');
    expect(Math.hypot(rex.x, rex.z)).toBeGreaterThanOrEqual(area.nestZone!.radius);
  });

  it('guards nest bedtime tuck-in to dismiss ongoing gimmicks via GimmickCoordinator and honor cushion taps over active tools', () => {
    const hotspotsSrc = readFileSync(resolve(process.cwd(), 'src/app/worldHotspots.ts'), 'utf8');
    const adapterSrc = readFileSync(resolve(process.cwd(), 'src/render/toys/gimmickAdapter.ts'), 'utf8');
    // Bedtime tuck-in calls the unified bedtime routine that delegates to GimmickCoordinator
    const tuckInIdx = hotspotsSrc.indexOf("case 'tuck_in_call':");
    expect(tuckInIdx).toBeGreaterThan(-1);
    const tuckInBlock = hotspotsSrc.slice(tuckInIdx, tuckInIdx + 360);
    expect(tuckInBlock).toContain('callDinosToBedtime()');

    // callDinosToBedtime delegates full teardown to gimmicks.transition('bedtime', ...)
    const poolSrc = readFileSync(resolve(process.cwd(), 'src/app/companionPool.ts'), 'utf8');
    const bedtimeIdx = poolSrc.indexOf('public callDinosToBedtime(): void {');
    expect(bedtimeIdx).toBeGreaterThan(-1);
    const bedtimeBlock = poolSrc.slice(bedtimeIdx, bedtimeIdx + 360);
    expect(bedtimeBlock).toContain("transition('bedtime'");

    // Production GimmickRuntimeAdapter routes ToyManager-rendered teardowns through ToyManager.dismissGimmick()
    // and routes bubbles/snowball directly through toySims.clearGimmick() (no double-routing)
    for (const id of [
      'firefly',
      'fetch_ball',
      'tug_rope',
      'thermal',
      'sky_hoops',
      'melon_bowling',
      'xylophone',
      'welcome_gift',
    ]) {
      expect(adapterSrc).toContain(`toys.dismissGimmick('${id}')`);
    }
    expect(adapterSrc).toContain("toySims.clearGimmick('bubbles')");
    expect(adapterSrc).toContain("toySims.clearGimmick('snowball')");

    // Nest cushion tap works even while a non-hand ongoing gimmick tool is active
    const inputDirectorSrc = readFileSync(resolve(process.cwd(), 'src/app/inputDirector.ts'), 'utf8');
    expect(inputDirectorSrc).toContain(
      "if (tool !== 'hand' && host.hotspots.hitsNestCushionByRay(raycaster))",
    );
  });
});
