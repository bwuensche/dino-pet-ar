import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  createDefaultPlaypen,
  type HideoutSpot,
  type RectObstacle,
} from '../../../src/core/navigation/roomGraph.ts';
import {
  buildSavedRoomScan,
  mergeSavedScanWithLive,
  transformSavedScanObstacles,
  type SavedRoomScan,
} from '../../../src/core/persistence/roomScanStore.ts';
import {
  buildPlaypenFallbackWallClings,
  collectOcclusionSlabs,
  evaluateReticleHit,
  findLowestHandheldFloorY,
  pickBestQuestFloorPlane,
  RETICLE_FLICKER_GRACE_MS,
  ReticleStabilityFilter,
  scoreQuestFloorPlane,
  shouldIncludeOcclusionSlab,
  SOLID_OCCLUSION_LABELS,
  type CoveredCenterXZ,
  type OcclusionSlabSpec,
  type QuestFloorPlaneCandidate,
} from '../../../src/core/spatial/spatialPolicy.ts';
import {
  matrix4ToPose,
  type RigidPose,
  type SpatialPlaneSample,
} from '../../../src/core/spatial/sensorFrame.ts';
import {
  extractXrPlanePolygon,
  syncDetectedXrPlanes,
  XrSpatialFrameCollector,
  type PlaneEntry,
  type SharedSpatialRegistry,
  type XRDetectedPlane,
} from '../../../src/xr/spatial/xrSpatialFrameCollector.ts';
import { SpatialMapper } from '../../../src/core/spatial/spatialMapper.ts';
import { SpatialTraceRecorder } from '../../../src/xr/spatial/traceRecorder.ts';
import { RoomWorld } from '../../../src/xr/spatial/roomWorld.ts';

function makePlane(overrides: Partial<QuestFloorPlaneCandidate> = {}): QuestFloorPlaneCandidate {
  return {
    orientation: 'horizontal',
    label: 'floor',
    minX: -2,
    maxX: 2,
    minY: 0,
    maxY: 0.02,
    minZ: -2,
    maxZ: 2,
    ...overrides,
  };
}

describe('Quest 3 & Handheld Floor-Plane Scoring (src/core/spatial/spatialPolicy.ts)', () => {
  it('scores valid horizontal floor planes by area + 1000 nest containment bonus (with 15 cm pad)', () => {
    const p = makePlane({ minX: -1, maxX: 1, minZ: -1.5, maxZ: 1.5 }); // area = 2 * 3 = 6
    expect(scoreQuestFloorPlane(p, 0, 0)).toBeCloseTo(1006, 6);
    // Right inside the 0.15 m containment pad
    expect(scoreQuestFloorPlane(p, 1.14, 0)).toBeCloseTo(1006, 6);
    // Outside pad -> area only
    expect(scoreQuestFloorPlane(p, 1.2, 0)).toBeCloseTo(6, 6);
  });

  it('picks the nest-containing floor deterministically regardless of iteration order, even over a larger hallway floor', () => {
    const livingRoom = makePlane({ minX: -1.5, maxX: 1.5, minZ: -1.5, maxZ: 1.5, minY: 0.0, maxY: 0.01 });
    const hugeHallway = makePlane({ minX: 2.0, maxX: 10.0, minZ: -5.0, maxZ: 5.0, minY: -0.05, maxY: -0.04 });

    expect(pickBestQuestFloorPlane([livingRoom, hugeHallway], 0.2, -0.3)).toBe(livingRoom);
    expect(pickBestQuestFloorPlane([hugeHallway, livingRoom], 0.2, -0.3)).toBe(livingRoom);

    // When neither covers the nest, falls back deterministically to largest area
    expect(pickBestQuestFloorPlane([livingRoom, hugeHallway], -8, -8)).toBe(hugeHallway);
  });

  it('rejects vertical planes, non-floor labels, ceiling/out-of-band heights, thick boxes, and NaN/Infinity bounds', () => {
    expect(scoreQuestFloorPlane(makePlane({ orientation: 'vertical' }), 0, 0)).toBe(-Infinity);
    expect(scoreQuestFloorPlane(makePlane({ label: 'table' }), 0, 0)).toBe(-Infinity);
    expect(scoreQuestFloorPlane(makePlane({ label: 'ceiling' }), 0, 0)).toBe(-Infinity);
    expect(scoreQuestFloorPlane(makePlane({ minY: 2.3, maxY: 2.35 }), 0, 0)).toBe(-Infinity);
    expect(scoreQuestFloorPlane(makePlane({ minY: -3.2, maxY: -3.1 }), 0, 0)).toBe(-Infinity);
    expect(scoreQuestFloorPlane(makePlane({ minY: 0.0, maxY: 0.6 }), 0, 0)).toBe(-Infinity);
    expect(scoreQuestFloorPlane(makePlane({ minX: 2, maxX: -2 }), 0, 0)).toBe(-Infinity);
    expect(scoreQuestFloorPlane(makePlane({ minX: Number.NaN }), 0, 0)).toBe(-Infinity);
    expect(scoreQuestFloorPlane(makePlane({ maxZ: Number.POSITIVE_INFINITY }), 0, 0)).toBe(-Infinity);

    // Non-finite nest coordinates must NOT poison the score with NaN
    const scoreWithNanNest = scoreQuestFloorPlane(
      makePlane({ minX: -1, maxX: 1, minZ: -1, maxZ: 1 }),
      Number.NaN,
      0,
    );
    expect(scoreWithNanNest).toBeCloseTo(4, 6);
  });

  it('finds the lowest valid handheld horizontal floor plane while skipping tiny clutter and NaN entries', () => {
    const candidates: QuestFloorPlaneCandidate[] = [
      makePlane({ label: 'other', minX: -0.1, maxX: 0.1, minZ: -0.1, maxZ: 0.1, minY: -0.4, maxY: -0.4 }), // too small (0.04 m^2)
      makePlane({ label: 'other', minX: -1, maxX: 1, minZ: -1, maxZ: 1, minY: 0.35, maxY: 0.35 }), // table top
      makePlane({ label: 'other', minX: -1, maxX: 1, minZ: -1, maxZ: 1, minY: -0.04, maxY: -0.02 }), // real floor (mid -0.03)
      makePlane({ label: 'other', minX: Number.NaN, maxX: 1, minZ: -1, maxZ: 1, minY: -0.5, maxY: -0.5 }),
      makePlane({ orientation: 'vertical', label: 'other', minY: -1.0, maxY: -0.9 }),
    ];
    expect(findLowestHandheldFloorY(candidates)).toBeCloseTo(-0.03, 6);
    expect(findLowestHandheldFloorY([])).toBeNull();
  });
});

describe('Reticle Horizontal-Normal Filter & 900 ms Flicker Grace', () => {
  const cam = { x: 0, y: 1.5, z: 0 };

  it('classifies flat floors as primary, moderately tilted or unknown normals as fallback, and walls/ceilings/bad ranges as reject', () => {
    expect(evaluateReticleHit({ x: 0, y: 0, z: -1.2, normalY: 0.98 }, cam)).toBe('primary');
    expect(evaluateReticleHit({ x: 0, y: 0, z: -1.2, normalY: 0.72 }, cam)).toBe('primary');
    expect(evaluateReticleHit({ x: 0, y: 0, z: -1.2, normalY: 0.5 }, cam)).toBe('fallback');
    expect(evaluateReticleHit({ x: 0, y: 0, z: -1.2, normalY: Number.NaN }, cam)).toBe('fallback');

    // Vertical wall & downward-facing ceiling rejected
    expect(evaluateReticleHit({ x: 0, y: 0.5, z: -1.2, normalY: 0.1 }, cam)).toBe('reject');
    expect(evaluateReticleHit({ x: 0, y: 0.5, z: -1.2, normalY: -0.95 }, cam)).toBe('reject');

    // Above-eye hit (y > cam.y - 0.12 = 1.38) rejected even with upward normal
    expect(evaluateReticleHit({ x: 0, y: 1.45, z: -1.2, normalY: 1.0 }, cam)).toBe('reject');

    // Out-of-range hits (< 0.22 m or > 5.5 m) rejected
    expect(evaluateReticleHit({ x: 0, y: 1.35, z: -0.1, normalY: 1.0 }, cam)).toBe('reject');
    expect(evaluateReticleHit({ x: 0, y: 0, z: -6.2, normalY: 1.0 }, cam)).toBe('reject');

    // NaN / Infinity coordinates rejected
    expect(evaluateReticleHit({ x: Number.NaN, y: 0, z: -1.2, normalY: 1.0 }, cam)).toBe('reject');
    expect(evaluateReticleHit({ x: 0, y: Number.POSITIVE_INFINITY, z: -1.2, normalY: 1.0 }, cam)).toBe(
      'reject',
    );
  });

  it('holds the last valid reticle pose for exactly 900 ms after a missed frame and expires cleanly after', () => {
    const filter = new ReticleStabilityFilter(RETICLE_FLICKER_GRACE_MS);
    const out = { x: 0, y: 0, z: 0 };

    expect(filter.resolvePosition(1000, out)).toBe(false);

    expect(filter.recordValidHit(0.4, 0.02, -1.1, 1000)).toBe(true);
    expect(filter.isLiveValid()).toBe(true);
    expect(filter.resolvePosition(1000, out)).toBe(true);
    expect(out).toEqual({ x: 0.4, y: 0.02, z: -1.1 });

    // Single-frame hit loss -> held within 900 ms grace window
    filter.markMissed();
    expect(filter.isLiveValid()).toBe(false);
    expect(filter.resolvePosition(1450, out)).toBe(true);
    expect(out).toEqual({ x: 0.4, y: 0.02, z: -1.1 });
    expect(filter.resolvePosition(1900, out)).toBe(true);

    // Past 900 ms grace -> expires cleanly
    expect(filter.resolvePosition(1901, out)).toBe(false);

    // Non-finite inputs must never poison cached coordinates
    expect(filter.recordValidHit(0.2, 0.05, -0.8, 2000)).toBe(true);
    expect(filter.recordValidHit(Number.NaN, 0, -0.8, 2100)).toBe(false);
    expect(filter.resolvePosition(2200, out)).toBe(true);
    expect(out).toEqual({ x: 0.2, y: 0.05, z: -0.8 });
    expect(filter.resolvePosition(Number.NaN, out)).toBe(false);

    // Explicit reset wipes grace cache immediately
    filter.reset();
    expect(filter.resolvePosition(2200, out)).toBe(false);
  });
});

describe('Tabletop & Solid-Furniture Occlusion Slab Exclusion Rules', () => {
  it('enforces hideout height, nest/dino exclusion radii, clutter thresholds, and NaN safety', () => {
    const validHideout: HideoutSpot = {
      id: 'h1',
      label: 'table',
      minX: -1.8,
      maxX: -0.8,
      minZ: -1.6,
      maxZ: -0.8,
      ceilingY: 0.45,
      hideX: -1.3,
      hideZ: -1.2,
      entryPoints: [],
      obb: { cx: -1.3, cz: -1.2, hx: 0.5, hz: 0.4, yaw: 0, area: 0.8, fillRatio: 0.9 },
    };
    expect(
      shouldIncludeOcclusionSlab({ kind: 'hideout', hideout: validHideout, floorY: 0, nestX: 0, nestZ: 0 }),
    ).toBe(true);
    // Too low (< floorY + 0.27)
    expect(
      shouldIncludeOcclusionSlab({
        kind: 'hideout',
        hideout: { ...validHideout, ceilingY: 0.24 },
        floorY: 0,
        nestX: 0,
        nestZ: 0,
      }),
    ).toBe(false);
    // Overlaps nest within 0.28 m pad
    expect(
      shouldIncludeOcclusionSlab({
        kind: 'hideout',
        hideout: validHideout,
        floorY: 0,
        nestX: -1.0,
        nestZ: -1.1,
      }),
    ).toBe(false);
    // NaN ceiling rejected
    expect(
      shouldIncludeOcclusionSlab({
        kind: 'hideout',
        hideout: { ...validHideout, ceilingY: Number.NaN },
        floorY: 0,
        nestX: 0,
        nestZ: 0,
      }),
    ).toBe(false);

    const solidCouch: RectObstacle = {
      id: 'couch',
      minX: 1.0,
      maxX: 2.0,
      minZ: -1.5,
      maxZ: -0.5,
      height: 0.65,
      openUnderneath: false,
      obb: { cx: 1.5, cz: -1.0, hx: 0.5, hz: 0.5, yaw: 0, area: 1.0, fillRatio: 0.9 },
    };
    expect(
      shouldIncludeOcclusionSlab({
        kind: 'solid_furniture',
        obstacle: solidCouch,
        nestX: 0,
        nestZ: 0,
        dinoX: -1,
        dinoZ: 0.5,
        coveredCenters: [],
      }),
    ).toBe(true);
    // Excluded when dino is within 0.42 m of the couch OBB
    expect(
      shouldIncludeOcclusionSlab({
        kind: 'solid_furniture',
        obstacle: solidCouch,
        nestX: 0,
        nestZ: 0,
        dinoX: 0.7,
        dinoZ: -1.0,
        coveredCenters: [],
      }),
    ).toBe(false);
    // Excluded when nest is within 0.40 m of the couch OBB
    expect(
      shouldIncludeOcclusionSlab({
        kind: 'solid_furniture',
        obstacle: solidCouch,
        nestX: 0.75,
        nestZ: -1.0,
        coveredCenters: [],
      }),
    ).toBe(false);
    // Tiny clutter (< 0.36 m^2) or low ripple (< 0.34 m) rejected
    expect(
      shouldIncludeOcclusionSlab({
        kind: 'solid_furniture',
        obstacle: {
          ...solidCouch,
          height: 0.3,
        },
        nestX: 0,
        nestZ: 0,
        coveredCenters: [],
      }),
    ).toBe(false);
    expect(
      shouldIncludeOcclusionSlab({
        kind: 'solid_furniture',
        obstacle: {
          ...solidCouch,
          obb: { cx: 1.5, cz: -1.0, hx: 0.2, hz: 0.2, yaw: 0, area: 0.16, fillRatio: 0.9 },
        },
        nestX: 0,
        nestZ: 0,
        coveredCenters: [],
      }),
    ).toBe(false);
  });

  it('collects slabs per RoomTier without allocating new slab slots on repeated calls', () => {
    const area = createDefaultPlaypen(0, 0, 0, 3.0);
    area.obstacles = [
      {
        id: 'couch',
        minX: 1.0,
        maxX: 2.0,
        minZ: -1.5,
        maxZ: -0.5,
        height: 0.65,
        openUnderneath: false,
        obb: { cx: 1.5, cz: -1.0, hx: 0.5, hz: 0.5, yaw: 0, area: 1.0, fillRatio: 0.9 },
      },
      {
        id: 'open_table',
        minX: -1.8,
        maxX: -0.8,
        minZ: -1.6,
        maxZ: -0.8,
        height: 0.52,
        openUnderneath: true,
        obb: { cx: -1.3, cz: -1.2, hx: 0.5, hz: 0.4, yaw: 0.2, area: 0.8, fillRatio: 0.9 },
      },
    ];
    const slabs: OcclusionSlabSpec[] = [];
    const covered: CoveredCenterXZ[] = [];

    expect(
      collectOcclusionSlabs('desktop_mock_room', area, 0, 0, undefined, undefined, slabs, covered, 32),
    ).toBe(0);
    // Quest 3 (`ar_room_scan`) emits tabletop slabs only (solid furniture uses native Quest meshes gated by SOLID_OCCLUSION_LABELS)
    expect(collectOcclusionSlabs('ar_room_scan', area, 0, 0, undefined, undefined, slabs, covered, 32)).toBe(
      1,
    );
    expect(SOLID_OCCLUSION_LABELS.has('couch')).toBe(true);
    expect(SOLID_OCCLUSION_LABELS.has('global mesh')).toBe(false);

    // Handheld (`ar_playpen`) & `photo_playroom` emit BOTH the open table slab and solid couch prism
    const count1 = collectOcclusionSlabs('ar_playpen', area, 0, 0, -0.2, 0.5, slabs, covered, 32);
    expect(count1).toBe(2);
    const slot0Ref = slabs[0];
    const slot1Ref = slabs[1];

    // Second call reuses the exact same pre-allocated slot objects (zero steady-state GC)
    const count2 = collectOcclusionSlabs('photo_playroom', area, 0, 0, -0.2, 0.5, slabs, covered, 32);
    expect(count2).toBe(2);
    expect(slabs[0]).toBe(slot0Ref);
    expect(slabs[1]).toBe(slot1Ref);
  });
});

describe('Saved-Scan Export, Transform, Dedup & Fallback Wall Clings', () => {
  it('round-trips obstacles, roosts, and real wall clings across rotated nest frames while skipping playpen fallback walls', () => {
    const srcArea = createDefaultPlaypen(1.0, -0.5, 0.1, 2.5);
    srcArea.obstacles = [
      {
        id: 'couch_1',
        label: 'couch',
        minX: 2.0,
        maxX: 3.2,
        minZ: -1.2,
        maxZ: -0.4,
        height: 0.55,
      },
      {
        id: 'table_1',
        label: 'table',
        minX: -0.8,
        maxX: 0.0,
        minZ: -1.6,
        maxZ: -0.8,
        height: 0.5,
      },
      {
        id: 'bad_nan',
        label: 'couch',
        minX: 0,
        maxX: 1,
        minZ: 0,
        maxZ: 1,
        height: Number.NaN,
      },
    ];
    srcArea.highRoosts = [
      {
        id: 'shelf_1',
        label: 'shelf',
        x: 1.0,
        y: 1.6,
        z: -2.0,
        minX: 0.4,
        maxX: 1.6,
        minZ: -2.2,
        maxZ: -1.8,
      },
    ];
    srcArea.wallClings = [
      ...buildPlaypenFallbackWallClings(srcArea),
      {
        id: 'real_wall_1',
        label: 'wall',
        x: 1.0,
        y: 1.5,
        z: -2.4,
        nx: 0,
        nz: 1,
      },
    ];

    const exported = buildSavedRoomScan(
      srcArea,
      [
        { x: 2.5, height: 0.6, z: -0.8 },
        { x: Number.NaN, height: 0.5, z: 0 },
      ],
      1.0,
      0.1,
      -0.5,
      Math.PI / 2,
      '2026-12-13T00:00:00.000Z',
    );
    expect(exported.obstacles).toHaveLength(2);
    expect(exported.highRoosts).toHaveLength(1);
    expect(exported.wallClings).toHaveLength(1);
    expect(exported.wallClings[0].label).toBe('wall');
    expect(exported.depthCells).toHaveLength(1);

    // Re-import at a new world origin/yaw with one live obstacle already covering the couch
    const dstArea = createDefaultPlaypen(0, 0, 0.2, 2.2);
    const liveCouch = transformSavedScanObstacles(exported.obstacles, 0, 0, 0, [], 0, 0)[0];
    dstArea.obstacles.push({ ...liveCouch, id: 'live_couch' });

    mergeSavedScanWithLive(dstArea, exported, 0, 0, 0, 0.2, 0, 0);
    // Couch was deduplicated against live_couch, while table was merged in!
    expect(dstArea.obstacles.length).toBe(2);
    expect(dstArea.obstacles.some((o) => o.id === 'live_couch')).toBe(true);
    expect(dstArea.obstacles.some((o) => o.label === 'table')).toBe(true);
    expect(dstArea.highRoosts).toHaveLength(1);
    expect(dstArea.highRoosts[0].y).toBeCloseTo(1.7, 2);
    expect(dstArea.wallClings).toHaveLength(1);
  });

  it('excludes saved obstacles overlapping the active nest, marks solid labels non-openUnderneath, and handles NaN inputs', () => {
    const scan: SavedRoomScan = {
      schemaVersion: 1,
      savedAtIso: '2026-12-13T00:00:00.000Z',
      halfWidth: 2.4,
      halfDepth: 2.4,
      obstacles: [
        {
          label: 'sofa',
          cornersXZ: [-0.4, -0.4, 0.4, -0.4, 0.4, 0.4, -0.4, 0.4], // overlaps nest at (0,0)
          height: 0.55,
        },
        {
          label: 'cabinet',
          cornersXZ: [1.2, -0.5, 2.0, -0.5, 2.0, 0.5, 1.2, 0.5], // valid solid cabinet
          height: 0.9,
        },
        {
          label: 'tiny',
          cornersXZ: [1.0, 1.0, 1.1, 1.0, 1.1, 1.1, 1.0, 1.1], // < 0.16 m
          height: 0.4,
        },
      ],
      highRoosts: [],
      wallClings: [],
      depthCells: [],
    };

    const result = transformSavedScanObstacles(scan.obstacles, 0, 0, 0, [], 0, 0);
    expect(result).toHaveLength(1);
    expect(result[0].label).toBe('cabinet');
    expect(result[0].openUnderneath).toBe(false);

    // NaN base transform returns empty without throwing
    expect(transformSavedScanObstacles(scan.obstacles, Number.NaN, 0, 0, [], 0, 0)).toEqual([]);
  });
});

describe('Shared extractXrPlanePolygon & RoomWorld lifecycle', () => {
  it('transforms XRDetectedPlane polygons into world space while reusing target Box3 in place', () => {
    const xrPlane: XRDetectedPlane = {
      planeSpace: {} as XRSpace,
      orientation: 'horizontal',
      semanticLabel: 'floor',
      lastChangedTime: 10,
      polygon: [
        { x: -1, y: 0, z: -1, w: 1 } as DOMPointReadOnly,
        { x: 1, y: 0, z: -1, w: 1 } as DOMPointReadOnly,
        { x: 1, y: 0, z: 1, w: 1 } as DOMPointReadOnly,
        { x: -1, y: 0, z: 1, w: 1 } as DOMPointReadOnly,
      ],
    };
    const mat = new THREE.Matrix4().makeTranslation(2, 0.5, -3);
    const pose = {
      transform: { matrix: new Float32Array(mat.elements) },
    } as unknown as XRPose;

    const reusableBox = new THREE.Box3();
    const scratchMat = new THREE.Matrix4();
    const scratchVec = new THREE.Vector3();
    const poly = extractXrPlanePolygon(xrPlane, pose, reusableBox, scratchMat, scratchVec);

    expect(poly.length).toBe(12);
    expect(reusableBox.min.x).toBeCloseTo(1, 5);
    expect(reusableBox.max.x).toBeCloseTo(3, 5);
    expect(reusableBox.min.y).toBeCloseTo(0.5, 5);
    expect(reusableBox.min.z).toBeCloseTo(-4, 5);
    expect(reusableBox.max.z).toBeCloseTo(-2, 5);

    // Zero-GC matrix4ToPose(m, out) writes in place
    const poseOut: RigidPose = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
    expect(matrix4ToPose(mat.elements, poseOut)).toBe(poseOut);
    expect(poseOut.px).toBeCloseTo(2, 5);
    expect(poseOut.py).toBeCloseTo(0.5, 5);
    expect(poseOut.pz).toBeCloseTo(-3, 5);

    // Shared syncDetectedXrPlanes handles additions and subsumption removals into scratch arrays
    let nextId = 1;
    const registry: SharedSpatialRegistry = {
      xrPlaneEntries: new Map<XRDetectedPlane, PlaneEntry>(),
      xrPlaneIds: new Map<XRDetectedPlane, number>(),
      allocEntityId: () => nextId++,
    };
    const fakeFrame = { getPose: () => pose } as unknown as XRFrame;
    const fakeRef = {} as XRReferenceSpace;
    const outPlanes: SpatialPlaneSample[] = [];
    const outRemoved: number[] = [];
    expect(
      syncDetectedXrPlanes(
        registry,
        new Set([xrPlane]),
        fakeFrame,
        fakeRef,
        scratchMat,
        scratchVec,
        outPlanes,
        outRemoved,
      ),
    ).toBe(true);
    expect(outPlanes).toHaveLength(1);
    expect(outRemoved).toHaveLength(0);

    outPlanes.length = 0;
    expect(
      syncDetectedXrPlanes(
        registry,
        new Set(),
        fakeFrame,
        fakeRef,
        scratchMat,
        scratchVec,
        outPlanes,
        outRemoved,
      ),
    ).toBe(true);
    expect(outRemoved).toEqual([1]);
  });

  it('disposes RoomWorld GPU geometries, materials, and InstancedMesh buffers cleanly', () => {
    const scene = new THREE.Scene();
    const room = new RoomWorld(scene);
    const floorGeoSpy = vi.spyOn(room.floorHitPlane.geometry, 'dispose');
    const reticleGeoSpy = vi.spyOn(room.reticle.geometry, 'dispose');

    // Zero-GC raycast target scratch array reuse
    const surf1 = room.getSurfaceRaycastTargets();
    const surf2 = room.getSurfaceRaycastTargets();
    expect(surf2).toBe(surf1);
    const air1 = room.getAerialRaycastTargets();
    const air2 = room.getAerialRaycastTargets();
    expect(air2).toBe(air1);

    room.setManualReticlePosition(0.5, 0.01, -0.9, true);
    expect(room.reticle.visible).toBe(true);
    const out = new THREE.Vector3();
    expect(room.getReticlePosition(out)).toBe(true);
    expect(out.x).toBeCloseTo(0.5, 5);

    // NaN manual reticle coordinates must hide the reticle rather than poisoning matrix
    room.setManualReticlePosition(Number.NaN, 0.01, -0.9, true);
    expect(room.reticle.visible).toBe(false);
    expect(Number.isFinite(room.reticle.matrix.elements[12])).toBe(true);

    room.dispose();
    expect(floorGeoSpy).toHaveBeenCalledTimes(1);
    expect(reticleGeoSpy).toHaveBeenCalledTimes(1);
  });

  it('collects XR spatial frames via shared XrSpatialFrameCollector and drives RoomWorld debug overlay from StrataOccupancyGrid', () => {
    const mapper = new SpatialMapper({ worldSizeM: 10.0, resM: 0.06 });
    const recorder = new SpatialTraceRecorder();
    const collector = new XrSpatialFrameCollector(mapper, recorder);

    const viewMat = new THREE.Matrix4().makeTranslation(0, 1.25, 0);
    const projMat = new THREE.Matrix4().makePerspective(-1, 1, 1, -1, 0.1, 10);
    const hitMat = new THREE.Matrix4().makeTranslation(0.4, 0.0, -1.2);
    const fakeHitSource = {} as XRHitTestSource;
    const fakeFrame = {
      getViewerPose: () => ({
        transform: { matrix: new Float32Array(viewMat.elements) },
        views: [{ projectionMatrix: new Float32Array(projMat.elements) }],
      }),
      getHitTestResults: () => [
        {
          getPose: () => ({ transform: { matrix: new Float32Array(hitMat.elements) } }),
        },
      ],
    } as unknown as XRFrame;
    const fakeRef = {} as XRReferenceSpace;

    collector.beginFrame(fakeFrame, fakeRef);
    expect(collector.sampleHitTestRay(fakeFrame, fakeRef, fakeHitSource, 0, 'plane', 0.25)).toBe(true);
    collector.ingestAndRecord({ timestampMs: 100 });
    expect(mapper.getStats().framesIngested).toBe(1);
    expect(mapper.grid.getFloorTileCount()).toBeGreaterThanOrEqual(1);

    // RoomWorld debug overlay renders floor tiles & height pillars directly from spatialMapper.grid
    const scene = new THREE.Scene();
    const room = new RoomWorld(scene);
    room.configureArMode(0, 0, 0);
    room.spatialMapper.grid.stampSavedHeightColumn(1.2, 0.6, -1.0);
    const floorRayDist = Math.hypot(0.5, -1.2, -1.0);
    room.spatialMapper.grid.integrateRay(
      0,
      1.2,
      0,
      0.5 / floorRayDist,
      -1.2 / floorRayDist,
      -1.0 / floorRayDist,
      floorRayDist,
    );
    room.setDebugWireframe(true);

    const instancedChildren = room.debugOverlayGroup.children.filter((c) => c instanceof THREE.InstancedMesh);
    expect(instancedChildren.length).toBeGreaterThanOrEqual(2);
    const stats = room.getHandheldScanStats();
    expect(stats.floorTileCount).toBeGreaterThanOrEqual(1);
    expect(stats.obstacleCount).toBeGreaterThanOrEqual(1);
    expect(stats.hasData).toBe(true);

    room.dispose();
  });

  it('re-ingests static ARCore planes with unchanged lastChangedTime after RoomWorld.clearSavedRoomBaseline()', () => {
    const scene = new THREE.Scene();
    const room = new RoomWorld(scene);
    room.configureArMode(0, 0, 0);

    const viewMat = new THREE.Matrix4().makeTranslation(0, 1.3, 0);
    const projMat = new THREE.Matrix4().makePerspective(-1, 1, 1, -1, 0.1, 10);
    const tablePlaneMat = new THREE.Matrix4().makeTranslation(0, 0.46, -1.4);
    const staticTablePlane: XRDetectedPlane = {
      planeSpace: {} as XRSpace,
      orientation: 'horizontal',
      semanticLabel: 'table',
      lastChangedTime: 1000,
      polygon: [
        { x: -0.6, y: 0, z: -0.4, w: 1 } as DOMPointReadOnly,
        { x: 0.6, y: 0, z: -0.4, w: 1 } as DOMPointReadOnly,
        { x: 0.6, y: 0, z: 0.4, w: 1 } as DOMPointReadOnly,
        { x: -0.6, y: 0, z: 0.4, w: 1 } as DOMPointReadOnly,
      ],
    };
    const detectedPlanes = new Set<XRDetectedPlane>([staticTablePlane]);
    const fakeFrame = {
      session: {},
      detectedPlanes,
      getViewerPose: () => ({
        transform: { matrix: new Float32Array(viewMat.elements) },
        views: [{ projectionMatrix: new Float32Array(projMat.elements) }],
      }),
      getPose: (space: XRSpace) =>
        space === staticTablePlane.planeSpace
          ? { transform: { matrix: new Float32Array(tablePlaneMat.elements) } }
          : null,
    } as unknown as XRFrame;
    const fakeRef = {} as XRReferenceSpace;

    // Frame 1: detect static ARCore table plane
    room.updateHandheldSpatialData(fakeFrame, fakeRef, undefined, undefined, 0, 0, false, true);
    expect(room.spatialMapper.getStats().planesActive).toBe(1);

    // Clear saved room baseline (wipes SpatialMapper + must also clear XrSpatialFrameCollector plane cache)
    room.clearSavedRoomBaseline(0, 0, 0);
    expect(room.spatialMapper.getStats().planesActive).toBe(0);

    // Frame 2: same static ARCore plane with UNCHANGED lastChangedTime must be re-ingested immediately
    room.updateHandheldSpatialData(fakeFrame, fakeRef, undefined, undefined, 0, 0, false, true);
    expect(room.spatialMapper.getStats().planesActive).toBe(1);
    expect(room.getHandheldScanStats().hasData).toBe(true);
    expect(room.playArea.obstacles.length + room.playArea.hopSurfaces.length).toBeGreaterThanOrEqual(1);

    room.dispose();
  });
});
