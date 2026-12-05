/**
 * Deterministic seeded ARCore & Meta Quest 3 spatial sensor simulators.
 * Generates realistic `SpatialSensorFrame` streams (with quadratic depth noise, specular outliers,
 * dark-surface dropout, smooth-mode relief decay, sparse hit-test fans, delayed Quest Space Setup
 * meshes with vertex jitter, and live depth-backed hit-tests) against any `SyntheticRoomSpec`.
 *
 * Pure TypeScript — zero Three.js or DOM imports.
 */

import {
  createIdentityMat4,
  createPerspectiveMat4,
  matrix4ToPose,
  type SpatialCpuDepthSample,
  type SpatialHitSample,
  type SpatialMeshSample,
  type SpatialPlaneSample,
  type SpatialSensorFrame,
} from '../core/spatial/sensorFrame.ts';
import {
  getBoxStateAtTime,
  getOrientedBoxCornersXZ,
  raycastSyntheticRoom,
  type OrientedBox3D,
  type SyntheticRoomSpec,
} from './syntheticRooms.ts';

export type SensorProfileId = 'arcore_raw' | 'arcore_smooth' | 'arcore_hittest_only' | 'quest3_mesh_depth';

export const ALL_SENSOR_PROFILES: readonly SensorProfileId[] = [
  'arcore_raw',
  'arcore_smooth',
  'arcore_hittest_only',
  'quest3_mesh_depth',
];

/** Deterministic mulberry32 PRNG. */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextGaussian(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/** Builds a right-handed lookAt camera-to-world column-major 4x4 matrix (camera looks down -Z). */
function buildCameraMatrix(
  ex: number,
  ey: number,
  ez: number,
  tx: number,
  ty: number,
  tz: number,
): Float32Array {
  let zx = ex - tx;
  let zy = ey - ty;
  let zz = ez - tz;
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen;
  zy /= zLen;
  zz /= zLen;

  // right = up(0,1,0) x z
  let xx = zz;
  let xy = 0;
  let xz = -zx;
  let xLen = Math.hypot(xx, xy, xz);
  if (xLen < 1e-4) {
    xx = 1;
    xy = 0;
    xz = 0;
    xLen = 1;
  } else {
    xx /= xLen;
    xz /= xLen;
  }

  // true up = z x x
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const m = new Float32Array(16);
  m[0] = xx;
  m[1] = xy;
  m[2] = xz;
  m[3] = 0;
  m[4] = yx;
  m[5] = yy;
  m[6] = yz;
  m[7] = 0;
  m[8] = zx;
  m[9] = zy;
  m[10] = zz;
  m[11] = 0;
  m[12] = ex;
  m[13] = ey;
  m[14] = ez;
  m[15] = 1;
  return m;
}

interface CameraWaypoint {
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  isStationary: boolean;
}

/**
 * Generates a realistic 15-second handheld/headset scanning trajectory around the room:
 * - Standing perimeter sweep looking across walls, couches, tables, shelves, and open floor
 * - Mid-scan low crouch/tilt pass (y = 0.58m) peeking beneath dining/coffee tables
 * - Brief stationary pause (testing smooth-depth decay & parallax gating)
 * - Late pass re-observing dynamic intruder / moved chair areas
 */
function sampleCameraTrajectory(
  room: SyntheticRoomSpec,
  frameIdx: number,
  totalFrames: number,
): CameraWaypoint {
  const u = frameIdx / Math.max(1, totalFrames - 1);
  const c = Math.cos(room.roomYaw);
  const s = Math.sin(room.roomYaw);
  const toW = (lx: number, lz: number) => ({
    x: lx * c - lz * s,
    z: lx * s + lz * c,
  });

  // Brief stationary stare during u in [0.46, 0.52]
  const isStationary = u >= 0.46 && u <= 0.52;
  const effU = isStationary ? 0.46 : u;

  // Walk a realistic room-scan figure/loop near the open room center, panning 360° across
  // all walls, couches, ottomans, tables, and floor (just like a user doing Guided Room Scan!)
  const angle = effU * Math.PI * 2.5 + 0.25;
  const radiusX = room.halfWidth * 0.34;
  const radiusZ = room.halfDepth * 0.34;
  let camLx = Math.cos(angle) * radiusX;
  let camLz = Math.sin(angle) * radiusZ;
  let camY = 1.38;

  // Sweep gaze outward around the room perimeter + downward onto couches/tables/floor
  const gazeAngle = angle + Math.PI * 0.65 + effU * Math.PI * 1.4;
  let lookLx = camLx + Math.cos(gazeAngle) * 1.9;
  let lookLz = camLz + Math.sin(gazeAngle) * 1.9;
  let lookY = 0.4 + Math.sin(effU * Math.PI * 8) * 0.34;

  // Low crouch / knee-height peek pass around u in [0.56, 0.72] staying in open floor clear of perimeter couches!
  if (u >= 0.56 && u <= 0.72) {
    const k = (u - 0.56) / 0.16;
    const subAngle = -0.2 + k * Math.PI * 1.4;
    camLx = Math.cos(subAngle) * (room.halfWidth * 0.34);
    camLz = Math.sin(subAngle) * (room.halfDepth * 0.34);
    camY = 0.36;
    // Aim across the dining/coffee table zone near floor level
    const tableBox = room.boxes.find((b) => b.kind === 'tabletop');
    if (tableBox) {
      const tw = tableBox;
      const tLx = tw.cx * c + tw.cz * s;
      const tLz = -tw.cx * s + tw.cz * c;
      lookLx = tLx;
      lookLz = tLz;
      lookY = 0.16;
    } else {
      lookLx = 0;
      lookLz = 0;
      lookY = 0.2;
    }
  } else if (u >= 0.76) {
    // Late pass sweeps across open center & relocated chair zones to carve any dynamic changes
    const k = (u - 0.76) / 0.24;
    const sweepAng = 0.6 + k * Math.PI * 1.65;
    camLx = Math.cos(sweepAng) * (room.halfWidth * 0.36);
    camLz = Math.sin(sweepAng) * (room.halfDepth * 0.36);
    camY = 1.32;
    lookLx = -Math.cos(sweepAng) * 0.85;
    lookLz = -Math.sin(sweepAng) * 0.85;
    lookY = 0.32;
  }

  const camW = toW(camLx, camLz);
  const lookW = toW(lookLx, lookLz);
  return {
    camX: camW.x,
    camY,
    camZ: camW.z,
    lookX: lookW.x,
    lookY,
    lookZ: lookW.z,
    isStationary,
  };
}

/** Builds a triangulated box mesh in world space (for Quest 3 bounded & global meshes). */
function appendBoxMesh(
  box: OrientedBox3D,
  timeSec: number,
  verts: number[],
  indices: number[],
  jitterM: number,
  rng: () => number,
): void {
  const st = getBoxStateAtTime(box, timeSec);
  if (!st.active) return;
  const corners = getOrientedBoxCornersXZ(box, timeSec);
  const baseIdx = verts.length / 3;
  const j = () => (jitterM > 0 ? (rng() * 2 - 1) * jitterM : 0);

  // 4 bottom vertices, 4 top vertices
  for (let i = 0; i < 4; i++) {
    verts.push(corners[i].x + j(), box.minY + j() * 0.4, corners[i].z + j());
  }
  for (let i = 0; i < 4; i++) {
    verts.push(corners[i].x + j(), box.maxY + j() * 0.4, corners[i].z + j());
  }

  // Outward-facing CCW triangles (top, bottom, 4 sides)
  const faces: Array<[number, number, number]> = [
    // Top (+Y)
    [4, 7, 6],
    [4, 6, 5],
    // Bottom (-Y)
    [0, 1, 2],
    [0, 2, 3],
    // Side 0-1
    [0, 4, 5],
    [0, 5, 1],
    // Side 1-2
    [1, 5, 6],
    [1, 6, 2],
    // Side 2-3
    [2, 6, 7],
    [2, 7, 3],
    // Side 3-0
    [3, 7, 4],
    [3, 4, 0],
  ];
  for (const [a, b, d] of faces) {
    indices.push(baseIdx + a, baseIdx + b, baseIdx + d);
  }
}

/** Builds a coarse Quest 3 'global mesh' with floor ripples and slight vertex jitter. */
function buildQuestGlobalMesh(
  room: SyntheticRoomSpec,
  timeSec: number,
  rng: () => number,
): SpatialMeshSample {
  const verts: number[] = [];
  const indices: number[] = [];

  // Floor grid with ±2 cm ripples (stress-tests floor masking!)
  const gridN = 6;
  const c = Math.cos(room.roomYaw);
  const s = Math.sin(room.roomYaw);
  const baseFloor = 0;
  for (let iz = 0; iz <= gridN; iz++) {
    const lz = -room.halfDepth + (iz / gridN) * (room.halfDepth * 2);
    for (let ix = 0; ix <= gridN; ix++) {
      const lx = -room.halfWidth + (ix / gridN) * (room.halfWidth * 2);
      const wx = lx * c - lz * s;
      const wz = lx * s + lz * c;
      const ripple = Math.sin(lx * 2.1 + lz * 1.7) * 0.022;
      verts.push(wx, room.floorY + ripple, wz);
    }
  }
  const stride = gridN + 1;
  for (let iz = 0; iz < gridN; iz++) {
    for (let ix = 0; ix < gridN; ix++) {
      const a = baseFloor + iz * stride + ix;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      indices.push(a, d, e, a, e, b);
    }
  }

  // Include all static room boxes (note: static snapshot taken at t=0 so moved_chair stays stale in global mesh!)
  for (const box of room.boxes) {
    if (box.kind === 'transient') continue;
    appendBoxMesh(box, 0, verts, indices, 0.024, rng);
  }

  return {
    id: 1000,
    label: 'global mesh',
    isBounded: false,
    pose: { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
    vertices: new Float32Array(verts),
    indices: new Uint32Array(indices),
    lastChangedTime: timeSec * 1000,
  };
}

function buildRoomPlanes(
  room: SyntheticRoomSpec,
  includeSemanticLabels: boolean,
  floorOffsetY: number,
  timestampMs: number,
): SpatialPlaneSample[] {
  const planes: SpatialPlaneSample[] = [];
  const c = Math.cos(room.roomYaw);
  const s = Math.sin(room.roomYaw);
  const toW = (lx: number, lz: number) => ({
    x: lx * c - lz * s,
    z: lx * s + lz * c,
  });

  // Floor plane
  const fCorners = [
    toW(-room.halfWidth, -room.halfDepth),
    toW(room.halfWidth, -room.halfDepth),
    toW(room.halfWidth, room.halfDepth),
    toW(-room.halfWidth, room.halfDepth),
  ];
  const fPoly = new Float32Array(12);
  for (let i = 0; i < 4; i++) {
    fPoly[i * 3] = fCorners[i].x;
    fPoly[i * 3 + 1] = room.floorY + floorOffsetY;
    fPoly[i * 3 + 2] = fCorners[i].z;
  }
  planes.push({
    id: 1,
    orientation: 'horizontal',
    label: includeSemanticLabels ? 'floor' : 'other',
    pose: { px: 0, py: room.floorY + floorOffsetY, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
    worldPolygon: fPoly,
    lastChangedTime: timestampMs,
  });

  // Wall planes & top functional surfaces for tables/couches/shelves
  let nextId = 2;
  for (const box of room.boxes) {
    if (box.kind === 'transient' || box.kind === 'leg') continue;
    if (box.kind === 'wall') {
      const corners = getOrientedBoxCornersXZ(box, 0);
      // Emit inner vertical face quad
      const vPoly = new Float32Array([
        corners[0].x,
        box.minY + floorOffsetY,
        corners[0].z,
        corners[1].x,
        box.minY + floorOffsetY,
        corners[1].z,
        corners[1].x,
        box.maxY + floorOffsetY,
        corners[1].z,
        corners[0].x,
        box.maxY + floorOffsetY,
        corners[0].z,
      ]);
      planes.push({
        id: nextId++,
        orientation: 'vertical',
        label: includeSemanticLabels ? 'wall_face' : 'other',
        pose: {
          px: box.cx,
          py: (box.minY + box.maxY) * 0.5 + floorOffsetY,
          pz: box.cz,
          qx: 0,
          qy: 0,
          qz: 0,
          qw: 1,
        },
        worldPolygon: vPoly,
        lastChangedTime: timestampMs,
      });
    } else if (
      includeSemanticLabels &&
      (box.kind === 'tabletop' || box.kind === 'solid' || box.kind === 'perch')
    ) {
      const corners = getOrientedBoxCornersXZ(box, 0);
      const topY = box.maxY + floorOffsetY;
      const poly = new Float32Array(12);
      for (let i = 0; i < 4; i++) {
        poly[i * 3] = corners[i].x;
        poly[i * 3 + 1] = topY;
        poly[i * 3 + 2] = corners[i].z;
      }
      planes.push({
        id: nextId++,
        orientation: 'horizontal',
        label: box.label,
        pose: { px: box.cx, py: topY, pz: box.cz, qx: 0, qy: 0, qz: 0, qw: 1 },
        worldPolygon: poly,
        lastChangedTime: timestampMs,
      });
    }
  }
  return planes;
}

function buildQuestSemanticMeshes(room: SyntheticRoomSpec, timestampMs: number): SpatialMeshSample[] {
  const meshes: SpatialMeshSample[] = [];
  const dummyRng = createRng(99);
  let nextId = 2000;
  for (const box of room.boxes) {
    if (box.kind !== 'solid' && box.kind !== 'tabletop' && box.kind !== 'perch') continue;
    const verts: number[] = [];
    const indices: number[] = [];
    // Semantic volume spans floor to box.maxY for bounded 3D Quest objects (couch, table, storage)
    const boundedBox: OrientedBox3D = box.kind === 'tabletop' ? { ...box, minY: 0 } : box;
    appendBoxMesh(boundedBox, 0, verts, indices, 0, dummyRng);
    meshes.push({
      id: nextId++,
      label: box.label,
      isBounded: true,
      pose: { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
      vertices: new Float32Array(verts),
      indices: new Uint32Array(indices),
      lastChangedTime: timestampMs,
    });
  }
  return meshes;
}

/**
 * Generates a complete deterministic sequence of `SpatialSensorFrame`s for a `(room, profile)` pair.
 */
export function simulateRoomScan(
  room: SyntheticRoomSpec,
  profile: SensorProfileId,
  options: { frameCount?: number; dtSec?: number; seed?: number } = {},
): SpatialSensorFrame[] {
  const frameCount = options.frameCount ?? 150;
  const dtSec = options.dtSec ?? 0.1; // 10 Hz scan cadence -> 15 seconds
  const seed = options.seed ?? 1337;
  const rng = createRng(seed);

  const fovY = (64 * Math.PI) / 180;
  const aspect = 16 / 9;
  const projMatrix = createPerspectiveMat4(fovY, aspect, 0.05, 20.0);
  const invP0 = 1 / projMatrix[0];
  const invP5 = 1 / projMatrix[5];
  const uvMat = createIdentityMat4();

  const frames: SpatialSensorFrame[] = [];
  let questStaticSent = false;
  let arcoreFloorSent = false;
  let lastDriftFloorOffset = 0;

  // 3x3 viewer hit-test ray fan in camera space
  const hitFan: Array<[number, number, number]> = [
    [0, 0, -1],
    [-0.36, 0, -1],
    [0.36, 0, -1],
    [0, -0.24, -1],
    [-0.3, -0.22, -1],
    [0.3, -0.22, -1],
    [0, 0.18, -1],
    [-0.3, 0.16, -1],
    [0.3, 0.16, -1],
  ];

  for (let f = 0; f < frameCount; f++) {
    const timeSec = f * dtSec;
    const timestampMs = timeSec * 1000;

    // Optional SLAM vertical drift injection
    const floorOffsetY =
      room.floorDriftAtSec !== undefined && timeSec >= room.floorDriftAtSec
        ? (room.floorDriftDeltaY ?? 0)
        : 0;

    const wp = sampleCameraTrajectory(room, f, frameCount);
    const camMatrix = buildCameraMatrix(
      wp.camX,
      wp.camY + floorOffsetY,
      wp.camZ,
      wp.lookX,
      wp.lookY + floorOffsetY,
      wp.lookZ,
    );
    const cameraPose = matrix4ToPose(camMatrix);

    const planes: SpatialPlaneSample[] = [];
    const meshes: SpatialMeshSample[] = [];
    const hits: SpatialHitSample[] = [];
    let cpuDepth: SpatialCpuDepthSample | null = null;

    const driftJustHappened = Math.abs(floorOffsetY - lastDriftFloorOffset) > 1e-4;
    if (driftJustHappened) lastDriftFloorOffset = floorOffsetY;

    if (profile === 'quest3_mesh_depth') {
      // Quest 3 Space Setup arrives after ~2.5s delay (f >= 25), then stays static
      if ((!questStaticSent && timeSec >= 2.5) || driftJustHappened) {
        questStaticSent = true;
        planes.push(...buildRoomPlanes(room, true, floorOffsetY, timestampMs));
        meshes.push(buildQuestGlobalMesh(room, timeSec, rng));
        meshes.push(...buildQuestSemanticMeshes(room, timestampMs));
      }

      // Live Horizon Browser 40.4+ depth-backed hit-test rays (9 rays @ 10 Hz) against LIVE room truth!
      for (let r = 0; r < hitFan.length; r++) {
        const [lx, ly, lz] = hitFan[r];
        const lLen = Math.hypot(lx, ly, lz);
        const ux = lx / lLen;
        const uy = ly / lLen;
        const uz = lz / lLen;
        const dx = camMatrix[0] * ux + camMatrix[4] * uy + camMatrix[8] * uz;
        const dy = camMatrix[1] * ux + camMatrix[5] * uy + camMatrix[9] * uz;
        const dz = camMatrix[2] * ux + camMatrix[6] * uy + camMatrix[10] * uz;

        const hit = raycastSyntheticRoom(
          room,
          timeSec,
          cameraPose.px,
          cameraPose.py,
          cameraPose.pz,
          dx,
          dy,
          dz,
          5.0,
          floorOffsetY,
        );
        if (!hit || hit.dist < 0.22) continue; // Quest <0.20m near-field dropout
        const noise = nextGaussian(rng) * (0.005 + 0.003 * hit.dist * hit.dist);
        const noisyD = Math.max(0.22, hit.dist + noise);
        hits.push({
          rayId: r,
          entityType: 'mesh',
          originX: cameraPose.px,
          originY: cameraPose.py,
          originZ: cameraPose.pz,
          dirX: dx,
          dirY: dy,
          dirZ: dz,
          hitX: cameraPose.px + dx * noisyD,
          hitY: cameraPose.py + dy * noisyD,
          hitZ: cameraPose.pz + dz * noisyD,
          normalX: hit.nx,
          normalY: hit.ny,
          normalZ: hit.nz,
          distance: noisyD,
        });
      }
    } else {
      // Android ARCore profiles:
      // Delayed floor plane discovery (~0.6s) + update on SLAM drift
      if ((!arcoreFloorSent && timeSec >= 0.6) || driftJustHappened) {
        arcoreFloorSent = true;
        const allPlanes = buildRoomPlanes(room, false, floorOffsetY, timestampMs);
        // Emit floor plane + occasional large tabletop plane (unlabeled!)
        planes.push(allPlanes[0]);
      }

      // Sparse hit-test fan (used directly in hittest_only, and plane-only anchor in depth modes)
      const activeHitCount = profile === 'arcore_hittest_only' ? hitFan.length : 3;
      for (let r = 0; r < activeHitCount; r++) {
        const [lx, ly, lz] = hitFan[r];
        const lLen = Math.hypot(lx, ly, lz);
        const ux = lx / lLen;
        const uy = ly / lLen;
        const uz = lz / lLen;
        const dx = camMatrix[0] * ux + camMatrix[4] * uy + camMatrix[8] * uz;
        const dy = camMatrix[1] * ux + camMatrix[5] * uy + camMatrix[9] * uz;
        const dz = camMatrix[2] * ux + camMatrix[6] * uy + camMatrix[10] * uz;

        const hit = raycastSyntheticRoom(
          room,
          timeSec,
          cameraPose.px,
          cameraPose.py,
          cameraPose.pz,
          dx,
          dy,
          dz,
          4.8,
          floorOffsetY,
        );
        if (!hit || hit.dist < 0.25) continue;

        let dOut = hit.dist + nextGaussian(rng) * (0.008 + 0.008 * hit.dist * hit.dist);
        const isPoint = !hit.isFloor && profile === 'arcore_hittest_only' && rng() < 0.45;
        // Specular short outlier on 2.5% of rays
        if (rng() < 0.025) {
          dOut *= 0.35 + rng() * 0.4;
        }
        dOut = Math.max(0.2, dOut);

        // Simulate ARCore INITIALIZED_TO_IDENTITY (0,1,0) normal on 30% of point hits
        const identityNorm = isPoint && rng() < 0.3;
        hits.push({
          rayId: r,
          entityType: isPoint ? 'point' : 'plane',
          originX: cameraPose.px,
          originY: cameraPose.py,
          originZ: cameraPose.pz,
          dirX: dx,
          dirY: dy,
          dirZ: dz,
          hitX: cameraPose.px + dx * dOut,
          hitY: cameraPose.py + dy * dOut,
          hitZ: cameraPose.pz + dz * dOut,
          normalX: identityNorm ? 0 : hit.nx,
          normalY: identityNorm ? 1 : hit.ny,
          normalZ: identityNorm ? 0 : hit.nz,
          distance: dOut,
        });
      }

      // Strided Android CPU depth buffer (48x27 representing 160x90 strided ~3x)
      if (profile === 'arcore_raw' || profile === 'arcore_smooth') {
        const w = 48;
        const h = 27;
        const isRaw = profile === 'arcore_raw';
        const data = new Uint16Array(w * h);
        const scale = 0.001; // millimeters

        for (let r = 0; r < h; r++) {
          const nvY = (r + 0.5) / h;
          const ndcY = 1.0 - 2.0 * nvY;
          for (let col = 0; col < w; col++) {
            const nvX = (col + 0.5) / w;
            const ndcX = 2.0 * nvX - 1.0;

            const vx = ndcX * invP0;
            const vy = ndcY * invP5;
            const vz = -1.0;
            const vLen = Math.hypot(vx, vy, vz);
            const ux = vx / vLen;
            const uy = vy / vLen;
            const uz = vz / vLen;

            const dx = camMatrix[0] * ux + camMatrix[4] * uy + camMatrix[8] * uz;
            const dy = camMatrix[1] * ux + camMatrix[5] * uy + camMatrix[9] * uz;
            const dz = camMatrix[2] * ux + camMatrix[6] * uy + camMatrix[10] * uz;

            const hit = raycastSyntheticRoom(
              room,
              timeSec,
              cameraPose.px,
              cameraPose.py,
              cameraPose.pz,
              dx,
              dy,
              dz,
              4.6,
              floorOffsetY,
            );
            if (!hit) continue;

            // Dark/glass dropout in raw mode
            if (isRaw && hit.box?.darkDropout && rng() < hit.box.darkDropout) {
              data[r * w + col] = 0;
              continue;
            }

            // Convert Euclidean hit distance to orthogonal camera -Z depth (W3C WebXR Depth spec!)
            let zLinear = hit.dist * -uz;

            // ARCore quadratic noise sigma(d) = 0.008 + 0.008*d^2
            const sigma = 0.008 + 0.008 * zLinear * zLinear;
            zLinear += nextGaussian(rng) * sigma;

            // Smooth-depth stationary relief decay (pulls toward mean scene depth ~2.2m when static)
            if (!isRaw && wp.isStationary) {
              zLinear = zLinear * 0.72 + 2.2 * 0.28;
            }

            // 2.5% specular short stray outliers (0.35-0.75 * d)
            if (rng() < 0.025) {
              zLinear *= 0.35 + rng() * 0.4;
            }

            if (zLinear < 0.15 || zLinear > 4.5) continue;
            data[r * w + col] = Math.min(65535, Math.round(zLinear / scale));
          }
        }

        cpuDepth = {
          width: w,
          height: h,
          rawValueToMeters: scale,
          isFloat: false,
          isRaw,
          data,
          uvMat,
          projMatrix,
          camMatrix,
        };
      }
    }

    frames.push({
      timestampMs,
      cameraPose,
      cameraMatrix: camMatrix,
      projMatrix,
      planes,
      meshes,
      hits,
      cpuDepth,
    });
  }

  return frames;
}
