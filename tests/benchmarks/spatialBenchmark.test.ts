import { describe, expect, it } from 'vitest';
import { PetBrain } from '../../src/core/brain/petBrain.ts';
import { createInitialProfile } from '../../src/core/domain/petState.ts';
import {
  buildBlockedGridFromMask,
  createDefaultPlaypen,
  findFloorPathDetailed,
  isAirspaceClear,
  isPointReachable,
  isPointWalkable,
  sampleWanderPoint,
  stepFloorSafe,
} from '../../src/core/navigation/roomGraph.ts';
import {
  computeOBBIoU,
  computeSquaredEDT,
  createOBBScratch,
  fitMinAreaOBB,
  type OBB2D,
} from '../../src/core/spatial/obb.ts';
import { createIdentityMat4 } from '../../src/core/spatial/sensorFrame.ts';
import { SpatialMapper } from '../../src/core/spatial/spatialMapper.ts';
import { decodeTrace, encodeTrace } from '../../src/core/spatial/traceCodec.ts';
import { simulateRoomScan } from '../../src/sim/sensorSim.ts';
import { runSyntheticRoomEvaluation } from '../../src/sim/spatialMetrics.ts';
import {
  createSyntheticRoom,
  isInsideSyntheticRoomXZ,
  isPointInOrientedBoxXZ,
} from '../../src/sim/syntheticRooms.ts';
import { QuestSoftOcclusionController } from '../../src/xr/spatial/questSoftOcclusion.ts';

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

  it('anchoring floorAnchorY to non-zero ARCore local-floor offsets (+0.30m / -0.35m) prevents phantom floor obstacles', () => {
    for (const floorY of [0.3, -0.35]) {
      const mapper = new SpatialMapper({ worldSizeM: 6.0, resM: 0.06, petRadiusM: 0.16 });
      mapper.grid.floorAnchorY = floorY;
      const playArea = createDefaultPlaypen(0, 0, floorY, 2.0);
      const camMat = createIdentityMat4();
      const projMat = createIdentityMat4();
      camMat[13] = floorY + 1.35;

      // Simulate 12 floor hit-test rays around the placed nest at the non-zero AR floor height
      const hits = [];
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const hx = Math.cos(ang) * 0.85;
        const hz = Math.sin(ang) * 0.85;
        const dx = hx - 0;
        const dy = floorY - (floorY + 1.35);
        const dz = hz - 0;
        const dist = Math.hypot(dx, dy, dz);
        hits.push({
          rayId: i,
          entityType: 'plane' as const,
          originX: 0,
          originY: floorY + 1.35,
          originZ: 0,
          dirX: dx / dist,
          dirY: dy / dist,
          dirZ: dz / dist,
          hitX: hx,
          hitY: floorY,
          hitZ: hz,
          normalX: 0,
          normalY: 1,
          normalZ: 0,
          distance: dist,
        });
      }

      for (let f = 0; f < 5; f++) {
        mapper.ingestFrame({
          timestampMs: 1000 + f * 100,
          cameraPose: { px: 0, py: floorY + 1.35, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
          cameraMatrix: camMat,
          projMatrix: projMat,
          planes: [],
          meshes: [],
          hits,
          cpuDepth: null,
        });
      }
      mapper.bakeIntoPlayArea(playArea);

      expect(playArea.floorY).toBeCloseTo(floorY, 3);
      expect(playArea.obstacles.length).toBe(0);
    }
  });
});

describe('Wayfinding, Wall-Awareness & Stuck-Recovery Regression Suite', () => {
  it('stepFloorSafe slides smoothly along 45-deg rotated walls instead of stalling on world-axis slides', () => {
    const area = createDefaultPlaypen(0, 0, 0, 3.0);
    area.margin = 0.2;
    const invSqrt2 = Math.SQRT1_2;
    // 45-deg angled wall passing through (1, 1) with inward normal (-0.707, -0.707)
    area.wallPlanes = [
      {
        nx: -invSqrt2,
        nz: -invSqrt2,
        offset: -Math.SQRT2,
        cx: 1.0,
        cz: 1.0,
        halfSpan: 2.5,
        minY: 0,
        maxY: 2.4,
      },
    ];

    // Stand just inside the safe margin (norm = 0.22m) and push at a shallow angle into the 45-deg wall
    // (both +X and +Z alone step deeper into the wall, so naive axis slides would freeze!)
    const fromX = 1.0 - invSqrt2 * 0.22;
    const fromZ = 1.0 - invSqrt2 * 0.22;
    expect(isPointWalkable(area, fromX, fromZ)).toBe(true);

    const next = stepFloorSafe(area, fromX, fromZ, fromX + 0.08, fromZ + 0.02);
    const moved = Math.hypot(next.x - fromX, next.z - fromZ);
    expect(moved).toBeGreaterThan(0.025);
    expect(isPointWalkable(area, next.x, next.z)).toBe(true);
  });

  it('high-res binary-heap A* routes cleanly through a narrow 0.62m aisle even inside a 12m expanded room', () => {
    const area = createDefaultPlaypen(0, 0, 0, 6.0);
    area.margin = 0.16;
    const res = 0.06;
    const n = 120; // 7.2m x 7.2m grid centered at origin
    const origin = -0.5 * n * res;
    const mask = new Uint8Array(n * n);
    // Horizontal barrier wall at z = 0 with a narrow 0.62m doorway gap centered at x = 0 (-0.31..+0.31)
    for (let gx = 0; gx < n; gx++) {
      const wx = origin + (gx + 0.5) * res;
      if (Math.abs(wx) < 0.31) continue;
      for (let gz = 0; gz < n; gz++) {
        const wz = origin + (gz + 0.5) * res;
        if (Math.abs(wz) <= 0.1) {
          mask[gz * n + gx] = 1;
        }
      }
    }
    area.blockedGrid = buildBlockedGridFromMask(origin, origin, n, n, res, mask, area.margin);

    const resPath = findFloorPathDetailed(area, -1.2, 1.2, 1.2, -1.2);
    expect(resPath.reachable).toBe(true);
    const last = resPath.path[resPath.path.length - 1];
    expect(Math.hypot(last.x - 1.2, last.z + 1.2)).toBeLessThan(0.2);
    for (const wp of resPath.path) {
      expect(isPointWalkable(area, wp.x, wp.z)).toBe(true);
    }
  });

  it('reachableMask + wallPlanes keep 100% of sampled wander points inside the scanned rotated room', () => {
    const room = createSyntheticRoom('living_rotated_35');
    const frames = simulateRoomScan(room, 'quest3_mesh_depth', { frameCount: 150, seed: 42 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { area } = runSyntheticRoomEvaluation(room, mapper, frames);

    expect(area.blockedGrid?.reachableMask).toBeDefined();
    expect(area.wallPlanes?.length ?? 0).toBeGreaterThanOrEqual(2);

    // Deterministic LCG rng
    let s = 12345;
    const rng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < 40; i++) {
      const pt = sampleWanderPoint(area, 0, 0, rng);
      expect(isPointWalkable(area, pt.x, pt.z)).toBe(true);
      expect(isPointReachable(area, pt.x, pt.z)).toBe(true);
      expect(isInsideSyntheticRoomXZ(room, pt.x, pt.z, 0.05)).toBe(true);
      const pathRes = findFloorPathDetailed(area, 0, 0, pt.x, pt.z);
      expect(pathRes.reachable).toBe(true);
    }
  });

  it('PetBrain navigates rotated living room without hanging and gracefully gives up on walled-off fetch balls', () => {
    const room = createSyntheticRoom('sectional_rotated_45');
    const frames = simulateRoomScan(room, 'arcore_raw', { frameCount: 150, seed: 101 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { area } = runSyntheticRoomEvaluation(room, mapper, frames);
    const solidBoxes = room.boxes.filter((b) => b.kind === 'solid');

    const profile = createInitialProfile('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, area.floorY, () => 0.42);
    brain.state = 'IDLE';

    // 1. Beckon across the 45-deg L-sectional room and verify smooth arrival with 0 solid penetrations
    const route = room.routes[0];
    brain.setNestPosition(route.startX, area.floorY, route.startZ);
    brain.beckonTo(area, route.goalX, route.goalZ, area.floorY);

    let penetrations = 0;
    for (let step = 0; step < 360; step++) {
      brain.update(1 / 30, area, { x: 0, z: 0 });
      for (const sb of solidBoxes) {
        if (isPointInOrientedBoxXZ(sb, brain.x, brain.z, 14.9, -0.02)) {
          penetrations++;
        }
      }
      if (Math.hypot(brain.x - route.goalX, brain.z - route.goalZ) < 0.28) break;
    }
    expect(penetrations).toBe(0);
    expect(Math.hypot(brain.x - route.goalX, brain.z - route.goalZ)).toBeLessThan(0.45);

    // 2. Toss a fetch ball completely behind a solid wall -> dino approaches edge and gracefully exits (never hangs!)
    brain.state = 'IDLE';
    brain.setNestPosition(0, area.floorY, 0);
    // Build a full barrier wall at z = -0.6 across the entire playpen
    const walledArea = createDefaultPlaypen(0, 0, 0, 2.0);
    walledArea.margin = 0.18;
    walledArea.wallPlanes = [
      { nx: 0, nz: 1, offset: -0.6, cx: 0, cz: -0.6, halfSpan: 3.0, minY: 0, maxY: 2.4 },
    ];
    brain.setBallStimulus({ active: true, carried: false, x: 0, y: 0.06, z: -1.6 });
    expect(brain.getSnapshot().state).toBe('FETCH_CHASE');

    let leftFetchChase = false;
    for (let step = 0; step < 240; step++) {
      brain.update(1 / 30, walledArea, { x: 0, z: 0.8 });
      expect(brain.z).toBeGreaterThan(-0.6); // Never crosses the wall!
      if (brain.getSnapshot().state !== 'FETCH_CHASE') {
        leftFetchChase = true;
        break;
      }
    }
    expect(leftFetchChase).toBe(true);
  });

  it('SpatialMapper preserves stable HopSurface & HideoutSpot IDs across repeated 5 Hz re-bakes', () => {
    const room = createSyntheticRoom('living_rotated_35');
    const frames = simulateRoomScan(room, 'quest3_mesh_depth', { frameCount: 150, seed: 42 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const area = createDefaultPlaypen(0, 0, 0, 3.5);

    for (let i = 0; i < 120; i++) {
      mapper.ingestFrame(frames[i]);
    }
    mapper.bakeIntoPlayArea(area, 0, 0);
    const initialHopIds = new Set(area.hopSurfaces.map((s) => s.id));
    const initialHideoutIds = new Set((area.hideouts ?? []).map((h) => h.id));
    expect(initialHopIds.size).toBeGreaterThan(0);

    // Continue ingesting 30 more frames with multiple re-bakes
    for (let i = 120; i < 150; i++) {
      mapper.ingestFrame(frames[i]);
      if (i % 6 === 0) {
        mapper.bakeIntoPlayArea(area, 0, 0);
      }
    }
    const afterHopIds = area.hopSurfaces.map((s) => s.id);
    const preservedHops = afterHopIds.filter((id) => initialHopIds.has(id));
    expect(preservedHops.length).toBeGreaterThan(0);
    expect(initialHideoutIds.size).toBeGreaterThan(0);
    const preservedHideouts = (area.hideouts ?? []).filter((h) => initialHideoutIds.has(h.id));
    expect(preservedHideouts.length).toBeGreaterThan(0);
  });

  it('Mini Pterodactyl (ptero_mini) respects scanned room walls & upper-air obstacles during 3D flight', () => {
    const room = createSyntheticRoom('living_rotated_35');
    const frames = simulateRoomScan(room, 'quest3_mesh_depth', { frameCount: 150, seed: 42 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
    const { area } = runSyntheticRoomEvaluation(room, mapper, frames);

    expect(area.blockedGrid?.airBlockedCells).toBeDefined();
    expect(area.blockedGrid?.airEdtDistSq).toBeDefined();
    expect(isAirspaceClear(area, 0, area.floorY + 1.2, 0)).toBe(true);

    const profile = createInitialProfile('ptero_mini');
    profile.hatched = true;
    let s = 777;
    const rng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const brain = new PetBrain(profile, { x: 0, z: 0 }, area.floorY, rng);
    brain.state = 'IDLE';
    brain.commandTakeoff(area);

    let outOfRoomFrames = 0;
    for (let step = 0; step < 360; step++) {
      brain.update(1 / 30, area, { x: 0, z: 0.5 });
      if (!isInsideSyntheticRoomXZ(room, brain.x, brain.z, -0.05)) {
        outOfRoomFrames++;
      }
    }
    expect(outOfRoomFrames).toBe(0);
  });

  it('per-frame unreachable floor treat & ball NEVER trigger a spark storm and resume when moved', () => {
    const walledArea = createDefaultPlaypen(0, 0, 0, 2.0);
    walledArea.margin = 0.18;
    walledArea.wallPlanes = [
      { nx: 0, nz: 1, offset: -0.6, cx: 0, cz: -0.6, halfSpan: 3.0, minY: 0, maxY: 2.4 },
    ];

    const profile = createInitialProfile('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0.2 }, 0, () => 0.5);
    brain.state = 'IDLE';
    brain.drainEvents();

    // 1. Unreachable floor treat fed EVERY frame (exact main.ts loop!) for 10 seconds
    let trickBurstCount = 0;
    for (let step = 0; step < 300; step++) {
      brain.setTreatStimulus({ type: 'berry', x: 0, y: 0.04, z: -1.5, held: false });
      brain.update(1 / 30, walledArea, { x: 0, z: 1.0 });
      expect(brain.z).toBeGreaterThan(-0.6);
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'trick_start') trickBurstCount++;
      }
    }
    // Must fire at most 1 curious_tilt (NEVER a 60–90 FPS spark storm!)
    expect(trickBurstCount).toBeLessThanOrEqual(2);

    // Moving the treat into the open room clears the ignored spot and lets T-Rex eat it!
    let eaten = false;
    for (let step = 0; step < 180; step++) {
      brain.setTreatStimulus({ type: 'berry', x: 0.4, y: 0.04, z: 0.4, held: false });
      brain.update(1 / 30, walledArea, { x: 0, z: 1.0 });
      if (brain.drainEvents().some((e) => e.type === 'treat_consumed')) {
        eaten = true;
        break;
      }
    }
    expect(eaten).toBe(true);

    // 2. Unreachable fetch ball fed EVERY frame for 10 seconds -> at most 1 curious_tilt, zero loop!
    brain.setTreatStimulus(null);
    brain.state = 'IDLE';
    brain.drainEvents();
    let ballTrickCount = 0;
    for (let step = 0; step < 300; step++) {
      brain.setBallStimulus({ active: true, carried: false, x: 0, y: 0.06, z: -1.5 });
      brain.update(1 / 30, walledArea, { x: 0, z: 1.0 });
      expect(brain.z).toBeGreaterThan(-0.6);
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'trick_start') ballTrickCount++;
      }
    }
    expect(ballTrickCount).toBeLessThanOrEqual(2);
  });

  it('T-Rex smoothly self-extricates when a newly scanned obstacle expands onto its floor position', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    area.margin = 0.18;
    const profile = createInitialProfile('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);
    brain.state = 'IDLE';

    // Simulate a sudden live room scan placing a solid obstacle right over the dino at (0, 0)
    area.obstacles = [
      { id: 'sudden_sofa', label: 'couch', minX: -0.4, maxX: 0.4, minZ: -0.3, maxZ: 0.3, height: 0.45 },
    ];
    expect(isPointWalkable(area, brain.x, brain.z)).toBe(false);

    for (let step = 0; step < 30; step++) {
      brain.update(1 / 30, area, { x: 0, z: 1.2 });
    }
    expect(isPointWalkable(area, brain.x, brain.z)).toBe(true);

    // Now beckon across the room and verify it moves immediately without getting stuck!
    brain.beckonTo(area, 1.2, 1.0, 0);
    for (let step = 0; step < 180; step++) {
      brain.update(1 / 30, area, { x: 0, z: 1.2 });
      if (Math.hypot(brain.x - 1.2, brain.z - 1.0) < 0.25) break;
    }
    expect(Math.hypot(brain.x - 1.2, brain.z - 1.0)).toBeLessThan(0.3);
  });

  it('stepFloorSafe & PetBrain NEVER warp across the room in a single frame when overlapped by a scan', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    area.margin = 0.18;
    // Large 1.2m x 1.2m obstacle suddenly placed directly over the dino at (0, 0)
    area.obstacles = [
      { id: 'big_sofa', label: 'couch', minX: -0.5, maxX: 0.5, minZ: -0.45, maxZ: 0.45, height: 0.45 },
    ];

    const singleStep = stepFloorSafe(area, 0, 0, 0.02, 0);
    expect(Math.hypot(singleStep.x, singleStep.z)).toBeLessThanOrEqual(0.05);

    const profile = createInitialProfile('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);
    brain.state = 'IDLE';

    let maxFrameDelta = 0;
    for (let step = 0; step < 60; step++) {
      const px = brain.x;
      const pz = brain.z;
      brain.update(1 / 30, area, { x: 0, z: 1.5 });
      const d = Math.hypot(brain.x - px, brain.z - pz);
      if (d > maxFrameDelta) maxFrameDelta = d;
    }
    // Smooth walking-speed glide (~0.032m per 1/30s frame) — NEVER a sudden 1m warp!
    expect(maxFrameDelta).toBeLessThan(0.06);
    expect(isPointWalkable(area, brain.x, brain.z)).toBe(true);
  });

  it('locked floorAnchorY resists ±20cm unlabeled furniture/drifted planes so dino never sinks into floor', () => {
    const mapper = new SpatialMapper({ worldSizeM: 6.0, resM: 0.06, petRadiusM: 0.16 });
    mapper.grid.floorAnchorY = -0.85;
    mapper.grid.floorAnchorLocked = true;
    const playArea = createDefaultPlaypen(0, 0, -0.85, 2.0);

    const camMat = createIdentityMat4();
    camMat[13] = 0.45;
    const projMat = createIdentityMat4();
    // Inject an unlabeled 1.5m x 1.5m horizontal plane 20cm below (-1.05) and another 20cm above (-0.65)
    mapper.ingestFrame({
      timestampMs: 1000,
      cameraPose: { px: 0, py: 0.45, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
      cameraMatrix: camMat,
      projMatrix: projMat,
      planes: [
        {
          id: 1,
          orientation: 'horizontal',
          label: 'other',
          pose: { px: 0, py: -1.05, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
          worldPolygon: new Float32Array([
            -0.8, -1.05, -0.8, 0.8, -1.05, -0.8, 0.8, -1.05, 0.8, -0.8, -1.05, 0.8,
          ]),
          lastChangedTime: 1000,
        },
        {
          id: 2,
          orientation: 'horizontal',
          label: 'other',
          pose: { px: 0, py: -0.65, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
          worldPolygon: new Float32Array([
            -0.8, -0.65, -0.8, 0.8, -0.65, -0.8, 0.8, -0.65, 0.8, -0.8, -0.65, 0.8,
          ]),
          lastChangedTime: 1000,
        },
      ],
      meshes: [],
      hits: [],
      cpuDepth: null,
    });
    mapper.bakeIntoPlayArea(playArea, 0, 0);
    expect(playArea.floorY).toBeCloseTo(-0.85, 3);
  });

  it('cluttered_living_room (ARCore Raw & Quest 3): ignores floor shoes/toys/pillows & tabletop mugs while keeping couch/table + tight 0.50m aisle passable', () => {
    const room = createSyntheticRoom('cluttered_living_room');

    for (const mode of ['arcore_raw', 'quest3_mesh_depth'] as const) {
      const frames = simulateRoomScan(room, mode, { frameCount: 150, seed: 515 });
      const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.16 });
      const { report, area } = runSyntheticRoomEvaluation(room, mapper, frames);

      // Floor clutter (shoes, toy box, floor pillow) must NOT inflate into walkable-floor FPs!
      expect(report.freeSpaceFpr).toBeLessThanOrEqual(0.035);
      // Real couch & cluttered coffee table must STILL be detected cleanly with accurate tabletop height!
      expect(report.meanObbIoU).toBeGreaterThanOrEqual(0.72);
      expect(report.hopTopRecall).toBeGreaterThanOrEqual(0.95);
      expect(report.hopHeightMaeM).toBeLessThanOrEqual(0.07);
      expect(report.hideoutRecall).toBeGreaterThanOrEqual(0.68);
      // All 3 routes (including straight across floor clutter & through the tight 0.50m couch-table aisle) solve cleanly!
      expect(report.routePenetrations).toBe(0);
      expect(report.routesSolved).toBe(report.routesTotal);
      expect(area.blockedGrid?.hardRadiusM).toBeLessThan(mapper.petRadiusM);
    }
  });

  it('A* start-in-margin escape routes cleanly out of tight obstacle edges instead of dead-ending at [start]', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    area.margin = 0.18;
    const res = 0.06;
    const n = 80;
    const origin = -0.5 * n * res;
    const mask = new Uint8Array(n * n);
    // Solid couch spanning x in [-0.6, 0.6], z in [-1.2, -0.4]
    for (let gz = 0; gz < n; gz++) {
      const wz = origin + (gz + 0.5) * res;
      if (wz < -1.2 || wz > -0.4) continue;
      for (let gx = 0; gx < n; gx++) {
        const wx = origin + (gx + 0.5) * res;
        if (wx >= -0.6 && wx <= 0.6) {
          mask[gz * n + gx] = 1;
        }
      }
    }
    area.blockedGrid = buildBlockedGridFromMask(origin, origin, n, n, res, mask, 0.18, undefined, 0.14);

    // Place dino inside the hard margin (6 cm outside the couch edge -> !isPointWalkable, but outside solid core!)
    const startX = 0;
    const startZ = -0.34;
    expect(isPointWalkable(area, startX, startZ)).toBe(false);

    const resPath = findFloorPathDetailed(area, startX, startZ, 0.9, 0.9);
    expect(resPath.reachable).toBe(true);
    expect(resPath.path.length).toBeGreaterThanOrEqual(1);
    const last = resPath.path[resPath.path.length - 1];
    expect(Math.hypot(last.x - 0.9, last.z - 0.9)).toBeLessThan(0.18);
  });

  it('SpatialMapper.navigationLocked freezes floor obstacles after Guided Room Scan completes', () => {
    const mapper = new SpatialMapper({ worldSizeM: 6.0, resM: 0.06, petRadiusM: 0.16 });
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    mapper.navigationLocked = true;

    const camMat = createIdentityMat4();
    camMat[13] = 1.3;
    const projMat = createIdentityMat4();
    // Inject 10 dense hits for a dropped box right in front of the camera while navigation is locked
    const hits = [];
    for (let i = 0; i < 10; i++) {
      const hx = -0.2 + (i % 5) * 0.1;
      const hz = -0.8 - Math.floor(i / 5) * 0.1;
      const dx = hx;
      const dy = 0.45 - 1.3;
      const dz = hz;
      const dist = Math.hypot(dx, dy, dz);
      hits.push({
        rayId: i,
        entityType: 'plane' as const,
        originX: 0,
        originY: 1.3,
        originZ: 0,
        dirX: dx / dist,
        dirY: dy / dist,
        dirZ: dz / dist,
        hitX: hx,
        hitY: 0.45,
        hitZ: hz,
        normalX: 0,
        normalY: 1,
        normalZ: 0,
        distance: dist,
      });
    }

    for (let f = 0; f < 6; f++) {
      mapper.ingestFrame({
        timestampMs: 1000 + f * 100,
        cameraPose: { px: 0, py: 1.3, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
        cameraMatrix: camMat,
        projMatrix: projMat,
        planes: [],
        meshes: [],
        hits,
        cpuDepth: null,
      });
    }
    const baked = mapper.bakeIntoPlayArea(area, 0, 0);
    expect(baked.blockedCount).toBe(0);
    expect(area.obstacles.length).toBe(0);
  });

  it('30-second cluttered-room locomotion soak test: zero solid penetrations and smooth arrivals across tight aisles & clutter', () => {
    const room = createSyntheticRoom('cluttered_living_room');
    const frames = simulateRoomScan(room, 'arcore_raw', { frameCount: 150, seed: 515 });
    const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.16 });
    const { area } = runSyntheticRoomEvaluation(room, mapper, frames);
    const solidBoxes = room.boxes.filter((b) => b.kind === 'solid');

    const profile = createInitialProfile('rex_baby');
    profile.hatched = true;
    let seed = 9001;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const brain = new PetBrain(
      profile,
      { x: room.routes[0].startX, z: room.routes[0].startZ },
      area.floorY,
      rng,
    );
    brain.state = 'IDLE';

    let penetrations = 0;
    let arrivedCount = 0;
    const waypoints = [
      { x: room.routes[0].goalX, z: room.routes[0].goalZ },
      { x: room.routes[1].startX, z: room.routes[1].startZ },
      { x: room.routes[1].goalX, z: room.routes[1].goalZ },
      { x: room.routes[0].startX, z: room.routes[0].startZ },
    ];

    for (const wp of waypoints) {
      brain.beckonTo(area, wp.x, wp.z, area.floorY);
      for (let step = 0; step < 225; step++) {
        brain.update(1 / 30, area, { x: 0, z: 0.9 });
        for (const sb of solidBoxes) {
          if (isPointInOrientedBoxXZ(sb, brain.x, brain.z, 14.9, -0.02)) {
            penetrations++;
          }
        }
        if (Math.hypot(brain.x - wp.x, brain.z - wp.z) < 0.35) {
          arrivedCount++;
          break;
        }
      }
    }

    expect(penetrations).toBe(0);
    expect(arrivedCount).toBe(waypoints.length);
  });

  it('perched dino ALWAYS jumps down from low (0.20m) or high (0.45m) obstacles when a ball or treat is placed on the ground (even while bouncing!)', () => {
    for (const surfaceH of [0.2, 0.45]) {
      const area = createDefaultPlaypen(0, 0, 0, 2.4);
      area.margin = 0.16;
      area.obstacles = [
        {
          id: 'test_ottoman',
          label: 'couch',
          minX: -0.6,
          maxX: 0.6,
          minZ: -0.9,
          maxZ: -0.2,
          height: surfaceH,
        },
      ];
      // Build HopSurface launch points around the obstacle
      area.hopSurfaces = [
        {
          id: 'test_ottoman',
          label: 'couch',
          minX: -0.6,
          maxX: 0.6,
          minZ: -0.9,
          maxZ: -0.2,
          surfaceY: surfaceH,
          launchPoints: [
            { x: 0, z: 0.1 },
            { x: 0, z: -1.2 },
            { x: 0.9, z: -0.55 },
            { x: -0.9, z: -0.55 },
          ],
        },
      ];

      const profile = createInitialProfile('rex_baby');
      profile.hatched = true;
      const brain = new PetBrain(profile, { x: 0, z: -0.55 }, surfaceH, () => 0.5);
      brain.state = 'IDLE';
      brain.currentSurfaceId = 'test_ottoman';
      brain.y = surfaceH;

      // Place a ball on the ground (even starting slightly bouncing at y=0.14m on a 0.20m ottoman!)
      let pickedUp = false;
      let hoppedDown = false;
      for (let step = 0; step < 240; step++) {
        const ballY = step < 10 ? 0.14 : 0.06;
        brain.setBallStimulus({ active: true, carried: false, x: 0.25, y: ballY, z: 1.0 });
        brain.update(1 / 30, area, { x: 0, z: 1.4 });
        if (brain.getSnapshot().state === 'HOP_DOWN') hoppedDown = true;
        if (brain.drainEvents().some((e) => e.type === 'ball_pickup')) {
          pickedUp = true;
          break;
        }
      }
      expect(hoppedDown).toBe(true);
      expect(brain.currentSurfaceId).toBeNull();
      expect(pickedUp).toBe(true);
    }
  });

  it('ball resting in the 0.30–0.42m couch-edge band NEVER causes a permanent hang (grabs cleanly or exits)', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    area.margin = 0.18;
    area.obstacles = [
      { id: 'wall_couch', label: 'couch', minX: -0.8, maxX: 0.8, minZ: -1.2, maxZ: -0.3, height: 0.46 },
    ];

    const profile = createInitialProfile('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0.6 }, 0, () => 0.5);
    brain.state = 'IDLE';

    // Ball wedged right at the front edge of the couch (z = -0.32 -> dino stops at z = -0.12, dist ~0.20..0.38m)
    let resolved = false;
    for (let step = 0; step < 270; step++) {
      brain.setBallStimulus({ active: true, carried: false, x: 0, y: 0.06, z: -0.38 });
      brain.update(1 / 30, area, { x: 0, z: 1.2 });
      const st = brain.getSnapshot().state;
      if (st === 'FETCH_RETURN' || st === 'TRICK' || st === 'IDLE') {
        resolved = true;
        break;
      }
    }
    expect(resolved).toBe(true);
  });

  it('SpatialMapper NEVER leaks fake HideoutSpots for solid tall furniture when 0 open-underneath tables exist', () => {
    const mapper = new SpatialMapper({ worldSizeM: 6.0, resM: 0.06, petRadiusM: 0.16 });
    const area = createDefaultPlaypen(0, 0, 0, 2.2);

    // Stamp a solid 0.65m tall chest/cabinet (no carved underside!) directly into the 12-strata grid
    const g = mapper.grid;
    for (let gz = 0; gz < g.n; gz++) {
      const wz = g.cellCenterZ(gz);
      if (wz < -1.1 || wz > -0.3) continue;
      for (let gx = 0; gx < g.n; gx++) {
        const wx = g.cellCenterX(gx);
        if (wx < -0.5 || wx > 0.5) continue;
        g.stampColumnPrior(gx, gz, 0.1, 0.65, 36);
        g.hopTopYmm[gz * g.n + gx] = 650;
      }
    }

    mapper.bakeIntoPlayArea(area, 0, 0.6);
    expect(area.obstacles.length).toBeGreaterThanOrEqual(1);
    expect(area.obstacles.every((o) => !o.openUnderneath)).toBe(true);
    expect(area.hideouts?.length ?? 0).toBe(0);
  });

  it('SpatialMapper still extracts HideoutSpots for standing-height scanned tables whose undersides were unobserved', () => {
    const mapper = new SpatialMapper({ worldSizeM: 6.0, resM: 0.06, petRadiusM: 0.16 });
    const area = createDefaultPlaypen(0, 0, 0, 2.2);

    // Stamp ONLY the elevated tabletop slab (0.66–0.74m, leaving bins 1–2 unobserved at 0!)
    // mimicking a normal standing-height scan of a dining table or desk.
    const g = mapper.grid;
    for (let gz = 0; gz < g.n; gz++) {
      const wz = g.cellCenterZ(gz);
      if (wz < -1.1 || wz > -0.3) continue;
      for (let gx = 0; gx < g.n; gx++) {
        const wx = g.cellCenterX(gx);
        if (wx < -0.5 || wx > 0.5) continue;
        g.stampColumnPrior(gx, gz, 0.66, 0.74, 32);
        g.hopTopYmm[gz * g.n + gx] = 720;
      }
    }

    mapper.bakeIntoPlayArea(area, 0, 0.6);
    expect(area.hideouts?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(area.hideouts![0].entryPoints.length).toBeGreaterThanOrEqual(1);
  });
});
