import { describe, expect, it } from 'vitest';
import {
  computeOffscreenIndicator,
  computeQuestPeripheralBubblePose,
  separateIndicatorBubbles,
  type BubbleScreenSlot,
  type CameraBasis,
  type ViewportSafeInsets,
} from '../../../src/core/hud/offscreenIndicator.ts';

const BASE_CAM: CameraBasis = {
  pos: { x: 0, y: 1.0, z: 0 },
  forward: { x: 0, y: 0, z: -1 },
  right: { x: 1, y: 0, z: 0 },
  up: { x: 0, y: 1, z: 0 },
  tanHalfFovX: 0.75,
  tanHalfFovY: 0.5,
};

const BASE_VIEWPORT: ViewportSafeInsets = {
  width: 1000,
  height: 600,
  top: 90,
  bottom: 110,
  left: 50,
  right: 50,
};

describe('Cute Off-Screen Dino Indicator Math', () => {
  it('hides bubble when dino is on-screen and applies edge hysteresis to avoid flicker', () => {
    // Directly ahead on screen
    const center = computeOffscreenIndicator({ x: 0, y: 1.0, z: -2.0 }, BASE_CAM, BASE_VIEWPORT, false);
    expect(center.visible).toBe(false);
    expect(center.isBehind).toBe(false);

    // Near right edge (~0.91 NDC): hidden if previously hidden, stays visible if previously visible!
    const nearEdgeTarget = { x: 0.91 * 2.0 * BASE_CAM.tanHalfFovX, y: 1.0, z: -2.0 };
    expect(computeOffscreenIndicator(nearEdgeTarget, BASE_CAM, BASE_VIEWPORT, false).visible).toBe(false);
    expect(computeOffscreenIndicator(nearEdgeTarget, BASE_CAM, BASE_VIEWPORT, true).visible).toBe(true);
  });

  it('clamps left, right, overhead, and below-feet targets cleanly inside safe HUD insets', () => {
    const rightRes = computeOffscreenIndicator({ x: 3.0, y: 1.0, z: -1.5 }, BASE_CAM, BASE_VIEWPORT, false);
    expect(rightRes.visible).toBe(true);
    expect(rightRes.screenX).toBeLessThanOrEqual(BASE_VIEWPORT.width - BASE_VIEWPORT.right);
    expect(rightRes.screenX).toBeGreaterThan(BASE_VIEWPORT.width * 0.8);
    expect(Math.abs(rightRes.pointerAngleRad)).toBeLessThan(0.25); // pointing right (~0 rad)

    const leftRes = computeOffscreenIndicator({ x: -3.0, y: 1.0, z: -1.5 }, BASE_CAM, BASE_VIEWPORT, false);
    expect(leftRes.visible).toBe(true);
    expect(leftRes.screenX).toBeGreaterThanOrEqual(BASE_VIEWPORT.left);
    expect(leftRes.screenX).toBeLessThan(BASE_VIEWPORT.width * 0.2);
    expect(Math.abs(Math.abs(leftRes.pointerAngleRad) - Math.PI)).toBeLessThan(0.25); // pointing left

    // Overhead flying Pterodactyl
    const topRes = computeOffscreenIndicator({ x: 0, y: 3.2, z: -1.2 }, BASE_CAM, BASE_VIEWPORT, false);
    expect(topRes.visible).toBe(true);
    expect(topRes.screenY).toBeGreaterThanOrEqual(BASE_VIEWPORT.top);
    expect(topRes.screenY).toBeLessThan(BASE_VIEWPORT.height * 0.25);
    expect(topRes.pointerAngleRad).toBeLessThan(-Math.PI * 0.35); // pointing up (-PI/2)

    // Right below feet
    const botRes = computeOffscreenIndicator({ x: 0, y: -1.5, z: -1.0 }, BASE_CAM, BASE_VIEWPORT, false);
    expect(botRes.visible).toBe(true);
    expect(botRes.screenY).toBeLessThanOrEqual(BASE_VIEWPORT.height - BASE_VIEWPORT.bottom);
    expect(botRes.pointerAngleRad).toBeGreaterThan(Math.PI * 0.35); // pointing down (+PI/2)
  });

  it('handles dinos behind the camera without projection sign-flip bugs or NaNs', () => {
    // Behind and to the right -> MUST stay on the right edge (not inverted to left!)
    const behindRight = computeOffscreenIndicator({ x: 1.4, y: 1.0, z: 2.0 }, BASE_CAM, BASE_VIEWPORT, false);
    expect(behindRight.visible).toBe(true);
    expect(behindRight.isBehind).toBe(true);
    expect(behindRight.screenX).toBeGreaterThan(BASE_VIEWPORT.width * 0.7);
    expect(Number.isFinite(behindRight.pointerAngleRad)).toBe(true);

    // Dead-center 180° behind -> finite, deterministic fallback side
    const deadBehind = computeOffscreenIndicator(
      { x: 0, y: 1.0, z: 2.0 },
      BASE_CAM,
      BASE_VIEWPORT,
      false,
      -1,
    );
    expect(deadBehind.visible).toBe(true);
    expect(deadBehind.isBehind).toBe(true);
    expect(Number.isFinite(deadBehind.screenX)).toBe(true);
    expect(Number.isFinite(deadBehind.screenY)).toBe(true);
    expect(deadBehind.screenX).toBeLessThan(BASE_VIEWPORT.width * 0.5);
  });

  it('separates overlapping Playdate bubbles while staying inside viewport bounds', () => {
    const slots: BubbleScreenSlot[] = [
      { id: 'rex_baby', screenX: 950, screenY: 300, pointerAngleRad: 0 },
      { id: 'ptero_mini', screenX: 950, screenY: 300, pointerAngleRad: 0 },
      { id: 'trike_baby', screenX: 950, screenY: 304, pointerAngleRad: 0 },
    ];
    separateIndicatorBubbles(slots, 70, BASE_VIEWPORT);

    for (let i = 0; i < slots.length; i++) {
      expect(slots[i].screenX).toBeGreaterThanOrEqual(BASE_VIEWPORT.left);
      expect(slots[i].screenX).toBeLessThanOrEqual(BASE_VIEWPORT.width - BASE_VIEWPORT.right);
      expect(slots[i].screenY).toBeGreaterThanOrEqual(BASE_VIEWPORT.top);
      expect(slots[i].screenY).toBeLessThanOrEqual(BASE_VIEWPORT.height - BASE_VIEWPORT.bottom);
      for (let j = i + 1; j < slots.length; j++) {
        const d = Math.hypot(slots[i].screenX - slots[j].screenX, slots[i].screenY - slots[j].screenY);
        expect(d).toBeGreaterThan(55);
      }
    }
  });

  it('computes Quest 3 peripheral 3D bubble poses beyond 38 deg with hysteresis', () => {
    // Within central gaze (15 deg off axis) -> hidden
    const inGaze = computeQuestPeripheralBubblePose({ x: 0.4, y: 1.0, z: -2.0 }, BASE_CAM, false);
    expect(inGaze.visible).toBe(false);

    // 90 deg to the right -> visible at ~0.86m forward + right peripheral ring
    const side = computeQuestPeripheralBubblePose({ x: 2.0, y: 1.0, z: 0 }, BASE_CAM, false);
    expect(side.visible).toBe(true);
    expect(side.worldZ).toBeLessThan(-0.7);
    expect(side.worldX).toBeGreaterThan(0.25);
    expect(Math.abs(side.pointerAngleRad)).toBeLessThan(0.05);

    // Directly behind HMD -> visible, finite, isBehind = true
    const behind = computeQuestPeripheralBubblePose({ x: 0, y: 1.0, z: 2.0 }, BASE_CAM, false);
    expect(behind.visible).toBe(true);
    expect(behind.isBehind).toBe(true);
    expect(Number.isFinite(behind.worldX)).toBe(true);
  });
});
