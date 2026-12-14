import { describe, expect, it } from 'vitest';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import {
  FETCH_BALL_RADIUS,
  FetchBallSim,
  MAX_INDOOR_THROW_SPEED,
} from '../../../src/core/sims/fetchBallSim.ts';

describe('FetchBallSim (Pure-TS Room-Bouncing Fetch Ball & Musical Rainbow Mode)', () => {
  it('separates ballFetchable vs ballActive so dropped balls rest grabbably without re-triggering fetch loops', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new FetchBallSim(() => 0.5);

    // Initially inactive
    expect(sim.active).toBe(false);
    expect(sim.getStimulus()).toBeNull();
    expect(sim.isGrabbable()).toBe(false);

    // Holding in player's hand makes it visible/active but NOT fetchable and NOT grabbable
    sim.hold(0.2, 0.8, 0.3);
    expect(sim.active).toBe(true);
    expect(sim.heldByUser).toBe(true);
    expect(sim.fetchable).toBe(false);
    expect(sim.getStimulus()).toBeNull();
    expect(sim.isGrabbable()).toBe(false);

    // Throwing makes it active + fetchable + grabbable and clamps speed to MAX_INDOOR_THROW_SPEED
    sim.throwBall(0, 0.8, 0, 12, 0, 0);
    expect(sim.fetchable).toBe(true);
    expect(sim.isGrabbable()).toBe(true);
    expect(Math.hypot(sim.vel.x, sim.vel.y, sim.vel.z)).toBeCloseTo(MAX_INDOOR_THROW_SPEED, 4);
    const stim1 = sim.getStimulus();
    const stim2 = sim.getStimulus();
    expect(stim1).not.toBeNull();
    expect(stim1).toBe(stim2); // zero-GC stimulus reuse

    // Dino picks up ball -> carried stimulus stays active and tracks carrier mouth
    sim.setCarriedByDino(true);
    expect(sim.isGrabbable()).toBe(false);
    sim.step(1 / 60, area, { x: 0.4, y: 0.32, z: -0.2 });
    expect(sim.pos).toEqual({ x: 0.4, y: 0.32, z: -0.2 });
    expect(sim.getStimulus()?.carried).toBe(true);

    // Dino drops ball at player's feet -> visible + grabbable, but fetchable=false & stimulus=null!
    sim.dropAt(0.4, area.floorY, -0.2);
    expect(sim.active).toBe(true);
    expect(sim.carried).toBe(false);
    expect(sim.fetchable).toBe(false);
    expect(sim.isGrabbable()).toBe(true);
    expect(sim.getStimulus()).toBeNull();

    // Hide clears all flags
    sim.hide();
    expect(sim.active).toBe(false);
    expect(sim.isGrabbable()).toBe(false);
  });

  it('bounces off floor & room walls with stepBallisticBody, increments rainbow notes, and settles cleanly', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.4);
    const sim = new FetchBallSim(() => 0.5);
    sim.setRainbowMode(true);
    sim.throwBall(0, 0.7, 0, 2.8, 0.6, 0);

    const notes: Array<number | undefined> = [];
    let sawBounce = false;
    for (let i = 0; i < 300; i++) {
      const res = sim.step(1 / 60, area, null, (_intensity, noteIdx) => {
        notes.push(noteIdx);
      });
      if (res.bounced) sawBounce = true;
      expect(sim.pos.y).toBeGreaterThanOrEqual(area.floorY + FETCH_BALL_RADIUS - 1e-5);
      expect(Math.abs(sim.pos.x)).toBeLessThanOrEqual(area.halfWidth);
    }

    expect(sawBounce).toBe(true);
    expect(notes.length).toBeGreaterThanOrEqual(2);
    expect(notes[0]).toBe(0);
    expect(notes[1]).toBe(1);
    expect(sim.bounceNoteIdx).toBe(notes.length);
    // Ball settles cleanly onto floor with zero velocity
    expect(sim.pos.y).toBeCloseTo(area.floorY + FETCH_BALL_RADIUS, 4);
    expect(sim.vel.x).toBe(0);
    expect(sim.vel.y).toBe(0);
    expect(sim.vel.z).toBe(0);
  });

  it('solves all 4 Playdate buddy-pass arc styles and performs accurate point/ray hit-tests', () => {
    const sim = new FetchBallSim(() => 0.5);

    for (const style of ['bat', 'nudge', 'arc', 'aerial'] as const) {
      sim.launchBuddyPass(0, 0, 0, 1.2, -0.8, style);
      expect(sim.active).toBe(true);
      expect(sim.fetchable).toBe(true);
      expect(sim.squash).toBeCloseTo(0.24, 4);
      expect(sim.vel.y).toBeGreaterThan(0.9);
      expect(Math.hypot(sim.vel.x, sim.vel.z)).toBeLessThanOrEqual(2.96);
    }

    sim.dropAt(0.5, 0, -1.0);
    // Point hit test
    expect(sim.hitTestPoint(0.55, 0.14, -1.0, 0.22)).toBe(true);
    expect(sim.hitTestPoint(2.0, 0.14, -1.0, 0.22)).toBe(false);

    // Forward ray hitting ball vs backward ray missing ball
    expect(sim.hitTestRay(0.5, 0.14, 0, 0, 0, -1, 0.18)).toBe(true);
    expect(sim.hitTestRay(0.5, 0.14, 0, 0, 0, 1, 0.18)).toBe(false);
    expect(sim.hitTestRay(1.5, 0.14, 0, 0, 0, -1, 0.18)).toBe(false);
  });
});
