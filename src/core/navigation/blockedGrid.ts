import { computeSquaredEDT, isPointInOBB } from '../spatial/obb.ts';
import { getEffectiveHardMargin, type BlockedGrid, type RoomPlayArea } from './types.ts';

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
 * and within `pad` meters in front of / `0.08 m + pad` behind the wall plane).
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
export function isOutsideSolidCore(area: RoomPlayArea, x: number, z: number): boolean {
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
    const cx = Math.max(0, Math.min(bg.cols - 1, Math.floor((baseX - bg.originX) / bg.cellSize)));
    const cz = Math.max(0, Math.min(bg.rows - 1, Math.floor((baseZ - bg.originZ) / bg.cellSize)));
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
