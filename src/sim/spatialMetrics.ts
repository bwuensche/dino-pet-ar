/**
 * Quantitative spatial QA metrics scorer for the Local Spatial Test Ground and Vitest CI.
 * Evaluates occupancy confusion matrix (Precision, Recall, F1, Free-Space FPR), transient
 * occluder clearance, exact Sutherland-Hodgman OBB IoU, Max Aisle Protrusion, Hoppable Top &
 * Under-Table Hideout Recall + Height MAE, Floor-Y Error, A* Path-Clearance, and CPU timing.
 *
 * Pure TypeScript — zero Three.js or DOM imports.
 */

import { createDefaultPlaypen, findFloorPath, type RoomPlayArea } from '../core/navigation/roomGraph.ts';
import { computeMaxProtrusionOutsideOBB, computeOBBIoU, type OBB2D } from '../core/spatial/obb.ts';
import type { SpatialMapper } from '../core/spatial/spatialMapper.ts';
import {
  getBoxStateAtTime,
  isInsideSyntheticRoomXZ,
  isPointInOrientedBoxXZ,
  type OrientedBox3D,
  type SyntheticRoomSpec,
} from './syntheticRooms.ts';

export interface SpatialBenchmarkReport {
  roomId: string;
  observedCells: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number;
  recall: number;
  f1: number;
  freeSpaceFpr: number;
  transientResidualCells: number;
  meanObbIoU: number;
  maxAisleProtrusionM: number;
  hopTopRecall: number;
  hopHeightMaeM: number;
  hideoutRecall: number;
  hideoutPrecision: number;
  floorYErrorM: number;
  routesTotal: number;
  routesSolved: number;
  routePenetrations: number;
  medianIngestMs: number;
  p99IngestMs: number;
}

function boxToOBB(box: OrientedBox3D, timeSec: number): OBB2D {
  const st = getBoxStateAtTime(box, timeSec);
  return {
    cx: st.cx,
    cz: st.cz,
    hx: box.hx,
    hz: box.hz,
    yaw: box.yaw,
    area: 4 * box.hx * box.hz,
    fillRatio: 1,
  };
}

/**
 * Evaluates a `SpatialMapper` + baked `RoomPlayArea` against ground-truth `room` at `evalTimeSec`.
 */
export function evaluateSpatialAccuracy(
  room: SyntheticRoomSpec,
  mapper: SpatialMapper,
  area: RoomPlayArea,
  evalTimeSec = 14.9,
  ingestTimingsMs: readonly number[] = [],
): SpatialBenchmarkReport {
  const g = mapper.grid;
  const baked = mapper.getLastBakeResult() ?? mapper.bakeIntoPlayArea(area);
  const n = g.n;
  const expectedFloorY =
    room.floorY +
    (room.floorDriftAtSec !== undefined && evalTimeSec >= room.floorDriftAtSec
      ? (room.floorDriftDeltaY ?? 0)
      : 0);

  // Separate ground-truth box categories at final evaluation time
  const blockingBoxes = room.boxes.filter((b) => b.kind === 'solid' || b.kind === 'wall' || b.kind === 'leg');
  const tabletopBoxes = room.boxes.filter((b) => b.kind === 'tabletop');
  const transientBoxes = room.boxes.filter((b) => b.kind === 'transient');
  const solidFurnitureBoxes = room.boxes.filter((b) => b.kind === 'solid');

  let observedCells = 0;
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  let transientResidualCells = 0;
  let hideoutTp = 0;
  let hideoutFp = 0;
  let hideoutFn = 0;

  for (let gz = 0; gz < n; gz++) {
    const wz = g.cellCenterZ(gz);
    for (let gx = 0; gx < n; gx++) {
      const wx = g.cellCenterX(gx);
      const cIdx = gz * n + gx;
      if (!baked.observedMask[cIdx]) continue;
      // Evaluate strictly inside the visible interior room floor (don't expect sensors to X-ray behind drywall!)
      if (!isInsideSyntheticRoomXZ(room, wx, wz, 0.04)) continue;

      observedCells++;
      const predBlocked = baked.blockedMask[cIdx] !== 0;

      // Ground-truth blocking: solid furniture, perimeter walls, and table/chair legs
      let gtBlocked = false;
      for (let i = 0; i < blockingBoxes.length; i++) {
        if (isPointInOrientedBoxXZ(blockingBoxes[i], wx, wz, evalTimeSec, 0.02)) {
          gtBlocked = true;
          break;
        }
      }

      if (gtBlocked && predBlocked) tp++;
      else if (!gtBlocked && predBlocked) fp++;
      else if (gtBlocked && !predBlocked) fn++;
      else tn++;

      // Check transient intruder residual cells (must be 0 after intruder has left!)
      for (let i = 0; i < transientBoxes.length; i++) {
        const tb = transientBoxes[i];
        // Test against where the transient box WAS while active (t = activeFromSec + 0.2)
        const activeT = (tb.activeFromSec ?? 2.0) + 0.2;
        if (isPointInOrientedBoxXZ(tb, wx, wz, activeT, 0) && !gtBlocked && predBlocked) {
          transientResidualCells++;
        }
      }

      // Under-table hideout ground truth: inside tabletop footprint, not a leg/solid, inset 8cm from edge
      let gtHideout = false;
      if (!gtBlocked) {
        for (let i = 0; i < tabletopBoxes.length; i++) {
          if (isPointInOrientedBoxXZ(tabletopBoxes[i], wx, wz, evalTimeSec, -0.06)) {
            gtHideout = true;
            break;
          }
        }
      }
      const predHideout = baked.hideoutMask[cIdx] !== 0;
      if (gtHideout && predHideout) hideoutTp++;
      else if (!gtHideout && predHideout) hideoutFp++;
      else if (gtHideout && !predHideout) hideoutFn++;
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const freeSpaceFpr = fp + tn > 0 ? fp / (fp + tn) : 0;
  const hideoutRecall = hideoutTp + hideoutFn > 0 ? hideoutTp / (hideoutTp + hideoutFn) : 1;
  const hideoutPrecision = hideoutTp + hideoutFp > 0 ? hideoutTp / (hideoutTp + hideoutFp) : 1;

  // Evaluate OBB IoU & Max Aisle Protrusion for solid furniture (e.g. rotated couches, ottomans, consoles)
  const predObbs = area.obstacles
    .filter((o) => o.obb !== undefined)
    .map((o) => ({ obb: o.obb!, height: o.height ?? 0 }));

  let iouSum = 0;
  let iouCount = 0;
  let maxProtrusion = 0;

  for (const gtBox of solidFurnitureBoxes) {
    const st = getBoxStateAtTime(gtBox, evalTimeSec);
    if (!st.active) continue;
    const gtObb = boxToOBB(gtBox, evalTimeSec);
    let bestIoU = 0;
    let bestObb: OBB2D | null = null;
    for (const p of predObbs) {
      const iou = computeOBBIoU(p.obb, gtObb);
      if (iou > bestIoU) {
        bestIoU = iou;
        bestObb = p.obb;
      }
    }
    iouSum += bestIoU;
    iouCount++;
    if (bestObb) {
      const prot = computeMaxProtrusionOutsideOBB(bestObb, gtObb);
      if (prot > maxProtrusion) maxProtrusion = prot;
    }
  }
  const meanObbIoU = iouCount > 0 ? iouSum / iouCount : 1;

  // Hoppable surface recall & height MAE (solid furniture + tabletops in [0.16..0.82 m])
  const gtHopBoxes = room.boxes.filter(
    (b) => (b.kind === 'solid' || b.kind === 'tabletop') && b.maxY >= 0.16 && b.maxY <= 0.82,
  );
  let hopMatched = 0;
  let hopHeightErrSum = 0;
  for (const gt of gtHopBoxes) {
    const st = getBoxStateAtTime(gt, evalTimeSec);
    if (!st.active) continue;
    const gtObb = boxToOBB(gt, evalTimeSec);
    let bestIoU = 0;
    let bestH = 0;
    for (const surf of area.hopSurfaces) {
      const sObb: OBB2D = surf.obb ?? {
        cx: (surf.minX + surf.maxX) * 0.5,
        cz: (surf.minZ + surf.maxZ) * 0.5,
        hx: (surf.maxX - surf.minX) * 0.5,
        hz: (surf.maxZ - surf.minZ) * 0.5,
        yaw: 0,
        area: (surf.maxX - surf.minX) * (surf.maxZ - surf.minZ),
        fillRatio: 1,
      };
      const iou = computeOBBIoU(sObb, gtObb);
      if (iou > bestIoU) {
        bestIoU = iou;
        bestH = surf.surfaceY - area.floorY;
      }
    }
    if (bestIoU >= 0.35) {
      hopMatched++;
      hopHeightErrSum += Math.abs(bestH - gt.maxY);
    }
  }
  const hopTopRecall = gtHopBoxes.length > 0 ? hopMatched / gtHopBoxes.length : 1;
  const hopHeightMaeM = hopMatched > 0 ? hopHeightErrSum / hopMatched : 0;

  // Canonical A* path-clearance regression suite
  let routesSolved = 0;
  let routePenetrations = 0;
  const solidNoWall = room.boxes.filter((b) => b.kind === 'solid');

  for (const route of room.routes) {
    const path = findFloorPath(area, route.startX, route.startZ, route.goalX, route.goalZ, 0.1);
    const last = path[path.length - 1];
    if (last && Math.hypot(last.x - route.goalX, last.z - route.goalZ) <= 0.35) {
      routesSolved++;
    }
    // Verify zero solid-furniture penetration along smoothed waypoints
    let prevX = route.startX;
    let prevZ = route.startZ;
    for (const wp of path) {
      const dist = Math.hypot(wp.x - prevX, wp.z - prevZ);
      const steps = Math.max(1, Math.ceil(dist / 0.05));
      for (let s = 1; s <= steps; s++) {
        const px = prevX + ((wp.x - prevX) * s) / steps;
        const pz = prevZ + ((wp.z - prevZ) * s) / steps;
        for (const sb of solidNoWall) {
          if (isPointInOrientedBoxXZ(sb, px, pz, evalTimeSec, -0.02)) {
            routePenetrations++;
            break;
          }
        }
      }
      prevX = wp.x;
      prevZ = wp.z;
    }
  }

  let medianIngestMs = 0;
  let p99IngestMs = 0;
  if (ingestTimingsMs.length > 0) {
    const sorted = Float64Array.from(ingestTimingsMs);
    for (let i = 1; i < sorted.length; i++) {
      const v = sorted[i];
      let j = i - 1;
      while (j >= 0 && sorted[j] > v) {
        sorted[j + 1] = sorted[j];
        j--;
      }
      sorted[j + 1] = v;
    }
    medianIngestMs = sorted[sorted.length >> 1];
    p99IngestMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  }

  return {
    roomId: room.id,
    observedCells,
    tp,
    fp,
    fn,
    tn,
    precision,
    recall,
    f1,
    freeSpaceFpr,
    transientResidualCells,
    meanObbIoU,
    maxAisleProtrusionM: maxProtrusion,
    hopTopRecall,
    hopHeightMaeM,
    hideoutRecall,
    hideoutPrecision,
    floorYErrorM: Math.abs(g.floorAnchorY - expectedFloorY),
    routesTotal: room.routes.length,
    routesSolved,
    routePenetrations,
    medianIngestMs,
    p99IngestMs,
  };
}

/** Convenience runner for a full synthetic room benchmark. */
export function runSyntheticRoomEvaluation(
  room: SyntheticRoomSpec,
  mapper: SpatialMapper,
  frames: readonly import('../core/spatial/sensorFrame.ts').SpatialSensorFrame[],
): { area: RoomPlayArea; report: SpatialBenchmarkReport } {
  mapper.clear();
  const area = createDefaultPlaypen(0, 0, 0, Math.max(room.halfWidth, room.halfDepth) + 0.6);
  const timings: number[] = [];

  for (let i = 0; i < frames.length; i++) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    mapper.ingestFrame(frames[i]);
    if (typeof performance !== 'undefined') {
      timings.push(performance.now() - t0);
    }
    if (i % 10 === 9 || i === frames.length - 1) {
      mapper.bakeIntoPlayArea(area);
    }
  }

  const evalTimeSec = frames.length > 0 ? frames[frames.length - 1].timestampMs * 0.001 : 14.9;
  const report = evaluateSpatialAccuracy(room, mapper, area, evalTimeSec, timings);
  return { area, report };
}
