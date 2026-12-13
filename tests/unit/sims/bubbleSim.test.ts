import { describe, expect, it } from 'vitest';
import { BubbleSim, MAX_SOAP_BUBBLES } from '../../../src/core/sims/bubbleSim.ts';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import {
  createInitialProfileForSpecies,
  getThoughtBubbleForMood,
  isThoughtFulfilledByCategory,
} from '../../../src/core/domain/petState.ts';

describe('BubbleSim (Pure-TS Floating Soap Bubbles)', () => {
  it('spawns, drifts upward with buoyancy, bounces inside room walls, and self-pops near ceiling', () => {
    const sim = new BubbleSim(() => 0.5);
    const area = createDefaultPlaypen(0, 0, 0, 1.5);
    const b = sim.spawnBubble(0, 0.35, 0, 0.2, 0.12, 0, 'medium');
    expect(sim.getActiveCount()).toBe(1);

    for (let i = 0; i < 40; i++) {
      sim.step(0.05, area);
    }
    expect(b.active).toBe(true);
    expect(b.y).toBeGreaterThan(0.5);
    expect(Math.abs(b.x)).toBeLessThanOrEqual(area.halfWidth);

    // Push near ceiling and verify clean self-pop event
    b.y = area.floorY + 2.31;
    sim.step(0.05, area);
    sim.step(0.05, area);
    const pops = sim.drainPopEvents();
    expect(pops.length).toBeGreaterThanOrEqual(1);
    expect(sim.getActiveCount()).toBe(0);
  });

  it('respects the 16-bubble zero-GC pool cap and recycles oldest bubble', () => {
    const sim = new BubbleSim(() => 0.5);
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    for (let i = 0; i < MAX_SOAP_BUBBLES + 5; i++) {
      sim.spawnBubble(0, 0.4, 0);
      sim.step(0.02, area);
    }
    expect(sim.getActiveCount()).toBe(MAX_SOAP_BUBBLES);
  });

  it('pops bubbles near player fingertips and filters targets by species reach height', () => {
    const sim = new BubbleSim(() => 0.5);
    const lowGiant = sim.spawnBubble(0.4, 0.38, 0.2, 0, 0.06, 0, 'giant');
    const highSmall = sim.spawnBubble(0.3, 1.35, 0.1, 0, 0.14, 0, 'small');

    // Ground Trike selects the low giant bubble, NOT the ceiling bubble
    const trikeTarget = sim.findTargetForSpecies('trike_baby', 0, 0, 0, 0);
    expect(trikeTarget?.id).toBe(lowGiant.id);

    // Flying Pterodactyl selects the high bubble (and doesn't steal Trike's claimed bubble)
    const pteroTarget = sim.findTargetForSpecies('ptero_mini', 0, 1.0, 0, 0);
    expect(pteroTarget?.id).toBe(highSmall.id);

    // Player fingertip pop works cleanly
    const popped = sim.popNearPoint(highSmall.x, highSmall.y, highSmall.z, 0.06, true);
    expect(popped).not.toBeNull();
    expect(popped?.byPlayer).toBe(true);
    expect(sim.getActiveCount()).toBe(1);
  });

  it('prevents Brachiosaurus from chasing its own puffed bubbles while letting players & Playdate buddies pop them', () => {
    const sim = new BubbleSim(() => 0.5);
    const puffed = sim.spawnBubble(0.25, 0.52, 0.15, 0.1, 0.08, 0.1, 'giant', 'brachio_baby');

    // Brachiosaurus ignores bubbles it puffed itself (no infinite puff -> chase -> puff loop!)
    expect(sim.findTargetForSpecies('brachio_baby', 0, 0, 0, 0)).toBeNull();

    // Playdate buddies CAN still chase and pop Brachio's giant puffed bubbles!
    const rexTarget = sim.findTargetForSpecies('rex_baby', 0, 0, 0, 0);
    expect(rexTarget?.id).toBe(puffed.id);
    expect(rexTarget?.spawnedBy).toBe('brachio_baby');

    // Player fingertip pop works normally on Brachio's puffed bubbles too!
    const popped = sim.popNearPoint(puffed.x, puffed.y, puffed.z, 0.06, true);
    expect(popped?.id).toBe(puffed.id);
    expect(sim.getActiveCount()).toBe(0);
  });

  it('terminates cleanly after Brachiosaurus pops a player bubble and puffs 3 giant bubbles back', () => {
    const sim = new BubbleSim(() => 0.5);
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const profile = createInitialProfileForSpecies('brachio_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);
    const playerPos = { x: 0, z: 1.4 };

    // Spawn a single reachable player bubble right in front of Brachiosaurus
    sim.spawnBubble(0.18, 0.52, 0.18, 0, 0.04, 0, 'medium');

    let popEvents = 0;
    let puffEvents = 0;
    let sawSelfChaseAfterPuff = false;

    for (let step = 0; step < 260; step++) {
      const dt = 0.05;
      sim.step(dt, area);
      sim.drainPopEvents();

      const target =
        sim.getActiveCount() > 0
          ? sim.findTargetForSpecies('brachio_baby', brain.x, brain.y, brain.z, area.floorY)
          : null;
      brain.setBubbleStimulus(target);
      brain.update(dt, area, playerPos);

      const events = brain.drainEvents();
      for (const ev of events) {
        if (ev.type === 'bubble_pop') {
          popEvents += 1;
          sim.popById(ev.bubbleId, false, 'brachio_baby');
        } else if (ev.type === 'brachio_bubble_puff') {
          puffEvents += 1;
          for (let b = 0; b < 3; b++) {
            const spread = (b - 1) * 0.24;
            sim.spawnBubble(
              ev.x + Math.cos(brain.yaw) * spread * 0.35,
              ev.y + b * 0.04,
              ev.z - Math.sin(brain.yaw) * spread * 0.35,
              Math.sin(brain.yaw) * 0.42 + Math.cos(brain.yaw) * spread,
              0.2 + b * 0.04,
              Math.cos(brain.yaw) * 0.42 - Math.sin(brain.yaw) * spread,
              'giant',
              'brachio_baby',
            );
          }
        }
      }

      if (puffEvents > 0 && brain.getSnapshot(area).state === 'BUBBLE_CHASE') {
        sawSelfChaseAfterPuff = true;
      }
    }

    expect(popEvents).toBe(1);
    expect(puffEvents).toBe(1);
    expect(sawSelfChaseAfterPuff).toBe(false);
  });

  it('rejects self-spawned bubble stimuli directly in PetBrain as defense-in-depth', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const profile = createInitialProfileForSpecies('brachio_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);

    brain.setBubbleStimulus({
      id: 42,
      x: 0.2,
      y: 0.5,
      z: 0.2,
      radius: 0.075,
      sizeTier: 'giant',
      spawnedBy: 'brachio_baby',
    });
    brain.update(0.05, area, { x: 0, z: 1.4 });
    expect(brain.getSnapshot(area).state).not.toBe('BUBBLE_CHASE');
    expect(brain.getSnapshot(area).state).not.toBe('BUBBLE_POP');
  });

  it('releases stale bubble claims when bubbles float out of ground reach and protects active Playdate states', () => {
    const sim = new BubbleSim(() => 0.5);
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const bubble = sim.spawnBubble(0.25, 0.52, 0.15, 0, 0.08, 0, 'giant', 'brachio_baby');

    // Rex claims the bubble while low
    expect(sim.findTargetForSpecies('rex_baby', 0, 0, 0, 0)?.id).toBe(bubble.id);
    // Bubble floats above Rex's 0.78m reach -> Rex's query releases its stale claim so Ptero can target it!
    bubble.y = 0.95;
    expect(sim.findTargetForSpecies('rex_baby', 0, 0, 0, 0)).toBeNull();
    expect(sim.findTargetForSpecies('ptero_mini', 0, 1.0, 0, 0)?.id).toBe(bubble.id);

    // Active Playdate choreography states never accept bubble stimuli (and canTrackOrChaseBubble() is false!)
    const rexProf = createInitialProfileForSpecies('rex_baby');
    rexProf.hatched = true;
    const rex = new PetBrain(rexProf, { x: -0.4, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    expect(rex.startBuddySpar('trike_baby', 0.4, 0, area)).toBe(true);
    expect(rex.canTrackOrChaseBubble()).toBe(false);
    rex.setBubbleStimulus({
      id: 99,
      x: 0.1,
      y: 0.4,
      z: 0.1,
      radius: 0.05,
      sizeTier: 'medium',
      spawnedBy: null,
    });
    expect(rex.state).toBe('BUDDY_SPAR');
  });
});

describe('Diegetic Thought Bubbles (Pure-TS Mood Mapping)', () => {
  it('maps hungry and playful moods to species-specific zero-text icons', () => {
    expect(getThoughtBubbleForMood('hungry', 'rex_baby')).toBe('food_berry');
    expect(getThoughtBubbleForMood('hungry', 'ptero_mini')).toBe('food_fish');
    expect(getThoughtBubbleForMood('hungry', 'trike_baby')).toBe('food_fern');
    expect(getThoughtBubbleForMood('hungry', 'brachio_baby')).toBe('food_leaves');

    expect(getThoughtBubbleForMood('playful', 'rex_baby')).toBe('play_tug_rope');
    expect(getThoughtBubbleForMood('playful', 'rex_baby', true)).toBe('play_bubbles');
    expect(getThoughtBubbleForMood('playful', 'ptero_mini')).toBe('play_bubbles');
    expect(getThoughtBubbleForMood('playful', 'trike_baby')).toBe('play_melon');
    expect(getThoughtBubbleForMood('playful', 'brachio_baby')).toBe('play_ring');

    expect(getThoughtBubbleForMood('affectionate', 'rex_baby')).toBe('pet_heart');
    expect(getThoughtBubbleForMood('sleepy', 'trike_baby')).toBe('sleep_moon');
    expect(getThoughtBubbleForMood('curious', 'ptero_mini')).toBe('curious_sparkle');
  });

  it('recognizes Mood-Match fulfillment categories for thought-bubble pop celebrations', () => {
    expect(isThoughtFulfilledByCategory('food_fern', 'feed')).toBe(true);
    expect(isThoughtFulfilledByCategory('food_leaves', 'feed')).toBe(true);
    expect(isThoughtFulfilledByCategory('play_ring', 'aerial_melon')).toBe(true);
    expect(isThoughtFulfilledByCategory('play_bubbles', 'bubbles')).toBe(true);
    expect(isThoughtFulfilledByCategory('pet_heart', 'pet')).toBe(true);
    expect(isThoughtFulfilledByCategory('sleep_moon', 'feed')).toBe(false);
  });
});
