import { describe, expect, it } from 'vitest';
import { PetBrain, createBrainFrameInputs } from '../../../src/core/brain/petBrain.ts';
import { resolveBasketStimulusForSlot } from '../../../src/app/toyBasketBridge.ts';
import { createInitialMoods, createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { ALL_SPECIES_IDS } from '../../../src/core/domain/species.ts';
import { getActivitySpecById } from '../../../src/core/mind/activityCatalog.ts';
import { createMindDecisionTrace, selectBestMindActivity } from '../../../src/core/mind/mindScorer.ts';
import {
  createRoomInterestPool,
  findBestInterestByKind,
  populateRoomInterests,
} from '../../../src/core/mind/roomInterestCatalog.ts';
import { createShortTermMemory } from '../../../src/core/mind/shortTermMemory.ts';
import { createMindEnvironmentSnapshot } from '../../../src/core/mind/types.ts';
import { createDefaultPlaypen, setPlayAreaNestZone } from '../../../src/core/navigation/roomGraph.ts';
import {
  ALL_BASKET_TOY_KINDS,
  LIVING_ROOM_BASKET_X,
  LIVING_ROOM_BASKET_Z,
  TOY_BASKET_RADIUS,
  ToyBasketSim,
  computeDefaultArBasketSpot,
  isBalloonCelebrateStreak,
} from '../../../src/core/sims/toyBasketSim.ts';

function createHatchedBrain(speciesId: (typeof ALL_SPECIES_IDS)[number], x = 0, z = 0): PetBrain {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  const brain = new PetBrain(profile, { x, z }, 0, () => 0.42);
  brain.setNestPosition(x, 0, z);
  return brain;
}

describe('ToyBasketSim — Portable Living Room & AR Toy Basket + 4 Basket Toys', () => {
  it('places cleanly in Living Room and computes a walkable, nest-clear AR spot', () => {
    const sim = new ToyBasketSim(() => 0.5);
    const area = createDefaultPlaypen(2.2, 2.2, 0);
    setPlayAreaNestZone(area, 0, 0, 4, true);

    sim.placeInLivingRoom(0);
    expect(sim.placed).toBe(true);
    expect(sim.placementMode).toBe('living_room');
    expect(sim.basketX).toBeCloseTo(LIVING_ROOM_BASKET_X, 3);
    expect(sim.basketZ).toBeCloseTo(LIVING_ROOM_BASKET_Z, 3);

    const arSpot = computeDefaultArBasketSpot({ x: 0, y: 0, z: 0 }, area, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(arSpot.x, arSpot.z)).toBeGreaterThan(TOY_BASKET_RADIUS + 0.35);

    sim.placeInAr(arSpot.x, arSpot.y, arSpot.z, 0.5, true);
    expect(sim.placementMode).toBe('ar');
    expect(sim.basketBloomAge).toBe(0);
    sim.step(0.5, area);
    expect(sim.basketBloomAge).toBeGreaterThan(0.1);

    sim.hideBasket();
    expect(sim.placed).toBe(false);
    expect(sim.placementMode).toBe('hidden');
  });

  it('cycles all 4 basket toys for player taps and avoids immediate repeats for dino picks', () => {
    const sim = new ToyBasketSim(() => 0.25);
    const seen = [
      sim.pickNextKindForPlayer(),
      sim.pickNextKindForPlayer(),
      sim.pickNextKindForPlayer(),
      sim.pickNextKindForPlayer(),
    ];
    expect(seen).toEqual([...ALL_BASKET_TOY_KINDS]);

    let prev = sim.pickKindForDino('rex_baby');
    for (let i = 0; i < 6; i++) {
      const next = sim.pickKindForDino('rex_baby');
      expect(next).not.toBe(prev);
      prev = next;
    }
  });

  it('Squeaky Duck bounces, squeaks, supports dino carry/release, and rests cleanly without re-stimulating', () => {
    const sim = new ToyBasketSim(() => 0.5);
    const area = createDefaultPlaypen(2.2, 2.2, 0);
    sim.placeInLivingRoom(0);

    sim.popToyOut('squeaky_duck', area, 0, 0, false);
    expect(sim.activeKind).toBe('squeaky_duck');
    expect(sim.squeakNonce).toBeGreaterThanOrEqual(1);

    let squeaks = 0;
    for (let i = 0; i < 60; i++) {
      const evs = sim.step(1 / 30, area);
      for (const e of evs) {
        if (e.type === 'basket_duck_squeak') squeaks++;
      }
    }
    expect(squeaks).toBeGreaterThanOrEqual(1);
    expect(sim.getStimulus()?.kind).toBe('squeaky_duck');

    // Carry & drop transitions cleanly into passive resting -> null stimulus!
    sim.dinoPlayDuck('rex_baby', 0, 1, true);
    expect(sim.phase).toBe('carried');
    expect(sim.getStimulus()?.phase).toBe('carried');
    expect(sim.getStimulus()?.carrierSpecies).toBe('rex_baby');

    sim.step(1 / 30, area, { carrierMouth: { x: 0.4, y: 0.22, z: 0.3 }, carrierIsFlyer: false });
    expect(sim.x).toBeCloseTo(0.4, 3);

    sim.dinoDropCarriedToy(0.4, 0, 0.3, false);
    expect(sim.phase).toBe('resting');
    expect(sim.getStimulus()).toBeNull();

    // Player tap wakes it back up!
    expect(sim.interactWithActiveToy(area, 0, 0)).toBe('squeaky_duck');
    expect(sim.phase).toBe('active');
    expect(sim.getStimulus()?.kind).toBe('squeaky_duck');
  });

  it('Keepy-Uppy Balloon tracks bounce streaks, celebrates at streak 3, and stays bounded in room', () => {
    const sim = new ToyBasketSim(() => 0.5);
    const area = createDefaultPlaypen(2.2, 2.2, 0);
    sim.placeInAr(0.9, 0, 0.2, 0, false);

    sim.popToyOut('keepy_balloon', area, 0, 0, false);
    expect(sim.activeKind).toBe('keepy_balloon');

    const b1 = sim.batBalloon(0, 0, false, area);
    expect(b1.streak).toBe(1);
    expect(b1.celebrate).toBe(false);
    const b2 = sim.batBalloon(0, 0, true, area);
    expect(b2.streak).toBe(2);
    expect(b2.celebrate).toBe(false);
    const b3 = sim.batBalloon(0, 0, false, area);
    expect(b3.streak).toBe(3);
    expect(b3.celebrate).toBe(true);

    for (let i = 0; i < 90; i++) {
      sim.step(1 / 30, area);
      expect(sim.y).toBeGreaterThanOrEqual(0.2);
      expect(sim.y).toBeLessThanOrEqual(1.55);
    }
  });

  it('Musical Jack-in-the-Box plays 6 escalating wind notes and POPS with hinged lid & spring puppet', () => {
    const sim = new ToyBasketSim(() => 0.5);
    const area = createDefaultPlaypen(2.2, 2.2, 0);
    sim.placeInLivingRoom(0);
    sim.popToyOut('jack_box', area, 0.6, 0.3, false);
    expect(sim.jackPhase).toBe('winding');

    const notes: number[] = [];
    let popped = false;
    for (let i = 0; i < 120; i++) {
      const evs = sim.step(1 / 30, area);
      for (const e of evs) {
        if (e.type === 'basket_jack_wind_note') notes.push(e.noteIndex);
        if (e.type === 'basket_jack_pop') popped = true;
      }
    }
    expect(notes).toEqual([0, 1, 2, 3, 4, 5]);
    expect(popped).toBe(true);
    expect(sim.jackPhase).toBe('popped');
    expect(sim.jackLidAngle).toBeGreaterThan(1.2);
    expect(sim.jackPuppetHeight).toBeGreaterThan(0.5);

    // Tapping popped Jack-in-the-Box tucks puppet back in and starts winding again!
    sim.interactWithActiveToy(area);
    expect(sim.jackPhase).toBe('winding');
    expect(sim.jackPuppetHeight).toBe(0);
  });

  it('Cozy Snuggle Plushie carries cleanly to nest/player and auto-tucks after resting TTL', () => {
    const sim = new ToyBasketSim(() => 0.2);
    const area = createDefaultPlaypen(2.2, 2.2, 0);
    sim.placeInAr(0.8, 0, 0.2, 0, false);
    sim.popToyOut('cuddle_plush', area, 0, 0, false);

    expect(sim.dinoPickUpToy('brachio_baby')).toBe(true);
    expect(sim.phase).toBe('carried');
    sim.dinoDropCarriedToy(0.1, 0, 0.1, true);
    expect(sim.phase).toBe('resting');

    // Resting TTL (14 s) automatically tucks toy cleanly back into the basket
    for (let i = 0; i < 600 && sim.hasActiveToy(); i++) {
      sim.step(0.035, area);
    }
    expect(sim.hasActiveToy()).toBe(false);
    expect(sim.phase).toBe('in_basket');

    // Non-finite or non-positive dt never poisons state
    sim.step(Number.NaN, area);
    sim.step(-0.5, area);
    expect(Number.isFinite(sim.x)).toBe(true);
    expect(isBalloonCelebrateStreak(3)).toBe(true);
    expect(isBalloonCelebrateStreak(10)).toBe(true);
    expect(isBalloonCelebrateStreak(4)).toBe(false);
  });

  it('emits room_toy_basket in AR only when no toy is active, and gates basket_bubble_raid to Living Room only', () => {
    const area = createDefaultPlaypen(2.2, 2.2, 0);
    const pool = createRoomInterestPool();
    const env = createMindEnvironmentSnapshot();

    // AR mode (livingRoomVisible = false, toyBasketPlaced = true, no active toy)
    env.livingRoomVisible = false;
    env.toyBasketPlaced = true;
    env.toyBasketX = 0.92;
    env.toyBasketY = 0;
    env.toyBasketZ = 0.34;
    env.toyBasketHasActiveToy = false;
    populateRoomInterests(pool, area, env, 0, 0, 0, 1.2, 0, 0);
    const basketInterest = findBestInterestByKind(pool, 'room_toy_basket', 0, 0);
    expect(basketInterest).not.toBeNull();
    expect(basketInterest?.x).toBeCloseTo(0.92, 3);
    expect(basketInterest?.salience).toBeGreaterThan(0.85);

    // Living-Room-only basket_bubble_raid must NEVER be selected in AR mode!
    const bubbleRaidSpec = getActivitySpecById('basket_bubble_raid')!;
    const trace = createMindDecisionTrace();
    const arPick = selectBestMindActivity(
      {
        speciesId: 'rex_baby',
        moods: createInitialMoods(),
        bondLevel: 2,
        quirk: null,
        energyRhythm: 0.7,
        timeOfDay: 'morning',
        playerIdleSec: 12,
        dinoX: 0,
        dinoZ: 0,
        playerX: 0,
        playerZ: 1.2,
        isFlying: false,
        onElevatedSurface: false,
        livingRoomVisible: false,
        interests: pool,
        memory: createShortTermMemory(),
        cooldowns: [],
        rng: () => 0.5,
      },
      trace,
      [bubbleRaidSpec],
    );
    expect(arPick).toBeNull();

    // When a basket toy is already active, room_toy_basket must NOT be emitted
    env.toyBasketHasActiveToy = true;
    populateRoomInterests(pool, area, env, 0, 0, 0, 1.2, 0, 0);
    expect(findBestInterestByKind(pool, 'room_toy_basket', 0, 0)).toBeNull();

    const pickSpec = getActivitySpecById('basket_toy_pick');
    expect(pickSpec).not.toBeNull();
    expect(pickSpec!.requiredInterest).toBe('room_toy_basket');
    expect(pickSpec!.beats.some((b) => b.propAction === 'pick_basket_toy')).toBe(true);
  });

  it('closed-loop simulation completes carry-shake-drop (squeaky_duck) and carry-deliver-nuzzle (cuddle_plush) without sticking', () => {
    const area = createDefaultPlaypen(0, 0, 0);

    // 1. Rex squeaky_duck full closed-loop: pickup (carryNow=true) -> shake -> release (carryNow=false) -> resting!
    {
      const brain = createHatchedBrain('rex_baby', 0, 0);
      const sim = new ToyBasketSim(() => 0.4);
      sim.placeInAr(0.7, 0, 0.2, 0, false);
      sim.popToyOut('squeaky_duck', area, 0.15, 0.15, false);
      sim.x = 0.2;
      sim.y = 0;
      sim.z = 0.1;
      sim.vx = 0;
      sim.vy = 0;
      sim.vz = 0;
      sim.phase = 'active';
      const inputs = createBrainFrameInputs();
      inputs.playerPos.x = 0;
      inputs.playerPos.z = 1.4;
      let sawCarry = false;
      let sawRelease = false;
      for (let i = 0; i < 240 && !sim.isResting(); i++) {
        inputs.basketToy = sim.getStimulus();
        brain.update(1 / 30, area, inputs);
        for (const ev of brain.drainEvents()) {
          if (ev.type === 'basket_duck_play') {
            sim.dinoPlayDuck('rex_baby', ev.dirX, ev.dirZ, ev.carryNow);
            if (ev.carryNow) sawCarry = true;
            else sawRelease = true;
          }
        }
        sim.step(1 / 30, area);
      }
      expect(sawCarry).toBe(true);
      expect(sawRelease).toBe(true);
      expect(sim.phase).toBe('resting');
    }

    // 2. Brachio cuddle_plush full closed-loop: pickup -> walk to target -> basket_toy_drop -> resting!
    {
      const brain = createHatchedBrain('brachio_baby', 0, 0);
      const sim = new ToyBasketSim(() => 0.2);
      sim.placeInAr(0.7, 0, 0.2, 0, false);
      sim.popToyOut('cuddle_plush', area, 0.2, 0.1, false);
      sim.x = 0.22;
      sim.y = 0;
      sim.z = 0.1;
      sim.vx = 0;
      sim.vy = 0;
      sim.vz = 0;
      sim.phase = 'active';
      const inputs = createBrainFrameInputs();
      inputs.playerPos.x = 0;
      inputs.playerPos.z = 1.2;
      let sawPickup = false;
      let sawDrop = false;
      for (let i = 0; i < 240; i++) {
        inputs.basketToy = sim.getStimulus();
        brain.update(1 / 30, area, inputs);
        for (const ev of brain.drainEvents()) {
          if (ev.type === 'basket_plush_pickup') {
            sim.dinoPickUpToy('brachio_baby');
            sawPickup = true;
          } else if (ev.type === 'basket_toy_drop') {
            sim.dinoDropCarriedToy(ev.x, area.floorY, ev.z, ev.atNest);
            sawDrop = true;
          }
        }
        sim.step(1 / 30, area);
      }
      expect(sawPickup).toBe(true);
      expect(sawDrop).toBe(true);
      expect(sim.phase).toBe('resting');
    }

    // 3. Playdate picker ownership: non-lead buddy that picks a toy gets its own stimulus!
    const sim = new ToyBasketSim(() => 0.4);
    sim.placeInAr(0.8, 0, 0.2, 0, false);
    sim.popToyOut('squeaky_duck', area, 0, 0, true, 'trike_baby');
    const stim = sim.getStimulus();
    expect(resolveBasketStimulusForSlot(stim, 'trike_baby', 'rex_baby', true)).not.toBeNull();
    expect(resolveBasketStimulusForSlot(stim, 'rex_baby', 'rex_baby', true)).toBeNull();
  });

  it('PetBrain handles BASKET_TOY_APPROACH -> BASKET_TOY_PLAY, Jack startle, and clearGimmick across all 4 species', () => {
    const area = createDefaultPlaypen(2.2, 2.2, 0);
    for (const speciesId of ALL_SPECIES_IDS) {
      const brain = createHatchedBrain(speciesId, 0, 0);
      const sim = new ToyBasketSim(() => 0.4);
      sim.placeInAr(0.7, 0, 0.2, 0, false);
      sim.popToyOut('squeaky_duck', area, 0.15, 0.15, false);
      // Settle duck immediately onto floor right near dino
      sim.x = 0.22;
      sim.y = 0;
      sim.z = 0.12;
      sim.phase = 'active';

      const inputs = createBrainFrameInputs();
      inputs.playerPos.x = 0;
      inputs.playerPos.z = 1.4;
      inputs.basketToy = sim.getStimulus();

      let enteredBasketState = false;
      let emittedDuckEvent = false;
      for (let i = 0; i < 90; i++) {
        brain.update(1 / 30, area, inputs);
        if (brain.state === 'BASKET_TOY_APPROACH' || brain.state === 'BASKET_TOY_PLAY') {
          enteredBasketState = true;
        }
        for (const ev of brain.drainEvents()) {
          if (ev.type === 'basket_duck_play') emittedDuckEvent = true;
        }
      }
      expect(enteredBasketState, `${speciesId} should approach/play with basket toy`).toBe(true);
      expect(emittedDuckEvent, `${speciesId} should play with squeaky duck`).toBe(true);

      // Jack-in-the-Box startle works cleanly & clearGimmick resets atomically!
      expect(brain.triggerJackBoxStartle(0.3, 0.2)).toBe(true);
      expect(brain.state).toBe('BASKET_TOY_PLAY');
      brain.clearGimmick('toy_basket');
      expect(brain.state).not.toBe('BASKET_TOY_PLAY');
      expect(brain.state).not.toBe('BASKET_TOY_APPROACH');
    }
  });
});
