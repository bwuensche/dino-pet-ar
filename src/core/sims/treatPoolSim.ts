/**
 * Pure-TS 4-slot Picnic Treat Pool simulation (single treats + 4-species Playdate Picnic Scatter,
 * ballistic arcs, floor bounce & room-wall clamping, bite-claim/chomp stages, mouth-anchor tracking,
 * and Pterodactyl mid-air fish-tail gulp).
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & zero-GC per frame).
 */

import type { TreatType } from '../domain/gimmickTypes.ts';
import { clampToPlayArea, type RoomPlayArea } from '../navigation/roomGraph.ts';
import { getFavoriteTreatForSpecies, type SpeciesId } from '../domain/species.ts';
import {
  stepBallisticBody,
  type BallisticBodyConfig,
  type BallisticStepResult,
  type ToyVec3Like,
} from './toyPhysics.ts';

export interface TreatStimulus {
  /** Optional pool slot ID (used by Playdate Picnic Snack Scatter so each dino consumes its own treat!). */
  id?: number;
  type: TreatType;
  x: number;
  y: number;
  z: number;
  held: boolean;
  /** True while tossed through the air (enables Pterodactyl mid-air swoop-catch!). */
  airborne?: boolean;
  vx?: number;
  vy?: number;
  vz?: number;
}

export const MAX_ACTIVE_TREATS = 4;
export const TREAT_GRAVITY = -7.8;
export const TREAT_FISH_GRAVITY = -4.0;
export const MAX_TREAT_THROW_SPEED = 4.4;
export const TREAT_COLLISION_RADIUS = 0.036;
export const TREAT_HAND_DETACH_DIST = 0.48;
export const TREAT_MID_AIR_SWALLOW_SEC = 0.68;
export const TREAT_PREFERRED_RESERVE_SEC = 4.6;

/** Max sculpted bite-stage index for each treat type (`0 = whole`, `1 = half`, `2 = last morsel`). */
export function getMaxTreatBiteStage(type: TreatType): number {
  return type === 'pepper' || type === 'fish' ? 1 : 2;
}

const TREAT_BALLISTIC_CONFIG: Readonly<BallisticBodyConfig> = {
  radius: TREAT_COLLISION_RADIUS,
  gravity: TREAT_GRAVITY,
  floorRestitution: 0.42,
  floorBounceMinSpeed: 0.35,
  floorBounceHorizDamping: 0.72,
  stopHorizOnFloorSettle: true,
  wallRestitution: 0.5,
};

const FISH_BALLISTIC_CONFIG: Readonly<BallisticBodyConfig> = {
  radius: TREAT_COLLISION_RADIUS,
  gravity: TREAT_FISH_GRAVITY,
  floorRestitution: 0.42,
  floorBounceMinSpeed: 0.35,
  floorBounceHorizDamping: 0.72,
  stopHorizOnFloorSettle: true,
  wallRestitution: 0.5,
};

export interface TreatSlotState {
  id: number;
  active: boolean;
  held: boolean;
  airborne: boolean;
  type: TreatType;
  preferredSpeciesId: SpeciesId | null;
  preferredTimer: number;
  /** Non-null while a dino is actively munching through this treat's bite stages! */
  beingEatenBy: SpeciesId | null;
  /** Current sculpted bite-stage index: 0 = whole, 1 = half-eaten, 2 = last morsel / bare stem. */
  biteStage: number;
  /** True once Bite #1 lifts a floor/released treat to track right in front of `socket_mouth`. */
  eatenAttachedToMouth: boolean;
  /** Elastic bite-jolt squash (1 -> 0) fired on every chomp snap! */
  biteBounce: number;
  /** Countdown (s) for Pterodactyl's comedic mid-air fish-tail-in-beak gulp flash. */
  midAirSwallowTimer: number;
  bloomAge: number;
  squash: number;
  pos: ToyVec3Like;
  vel: ToyVec3Like;
  rot: ToyVec3Like;
  fishTrailTimer: number;
  /** Per-slot reusable stimulus object (zero per-frame GC, safe across multi-dino Playdate!). */
  stim: TreatStimulus;
}

export class TreatPoolSim {
  public readonly slots: readonly TreatSlotState[];
  private nextTreatId = 1;
  private readonly rng: () => number;
  private readonly scratchBallistic: BallisticStepResult = {
    floorHit: false,
    floorBounced: false,
    floorSettled: false,
    floorImpactSpeed: 0,
    roomBounced: false,
    roomImpactSpeed: 0,
    onSurfaceTop: false,
    supportY: 0,
  };

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    const list: TreatSlotState[] = [];
    for (let i = 0; i < MAX_ACTIVE_TREATS; i++) {
      list.push({
        id: 0,
        active: false,
        held: false,
        airborne: false,
        type: 'berry',
        preferredSpeciesId: null,
        preferredTimer: 0,
        beingEatenBy: null,
        biteStage: 0,
        eatenAttachedToMouth: false,
        biteBounce: 0,
        midAirSwallowTimer: 0,
        bloomAge: 1,
        squash: 0,
        pos: { x: 0, y: 0, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        rot: { x: 0, y: 0, z: 0 },
        fishTrailTimer: 0,
        stim: {
          id: 0,
          type: 'berry',
          x: 0,
          y: 0,
          z: 0,
          held: false,
          airborne: false,
          vx: 0,
          vy: 0,
          vz: 0,
        },
      });
    }
    this.slots = list;
  }

  public resetSlot(slot: TreatSlotState): void {
    slot.active = false;
    slot.held = false;
    slot.airborne = false;
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    slot.beingEatenBy = null;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.fishTrailTimer = 0;
    slot.vel.x = 0;
    slot.vel.y = 0;
    slot.vel.z = 0;
  }

  public clearExtraSlots(): void {
    for (let i = 1; i < this.slots.length; i++) {
      this.resetSlot(this.slots[i]);
    }
  }

  public clearAll(): void {
    for (let i = 0; i < this.slots.length; i++) {
      this.resetSlot(this.slots[i]);
    }
  }

  public findSlot(treatId?: number): TreatSlotState | null {
    if (treatId !== undefined) {
      for (let i = 0; i < this.slots.length; i++) {
        if (this.slots[i].id === treatId) return this.slots[i];
      }
      return null;
    }
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].active) return this.slots[i];
    }
    return null;
  }

  public holdTreat(type: TreatType, x: number, y: number, z: number, dt = 0): TreatSlotState {
    this.clearExtraSlots();
    const slot = this.slots[0];
    // If a dino is already finishing this treat detached at its mouth, don't yank it back into the hand!
    if (slot.active && slot.beingEatenBy !== null && slot.eatenAttachedToMouth) {
      return slot;
    }
    const sx = Number.isFinite(x) ? x : 0;
    const sy = Number.isFinite(y) ? y : 0;
    const sz = Number.isFinite(z) ? z : 0;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;

    const wasActiveAndSame = slot.active && slot.type === type;
    if (!wasActiveAndSame) {
      slot.id = this.nextTreatId++;
      slot.bloomAge = 0;
      slot.squash = 0;
      slot.beingEatenBy = null;
      slot.biteStage = 0;
      slot.eatenAttachedToMouth = false;
      slot.biteBounce = 0;
      slot.midAirSwallowTimer = 0;
    }
    slot.type = type;
    slot.active = true;
    slot.held = true;
    slot.airborne = false;
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;

    const dist = Math.hypot(sx - slot.pos.x, sy - slot.pos.y, sz - slot.pos.z);
    if (wasActiveAndSame && safeDt > 0 && dist > 0.025) {
      const k = 1 - Math.exp(-safeDt * 24);
      slot.pos.x += (sx - slot.pos.x) * k;
      slot.pos.y += (sy - slot.pos.y) * k;
      slot.pos.z += (sz - slot.pos.z) * k;
    } else {
      slot.pos.x = sx;
      slot.pos.y = sy;
      slot.pos.z = sz;
    }
    slot.vel.x = 0;
    slot.vel.y = 0;
    slot.vel.z = 0;
    return slot;
  }

  public tossTreat(
    type: TreatType,
    originX: number,
    originY: number,
    originZ: number,
    vx: number,
    vy: number,
    vz: number,
    preserveExactVelocity = false,
  ): TreatSlotState {
    this.clearExtraSlots();
    const slot = this.slots[0];
    slot.id = this.nextTreatId++;
    slot.type = type;
    slot.active = true;
    slot.held = false;
    slot.airborne = true;
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    slot.beingEatenBy = null;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.bloomAge = 0;
    slot.squash = 0;
    slot.fishTrailTimer = 0;
    slot.pos.x = Number.isFinite(originX) ? originX : 0;
    slot.pos.y = Number.isFinite(originY) ? originY : 0;
    slot.pos.z = Number.isFinite(originZ) ? originZ : 0;

    let svx = Number.isFinite(vx) ? vx : 0;
    let svy = Number.isFinite(vy) ? vy : 0;
    let svz = Number.isFinite(vz) ? vz : 0;

    // Give tossed fish an extra graceful upward loft if barely moving (for physical XR hand tosses);
    // skip when caller already solved an exact camera-frustum-framed arc!
    if (!preserveExactVelocity && type === 'fish' && svy < 1.55) {
      svy = Math.max(1.85, svy + 1.1);
    }
    const speed = Math.hypot(svx, svy, svz);
    if (speed > MAX_TREAT_THROW_SPEED) {
      const mul = MAX_TREAT_THROW_SPEED / speed;
      svx *= mul;
      svy *= mul;
      svz *= mul;
    }
    slot.vel.x = svx;
    slot.vel.y = svy;
    slot.vel.z = svz;
    return slot;
  }

  /**
   * Launches a shimmering fish in a floaty parabolic arc peaking at `targetY` (true apex height)
   * and landing near `(targetX, targetZ)` for Mini Pterodactyl mid-air catch!
   */
  public launchFishArc(
    originX: number,
    originY: number,
    originZ: number,
    targetX: number,
    targetY: number,
    targetZ: number,
  ): TreatSlotState {
    this.clearExtraSlots();
    const slot = this.slots[0];
    const g = Math.abs(TREAT_FISH_GRAVITY);
    const ox = Number.isFinite(originX) ? originX : 0;
    const oy = Number.isFinite(originY) ? originY : 0;
    const oz = Number.isFinite(originZ) ? originZ : 0;
    const tx = Number.isFinite(targetX) ? targetX : 0;
    const ty = Number.isFinite(targetY) ? targetY : oy + 0.35;
    const tz = Number.isFinite(targetZ) ? targetZ : 0;

    const apexY = Math.max(oy + 0.08, ty);
    const vy = Math.min(3.2, Math.sqrt(2 * g * (apexY - oy)));
    const tUp = vy / g;
    const tDown = Math.sqrt((2 * Math.max(0.25, apexY)) / g);
    const flightTime = Math.max(0.65, tUp + tDown);
    const vx = Math.max(-2.2, Math.min(2.2, (tx - ox) / flightTime));
    const vz = Math.max(-2.2, Math.min(2.2, (tz - oz) / flightTime));

    slot.id = this.nextTreatId++;
    slot.type = 'fish';
    slot.active = true;
    slot.held = false;
    slot.airborne = true;
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    slot.beingEatenBy = null;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.bloomAge = 0;
    slot.squash = 0;
    slot.fishTrailTimer = 0;
    slot.pos.x = ox;
    slot.pos.y = oy;
    slot.pos.z = oz;
    slot.vel.x = vx;
    slot.vel.y = vy;
    slot.vel.z = vz;
    return slot;
  }

  public spawnTreatOnFloor(
    type: TreatType,
    targetX: number,
    floorY: number,
    targetZ: number,
  ): TreatSlotState {
    this.clearExtraSlots();
    const slot = this.slots[0];
    slot.id = this.nextTreatId++;
    slot.type = type;
    slot.active = true;
    slot.held = false;
    slot.airborne = type === 'fish';
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    slot.beingEatenBy = null;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.bloomAge = 0;
    slot.squash = 0;
    slot.fishTrailTimer = 0;
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    slot.pos.x = Number.isFinite(targetX) ? targetX : 0;
    slot.pos.y = safeFloorY + (type === 'fish' ? 0.95 : 0.42);
    slot.pos.z = Number.isFinite(targetZ) ? targetZ : 0;
    slot.vel.x = (this.rng() - 0.5) * 0.35;
    slot.vel.y = type === 'fish' ? 2.15 : 0.85;
    slot.vel.z = (this.rng() - 0.5) * 0.35;
    return slot;
  }

  /**
   * Playdate Mode Picnic Snack Scatter: fans out one favorite treat per hatched species at once!
   */
  public spawnPicnicScatter(
    originX: number,
    originY: number,
    originZ: number,
    fwdX: number,
    fwdZ: number,
    speciesIds: readonly SpeciesId[],
    area: RoomPlayArea,
    fishLaunchOverride?: { origin: ToyVec3Like; velocity: ToyVec3Like } | null,
  ): number {
    const safeFloorY = Number.isFinite(area.floorY) ? area.floorY : 0;
    const ox = Number.isFinite(originX) ? originX : area.centerX;
    const oy = Number.isFinite(originY) ? originY : safeFloorY + 0.55;
    const oz = Number.isFinite(originZ) ? originZ : area.centerZ;
    const sfx = Number.isFinite(fwdX) ? fwdX : 0;
    const sfz = Number.isFinite(fwdZ) ? fwdZ : -1;
    const flen = Math.hypot(sfx, sfz);
    const fx = flen > 1e-4 ? sfx / flen : 0;
    const fz = flen > 1e-4 ? sfz / flen : -1;
    const rx = -fz;
    const rz = fx;

    const count = Math.min(this.slots.length, speciesIds.length);
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (i >= count) {
        this.resetSlot(slot);
        continue;
      }
      const sid = speciesIds[i];
      const treatType = getFavoriteTreatForSpecies(sid);
      const fan = count === 1 ? 0 : (i - (count - 1) * 0.5) * 0.56;
      const landing = clampToPlayArea(area, ox + fx * 1.15 + rx * fan, oz + fz * 1.15 + rz * fan);

      slot.id = this.nextTreatId++;
      slot.type = treatType;
      slot.active = true;
      slot.held = false;
      slot.airborne = true;
      slot.preferredSpeciesId = sid;
      slot.preferredTimer = TREAT_PREFERRED_RESERVE_SEC;
      slot.beingEatenBy = null;
      slot.biteStage = 0;
      slot.eatenAttachedToMouth = false;
      slot.biteBounce = 0;
      slot.midAirSwallowTimer = 0;
      slot.bloomAge = 0;
      slot.squash = 0;
      slot.fishTrailTimer = 0;
      slot.pos.x = ox;
      slot.pos.y = Math.max(safeFloorY + 0.55, oy);
      slot.pos.z = oz;

      if (treatType === 'fish') {
        if (
          fishLaunchOverride &&
          Number.isFinite(fishLaunchOverride.origin.x) &&
          Number.isFinite(fishLaunchOverride.origin.y) &&
          Number.isFinite(fishLaunchOverride.origin.z) &&
          Number.isFinite(fishLaunchOverride.velocity.x) &&
          Number.isFinite(fishLaunchOverride.velocity.y) &&
          Number.isFinite(fishLaunchOverride.velocity.z)
        ) {
          slot.pos.x = fishLaunchOverride.origin.x;
          slot.pos.y = fishLaunchOverride.origin.y;
          slot.pos.z = fishLaunchOverride.origin.z;
          slot.vel.x = fishLaunchOverride.velocity.x;
          slot.vel.y = fishLaunchOverride.velocity.y;
          slot.vel.z = fishLaunchOverride.velocity.z;
        } else {
          const g = Math.abs(TREAT_FISH_GRAVITY);
          const apexY = Math.max(slot.pos.y + 0.14, safeFloorY + 1.05);
          const vy = Math.min(3.2, Math.sqrt(2 * g * (apexY - slot.pos.y)));
          const flightTime = Math.max(0.75, vy / g + Math.sqrt((2 * Math.max(0.15, apexY - safeFloorY)) / g));
          const vx = Math.max(-2.1, Math.min(2.1, (landing.x - slot.pos.x) / flightTime));
          const vz = Math.max(-2.1, Math.min(2.1, (landing.z - slot.pos.z) / flightTime));
          slot.vel.x = vx;
          slot.vel.y = vy;
          slot.vel.z = vz;
        }
      } else {
        const flightTime = 0.68;
        const vx = Math.max(-2.4, Math.min(2.4, (landing.x - slot.pos.x) / flightTime));
        const vz = Math.max(-2.4, Math.min(2.4, (landing.z - slot.pos.z) / flightTime));
        const vy = Math.max(
          1.35,
          (safeFloorY + 0.04 - slot.pos.y - 0.5 * TREAT_GRAVITY * flightTime * flightTime) / flightTime,
        );
        slot.vel.x = vx;
        slot.vel.y = Math.min(2.8, vy);
        slot.vel.z = vz;
      }
    }
    return count;
  }

  public claimTreatForEating(
    treatId: number | undefined,
    speciesId: SpeciesId,
    keepHeld = false,
  ): TreatSlotState | null {
    const slot = this.findSlot(treatId);
    if (!slot || !slot.active) return null;
    slot.beingEatenBy = speciesId;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.airborne = false;
    slot.vel.x = 0;
    slot.vel.y = 0;
    slot.vel.z = 0;
    if (!keepHeld) {
      slot.held = false;
    }
    return slot;
  }

  public advanceTreatBite(
    treatId: number | undefined,
    biteStage: number,
    maxStage: number,
    attachToMouth: boolean,
  ): TreatSlotState | null {
    const slot = this.findSlot(treatId);
    if (!slot || !slot.active) return null;
    const clampedMax = Math.max(0, maxStage);
    slot.biteStage = Math.max(0, Math.min(clampedMax, biteStage));
    slot.biteBounce = 1.0;
    slot.squash = 0.24;
    if (attachToMouth && !slot.held) {
      slot.eatenAttachedToMouth = true;
    }
    return slot;
  }

  public startMidAirFishSwallow(treatId: number | undefined, speciesId: SpeciesId): TreatSlotState | null {
    const slot = this.findSlot(treatId);
    if (!slot || !slot.active) return null;
    slot.beingEatenBy = speciesId;
    slot.held = false;
    slot.airborne = false;
    slot.vel.x = 0;
    slot.vel.y = 0;
    slot.vel.z = 0;
    slot.biteStage = 1;
    slot.eatenAttachedToMouth = true;
    slot.biteBounce = 1.0;
    slot.midAirSwallowTimer = TREAT_MID_AIR_SWALLOW_SEC;
    return slot;
  }

  /**
   * Keeps any bitten treat smoothly anchored at the dino's mouth (or detaches from hand if pulled > 48cm away).
   */
  public syncEatenTreatMouthAnchor(
    speciesId: SpeciesId,
    mouthX: number,
    mouthY: number,
    mouthZ: number,
    fwdX: number,
    fwdY: number,
    fwdZ: number,
    dt: number,
  ): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
    const hasValidMouth = Number.isFinite(mouthX) && Number.isFinite(mouthY) && Number.isFinite(mouthZ);
    const sfx = Number.isFinite(fwdX) ? fwdX : 0;
    const sfy = Number.isFinite(fwdY) ? fwdY : 0;
    const sfz = Number.isFinite(fwdZ) ? fwdZ : 1;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.active || slot.beingEatenBy !== speciesId) continue;

      if (slot.midAirSwallowTimer > 0) {
        slot.midAirSwallowTimer -= safeDt;
        if (slot.midAirSwallowTimer <= 0) {
          this.resetSlot(slot);
          continue;
        }
      }

      if (!hasValidMouth) continue;

      const distToMouth = Math.hypot(slot.pos.x - mouthX, slot.pos.y - mouthY, slot.pos.z - mouthZ);
      if (slot.held && distToMouth > TREAT_HAND_DETACH_DIST) {
        slot.held = false;
        slot.eatenAttachedToMouth = true;
      }

      if (slot.eatenAttachedToMouth && !slot.held) {
        let fwdOffset = 0.032;
        let upOffset = -0.008;
        if (slot.midAirSwallowTimer > 0) {
          const elapsed = TREAT_MID_AIR_SWALLOW_SEC - slot.midAirSwallowTimer;
          if (elapsed < 0.38) {
            // Proudly holding wiggling fish tail right in the beak!
            fwdOffset = 0.044;
            upOffset = -0.006;
          } else if (elapsed < 0.56) {
            // Skyward raptor toss-up pop synced to `fish_gulp_soar` f13-f15!
            const tossP = (elapsed - 0.38) / 0.18;
            fwdOffset = 0.044 * (1 - tossP * 0.45);
            upOffset = Math.sin(tossP * Math.PI) * 0.068;
          } else {
            // Diving smoothly straight down the gullet on `fish_gulp_soar` f17 gulp!
            const gulpP = Math.min(1, (elapsed - 0.56) / 0.12);
            fwdOffset = 0.024 * (1 - gulpP);
            upOffset = -0.012 * gulpP;
          }
        }
        const targetX = mouthX + sfx * fwdOffset;
        const targetY = mouthY + sfy * fwdOffset + upOffset;
        const targetZ = mouthZ + sfz * fwdOffset;
        const k = safeDt > 0 ? 1 - Math.exp(-safeDt * 28) : 0;
        slot.pos.x += (targetX - slot.pos.x) * k;
        slot.pos.y += (targetY - slot.pos.y) * k;
        slot.pos.z += (targetZ - slot.pos.z) * k;

        const yaw = Math.atan2(sfx, sfz);
        if (slot.midAirSwallowTimer > 0) {
          const elapsed = TREAT_MID_AIR_SWALLOW_SEC - slot.midAirSwallowTimer;
          // Cheeky wiggling fish tail sticking out of beak -> flips smoothly skyward on toss-up!
          const wiggle = Math.sin(slot.midAirSwallowTimer * 46) * (elapsed < 0.38 ? 0.3 : 0.16);
          const tossSpin = elapsed >= 0.38 ? Math.min(1, (elapsed - 0.38) / 0.18) * 1.4 : 0;
          slot.rot.x = 0.18 - tossSpin;
          slot.rot.y = yaw + wiggle;
          slot.rot.z = wiggle * 0.5;
        } else {
          slot.rot.x = 0;
          slot.rot.y = yaw + 0.35;
          slot.rot.z = 0;
        }
      }
    }
  }

  public finishEatenTreatsBy(speciesId: SpeciesId, includeMidAirSwallow = false): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.active || slot.beingEatenBy !== speciesId) continue;
      if (!includeMidAirSwallow && slot.midAirSwallowTimer > 0) continue;
      this.resetSlot(slot);
    }
  }

  public consumeTreat(treatId?: number): void {
    if (treatId !== undefined) {
      for (let i = 0; i < this.slots.length; i++) {
        const slot = this.slots[i];
        if (slot.active && slot.id === treatId) {
          this.resetSlot(slot);
          return;
        }
      }
      return;
    }
    this.clearAll();
  }

  public isTreatGrabbable(): boolean {
    const slot = this.slots[0];
    return slot.active && !slot.held && slot.beingEatenBy === null;
  }

  public getActiveTreatType(): TreatType {
    return this.slots[0].type;
  }

  public hitTestTreatPoint(x: number, y: number, z: number, radius = 0.18): boolean {
    const slot = this.slots[0];
    if (!slot.active || slot.held || slot.beingEatenBy !== null) return false;
    return Math.hypot(x - slot.pos.x, y - slot.pos.y, z - slot.pos.z) <= radius;
  }

  public getActiveTreatCount(): number {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].active && this.slots[i].beingEatenBy === null) n++;
    }
    return n;
  }

  private buildStimulus(slot: TreatSlotState): TreatStimulus {
    const stim = slot.stim;
    stim.id = slot.id;
    stim.type = slot.type;
    stim.x = slot.pos.x;
    stim.y = slot.pos.y;
    stim.z = slot.pos.z;
    stim.held = slot.held;
    stim.airborne = slot.airborne;
    stim.vx = slot.vel.x;
    stim.vy = slot.vel.y;
    stim.vz = slot.vel.z;
    return stim;
  }

  public getTreatStimulus(): TreatStimulus | null {
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].active && this.slots[i].beingEatenBy === null) {
        return this.buildStimulus(this.slots[i]);
      }
    }
    return null;
  }

  /**
   * Playdate-aware treat selector: routes each dino to its own favorite Picnic treat first,
   * falling back to any unreserved (single or expired-reservation) active treat!
   */
  public getTreatStimulusForSpecies(speciesId: SpeciesId): TreatStimulus | null {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.active && slot.beingEatenBy === null && slot.preferredSpeciesId === speciesId) {
        return this.buildStimulus(slot);
      }
    }
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (
        slot.active &&
        slot.beingEatenBy === null &&
        (slot.preferredSpeciesId === null || slot.preferredTimer <= 0)
      ) {
        return this.buildStimulus(slot);
      }
    }
    return null;
  }

  /**
   * Advances ballistic flight, floor bounces, room-wall clamping, squash/bloom timers, and fish trail ticks.
   * Zero allocations, NaN-safe `dt`.
   */
  public step(dt: number, area: RoomPlayArea, onFishTrail?: (slot: TreatSlotState) => void): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const safeDt = Math.min(0.05, dt);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;

      if (slot.preferredTimer > 0) {
        slot.preferredTimer = Math.max(0, slot.preferredTimer - safeDt);
      }
      if (slot.bloomAge < 1) {
        slot.bloomAge = Math.min(1, slot.bloomAge + safeDt / 0.3);
      }
      if (slot.squash > 0.001) {
        slot.squash *= Math.exp(-safeDt * 12);
      } else {
        slot.squash = 0;
      }
      if (slot.biteBounce > 0.001) {
        slot.biteBounce *= Math.exp(-safeDt * 14);
      } else {
        slot.biteBounce = 0;
      }

      if (!slot.held && !slot.eatenAttachedToMouth) {
        const ballisticRes = stepBallisticBody(
          slot.pos,
          slot.vel,
          area,
          slot.type === 'fish' ? FISH_BALLISTIC_CONFIG : TREAT_BALLISTIC_CONFIG,
          safeDt,
          this.scratchBallistic,
        );
        if (ballisticRes.floorBounced) {
          slot.squash = Math.min(0.28, ballisticRes.floorImpactSpeed * 0.09);
        } else if (ballisticRes.floorSettled) {
          slot.airborne = false;
        }
        const minY = area.floorY + TREAT_COLLISION_RADIUS;
        if (slot.pos.y <= minY + 0.04 && Math.abs(slot.vel.y) <= 0.25) {
          slot.airborne = false;
        }

        if (slot.type === 'fish' && slot.airborne) {
          slot.fishTrailTimer += safeDt;
          if (slot.fishTrailTimer >= 0.065) {
            slot.fishTrailTimer = 0;
            onFishTrail?.(slot);
          }
        }
      }

      if (!slot.eatenAttachedToMouth) {
        if (slot.type === 'fish' && slot.airborne) {
          slot.rot.y += safeDt * 4.5;
          slot.rot.x += safeDt * 3.8;
        } else {
          slot.rot.x *= Math.exp(-safeDt * 10);
          slot.rot.y += safeDt * (slot.beingEatenBy ? 0.6 : 1.8);
          slot.rot.z *= Math.exp(-safeDt * 10);
        }
      }
    }
  }
}
