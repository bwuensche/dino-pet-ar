import { describe, expect, it } from 'vitest';
import {
  computeFlickLaunchVelocity,
  computeForwardFloorSpot,
  computeScreenFramedFishThrow,
  computeScreenPerchPose,
  isUpwardFlick,
} from '../../../src/core/input/tabletGestures.ts';
import type { CameraBasis } from '../../../src/core/hud/offscreenIndicator.ts';
import {
  clampToPlayArea,
  createDefaultPlaypen,
  expandPlayAreaToInclude,
} from '../../../src/core/navigation/roomGraph.ts';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { TREAT_FISH_GRAVITY, TreatPoolSim } from '../../../src/core/sims/treatPoolSim.ts';

function buildLookAtBasis(
  pos: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
  fovDeg: number,
  aspect: number,
): CameraBasis {
  const fx = target.x - pos.x;
  const fy = target.y - pos.y;
  const fz = target.z - pos.z;
  const fl = Math.hypot(fx, fy, fz);
  const fwd = { x: fx / fl, y: fy / fl, z: fz / fl };
  // right = normalize(fwd x worldUp)
  const rx = -fwd.z;
  const rz = fwd.x;
  const rl = Math.hypot(rx, rz);
  const right = rl > 1e-4 ? { x: rx / rl, y: 0, z: rz / rl } : { x: 1, y: 0, z: 0 };
  // up = right x fwd
  const up = {
    x: right.y * fwd.z - right.z * fwd.y,
    y: right.z * fwd.x - right.x * fwd.z,
    z: right.x * fwd.y - right.y * fwd.x,
  };
  const tanHalfFovY = Math.tan(((fovDeg * Math.PI) / 180) * 0.5);
  return { pos, forward: fwd, right, up, tanHalfFovY, tanHalfFovX: tanHalfFovY * aspect };
}

function projectNdc(cam: CameraBasis, x: number, y: number, z: number) {
  const dx = x - cam.pos.x;
  const dy = y - cam.pos.y;
  const dz = z - cam.pos.z;
  const depth = dx * cam.forward.x + dy * cam.forward.y + dz * cam.forward.z;
  const rx = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
  const ry = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
  return {
    depth,
    ndcX: rx / (depth * cam.tanHalfFovX),
    ndcY: ry / (depth * cam.tanHalfFovY),
  };
}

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

  it('keeps thrown fish arcs and ptero_mini mid-air catches strictly inside the Living Room screen across clicks, flicks, portrait phones, and orbited cameras', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.95);
    const defaultDesktopCam = buildLookAtBasis(
      { x: 0, y: 0.92, z: 1.56 },
      { x: 0, y: 0.24, z: 0 },
      52,
      16 / 9,
    );
    const portraitPhoneCam = buildLookAtBasis(
      { x: 0, y: 0.92, z: 1.56 },
      { x: 0, y: 0.24, z: 0 },
      52,
      390 / 844,
    );
    const orbitedCloseCam = buildLookAtBasis(
      { x: 1.15, y: 0.72, z: 0.85 },
      { x: 0, y: 0.24, z: -0.2 },
      52,
      16 / 9,
    );

    const scenarios = [
      // Desktop rug center click
      { cam: defaultDesktopCam, targetPoint: { x: 0, y: 0, z: 0 }, flickVelocity: null },
      // Desktop upper-wall raycast miss onto distant floorHitPlane
      { cam: defaultDesktopCam, targetPoint: { x: 5.5, y: 0, z: -14.0 }, flickVelocity: null },
      // Desktop sofa click
      { cam: defaultDesktopCam, targetPoint: { x: -0.8, y: 0.43, z: -1.62 }, flickVelocity: null },
      // Portrait iPhone strong upward + sideways flick
      {
        cam: portraitPhoneCam,
        targetPoint: null,
        flickVelocity: computeFlickLaunchVelocity('fish', portraitPhoneCam.forward, portraitPhoneCam.right, {
          dxPx: 140,
          dyPx: -340,
          durationMs: 160,
          viewportHeight: 844,
        }),
      },
      // Orbited close-up living room click
      { cam: orbitedCloseCam, targetPoint: { x: -0.4, y: 0, z: -0.5 }, flickVelocity: null },
    ];

    const g = Math.abs(TREAT_FISH_GRAVITY);
    for (const s of scenarios) {
      const framed = computeScreenFramedFishThrow({
        camera: s.cam,
        floorY: area.floorY,
        roomBounds: area,
        targetPoint: s.targetPoint,
        flickVelocity: s.flickVelocity,
      });

      // Entire parabolic flight stays strictly inside the visible viewport & clear of top HUD
      for (let i = 0; i <= 20; i++) {
        const t = (i / 20) * framed.flightTimeSec;
        const px = framed.origin.x + framed.velocity.x * t;
        const py = framed.origin.y + framed.velocity.y * t - 0.5 * g * t * t;
        const pz = framed.origin.z + framed.velocity.z * t;
        const ndc = projectNdc(s.cam, px, py, pz);
        expect(ndc.depth).toBeGreaterThan(0.3);
        expect(Math.abs(ndc.ndcX)).toBeLessThanOrEqual(0.72);
        expect(ndc.ndcY).toBeLessThanOrEqual(0.55);
        expect(ndc.ndcY).toBeGreaterThanOrEqual(-0.92);
      }
    }

    // End-to-end PetBrain (ptero_mini) + TreatPoolSim verification:
    // Even when ptero_mini starts cruising HIGH above the screen (y = 1.55m), it dives INTO frame to catch the fish!
    const pteroStarts = [
      { x: 0.3, y: 1.55, z: -0.4 },
      { x: -0.8, y: 0, z: -0.2 },
      { x: 0, y: 1.5, z: -1.8 },
    ];
    for (const start of pteroStarts) {
      const profile = createInitialProfileForSpecies('ptero_mini');
      profile.hatched = true;
      const brain = new PetBrain(profile, { x: start.x, z: start.z }, area.floorY, () => 0.5);
      brain.x = start.x;
      brain.y = start.y;
      brain.z = start.z;
      const treats = new TreatPoolSim(() => 0.5);
      const framed = computeScreenFramedFishThrow({
        camera: defaultDesktopCam,
        floorY: area.floorY,
        roomBounds: area,
        targetPoint: { x: 0.1, y: 0, z: -0.25 },
      });
      treats.tossTreat(
        'fish',
        framed.origin.x,
        framed.origin.y,
        framed.origin.z,
        framed.velocity.x,
        framed.velocity.y,
        framed.velocity.z,
        true,
      );

      let catchEvent: { x: number; y: number; z: number } | null = null;
      let pteroAtCatch: { x: number; y: number; z: number } | null = null;
      const dt = 1 / 60;
      for (let frame = 0; frame < 140; frame++) {
        treats.step(dt, area);
        brain.setTreatStimulus(treats.getTreatStimulusForSpecies('ptero_mini'));
        brain.update(dt, area, { x: defaultDesktopCam.pos.x, z: defaultDesktopCam.pos.z });
        for (const ev of brain.drainEvents()) {
          if (ev.type === 'air_fish_catch') {
            catchEvent = { x: ev.x, y: ev.y, z: ev.z };
            pteroAtCatch = { x: brain.x, y: brain.y, z: brain.z };
          }
        }
        if (catchEvent) break;
      }

      expect(catchEvent).not.toBeNull();
      const catchNdc = projectNdc(defaultDesktopCam, catchEvent!.x, catchEvent!.y, catchEvent!.z);
      const pteroNdc = projectNdc(defaultDesktopCam, pteroAtCatch!.x, pteroAtCatch!.y, pteroAtCatch!.z);
      expect(catchNdc.depth).toBeGreaterThan(0.35);
      expect(Math.abs(catchNdc.ndcX)).toBeLessThan(0.78);
      expect(catchNdc.ndcY).toBeLessThan(0.62);
      expect(catchNdc.ndcY).toBeGreaterThan(-0.85);
      // Ptero's own body also dove cleanly into the visible viewport when snapping the fish!
      expect(pteroNdc.depth).toBeGreaterThan(0.35);
      expect(Math.abs(pteroNdc.ndcX)).toBeLessThan(0.92);
      expect(pteroNdc.ndcY).toBeLessThan(0.85);
    }
  });
});
