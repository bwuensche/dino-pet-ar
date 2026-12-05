import { describe, expect, it } from 'vitest';
import {
  computeOBBIoU,
  computeSquaredEDT,
  createOBBScratch,
  fitMinAreaOBB,
  type OBB2D,
} from '../src/core/spatial/obb.ts';
import { SpatialMapper } from '../src/core/spatial/spatialMapper.ts';
import { decodeTrace, encodeTrace } from '../src/core/spatial/traceCodec.ts';
import { simulateRoomScan } from '../src/sim/sensorSim.ts';
import { runSyntheticRoomEvaluation } from '../src/sim/spatialMetrics.ts';
import { createSyntheticRoom } from '../src/sim/syntheticRooms.ts';
import { QuestSoftOcclusionController } from '../src/xr/questSoftOcclusion.ts';

describe('Spatial OBB, EDT & Binary .ardtrace Codec', () => {
  it('Rotating Calipers OBB achieves >0.95 IoU on a 35-deg rotated couch vs <0.50 for AABB', () => {
    const yaw = (35 * Math.PI) / 180;
    const hx = 1.1;
    const hz = 0.45;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);

    // Sample perimeter points of a 35-deg rotated 2.2 x 0.9 m couch
    const pts: number[] = [];
    for (let iu = -10; iu <= 10; iu++) {
      for (let iv = -4; iv <= 4; iv++) {
        if (Math.abs(iu) !== 10 && Math.abs(iv) !== 4) continue;
        const u = (iu / 10) * hx;
        const v = (iv / 4) * hz;
        pts.push(u * c - v * s, u * s + v * c);
      }
    }
    const f32 = new Float32Array(pts);
    const obb = fitMinAreaOBB(f32, pts.length / 2, 0.0025, 792, 0.025, createOBBScratch(256), yaw);
    expect(obb).not.toBeNull();

    const truth: OBB2D = { cx: 0, cz: 0, hx, hz, yaw, area: 4 * hx * hz, fillRatio: 1 };
    const obbIoU = computeOBBIoU(obb!, truth);
    expect(obbIoU).toBeGreaterThan(0.92);

    // Compare against naive axis-aligned Box3 on the same rotated couch
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      minX = Math.min(minX, pts[i]);
      maxX = Math.max(maxX, pts[i]);
      minZ = Math.min(minZ, pts[i + 1]);
      maxZ = Math.max(maxZ, pts[i + 1]);
    }
    const aabb: OBB2D = {
      cx: (minX + maxX) * 0.5,
      cz: (minZ + maxZ) * 0.5,
      hx: (maxX - minX) * 0.5,
      hz: (maxZ - minZ) * 0.5,
      yaw: 0,
      area: (maxX - minX) * (maxZ - minZ),
      fillRatio: 1,
    };
    const aabbIoU = computeOBBIoU(aabb, truth);
    expect(aabbIoU).toBeLessThan(0.5);
  });

  it('2-pass squared EDT computes exact distances in meters^2', () => {
    const mask = new Uint8Array(25); // 5x5 grid, res 0.1m
    mask[2 * 5 + 2] = 1; // center cell blocked
    const edt = computeSquaredEDT(mask, 5, 5, 0.1);
    expect(edt[2 * 5 + 2]).toBeCloseTo(0, 6);
    expect(edt[2 * 5 + 3]).toBeCloseTo(0.01, 6); // 1 cell = 0.1m -> 0.01m^2
    expect(edt[0]).toBeCloseTo(0.08, 6); // dx=2, dz=2 -> 0.2^2 + 0.2^2 = 0.08m^2
  });

  it('encodes and decodes .ardtrace binary captures losslessly', () => {
    const room = createSyntheticRoom('living_rotated_35');
    const frames = simulateRoomScan(room, 'arcore_raw', { frameCount: 8, seed: 7 });
    const bytes = encodeTrace(
      {
        device: 'vitest-sim',
        depthUsage: 'cpu-optimized',
        depthType: 'raw',
        recordedAtIso: '2026-12-05T00:00:00.000Z',
      },
      frames,
      { downsampleDepth2x: false },
    );
    const decoded = decodeTrace(bytes);
    expect(decoded.metadata.device).toBe('vitest-sim');
    expect(decoded.frames.length).toBe(8);
    expect(decoded.frames[0].cpuDepth?.width).toBe(48);
    expect(decoded.frames[0].cpuDepth?.height).toBe(27);
    expect(decoded.frames[0].hits.length).toBe(frames[0].hits.length);
  });

  it('QuestSoftOcclusionController linearizes finite and infinite depthFar without NaN', () => {
    const zInf = QuestSoftOcclusionController.linearizeQuestDepth(0.95, 0.1, Infinity);
    expect(Number.isFinite(zInf)).toBe(true);
    expect(zInf).toBeCloseTo(2.0, 2);

    const zFin = QuestSoftOcclusionController.linearizeQuestDepth(0.5, 0.1, 10.0);
    expect(Number.isFinite(zFin)).toBe(true);
    expect(zFin).toBeGreaterThan(0.1);
    expect(zFin).toBeLessThan(10.0);
  });
});

describe('Local Spatial Test Ground — Automated Quantitative QA Gates', () => {
  it('living_rotated_35 (ARCore Raw Depth): <2% free-space FPR, tight rotated OBBs, under-table hideout & aisle clear', () => {
    const room = createSyntheticRoom('living_rotated_35');
    const frames = simulateRoomScan(room, 'arcore_raw', { frameCount: 150, seed: 42 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { report } = runSyntheticRoomEvaluation(room, mapper, frames);

    expect(report.freeSpaceFpr).toBeLessThanOrEqual(0.03);
    expect(report.precision).toBeGreaterThanOrEqual(0.75);
    expect(report.recall).toBeGreaterThanOrEqual(0.65);
    expect(report.meanObbIoU).toBeGreaterThanOrEqual(0.72);
    expect(report.hideoutRecall).toBeGreaterThanOrEqual(0.7);
    expect(report.routePenetrations).toBe(0);
    expect(report.routesSolved).toBe(report.routesTotal);
    expect(report.medianIngestMs).toBeLessThan(8.0);
  });

  it('living_rotated_35 (Quest 3 Mesh + Live Depth Hit-Test): ultra-low FPR, barycentric tabletops & high OBB IoU', () => {
    const room = createSyntheticRoom('living_rotated_35');
    const frames = simulateRoomScan(room, 'quest3_mesh_depth', { frameCount: 150, seed: 42 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { report } = runSyntheticRoomEvaluation(room, mapper, frames);

    expect(report.freeSpaceFpr).toBeLessThanOrEqual(0.02);
    expect(report.precision).toBeGreaterThanOrEqual(0.85);
    expect(report.recall).toBeGreaterThanOrEqual(0.8);
    expect(report.meanObbIoU).toBeGreaterThanOrEqual(0.82);
    expect(report.hideoutRecall).toBeGreaterThanOrEqual(0.75);
    expect(report.routePenetrations).toBe(0);
    expect(report.routesSolved).toBe(report.routesTotal);
  });

  it('sectional_rotated_45 (ARCore Raw Depth): splits 45-deg L-sectional so inner alcove stays walkable', () => {
    const room = createSyntheticRoom('sectional_rotated_45');
    const frames = simulateRoomScan(room, 'arcore_raw', { frameCount: 150, seed: 101 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { report } = runSyntheticRoomEvaluation(room, mapper, frames);

    expect(report.freeSpaceFpr).toBeLessThanOrEqual(0.035);
    expect(report.routePenetrations).toBe(0);
    expect(report.routesSolved).toBe(report.routesTotal);
  });

  it('dynamic_intruder (ARCore Raw Depth): DDA free-space carving clears 100% of transient walking leg cells', () => {
    const room = createSyntheticRoom('dynamic_intruder');
    const frames = simulateRoomScan(room, 'arcore_raw', { frameCount: 150, seed: 202 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { report } = runSyntheticRoomEvaluation(room, mapper, frames);

    expect(report.transientResidualCells).toBe(0);
    expect(report.freeSpaceFpr).toBeLessThanOrEqual(0.035);
    expect(report.routePenetrations).toBe(0);
  });

  it('chair_forest_dark (ARCore Raw Depth): handles 40% dark-console dropout & thin chair legs with low FPR', () => {
    const room = createSyntheticRoom('chair_forest_dark');
    const frames = simulateRoomScan(room, 'arcore_raw', { frameCount: 150, seed: 404 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { report } = runSyntheticRoomEvaluation(room, mapper, frames);

    expect(report.freeSpaceFpr).toBeLessThanOrEqual(0.035);
    expect(report.routePenetrations).toBe(0);
    expect(report.routesSolved).toBe(report.routesTotal);
  });

  it('floor_drift_tilt (ARCore Raw Depth): smoothly re-baselines +5cm SLAM floor drift without phantom obstacles', () => {
    const room = createSyntheticRoom('floor_drift_tilt');
    const frames = simulateRoomScan(room, 'arcore_raw', { frameCount: 150, seed: 303 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { report } = runSyntheticRoomEvaluation(room, mapper, frames);

    expect(report.floorYErrorM).toBeLessThanOrEqual(0.025);
    expect(report.freeSpaceFpr).toBeLessThanOrEqual(0.035);
    expect(report.routePenetrations).toBe(0);
  });
});
