/**
 * Engine-agnostic WebXR spatial sensor frame contract shared by:
 * - Live Android ARCore (`src/xr/spatial/roomWorld.ts` + `src/xr/spatial/androidDepthSampler.ts`)
 * - Live Meta Quest 3 (`src/xr/spatial/roomWorld.ts`)
 * - Deterministic Synthetic Sensor Simulators (`src/sim/sensorSim.ts`)
 * - Real-device `.ardtrace` binary trace replayer (`src/core/spatial/traceCodec.ts`)
 *
 * Pure TypeScript — zero Three.js or DOM imports.
 */

export interface RigidPose {
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export type SpatialHitEntityType = 'plane' | 'point' | 'mesh';

export interface SpatialPlaneSample {
  id: number;
  orientation: 'horizontal' | 'vertical';
  label: string;
  pose: RigidPose;
  /** Flat world-space polygon vertices `[x0, y0, z0, x1, y1, z1, ...]`. */
  worldPolygon: Float32Array;
  /** Plane-local XZ polygon vertices `[x0, z0, x1, z1, ...]` for compact trace encoding. */
  localPolygonXZ?: Float32Array;
  lastChangedTime: number;
}

export interface SpatialMeshSample {
  id: number;
  label: string;
  /** True for semantic bounding volumes (table, couch, bed); false for `'global mesh'`. */
  isBounded: boolean;
  pose: RigidPose;
  /** Mesh-local vertex positions `[x0, y0, z0, ...]`. */
  vertices: Float32Array;
  /** Triangle indices `[i0, i1, i2, ...]`. */
  indices: Uint32Array;
  lastChangedTime: number;
}

export interface SpatialHitSample {
  rayId: number;
  entityType: SpatialHitEntityType;
  originX: number;
  originY: number;
  originZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  hitX: number;
  hitY: number;
  hitZ: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  distance: number;
}

export interface SpatialCpuDepthSample {
  width: number;
  height: number;
  rawValueToMeters: number;
  isFloat: boolean;
  isRaw: boolean;
  data: Uint16Array | Float32Array;
  /** Column-major 4x4 `normDepthBufferFromNormView.matrix`. */
  uvMat: Float32Array;
  /** Column-major 4x4 projection matrix for the depth sensor / view. */
  projMatrix: Float32Array;
  /** Column-major 4x4 camera-to-world transform for the depth sensor / view. */
  camMatrix: Float32Array;
}

export interface SpatialSensorFrame {
  timestampMs: number;
  cameraPose: RigidPose;
  /** Column-major 4x4 viewer-to-world transform. */
  cameraMatrix: Float32Array;
  /** Column-major 4x4 camera projection matrix. */
  projMatrix: Float32Array;
  /** Planes created or updated in this frame (or full active set). */
  planes: SpatialPlaneSample[];
  removedPlaneIds?: number[];
  /** Meshes created or updated in this frame. */
  meshes: SpatialMeshSample[];
  removedMeshIds?: number[];
  /** Hit-test results collected in this frame. */
  hits: SpatialHitSample[];
  /** Optional Android CPU depth frame. */
  cpuDepth?: SpatialCpuDepthSample | null;
}

/** Builds a column-major 4x4 rigid transform matrix from a `RigidPose` into `out` (zero GC). */
export function poseToMatrix4(pose: RigidPose, out: Float32Array): Float32Array {
  const { px, py, pz, qx, qy, qz, qw } = pose;
  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;

  out[0] = 1 - (yy + zz);
  out[1] = xy + wz;
  out[2] = xz - wy;
  out[3] = 0;

  out[4] = xy - wz;
  out[5] = 1 - (xx + zz);
  out[6] = yz + wx;
  out[7] = 0;

  out[8] = xz + wy;
  out[9] = yz - wx;
  out[10] = 1 - (xx + yy);
  out[11] = 0;

  out[12] = px;
  out[13] = py;
  out[14] = pz;
  out[15] = 1;
  return out;
}

/** Builds an identity column-major 4x4 matrix. */
export function createIdentityMat4(): Float32Array {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

/** Builds a standard WebGL/WebXR perspective projection matrix (column-major). */
export function createPerspectiveMat4(
  fovYRad: number,
  aspect: number,
  near: number,
  far: number,
  out: Float32Array = new Float32Array(16),
): Float32Array {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  const nf = 1.0 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

/** Extracts quaternion + position from a column-major 4x4 rigid transform matrix (writes into `out` when provided for zero GC). */
export function matrix4ToPose(m: ArrayLike<number>, out?: RigidPose): RigidPose {
  const m11 = m[0];
  const m12 = m[4];
  const m13 = m[8];
  const m21 = m[1];
  const m22 = m[5];
  const m23 = m[9];
  const m31 = m[2];
  const m32 = m[6];
  const m33 = m[10];
  const trace = m11 + m22 + m33;

  let qx = 0;
  let qy = 0;
  let qz = 0;
  let qw = 1;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s;
    qx = (m32 - m23) * s;
    qy = (m13 - m31) * s;
    qz = (m21 - m12) * s;
  } else if (m11 > m22 && m11 > m33) {
    const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
    qw = (m32 - m23) / s;
    qx = 0.25 * s;
    qy = (m12 + m21) / s;
    qz = (m13 + m31) / s;
  } else if (m22 > m33) {
    const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
    qw = (m13 - m31) / s;
    qx = (m12 + m21) / s;
    qy = 0.25 * s;
    qz = (m23 + m32) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
    qw = (m21 - m12) / s;
    qx = (m13 + m31) / s;
    qy = (m23 + m32) / s;
    qz = 0.25 * s;
  }
  const len = Math.hypot(qx, qy, qz, qw) || 1;
  if (out) {
    out.px = m[12];
    out.py = m[13];
    out.pz = m[14];
    out.qx = qx / len;
    out.qy = qy / len;
    out.qz = qz / len;
    out.qw = qw / len;
    return out;
  }
  return {
    px: m[12],
    py: m[13],
    pz: m[14],
    qx: qx / len,
    qy: qy / len,
    qz: qz / len,
    qw: qw / len,
  };
}
