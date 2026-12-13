import { describe, expect, it } from 'vitest';
import { DepthObstacleMap, unprojectDepthSampleToWorld } from '../../../src/core/spatial/depthObstacles.ts';
import {
  buildBlockedGridFromPoints,
  createDefaultPlaypen,
  isPointInBlockedGrid,
  sampleFilledPolygonXZ,
} from '../../../src/core/navigation/roomGraph.ts';

describe('depthObstacles pure math & filtering', () => {
  it('unprojects normalized screen coordinates and depth into accurate 3D world space', () => {
    // 90-degree vertical/horizontal FOV perspective projection (P[0]=1, P[5]=1, P[8]=0, P[9]=0)
    const proj = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0];
    // Camera at world (1.0, 1.2, 2.0) looking straight along -Z (identity rotation)
    const viewWorld = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1.0, 1.2, 2.0, 1];

    // Center of screen at 2.0m depth -> (1.0, 1.2, 0.0)
    const center = unprojectDepthSampleToWorld(0.5, 0.5, 2.0, proj, viewWorld);
    expect(center).not.toBeNull();
    expect(center!.x).toBeCloseTo(1.0, 4);
    expect(center!.y).toBeCloseTo(1.2, 4);
    expect(center!.z).toBeCloseTo(0.0, 4);

    // Right edge (normX=1.0 -> ndcX=+1) at 1.5m depth -> x = 1.0 + 1.5 = 2.5
    const right = unprojectDepthSampleToWorld(1.0, 0.5, 1.5, proj, viewWorld);
    expect(right!.x).toBeCloseTo(2.5, 4);
    expect(right!.z).toBeCloseTo(0.5, 4);

    // Bottom edge (normY=1.0 -> ndcY=-1) at 1.0m depth -> y = 1.2 - 1.0 = 0.2
    const low = unprojectDepthSampleToWorld(0.5, 1.0, 1.0, proj, viewWorld);
    expect(low!.y).toBeCloseTo(0.2, 4);
  });

  it('requires multi-hit confirmation, ignores floor/ceiling/dino proximity, and expires stale cells', () => {
    const map = new DepthObstacleMap({ cellSize: 0.14, minHitsToConfirm: 2, ttlSec: 5.0 });

    // Floor ripple (y = 0.05) and high wall/ceiling (y = 0.95) are rejected
    expect(map.addSample(1.0, 0.05, -1.0, 0, 1.0)).toBe(false);
    expect(map.addSample(1.0, 0.95, -1.0, 0, 1.0)).toBe(false);

    // Sample too close to the dino itself (dino at 0,0) is rejected
    expect(map.addSample(0.1, 0.3, 0.1, 0, 1.0, 0, 0)).toBe(false);

    // Single hit on a chair leg is not yet confirmed
    map.addSample(1.2, 0.32, -0.8, 0, 1.0, 0, 0);
    expect(map.getConfirmedCount()).toBe(0);

    // Second hit confirms the obstacle cell!
    const confirmed = map.addSample(1.22, 0.28, -0.82, 0, 1.3, 0, 0);
    expect(confirmed).toBe(true);
    expect(map.getConfirmedCount()).toBe(1);

    const pts: number[] = [];
    map.appendConfirmedPoints(pts);
    expect(pts.length).toBe(2);

    // After TTL elapses (t = 7.0s), moving obstacle clears out cleanly
    const pruned = map.prune(7.0);
    expect(pruned).toBe(true);
    expect(map.getConfirmedCount()).toBe(0);
  });

  it('detects tall beds (0.65m) and clusters multi-ray hit points into a hoppable bed obstacle', () => {
    const map = new DepthObstacleMap({
      cellSize: 0.16,
      minHitsToConfirm: 1,
      ttlSec: 45.0,
      minBandHeight: 0.1,
      maxBandHeight: 0.92,
    });

    // Low 12cm step is detected in the obstacle band
    expect(map.addSample(-1.0, 0.12, -1.0, 0, 1.0, 0, 0, 0, 0)).toBe(true);

    // Scattered 7-ray hit-test samples on a 0.65m tall duvet bed (no ARCore flat plane required!)
    const bedPoints: Array<[number, number, number]> = [
      [1.0, 0.64, -1.2],
      [1.2, 0.66, -1.2],
      [1.4, 0.63, -1.2],
      [1.0, 0.68, -1.4],
      [1.25, 0.65, -1.55],
      [1.5, 0.67, -1.55],
    ];
    for (const [x, y, z] of bedPoints) {
      expect(map.addSample(x, y, z, 0, 1.0, 0, 0, 0, 0)).toBe(true);
    }

    const clusters = map.extractSurfaceClusters(4, 0.16, 0.16, 0.82);
    expect(clusters.length).toBe(1);
    expect(clusters[0].label).toBe('bed');
    expect(clusters[0].height).toBeGreaterThan(0.6);
    expect(clusters[0].maxX - clusters[0].minX).toBeGreaterThan(0.45);
    expect(clusters[0].maxZ - clusters[0].minZ).toBeGreaterThan(0.35);
  });

  it('pins guided-scan cells against TTL pruning, clears cells near placed nest, and rebaselines floor height', () => {
    const map = new DepthObstacleMap({
      cellSize: 0.16,
      minHitsToConfirm: 1,
      ttlSec: 10.0,
      minBandHeight: 0.1,
      maxBandHeight: 0.92,
    });

    // Guided scan captures a sofa cell at (1.5, 0.45, -1.2) and a low rug edge at (0.05, 0.14, 0.05)
    expect(map.addSample(1.5, 0.45, -1.2, 0, 1.0)).toBe(true);
    expect(map.addSample(0.05, 0.14, 0.05, 0, 1.0)).toBe(true);
    expect(map.pinConfirmedCells()).toBe(2);

    // Later unpinned obstacle added during normal play at (-1.5, 0.35, -1.0)
    expect(map.addSample(-1.5, 0.35, -1.0, 0, 2.0)).toBe(true);
    expect(map.getConfirmedCount()).toBe(3);

    // After 60 seconds, unpinned cell expires while pinned guided-scan cells persist!
    expect(map.prune(60.0)).toBe(true);
    expect(map.getConfirmedCount()).toBe(2);

    // Placing nest at (0, 0) clears the nearby low rug edge cell within 0.34m
    expect(map.removeNear(0, 0, 0.34)).toBe(true);
    expect(map.getConfirmedCount()).toBe(1);

    // Raising floorY by +0.40m drops the 0.45m sofa cell down to 0.05m (below minBandHeight=0.10)
    expect(map.rebaselineHeights(0.4)).toBe(true);
    expect(map.getConfirmedCount()).toBe(0);
  });

  it('captures tall walls/counters up to 1.7m, tracks walkable floor tiles, and fills solid furniture interiors in BlockedGrid', () => {
    const map = new DepthObstacleMap({ cellSize: 0.16, minHitsToConfirm: 1, maxBandHeight: 1.7 });

    // Chest-height counter / tall shelf (~1.15m) is captured and clusters into a High Roost (not a low hop couch!)
    const shelfPts: Array<[number, number, number]> = [
      [1.0, 1.14, -1.2],
      [1.18, 1.16, -1.2],
      [1.36, 1.15, -1.2],
      [1.18, 1.15, -1.36],
    ];
    for (const [x, y, z] of shelfPts) {
      expect(map.addSample(x, y, z, 0, 1.0)).toBe(true);
    }
    expect(map.extractSurfaceClusters(4, 0.16, 0.16, 0.82).length).toBe(0);
    const roosts = map.extractSurfaceClusters(3, 0.16, 0.75, 1.7);
    expect(roosts.length).toBe(1);
    expect(roosts[0].height).toBeGreaterThan(1.1);

    // Floor tile tracker deduplicates within 28cm tiles and clears cleanly
    expect(map.addFloorSample(0.1, 0.1)).toBe(true);
    expect(map.addFloorSample(0.12, 0.12)).toBe(false);
    expect(map.addFloorSample(0.6, 0.1)).toBe(true);
    expect(map.getFloorTileCount()).toBe(2);
    expect(map.exportFloorCells().length).toBe(2);
    map.clear();
    expect(map.getFloorTileCount()).toBe(0);

    // Solid polygon interior fill guarantees the exact center of a wide 2.0m x 1.6m bed is blocked!
    const bedCorners = [
      { x: -1.0, z: -2.0 },
      { x: 1.0, z: -2.0 },
      { x: 1.0, z: -0.4 },
      { x: -1.0, z: -0.4 },
    ];
    const ptsXZ: number[] = [];
    sampleFilledPolygonXZ(bedCorners, ptsXZ, 0.12);
    const area = createDefaultPlaypen(0, 0, 0, 3.0);
    const grid = buildBlockedGridFromPoints(area, ptsXZ, 0.12, 0.18);
    expect(grid).not.toBeNull();
    // Exact center (0, -1.2) must be solidly blocked (not a hollow hole!)
    expect(isPointInBlockedGrid(grid, 0.0, -1.2)).toBe(true);
    // Open floor outside the bed remains walkable
    expect(isPointInBlockedGrid(grid, 0.0, 1.2)).toBe(false);
  });
});
