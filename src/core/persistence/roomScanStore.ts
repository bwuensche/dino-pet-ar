/**
 * Pure TypeScript persistence store, nest-local XZ coordinate transforms, validation clamps,
 * and live-room merge logic for saved handheld/fallback AR room scans.
 * Zero Three.js or DOM imports so it stays portable and 100% unit-testable in Vitest.
 *
 * Because Chrome Android WebXR ARCore starts each `immersive-ar` session in a fresh world
 * coordinate frame, room geometry is stored relative to the placed nest `(nestX, floorY, nestZ)`
 * and camera horizontal facing `nestYaw`. On the next session, placing the nest in the same spot
 * facing the same direction restores all saved obstacles, hoppable furniture, high roosts,
 * wall clings, and hit-scanned cells automatically without rescanning.
 */

import {
  expandPlayAreaToInclude,
  rebuildHopSurfaces,
  type RectObstacle,
  type RoomPlayArea,
} from '../navigation/roomGraph.ts';
import { getOBBCornersXZ, isPointInOBB } from '../spatial/obb.ts';
import type { StorageLike } from './saveStore.ts';

export const SAVED_ROOM_STORAGE_KEY = 'ar_dino_pet_saved_room_v1';
const MAX_SAVED_OBSTACLES = 48;
const MAX_SAVED_ROOSTS = 24;
const MAX_SAVED_WALL_CLINGS = 24;
const MAX_SAVED_DEPTH_CELLS = 450;

const SAVED_OBSTACLE_MIN_H = 0.08;
const SAVED_OBSTACLE_MAX_H = 2.2;
const SAVED_ROOST_MIN_H = 0.65;
const SAVED_ROOST_MAX_H = 2.6;
const SAVED_WALL_CLING_MIN_H = 0.6;
const SAVED_WALL_CLING_MAX_H = 2.8;
const SAVED_DEPTH_CELL_MIN_H = 0.08;
const SAVED_DEPTH_CELL_MAX_H = 1.75;

export const SAVED_SOLID_FURNITURE_LABELS: ReadonlySet<string> = new Set([
  'couch',
  'sofa',
  'ottoman',
  'bench',
  'storage',
  'cabinet',
  'box',
  'bed',
]);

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

/** Compact quantized hit-scanned obstacle cell in nest-local space: `[localX, heightAboveFloor, localZ]`. */
export type SavedDepthCell = [number, number, number];

export interface SavedRoomScan {
  schemaVersion: 1;
  savedAtIso: string;
  halfWidth: number;
  halfDepth: number;
  obstacles: SavedLocalObstacle[];
  highRoosts: SavedLocalRoost[];
  wallClings: SavedLocalWallCling[];
  /** Compact quantized hit-scanned obstacle cells in nest-local space: [localX, heightAboveFloor, localZ] */
  depthCells: SavedDepthCell[];
}

export interface SavedRoomSummary {
  obstacleCount: number;
  hopSurfaceCount: number;
  roostCount: number;
  depthCellCount: number;
}

export interface ConfirmedDepthCellSample {
  x: number;
  height: number;
  z: number;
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

/**
 * Pure-TS serializer from live `RoomPlayArea` + confirmed height columns into nest-local `SavedRoomScan`.
 */
export function buildSavedRoomScan(
  playArea: RoomPlayArea,
  confirmedDepthCells: ReadonlyArray<ConfirmedDepthCellSample>,
  nestX: number,
  floorY: number,
  nestZ: number,
  nestYaw: number,
  savedAtIso: string,
): SavedRoomScan {
  const safeNestX = Number.isFinite(nestX) ? nestX : 0;
  const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
  const safeNestZ = Number.isFinite(nestZ) ? nestZ : 0;
  const safeNestYaw = Number.isFinite(nestYaw) ? nestYaw : 0;

  const obstacles: SavedLocalObstacle[] = [];
  for (const obs of playArea.obstacles) {
    const h = obs.height ?? 0.5;
    if (!Number.isFinite(h) || h < SAVED_OBSTACLE_MIN_H || h > SAVED_OBSTACLE_MAX_H) continue;
    let cornersXZ: LocalCornersXZ;
    if (obs.obb) {
      const wc = getOBBCornersXZ(obs.obb);
      const l0 = worldToNestLocalXZ(wc[0].x, wc[0].z, safeNestX, safeNestZ, safeNestYaw);
      const l1 = worldToNestLocalXZ(wc[1].x, wc[1].z, safeNestX, safeNestZ, safeNestYaw);
      const l2 = worldToNestLocalXZ(wc[2].x, wc[2].z, safeNestX, safeNestZ, safeNestYaw);
      const l3 = worldToNestLocalXZ(wc[3].x, wc[3].z, safeNestX, safeNestZ, safeNestYaw);
      cornersXZ = [l0.x, l0.z, l1.x, l1.z, l2.x, l2.z, l3.x, l3.z];
    } else {
      cornersXZ = worldRectToLocalCornersXZ(
        obs.minX,
        obs.maxX,
        obs.minZ,
        obs.maxZ,
        safeNestX,
        safeNestZ,
        safeNestYaw,
      );
    }
    obstacles.push({
      label: obs.label || 'couch',
      cornersXZ,
      height: round3(h),
    });
  }

  const highRoosts: SavedLocalRoost[] = [];
  for (const roost of playArea.highRoosts) {
    const h = roost.y - safeFloorY;
    if (!Number.isFinite(h) || h < SAVED_ROOST_MIN_H || h > SAVED_ROOST_MAX_H) continue;
    highRoosts.push({
      label: roost.label || 'shelf',
      cornersXZ: worldRectToLocalCornersXZ(
        roost.minX,
        roost.maxX,
        roost.minZ,
        roost.maxZ,
        safeNestX,
        safeNestZ,
        safeNestYaw,
      ),
      height: round3(h),
    });
  }

  const wallClings: SavedLocalWallCling[] = [];
  for (const wc of playArea.wallClings) {
    if (wc.id.startsWith('playpen_wall_')) continue;
    const h = wc.y - safeFloorY;
    if (!Number.isFinite(h) || h < SAVED_WALL_CLING_MIN_H || h > SAVED_WALL_CLING_MAX_H) continue;
    const lp = worldToNestLocalXZ(wc.x, wc.z, safeNestX, safeNestZ, safeNestYaw);
    const ln = worldDirToNestLocalXZ(wc.nx, wc.nz, safeNestYaw);
    wallClings.push({
      label: wc.label || 'wall',
      x: lp.x,
      z: lp.z,
      height: round3(h),
      nx: ln.x,
      nz: ln.z,
    });
  }

  const depthCells: SavedDepthCell[] = [];
  for (const cell of confirmedDepthCells) {
    if (
      !Number.isFinite(cell.x) ||
      !Number.isFinite(cell.height) ||
      !Number.isFinite(cell.z) ||
      cell.height < SAVED_DEPTH_CELL_MIN_H ||
      cell.height > SAVED_DEPTH_CELL_MAX_H
    ) {
      continue;
    }
    const lp = worldToNestLocalXZ(cell.x, cell.z, safeNestX, safeNestZ, safeNestYaw);
    depthCells.push([lp.x, round3(cell.height), lp.z]);
  }

  return {
    schemaVersion: 1,
    savedAtIso,
    halfWidth: round3(Number.isFinite(playArea.halfWidth) ? playArea.halfWidth : 2.2),
    halfDepth: round3(Number.isFinite(playArea.halfDepth) ? playArea.halfDepth : 2.2),
    obstacles,
    highRoosts,
    wallClings,
    depthCells,
  };
}

/**
 * Transforms nest-local saved obstacles into world-space `RectObstacle`s while filtering out
 * degenerate footprints, obstacles overlapping the active nest, and duplicates already mapped live.
 */
export function transformSavedScanObstacles(
  savedObstacles: ReadonlyArray<SavedLocalObstacle>,
  baseNestX: number,
  baseNestZ: number,
  baseNestYaw: number,
  liveObstacles: ReadonlyArray<RectObstacle>,
  liveNestX?: number,
  liveNestZ?: number,
  startIdIndex = 1,
): RectObstacle[] {
  if (!Number.isFinite(baseNestX) || !Number.isFinite(baseNestZ) || !Number.isFinite(baseNestYaw)) {
    return [];
  }
  const hasLiveNest =
    liveNestX !== undefined &&
    liveNestZ !== undefined &&
    Number.isFinite(liveNestX) &&
    Number.isFinite(liveNestZ);

  const out: RectObstacle[] = [];
  let idx = startIdIndex;
  for (const savedObs of savedObstacles) {
    if (!Number.isFinite(savedObs.height)) continue;
    const b = localCornersToWorldBoundsXZ(savedObs.cornersXZ, baseNestX, baseNestZ, baseNestYaw);
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue;

    if (
      hasLiveNest &&
      liveNestX !== undefined &&
      liveNestZ !== undefined &&
      (Math.hypot(cx - liveNestX, cz - liveNestZ) < 0.24 || isPointInOBB(b.obb, liveNestX, liveNestZ, 0.32))
    ) {
      continue;
    }

    const overlapsLive = liveObstacles.some(
      (o) => cx >= o.minX - 0.18 && cx <= o.maxX + 0.18 && cz >= o.minZ - 0.18 && cz <= o.maxZ + 0.18,
    );
    if (overlapsLive) continue;

    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    if (w < 0.16 || d < 0.16) continue;

    const savedLbl = (savedObs.label ?? '').toLowerCase().trim();
    const isSavedSolid = SAVED_SOLID_FURNITURE_LABELS.has(savedLbl);
    out.push({
      id: `saved_furn_${idx++}`,
      label: savedObs.label,
      minX: b.minX,
      maxX: b.maxX,
      minZ: b.minZ,
      maxZ: b.maxZ,
      height: savedObs.height,
      obb: b.obb,
      openUnderneath: isSavedSolid ? false : undefined,
    });
  }
  return out;
}

/**
 * Merges a browser-saved `SavedRoomScan` baseline into a live `RoomPlayArea` (deduplicating
 * obstacles, high roosts, and verified live 2.5D hideouts while rebuilding hop surfaces).
 */
export function mergeSavedScanWithLive(
  playArea: RoomPlayArea,
  scan: SavedRoomScan,
  baseNestX: number,
  baseNestZ: number,
  baseNestYaw: number,
  floorY: number,
  liveNestX?: number,
  liveNestZ?: number,
): void {
  if (
    !Number.isFinite(baseNestX) ||
    !Number.isFinite(baseNestZ) ||
    !Number.isFinite(baseNestYaw) ||
    !Number.isFinite(floorY)
  ) {
    return;
  }

  let idx = playArea.obstacles.length + 1;
  const transformedObs = transformSavedScanObstacles(
    scan.obstacles,
    baseNestX,
    baseNestZ,
    baseNestYaw,
    playArea.obstacles,
    liveNestX,
    liveNestZ,
    idx,
  );
  for (const obs of transformedObs) {
    const cx = (obs.minX + obs.maxX) * 0.5;
    const cz = (obs.minZ + obs.maxZ) * 0.5;
    const w = obs.maxX - obs.minX;
    const d = obs.maxZ - obs.minZ;
    expandPlayAreaToInclude(playArea, cx, cz, Math.max(1.2, Math.max(w, d) * 0.5 + 0.65), 12);
    playArea.obstacles.push(obs);
    idx++;
  }

  for (const savedRoost of scan.highRoosts) {
    if (!Number.isFinite(savedRoost.height)) continue;
    const b = localCornersToWorldBoundsXZ(savedRoost.cornersXZ, baseNestX, baseNestZ, baseNestYaw);
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue;
    const overlapsLive = playArea.highRoosts.some(
      (r) => cx >= r.minX - 0.18 && cx <= r.maxX + 0.18 && cz >= r.minZ - 0.18 && cz <= r.maxZ + 0.18,
    );
    if (overlapsLive) continue;
    playArea.highRoosts.push({
      id: `saved_roost_${idx++}`,
      label: savedRoost.label,
      x: cx,
      y: floorY + savedRoost.height,
      z: cz,
      minX: b.minX,
      maxX: b.maxX,
      minZ: b.minZ,
      maxZ: b.maxZ,
      obb: b.obb,
    });
  }

  for (const savedWc of scan.wallClings) {
    if (
      !Number.isFinite(savedWc.x) ||
      !Number.isFinite(savedWc.z) ||
      !Number.isFinite(savedWc.height) ||
      !Number.isFinite(savedWc.nx) ||
      !Number.isFinite(savedWc.nz)
    ) {
      continue;
    }
    const wp = nestLocalToWorldXZ(savedWc.x, savedWc.z, baseNestX, baseNestZ, baseNestYaw);
    const wn = nestLocalDirToWorldXZ(savedWc.nx, savedWc.nz, baseNestYaw);
    playArea.wallClings.push({
      id: `saved_wall_${idx++}`,
      label: savedWc.label,
      x: wp.x,
      y: floorY + savedWc.height,
      z: wp.z,
      nx: wn.x,
      nz: wn.z,
    });
  }

  // Preserve live verified 2.5D hideouts AND merge in saved-room table hideouts (never solid couches/cabinets!)
  const liveHideouts = playArea.hideouts ?? [];
  rebuildHopSurfaces(playArea);
  const savedHideouts = (playArea.hideouts ?? []).filter(
    (sh) => !liveHideouts.some((lh) => Math.hypot(lh.hideX - sh.hideX, lh.hideZ - sh.hideZ) < 0.35),
  );
  playArea.hideouts = [...liveHideouts, ...savedHideouts];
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
      if (
        !cornersXZ ||
        !isFiniteNum(o.height) ||
        o.height < SAVED_OBSTACLE_MIN_H ||
        o.height > SAVED_OBSTACLE_MAX_H
      ) {
        continue;
      }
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
      if (
        !cornersXZ ||
        !isFiniteNum(r.height) ||
        r.height < SAVED_ROOST_MIN_H ||
        r.height > SAVED_ROOST_MAX_H
      ) {
        continue;
      }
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
        w.height < SAVED_WALL_CLING_MIN_H ||
        w.height > SAVED_WALL_CLING_MAX_H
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

  const depthCells: SavedDepthCell[] = [];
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
        h < SAVED_DEPTH_CELL_MIN_H ||
        h > SAVED_DEPTH_CELL_MAX_H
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
