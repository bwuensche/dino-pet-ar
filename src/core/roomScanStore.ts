/**
 * Pure TypeScript persistence & nest-local coordinate transforms for saved handheld AR room scans.
 * Zero Three.js or DOM imports so it stays portable and 100% unit-testable in Vitest.
 *
 * Because Chrome Android WebXR ARCore starts each `immersive-ar` session in a fresh world
 * coordinate frame, room geometry is stored relative to the placed nest `(nestX, floorY, nestZ)`
 * and camera horizontal facing `nestYaw`. On the next session, placing the nest in the same spot
 * facing the same direction restores all saved obstacles, hoppable furniture, high roosts,
 * wall clings, and hit-scanned cells automatically without rescanning.
 */

import type { StorageLike } from './saveStore.ts';

export const SAVED_ROOM_STORAGE_KEY = 'ar_dino_pet_saved_room_v1';
const MAX_SAVED_OBSTACLES = 48;
const MAX_SAVED_ROOSTS = 24;
const MAX_SAVED_WALL_CLINGS = 24;
const MAX_SAVED_DEPTH_CELLS = 450;

export type LocalCornersXZ = [number, number, number, number, number, number, number, number];

export interface SavedLocalObstacle {
  label: string;
  /** 4 footprint corners in nest-local XZ: [x0, z0, x1, z1, x2, z2, x3, z3] */
  cornersXZ: LocalCornersXZ;
  height: number;
}

export interface SavedLocalRoost {
  label: string;
  cornersXZ: LocalCornersXZ;
  height: number;
}

export interface SavedLocalWallCling {
  label: string;
  x: number;
  z: number;
  height: number;
  nx: number;
  nz: number;
}

export interface SavedRoomScan {
  schemaVersion: 1;
  savedAtIso: string;
  halfWidth: number;
  halfDepth: number;
  obstacles: SavedLocalObstacle[];
  highRoosts: SavedLocalRoost[];
  wallClings: SavedLocalWallCling[];
  /** Compact quantized hit-scanned obstacle cells in nest-local space: [localX, heightAboveFloor, localZ] */
  depthCells: Array<[number, number, number]>;
}

export interface SavedRoomSummary {
  obstacleCount: number;
  hopSurfaceCount: number;
  roostCount: number;
  depthCellCount: number;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Converts a world `(wx, wz)` point into nest-local XZ coordinates rotated by `-nestYaw`.
 * Exact orthogonal inverse of `nestLocalToWorldXZ`.
 */
export function worldToNestLocalXZ(
  wx: number,
  wz: number,
  nestX: number,
  nestZ: number,
  nestYaw: number,
): { x: number; z: number } {
  const dx = wx - nestX;
  const dz = wz - nestZ;
  const c = Math.cos(nestYaw);
  const s = Math.sin(nestYaw);
  return {
    x: round3(dx * c - dz * s),
    z: round3(dx * s + dz * c),
  };
}

/**
 * Converts a nest-local `(lx, lz)` point back into world XZ rotated by `+nestYaw` around `(nestX, nestZ)`.
 */
export function nestLocalToWorldXZ(
  lx: number,
  lz: number,
  nestX: number,
  nestZ: number,
  nestYaw: number,
): { x: number; z: number } {
  const c = Math.cos(nestYaw);
  const s = Math.sin(nestYaw);
  return {
    x: nestX + lx * c + lz * s,
    z: nestZ - lx * s + lz * c,
  };
}

/** Rotates a horizontal unit direction `(dx, dz)` from world to nest-local space. */
export function worldDirToNestLocalXZ(dx: number, dz: number, nestYaw: number): { x: number; z: number } {
  const c = Math.cos(nestYaw);
  const s = Math.sin(nestYaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const len = Math.hypot(lx, lz);
  if (len < 1e-4) return { x: 0, z: 1 };
  return { x: round3(lx / len), z: round3(lz / len) };
}

/** Rotates a horizontal unit direction `(lx, lz)` from nest-local back to world space. */
export function nestLocalDirToWorldXZ(lx: number, lz: number, nestYaw: number): { x: number; z: number } {
  const c = Math.cos(nestYaw);
  const s = Math.sin(nestYaw);
  const wx = lx * c + lz * s;
  const wz = -lx * s + lz * c;
  const len = Math.hypot(wx, wz);
  if (len < 1e-4) return { x: 0, z: 1 };
  return { x: wx / len, z: wz / len };
}

/** Converts a world-space axis-aligned rectangle into 4 nest-local XZ corners. */
export function worldRectToLocalCornersXZ(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  nestX: number,
  nestZ: number,
  nestYaw: number,
): LocalCornersXZ {
  const c0 = worldToNestLocalXZ(minX, minZ, nestX, nestZ, nestYaw);
  const c1 = worldToNestLocalXZ(maxX, minZ, nestX, nestZ, nestYaw);
  const c2 = worldToNestLocalXZ(maxX, maxZ, nestX, nestZ, nestYaw);
  const c3 = worldToNestLocalXZ(minX, maxZ, nestX, nestZ, nestYaw);
  return [c0.x, c0.z, c1.x, c1.z, c2.x, c2.z, c3.x, c3.z];
}

/** Transforms 4 nest-local XZ corners back into world space and returns both corners, AABB, and tight OBB. */
export function localCornersToWorldBoundsXZ(
  cornersXZ: LocalCornersXZ,
  nestX: number,
  nestZ: number,
  nestYaw: number,
): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  points: Array<{ x: number; z: number }>;
  obb: { cx: number; cz: number; hx: number; hz: number; yaw: number; area: number; fillRatio: number };
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const points: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < 8; i += 2) {
    const wp = nestLocalToWorldXZ(cornersXZ[i], cornersXZ[i + 1], nestX, nestZ, nestYaw);
    points.push(wp);
    if (wp.x < minX) minX = wp.x;
    if (wp.x > maxX) maxX = wp.x;
    if (wp.z < minZ) minZ = wp.z;
    if (wp.z > maxZ) maxZ = wp.z;
  }
  const ex = points[1].x - points[0].x;
  const ez = points[1].z - points[0].z;
  const wEdge = Math.hypot(ex, ez);
  const dx = points[3].x - points[0].x;
  const dz = points[3].z - points[0].z;
  const dEdge = Math.hypot(dx, dz);
  const cx = (points[0].x + points[1].x + points[2].x + points[3].x) * 0.25;
  const cz = (points[0].z + points[1].z + points[2].z + points[3].z) * 0.25;
  const yaw = wEdge > 1e-4 ? Math.atan2(ez, ex) : 0;
  const hx = Math.max(0.08, wEdge * 0.5);
  const hz = Math.max(0.08, dEdge * 0.5);
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    points,
    obb: { cx, cz, hx, hz, yaw, area: 4 * hx * hz, fillRatio: 1 },
  };
}

export function hasSavedRoomContent(scan: SavedRoomScan | null): boolean {
  if (!scan) return false;
  return scan.obstacles.length > 0 || scan.depthCells.length > 0 || scan.highRoosts.length > 0;
}

export function summarizeSavedRoom(scan: SavedRoomScan): SavedRoomSummary {
  const hopSurfaceCount = scan.obstacles.filter((o) => o.height >= 0.16 && o.height <= 0.82).length;
  return {
    obstacleCount: scan.obstacles.length + scan.depthCells.length,
    hopSurfaceCount,
    roostCount: scan.highRoosts.length,
    depthCellCount: scan.depthCells.length,
  };
}

function sanitizeCorners(raw: unknown): LocalCornersXZ | null {
  if (!Array.isArray(raw) || raw.length !== 8) return null;
  const out: number[] = [];
  for (let i = 0; i < 8; i++) {
    const n = raw[i];
    if (!isFiniteNum(n) || Math.abs(n) > 15) return null;
    out.push(round3(n));
  }
  return out as LocalCornersXZ;
}

export function sanitizeSavedRoomScan(raw: unknown): SavedRoomScan | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) return null;

  const halfWidth = isFiniteNum(obj.halfWidth) ? Math.max(1.2, Math.min(12, obj.halfWidth)) : 2.4;
  const halfDepth = isFiniteNum(obj.halfDepth) ? Math.max(1.2, Math.min(12, obj.halfDepth)) : 2.4;
  const savedAtIso =
    typeof obj.savedAtIso === 'string' && obj.savedAtIso ? obj.savedAtIso : new Date().toISOString();

  const obstacles: SavedLocalObstacle[] = [];
  if (Array.isArray(obj.obstacles)) {
    for (const item of obj.obstacles) {
      if (obstacles.length >= MAX_SAVED_OBSTACLES) break;
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const cornersXZ = sanitizeCorners(o.cornersXZ);
      if (!cornersXZ || !isFiniteNum(o.height) || o.height < 0.08 || o.height > 2.2) continue;
      obstacles.push({
        label: typeof o.label === 'string' && o.label.trim() ? o.label.trim().slice(0, 24) : 'couch',
        cornersXZ,
        height: round3(o.height),
      });
    }
  }

  const highRoosts: SavedLocalRoost[] = [];
  if (Array.isArray(obj.highRoosts)) {
    for (const item of obj.highRoosts) {
      if (highRoosts.length >= MAX_SAVED_ROOSTS) break;
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const cornersXZ = sanitizeCorners(r.cornersXZ);
      if (!cornersXZ || !isFiniteNum(r.height) || r.height < 0.65 || r.height > 2.6) continue;
      highRoosts.push({
        label: typeof r.label === 'string' && r.label.trim() ? r.label.trim().slice(0, 24) : 'shelf',
        cornersXZ,
        height: round3(r.height),
      });
    }
  }

  const wallClings: SavedLocalWallCling[] = [];
  if (Array.isArray(obj.wallClings)) {
    for (const item of obj.wallClings) {
      if (wallClings.length >= MAX_SAVED_WALL_CLINGS) break;
      if (!item || typeof item !== 'object') continue;
      const w = item as Record<string, unknown>;
      if (
        !isFiniteNum(w.x) ||
        !isFiniteNum(w.z) ||
        !isFiniteNum(w.height) ||
        !isFiniteNum(w.nx) ||
        !isFiniteNum(w.nz) ||
        Math.abs(w.x) > 15 ||
        Math.abs(w.z) > 15 ||
        w.height < 0.6 ||
        w.height > 2.8
      ) {
        continue;
      }
      const nLen = Math.hypot(w.nx, w.nz);
      if (nLen < 1e-3) continue;
      wallClings.push({
        label: typeof w.label === 'string' && w.label.trim() ? w.label.trim().slice(0, 24) : 'wall',
        x: round3(w.x),
        z: round3(w.z),
        height: round3(w.height),
        nx: round3(w.nx / nLen),
        nz: round3(w.nz / nLen),
      });
    }
  }

  const depthCells: Array<[number, number, number]> = [];
  if (Array.isArray(obj.depthCells)) {
    for (const cell of obj.depthCells) {
      if (depthCells.length >= MAX_SAVED_DEPTH_CELLS) break;
      if (!Array.isArray(cell) || cell.length !== 3) continue;
      const [lx, h, lz] = cell;
      if (
        !isFiniteNum(lx) ||
        !isFiniteNum(h) ||
        !isFiniteNum(lz) ||
        Math.abs(lx) > 15 ||
        Math.abs(lz) > 15 ||
        h < 0.08 ||
        h > 1.75
      ) {
        continue;
      }
      depthCells.push([round3(lx), round3(h), round3(lz)]);
    }
  }

  const sanitized: SavedRoomScan = {
    schemaVersion: 1,
    savedAtIso,
    halfWidth: round3(halfWidth),
    halfDepth: round3(halfDepth),
    obstacles,
    highRoosts,
    wallClings,
    depthCells,
  };
  return hasSavedRoomContent(sanitized) ? sanitized : null;
}

export function loadSavedRoomScan(storage: StorageLike | null): SavedRoomScan | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAVED_ROOM_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeSavedRoomScan(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveSavedRoomScan(storage: StorageLike | null, scan: SavedRoomScan): boolean {
  if (!storage) return false;
  const clean = sanitizeSavedRoomScan(scan);
  if (!clean) return false;
  try {
    storage.setItem(SAVED_ROOM_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function clearSavedRoomScan(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(SAVED_ROOM_STORAGE_KEY);
  } catch {
    // Ignore restricted storage errors
  }
}
