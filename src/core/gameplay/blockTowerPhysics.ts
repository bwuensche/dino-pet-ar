/**
 * Pure-TS Multi-Bounce 4-Block Tower Physics (`src/core/gameplay/blockTowerPhysics.ts`).
 *
 * Zero Three.js / DOM imports, zero per-knock or per-frame heap allocations.
 * Simulates staggered ballistic launch (including comic hang-time on the crown star block),
 * damped rug-boundary rebounds, multi-bounce floor restitution, landing squash pulses,
 * and smooth flat-face cube settling.
 */

export type BlockTowerState = 'stacked' | 'tumbled' | 'restacking';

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
