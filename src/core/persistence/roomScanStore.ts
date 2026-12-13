/**
 * Pure TypeScript persistence store for saved handheld AR room scans
 * (delegating pure nest-local XZ coordinate transforms and schema types to `../spatial/spatialPolicy.ts`).
 * Zero Three.js or DOM imports so it stays portable and 100% unit-testable in Vitest.
 *
 * Because Chrome Android WebXR ARCore starts each `immersive-ar` session in a fresh world
 * coordinate frame, room geometry is stored relative to the placed nest `(nestX, floorY, nestZ)`
 * and camera horizontal facing `nestYaw`. On the next session, placing the nest in the same spot
 * facing the same direction restores all saved obstacles, hoppable furniture, high roosts,
 * wall clings, and hit-scanned cells automatically without rescanning.
 */

import type { StorageLike } from './saveStore.ts';
import {
  localCornersToWorldBoundsXZ,
  nestLocalDirToWorldXZ,
  nestLocalToWorldXZ,
  worldDirToNestLocalXZ,
  worldRectToLocalCornersXZ,
  worldToNestLocalXZ,
  type LocalCornersXZ,
  type SavedDepthCell,
  type SavedLocalObstacle,
  type SavedLocalRoost,
  type SavedLocalWallCling,
  type SavedRoomScan,
} from '../spatial/spatialPolicy.ts';

export {
  localCornersToWorldBoundsXZ,
  nestLocalDirToWorldXZ,
  nestLocalToWorldXZ,
  worldDirToNestLocalXZ,
  worldRectToLocalCornersXZ,
  worldToNestLocalXZ,
  type LocalCornersXZ,
  type SavedDepthCell,
  type SavedLocalObstacle,
  type SavedLocalRoost,
  type SavedLocalWallCling,
  type SavedRoomScan,
};

export const SAVED_ROOM_STORAGE_KEY = 'ar_dino_pet_saved_room_v1';
const MAX_SAVED_OBSTACLES = 48;
const MAX_SAVED_ROOSTS = 24;
const MAX_SAVED_WALL_CLINGS = 24;
const MAX_SAVED_DEPTH_CELLS = 450;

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
