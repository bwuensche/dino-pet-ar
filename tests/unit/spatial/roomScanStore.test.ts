import { describe, expect, it, vi } from 'vitest';
import {
  clearSavedRoomScan,
  hasSavedRoomContent,
  loadSavedRoomScan,
  localCornersToWorldBoundsXZ,
  nestLocalDirToWorldXZ,
  nestLocalToWorldXZ,
  SAVED_ROOM_STORAGE_KEY,
  saveSavedRoomScan,
  summarizeSavedRoom,
  worldDirToNestLocalXZ,
  worldRectToLocalCornersXZ,
  worldToNestLocalXZ,
  type SavedRoomScan,
} from '../../../src/core/persistence/roomScanStore.ts';
import { StrataOccupancyGrid } from '../../../src/core/spatial/strataGrid.ts';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('roomScanStore pure coordinate transforms & persistence', () => {
  it('round-trips world <-> nest-local positions, directions, and furniture boxes across arbitrary yaw rotations', () => {
    const nestX = 0.85;
    const nestZ = -1.2;
    const yawA = 0.72; // ~41 degrees

    // World point & direction -> nest-local -> back to world
    const localPt = worldToNestLocalXZ(2.15, -2.4, nestX, nestZ, yawA);
    const restoredPt = nestLocalToWorldXZ(localPt.x, localPt.z, nestX, nestZ, yawA);
    expect(restoredPt.x).toBeCloseTo(2.15, 2);
    expect(restoredPt.z).toBeCloseTo(-2.4, 2);

    const localDir = worldDirToNestLocalXZ(0, 1, yawA);
    const restoredDir = nestLocalDirToWorldXZ(localDir.x, localDir.z, yawA);
    expect(restoredDir.x).toBeCloseTo(0, 2);
    expect(restoredDir.z).toBeCloseTo(1, 2);

    // Save a couch rectangle 1.5m directly in front of the nest (facing -Z, yaw = 0)
    const corners = worldRectToLocalCornersXZ(-0.9, 0.9, -2.0, -1.0, 0, 0, 0);

    // Next session starts rotated 90° (yaw = +PI/2) with nest at (3.0, 1.0)
    const bounds = localCornersToWorldBoundsXZ(corners, 3.0, 1.0, Math.PI / 2);
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cz = (bounds.minZ + bounds.maxZ) * 0.5;
    // Local (0, -1.5) rotated by +PI/2 -> (-1.5, 0) + (3.0, 1.0) = (1.5, 1.0)
    expect(cx).toBeCloseTo(1.5, 2);
    expect(cz).toBeCloseTo(1.0, 2);
    expect(bounds.maxX - bounds.minX).toBeCloseTo(1.0, 2);
    expect(bounds.maxZ - bounds.minZ).toBeCloseTo(1.8, 2);
  });

  it('persists, reloads, summarizes, sanitizes, and clears saved room scans cleanly', () => {
    const storage = createMemoryStorage();
    expect(loadSavedRoomScan(storage)).toBeNull();

    const scan: SavedRoomScan = {
      schemaVersion: 1,
      savedAtIso: '2026-12-03T19:00:00.000Z',
      halfWidth: 2.6,
      halfDepth: 2.8,
      obstacles: [
        {
          label: 'couch',
          cornersXZ: worldRectToLocalCornersXZ(-0.9, 0.9, -2.2, -1.3, 0, 0, 0),
          height: 0.48,
        },
      ],
      highRoosts: [
        {
          label: 'shelf',
          cornersXZ: worldRectToLocalCornersXZ(-0.6, 0.6, -2.1, -1.9, 0, 0, 0),
          height: 1.45,
        },
      ],
      wallClings: [
        {
          label: 'wall',
          x: 0,
          z: -2.2,
          height: 1.5,
          nx: 0,
          nz: 1,
        },
      ],
      depthCells: [
        [1.1, 0.42, -0.8],
        [1.26, 0.44, -0.8],
      ],
    };

    expect(saveSavedRoomScan(storage, scan)).toBe(true);
    const loaded = loadSavedRoomScan(storage);
    expect(loaded).not.toBeNull();
    expect(hasSavedRoomContent(loaded)).toBe(true);
    expect(loaded!.obstacles.length).toBe(1);
    expect(loaded!.highRoosts.length).toBe(1);
    expect(loaded!.wallClings.length).toBe(1);
    expect(loaded!.depthCells.length).toBe(2);

    const summary = summarizeSavedRoom(loaded!);
    expect(summary.obstacleCount).toBe(3); // 1 plane obstacle + 2 depth cells
    expect(summary.hopSurfaceCount).toBe(1);
    expect(summary.roostCount).toBe(1);

    // Corrupted JSON never throws
    storage.setItem(SAVED_ROOM_STORAGE_KEY, '{bad json');
    expect(loadSavedRoomScan(storage)).toBeNull();

    // Empty scan is rejected cleanly
    expect(
      saveSavedRoomScan(storage, {
        ...scan,
        obstacles: [],
        highRoosts: [],
        depthCells: [],
      }),
    ).toBe(false);

    // Clear removes stored entry
    saveSavedRoomScan(storage, scan);
    clearSavedRoomScan(storage);
    expect(loadSavedRoomScan(storage)).toBeNull();
  });

  it('exports floor tiles & occupied height columns from StrataOccupancyGrid and re-imports saved columns cleanly', () => {
    const gridA = new StrataOccupancyGrid(10.0, 0.06);
    gridA.floorAnchorY = 0;
    gridA.floorAnchorLocked = true;

    // Direct floor ray sets FLAG_FLOOR_SEEN -> visible in emerald floor-tile export & count
    const floorDist = Math.hypot(0.6, -1.2, -1.0);
    gridA.integrateRay(0, 1.2, 0, 0.6 / floorDist, -1.2 / floorDist, -1.0 / floorDist, floorDist);
    expect(gridA.getFloorTileCount()).toBeGreaterThanOrEqual(1);
    expect(gridA.exportFloorTiles().length).toBe(gridA.getFloorTileCount());

    // Stamp two furniture height columns at distinct spots (sofa 0.48m, counter 1.15m)
    expect(gridA.stampSavedHeightColumn(1.12, 0.48, -0.88)).toBe(true);
    expect(gridA.stampSavedHeightColumn(-0.92, 1.15, -1.24)).toBe(true);
    expect(gridA.stampSavedHeightColumn(0.5, 0.04, -0.5)).toBe(false); // below min band

    const exported = gridA.exportOccupiedHeightColumns();
    expect(exported.length).toBeGreaterThanOrEqual(2);
    expect(gridA.getOccupiedColumnCount()).toBe(exported.length);

    // Re-import exported columns into a fresh session grid and verify persistence across bake()
    const gridB = new StrataOccupancyGrid(10.0, 0.06);
    for (const c of exported) {
      expect(gridB.stampSavedHeightColumn(c.x, c.height, c.z)).toBe(true);
    }
    const bake = gridB.bake();
    expect(bake.blockedCount).toBeGreaterThan(0);
    expect(gridB.getOccupiedColumnCount()).toBeGreaterThanOrEqual(2);
    // Clearing near the nest removes only nearby columns
    gridB.clearNear(1.12, -0.88, 0.36);
    expect(gridB.getOccupiedColumnCount()).toBeLessThan(exported.length);
  });

  it('caches macro-block counts across steady frames, invalidates on mutation/bake, skips unobserved cells, and early-breaks per block', () => {
    const grid = new StrataOccupancyGrid(10.0, 0.05);
    const scanSpy = vi.spyOn(
      grid as unknown as { scanMacroBlocks: (...args: unknown[]) => number },
      'scanMacroBlocks',
    );
    const sampleSpy = vi.spyOn(
      grid as unknown as { sampleCellOccupiedHeightM: (cIdx: number) => number },
      'sampleCellOccupiedHeightM',
    );

    // Empty grid fast path: O(1) without scanning any cells
    expect(grid.getFloorTileCount()).toBe(0);
    expect(grid.getOccupiedColumnCount()).toBe(0);
    expect(scanSpy).toHaveBeenCalledTimes(0);

    // Stamp a single 4x4 occupied patch (fits inside 1-4 macro-blocks) + 1 floor ray
    expect(grid.stampSavedHeightColumn(0.0, 0.55, 0.0)).toBe(true);
    const floorDist = Math.hypot(0.6, -1.2, -1.0);
    grid.integrateRay(0, 1.2, 0, 0.6 / floorDist, -1.2 / floorDist, -1.0 / floorDist, floorDist);

    const colCount = grid.getOccupiedColumnCount();
    const floorCount = grid.getFloorTileCount();
    expect(colCount).toBeGreaterThanOrEqual(1);
    expect(floorCount).toBeGreaterThanOrEqual(1);
    expect(scanSpy).toHaveBeenCalledTimes(2);

    // Unobserved skip + early-break: sampleCellOccupiedHeightM should only touch observed cells
    // and far fewer than the 40,000 total grid cells!
    const countSampleCalls = sampleSpy.mock.calls.length;
    expect(countSampleCalls).toBeGreaterThan(0);
    expect(countSampleCalls).toBeLessThan(200);

    // Steady-state repeated queries (60-90 Hz hot loop) hit the O(1) cache with zero scans
    for (let i = 0; i < 10; i++) {
      expect(grid.getOccupiedColumnCount()).toBe(colCount);
      expect(grid.getFloorTileCount()).toBe(floorCount);
    }
    expect(scanSpy).toHaveBeenCalledTimes(2);

    // Count matches full export length exactly
    const exportedCols = grid.exportOccupiedHeightColumns();
    expect(colCount).toBe(exportedCols.length);
    // Export inspects every cell in occupied blocks to find max height, whereas counting early-breaks
    expect(sampleSpy.mock.calls.length - countSampleCalls).toBeGreaterThan(countSampleCalls);

    // Parameter change recomputes cleanly instead of returning stale count for different blockSizeM
    const coarseCount = grid.getOccupiedColumnCount(0.4, 640);
    expect(coarseCount).toBe(grid.exportOccupiedHeightColumns(0.4, 640).length);

    // Mutations (bake, clearNear, clear) invalidate the occupied-column cache cleanly
    grid.getOccupiedColumnCount(); // prime default cache
    const scansBeforeBake = scanSpy.mock.calls.length;
    grid.bake();
    expect(grid.getOccupiedColumnCount()).toBe(grid.exportOccupiedHeightColumns().length);
    expect(scanSpy.mock.calls.length).toBeGreaterThan(scansBeforeBake);

    const scansBeforeClearNear = scanSpy.mock.calls.length;
    grid.clearNear(0.0, 0.0, 0.4);
    expect(grid.getOccupiedColumnCount()).toBe(0);
    expect(scanSpy.mock.calls.length).toBeGreaterThan(scansBeforeClearNear);

    grid.clear();
    const scansAfterClear = scanSpy.mock.calls.length;
    expect(grid.getFloorTileCount()).toBe(0);
    expect(grid.getOccupiedColumnCount()).toBe(0);
    expect(scanSpy.mock.calls.length).toBe(scansAfterClear);
  });
});
