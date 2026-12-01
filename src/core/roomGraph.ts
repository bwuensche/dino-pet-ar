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
  /** Elevated horizontal surfaces (couches, tables, beds) the dino can hop onto! */
  hopSurfaces: HopSurface[];
}

export const MIN_HOP_HEIGHT = 0.20;
export const MAX_HOP_HEIGHT = 0.72;
export const MIN_HOP_AREA_M2 = 0.25;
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
    hopSurfaces: [],
  };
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
    if (
      x >= obs.minX - area.margin &&
      x <= obs.maxX + area.margin &&
      z >= obs.minZ - area.margin &&
      z <= obs.maxZ + area.margin
    ) {
      return false;
    }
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

  // Push cleanly out of any overlapped obstacle onto the nearest valid in-room side
  const eps = 1e-3;
  for (const obs of area.obstacles) {
    const oMinX = obs.minX - area.margin;
    const oMaxX = obs.maxX + area.margin;
    const oMinZ = obs.minZ - area.margin;
    const oMaxZ = obs.maxZ + area.margin;
    if (cx >= oMinX && cx <= oMaxX && cz >= oMinZ && cz <= oMaxZ) {
      const candidates: Array<{ x: number; z: number; dist: number }> = [
        { x: oMinX - eps, z: cz, dist: Math.abs(cx - oMinX) },
        { x: oMaxX + eps, z: cz, dist: Math.abs(oMaxX - cx) },
        { x: cx, z: oMinZ - eps, dist: Math.abs(cz - oMinZ) },
        { x: cx, z: oMaxZ + eps, dist: Math.abs(oMaxZ - cz) },
      ].filter((c) => c.x >= minX && c.x <= maxX && c.z >= minZ && c.z <= maxZ);

      if (candidates.length > 0) {
        candidates.sort((a, b) => a.dist - b.dist);
        cx = candidates[0].x;
        cz = candidates[0].z;
      }
    }
  }

  return { x: cx, z: cz };
}

/**
 * Rebuilds `area.hopSurfaces` from any furniture obstacles within comfy hopping height & area.
 */
export function rebuildHopSurfaces(area: RoomPlayArea): void {
  const surfaces: HopSurface[] = [];
  const offset = area.margin + 0.12;

  for (const obs of area.obstacles) {
    const h = obs.height ?? 0;
    if (h < MIN_HOP_HEIGHT || h > MAX_HOP_HEIGHT) continue;
    const w = obs.maxX - obs.minX;
    const d = obs.maxZ - obs.minZ;
    if (w * d < MIN_HOP_AREA_M2) continue;

    // Sample candidate launch/landing spots along all 4 sides of the obstacle perimeter
    const launchPoints: Vec2[] = [];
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
    });
  }

  area.hopSurfaces = surfaces;
}

export function getHopSurfaceById(area: RoomPlayArea, id: string | null): HopSurface | null {
  if (!id) return null;
  return area.hopSurfaces.find((s) => s.id === id) ?? null;
}

export function findHopSurfaceAt(area: RoomPlayArea, x: number, z: number, pad = 0.05): HopSurface | null {
  for (const s of area.hopSurfaces) {
    if (x >= s.minX - pad && x <= s.maxX + pad && z >= s.minZ - pad && z <= s.maxZ + pad) {
      return s;
    }
  }
  return null;
}

export function clampToHopSurface(surface: HopSurface, x: number, z: number): Vec2 {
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

  for (let attempt = 0; attempt < 24; attempt++) {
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
 * Checks whether a straight line segment on the floor stays completely clear of obstacles.
 */
export function hasClearFloorLine(area: RoomPlayArea, x0: number, z0: number, x1: number, z1: number): boolean {
  const dist = Math.hypot(x1 - x0, z1 - z0);
  const steps = Math.max(2, Math.ceil(dist / 0.10));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!isPointWalkable(area, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) {
      return false;
    }
  }
  return true;
}

/**
 * Lightweight 2D Grid A* pathfinder on a 0.15m occupancy grid with line-of-sight smoothing.
 * Pure TS (zero Three.js/DOM imports) so the dino routes cleanly around sofas, tables, and Quest meshes.
 */
export function findFloorPath(
  area: RoomPlayArea,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  cellSize = 0.15,
): Vec2[] {
  const start = clampToPlayArea(area, startX, startZ);
  const goal = clampToPlayArea(area, goalX, goalZ);

  if (Math.hypot(goal.x - start.x, goal.z - start.z) < 0.12) {
    return [goal];
  }

  // Fast path: straight line is obstacle-free!
  if (hasClearFloorLine(area, start.x, start.z, goal.x, goal.z)) {
    return [goal];
  }

  const originX = area.centerX - area.halfWidth;
  const originZ = area.centerZ - area.halfDepth;
  const cols = Math.max(4, Math.min(48, Math.ceil((area.halfWidth * 2) / cellSize)));
  const rows = Math.max(4, Math.min(48, Math.ceil((area.halfDepth * 2) / cellSize)));
  const total = cols * rows;

  const toGrid = (wx: number, wz: number): [number, number] => [
    Math.max(0, Math.min(cols - 1, Math.floor((wx - originX) / cellSize))),
    Math.max(0, Math.min(rows - 1, Math.floor((wz - originZ) / cellSize))),
  ];
  const toWorld = (gx: number, gz: number): Vec2 => ({
    x: originX + (gx + 0.5) * cellSize,
    z: originZ + (gz + 0.5) * cellSize,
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
  walkable[goalIdx] = 1;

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
    [1, 1, 1.4142],
    [1, -1, 1.4142],
    [-1, 1, 1.4142],
    [-1, -1, 1.4142],
  ];

  let found = false;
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

      const tentative = gScore[curr] + cost;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = curr;
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + Math.hypot(gx - nx, gz - nz);
        if (!open.includes(nIdx)) open.push(nIdx);
      }
    }
  }

  if (!found) {
    return [goal];
  }

  const rawPoints: Vec2[] = [];
  let trace = goalIdx;
  while (trace !== -1 && trace !== startIdx) {
    const tx = trace % cols;
    const tz = Math.floor(trace / cols);
    rawPoints.push(toWorld(tx, tz));
    trace = cameFrom[trace];
  }
  rawPoints.reverse();
  if (rawPoints.length > 0) {
    rawPoints[rawPoints.length - 1] = goal;
  } else {
    rawPoints.push(goal);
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
