/**
 * Pure TypeScript gesture math, screen-framed fish throw solver & screen-perch pose calculations.
 * Zero Three.js or DOM imports so it stays portable and 100% unit-testable in Vitest.
 */

import type { CameraBasis } from '../hud/offscreenIndicator.ts';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export type TabletThrowableKind =
  | 'ball'
  | 'fish'
  | 'amber'
  | 'berry'
  | 'biscuit'
  | 'pepper'
  | 'fern'
  | 'melon'
  | 'leaf_branch'
  | 'flower_ring'
  | 'snowball';

export interface FlickGestureInput {
  /** Horizontal swipe delta in CSS pixels (positive = right). */
  dxPx: number;
  /** Vertical swipe delta in CSS pixels (negative = upward toward top of screen). */
  dyPx: number;
  /** Total gesture duration in milliseconds. */
  durationMs: number;
  /** Current viewport height in CSS pixels. */
  viewportHeight: number;
}

export interface ScreenPerchPose {
  x: number;
  y: number;
  z: number;
  facingYaw: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeHorizontal(v: Vec3Like, fallbackX: number, fallbackZ: number): { x: number; z: number } {
  const len = Math.hypot(v.x, v.z);
  if (len < 1e-3) return { x: fallbackX, z: fallbackZ };
  return { x: v.x / len, z: v.z / len };
}

/**
 * Returns true when a finger swipe is an intentional upward flick (Pokémon GO style)
 * rather than a tap or horizontal pan.
 */
export function isUpwardFlick(input: FlickGestureInput): boolean {
  const minUpPx = Math.max(38, input.viewportHeight * 0.065);
  if (input.dyPx > -minUpPx) return false;
  if (input.durationMs <= 0 || input.durationMs > 720) return false;
  const upPx = -input.dyPx;
  if (upPx < Math.abs(input.dxPx) * 0.65) return false;
  // Require modest minimum swipe speed (~140 px/s) so slow drags don't accidentally fling items
  const speedPxPerSec = upPx / (Math.max(25, input.durationMs) / 1000);
  return speedPxPerSec >= 140;
}

/**
 * Computes a cozy indoor 3D launch velocity for flick-tossing balls, treats, fish, or amber
 * from a handheld tablet camera. Speeds are clamped so items stay inside the play area.
 */
export function computeFlickLaunchVelocity(
  kind: TabletThrowableKind,
  camForward: Vec3Like,
  camRight: Vec3Like,
  input: FlickGestureInput,
): Vec3Like {
  const vh = Math.max(320, input.viewportHeight);
  const upPx = Math.max(0, -input.dyPx);
  const distNorm = clamp(upPx / (vh * 0.42), 0.15, 1.0);
  const speedPxPerSec = upPx / (Math.max(40, input.durationMs) / 1000);
  const speedNorm = clamp((speedPxPerSec - 150) / 1100, 0, 1);
  const power = clamp(distNorm * 0.55 + speedNorm * 0.45, 0.2, 1.0);

  const lateralAim = clamp(input.dxPx / (vh * 0.42), -0.55, 0.55);

  const fwd = normalizeHorizontal(camForward, 0, -1);
  const right = normalizeHorizontal(camRight, -fwd.z, fwd.x);

  // Per-item cozy speed profiles (tuned for living room playpen)
  let fwdSpeed: number;
  let upSpeed: number;
  if (kind === 'fish') {
    // High floaty arc right into the pterodactyl's aerial hunting zone!
    fwdSpeed = 1.15 + power * 1.15;
    upSpeed = 2.25 + power * 0.95;
  } else if (kind === 'ball') {
    fwdSpeed = 1.65 + power * 1.95;
    upSpeed = 1.15 + power * 1.15;
  } else if (kind === 'amber') {
    fwdSpeed = 1.35 + power * 1.45;
    upSpeed = 1.05 + power * 0.95;
  } else if (kind === 'melon') {
    // Low bowling roll across the floor into the Soft Bowling Blocks!
    fwdSpeed = 1.45 + power * 1.35;
    upSpeed = 0.65 + power * 0.45;
  } else if (kind === 'snowball') {
    // Crisp, playful indoor snowball throw arc!
    fwdSpeed = 1.55 + power * 1.85;
    upSpeed = 1.05 + power * 1.05;
  } else {
    // Berry / Biscuit / Spicy Pepper / Crunchy Fern: friendly lob right in front of the dino
    fwdSpeed = 0.95 + power * 1.15;
    upSpeed = 0.85 + power * 0.72;
  }

  // Slight tilt influence when aiming the tablet upward/downward
  const pitchBoost = clamp(camForward.y, -0.35, 0.45) * 0.85;

  return {
    x: (fwd.x + right.x * lateralAim) * fwdSpeed,
    y: clamp(upSpeed + pitchBoost, 0.65, 3.45),
    z: (fwd.z + right.z * lateralAim) * fwdSpeed,
  };
}

/**
 * Computes a close-up "Screen Perch" landing spot right in front of the tablet camera
 * so kids can invite the Mini Pterodactyl up close for crest/wing grooming!
 */
export function computeScreenPerchPose(
  camPos: Vec3Like,
  camForward: Vec3Like,
  camUp: Vec3Like,
  floorY: number,
  distance = 0.56,
): ScreenPerchPose {
  const fwd = normalizeHorizontal(camForward, 0, -1);
  const x = camPos.x + fwd.x * distance;
  const z = camPos.z + fwd.z * distance;
  // Slightly below camera center so the perched pterodactyl sits comfortably in the lower-middle frame
  const rawY =
    camPos.y + clamp(camForward.y, -0.3, 0.3) * distance * 0.55 - Math.max(0.08, Math.abs(camUp.y) * 0.13);
  const y = Math.max(floorY + 0.34, rawY);
  const facingYaw = Math.atan2(camPos.x - x, camPos.z - z);
  return { x, y, z, facingYaw };
}

/**
 * Fallback nest placement point ~1.15m horizontally in front of the tablet on `floorY`.
 */
export function computeForwardFloorSpot(
  camPos: Vec3Like,
  camForward: Vec3Like,
  floorY: number,
  distance = 1.15,
): Vec3Like {
  const fwd = normalizeHorizontal(camForward, 0, -1);
  return {
    x: camPos.x + fwd.x * distance,
    y: floorY,
    z: camPos.z + fwd.z * distance,
  };
}

export interface FishThrowRoomBounds {
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
  margin?: number;
}

export interface ScreenFramedFishThrowOptions {
  /** Active perspective camera basis (position, forward, right, up, tanHalfFovX, tanHalfFovY). */
  camera: CameraBasis;
  /** World floor Y height (`playArea.floorY`). */
  floorY: number;
  /** Optional bounded room play area so the fish never bounces off walls out of frame. */
  roomBounds?: FishThrowRoomBounds | null;
  /** Optional aimed world point (e.g. floor/furniture click or tap raycast hit). */
  targetPoint?: Vec3Like | null;
  /** Optional upward flick launch velocity (when triggered by a touch flick gesture). */
  flickVelocity?: Vec3Like | null;
  /** Positive gravity magnitude (defaults to `4.0`, matching `Math.abs(TREAT_FISH_GRAVITY)`). */
  gravity?: number;
  /** Max normalized top NDC for the entire fish arc (defaults to `0.50`, below top HUD with dive headroom). */
  maxArcNdcY?: number;
  /** Max normalized horizontal NDC for the entire fish arc (defaults to `0.66`, keeping wingspan in frame). */
  maxArcNdcX?: number;
}

export interface FramedFishThrowResult {
  origin: Vec3Like;
  velocity: Vec3Like;
  /** Exact peak world Y reached by the parabola. */
  apexY: number;
  /** Total airborne flight time until landing height (seconds). */
  flightTimeSec: number;
}

function clampToRoomBounds(
  x: number,
  z: number,
  bounds: FishThrowRoomBounds | null | undefined,
  extraPad: number,
): { x: number; z: number } {
  if (!bounds) return { x, z };
  const pad = Math.max(bounds.margin ?? 0.25, extraPad);
  const spanX = Math.max(0.25, bounds.halfWidth - pad);
  const spanZ = Math.max(0.25, bounds.halfDepth - pad);
  return {
    x: clamp(x, bounds.centerX - spanX, bounds.centerX + spanX),
    z: clamp(z, bounds.centerZ - spanZ, bounds.centerZ + spanZ),
  };
}

/**
 * Computes a graceful parabolic fish throw (origin + exact initial velocity) whose ENTIRE
 * flight arc stays comfortably inside the active camera's visible screen frustum (below the
 * top HUD bar and clear of left/right edges) as well as optional room walls.
 *
 * Prevents Mini Pterodactyl mid-air fish catches from happening off the top or sides of the
 * screen in 3D Living Room, Photo Playroom, and Handheld AR across any orbit angle, zoom
 * distance, or portrait/landscape aspect ratio.
 */
export function computeScreenFramedFishThrow(options: ScreenFramedFishThrowOptions): FramedFishThrowResult {
  const { camera } = options;
  const floorY = Number.isFinite(options.floorY) ? options.floorY : 0;
  const g =
    options.gravity !== undefined && Number.isFinite(options.gravity) && options.gravity > 0.5
      ? options.gravity
      : 4.0;
  const maxNdcY =
    options.maxArcNdcY !== undefined && Number.isFinite(options.maxArcNdcY)
      ? clamp(options.maxArcNdcY, 0.15, 0.85)
      : 0.5;
  const maxNdcX =
    options.maxArcNdcX !== undefined && Number.isFinite(options.maxArcNdcX)
      ? clamp(options.maxArcNdcX, 0.25, 0.88)
      : 0.66;
  const maxLandNdcX = maxNdcX * 0.9;
  const maxLandNdcY = Math.min(0.32, maxNdcY - 0.14);

  const cx = Number.isFinite(camera.pos.x) ? camera.pos.x : 0;
  const cy = Number.isFinite(camera.pos.y) ? camera.pos.y : 0.92;
  const cz = Number.isFinite(camera.pos.z) ? camera.pos.z : 1.56;

  const fLen = Math.hypot(camera.forward.x, camera.forward.y, camera.forward.z);
  const fx = fLen > 1e-4 ? camera.forward.x / fLen : 0;
  const fy = fLen > 1e-4 ? camera.forward.y / fLen : -0.4;
  const fz = fLen > 1e-4 ? camera.forward.z / fLen : -0.916;

  const rLen = Math.hypot(camera.right.x, camera.right.y, camera.right.z);
  const rrx = rLen > 1e-4 ? camera.right.x / rLen : 1;
  const rry = rLen > 1e-4 ? camera.right.y / rLen : 0;
  const rrz = rLen > 1e-4 ? camera.right.z / rLen : 0;

  const uLen = Math.hypot(camera.up.x, camera.up.y, camera.up.z);
  const ux = uLen > 1e-4 ? camera.up.x / uLen : 0;
  const uy = uLen > 1e-4 ? camera.up.y / uLen : 0.916;
  const uz = uLen > 1e-4 ? camera.up.z / uLen : -0.4;

  const tanX = Number.isFinite(camera.tanHalfFovX) && camera.tanHalfFovX > 0.05 ? camera.tanHalfFovX : 0.72;
  const tanY = Number.isFinite(camera.tanHalfFovY) && camera.tanHalfFovY > 0.05 ? camera.tanHalfFovY : 0.48;

  const fwdH = normalizeHorizontal({ x: fx, y: 0, z: fz }, 0, -1);
  const rightH = normalizeHorizontal({ x: rrx, y: 0, z: rrz }, -fwdH.z, fwdH.x);
  const landY = floorY + 0.04;

  const projectDepth = (px: number, py: number, pz: number): number =>
    (px - cx) * fx + (py - cy) * fy + (pz - cz) * fz;
  const projectRx = (px: number, py: number, pz: number): number =>
    (px - cx) * rrx + (py - cy) * rry + (pz - cz) * rrz;
  const projectRy = (px: number, py: number, pz: number): number =>
    (px - cx) * ux + (py - cy) * uy + (pz - cz) * uz;

  // 1. Guaranteed-visible floor anchor along slightly lower-center screen ray
  const anchorRayX = fx + ux * (-0.15 * tanY);
  const anchorRayY = fy + uy * (-0.15 * tanY);
  const anchorRayZ = fz + uz * (-0.15 * tanY);
  let rawAnchorX: number;
  let rawAnchorZ: number;
  if (anchorRayY < -0.06 && cy > landY + 0.05) {
    const tHit = clamp((landY - cy) / anchorRayY, 0.85, 2.55);
    rawAnchorX = cx + anchorRayX * tHit;
    rawAnchorZ = cz + anchorRayZ * tHit;
  } else {
    rawAnchorX = cx + fwdH.x * 1.45;
    rawAnchorZ = cz + fwdH.z * 1.45;
  }
  const anchor = clampToRoomBounds(rawAnchorX, rawAnchorZ, options.roomBounds, 0.32);

  // 2. Candidate landing point from click target or flick velocity
  let lx = anchor.x;
  let lz = anchor.z;
  const tp = options.targetPoint;
  const fv = options.flickVelocity;

  if (tp && Number.isFinite(tp.x) && Number.isFinite(tp.y) && Number.isFinite(tp.z)) {
    const tpDepth = projectDepth(tp.x, tp.y, tp.z);
    if (tpDepth > 0.35) {
      const hdx = tp.x - cx;
      const hdz = tp.z - cz;
      const hDist = Math.hypot(hdx, hdz);
      if (hDist > 1e-3) {
        const clampedDist = clamp(hDist, 0.85, 2.75);
        lx = cx + (hdx / hDist) * clampedDist;
        lz = cz + (hdz / hDist) * clampedDist;
      }
    }
  } else if (fv && Number.isFinite(fv.x) && Number.isFinite(fv.y) && Number.isFinite(fv.z)) {
    const startX = cx + fwdH.x * 0.58;
    const startZ = cz + fwdH.z * 0.58;
    const candX = startX + fv.x * 0.92;
    const candZ = startZ + fv.z * 0.92;
    const hdx = candX - cx;
    const hdz = candZ - cz;
    const hDist = Math.hypot(hdx, hdz);
    if (hDist > 1e-3) {
      const clampedDist = clamp(hDist, 0.9, 2.65);
      lx = cx + (hdx / hDist) * clampedDist;
      lz = cz + (hdz / hDist) * clampedDist;
    }
  }

  let clampedLand = clampToRoomBounds(lx, lz, options.roomBounds, 0.32);
  lx = clampedLand.x;
  lz = clampedLand.z;

  // Pull landing point horizontally inside safe NDC X bounds
  const initDepth = projectDepth(lx, landY, lz);
  if (initDepth > 0.35) {
    const rx = projectRx(lx, landY, lz);
    const maxRx = maxLandNdcX * initDepth * tanX;
    if (Math.abs(rx) > maxRx) {
      const deltaRx = clamp(rx, -maxRx, maxRx) - rx;
      clampedLand = clampToRoomBounds(
        lx + rightH.x * deltaRx,
        lz + rightH.z * deltaRx,
        options.roomBounds,
        0.32,
      );
      lx = clampedLand.x;
      lz = clampedLand.z;
    }
  }

  // Ensure landing point sits comfortably inside the camera frustum; otherwise pull toward anchor
  const isLandVisible = (px: number, pz: number): boolean => {
    const d = projectDepth(px, landY, pz);
    if (d < 0.7 || d > 3.25) return false;
    const nx = projectRx(px, landY, pz) / (d * tanX);
    const ny = projectRy(px, landY, pz) / (d * tanY);
    return Math.abs(nx) <= maxLandNdcX + 0.02 && ny <= maxLandNdcY && ny >= -0.78;
  };
  if (!isLandVisible(lx, lz)) {
    let bestX = anchor.x;
    let bestZ = anchor.z;
    for (let step = 1; step <= 6; step++) {
      const alpha = step / 6;
      const testX = anchor.x + (lx - anchor.x) * alpha;
      const testZ = anchor.z + (lz - anchor.z) * alpha;
      if (isLandVisible(testX, testZ)) {
        bestX = testX;
        bestZ = testZ;
      } else {
        break;
      }
    }
    lx = bestX;
    lz = bestZ;
  }

  // 3. Foreground launch origin just inside the lower-middle of the screen
  const landDepth = Math.max(0.75, projectDepth(lx, landY, lz));
  const landNdcX = projectRx(lx, landY, lz) / (landDepth * tanX);
  const d0 = clamp(landDepth * 0.4, 0.42, 0.72);
  const originNdcX = clamp(landNdcX * 0.35, -0.28, 0.28);
  const originNdcY = -0.72;

  const rawOx = cx + fx * d0 + rrx * (originNdcX * d0 * tanX) + ux * (originNdcY * d0 * tanY);
  const rawOy = cy + fy * d0 + rry * (originNdcX * d0 * tanX) + uy * (originNdcY * d0 * tanY);
  const rawOz = cz + fz * d0 + rrz * (originNdcX * d0 * tanX) + uz * (originNdcY * d0 * tanY);
  const clampedOrig = clampToRoomBounds(rawOx, rawOz, options.roomBounds, 0.18);
  const ox = clampedOrig.x;
  const oz = clampedOrig.z;
  const oy = Math.max(floorY + 0.14, rawOy);

  // 4. Solve exact highest apexY so EVERY point on the parabola stays inside the safe screen frustum
  const minApexY = Math.max(oy + 0.06, landY + 0.24);
  const idealMaxApexY = Math.max(minApexY, floorY + 1.18);

  const arcFitsInFrustum = (apexY: number): boolean => {
    const rise = Math.max(0.02, apexY - oy);
    const fall = Math.max(0.04, apexY - landY);
    const vy = Math.sqrt(2 * g * rise);
    const tUp = vy / g;
    const tDown = Math.sqrt((2 * fall) / g);
    const totalT = tUp + tDown;
    const vx = (lx - ox) / totalT;
    const vz = (lz - oz) / totalT;
    const SAMPLES = 14;
    for (let i = 0; i <= SAMPLES; i++) {
      const t = (i / SAMPLES) * totalT;
      const px = ox + vx * t;
      const py = oy + vy * t - 0.5 * g * t * t;
      const pz = oz + vz * t;
      const d = projectDepth(px, py, pz);
      if (d < 0.32) return false;
      const nx = projectRx(px, py, pz) / (d * tanX);
      const ny = projectRy(px, py, pz) / (d * tanY);
      if (ny > maxNdcY || Math.abs(nx) > maxNdcX) return false;
    }
    return true;
  };

  let bestApexY = minApexY;
  if (arcFitsInFrustum(idealMaxApexY)) {
    bestApexY = idealMaxApexY;
  } else if (arcFitsInFrustum(minApexY)) {
    let lo = minApexY;
    let hi = idealMaxApexY;
    for (let iter = 0; iter < 10; iter++) {
      const mid = (lo + hi) * 0.5;
      if (arcFitsInFrustum(mid)) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    bestApexY = lo;
  }

  const rise = Math.max(0.02, bestApexY - oy);
  const fall = Math.max(0.04, bestApexY - landY);
  const vy = Math.sqrt(2 * g * rise);
  const tUp = vy / g;
  const tDown = Math.sqrt((2 * fall) / g);
  const totalT = tUp + tDown;
  const vx = (lx - ox) / totalT;
  const vz = (lz - oz) / totalT;

  return {
    origin: { x: ox, y: oy, z: oz },
    velocity: { x: vx, y: vy, z: vz },
    apexY: bestApexY,
    flightTimeSec: totalT,
  };
}
