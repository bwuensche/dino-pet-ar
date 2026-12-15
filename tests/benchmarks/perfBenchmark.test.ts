import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createBrainFrameInputs, PetBrain, type BrainFrameInputs } from '../../src/core/brain/petBrain.ts';
import { createInitialProfile } from '../../src/core/domain/petState.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from '../../src/core/domain/species.ts';
import { PlaydateDirector, type PlaydateMember } from '../../src/core/gameplay/playdateDirector.ts';
import {
  createDefaultPlaypen,
  findFloorPathDetailed,
  type RoomPlayArea,
} from '../../src/core/navigation/roomGraph.ts';
import { PlayroomToySims } from '../../src/core/sims/playroomToysSim.ts';
import {
  estimateLightingFromCameraFrame,
  type CameraWorldBasis,
} from '../../src/core/spatial/lightEstimation.ts';
import { analyzeRoomPhoto } from '../../src/core/spatial/photoRoomScanner.ts';
import { SpatialMapper } from '../../src/core/spatial/spatialMapper.ts';
import { simulateRoomScan } from '../../src/sim/sensorSim.ts';
import { createSyntheticRoom } from '../../src/sim/syntheticRooms.ts';

interface LatencyStats {
  readonly samples: number;
  readonly avgMs: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly heapDeltaKb: number;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function percentile(sorted: ArrayLike<number>, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

function summarize(timingsMs: readonly number[], heapDeltaBytes: number): LatencyStats {
  const sorted = [...timingsMs];
  sorted.sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < sorted.length; i++) sum += sorted[i];
  return {
    samples: sorted.length,
    avgMs: round3(sorted.length > 0 ? sum / sorted.length : 0),
    p50Ms: round3(percentile(sorted, 0.5)),
    p95Ms: round3(percentile(sorted, 0.95)),
    maxMs: round3(sorted.length > 0 ? sorted[sorted.length - 1] : 0),
    heapDeltaKb: round3(heapDeltaBytes / 1024),
  };
}

function maybeGc(): void {
  const g = globalThis as unknown as { gc?: () => void };
  if (typeof g.gc === 'function') g.gc();
}

function makeSyntheticRoomRgba(width: number, height: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / Math.max(1, width - 1);
      const off = (y * width + x) * 4;
      // Bright left sunlit window, warm upper wall, mid-tone couch band, wood floor
      const isWindow = u < 0.24 && v > 0.14 && v < 0.54;
      const isCouch = u > 0.34 && u < 0.78 && v > 0.42 && v < 0.68;
      const isFloor = v >= 0.66;
      if (isWindow) {
        rgba[off] = 248;
        rgba[off + 1] = 242;
        rgba[off + 2] = 224;
      } else if (isCouch) {
        rgba[off] = 96;
        rgba[off + 1] = 112;
        rgba[off + 2] = 128;
      } else if (isFloor) {
        rgba[off] = 172 + ((x + y) % 12);
        rgba[off + 1] = 138 + ((x * 3) % 10);
        rgba[off + 2] = 104;
      } else {
        rgba[off] = 216;
        rgba[off + 1] = 208;
        rgba[off + 2] = 194;
      }
      rgba[off + 3] = 255;
    }
  }
  return rgba;
}

const collectedMetrics: Record<string, LatencyStats> = {};

describe('Cross-Device CPU & Memory Performance Benchmarks', () => {
  afterAll(() => {
    const payload = {
      schemaVersion: 1,
      recordedAtIso: new Date().toISOString(),
      nodeVersion: process.version,
      platform: `${process.platform}-${process.arch}`,
      metrics: collectedMetrics,
    };
    const outPath = process.env.PERF_BASELINE_OUT;
    if (outPath) {
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    }
    if (process.env.PERF_VERBOSE === '1' || outPath) {
      console.info('[PERF-CPU-BASELINE]', JSON.stringify(payload));
    }
  });

  it('benchmarks SpatialMapper.bakeIntoPlayArea() under ARCore depth and Quest 3 mesh profiles', () => {
    const room = createSyntheticRoom('living_rotated_35');

    const runProfile = (mode: 'arcore_raw' | 'quest3_mesh_depth'): LatencyStats => {
      const mapper = new SpatialMapper();
      const frames = simulateRoomScan(room, mode, { frameCount: 150, seed: 42 });
      const area = createDefaultPlaypen(0, 0, 0, Math.max(room.halfWidth, room.halfDepth) + 0.6);
      for (let i = 0; i < frames.length; i++) {
        mapper.ingestFrame(frames[i]);
      }
      // Warmup JIT
      for (let i = 0; i < 3; i++) mapper.bakeIntoPlayArea(area);

      maybeGc();
      const heapBefore = process.memoryUsage().heapUsed;
      const timings: number[] = [];
      const iterations = 20;
      for (let i = 0; i < iterations; i++) {
        const t0 = performance.now();
        mapper.bakeIntoPlayArea(area);
        timings.push(performance.now() - t0);
      }
      const heapAfter = process.memoryUsage().heapUsed;
      return summarize(timings, Math.max(0, heapAfter - heapBefore));
    };

    const arcoreStats = runProfile('arcore_raw');
    const questStats = runProfile('quest3_mesh_depth');
    collectedMetrics.spatial_bake_arcore_20x = arcoreStats;
    collectedMetrics.spatial_bake_quest3_20x = questStats;

    expect(arcoreStats.p95Ms).toBeGreaterThanOrEqual(0);
    expect(questStats.p95Ms).toBeGreaterThanOrEqual(0);
    // Generous regression safety ceiling (never flakes on slow CI runners)
    expect(arcoreStats.p95Ms).toBeLessThan(250);
    expect(questStats.p95Ms).toBeLessThan(250);
  });

  it('benchmarks worst-case 4-Dino Playdate simultaneous A* floor pathfinding bursts', () => {
    const room = createSyntheticRoom('living_rotated_35');
    const mapper = new SpatialMapper();
    const frames = simulateRoomScan(room, 'quest3_mesh_depth', { frameCount: 150, seed: 42 });
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, Math.max(room.halfWidth, room.halfDepth) + 0.6);
    for (let i = 0; i < frames.length; i++) mapper.ingestFrame(frames[i]);
    mapper.bakeIntoPlayArea(area);

    const queries = room.routes.map((r) => ({
      sx: r.startX,
      sz: r.startZ,
      gx: r.goalX,
      gz: r.goalZ,
    }));
    // Pad to 4 simultaneous Playdate routes by reversing the first route (guaranteed non-LOS!)
    while (queries.length < 4 && room.routes.length > 0) {
      const r = room.routes[queries.length % room.routes.length];
      queries.push({ sx: r.goalX, sz: r.goalZ, gx: r.startX, gz: r.startZ });
    }
    expect(queries.length).toBe(4);

    // Warmup & verify non-LOS A* is exercised
    let nonDirectCount = 0;
    for (const q of queries) {
      const w = findFloorPathDetailed(area, q.sx, q.sz, q.gx, q.gz, 0.22);
      if (w.path.length > 2) nonDirectCount += 1;
    }
    expect(nonDirectCount).toBeGreaterThanOrEqual(1);

    maybeGc();
    const heapBefore = process.memoryUsage().heapUsed;
    const burstTimings: number[] = [];
    const singleTimings: number[] = [];
    const bursts = 10;
    for (let b = 0; b < bursts; b++) {
      const burstStart = performance.now();
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        const t0 = performance.now();
        const res = findFloorPathDetailed(area, q.sx, q.sz, q.gx, q.gz, 0.22);
        singleTimings.push(performance.now() - t0);
        expect(res.path.length).toBeGreaterThanOrEqual(0);
      }
      burstTimings.push(performance.now() - burstStart);
    }
    const heapAfter = process.memoryUsage().heapUsed;

    collectedMetrics.astar_4dino_burst_10x = summarize(burstTimings, Math.max(0, heapAfter - heapBefore));
    collectedMetrics.astar_single_solve_40x = summarize(singleTimings, 0);
    expect(collectedMetrics.astar_4dino_burst_10x.p95Ms).toBeLessThan(500);
  });

  it('benchmarks 600-frame 4-Dino Playdate + active toys core simulation loop', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const toySims = new PlayroomToySims();
    const playdate = new PlaydateDirector();
    const brains: Record<SpeciesId, PetBrain> = {} as Record<SpeciesId, PetBrain>;
    const inputs: Record<SpeciesId, BrainFrameInputs> = {} as Record<SpeciesId, BrainFrameInputs>;
    const members: PlaydateMember[] = [];

    for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
      const sid = ALL_SPECIES_IDS[i];
      const profile = createInitialProfile(sid);
      profile.hatched = true;
      profile.bondLevel = 8;
      const brain = new PetBrain(profile, { x: (i - 1.5) * 0.65, z: 0.35 }, 0);
      brains[sid] = brain;
      inputs[sid] = createBrainFrameInputs();
      members.push({ speciesId: sid, brain });
    }

    // Activate representative stress-test toys: bubbles, snowballs, treats, fetch ball, firefly, flower ring
    for (let i = 0; i < 10; i++) {
      toySims.bubbles.spawnBubble(
        (i - 4.5) * 0.28,
        0.55 + (i % 3) * 0.18,
        -0.4 + (i % 2) * 0.8,
        0.04,
        0.12,
        0.02,
      );
    }
    toySims.fetchBall.throwBall(0.1, 0.9, 0.8, 0.4, 1.5, -1.8);
    toySims.treats.tossTreat('berry', 0.2, 0.8, 0.6, -0.3, 1.1, -0.7, false);
    toySims.aerial.setFireflyActive(true, 0.4, 0.85, -0.3);
    toySims.flowerRing.release(0, 1.1, 0.9, 0.1, 1.6, -1.2);
    toySims.snowball.throwSnowball(0, 1.1, 1.0, 0.2, 1.0, -2.0);

    const playerHead = { x: 0, y: 1.45, z: 1.65 };
    const playerPosXZ = { x: playerHead.x, z: playerHead.z };
    const snowDinos = ALL_SPECIES_IDS.map((sid) => ({
      speciesId: sid,
      x: 0,
      y: 0,
      z: 0,
      scale: 1,
      isFlying: false,
      hatched: true,
    }));

    const stepOneFrame = (dt: number): void => {
      toySims.step(dt, area, {
        stepSnowball: true,
        snowDinos,
        playerHead,
      });
      toySims.bubbles.drainPopEvents();
      playdate.step(dt, members, area);

      for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
        const sid = ALL_SPECIES_IDS[i];
        const brain = brains[sid];
        const inp = inputs[sid];
        const prevSnap = brain.getSnapshot(area);
        inp.playerPos = playerPosXZ;
        inp.treat = toySims.treats.getTreatStimulusForSpecies(sid);
        inp.ball = toySims.fetchBall.getStimulus();
        inp.firefly = toySims.aerial.getFireflyStimulus();
        inp.flowerRing = toySims.flowerRing.getStimulus();
        inp.bubble = toySims.bubbles.findTargetForSpecies(
          sid,
          prevSnap.x,
          prevSnap.y,
          prevSnap.z,
          area.floorY,
        );
        inp.snowball = toySims.snowball.getBestSnowballForSpecies(sid, prevSnap.x, prevSnap.z);
        inp.snowman = toySims.snowball.getSnowmanStimulus();
        brain.update(dt, area, inp);
        const snap = brain.getSnapshot(area);
        snowDinos[i].x = snap.x;
        snowDinos[i].y = snap.y;
        snowDinos[i].z = snap.z;
        snowDinos[i].isFlying = snap.isFlying;
      }
    };

    // Warmup 60 frames
    for (let f = 0; f < 60; f++) stepOneFrame(1 / 60);

    maybeGc();
    const heapBefore = process.memoryUsage().heapUsed;
    const timings: number[] = [];
    const totalFrames = 600;
    for (let f = 0; f < totalFrames; f++) {
      const t0 = performance.now();
      stepOneFrame(1 / 60);
      timings.push(performance.now() - t0);
    }
    const heapAfter = process.memoryUsage().heapUsed;

    collectedMetrics.playdate_4dino_sim_600f = summarize(timings, Math.max(0, heapAfter - heapBefore));
    expect(collectedMetrics.playdate_4dino_sim_600f.p95Ms).toBeLessThan(16.67);
  });

  it('benchmarks Camera AR 48x36 light estimation and Photo Playroom 160x120 CV scan', () => {
    const camRgba = makeSyntheticRoomRgba(48, 36);
    const photoRgba = makeSyntheticRoomRgba(160, 120);
    const camBasis: CameraWorldBasis = {
      rightX: 1,
      rightY: 0,
      rightZ: 0,
      upX: 0,
      upY: 1,
      upZ: 0,
      forwardX: 0,
      forwardY: -0.25,
      forwardZ: -0.968,
    };

    // Warmup
    for (let i = 0; i < 10; i++) estimateLightingFromCameraFrame(camRgba, 48, 36, camBasis);
    for (let i = 0; i < 2; i++) analyzeRoomPhoto(photoRgba, 160, 120, 1920, 1440);

    maybeGc();
    const camHeap0 = process.memoryUsage().heapUsed;
    const camTimings: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      const est = estimateLightingFromCameraFrame(camRgba, 48, 36, camBasis);
      camTimings.push(performance.now() - t0);
      expect(est).not.toBeNull();
    }
    const camHeap1 = process.memoryUsage().heapUsed;
    collectedMetrics.camera_ar_light_48x36_100x = summarize(camTimings, Math.max(0, camHeap1 - camHeap0));

    maybeGc();
    const photoHeap0 = process.memoryUsage().heapUsed;
    const photoTimings: number[] = [];
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      const cal = analyzeRoomPhoto(photoRgba, 160, 120, 1920, 1440);
      photoTimings.push(performance.now() - t0);
      expect(cal.horizonY).toBeGreaterThan(0.1);
    }
    const photoHeap1 = process.memoryUsage().heapUsed;
    collectedMetrics.photo_room_cv_160x120_10x = summarize(
      photoTimings,
      Math.max(0, photoHeap1 - photoHeap0),
    );

    expect(collectedMetrics.camera_ar_light_48x36_100x.p95Ms).toBeLessThan(20);
    expect(collectedMetrics.photo_room_cv_160x120_10x.p95Ms).toBeLessThan(200);
  });
});
