/**
 * Pure TypeScript spatial policy, filtering, scoring, occlusion exclusion, and saved-scan
 * transform/merge rules extracted from `RoomWorld`.
 *
 * Zero Three.js, DOM, or WebXR dependencies (100% Godot 4 OpenXR portable & Vitest-testable).
 */

import {
  expandPlayAreaToInclude,
  rebuildHopSurfaces,
  type HideoutSpot,
  type RectObstacle,
  type RoomPlayArea,
  type WallClingSpot,
} from '../navigation/roomGraph.ts';
import { getOBBCornersXZ, isPointInOBB } from './obb.ts';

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

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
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

export type RoomTier = 'ar_room_scan' | 'ar_playpen' | 'photo_playroom' | 'desktop_mock_room';

/**
 * Strict allowlist for Quest 3 depth-mask occlusion: ONLY confirmed solid furniture writes depth.
 * Excludes `'global mesh'`, `'other'`, `'floor'`, `'wall'`, `'ceiling'`, and open-underneath
 * tables/desks (tables use inset tabletop-only slabs) so stray/floor scan triangles can NEVER
 * slice a dino in half on the floor.
 */
export const SOLID_OCCLUSION_LABELS: ReadonlySet<string> = new Set([
  'couch',
  'sofa',
  'bed',
  'storage',
  'cabinet',
  'ottoman',
  'bench',
]);

export const HOPPABLE_LABELS: ReadonlySet<string> = new Set([
  'couch',
  'sofa',
  'table',
  'bed',
  'desk',
  'chair',
  'ottoman',
  'bench',
]);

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

// --- Quest 3 & Handheld Floor-Plane Scoring Constants ---
export const QUEST_FLOOR_NEST_CONTAINMENT_BONUS = 1000;
export const QUEST_FLOOR_NEST_PAD_M = 0.15;
export const QUEST_FLOOR_MIN_Y = -2.5;
export const QUEST_FLOOR_MAX_Y = 1.2;
export const QUEST_FLOOR_MAX_THICKNESS_M = 0.35;

// --- Reticle Hit-Test Stability & Normal Filter Constants ---
export const RETICLE_FLICKER_GRACE_MS = 900;
export const RETICLE_MIN_DIST_M = 0.22;
export const RETICLE_MAX_DIST_M = 5.5;
export const RETICLE_BELOW_EYE_MARGIN_M = 0.12;
export const RETICLE_PRIMARY_MIN_NORMAL_Y = 0.72;
export const RETICLE_FALLBACK_MIN_NORMAL_Y = 0.35;

// --- Occlusion Slab Exclusion Constants ---
export const OCCLUSION_HIDEOUT_MIN_CEILING_OFFSET_M = 0.27;
export const OCCLUSION_HIDEOUT_NEST_PAD_M = 0.28;
export const OCCLUSION_OPEN_TABLE_MIN_HEIGHT_M = 0.34;
export const OCCLUSION_SOLID_MIN_HEIGHT_M = 0.34;
export const OCCLUSION_SOLID_MIN_AREA_M2 = 0.36;
export const OCCLUSION_SOLID_NEST_PAD_M = 0.4;
export const OCCLUSION_SOLID_DINO_PAD_M = 0.42;
export const OCCLUSION_DEDUP_RADIUS_M = 0.25;

export interface QuestFloorPlaneCandidate {
  orientation: 'horizontal' | 'vertical';
  label: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function isFiniteBounds(c: QuestFloorPlaneCandidate): boolean {
  return (
    Number.isFinite(c.minX) &&
    Number.isFinite(c.maxX) &&
    Number.isFinite(c.minY) &&
    Number.isFinite(c.maxY) &&
    Number.isFinite(c.minZ) &&
    Number.isFinite(c.maxZ) &&
    c.maxX >= c.minX &&
    c.maxY >= c.minY &&
    c.maxZ >= c.minZ
  );
}

/**
 * Scores a Quest 3 detected plane as a candidate physical floor plane:
 * `area + (containsNest ? 1000 : 0)`, rejecting vertical, non-`'floor'`, non-finite,
 * excessively thick, or out-of-band ceiling/basement planes with `-Infinity`.
 */
export function scoreQuestFloorPlane(
  candidate: QuestFloorPlaneCandidate,
  nestX: number,
  nestZ: number,
): number {
  if (candidate.orientation !== 'horizontal' || candidate.label !== 'floor') {
    return -Infinity;
  }
  if (!isFiniteBounds(candidate)) {
    return -Infinity;
  }
  const thickness = candidate.maxY - candidate.minY;
  const midY = (candidate.minY + candidate.maxY) * 0.5;
  if (thickness > QUEST_FLOOR_MAX_THICKNESS_M || midY < QUEST_FLOOR_MIN_Y || midY > QUEST_FLOOR_MAX_Y) {
    return -Infinity;
  }

  const w = Math.max(0, candidate.maxX - candidate.minX);
  const d = Math.max(0, candidate.maxZ - candidate.minZ);
  const area = w * d;
  const hasFiniteNest = Number.isFinite(nestX) && Number.isFinite(nestZ);
  const containsNest =
    hasFiniteNest &&
    nestX >= candidate.minX - QUEST_FLOOR_NEST_PAD_M &&
    nestX <= candidate.maxX + QUEST_FLOOR_NEST_PAD_M &&
    nestZ >= candidate.minZ - QUEST_FLOOR_NEST_PAD_M &&
    nestZ <= candidate.maxZ + QUEST_FLOOR_NEST_PAD_M;

  return area + (containsNest ? QUEST_FLOOR_NEST_CONTAINMENT_BONUS : 0);
}

/**
 * Deterministically picks the best Quest 3 floor plane so multi-room / rug floor planes
 * never flip `playArea.floorY` by Map iteration order.
 */
export function pickBestQuestFloorPlane<T extends QuestFloorPlaneCandidate>(
  candidates: Iterable<T>,
  nestX: number,
  nestZ: number,
): T | null {
  let best: T | null = null;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const score = scoreQuestFloorPlane(candidate, nestX, nestZ);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/**
 * Finds the lowest horizontal floor-band plane Y for upfront handheld ARCore floor calibration
 * before the user locks the floor height.
 */
export function findLowestHandheldFloorY(candidates: Iterable<QuestFloorPlaneCandidate>): number | null {
  let lowestFloorY = Infinity;
  for (const c of candidates) {
    if (c.orientation !== 'horizontal' || !isFiniteBounds(c)) continue;
    const w = c.maxX - c.minX;
    const d = c.maxZ - c.minZ;
    const py = (c.minY + c.maxY) * 0.5;
    if (w * d >= 0.25 && py >= -1.6 && py <= 0.6 && py < lowestFloorY) {
      lowestFloorY = py;
    }
  }
  return Number.isFinite(lowestFloorY) ? lowestFloorY : null;
}

// ============================================================================
// Reticle Horizontal-Normal Filter & 900 ms Flicker Grace State Machine
// ============================================================================

export interface ReticleHitCandidate {
  x: number;
  y: number;
  z: number;
  normalY: number;
}

export interface ReticleVec3 {
  x: number;
  y: number;
  z: number;
}

export type ReticleHitGrade = 'primary' | 'fallback' | 'reject';

/**
 * Evaluates a single WebXR floor-placement hit-test sample:
 * - Rejects non-finite coordinates.
 * - When `camPos` is finite, rejects hits outside `[0.22 m, 5.5 m]` or above eye height (`camPos.y - 0.12`).
 * - Prefers flat upward-facing horizontal hits (`normalY >= 0.72`), accepts gentle tilt (`>= 0.35`)
 *   or missing normal as `'fallback'`, and rejects vertical walls / ceilings (`normalY < 0.35`).
 */
export function evaluateReticleHit(hit: ReticleHitCandidate, camPos: ReticleVec3 | null): ReticleHitGrade {
  if (!Number.isFinite(hit.x) || !Number.isFinite(hit.y) || !Number.isFinite(hit.z)) {
    return 'reject';
  }
  if (camPos && Number.isFinite(camPos.x) && Number.isFinite(camPos.y) && Number.isFinite(camPos.z)) {
    const dist = Math.hypot(hit.x - camPos.x, hit.y - camPos.y, hit.z - camPos.z);
    if (!Number.isFinite(dist) || dist < RETICLE_MIN_DIST_M || dist > RETICLE_MAX_DIST_M) {
      return 'reject';
    }
    if (hit.y > camPos.y - RETICLE_BELOW_EYE_MARGIN_M) {
      return 'reject';
    }
  }
  if (Number.isFinite(hit.normalY)) {
    if (hit.normalY >= RETICLE_PRIMARY_MIN_NORMAL_Y) return 'primary';
    if (hit.normalY >= RETICLE_FALLBACK_MIN_NORMAL_Y) return 'fallback';
    return 'reject';
  }
  return 'fallback';
}

/**
 * Zero-GC floor-placement reticle state machine with a 900 ms flicker-grace cache so a
 * single-frame handheld jolt when tapping "Place Nest" never drops the locked floor height.
 */
export class ReticleStabilityFilter {
  private liveValid = false;
  private lastGoodX = 0;
  private lastGoodY = 0;
  private lastGoodZ = 0;
  private lastGoodMs = -Infinity;
  public readonly graceMs: number;

  constructor(graceMs = RETICLE_FLICKER_GRACE_MS) {
    this.graceMs = Number.isFinite(graceMs) && graceMs >= 0 ? graceMs : RETICLE_FLICKER_GRACE_MS;
  }

  public reset(): void {
    this.liveValid = false;
    this.lastGoodMs = -Infinity;
  }

  public isLiveValid(): boolean {
    return this.liveValid;
  }

  public recordValidHit(x: number, y: number, z: number, nowMs: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(nowMs)) {
      this.liveValid = false;
      return false;
    }
    this.liveValid = true;
    this.lastGoodX = x;
    this.lastGoodY = y;
    this.lastGoodZ = z;
    this.lastGoodMs = nowMs;
    return true;
  }

  public markMissed(): void {
    this.liveValid = false;
  }

  public resolvePosition(nowMs: number, out: ReticleVec3): boolean {
    if (this.liveValid) {
      out.x = this.lastGoodX;
      out.y = this.lastGoodY;
      out.z = this.lastGoodZ;
      return true;
    }
    if (!Number.isFinite(nowMs) || !Number.isFinite(this.lastGoodMs)) {
      return false;
    }
    const elapsed = nowMs - this.lastGoodMs;
    if (elapsed >= 0 && elapsed <= this.graceMs) {
      out.x = this.lastGoodX;
      out.y = this.lastGoodY;
      out.z = this.lastGoodZ;
      return true;
    }
    return false;
  }
}

// ============================================================================
// Tabletop-Only & Solid Furniture Occlusion Slab Exclusion Rules
// ============================================================================

export interface OcclusionSlabSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  yaw: number;
}

export interface CoveredCenterXZ {
  x: number;
  z: number;
}

export type OcclusionSlabCheckInput =
  | {
      kind: 'hideout';
      hideout: HideoutSpot;
      floorY: number;
      nestX: number;
      nestZ: number;
    }
  | {
      kind: 'open_table';
      obstacle: RectObstacle;
      nestX: number;
      nestZ: number;
      coveredCenters: ReadonlyArray<CoveredCenterXZ>;
    }
  | {
      kind: 'solid_furniture';
      obstacle: RectObstacle;
      nestX: number;
      nestZ: number;
      dinoX?: number;
      dinoZ?: number;
      coveredCenters: ReadonlyArray<CoveredCenterXZ>;
    };

function hasNearbyCenter(
  centers: ReadonlyArray<CoveredCenterXZ>,
  cx: number,
  cz: number,
  radius: number,
): boolean {
  for (let i = 0; i < centers.length; i++) {
    if (Math.hypot(centers[i].x - cx, centers[i].z - cz) < radius) {
      return true;
    }
  }
  return false;
}

function shouldIncludeHideoutSlab(
  hideout: HideoutSpot,
  floorY: number,
  nestX: number,
  nestZ: number,
): boolean {
  if (
    !Number.isFinite(hideout.ceilingY) ||
    !Number.isFinite(floorY) ||
    !Number.isFinite(hideout.hideX) ||
    !Number.isFinite(hideout.hideZ)
  ) {
    return false;
  }
  if (hideout.ceilingY < floorY + OCCLUSION_HIDEOUT_MIN_CEILING_OFFSET_M) return false;
  if (
    hideout.obb &&
    Number.isFinite(nestX) &&
    Number.isFinite(nestZ) &&
    isPointInOBB(hideout.obb, nestX, nestZ, OCCLUSION_HIDEOUT_NEST_PAD_M)
  ) {
    return false;
  }
  return true;
}

function shouldIncludeOpenTableSlab(
  obstacle: RectObstacle,
  nestX: number,
  nestZ: number,
  coveredCenters: ReadonlyArray<CoveredCenterXZ>,
): boolean {
  if (!obstacle.openUnderneath) return false;
  const rawH = obstacle.height ?? 0;
  if (!Number.isFinite(rawH) || rawH < OCCLUSION_OPEN_TABLE_MIN_HEIGHT_M) return false;
  const cx = obstacle.obb ? obstacle.obb.cx : (obstacle.minX + obstacle.maxX) * 0.5;
  const cz = obstacle.obb ? obstacle.obb.cz : (obstacle.minZ + obstacle.maxZ) * 0.5;
  if (!Number.isFinite(cx) || !Number.isFinite(cz)) return false;
  if (hasNearbyCenter(coveredCenters, cx, cz, OCCLUSION_DEDUP_RADIUS_M)) return false;
  if (
    obstacle.obb &&
    Number.isFinite(nestX) &&
    Number.isFinite(nestZ) &&
    isPointInOBB(obstacle.obb, nestX, nestZ, OCCLUSION_HIDEOUT_NEST_PAD_M)
  ) {
    return false;
  }
  return true;
}

function shouldIncludeSolidFurnitureSlab(
  obstacle: RectObstacle,
  nestX: number,
  nestZ: number,
  dinoX: number | undefined,
  dinoZ: number | undefined,
  coveredCenters: ReadonlyArray<CoveredCenterXZ>,
): boolean {
  if (obstacle.openUnderneath || !obstacle.obb) return false;
  const obb = obstacle.obb;
  if (
    !Number.isFinite(obb.cx) ||
    !Number.isFinite(obb.cz) ||
    !Number.isFinite(obb.hx) ||
    !Number.isFinite(obb.hz)
  ) {
    return false;
  }
  if (hasNearbyCenter(coveredCenters, obb.cx, obb.cz, OCCLUSION_DEDUP_RADIUS_M)) return false;
  const rawH = obstacle.height ?? 0;
  const areaM2 = obb.hx * 2 * (obb.hz * 2);
  if (!Number.isFinite(rawH) || rawH < OCCLUSION_SOLID_MIN_HEIGHT_M || areaM2 < OCCLUSION_SOLID_MIN_AREA_M2) {
    return false;
  }
  if (
    Number.isFinite(nestX) &&
    Number.isFinite(nestZ) &&
    isPointInOBB(obb, nestX, nestZ, OCCLUSION_SOLID_NEST_PAD_M)
  ) {
    return false;
  }
  if (
    dinoX !== undefined &&
    dinoZ !== undefined &&
    Number.isFinite(dinoX) &&
    Number.isFinite(dinoZ) &&
    isPointInOBB(obb, dinoX, dinoZ, OCCLUSION_SOLID_DINO_PAD_M)
  ) {
    return false;
  }
  return true;
}

/**
 * Pure exclusion predicate for invisible depth-mask occlusion slabs (`renderOrder = -1`):
 * guarantees tiny floor clutter, low ripples, and prisms overlapping the nest or active dino
 * NEVER erase the egg or dinosaur.
 */
export function shouldIncludeOcclusionSlab(input: OcclusionSlabCheckInput): boolean {
  switch (input.kind) {
    case 'hideout':
      return shouldIncludeHideoutSlab(input.hideout, input.floorY, input.nestX, input.nestZ);
    case 'open_table':
      return shouldIncludeOpenTableSlab(input.obstacle, input.nestX, input.nestZ, input.coveredCenters);
    case 'solid_furniture':
      return shouldIncludeSolidFurnitureSlab(
        input.obstacle,
        input.nestX,
        input.nestZ,
        input.dinoX,
        input.dinoZ,
        input.coveredCenters,
      );
  }
}

function writeSlab(
  outSlabs: OcclusionSlabSpec[],
  index: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  yaw: number,
): void {
  let slot = outSlabs[index];
  if (!slot) {
    slot = { x, y, z, w, h, d, yaw };
    outSlabs[index] = slot;
  } else {
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.w = w;
    slot.h = h;
    slot.d = d;
    slot.yaw = yaw;
  }
}

/**
 * Computes all depth-mask occlusion slab transforms for the active `RoomTier` and `RoomPlayArea`
 * directly into caller-owned scratch arrays (zero steady-state GC allocations).
 * Returns the exact number of valid slabs written into `outSlabs[0..count-1]`.
 */
export function collectOcclusionSlabs(
  tier: RoomTier,
  playArea: RoomPlayArea,
  nestX: number,
  nestZ: number,
  dinoX: number | undefined,
  dinoZ: number | undefined,
  outSlabs: OcclusionSlabSpec[],
  coveredCentersScratch: CoveredCenterXZ[],
  maxSlabs: number,
): number {
  let includeSolidPrisms: boolean;
  switch (tier) {
    case 'desktop_mock_room':
      return 0;
    case 'ar_room_scan':
      includeSolidPrisms = false;
      break;
    case 'ar_playpen':
    case 'photo_playroom':
      includeSolidPrisms = true;
      break;
  }

  let slabCount = 0;
  let coveredCount = 0;
  const floorY = Number.isFinite(playArea.floorY) ? playArea.floorY : 0;

  // 1. Tightly-fitted oriented tabletop slabs for verified HideoutSpots
  if (playArea.hideouts) {
    for (let i = 0; i < playArea.hideouts.length; i++) {
      if (slabCount >= maxSlabs) break;
      const h = playArea.hideouts[i];
      if (!shouldIncludeHideoutSlab(h, floorY, nestX, nestZ)) {
        continue;
      }
      const rawW = h.obb ? h.obb.hx * 2 : h.maxX - h.minX;
      const rawD = h.obb ? h.obb.hz * 2 : h.maxZ - h.minZ;
      const w = Math.max(0.2, rawW - 0.02);
      const d = Math.max(0.2, rawD - 0.02);
      const slabThickness = 0.05;
      writeSlab(
        outSlabs,
        slabCount++,
        h.hideX,
        h.ceilingY - 0.012 + slabThickness * 0.5,
        h.hideZ,
        w,
        slabThickness,
        d,
        h.obb ? -h.obb.yaw : 0,
      );
      if (coveredCentersScratch[coveredCount]) {
        coveredCentersScratch[coveredCount].x = h.hideX;
        coveredCentersScratch[coveredCount].z = h.hideZ;
      } else {
        coveredCentersScratch[coveredCount] = { x: h.hideX, z: h.hideZ };
      }
      coveredCount++;
    }
  }
  coveredCentersScratch.length = coveredCount;

  // 1b. Cover any openUnderneath table obstacle not already matched by a HideoutSpot
  for (let i = 0; i < playArea.obstacles.length; i++) {
    if (slabCount >= maxSlabs) break;
    const obs = playArea.obstacles[i];
    if (!shouldIncludeOpenTableSlab(obs, nestX, nestZ, coveredCentersScratch)) {
      continue;
    }
    const rawH = obs.height ?? 0;
    const cx = obs.obb ? obs.obb.cx : (obs.minX + obs.maxX) * 0.5;
    const cz = obs.obb ? obs.obb.cz : (obs.minZ + obs.maxZ) * 0.5;
    const rawW = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
    const rawD = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
    const w = Math.max(0.2, rawW - 0.02);
    const d = Math.max(0.2, rawD - 0.02);
    const ceilY = floorY + Math.max(0.28, rawH - 0.045);
    const slabThickness = 0.05;
    writeSlab(
      outSlabs,
      slabCount++,
      cx,
      ceilY - 0.012 + slabThickness * 0.5,
      cz,
      w,
      slabThickness,
      d,
      obs.obb ? -obs.obb.yaw : 0,
    );
  }

  // 2. Inset clean geometric OBB occluders ONLY for substantial solid furniture in handheld/photo AR
  if (includeSolidPrisms) {
    for (let i = 0; i < playArea.obstacles.length; i++) {
      if (slabCount >= maxSlabs) break;
      const obs = playArea.obstacles[i];
      if (!shouldIncludeSolidFurnitureSlab(obs, nestX, nestZ, dinoX, dinoZ, coveredCentersScratch)) {
        continue;
      }
      const obb = obs.obb!;
      const rawH = obs.height ?? 0;
      const h = Math.max(0.24, rawH - 0.04);
      const w = Math.max(0.16, obb.hx * 2 - 0.08);
      const d = Math.max(0.16, obb.hz * 2 - 0.08);
      writeSlab(outSlabs, slabCount++, obb.cx, floorY + h * 0.5, obb.cz, w, h, d, -obb.yaw);
    }
  }

  return slabCount;
}

// ============================================================================
// Saved-Scan Export, Transform, Dedup & Fallback Wall Clings
// ============================================================================

export interface ConfirmedDepthCellSample {
  x: number;
  height: number;
  z: number;
}

/**
 * Pure-TS serializer from live `RoomPlayArea` + confirmed depth cells into nest-local `SavedRoomScan`.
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
    if (!Number.isFinite(h) || h < 0.08 || h > 2.2) continue;
    let cornersXZ: [number, number, number, number, number, number, number, number];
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
      height: Math.round(h * 1000) / 1000,
    });
  }

  const highRoosts: SavedLocalRoost[] = [];
  for (const roost of playArea.highRoosts) {
    const h = roost.y - safeFloorY;
    if (!Number.isFinite(h) || h < 0.65 || h > 2.6) continue;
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
      height: Math.round(h * 1000) / 1000,
    });
  }

  const wallClings: SavedLocalWallCling[] = [];
  for (const wc of playArea.wallClings) {
    if (wc.id.startsWith('playpen_wall_')) continue;
    const h = wc.y - safeFloorY;
    if (!Number.isFinite(h) || h < 0.6 || h > 2.8) continue;
    const lp = worldToNestLocalXZ(wc.x, wc.z, safeNestX, safeNestZ, safeNestYaw);
    const ln = worldDirToNestLocalXZ(wc.nx, wc.nz, safeNestYaw);
    wallClings.push({
      label: wc.label || 'wall',
      x: lp.x,
      z: lp.z,
      height: Math.round(h * 1000) / 1000,
      nx: ln.x,
      nz: ln.z,
    });
  }

  const depthCells: Array<[number, number, number]> = [];
  for (const cell of confirmedDepthCells) {
    if (!Number.isFinite(cell.x) || !Number.isFinite(cell.height) || !Number.isFinite(cell.z)) continue;
    const lp = worldToNestLocalXZ(cell.x, cell.z, safeNestX, safeNestZ, safeNestYaw);
    depthCells.push([lp.x, Math.round(cell.height * 1000) / 1000, lp.z]);
  }

  return {
    schemaVersion: 1,
    savedAtIso,
    halfWidth: Math.round((Number.isFinite(playArea.halfWidth) ? playArea.halfWidth : 2.2) * 1000) / 1000,
    halfDepth: Math.round((Number.isFinite(playArea.halfDepth) ? playArea.halfDepth : 2.2) * 1000) / 1000,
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

/**
 * Generates Tier 2 fallback perimeter wall-cling spots when no physical walls have been scanned yet.
 */
export function buildPlaypenFallbackWallClings(playArea: RoomPlayArea): WallClingSpot[] {
  const insetX = Math.max(0.4, playArea.halfWidth - 0.12);
  const insetZ = Math.max(0.4, playArea.halfDepth - 0.12);
  return [
    {
      id: 'playpen_wall_back',
      label: 'wall',
      x: playArea.centerX,
      y: playArea.floorY + 1.45,
      z: playArea.centerZ - insetZ,
      nx: 0,
      nz: 1,
    },
    {
      id: 'playpen_wall_left',
      label: 'wall',
      x: playArea.centerX - insetX,
      y: playArea.floorY + 1.45,
      z: playArea.centerZ,
      nx: 1,
      nz: 0,
    },
    {
      id: 'playpen_wall_right',
      label: 'wall',
      x: playArea.centerX + insetX,
      y: playArea.floorY + 1.45,
      z: playArea.centerZ,
      nx: -1,
      nz: 0,
    },
  ];
}
