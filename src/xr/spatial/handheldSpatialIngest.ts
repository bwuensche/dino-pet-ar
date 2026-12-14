import {
  buildSavedRoomScan,
  mergeSavedScanWithLive,
  nestLocalToWorldXZ,
  type SavedRoomScan,
} from '../../core/persistence/roomScanStore.ts';
import type { ExclusionCircleXZ } from '../../core/spatial/strataGrid.ts';
import { findLowestHandheldFloorY } from '../../core/spatial/spatialPolicy.ts';
import { AndroidCpuDepthSampler } from './androidDepthSampler.ts';
import type { SpatialRoomHost } from './questSpatialIngest.ts';
import type { XRFrameWithSpatial, XrSpatialFrameCollector } from './xrSpatialFrameCollector.ts';

export interface SavedRoomBaseline {
  scan: SavedRoomScan;
  nestX: number;
  floorY: number;
  nestZ: number;
  nestYaw: number;
}

export interface HandheldScanStats {
  obstacleCount: number;
  hopSurfaceCount: number;
  roostCount: number;
  floorTileCount: number;
  hasData: boolean;
}

/**
 * Handheld Android ARCore spatial ingestion pipeline:
 * - Guided Room Scan combining 10 Hz `cpu-optimized` depth (`AndroidCpuDepthSampler`),
 *   unlabeled ARCore `plane-detection`, and 12 Hz 3×3 split hit-test sources (`plane` vs `point`)
 *   via the shared `XrSpatialFrameCollector`.
 * - Reads live floor-tile and obstacle-column stats directly from `SpatialMapper.grid`
 *   and manages browser-saved `SavedRoomScan` baseline export/import/merge.
 */
export class HandheldSpatialIngest {
  private readonly androidDepthSampler = new AndroidCpuDepthSampler();

  private savedRoomBaseline: SavedRoomBaseline | null = null;
  private lastDepthSampleMs = 0;
  private lastHandheldRebuildMs = 0;
  private handheldDepthActive = false;
  private handheldCpuDepthStreaming = false;
  private handheldPlanesActive = false;
  private readonly statusFlagsScratch = {
    handheldDepthActive: false,
    handheldCpuDepthStreaming: false,
    handheldPlanesActive: false,
  };
  private readonly scanStatsScratch: HandheldScanStats = {
    obstacleCount: 0,
    hopSurfaceCount: 0,
    roostCount: 0,
    floorTileCount: 0,
    hasData: false,
  };

  private readonly collector: XrSpatialFrameCollector;
  private readonly host: SpatialRoomHost;

  constructor(collector: XrSpatialFrameCollector, host: SpatialRoomHost) {
    this.collector = collector;
    this.host = host;
  }

  public getStatusFlags(): {
    handheldDepthActive: boolean;
    handheldCpuDepthStreaming: boolean;
    handheldPlanesActive: boolean;
  } {
    const flags = this.statusFlagsScratch;
    flags.handheldDepthActive = this.handheldDepthActive;
    flags.handheldCpuDepthStreaming = this.handheldCpuDepthStreaming;
    flags.handheldPlanesActive = this.handheldPlanesActive;
    return flags;
  }

  public hasHandheldScanData(): boolean {
    return (
      this.collector.xrPlaneEntries.size > 0 ||
      this.collector.spatialMapper.grid.getOccupiedColumnCount() > 0 ||
      this.host.playArea.obstacles.length > 0
    );
  }

  public pinHandheldScan(): number {
    this.collector.spatialMapper.navigationLocked = true;
    return this.collector.spatialMapper.grid.getOccupiedColumnCount();
  }

  public clearCache(): void {
    this.savedRoomBaseline = null;
    this.handheldDepthActive = false;
    this.handheldCpuDepthStreaming = false;
    this.handheldPlanesActive = false;
    this.lastDepthSampleMs = 0;
    this.lastHandheldRebuildMs = 0;
  }

  public exportLocalRoomScan(nestX: number, floorY: number, nestZ: number, nestYaw: number): SavedRoomScan {
    return buildSavedRoomScan(
      this.host.playArea,
      this.collector.spatialMapper.grid.exportOccupiedHeightColumns(),
      nestX,
      floorY,
      nestZ,
      nestYaw,
      new Date().toISOString(),
    );
  }

  public importSavedBaseline(
    scan: SavedRoomScan,
    nestX: number,
    floorY: number,
    nestZ: number,
    nestYaw: number,
  ): { obstacleCount: number; hopSurfaceCount: number } {
    this.savedRoomBaseline = { scan, nestX, floorY, nestZ, nestYaw };

    const grid = this.collector.spatialMapper.grid;
    let importedDepth = 0;
    for (const [lx, h, lz] of scan.depthCells) {
      const wp = nestLocalToWorldXZ(lx, lz, nestX, nestZ, nestYaw);
      if (Math.hypot(wp.x - nestX, wp.z - nestZ) < 0.34) continue;
      if (grid.stampSavedHeightColumn(wp.x, h, wp.z)) {
        importedDepth++;
      }
    }
    if (importedDepth > 0) this.handheldDepthActive = true;
    if (scan.obstacles.length > 0 || scan.highRoosts.length > 0) this.handheldPlanesActive = true;

    this.rebuildHandheldSpatialState(floorY, undefined, undefined, nestX, nestZ);
    // Lock live floor clutter ingestion once a saved room scan is restored (user can tap Scan Room anytime to refresh!)
    if (scan.obstacles.length > 0 || importedDepth > 0) {
      this.collector.spatialMapper.navigationLocked = true;
    }
    const stats = this.getHandheldScanStats();
    return { obstacleCount: stats.obstacleCount, hopSurfaceCount: stats.hopSurfaceCount };
  }

  public clearSavedRoomBaseline(shouldRebuild: boolean, nestX: number, floorY: number, nestZ: number): void {
    this.savedRoomBaseline = null;
    if (shouldRebuild) {
      this.collector.spatialMapper.clear();
      this.collector.clearPlanes();
      this.collector.spatialMapper.grid.floorAnchorY = floorY;
      this.collector.spatialMapper.grid.floorAnchorLocked = true;
      this.handheldDepthActive = false;
      this.handheldPlanesActive = false;
      this.lastHandheldRebuildMs = 0;
      this.rebuildHandheldSpatialState(floorY, undefined, undefined, nestX, nestZ);
    }
  }

  public getHandheldScanStats(): HandheldScanStats {
    const playArea = this.host.playArea;
    const grid = this.collector.spatialMapper.grid;
    const hopSurfaceCount = playArea.hopSurfaces.length;
    const roostCount = playArea.highRoosts.length;
    const floorTileCount = grid.getFloorTileCount();
    const occupiedColumns = grid.getOccupiedColumnCount();
    const obstacleCount = playArea.obstacles.length + occupiedColumns;
    const out = this.scanStatsScratch;
    out.obstacleCount = obstacleCount;
    out.hopSurfaceCount = hopSurfaceCount;
    out.roostCount = roostCount;
    out.floorTileCount = floorTileCount;
    out.hasData =
      obstacleCount > 0 ||
      hopSurfaceCount > 0 ||
      floorTileCount > 0 ||
      this.handheldPlanesActive ||
      this.handheldDepthActive;
    return out;
  }

  /**
   * Handheld Android Tablet spatial detection combining:
   * 1. Android Chrome ARCore `depth-sensing` (`cpu-optimized` strided 10 Hz depth)
   * 2. Chrome 147 `plane-detection` (with ARCore plane subsumption handling)
   * 3. Split `hit-test` sources (`plane` vs `point`) with grazing-incidence & identity-normal filters
   */
  public updateHandheldSpatialData(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    dinoX?: number,
    dinoZ?: number,
    nestX?: number,
    nestZ?: number,
    calibrateFloor = false,
    fastScan = false,
    extraExcludes?: ReadonlyArray<ExclusionCircleXZ>,
  ): void {
    const xrFrame = frame as XRFrameWithSpatial;
    const nowMs = performance.now();
    const playArea = this.host.playArea;
    let floorY = playArea.floorY;

    this.collector.beginFrame(frame, refSpace);
    let spatialChanged = false;

    // 1. Sync ARCore detectedPlanes via shared `XrSpatialFrameCollector` (including subsumption removals!)
    const planes = xrFrame.detectedPlanes;
    if (planes) {
      if (planes.size > 0) this.handheldPlanesActive = true;
      if (this.collector.syncPlanes(planes, frame, refSpace)) {
        spatialChanged = true;
      }
    }

    // Gentle upfront floor calibration if requested before floor lock
    if (calibrateFloor && this.collector.xrPlaneEntries.size > 0) {
      const lowestFloorY = findLowestHandheldFloorY(this.collector.xrPlaneEntries.values());
      if (lowestFloorY !== null && Math.abs(lowestFloorY - floorY) > 0.03) {
        this.collector.spatialMapper.grid.rebaselineFloorY(lowestFloorY, 0.025, 1.0);
        floorY = lowestFloorY;
        this.host.setFloorY(floorY);
        spatialChanged = true;
      }
    }

    // 2. Sample Android CPU Depth (10 Hz) when Three.js r187+ cpu-optimized depth-sensing is active
    const cpuDepth = this.androidDepthSampler.sample(frame, refSpace, nowMs, fastScan ? 90 : 120);
    if (cpuDepth) {
      this.handheldDepthActive = true;
      this.handheldCpuDepthStreaming = true;
      spatialChanged = true;
    }

    // 3. Sample viewer hit-test sources (shrink to 1–3 plane rays once CPU depth is streaming; full fan otherwise!)
    const primaryHitSource = this.collector.hitTestSource;
    const probeSources = this.collector.probeHitTestSources;
    const sampleIntervalMs = fastScan ? 80 : 160;
    if ((primaryHitSource || probeSources.length > 0) && nowMs - this.lastDepthSampleMs >= sampleIntervalMs) {
      this.lastDepthSampleMs = nowMs;
      if (
        primaryHitSource &&
        this.collector.sampleHitTestRay(frame, refSpace, primaryHitSource, 0, 'plane', 0.25)
      ) {
        this.handheldDepthActive = true;
        spatialChanged = true;
      }
      const maxProbes = this.handheldCpuDepthStreaming ? 2 : probeSources.length;
      for (let i = 0; i < Math.min(maxProbes, probeSources.length); i++) {
        const probe = probeSources[i];
        if (this.handheldCpuDepthStreaming && probe.entityType === 'point') continue;
        if (this.collector.sampleHitTestRay(frame, refSpace, probe.source, i + 1, probe.entityType, 0.25)) {
          this.handheldDepthActive = true;
          spatialChanged = true;
        }
      }
    }

    // 4. Feed unified SpatialSensorFrame into our 12-strata 2.5D Bayesian SpatialMapper (and trace recorder!)
    if (spatialChanged || this.collector.traceRecorder.isRecording()) {
      this.collector.ingestAndRecord({
        timestampMs: nowMs,
        cpuDepth,
        excludeX: dinoX,
        excludeZ: dinoZ,
        excludeRadius: 0.42,
        extraExcludes,
      });
    }

    const rebuildIntervalMs = fastScan ? 160 : 240;
    if (!spatialChanged || nowMs - this.lastHandheldRebuildMs < rebuildIntervalMs) return;
    this.lastHandheldRebuildMs = nowMs;
    this.rebuildHandheldSpatialState(
      this.collector.spatialMapper.grid.floorAnchorY,
      dinoX,
      dinoZ,
      nestX,
      nestZ,
    );
  }

  public rebuildHandheldSpatialState(
    floorY: number,
    dinoX?: number,
    dinoZ?: number,
    nestX?: number,
    nestZ?: number,
  ): void {
    const playArea = this.host.playArea;
    // 1. Bake 12-strata 2.5D grid -> crisp EDT BlockedGrid, Rotating Calipers OBBs, HopSurfaces, Hideouts & Roosts!
    this.collector.spatialMapper.grid.rebaselineFloorY(floorY, 0.005, 1.0);
    const seedX = nestX ?? this.host.nestAnchorX;
    const seedZ = nestZ ?? this.host.nestAnchorZ;
    this.collector.spatialMapper.bakeIntoPlayArea(playArea, seedX, seedZ, dinoX, dinoZ);

    // 2. Merge optional browser-saved room baseline (pure-TS dedup + hideout preservation)
    if (this.savedRoomBaseline) {
      const base = this.savedRoomBaseline;
      mergeSavedScanWithLive(playArea, base.scan, base.nestX, base.nestZ, base.nestYaw, floorY, nestX, nestZ);
    }

    // 3. Rebuild oriented furniture raycast tops, fallback wall clings, occlusion slabs & debug overlays
    this.host.onSpatialBaked(true, dinoX, dinoZ);
  }
}
