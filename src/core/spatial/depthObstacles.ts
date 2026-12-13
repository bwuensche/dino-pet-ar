/**
 * Pure TypeScript ARCore height-difference obstacle filter, unprojection math,
 * and elevated-surface cluster extractor (beds, sofas, tables, steps).
 * Zero Three.js or DOM imports so it stays portable and 100% unit-testable in Vitest.
 */

import type { RectObstacle } from '../navigation/roomGraph.ts';

export interface WorldPoint3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Unprojects a normalized viewport coordinate `(normX, normY)` (origin top-left, `[0..1]`)
 * with positive linear `depthMeters` using column-major WebXR `projectionMatrix` and
 * `viewTransformMatrix` (`view.transform.matrix`) into world space.
 */
export function unprojectDepthSampleToWorld(
  normX: number,
  normY: number,
  depthMeters: number,
  projMatrix: ArrayLike<number>,
  viewWorldMatrix: ArrayLike<number>,
  out: WorldPoint3 = { x: 0, y: 0, z: 0 },
): WorldPoint3 | null {
  if (!Number.isFinite(depthMeters) || depthMeters <= 0.05) return null;
  const p0 = projMatrix[0];
  const p5 = projMatrix[5];
  if (!Number.isFinite(p0) || !Number.isFinite(p5) || Math.abs(p0) < 1e-4 || Math.abs(p5) < 1e-4) {
    return null;
  }

  const ndcX = normX * 2 - 1;
  const ndcY = 1 - normY * 2;
  const vx = ((ndcX + projMatrix[8]) / p0) * depthMeters;
  const vy = ((ndcY + projMatrix[9]) / p5) * depthMeters;
  const vz = -depthMeters;

  const m = viewWorldMatrix;
  const wx = m[0] * vx + m[4] * vy + m[8] * vz + m[12];
  const wy = m[1] * vx + m[5] * vy + m[9] * vz + m[13];
  const wz = m[2] * vx + m[6] * vy + m[10] * vz + m[14];

  if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) return null;
  out.x = wx;
  out.y = wy;
  out.z = wz;
  return out;
}

interface DepthCellEntry {
  gx: number;
  gz: number;
  x: number;
  z: number;
  heightSum: number;
  heightCount: number;
  hits: number;
  lastSeenSec: number;
  pinned: boolean;
}

export interface DepthObstacleOptions {
  cellSize?: number;
  minHitsToConfirm?: number;
  ttlSec?: number;
  minBandHeight?: number;
  maxBandHeight?: number;
  maxCells?: number;
}

/**
 * Temporal 2D height-field occupancy map for handheld spatial hit-test & depth points.
 * Tracks per-cell height above floor so beds, sofas, ottomans, and steps become BOTH
 * solid BlockedGrid obstacles AND clustered hoppable RectObstacles even when ARCore
 * doesn't lock a flat plane on soft fabrics/duvets!
 */
export class DepthObstacleMap {
  private readonly cellSize: number;
  private readonly minHitsToConfirm: number;
  private readonly ttlSec: number;
  private readonly minBandHeight: number;
  private readonly maxBandHeight: number;
  private readonly maxCells: number;
  private readonly cells = new Map<string, DepthCellEntry>();
  private readonly floorCells = new Map<string, { x: number; z: number }>();

  constructor(options: DepthObstacleOptions = {}) {
    this.cellSize = options.cellSize ?? 0.16;
    this.minHitsToConfirm = options.minHitsToConfirm ?? 1;
    this.ttlSec = options.ttlSec ?? 45.0;
    this.minBandHeight = options.minBandHeight ?? 0.1;
    this.maxBandHeight = options.maxBandHeight ?? 1.7;
    this.maxCells = options.maxCells ?? 640;
  }

  public clear(): void {
    this.cells.clear();
    this.floorCells.clear();
  }

  /**
   * Records a walkable floor hit cell for live emerald floor-grid painting during Guided Room Scan.
   * Returns true when a brand-new floor tile is added.
   */
  public addFloorSample(wx: number, wz: number, maxFloorCells = 280): boolean {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
    const tileStep = 0.28;
    const gx = Math.floor(wx / tileStep);
    const gz = Math.floor(wz / tileStep);
    const key = `${gx},${gz}`;
    if (this.floorCells.has(key)) return false;
    if (this.floorCells.size >= maxFloorCells) return false;
    this.floorCells.set(key, {
      x: (gx + 0.5) * tileStep,
      z: (gz + 0.5) * tileStep,
    });
    return true;
  }

  public getFloorTileCount(): number {
    return this.floorCells.size;
  }

  public exportFloorCells(): Array<{ x: number; z: number }> {
    return Array.from(this.floorCells.values());
  }

  /**
   * Records a 3D spatial sample if it lies inside the elevated height-difference band
   * `[minBandHeight, maxBandHeight]` above `floorY` and outside dino/nest exclusion radii.
   */
  public addSample(
    wx: number,
    wy: number,
    wz: number,
    floorY: number,
    nowSec: number,
    dinoX?: number,
    dinoZ?: number,
    nestX?: number,
    nestZ?: number,
  ): boolean {
    const heightAboveFloor = wy - floorY;
    if (heightAboveFloor < this.minBandHeight || heightAboveFloor > this.maxBandHeight) {
      return false;
    }

    // Never trap the dino on its own position or nest
    if (dinoX !== undefined && dinoZ !== undefined && Math.hypot(wx - dinoX, wz - dinoZ) < 0.34) {
      return false;
    }
    if (nestX !== undefined && nestZ !== undefined && Math.hypot(wx - nestX, wz - nestZ) < 0.28) {
      return false;
    }

    const gx = Math.floor(wx / this.cellSize);
    const gz = Math.floor(wz / this.cellSize);
    const key = `${gx},${gz}`;
    const existing = this.cells.get(key);
    if (existing) {
      existing.hits = Math.min(12, existing.hits + 1);
      existing.heightSum += heightAboveFloor;
      existing.heightCount += 1;
      existing.lastSeenSec = nowSec;
      return existing.hits === this.minHitsToConfirm;
    }

    if (this.cells.size >= this.maxCells) {
      this.prune(nowSec);
      if (this.cells.size >= this.maxCells) return false;
    }

    this.cells.set(key, {
      gx,
      gz,
      x: (gx + 0.5) * this.cellSize,
      z: (gz + 0.5) * this.cellSize,
      heightSum: heightAboveFloor,
      heightCount: 1,
      hits: 1,
      lastSeenSec: nowSec,
      pinned: false,
    });
    return this.minHitsToConfirm <= 1;
  }

  /**
   * Pins all currently confirmed obstacle cells so they stay remembered for the entire
   * AR session instead of expiring after `ttlSec` (used after Guided Room Scan).
   */
  public pinConfirmedCells(): number {
    let pinnedCount = 0;
    for (const entry of this.cells.values()) {
      if (entry.hits >= this.minHitsToConfirm) {
        entry.pinned = true;
        pinnedCount++;
      }
    }
    return pinnedCount;
  }

  /**
   * Removes any obstacle cells within `radius` meters of `(cx, cz)` (e.g., when placing the nest
   * after an upfront room scan so the dino and nest always have clear floor space).
   */
  public removeNear(cx: number, cz: number, radius: number): boolean {
    let removed = false;
    for (const [key, entry] of this.cells.entries()) {
      if (Math.hypot(entry.x - cx, entry.z - cz) < radius) {
        this.cells.delete(key);
        removed = true;
      }
    }
    return removed;
  }

  /**
   * Re-baselines stored cell heights if `floorY` shifts slightly when the user confirms
   * nest placement (`deltaFloorY = newFloorY - oldFloorY`), dropping cells that now fall
   * outside the obstacle height band.
   */
  public rebaselineHeights(deltaFloorY: number): boolean {
    if (!Number.isFinite(deltaFloorY) || Math.abs(deltaFloorY) < 1e-4) return false;
    let changed = false;
    for (const [key, entry] of this.cells.entries()) {
      entry.heightSum -= deltaFloorY * entry.heightCount;
      const avgH = entry.heightSum / entry.heightCount;
      if (avgH < this.minBandHeight || avgH > this.maxBandHeight) {
        this.cells.delete(key);
        changed = true;
      }
    }
    return changed;
  }

  /** Removes expired unpinned obstacle cells. Returns true if any confirmed cell was removed. */
  public prune(nowSec: number): boolean {
    let removedConfirmed = false;
    for (const [key, entry] of this.cells.entries()) {
      if (entry.pinned) continue;
      if (nowSec - entry.lastSeenSec > this.ttlSec) {
        if (entry.hits >= this.minHitsToConfirm) removedConfirmed = true;
        this.cells.delete(key);
      }
    }
    return removedConfirmed;
  }

  /** Appends all confirmed obstacle cell centers `[x0, z0, ...]` into `outPointsXZ`. */
  public appendConfirmedPoints(outPointsXZ: number[]): number {
    let count = 0;
    for (const entry of this.cells.values()) {
      if (entry.hits >= this.minHitsToConfirm) {
        outPointsXZ.push(entry.x, entry.z);
        count++;
      }
    }
    return count;
  }

  /**
   * Clusters adjacent confirmed height-field cells at similar elevations into solid `RectObstacle`
   * platforms (e.g., a soft duvet bed or sofa that didn't emit a flat ARCore plane) so the dino
   * both avoids them AND can hop up onto them!
   */
  public extractSurfaceClusters(
    minClusterCells = 4,
    heightTolerance = 0.16,
    minSurfaceHeight = 0.16,
    maxSurfaceHeight = 0.82,
  ): RectObstacle[] {
    const visited = new Set<string>();
    const results: RectObstacle[] = [];
    const halfCell = this.cellSize * 0.5;
    let clusterIdx = 0;

    for (const [startKey, startCell] of this.cells.entries()) {
      if (visited.has(startKey) || startCell.hits < this.minHitsToConfirm) continue;
      const startH = startCell.heightSum / startCell.heightCount;
      if (startH < minSurfaceHeight || startH > maxSurfaceHeight) continue;

      const queue: DepthCellEntry[] = [startCell];
      visited.add(startKey);
      let count = 0;
      let sumH = 0;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const curH = cur.heightSum / cur.heightCount;
        count++;
        sumH += curH;
        minX = Math.min(minX, cur.x - halfCell);
        maxX = Math.max(maxX, cur.x + halfCell);
        minZ = Math.min(minZ, cur.z - halfCell);
        maxZ = Math.max(maxZ, cur.z + halfCell);

        // 8-connected neighbor flood fill within similar elevation band (bridges 1-cell scan gaps up to 2 cells!)
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nk = `${cur.gx + dx},${cur.gz + dz}`;
            if (visited.has(nk)) continue;
            const neighbor = this.cells.get(nk);
            if (!neighbor || neighbor.hits < this.minHitsToConfirm) continue;
            const nH = neighbor.heightSum / neighbor.heightCount;
            if (nH < minSurfaceHeight || nH > maxSurfaceHeight) continue;
            if (Math.abs(nH - curH) <= heightTolerance) {
              visited.add(nk);
              queue.push(neighbor);
            }
          }
        }
      }

      if (count >= minClusterCells) {
        const avgH = sumH / count;
        const w = maxX - minX;
        const d = maxZ - minZ;
        if (w >= 0.3 && d >= 0.3 && w <= 3.8 && d <= 3.8) {
          results.push({
            id: `scan_surface_${clusterIdx++}`,
            label: avgH >= 0.5 ? 'bed' : 'couch',
            minX,
            maxX,
            minZ,
            maxZ,
            height: avgH,
          });
        }
      }
    }

    return results;
  }

  public getConfirmedCount(): number {
    let count = 0;
    for (const entry of this.cells.values()) {
      if (entry.hits >= this.minHitsToConfirm) count++;
    }
    return count;
  }

  /** Exports all confirmed obstacle cells as `{ x, height, z }` for browser room-scan persistence. */
  public exportConfirmedCells(): Array<{ x: number; height: number; z: number }> {
    const out: Array<{ x: number; height: number; z: number }> = [];
    for (const entry of this.cells.values()) {
      if (entry.hits >= this.minHitsToConfirm) {
        out.push({
          x: entry.x,
          height: entry.heightSum / entry.heightCount,
          z: entry.z,
        });
      }
    }
    return out;
  }

  /** Hydrates a saved obstacle cell directly as confirmed & pinned for the current AR session. */
  public importPinnedCell(wx: number, heightAboveFloor: number, wz: number, nowSec: number): boolean {
    if (heightAboveFloor < this.minBandHeight || heightAboveFloor > this.maxBandHeight) {
      return false;
    }
    if (this.cells.size >= this.maxCells) return false;
    const gx = Math.floor(wx / this.cellSize);
    const gz = Math.floor(wz / this.cellSize);
    const key = `${gx},${gz}`;
    this.cells.set(key, {
      gx,
      gz,
      x: (gx + 0.5) * this.cellSize,
      z: (gz + 0.5) * this.cellSize,
      heightSum: heightAboveFloor,
      heightCount: 1,
      hits: Math.max(2, this.minHitsToConfirm),
      lastSeenSec: nowSec,
      pinned: true,
    });
    return true;
  }
}
