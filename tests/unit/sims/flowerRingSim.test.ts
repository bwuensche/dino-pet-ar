import { describe, expect, it } from 'vitest';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import {
  FLOWER_RING_FLOOR_Y_OFFSET,
  FLOWER_RING_GRAVITY,
  FLOWER_RING_MAX_THROW_SPEED,
  FLOWER_RING_OUTER_RADIUS,
  FLOWER_RING_TOSS_FLIGHT_TIME,
  FLOWER_RING_TTL_SEC,
  FlowerRingSim,
} from '../../../src/core/sims/flowerRingSim.ts';

describe('FlowerRingSim (Pure-TS Brachiosaurus Long-Neck Flower Ring-Toss)', () => {
  it('increments monotonic id on hold and release and reuses zero-GC stimulus object', () => {
    const sim = new FlowerRingSim();
    expect(sim.getStimulus()).toBeNull();

    sim.hold(0.1, 0.9, 0.2);
    const id1 = sim.id;
    const s1 = sim.getStimulus();
    expect(s1).not.toBeNull();
    expect(s1?.heldByUser).toBe(true);
    expect(id1).toBeGreaterThan(0);

    sim.release(0.1, 0.9, 0.2, 10, 0, 0);
    expect(sim.id).toBe(id1 + 1);
    expect(sim.held).toBe(false);
    expect(Math.hypot(sim.vel.x, sim.vel.y, sim.vel.z)).toBeCloseTo(FLOWER_RING_MAX_THROW_SPEED, 4);
    const s2 = sim.getStimulus();
    expect(s2).toBe(s1);
    expect(s2?.heldByUser).toBe(false);
  });

  it('solves analytic tossToward arc with floaty FISH_GRAVITY (-4.0) and auto-clears after 11.0s TTL', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const sim = new FlowerRingSim();

    const ox = 0;
    const oy = 0.8;
    const oz = 0.8;
    const tx = 0.2;
    const ty = 0.42;
    const tz = -0.4;
    sim.tossToward(ox, oy, oz, tx, ty, tz);

    const expectedVy =
      (ty - oy - 0.5 * FLOWER_RING_GRAVITY * FLOWER_RING_TOSS_FLIGHT_TIME ** 2) /
      FLOWER_RING_TOSS_FLIGHT_TIME;
    expect(sim.vel.x).toBeCloseTo((tx - ox) / FLOWER_RING_TOSS_FLIGHT_TIME, 4);
    expect(sim.vel.z).toBeCloseTo((tz - oz) / FLOWER_RING_TOSS_FLIGHT_TIME, 4);
    expect(sim.vel.y).toBeCloseTo(Math.max(1.6, Math.min(3.4, expectedVy)), 4);

    let autoCleared = false;
    const totalSteps = Math.ceil((FLOWER_RING_TTL_SEC + 0.5) / 0.05);
    for (let i = 0; i < totalSteps; i++) {
      const cleared = sim.step(0.05, area);
      if (cleared) {
        autoCleared = true;
        break;
      }
      expect(sim.pos.y).toBeGreaterThanOrEqual(area.floorY + FLOWER_RING_FLOOR_Y_OFFSET - 1e-5);
    }

    expect(autoCleared).toBe(true);
    expect(sim.active).toBe(false);
    expect(sim.getStimulus()).toBeNull();
    expect(sim.spinYaw).toBeGreaterThan(10);
  });

  it('does not age TTL while held in hand and stays NaN-safe', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new FlowerRingSim();
    sim.hold(Number.NaN, 0.7, 0.1);
    expect(Number.isFinite(sim.pos.x)).toBe(true);

    for (let i = 0; i < 300; i++) {
      expect(sim.step(0.05, area)).toBe(false);
    }
    expect(sim.active).toBe(true);
    expect(sim.age).toBe(0);
  });

  it('keeps id stable and lets bloomAge advance smoothly across per-frame Quest 3 hold() updates', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new FlowerRingSim();

    sim.hold(0.1, 0.9, 0.2);
    const heldId = sim.id;
    expect(sim.bloomAge).toBe(0);

    // Simulate 30 frames of 72 Hz Quest 3 syncHeldToyPose() calling hold() every frame
    for (let i = 0; i < 30; i++) {
      sim.hold(0.1 + i * 0.005, 0.92, 0.2);
      sim.step(1 / 72, area);
    }

    expect(sim.id).toBe(heldId);
    expect(sim.bloomAge).toBe(1);
    expect(sim.pos.x).toBeCloseTo(0.1 + 29 * 0.005, 5);

    // Releasing then re-holding an active ring bumps id and restarts bloomAge
    sim.release(0.2, 0.9, 0.2, 0.5, 1.0, 0);
    const releasedId = sim.id;
    expect(releasedId).toBe(heldId + 1);

    sim.hold(0.2, 0.9, 0.2);
    expect(sim.id).toBe(releasedId + 1);
    expect(sim.bloomAge).toBe(0);
  });

  it('uses FLOWER_RING_OUTER_RADIUS (0.075m) for horizontal room/OBB collision while resting at 0.025m floor thickness', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.0);
    const sim = new FlowerRingSim();

    // Toss straight into the +X perimeter wall (x = +1.0)
    sim.release(0.85, area.floorY + FLOWER_RING_FLOOR_Y_OFFSET, 0, 3.0, 0, 0);
    for (let i = 0; i < 60; i++) {
      sim.step(1 / 60, area);
      expect(sim.pos.x).toBeLessThanOrEqual(area.centerX + area.halfWidth - FLOWER_RING_OUTER_RADIUS + 1e-5);
    }
    expect(sim.pos.y).toBeCloseTo(area.floorY + FLOWER_RING_FLOOR_Y_OFFSET, 4);
  });
});
