import { isPointInOBB } from '../spatial/obb.ts';
import type { RoomPlayArea, Vec2 } from './types.ts';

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
