/**
 * Pure-TS Baby Brachiosaurus Long-Neck Flower Ring-Toss simulation.
 *
 * Owns `FlowerRingStimulus`, monotonic `id` increments on hold & release, analytic
 * `tossToward()` arc solver (`flightTime = 0.72`), `stepBallisticBody()` with floaty
 * `FISH_GRAVITY = -4.0`, and `11.0 s` auto-clear TTL.
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & zero-GC per frame).
 */

import type { RoomPlayArea } from '../navigation/roomGraph.ts';
import {
  stepBallisticBody,
  type BallisticBodyConfig,
  type BallisticStepResult,
  type ToyVec3Like,
} from './toyPhysics.ts';

export interface FlowerRingStimulus {
  id: number;
  active: boolean;
  heldByUser: boolean;
  x: number;
  y: number;
  z: number;
}

export const FLOWER_RING_MAX_THROW_SPEED = 4.4;
export const FLOWER_RING_GRAVITY = -4.0;
export const FLOWER_RING_FLOOR_Y_OFFSET = 0.025;
export const FLOWER_RING_OUTER_RADIUS = 0.075;
export const FLOWER_RING_TOSS_FLIGHT_TIME = 0.72;
export const FLOWER_RING_TTL_SEC = 11.0;

const FLOWER_RING_BALLISTIC_CONFIG: Readonly<BallisticBodyConfig> = {
  radius: FLOWER_RING_FLOOR_Y_OFFSET,
  roomCollisionRadius: FLOWER_RING_OUTER_RADIUS,
  gravity: FLOWER_RING_GRAVITY,
  floorRestitution: 0.28,
  floorBounceMinSpeed: 0.5, // 0.5 * 0.28 = 0.14 m/s exact settle threshold
  floorBounceHorizDamping: 0.68,
  floorRollDrag: 8.0,
  floorStopSpeed: 0.04,
  wallRestitution: 0.55,
};

export class FlowerRingSim {
  public active = false;
  public held = false;
  public id = 0;
  public age = 0;
  public bloomAge = 1;
  public spinYaw = 0;
  public readonly pos: ToyVec3Like = { x: 0, y: 0, z: 0 };
  public readonly vel: ToyVec3Like = { x: 0, y: 0, z: 0 };

  private nextId = 1;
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
  private readonly scratchStim: FlowerRingStimulus = {
    id: 0,
    active: true,
    heldByUser: false,
    x: 0,
    y: 0,
    z: 0,
  };

  public hold(x: number, y: number, z: number): void {
    if (!this.active || !this.held) {
      this.id = this.nextId++;
      this.bloomAge = 0;
    }
    this.active = true;
    this.held = true;
    this.age = 0;
    this.pos.x = Number.isFinite(x) ? x : 0;
    this.pos.y = Number.isFinite(y) ? y : FLOWER_RING_FLOOR_Y_OFFSET;
    this.pos.z = Number.isFinite(z) ? z : 0;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
  }

  public release(ox: number, oy: number, oz: number, vx: number, vy: number, vz: number): void {
    this.id = this.nextId++;
    this.active = true;
    this.held = false;
    this.age = 0;
    if (this.bloomAge >= 1) this.bloomAge = 0.25;
    this.pos.x = Number.isFinite(ox) ? ox : 0;
    this.pos.y = Number.isFinite(oy) ? oy : FLOWER_RING_FLOOR_Y_OFFSET;
    this.pos.z = Number.isFinite(oz) ? oz : 0;
    let svx = Number.isFinite(vx) ? vx : 0;
    let svy = Number.isFinite(vy) ? vy : 0;
    let svz = Number.isFinite(vz) ? vz : 0;
    const speed = Math.hypot(svx, svy, svz);
    if (speed > FLOWER_RING_MAX_THROW_SPEED) {
      const mul = FLOWER_RING_MAX_THROW_SPEED / speed;
      svx *= mul;
      svy *= mul;
      svz *= mul;
    }
    this.vel.x = svx;
    this.vel.y = svy;
    this.vel.z = svz;
  }

  public tossToward(
    ox: number,
    oy: number,
    oz: number,
    targetX: number,
    targetY: number,
    targetZ: number,
  ): void {
    const sox = Number.isFinite(ox) ? ox : 0;
    const soy = Number.isFinite(oy) ? oy : 0.6;
    const soz = Number.isFinite(oz) ? oz : 0;
    const stx = Number.isFinite(targetX) ? targetX : sox;
    const sty = Number.isFinite(targetY) ? targetY : soy;
    const stz = Number.isFinite(targetZ) ? targetZ : soz - 0.5;
    const ft = FLOWER_RING_TOSS_FLIGHT_TIME;
    const vx = Math.max(-2.6, Math.min(2.6, (stx - sox) / ft));
    const vz = Math.max(-2.6, Math.min(2.6, (stz - soz) / ft));
    const vy = Math.max(1.6, Math.min(3.4, (sty - soy - 0.5 * FLOWER_RING_GRAVITY * ft * ft) / ft));
    this.release(sox, soy, soz, vx, vy, vz);
  }

  public clear(): void {
    this.active = false;
    this.held = false;
    this.age = 0;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
  }

  public getStimulus(): FlowerRingStimulus | null {
    if (!this.active) return null;
    this.scratchStim.id = this.id;
    this.scratchStim.active = true;
    this.scratchStim.heldByUser = this.held;
    this.scratchStim.x = this.pos.x;
    this.scratchStim.y = this.pos.y;
    this.scratchStim.z = this.pos.z;
    return this.scratchStim;
  }

  /**
   * Advances flower ring bloom, floaty flight physics, spin, and 11.0 s TTL.
   * Returns `true` if the ring auto-cleared due to TTL expiration.
   */
  public step(dt: number, area: RoomPlayArea): boolean {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return false;
    const safeDt = Math.min(0.05, dt);

    if (this.bloomAge < 1) {
      this.bloomAge = Math.min(1, this.bloomAge + safeDt / 0.3);
    }

    if (this.held) return false;

    this.age += safeDt;
    stepBallisticBody(this.pos, this.vel, area, FLOWER_RING_BALLISTIC_CONFIG, safeDt, this.scratchBallistic);
    this.spinYaw += safeDt * 4.2;

    if (this.age > FLOWER_RING_TTL_SEC) {
      this.clear();
      return true;
    }
    return false;
  }
}
