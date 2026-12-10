import { describe, expect, it } from 'vitest';
import { BubbleSim, MAX_SOAP_BUBBLES } from '../src/core/bubbles.ts';
import { createDefaultPlaypen } from '../src/core/roomGraph.ts';
import { getThoughtBubbleForMood, isThoughtFulfilledByCategory } from '../src/core/petState.ts';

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
});

describe('Diegetic Thought Bubbles (Pure-TS Mood Mapping)', () => {
  it('maps hungry and playful moods to species-specific zero-text icons', () => {
    expect(getThoughtBubbleForMood('hungry', 'rex_baby')).toBe('food_berry');
    expect(getThoughtBubbleForMood('hungry', 'ptero_mini')).toBe('food_fish');
    expect(getThoughtBubbleForMood('hungry', 'trike_baby')).toBe('food_fern');
    expect(getThoughtBubbleForMood('hungry', 'brachio_baby')).toBe('food_leaves');

    expect(getThoughtBubbleForMood('playful', 'rex_baby')).toBe('play_ball');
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
