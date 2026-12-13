import { describe, expect, it } from 'vitest';
import {
  computeFlickLaunchVelocity,
  computeForwardFloorSpot,
  computeScreenPerchPose,
  isUpwardFlick,
} from '../../../src/core/input/tabletGestures.ts';
import {
  clampToPlayArea,
  createDefaultPlaypen,
  expandPlayAreaToInclude,
} from '../../../src/core/navigation/roomGraph.ts';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';

describe('tabletGestures pure math', () => {
  it('recognizes brisk upward flicks while rejecting taps, slow drags, and horizontal swipes', () => {
    expect(isUpwardFlick({ dxPx: 12, dyPx: -160, durationMs: 220, viewportHeight: 800 })).toBe(true);
    // Tap
    expect(isUpwardFlick({ dxPx: 4, dyPx: -10, durationMs: 120, viewportHeight: 800 })).toBe(false);
    // Downward swipe
    expect(isUpwardFlick({ dxPx: 0, dyPx: 180, durationMs: 200, viewportHeight: 800 })).toBe(false);
    // Horizontal pan
    expect(isUpwardFlick({ dxPx: 260, dyPx: -80, durationMs: 220, viewportHeight: 800 })).toBe(false);
    // Too slow / prolonged drag
    expect(isUpwardFlick({ dxPx: 5, dyPx: -100, durationMs: 900, viewportHeight: 800 })).toBe(false);
  });

  it('computes cozy forward launch velocities with lateral aiming and higher arc for fish', () => {
    const camFwd = { x: 0, y: -0.1, z: -1 };
    const camRight = { x: 1, y: 0, z: 0 };
    const swipeRight = { dxPx: 120, dyPx: -220, durationMs: 200, viewportHeight: 800 };

    const ballVel = computeFlickLaunchVelocity('ball', camFwd, camRight, swipeRight);
    const fishVel = computeFlickLaunchVelocity('fish', camFwd, camRight, swipeRight);
    const berryVel = computeFlickLaunchVelocity('berry', camFwd, camRight, swipeRight);

    // Moves forward (-Z) and gently right (+X)
    expect(ballVel.z).toBeLessThan(-1.5);
    expect(ballVel.x).toBeGreaterThan(0.2);
    expect(ballVel.y).toBeGreaterThan(1.0);
    // Fish launches higher for dramatic mid-air pterodactyl swoop catch
    expect(fishVel.y).toBeGreaterThan(ballVel.y);
    // Berry toss is gentler forward than Fetch Ball
    expect(Math.abs(berryVel.z)).toBeLessThan(Math.abs(ballVel.z));
  });

  it('computes close-up Screen Perch facing the camera with safe floor clearance', () => {
    const pose = computeScreenPerchPose(
      { x: 0.5, y: 1.1, z: 0.8 },
      { x: 0, y: -0.1, z: -1 },
      { x: 0, y: 1, z: 0 },
      0.0,
    );
    expect(pose.x).toBeCloseTo(0.5, 2);
    expect(pose.z).toBeCloseTo(0.8 - 0.56, 2);
    expect(pose.y).toBeGreaterThanOrEqual(0.34);
    expect(pose.y).toBeLessThan(1.1);
    // Facing +Z (straight back toward camera at z=0.8 from z=0.24)
    expect(Math.abs(pose.facingYaw)).toBeLessThan(0.05);

    // Low camera still respects minimum floor clearance
    const lowPose = computeScreenPerchPose(
      { x: 0, y: 0.25, z: 0 },
      { x: 0, y: -0.2, z: -1 },
      { x: 0, y: 1, z: 0 },
      0.1,
    );
    expect(lowPose.y).toBeGreaterThanOrEqual(0.44);
  });

  it('computes forward floor placement fallback safely even when aiming straight down', () => {
    const spot = computeForwardFloorSpot({ x: 1, y: 1.2, z: 2 }, { x: 0, y: -1, z: 0 }, 0.05, 1.15);
    expect(spot.y).toBeCloseTo(0.05, 4);
    expect(Math.hypot(spot.x - 1, spot.z - 2)).toBeCloseTo(1.15, 2);
  });

  it('expands open AR playpen so beckoning to a far off-screen spot brings the dino all the way there', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.75);
    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0);

    // Tap a spot 4.2m across the room (well outside the original 1.75m nest playpen!)
    const expanded = expandPlayAreaToInclude(area, 4.2, -2.5, 1.35, 12);
    expect(expanded).toBe(true);

    const clamped = clampToPlayArea(area, 4.2, -2.5);
    expect(clamped.x).toBeCloseTo(4.2, 2);
    expect(clamped.z).toBeCloseTo(-2.5, 2);

    brain.beckonTo(area, 4.2, -2.5, 0);
    expect(brain.state).toBe('APPROACH_PLAYER');

    // Simulate the dino sprinting across the room to the tapped spot
    for (let i = 0; i < 120; i++) {
      brain.update(0.05, area, { x: 4.5, z: -2.0 });
    }
    expect(Math.hypot(brain.x - 4.2, brain.z - -2.5)).toBeLessThan(0.35);
  });
});
