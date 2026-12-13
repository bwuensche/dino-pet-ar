import { describe, expect, it } from 'vitest';
import {
  applyTouchOrbitDelta,
  computeDeviceOrientationQuaternion,
  computeYawAlignmentOffset,
  forwardFromQuaternion,
  isAppleMobilePlatform,
  isHandheldTouchDevice,
} from '../../../src/core/platform/cameraArMath.ts';

describe('Platform detection (iPhone / iPad / Android / Quest 3 / Desktop)', () => {
  it('detects iPhone and classic iPad user agents', () => {
    expect(
      isAppleMobilePlatform({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
      }),
    ).toBe(true);

    expect(
      isAppleMobilePlatform({
        userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
        platform: 'iPad',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });

  it('detects iPadOS desktop-class Safari via Macintosh UA + multi-touch points', () => {
    expect(
      isAppleMobilePlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe(true);

    // Real macOS desktop Safari/Chrome has 0 touch points
    expect(
      isAppleMobilePlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
  });

  it('excludes Meta Quest 3 and Android from Apple mobile detection while preserving handheld detection', () => {
    const quest = {
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0 Chrome/128.0 Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 0,
      coarsePointer: true,
    };
    expect(isAppleMobilePlatform(quest)).toBe(false);
    expect(isHandheldTouchDevice(quest)).toBe(false);

    const android = {
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 10,
      coarsePointer: true,
    };
    expect(isAppleMobilePlatform(android)).toBe(false);
    expect(isHandheldTouchDevice(android)).toBe(true);
  });
});

describe('3DoF DeviceOrientation camera quaternion math', () => {
  it('points horizontally forward (-Z) when held upright in portrait at alpha=0, beta=90, gamma=0', () => {
    const q = computeDeviceOrientationQuaternion(0, 90, 0, 0, 0);
    const fwd = forwardFromQuaternion(q);
    expect(fwd.x).toBeCloseTo(0, 4);
    expect(fwd.y).toBeCloseTo(0, 4);
    expect(fwd.z).toBeCloseTo(-1, 4);
  });

  it('tilts downward toward the floor when beta drops from 90 deg to 60 deg', () => {
    const q = computeDeviceOrientationQuaternion(0, 60, 0, 0, 0);
    const fwd = forwardFromQuaternion(q);
    expect(fwd.y).toBeLessThan(-0.45);
    expect(fwd.z).toBeLessThan(-0.8);
  });

  it('calibrates arbitrary compass heading alpha to face -Z via computeYawAlignmentOffset', () => {
    const raw = computeDeviceOrientationQuaternion(137, 75, 4, 0, 0);
    const offset = computeYawAlignmentOffset(raw);
    const aligned = computeDeviceOrientationQuaternion(137, 75, 4, 0, offset);
    const fwd = forwardFromQuaternion(aligned);
    expect(Math.abs(fwd.x)).toBeLessThan(1e-4);
    expect(fwd.z).toBeLessThan(-0.85);
  });

  it('handles non-finite sensor inputs gracefully without returning NaN', () => {
    const q = computeDeviceOrientationQuaternion(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, 0, 0);
    expect(Number.isFinite(q.x)).toBe(true);
    expect(Number.isFinite(q.y)).toBe(true);
    expect(Number.isFinite(q.z)).toBe(true);
    expect(Number.isFinite(q.w)).toBe(true);
  });
});

describe('Touch 3D Living Room orbit & pinch-zoom math', () => {
  it('orbits smoothly and clamps polar angle & zoom radius within safe living-room bounds', () => {
    const start = { theta: 0, phi: 1.0, radius: 1.8 };
    const zoomedIn = applyTouchOrbitDelta(start, 100, -500, 10, 400);
    expect(zoomedIn.phi).toBeGreaterThanOrEqual(0.24);
    expect(zoomedIn.phi).toBeLessThanOrEqual(Math.PI * 0.468);
    expect(zoomedIn.radius).toBeGreaterThanOrEqual(0.55);
    expect(zoomedIn.radius).toBeLessThanOrEqual(3.8);

    const zoomedOut = applyTouchOrbitDelta(start, -100, 500, 0.25, 400);
    expect(zoomedOut.phi).toBeLessThanOrEqual(Math.PI * 0.468);
    expect(zoomedOut.radius).toBeLessThanOrEqual(3.8);
  });
});
