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
  /** 1 = blocked (already inflated by dino safety margin), 0 = walkable */
  cells: Uint8Array;
  /** Optional squared Euclidean Distance Transform (meters²) from un-dilated obstacles for aisle-safe A*. */
  edtDistSq?: Float32Array;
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
  /** Elevated horizontal surfaces (couches, tables, beds) the dino can hop onto! */
  hopSurfaces: HopSurface[];
  /** High-altitude roost perches (shelves, chair/sofa backs, tall furniture > 0.72m) for flying dinos! */
  highRoosts: HighRoostSpot[];
  /** Vertical wall & window-frame anchors where flying dinos can cling with wing-wrist claws! */
  wallClings: WallClingSpot[];
  /** Covered under-table / under-desk hideouts where dinos can hide beneath and peek out! */
  hideouts?: HideoutSpot[];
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
): BlockedGrid {
  const edtDistSq = computeSquaredEDT(unDilatedMask, cols, rows, cellSize, scratchEdt);
  const total = cols * rows;
  const cells = new Uint8Array(total);
  const r2 = petRadiusM * petRadiusM;
  for (let i = 0; i < total; i++) {
    if (edtDistSq[i] < r2) {
      cells[i] = 1;
    }
  }
  return { originX, originZ, cellSize, cols, rows, cells, edtDistSq };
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

export function isPointWalkable(area: RoomPlayArea, x: number, z: number): boolean {
  const minX = area.centerX - area.halfWidth + area.margin;
  const maxX = area.centerX + area.halfWidth - area.margin;
  const minZ = area.centerZ - area.halfDepth + area.margin;
  const maxZ = area.centerZ + area.halfDepth - area.margin;

  if (x < minX || x > maxX || z < minZ || z > maxZ) {
    return false;
  }

  for (const obs of area.obstacles) {
    if (obs.openUnderneath) continue;
    if (obs.obb) {
      if (isPointInOBB(obs.obb, x, z, area.margin)) {
        return false;
      }
      continue;
    }
    if (
      x >= obs.minX - area.margin &&
      x <= obs.maxX + area.margin &&
      z >= obs.minZ - area.margin &&
      z <= obs.maxZ + area.margin
    ) {
      return false;
    }
  }

  if (isPointInBlockedGrid(area.blockedGrid, x, z)) {
    return false;
  }

  return true;
}

export function clampToPlayArea(area: RoomPlayArea, x: number, z: number): Vec2 {
  const minX = area.centerX - area.halfWidth + area.margin;
  const maxX = area.centerX + area.halfWidth - area.margin;
  const minZ = area.centerZ - area.halfDepth + area.margin;
  const maxZ = area.centerZ + area.halfDepth - area.margin;

  let cx = Math.max(minX, Math.min(maxX, x));
  let cz = Math.max(minZ, Math.min(maxZ, z));

  // Multi-pass obstacle ejection (exact OBB local-edge ejection when `obs.obb` is set, else AABB)
  const eps = 1e-3;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const obs of area.obstacles) {
      if (obs.openUnderneath) continue;
      if (obs.obb) {
        const obb = obs.obb;
        const padX = obb.hx + area.margin;
        const padZ = obb.hz + area.margin;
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
            .map((pt) => ({ ...pt, walkable: isPointWalkable(area, pt.x, pt.z) }));
          if (rawCands.length > 0) {
            rawCands.sort((a, b) => {
              if (a.walkable !== b.walkable) return a.walkable ? -1 : 1;
              return a.dist - b.dist;
            });
            cx = rawCands[0].x;
            cz = rawCands[0].z;
            moved = true;
          }
        }
        continue;
      }

      const oMinX = obs.minX - area.margin;
      const oMaxX = obs.maxX + area.margin;
      const oMinZ = obs.minZ - area.margin;
      const oMaxZ = obs.maxZ + area.margin;
      if (cx >= oMinX && cx <= oMaxX && cz >= oMinZ && cz <= oMaxZ) {
        const candidates: Array<{ x: number; z: number; dist: number; walkable: boolean }> = [
          { x: oMinX - eps, z: cz, dist: Math.abs(cx - oMinX), walkable: false },
          { x: oMaxX + eps, z: cz, dist: Math.abs(oMaxX - cx), walkable: false },
          { x: cx, z: oMinZ - eps, dist: Math.abs(cz - oMinZ), walkable: false },
          { x: cx, z: oMaxZ + eps, dist: Math.abs(oMaxZ - cz), walkable: false },
        ]
          .filter((c) => c.x >= minX && c.x <= maxX && c.z >= minZ && c.z <= maxZ)
          .map((c) => ({ ...c, walkable: isPointWalkable(area, c.x, c.z) }));

        if (candidates.length > 0) {
          candidates.sort((a, b) => {
            if (a.walkable !== b.walkable) return a.walkable ? -1 : 1;
            return a.dist - b.dist;
          });
          cx = candidates[0].x;
          cz = candidates[0].z;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  // If still inside a BlockedGrid cell (or corner trapped between two boxes), spiral-search nearest walkable cell
  if (!isPointWalkable(area, cx, cz)) {
    const step = area.blockedGrid ? area.blockedGrid.cellSize : 0.12;
    let bestX = cx;
    let bestZ = cz;
    let bestDist2 = Infinity;
    for (let ring = 1; ring <= 10; ring++) {
      let foundInRing = false;
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.abs(dx) !== ring && Math.abs(dz) !== ring) continue;
          const tx = cx + dx * step;
          const tz = cz + dz * step;
          if (!isPointWalkable(area, tx, tz)) continue;
          const d2 = (tx - cx) * (tx - cx) + (tz - cz) * (tz - cz);
          if (d2 < bestDist2) {
            bestDist2 = d2;
            bestX = tx;
            bestZ = tz;
            foundInRing = true;
          }
        }
      }
      if (foundInRing) {
        return { x: bestX, z: bestZ };
      }
    }
  }

  return { x: cx, z: cz };
}

/**
 * Advances a floor movement step safely without ever clipping through obstacles:
 * tries full step -> X-only slide -> Z-only slide -> stays put (or ejects cleanly if starting overlapped).
 */
export function stepFloorSafe(
  area: RoomPlayArea,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): Vec2 {
  if (isPointWalkable(area, toX, toZ) && hasClearFloorLine(area, fromX, fromZ, toX, toZ)) {
    return { x: toX, z: toZ };
  }
  // If starting point was already inside a newly-scanned obstacle, gently push out toward safety
  if (!isPointWalkable(area, fromX, fromZ)) {
    return clampToPlayArea(area, toX, toZ);
  }
  // Smooth wall/furniture sliding along whichever axis remains walkable!
  if (isPointWalkable(area, toX, fromZ)) {
    return { x: toX, z: fromZ };
  }
  if (isPointWalkable(area, fromX, toZ)) {
    return { x: fromX, z: toZ };
  }
  return { x: fromX, z: fromZ };
}

/**
 * Rebuilds `area.hopSurfaces` from any furniture obstacles within comfy hopping height & area.
 */
export function rebuildHopSurfaces(area: RoomPlayArea): void {
  const surfaces: HopSurface[] = [];
  const offset = area.margin + 0.14;

  for (const obs of area.obstacles) {
    const h = obs.height ?? 0;
    if (h < MIN_HOP_HEIGHT || h > MAX_HOP_HEIGHT) continue;
    const w = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
    const d = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
    if (w * d < MIN_HOP_AREA_M2) continue;

    // Sample candidate launch/landing spots along all 4 sides (oriented when `obs.obb` is present!)
    const launchPoints: Vec2[] = [];
    if (obs.obb) {
      const obb = obs.obb;
      const c = Math.cos(obb.yaw);
      const s = Math.sin(obb.yaw);
      const toW = (lu: number, lv: number) => ({
        x: obb.cx + lu * c - lv * s,
        z: obb.cz + lu * s + lv * c,
      });
      const uSamples = w > 1.0 ? [-obb.hx * 0.5, 0, obb.hx * 0.5] : [0];
      const vSamples = d > 1.0 ? [-obb.hz * 0.5, 0, obb.hz * 0.5] : [0];
      for (const su of uSamples) {
        const p1 = toW(su, obb.hz + offset);
        const p2 = toW(su, -obb.hz - offset);
        if (isPointWalkable(area, p1.x, p1.z)) launchPoints.push(p1);
        if (isPointWalkable(area, p2.x, p2.z)) launchPoints.push(p2);
      }
      for (const sv of vSamples) {
        const p1 = toW(-obb.hx - offset, sv);
        const p2 = toW(obb.hx + offset, sv);
        if (isPointWalkable(area, p1.x, p1.z)) launchPoints.push(p1);
        if (isPointWalkable(area, p2.x, p2.z)) launchPoints.push(p2);
      }
    } else {
      const midX = (obs.minX + obs.maxX) * 0.5;
      const midZ = (obs.minZ + obs.maxZ) * 0.5;
      const xSamples = w > 1.0 ? [obs.minX + w * 0.25, midX, obs.maxX - w * 0.25] : [midX];
      const zSamples = d > 1.0 ? [obs.minZ + d * 0.25, midZ, obs.maxZ - d * 0.25] : [midZ];

      for (const sx of xSamples) {
        if (isPointWalkable(area, sx, obs.maxZ + offset)) launchPoints.push({ x: sx, z: obs.maxZ + offset });
        if (isPointWalkable(area, sx, obs.minZ - offset)) launchPoints.push({ x: sx, z: obs.minZ - offset });
      }
      for (const sz of zSamples) {
        if (isPointWalkable(area, obs.minX - offset, sz)) launchPoints.push({ x: obs.minX - offset, z: sz });
        if (isPointWalkable(area, obs.maxX + offset, sz)) launchPoints.push({ x: obs.maxX + offset, z: sz });
      }
    }

    if (launchPoints.length === 0) continue;

    surfaces.push({
      id: obs.id,
      label: obs.label ?? 'furniture',
      minX: obs.minX,
      maxX: obs.maxX,
      minZ: obs.minZ,
      maxZ: obs.maxZ,
      surfaceY: area.floorY + h,
      launchPoints,
      obb: obs.obb,
    });
  }

  area.hopSurfaces = surfaces;
  rebuildHideoutSpots(area);
}

const SOLID_BASE_LABELS = new Set(['couch', 'sofa', 'ottoman', 'bench', 'storage', 'cabinet', 'box']);
const TABLE_HIDEOUT_LABELS = new Set([
  'table',
  'desk',
  'coffee table',
  'dining table',
  'side table',
  'nightstand',
  'bed',
]);

/**
 * Extracts covered under-table / under-desk `HideoutSpot`s from room obstacles so dinos can
 * scamper underneath tables, disappear beneath the tabletop, lurk/peek out at the player,
 * and playfully pounce out!
 */
export function rebuildHideoutSpots(area: RoomPlayArea): void {
  const hideouts: HideoutSpot[] = [];
  const outOffset = area.margin + 0.16;

  for (const obs of area.obstacles) {
    const h = obs.height ?? 0;
    if (h < MIN_HIDEOUT_HEIGHT || h > MAX_HIDEOUT_HEIGHT) continue;
    const label = (obs.label ?? '').toLowerCase().trim();
    if (SOLID_BASE_LABELS.has(label)) continue;
    // Allow explicit tables/desks/beds OR tall table-height scanned surfaces (>= 0.52m)
    const isTableLike = TABLE_HIDEOUT_LABELS.has(label) || (h >= 0.52 && h <= MAX_HIDEOUT_HEIGHT);
    if (!isTableLike) continue;

    const w = obs.maxX - obs.minX;
    const d = obs.maxZ - obs.minZ;
    if (w < 0.44 || d < 0.44 || w * d < 0.24) continue;

    const midX = (obs.minX + obs.maxX) * 0.5;
    const midZ = (obs.minZ + obs.maxZ) * 0.5;
    const peekInsetX = Math.min(0.16, w * 0.24);
    const peekInsetZ = Math.min(0.16, d * 0.24);

    const candidates: HideoutEntry[] = [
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

    const entryPoints = candidates.filter((c) => isPointWalkable(area, c.outX, c.outZ));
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
    });
  }

  area.hideouts = hideouts;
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

export function findHopSurfaceAt(area: RoomPlayArea, x: number, z: number, pad = 0.05): HopSurface | null {
  for (const s of area.hopSurfaces) {
    if (s.obb) {
      if (isPointInOBB(s.obb, x, z, pad)) return s;
      continue;
    }
    if (x >= s.minX - pad && x <= s.maxX + pad && z >= s.minZ - pad && z <= s.maxZ + pad) {
      return s;
    }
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

export function sampleWanderPoint(
  area: RoomPlayArea,
  fromX: number,
  fromZ: number,
  rng: () => number = Math.random,
): Vec2 {
  const minX = area.centerX - area.halfWidth + area.margin;
  const maxX = area.centerX + area.halfWidth - area.margin;
  const minZ = area.centerZ - area.halfDepth + area.margin;
  const maxZ = area.centerZ + area.halfDepth - area.margin;

  for (let attempt = 0; attempt < 32; attempt++) {
    const rx = minX + rng() * (maxX - minX);
    const rz = minZ + rng() * (maxZ - minZ);
    const dist = Math.hypot(rx - fromX, rz - fromZ);
    if (dist >= 0.45 && dist <= 2.2 && isPointWalkable(area, rx, rz)) {
      return { x: rx, z: rz };
    }
  }

  return clampToPlayArea(area, area.centerX, area.centerZ);
}

/**
 * Checks whether a straight line segment on the floor stays completely clear of obstacles & BlockedGrid.
 */
export function hasClearFloorLine(
  area: RoomPlayArea,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): boolean {
  const dist = Math.hypot(x1 - x0, z1 - z0);
  if (dist < 1e-4) return isPointWalkable(area, x1, z1);
  const steps = Math.max(2, Math.ceil(dist / 0.08));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!isPointWalkable(area, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) {
      return false;
    }
  }
  return true;
}

/**
 * Lightweight 2D Grid A* pathfinder on a 0.12m occupancy grid with line-of-sight smoothing
 * and best-reachable fallback (never commands the dino to walk straight through a wall or couch!).
 */
export function findFloorPath(
  area: RoomPlayArea,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  cellSize = 0.12,
): Vec2[] {
  const start = clampToPlayArea(area, startX, startZ);
  const goal = clampToPlayArea(area, goalX, goalZ);

  if (Math.hypot(goal.x - start.x, goal.z - start.z) < 0.12) {
    return hasClearFloorLine(area, start.x, start.z, goal.x, goal.z) ? [goal] : [start];
  }

  // Fast path: straight line is completely obstacle-free!
  if (hasClearFloorLine(area, start.x, start.z, goal.x, goal.z)) {
    return [goal];
  }

  const originX = area.centerX - area.halfWidth;
  const originZ = area.centerZ - area.halfDepth;
  const spanX = area.halfWidth * 2;
  const spanZ = area.halfDepth * 2;
  const effCell = Math.max(cellSize, spanX / 64, spanZ / 64);
  const cols = Math.max(4, Math.min(64, Math.ceil(spanX / effCell)));
  const rows = Math.max(4, Math.min(64, Math.ceil(spanZ / effCell)));
  const total = cols * rows;

  const toGrid = (wx: number, wz: number): [number, number] => [
    Math.max(0, Math.min(cols - 1, Math.floor((wx - originX) / effCell))),
    Math.max(0, Math.min(rows - 1, Math.floor((wz - originZ) / effCell))),
  ];
  const toWorld = (gx: number, gz: number): Vec2 => ({
    x: originX + (gx + 0.5) * effCell,
    z: originZ + (gz + 0.5) * effCell,
  });

  const [sx, sz] = toGrid(start.x, start.z);
  const [gx, gz] = toGrid(goal.x, goal.z);
  const startIdx = sz * cols + sx;
  const goalIdx = gz * cols + gx;

  const walkable = new Uint8Array(total);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wp = toWorld(c, r);
      walkable[r * cols + c] = isPointWalkable(area, wp.x, wp.z) ? 1 : 0;
    }
  }
  walkable[startIdx] = 1;
  if (isPointWalkable(area, goal.x, goal.z)) {
    walkable[goalIdx] = 1;
  }

  const gScore = new Float32Array(total);
  gScore.fill(1e9);
  gScore[startIdx] = 0;

  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);

  const closed = new Uint8Array(total);
  const open: number[] = [startIdx];
  const fScore = new Float32Array(total);
  fScore.fill(1e9);
  fScore[startIdx] = Math.hypot(gx - sx, gz - sz);

  const dirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  let found = false;
  let bestVisitedIdx = startIdx;
  let bestVisitedDist = Math.hypot(gx - sx, gz - sz);

  while (open.length > 0) {
    let bestPos = 0;
    for (let i = 1; i < open.length; i++) {
      if (fScore[open[i]] < fScore[open[bestPos]]) bestPos = i;
    }
    const curr = open[bestPos];
    open.splice(bestPos, 1);

    if (curr === goalIdx) {
      found = true;
      break;
    }
    if (closed[curr]) continue;
    closed[curr] = 1;

    const cx = curr % cols;
    const cz = Math.floor(curr / cols);
    const hDist = Math.hypot(gx - cx, gz - cz);
    if (hDist < bestVisitedDist) {
      bestVisitedDist = hDist;
      bestVisitedIdx = curr;
    }

    for (const [dx, dz, cost] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
      const nIdx = nz * cols + nx;
      if (closed[nIdx] || !walkable[nIdx]) continue;
      // Prevent diagonal corner cutting through obstacle corners
      if (dx !== 0 && dz !== 0) {
        if (!walkable[cz * cols + nx] || !walkable[nz * cols + cx]) continue;
      }

      // Soft EDT clearance preference keeps the pet centered in narrow aisles without blocking them!
      let clearancePenalty = 0;
      const bg = area.blockedGrid;
      if (bg?.edtDistSq) {
        const wp = toWorld(nx, nz);
        const bc = Math.floor((wp.x - bg.originX) / bg.cellSize);
        const br = Math.floor((wp.z - bg.originZ) / bg.cellSize);
        if (bc >= 0 && bc < bg.cols && br >= 0 && br < bg.rows) {
          const d2 = bg.edtDistSq[br * bg.cols + bc];
          if (d2 < 0.09) {
            clearancePenalty = 0.25 * (1 - d2 / 0.09);
          }
        }
      }

      const tentative = gScore[curr] + cost + clearancePenalty;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = curr;
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + Math.hypot(gx - nx, gz - nz);
        if (!open.includes(nIdx)) open.push(nIdx);
      }
    }
  }

  // If goal is completely walled off, route cleanly to the closest reachable walkable spot — NEVER through walls!
  const targetIdx = found ? goalIdx : bestVisitedIdx;
  if (targetIdx === startIdx) {
    return [start];
  }

  const rawPoints: Vec2[] = [];
  let trace = targetIdx;
  while (trace !== -1 && trace !== startIdx) {
    const tx = trace % cols;
    const tz = Math.floor(trace / cols);
    rawPoints.push(toWorld(tx, tz));
    trace = cameFrom[trace];
  }
  rawPoints.reverse();
  if (found && rawPoints.length > 0 && isPointWalkable(area, goal.x, goal.z)) {
    rawPoints[rawPoints.length - 1] = goal;
  }

  if (rawPoints.length === 0) {
    return [start];
  }

  // Greedy line-of-sight smoothing to turn grid cells into crisp natural waypoints
  const smoothed: Vec2[] = [];
  let anchor: Vec2 = start;
  let i = 0;
  while (i < rawPoints.length) {
    let furthest = i;
    for (let j = rawPoints.length - 1; j > i; j--) {
      if (hasClearFloorLine(area, anchor.x, anchor.z, rawPoints[j].x, rawPoints[j].z)) {
        furthest = j;
        break;
      }
    }
    smoothed.push(rawPoints[furthest]);
    anchor = rawPoints[furthest];
    i = furthest + 1;
  }

  return smoothed;
}
