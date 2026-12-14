import { describe, expect, it } from 'vitest';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import {
  AERIAL_MAX_THROW_SPEED,
  AerialToySim,
  AMBER_GLINT_INTERVAL_SEC,
  AMBER_RADIUS,
  FIREFLY_TRAIL_INTERVAL_SEC,
  MAX_SKY_HOOPS,
  SKY_HOOP_PASS_FADE_SEC,
  THERMAL_DURATION_SEC,
  THERMAL_MOTE_INTERVAL_SEC,
} from '../../../src/core/sims/aerialToySim.ts';

describe('AerialToySim (Firefly, Thermal, Sky Hoops & Amber Treasure)', () => {
  it('follows firefly targets, clamps playful nudges inside playArea, and emits 0.09s trail ticks', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.5);
    const sim = new AerialToySim(() => 0.25);

    sim.setFireflyActive(true, 0, 0.2, 0);
    sim.setFireflyTarget(0.8, 0.3, -0.4);

    let trailCount = 0;
    const steps = Math.ceil((FIREFLY_TRAIL_INTERVAL_SEC * 4) / 0.02);
    for (let i = 0; i < steps; i++) {
      sim.step(0.02, area, null, {
        onFireflyTrail: () => {
          trailCount += 1;
        },
      });
    }

    expect(sim.fireflyPos.x).toBeGreaterThan(0.5);
    expect(trailCount).toBeGreaterThanOrEqual(3);
    const stimA = sim.getFireflyStimulus();
    const stimB = sim.getFireflyStimulus();
    expect(stimA).not.toBeNull();
    expect(stimA).toBe(stimB);

    // Playful nudge stays clamped inside room bounds
    sim.setFireflyTarget(1.4, 0.2, 1.4);
    sim.nudgeFireflyPlayfully(area);
    expect(Math.abs(sim.fireflyTarget.x)).toBeLessThanOrEqual(area.halfWidth - 0.35 + 1e-5);
    expect(Math.abs(sim.fireflyTarget.z)).toBeLessThanOrEqual(area.halfDepth - 0.35 + 1e-5);
  });

  it('runs the 8.5s Thermal updraft with 0.14s mote emissions and auto-clears cleanly', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new AerialToySim(() => 0.5);

    sim.spawnThermal(0.2, -0.3, area.floorY);
    expect(sim.isThermalActive()).toBe(true);
    expect(sim.getThermalStimulus()?.x).toBeCloseTo(0.2, 4);

    let motes = 0;
    const stepDt = 0.02;
    const totalSteps = Math.ceil((THERMAL_DURATION_SEC + 0.2) / stepDt);
    for (let i = 0; i < totalSteps; i++) {
      sim.step(stepDt, area, null, {
        onThermalMote: () => {
          motes += 1;
        },
      });
    }

    expect(motes).toBeGreaterThanOrEqual(Math.floor(THERMAL_DURATION_SEC / THERMAL_MOTE_INTERVAL_SEC) - 3);
    expect(sim.isThermalActive()).toBe(false);
    expect(sim.getThermalStimulus()).toBeNull();
  });

  it('manages the 3-slot Sky Hoops pool, spawnHoopCourse, pass fade, and zero-GC stimulus list', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new AerialToySim(() => 0.5);

    sim.spawnHoopCourse(area.floorY);
    expect(sim.hasActiveHoops()).toBe(true);
    const stims1 = sim.getHoopStimuli();
    expect(stims1).toHaveLength(MAX_SKY_HOOPS);

    const firstId = stims1[0].id;
    sim.markHoopPassed(firstId);
    expect(sim.skyHoops[0].passed).toBe(true);
    expect(sim.hasActiveHoops()).toBe(true);

    // Step past SKY_HOOP_PASS_FADE_SEC -> passed hoop deactivates cleanly
    const fadeSteps = Math.ceil((SKY_HOOP_PASS_FADE_SEC + 0.1) / 0.05);
    for (let i = 0; i < fadeSteps; i++) {
      sim.step(0.05, area);
    }
    expect(sim.skyHoops[0].active).toBe(false);
    expect(sim.getHoopStimuli()).toHaveLength(2);

    // Passing remaining hoops clears hasActiveHoops immediately
    for (const h of sim.getHoopStimuli()) {
      sim.markHoopPassed(h.id);
    }
    expect(sim.hasActiveHoops()).toBe(false);
  });

  it('simulates Amber Treasure ballistic physics, amberLive gating, talon carry, 0.42s glint timer & point hit-test', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new AerialToySim(() => 0.5);

    sim.throwTreasure(0, 0.8, 0, 10, 0, 0);
    expect(Math.hypot(sim.amberVel.x, sim.amberVel.y, sim.amberVel.z)).toBeCloseTo(AERIAL_MAX_THROW_SPEED, 4);
    expect(sim.isAmberLive()).toBe(true);
    expect(sim.getTreasureStimulus()).not.toBeNull();

    let glints = 0;
    const steps = Math.ceil((AMBER_GLINT_INTERVAL_SEC * 3) / 0.02);
    for (let i = 0; i < steps; i++) {
      sim.step(0.02, area, null, {
        onAmberGlint: () => {
          glints += 1;
        },
      });
      expect(sim.amberPos.y).toBeGreaterThanOrEqual(area.floorY + AMBER_RADIUS - 1e-5);
    }
    expect(glints).toBeGreaterThanOrEqual(2);

    // Talon carry follows dino talon position and keeps amberLive true
    sim.setTreasureCarriedByTalons(true);
    expect(sim.isAmberLive()).toBe(true);
    expect(sim.isTreasureGrabbable()).toBe(false);
    sim.step(0.02, area, { x: 0.3, y: 1.1, z: -0.4 });
    expect(sim.amberPos).toEqual({ x: 0.3, y: 1.1, z: -0.4 });

    // Deliver -> passive rest: visible & grabbable, but amberLive=false, stimulus=null, zero glints!
    sim.deliverTreasureAt(0.2, area.floorY + 0.05, 0.2, false);
    expect(sim.amberActive).toBe(true);
    expect(sim.isAmberLive()).toBe(false);
    expect(sim.isTreasureGrabbable()).toBe(true);
    expect(sim.getTreasureStimulus()).toBeNull();
    expect(sim.hitTestTreasurePoint(0.22, area.floorY + 0.05, 0.2, 0.2)).toBe(true);
    expect(sim.hitTestTreasurePoint(1.5, 0.05, 1.5, 0.2)).toBe(false);

    const glintsBeforeRest = glints;
    for (let i = 0; i < 40; i++) {
      sim.step(0.03, area, null, {
        onAmberGlint: () => {
          glints += 1;
        },
      });
    }
    expect(glints).toBe(glintsBeforeRest);
  });
});
