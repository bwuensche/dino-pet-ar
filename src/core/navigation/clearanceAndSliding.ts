import { isPointReachable, isPointWalkable } from './blockedGrid.ts';
import {
  getEffectiveHardMargin,
  type ObstacleClearanceResult,
  type RoomPlayArea,
  type Vec2,
} from './types.ts';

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

const slideClearanceScratch: ObstacleClearanceResult = { clearance: 0, nx: 0, nz: 0 };
const CORNER_DEFLECT_ANGLES = [0.45, -0.45, 0.85, -0.85, 1.25, -1.25, 1.65, -1.65] as const;

function canStepTo(area: RoomPlayArea, fromX: number, fromZ: number, x: number, z: number): boolean {
  if (!isPointWalkable(area, x, z)) return false;
  const d = Math.hypot(x - fromX, z - fromZ);
  // For micro-steps (<= 4.5 cm, smaller than a grid cell), endpoint walkability suffices and avoids
  // floating-point midpoint rejections on tight 6 cm grid cell corners!
  return d <= 0.045 || hasClearFloorLine(area, fromX, fromZ, x, z);
}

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

  if (canStepTo(area, fromX, fromZ, toX, toZ)) {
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
        if (canStepTo(area, fromX, fromZ, sx, sz)) {
          return { x: sx, z: sz };
        }
        const pureX = fromX + tx * proj;
        const pureZ = fromZ + tz * proj;
        if (canStepTo(area, fromX, fromZ, pureX, pureZ)) {
          return { x: pureX, z: pureZ };
        }
      }
      // Corner deflection fan: try ±26°..±95° at full & half step so dinos NEVER freeze dead on sharp L-corners!
      const baseAng = Math.atan2(moveZ, moveX);
      for (let scaleIdx = 0; scaleIdx < 2; scaleIdx++) {
        const sc = scaleIdx === 0 ? 0.85 : 0.5;
        for (let i = 0; i < CORNER_DEFLECT_ANGLES.length; i++) {
          const a = baseAng + CORNER_DEFLECT_ANGLES[i];
          const dx = Math.cos(a) * moveLen * sc;
          const dz = Math.sin(a) * moveLen * sc;
          const cx = fromX + dx;
          const cz = fromZ + dz;
          if (canStepTo(area, fromX, fromZ, cx, cz)) {
            return { x: cx, z: cz };
          }
        }
      }
      // Un-pin micro-nudge outward along obstacle normal when wedged right against a 6cm grid tooth
      const unpinX = fromX + nx * Math.min(0.015, moveLen * 0.45);
      const unpinZ = fromZ + nz * Math.min(0.015, moveLen * 0.45);
      if (canStepTo(area, fromX, fromZ, unpinX, unpinZ)) {
        return { x: unpinX, z: unpinZ };
      }
    }
  }

  // 2. Fallback axis-aligned slides
  if (canStepTo(area, fromX, fromZ, toX, fromZ)) {
    return { x: toX, z: fromZ };
  }
  if (canStepTo(area, fromX, fromZ, fromX, toZ)) {
    return { x: fromX, z: toZ };
  }
  return { x: fromX, z: fromZ };
}
