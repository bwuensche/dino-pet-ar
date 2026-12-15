import { computeSquaredEDT, isPointInOBB } from '../spatial/obb.ts';
import { getEffectiveHardMargin, type BlockedGrid, type RoomPlayArea } from './types.ts';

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
  scratchCells?: Uint8Array,
): BlockedGrid {
  const edtDistSq = computeSquaredEDT(unDilatedMask, cols, rows, cellSize, scratchEdt);
  const total = cols * rows;
  const cells = scratchCells && scratchCells.length === total ? scratchCells : new Uint8Array(total);
  const effHard = hardRadiusM !== undefined && hardRadiusM > 0 ? hardRadiusM : petRadiusM;
  const r2 = effHard * effHard;
  for (let i = 0; i < total; i++) {
    cells[i] = edtDistSq[i] < r2 ? 1 : 0;
  }
  return { originX, originZ, cellSize, cols, rows, cells, hardRadiusM, edtDistSq };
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

interface CachedSolidObstacle {
  isObb: boolean;
  cx: number;
  cz: number;
  cos: number;
  sin: number;
  hxHard: number;
  hzHard: number;
  hxCore: number;
  hzCore: number;
  minXHard: number;
  maxXHard: number;
  minZHard: number;
  maxZHard: number;
  minXCore: number;
  maxXCore: number;
  minZCore: number;
  maxZCore: number;
}

const cachedObsScratch: CachedSolidObstacle[] = [];
const cachedObsResult: { items: readonly CachedSolidObstacle[]; count: number } = {
  items: cachedObsScratch,
  count: 0,
};

/**
 * Internal navigation helper: precomputes OBB `cos`/`sin` and inflated AABB bounds for all solid
 * (`!openUnderneath`) obstacles into a single non-reentrant module-level scratch buffer so grid
 * BFS / A* loops perform zero trig and zero heap allocation per call. Callers must consume the
 * returned slice synchronously before invoking another navigation helper.
 */
export function fillCachedSolidObstacles(
  area: RoomPlayArea,
  hardMargin: number,
  corePad: number,
): { readonly items: readonly CachedSolidObstacle[]; readonly count: number } {
  let count = 0;
  const obstacles = area.obstacles;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.openUnderneath) continue;
    let slot = cachedObsScratch[count];
    if (!slot) {
      slot = {
        isObb: false,
        cx: 0,
        cz: 0,
        cos: 1,
        sin: 0,
        hxHard: 0,
        hzHard: 0,
        hxCore: 0,
        hzCore: 0,
        minXHard: 0,
        maxXHard: 0,
        minZHard: 0,
        maxZHard: 0,
        minXCore: 0,
        maxXCore: 0,
        minZCore: 0,
        maxZCore: 0,
      };
      cachedObsScratch.push(slot);
    }
    if (obs.obb) {
      const obb = obs.obb;
      const c = Math.cos(obb.yaw);
      const s = Math.sin(obb.yaw);
      const absC = Math.abs(c);
      const absS = Math.abs(s);
      const hxHard = obb.hx + hardMargin;
      const hzHard = obb.hz + hardMargin;
      const hxCore = obb.hx + corePad;
      const hzCore = obb.hz + corePad;
      const extXHard = absC * hxHard + absS * hzHard;
      const extZHard = absS * hxHard + absC * hzHard;
      const extXCore = absC * hxCore + absS * hzCore;
      const extZCore = absS * hxCore + absC * hzCore;
      slot.isObb = true;
      slot.cx = obb.cx;
      slot.cz = obb.cz;
      slot.cos = c;
      slot.sin = s;
      slot.hxHard = hxHard;
      slot.hzHard = hzHard;
      slot.hxCore = hxCore;
      slot.hzCore = hzCore;
      slot.minXHard = obb.cx - extXHard;
      slot.maxXHard = obb.cx + extXHard;
      slot.minZHard = obb.cz - extZHard;
      slot.maxZHard = obb.cz + extZHard;
      slot.minXCore = obb.cx - extXCore;
      slot.maxXCore = obb.cx + extXCore;
      slot.minZCore = obb.cz - extZCore;
      slot.maxZCore = obb.cz + extZCore;
    } else {
      slot.isObb = false;
      slot.minXHard = obs.minX - hardMargin;
      slot.maxXHard = obs.maxX + hardMargin;
      slot.minZHard = obs.minZ - hardMargin;
      slot.maxZHard = obs.maxZ + hardMargin;
      slot.minXCore = obs.minX - corePad;
      slot.maxXCore = obs.maxX + corePad;
      slot.minZCore = obs.minZ - corePad;
      slot.maxZCore = obs.maxZ + corePad;
    }
    count++;
  }
  cachedObsResult.count = count;
  return cachedObsResult;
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

  // Precompute play-area bounds, nest circle, and OBB cos/sin once outside the BFS loop!
  const hardMargin = getEffectiveHardMargin(area);
  const playMinX = area.centerX - area.halfWidth + hardMargin;
  const playMaxX = area.centerX + area.halfWidth - hardMargin;
  const playMinZ = area.centerZ - area.halfDepth + hardMargin;
  const playMaxZ = area.centerZ + area.halfDepth - hardMargin;
  const nz = area.nestZone;
  const nzR2 = nz ? nz.radius * nz.radius : 0;
  const obsCache = fillCachedSolidObstacles(area, hardMargin, 0.03);
  const obsItems = obsCache.items;
  const obsCount = obsCache.count;
  const walls = area.wallPlanes;
  const wallCount = walls ? walls.length : 0;
  const wallFloorCheckY = area.floorY + 0.65;
  const wallHalfPad = hardMargin * 0.5;
  const wallBackPad = -(0.08 + hardMargin);
  const bgCells = bg.cells;
  const bgOriginX = bg.originX;
  const bgOriginZ = bg.originZ;
  const bgCellSize = bg.cellSize;
  const cols = bg.cols;
  const rows = bg.rows;

  const isCellWalkable = (c: number, r: number): boolean => {
    if (bgCells[r * cols + c] === 1) return false;
    const wx = bgOriginX + (c + 0.5) * bgCellSize;
    const wz = bgOriginZ + (r + 0.5) * bgCellSize;
    if (wx < playMinX || wx > playMaxX || wz < playMinZ || wz > playMaxZ) return false;
    if (nz) {
      const dx = wx - nz.x;
      const dz = wz - nz.z;
      if (dx * dx + dz * dz < nzR2) return false;
    }
    for (let i = 0; i < obsCount; i++) {
      const o = obsItems[i];
      if (wx < o.minXHard || wx > o.maxXHard || wz < o.minZHard || wz > o.maxZHard) continue;
      if (!o.isObb) return false;
      const dx = wx - o.cx;
      const dz = wz - o.cz;
      const u = dx * o.cos + dz * o.sin;
      const v = -dx * o.sin + dz * o.cos;
      if (Math.abs(u) <= o.hxHard && Math.abs(v) <= o.hzHard) return false;
    }
    if (wallCount > 0 && walls) {
      for (let i = 0; i < wallCount; i++) {
        const w = walls[i];
        if (w.minY > wallFloorCheckY) continue;
        const dx = wx - w.cx;
        const dz = wz - w.cz;
        const tang = Math.abs(-dx * w.nz + dz * w.nx);
        if (tang > w.halfSpan + wallHalfPad) continue;
        const norm = dx * w.nx + dz * w.nz;
        if (norm < hardMargin && norm > wallBackPad) return false;
      }
    }
    return true;
  };

  const findNearestSeed = (baseX: number, baseZ: number): [number, number] | null => {
    const cx = Math.max(0, Math.min(cols - 1, Math.floor((baseX - bgOriginX) / bgCellSize)));
    const cz = Math.max(0, Math.min(rows - 1, Math.floor((baseZ - bgOriginZ) / bgCellSize)));
    if (isCellWalkable(cx, cz)) return [cx, cz];
    const maxRing = Math.min(28, Math.max(10, Math.ceil(1.6 / bgCellSize)));
    for (let ring = 1; ring <= maxRing; ring++) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.abs(dx) !== ring && Math.abs(dz) !== ring) continue;
          const nc = cx + dx;
          const nr = cz + dz;
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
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
  const startIdx = sz * cols + sx;
  mask[startIdx] = 1;
  queue[tail++] = startIdx;

  let count = 0;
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
  const areaM2 = count * bgCellSize * bgCellSize;
  return areaM2 >= 0.55 ? { mask, count } : null;
}
