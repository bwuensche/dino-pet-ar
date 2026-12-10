/**
 * Pure TypeScript Room Light & Realistic Shadow Estimation Engine.
 * Zero Three.js or DOM imports so it stays 100% Vitest-testable and Godot-portable.
 *
 * Extracts physically grounded directional light vectors, ambient sky/floor bounce tints,
 * shadow darkness, shadow penumbra softness, and ambient shadow tint from:
 *   1. Room photos (`analyzePhotoLighting` / `lightDirectionFromPhotoUv`)
 *   2. Live rear-camera video frames (`estimateLightingFromCameraFrame` + `CameraLightSmoother`)
 *   3. WebXR `'light-estimation'` probes (`estimateLightingFromXrData`)
 *   4. Desktop Mock Living Room preset (`DEFAULT_MOCK_ROOM_LIGHTING`, aligned with the sunlit left window!)
 */

export type LightEstimateSource = 'default_mock_room' | 'photo_scan' | 'camera_live' | 'webxr_probe';

export interface EstimatedRoomLighting {
  source: LightEstimateSource;
  /** Unit vector in WORLD space pointing FROM the floor/subject TOWARD the dominant light source (dirY > 0). */
  dirX: number;
  dirY: number;
  dirZ: number;
  /** Directional key light color (0xRRGGBB). */
  keyHex: number;
  /** Directional key light intensity multiplier (~0.90..1.75). */
  keyIntensity: number;
  /** Hemisphere ambient ceiling/sky tint (0xRRGGBB). */
  hemiSkyHex: number;
  /** Hemisphere ambient floor bounce tint (0xRRGGBB). */
  hemiGroundHex: number;
  /** Hemisphere ambient intensity (~0.85..1.45). */
  hemiIntensity: number;
  /** Suggested renderer tone-mapping exposure (~0.94..1.20). */
  exposure: number;
  /** Color temperature warmth indicator [-1 cool .. +1 warm]. */
  warmth: number;
  /** Shadow catcher opacity (0.18..0.46) — stronger for crisp direct sun/lamps, lighter for diffuse rooms. */
  shadowStrength: number;
  /** PCF shadow penumbra blur radius (1.8..4.8) — sharper for direct light, softer for overcast/diffuse rooms. */
  shadowSoftness: number;
  /** Deep ambient-harmonized shadow tint (0xRRGGBB, never harsh pure black). */
  shadowTintHex: number;
  /** Directional focus confidence [0..1]. */
  directness: number;
}

export interface PhotoLightingAnalysis extends EstimatedRoomLighting {
  /** Normalized photo anchor [0..1] representing the detected dominant light source (e.g. window/lamp). */
  lightSourceU: number;
  lightSourceV: number;
}

export interface CameraWorldBasis {
  rightX: number;
  rightY: number;
  rightZ: number;
  upX: number;
  upY: number;
  upZ: number;
  /** Unit vector pointing in the camera's forward viewing direction (world -Z for identity camera). */
  forwardX: number;
  forwardY: number;
  forwardZ: number;
}

export interface XrLightEstimateInput {
  dirX: number;
  dirY: number;
  dirZ: number;
  intensityR: number;
  intensityG: number;
  intensityB: number;
  /** Optional 27-float L2 Spherical Harmonics array from WebXR `XRLightEstimate.sphericalHarmonicsCoefficients`. */
  shCoefficients?: ArrayLike<number> | null;
}

/** Natural elevation range for indoor cast shadows (32°..74° above the floor). */
export const MIN_LIGHT_ELEVATION_RAD = (32 * Math.PI) / 180;
export const MAX_LIGHT_ELEVATION_RAD = (74 * Math.PI) / 180;

/**
 * Default lighting for the Desktop Mock Living Room:
 * aligned with the sunlit framed window on the left wall (-X) + warm living-room front-overhead fill
 * so dinos' faces stay warmly lit while casting clear, grounded soft shadows toward the right-rear across the rug!
 */
export const DEFAULT_MOCK_ROOM_LIGHTING: EstimatedRoomLighting = (() => {
  const dir = clampLightDirection(-0.72, 0.63, 0.29);
  return {
    source: 'default_mock_room',
    dirX: dir.x,
    dirY: dir.y,
    dirZ: dir.z,
    keyHex: 0xfff4df,
    keyIntensity: 1.85,
    hemiSkyHex: 0xfffaf0,
    hemiGroundHex: 0x868178,
    hemiIntensity: 0.86,
    exposure: 1.08,
    warmth: 0.16,
    shadowStrength: 0.44,
    shadowSoftness: 2.3,
    shadowTintHex: 0x121722,
    directness: 0.68,
  };
})();

/**
 * Cozy fallback lighting for Quest 3 / WebXR sessions without native `light-estimation`:
 * gentle warm overhead-angled indoor lighting casting clear, soft silhouettes onto the real floor.
 */
export const DEFAULT_AR_FALLBACK_LIGHTING: EstimatedRoomLighting = (() => {
  const dir = clampLightDirection(0.46, 0.78, 0.42);
  return {
    source: 'default_mock_room',
    dirX: dir.x,
    dirY: dir.y,
    dirZ: dir.z,
    keyHex: 0xfff5e4,
    keyIntensity: 1.65,
    hemiSkyHex: 0xfffaf0,
    hemiGroundHex: 0x7e8a88,
    hemiIntensity: 0.96,
    exposure: 1.08,
    warmth: 0.12,
    shadowStrength: 0.39,
    shadowSoftness: 2.8,
    shadowTintHex: 0x12161f,
    directness: 0.56,
  };
})();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function rgbToHex(r: number, g: number, b: number): number {
  const rr = clamp(Math.round(r), 0, 255);
  const gg = clamp(Math.round(g), 0, 255);
  const bb = clamp(Math.round(b), 0, 255);
  return (rr << 16) | (gg << 8) | bb;
}

function hexToRgb(hex: number): { r: number; g: number; b: number } {
  return {
    r: (hex >> 16) & 0xff,
    g: (hex >> 8) & 0xff,
    b: hex & 0xff,
  };
}

export function lerpHexColor(hexA: number, hexB: number, t: number): number {
  const k = clamp(t, 0, 1);
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(lerp(a.r, b.r, k), lerp(a.g, b.g, k), lerp(a.b, b.b, k));
}

function blendTint(roomC: number, neutralC: number, alpha: number): number {
  return roomC * alpha + neutralC * (1 - alpha);
}

/**
 * Normalizes a 3D light direction vector and clamps its elevation cleanly into `[minElevRad, maxElevRad]`
 * so shadows never stretch infinitely along the horizon or vanish straight underneath on NaN/zero vectors.
 */
export function clampLightDirection(
  rawX: number,
  rawY: number,
  rawZ: number,
  minElevRad = MIN_LIGHT_ELEVATION_RAD,
  maxElevRad = MAX_LIGHT_ELEVATION_RAD,
): { x: number; y: number; z: number } {
  const fx = Number.isFinite(rawX) ? rawX : 0.32;
  const fy = Number.isFinite(rawY) ? rawY : 0.84;
  const fz = Number.isFinite(rawZ) ? rawZ : 0.42;

  const horizLen = Math.hypot(fx, fz);
  const totalLen = Math.hypot(fx, fy, fz);
  if (totalLen < 1e-4) {
    return { x: 0.354, y: 0.848, z: 0.394 };
  }

  let nx = fx / totalLen;
  let ny = fy / totalLen;
  let nz = fz / totalLen;

  const sinMin = Math.sin(minElevRad);
  const sinMax = Math.sin(maxElevRad);
  const clampedY = clamp(ny, sinMin, sinMax);
  const targetHoriz = Math.sqrt(Math.max(0, 1 - clampedY * clampedY));

  if (horizLen > 1e-4) {
    const hScale = targetHoriz / Math.hypot(nx, nz);
    nx *= hScale;
    nz *= hScale;
    ny = clampedY;
  } else {
    // Perfectly straight overhead input: nudge gently along front-right azimuth so silhouette reads naturally
    nx = targetHoriz * 0.62;
    nz = targetHoriz * 0.785;
    ny = clampedY;
  }

  const finalLen = Math.hypot(nx, ny, nz) || 1;
  return {
    x: round3(nx / finalLen),
    y: round3(ny / finalLen),
    z: round3(nz / finalLen),
  };
}

/**
 * Computes a realistic darkened ambient shadow tint from warmth & floor bounce color.
 * Warm sunlit rooms cast subtly cool slate-blue shadows; cool overcast rooms cast subtly warm umber shadows.
 */
export function computeAmbientShadowTint(warmth: number, floorR = 140, floorG = 132, floorB = 122): number {
  const w = clamp(warmth, -1, 1);
  // Subtle physically-inspired opposite-temperature fill tint, kept dark (luma ~16..26/255) for clean AR blending
  const baseR = 18 - w * 5;
  const baseG = 20 - w * 2;
  const baseB = 26 + w * 7;
  // Blend 18% darkened floor hue so shadows harmonize with warm oak, stone, or cool rugs
  const r = clamp(baseR * 0.82 + floorR * 0.11 * 0.18, 9, 32);
  const g = clamp(baseG * 0.82 + floorG * 0.11 * 0.18, 9, 32);
  const b = clamp(baseB * 0.82 + floorB * 0.11 * 0.18, 11, 38);
  return rgbToHex(r, g, b);
}

/**
 * Maps an interactive light-source anchor `(lightU, lightV)` in normalized photo UV coordinates
 * (origin top-left; camera looks along -Z) into a physically consistent 3D world light direction.
 *
 * - `lightU < 0.5` -> light from left (-X), casts shadow right (+X)
 * - `lightU > 0.5` -> light from right (+X), casts shadow left (-X)
 * - `lightV` near top edge (`0.04..0.14`) -> overhead / slightly behind camera (+Z / steep Y)
 * - `lightV` in upper wall (`0.15..floorLineY`) -> window/lamp on back wall (-Z), casting shadows forward (+Z)!
 */
export function lightDirectionFromPhotoUv(
  lightU: number,
  lightV: number,
  floorLineY = 0.56,
  backWallBias = 1.0,
): { x: number; y: number; z: number } {
  const u = clamp(Number.isFinite(lightU) ? lightU : 0.66, 0.04, 0.96);
  const maxV = Math.max(0.24, Math.min(0.55, floorLineY - 0.04));
  const v = clamp(Number.isFinite(lightV) ? lightV : 0.2, 0.04, maxV);

  // Horizontal offset [-1 .. +1]: left edge -> -X, right edge -> +X
  const uCentered = (u - 0.5) * 2.0;
  // Vertical height fraction [0 = very top ceiling .. 1 = lower wall window]
  const vFrac = clamp((v - 0.05) / Math.max(0.15, maxV - 0.05), 0, 1);

  // Higher on screen = steeper ceiling elevation (~64°); side/back wall window = natural raking angle (~35°..44°)
  const sideBoost = Math.abs(uCentered) * 0.22;
  const elevRad = lerp(
    MAX_LIGHT_ELEVATION_RAD - 0.16,
    MIN_LIGHT_ELEVATION_RAD + 0.04,
    clamp(vFrac * 0.82 + sideBoost, 0, 1),
  );
  const cosE = Math.cos(elevRad);
  const sinE = Math.sin(elevRad);

  // Horizontal plane vector:
  // Visible window/lamp on back wall (vFrac > 0.14 and backWallBias > 0) projects from -Z toward camera (+Z shadow)!
  // Near ceiling top edge or when light comes from behind camera (backWallBias < 0), z points gently +Z!
  const rawX = uCentered * 1.35;
  const wallFactor = clamp((vFrac - 0.06) * 1.5, 0, 1);
  const rawZ =
    backWallBias >= 0 ? lerp(0.28, -0.82 * backWallBias - 0.14, wallFactor) : lerp(0.58, 0.22, wallFactor);

  const horizLen = Math.hypot(rawX, rawZ) || 1;
  return clampLightDirection((rawX / horizLen) * cosE, sinE, (rawZ / horizLen) * cosE);
}

/**
 * Projects a 3D world light direction onto the ground plane to compute the normalized 2D shadow
 * cast direction `(castX, castZ)` and shadow length ratio `1 / tan(elevation)` (useful for UI previews & tests).
 */
export function computeShadowProjectionVector(
  dirX: number,
  dirY: number,
  dirZ: number,
): { castX: number; castZ: number; lengthPerMeterHeight: number } {
  const d = clampLightDirection(dirX, dirY, dirZ);
  const invY = 1 / Math.max(0.35, d.y);
  return {
    castX: round3(-d.x * invY),
    castZ: round3(-d.z * invY),
    lengthPerMeterHeight: round3(Math.hypot(d.x, d.z) * invY),
  };
}

/**
 * Pure-TS Computer Vision Room Photo Light & Shadow Estimator.
 * Runs in < 3 ms on a downsampled RGBA pixel buffer (e.g. 160×120) with zero external APIs.
 *
 * Combines 3 independent photometric cues:
 *  1. Upper-scene bright light source / window highlight clustering (64-bin luminance histogram, O(N))
 *  2. Left-vs-right wall & floor luminance gradient (captures off-frame windows/lamps!)
 *  3. Far-vs-near floor luminance slope (distinguishes back-wall windows from lights behind the camera)
 */
export function analyzePhotoLighting(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  floorLineY = 0.56,
  horizonY = 0.36,
): PhotoLightingAnalysis {
  const w = Math.max(8, Math.floor(width));
  const h = Math.max(8, Math.floor(height));
  const nPix = w * h;

  const upperMaxRow = clamp(Math.round(h * Math.max(0.46, Math.min(0.68, floorLineY + 0.04))), 2, h - 1);
  const floorStartRow = clamp(Math.round(h * clamp(floorLineY, 0.35, 0.82)), 1, h - 2);
  const floorMidRow = clamp(Math.round((floorStartRow + h) * 0.5), floorStartRow + 1, h - 1);

  const luma = new Float32Array(nPix);
  const upperHist = new Uint32Array(64);
  let upperCount = 0;

  let topR = 0;
  let topG = 0;
  let topB = 0;
  let topCount = 0;
  let botR = 0;
  let botG = 0;
  let botB = 0;
  let botCount = 0;
  let totalLuma = 0;

  // Spatial gradient accumulators
  let leftLumaSum = 0;
  let leftCount = 0;
  let rightLumaSum = 0;
  let rightCount = 0;
  let floorLeftSum = 0;
  let floorLeftCount = 0;
  let floorRightSum = 0;
  let floorRightCount = 0;
  let floorFarSum = 0;
  let floorFarCount = 0;
  let floorNearSum = 0;
  let floorNearCount = 0;

  const leftColEnd = Math.floor(w * 0.36);
  const rightColStart = Math.ceil(w * 0.64);
  const topBandEnd = Math.floor(h * 0.42);
  const botBandStart = Math.floor(h * 0.65);

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    const isUpper = y < upperMaxRow;
    const isFloor = y >= floorStartRow;
    const isMidOrLower = y >= Math.floor(h * 0.16);
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      const p = idx * 4;
      const r = rgba[p] ?? 180;
      const g = rgba[p + 1] ?? 180;
      const b = rgba[p + 2] ?? 180;
      const yVal = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      luma[idx] = yVal;
      totalLuma += yVal;

      if (y < topBandEnd) {
        topR += r;
        topG += g;
        topB += b;
        topCount++;
      } else if (y > botBandStart) {
        botR += r;
        botG += g;
        botB += b;
        botCount++;
      }

      if (isUpper) {
        const bin = clamp(Math.floor((yVal / 256) * 64), 0, 63);
        upperHist[bin]++;
        upperCount++;
      }

      if (isMidOrLower) {
        if (x < leftColEnd) {
          leftLumaSum += yVal;
          leftCount++;
        } else if (x >= rightColStart) {
          rightLumaSum += yVal;
          rightCount++;
        }
      }

      if (isFloor) {
        if (x < leftColEnd) {
          floorLeftSum += yVal;
          floorLeftCount++;
        } else if (x >= rightColStart) {
          floorRightSum += yVal;
          floorRightCount++;
        }
        if (y < floorMidRow) {
          floorFarSum += yVal;
          floorFarCount++;
        } else {
          floorNearSum += yVal;
          floorNearCount++;
        }
      }
    }
  }

  // O(64) percentile extraction on upper-scene luminance histogram
  const percentileUpper = (frac: number): number => {
    if (upperCount <= 0) return 140;
    const target = upperCount * frac;
    let acc = 0;
    for (let i = 0; i < 64; i++) {
      acc += upperHist[i];
      if (acc >= target) {
        return ((i + 0.5) / 64) * 255;
      }
    }
    return 255;
  };

  const p50 = percentileUpper(0.5);
  const p85 = percentileUpper(0.85);
  const p96 = percentileUpper(0.96);

  // Detect concentrated bright highlights (windows, skylights, ceiling lamps) via an 8×5 spatial
  // peak-cluster grid so a large bright window ALWAYS wins cleanly over a small white picture frame!
  const hiThresh = Math.max(p85, p50 + 18);
  const GRID_COLS = 8;
  const GRID_ROWS = 5;
  const gridEnergy = new Float32Array(GRID_COLS * GRID_ROWS);
  const gridSumU = new Float32Array(GRID_COLS * GRID_ROWS);
  const gridSumV = new Float32Array(GRID_COLS * GRID_ROWS);
  const gridSumR = new Float32Array(GRID_COLS * GRID_ROWS);
  const gridSumB = new Float32Array(GRID_COLS * GRID_ROWS);
  const gridPix = new Uint32Array(GRID_COLS * GRID_ROWS);

  let hiSumW = 0;
  let hiPixels = 0;

  const denomSpan = Math.max(12, 255 - hiThresh);
  for (let y = 1; y < upperMaxRow; y++) {
    const vNorm = (y + 0.5) / h;
    const gRow = clamp(Math.floor((y / upperMaxRow) * GRID_ROWS), 0, GRID_ROWS - 1);
    const heightWeight = vNorm <= horizonY + 0.06 ? 1.3 : 0.72;
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = rowOff + x;
      const yVal = luma[idx];
      if (yVal <= hiThresh) continue;
      const p = idx * 4;
      const pr = rgba[p] ?? 240;
      const pb = rgba[p + 2] ?? 240;
      // Subtle daylight window sky boost (cool-bright panes vs warm beige walls)
      const skyBoost = pb >= 210 && pb >= pr ? 1.25 : 1.0;
      const excess = (yVal - hiThresh) / denomSpan;
      const weight = excess * excess * heightWeight * skyBoost;
      if (weight <= 1e-5) continue;
      const uNorm = (x + 0.5) / w;
      const gCol = clamp(Math.floor(uNorm * GRID_COLS), 0, GRID_COLS - 1);
      const gIdx = gRow * GRID_COLS + gCol;
      gridEnergy[gIdx] += weight;
      gridSumU[gIdx] += uNorm * weight;
      gridSumV[gIdx] += vNorm * weight;
      gridSumR[gIdx] += pr * weight;
      gridSumB[gIdx] += pb * weight;
      gridPix[gIdx]++;

      hiSumW += weight;
      hiPixels++;
    }
  }

  const meanLuma = totalLuma / Math.max(1, nPix);
  const avgTopR = topCount > 0 ? topR / topCount : 240;
  const avgTopG = topCount > 0 ? topG / topCount : 235;
  const avgTopB = topCount > 0 ? topB / topCount : 225;
  const avgBotR = botCount > 0 ? botR / botCount : 155;
  const avgBotG = botCount > 0 ? botG / botCount : 145;
  const avgBotB = botCount > 0 ? botB / botCount : 132;

  // Locate the strongest 3×3 neighborhood light-source cluster (locks onto the true window/lamp!)
  // Normalize against remaining bright headroom `(255 - p50)` so a bright window on a light cream wall still scores high!
  const headroom = Math.min(88, Math.max(34, 255 - p50));
  const dynamicRange = clamp((p96 - p50) / headroom, 0, 1);
  let hiU = 0.5;
  let hiV = 0.18;
  let highlightConfidence = 0;
  let peakR = avgTopR;
  let peakB = avgTopB;
  if (hiSumW > 1e-4 && hiPixels >= Math.max(4, Math.floor(upperCount * 0.004))) {
    let bestCol = 0;
    let bestRow = 0;
    let bestClusterEnergy = -1;
    for (let gr = 0; gr < GRID_ROWS; gr++) {
      for (let gc = 0; gc < GRID_COLS; gc++) {
        let cluster = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const nr = gr + dr;
          if (nr < 0 || nr >= GRID_ROWS) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const nc = gc + dc;
            if (nc < 0 || nc >= GRID_COLS) continue;
            const k = dr === 0 && dc === 0 ? 1.0 : 0.55;
            cluster += gridEnergy[nr * GRID_COLS + nc] * k;
          }
        }
        if (cluster > bestClusterEnergy) {
          bestClusterEnergy = cluster;
          bestCol = gc;
          bestRow = gr;
        }
      }
    }

    let cW = 0;
    let cU = 0;
    let cV = 0;
    let cR = 0;
    let cB = 0;
    let cPix = 0;
    for (let dr = -1; dr <= 1; dr++) {
      const nr = bestRow + dr;
      if (nr < 0 || nr >= GRID_ROWS) continue;
      for (let dc = -1; dc <= 1; dc++) {
        const nc = bestCol + dc;
        if (nc < 0 || nc >= GRID_COLS) continue;
        const gIdx = nr * GRID_COLS + nc;
        cW += gridEnergy[gIdx];
        cU += gridSumU[gIdx];
        cV += gridSumV[gIdx];
        cR += gridSumR[gIdx];
        cB += gridSumB[gIdx];
        cPix += gridPix[gIdx];
      }
    }
    if (cW > 1e-4) {
      hiU = cU / cW;
      hiV = cV / cW;
      peakR = cR / cW;
      peakB = cB / cW;
      // Dominance = fraction of total bright energy concentrated inside the winning window/lamp cluster
      const clusterDominance = clamp(cW / Math.max(1e-4, hiSumW), 0.2, 1.0);
      const coverageScore = clamp(cPix / Math.max(10, upperCount * 0.02), 0.2, 1.0);
      highlightConfidence = clamp(dynamicRange * (0.4 + 0.6 * clusterDominance) * coverageScore, 0, 1);
    }
  }

  // Left-right & far-near gradients (critical when window is off-screen to the side or behind camera!)
  const leftMean = leftCount > 0 ? leftLumaSum / leftCount : meanLuma;
  const rightMean = rightCount > 0 ? rightLumaSum / rightCount : meanLuma;
  const overallLrSlope = (rightMean - leftMean) / Math.max(28, meanLuma);

  const floorLeftMean = floorLeftCount > 0 ? floorLeftSum / floorLeftCount : meanLuma;
  const floorRightMean = floorRightCount > 0 ? floorRightSum / floorRightCount : meanLuma;
  const floorMean = (floorLeftMean + floorRightMean) * 0.5;
  const floorLrSlope = (floorRightMean - floorLeftMean) / Math.max(28, floorMean);

  const combinedLrSlope = clamp(overallLrSlope * 0.55 + floorLrSlope * 0.45, -1, 1);

  const floorFarMean = floorFarCount > 0 ? floorFarSum / floorFarCount : floorMean;
  const floorNearMean = floorNearCount > 0 ? floorNearSum / floorNearCount : floorMean;
  // Positive = near camera is brighter (light behind/above camera); negative = far wall is brighter (window ahead)
  const floorNearFarSlope = clamp((floorNearMean - floorFarMean) / Math.max(28, floorMean), -1, 1);

  // Fuse highlight position + luminance gradient into canonical photo light anchor (lightSourceU, lightSourceV)
  const gradU = clamp(0.5 + combinedLrSlope * 0.78, 0.08, 0.92);
  const lightSourceU = round3(
    clamp(lerp(gradU, hiU, clamp(highlightConfidence * 1.15, 0, 0.92)), 0.06, 0.94),
  );
  const maxLightV = Math.max(0.24, Math.min(0.48, floorLineY - 0.06));
  const lightSourceV = round3(
    clamp(lerp(0.16, hiV, clamp(highlightConfidence * 1.1, 0, 0.92)), 0.06, maxLightV),
  );

  // Determine whether dominant light sits on the back/side wall (-Z) vs above/behind camera (+Z)
  // Strong visible upper highlight below ceiling edge -> clearly in front of camera (back-wall window/lamp)!
  const visibleFrontLight = highlightConfidence >= 0.24 && lightSourceV >= 0.09;
  const backWallBias = visibleFrontLight
    ? clamp(0.45 + highlightConfidence * 0.65 - Math.max(0, floorNearFarSlope) * 0.5, 0.15, 1.0)
    : floorNearFarSlope > 0.06
      ? -clamp(floorNearFarSlope * 2.2, 0.2, 1.0)
      : 0.25;

  const lightDir = lightDirectionFromPhotoUv(lightSourceU, lightSourceV, floorLineY, backWallBias);

  // Harmonize light tints (subtle 32–42% room tint so Pixar dinos stay vibrant and colorful!)
  const keySrcR = hiSumW > 1e-4 && highlightConfidence > 0.25 ? peakR : avgTopR;
  const keySrcB = hiSumW > 1e-4 && highlightConfidence > 0.25 ? peakB : avgTopB;

  const warmth = round3(clamp((avgTopR - avgTopB) / 90, -1, 1));
  const keyWarmth = clamp((keySrcR - keySrcB) / 95, -1, 1);

  const hemiSkyHex = rgbToHex(
    blendTint(Math.min(255, avgTopR * 1.12), 255, 0.32),
    blendTint(Math.min(255, avgTopG * 1.12), 250, 0.32),
    blendTint(Math.min(255, avgTopB * 1.12), 240, 0.32),
  );
  const hemiGroundHex = rgbToHex(
    blendTint(avgBotR, 140, 0.42),
    blendTint(avgBotG, 138, 0.42),
    blendTint(avgBotB, 132, 0.42),
  );
  const keyHex = rgbToHex(
    blendTint(255, 255, 0.3),
    blendTint(keyWarmth >= 0 ? 242 : 248, 245, 0.5),
    blendTint(keyWarmth >= 0 ? 222 - keyWarmth * 20 : 252, 232, 0.5),
  );

  const exposure = round3(clamp(0.96 + (meanLuma / 255) * 0.24, 0.94, 1.18));
  const directness = round3(
    clamp(highlightConfidence * 0.62 + dynamicRange * 0.24 + Math.abs(combinedLrSlope) * 0.28, 0.18, 0.95),
  );

  const keyIntensity = round3(lerp(1.32, 1.88, directness));
  const hemiIntensity = round3(lerp(1.06, 0.82, directness));
  const shadowStrength = round3(lerp(0.32, 0.54, directness));
  const shadowSoftness = round3(lerp(3.4, 1.7, directness));
  const shadowTintHex = computeAmbientShadowTint(warmth, avgBotR, avgBotG, avgBotB);

  return {
    source: 'photo_scan',
    dirX: lightDir.x,
    dirY: lightDir.y,
    dirZ: lightDir.z,
    keyHex,
    keyIntensity,
    hemiSkyHex,
    hemiGroundHex,
    hemiIntensity,
    exposure,
    warmth,
    shadowStrength,
    shadowSoftness,
    shadowTintHex,
    directness,
    lightSourceU,
    lightSourceV,
  };
}

/**
 * Pure-TS Live Camera AR Frame Light Estimator (runs at ~3–4 Hz on a tiny 48×36 video frame!).
 * Transforms the camera-space luminance/highlight direction into WORLD space using the camera's
 * live 3DoF orientation basis, clamped cleanly into the upward indoor light hemisphere.
 */
export function estimateLightingFromCameraFrame(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  camBasis: CameraWorldBasis,
): EstimatedRoomLighting | null {
  const w = Math.max(8, Math.floor(width));
  const h = Math.max(8, Math.floor(height));
  const nPix = w * h;
  if (rgba.length < nPix * 4) return null;

  let totalLuma = 0;
  let topR = 0;
  let topG = 0;
  let topB = 0;
  let topCount = 0;
  let botR = 0;
  let botG = 0;
  let botB = 0;
  let botCount = 0;
  let leftSum = 0;
  let leftN = 0;
  let rightSum = 0;
  let rightN = 0;
  let topLumaSum = 0;
  let topLumaN = 0;
  let botLumaSum = 0;
  let botLumaN = 0;

  const hist = new Uint32Array(32);
  const luma = new Float32Array(nPix);

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      const p = idx * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      const yVal = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      luma[idx] = yVal;
      totalLuma += yVal;
      hist[clamp(Math.floor((yVal / 256) * 32), 0, 31)]++;

      if (y < h * 0.45) {
        topR += r;
        topG += g;
        topB += b;
        topCount++;
        topLumaSum += yVal;
        topLumaN++;
      } else if (y > h * 0.6) {
        botR += r;
        botG += g;
        botB += b;
        botCount++;
        botLumaSum += yVal;
        botLumaN++;
      }

      if (x < w * 0.4) {
        leftSum += yVal;
        leftN++;
      } else if (x >= w * 0.6) {
        rightSum += yVal;
        rightN++;
      }
    }
  }

  const meanLuma = totalLuma / nPix;
  // Ignore black/uninitialized camera frames before auto-exposure settles
  if (!Number.isFinite(meanLuma) || meanLuma < 6) return null;

  const pct = (frac: number): number => {
    const target = nPix * frac;
    let acc = 0;
    for (let i = 0; i < 32; i++) {
      acc += hist[i];
      if (acc >= target) return ((i + 0.5) / 32) * 255;
    }
    return 255;
  };
  const p50 = pct(0.5);
  const p88 = pct(0.88);
  const p96 = pct(0.96);

  const hiThresh = Math.max(p88, p50 + 24);
  const span = Math.max(12, 255 - hiThresh);
  let hiW = 0;
  let hiU = 0;
  let hiV = 0;
  for (let y = 0; y < h; y++) {
    const vNorm = (y + 0.5) / h;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const yVal = luma[rowOff + x];
      if (yVal <= hiThresh) continue;
      const ex = (yVal - hiThresh) / span;
      const weight = ex * ex * (1.25 - vNorm * 0.45);
      hiW += weight;
      hiU += ((x + 0.5) / w) * weight;
      hiV += vNorm * weight;
    }
  }

  const lrSlope = clamp(
    ((rightN > 0 ? rightSum / rightN : meanLuma) - (leftN > 0 ? leftSum / leftN : meanLuma)) /
      Math.max(26, meanLuma),
    -1,
    1,
  );
  const tbSlope = clamp(
    ((topLumaN > 0 ? topLumaSum / topLumaN : meanLuma) - (botLumaN > 0 ? botLumaSum / botLumaN : meanLuma)) /
      Math.max(26, meanLuma),
    -1,
    1,
  );

  const dynRange = clamp((p96 - p50) / 100, 0, 1);
  const hasHi = hiW > 0.35 && dynRange > 0.18;
  const peakU = hasHi ? hiU / hiW : 0.5 + lrSlope * 0.35;
  const peakV = hasHi ? hiV / hiW : 0.28 - tbSlope * 0.16;

  // Camera-local direction toward light source (+right, +up, +forward)
  const localRight = (peakU - 0.5) * 1.45 + lrSlope * 0.55;
  const localUp = clamp(0.68 + (0.45 - peakV) * 0.65 + tbSlope * 0.25, 0.25, 1.35);
  // If strong highlight is visible in front of camera, push light toward +forward; otherwise slightly overhead-behind
  const localForward = hasHi ? clamp(0.25 + dynRange * 0.55, 0.15, 0.85) : -0.18 + tbSlope * 0.35;

  // Transform camera-local light vector into world space!
  const wx = camBasis.rightX * localRight + camBasis.upX * localUp + camBasis.forwardX * localForward;
  const wy = camBasis.rightY * localRight + camBasis.upY * localUp + camBasis.forwardY * localForward;
  const wz = camBasis.rightZ * localRight + camBasis.upZ * localUp + camBasis.forwardZ * localForward;

  // Ensure light always comes from the upper indoor hemisphere (even if phone points straight down at floor)
  const worldDir = clampLightDirection(wx, Math.max(0.45, wy), wz);

  const avgTopR = topCount > 0 ? topR / topCount : 235;
  const avgTopG = topCount > 0 ? topG / topCount : 230;
  const avgTopB = topCount > 0 ? topB / topCount : 220;
  const avgBotR = botCount > 0 ? botR / botCount : 145;
  const avgBotG = botCount > 0 ? botG / botCount : 140;
  const avgBotB = botCount > 0 ? botB / botCount : 132;
  const warmth = round3(clamp((avgTopR - avgTopB) / 90, -1, 1));

  const directness = round3(
    clamp(dynRange * 0.62 + Math.abs(lrSlope) * 0.34 + (hasHi ? 0.14 : 0), 0.16, 0.9),
  );

  return {
    source: 'camera_live',
    dirX: worldDir.x,
    dirY: worldDir.y,
    dirZ: worldDir.z,
    keyHex: rgbToHex(
      255,
      blendTint(warmth >= 0 ? 243 : 249, 246, 0.5),
      blendTint(warmth >= 0 ? 224 - warmth * 18 : 252, 234, 0.5),
    ),
    keyIntensity: round3(lerp(1.32, 1.84, directness)),
    hemiSkyHex: rgbToHex(
      blendTint(Math.min(255, avgTopR * 1.12), 255, 0.3),
      blendTint(Math.min(255, avgTopG * 1.12), 250, 0.3),
      blendTint(Math.min(255, avgTopB * 1.12), 240, 0.3),
    ),
    hemiGroundHex: rgbToHex(
      blendTint(avgBotR, 140, 0.38),
      blendTint(avgBotG, 138, 0.38),
      blendTint(avgBotB, 132, 0.38),
    ),
    hemiIntensity: round3(lerp(1.08, 0.84, directness)),
    exposure: round3(clamp(0.96 + (meanLuma / 255) * 0.22, 0.94, 1.18)),
    warmth,
    shadowStrength: round3(lerp(0.32, 0.52, directness)),
    shadowSoftness: round3(lerp(3.6, 1.8, directness)),
    shadowTintHex: computeAmbientShadowTint(warmth, avgBotR, avgBotG, avgBotB),
    directness,
  };
}

/**
 * Pure-TS WebXR `XRLightEstimate` Converter (Android ARCore Chrome & compatible headsets).
 * Converts W3C `primaryLightDirection`, `primaryLightIntensity`, and L2 Spherical Harmonics
 * into clamped, vibrant, Pixar-friendly `EstimatedRoomLighting`.
 */
export function estimateLightingFromXrData(input: XrLightEstimateInput): EstimatedRoomLighting | null {
  if (
    !Number.isFinite(input.dirX) ||
    !Number.isFinite(input.dirY) ||
    !Number.isFinite(input.dirZ) ||
    !Number.isFinite(input.intensityR) ||
    !Number.isFinite(input.intensityG) ||
    !Number.isFinite(input.intensityB)
  ) {
    return null;
  }

  const rawDirLen = Math.hypot(input.dirX, input.dirY, input.dirZ);
  if (rawDirLen < 1e-4) return null;

  const worldDir = clampLightDirection(
    input.dirX,
    Math.max(0.25, input.dirY),
    input.dirZ,
    (30 * Math.PI) / 180,
    (76 * Math.PI) / 180,
  );

  const pR = Math.max(0, input.intensityR);
  const pG = Math.max(0, input.intensityG);
  const pB = Math.max(0, input.intensityB);
  const maxP = Math.max(pR, pG, pB);
  const primaryEnergy = 0.2126 * pR + 0.7152 * pG + 0.0722 * pB;

  // Normalize key light tint while keeping dinos vibrant (blend 45% real room tint with neutral daylight)
  const normR = maxP > 1e-3 ? (pR / maxP) * 255 : 255;
  const normG = maxP > 1e-3 ? (pG / maxP) * 255 : 246;
  const normB = maxP > 1e-3 ? (pB / maxP) * 255 : 232;
  const keyHex = rgbToHex(
    blendTint(normR, 255, 0.45),
    blendTint(normG, 246, 0.45),
    blendTint(normB, 234, 0.45),
  );

  // Extract ambient sky & ground bounce from SH L0 (DC: indices 0..2) and L1Y (up/down: indices 3..5)
  let ambR = 195;
  let ambG = 192;
  let ambB = 185;
  let skyBoostR = 18;
  let skyBoostG = 18;
  let skyBoostB = 20;
  let ambientEnergy = 0.45;

  const sh = input.shCoefficients;
  if (sh && sh.length >= 6) {
    const c0r = Number.isFinite(sh[0]) ? Math.max(0, sh[0]) : 0.4;
    const c0g = Number.isFinite(sh[1]) ? Math.max(0, sh[1]) : 0.4;
    const c0b = Number.isFinite(sh[2]) ? Math.max(0, sh[2]) : 0.4;
    // Scale SH L0 irradiance (c0 * 0.28209 * pi ≈ c0 * 0.886)
    const dcR = c0r * 0.886;
    const dcG = c0g * 0.886;
    const dcB = c0b * 0.886;
    ambientEnergy = Math.max(0.08, 0.2126 * dcR + 0.7152 * dcG + 0.0722 * dcB);
    const maxDc = Math.max(0.08, dcR, dcG, dcB);
    ambR = clamp((dcR / maxDc) * 225, 95, 255);
    ambG = clamp((dcG / maxDc) * 225, 95, 255);
    ambB = clamp((dcB / maxDc) * 225, 95, 255);

    const c1yR = Number.isFinite(sh[3]) ? sh[3] : 0;
    const c1yG = Number.isFinite(sh[4]) ? sh[4] : 0;
    const c1yB = Number.isFinite(sh[5]) ? sh[5] : 0;
    skyBoostR = clamp((c1yR / maxDc) * 45, -35, 45);
    skyBoostG = clamp((c1yG / maxDc) * 45, -35, 45);
    skyBoostB = clamp((c1yB / maxDc) * 45, -35, 45);
  }

  const hemiSkyHex = rgbToHex(
    blendTint(clamp(ambR + skyBoostR, 120, 255), 255, 0.35),
    blendTint(clamp(ambG + skyBoostG, 120, 255), 250, 0.35),
    blendTint(clamp(ambB + skyBoostB, 120, 255), 240, 0.35),
  );
  const hemiGroundHex = rgbToHex(
    blendTint(clamp(ambR * 0.68 - skyBoostR * 0.5, 65, 210), 136, 0.42),
    blendTint(clamp(ambG * 0.68 - skyBoostG * 0.5, 65, 210), 134, 0.42),
    blendTint(clamp(ambB * 0.68 - skyBoostB * 0.5, 65, 210), 128, 0.42),
  );

  // Directness = ratio of primary directional light energy to total light energy
  const totalEnergy = primaryEnergy + ambientEnergy;
  const directness = round3(
    totalEnergy > 1e-3 ? clamp((primaryEnergy / totalEnergy) * 1.15, 0.18, 0.94) : 0.48,
  );
  const warmth = round3(clamp((normR - normB) / 110, -1, 1));
  const exposure = round3(clamp(0.95 + Math.min(1.4, totalEnergy) * 0.16, 0.94, 1.18));

  return {
    source: 'webxr_probe',
    dirX: worldDir.x,
    dirY: worldDir.y,
    dirZ: worldDir.z,
    keyHex,
    keyIntensity: round3(lerp(1.28, 1.9, directness)),
    hemiSkyHex,
    hemiGroundHex,
    hemiIntensity: round3(lerp(1.12, 0.82, directness)),
    exposure,
    warmth,
    shadowStrength: round3(lerp(0.3, 0.54, directness)),
    shadowSoftness: round3(lerp(3.6, 1.7, directness)),
    shadowTintHex: computeAmbientShadowTint(warmth, ambR * 0.65, ambG * 0.65, ambB * 0.65),
    directness,
  };
}

/**
 * Zero-GC stateful exponential smoother for live Camera AR & WebXR light estimation.
 * Eliminates shadow jitter when hands shake or cameras pan briefly past dark furniture,
 * while smoothly adapting when the user walks near a bright window or turns on a lamp!
 */
export class RoomLightSmoother {
  private current: EstimatedRoomLighting;
  private initialized = false;

  constructor(initial: EstimatedRoomLighting = DEFAULT_AR_FALLBACK_LIGHTING) {
    this.current = { ...initial };
  }

  public reset(initial: EstimatedRoomLighting = DEFAULT_AR_FALLBACK_LIGHTING): void {
    this.current = { ...initial };
    this.initialized = false;
  }

  public getCurrent(): EstimatedRoomLighting {
    return this.current;
  }

  public update(sample: EstimatedRoomLighting, dtSec: number): EstimatedRoomLighting {
    if (!this.initialized) {
      this.current = { ...sample };
      this.initialized = true;
      return this.current;
    }

    const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0.016, 0, 1.0);
    // Higher directional confidence adapts faster; low-confidence uniform floor views drift very slowly
    const rate = sample.source === 'webxr_probe' ? 3.2 : lerp(0.45, 1.65, clamp(sample.directness, 0, 1));
    const alpha = 1 - Math.exp(-dt * rate);

    const nextDir = clampLightDirection(
      lerp(this.current.dirX, sample.dirX, alpha),
      lerp(this.current.dirY, sample.dirY, alpha),
      lerp(this.current.dirZ, sample.dirZ, alpha),
    );

    this.current.source = sample.source;
    this.current.dirX = nextDir.x;
    this.current.dirY = nextDir.y;
    this.current.dirZ = nextDir.z;
    this.current.keyHex = lerpHexColor(this.current.keyHex, sample.keyHex, alpha);
    this.current.keyIntensity = round3(lerp(this.current.keyIntensity, sample.keyIntensity, alpha));
    this.current.hemiSkyHex = lerpHexColor(this.current.hemiSkyHex, sample.hemiSkyHex, alpha);
    this.current.hemiGroundHex = lerpHexColor(this.current.hemiGroundHex, sample.hemiGroundHex, alpha);
    this.current.hemiIntensity = round3(lerp(this.current.hemiIntensity, sample.hemiIntensity, alpha));
    this.current.exposure = round3(lerp(this.current.exposure, sample.exposure, alpha));
    this.current.warmth = round3(lerp(this.current.warmth, sample.warmth, alpha));
    this.current.shadowStrength = round3(lerp(this.current.shadowStrength, sample.shadowStrength, alpha));
    this.current.shadowSoftness = round3(lerp(this.current.shadowSoftness, sample.shadowSoftness, alpha));
    this.current.shadowTintHex = lerpHexColor(this.current.shadowTintHex, sample.shadowTintHex, alpha);
    this.current.directness = round3(lerp(this.current.directness, sample.directness, alpha));
    return this.current;
  }
}
