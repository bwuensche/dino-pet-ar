import { computeSquaredEDT, isPointInOBB, type OBB2D } from './spatial/obb.ts';

export interface Vec2 {
  x: number;
  z: number;
}

export interface RectObstacle {
  id: string;
  label?: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height in meters above floorY (e.g. 0.44m for a couch). */
  height?: number;
  /** Optional tight Oriented Bounding Box (eliminates AABB overshoot on rotated rooms). */
  obb?: OBB2D;
  /** True for elevated tabletops with verified open clearance underneath (legs live in BlockedGrid). */
  openUnderneath?: boolean;
}

export interface HopSurface {
  id: string;
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** World Y height of the walkable top surface. */
  surfaceY: number;
  /** Walkable floor points right outside the perimeter where the dino launches/lands. */
  launchPoints: Vec2[];
  /** Optional exact oriented footprint for rotated couches/tables. */
  obb?: OBB2D;
}

/** High-altitude horizontal perch (wall shelf, cabinet top, sofa back, tall table > 0.72m) for flying species! */
export interface HighRoostSpot {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Optional oriented footprint for rotated shelves. */
  obb?: OBB2D;
}

/** Vertical wall / window-frame cling anchor for pterodactyl wing-wrist claw clinging! */
export interface WallClingSpot {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  /** Horizontal unit normal pointing INTO the room away from the wall face. */
  nx: number;
  nz: number;
}

export interface HideoutEntry {
  /** Walkable floor spot just outside the table edge (entry & pounce-out landing). */
  outX: number;
  outZ: number;
  /** Sneaky peeking spot tucked right beneath the table edge so eyes/snout peek out! */
  peekX: number;
  peekZ: number;
  /** Facing yaw looking outward from beneath the table. */
  outYaw: number;
}

/** Covered under-table / under-desk hideout where dinos disappear beneath the top and lurk/peek out! */
export interface HideoutSpot {
  id: string;
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** World Y height of the tabletop underside clearance. */
  ceilingY: number;
  /** Tucked-in hiding center completely underneath the tabletop. */
  hideX: number;
  hideZ: number;
  /** Candidate entry/peek edges around the table perimeter. */
  entryPoints: HideoutEntry[];
  /** Optional oriented tabletop footprint for rotated tables & inset occlusion slabs. */
  obb?: OBB2D;
}

/** Verified vertical wall segment for wall-aware floor steering & 3D flight avoidance. */
export interface WallPlaneBound {
  /** Inward unit normal pointing INTO the room away from the wall face. */
  nx: number;
  nz: number;
  /** Signed plane offset `nx * cx + nz * cz`. */
  offset: number;
  /** Center XZ of the wall segment. */
  cx: number;
  cz: number;
  /** Half-length along wall tangent `(-nz, nx)` so partial divider walls never slice the whole room. */
  halfSpan: number;
  minY: number;
  maxY: number;
}

/**
 * Circular floor sanctuary footprint of the Cozy Floor Nest so roaming dinos naturally curve
 * around the twig basket, eggshell, ferns, pond, toadstools & Lv 8 vine arch instead of clipping
 * straight through them, while intentional bedtime / hatching hops enter & exit via the open front rim.
 */
export interface NestZone {
  x: number;
  z: number;
  /** Dino-center avoidance radius in meters (`0.40 m` at Lv 1, `0.46 m` at Lv 2–8). */
  radius: number;
  /** Unit vector pointing out of the open front entrance of the nest (`+Z` default: `(0, 1)`). */
  entryDirX?: number;
  entryDirZ?: number;
}

export interface ObstacleClearanceResult {
  /** Signed clearance in meters outside the pet safety margin (`<= 0` = touching/inside obstacle). */
  clearance: number;
  /** Outward unit normal pointing AWAY from the nearest obstacle/wall into open space. */
  nx: number;
  nz: number;
}

export interface FloorPathResult {
  path: Vec2[];
  /** True when the clamped goal cell was actually reached (false when walled off / best-effort fallback). */
  reachable: boolean;
}

/**
 * Dense 2D floor occupancy grid rasterized from real-world Quest 3 `global mesh`
 * triangles, angled furniture, chair legs, and wall planes in the dino's collision height band.
 * Pure TypeScript (zero Three.js / WebXR DOM imports).
 */
export interface BlockedGrid {
  originX: number;
  originZ: number;
  cellSize: number;
  cols: number;
  rows: number;
  /** 1 = blocked (inflated by `hardRadiusM` / dino core radius), 0 = walkable */
  cells: Uint8Array;
  /** Tight hard collision core radius (meters) used to build `cells` (soft aisle-centering stays in `edtDistSq`). */
  hardRadiusM?: number;
  /** Optional squared Euclidean Distance Transform (meters²) from un-dilated obstacles for aisle-safe A*. */
  edtDistSq?: Float32Array;
  /** Optional observed cell mask (1 = seen by camera/planes/meshes). */
  observedMask?: Uint8Array;
  /** Optional flood-filled connected walkable component from dino/nest anchor (1 = reachable inside room). */
  reachableMask?: Uint8Array;
  /** Optional upper-air obstacle mask (0.92–2.40 m walls/tall shelves) for obstacle-aware flight! */
  airBlockedCells?: Uint8Array;
  /** Optional squared EDT (meters²) for upper-air obstacles so flying species bank cleanly around walls! */
  airEdtDistSq?: Float32Array;
}

/** Returns the active hard collision radius (tight core when two-tier EDT is active, else `area.margin`). */
export function getEffectiveHardMargin(area: RoomPlayArea): number {
  const hr = area.blockedGrid?.hardRadiusM;
  return hr !== undefined && hr > 0 ? Math.min(area.margin, hr) : area.margin;
}

export interface RoomPlayArea {
  /** Center of walkable play area on floor (meters). */
  centerX: number;
  centerZ: number;
  /** Half-extents of bounding floor rectangle (meters). */
  halfWidth: number;
  halfDepth: number;
  /** Floor height in world Y meters. */
  floorY: number;
  /** Wall/obstacle safety padding for dino radius (~0.24m). */
  margin: number;
  obstacles: RectObstacle[];
  /** Optional fine-grained occupancy grid from Quest 3 global room mesh & planes. */
  blockedGrid?: BlockedGrid | null;
  /** Verified vertical wall plane segments for wall-aware floor steering & 3D flight containment. */
  wallPlanes?: WallPlaneBound[];
  /** Elevated horizontal surfaces (couches, tables, beds) the dino can hop onto! */
  hopSurfaces: HopSurface[];
  /** High-altitude roost perches (shelves, chair/sofa backs, tall furniture > 0.72m) for flying dinos! */
  highRoosts: HighRoostSpot[];
  /** Vertical wall & window-frame anchors where flying dinos can cling with wing-wrist claws! */
  wallClings: WallClingSpot[];
  /** Covered under-table / under-desk hideouts where dinos can hide beneath and peek out! */
  hideouts?: HideoutSpot[];
  /** Optional circular Cozy Floor Nest sanctuary obstacle (dinos curve around it during normal play). */
  nestZone?: NestZone | null;
}

export const NEST_RADIUS_BASE = 0.38;
export const NEST_RADIUS_UPGRADED = 0.44;
/** Gentle elevation (meters above `floorY`) so dinos sleeping inside the nest rest atop the leaf cushion. */
export const NEST_CUSHION_Y_OFFSET = 0.022;

/** Returns the dino-center avoidance radius for the Cozy Floor Nest at the given Bond Level. */
export function getNestObstacleRadius(bondLevel: number): number {
  return bondLevel >= 2 ? NEST_RADIUS_UPGRADED : NEST_RADIUS_BASE;
}

/** Sets or clears `area.nestZone` cleanly (zero allocations when updating existing zone in place). */
export function setPlayAreaNestZone(
  area: RoomPlayArea,
  x: number,
  z: number,
  bondLevel: number,
  enabled = true,
  entryDirX = 0,
  entryDirZ = 1,
): void {
  if (!enabled || !Number.isFinite(x) || !Number.isFinite(z)) {
    area.nestZone = null;
    return;
  }
  const radius = getNestObstacleRadius(bondLevel);
  const dLen = Math.hypot(entryDirX, entryDirZ);
  const ex = dLen > 1e-4 ? entryDirX / dLen : 0;
  const ez = dLen > 1e-4 ? entryDirZ / dLen : 1;
  if (area.nestZone) {
    area.nestZone.x = x;
    area.nestZone.z = z;
    area.nestZone.radius = radius;
    area.nestZone.entryDirX = ex;
    area.nestZone.entryDirZ = ez;
  } else {
    area.nestZone = { x, z, radius, entryDirX: ex, entryDirZ: ez };
  }
}

/** Returns true when `(x, z)` lies inside the circular Cozy Floor Nest zone (with optional padding). */
export function isPointInNestZone(
  zone: NestZone | null | undefined,
  x: number,
  z: number,
  extraPad = 0,
): boolean {
  if (!zone) return false;
  const r = Math.max(0, zone.radius + extraPad);
  const dx = x - zone.x;
  const dz = z - zone.z;
  return dx * dx + dz * dz < r * r;
}

/**
 * Computes the walkable launch/landing spot right outside the open front rim of the Cozy Floor Nest
 * (opposite the Lv 8 Vine Arch and clear of the Wishing Pond & Keepsake Nook), fanning gracefully
 * around the perimeter if real-world furniture sits directly in front of the nest.
 */
export function getNestFrontEntryPoint(
  area: RoomPlayArea,
  zone?: NestZone | null,
  standoff = 0.08,
  preferToward?: Vec2 | null,
): Vec2 {
  const nz = zone ?? area.nestZone;
  if (!nz) {
    return clampToPlayArea(area, area.centerX, area.centerZ);
  }
  const dirX = nz.entryDirX ?? 0;
  const dirZ = nz.entryDirZ ?? 1;
  const baseAng = Math.atan2(dirZ, dirX);
  const targetR = nz.radius + Math.max(0.03, standoff);

  // For exits toward a specific target (e.g. chasing a ball!), bias toward the front hemisphere side
  // closest to the target while still avoiding the back Vine Arch whenever possible.
  let fanOffsets: readonly number[] = [0, 0.42, -0.42, 0.85, -0.85, 1.32, -1.32, 1.9, -1.9, Math.PI];
  if (preferToward) {
    const toAng = Math.atan2(preferToward.z - nz.z, preferToward.x - nz.x);
    let rel = toAng - baseAng;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    // Clamp preferred exit angle within the open front/side arc (±100°) so exits avoid the back arch
    const clampedRel = Math.max(-1.75, Math.min(1.75, rel));
    fanOffsets = [clampedRel, 0, 0.45, -0.45, 0.95, -0.95, 1.45, -1.45, 2.0, -2.0, Math.PI];
  }

  for (let i = 0; i < fanOffsets.length; i++) {
    const ang = baseAng + fanOffsets[i];
    const cx = nz.x + Math.cos(ang) * targetR;
    const cz = nz.z + Math.sin(ang) * targetR;
    if (isPointWalkable(area, cx, cz) && isPointReachable(area, cx, cz)) {
      return { x: cx, z: cz };
    }
  }
  for (let i = 0; i < fanOffsets.length; i++) {
    const ang = baseAng + fanOffsets[i];
    const cx = nz.x + Math.cos(ang) * targetR;
    const cz = nz.z + Math.sin(ang) * targetR;
    if (isPointWalkable(area, cx, cz)) {
      return { x: cx, z: cz };
    }
  }
  return clampToPlayArea(area, nz.x + dirX * targetR, nz.z + dirZ * targetR);
}

export const MIN_HOP_HEIGHT = 0.16;
export const MAX_HOP_HEIGHT = 0.82;
export const MIN_HIGH_ROOST_HEIGHT = 0.72;
export const MAX_HIGH_ROOST_HEIGHT = 2.28;
export const MIN_HOP_AREA_M2 = 0.25;
export const MIN_HIDEOUT_HEIGHT = 0.34;
export const MAX_HIDEOUT_HEIGHT = 1.05;
const SURFACE_INSET = 0.14;

export function createDefaultPlaypen(centerX = 0, centerZ = 0, floorY = 0, radius = 1.65): RoomPlayArea {
  return {
    centerX,
    centerZ,
    halfWidth: radius,
    halfDepth: radius,
    floorY,
    margin: 0.24,
    obstacles: [],
    blockedGrid: null,
    hopSurfaces: [],
    highRoosts: [],
    wallClings: [],
    hideouts: [],
  };
}

/**
 * Dynamically expands (or shifts, if very far) an open AR floor playpen so tapping or walking
 * anywhere in a large room lets the dino run freely right into view instead of stopping at a
 * tiny 1.75m invisible box around the original nest!
 */
export function expandPlayAreaToInclude(
  area: RoomPlayArea,
  targetX: number,
  targetZ: number,
  padding = 1.25,
  maxHalfExtent = 12,
): boolean {
  if (!Number.isFinite(targetX) || !Number.isFinite(targetZ)) return false;

  const curMinX = area.centerX - area.halfWidth;
  const curMaxX = area.centerX + area.halfWidth;
  const curMinZ = area.centerZ - area.halfDepth;
  const curMaxZ = area.centerZ + area.halfDepth;

  const needMinX = targetX - padding;
  const needMaxX = targetX + padding;
  const needMinZ = targetZ - padding;
  const needMaxZ = targetZ + padding;

  if (needMinX >= curMinX && needMaxX <= curMaxX && needMinZ >= curMinZ && needMaxZ <= curMaxZ) {
    return false;
  }

  let newMinX = Math.min(curMinX, needMinX);
  let newMaxX = Math.max(curMaxX, needMaxX);
  let newMinZ = Math.min(curMinZ, needMinZ);
  let newMaxZ = Math.max(curMaxZ, needMaxZ);

  const maxSpan = maxHalfExtent * 2;
  if (newMaxX - newMinX > maxSpan) {
    if (targetX >= area.centerX) {
      newMinX = newMaxX - maxSpan;
    } else {
      newMaxX = newMinX + maxSpan;
    }
  }
  if (newMaxZ - newMinZ > maxSpan) {
    if (targetZ >= area.centerZ) {
      newMinZ = newMaxZ - maxSpan;
    } else {
      newMaxZ = newMinZ + maxSpan;
    }
  }

  area.centerX = (newMinX + newMaxX) * 0.5;
  area.centerZ = (newMinZ + newMaxZ) * 0.5;
  area.halfWidth = Math.max(1.75, (newMaxX - newMinX) * 0.5);
  area.halfDepth = Math.max(1.75, (newMaxZ - newMinZ) * 0.5);
  return true;
}

/**
 * Rasterizes flat `[x0, z0, x1, z1, ...]` real-world obstacle sample points into a compact
 * inflated 2D occupancy grid so angled couches, chair legs, walls, and unlabeled Quest 3
 * `global mesh` obstacles are avoided accurately without giant Axis-Aligned Box overshoot.
 */
export function buildBlockedGridFromPoints(
  area: RoomPlayArea,
  pointsXZ: ArrayLike<number>,
  cellSize = 0.12,
  inflateRadius = Math.max(0.18, area.margin * 0.85),
): BlockedGrid | null {
  if (pointsXZ.length < 2) return null;

  const originX = area.centerX - area.halfWidth;
  const originZ = area.centerZ - area.halfDepth;
  const spanX = area.halfWidth * 2;
  const spanZ = area.halfDepth * 2;
  const effCell = Math.max(cellSize, spanX / 72, spanZ / 72);
  const cols = Math.max(4, Math.ceil(spanX / effCell));
  const rows = Math.max(4, Math.ceil(spanZ / effCell));
  const raw = new Uint8Array(cols * rows);

  let anyHit = false;
  for (let i = 0; i + 1 < pointsXZ.length; i += 2) {
    const px = pointsXZ[i];
    const pz = pointsXZ[i + 1];
    const cx = Math.floor((px - originX) / effCell);
    const cz = Math.floor((pz - originZ) / effCell);
    if (cx >= 0 && cx < cols && cz >= 0 && cz < rows) {
      raw[cz * cols + cx] = 1;
      anyHit = true;
    }
  }

  if (!anyHit) return null;

  // Dilate occupied cells with a circular brush matching the dino's body radius
  const padCells = Math.max(1, Math.ceil(inflateRadius / effCell));
  const padR2 = (inflateRadius / effCell + 0.15) ** 2;
  const offsets: Array<[number, number]> = [];
  for (let dz = -padCells; dz <= padCells; dz++) {
    for (let dx = -padCells; dx <= padCells; dx++) {
      if (dx * dx + dz * dz <= padR2) {
        offsets.push([dx, dz]);
      }
    }
  }

  const cells = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!raw[r * cols + c]) continue;
      for (let k = 0; k < offsets.length; k++) {
        const nx = c + offsets[k][0];
        const nz = r + offsets[k][1];
        if (nx >= 0 && nx < cols && nz >= 0 && nz < rows) {
          cells[nz * cols + nx] = 1;
        }
      }
    }
  }

  return { originX, originZ, cellSize: effCell, cols, rows, cells };
}

/**
 * Builds an exact pet-radius-inflated `BlockedGrid` from an un-dilated binary occupancy mask
 * via the 2-pass 1D squared Euclidean Distance Transform (`computeSquaredEDT`).
 * Preserves narrow 0.65m aisles accurately without distorting segmented furniture shapes!
 */
export function buildBlockedGridFromMask(
  originX: number,
  originZ: number,
  cols: number,
  rows: number,
  cellSize: number,
  unDilatedMask: Uint8Array,
  petRadiusM = 0.16,
  scratchEdt?: Float32Array,
  hardRadiusM?: number,
): BlockedGrid {
  const edtDistSq = computeSquaredEDT(unDilatedMask, cols, rows, cellSize, scratchEdt);
  const total = cols * rows;
  const cells = new Uint8Array(total);
  const effHard = hardRadiusM !== undefined && hardRadiusM > 0 ? hardRadiusM : petRadiusM;
  const r2 = effHard * effHard;
  for (let i = 0; i < total; i++) {
    if (edtDistSq[i] < r2) {
      cells[i] = 1;
    }
  }
  return { originX, originZ, cellSize, cols, rows, cells, hardRadiusM, edtDistSq };
}

/**
 * Samples BOTH the perimeter edges AND the solid interior of a 2D XZ polygon into `outPointsXZ`
 * at `step` spacing so wide sofas, beds, and dining tables are completely solid inside `BlockedGrid`
 * (preventing hollow centers where a dino could glitch inside a bed or couch!).
 */
export function sampleFilledPolygonXZ(
  points: ReadonlyArray<{ x: number; z: number }>,
  outPointsXZ: number[],
  step = 0.12,
): void {
  const n = points.length;
  if (n < 2) return;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (a.x < minX) minX = a.x;
    if (a.x > maxX) maxX = a.x;
    if (a.z < minZ) minZ = a.z;
    if (a.z > maxZ) maxZ = a.z;

    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const segSteps = Math.max(1, Math.min(28, Math.ceil(dist / step)));
    for (let s = 0; s <= segSteps; s++) {
      const t = s / segSteps;
      outPointsXZ.push(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    }
  }

  if (n < 3) return;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  if (spanX < step * 1.2 || spanZ < step * 1.2 || spanX > 5.0 || spanZ > 5.0) return;

  const effStep = Math.max(step, Math.max(spanX, spanZ) / 22);
  for (let z = minZ + effStep * 0.5; z < maxZ; z += effStep) {
    for (let x = minX + effStep * 0.5; x < maxX; x += effStep) {
      // Standard even-odd ray-cast point-in-polygon check
      let inside = false;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = points[i].x;
        const zi = points[i].z;
        const xj = points[j].x;
        const zj = points[j].z;
        const intersects = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
        if (intersects) inside = !inside;
      }
      if (inside) {
        outPointsXZ.push(x, z);
      }
    }
  }
}

export function isPointInBlockedGrid(grid: BlockedGrid | null | undefined, x: number, z: number): boolean {
  if (!grid) return false;
  const cx = Math.floor((x - grid.originX) / grid.cellSize);
  const cz = Math.floor((z - grid.originZ) / grid.cellSize);
  if (cx < 0 || cx >= grid.cols || cz < 0 || cz >= grid.rows) return false;
  return grid.cells[cz * grid.cols + cx] === 1;
}

/**
 * Checks whether `(x, z)` lies inside a verified vertical wall segment slab (within its tangent span
 * and within `pad` meters in front of / `0.24 m + pad` behind the wall plane).
 */
export function isPointBlockedByWallPlanes(
  area: RoomPlayArea,
  x: number,
  z: number,
  pad = area.margin,
): boolean {
  const walls = area.wallPlanes;
  if (!walls || walls.length === 0) return false;
  const floorCheckY = area.floorY + 0.65;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (w.minY > floorCheckY) continue;
    const dx = x - w.cx;
    const dz = z - w.cz;
    const tang = Math.abs(-dx * w.nz + dz * w.nx);
    if (tang > w.halfSpan + pad * 0.5) continue;
    const norm = dx * w.nx + dz * w.nz;
    if (norm < pad && norm > -(0.08 + pad)) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if `(x, z)` lies inside the flood-filled reachable interior of the scanned room
 * (always returns true when no `reachableMask` has been computed yet).
 */
export function isPointReachable(area: RoomPlayArea, x: number, z: number): boolean {
  const bg = area.blockedGrid;
  if (!bg || !bg.reachableMask) return true;
  const cx = Math.floor((x - bg.originX) / bg.cellSize);
  const cz = Math.floor((z - bg.originZ) / bg.cellSize);
  if (cx < 0 || cx >= bg.cols || cz < 0 || cz >= bg.rows) return true;
  return bg.reachableMask[cz * bg.cols + cx] === 1;
}

/**
 * Fast 4-connected BFS flood fill over `area.blockedGrid` from `(seedX, seedZ)` so wandering,
 * clamping, hop-launch points, and hideout entries stay strictly inside the reachable room interior
 * (never picking unreachable pockets behind walls or solid furniture!).
 */
export function computeReachableMask(
  area: RoomPlayArea,
  seedX: number,
  seedZ: number,
  outMask?: Uint8Array,
  preferredSeedX?: number,
  preferredSeedZ?: number,
): { mask: Uint8Array; count: number } | null {
  const bg = area.blockedGrid;
  if (!bg) return null;
  const total = bg.cols * bg.rows;
  const mask = outMask && outMask.length === total ? outMask : new Uint8Array(total);
  mask.fill(0);

  const usePreferred =
    preferredSeedX !== undefined &&
    preferredSeedZ !== undefined &&
    Number.isFinite(preferredSeedX) &&
    Number.isFinite(preferredSeedZ);
  const primaryX = usePreferred ? preferredSeedX : seedX;
  const primaryZ = usePreferred ? preferredSeedZ : seedZ;

  let sx = Math.floor((primaryX - bg.originX) / bg.cellSize);
  let sz = Math.floor((primaryZ - bg.originZ) / bg.cellSize);
  sx = Math.max(0, Math.min(bg.cols - 1, sx));
  sz = Math.max(0, Math.min(bg.rows - 1, sz));

  const isCellWalkable = (c: number, r: number): boolean => {
    if (bg.cells[r * bg.cols + c] === 1) return false;
    const wx = bg.originX + (c + 0.5) * bg.cellSize;
    const wz = bg.originZ + (r + 0.5) * bg.cellSize;
    return isPointWalkable(area, wx, wz);
  };

  const findNearestSeed = (baseX: number, baseZ: number): [number, number] | null => {
    let cx = Math.max(0, Math.min(bg.cols - 1, Math.floor((baseX - bg.originX) / bg.cellSize)));
    let cz = Math.max(0, Math.min(bg.rows - 1, Math.floor((baseZ - bg.originZ) / bg.cellSize)));
    if (isCellWalkable(cx, cz)) return [cx, cz];
    const maxRing = Math.min(28, Math.max(10, Math.ceil(1.6 / bg.cellSize)));
    for (let ring = 1; ring <= maxRing; ring++) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.abs(dx) !== ring && Math.abs(dz) !== ring) continue;
          const nc = cx + dx;
          const nr = cz + dz;
          if (nc < 0 || nc >= bg.cols || nr < 0 || nr >= bg.rows) continue;
          if (isCellWalkable(nc, nr)) return [nc, nr];
        }
      }
    }
    return null;
  };

  let resolvedSeed = findNearestSeed(primaryX, primaryZ);
  if (!resolvedSeed && usePreferred) {
    resolvedSeed = findNearestSeed(seedX, seedZ);
  }
  if (!resolvedSeed) return null;
  sx = resolvedSeed[0];
  sz = resolvedSeed[1];

  const queue = ensureBfsQueue(total);
  let head = 0;
  let tail = 0;
  const startIdx = sz * bg.cols + sx;
  mask[startIdx] = 1;
  queue[tail++] = startIdx;

  let count = 0;
  const cols = bg.cols;
  const rows = bg.rows;
  while (head < tail) {
    const idx = queue[head++];
    count++;
    const c = idx % cols;
    const r = (idx - c) / cols;

    if (c + 1 < cols) {
      const ni = idx + 1;
      if (mask[ni] === 0 && isCellWalkable(c + 1, r)) {
        mask[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (c > 0) {
      const ni = idx - 1;
      if (mask[ni] === 0 && isCellWalkable(c - 1, r)) {
        mask[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (r + 1 < rows) {
      const ni = idx + cols;
      if (mask[ni] === 0 && isCellWalkable(c, r + 1)) {
        mask[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (r > 0) {
      const ni = idx - cols;
      if (mask[ni] === 0 && isCellWalkable(c, r - 1)) {
        mask[ni] = 1;
        queue[tail++] = ni;
      }
    }
  }

  // Only trust reachableMask when the connected floor interior is at least 0.55 m²
  // (prevents a noisy/cluttered nest spot from locking the dino inside a tiny 20cm pocket!)
  const areaM2 = count * bg.cellSize * bg.cellSize;
  return areaM2 >= 0.55 ? { mask, count } : null;
}

let bfsQueueScratch = new Int32Array(0);
function ensureBfsQueue(minLen: number): Int32Array {
  if (bfsQueueScratch.length < minLen) {
    bfsQueueScratch = new Int32Array(minLen);
  }
  return bfsQueueScratch;
}

export function isPointWalkable(area: RoomPlayArea, x: number, z: number, ignoreNest = false): boolean {
  const hardMargin = getEffectiveHardMargin(area);
  const minX = area.centerX - area.halfWidth + hardMargin;
  const maxX = area.centerX + area.halfWidth - hardMargin;
  const minZ = area.centerZ - area.halfDepth + hardMargin;
  const maxZ = area.centerZ + area.halfDepth - hardMargin;

  if (x < minX || x > maxX || z < minZ || z > maxZ) {
    return false;
  }

  if (!ignoreNest && area.nestZone) {
    const nz = area.nestZone;
    const dx = x - nz.x;
    const dz = z - nz.z;
    if (dx * dx + dz * dz < nz.radius * nz.radius) {
      return false;
    }
  }

  for (const obs of area.obstacles) {
    if (obs.openUnderneath) continue;
    if (obs.obb) {
      if (isPointInOBB(obs.obb, x, z, hardMargin)) {
        return false;
      }
      continue;
    }
    if (
      x >= obs.minX - hardMargin &&
      x <= obs.maxX + hardMargin &&
      z >= obs.minZ - hardMargin &&
      z <= obs.maxZ + hardMargin
    ) {
      return false;
    }
  }

  if (isPointInBlockedGrid(area.blockedGrid, x, z)) {
    return false;
  }

  if (isPointBlockedByWallPlanes(area, x, z, hardMargin)) {
    return false;
  }

  return true;
}

/**
 * Checks whether `(x, z)` is strictly outside un-inflated solid furniture & walls (usable as a
 * high-penalty escape-only margin cell when A* starts inside an obstacle safety buffer!).
 */
function isOutsideSolidCore(area: RoomPlayArea, x: number, z: number): boolean {
  const corePad = 0.03;
  const minX = area.centerX - area.halfWidth + corePad;
  const maxX = area.centerX + area.halfWidth - corePad;
  const minZ = area.centerZ - area.halfDepth + corePad;
  const maxZ = area.centerZ + area.halfDepth - corePad;
  if (x < minX || x > maxX || z < minZ || z > maxZ) return false;

  for (let i = 0; i < area.obstacles.length; i++) {
    const obs = area.obstacles[i];
    if (obs.openUnderneath) continue;
    if (obs.obb) {
      if (isPointInOBB(obs.obb, x, z, corePad)) return false;
    } else if (
      x >= obs.minX - corePad &&
      x <= obs.maxX + corePad &&
      z >= obs.minZ - corePad &&
      z <= obs.maxZ + corePad
    ) {
      return false;
    }
  }

  const bg = area.blockedGrid;
  if (bg?.edtDistSq) {
    const c = Math.floor((x - bg.originX) / bg.cellSize);
    const r = Math.floor((z - bg.originZ) / bg.cellSize);
    if (c >= 0 && c < bg.cols && r >= 0 && r < bg.rows) {
      if (bg.edtDistSq[r * bg.cols + c] < corePad * corePad) return false;
    }
  }

  if (isPointBlockedByWallPlanes(area, x, z, corePad)) return false;
  return true;
}

/**
 * O(1) exact clearance (meters outside safety margin) & smooth outward unit normal `(nx, nz)`
 * pointing AWAY from the nearest scanned wall, rotated OBB, or `BlockedGrid` obstacle.
 * Powers tangent wall-sliding on rotated rooms and proactive corner-avoidance steering!
 */
export function getObstacleClearanceAndNormal(
  area: RoomPlayArea,
  x: number,
  z: number,
  out: ObstacleClearanceResult = { clearance: Infinity, nx: 0, nz: 0 },
): ObstacleClearanceResult {
  let bestClearance = Infinity;
  let bestNx = 0;
  let bestNz = 0;
  const hardMargin = getEffectiveHardMargin(area);

  // 1. Playpen bounding rectangle walls
  const minX = area.centerX - area.halfWidth + hardMargin;
  const maxX = area.centerX + area.halfWidth - hardMargin;
  const minZ = area.centerZ - area.halfDepth + hardMargin;
  const maxZ = area.centerZ + area.halfDepth - hardMargin;

  const dLeft = x - minX;
  if (dLeft < bestClearance) {
    bestClearance = dLeft;
    bestNx = 1;
    bestNz = 0;
  }
  const dRight = maxX - x;
  if (dRight < bestClearance) {
    bestClearance = dRight;
    bestNx = -1;
    bestNz = 0;
  }
  const dBack = z - minZ;
  if (dBack < bestClearance) {
    bestClearance = dBack;
    bestNx = 0;
    bestNz = 1;
  }
  const dFront = maxZ - z;
  if (dFront < bestClearance) {
    bestClearance = dFront;
    bestNx = 0;
    bestNz = -1;
  }

  // 2. Verified vertical wall planes (exact normal for rotated & angled walls!)
  const walls = area.wallPlanes;
  if (walls && walls.length > 0) {
    const floorCheckY = area.floorY + 0.65;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (w.minY > floorCheckY) continue;
      const dx = x - w.cx;
      const dz = z - w.cz;
      const tang = Math.abs(-dx * w.nz + dz * w.nx);
      if (tang > w.halfSpan + area.margin + 0.25) continue;
      const norm = dx * w.nx + dz * w.nz;
      if (norm < -(0.28 + hardMargin)) continue;
      const clr = norm - hardMargin;
      if (clr < bestClearance) {
        bestClearance = clr;
        bestNx = w.nx;
        bestNz = w.nz;
      }
    }
  }

  // 3. Solid OBB / AABB furniture obstacles (exact rotated normal!)
  for (let i = 0; i < area.obstacles.length; i++) {
    const obs = area.obstacles[i];
    if (obs.openUnderneath) continue;
    if (obs.obb) {
      const obb = obs.obb;
      const c = Math.cos(obb.yaw);
      const s = Math.sin(obb.yaw);
      const dx = x - obb.cx;
      const dz = z - obb.cz;
      const u = dx * c + dz * s;
      const v = -dx * s + dz * c;
      const qu = Math.abs(u) - (obb.hx + hardMargin);
      const qv = Math.abs(v) - (obb.hz + hardMargin);
      let clr: number;
      let lu = 0;
      let lv = 0;
      if (qu > 0 || qv > 0) {
        const ou = Math.max(0, qu);
        const ov = Math.max(0, qv);
        clr = Math.hypot(ou, ov);
        if (clr > 1e-5) {
          lu = (ou / clr) * (u >= 0 ? 1 : -1);
          lv = (ov / clr) * (v >= 0 ? 1 : -1);
        }
      } else {
        // Inside padded OBB: push out along shallowest local axis
        if (qu > qv) {
          clr = qu;
          lu = u >= 0 ? 1 : -1;
        } else {
          clr = qv;
          lv = v >= 0 ? 1 : -1;
        }
      }
      if (clr < bestClearance && (lu !== 0 || lv !== 0)) {
        bestClearance = clr;
        bestNx = lu * c - lv * s;
        bestNz = lu * s + lv * c;
      }
    } else {
      const cx = (obs.minX + obs.maxX) * 0.5;
      const cz = (obs.minZ + obs.maxZ) * 0.5;
      const hx = (obs.maxX - obs.minX) * 0.5 + hardMargin;
      const hz = (obs.maxZ - obs.minZ) * 0.5 + hardMargin;
      const dx = x - cx;
      const dz = z - cz;
      const qx = Math.abs(dx) - hx;
      const qz = Math.abs(dz) - hz;
      let clr: number;
      let nx = 0;
      let nz = 0;
      if (qx > 0 || qz > 0) {
        const ox = Math.max(0, qx);
        const oz = Math.max(0, qz);
        clr = Math.hypot(ox, oz);
        if (clr > 1e-5) {
          nx = (ox / clr) * (dx >= 0 ? 1 : -1);
          nz = (oz / clr) * (dz >= 0 ? 1 : -1);
        }
      } else if (qx > qz) {
        clr = qx;
        nx = dx >= 0 ? 1 : -1;
      } else {
        clr = qz;
        nz = dz >= 0 ? 1 : -1;
      }
      if (clr < bestClearance && (nx !== 0 || nz !== 0)) {
        bestClearance = clr;
        bestNx = nx;
        bestNz = nz;
      }
    }
  }

  // 4. Circular Cozy Floor Nest sanctuary (exact smooth radial tangent for curving around the nest!)
  const nz = area.nestZone;
  if (nz) {
    const dx = x - nz.x;
    const dz = z - nz.z;
    const dist = Math.hypot(dx, dz);
    const clr = dist - nz.radius;
    if (clr < bestClearance) {
      bestClearance = clr;
      if (dist > 1e-5) {
        bestNx = dx / dist;
        bestNz = dz / dist;
      } else {
        bestNx = nz.entryDirX ?? 0;
        bestNz = nz.entryDirZ ?? 1;
      }
    }
  }

  // 5. Exact 2-pass EDT gradient from `BlockedGrid.edtDistSq` (covers global mesh, chair legs & arbitrary curves!)
  const bg = area.blockedGrid;
  if (bg?.edtDistSq) {
    const col = Math.floor((x - bg.originX) / bg.cellSize);
    const row = Math.floor((z - bg.originZ) / bg.cellSize);
    if (col >= 1 && col < bg.cols - 1 && row >= 1 && row < bg.rows - 1) {
      const idx = row * bg.cols + col;
      const dRaw = Math.sqrt(bg.edtDistSq[idx]);
      const clr = dRaw - hardMargin;
      if (clr < bestClearance) {
        const dR = Math.sqrt(bg.edtDistSq[idx + 1]);
        const dL = Math.sqrt(bg.edtDistSq[idx - 1]);
        const dD = Math.sqrt(bg.edtDistSq[idx + bg.cols]);
        const dU = Math.sqrt(bg.edtDistSq[idx - bg.cols]);
        const gx = dR - dL;
        const gz = dD - dU;
        const gLen = Math.hypot(gx, gz);
        if (gLen > 1e-4) {
          bestClearance = clr;
          bestNx = gx / gLen;
          bestNz = gz / gLen;
        } else if (clr < bestClearance) {
          bestClearance = clr;
        }
      }
    }
  }

  out.clearance = bestClearance;
  out.nx = bestNx;
  out.nz = bestNz;
  return out;
}

export function clampToPlayArea(area: RoomPlayArea, x: number, z: number): Vec2 {
  const hardMargin = getEffectiveHardMargin(area);
  const minX = area.centerX - area.halfWidth + hardMargin;
  const maxX = area.centerX + area.halfWidth - hardMargin;
  const minZ = area.centerZ - area.halfDepth + hardMargin;
  const maxZ = area.centerZ + area.halfDepth - hardMargin;

  let cx = Math.max(minX, Math.min(maxX, x));
  let cz = Math.max(minZ, Math.min(maxZ, z));

  // Push inward from any verified vertical wall plane slab
  const eps = 1e-3;
  const walls = area.wallPlanes;
  if (walls && walls.length > 0) {
    const floorCheckY = area.floorY + 0.65;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (w.minY > floorCheckY) continue;
      const dx = cx - w.cx;
      const dz = cz - w.cz;
      const tang = Math.abs(-dx * w.nz + dz * w.nx);
      if (tang > w.halfSpan + hardMargin * 0.5) continue;
      const norm = dx * w.nx + dz * w.nz;
      if (norm < hardMargin && norm > -(0.08 + hardMargin)) {
        const push = hardMargin - norm + eps;
        cx = Math.max(minX, Math.min(maxX, cx + w.nx * push));
        cz = Math.max(minZ, Math.min(maxZ, cz + w.nz * push));
      }
    }
  }

  // Multi-pass obstacle ejection (exact OBB local-edge ejection when `obs.obb` is set, else AABB)
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const obs of area.obstacles) {
      if (obs.openUnderneath) continue;
      if (obs.obb) {
        const obb = obs.obb;
        const padX = obb.hx + hardMargin;
        const padZ = obb.hz + hardMargin;
        const dx = cx - obb.cx;
        const dz = cz - obb.cz;
        const c = Math.cos(obb.yaw);
        const s = Math.sin(obb.yaw);
        const u = dx * c + dz * s;
        const v = -dx * s + dz * c;
        if (Math.abs(u) <= padX && Math.abs(v) <= padZ) {
          const toWorld = (lu: number, lv: number) => ({
            x: obb.cx + lu * c - lv * s,
            z: obb.cz + lu * s + lv * c,
          });
          const rawCands = [
            { ...toWorld(-padX - eps, v), dist: Math.abs(u + padX) },
            { ...toWorld(padX + eps, v), dist: Math.abs(padX - u) },
            { ...toWorld(u, -padZ - eps), dist: Math.abs(v + padZ) },
            { ...toWorld(u, padZ + eps), dist: Math.abs(padZ - v) },
          ]
            .filter((pt) => pt.x >= minX && pt.x <= maxX && pt.z >= minZ && pt.z <= maxZ)
            .map((pt) => ({
              ...pt,
              walkable: isPointWalkable(area, pt.x, pt.z),
              reachable: isPointReachable(area, pt.x, pt.z),
            }));
          if (rawCands.length > 0) {
            rawCands.sort((a, b) => {
              const aOk = a.walkable && a.reachable ? 2 : a.walkable ? 1 : 0;
              const bOk = b.walkable && b.reachable ? 2 : b.walkable ? 1 : 0;
              if (aOk !== bOk) return bOk - aOk;
              return a.dist - b.dist;
            });
            cx = rawCands[0].x;
            cz = rawCands[0].z;
            moved = true;
          }
        }
        continue;
      }

      const oMinX = obs.minX - hardMargin;
      const oMaxX = obs.maxX + hardMargin;
      const oMinZ = obs.minZ - hardMargin;
      const oMaxZ = obs.maxZ + hardMargin;
      if (cx >= oMinX && cx <= oMaxX && cz >= oMinZ && cz <= oMaxZ) {
        const candidates: Array<{
          x: number;
          z: number;
          dist: number;
          walkable: boolean;
          reachable: boolean;
        }> = [
          { x: oMinX - eps, z: cz, dist: Math.abs(cx - oMinX), walkable: false, reachable: true },
          { x: oMaxX + eps, z: cz, dist: Math.abs(oMaxX - cx), walkable: false, reachable: true },
          { x: cx, z: oMinZ - eps, dist: Math.abs(cz - oMinZ), walkable: false, reachable: true },
          { x: cx, z: oMaxZ + eps, dist: Math.abs(oMaxZ - cz), walkable: false, reachable: true },
        ]
          .filter((c) => c.x >= minX && c.x <= maxX && c.z >= minZ && c.z <= maxZ)
          .map((c) => ({
            ...c,
            walkable: isPointWalkable(area, c.x, c.z),
            reachable: isPointReachable(area, c.x, c.z),
          }));

        if (candidates.length > 0) {
          candidates.sort((a, b) => {
            const aOk = a.walkable && a.reachable ? 2 : a.walkable ? 1 : 0;
            const bOk = b.walkable && b.reachable ? 2 : b.walkable ? 1 : 0;
            if (aOk !== bOk) return bOk - aOk;
            return a.dist - b.dist;
          });
          cx = candidates[0].x;
          cz = candidates[0].z;
          moved = true;
        }
      }
    }
    if (area.nestZone) {
      const nz = area.nestZone;
      const dx = cx - nz.x;
      const dz = cz - nz.z;
      const dist = Math.hypot(dx, dz);
      if (dist < nz.radius) {
        const pushR = nz.radius + 0.015;
        const nx = dist > 1e-4 ? dx / dist : (nz.entryDirX ?? 0);
        const nzDir = dist > 1e-4 ? dz / dist : (nz.entryDirZ ?? 1);
        const candX = Math.max(minX, Math.min(maxX, nz.x + nx * pushR));
        const candZ = Math.max(minZ, Math.min(maxZ, nz.z + nzDir * pushR));
        if (Math.hypot(candX - cx, candZ - cz) > 1e-4) {
          cx = candX;
          cz = candZ;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  // If still inside a BlockedGrid cell (or corner trapped between two boxes), spiral-search up to 1.8m
  // preferring verified reachable interior cells over disconnected pockets behind sofas/walls!
  if (!isPointWalkable(area, cx, cz)) {
    const step = area.blockedGrid ? area.blockedGrid.cellSize : 0.12;
    const maxRing = Math.min(32, Math.max(12, Math.ceil(1.8 / step)));
    let bestReachX = cx;
    let bestReachZ = cz;
    let bestReachDist2 = Infinity;
    let bestAnyX = cx;
    let bestAnyZ = cz;
    let bestAnyDist2 = Infinity;
    for (let ring = 1; ring <= maxRing; ring++) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.abs(dx) !== ring && Math.abs(dz) !== ring) continue;
          const tx = cx + dx * step;
          const tz = cz + dz * step;
          if (!isPointWalkable(area, tx, tz)) continue;
          const d2 = (tx - cx) * (tx - cx) + (tz - cz) * (tz - cz);
          if (d2 < bestAnyDist2) {
            bestAnyDist2 = d2;
            bestAnyX = tx;
            bestAnyZ = tz;
          }
          if (isPointReachable(area, tx, tz) && d2 < bestReachDist2) {
            bestReachDist2 = d2;
            bestReachX = tx;
            bestReachZ = tz;
          }
        }
      }
      if (bestReachDist2 < Infinity) {
        return { x: bestReachX, z: bestReachZ };
      }
      if (bestAnyDist2 < Infinity && ring >= Math.min(maxRing, 10)) {
        return { x: bestAnyX, z: bestAnyZ };
      }
    }
    if (bestAnyDist2 < Infinity) {
      return { x: bestAnyX, z: bestAnyZ };
    }
  }

  return { x: cx, z: cz };
}

const slideClearanceScratch: ObstacleClearanceResult = { clearance: 0, nx: 0, nz: 0 };

/**
 * Advances a floor movement step safely without ever clipping through obstacles or hanging on rotated walls:
 * tries full step -> EDT/OBB tangent wall slide -> angled corner deflection -> X/Z axis slides -> gentle eject.
 */
export function stepFloorSafe(
  area: RoomPlayArea,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): Vec2 {
  const stepDist = Math.hypot(toX - fromX, toZ - fromZ);
  const canStepTo = (x: number, z: number): boolean => {
    if (!isPointWalkable(area, x, z)) return false;
    const d = Math.hypot(x - fromX, z - fromZ);
    // For micro-steps (<= 4.5 cm, smaller than a grid cell), endpoint walkability suffices and avoids
    // floating-point midpoint rejections on tight 6 cm grid cell corners!
    return d <= 0.045 || hasClearFloorLine(area, fromX, fromZ, x, z);
  };

  if (canStepTo(toX, toZ)) {
    return { x: toX, z: toZ };
  }
  // If starting point was already inside a newly-scanned obstacle, glide smoothly toward safety
  // (NEVER warp 1.8m in a single frame!)
  if (!isPointWalkable(area, fromX, fromZ)) {
    const freed = clampToPlayArea(area, fromX, fromZ);
    const fx = freed.x - fromX;
    const fz = freed.z - fromZ;
    const fDist = Math.hypot(fx, fz);
    const maxSlide = Math.max(0.035, stepDist * 1.6);
    if (fDist <= maxSlide) {
      return freed;
    }
    return {
      x: fromX + (fx / fDist) * maxSlide,
      z: fromZ + (fz / fDist) * maxSlide,
    };
  }

  const moveX = toX - fromX;
  const moveZ = toZ - fromZ;
  const moveLen = stepDist;

  // 1. Exact tangent slide along rotated walls, OBB furniture, and curved EDT boundaries!
  if (moveLen > 1e-5) {
    const info = getObstacleClearanceAndNormal(area, toX, toZ, slideClearanceScratch);
    let nx = info.nx;
    let nz = info.nz;
    if (nx === 0 && nz === 0) {
      const infoFrom = getObstacleClearanceAndNormal(area, fromX, fromZ, slideClearanceScratch);
      nx = infoFrom.nx;
      nz = infoFrom.nz;
    }
    if (nx !== 0 || nz !== 0) {
      const tx = -nz;
      const tz = nx;
      const proj = moveX * tx + moveZ * tz;
      if (Math.abs(proj) > 1e-5) {
        const pushOut = Math.min(0.008, moveLen * 0.3);
        const sx = fromX + tx * proj + nx * pushOut;
        const sz = fromZ + tz * proj + nz * pushOut;
        if (canStepTo(sx, sz)) {
          return { x: sx, z: sz };
        }
        const pureX = fromX + tx * proj;
        const pureZ = fromZ + tz * proj;
        if (canStepTo(pureX, pureZ)) {
          return { x: pureX, z: pureZ };
        }
      }
      // Corner deflection fan: try ±26°..±95° at full & half step so dinos NEVER freeze dead on sharp L-corners!
      const baseAng = Math.atan2(moveZ, moveX);
      const angles = [0.45, -0.45, 0.85, -0.85, 1.25, -1.25, 1.65, -1.65];
      for (let scaleIdx = 0; scaleIdx < 2; scaleIdx++) {
        const sc = scaleIdx === 0 ? 0.85 : 0.5;
        for (let i = 0; i < angles.length; i++) {
          const a = baseAng + angles[i];
          const dx = Math.cos(a) * moveLen * sc;
          const dz = Math.sin(a) * moveLen * sc;
          const cx = fromX + dx;
          const cz = fromZ + dz;
          if (canStepTo(cx, cz)) {
            return { x: cx, z: cz };
          }
        }
      }
      // Un-pin micro-nudge outward along obstacle normal when wedged right against a 6cm grid tooth
      const unpinX = fromX + nx * Math.min(0.015, moveLen * 0.45);
      const unpinZ = fromZ + nz * Math.min(0.015, moveLen * 0.45);
      if (canStepTo(unpinX, unpinZ)) {
        return { x: unpinX, z: unpinZ };
      }
    }
  }

  // 2. Fallback axis-aligned slides
  if (canStepTo(toX, fromZ)) {
    return { x: toX, z: fromZ };
  }
  if (canStepTo(fromX, toZ)) {
    return { x: fromX, z: toZ };
  }
  return { x: fromX, z: fromZ };
}

/**
 * Rebuilds `area.hopSurfaces` from any furniture obstacles within comfy hopping height & area.
 */
export function rebuildHopSurfaces(area: RoomPlayArea): void {
  const surfaces: HopSurface[] = [];
  const hardMargin = getEffectiveHardMargin(area);
  const primaryOffset = hardMargin + 0.14;
  const fallbackOffset = hardMargin + 0.08;

  for (const obs of area.obstacles) {
    const h = obs.height ?? 0;
    if (h < MIN_HOP_HEIGHT || h > MAX_HOP_HEIGHT) continue;
    const w = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
    const d = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
    if (w * d < MIN_HOP_AREA_M2) continue;

    // Sample candidate launch/landing spots along all 4 sides (trying tighter offset if tight room!)
    const sampleSides = (offset: number): Vec2[] => {
      const pts: Vec2[] = [];
      if (obs.obb) {
        const obb = obs.obb;
        const c = Math.cos(obb.yaw);
        const s = Math.sin(obb.yaw);
        const toW = (lu: number, lv: number) => ({
          x: obb.cx + lu * c - lv * s,
          z: obb.cz + lu * s + lv * c,
        });
        const uSamples =
          w > 1.3
            ? [-obb.hx * 0.72, -obb.hx * 0.36, 0, obb.hx * 0.36, obb.hx * 0.72]
            : w > 0.7
              ? [-obb.hx * 0.5, 0, obb.hx * 0.5]
              : [0];
        const vSamples =
          d > 1.3
            ? [-obb.hz * 0.72, -obb.hz * 0.36, 0, obb.hz * 0.36, obb.hz * 0.72]
            : d > 0.7
              ? [-obb.hz * 0.5, 0, obb.hz * 0.5]
              : [0];
        for (const su of uSamples) {
          const p1 = toW(su, obb.hz + offset);
          const p2 = toW(su, -obb.hz - offset);
          if (isPointWalkable(area, p1.x, p1.z)) pts.push(p1);
          if (isPointWalkable(area, p2.x, p2.z)) pts.push(p2);
        }
        for (const sv of vSamples) {
          const p1 = toW(-obb.hx - offset, sv);
          const p2 = toW(obb.hx + offset, sv);
          if (isPointWalkable(area, p1.x, p1.z)) pts.push(p1);
          if (isPointWalkable(area, p2.x, p2.z)) pts.push(p2);
        }
      } else {
        const midX = (obs.minX + obs.maxX) * 0.5;
        const midZ = (obs.minZ + obs.maxZ) * 0.5;
        const xSamples = w > 1.0 ? [obs.minX + w * 0.25, midX, obs.maxX - w * 0.25] : [midX];
        const zSamples = d > 1.0 ? [obs.minZ + d * 0.25, midZ, obs.maxZ - d * 0.25] : [midZ];

        for (const sx of xSamples) {
          if (isPointWalkable(area, sx, obs.maxZ + offset)) pts.push({ x: sx, z: obs.maxZ + offset });
          if (isPointWalkable(area, sx, obs.minZ - offset)) pts.push({ x: sx, z: obs.minZ - offset });
        }
        for (const sz of zSamples) {
          if (isPointWalkable(area, obs.minX - offset, sz)) pts.push({ x: obs.minX - offset, z: sz });
          if (isPointWalkable(area, obs.maxX + offset, sz)) pts.push({ x: obs.maxX + offset, z: sz });
        }
      }
      return pts;
    };

    let launchPoints = sampleSides(primaryOffset);
    if (launchPoints.length === 0) {
      launchPoints = sampleSides(fallbackOffset);
    }
    if (launchPoints.length === 0) continue;

    // Prefer launch points verified reachable from the room floor (never trapped behind a couch against a wall!)
    const reachableLaunch = launchPoints.filter((lp) => isPointReachable(area, lp.x, lp.z));
    const finalLaunchPoints = reachableLaunch.length > 0 ? reachableLaunch : launchPoints;

    surfaces.push({
      id: obs.id,
      label: obs.label ?? 'furniture',
      minX: obs.minX,
      maxX: obs.maxX,
      minZ: obs.minZ,
      maxZ: obs.maxZ,
      surfaceY: area.floorY + h,
      launchPoints: finalLaunchPoints,
      obb: obs.obb,
    });
  }

  area.hopSurfaces = surfaces;
  rebuildHideoutSpots(area);
}

const SOLID_BASE_LABELS = new Set(['couch', 'sofa', 'ottoman', 'bench', 'storage', 'cabinet', 'box', 'bed']);
const TABLE_HIDEOUT_LABELS = new Set(['table', 'desk', 'coffee table', 'dining table', 'side table']);

/**
 * Extracts covered under-table / under-desk `HideoutSpot`s from room obstacles so dinos can
 * scamper underneath tables, disappear beneath the tabletop, lurk/peek out at the player,
 * and playfully pounce out!
 */
export function rebuildHideoutSpots(area: RoomPlayArea): void {
  const hideouts: HideoutSpot[] = [];
  const outOffset = area.margin + 0.16;

  for (const obs of area.obstacles) {
    if (obs.openUnderneath === false) continue;
    const h = obs.height ?? 0;
    if (h < MIN_HIDEOUT_HEIGHT || h > MAX_HIDEOUT_HEIGHT) continue;
    const label = (obs.label ?? '').toLowerCase().trim();
    if (SOLID_BASE_LABELS.has(label) && obs.openUnderneath !== true) continue;
    // Allow explicitly open-underneath obstacles, labeled tables/desks, or table-height (>= 0.52m)
    // non-solid obstacles (e.g. standing-height / saved room scans where undersides weren't knelt under)
    const isTableLike =
      obs.openUnderneath === true ||
      TABLE_HIDEOUT_LABELS.has(label) ||
      (obs.openUnderneath === undefined && h >= 0.52 && h <= MAX_HIDEOUT_HEIGHT);
    if (!isTableLike) continue;

    const w = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
    const d = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
    if (w < 0.44 || d < 0.44 || w * d < 0.24) continue;

    const midX = obs.obb ? obs.obb.cx : (obs.minX + obs.maxX) * 0.5;
    const midZ = obs.obb ? obs.obb.cz : (obs.minZ + obs.maxZ) * 0.5;

    const peekInsetX = Math.min(0.2, Math.max(0.14, w * 0.28));
    const peekInsetZ = Math.min(0.2, Math.max(0.14, d * 0.28));

    let candidates: HideoutEntry[];
    if (obs.obb) {
      const obb = obs.obb;
      const c = Math.cos(obb.yaw);
      const s = Math.sin(obb.yaw);
      const toW = (lu: number, lv: number) => ({
        x: obb.cx + lu * c - lv * s,
        z: obb.cz + lu * s + lv * c,
      });
      const inU = Math.min(peekInsetX, obb.hx * 0.55);
      const inV = Math.min(peekInsetZ, obb.hz * 0.55);
      const pPosVOut = toW(0, obb.hz + outOffset);
      const pPosVPeek = toW(0, obb.hz - inV);
      const pNegVOut = toW(0, -obb.hz - outOffset);
      const pNegVPeek = toW(0, -obb.hz + inV);
      const pPosUOut = toW(obb.hx + outOffset, 0);
      const pPosUPeek = toW(obb.hx - inU, 0);
      const pNegUOut = toW(-obb.hx - outOffset, 0);
      const pNegUPeek = toW(-obb.hx + inU, 0);
      candidates = [
        {
          outX: pPosVOut.x,
          outZ: pPosVOut.z,
          peekX: pPosVPeek.x,
          peekZ: pPosVPeek.z,
          outYaw: Math.atan2(-s, c),
        },
        {
          outX: pNegVOut.x,
          outZ: pNegVOut.z,
          peekX: pNegVPeek.x,
          peekZ: pNegVPeek.z,
          outYaw: Math.atan2(s, -c),
        },
        {
          outX: pPosUOut.x,
          outZ: pPosUOut.z,
          peekX: pPosUPeek.x,
          peekZ: pPosUPeek.z,
          outYaw: Math.atan2(c, s),
        },
        {
          outX: pNegUOut.x,
          outZ: pNegUOut.z,
          peekX: pNegUPeek.x,
          peekZ: pNegUPeek.z,
          outYaw: Math.atan2(-c, -s),
        },
      ];
    } else {
      candidates = [
        // +Z front edge
        {
          outX: midX,
          outZ: obs.maxZ + outOffset,
          peekX: midX,
          peekZ: obs.maxZ - peekInsetZ,
          outYaw: 0,
        },
        // -Z back edge
        {
          outX: midX,
          outZ: obs.minZ - outOffset,
          peekX: midX,
          peekZ: obs.minZ + peekInsetZ,
          outYaw: Math.PI,
        },
        // -X left edge
        {
          outX: obs.minX - outOffset,
          outZ: midZ,
          peekX: obs.minX + peekInsetX,
          peekZ: midZ,
          outYaw: -Math.PI * 0.5,
        },
        // +X right edge
        {
          outX: obs.maxX + outOffset,
          outZ: midZ,
          peekX: obs.maxX - peekInsetX,
          peekZ: midZ,
          outYaw: Math.PI * 0.5,
        },
      ];
    }

    const entryPoints = candidates.filter(
      (c) => isPointWalkable(area, c.outX, c.outZ) && isPointReachable(area, c.outX, c.outZ),
    );
    if (entryPoints.length === 0) continue;

    hideouts.push({
      id: obs.id,
      label: obs.label ?? 'table',
      minX: obs.minX,
      maxX: obs.maxX,
      minZ: obs.minZ,
      maxZ: obs.maxZ,
      ceilingY: area.floorY + Math.max(0.28, h - 0.05),
      hideX: midX,
      hideZ: midZ,
      entryPoints,
      obb: obs.obb,
    });
  }

  area.hideouts = hideouts;
}

/**
 * Returns the lowest overhead furniture underside clearance Y (world meters) directly above `(x, z)`
 * across all verified `HideoutSpot`s and `openUnderneath` furniture obstacles, or `null` in open space.
 */
export function getOverheadClearanceY(area: RoomPlayArea, x: number, z: number, padM = 0.04): number | null {
  let lowest: number | null = null;

  if (area.hideouts) {
    for (let i = 0; i < area.hideouts.length; i++) {
      const h = area.hideouts[i];
      const inside = h.obb
        ? isPointInOBB(h.obb, x, z, padM)
        : x >= h.minX - padM && x <= h.maxX + padM && z >= h.minZ - padM && z <= h.maxZ + padM;
      if (inside && (lowest === null || h.ceilingY < lowest)) {
        lowest = h.ceilingY;
      }
    }
  }

  for (let i = 0; i < area.obstacles.length; i++) {
    const obs = area.obstacles[i];
    if (!obs.openUnderneath) continue;
    const inside = obs.obb
      ? isPointInOBB(obs.obb, x, z, padM)
      : x >= obs.minX - padM && x <= obs.maxX + padM && z >= obs.minZ - padM && z <= obs.maxZ + padM;
    if (!inside) continue;
    const ceilY = area.floorY + Math.max(0.28, (obs.height ?? 0.45) - 0.05);
    if (lowest === null || ceilY < lowest) {
      lowest = ceilY;
    }
  }

  return lowest;
}

/**
 * Checks the dino's center, snout, and tail along its facing axis so it ducks smoothly BEFORE its
 * head/hat enters under a tabletop edge and stays ducked until its tail clears the edge!
 */
export function getBodyOverheadClearanceY(
  area: RoomPlayArea,
  x: number,
  z: number,
  yaw: number,
  frontExtentM: number,
  backExtentM: number,
  bodyPadM = 0.07,
): number | null {
  let lowest = getOverheadClearanceY(area, x, z, bodyPadM);
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const frontCeil = getOverheadClearanceY(area, x + sinY * frontExtentM, z + cosY * frontExtentM, 0.04);
  if (frontCeil !== null && (lowest === null || frontCeil < lowest)) {
    lowest = frontCeil;
  }
  const backCeil = getOverheadClearanceY(area, x - sinY * backExtentM, z - cosY * backExtentM, 0.04);
  if (backCeil !== null && (lowest === null || backCeil < lowest)) {
    lowest = backCeil;
  }
  return lowest;
}

export function getHideoutById(area: RoomPlayArea, id: string | null): HideoutSpot | null {
  if (!id || !area.hideouts) return null;
  return area.hideouts.find((h) => h.id === id) ?? null;
}

/** Picks the under-table entry/peek edge that faces closest to the player so the dino peeks right at YOU! */
export function pickHideoutEntryFacing(hideout: HideoutSpot, targetX: number, targetZ: number): HideoutEntry {
  let best = hideout.entryPoints[0];
  let bestDist = Infinity;
  for (const ep of hideout.entryPoints) {
    const d = Math.hypot(ep.outX - targetX, ep.outZ - targetZ);
    if (d < bestDist) {
      bestDist = d;
      best = ep;
    }
  }
  return best;
}

/** Picks the closest entry point to a starting floor position (for entering under the table). */
export function pickNearestHideoutEntry(hideout: HideoutSpot, fromX: number, fromZ: number): HideoutEntry {
  return pickHideoutEntryFacing(hideout, fromX, fromZ);
}

export function getHopSurfaceById(area: RoomPlayArea, id: string | null): HopSurface | null {
  if (!id) return null;
  return area.hopSurfaces.find((s) => s.id === id) ?? null;
}

export function isPointOnHopSurface(surface: HopSurface, x: number, z: number, pad = 0.05): boolean {
  if (surface.obb) {
    return isPointInOBB(surface.obb, x, z, pad);
  }
  return (
    x >= surface.minX - pad && x <= surface.maxX + pad && z >= surface.minZ - pad && z <= surface.maxZ + pad
  );
}

export function findHopSurfaceAt(area: RoomPlayArea, x: number, z: number, pad = 0.05): HopSurface | null {
  for (const s of area.hopSurfaces) {
    if (isPointOnHopSurface(s, x, z, pad)) return s;
  }
  return null;
}

export function getHighRoostById(area: RoomPlayArea, id: string | null): HighRoostSpot | null {
  if (!id) return null;
  return area.highRoosts.find((r) => r.id === id) ?? null;
}

export function findHighRoostAt(
  area: RoomPlayArea,
  x: number,
  y: number,
  z: number,
  pad = 0.1,
): HighRoostSpot | null {
  for (const r of area.highRoosts) {
    if (
      x >= r.minX - pad &&
      x <= r.maxX + pad &&
      z >= r.minZ - pad &&
      z <= r.maxZ + pad &&
      Math.abs(y - r.y) <= 0.26
    ) {
      return r;
    }
  }
  return null;
}

export function clampToHighRoost(roost: HighRoostSpot, x: number, z: number): Vec2 {
  const halfW = (roost.maxX - roost.minX) * 0.5;
  const halfD = (roost.maxZ - roost.minZ) * 0.5;
  const insetX = Math.min(0.1, halfW * 0.45);
  const insetZ = Math.min(0.06, halfD * 0.4);
  return {
    x: Math.max(roost.minX + insetX, Math.min(roost.maxX - insetX, x)),
    z: Math.max(roost.minZ + insetZ, Math.min(roost.maxZ - insetZ, z)),
  };
}

export function findNearestWallCling(
  area: RoomPlayArea,
  x: number,
  y: number,
  z: number,
  maxDist = 1.15,
): WallClingSpot | null {
  let best: WallClingSpot | null = null;
  let bestDist = maxDist;
  for (const w of area.wallClings) {
    const d = Math.hypot(w.x - x, w.y - y, w.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = w;
    }
  }
  return best;
}

export function clampToHopSurface(surface: HopSurface, x: number, z: number): Vec2 {
  if (surface.obb) {
    const obb = surface.obb;
    const insetU = Math.min(SURFACE_INSET, obb.hx * 0.5);
    const insetV = Math.min(SURFACE_INSET, obb.hz * 0.5);
    const dx = x - obb.cx;
    const dz = z - obb.cz;
    const c = Math.cos(obb.yaw);
    const s = Math.sin(obb.yaw);
    const u = Math.max(-obb.hx + insetU, Math.min(obb.hx - insetU, dx * c + dz * s));
    const v = Math.max(-obb.hz + insetV, Math.min(obb.hz - insetV, -dx * s + dz * c));
    return {
      x: obb.cx + u * c - v * s,
      z: obb.cz + u * s + v * c,
    };
  }
  const halfW = (surface.maxX - surface.minX) * 0.5;
  const halfD = (surface.maxZ - surface.minZ) * 0.5;
  const insetX = Math.min(SURFACE_INSET, halfW * 0.5);
  const insetZ = Math.min(SURFACE_INSET, halfD * 0.5);
  return {
    x: Math.max(surface.minX + insetX, Math.min(surface.maxX - insetX, x)),
    z: Math.max(surface.minZ + insetZ, Math.min(surface.maxZ - insetZ, z)),
  };
}

export function sampleHopSurfacePoint(surface: HopSurface, rng: () => number = Math.random): Vec2 {
  if (surface.obb) {
    const obb = surface.obb;
    const insetU = Math.min(SURFACE_INSET, obb.hx * 0.5);
    const insetV = Math.min(SURFACE_INSET, obb.hz * 0.5);
    const u = -obb.hx + insetU + rng() * Math.max(0.01, (obb.hx - insetU) * 2);
    const v = -obb.hz + insetV + rng() * Math.max(0.01, (obb.hz - insetV) * 2);
    const c = Math.cos(obb.yaw);
    const s = Math.sin(obb.yaw);
    return {
      x: obb.cx + u * c - v * s,
      z: obb.cz + u * s + v * c,
    };
  }
  const halfW = (surface.maxX - surface.minX) * 0.5;
  const halfD = (surface.maxZ - surface.minZ) * 0.5;
  const insetX = Math.min(SURFACE_INSET, halfW * 0.5);
  const insetZ = Math.min(SURFACE_INSET, halfD * 0.5);
  return {
    x: surface.minX + insetX + rng() * Math.max(0.01, surface.maxX - surface.minX - insetX * 2),
    z: surface.minZ + insetZ + rng() * Math.max(0.01, surface.maxZ - surface.minZ - insetZ * 2),
  };
}

export function nearestLaunchPoint(surface: HopSurface, fromX: number, fromZ: number): Vec2 {
  if (surface.launchPoints.length === 0) {
    const cx = surface.obb ? surface.obb.cx : (surface.minX + surface.maxX) * 0.5;
    const cz = surface.obb ? surface.obb.cz : (surface.minZ + surface.maxZ) * 0.5;
    return { x: cx, z: cz };
  }
  let best = surface.launchPoints[0];
  let bestDist = Infinity;
  for (const pt of surface.launchPoints) {
    const d = Math.hypot(pt.x - fromX, pt.z - fromZ);
    if (d < bestDist) {
      bestDist = d;
      best = pt;
    }
  }
  return { x: best.x, z: best.z };
}

const wanderClrScratch: ObstacleClearanceResult = { clearance: 0, nx: 0, nz: 0 };

export function sampleWanderPoint(
  area: RoomPlayArea,
  fromX: number,
  fromZ: number,
  rng: () => number = Math.random,
  avoidSpot?: { x: number; z: number; radius: number } | null,
): Vec2 {
  const hardMargin = getEffectiveHardMargin(area);
  const minX = area.centerX - area.halfWidth + hardMargin;
  const maxX = area.centerX + area.halfWidth - hardMargin;
  const minZ = area.centerZ - area.halfDepth + hardMargin;
  const maxZ = area.centerZ + area.halfDepth - hardMargin;
  const bg = area.blockedGrid;
  const hasObserved = Boolean(bg?.observedMask);
  const hasReachable = Boolean(bg?.reachableMask);

  const isObservedFloor = (x: number, z: number): boolean => {
    if (!bg?.observedMask) return true;
    const c = Math.floor((x - bg.originX) / bg.cellSize);
    const r = Math.floor((z - bg.originZ) / bg.cellSize);
    if (c < 0 || c >= bg.cols || r < 0 || r >= bg.rows) return false;
    return bg.observedMask[r * bg.cols + c] === 1;
  };

  // Sample locally around `(fromX, fromZ)` first so large expanded AR playpens don't dilute attempts!
  for (let attempt = 0; attempt < 40; attempt++) {
    let rx: number;
    let rz: number;
    if (attempt < 28) {
      const ang = rng() * Math.PI * 2;
      const rad = 0.55 + rng() * 1.65;
      rx = Math.max(minX, Math.min(maxX, fromX + Math.cos(ang) * rad));
      rz = Math.max(minZ, Math.min(maxZ, fromZ + Math.sin(ang) * rad));
    } else {
      rx = minX + rng() * (maxX - minX);
      rz = minZ + rng() * (maxZ - minZ);
    }

    const dist = Math.hypot(rx - fromX, rz - fromZ);
    if (dist < 0.45 || dist > 2.4) continue;
    if (avoidSpot && attempt < 30 && Math.hypot(rx - avoidSpot.x, rz - avoidSpot.z) < avoidSpot.radius) {
      continue;
    }
    if (!isPointWalkable(area, rx, rz)) continue;
    if (hasReachable && !isPointReachable(area, rx, rz)) continue;
    if (attempt < 24 && hasObserved && !isObservedFloor(rx, rz)) continue;
    // Prefer comfortable clearance away from walls/furniture so dinos don't wander nose-first into corners
    if (attempt < 24) {
      const clr = getObstacleClearanceAndNormal(area, rx, rz, wanderClrScratch).clearance;
      if (clr < 0.08) continue;
    }
    return { x: rx, z: rz };
  }

  // Deterministic fallback inside the reachable interior (never behind a wall!)
  if (bg?.reachableMask) {
    const rm = bg.reachableMask;
    let bestX = fromX;
    let bestZ = fromZ;
    let bestScore = -Infinity;
    const step = Math.max(1, Math.floor(bg.cols / 28));
    for (let r = 0; r < bg.rows; r += step) {
      for (let c = 0; c < bg.cols; c += step) {
        if (rm[r * bg.cols + c] !== 1) continue;
        const wx = bg.originX + (c + 0.5) * bg.cellSize;
        const wz = bg.originZ + (r + 0.5) * bg.cellSize;
        const d = Math.hypot(wx - fromX, wz - fromZ);
        if (d < 0.35 || d > 2.8) continue;
        const clr = bg.edtDistSq ? Math.sqrt(bg.edtDistSq[r * bg.cols + c]) : 0.3;
        const score = clr * 2.0 - Math.abs(d - 1.15) + (rng() - 0.5) * 0.25;
        if (score > bestScore) {
          bestScore = score;
          bestX = wx;
          bestZ = wz;
        }
      }
    }
    if (bestScore > -Infinity) {
      return { x: bestX, z: bestZ };
    }
  }

  return clampToPlayArea(area, area.centerX, area.centerZ);
}

/**
 * Checks whether a straight line segment on the floor stays completely clear of obstacles & BlockedGrid,
 * with optional extra EDT clearance (`extraClearanceM`) for aisle-centered path smoothing.
 */
export function hasClearFloorLine(
  area: RoomPlayArea,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  extraClearanceM = 0,
): boolean {
  const dist = Math.hypot(x1 - x0, z1 - z0);
  if (dist < 1e-4) return isPointWalkable(area, x1, z1);
  const bg = area.blockedGrid;
  const stepSize = bg ? Math.min(0.06, bg.cellSize * 0.9) : 0.08;
  const steps = Math.max(2, Math.ceil(dist / stepSize));
  const minEdtSq = extraClearanceM > 0 ? (area.margin + extraClearanceM) ** 2 : 0;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + (x1 - x0) * t;
    const pz = z0 + (z1 - z0) * t;
    if (!isPointWalkable(area, px, pz)) {
      return false;
    }
    if (minEdtSq > 0 && bg?.edtDistSq) {
      const bc = Math.floor((px - bg.originX) / bg.cellSize);
      const br = Math.floor((pz - bg.originZ) / bg.cellSize);
      if (bc >= 0 && bc < bg.cols && br >= 0 && br < bg.rows) {
        if (bg.edtDistSq[br * bg.cols + bc] < minEdtSq) {
          return false;
        }
      }
    }
  }
  return true;
}

// Reusable zero-GC A* buffers (grown lazily on demand)
interface AStarScratch {
  cap: number;
  walkable: Uint8Array;
  gScore: Float32Array;
  fScore: Float32Array;
  cameFrom: Int32Array;
  closed: Uint8Array;
  heap: Int32Array;
  heapPos: Int32Array;
}

const astarScratch: AStarScratch = {
  cap: 0,
  walkable: new Uint8Array(0),
  gScore: new Float32Array(0),
  fScore: new Float32Array(0),
  cameFrom: new Int32Array(0),
  closed: new Uint8Array(0),
  heap: new Int32Array(0),
  heapPos: new Int32Array(0),
};

function ensureAStarScratch(total: number): AStarScratch {
  if (astarScratch.cap < total) {
    astarScratch.cap = total;
    astarScratch.walkable = new Uint8Array(total);
    astarScratch.gScore = new Float32Array(total);
    astarScratch.fScore = new Float32Array(total);
    astarScratch.cameFrom = new Int32Array(total);
    astarScratch.closed = new Uint8Array(total);
    astarScratch.heap = new Int32Array(total);
    astarScratch.heapPos = new Int32Array(total);
  }
  return astarScratch;
}

const ASTAR_DIRS: ReadonlyArray<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * High-resolution zero-GC Binary-Heap 2D A* pathfinder aligned directly to `BlockedGrid` resolution
 * (6 cm when scanned, 8–10 cm fallback) with EDT aisle-centering cost, clearance-safe line-of-sight
 * smoothing, and best-reachable fallback + reachability status flag.
 */
export function findFloorPathDetailed(
  area: RoomPlayArea,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  cellSize = 0.08,
): FloorPathResult {
  const start = isOutsideSolidCore(area, startX, startZ)
    ? { x: startX, z: startZ }
    : clampToPlayArea(area, startX, startZ);
  const goal = clampToPlayArea(area, goalX, goalZ);
  const goalMovedFar = Math.hypot(goal.x - goalX, goal.z - goalZ) > 0.45;

  if (Math.hypot(goal.x - start.x, goal.z - start.z) < 0.12) {
    const clear = hasClearFloorLine(area, start.x, start.z, goal.x, goal.z);
    return { path: clear ? [goal] : [start], reachable: clear && !goalMovedFar };
  }

  // Fast path: straight line is obstacle-free AND maintains comfortable clearance away from corners!
  if (hasClearFloorLine(area, start.x, start.z, goal.x, goal.z, 0.04)) {
    return { path: [goal], reachable: !goalMovedFar };
  }

  const bg = area.blockedGrid;
  const playMinX = area.centerX - area.halfWidth;
  const playMaxX = area.centerX + area.halfWidth;
  const playMinZ = area.centerZ - area.halfDepth;
  const playMaxZ = area.centerZ + area.halfDepth;

  // Align search grid directly to `BlockedGrid` when it covers both start & goal so narrow 0.65m aisles
  // are NEVER sealed by coarse 64x64 downsampling!
  let originX = playMinX;
  let originZ = playMinZ;
  let effCell = Math.max(cellSize, (playMaxX - playMinX) / 112, (playMaxZ - playMinZ) / 112);
  let cols = Math.max(4, Math.min(112, Math.ceil((playMaxX - playMinX) / effCell)));
  let rows = Math.max(4, Math.min(112, Math.ceil((playMaxZ - playMinZ) / effCell)));

  if (bg) {
    const bgMaxX = bg.originX + bg.cols * bg.cellSize;
    const bgMaxZ = bg.originZ + bg.rows * bg.cellSize;
    const coversEndpoints =
      start.x >= bg.originX &&
      start.x <= bgMaxX &&
      start.z >= bg.originZ &&
      start.z <= bgMaxZ &&
      goal.x >= bg.originX &&
      goal.x <= bgMaxX &&
      goal.z >= bg.originZ &&
      goal.z <= bgMaxZ;
    if (coversEndpoints) {
      // Search a generous padded window around start/goal clipped to both playArea and BlockedGrid (<= 168x168)
      const pad = 2.6;
      const winMinX = Math.max(playMinX, bg.originX, Math.min(start.x, goal.x) - pad);
      const winMaxX = Math.min(playMaxX, bgMaxX, Math.max(start.x, goal.x) + pad);
      const winMinZ = Math.max(playMinZ, bg.originZ, Math.min(start.z, goal.z) - pad);
      const winMaxZ = Math.min(playMaxZ, bgMaxZ, Math.max(start.z, goal.z) + pad);
      const c0 = Math.max(0, Math.floor((winMinX - bg.originX) / bg.cellSize));
      const c1 = Math.min(bg.cols - 1, Math.ceil((winMaxX - bg.originX) / bg.cellSize));
      const r0 = Math.max(0, Math.floor((winMinZ - bg.originZ) / bg.cellSize));
      const r1 = Math.min(bg.rows - 1, Math.ceil((winMaxZ - bg.originZ) / bg.cellSize));
      const spanC = Math.max(4, c1 - c0 + 1);
      const spanR = Math.max(4, r1 - r0 + 1);
      const stride = Math.max(1, Math.ceil(Math.max(spanC, spanR) / 168));
      originX = bg.originX + c0 * bg.cellSize;
      originZ = bg.originZ + r0 * bg.cellSize;
      effCell = bg.cellSize * stride;
      cols = Math.max(4, Math.min(168, Math.ceil(spanC / stride)));
      rows = Math.max(4, Math.min(168, Math.ceil(spanR / stride)));
    }
  }

  const total = cols * rows;
  const sc = ensureAStarScratch(total);
  const walkable = sc.walkable;
  const gScore = sc.gScore;
  const fScore = sc.fScore;
  const cameFrom = sc.cameFrom;
  const closed = sc.closed;
  const heap = sc.heap;
  const heapPos = sc.heapPos;

  for (let i = 0; i < total; i++) {
    gScore[i] = 1e9;
    fScore[i] = 1e9;
    cameFrom[i] = -1;
    closed[i] = 0;
    heapPos[i] = -1;
  }

  for (let r = 0; r < rows; r++) {
    const wz = originZ + (r + 0.5) * effCell;
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const wx = originX + (c + 0.5) * effCell;
      // 1 = normal walkable floor, 2 = soft escape margin (outside solid core, usable ONLY to escape a blocked start!), 0 = solid core
      if (isPointWalkable(area, wx, wz)) {
        walkable[rowOff + c] = 1;
      } else if (isOutsideSolidCore(area, wx, wz)) {
        walkable[rowOff + c] = 2;
      } else {
        walkable[rowOff + c] = 0;
      }
    }
  }

  const sx = Math.max(0, Math.min(cols - 1, Math.floor((start.x - originX) / effCell)));
  const sz = Math.max(0, Math.min(rows - 1, Math.floor((start.z - originZ) / effCell)));
  const gx = Math.max(0, Math.min(cols - 1, Math.floor((goal.x - originX) / effCell)));
  const gz = Math.max(0, Math.min(rows - 1, Math.floor((goal.z - originZ) / effCell)));
  const startIdx = sz * cols + sx;
  const goalIdx = gz * cols + gx;

  if (walkable[startIdx] === 0) {
    walkable[startIdx] = 2;
  }
  if (isPointWalkable(area, goal.x, goal.z)) {
    walkable[goalIdx] = 1;
  }

  // Binary min-heap helpers (zero allocation, O(log N) push/pop/decrease-key)
  let heapSize = 0;
  const heapSiftUp = (pos: number): void => {
    const node = heap[pos];
    const nodeF = fScore[node];
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      const pNode = heap[parent];
      if (fScore[pNode] <= nodeF) break;
      heap[pos] = pNode;
      heapPos[pNode] = pos;
      pos = parent;
    }
    heap[pos] = node;
    heapPos[node] = pos;
  };
  const heapSiftDown = (pos: number): void => {
    const node = heap[pos];
    const nodeF = fScore[node];
    const half = heapSize >> 1;
    while (pos < half) {
      let child = (pos << 1) + 1;
      let cNode = heap[child];
      let cF = fScore[cNode];
      const right = child + 1;
      if (right < heapSize) {
        const rNode = heap[right];
        const rF = fScore[rNode];
        if (rF < cF) {
          child = right;
          cNode = rNode;
          cF = rF;
        }
      }
      if (nodeF <= cF) break;
      heap[pos] = cNode;
      heapPos[cNode] = pos;
      pos = child;
    }
    heap[pos] = node;
    heapPos[node] = pos;
  };
  const heapPushOrUpdate = (node: number): void => {
    const existing = heapPos[node];
    if (existing !== -1) {
      heapSiftUp(existing);
    } else {
      const pos = heapSize++;
      heap[pos] = node;
      heapPos[node] = pos;
      heapSiftUp(pos);
    }
  };

  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(gx - sx, gz - sz);
  heapPushOrUpdate(startIdx);

  const safeR = area.margin + 0.22;
  const safeR2 = safeR * safeR;
  const invSafeR = 1 / safeR;

  let found = false;
  let bestVisitedIdx = startIdx;
  let bestVisitedDist = Math.hypot(gx - sx, gz - sz);

  while (heapSize > 0) {
    const curr = heap[0];
    heapPos[curr] = -1;
    heapSize--;
    if (heapSize > 0) {
      const last = heap[heapSize];
      heap[0] = last;
      heapPos[last] = 0;
      heapSiftDown(0);
    }
    if (curr === goalIdx) {
      found = true;
      break;
    }
    if (closed[curr]) continue;
    closed[curr] = 1;

    const cx = curr % cols;
    const cz = (curr - cx) / cols;
    const currState = walkable[curr];
    const hDist = Math.hypot(gx - cx, gz - cz);
    if (currState === 1 && hDist < bestVisitedDist) {
      bestVisitedDist = hDist;
      bestVisitedIdx = curr;
    }

    const baseG = gScore[curr];
    for (let d = 0; d < ASTAR_DIRS.length; d++) {
      const dir = ASTAR_DIRS[d];
      const nx = cx + dir[0];
      const nz = cz + dir[1];
      if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
      const nIdx = nz * cols + nx;
      const nState = walkable[nIdx];
      if (closed[nIdx] || nState === 0) continue;
      // Normal walkable cells NEVER enter soft-escape margin cells (`2`); only a margin-trapped start
      // can traverse `2 -> 2` / `2 -> 1` (with heavy escape penalty) to climb cleanly back onto open floor!
      if (currState === 1 && nState !== 1) continue;
      // Prevent diagonal corner cutting through obstacle corners
      if (dir[0] !== 0 && dir[1] !== 0) {
        if (currState === 1) {
          if (walkable[cz * cols + nx] !== 1 || walkable[nz * cols + cx] !== 1) continue;
        } else if (walkable[cz * cols + nx] === 0 || walkable[nz * cols + cx] === 0) {
          continue;
        }
      }

      // Two-tier smooth EDT clearance preference: strongly centers dinos in wide aisles (`safeR`)
      // while allowing tight gaps (`hardRadiusM`) without stalling, plus high penalty for margin escape!
      let clearancePenalty = nState === 2 ? 8.0 : 0;
      const wx = originX + (nx + 0.5) * effCell;
      const wz = originZ + (nz + 0.5) * effCell;
      if (bg?.edtDistSq) {
        const bc = Math.floor((wx - bg.originX) / bg.cellSize);
        const br = Math.floor((wz - bg.originZ) / bg.cellSize);
        if (bc >= 0 && bc < bg.cols && br >= 0 && br < bg.rows) {
          const d2 = bg.edtDistSq[br * bg.cols + bc];
          if (d2 < safeR2) {
            const ratio = 1 - Math.sqrt(d2) * invSafeR;
            clearancePenalty += 1.35 * ratio * ratio;
          }
        }
      }
      if (area.nestZone) {
        const nDist = Math.hypot(wx - area.nestZone.x, wz - area.nestZone.z) - area.nestZone.radius;
        if (nDist >= 0 && nDist < 0.16) {
          const nr = 1 - nDist / 0.16;
          clearancePenalty += 0.55 * nr * nr;
        }
      }

      const tentative = baseG + dir[2] + clearancePenalty;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = curr;
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + Math.hypot(gx - nx, gz - nz);
        heapPushOrUpdate(nIdx);
      }
    }
  }

  // If goal is walled off, route cleanly to the closest reachable spot — NEVER through walls!
  const targetIdx = found ? goalIdx : bestVisitedIdx;
  if (targetIdx === startIdx) {
    return { path: [start], reachable: false };
  }

  const rawPoints: Vec2[] = [];
  let trace = targetIdx;
  while (trace !== -1 && trace !== startIdx) {
    const tx = trace % cols;
    const tz = (trace - tx) / cols;
    rawPoints.push({
      x: originX + (tx + 0.5) * effCell,
      z: originZ + (tz + 0.5) * effCell,
    });
    trace = cameFrom[trace];
  }
  rawPoints.reverse();
  if (found && rawPoints.length > 0 && isPointWalkable(area, goal.x, goal.z)) {
    rawPoints[rawPoints.length - 1] = goal;
  }

  if (rawPoints.length === 0) {
    return { path: [start], reachable: false };
  }

  // Clearance-preserving greedy line-of-sight smoothing:
  // keeps crisp natural paths without pulling straight segments right back onto obstacle corners!
  const smoothed: Vec2[] = [];
  let anchor: Vec2 = start;
  let i = 0;
  while (i < rawPoints.length) {
    let furthest = i;
    const anchorClr = getObstacleClearanceAndNormal(area, anchor.x, anchor.z, wanderClrScratch).clearance;
    for (let j = rawPoints.length - 1; j > i; j--) {
      const targetClr = getObstacleClearanceAndNormal(
        area,
        rawPoints[j].x,
        rawPoints[j].z,
        wanderClrScratch,
      ).clearance;
      const extraClr = anchorClr >= 0.06 && targetClr >= 0.06 ? 0.05 : 0;
      if (hasClearFloorLine(area, anchor.x, anchor.z, rawPoints[j].x, rawPoints[j].z, extraClr)) {
        furthest = j;
        break;
      }
    }
    smoothed.push(rawPoints[furthest]);
    anchor = rawPoints[furthest];
    i = furthest + 1;
  }

  return { path: smoothed, reachable: found && !goalMovedFar };
}

/**
 * Lightweight 2D Grid A* pathfinder with EDT aisle-centering, clearance-safe line-of-sight smoothing,
 * and best-reachable fallback (never commands the dino to walk straight through a wall or couch!).
 */
export function findFloorPath(
  area: RoomPlayArea,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  cellSize = 0.08,
): Vec2[] {
  return findFloorPathDetailed(area, startX, startZ, goalX, goalZ, cellSize).path;
}

/**
 * 3D Airspace clearance query for flying species (`ptero_mini`): checks verified vertical walls,
 * upper-strata obstacles (`0.56–2.40 m`), and tall solid furniture so flyers stay inside the room!
 */
export function isAirspaceClear(area: RoomPlayArea, x: number, y: number, z: number, padM = 0.28): boolean {
  const minX = area.centerX - area.halfWidth + padM;
  const maxX = area.centerX + area.halfWidth - padM;
  const minZ = area.centerZ - area.halfDepth + padM;
  const maxZ = area.centerZ + area.halfDepth - padM;
  if (x < minX || x > maxX || z < minZ || z > maxZ) return false;

  const walls = area.wallPlanes;
  if (walls && walls.length > 0) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (y < w.minY - 0.1 || y > w.maxY + 0.15) continue;
      const dx = x - w.cx;
      const dz = z - w.cz;
      const tang = Math.abs(-dx * w.nz + dz * w.nx);
      if (tang > w.halfSpan + padM * 0.5) continue;
      const norm = dx * w.nx + dz * w.nz;
      if (norm < padM && norm > -(0.28 + padM)) return false;
    }
  }

  const bg = area.blockedGrid;
  if (bg?.airBlockedCells && y >= area.floorY + 0.85) {
    const col = Math.floor((x - bg.originX) / bg.cellSize);
    const row = Math.floor((z - bg.originZ) / bg.cellSize);
    if (col >= 0 && col < bg.cols && row >= 0 && row < bg.rows) {
      if (bg.airBlockedCells[row * bg.cols + col] === 1) return false;
    }
  }

  for (let i = 0; i < area.obstacles.length; i++) {
    const obs = area.obstacles[i];
    const topY = area.floorY + (obs.height ?? 0);
    if (y > topY + 0.16) continue;
    if (obs.obb) {
      if (isPointInOBB(obs.obb, x, z, padM * 0.75)) return false;
    } else if (
      x >= obs.minX - padM * 0.75 &&
      x <= obs.maxX + padM * 0.75 &&
      z >= obs.minZ - padM * 0.75 &&
      z <= obs.maxZ + padM * 0.75
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Computes a smooth horizontal steering repulsion vector `(x, z)` away from nearby walls and
 * tall upper-air obstacles so flying species gracefully bank around room geometry!
 */
export function getAirspaceSteerPush(
  area: RoomPlayArea,
  x: number,
  y: number,
  z: number,
  padM = 0.42,
  out: Vec2 = { x: 0, z: 0 },
): Vec2 {
  let px = 0;
  let pz = 0;

  // 1. Repel smoothly inward from verified wall planes
  const walls = area.wallPlanes;
  if (walls && walls.length > 0) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (y < w.minY - 0.1 || y > w.maxY + 0.15) continue;
      const dx = x - w.cx;
      const dz = z - w.cz;
      const tang = Math.abs(-dx * w.nz + dz * w.nx);
      if (tang > w.halfSpan + padM) continue;
      const norm = dx * w.nx + dz * w.nz;
      if (norm < padM && norm > -(0.35 + padM)) {
        const strength = Math.min(1.5, (padM - norm) / padM);
        px += w.nx * strength;
        pz += w.nz * strength;
      }
    }
  }

  // 2. Repel from upper-air EDT gradient (walls, pillars, tall shelves/cabinets >= 0.92 m)
  const bg = area.blockedGrid;
  if (bg?.airEdtDistSq && y >= area.floorY + 0.85) {
    const col = Math.floor((x - bg.originX) / bg.cellSize);
    const row = Math.floor((z - bg.originZ) / bg.cellSize);
    if (col >= 1 && col < bg.cols - 1 && row >= 1 && row < bg.rows - 1) {
      const idx = row * bg.cols + col;
      const d = Math.sqrt(bg.airEdtDistSq[idx]);
      if (d < padM) {
        const gx = Math.sqrt(bg.airEdtDistSq[idx + 1]) - Math.sqrt(bg.airEdtDistSq[idx - 1]);
        const gz = Math.sqrt(bg.airEdtDistSq[idx + bg.cols]) - Math.sqrt(bg.airEdtDistSq[idx - bg.cols]);
        const gLen = Math.hypot(gx, gz);
        if (gLen > 1e-4) {
          const strength = Math.min(1.5, (padM - d) / padM);
          px += (gx / gLen) * strength;
          pz += (gz / gLen) * strength;
        }
      }
    }
  }

  // 3. Clamp total push magnitude to [0, 1.5]
  const mag = Math.hypot(px, pz);
  if (mag > 1.5) {
    px = (px / mag) * 1.5;
    pz = (pz / mag) * 1.5;
  }
  out.x = px;
  out.z = pz;
  return out;
}
