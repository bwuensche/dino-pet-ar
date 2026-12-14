import { describe, expect, it } from 'vitest';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import { PlayroomToySims } from '../../../src/core/sims/playroomToysSim.ts';
import {
  stepBallisticBody,
  type BallisticBodyConfig,
  type BallisticStepResult,
} from '../../../src/core/sims/toyPhysics.ts';

describe('PlayroomToySims unified pure-TS toy simulation owner', () => {
  it('owns all 5 sims, steps them uniformly with zero-GC scratch result reuse, and clears per-gimmick or all', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sims = new PlayroomToySims({ rng: () => 0.5 });

    // Activate all 5 pure-TS simulations
    sims.bubbles.spawnBurst(0, 0.5, 0, 3);
    sims.snowball.rollSnowballOnFloor(0.2, area.floorY, 0.2, 0.4, 0, 'player');
    sims.treats.spawnTreatOnFloor('berry', 0.3, area.floorY, 0.1);
    sims.bowling.spawnLane(0, 0, 0, 1, area);
    sims.tugRope.startPlayerInvite({ x: 0, y: 0.35, z: 0.3 }, area.floorY);

    expect(sims.bubbles.getActiveCount()).toBe(3);
    expect(sims.snowball.hasActiveSnow()).toBe(true);
    expect(sims.treats.getActiveTreatCount()).toBe(1);
    expect(sims.bowling.hasStandingPins()).toBe(true);
    expect(sims.tugRope.isActive()).toBe(true);

    const resA = sims.step(1 / 60, area, { stepSnowball: true, stepTugRope: true });
    const resB = sims.step(1 / 60, area, { stepSnowball: true, stepTugRope: true });
    // Reusable scratch step result keeps reference identity across frames (zero-GC)
    expect(resB).toBe(resA);
    expect(resB.activeBubbles).toBe(3);

    // Individual clearGimmick() targets only the matching simulation
    expect(sims.clearGimmick('bubbles')).toBe(true);
    expect(sims.bubbles.getActiveCount()).toBe(0);
    expect(sims.snowball.hasActiveSnow()).toBe(true);
    expect(sims.treats.getActiveTreatCount()).toBe(1);
    expect(sims.bowling.hasStandingPins()).toBe(true);
    expect(sims.tugRope.isActive()).toBe(true);

    // Non-sim gimmicks return false without disturbing active sims
    expect(sims.clearGimmick('fetch_ball')).toBe(false);
    expect(sims.clearGimmick('trick')).toBe(false);
    expect(sims.snowball.hasActiveSnow()).toBe(true);

    // clearAll() resets all remaining sims cleanly
    sims.clearAll();
    expect(sims.bubbles.getActiveCount()).toBe(0);
    expect(sims.snowball.hasActiveSnow()).toBe(false);
    expect(sims.treats.getActiveTreatCount()).toBe(0);
    expect(sims.bowling.isMelonActive()).toBe(false);
    expect(sims.bowling.hasStandingPins()).toBe(false);
    expect(sims.tugRope.isActive()).toBe(false);
  });

  it('stepBallisticBody() integrates gravity, floor bounce, rolling drag, stop threshold & room wall reflection', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.5);
    const pos = { x: 0, y: 0.5, z: 0 };
    const vel = { x: 1.8, y: 0, z: 0 };
    const cfg: BallisticBodyConfig = {
      radius: 0.06,
      gravity: -7.8,
      floorRestitution: 0.4,
      floorBounceMinSpeed: 0.35,
      floorRollDrag: 1.5,
      floorStopSpeed: 0.04,
      wallRestitution: 0.6,
    };
    const out: BallisticStepResult = {
      floorHit: false,
      floorBounced: false,
      floorSettled: false,
      floorImpactSpeed: 0,
      roomBounced: false,
      roomImpactSpeed: 0,
      onSurfaceTop: false,
      supportY: 0,
    };

    let sawFloorBounce = false;
    let sawRoomBounce = false;
    for (let i = 0; i < 240; i++) {
      stepBallisticBody(pos, vel, area, cfg, 1 / 60, out);
      if (out.floorBounced) sawFloorBounce = true;
      if (out.roomBounced) sawRoomBounce = true;
      expect(pos.y).toBeGreaterThanOrEqual(area.floorY + cfg.radius - 1e-6);
    }

    expect(sawFloorBounce).toBe(true);
    expect(sawRoomBounce).toBe(true);
    expect(pos.y).toBeCloseTo(area.floorY + cfg.radius, 4);
    expect(vel.x).toBe(0);
    expect(vel.y).toBe(0);
    expect(vel.z).toBe(0);
  });
});
