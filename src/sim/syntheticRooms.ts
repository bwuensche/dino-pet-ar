/**
 * Five canonical ground-truth 3D synthetic rooms for deterministic local spatial scanning
 * benchmarks (Vitest CI) and interactive Desktop Visual Test Ground (`?testground=1`).
 *
 * Pure TypeScript — zero Three.js or DOM imports.
 */

export type SyntheticRoomId =
  | 'living_rotated_35'
  | 'sectional_rotated_45'
  | 'chair_forest_dark'
  | 'dynamic_intruder'
  | 'floor_drift_tilt'
  | 'cluttered_living_room';

export const ALL_SYNTHETIC_ROOM_IDS: readonly SyntheticRoomId[] = [
  'living_rotated_35',
  'sectional_rotated_45',
  'chair_forest_dark',
  'dynamic_intruder',
  'floor_drift_tilt',
  'cluttered_living_room',
];

export type BoxKind = 'floor' | 'wall' | 'solid' | 'tabletop' | 'leg' | 'perch' | 'transient' | 'clutter';

export interface OrientedBox3D {
  id: string;
  label: string;
  kind: BoxKind;
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  /** Orientation angle in XZ plane (radians). Local +U = (cos(yaw), sin(yaw)), +V = (-sin(yaw), cos(yaw)). */
  yaw: number;
  minY: number;
  maxY: number;
  /** Optional probability [0..1] of depth dropout on dark/glossy surfaces in raw mode. */
  darkDropout?: number;
  /** Optional temporal visibility window in seconds (for dynamic intruders). */
  activeFromSec?: number;
  activeUntilSec?: number;
  /** Optional relocation event in seconds (simulates moving a chair mid-session). */
  movedAtSec?: number;
  movedDx?: number;
  movedDz?: number;
  /** Semantic group ID (e.g., to group L-sectional halves or table + legs). */
  groupId?: string;
}

export interface CanonicalRoute {
  name: string;
  startX: number;
  startZ: number;
  goalX: number;
  goalZ: number;
}

export interface SyntheticRoomSpec {
  id: SyntheticRoomId;
  title: string;
  description: string;
  /** Dominant room rotation in radians relative to world +X/+Z. */
  roomYaw: number;
  halfWidth: number;
  halfDepth: number;
  floorY: number;
  /** Optional simulated SLAM vertical floor jump injected after `floorDriftAtSec`. */
  floorDriftAtSec?: number;
  floorDriftDeltaY?: number;
  /** Optional floor tilt amplitude (radians) for drift/tilt stress test. */
  floorTiltRad?: number;
  boxes: OrientedBox3D[];
  routes: CanonicalRoute[];
}

export interface BoxTransformAtTime {
  active: boolean;
  cx: number;
  cz: number;
}

export function getBoxStateAtTime(box: OrientedBox3D, timeSec: number): BoxTransformAtTime {
  if (box.activeFromSec !== undefined && timeSec < box.activeFromSec) {
    return { active: false, cx: box.cx, cz: box.cz };
  }
  if (box.activeUntilSec !== undefined && timeSec > box.activeUntilSec) {
    return { active: false, cx: box.cx, cz: box.cz };
  }
  if (box.movedAtSec !== undefined && timeSec >= box.movedAtSec) {
    return {
      active: true,
      cx: box.cx + (box.movedDx ?? 0),
      cz: box.cz + (box.movedDz ?? 0),
    };
  }
  return { active: true, cx: box.cx, cz: box.cz };
}

/** Transforms room-local (lx, lz) into rotated world (wx, wz). */
function roomLocalToWorld(lx: number, lz: number, roomYaw: number): { x: number; z: number } {
  const c = Math.cos(roomYaw);
  const s = Math.sin(roomYaw);
  return {
    x: lx * c - lz * s,
    z: lx * s + lz * c,
  };
}

function makeRoomBox(
  roomYaw: number,
  spec: {
    id: string;
    label: string;
    kind: BoxKind;
    lx: number;
    lz: number;
    w: number;
    d: number;
    localYaw?: number;
    minY: number;
    maxY: number;
    darkDropout?: number;
    activeFromSec?: number;
    activeUntilSec?: number;
    movedAtSec?: number;
    movedLocalDx?: number;
    movedLocalDz?: number;
    groupId?: string;
  },
): OrientedBox3D {
  const wPos = roomLocalToWorld(spec.lx, spec.lz, roomYaw);
  const moved =
    spec.movedLocalDx !== undefined || spec.movedLocalDz !== undefined
      ? roomLocalToWorld(spec.movedLocalDx ?? 0, spec.movedLocalDz ?? 0, roomYaw)
      : null;
  return {
    id: spec.id,
    label: spec.label,
    kind: spec.kind,
    cx: wPos.x,
    cz: wPos.z,
    hx: spec.w * 0.5,
    hz: spec.d * 0.5,
    yaw: roomYaw + (spec.localYaw ?? 0),
    minY: spec.minY,
    maxY: spec.maxY,
    darkDropout: spec.darkDropout,
    activeFromSec: spec.activeFromSec,
    activeUntilSec: spec.activeUntilSec,
    movedAtSec: spec.movedAtSec,
    movedDx: moved?.x,
    movedDz: moved?.z,
    groupId: spec.groupId,
  };
}

function makePerimeterWalls(roomYaw: number, halfW: number, halfD: number, height = 2.4): OrientedBox3D[] {
  const t = 0.1;
  return [
    makeRoomBox(roomYaw, {
      id: 'wall_back',
      label: 'wall_face',
      kind: 'wall',
      lx: 0,
      lz: -halfD - t * 0.5,
      w: halfW * 2 + t * 2,
      d: t,
      minY: 0,
      maxY: height,
    }),
    makeRoomBox(roomYaw, {
      id: 'wall_front',
      label: 'wall_face',
      kind: 'wall',
      lx: 0,
      lz: halfD + t * 0.5,
      w: halfW * 2 + t * 2,
      d: t,
      minY: 0,
      maxY: height,
    }),
    makeRoomBox(roomYaw, {
      id: 'wall_left',
      label: 'wall_face',
      kind: 'wall',
      lx: -halfW - t * 0.5,
      lz: 0,
      w: t,
      d: halfD * 2,
      minY: 0,
      maxY: height,
    }),
    makeRoomBox(roomYaw, {
      id: 'wall_right',
      label: 'wall_face',
      kind: 'wall',
      lx: halfW + t * 0.5,
      lz: 0,
      w: t,
      d: halfD * 2,
      minY: 0,
      maxY: height,
    }),
  ];
}

function makeFourLegTable(
  roomYaw: number,
  idPrefix: string,
  lx: number,
  lz: number,
  w: number,
  d: number,
  topMinY: number,
  topMaxY: number,
  legSize = 0.045,
): OrientedBox3D[] {
  const insetX = w * 0.5 - legSize * 0.5 - 0.03;
  const insetZ = d * 0.5 - legSize * 0.5 - 0.03;
  const boxes: OrientedBox3D[] = [
    makeRoomBox(roomYaw, {
      id: `${idPrefix}_top`,
      label: 'table',
      kind: 'tabletop',
      lx,
      lz,
      w,
      d,
      minY: topMinY,
      maxY: topMaxY,
      groupId: idPrefix,
    }),
  ];
  const legCoords: Array<[number, number]> = [
    [-insetX, -insetZ],
    [insetX, -insetZ],
    [-insetX, insetZ],
    [insetX, insetZ],
  ];
  for (let i = 0; i < legCoords.length; i++) {
    const [dx, dz] = legCoords[i];
    boxes.push(
      makeRoomBox(roomYaw, {
        id: `${idPrefix}_leg_${i}`,
        label: 'table',
        kind: 'leg',
        lx: lx + dx,
        lz: lz + dz,
        w: legSize,
        d: legSize,
        minY: 0,
        maxY: topMinY,
        groupId: idPrefix,
      }),
    );
  }
  return boxes;
}

function makeRoute(
  roomYaw: number,
  name: string,
  sx: number,
  sz: number,
  gx: number,
  gz: number,
): CanonicalRoute {
  const s = roomLocalToWorld(sx, sz, roomYaw);
  const g = roomLocalToWorld(gx, gz, roomYaw);
  return { name, startX: s.x, startZ: s.z, goalX: g.x, goalZ: g.z };
}

export function createSyntheticRoom(id: SyntheticRoomId): SyntheticRoomSpec {
  switch (id) {
    case 'living_rotated_35': {
      const yaw = (35 * Math.PI) / 180;
      const halfW = 2.4;
      const halfD = 2.2;
      const boxes: OrientedBox3D[] = [
        ...makePerimeterWalls(yaw, halfW, halfD),
        // 35-deg rotated couch (2.2 x 0.9 m) against back wall (z in [-2.15, -1.25])
        makeRoomBox(yaw, {
          id: 'couch_main',
          label: 'couch',
          kind: 'solid',
          lx: -0.35,
          lz: -1.68,
          w: 2.2,
          d: 0.9,
          minY: 0,
          maxY: 0.46,
        }),
        // Solid ottoman to the left-front
        makeRoomBox(yaw, {
          id: 'ottoman',
          label: 'ottoman',
          kind: 'solid',
          lx: -1.45,
          lz: -0.25,
          w: 0.72,
          d: 0.62,
          minY: 0,
          maxY: 0.4,
        }),
        // 4-legged dining table (1.4 x 1.0 m) leaving a 0.65m walkable aisle from couch (couch maxZ=-1.23, table minZ=-0.56 -> 0.67m aisle!)
        ...makeFourLegTable(yaw, 'dining_table', 0.85, 0.25, 1.4, 1.0, 0.7, 0.75, 0.045),
        // High wall shelf perch above couch
        makeRoomBox(yaw, {
          id: 'wall_shelf',
          label: 'shelf',
          kind: 'perch',
          lx: -0.35,
          lz: -2.04,
          w: 1.3,
          d: 0.28,
          minY: 1.46,
          maxY: 1.5,
        }),
      ];
      return {
        id,
        title: '35° Rotated Living Room',
        description:
          '35°-rotated couch (2.2×0.9m), ottoman, 4-legged dining table with 0.65m aisle & under-table hideout, plus high shelf.',
        roomYaw: yaw,
        halfWidth: halfW,
        halfDepth: halfD,
        floorY: 0,
        boxes,
        routes: [
          makeRoute(yaw, 'aisle_pass', -0.9, -0.88, 1.6, -0.88),
          makeRoute(yaw, 'under_table_hideout', -0.3, 0.9, 0.85, 0.25),
          makeRoute(yaw, 'around_ottoman', -1.5, 0.9, -0.3, -0.88),
        ],
      };
    }

    case 'sectional_rotated_45': {
      const yaw = (45 * Math.PI) / 180;
      const halfW = 2.5;
      const halfD = 2.4;
      const boxes: OrientedBox3D[] = [
        ...makePerimeterWalls(yaw, halfW, halfD),
        // L-shaped sectional sofa (long wing 2.4x0.9m + chaise wing 0.9x1.3m, empty inner alcove!)
        makeRoomBox(yaw, {
          id: 'sectional_long',
          label: 'couch',
          kind: 'solid',
          lx: -0.2,
          lz: -1.65,
          w: 2.4,
          d: 0.9,
          minY: 0,
          maxY: 0.45,
          groupId: 'sectional',
        }),
        makeRoomBox(yaw, {
          id: 'sectional_chaise',
          label: 'couch',
          kind: 'solid',
          lx: -0.95,
          lz: -0.55,
          w: 0.9,
          d: 1.3,
          minY: 0,
          maxY: 0.45,
          groupId: 'sectional',
        }),
        // Coffee table tucked in open space opposite the L-alcove
        ...makeFourLegTable(yaw, 'coffee_table', 0.55, 0.15, 0.86, 0.86, 0.42, 0.46, 0.045),
      ];
      return {
        id,
        title: '45° L-Sectional Room',
        description:
          '45°-rotated L-shaped sectional sofa (tests fill-ratio non-convex split) + square coffee table.',
        roomYaw: yaw,
        halfWidth: halfW,
        halfDepth: halfD,
        floorY: 0,
        boxes,
        routes: [
          makeRoute(yaw, 'into_L_alcove', 1.4, 1.2, 0.15, -0.75),
          makeRoute(yaw, 'around_coffee_table', -0.2, 1.35, 1.5, -0.7),
        ],
      };
    }

    case 'chair_forest_dark': {
      const yaw = (18 * Math.PI) / 180;
      const halfW = 2.4;
      const halfD = 2.3;
      const boxes: OrientedBox3D[] = [
        ...makePerimeterWalls(yaw, halfW, halfD),
        // Dining table (1.5 x 1.0 m)
        ...makeFourLegTable(yaw, 'forest_table', 0.1, -0.1, 1.5, 1.0, 0.71, 0.76, 0.045),
        // 4 dining chairs (4 thin legs each = 16 legs total)
        ...makeFourLegTable(yaw, 'chair_n', 0.1, -0.88, 0.46, 0.46, 0.43, 0.47, 0.04),
        ...makeFourLegTable(yaw, 'chair_s', 0.1, 0.68, 0.46, 0.46, 0.43, 0.47, 0.04),
        ...makeFourLegTable(yaw, 'chair_w', -0.92, -0.1, 0.46, 0.46, 0.43, 0.47, 0.04),
        ...makeFourLegTable(yaw, 'chair_e', 1.12, -0.1, 0.46, 0.46, 0.43, 0.47, 0.04),
        // Dark low-albedo console with 40% depth dropout
        makeRoomBox(yaw, {
          id: 'dark_console',
          label: 'storage',
          kind: 'solid',
          lx: -0.1,
          lz: -1.92,
          w: 1.4,
          d: 0.46,
          minY: 0,
          maxY: 0.78,
          darkDropout: 0.4,
        }),
      ];
      return {
        id,
        title: 'Chair Forest & Dark Console',
        description:
          'Dining table + 4 chairs (20 thin legs) + dark low-albedo console with 40% raw-depth dropout.',
        roomYaw: yaw,
        halfWidth: halfW,
        halfDepth: halfD,
        floorY: 0,
        boxes,
        routes: [
          makeRoute(yaw, 'perimeter_walk', -1.65, 1.4, 1.65, 1.4),
          makeRoute(yaw, 'side_aisle', 1.75, 1.35, 1.75, -1.35),
        ],
      };
    }

    case 'dynamic_intruder': {
      const yaw = (20 * Math.PI) / 180;
      const halfW = 2.4;
      const halfD = 2.2;
      const boxes: OrientedBox3D[] = [
        ...makePerimeterWalls(yaw, halfW, halfD),
        makeRoomBox(yaw, {
          id: 'dyn_couch',
          label: 'couch',
          kind: 'solid',
          lx: -0.2,
          lz: -1.65,
          w: 2.0,
          d: 0.86,
          minY: 0,
          maxY: 0.45,
        }),
        // Transient user leg crossing open floor for 1.0s (t = 2.0..3.0s)
        makeRoomBox(yaw, {
          id: 'transient_leg',
          label: 'other',
          kind: 'transient',
          lx: 0.0,
          lz: 0.15,
          w: 0.22,
          d: 0.22,
          minY: 0,
          maxY: 0.85,
          activeFromSec: 2.0,
          activeUntilSec: 3.0,
        }),
        // Solid chair that relocates 0.90m right at t = 5.0s!
        makeRoomBox(yaw, {
          id: 'moving_chair',
          label: 'chair',
          kind: 'solid',
          lx: -0.95,
          lz: 0.2,
          w: 0.56,
          d: 0.56,
          minY: 0,
          maxY: 0.54,
          movedAtSec: 5.0,
          movedLocalDx: 1.75,
          movedLocalDz: 0.2,
        }),
      ];
      return {
        id,
        title: 'Dynamic Intruder & Moved Chair',
        description:
          'Walking leg crosses open floor (t=2–3s) + chair slides 1.75m mid-scan (t=5s); tests DDA carving recovery.',
        roomYaw: yaw,
        halfWidth: halfW,
        halfDepth: halfD,
        floorY: 0,
        boxes,
        routes: [
          makeRoute(yaw, 'through_cleared_intruder', -1.2, 0.15, 0.4, 0.15),
          makeRoute(yaw, 'through_old_chair_spot', -1.5, 0.9, -0.95, -0.6),
        ],
      };
    }

    case 'floor_drift_tilt': {
      const yaw = (25 * Math.PI) / 180;
      const halfW = 2.4;
      const halfD = 2.2;
      const boxes: OrientedBox3D[] = [
        ...makePerimeterWalls(yaw, halfW, halfD),
        makeRoomBox(yaw, {
          id: 'drift_couch',
          label: 'couch',
          kind: 'solid',
          lx: -0.3,
          lz: -1.65,
          w: 2.0,
          d: 0.88,
          minY: 0,
          maxY: 0.46,
        }),
        ...makeFourLegTable(yaw, 'drift_table', 0.85, 0.2, 1.3, 0.92, 0.68, 0.73, 0.045),
        makeRoomBox(yaw, {
          id: 'drift_shelf',
          label: 'shelf',
          kind: 'perch',
          lx: -0.3,
          lz: -2.04,
          w: 1.2,
          d: 0.26,
          minY: 1.44,
          maxY: 1.48,
        }),
      ];
      return {
        id,
        title: 'SLAM Floor Drift (+5cm) & 1.5° Tilt',
        description: 'Injects a +5 cm SLAM vertical jump at t=5s and slight 1.5° floor ripple.',
        roomYaw: yaw,
        halfWidth: halfW,
        halfDepth: halfD,
        floorY: 0,
        floorDriftAtSec: 5.0,
        floorDriftDeltaY: 0.05,
        floorTiltRad: (1.5 * Math.PI) / 180,
        boxes,
        routes: [
          makeRoute(yaw, 'open_aisle', -1.2, -0.8, 1.5, -0.8),
          makeRoute(yaw, 'under_drift_table', -0.4, 0.9, 0.85, 0.2),
        ],
      };
    }

    case 'cluttered_living_room': {
      const yaw = (28 * Math.PI) / 180;
      const halfW = 2.4;
      const halfD = 2.2;
      const boxes: OrientedBox3D[] = [
        ...makePerimeterWalls(yaw, halfW, halfD),
        // Real furniture: rotated couch (2.1 x 0.88 m) against back wall (maxZ = -1.21)
        makeRoomBox(yaw, {
          id: 'clutter_couch',
          label: 'couch',
          kind: 'solid',
          lx: -0.25,
          lz: -1.65,
          w: 2.1,
          d: 0.88,
          minY: 0,
          maxY: 0.45,
        }),
        // Real furniture: 4-legged coffee table (1.15 x 0.72 m, minZ = -0.71 -> tight 0.50 m aisle from couch!)
        ...makeFourLegTable(yaw, 'clutter_coffee_table', 0.15, -0.35, 1.15, 0.72, 0.42, 0.46, 0.045),
        // Floor clutter (should be IGNORED by furniture-only filter so dinos never snag on small floor items!)
        makeRoomBox(yaw, {
          id: 'floor_shoes',
          label: 'shoes',
          kind: 'clutter',
          lx: -0.95,
          lz: 0.45,
          w: 0.28,
          d: 0.16,
          minY: 0,
          maxY: 0.14,
        }),
        makeRoomBox(yaw, {
          id: 'floor_toy_box',
          label: 'toy_box',
          kind: 'clutter',
          lx: 0.05,
          lz: 0.78,
          w: 0.34,
          d: 0.28,
          minY: 0,
          maxY: 0.24,
        }),
        makeRoomBox(yaw, {
          id: 'floor_pillow',
          label: 'pillow',
          kind: 'clutter',
          lx: 1.05,
          lz: 0.52,
          w: 0.36,
          d: 0.32,
          minY: 0,
          maxY: 0.26,
        }),
        // Tabletop clutter (mug + book stack resting on top of the 0.46m coffee table — must NOT fracture hop surface!)
        makeRoomBox(yaw, {
          id: 'table_mug',
          label: 'mug',
          kind: 'clutter',
          lx: 0.38,
          lz: -0.28,
          w: 0.1,
          d: 0.1,
          minY: 0.46,
          maxY: 0.59,
        }),
        makeRoomBox(yaw, {
          id: 'table_books',
          label: 'books',
          kind: 'clutter',
          lx: -0.1,
          lz: -0.42,
          w: 0.24,
          d: 0.18,
          minY: 0.46,
          maxY: 0.56,
        }),
      ];
      return {
        id,
        title: 'Cluttered Living Room (Shoes, Toys & Mugs)',
        description:
          'Tests furniture-only filtering: shoes/toys/pillows on floor + mugs/books on a coffee table + tight 0.50m aisle.',
        roomYaw: yaw,
        halfWidth: halfW,
        halfDepth: halfD,
        floorY: 0,
        boxes,
        routes: [
          makeRoute(yaw, 'through_floor_clutter', -1.45, 0.55, 1.45, 0.55),
          makeRoute(yaw, 'tight_couch_table_aisle', -1.25, -0.96, 1.35, -0.96),
          makeRoute(yaw, 'under_cluttered_table', -0.2, 1.15, 0.15, -0.35),
        ],
      };
    }
    default: {
      const exhaustive: never = id;
      throw new Error(`Unknown synthetic room: ${String(exhaustive)}`);
    }
  }
}

/** Tests whether world `(x, z)` lies inside an `OrientedBox3D` footprint (with optional extra padding). */
export function isPointInOrientedBoxXZ(
  box: OrientedBox3D,
  x: number,
  z: number,
  timeSec = 15.0,
  pad = 0,
): boolean {
  const st = getBoxStateAtTime(box, timeSec);
  if (!st.active) return false;
  const dx = x - st.cx;
  const dz = z - st.cz;
  const c = Math.cos(box.yaw);
  const s = Math.sin(box.yaw);
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  return Math.abs(lx) <= box.hx + pad && Math.abs(lz) <= box.hz + pad;
}

/** Tests whether world `(x, z)` lies inside the interior playable boundary of the rotated synthetic room. */
export function isInsideSyntheticRoomXZ(room: SyntheticRoomSpec, x: number, z: number, inset = 0): boolean {
  const c = Math.cos(room.roomYaw);
  const s = Math.sin(room.roomYaw);
  const lx = x * c + z * s;
  const lz = -x * s + z * c;
  return Math.abs(lx) <= room.halfWidth - inset && Math.abs(lz) <= room.halfDepth - inset;
}

export interface RoomRayHit {
  dist: number;
  hitX: number;
  hitY: number;
  hitZ: number;
  nx: number;
  ny: number;
  nz: number;
  box: OrientedBox3D | null;
  isFloor: boolean;
}

/**
 * Exact analytical ray-vs-room intersection against floor plane + all active `OrientedBox3D`s.
 */
export function raycastSyntheticRoom(
  room: SyntheticRoomSpec,
  timeSec: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist = 6.0,
  floorOffsetY = 0,
): RoomRayHit | null {
  let bestT = maxDist;
  let bestNx = 0;
  let bestNy = 1;
  let bestNz = 0;
  let bestBox: OrientedBox3D | null = null;
  let isFloor = false;

  const baseFloorY = room.floorY + floorOffsetY;

  // 1. Floor plane intersection (with subtle sinusoidal ripple / optional tilt)
  if (dy < -1e-5) {
    const tFloor = (baseFloorY - oy) / dy;
    if (tFloor > 0.05 && tFloor < bestT) {
      const fx = ox + dx * tFloor;
      const fz = oz + dz * tFloor;
      if (isInsideSyntheticRoomXZ(room, fx, fz, -0.2)) {
        bestT = tFloor;
        bestNx = 0;
        bestNy = 1;
        bestNz = 0;
        bestBox = null;
        isFloor = true;
      }
    }
  }

  // 2. Analytical ray-vs-OBB slab intersection for every active 3D box
  for (let i = 0; i < room.boxes.length; i++) {
    const box = room.boxes[i];
    const st = getBoxStateAtTime(box, timeSec);
    if (!st.active) continue;

    const c = Math.cos(box.yaw);
    const s = Math.sin(box.yaw);

    // Transform ray origin & direction into box-local space
    const relOx = ox - st.cx;
    const relOz = oz - st.cz;
    const lox = relOx * c + relOz * s;
    const loz = -relOx * s + relOz * c;
    const loy = oy - floorOffsetY;

    const ldx = dx * c + dz * s;
    const ldz = -dx * s + dz * c;
    const ldy = dy;

    let tMin = 0.05;
    let tMax = bestT;
    let hitAxis = -1;
    let hitSign = 1;

    // X slab [-hx, +hx]
    if (Math.abs(ldx) < 1e-8) {
      if (lox < -box.hx || lox > box.hx) continue;
    } else {
      const inv = 1 / ldx;
      let t1 = (-box.hx - lox) * inv;
      let t2 = (box.hx - lox) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tMin) {
        tMin = t1;
        hitAxis = 0;
        hitSign = sign;
      }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    // Y slab [minY, maxY]
    if (Math.abs(ldy) < 1e-8) {
      if (loy < box.minY || loy > box.maxY) continue;
    } else {
      const inv = 1 / ldy;
      let t1 = (box.minY - loy) * inv;
      let t2 = (box.maxY - loy) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tMin) {
        tMin = t1;
        hitAxis = 1;
        hitSign = sign;
      }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    // Z slab [-hz, +hz]
    if (Math.abs(ldz) < 1e-8) {
      if (loz < -box.hz || loz > box.hz) continue;
    } else {
      const inv = 1 / ldz;
      let t1 = (-box.hz - loz) * inv;
      let t2 = (box.hz - loz) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tMin) {
        tMin = t1;
        hitAxis = 2;
        hitSign = sign;
      }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (hitAxis >= 0 && tMin > 0.05 && tMin < bestT) {
      bestT = tMin;
      bestBox = box;
      isFloor = false;
      if (hitAxis === 0) {
        bestNx = hitSign * c;
        bestNy = 0;
        bestNz = hitSign * s;
      } else if (hitAxis === 1) {
        bestNx = 0;
        bestNy = hitSign;
        bestNz = 0;
      } else {
        bestNx = -hitSign * s;
        bestNy = 0;
        bestNz = hitSign * c;
      }
    }
  }

  if (!isFloor && !bestBox) return null;

  let hitY = oy + dy * bestT;
  const hitX = ox + dx * bestT;
  const hitZ = oz + dz * bestT;
  if (isFloor && room.floorTiltRad) {
    // Gentle floor tilt + ±1.5cm sinusoidal floor ripple
    hitY += Math.sin(hitX * 1.4) * 0.015 + hitX * Math.tan(room.floorTiltRad) * 0.25;
  }

  return {
    dist: bestT,
    hitX,
    hitY,
    hitZ,
    nx: bestNx,
    ny: bestNy,
    nz: bestNz,
    box: bestBox,
    isFloor,
  };
}

/** Returns the 4 world-space XZ corners of an `OrientedBox3D` at `timeSec`. */
export function getOrientedBoxCornersXZ(box: OrientedBox3D, timeSec = 15.0): Array<{ x: number; z: number }> {
  const st = getBoxStateAtTime(box, timeSec);
  const c = Math.cos(box.yaw);
  const s = Math.sin(box.yaw);
  const ux = c * box.hx;
  const uz = s * box.hx;
  const vx = -s * box.hz;
  const vz = c * box.hz;
  return [
    { x: st.cx - ux - vx, z: st.cz - uz - vz },
    { x: st.cx + ux - vx, z: st.cz + uz - vz },
    { x: st.cx + ux + vx, z: st.cz + uz + vz },
    { x: st.cx - ux + vx, z: st.cz - uz + vz },
  ];
}
