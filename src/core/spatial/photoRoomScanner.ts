/**
 * Pure TypeScript Photo Room Scanner & Perspective Playroom Geometry Engine.
 * Zero Three.js or DOM imports so it stays 100% unit-testable in Vitest and Godot-portable.
 *
 * Turns a single room photo (uploaded or captured on a tablet/phone) into a perspective-matched
 * 3D `RoomPlayArea` with walkable floor bounds, hoppable couches/tables, under-table HideoutSpots,
 * high Pterodactyl roosts, wall-cling surfaces, and ambient room lighting — allowing kids with
 * small hands to lay their tablet flat on a table and play comfortably with both hands!
 */

import {
  analyzePhotoLighting,
  clampLightDirection,
  computeAmbientShadowTint,
  lightDirectionFromPhotoUv,
  type EstimatedRoomLighting,
} from './lightEstimation.ts';
import {
  buildBlockedGridFromMask,
  createDefaultPlaypen,
  rebuildHopSurfaces,
  type HighRoostSpot,
  type RectObstacle,
  type RoomPlayArea,
  type WallClingSpot,
  type WallPlaneBound,
} from '../navigation/roomGraph.ts';

export type PhotoZoneKind = 'couch' | 'table' | 'shelf';

export interface PhotoRoomZone {
  id: string;
  kind: PhotoZoneKind;
  label: string;
  /** Normalized image coordinates in [0..1], origin top-left (u: left->right, v: top->bottom). */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** True for tables/desks with open space underneath for Under-Table Peek-a-Boo! */
  openUnderneath?: boolean;
}

export interface PhotoRoomLighting {
  /** Ambient ceiling/window sky hemisphere tint (0xRRGGBB). */
  hemiSkyHex: number;
  /** Ambient floor bounce hemisphere tint (0xRRGGBB). */
  hemiGroundHex: number;
  /** Key directional light tint (0xRRGGBB). */
  keyHex: number;
  /** Suggested renderer exposure multiplier (~0.92..1.18). */
  exposure: number;
  /** Warmth indicator [-1 cool .. +1 warm]. */
  warmth: number;
  /** Unit world light direction pointing FROM floor TOWARD dominant room light source (camera looks -Z). */
  lightDirX: number;
  lightDirY: number;
  lightDirZ: number;
  /** Normalized photo anchor [0..1] of the dominant light source (e.g. window/lamp) for interactive tweaking. */
  lightSourceU: number;
  lightSourceV: number;
  /** Key directional light intensity multiplier (~1.05..1.72). */
  keyIntensity: number;
  /** Hemisphere ambient intensity (~1.02..1.40). */
  hemiIntensity: number;
  /** AR shadow catcher opacity (0.18..0.46). */
  shadowStrength: number;
  /** PCF shadow penumbra blur radius (1.8..4.8). */
  shadowSoftness: number;
  /** Ambient-harmonized shadow tint (0xRRGGBB). */
  shadowTintHex: number;
  /** Directional focus confidence [0..1]. */
  directness: number;
}

export interface PhotoRoomCalibration {
  imageWidth: number;
  imageHeight: number;
  /** Normalized image Y of the camera horizon line (0.18..0.58). */
  horizonY: number;
  /** Normalized image Y where the back wall meets the floor (horizonY + 0.06 .. 0.84). */
  floorLineY: number;
  /** Virtual camera eye height above floor in meters (controls dino scale in the room, 0.82..1.65). */
  cameraHeightM: number;
  /** Canonical vertical field of view of the source photo in degrees (38..66). */
  cameraFovDeg: number;
  /** Normalized photo U coordinate of the Cozy Floor Nest (0.15..0.85). */
  nestU: number;
  /** Normalized photo V coordinate of the Cozy Floor Nest (floorLineY..0.92). */
  nestV: number;
  /** Detected or parent-adjusted furniture zones (couches, tables, high shelves). */
  zones: PhotoRoomZone[];
  /** Estimated room ambient lighting tint extracted from the photo. */
  lighting: PhotoRoomLighting;
}

export interface PhotoCameraParams {
  /** Exact Three.js PerspectiveCamera vertical FOV (degrees) to stay pixel-locked under object-fit: cover. */
  fovYDeg: number;
  /** Camera X-axis pitch in radians (negative = looking gently downward toward the floor). */
  pitchRad: number;
  /** Camera position in world space (meters). */
  camX: number;
  camY: number;
  camZ: number;
  /** Visible normalized photo crop window [uMin..uMax] x [vMin..vMax] inside the viewport. */
  visibleU0: number;
  visibleU1: number;
  visibleV0: number;
  visibleV1: number;
}

export interface PhotoRoomBuildResult {
  playArea: RoomPlayArea;
  nestPos: { x: number; y: number; z: number };
  /** Floor corner bounds in world XZ for perspective wireframe & wall visuals. */
  floorQuad: {
    nearZ: number;
    farZ: number;
    nearHalfW: number;
    farHalfW: number;
  };
}

export const DEFAULT_PHOTO_LIGHTING: PhotoRoomLighting = (() => {
  const dir = lightDirectionFromPhotoUv(0.72, 0.22, 0.56, 0.85);
  return {
    hemiSkyHex: 0xfffaf0,
    hemiGroundHex: 0x8d887e,
    keyHex: 0xfff3de,
    exposure: 1.08,
    warmth: 0.15,
    lightDirX: dir.x,
    lightDirY: dir.y,
    lightDirZ: dir.z,
    lightSourceU: 0.72,
    lightSourceV: 0.22,
    keyIntensity: 1.65,
    hemiIntensity: 0.94,
    shadowStrength: 0.44,
    shadowSoftness: 2.5,
    shadowTintHex: 0x121722,
    directness: 0.58,
  };
})();

/** Converts a calibrated `PhotoRoomLighting` payload directly into `EstimatedRoomLighting` for `SceneLightingRig`. */
export function photoLightingToEstimatedRoomLighting(lit: PhotoRoomLighting): EstimatedRoomLighting {
  const dir = clampLightDirection(lit.lightDirX, lit.lightDirY, lit.lightDirZ);
  return {
    source: 'photo_scan',
    dirX: dir.x,
    dirY: dir.y,
    dirZ: dir.z,
    keyHex: lit.keyHex,
    keyIntensity: lit.keyIntensity,
    hemiSkyHex: lit.hemiSkyHex,
    hemiGroundHex: lit.hemiGroundHex,
    hemiIntensity: lit.hemiIntensity,
    exposure: lit.exposure,
    warmth: lit.warmth,
    shadowStrength: lit.shadowStrength,
    shadowSoftness: lit.shadowSoftness,
    shadowTintHex: lit.shadowTintHex,
    directness: lit.directness,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/**
 * Returns canonical sanitized calibration parameters, guaranteeing finite, well-ordered geometry.
 */
export function sanitizePhotoCalibration(cal: PhotoRoomCalibration): PhotoRoomCalibration {
  const imageWidth = Math.max(64, Math.round(Number.isFinite(cal.imageWidth) ? cal.imageWidth : 1280));
  const imageHeight = Math.max(64, Math.round(Number.isFinite(cal.imageHeight) ? cal.imageHeight : 720));
  const horizonY = round3(clamp(Number.isFinite(cal.horizonY) ? cal.horizonY : 0.36, 0.16, 0.58));
  const floorLineY = round3(
    clamp(Number.isFinite(cal.floorLineY) ? cal.floorLineY : horizonY + 0.18, horizonY + 0.06, 0.84),
  );
  const cameraHeightM = round3(
    clamp(Number.isFinite(cal.cameraHeightM) ? cal.cameraHeightM : 1.15, 0.78, 1.7),
  );
  const cameraFovDeg = round3(
    clamp(Number.isFinite(cal.cameraFovDeg) ? cal.cameraFovDeg : imageWidth >= imageHeight ? 48 : 56, 36, 68),
  );
  const nestU = round3(clamp(Number.isFinite(cal.nestU) ? cal.nestU : 0.5, 0.14, 0.86));
  const nestV = round3(
    clamp(
      Number.isFinite(cal.nestV) ? cal.nestV : Math.min(0.86, floorLineY + 0.24),
      floorLineY + 0.04,
      0.92,
    ),
  );

  const zones: PhotoRoomZone[] = [];
  if (Array.isArray(cal.zones)) {
    for (let i = 0; i < cal.zones.length && zones.length < 12; i++) {
      const z = cal.zones[i];
      if (!z || (z.kind !== 'couch' && z.kind !== 'table' && z.kind !== 'shelf')) continue;
      const u0 = round3(clamp(Math.min(z.u0, z.u1), 0.02, 0.94));
      const u1 = round3(clamp(Math.max(z.u0, z.u1), u0 + 0.05, 0.98));
      const v0 = round3(clamp(Math.min(z.v0, z.v1), 0.05, 0.92));
      const v1 = round3(clamp(Math.max(z.v0, z.v1), v0 + 0.04, 0.96));
      zones.push({
        id:
          typeof z.id === 'string' && z.id.trim().length > 0 ? z.id.slice(0, 32) : `photo_${z.kind}_${i + 1}`,
        kind: z.kind,
        label:
          typeof z.label === 'string' && z.label.trim().length > 0
            ? z.label.slice(0, 24)
            : z.kind === 'table'
              ? 'table'
              : z.kind === 'shelf'
                ? 'shelf'
                : 'couch',
        u0,
        v0,
        u1,
        v1,
        openUnderneath: z.kind === 'table' ? (z.openUnderneath ?? true) : false,
      });
    }
  }

  const lit = (cal.lighting ?? DEFAULT_PHOTO_LIGHTING) as Partial<PhotoRoomLighting>;
  const warmth = round3(clamp(Number.isFinite(lit.warmth) ? lit.warmth! : 0.15, -1, 1));
  const lightSourceU = round3(
    clamp(
      Number.isFinite(lit.lightSourceU) ? lit.lightSourceU! : DEFAULT_PHOTO_LIGHTING.lightSourceU,
      0.04,
      0.96,
    ),
  );
  const maxLightV = Math.max(0.24, Math.min(0.54, floorLineY - 0.04));
  const lightSourceV = round3(
    clamp(
      Number.isFinite(lit.lightSourceV) ? lit.lightSourceV! : DEFAULT_PHOTO_LIGHTING.lightSourceV,
      0.04,
      maxLightV,
    ),
  );
  const hasExplicitDir =
    Number.isFinite(lit.lightDirX) && Number.isFinite(lit.lightDirY) && Number.isFinite(lit.lightDirZ);
  const cleanDir = hasExplicitDir
    ? clampLightDirection(lit.lightDirX!, lit.lightDirY!, lit.lightDirZ!)
    : lightDirectionFromPhotoUv(lightSourceU, lightSourceV, floorLineY, 0.85);
  const directness = round3(
    clamp(Number.isFinite(lit.directness) ? lit.directness! : DEFAULT_PHOTO_LIGHTING.directness, 0.12, 0.96),
  );
  const lighting: PhotoRoomLighting = {
    hemiSkyHex: Number.isFinite(lit.hemiSkyHex)
      ? lit.hemiSkyHex! & 0xffffff
      : DEFAULT_PHOTO_LIGHTING.hemiSkyHex,
    hemiGroundHex: Number.isFinite(lit.hemiGroundHex)
      ? lit.hemiGroundHex! & 0xffffff
      : DEFAULT_PHOTO_LIGHTING.hemiGroundHex,
    keyHex: Number.isFinite(lit.keyHex) ? lit.keyHex! & 0xffffff : DEFAULT_PHOTO_LIGHTING.keyHex,
    exposure: round3(clamp(Number.isFinite(lit.exposure) ? lit.exposure! : 1.08, 0.9, 1.22)),
    warmth,
    lightDirX: cleanDir.x,
    lightDirY: cleanDir.y,
    lightDirZ: cleanDir.z,
    lightSourceU,
    lightSourceV,
    keyIntensity: round3(
      clamp(
        Number.isFinite(lit.keyIntensity) ? lit.keyIntensity! : DEFAULT_PHOTO_LIGHTING.keyIntensity,
        0.9,
        2.05,
      ),
    ),
    hemiIntensity: round3(
      clamp(
        Number.isFinite(lit.hemiIntensity) ? lit.hemiIntensity! : DEFAULT_PHOTO_LIGHTING.hemiIntensity,
        0.72,
        1.5,
      ),
    ),
    shadowStrength: round3(
      clamp(
        Number.isFinite(lit.shadowStrength) ? lit.shadowStrength! : DEFAULT_PHOTO_LIGHTING.shadowStrength,
        0.18,
        0.58,
      ),
    ),
    shadowSoftness: round3(
      clamp(
        Number.isFinite(lit.shadowSoftness) ? lit.shadowSoftness! : DEFAULT_PHOTO_LIGHTING.shadowSoftness,
        1.6,
        5.0,
      ),
    ),
    shadowTintHex: Number.isFinite(lit.shadowTintHex)
      ? lit.shadowTintHex! & 0xffffff
      : computeAmbientShadowTint(warmth),
    directness,
  };

  return {
    imageWidth,
    imageHeight,
    horizonY,
    floorLineY,
    cameraHeightM,
    cameraFovDeg,
    nestU,
    nestV,
    zones,
    lighting,
  };
}

/**
 * Computes exact pinhole camera vertical FOV & pitch so the 3D scene stays pixel-locked
 * to a full-bleed `object-fit: cover` room photo across ANY tablet, phone, or desktop aspect ratio!
 */
export function computePhotoCameraParams(
  cal: PhotoRoomCalibration,
  viewportW: number,
  viewportH: number,
): PhotoCameraParams {
  const safeW = Math.max(1, viewportW);
  const safeH = Math.max(1, viewportH);
  const imgAspect = Math.max(0.25, cal.imageWidth / Math.max(1, cal.imageHeight));
  const viewAspect = safeW / safeH;

  const photoFovRad = (cal.cameraFovDeg * Math.PI) / 180;
  const photoTanHalfY = Math.tan(photoFovRad * 0.5);

  // Pitch camera around X so the ray through v = horizonY is strictly horizontal (world dy = 0)
  const pitchRad = Math.atan((2 * cal.horizonY - 1) * photoTanHalfY);

  let fovYDeg = cal.cameraFovDeg;
  let visibleU0 = 0;
  let visibleU1 = 1;
  let visibleV0 = 0;
  let visibleV1 = 1;

  if (viewAspect >= imgAspect) {
    // Viewport is wider than photo: cover fits width, crops top & bottom symmetrically
    const visibleFracV = imgAspect / viewAspect;
    const camTanHalfY = photoTanHalfY * visibleFracV;
    fovYDeg = (2 * Math.atan(camTanHalfY) * 180) / Math.PI;
    const cropV = (1 - visibleFracV) * 0.5;
    visibleV0 = cropV;
    visibleV1 = 1 - cropV;
  } else {
    // Viewport is taller than photo: cover fits height, crops left & right symmetrically
    const visibleFracU = viewAspect / imgAspect;
    const cropU = (1 - visibleFracU) * 0.5;
    visibleU0 = cropU;
    visibleU1 = 1 - cropU;
  }

  return {
    fovYDeg,
    pitchRad,
    camX: 0,
    camY: cal.cameraHeightM,
    camZ: 0,
    visibleU0,
    visibleU1,
    visibleV0,
    visibleV1,
  };
}

/**
 * Unprojects a normalized photo pixel `(u, v)` into a unit world-space ray originating at `(0, cameraHeightM, 0)`.
 */
export function photoUvToWorldRay(
  cal: PhotoRoomCalibration,
  u: number,
  v: number,
): { dx: number; dy: number; dz: number } {
  const imgAspect = Math.max(0.25, cal.imageWidth / Math.max(1, cal.imageHeight));
  const tanHalfY = Math.tan(((cal.cameraFovDeg * Math.PI) / 180) * 0.5);
  const tanHalfX = tanHalfY * imgAspect;
  const pitchRad = Math.atan((2 * cal.horizonY - 1) * tanHalfY);

  const ndcX = u * 2 - 1;
  const ndcY = 1 - v * 2;

  const cx = ndcX * tanHalfX;
  const cy = ndcY * tanHalfY;
  const cz = -1;

  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);

  const wx = cx;
  const wy = cy * cosP - cz * sinP;
  const wz = cy * sinP + cz * cosP;
  const len = Math.hypot(wx, wy, wz) || 1;
  return { dx: wx / len, dy: wy / len, dz: wz / len };
}

/**
 * Intersects a photo pixel `(u, v)` with the horizontal plane `y = planeY` (default floor `y = 0`).
 * Returns `null` if the pixel lies on or above the horizon.
 */
export function photoUvToFloorXZ(
  cal: PhotoRoomCalibration,
  u: number,
  v: number,
  planeY = 0,
  maxDist = 5.5,
): { x: number; z: number } | null {
  const ray = photoUvToWorldRay(cal, u, v);
  if (ray.dy >= -0.015) return null;
  const t = (planeY - cal.cameraHeightM) / ray.dy;
  if (!Number.isFinite(t) || t <= 0.15) return null;
  const x = ray.dx * t;
  const z = ray.dz * t;
  const dist = Math.hypot(x, z);
  if (dist > maxDist) {
    const s = maxDist / dist;
    return { x: x * s, z: z * s };
  }
  return { x, z };
}

/**
 * Projects a 3D world point `(wx, wy, wz)` back into normalized photo coordinates `(u, v)`.
 * Exact mathematical inverse of `photoUvToWorldRay`.
 */
export function worldToPhotoUv(
  cal: PhotoRoomCalibration,
  wx: number,
  wy: number,
  wz: number,
): { u: number; v: number; inFront: boolean } {
  const imgAspect = Math.max(0.25, cal.imageWidth / Math.max(1, cal.imageHeight));
  const tanHalfY = Math.tan(((cal.cameraFovDeg * Math.PI) / 180) * 0.5);
  const tanHalfX = tanHalfY * imgAspect;
  const pitchRad = Math.atan((2 * cal.horizonY - 1) * tanHalfY);

  const dx = wx;
  const dy = wy - cal.cameraHeightM;
  const dz = wz;

  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);

  const cx = dx;
  const cy = dy * cosP + dz * sinP;
  const cz = -dy * sinP + dz * cosP;

  if (cz >= -0.02) {
    return { u: 0.5, v: 0.5, inFront: false };
  }
  const ndcX = cx / (-cz * tanHalfX);
  const ndcY = cy / (-cz * tanHalfY);
  return {
    u: (ndcX + 1) * 0.5,
    v: (1 - ndcY) * 0.5,
    inFront: true,
  };
}

/**
 * Estimates a furniture zone's physical height in meters using pinhole perspective geometry
 * from its base pixel `v1` and top pixel `v0` relative to `horizonY` & `cameraHeightM`.
 */
export function estimatePhotoZoneHeightM(
  cal: PhotoRoomCalibration,
  zone: PhotoRoomZone,
  backWallZ: number,
): number {
  const uMid = (zone.u0 + zone.u1) * 0.5;
  if (zone.kind === 'shelf') {
    const rayTop = photoUvToWorldRay(cal, uMid, zone.v0);
    if (rayTop.dz >= -0.05) return 1.35;
    const t = backWallZ / rayTop.dz;
    const y = cal.cameraHeightM + rayTop.dy * t;
    return round3(clamp(Number.isFinite(y) ? y : 1.35, 0.82, 2.05));
  }

  const basePt = photoUvToFloorXZ(cal, uMid, Math.max(cal.floorLineY, zone.v1), 0, 5.2);
  const targetZ = basePt ? basePt.z : backWallZ + 0.5;
  const rayTop = photoUvToWorldRay(cal, uMid, zone.v0);
  if (rayTop.dz >= -0.05) return zone.kind === 'table' ? 0.48 : 0.44;
  const t = targetZ / rayTop.dz;
  const rawH = cal.cameraHeightM + rayTop.dy * t;
  if (zone.kind === 'table') {
    return round3(clamp(Number.isFinite(rawH) ? rawH : 0.48, 0.38, 0.72));
  }
  return round3(clamp(Number.isFinite(rawH) ? rawH : 0.44, 0.32, 0.58));
}

/**
 * Pure-TS client-side Computer Vision Room Photo Scanner.
 * Runs in < 25 ms on a downsampled RGBA pixel buffer (recommended ~160x120) with zero external APIs!
 *
 * Extracts:
 * 1. Horizon line (`horizonY`) via diagonal perspective vanishing-point convergence + vertical contrast
 * 2. Back-wall / floor boundary (`floorLineY`) via horizontal edge strength + bottom-center floor segmentation
 * 3. Couches (`couch`), open-underneath tables (`table`), and high shelves (`shelf`)
 * 4. Ambient ceiling/floor/key lighting tint so 3D dinosaurs harmonize with the room photo
 */
export function analyzeRoomPhoto(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  sourceWidth = width,
  sourceHeight = height,
): PhotoRoomCalibration {
  const w = Math.max(8, Math.floor(width));
  const h = Math.max(8, Math.floor(height));
  const nPix = w * h;

  const luma = new Float32Array(nPix);
  const rArr = new Float32Array(nPix);
  const gArr = new Float32Array(nPix);
  const bArr = new Float32Array(nPix);

  // 1. Extract normalized RGB + Rec.709 luminance for floor segmentation & edge detection
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      const p = idx * 4;
      const r = rgba[p] ?? 180;
      const g = rgba[p + 1] ?? 180;
      const b = rgba[p + 2] ?? 180;
      rArr[idx] = r;
      gArr[idx] = g;
      bArr[idx] = b;
      luma[idx] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
  }

  // 2. Sobel gradients & horizontal/diagonal line accumulation
  const gxArr = new Float32Array(nPix);
  const gyArr = new Float32Array(nPix);
  const gradMag = new Float32Array(nPix);
  const rowHorizEnergy = new Float32Array(h);
  const rowVpVotes = new Float32Array(h);

  const cxMid = w * 0.5;
  for (let y = 1; y < h - 1; y++) {
    const r0 = (y - 1) * w;
    const r1 = y * w;
    const r2 = (y + 1) * w;
    let hEnergy = 0;
    for (let x = 1; x < w - 1; x++) {
      const gx =
        -luma[r0 + x - 1] +
        luma[r0 + x + 1] -
        2 * luma[r1 + x - 1] +
        2 * luma[r1 + x + 1] -
        luma[r2 + x - 1] +
        luma[r2 + x + 1];
      const gy =
        -luma[r0 + x - 1] -
        2 * luma[r0 + x] -
        luma[r0 + x + 1] +
        luma[r2 + x - 1] +
        2 * luma[r2 + x] +
        luma[r2 + x + 1];
      const idx = r1 + x;
      gxArr[idx] = gx;
      gyArr[idx] = gy;
      const mag = Math.hypot(gx, gy);
      gradMag[idx] = mag;

      const absGx = Math.abs(gx);
      const absGy = Math.abs(gy);
      if (absGy > absGx * 1.7 && mag > 36) {
        hEnergy += mag;
      }

      // Perspective diagonal edges (baseboards, rugs, side walls, furniture sides) vote for horizon Y
      // Tangent direction along edge is (-gy, gx); project line toward horizontal center x = cxMid
      if (mag > 48 && absGx > 14 && absGy > 14) {
        const ratio = absGx / (absGy + 1e-4);
        if (ratio > 0.25 && ratio < 3.6) {
          // Edge tangent vector: tx = -gy, ty = gx
          const tx = -gy;
          const ty = gx;
          if (Math.abs(tx) > 8) {
            const vpY = y + ((cxMid - x) * ty) / tx;
            const vpRow = Math.round(vpY);
            if (vpRow >= Math.floor(h * 0.18) && vpRow <= Math.floor(h * 0.56)) {
              const weight = Math.min(250, mag) * (y > h * 0.45 ? 1.35 : 0.75);
              rowVpVotes[vpRow] += weight;
              if (vpRow > 0) rowVpVotes[vpRow - 1] += weight * 0.5;
              if (vpRow + 1 < h) rowVpVotes[vpRow + 1] += weight * 0.5;
            }
          }
        }
      }
    }
    rowHorizEnergy[y] = hEnergy / Math.max(1, w);
  }

  // 3. Bottom-center floor color model & floor segmentation mask
  const seedX0 = Math.floor(w * 0.22);
  const seedX1 = Math.ceil(w * 0.78);
  const seedY0 = Math.floor(h * 0.78);
  const seedY1 = Math.min(h - 1, Math.floor(h * 0.96));

  let fR = 0;
  let fG = 0;
  let fB = 0;
  let fCount = 0;
  for (let y = seedY0; y <= seedY1; y++) {
    for (let x = seedX0; x < seedX1; x++) {
      const idx = y * w + x;
      fR += rArr[idx];
      fG += gArr[idx];
      fB += bArr[idx];
      fCount++;
    }
  }
  if (fCount > 0) {
    fR /= fCount;
    fG /= fCount;
    fB /= fCount;
  }

  // Compute floor color spread so textured carpets/hardwood planks get generous tolerance while
  // sharp furniture boundaries stay crisp
  let varSum = 0;
  for (let y = seedY0; y <= seedY1; y++) {
    for (let x = seedX0; x < seedX1; x++) {
      const idx = y * w + x;
      const d = Math.hypot(rArr[idx] - fR, gArr[idx] - fG, bArr[idx] - fB);
      varSum += d;
    }
  }
  const avgSpread = fCount > 0 ? varSum / fCount : 24;
  const floorColorThresh = clamp(avgSpread * 2.35 + 24, 34, 88);

  const floorMask = new Uint8Array(nPix);
  const floorFracByRow = new Float32Array(h);

  for (let y = h - 1; y >= Math.floor(h * 0.34); y--) {
    let rowFloorCount = 0;
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const colorDist = Math.hypot(rArr[idx] - fR, gArr[idx] - fG, bArr[idx] - fB);
      const lowEdge = gradMag[idx] < 95;
      // Slight tolerance boost if pixel below is already floor (vertical continuity)
      const belowIsFloor = y < h - 1 && floorMask[(y + 1) * w + x] === 1;
      const thresh = belowIsFloor ? floorColorThresh * 1.12 : floorColorThresh * 0.92;
      if (colorDist <= thresh && (lowEdge || belowIsFloor)) {
        floorMask[idx] = 1;
        rowFloorCount++;
      }
    }
    floorFracByRow[y] = rowFloorCount / w;
  }

  // 4. Locate back-wall floor boundary (`floorLineY`) where floor coverage drops sharply upward
  let bestFloorRow = Math.round(h * 0.58);
  let bestFloorScore = -1;
  const minFloorRow = Math.floor(h * 0.38);
  const maxFloorRow = Math.floor(h * 0.78);
  for (let y = minFloorRow; y <= maxFloorRow; y++) {
    // Compare average floor density below row y vs above row y
    let belowFrac = 0;
    let belowN = 0;
    for (let dy = 1; dy <= 6 && y + dy < h; dy++) {
      belowFrac += floorFracByRow[y + dy];
      belowN++;
    }
    let aboveFrac = 0;
    let aboveN = 0;
    for (let dy = 1; dy <= 6 && y - dy >= 0; dy++) {
      aboveFrac += floorFracByRow[y - dy];
      aboveN++;
    }
    const drop = (belowN > 0 ? belowFrac / belowN : 0) - (aboveN > 0 ? aboveFrac / aboveN : 0);
    const edgeBoost = Math.min(1.5, rowHorizEnergy[y] / 42);
    // Gentle Gaussian prior around typical room photo floor line (~0.56 of image height)
    const vNorm = y / h;
    const prior = Math.exp(-((vNorm - 0.56) * (vNorm - 0.56)) / (2 * 0.14 * 0.14));
    const score = Math.max(0, drop) * 2.2 + edgeBoost * 0.55 + prior * 0.35;
    if (score > bestFloorScore) {
      bestFloorScore = score;
      bestFloorRow = y;
    }
  }
  const floorLineY = round3(clamp(bestFloorRow / h, 0.4, 0.76));

  // 5. Locate Horizon Line (`horizonY`) above `floorLineY` using vanishing-point votes + subtle prior
  const minHorRow = Math.floor(h * 0.18);
  const maxHorRow = Math.min(Math.floor(h * 0.54), Math.floor(bestFloorRow - h * 0.08));
  let bestHorRow = Math.round(Math.max(minHorRow, Math.min(maxHorRow, bestFloorRow - h * 0.18)));
  let bestHorScore = -1;
  let maxVpVote = 1;
  for (let y = minHorRow; y <= maxHorRow; y++) {
    if (rowVpVotes[y] > maxVpVote) maxVpVote = rowVpVotes[y];
  }
  for (let y = minHorRow; y <= maxHorRow; y++) {
    const vNorm = y / h;
    const vpNorm = rowVpVotes[y] / maxVpVote;
    const targetV = clamp(floorLineY - 0.18, 0.24, 0.46);
    const prior = Math.exp(-((vNorm - targetV) * (vNorm - targetV)) / (2 * 0.1 * 0.1));
    const score = vpNorm * 0.65 + prior * 0.55;
    if (score > bestHorScore) {
      bestHorScore = score;
      bestHorRow = y;
    }
  }
  const horizonY = round3(clamp(bestHorRow / h, 0.18, Math.min(0.52, floorLineY - 0.08)));

  // 6. Detect Furniture Zones (Couches / Tables) along & protruding into the floor band
  const zones: PhotoRoomZone[] = [];
  const colFurnTop = new Int16Array(w).fill(-1);
  const colFurnBot = new Int16Array(w).fill(-1);
  const colUnderGap = new Uint8Array(w);

  const searchTopY = Math.max(2, Math.floor(h * (horizonY - 0.02)));
  const searchBotY = Math.min(h - 3, Math.floor(h * Math.min(0.86, floorLineY + 0.18)));

  for (let x = 2; x < w - 2; x++) {
    // Walk UPWARD from the bottom of the search band to find where floor meets a solid foreground object
    let botY = -1;
    for (let y = searchBotY; y >= Math.floor(h * (floorLineY - 0.06)); y--) {
      const idx = y * w + x;
      if (floorMask[idx] === 0) {
        // Confirm at least 3 consecutive non-floor pixels so floor specks don't trigger
        if (y >= 3 && floorMask[(y - 1) * w + x] === 0 && floorMask[(y - 2) * w + x] === 0) {
          botY = y;
          break;
        }
      }
    }
    if (botY < 0) continue;

    // Look upward from botY for a strong horizontal top edge (sofa seat/back or tabletop)
    let bestTopY = -1;
    let bestTopEdge = 28;
    const minObjH = Math.max(4, Math.floor(h * 0.055));
    const maxObjH = Math.floor(h * 0.34);
    const topLimit = Math.max(searchTopY, botY - maxObjH);
    for (let y = botY - minObjH; y >= topLimit; y--) {
      const idx = y * w + x;
      const hEdge = Math.abs(gyArr[idx]) - Math.abs(gxArr[idx]) * 0.45;
      if (hEdge > bestTopEdge) {
        bestTopEdge = hEdge;
        bestTopY = y;
      }
    }

    if (bestTopY >= 0 && botY - bestTopY >= minObjH) {
      colFurnTop[x] = bestTopY;
      colFurnBot[x] = botY;

      // Check for open-underneath table signature: lower 35% of the object has darker shadow OR
      // floor-matching pixels underneath a horizontal tabletop slab!
      const slabH = botY - bestTopY;
      const underY0 = Math.min(botY - 1, bestTopY + Math.floor(slabH * 0.58));
      let underFloorOrShadow = 0;
      let underCount = 0;
      let upperLuma = 0;
      let upperCount = 0;
      for (let y = bestTopY; y < underY0; y++) {
        upperLuma += luma[y * w + x];
        upperCount++;
      }
      const avgUpperLuma = upperCount > 0 ? upperLuma / upperCount : 120;
      for (let y = underY0; y <= botY; y++) {
        const idx = y * w + x;
        const cDist = Math.hypot(rArr[idx] - fR, gArr[idx] - fG, bArr[idx] - fB);
        if (cDist <= floorColorThresh * 1.15 || luma[idx] < avgUpperLuma * 0.68) {
          underFloorOrShadow++;
        }
        underCount++;
      }
      if (underCount > 0 && underFloorOrShadow / underCount >= 0.48) {
        colUnderGap[x] = 1;
      }
    }
  }

  // Group contiguous columns into furniture zones (bridging up to 2-pixel gaps)
  let runStart = -1;
  let gapCount = 0;
  const minRunCols = Math.max(8, Math.floor(w * 0.11));

  const finalizeRun = (x0: number, x1: number): void => {
    const span = x1 - x0 + 1;
    if (span < minRunCols || zones.length >= 4) return;
    // Ignore full-width wall spans (> 78% of image width) — those are the back wall, not furniture!
    if (span > w * 0.78) return;

    let topSum = 0;
    let botSum = 0;
    let validN = 0;
    let underVotes = 0;
    for (let x = x0; x <= x1; x++) {
      if (colFurnTop[x] >= 0) {
        topSum += colFurnTop[x];
        botSum += colFurnBot[x];
        validN++;
        if (colUnderGap[x]) underVotes++;
      }
    }
    if (validN < minRunCols * 0.65) return;

    const avgTop = topSum / validN;
    const avgBot = botSum / validN;
    const u0 = round3(clamp(x0 / w, 0.03, 0.9));
    const u1 = round3(clamp((x1 + 1) / w, u0 + 0.08, 0.97));
    const v0 = round3(clamp(avgTop / h, horizonY - 0.04, 0.8));
    const v1 = round3(clamp(avgBot / h, Math.max(v0 + 0.06, floorLineY - 0.02), 0.88));

    // Must protrude meaningfully into the room or have clear height
    const fracWidth = u1 - u0;
    const fracHeight = v1 - v0;
    if (fracHeight < 0.06 || fracWidth < 0.11) return;

    const isTable = underVotes / validN >= 0.45 && fracWidth <= 0.44;
    const kind: PhotoZoneKind = isTable ? 'table' : 'couch';
    zones.push({
      id: `photo_${kind}_${zones.length + 1}`,
      kind,
      label: kind === 'table' ? 'table' : 'couch',
      u0,
      v0,
      u1,
      v1,
      openUnderneath: kind === 'table',
    });
  };

  for (let x = 2; x < w - 2; x++) {
    if (colFurnTop[x] >= 0) {
      if (runStart < 0) runStart = x;
      gapCount = 0;
    } else if (runStart >= 0) {
      gapCount++;
      if (gapCount > 2) {
        finalizeRun(runStart, x - gapCount);
        runStart = -1;
        gapCount = 0;
      }
    }
  }
  if (runStart >= 0) {
    finalizeRun(runStart, w - 3);
  }

  // 7. Detect High Shelf / Mantel / Windowsill in the upper wall band (for Mini Pterodactyl High Roost!)
  const shelfMinY = Math.max(2, Math.floor(h * 0.12));
  const shelfMaxY = Math.max(shelfMinY + 2, Math.floor(h * Math.max(0.16, horizonY - 0.04)));
  let bestShelf: { x0: number; x1: number; y: number; score: number } | null = null;
  for (let y = shelfMinY; y <= shelfMaxY; y++) {
    let sStart = -1;
    let sScore = 0;
    for (let x = 3; x < w - 3; x++) {
      const idx = y * w + x;
      const edge = Math.abs(gyArr[idx]) - Math.abs(gxArr[idx]) * 0.6;
      if (edge > 45) {
        if (sStart < 0) {
          sStart = x;
          sScore = 0;
        }
        sScore += edge;
      } else if (sStart >= 0) {
        const len = x - sStart;
        if (len >= w * 0.14 && len <= w * 0.58) {
          const score = sScore;
          if (!bestShelf || score > bestShelf.score) {
            bestShelf = { x0: sStart, x1: x - 1, y, score };
          }
        }
        sStart = -1;
        sScore = 0;
      }
    }
  }
  if (bestShelf && zones.length < 5) {
    const u0 = round3(clamp(bestShelf.x0 / w, 0.06, 0.82));
    const u1 = round3(clamp((bestShelf.x1 + 1) / w, u0 + 0.12, 0.94));
    const v0 = round3(clamp((bestShelf.y - 1) / h, 0.08, horizonY - 0.04));
    const v1 = round3(clamp(v0 + 0.055, v0 + 0.04, horizonY));
    zones.push({
      id: `photo_shelf_${zones.length + 1}`,
      kind: 'shelf',
      label: 'wall shelf',
      u0,
      v0,
      u1,
      v1,
      openUnderneath: false,
    });
  }

  // 8. Pick a clear, unobstructed floor spot for the Cozy Floor Nest (`nestU, nestV`)
  let bestNestU = 0.5;
  const bestNestV = round3(clamp(floorLineY + (0.9 - floorLineY) * 0.56, floorLineY + 0.1, 0.85));
  let bestNestClearScore = -1;
  for (const candU of [0.5, 0.38, 0.62, 0.28, 0.72]) {
    const px = clamp(Math.round(candU * (w - 1)), 0, w - 1);
    const py = clamp(Math.round(bestNestV * (h - 1)), 0, h - 1);
    const isFloor = floorMask[py * w + px] === 1 ? 1 : 0;
    const overlapsZone = zones.some(
      (z) => z.kind !== 'shelf' && candU >= z.u0 - 0.05 && candU <= z.u1 + 0.05 && bestNestV <= z.v1 + 0.06,
    );
    const centerBias = 1 - Math.abs(candU - 0.5);
    const score = isFloor * 2 + (overlapsZone ? -2 : 1) + centerBias * 0.5;
    if (score > bestNestClearScore) {
      bestNestClearScore = score;
      bestNestU = candU;
    }
  }

  // 9. Estimate directional light source, shadow strength/softness & ambient shadow tint from the room photo!
  const litEst = analyzePhotoLighting(rgba, w, h, floorLineY, horizonY);
  const lighting: PhotoRoomLighting = {
    hemiSkyHex: litEst.hemiSkyHex,
    hemiGroundHex: litEst.hemiGroundHex,
    keyHex: litEst.keyHex,
    exposure: litEst.exposure,
    warmth: litEst.warmth,
    lightDirX: litEst.dirX,
    lightDirY: litEst.dirY,
    lightDirZ: litEst.dirZ,
    lightSourceU: litEst.lightSourceU,
    lightSourceV: litEst.lightSourceV,
    keyIntensity: litEst.keyIntensity,
    hemiIntensity: litEst.hemiIntensity,
    shadowStrength: litEst.shadowStrength,
    shadowSoftness: litEst.shadowSoftness,
    shadowTintHex: litEst.shadowTintHex,
    directness: litEst.directness,
  };

  return sanitizePhotoCalibration({
    imageWidth: sourceWidth,
    imageHeight: sourceHeight,
    horizonY,
    floorLineY,
    cameraHeightM: 1.15,
    cameraFovDeg: sourceWidth >= sourceHeight ? 48 : 56,
    nestU: bestNestU,
    nestV: bestNestV,
    zones,
    lighting,
  });
}

/**
 * Converts a calibrated (auto-scanned or user-tweaked) `PhotoRoomCalibration` into a full
 * 3D `RoomPlayArea` with obstacles, `HopSurface`s, under-table `HideoutSpot`s, `HighRoostSpot`s,
 * `WallClingSpot`s, `WallPlaneBound`s, and a 2-pass EDT `BlockedGrid`!
 */
export function buildPlayAreaFromPhotoRoom(rawCal: PhotoRoomCalibration): PhotoRoomBuildResult {
  const cal = sanitizePhotoCalibration(rawCal);

  // Unproject back-wall floor line and foreground floor edge onto y = 0
  const farCenter = photoUvToFloorXZ(cal, 0.5, cal.floorLineY, 0, 5.0);
  const farLeft = photoUvToFloorXZ(cal, 0.06, cal.floorLineY, 0, 5.2);
  const farRight = photoUvToFloorXZ(cal, 0.94, cal.floorLineY, 0, 5.2);
  const nearCenter = photoUvToFloorXZ(cal, 0.5, 0.95, 0, 3.0);
  const nearLeft = photoUvToFloorXZ(cal, 0.08, 0.94, 0, 3.5);
  const nearRight = photoUvToFloorXZ(cal, 0.92, 0.94, 0, 3.5);

  const farZ = clamp(farCenter ? farCenter.z : -3.4, -4.6, -1.75);
  const nearZ = clamp(nearCenter ? nearCenter.z : -0.82, -1.35, -0.58);
  const farHalfW = clamp(Math.max(Math.abs(farLeft?.x ?? 1.85), Math.abs(farRight?.x ?? 1.85)), 1.15, 2.85);
  const nearHalfW = clamp(Math.max(Math.abs(nearLeft?.x ?? 1.1), Math.abs(nearRight?.x ?? 1.1)), 0.75, 2.1);

  // Use a slightly conservative interior halfWidth so dinos stay visibly inside the photo frame!
  const playHalfW = round3(clamp((farHalfW + nearHalfW) * 0.48, 1.05, 2.45));
  const playCenterZ = round3((farZ + nearZ) * 0.5);
  const playHalfD = round3(Math.max(0.65, (nearZ - farZ) * 0.5));

  const area = createDefaultPlaypen(0, playCenterZ, 0, playHalfW);
  area.centerX = 0;
  area.centerZ = playCenterZ;
  area.halfWidth = playHalfW;
  area.halfDepth = playHalfD;
  area.floorY = 0;
  area.margin = 0.22;

  // Nest position on the floor
  const nestHit = photoUvToFloorXZ(cal, cal.nestU, cal.nestV, 0, 4.5);
  const nestX = round3(
    clamp(nestHit ? nestHit.x : 0, -playHalfW + area.margin + 0.12, playHalfW - area.margin - 0.12),
  );
  const nestZ = round3(
    clamp(
      nestHit ? nestHit.z : playCenterZ + playHalfD * 0.28,
      farZ + area.margin + 0.22,
      nearZ - area.margin - 0.12,
    ),
  );

  const obstacles: RectObstacle[] = [];
  const highRoosts: HighRoostSpot[] = [];

  for (const zone of cal.zones) {
    if (zone.kind === 'shelf') {
      const shelfZ = farZ + 0.16;
      const rayL = photoUvToWorldRay(cal, zone.u0, zone.v0);
      const rayR = photoUvToWorldRay(cal, zone.u1, zone.v0);
      const xL = rayL.dz < -0.05 ? (shelfZ / rayL.dz) * rayL.dx : -0.6;
      const xR = rayR.dz < -0.05 ? (shelfZ / rayR.dz) * rayR.dx : 0.6;
      const minX = round3(clamp(Math.min(xL, xR), -playHalfW + 0.12, playHalfW - 0.45));
      const maxX = round3(clamp(Math.max(xL, xR), minX + 0.36, playHalfW - 0.12));
      const shelfY = estimatePhotoZoneHeightM(cal, zone, farZ);
      highRoosts.push({
        id: zone.id,
        label: zone.label || 'wall shelf',
        x: round3((minX + maxX) * 0.5),
        y: shelfY,
        z: round3(shelfZ),
        minX,
        maxX,
        minZ: round3(farZ + 0.03),
        maxZ: round3(farZ + 0.3),
      });
      continue;
    }

    // Floor-resting couch or open-underneath table
    const baseV = Math.max(cal.floorLineY, zone.v1);
    const ptL = photoUvToFloorXZ(cal, zone.u0, baseV, 0, 4.8);
    const ptR = photoUvToFloorXZ(cal, zone.u1, baseV, 0, 4.8);
    if (!ptL || !ptR) continue;

    let frontZ = round3(clamp((ptL.z + ptR.z) * 0.5, farZ + 0.35, nearZ - 0.25));
    const depthM = zone.kind === 'table' ? 0.62 : 0.72;
    let minZ = round3(Math.max(farZ + 0.04, frontZ - depthM));
    let maxZ = round3(Math.max(minZ + 0.38, frontZ));
    if (maxZ > nearZ - 0.18) {
      maxZ = round3(nearZ - 0.18);
      minZ = round3(Math.max(farZ + 0.04, maxZ - depthM));
      frontZ = maxZ;
    }

    let minX = round3(clamp(Math.min(ptL.x, ptR.x), -playHalfW + 0.06, playHalfW - 0.44));
    let maxX = round3(clamp(Math.max(ptL.x, ptR.x), minX + 0.42, playHalfW - 0.06));
    if (maxX - minX < 0.42) {
      const cx = (minX + maxX) * 0.5;
      minX = round3(cx - 0.22);
      maxX = round3(cx + 0.22);
    }

    const heightM = estimatePhotoZoneHeightM(cal, zone, farZ);
    const obbCx = round3((minX + maxX) * 0.5);
    const obbCz = round3((minZ + maxZ) * 0.5);
    const obbHx = round3((maxX - minX) * 0.5);
    const obbHz = round3((maxZ - minZ) * 0.5);

    obstacles.push({
      id: zone.id,
      label: zone.kind === 'table' ? 'table' : 'couch',
      minX,
      maxX,
      minZ,
      maxZ,
      height: heightM,
      openUnderneath: zone.kind === 'table' ? (zone.openUnderneath ?? true) : false,
      obb: {
        cx: obbCx,
        cz: obbCz,
        hx: obbHx,
        hz: obbHz,
        yaw: 0,
        area: round3(4 * obbHx * obbHz),
        fillRatio: 1,
      },
    });
  }

  // Back wall + left/right side walls for natural ball bounces and Pterodactyl wing-claw wall clings!
  const wallPlanes: WallPlaneBound[] = [
    {
      nx: 0,
      nz: 1,
      offset: farZ,
      cx: 0,
      cz: farZ,
      halfSpan: playHalfW + 0.4,
      minY: 0,
      maxY: 2.5,
    },
    {
      nx: 1,
      nz: 0,
      offset: -playHalfW,
      cx: -playHalfW,
      cz: playCenterZ,
      halfSpan: playHalfD + 0.4,
      minY: 0,
      maxY: 2.5,
    },
    {
      nx: -1,
      nz: 0,
      offset: -playHalfW,
      cx: playHalfW,
      cz: playCenterZ,
      halfSpan: playHalfD + 0.4,
      minY: 0,
      maxY: 2.5,
    },
  ];

  const wallClings: WallClingSpot[] = [
    {
      id: 'photo_wall_back_left',
      label: 'back wall',
      x: round3(-playHalfW * 0.45),
      y: 1.38,
      z: round3(farZ + 0.06),
      nx: 0,
      nz: 1,
    },
    {
      id: 'photo_wall_back_right',
      label: 'back wall',
      x: round3(playHalfW * 0.45),
      y: 1.42,
      z: round3(farZ + 0.06),
      nx: 0,
      nz: 1,
    },
    {
      id: 'photo_wall_left',
      label: 'left wall',
      x: round3(-playHalfW + 0.06),
      y: 1.36,
      z: round3(playCenterZ - playHalfD * 0.2),
      nx: 1,
      nz: 0,
    },
    {
      id: 'photo_wall_right',
      label: 'right wall',
      x: round3(playHalfW - 0.06),
      y: 1.36,
      z: round3(playCenterZ - playHalfD * 0.2),
      nx: -1,
      nz: 0,
    },
  ];

  area.obstacles = obstacles;
  area.highRoosts = highRoosts;
  area.wallClings = wallClings;
  area.wallPlanes = wallPlanes;

  // Rasterize solid (non-openUnderneath) obstacles into a clean 2-pass EDT BlockedGrid
  const cellSize = 0.08;
  const originX = area.centerX - area.halfWidth;
  const originZ = area.centerZ - area.halfDepth;
  const cols = Math.max(8, Math.ceil((area.halfWidth * 2) / cellSize));
  const rows = Math.max(8, Math.ceil((area.halfDepth * 2) / cellSize));
  const mask = new Uint8Array(cols * rows);
  let hasSolid = false;

  for (const obs of obstacles) {
    if (obs.openUnderneath) continue;
    const c0 = clamp(Math.floor((obs.minX - originX) / cellSize), 0, cols - 1);
    const c1 = clamp(Math.floor((obs.maxX - originX) / cellSize), 0, cols - 1);
    const r0 = clamp(Math.floor((obs.minZ - originZ) / cellSize), 0, rows - 1);
    const r1 = clamp(Math.floor((obs.maxZ - originZ) / cellSize), 0, rows - 1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        mask[r * cols + c] = 1;
        hasSolid = true;
      }
    }
  }

  if (hasSolid) {
    area.blockedGrid = buildBlockedGridFromMask(
      originX,
      originZ,
      cols,
      rows,
      cellSize,
      mask,
      0.18,
      undefined,
      0.14,
    );
  }

  rebuildHopSurfaces(area);

  return {
    playArea: area,
    nestPos: { x: nestX, y: 0, z: nestZ },
    floorQuad: {
      nearZ: round3(nearZ),
      farZ: round3(farZ),
      nearHalfW: round3(nearHalfW),
      farHalfW: round3(farHalfW),
    },
  };
}
