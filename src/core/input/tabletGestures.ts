/**
 * Pure TypeScript gesture math & screen-perch pose calculations for Handheld Tablet AR.
 * Zero Three.js or DOM imports so it stays portable and 100% unit-testable in Vitest.
 */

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
