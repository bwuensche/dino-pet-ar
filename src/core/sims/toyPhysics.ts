import { getEffectiveHardMargin, isPointInBlockedGrid, type RoomPlayArea } from '../navigation/roomGraph.ts';

/** Exact sculpted outer radius of `toy_ball` in `toys.glb` (48 mm core + 5 mm raised golden belt). */
export const FETCH_BALL_RADIUS = 0.053;

/** Exact sculpted outer body radius of `toy_melon` in `toys.glb` (ribbed prehistoric bowling melon). */
export const BOWLING_MELON_RADIUS = 0.071;

export interface ToyVec3Like {
  x: number;
  y: number;
  z: number;
}

export interface ToyBounceResult {
  bounced: boolean;
  impactSpeed: number;
  onSurfaceTop: boolean;
}

export interface BallisticBodyConfig {
  radius: number;
  /**
   * Optional horizontal/OBB/wall collision radius passed to `resolveToyRoomCollision()` when a
   * toy's floor half-thickness (`radius`) is smaller than its outer radius (e.g. a flat torus ring).
   * Defaults to `radius`.
   */
  roomCollisionRadius?: number;
  gravity: number;
  floorRestitution: number;
  floorBounceMinSpeed: number;
  floorBounceHorizDamping?: number;
  floorRollDrag?: number;
  floorStopSpeed?: number;
  /** When true, horizontal velocity zeroes immediately upon settling on the floor (e.g. treats). */
  stopHorizOnFloorSettle?: boolean;
  /** When true, `floorRollDrag` is also applied on floor bounce frames (e.g. rolling melon). */
  applyRollDragOnBounce?: boolean;
  wallRestitution: number;
  /** Defaults to true; set false for cosmetic debris that skips room-wall deflection (e.g. knocked pins). */
  resolveRoomCollision?: boolean;
}

export interface BallisticStepResult {
  floorHit: boolean;
  floorBounced: boolean;
  floorSettled: boolean;
  floorImpactSpeed: number;
  roomBounced: boolean;
  roomImpactSpeed: number;
  onSurfaceTop: boolean;
  supportY: number;
}

const SCRATCH_BALLISTIC_BOUNCE: ToyBounceResult = {
  bounced: false,
  impactSpeed: 0,
  onSurfaceTop: false,
};

/**
 * Shared zero-GC ballistic physics stepper used across `BowlingSim`, `TreatPoolSim`, and `SnowballSim`.
 * Integrates gravity, resolves floor bounce/settle & rolling drag, and optionally runs
 * `resolveToyRoomCollision()` against furniture OBBs, walls, nest rim, and un-inflated `BlockedGrid`.
 */
export function stepBallisticBody(
  pos: ToyVec3Like,
  vel: ToyVec3Like,
  area: RoomPlayArea,
  config: Readonly<BallisticBodyConfig>,
  dt: number,
  out: BallisticStepResult,
): BallisticStepResult {
  out.floorHit = false;
  out.floorBounced = false;
  out.floorSettled = false;
  out.floorImpactSpeed = 0;
  out.roomBounced = false;
  out.roomImpactSpeed = 0;
  out.onSurfaceTop = false;
  out.supportY = Number.isFinite(area.floorY) ? area.floorY : 0;

  if (!Number.isFinite(dt) || dt <= 0) {
    return out;
  }
  const safeDt = Math.min(0.05, dt);
  const safeRadius = Number.isFinite(config.radius) && config.radius > 0 ? config.radius : 0.05;
  const safeGravity = Number.isFinite(config.gravity) ? config.gravity : 0;

  if (!Number.isFinite(pos.x)) pos.x = area.centerX;
  if (!Number.isFinite(pos.y)) pos.y = out.supportY + safeRadius;
  if (!Number.isFinite(pos.z)) pos.z = area.centerZ;
  if (!Number.isFinite(vel.x)) vel.x = 0;
  if (!Number.isFinite(vel.y)) vel.y = 0;
  if (!Number.isFinite(vel.z)) vel.z = 0;

  vel.y += safeGravity * safeDt;
  pos.x += vel.x * safeDt;
  pos.y += vel.y * safeDt;
  pos.z += vel.z * safeDt;

  const minY = out.supportY + safeRadius;
  if (pos.y <= minY) {
    pos.y = minY;
    out.floorHit = true;
    const impact = Math.abs(vel.y);
    out.floorImpactSpeed = impact;

    if (impact > config.floorBounceMinSpeed && config.floorRestitution > 0) {
      vel.y = impact * config.floorRestitution;
      if (config.floorBounceHorizDamping !== undefined) {
        vel.x *= config.floorBounceHorizDamping;
        vel.z *= config.floorBounceHorizDamping;
      }
      out.floorBounced = true;
      if (config.applyRollDragOnBounce && config.floorRollDrag !== undefined && config.floorRollDrag > 0) {
        const drag = Math.exp(-safeDt * config.floorRollDrag);
        vel.x *= drag;
        vel.z *= drag;
        const stopSpd = config.floorStopSpeed ?? 0;
        if (stopSpd > 0 && vel.x * vel.x + vel.z * vel.z < stopSpd * stopSpd) {
          vel.x = 0;
          vel.z = 0;
        }
      }
    } else {
      vel.y = 0;
      out.floorSettled = true;
      if (config.stopHorizOnFloorSettle) {
        vel.x = 0;
        vel.z = 0;
      } else if (config.floorRollDrag !== undefined && config.floorRollDrag > 0) {
        const drag = Math.exp(-safeDt * config.floorRollDrag);
        vel.x *= drag;
        vel.z *= drag;
        const stopSpd = config.floorStopSpeed ?? 0;
        if (stopSpd > 0 && vel.x * vel.x + vel.z * vel.z < stopSpd * stopSpd) {
          vel.x = 0;
          vel.z = 0;
        }
      }
    }
  }

  if (config.resolveRoomCollision !== false) {
    const roomRadius =
      config.roomCollisionRadius !== undefined &&
      Number.isFinite(config.roomCollisionRadius) &&
      config.roomCollisionRadius > 0
        ? config.roomCollisionRadius
        : safeRadius;
    resolveToyRoomCollision(
      pos,
      vel,
      area,
      roomRadius,
      config.wallRestitution,
      safeDt,
      SCRATCH_BALLISTIC_BOUNCE,
    );
    out.roomBounced = SCRATCH_BALLISTIC_BOUNCE.bounced;
    out.roomImpactSpeed = SCRATCH_BALLISTIC_BOUNCE.impactSpeed;
    out.onSurfaceTop = SCRATCH_BALLISTIC_BOUNCE.onSurfaceTop;
    if (SCRATCH_BALLISTIC_BOUNCE.onSurfaceTop) {
      out.supportY = pos.y - roomRadius;
    }
  }

  return out;
}

/**
 * Computes the world-space center Y for a rolling/bouncing spherical toy whose visual squash,
 * bloom, or hover-highlight scale (`scaleY`) is applied on an unrotated outer wrapper group.
 *
 * Guarantees:
 * - When squashing (`scaleY < 1`) at or near a support plane (`supportY`), glues the flattened
 *   underside cleanly to `supportY` instead of hovering in mid-air.
 * - When expanding (`scaleY > 1` from hover highlight, bloom overshoot, or vertical bounce stretch),
 *   lifts the visual center to at least `supportY + baseRadius * scaleY` so the mesh never clips
 *   below the floor or furniture surface.
 */
export function computeGroundedSphereVisualY(
  physicsCenterY: number,
  supportY: number,
  baseRadius: number,
  scaleY: number,
  nearGroundBand = 0.012,
): number {
  const safeSupportY = Number.isFinite(supportY) ? supportY : 0;
  const safeRadius = Number.isFinite(baseRadius) && baseRadius > 0 ? baseRadius : 0.05;
  const safePhysY = Number.isFinite(physicsCenterY) ? physicsCenterY : safeSupportY + safeRadius;
  const safeScaleY = Math.max(0.01, Number.isFinite(scaleY) ? scaleY : 1);
  const safeBand = Number.isFinite(nearGroundBand) ? Math.max(1e-4, nearGroundBand) : 0.012;
  const minVisualCenterY = safeSupportY + safeRadius * safeScaleY;
  const clearanceAboveSupport = safePhysY - (safeSupportY + safeRadius);

  if (clearanceAboveSupport <= safeBand && safeScaleY < 1) {
    const t = Math.max(0, Math.min(1, clearanceAboveSupport / safeBand));
    return minVisualCenterY + (safePhysY - minVisualCenterY) * t;
  }
  return Math.max(safePhysY, minVisualCenterY);
}

/**
 * Resolves ground-item collisions (treats, fetch ball, amber gem, bowling melon) against
 * furniture OBBs/AABBs, verified vertical wall planes, true un-inflated `BlockedGrid` solid cells,
 * and room bounds with zero per-frame allocations and zero frame-to-frame ping-pong flickering.
 *
 * Key invariants:
 * - Never bounces small toys (`3.5–6.2 cm`) off the dino-inflated `BlockedGrid` halo (`18–22 cm`);
 *   uses `edtDistSq` (un-inflated distance to true solid geometry) + outward EDT gradient normal.
 * - Only reflects velocity when moving INTO a surface (`vn < 0`) and kills micro-bounces (`< 0.12 m/s`)
 *   so resting items never flip velocity signs or oscillate ±2.7 cm at 72–90 Hz.
 * - Respects `obs.obb` (rotated furniture), `obs.openUnderneath` (rolling/resting beneath open tables),
 *   and skips `BlockedGrid` horizontal pushes while an item is peacefully resting on top of low furniture.
 */
export function resolveToyRoomCollision(
  pos: ToyVec3Like,
  vel: ToyVec3Like,
  area: RoomPlayArea,
  radius: number,
  restitution: number,
  dt: number,
  out: ToyBounceResult,
): ToyBounceResult {
  out.bounced = false;
  out.impactSpeed = 0;
  out.onSurfaceTop = false;

  const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 0.05;
  const safeRestitution = Number.isFinite(restitution) ? Math.max(0, Math.min(1, restitution)) : 0.5;
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;

  if (!Number.isFinite(pos.x)) pos.x = area.centerX;
  if (!Number.isFinite(pos.y)) pos.y = area.floorY + safeRadius;
  if (!Number.isFinite(pos.z)) pos.z = area.centerZ;
  if (!Number.isFinite(vel.x)) vel.x = 0;
  if (!Number.isFinite(vel.y)) vel.y = 0;
  if (!Number.isFinite(vel.z)) vel.z = 0;

  radius = safeRadius;
  restitution = safeRestitution;

  const playMinX = area.centerX - area.halfWidth;
  const playMaxX = area.centerX + area.halfWidth;
  const playMinZ = area.centerZ - area.halfDepth;
  const playMaxZ = area.centerZ + area.halfDepth;
  const wallPinchMargin = getEffectiveHardMargin(area);

  // 1. Furniture obstacles (OBB-exact when available, AABB fallback):
  //    bounce/settle on top cushion OR deflect horizontally off solid sides (skipping open under-table voids).
  for (let i = 0; i < area.obstacles.length; i++) {
    const obs = area.obstacles[i];
    const obsTop = area.floorY + (obs.height ?? 0.6);

    if (obs.obb) {
      const obb = obs.obb;
      const dx = pos.x - obb.cx;
      const dz = pos.z - obb.cz;
      const c = Math.cos(obb.yaw);
      const s = Math.sin(obb.yaw);
      const u = dx * c + dz * s;
      const v = -dx * s + dz * c;
      const ex = obb.hx + radius;
      const ez = obb.hz + radius;

      if (Math.abs(u) >= ex || Math.abs(v) >= ez) continue;

      // Landing or resting on top of the furniture surface
      if (pos.y - radius >= obsTop - 0.09 && pos.y - radius <= obsTop + 0.04 && vel.y <= 0) {
        pos.y = obsTop + radius;
        out.onSurfaceTop = true;
        const impact = Math.abs(vel.y);
        if (impact > 0.35) {
          vel.y = impact * 0.62;
          vel.x *= 0.85;
          vel.z *= 0.85;
          if (impact > out.impactSpeed) out.impactSpeed = impact;
          out.bounced = true;
        } else {
          vel.y = 0;
          const drag = Math.exp(-safeDt * 4.5);
          vel.x *= drag;
          vel.z *= drag;
          if (vel.x * vel.x + vel.z * vel.z < 0.04 * 0.04) {
            vel.x = 0;
            vel.z = 0;
          }
        }
        continue;
      }

      if (pos.y - radius > obsTop) continue;
      // Open-underneath table: items roll and rest freely beneath the tabletop!
      if (obs.openUnderneath && pos.y + radius < obsTop - 0.06) continue;

      const penU = ex - Math.abs(u);
      const penV = ez - Math.abs(v);
      let nu = 0;
      let nv = 0;
      let pen = 0;
      if (penU < penV) {
        nu = u >= 0 ? 1 : -1;
        pen = penU;
      } else {
        nv = v >= 0 ? 1 : -1;
        pen = penV;
      }
      const nx = nu * c - nv * s;
      const nz = nu * s + nv * c;
      pos.x += nx * pen;
      pos.z += nz * pen;

      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        const impact = -vn;
        if (impact > out.impactSpeed) out.impactSpeed = impact;
        const r = impact > 0.12 ? restitution : 0;
        vel.x -= (1 + r) * vn * nx;
        vel.z -= (1 + r) * vn * nz;
        out.bounced = true;
      }
      continue;
    }

    // Legacy AABB obstacle path (Desktop mock room & non-OBB obstacles)
    // First test landing/resting on the exact tabletop footprint before sealing wall-pinch floor cracks.
    const withinTrueFootprint =
      pos.x > obs.minX - radius &&
      pos.x < obs.maxX + radius &&
      pos.z > obs.minZ - radius &&
      pos.z < obs.maxZ + radius;
    if (
      withinTrueFootprint &&
      pos.y - radius >= obsTop - 0.09 &&
      pos.y - radius <= obsTop + 0.04 &&
      vel.y <= 0
    ) {
      pos.y = obsTop + radius;
      out.onSurfaceTop = true;
      const impact = Math.abs(vel.y);
      if (impact > 0.35) {
        vel.y = impact * 0.62;
        vel.x *= 0.85;
        vel.z *= 0.85;
        if (impact > out.impactSpeed) out.impactSpeed = impact;
        out.bounced = true;
      } else {
        vel.y = 0;
        const drag = Math.exp(-safeDt * 4.5);
        vel.x *= drag;
        vel.z *= drag;
        if (vel.x * vel.x + vel.z * vel.z < 0.04 * 0.04) {
          vel.x = 0;
          vel.z = 0;
        }
      }
      continue;
    }

    if (pos.y - radius > obsTop) continue;
    if (obs.openUnderneath && pos.y + radius < obsTop - 0.06) continue;

    // Seal unwalkable wall-pinch gaps (gap <= dino hard margin) behind wall-adjacent solid furniture
    // so floor toys bounce back into open reachable playspace instead of wedging behind tables/cabinets.
    const leftSealed = obs.minX - playMinX <= wallPinchMargin;
    const rightSealed = playMaxX - obs.maxX <= wallPinchMargin;
    const nearSealed = obs.minZ - playMinZ <= wallPinchMargin;
    const farSealed = playMaxZ - obs.maxZ <= wallPinchMargin;
    const effMinX = leftSealed ? Math.min(obs.minX, playMinX) : obs.minX;
    const effMaxX = rightSealed ? Math.max(obs.maxX, playMaxX) : obs.maxX;
    const effMinZ = nearSealed ? Math.min(obs.minZ, playMinZ) : obs.minZ;
    const effMaxZ = farSealed ? Math.max(obs.maxZ, playMaxZ) : obs.maxZ;

    if (
      pos.x > effMinX - radius &&
      pos.x < effMaxX + radius &&
      pos.z > effMinZ - radius &&
      pos.z < effMaxZ + radius
    ) {
      const dLeft = leftSealed ? Infinity : Math.abs(pos.x - (effMinX - radius));
      const dRight = rightSealed ? Infinity : Math.abs(effMaxX + radius - pos.x);
      const dNear = nearSealed ? Infinity : Math.abs(pos.z - (effMinZ - radius));
      const dFar = farSealed ? Infinity : Math.abs(effMaxZ + radius - pos.z);
      const m = Math.min(dLeft, dRight, dNear, dFar);
      if (!Number.isFinite(m)) continue;
      let nx = 0;
      let nz = 0;
      if (m === dLeft) {
        pos.x = effMinX - radius;
        nx = -1;
      } else if (m === dRight) {
        pos.x = effMaxX + radius;
        nx = 1;
      } else if (m === dNear) {
        pos.z = effMinZ - radius;
        nz = -1;
      } else {
        pos.z = effMaxZ + radius;
        nz = 1;
      }

      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        const impact = -vn;
        if (impact > out.impactSpeed) out.impactSpeed = impact;
        const r = impact > 0.12 ? restitution : 0;
        vel.x -= (1 + r) * vn * nx;
        vel.z -= (1 + r) * vn * nz;
        out.bounced = true;
      }
    }
  }

  // 1b. Cozy Floor Nest woven rim deflection: keeps low rolling balls, melons & treats from
  //     clipping through the nest twigs/pond/mushrooms or resting inside the nest bed!
  const nestZone = area.nestZone;
  if (nestZone && pos.y - radius < area.floorY + 0.24) {
    const nestVisualR = Math.max(0.24, nestZone.radius - 0.1);
    const minDist = nestVisualR + radius;
    const dx = pos.x - nestZone.x;
    const dz = pos.z - nestZone.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      const nx = dist > 1e-5 ? dx / dist : (nestZone.entryDirX ?? 0);
      const nzDir = dist > 1e-5 ? dz / dist : (nestZone.entryDirZ ?? 1);
      pos.x = nestZone.x + nx * minDist;
      pos.z = nestZone.z + nzDir * minDist;

      const vn = vel.x * nx + vel.z * nzDir;
      if (vn < 0) {
        const impact = -vn;
        if (impact > out.impactSpeed) out.impactSpeed = impact;
        const r = impact > 0.12 ? restitution * 0.72 : 0;
        vel.x -= (1 + r) * vn * nx;
        vel.z -= (1 + r) * vn * nzDir;
        out.bounced = true;
      }
    }
  }

  // 2. Verified full-height vertical wall planes (smooth inward-normal reflection, never oscillation!)
  if (area.wallPlanes) {
    for (let i = 0; i < area.wallPlanes.length; i++) {
      const w = area.wallPlanes[i];
      if (pos.y - radius > w.maxY || pos.y + radius < w.minY) continue;
      const dx = pos.x - w.cx;
      const dz = pos.z - w.cz;
      const tangent = dx * -w.nz + dz * w.nx;
      if (Math.abs(tangent) > w.halfSpan + radius) continue;

      const signed = w.nx * pos.x + w.nz * pos.z - w.offset;
      const minClear = radius + 0.015;
      if (signed > -0.18 && signed < minClear) {
        const pen = minClear - signed;
        pos.x += w.nx * pen;
        pos.z += w.nz * pen;
        const vn = vel.x * w.nx + vel.z * w.nz;
        if (vn < 0) {
          const impact = -vn;
          if (impact > out.impactSpeed) out.impactSpeed = impact;
          const r = impact > 0.12 ? restitution : 0;
          vel.x -= (1 + r) * vn * w.nx;
          vel.z -= (1 + r) * vn * w.nz;
          out.bounced = true;
        }
      }
    }
  }

  // 3. BlockedGrid solid collision (ONLY true un-inflated solid geometry via EDT — never dino halo,
  //    never while resting on top of a low table/sofa, and never sign-flipping at rest!)
  if (!out.onSurfaceTop && area.blockedGrid && pos.y - radius < area.floorY + 0.58) {
    const g = area.blockedGrid;
    if (g.edtDistSq) {
      const col = Math.floor((pos.x - g.originX) / g.cellSize);
      const row = Math.floor((pos.z - g.originZ) / g.cellSize);
      if (col >= 0 && col < g.cols && row >= 0 && row < g.rows) {
        const dSq = g.edtDistSq[row * g.cols + col];
        const hitThresh = radius + 0.015;
        if (dSq < hitThresh * hitThresh) {
          const dist = Math.sqrt(dSq);
          const cL = Math.max(0, col - 1);
          const cR = Math.min(g.cols - 1, col + 1);
          const rD = Math.max(0, row - 1);
          const rU = Math.min(g.rows - 1, row + 1);
          const gx = Math.sqrt(g.edtDistSq[row * g.cols + cR]) - Math.sqrt(g.edtDistSq[row * g.cols + cL]);
          const gz = Math.sqrt(g.edtDistSq[rU * g.cols + col]) - Math.sqrt(g.edtDistSq[rD * g.cols + col]);
          const gLen = Math.hypot(gx, gz);
          if (gLen > 1e-4) {
            const nx = gx / gLen;
            const nz = gz / gLen;
            const pen = Math.min(g.cellSize * 0.6, hitThresh - dist);
            if (pen > 0.002) {
              pos.x += nx * pen;
              pos.z += nz * pen;
            }
            const vn = vel.x * nx + vel.z * nz;
            if (vn < 0) {
              const impact = -vn;
              if (impact > out.impactSpeed) out.impactSpeed = impact;
              const r = impact > 0.14 ? restitution : 0;
              vel.x -= (1 + r) * vn * nx;
              vel.z -= (1 + r) * vn * nz;
              out.bounced = true;
            }
          } else {
            // Deep inside a solid cluster where local gradient is flat zero: damp cleanly to rest.
            vel.x *= 0.5;
            vel.z *= 0.5;
            if (vel.x * vel.x + vel.z * vel.z < 0.05 * 0.05) {
              vel.x = 0;
              vel.z = 0;
            }
          }
        }
      }
    } else if (isPointInBlockedGrid(g, pos.x, pos.z)) {
      // Legacy BlockedGrid without EDT: reflect only genuine inward motion; never vibrate at rest!
      const hSpeed = Math.hypot(vel.x, vel.z);
      if (hSpeed > 0.14) {
        const step = g.cellSize;
        const hitX = isPointInBlockedGrid(g, pos.x + Math.sign(vel.x) * step, pos.z);
        const hitZ = isPointInBlockedGrid(g, pos.x, pos.z + Math.sign(vel.z) * step);
        if (hSpeed > out.impactSpeed) out.impactSpeed = hSpeed;
        if (hitX && !hitZ) {
          vel.x = -vel.x * restitution;
        } else if (hitZ && !hitX) {
          vel.z = -vel.z * restitution;
        } else {
          vel.x = -vel.x * restitution;
          vel.z = -vel.z * restitution;
        }
        out.bounced = true;
      } else {
        vel.x = 0;
        vel.z = 0;
      }
    }
  }

  // 4. Outer room play-area perimeter clamp (clamped last so nothing escapes; deadband prevents micro-bounces)
  const minX = area.centerX - area.halfWidth + radius;
  const maxX = area.centerX + area.halfWidth - radius;
  const minZ = area.centerZ - area.halfDepth + radius;
  const maxZ = area.centerZ + area.halfDepth - radius;

  if (pos.x < minX) {
    pos.x = minX;
    if (vel.x < 0) {
      const impact = -vel.x;
      if (impact > out.impactSpeed) out.impactSpeed = impact;
      vel.x = impact > 0.12 ? impact * restitution : 0;
      out.bounced = true;
    }
  } else if (pos.x > maxX) {
    pos.x = maxX;
    if (vel.x > 0) {
      const impact = vel.x;
      if (impact > out.impactSpeed) out.impactSpeed = impact;
      vel.x = impact > 0.12 ? -impact * restitution : 0;
      out.bounced = true;
    }
  }

  if (pos.z < minZ) {
    pos.z = minZ;
    if (vel.z < 0) {
      const impact = -vel.z;
      if (impact > out.impactSpeed) out.impactSpeed = impact;
      vel.z = impact > 0.12 ? impact * restitution : 0;
      out.bounced = true;
    }
  } else if (pos.z > maxZ) {
    pos.z = maxZ;
    if (vel.z > 0) {
      const impact = vel.z;
      if (impact > out.impactSpeed) out.impactSpeed = impact;
      vel.z = impact > 0.12 ? -impact * restitution : 0;
      out.bounced = true;
    }
  }

  return out;
}
