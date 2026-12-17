/**
 * Pure-TS Multi-Bounce 4-Block Tower Physics (`src/core/gameplay/blockTowerPhysics.ts`).
 *
 * Zero Three.js / DOM imports, zero per-knock or per-frame heap allocations.
 * Simulates staggered ballistic launch (including comic hang-time on the crown star block),
 * damped rug-boundary rebounds, multi-bounce floor restitution, landing squash pulses,
 * and smooth flat-face cube settling.
 */

import { getSpeciesBodyCollider, type BodyZoneId } from '../domain/dinoBody.ts';
import type { SpeciesId } from '../domain/species.ts';

export type BlockTowerState = 'stacked' | 'tumbled' | 'restacking';

/** World-space center & physical dimensions of the 4-cube Wooden Block Tower (`living_room.glb`). */
export const BLOCK_TOWER_WORLD_X = -1.05;
export const BLOCK_TOWER_WORLD_Z = 0.76;
export const BLOCK_TOWER_HALF_WIDTH = 0.072;
export const BLOCK_TOWER_HEIGHT = 0.48;
export const BLOCK_TOWER_RESTACK_CLEAR_RADIUS = 0.42;

export interface BlockTowerHitResult {
  hit: boolean;
  dirX: number;
  dirZ: number;
  zoneId: BodyZoneId;
  contactX: number;
  contactY: number;
  contactZ: number;
}

export function createBlockTowerHitResult(): BlockTowerHitResult {
  return {
    hit: false,
    dirX: 0.72,
    dirZ: 0.69,
    zoneId: 'torso',
    contactX: BLOCK_TOWER_WORLD_X,
    contactY: 0.24,
    contactZ: BLOCK_TOWER_WORLD_Z,
  };
}

export interface BlockScatterPose {
  dx: number;
  dy: number;
  dz: number;
  rx: number;
  ry: number;
  rz: number;
  settledDx: number;
  settledDy: number;
  settledDz: number;
  settledRx: number;
  settledRy: number;
  settledRz: number;
  vx: number;
  vy: number;
  vz: number;
  vrx: number;
  vry: number;
  vrz: number;
  floorDy: number;
  restitution: number;
  impactSquash: number;
  bounceCount: number;
  settled: boolean;
}

// Pre-allocated ballistic launch profiles for the 4 wooden blocks:
// [horizSpeedMps, launchVyMps, spreadRad, floorDy, restitution, vrx, vry, vrz]
const BLOCK_LAUNCH_PROFILES: readonly (readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
])[] = [
  [0.44, 0.36, -0.22, 0.0, 0.34, 2.2, 2.8, -2.6],
  [0.92, 0.96, -0.58, -0.135, 0.44, 6.4, -4.6, 3.9],
  [1.1, 1.24, 0.56, -0.26, 0.46, -5.6, 5.4, 6.5],
  [0.86, 1.68, 0.14, -0.375, 0.48, 8.1, 6.4, -5.4],
];

const BLOCK_GRAVITY_MPS2 = 9.8;
const BLOCK_RUG_MIN_DX = -0.36;
const BLOCK_RUG_MAX_DX = 0.48;
const BLOCK_RUG_MIN_DZ = -0.44;
const BLOCK_RUG_MAX_DZ = 0.52;

function createBlockPhysicsSlot(floorDy: number, restitution: number): BlockScatterPose {
  return {
    dx: 0,
    dy: 0,
    dz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    settledDx: 0,
    settledDy: 0,
    settledDz: 0,
    settledRx: 0,
    settledRy: 0,
    settledRz: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    floorDy,
    restitution,
    impactSquash: 0,
    bounceCount: 0,
    settled: true,
  };
}

function snapToQuarterTurn(rad: number): number {
  const step = Math.PI * 0.5;
  return Math.round(rad / step) * step;
}

export function createBlockTowerSlots(): readonly BlockScatterPose[] {
  return [
    createBlockPhysicsSlot(0.0, 0.34),
    createBlockPhysicsSlot(-0.135, 0.44),
    createBlockPhysicsSlot(-0.26, 0.46),
    createBlockPhysicsSlot(-0.375, 0.48),
  ];
}

export function launchBlockTowerSlots(
  slots: readonly BlockScatterPose[],
  impulseDirX: number,
  impulseDirZ: number,
): void {
  const len = Math.hypot(impulseDirX, impulseDirZ);
  let nx = len > 0.01 ? impulseDirX / len : 0.72;
  let nz = len > 0.01 ? impulseDirZ / len : 0.69;
  // Gently bias hard -X strikes forward into the open front-left rug so blocks fan dramatically in view!
  if (nx < -0.55) {
    nz += nz >= 0 ? 0.45 : -0.32;
    const reLen = Math.hypot(nx, nz);
    if (reLen > 0.01) {
      nx /= reLen;
      nz /= reLen;
    }
  }
  const baseAngle = Math.atan2(nz, nx);
  for (let i = 0; i < slots.length; i++) {
    const [speed, launchVy, spreadRad, floorDy, restitution, vrx, vry, vrz] = BLOCK_LAUNCH_PROFILES[i];
    const slot = slots[i];
    const ang = baseAngle + spreadRad;
    slot.dx = 0;
    slot.dy = 0;
    slot.dz = 0;
    slot.rx = 0;
    slot.ry = 0;
    slot.rz = 0;
    slot.settledDx = 0;
    slot.settledDy = 0;
    slot.settledDz = 0;
    slot.settledRx = 0;
    slot.settledRy = 0;
    slot.settledRz = 0;
    slot.vx = Math.cos(ang) * speed;
    slot.vy = launchVy;
    slot.vz = Math.sin(ang) * speed;
    slot.vrx = vrx;
    slot.vry = vry;
    slot.vrz = vrz;
    slot.floorDy = floorDy;
    slot.restitution = restitution;
    slot.impactSquash = 0.35;
    slot.bounceCount = 0;
    slot.settled = false;
  }
}

export function snapshotBlocksForRestack(slots: readonly BlockScatterPose[]): void {
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    slot.settledDx = slot.dx;
    slot.settledDy = slot.dy;
    slot.settledDz = slot.dz;
    slot.settledRx = slot.rx;
    slot.settledRy = slot.ry;
    slot.settledRz = slot.rz;
    slot.vx = 0;
    slot.vy = 0;
    slot.vz = 0;
    slot.impactSquash = 0;
    slot.settled = true;
  }
}

export function resetStackedBlocks(slots: readonly BlockScatterPose[]): void {
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    slot.dx = 0;
    slot.dy = 0;
    slot.dz = 0;
    slot.rx = 0;
    slot.ry = 0;
    slot.rz = 0;
    slot.impactSquash = 0;
    slot.settled = true;
  }
}

export function stepTumbledBlocksPhysics(slots: readonly BlockScatterPose[], dt: number): void {
  const squashDecay = Math.exp(-dt * 12.0);
  const flatBlend = 1 - Math.exp(-dt * 14.0);
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (slot.impactSquash > 0.004) {
      slot.impactSquash *= squashDecay;
    } else {
      slot.impactSquash = 0;
    }
    if (slot.settled) {
      const targetRx = snapToQuarterTurn(slot.rx);
      const targetRz = snapToQuarterTurn(slot.rz);
      slot.rx += (targetRx - slot.rx) * flatBlend;
      slot.rz += (targetRz - slot.rz) * flatBlend;
      slot.settledDx = slot.dx;
      slot.settledDy = slot.dy;
      slot.settledDz = slot.dz;
      slot.settledRx = slot.rx;
      slot.settledRy = slot.ry;
      slot.settledRz = slot.rz;
      continue;
    }

    slot.vy -= BLOCK_GRAVITY_MPS2 * dt;
    slot.dx += slot.vx * dt;
    slot.dy += slot.vy * dt;
    slot.dz += slot.vz * dt;
    slot.rx += slot.vrx * dt;
    slot.ry += slot.vry * dt;
    slot.rz += slot.vrz * dt;

    // Soft invisible rug bumpers keep tumbled blocks cleanly away from the pouf & nest!
    if (slot.dx < BLOCK_RUG_MIN_DX) {
      slot.dx = BLOCK_RUG_MIN_DX;
      slot.vx = Math.abs(slot.vx) * 0.42;
    } else if (slot.dx > BLOCK_RUG_MAX_DX) {
      slot.dx = BLOCK_RUG_MAX_DX;
      slot.vx = -Math.abs(slot.vx) * 0.42;
    }
    if (slot.dz < BLOCK_RUG_MIN_DZ) {
      slot.dz = BLOCK_RUG_MIN_DZ;
      slot.vz = Math.abs(slot.vz) * 0.42;
    } else if (slot.dz > BLOCK_RUG_MAX_DZ) {
      slot.dz = BLOCK_RUG_MAX_DZ;
      slot.vz = -Math.abs(slot.vz) * 0.42;
    }

    if (slot.dy <= slot.floorDy) {
      slot.dy = slot.floorDy;
      const impactSpeed = Math.abs(slot.vy);
      if (impactSpeed > 0.34 && slot.bounceCount < 3) {
        slot.vy = impactSpeed * slot.restitution;
        slot.vx *= 0.62;
        slot.vz *= 0.62;
        slot.vrx *= 0.56;
        slot.vry *= 0.62;
        slot.vrz *= 0.56;
        slot.impactSquash = Math.min(1, impactSpeed * 0.42);
        slot.bounceCount += 1;
      } else {
        slot.vx *= 0.35;
        slot.vz *= 0.35;
        slot.vy = 0;
        slot.vrx = 0;
        slot.vry = 0;
        slot.vrz = 0;
        slot.impactSquash = Math.max(slot.impactSquash, 0.22);
        slot.settled = true;
      }
    }

    slot.settledDx = slot.dx;
    slot.settledDy = slot.dy;
    slot.settledDz = slot.dz;
    slot.settledRx = slot.rx;
    slot.settledRy = slot.ry;
    slot.settledRz = slot.rz;
  }
}

/**
 * Zero-GC anatomical contact test between a dinosaur's oriented body zones and the stacked
 * 4-block Wooden Tower at `(-1.05, +0.76)`. High-flying pterodactyls clear the 0.48 m tower
 * overhead, while grounded dinos and low swoops break it dynamically in the exact impact direction!
 */
export function testDinoStackedBlockTowerHit(
  speciesId: SpeciesId,
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
  isFlying: boolean,
  floorY: number,
  out: BlockTowerHitResult,
): boolean {
  out.hit = false;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;

  const collider = getSpeciesBodyCollider(speciesId);
  const broadR = (isFlying ? collider.flyingBroadRadius : collider.groundedBroadRadius) * scale;
  const towerBottomY = floorY;
  const towerTopY = floorY + BLOCK_TOWER_HEIGHT;

  if (y > towerTopY + 0.04 || y + collider.height * scale < towerBottomY) return false;
  const centerDx = BLOCK_TOWER_WORLD_X - x;
  const centerDz = BLOCK_TOWER_WORLD_Z - z;
  const maxBroad = broadR + BLOCK_TOWER_HALF_WIDTH + 0.04;
  if (centerDx * centerDx + centerDz * centerDz > maxBroad * maxBroad) return false;

  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const zones = collider.zones;
  let bestDepth = -Infinity;
  let bestZoneId: BodyZoneId = 'torso';
  let bestDirX = 0.72;
  let bestDirZ = 0.69;
  let bestContactY = floorY + 0.22;

  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    if (zone.flyingOnly && !isFlying) continue;
    const zMinY = y + zone.minY * scale;
    const zMaxY = y + zone.maxY * scale;
    if (zMaxY < towerBottomY + 0.01 || zMinY > towerTopY) continue;

    const wx = x + (zone.localX * cosY + zone.localZ * sinY) * scale;
    const wz = z + (-zone.localX * sinY + zone.localZ * cosY) * scale;
    const dx = BLOCK_TOWER_WORLD_X - wx;
    const dz = BLOCK_TOWER_WORLD_Z - wz;
    const dist = Math.hypot(dx, dz);
    const hitR = zone.radius * scale * 0.88 + BLOCK_TOWER_HALF_WIDTH;
    const depth = hitR - dist;
    if (depth > 0 && depth > bestDepth) {
      bestDepth = depth;
      bestZoneId = zone.id;
      const nx = dist > 1e-4 ? dx / dist : sinY;
      const nz = dist > 1e-4 ? dz / dist : cosY;
      // Blend radial push with dino forward momentum so blocks fly convincingly in the travel direction!
      const bx = nx * 0.7 + sinY * 0.3;
      const bz = nz * 0.7 + cosY * 0.3;
      const bLen = Math.hypot(bx, bz);
      bestDirX = bLen > 1e-4 ? bx / bLen : nx;
      bestDirZ = bLen > 1e-4 ? bz / bLen : nz;
      bestContactY = Math.max(towerBottomY + 0.08, Math.min(towerTopY - 0.05, (zMinY + zMaxY) * 0.5));
    }
  }

  if (bestDepth <= 0) return false;
  out.hit = true;
  out.dirX = bestDirX;
  out.dirZ = bestDirZ;
  out.zoneId = bestZoneId;
  out.contactX = BLOCK_TOWER_WORLD_X;
  out.contactY = bestContactY;
  out.contactZ = BLOCK_TOWER_WORLD_Z;
  return true;
}

/**
 * Zero-GC collision check between a moving spherical toy (Fetch Ball, Bowling Melon, Snowball)
 * and the stacked 4-block Wooden Tower.
 */
export function testSphereStackedBlockTowerHit(
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  radius: number,
  floorY: number,
  out: BlockTowerHitResult,
): boolean {
  out.hit = false;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
  const speedSq = vx * vx + vz * vz;
  if (speedSq < 0.09) return false; // >= 0.30 m/s moving toy required to topple the wooden blocks
  if (y - radius > floorY + BLOCK_TOWER_HEIGHT || y + radius < floorY) return false;

  const dx = BLOCK_TOWER_WORLD_X - x;
  const dz = BLOCK_TOWER_WORLD_Z - z;
  const hitR = BLOCK_TOWER_HALF_WIDTH + radius + 0.025;
  if (dx * dx + dz * dz > hitR * hitR) return false;

  const spd = Math.sqrt(speedSq);
  out.hit = true;
  out.dirX = vx / spd;
  out.dirZ = vz / spd;
  out.zoneId = 'torso';
  out.contactX = BLOCK_TOWER_WORLD_X;
  out.contactY = Math.max(floorY + 0.08, Math.min(floorY + BLOCK_TOWER_HEIGHT, y));
  out.contactZ = BLOCK_TOWER_WORLD_Z;
  return true;
}

/**
 * Gently kicks settled tumbled wooden blocks out of a walking dino's path so dinos never
 * phase silently through scattered blocks on the rug (zero GC, respects rug bumpers).
 */
export function nudgeTumbledBlocksFromDino(
  slots: readonly BlockScatterPose[],
  speciesId: SpeciesId,
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
  isFlying: boolean,
  floorY: number,
): boolean {
  if (isFlying || y > floorY + 0.24) return false;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;

  const collider = getSpeciesBodyCollider(speciesId);
  const broadR = collider.groundedBroadRadius * scale + 0.65;
  const cDx = BLOCK_TOWER_WORLD_X - x;
  const cDz = BLOCK_TOWER_WORLD_Z - z;
  if (cDx * cDx + cDz * cDz > broadR * broadR) return false;

  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const zones = collider.zones;
  let nudgedAny = false;

  for (let bi = 0; bi < slots.length; bi++) {
    const slot = slots[bi];
    const hSpeedSq = slot.vx * slot.vx + slot.vz * slot.vz;
    if (!slot.settled && hSpeedSq >= 0.12) continue;

    const bx = BLOCK_TOWER_WORLD_X + slot.dx;
    const bz = BLOCK_TOWER_WORLD_Z + slot.dz;

    for (let zi = 0; zi < zones.length; zi++) {
      const zone = zones[zi];
      if (zone.flyingOnly || zone.minY * scale > 0.18) continue;
      const wx = x + (zone.localX * cosY + zone.localZ * sinY) * scale;
      const wz = z + (-zone.localX * sinY + zone.localZ * cosY) * scale;
      const dx = bx - wx;
      const dz = bz - wz;
      const dist = Math.hypot(dx, dz);
      const kickR = zone.radius * scale * 0.8 + 0.062;
      if (dist >= kickR) continue;

      const nx = dist > 1e-4 ? dx / dist : sinY;
      const nz = dist > 1e-4 ? dz / dist : cosY;
      const pushSpeed = 0.68 + (bi % 2) * 0.14;
      slot.vx = nx * pushSpeed;
      slot.vz = nz * pushSpeed;
      slot.vy = 0.42;
      slot.vrx = (bi % 2 === 0 ? 1 : -1) * 4.4;
      slot.vry = (bi < 2 ? -1 : 1) * 3.8;
      slot.vrz = -nx * 4.2;
      slot.impactSquash = 0.24;
      slot.bounceCount = 0;
      slot.settled = false;
      nudgedAny = true;
      break;
    }
  }

  return nudgedAny;
}

/**
 * Returns `false` when a grounded or low-hovering dino is occupying the Wooden Block Tower
 * footprint so the 26 s auto-restack waits cleanly instead of materializing inside a dino.
 */
export function isBlockTowerSpotClearOfDino(
  speciesId: SpeciesId,
  x: number,
  y: number,
  z: number,
  scale: number,
  isFlying: boolean,
  floorY: number,
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return true;
  if (y > floorY + BLOCK_TOWER_HEIGHT + 0.14) return true;
  const collider = getSpeciesBodyCollider(speciesId);
  const broadR = (isFlying ? collider.flyingBroadRadius : collider.groundedBroadRadius) * scale;
  const clearR = Math.max(BLOCK_TOWER_RESTACK_CLEAR_RADIUS, broadR + BLOCK_TOWER_HALF_WIDTH + 0.1);
  const dx = x - BLOCK_TOWER_WORLD_X;
  const dz = z - BLOCK_TOWER_WORLD_Z;
  return dx * dx + dz * dz >= clearR * clearR;
}
