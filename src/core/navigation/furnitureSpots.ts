import { isPointInOBB } from '../spatial/obb.ts';
import { isPointReachable, isPointWalkable } from './blockedGrid.ts';
import { clampToPlayArea } from './clearanceAndSliding.ts';
import {
  getEffectiveHardMargin,
  MAX_HIDEOUT_HEIGHT,
  MAX_HOP_HEIGHT,
  MIN_HIDEOUT_HEIGHT,
  MIN_HOP_AREA_M2,
  MIN_HOP_HEIGHT,
  NEST_RADIUS_BASE,
  NEST_RADIUS_UPGRADED,
  type HideoutEntry,
  type HideoutSpot,
  type HighRoostSpot,
  type HopSurface,
  type NestZone,
  type RoomPlayArea,
  type Vec2,
  type WallClingSpot,
} from './types.ts';

const SURFACE_INSET = 0.14;
const SURFACE_BLOCKER_PAD = 0.15;
const DEFAULT_NEST_FAN_OFFSETS = [0, 0.42, -0.42, 0.85, -0.85, 1.32, -1.32, 1.9, -1.9, Math.PI] as const;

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
  let fanOffsets: readonly number[] = DEFAULT_NEST_FAN_OFFSETS;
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
      walkBounds: obs.walkableTop,
      blockers: obs.surfaceBlockers,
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
 * across verified `openUnderneath` furniture obstacles (and optionally solid-base `HideoutSpot`s),
 * or `null` in open space.
 */
export function getOverheadClearanceY(
  area: RoomPlayArea,
  x: number,
  z: number,
  padM = 0.04,
  includeSolidHideouts = true,
): number | null {
  let lowest: number | null = null;

  if (includeSolidHideouts && area.hideouts) {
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
  includeSolidHideouts = true,
): number | null {
  let lowest = getOverheadClearanceY(area, x, z, bodyPadM, includeSolidHideouts);
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const frontCeil = getOverheadClearanceY(
    area,
    x + sinY * frontExtentM,
    z + cosY * frontExtentM,
    0.04,
    includeSolidHideouts,
  );
  if (frontCeil !== null && (lowest === null || frontCeil < lowest)) {
    lowest = frontCeil;
  }
  const backCeil = getOverheadClearanceY(
    area,
    x - sinY * backExtentM,
    z - cosY * backExtentM,
    0.04,
    includeSolidHideouts,
  );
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

export function isPointOnHighRoost(roost: HighRoostSpot, x: number, z: number, pad = 0.14): boolean {
  if (roost.obb) {
    return isPointInOBB(roost.obb, x, z, pad);
  }
  return x >= roost.minX - pad && x <= roost.maxX + pad && z >= roost.minZ - pad && z <= roost.maxZ + pad;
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

function isInsideAnySurfaceBlocker(
  blockers: HopSurface['blockers'],
  x: number,
  z: number,
  pad: number,
): boolean {
  if (!blockers) return false;
  for (let i = 0; i < blockers.length; i++) {
    const b = blockers[i];
    if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) {
      return true;
    }
  }
  return false;
}

function ejectFromSurfaceBlockers(
  x: number,
  z: number,
  wMinX: number,
  wMaxX: number,
  wMinZ: number,
  wMaxZ: number,
  blockers: HopSurface['blockers'],
  pad = SURFACE_BLOCKER_PAD,
): Vec2 {
  let cx = x;
  let cz = z;
  if (!blockers || blockers.length === 0) {
    return { x: cx, z: cz };
  }
  const eps = 1e-3;
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (let i = 0; i < blockers.length; i++) {
      const b = blockers[i];
      const bMinX = b.minX - pad;
      const bMaxX = b.maxX + pad;
      const bMinZ = b.minZ - pad;
      const bMaxZ = b.maxZ + pad;
      if (cx <= bMinX || cx >= bMaxX || cz <= bMinZ || cz >= bMaxZ) continue;

      let bestX = cx;
      let bestZ = cz;
      let bestScore = Infinity;
      for (let side = 0; side < 4; side++) {
        let candX = cx;
        let candZ = cz;
        if (side === 0) candX = bMinX - eps;
        else if (side === 1) candX = bMaxX + eps;
        else if (side === 2) candZ = bMinZ - eps;
        else candZ = bMaxZ + eps;
        if (candX < wMinX || candX > wMaxX || candZ < wMinZ || candZ > wMaxZ) continue;
        const dist = Math.hypot(candX - cx, candZ - cz);
        const overlapsOther = isInsideAnySurfaceBlocker(blockers, candX, candZ, pad);
        const score = dist + (overlapsOther ? 10 : 0);
        if (score < bestScore) {
          bestScore = score;
          bestX = candX;
          bestZ = candZ;
        }
      }
      if (bestScore < Infinity) {
        cx = bestX;
        cz = bestZ;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return { x: cx, z: cz };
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
  const wb = surface.walkBounds;
  const baseMinX = wb ? wb.minX : surface.minX;
  const baseMaxX = wb ? wb.maxX : surface.maxX;
  const baseMinZ = wb ? wb.minZ : surface.minZ;
  const baseMaxZ = wb ? wb.maxZ : surface.maxZ;
  const halfW = (baseMaxX - baseMinX) * 0.5;
  const halfD = (baseMaxZ - baseMinZ) * 0.5;
  const insetX = Math.min(SURFACE_INSET, halfW * 0.5);
  const insetZ = Math.min(SURFACE_INSET, halfD * 0.5);
  const wMinX = baseMinX + insetX;
  const wMaxX = baseMaxX - insetX;
  const wMinZ = baseMinZ + insetZ;
  const wMaxZ = baseMaxZ - insetZ;
  const clampedX = Math.max(wMinX, Math.min(wMaxX, x));
  const clampedZ = Math.max(wMinZ, Math.min(wMaxZ, z));
  return ejectFromSurfaceBlockers(clampedX, clampedZ, wMinX, wMaxX, wMinZ, wMaxZ, surface.blockers);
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
  const wb = surface.walkBounds;
  const baseMinX = wb ? wb.minX : surface.minX;
  const baseMaxX = wb ? wb.maxX : surface.maxX;
  const baseMinZ = wb ? wb.minZ : surface.minZ;
  const baseMaxZ = wb ? wb.maxZ : surface.maxZ;
  const halfW = (baseMaxX - baseMinX) * 0.5;
  const halfD = (baseMaxZ - baseMinZ) * 0.5;
  const insetX = Math.min(SURFACE_INSET, halfW * 0.5);
  const insetZ = Math.min(SURFACE_INSET, halfD * 0.5);
  const wMinX = baseMinX + insetX;
  const wMaxX = baseMaxX - insetX;
  const wMinZ = baseMinZ + insetZ;
  const wMaxZ = baseMaxZ - insetZ;
  const spanX = Math.max(0.01, wMaxX - wMinX);
  const spanZ = Math.max(0.01, wMaxZ - wMinZ);

  if (surface.blockers && surface.blockers.length > 0) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const rx = wMinX + rng() * spanX;
      const rz = wMinZ + rng() * spanZ;
      if (!isInsideAnySurfaceBlocker(surface.blockers, rx, rz, SURFACE_BLOCKER_PAD)) {
        return { x: rx, z: rz };
      }
    }
    return clampToHopSurface(surface, (wMinX + wMaxX) * 0.5, (wMinZ + wMaxZ) * 0.5);
  }
  return {
    x: wMinX + rng() * spanX,
    z: wMinZ + rng() * spanZ,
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

/** Returns the `HopSurface` supporting an elevated toy/target at `(tx, ty, tz)`, or `null` if on the floor/high air. */
export function findTargetHopSurface(
  area: RoomPlayArea,
  tx: number,
  ty: number,
  tz: number,
): HopSurface | null {
  if (ty <= area.floorY + 0.14) return null;
  const surf = findHopSurfaceAt(area, tx, tz, 0.06);
  if (!surf) return null;
  if (ty >= surf.surfaceY - 0.06 && ty <= surf.surfaceY + 0.22) {
    return surf;
  }
  return null;
}

/**
 * Picks the best walkable floor edge spot around `surf` for a long-necked Brachiosaurus
 * reaching across furniture to grab a treat, fetch ball, or snowball at `(targetX, targetZ)`.
 */
export function resolveBrachioSurfaceEdgeGoal(
  surf: HopSurface,
  dinoX: number,
  dinoZ: number,
  targetX: number,
  targetZ: number,
): Vec2 | null {
  if (surf.launchPoints.length === 0) return null;
  let best = surf.launchPoints[0];
  let bestScore = Infinity;
  for (let i = 0; i < surf.launchPoints.length; i++) {
    const pt = surf.launchPoints[i];
    const score = Math.hypot(pt.x - targetX, pt.z - targetZ) + 0.35 * Math.hypot(pt.x - dinoX, pt.z - dinoZ);
    if (score < bestScore) {
      bestScore = score;
      best = pt;
    }
  }
  return { x: best.x, z: best.z };
}
