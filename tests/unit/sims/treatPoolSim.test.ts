import { describe, expect, it } from 'vitest';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import type { SpeciesId } from '../../../src/core/domain/species.ts';
import {
  MAX_ACTIVE_TREATS,
  MAX_TREAT_THROW_SPEED,
  TREAT_COLLISION_RADIUS,
  TREAT_HAND_DETACH_DIST,
  TREAT_MID_AIR_SWALLOW_SEC,
  TREAT_PREFERRED_RESERVE_SEC,
  TreatPoolSim,
} from '../../../src/core/sims/treatPoolSim.ts';

describe('TreatPoolSim (Pure-TS 4-Slot Picnic Treat Pool)', () => {
  it('supports 4 simultaneous Playdate Picnic Scatter slots with species reservations and expiry fallback', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new TreatPoolSim(() => 0.5);
    const allSpecies: readonly SpeciesId[] = ['rex_baby', 'ptero_mini', 'trike_baby', 'brachio_baby'];

    const count = sim.spawnPicnicScatter(0, 1.0, 0, 0, -1, allSpecies, area);
    expect(count).toBe(MAX_ACTIVE_TREATS);
    expect(sim.getActiveTreatCount()).toBe(4);

    // Each species is routed to its own favorite treat first!
    expect(sim.getTreatStimulusForSpecies('rex_baby')?.type).toBe('berry');
    expect(sim.getTreatStimulusForSpecies('ptero_mini')?.type).toBe('fish');
    expect(sim.getTreatStimulusForSpecies('trike_baby')?.type).toBe('fern');
    expect(sim.getTreatStimulusForSpecies('brachio_baby')?.type).toBe('leaf_branch');

    // Consume Rex's berry -> Rex should NOT steal others' reserved treats before reservation expires
    const rexStim = sim.getTreatStimulusForSpecies('rex_baby')!;
    sim.consumeTreat(rexStim.id);
    expect(sim.getActiveTreatCount()).toBe(3);
    expect(sim.getTreatStimulusForSpecies('rex_baby')).toBeNull();

    // Advance past TREAT_PREFERRED_RESERVE_SEC -> reservation expires, Rex can now eat any remaining treat
    const steps = Math.ceil((TREAT_PREFERRED_RESERVE_SEC + 0.2) / 0.05);
    for (let i = 0; i < steps; i++) {
      sim.step(0.05, area);
    }
    expect(sim.getTreatStimulusForSpecies('rex_baby')).not.toBeNull();

    // Holding a single treat clears extra picnic slots (1..3) cleanly
    sim.holdTreat('biscuit', 0.2, 0.5, 0.2);
    expect(sim.getActiveTreatCount()).toBe(1);
    expect(sim.getActiveTreatType()).toBe('biscuit');
  });

  it('simulates ballistic flight, fish loft/trail ticks, floor bounce, and room-wall clamping', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.2);
    const sim = new TreatPoolSim(() => 0.5);

    // Tossed fish with low vy gets automatic upward loft (>= 1.85) and speed cap <= MAX_TREAT_THROW_SPEED
    const fishSlot = sim.tossTreat('fish', 0, 0.8, 0, 8.0, 0.2, 0);
    expect(fishSlot.airborne).toBe(true);
    expect(Math.hypot(fishSlot.vel.x, fishSlot.vel.y, fishSlot.vel.z)).toBeCloseTo(MAX_TREAT_THROW_SPEED, 4);

    // preserveExactVelocity = true preserves pre-framed screen-safe fish arcs without upward loft override
    const framedSlot = sim.tossTreat('fish', 0, 0.4, 1.0, 0.1, 1.35, -1.1, true);
    expect(framedSlot.vel.y).toBeCloseTo(1.35, 4);

    // launchFishArc treats targetY as true apex height (never overshooting above targetY)
    const apexSlot = sim.launchFishArc(0, 0.4, 1.0, 0, 0.82, -0.3);
    const predictedApexY = apexSlot.pos.y + (apexSlot.vel.y * apexSlot.vel.y) / (2 * 4.0);
    expect(predictedApexY).toBeCloseTo(0.82, 2);

    // Re-launch fast fish to test trail ticks, floor settle & wall clamping
    sim.tossTreat('fish', 0, 0.8, 0, 8.0, 0.2, 0);

    let fishTrailCount = 0;
    for (let i = 0; i < 180; i++) {
      sim.step(1 / 60, area, () => {
        fishTrailCount += 1;
      });
    }

    expect(fishTrailCount).toBeGreaterThan(3);
    expect(fishSlot.airborne).toBe(false);
    expect(fishSlot.pos.y).toBeGreaterThanOrEqual(area.floorY + TREAT_COLLISION_RADIUS - 1e-4);
    expect(Math.abs(fishSlot.pos.x)).toBeLessThanOrEqual(area.halfWidth);
  });

  it('tracks bite-claim, chomp stages, mouth-anchor sync, hand pull-away detach, and mid-air fish swallow', () => {
    const sim = new TreatPoolSim(() => 0.5);

    // Hand-fed berry claimed while held
    const slot = sim.holdTreat('berry', 0.1, 0.35, 0.1);
    expect(sim.claimTreatForEating(slot.id, 'rex_baby', true)).not.toBeNull();
    // Claimed treats disappear from other buddies' stimuli and active count!
    expect(sim.getActiveTreatCount()).toBe(0);
    expect(sim.getTreatStimulus()).toBeNull();

    // Advance bite stages clamped to maxStage
    expect(sim.advanceTreatBite(slot.id, 1, 2, true)).not.toBeNull();
    expect(slot.biteStage).toBe(1);
    expect(slot.held).toBe(true);
    expect(slot.eatenAttachedToMouth).toBe(false);

    // Pulling hand > TREAT_HAND_DETACH_DIST (0.48m) away detaches treat to dino's mouth!
    sim.holdTreat('berry', 1.2, 0.35, 0.1);
    sim.syncEatenTreatMouthAnchor('rex_baby', 0.1, 0.35, 0.1, 0, 0, 1, 0.05);
    expect(slot.held).toBe(false);
    expect(slot.eatenAttachedToMouth).toBe(true);
    expect(slot.pos.x).toBeLessThan(1.2);

    // Once detached at mouth, holdTreat() must NOT yank it back into player hand!
    const distBefore = Math.abs(slot.pos.x - 0.1);
    sim.holdTreat('berry', 1.5, 0.8, 0.5);
    expect(slot.held).toBe(false);
    expect(Math.abs(slot.pos.x - 0.1)).toBeCloseTo(distBefore, 5);
    expect(TREAT_HAND_DETACH_DIST).toBeCloseTo(0.48, 4);

    // Finish eaten treats by rex_baby
    sim.finishEatenTreatsBy('rex_baby');
    expect(slot.active).toBe(false);

    // Mid-air Pterodactyl fish swallow countdown expires automatically
    const arcSlot = sim.launchFishArc(0, 1.0, 0, 0, 1.2, -1.0);
    expect(sim.startMidAirFishSwallow(arcSlot.id, 'ptero_mini')).not.toBeNull();
    expect(arcSlot.biteStage).toBe(1);
    expect(arcSlot.eatenAttachedToMouth).toBe(true);

    // finishEatenTreatsBy without includeMidAirSwallow preserves active mid-air fish tail gag!
    sim.finishEatenTreatsBy('ptero_mini', false);
    expect(arcSlot.active).toBe(true);

    const steps = Math.ceil((TREAT_MID_AIR_SWALLOW_SEC + 0.1) / 0.05);
    for (let i = 0; i < steps; i++) {
      sim.syncEatenTreatMouthAnchor('ptero_mini', 0, 1.2, -0.5, 0, 0, -1, 0.05);
    }
    expect(arcSlot.active).toBe(false);
  });

  it('is strictly NaN/negative-dt safe and reuses zero-GC slot & stimulus objects', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sim = new TreatPoolSim(() => 0.5);
    const slot0Ref = sim.slots[0];

    sim.spawnTreatOnFloor('fern', 0.4, area.floorY, 0.3);
    const prevY = slot0Ref.pos.y;

    sim.step(Number.NaN, area);
    sim.step(-0.1, area);
    sim.step(0, area);
    sim.step(Number.POSITIVE_INFINITY, area);

    expect(Number.isFinite(slot0Ref.pos.y)).toBe(true);
    expect(slot0Ref.pos.y).toBe(prevY);

    // Zero-GC stimulus object reference stability
    const stim1 = sim.getTreatStimulus();
    const stim2 = sim.getTreatStimulus();
    expect(stim1).not.toBeNull();
    expect(stim1).toBe(stim2);

    // Clear resets in-place without reallocating slot objects
    sim.clearAll();
    expect(sim.slots[0]).toBe(slot0Ref);
    expect(sim.getActiveTreatCount()).toBe(0);
    expect(sim.getTreatStimulus()).toBeNull();

    // NaN coordinates in spawnPicnicScatter() & syncEatenTreatMouthAnchor() never poison slot state
    const scatterCount = sim.spawnPicnicScatter(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NaN,
      Number.NaN,
      Number.NaN,
      ['rex_baby', 'ptero_mini'],
      area,
    );
    expect(scatterCount).toBe(2);
    for (let i = 0; i < 2; i++) {
      const s = sim.slots[i];
      expect(Number.isFinite(s.pos.x)).toBe(true);
      expect(Number.isFinite(s.pos.y)).toBe(true);
      expect(Number.isFinite(s.pos.z)).toBe(true);
      expect(Number.isFinite(s.vel.x)).toBe(true);
      expect(Number.isFinite(s.vel.y)).toBe(true);
      expect(Number.isFinite(s.vel.z)).toBe(true);
    }

    sim.claimTreatForEating(sim.slots[0].id, 'rex_baby', false);
    sim.advanceTreatBite(sim.slots[0].id, 1, 2, true);
    sim.syncEatenTreatMouthAnchor(
      'rex_baby',
      Number.NaN,
      Number.NaN,
      Number.NaN,
      Number.NaN,
      Number.NaN,
      Number.NaN,
      0.05,
    );
    expect(Number.isFinite(sim.slots[0].pos.x)).toBe(true);
    expect(Number.isFinite(sim.slots[0].pos.y)).toBe(true);
    expect(Number.isFinite(sim.slots[0].pos.z)).toBe(true);
    expect(Number.isFinite(sim.slots[0].rot.y)).toBe(true);
  });
});
