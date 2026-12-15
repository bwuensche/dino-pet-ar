/**
 * Zero-GC 2D Oriented Bounding Box (OBB) fitting via Andrew's Monotone Chain Convex Hull +
 * Rotating Calipers, optional ±6° Manhattan wall-axis snapping, non-convex L-shaped furniture
 * bisection (`fillRatio < 0.72`), 4-Connected Component Labeling (4-CCL) with height continuity,
 * exact Sutherland-Hodgman OBB polygon IoU, and 2-pass 1D squared Euclidean Distance Transform (EDT).
 *
 * Pure TypeScript — zero Three.js or DOM imports.
 */

export interface OBB2D {
  cx: number;
  cz: number;
  /** Half-width along local +U = (cos(yaw), sin(yaw)). */
  hx: number;
  /** Half-depth along local +V = (-sin(yaw), cos(yaw)). */
  hz: number;
  /** Orientation angle in radians in the XZ plane. */
  yaw: number;
  area: number;
  /** Ratio of occupied cell area to OBB area (`[0..1]`); `< 0.72` signals non-convex L/U shape. */
  fillRatio: number;
}

export interface OBBScratch {
  idx: Int32Array;
  hull: Int32Array;
}

export function createOBBScratch(maxPoints = 2048): OBBScratch {
  return {
    idx: new Int32Array(maxPoints),
    hull: new Int32Array(maxPoints * 2),
  };
}

/** Returns the 4 world-space XZ corners of an `OBB2D` in CCW order. */
export function getOBBCornersXZ(obb: OBB2D): Array<{ x: number; z: number }> {
  const c = Math.cos(obb.yaw);
  const s = Math.sin(obb.yaw);
  const ux = c * obb.hx;
  const uz = s * obb.hx;
  const vx = -s * obb.hz;
  const vz = c * obb.hz;
  return [
    { x: obb.cx - ux - vx, z: obb.cz - uz - vz },
    { x: obb.cx + ux - vx, z: obb.cz + uz - vz },
    { x: obb.cx + ux + vx, z: obb.cz + uz + vz },
    { x: obb.cx - ux + vx, z: obb.cz - uz + vz },
  ];
}

/** Tests whether point `(x, z)` lies inside `obb` expanded by `pad` meters on each axis. */
export function isPointInOBB(obb: OBB2D, x: number, z: number, pad = 0): boolean {
  const dx = x - obb.cx;
  const dz = z - obb.cz;
  const c = Math.cos(obb.yaw);
  const s = Math.sin(obb.yaw);
  const u = dx * c + dz * s;
  const v = -dx * s + dz * c;
  return Math.abs(u) <= obb.hx + pad && Math.abs(v) <= obb.hz + pad;
}

/**
 * Fits the exact minimum-area enclosing `OBB2D` over `count` 2D points stored as flat
 * `[x0, z0, x1, z1, ...]` in `ptsXZ` using Andrew's Monotone Chain + Rotating Calipers,
 * with optional ±6° Manhattan snapping to `dominantRoomYawRad`.
 */
export function fitMinAreaOBB(
  ptsXZ: Float32Array,
  count: number,
  cellArea: number,
  occupiedCellCount: number,
  cellHalfPad: number,
  scratch: OBBScratch,
  dominantRoomYawRad: number | null = null,
): OBB2D | null {
  if (count < 1) return null;

  if (count < 3) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < count; i++) {
      const x = ptsXZ[i * 2];
      const z = ptsXZ[i * 2 + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const hx = 0.5 * (maxX - minX) + cellHalfPad;
    const hz = 0.5 * (maxZ - minZ) + cellHalfPad;
    const area = 4 * hx * hz;
    return {
      cx: 0.5 * (minX + maxX),
      cz: 0.5 * (minZ + maxZ),
      hx,
      hz,
      yaw: 0,
      area,
      fillRatio: Math.min(1, (occupiedCellCount * cellArea) / Math.max(area, 1e-6)),
    };
  }

  // Ensure scratch capacity if a very large cluster appears
  const idx = count <= scratch.idx.length ? scratch.idx : new Int32Array(count);
  const hull = count * 2 <= scratch.hull.length ? scratch.hull : new Int32Array(count * 2);

  // 1. Lexicographic Shell sort on index buffer (fast O(n^1.25), zero allocation)
  for (let i = 0; i < count; i++) idx[i] = i;
  for (let gap = count >> 1; gap > 0; gap >>= 1) {
    for (let i = gap; i < count; i++) {
      const key = idx[i];
      const kx = ptsXZ[key * 2];
      const kz = ptsXZ[key * 2 + 1];
      let j = i;
      while (j >= gap) {
        const p = idx[j - gap];
        const px = ptsXZ[p * 2];
        const pz = ptsXZ[p * 2 + 1];
        if (px < kx || (px === kx && pz <= kz)) break;
        idx[j] = p;
        j -= gap;
      }
      idx[j] = key;
    }
  }

  // 2. Andrew's Monotone Chain convex hull (drops collinear interior points)
  let k = 0;
  const cross = (o: number, a: number, b: number): number => {
    const ox = ptsXZ[o * 2];
    const oz = ptsXZ[o * 2 + 1];
    return (ptsXZ[a * 2] - ox) * (ptsXZ[b * 2 + 1] - oz) - (ptsXZ[a * 2 + 1] - oz) * (ptsXZ[b * 2] - ox);
  };

  for (let i = 0; i < count; i++) {
    const p = idx[i];
    while (k >= 2 && cross(hull[k - 2], hull[k - 1], p) <= 1e-9) k--;
    hull[k++] = p;
  }
  const lowerLen = k + 1;
  for (let i = count - 2; i >= 0; i--) {
    const p = idx[i];
    while (k >= lowerLen && cross(hull[k - 2], hull[k - 1], p) <= 1e-9) k--;
    hull[k++] = p;
  }
  const hLen = k - 1;
  if (hLen < 3) {
    // Collinear points (e.g. straight thin wall segment): align along endpoints!
    const a = idx[0] * 2;
    const b = idx[count - 1] * 2;
    const ex = ptsXZ[b] - ptsXZ[a];
    const ez = ptsXZ[b + 1] - ptsXZ[a + 1];
    const el = Math.hypot(ex, ez);
    const yaw = el > 1e-6 ? Math.atan2(ez, ex) : 0;
    const hx = el * 0.5 + cellHalfPad;
    const hz = cellHalfPad;
    const area = 4 * hx * hz;
    return {
      cx: 0.5 * (ptsXZ[a] + ptsXZ[b]),
      cz: 0.5 * (ptsXZ[a + 1] + ptsXZ[b + 1]),
      hx,
      hz,
      yaw,
      area,
      fillRatio: Math.min(1, (occupiedCellCount * cellArea) / Math.max(area, 1e-6)),
    };
  }

  // 3. Evaluate exact minimum-area bounding box across all convex hull edge axes
  let bestArea = Infinity;
  let bestUx = 1;
  let bestUz = 0;
  let bestMinU = 0;
  let bestMaxU = 0;
  let bestMinV = 0;
  let bestMaxV = 0;

  for (let i = 0; i < hLen; i++) {
    const a = hull[i] * 2;
    const b = hull[(i + 1) % hLen] * 2;
    const ex = ptsXZ[b] - ptsXZ[a];
    const ez = ptsXZ[b + 1] - ptsXZ[a + 1];
    const el = Math.hypot(ex, ez);
    if (el < 1e-6) continue;

    const ux = ex / el;
    const uz = ez / el;
    const vx = -uz;
    const vz = ux;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let j = 0; j < hLen; j++) {
      const p = hull[j] * 2;
      const pu = ptsXZ[p] * ux + ptsXZ[p + 1] * uz;
      const pv = ptsXZ[p] * vx + ptsXZ[p + 1] * vz;
      if (pu < minU) minU = pu;
      if (pu > maxU) maxU = pu;
      if (pv < minV) minV = pv;
      if (pv > maxV) maxV = pv;
    }
    const area = (maxU - minU + cellHalfPad * 2) * (maxV - minV + cellHalfPad * 2);
    if (area < bestArea) {
      bestArea = area;
      bestUx = ux;
      bestUz = uz;
      bestMinU = minU;
      bestMaxU = maxU;
      bestMinV = minV;
      bestMaxV = maxV;
    }
  }

  let yaw = Math.atan2(bestUz, bestUx);

  // 4. Optional ±6° Manhattan snapping to dominant room wall yaw (mod 90°)
  if (dominantRoomYawRad !== null && Number.isFinite(dominantRoomYawRad)) {
    const halfPi = Math.PI * 0.5;
    const diff = ((((yaw - dominantRoomYawRad) % halfPi) + halfPi * 1.5) % halfPi) - halfPi * 0.5;
    if (Math.abs(diff) <= 0.10472) {
      yaw -= diff;
      bestUx = Math.cos(yaw);
      bestUz = Math.sin(yaw);
      const vx = -bestUz;
      const vz = bestUx;
      bestMinU = Infinity;
      bestMaxU = -Infinity;
      bestMinV = Infinity;
      bestMaxV = -Infinity;
      for (let j = 0; j < hLen; j++) {
        const p = hull[j] * 2;
        const pu = ptsXZ[p] * bestUx + ptsXZ[p + 1] * bestUz;
        const pv = ptsXZ[p] * vx + ptsXZ[p + 1] * vz;
        if (pu < minUOr(bestMinU)) bestMinU = pu;
        if (pu > bestMaxU) bestMaxU = pu;
        if (pv < bestMinV) bestMinV = pv;
        if (pv > bestMaxV) bestMaxV = pv;
      }
    }
  }

  const hx = 0.5 * (bestMaxU - bestMinU) + cellHalfPad;
  const hz = 0.5 * (bestMaxV - bestMinV) + cellHalfPad;
  const cu = 0.5 * (bestMaxU + bestMinU);
  const cv = 0.5 * (bestMaxV + bestMinV);
  const cx = cu * bestUx - cv * bestUz;
  const cz = cu * bestUz + cv * bestUx;
  const paddedArea = 4.0 * hx * hz;
  return {
    cx,
    cz,
    hx,
    hz,
    yaw,
    area: paddedArea,
    fillRatio: Math.min(1.0, (occupiedCellCount * cellArea) / Math.max(paddedArea, 1e-6)),
  };
}

function minUOr(v: number): number {
  return v;
}

export interface ExtractedOrientedCluster {
  obb: OBB2D;
  medianHeightM: number;
  cellCount: number;
}

export interface ClusterExtractionOptions {
  minCells: number;
  minAreaM2?: number;
  maxSpanM?: number;
  /** If provided, 4-CCL only merges neighbor cells with `|y(u) - y(v)| <= maxHeightDeltaMm`. */
  heightYmm?: Int16Array | null;
  maxHeightDeltaMm?: number;
  dominantRoomYawRad?: number | null;
  /** Enable automatic L-shape / non-convex split when `fillRatio < 0.72` and `area > 0.60 m²`. */
  splitNonConvex?: boolean;
}

/**
 * Extracts tight oriented clusters from an un-dilated 2D binary grid mask using 4-Connected
 * Component Labeling (never bridges diagonal corners or walkable aisles!), Rotating Calipers OBBs,
 * and automatic L-shape bisection for non-convex sectionals.
 */
interface ClusterScratch {
  cellsCap: number;
  visited: Uint8Array;
  queue: Int32Array;
  clusterCells: Int32Array;
  pts: Float32Array;
  quickPts: Float32Array;
  splitLeft: Int32Array;
  splitRight: Int32Array;
  bestLeft: Int32Array;
  bestRight: Int32Array;
  histU: Int32Array;
  histV: Int32Array;
  heights: number[];
  obbScratch: OBBScratch;
}

const clusterScratch: ClusterScratch = {
  cellsCap: 0,
  visited: new Uint8Array(0),
  queue: new Int32Array(0),
  clusterCells: new Int32Array(0),
  pts: new Float32Array(0),
  quickPts: new Float32Array(0),
  splitLeft: new Int32Array(0),
  splitRight: new Int32Array(0),
  bestLeft: new Int32Array(0),
  bestRight: new Int32Array(0),
  histU: new Int32Array(12),
  histV: new Int32Array(12),
  heights: [],
  obbScratch: createOBBScratch(2048),
};

function ensureClusterScratch(cells: number): ClusterScratch {
  if (clusterScratch.cellsCap < cells) {
    clusterScratch.cellsCap = cells;
    clusterScratch.visited = new Uint8Array(cells);
    clusterScratch.queue = new Int32Array(cells);
    clusterScratch.clusterCells = new Int32Array(cells);
    clusterScratch.pts = new Float32Array(cells * 2);
    clusterScratch.quickPts = new Float32Array(cells * 2);
    clusterScratch.splitLeft = new Int32Array(cells);
    clusterScratch.splitRight = new Int32Array(cells);
    clusterScratch.bestLeft = new Int32Array(cells);
    clusterScratch.bestRight = new Int32Array(cells);
  }
  return clusterScratch;
}

interface EdtScratch {
  totalCap: number;
  dimCap: number;
  tmp: Float32Array;
  v: Int32Array;
  z: Float32Array;
  f: Float32Array;
}

const edtScratchPool: EdtScratch = {
  totalCap: 0,
  dimCap: 0,
  tmp: new Float32Array(0),
  v: new Int32Array(0),
  z: new Float32Array(0),
  f: new Float32Array(0),
};

function ensureEdtScratch(total: number, maxDim: number): EdtScratch {
  if (edtScratchPool.totalCap < total) {
    edtScratchPool.totalCap = total;
    edtScratchPool.tmp = new Float32Array(total);
  }
  if (edtScratchPool.dimCap < maxDim) {
    edtScratchPool.dimCap = maxDim;
    edtScratchPool.v = new Int32Array(maxDim);
    edtScratchPool.z = new Float32Array(maxDim + 1);
    edtScratchPool.f = new Float32Array(maxDim);
  }
  return edtScratchPool;
}

export function extractOrientedClusters(
  mask: Uint8Array,
  n: number,
  originX: number,
  originZ: number,
  res: number,
  options: ClusterExtractionOptions,
): ExtractedOrientedCluster[] {
  const cells = n * n;
  const cs = ensureClusterScratch(cells);
  const visited = cs.visited;
  visited.fill(0, 0, cells);
  const queue = cs.queue;
  const clusterCells = cs.clusterCells;
  const scratch = cs.obbScratch;
  const results: ExtractedOrientedCluster[] = [];

  const heightYmm = options.heightYmm ?? null;
  const maxHeightDeltaMm = options.maxHeightDeltaMm ?? 80;
  const minAreaM2 = options.minAreaM2 ?? 0.08;
  const maxSpanM = options.maxSpanM ?? 4.2;
  const splitNonConvex = options.splitNonConvex ?? true;
  const cellArea = res * res;
  const cellHalfPad = res * 0.5;
  const domYaw = options.dominantRoomYawRad ?? null;

  const fitSubsetQuickOBB = (subset: Int32Array, subLen: number): OBB2D | null => {
    const pts = cs.quickPts;
    for (let i = 0; i < subLen; i++) {
      const cIdx = subset[i];
      const gz = (cIdx / n) | 0;
      const gx = cIdx - gz * n;
      pts[i * 2] = originX + (gx + 0.5) * res;
      pts[i * 2 + 1] = originZ + (gz + 0.5) * res;
    }
    return fitMinAreaOBB(pts, subLen, cellArea, subLen, cellHalfPad, scratch, domYaw);
  };

  const fitCellSubset = (subset: Int32Array, subLen: number, depth: number): void => {
    if (subLen < options.minCells) return;

    // Gather perimeter points only (or all points if small) for ultra-fast convex hull
    const pts = cs.pts;
    let ptCount = 0;
    const heights = cs.heights;
    heights.length = 0;

    for (let i = 0; i < subLen; i++) {
      const cIdx = subset[i];
      const gz = (cIdx / n) | 0;
      const gx = cIdx - gz * n;
      if (heightYmm && heightYmm[cIdx] > 0) {
        heights.push(heightYmm[cIdx]);
      }
      // Check if perimeter cell (at least one 4-neighbor not in mask)
      const isInterior =
        gx > 0 &&
        gx < n - 1 &&
        gz > 0 &&
        gz < n - 1 &&
        mask[cIdx - 1] !== 0 &&
        mask[cIdx + 1] !== 0 &&
        mask[cIdx - n] !== 0 &&
        mask[cIdx + n] !== 0;
      if (!isInterior || subLen <= 16) {
        pts[ptCount * 2] = originX + (gx + 0.5) * res;
        pts[ptCount * 2 + 1] = originZ + (gz + 0.5) * res;
        ptCount++;
      }
    }

    if (ptCount < 3) {
      // Fallback: include all cells
      ptCount = 0;
      for (let i = 0; i < subLen; i++) {
        const cIdx = subset[i];
        const gz = (cIdx / n) | 0;
        const gx = cIdx - gz * n;
        pts[ptCount * 2] = originX + (gx + 0.5) * res;
        pts[ptCount * 2 + 1] = originZ + (gz + 0.5) * res;
        ptCount++;
      }
    }

    const obb = fitMinAreaOBB(pts, ptCount, cellArea, subLen, cellHalfPad, scratch, domYaw);
    if (!obb) return;

    // Non-convex L-shaped sectional decomposition: split when fillRatio < 0.76 and area > 0.60 m²
    // by picking the axis/cut that minimizes combined child OBB area (< 85% of parent OBB area)!
    // INVARIANT: `depth` must stay capped at `< 1` while `cs.bestLeft`/`cs.bestRight` are single-level scratch buffers.
    if (splitNonConvex && depth < 1 && obb.fillRatio < 0.76 && obb.area > 0.6) {
      const split = trySplitNonConvexCluster(
        subset,
        subLen,
        obb,
        n,
        originX,
        originZ,
        res,
        options.minCells,
        fitSubsetQuickOBB,
        cs,
      );
      if (split) {
        fitCellSubset(split.left, split.leftLen, depth + 1);
        fitCellSubset(split.right, split.rightLen, depth + 1);
        return;
      }
    }

    const spanW = obb.hx * 2;
    const spanD = obb.hz * 2;
    if (obb.area < minAreaM2 || spanW > maxSpanM || spanD > maxSpanM) return;

    let medianHeightM = 0.45;
    if (heights.length > 0) {
      heights.sort((a, b) => a - b);
      // When clutter (mugs/books/bowls) sits atop a flat tabletop, upper quartiles skew upward;
      // use the 35th percentile whenever IQR > 45mm so the surface stays locked to the actual furniture top!
      const p25 = heights[heights.length >> 2];
      const p75 = heights[(heights.length * 3) >> 2];
      const idxH = p75 - p25 > 45 ? Math.floor(heights.length * 0.35) : heights.length >> 1;
      medianHeightM = heights[idxH] * 0.001;
    }

    results.push({ obb, medianHeightM, cellCount: subLen });
  };

  for (let start = 0; start < cells; start++) {
    if (!mask[start] || visited[start]) continue;

    let qHead = 0;
    let qTail = 0;
    let clLen = 0;
    visited[start] = 1;
    queue[qTail++] = start;

    while (qHead < qTail) {
      const cur = queue[qHead++];
      clusterCells[clLen++] = cur;
      const gz = (cur / n) | 0;
      const gx = cur - gz * n;
      const curH = heightYmm ? heightYmm[cur] : 0;

      // Strict 4-connectivity (N, S, W, E) — inlined to avoid per-node closure allocation!
      if (gx > 0) {
        const nk = cur - 1;
        if (
          !visited[nk] &&
          mask[nk] &&
          (!heightYmm ||
            curH <= 0 ||
            heightYmm[nk] <= 0 ||
            Math.abs(heightYmm[nk] - curH) <= maxHeightDeltaMm)
        ) {
          visited[nk] = 1;
          queue[qTail++] = nk;
        }
      }
      if (gx + 1 < n) {
        const nk = cur + 1;
        if (
          !visited[nk] &&
          mask[nk] &&
          (!heightYmm ||
            curH <= 0 ||
            heightYmm[nk] <= 0 ||
            Math.abs(heightYmm[nk] - curH) <= maxHeightDeltaMm)
        ) {
          visited[nk] = 1;
          queue[qTail++] = nk;
        }
      }
      if (gz > 0) {
        const nk = cur - n;
        if (
          !visited[nk] &&
          mask[nk] &&
          (!heightYmm ||
            curH <= 0 ||
            heightYmm[nk] <= 0 ||
            Math.abs(heightYmm[nk] - curH) <= maxHeightDeltaMm)
        ) {
          visited[nk] = 1;
          queue[qTail++] = nk;
        }
      }
      if (gz + 1 < n) {
        const nk = cur + n;
        if (
          !visited[nk] &&
          mask[nk] &&
          (!heightYmm ||
            curH <= 0 ||
            heightYmm[nk] <= 0 ||
            Math.abs(heightYmm[nk] - curH) <= maxHeightDeltaMm)
        ) {
          visited[nk] = 1;
          queue[qTail++] = nk;
        }
      }
    }

    if (clLen >= options.minCells) {
      fitCellSubset(clusterCells, clLen, 0);
    }
  }

  return results;
}

/**
 * Splits a non-convex cluster (e.g. L-shaped sectional sofa) by testing candidate cut planes
 * across `obb.yaw` and `obb.yaw + π/4` (handling diagonal minimum-area hulls of L-shapes!)
 * and selecting the split that strictly minimizes `leftObb.area + rightObb.area`.
 */
function trySplitNonConvexCluster(
  subset: Int32Array,
  subLen: number,
  obb: OBB2D,
  n: number,
  originX: number,
  originZ: number,
  res: number,
  minCells: number,
  fitQuick: (cells: Int32Array, len: number) => OBB2D | null,
  cs: ClusterScratch,
): { left: Int32Array; leftLen: number; right: Int32Array; rightLen: number } | null {
  const bins = 12;
  const candidateYaws = [obb.yaw, obb.yaw + Math.PI * 0.25];

  let bestAreaSum = obb.area * 0.85; // Must shrink total OBB area by at least 15%
  let bestLeftLen = 0;
  let bestRightLen = 0;
  let hasBest = false;
  const histU = cs.histU;
  const histV = cs.histV;
  const left = cs.splitLeft;
  const right = cs.splitRight;

  for (const yaw of candidateYaws) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < subLen; i++) {
      const cIdx = subset[i];
      const gz = (cIdx / n) | 0;
      const gx = cIdx - gz * n;
      const dx = originX + (gx + 0.5) * res - obb.cx;
      const dz = originZ + (gz + 0.5) * res - obb.cz;
      const u = dx * c + dz * s;
      const v = -dx * s + dz * c;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const spanU = Math.max(1e-3, maxU - minU);
    const spanV = Math.max(1e-3, maxV - minV);
    histU.fill(0);
    histV.fill(0);
    for (let i = 0; i < subLen; i++) {
      const cIdx = subset[i];
      const gz = (cIdx / n) | 0;
      const gx = cIdx - gz * n;
      const dx = originX + (gx + 0.5) * res - obb.cx;
      const dz = originZ + (gz + 0.5) * res - obb.cz;
      const u = dx * c + dz * s;
      const v = -dx * s + dz * c;
      const bu = Math.max(0, Math.min(bins - 1, Math.floor(((u - minU) / spanU) * bins)));
      const bv = Math.max(0, Math.min(bins - 1, Math.floor(((v - minV) / spanV) * bins)));
      histU[bu]++;
      histV[bv]++;
    }

    // Find best step cut on U and best step cut on V for this yaw, and evaluate exact child OBB area!
    let bestUBin = -1;
    let bestUStep = 2;
    let bestVBin = -1;
    let bestVStep = 2;
    for (let b = 2; b < bins - 2; b++) {
      const dU = Math.abs(histU[b] - histU[b - 1]);
      if (dU > bestUStep) {
        bestUStep = dU;
        bestUBin = b;
      }
      const dV = Math.abs(histV[b] - histV[b - 1]);
      if (dV > bestVStep) {
        bestVStep = dV;
        bestVBin = b;
      }
    }

    const cuts: Array<{ axis: 'u' | 'v'; coord: number }> = [];
    if (bestUBin >= 0) cuts.push({ axis: 'u', coord: minU + (bestUBin / bins) * spanU });
    if (bestVBin >= 0) cuts.push({ axis: 'v', coord: minV + (bestVBin / bins) * spanV });

    for (const cut of cuts) {
      let leftLen = 0;
      let rightLen = 0;
      for (let i = 0; i < subLen; i++) {
        const cIdx = subset[i];
        const gz = (cIdx / n) | 0;
        const gx = cIdx - gz * n;
        const dx = originX + (gx + 0.5) * res - obb.cx;
        const dz = originZ + (gz + 0.5) * res - obb.cz;
        const coord = cut.axis === 'u' ? dx * c + dz * s : -dx * s + dz * c;
        if (coord < cut.coord) left[leftLen++] = cIdx;
        else right[rightLen++] = cIdx;
      }
      if (leftLen < minCells || rightLen < minCells) continue;
      if (leftLen < subLen * 0.15 || rightLen < subLen * 0.15) continue;
      const leftObb = fitQuick(left, leftLen);
      const rightObb = fitQuick(right, rightLen);
      if (!leftObb || !rightObb) continue;
      // Require BOTH split wings to be genuinely convex/solid (>=0.68 fill) so sparse partial scans
      // of a single rectangular couch never get falsely sliced into two fragments!
      if (leftObb.fillRatio < 0.68 || rightObb.fillRatio < 0.68) continue;
      const areaSum = leftObb.area + rightObb.area;
      if (areaSum < bestAreaSum) {
        bestAreaSum = areaSum;
        cs.bestLeft.set(left.subarray(0, leftLen), 0);
        cs.bestRight.set(right.subarray(0, rightLen), 0);
        bestLeftLen = leftLen;
        bestRightLen = rightLen;
        hasBest = true;
      }
    }
  }

  return hasBest
    ? { left: cs.bestLeft, leftLen: bestLeftLen, right: cs.bestRight, rightLen: bestRightLen }
    : null;
}

/**
 * Exact 2D convex polygon intersection area via Sutherland-Hodgman clipping, returning
 * exact Intersection-over-Union (`IoU ∈ [0, 1]`) between two oriented rectangles.
 */
export function computeOBBIoU(a: OBB2D, b: OBB2D): number {
  const polyA = getOBBCornersXZ(a);
  const polyB = getOBBCornersXZ(b);
  const inter = clipPolygonConvex(polyA, polyB);
  const interArea = polygonAreaXZ(inter);
  const unionArea = a.area + b.area - interArea;
  if (unionArea <= 1e-9) return 0;
  return Math.max(0, Math.min(1, interArea / unionArea));
}

/**
 * Computes maximum signed distance (meters) that any corner of `predicted` protrudes outside
 * `truth` (used for the Max Aisle Protrusion Error QA metric).
 */
export function computeMaxProtrusionOutsideOBB(predicted: OBB2D, truth: OBB2D): number {
  const corners = getOBBCornersXZ(predicted);
  const c = Math.cos(truth.yaw);
  const s = Math.sin(truth.yaw);
  let maxOut = 0;
  for (const pt of corners) {
    const dx = pt.x - truth.cx;
    const dz = pt.z - truth.cz;
    const u = Math.abs(dx * c + dz * s) - truth.hx;
    const v = Math.abs(-dx * s + dz * c) - truth.hz;
    const signedDist = u > 0 && v > 0 ? Math.hypot(u, v) : Math.max(u, v, 0);
    if (signedDist > maxOut) maxOut = signedDist;
  }
  return maxOut;
}

function clipPolygonConvex(
  subject: Array<{ x: number; z: number }>,
  clip: Array<{ x: number; z: number }>,
): Array<{ x: number; z: number }> {
  let output = subject;
  const clipLen = clip.length;
  for (let i = 0; i < clipLen; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clipLen];
    const input = output;
    output = [];
    if (input.length === 0) break;

    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const isInside = (p: { x: number; z: number }) => ex * (p.z - a.z) - ez * (p.x - a.x) >= -1e-9;

    let s = input[input.length - 1];
    let sIn = isInside(s);
    for (let j = 0; j < input.length; j++) {
      const e = input[j];
      const eIn = isInside(e);
      if (eIn) {
        if (!sIn) {
          output.push(lineIntersect(s, e, a, b));
        }
        output.push(e);
      } else if (sIn) {
        output.push(lineIntersect(s, e, a, b));
      }
      s = e;
      sIn = eIn;
    }
  }
  return output;
}

function lineIntersect(
  p1: { x: number; z: number },
  p2: { x: number; z: number },
  p3: { x: number; z: number },
  p4: { x: number; z: number },
): { x: number; z: number } {
  const dx1 = p2.x - p1.x;
  const dz1 = p2.z - p1.z;
  const dx2 = p4.x - p3.x;
  const dz2 = p4.z - p3.z;
  const denom = dx1 * dz2 - dz1 * dx2;
  if (Math.abs(denom) < 1e-12) return p2;
  const t = ((p3.x - p1.x) * dz2 - (p3.z - p1.z) * dx2) / denom;
  return { x: p1.x + t * dx1, z: p1.z + t * dz1 };
}

function polygonAreaXZ(poly: Array<{ x: number; z: number }>): number {
  if (poly.length < 3) return 0;
  let area2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area2 += a.x * b.z - b.x * a.z;
  }
  return Math.abs(area2) * 0.5;
}

/**
 * Exact two-pass 1D squared Euclidean Distance Transform (Felzenszwalb-Huttenlocher `O(cols*rows)`)
 * computing squared distance (in meters²) from every cell to the nearest blocked obstacle cell.
 * Keeps pet-radius inflation strictly in the navigation costmap without distorting furniture shapes!
 */
export function computeSquaredEDT(
  blockedMask: Uint8Array,
  cols: number,
  rows: number,
  cellSize: number,
  outDistSq?: Float32Array,
): Float32Array {
  const total = cols * rows;
  const INF = 1e12;
  const maxDim = Math.max(cols, rows);
  const es = ensureEdtScratch(total, maxDim);
  const tmp = es.tmp;
  const res = outDistSq && outDistSq.length === total ? outDistSq : new Float32Array(total);
  const v = es.v;
  const z = es.z;
  const f = es.f;

  const edt1D = (len: number, out: Float32Array, start: number, stride: number): void => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const d = q - v[k];
      out[start + q * stride] = d * d + f[v[k]];
    }
  };

  // Pass 1: along columns
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      f[r] = blockedMask[r * cols + c] ? 0 : INF;
    }
    edt1D(rows, tmp, c, cols);
  }

  // Pass 2: along rows
  for (let r = 0; r < rows; r++) {
    const rowStart = r * cols;
    for (let c = 0; c < cols; c++) {
      f[c] = tmp[rowStart + c];
    }
    edt1D(cols, res, rowStart, 1);
  }

  const cellArea = cellSize * cellSize;
  for (let i = 0; i < total; i++) {
    res[i] = res[i] >= INF * 0.5 ? INF : res[i] * cellArea;
  }
  return res;
}
