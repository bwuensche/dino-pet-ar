import {
  fillCachedSolidObstacles,
  isOutsideSolidCore,
  isPointReachable,
  isPointWalkable,
} from './blockedGrid.ts';
import { clampToPlayArea, getObstacleClearanceAndNormal, hasClearFloorLine } from './clearanceAndSliding.ts';
import {
  getEffectiveHardMargin,
  type FloorPathResult,
  type ObstacleClearanceResult,
  type RoomPlayArea,
  type Vec2,
} from './types.ts';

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

  // Lazy on-demand cell evaluation (255 = unknown): A* typically touches < 10% of the window,
  // avoiding up to 28k eager OBB trig evaluations per pathfind while producing identical paths!
  walkable.fill(255, 0, total);
  for (let i = 0; i < total; i++) {
    gScore[i] = 1e9;
    fScore[i] = 1e9;
    cameFrom[i] = -1;
    closed[i] = 0;
    heapPos[i] = -1;
  }

  const hardMargin = getEffectiveHardMargin(area);
  const corePad = 0.03;
  const hardMinX = playMinX + hardMargin;
  const hardMaxX = playMaxX - hardMargin;
  const hardMinZ = playMinZ + hardMargin;
  const hardMaxZ = playMaxZ - hardMargin;
  const coreMinX = playMinX + corePad;
  const coreMaxX = playMaxX - corePad;
  const coreMinZ = playMinZ + corePad;
  const coreMaxZ = playMaxZ - corePad;
  const nestZone = area.nestZone;
  const nestZoneR2 = nestZone ? nestZone.radius * nestZone.radius : 0;
  const obsCache = fillCachedSolidObstacles(area, hardMargin, corePad);
  const obsItems = obsCache.items;
  const obsCount = obsCache.count;
  const walls = area.wallPlanes;
  const wallCount = walls ? walls.length : 0;
  const wallFloorCheckY = area.floorY + 0.65;
  const wallHardHalfPad = hardMargin * 0.5;
  const wallHardBackPad = -(0.08 + hardMargin);
  const wallCoreHalfPad = corePad * 0.5;
  const wallCoreBackPad = -(0.08 + corePad);
  const corePadSq = corePad * corePad;

  const evalCell = (idx: number, c: number, r: number): number => {
    const cached = walkable[idx];
    if (cached !== 255) return cached;
    const wx = originX + (c + 0.5) * effCell;
    const wz = originZ + (r + 0.5) * effCell;

    // 1. Try fast walkable check (state = 1)
    let isWalk = wx >= hardMinX && wx <= hardMaxX && wz >= hardMinZ && wz <= hardMaxZ;
    if (isWalk && nestZone) {
      const dx = wx - nestZone.x;
      const dz = wz - nestZone.z;
      if (dx * dx + dz * dz < nestZoneR2) isWalk = false;
    }
    let bgIdx = -1;
    if (bg) {
      const bc = Math.floor((wx - bg.originX) / bg.cellSize);
      const br = Math.floor((wz - bg.originZ) / bg.cellSize);
      if (bc >= 0 && bc < bg.cols && br >= 0 && br < bg.rows) {
        bgIdx = br * bg.cols + bc;
        if (isWalk && bg.cells[bgIdx] === 1) isWalk = false;
      }
    }
    if (isWalk) {
      for (let i = 0; i < obsCount; i++) {
        const o = obsItems[i];
        if (wx < o.minXHard || wx > o.maxXHard || wz < o.minZHard || wz > o.maxZHard) continue;
        if (!o.isObb) {
          isWalk = false;
          break;
        }
        const dx = wx - o.cx;
        const dz = wz - o.cz;
        if (Math.abs(dx * o.cos + dz * o.sin) <= o.hxHard && Math.abs(-dx * o.sin + dz * o.cos) <= o.hzHard) {
          isWalk = false;
          break;
        }
      }
    }
    if (isWalk && wallCount > 0 && walls) {
      for (let i = 0; i < wallCount; i++) {
        const w = walls[i];
        if (w.minY > wallFloorCheckY) continue;
        const dx = wx - w.cx;
        const dz = wz - w.cz;
        if (Math.abs(-dx * w.nz + dz * w.nx) > w.halfSpan + wallHardHalfPad) continue;
        const norm = dx * w.nx + dz * w.nz;
        if (norm < hardMargin && norm > wallHardBackPad) {
          isWalk = false;
          break;
        }
      }
    }
    if (isWalk) {
      walkable[idx] = 1;
      return 1;
    }

    // 2. Soft escape margin check (outside un-inflated solid core => state = 2, else 0)
    if (wx < coreMinX || wx > coreMaxX || wz < coreMinZ || wz > coreMaxZ) {
      walkable[idx] = 0;
      return 0;
    }
    if (bgIdx >= 0 && bg?.edtDistSq && bg.edtDistSq[bgIdx] < corePadSq) {
      walkable[idx] = 0;
      return 0;
    }
    for (let i = 0; i < obsCount; i++) {
      const o = obsItems[i];
      if (wx < o.minXCore || wx > o.maxXCore || wz < o.minZCore || wz > o.maxZCore) continue;
      if (!o.isObb) {
        walkable[idx] = 0;
        return 0;
      }
      const dx = wx - o.cx;
      const dz = wz - o.cz;
      if (Math.abs(dx * o.cos + dz * o.sin) <= o.hxCore && Math.abs(-dx * o.sin + dz * o.cos) <= o.hzCore) {
        walkable[idx] = 0;
        return 0;
      }
    }
    if (wallCount > 0 && walls) {
      for (let i = 0; i < wallCount; i++) {
        const w = walls[i];
        if (w.minY > wallFloorCheckY) continue;
        const dx = wx - w.cx;
        const dz = wz - w.cz;
        if (Math.abs(-dx * w.nz + dz * w.nx) > w.halfSpan + wallCoreHalfPad) continue;
        const norm = dx * w.nx + dz * w.nz;
        if (norm < corePad && norm > wallCoreBackPad) {
          walkable[idx] = 0;
          return 0;
        }
      }
    }
    walkable[idx] = 2;
    return 2;
  };

  const sx = Math.max(0, Math.min(cols - 1, Math.floor((start.x - originX) / effCell)));
  const sz = Math.max(0, Math.min(rows - 1, Math.floor((start.z - originZ) / effCell)));
  const gx = Math.max(0, Math.min(cols - 1, Math.floor((goal.x - originX) / effCell)));
  const gz = Math.max(0, Math.min(rows - 1, Math.floor((goal.z - originZ) / effCell)));
  const startIdx = sz * cols + sx;
  const goalIdx = gz * cols + gx;

  if (evalCell(startIdx, sx, sz) === 0) {
    walkable[startIdx] = 2;
  }
  if (isPointWalkable(area, goal.x, goal.z)) {
    walkable[goalIdx] = 1;
  } else {
    evalCell(goalIdx, gx, gz);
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
      if (closed[nIdx]) continue;
      const nState = evalCell(nIdx, nx, nz);
      if (nState === 0) continue;
      // Normal walkable cells NEVER enter soft-escape margin cells (`2`); only a margin-trapped start
      // can traverse `2 -> 2` / `2 -> 1` (with heavy escape penalty) to climb cleanly back onto open floor!
      if (currState === 1 && nState !== 1) continue;
      // Prevent diagonal corner cutting through obstacle corners
      if (dir[0] !== 0 && dir[1] !== 0) {
        const sA = evalCell(cz * cols + nx, nx, cz);
        const sB = evalCell(nz * cols + cx, cx, nz);
        if (currState === 1) {
          if (sA !== 1 || sB !== 1) continue;
        } else if (sA === 0 || sB === 0) {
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
