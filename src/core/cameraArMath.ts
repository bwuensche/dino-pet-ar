/**
 * Pure TypeScript platform detection, 3DoF DeviceOrientation camera quaternion math,
 * and touch 3D orbit/zoom helpers (zero Three.js or DOM imports).
 *
 * Shared by iPhone/iPad Touch 3D Living Room mode and "Magic Window" Camera AR mode,
 * keeping src/core/ 100% engine-agnostic and unit-tested in Vitest.
 */

export interface PlatformProbeInput {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
}

export interface QuatLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface OrbitState {
  /** Azimuth angle around Y axis (radians). */
  theta: number;
  /** Polar angle from +Y zenith (radians, 0 = straight down, PI/2 = horizon). */
  phi: number;
  /** Distance from target (meters). */
  radius: number;
}

/**
 * Accurately detects iPhone and iPad browsers, including iPadOS 13+ Safari
 * which reports a macOS desktop user agent with `maxTouchPoints > 1`.
 */
export function isAppleMobilePlatform(input: PlatformProbeInput): boolean {
  const ua = input.userAgent || '';
  if (/OculusBrowser|Quest|Android/i.test(ua)) return false;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;

  const platform = input.platform || '';
  const touchPoints = input.maxTouchPoints ?? 0;
  if (/MacIntel|Macintosh/i.test(platform) && touchPoints > 1) return true;
  if (/Macintosh/i.test(ua) && touchPoints > 1) return true;

  return false;
}

/**
 * Returns true for handheld touch devices (Android phones/tablets, iPhones, iPads)
 * while explicitly excluding Meta Quest headsets.
 */
export function isHandheldTouchDevice(input: PlatformProbeInput): boolean {
  const ua = input.userAgent || '';
  if (/OculusBrowser|Quest/i.test(ua)) return false;
  if (isAppleMobilePlatform(input)) return true;
  return Boolean(input.coarsePointer) || /Android|Tablet|Mobile/i.test(ua);
}

// ---- Pure-TS Quaternion Utilities (zero allocations via explicit helper math) ----

function mulQuat(a: QuatLike, b: QuatLike): QuatLike {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function quatFromAxisAngle(ax: number, ay: number, az: number, angleRad: number): QuatLike {
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
}

/**
 * Builds a quaternion from intrinsic Tait-Bryan 'YXZ' Euler angles (Three.js convention).
 */
function quatFromEulerYXZ(x: number, y: number, z: number): QuatLike {
  const c1 = Math.cos(x * 0.5);
  const c2 = Math.cos(y * 0.5);
  const c3 = Math.cos(z * 0.5);
  const s1 = Math.sin(x * 0.5);
  const s2 = Math.sin(y * 0.5);
  const s3 = Math.sin(z * 0.5);

  return {
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 - s1 * s2 * c3,
    w: c1 * c2 * c3 + s1 * s2 * s3,
  };
}

const DEG_TO_RAD = Math.PI / 180;
// Rear-camera alignment: maps screen-up (+Z in device coords) to look along -Z in Three.js world space.
const Q_REAR_CAM: QuatLike = {
  x: -Math.SQRT1_2,
  y: 0,
  z: 0,
  w: Math.SQRT1_2,
};

/**
 * Converts W3C DeviceOrientationEvent angles (alpha, beta, gamma in degrees) and
 * screen orientation angle (0, 90, -90/270, 180) into a right-handed Three.js
 * world-space camera quaternion, with optional yaw calibration offset (`yawOffsetRad`).
 *
 * Matches the standard Three.js DeviceOrientationControls transform:
 *   q = qYawOffset * Euler('YXZ', beta, alpha, -gamma) * qRearCam(-PI/2 around X) * qScreen(-orient around Z)
 */
export function computeDeviceOrientationQuaternion(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientationDeg = 0,
  yawOffsetRad = 0,
): QuatLike {
  const alpha = Number.isFinite(alphaDeg) ? alphaDeg * DEG_TO_RAD : 0;
  const beta = Number.isFinite(betaDeg) ? betaDeg * DEG_TO_RAD : Math.PI * 0.5;
  const gamma = Number.isFinite(gammaDeg) ? gammaDeg * DEG_TO_RAD : 0;
  const orient = Number.isFinite(screenOrientationDeg) ? screenOrientationDeg * DEG_TO_RAD : 0;
  const yawOff = Number.isFinite(yawOffsetRad) ? yawOffsetRad : 0;

  // Z-X'-Y'' device orientation expressed as Three.js YXZ(beta, alpha, -gamma)
  const qDevice = quatFromEulerYXZ(beta, alpha, -gamma);
  const qScreen = quatFromAxisAngle(0, 0, 1, -orient);
  let q = mulQuat(mulQuat(qDevice, Q_REAR_CAM), qScreen);

  if (Math.abs(yawOff) > 1e-6) {
    const qYaw = quatFromAxisAngle(0, 1, 0, yawOff);
    q = mulQuat(qYaw, q);
  }

  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len < 1e-6) return { x: 0, y: 0, z: 0, w: 1 };
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

/**
 * Extracts the forward world direction `(0, 0, -1)` rotated by a unit quaternion.
 */
export function forwardFromQuaternion(q: QuatLike): { x: number; y: number; z: number } {
  const { x, y, z, w } = q;
  // Rotating (0, 0, -1) by q:
  return {
    x: -2 * (x * z + w * y),
    y: -2 * (y * z - w * x),
    z: -(1 - 2 * (x * x + y * y)),
  };
}

/**
 * Computes the horizontal yaw angle (radians) needed to rotate a camera quaternion
 * around world +Y so its horizontal forward vector aligns with `-Z` (facing the dino/nest).
 */
export function computeYawAlignmentOffset(q: QuatLike): number {
  const fwd = forwardFromQuaternion(q);
  const horizLen = Math.hypot(fwd.x, fwd.z);
  if (horizLen < 1e-4) return 0;
  // Current yaw relative to -Z: atan2(-fwd.x, -fwd.z). Adding -currentYaw aligns to -Z.
  return -Math.atan2(-fwd.x, -fwd.z);
}

/**
 * Clamps and updates a touch-driven 3D Living Room camera orbit state (for iPhone/iPad
 * 1-finger background drag and 2-finger pinch zoom).
 */
export function applyTouchOrbitDelta(
  current: OrbitState,
  deltaXPx: number,
  deltaYPx: number,
  pinchScale = 1.0,
  viewportMinDim = 400,
): OrbitState {
  const scaleDenom = Math.max(240, viewportMinDim);
  const dTheta = -(deltaXPx / scaleDenom) * Math.PI * 1.15;
  const dPhi = -(deltaYPx / scaleDenom) * Math.PI * 0.85;

  const nextTheta = current.theta + dTheta;
  // Keep camera above floor (max ~84 deg) and not flipping past zenith (min ~14 deg)
  const nextPhi = Math.max(0.24, Math.min(Math.PI * 0.468, current.phi + dPhi));
  const safePinch = Number.isFinite(pinchScale) && pinchScale > 0.2 ? pinchScale : 1.0;
  const nextRadius = Math.max(0.55, Math.min(3.8, current.radius / safePinch));

  return {
    theta: nextTheta,
    phi: nextPhi,
    radius: nextRadius,
  };
}
