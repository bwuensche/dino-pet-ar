import { describe, expect, it } from 'vitest';
import {
  BOWLING_IDLE_DESPAWN_SEC,
  BOWLING_MAX_THROW_SPEED,
  BOWLING_PIN_BASE_Y_OFFSET,
  BOWLING_PIN_FADE_START_SEC,
  BOWLING_STRIKE_BATCH_SEC,
  BowlingSim,
  MAX_BOWLING_PINS,
} from '../../../src/core/sims/bowlingSim.ts';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import { BOWLING_MELON_RADIUS, computeGroundedSphereVisualY } from '../../../src/core/sims/toyPhysics.ts';

describe('BowlingSim (Pure-TS Melon Bowling Physics)', () => {
  it('places a neat 3-pin bowling triangle ahead of the melon in spawnLane()', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new BowlingSim(() => 0.5);

    sim.spawnLane(0, 0, 0, 1, area);

    expect(sim.isMelonActive()).toBe(true);
    expect(sim.isMelonHeldByUser()).toBe(false);
    expect(sim.hasStandingPins()).toBe(true);
    expect(sim.getStandingPinCount()).toBe(MAX_BOWLING_PINS);

    // Melon placed 0.52m forward along +Z at floorY + BOWLING_MELON_RADIUS
    expect(sim.melonPos.x).toBeCloseTo(0, 4);
    expect(sim.melonPos.y).toBeCloseTo(area.floorY + BOWLING_MELON_RADIUS, 4);
    expect(sim.melonPos.z).toBeCloseTo(0.52, 4);

    // Pins centered at z = 0.52 + 0.92 = 1.44m: 1 front pin at -0.09, 2 back pins at +/-0.105, +0.09
    expect(sim.pins[0].pos.x).toBeCloseTo(0, 4);
    expect(sim.pins[0].pos.z).toBeCloseTo(1.44 - 0.09, 4);
    expect(sim.pins[0].pos.y).toBeCloseTo(area.floorY + BOWLING_PIN_BASE_Y_OFFSET, 4);
    expect(sim.pins[1].pos.x).toBeCloseTo(0.105, 4); // rightX = -dz = -1, ox = -0.105 => +0.105
    expect(sim.pins[1].pos.z).toBeCloseTo(1.44 + 0.09, 4);
    expect(sim.pins[2].pos.x).toBeCloseTo(-0.105, 4);
    expect(sim.pins[2].pos.z).toBeCloseTo(1.44 + 0.09, 4);
  });

  it('clamps throw speed, rolls with floor friction, bounces off room walls, and settles cleanly', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.4);
    const sim = new BowlingSim(() => 0.5);

    // Excessive speed throw gets capped to BOWLING_MAX_THROW_SPEED (3.6 m/s)
    sim.throwMelon(0, area.floorY + BOWLING_MELON_RADIUS, 0, 10, 0, 0, area);
    expect(Math.hypot(sim.melonVel.x, sim.melonVel.y, sim.melonVel.z)).toBeCloseTo(
      BOWLING_MAX_THROW_SPEED,
      4,
    );
    expect(sim.hasStandingPins()).toBe(true);

    let sawWallBounce = false;
    for (let i = 0; i < 240; i++) {
      const res = sim.step(1 / 60, area);
      if (res.melonBounced) sawWallBounce = true;
    }

    // Must bounce off +X playpen wall and stay inside room bounds, slowing to rest
    expect(sawWallBounce).toBe(true);
    expect(Math.abs(sim.melonPos.x)).toBeLessThanOrEqual(area.halfWidth);
    expect(Math.hypot(sim.melonVel.x, sim.melonVel.z)).toBeLessThan(0.2);
  });

  it('knocks standing pins, batches multi-pin strikes cleanly, and fades knocked pins out', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new BowlingSim(() => 0.5);

    sim.spawnLane(0, 0, 0, 1, area);
    sim.nudgeMelon(0, 1);

    let totalBatchedKnocks = 0;
    let strikeEvents = 0;
    let strikePosZ = 0;

    // Step through impact and strike batch window
    for (let i = 0; i < 120; i++) {
      const res = sim.step(1 / 60, area);
      if (res.strikeKnockedCount > 0) {
        strikeEvents += 1;
        totalBatchedKnocks += res.strikeKnockedCount;
        strikePosZ = res.strikePosZ;
      }
    }

    // Center nudge straight into triangle should knock all 3 pins in 1 batched strike!
    expect(sim.getStandingPinCount()).toBe(0);
    expect(totalBatchedKnocks).toBe(MAX_BOWLING_PINS);
    expect(strikeEvents).toBeGreaterThanOrEqual(1);
    expect(strikePosZ).toBeGreaterThan(1.2);

    // Resting melon with 0 standing pins MUST return null stimulus (prevents infinite Trike chase loops!)
    expect(sim.getMelonStimulus()).toBeNull();

    // Advance past pin fade-out duration (2.6s + 0.8s)
    const fadeSteps = Math.ceil((BOWLING_PIN_FADE_START_SEC + 1.2) / (1 / 60));
    for (let i = 0; i < fadeSteps; i++) {
      sim.step(1 / 60, area);
    }
    for (const pin of sim.pins) {
      expect(pin.active).toBe(false);
    }
  });

  it('auto-despawns resting melon after BOWLING_IDLE_DESPAWN_SEC once all pins are cleared', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new BowlingSim(() => 0.5);

    sim.spawnLane(0, 0, 0, 1, area);
    // Mark all pins knocked and stop the melon
    for (const pin of sim.pins) {
      pin.knocked = true;
    }
    sim.melonVel.x = 0;
    sim.melonVel.y = 0;
    sim.melonVel.z = 0;

    let autoCleared = false;
    const steps = Math.ceil((BOWLING_IDLE_DESPAWN_SEC + 0.5) / 0.05);
    for (let i = 0; i < steps; i++) {
      const res = sim.step(0.05, area);
      if (res.autoCleared) {
        autoCleared = true;
        break;
      }
    }

    expect(autoCleared).toBe(true);
    expect(sim.isMelonActive()).toBe(false);
  });

  it('is strictly NaN/negative-dt safe and reuses zero-GC stimulus & result objects', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new BowlingSim(() => 0.5);
    sim.spawnLane(0, 0, 0, 1, area);

    const beforeX = sim.melonPos.x;
    const beforeZ = sim.melonPos.z;

    const r1 = sim.step(Number.NaN, area);
    const r2 = sim.step(-0.2, area);
    const r3 = sim.step(0, area);
    const r4 = sim.step(Number.POSITIVE_INFINITY, area);

    // Zero-GC: returns the same scratch result object reference
    expect(r1).toBe(r2);
    expect(r2).toBe(r3);
    expect(r3).toBe(r4);
    expect(Number.isFinite(sim.melonPos.x)).toBe(true);
    expect(sim.melonPos.x).toBe(beforeX);
    expect(sim.melonPos.z).toBe(beforeZ);

    // Zero-GC: getMelonStimulus() returns the exact same object reference across calls
    const s1 = sim.getMelonStimulus();
    const s2 = sim.getMelonStimulus();
    expect(s1).not.toBeNull();
    expect(s1).toBe(s2);

    // Zero-GC clear() resets all state in-place without allocating new pin objects
    const pin0Ref = sim.pins[0];
    sim.clear();
    expect(sim.pins[0]).toBe(pin0Ref);
    expect(sim.isMelonActive()).toBe(false);
    expect(sim.hasStandingPins()).toBe(false);
    expect(sim.getMelonStimulus()).toBeNull();
    expect(BOWLING_STRIKE_BATCH_SEC).toBeCloseTo(0.22, 4);

    // NaN coordinates in spawnLane() and spawnTriangleAt() never poison melon or pin positions
    sim.spawnLane(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NEGATIVE_INFINITY, area);
    expect(Number.isFinite(sim.melonPos.x)).toBe(true);
    expect(Number.isFinite(sim.melonPos.y)).toBe(true);
    expect(Number.isFinite(sim.melonPos.z)).toBe(true);
    for (const pin of sim.pins) {
      expect(Number.isFinite(pin.pos.x)).toBe(true);
      expect(Number.isFinite(pin.pos.y)).toBe(true);
      expect(Number.isFinite(pin.pos.z)).toBe(true);
    }

    sim.spawnTriangleAt(Number.NaN, Number.NaN, Number.NaN, Number.NaN, Number.NaN);
    for (const pin of sim.pins) {
      expect(Number.isFinite(pin.pos.x)).toBe(true);
      expect(Number.isFinite(pin.pos.y)).toBe(true);
      expect(Number.isFinite(pin.pos.z)).toBe(true);
    }
  });

  it('resets lastMelonSupportY to area.floorY while held so negative-Y AR floors or prior tables never clamp the held melon upward', () => {
    const negFloorArea = createDefaultPlaypen(0, 0, -1.2, 2.0);
    const sim = new BowlingSim(() => 0.5);

    // 1. Fresh hold on a negative-Y AR floor: initial lastMelonSupportY (0) must reset to -1.2
    const handY = -0.35;
    sim.holdMelon(0.1, handY, 0.2);
    sim.step(1 / 72, negFloorArea);
    expect(sim.lastMelonSupportY).toBeCloseTo(negFloorArea.floorY, 5);
    expect(
      computeGroundedSphereVisualY(sim.melonPos.y, sim.lastMelonSupportY, BOWLING_MELON_RADIUS, 1),
    ).toBeCloseTo(handY, 5);

    // 2. After resting on a raised table (obsTop), picking up the melon resets lastMelonSupportY to floorY
    sim.lastMelonSupportY = 0.72;
    sim.holdMelon(0.1, 0.35, 0.2);
    sim.step(1 / 72, negFloorArea);
    expect(sim.lastMelonSupportY).toBeCloseTo(negFloorArea.floorY, 5);
    expect(
      computeGroundedSphereVisualY(sim.melonPos.y, sim.lastMelonSupportY, BOWLING_MELON_RADIUS, 1),
    ).toBeCloseTo(0.35, 5);
  });
});
