import { describe, expect, it } from 'vitest';
import {
  analyzePhotoLighting,
  clampLightDirection,
  computeAmbientShadowTint,
  computeShadowProjectionVector,
  DEFAULT_AR_FALLBACK_LIGHTING,
  DEFAULT_MOCK_ROOM_LIGHTING,
  estimateLightingFromCameraFrame,
  estimateLightingFromXrData,
  lightDirectionFromPhotoUv,
  MAX_LIGHT_ELEVATION_RAD,
  MIN_LIGHT_ELEVATION_RAD,
  RoomLightSmoother,
  type CameraWorldBasis,
} from '../../../src/core/spatial/lightEstimation.ts';
import {
  DEFAULT_PHOTO_LIGHTING,
  sanitizePhotoCalibration,
  type PhotoRoomCalibration,
} from '../../../src/core/spatial/photoRoomScanner.ts';

function makePhotoBuffer(
  width: number,
  height: number,
  options: {
    wallRgb?: [number, number, number];
    floorRgb?: [number, number, number];
    windowRect?: { u0: number; v0: number; u1: number; v1: number; rgb: [number, number, number] };
    lrGradient?: number;
  } = {},
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  const floorRow = Math.round(height * 0.56);
  const [wr, wg, wb] = options.wallRgb ?? [168, 162, 152];
  const [fr, fg, fb] = options.floorRgb ?? [142, 120, 96];
  const grad = options.lrGradient ?? 0;

  for (let y = 0; y < height; y++) {
    const isFloor = y >= floorRow;
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      let r = isFloor ? fr : wr;
      let g = isFloor ? fg : wg;
      let b = isFloor ? fb : wb;

      if (grad !== 0) {
        const shift = (u - 0.5) * grad;
        r += shift;
        g += shift;
        b += shift;
      }

      const win = options.windowRect;
      if (win && u >= win.u0 && u <= win.u1 && v >= win.v0 && v <= win.v1) {
        [r, g, b] = win.rgb;
      }

      const p = (y * width + x) * 4;
      buf[p] = Math.max(0, Math.min(255, Math.round(r)));
      buf[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
      buf[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
      buf[p + 3] = 255;
    }
  }
  return buf;
}

describe('Pure-TS Light & Shadow Estimation Engine', () => {
  it('detects a sunlit right-wall window in a room photo and casts shadows forward-left', () => {
    const rgba = makePhotoBuffer(160, 120, {
      windowRect: { u0: 0.68, v0: 0.1, u1: 0.88, v1: 0.36, rgb: [255, 250, 232] },
      lrGradient: 24,
    });

    const est = analyzePhotoLighting(rgba, 160, 120, 0.56, 0.36);

    expect(est.source).toBe('photo_scan');
    expect(est.lightSourceU).toBeGreaterThan(0.65);
    expect(est.lightSourceV).toBeLessThan(0.4);
    expect(est.dirX).toBeGreaterThan(0.2);
    expect(est.dirZ).toBeLessThan(0); // Back-wall window shines from -Z toward camera!

    const proj = computeShadowProjectionVector(est.dirX, est.dirY, est.dirZ);
    expect(proj.castX).toBeLessThan(-0.2); // Shadow stretches left
    expect(proj.castZ).toBeGreaterThan(0.05); // Shadow stretches forward toward camera
    expect(est.directness).toBeGreaterThan(0.45);
    expect(est.shadowStrength).toBeGreaterThan(0.35);
  });

  it('locks onto the dominant sunlit window cluster even when a small white picture frame sits on the opposite wall', () => {
    const rgba = makePhotoBuffer(160, 120, {
      wallRgb: [212, 204, 192],
      floorRgb: [195, 162, 128],
      windowRect: { u0: 0.67, v0: 0.09, u1: 0.87, v1: 0.37, rgb: [242, 250, 255] },
      lrGradient: 14,
    });
    // Paint a small bright white picture frame on the upper-left wall (`u: 0.34..0.41, v: 0.13..0.24`)
    for (let y = Math.floor(120 * 0.13); y < Math.ceil(120 * 0.24); y++) {
      for (let x = Math.floor(160 * 0.34); x < Math.ceil(160 * 0.41); x++) {
        const p = (y * 160 + x) * 4;
        rgba[p] = 248;
        rgba[p + 1] = 245;
        rgba[p + 2] = 238;
      }
    }

    const est = analyzePhotoLighting(rgba, 160, 120, 0.56, 0.36);
    expect(est.lightSourceU).toBeGreaterThan(0.68);
    expect(est.dirX).toBeGreaterThan(0.28);
  });

  it('detects a bright left-wall window and casts shadows toward the right', () => {
    const rgba = makePhotoBuffer(160, 120, {
      windowRect: { u0: 0.08, v0: 0.12, u1: 0.28, v1: 0.36, rgb: [248, 252, 255] },
      lrGradient: -22,
    });

    const est = analyzePhotoLighting(rgba, 160, 120, 0.56, 0.36);

    expect(est.lightSourceU).toBeLessThan(0.35);
    expect(est.dirX).toBeLessThan(-0.2);

    const proj = computeShadowProjectionVector(est.dirX, est.dirY, est.dirZ);
    expect(proj.castX).toBeGreaterThan(0.2); // Shadow stretches right
  });

  it('infers light side from floor/wall luminance gradient even when the window is off-frame', () => {
    const rgba = makePhotoBuffer(160, 120, {
      lrGradient: 90, // Bright on the right, shaded on the left, no visible window box
    });

    const est = analyzePhotoLighting(rgba, 160, 120, 0.56, 0.36);
    expect(est.lightSourceU).toBeGreaterThan(0.58);
    expect(est.dirX).toBeGreaterThan(0.15);
  });

  it('produces softer, gentler shadows for a uniform diffuse room than for a direct sunlit window room', () => {
    const diffuseRgba = makePhotoBuffer(160, 120, {
      wallRgb: [182, 180, 176],
      floorRgb: [164, 158, 150],
    });
    const sunlitRgba = makePhotoBuffer(160, 120, {
      wallRgb: [132, 126, 118],
      floorRgb: [120, 102, 84],
      windowRect: { u0: 0.7, v0: 0.08, u1: 0.88, v1: 0.34, rgb: [255, 252, 236] },
      lrGradient: 34,
    });

    const diffuse = analyzePhotoLighting(diffuseRgba, 160, 120, 0.56, 0.36);
    const sunlit = analyzePhotoLighting(sunlitRgba, 160, 120, 0.56, 0.36);

    expect(sunlit.directness).toBeGreaterThan(diffuse.directness + 0.15);
    expect(sunlit.shadowStrength).toBeGreaterThan(diffuse.shadowStrength);
    expect(diffuse.shadowSoftness).toBeGreaterThan(sunlit.shadowSoftness);
  });

  it('clamps extreme or invalid light directions cleanly inside the indoor elevation cone', () => {
    const tooFlat = clampLightDirection(10, 0.01, 0);
    expect(Math.asin(tooFlat.y)).toBeGreaterThanOrEqual(MIN_LIGHT_ELEVATION_RAD - 0.02);
    expect(Math.hypot(tooFlat.x, tooFlat.y, tooFlat.z)).toBeCloseTo(1, 2);

    const straightUp = clampLightDirection(0, 5, 0);
    expect(Math.asin(straightUp.y)).toBeLessThanOrEqual(MAX_LIGHT_ELEVATION_RAD + 0.02);
    expect(Math.hypot(straightUp.x, straightUp.y, straightUp.z)).toBeCloseTo(1, 2);

    const nanVec = clampLightDirection(Number.NaN, Number.POSITIVE_INFINITY, 0);
    expect(Number.isFinite(nanVec.x)).toBe(true);
    expect(Number.isFinite(nanVec.y)).toBe(true);
    expect(Number.isFinite(nanVec.z)).toBe(true);
    expect(nanVec.y).toBeGreaterThan(0.5);
  });

  it('maps interactive photo light UV handles cleanly across left, right, and overhead positions', () => {
    const leftWin = lightDirectionFromPhotoUv(0.12, 0.24, 0.56, 0.9);
    const rightWin = lightDirectionFromPhotoUv(0.88, 0.24, 0.56, 0.9);
    const ceiling = lightDirectionFromPhotoUv(0.5, 0.06, 0.56, 0.9);

    expect(leftWin.x).toBeLessThan(-0.3);
    expect(rightWin.x).toBeGreaterThan(0.3);
    expect(ceiling.y).toBeGreaterThan(leftWin.y);
  });

  it('transforms live Camera AR video brightness into world space using camera orientation and rejects black frames', () => {
    // Pitch-black frame -> null
    const blackFrame = new Uint8ClampedArray(48 * 36 * 4);
    const identityBasis: CameraWorldBasis = {
      rightX: 1,
      rightY: 0,
      rightZ: 0,
      upX: 0,
      upY: 1,
      upZ: 0,
      forwardX: 0,
      forwardY: 0,
      forwardZ: -1,
    };
    expect(estimateLightingFromCameraFrame(blackFrame, 48, 36, identityBasis)).toBeNull();

    // Bright window on right side of camera frame
    const rightBright = makePhotoBuffer(48, 36, {
      windowRect: { u0: 0.65, v0: 0.08, u1: 0.94, v1: 0.42, rgb: [255, 250, 235] },
      lrGradient: 45,
    });

    // Camera facing -Z (identity): camera right = world +X -> light from +X
    const estForward = estimateLightingFromCameraFrame(rightBright, 48, 36, identityBasis);
    expect(estForward).not.toBeNull();
    expect(estForward!.source).toBe('camera_live');
    expect(estForward!.dirX).toBeGreaterThan(0.2);

    // Camera turned 90° right (facing +X): camera right = world +Z -> light from +Z!
    const turnedRightBasis: CameraWorldBasis = {
      rightX: 0,
      rightY: 0,
      rightZ: 1,
      upX: 0,
      upY: 1,
      upZ: 0,
      forwardX: 1,
      forwardY: 0,
      forwardZ: 0,
    };
    const estTurned = estimateLightingFromCameraFrame(rightBright, 48, 36, turnedRightBasis);
    expect(estTurned).not.toBeNull();
    expect(estTurned!.dirZ).toBeGreaterThan(0.2);
    expect(estTurned!.dirY).toBeGreaterThanOrEqual(Math.sin(MIN_LIGHT_ELEVATION_RAD) - 0.02);
  });

  it('converts WebXR XRLightEstimate probes (direction + RGB intensity + L2 SH) into clamped room lighting', () => {
    // Reject NaN/zero probes safely
    expect(
      estimateLightingFromXrData({
        dirX: 0,
        dirY: 0,
        dirZ: 0,
        intensityR: 1,
        intensityG: 1,
        intensityB: 1,
      }),
    ).toBeNull();

    const sh = new Float32Array(27);
    sh[0] = 0.42;
    sh[1] = 0.4;
    sh[2] = 0.38;
    sh[3] = 0.12;
    sh[4] = 0.12;
    sh[5] = 0.15;

    const sunny = estimateLightingFromXrData({
      dirX: -0.6,
      dirY: 0.72,
      dirZ: 0.35,
      intensityR: 1.85,
      intensityG: 1.72,
      intensityB: 1.48,
      shCoefficients: sh,
    });

    const overcast = estimateLightingFromXrData({
      dirX: -0.6,
      dirY: 0.72,
      dirZ: 0.35,
      intensityR: 0.25,
      intensityG: 0.26,
      intensityB: 0.28,
      shCoefficients: sh,
    });

    expect(sunny).not.toBeNull();
    expect(overcast).not.toBeNull();
    expect(sunny!.source).toBe('webxr_probe');
    expect(sunny!.dirX).toBeLessThan(-0.3);
    expect(sunny!.shadowStrength).toBeGreaterThan(overcast!.shadowStrength);
    expect(overcast!.shadowSoftness).toBeGreaterThan(sunny!.shadowSoftness);
  });

  it('smoothly damps live light estimates without jitter or overshoot in RoomLightSmoother', () => {
    const smoother = new RoomLightSmoother(DEFAULT_AR_FALLBACK_LIGHTING);
    const first = smoother.update(DEFAULT_MOCK_ROOM_LIGHTING, 0.1);
    expect(first.dirX).toBeCloseTo(DEFAULT_MOCK_ROOM_LIGHTING.dirX, 2);

    const flippedTarget = {
      ...DEFAULT_MOCK_ROOM_LIGHTING,
      source: 'camera_live' as const,
      dirX: 0.65,
      dirY: 0.7,
      dirZ: -0.29,
      directness: 0.8,
    };

    const step1 = smoother.update(flippedTarget, 0.28);
    // Should move smoothly partway toward target, NOT teleport in 1 frame
    expect(step1.dirX).toBeGreaterThan(DEFAULT_MOCK_ROOM_LIGHTING.dirX);
    expect(step1.dirX).toBeLessThan(flippedTarget.dirX);

    let converged = step1;
    for (let i = 0; i < 20; i++) {
      converged = smoother.update(flippedTarget, 0.28);
    }
    expect(converged.dirX).toBeGreaterThan(0.5);
  });

  it('migrates legacy v1 and legacy lightDirX/Y/Z PhotoRoomCalibration saves into unified PhotoLightingAnalysis', () => {
    const legacyV1Cal = {
      imageWidth: 1280,
      imageHeight: 720,
      horizonY: 0.36,
      floorLineY: 0.56,
      cameraHeightM: 1.15,
      cameraFovDeg: 48,
      nestU: 0.5,
      nestV: 0.78,
      zones: [],
      lighting: {
        hemiSkyHex: 0xfff8ea,
        hemiGroundHex: 0x8a8278,
        keyHex: 0xfff0d4,
        exposure: 1.05,
        warmth: 0.3,
      },
    } as unknown as PhotoRoomCalibration;

    const migrated = sanitizePhotoCalibration(legacyV1Cal);
    expect(migrated.lighting.source).toBe('photo_scan');
    expect(Number.isFinite(migrated.lighting.dirX)).toBe(true);
    expect(migrated.lighting.dirY).toBeGreaterThan(0.5);
    expect(migrated.lighting.shadowStrength).toBeGreaterThan(0.18);
    expect(migrated.lighting.shadowSoftness).toBeGreaterThan(1.5);
    expect(migrated.lighting.shadowTintHex).toBe(computeAmbientShadowTint(0.3));

    // Legacy persisted JSON carrying `lightDirX/Y/Z` (without `dirX/Y/Z`) preserves direction losslessly
    const legacyDirCal = {
      ...legacyV1Cal,
      lighting: {
        hemiSkyHex: 0xfff8ea,
        hemiGroundHex: 0x8a8278,
        keyHex: 0xfff0d4,
        exposure: 1.05,
        warmth: 0.2,
        lightDirX: -0.6,
        lightDirY: 0.72,
        lightDirZ: -0.35,
      },
    } as unknown as PhotoRoomCalibration;
    const migratedLegacyDir = sanitizePhotoCalibration(legacyDirCal);
    expect(migratedLegacyDir.lighting.source).toBe('photo_scan');
    expect(migratedLegacyDir.lighting.dirX).toBeLessThan(-0.4);
    expect(migratedLegacyDir.lighting.dirY).toBeGreaterThan(0.5);
    expect(migratedLegacyDir.lighting.dirZ).toBeLessThan(0);

    // DEFAULT_PHOTO_LIGHTING is directly an EstimatedRoomLighting (`source === 'photo_scan'`)
    expect(DEFAULT_PHOTO_LIGHTING.source).toBe('photo_scan');
    expect(
      Math.hypot(DEFAULT_PHOTO_LIGHTING.dirX, DEFAULT_PHOTO_LIGHTING.dirY, DEFAULT_PHOTO_LIGHTING.dirZ),
    ).toBeCloseTo(1, 2);
  });
});
