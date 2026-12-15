/**
 * Pure-TS Fetch Ball & Lv 7 Musical Rainbow Fetch Ball simulation.
 *
 * Owns `BallStimulus`, `stepBallisticBody()` room-bouncing physics, `ballFetchable` vs
 * `ballActive` passive-rest separation (prevents FETCH_RETURN <-> HAPPY_HOP loops),
 * 4-style Playdate buddy-pass arc solver, rainbow bounce note counter, and zero-GC
 * point/ray hit-testing.
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & zero-GC per frame).
 */

import type { RoomPlayArea } from '../navigation/roomGraph.ts';
import {
  FETCH_BALL_RADIUS,
  stepBallisticBody,
  type BallisticBodyConfig,
  type BallisticStepResult,
  type ToyVec3Like,
} from './toyPhysics.ts';

export { FETCH_BALL_RADIUS };

export interface BallStimulus {
  active: boolean;
  carried: boolean;
  x: number;
  y: number;
  z: number;
}

export type BuddyPassStyle = 'bat' | 'nudge' | 'arc' | 'aerial';

export const FETCH_BALL_GRAVITY = -7.8;
export const MAX_INDOOR_THROW_SPEED = 4.4;
export const FETCH_BALL_FLOOR_BOUNCE_MIN_SPEED = 0.45;
export const FETCH_BALL_WALL_BOUNCE_MIN_SPEED = 0.4;

const FETCH_BALL_BALLISTIC_CONFIG: Readonly<BallisticBodyConfig> = {
  radius: FETCH_BALL_RADIUS,
  gravity: FETCH_BALL_GRAVITY,
  floorRestitution: 0.68,
  floorBounceMinSpeed: FETCH_BALL_FLOOR_BOUNCE_MIN_SPEED,
  floorBounceHorizDamping: 0.88,
  floorRollDrag: 2.2,
  floorStopSpeed: 0.035,
  wallRestitution: 0.76,
};

export type FetchBallBounceCallback = (
  intensity: number,
  rainbowNoteIdx: number | undefined,
  x: number,
  y: number,
  z: number,
) => void;

export interface FetchBallStepResult {
  supportY: number;
  bounced: boolean;
  bounceIntensity: number;
  /** Defined when `rainbowMode` is enabled and at least one bounce occurred this step. */
  rainbowNoteIdx: number | undefined;
  /** Number of bounce events emitted during this step (0, 1, or 2 if floor + wall hit together). */
  bounceCount: number;
}

export class FetchBallSim {
  public active = false;
  public fetchable = false;
  public carried = false;
  public heldByUser = false;
  public bloomAge = 1;
  public squash = 0;
  public rainbowMode = false;
  public bounceNoteIdx = 0;
  public lastSupportY = 0;
  public readonly pos: ToyVec3Like = { x: 0, y: FETCH_BALL_RADIUS, z: 0 };
  public readonly vel: ToyVec3Like = { x: 0, y: 0, z: 0 };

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
  private readonly scratchStim: BallStimulus = {
    active: true,
    carried: false,
    x: 0,
    y: 0,
    z: 0,
  };
  private readonly scratchStepResult: FetchBallStepResult = {
    supportY: 0,
    bounced: false,
    bounceIntensity: 0,
    rainbowNoteIdx: undefined,
    bounceCount: 0,
  };

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  public hold(x: number, y: number, z: number, dt = 0): void {
    const sx = Number.isFinite(x) ? x : 0;
    const sy = Number.isFinite(y) ? y : FETCH_BALL_RADIUS;
    const sz = Number.isFinite(z) ? z : 0;
    const wasActive = this.active;
    if (!wasActive) {
      this.bloomAge = 0;
      this.squash = 0;
    }
    this.active = true;
    this.fetchable = false;
    this.carried = false;
    this.heldByUser = true;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
    const dist = Math.hypot(sx - this.pos.x, sy - this.pos.y, sz - this.pos.z);
    if (wasActive && safeDt > 0 && dist > 0.025) {
      const k = 1 - Math.exp(-safeDt * 24);
      this.pos.x += (sx - this.pos.x) * k;
      this.pos.y += (sy - this.pos.y) * k;
      this.pos.z += (sz - this.pos.z) * k;
    } else {
      this.pos.x = sx;
      this.pos.y = sy;
      this.pos.z = sz;
    }
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
  }

  public throwBall(ox: number, oy: number, oz: number, vx: number, vy: number, vz: number): void {
    if (!this.active) this.bloomAge = 0;
    this.squash = 0;
    this.active = true;
    this.fetchable = true;
    this.carried = false;
    this.heldByUser = false;
    this.pos.x = Number.isFinite(ox) ? ox : 0;
    this.pos.y = Number.isFinite(oy) ? oy : FETCH_BALL_RADIUS;
    this.pos.z = Number.isFinite(oz) ? oz : 0;
    let svx = Number.isFinite(vx) ? vx : 0;
    let svy = Number.isFinite(vy) ? vy : 0;
    let svz = Number.isFinite(vz) ? vz : 0;
    const speed = Math.hypot(svx, svy, svz);
    if (speed > MAX_INDOOR_THROW_SPEED) {
      const mul = MAX_INDOOR_THROW_SPEED / speed;
      svx *= mul;
      svy *= mul;
      svz *= mul;
    }
    this.vel.x = svx;
    this.vel.y = svy;
    this.vel.z = svz;
  }

  public launchBuddyPass(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toZ: number,
    passStyle: BuddyPassStyle,
  ): void {
    const sfx = Number.isFinite(fromX) ? fromX : 0;
    const sfy = Number.isFinite(fromY) ? fromY : 0;
    const sfz = Number.isFinite(fromZ) ? fromZ : 0;
    const stx = Number.isFinite(toX) ? toX : sfx;
    const stz = Number.isFinite(toZ) ? toZ : sfz + 0.5;
    const dx = stx - sfx;
    const dz = stz - sfz;
    const horizDist = Math.max(0.35, Math.hypot(dx, dz));
    const baseTime = Math.max(0.46, Math.min(0.84, horizDist / 2.15));

    let flightTime: number;
    let vy: number;
    switch (passStyle) {
      case 'nudge':
        flightTime = baseTime * 0.88;
        vy = 0.95;
        break;
      case 'arc':
        flightTime = baseTime * 1.15;
        vy = Math.min(3.2, 0.5 * Math.abs(FETCH_BALL_GRAVITY) * flightTime * 0.95);
        break;
      case 'aerial':
        flightTime = baseTime * 0.96;
        vy = 2.15;
        break;
      case 'bat':
        flightTime = baseTime;
        vy = Math.min(2.6, 0.5 * Math.abs(FETCH_BALL_GRAVITY) * flightTime * 0.78);
        break;
    }

    let vx = dx / flightTime;
    let vz = dz / flightTime;
    const horizSpeed = Math.hypot(vx, vz);
    if (horizSpeed > 2.95) {
      const mul = 2.95 / horizSpeed;
      vx *= mul;
      vz *= mul;
    }
    this.lastSupportY = sfy;
    this.throwBall(sfx, sfy + (passStyle === 'arc' ? 0.28 : 0.14), sfz, vx, vy, vz);
    this.squash = 0.24;
  }

  /** Gently nudges a resting (non-fetchable) ball toward a target point for a playful invitation! */
  public nudgeToward(targetX: number, targetZ: number, speedMps = 1.15): boolean {
    if (!this.active || this.fetchable || this.carried || this.heldByUser) return false;
    if (!Number.isFinite(targetX) || !Number.isFinite(targetZ) || !Number.isFinite(speedMps)) {
      return false;
    }
    const dx = targetX - this.pos.x;
    const dz = targetZ - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const nx = dist > 1e-4 ? dx / dist : 0;
    const nz = dist > 1e-4 ? dz / dist : 1;
    const safeSpeed = Math.max(0.2, Math.min(2.0, speedMps));
    this.vel.x = nx * safeSpeed;
    this.vel.y = 0.28;
    this.vel.z = nz * safeSpeed;
    this.squash = 0.22;
    return true;
  }

  public setCarriedByDino(carried: boolean): void {
    this.carried = carried;
    if (carried) {
      this.heldByUser = false;
      this.vel.x = 0;
      this.vel.y = 0;
      this.vel.z = 0;
    }
  }

  public dropAt(x: number, floorY: number, z: number): void {
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    this.carried = false;
    this.fetchable = false; // Ball rests visibly at player's feet until thrown again!
    this.heldByUser = false;
    this.active = true;
    this.lastSupportY = safeFloorY;
    this.pos.x = Number.isFinite(x) ? x : 0;
    this.pos.y = safeFloorY + 0.14;
    this.pos.z = Number.isFinite(z) ? z : 0;
    this.vel.x = (this.rng() - 0.5) * 0.25;
    this.vel.y = 0.4;
    this.vel.z = (this.rng() - 0.5) * 0.25;
  }

  public hide(): void {
    this.active = false;
    this.fetchable = false;
    this.carried = false;
    this.heldByUser = false;
    this.squash = 0;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
  }

  public setRainbowMode(enabled: boolean): void {
    this.rainbowMode = enabled;
  }

  public isGrabbable(): boolean {
    return this.active && !this.carried && !this.heldByUser;
  }

  public hitTestPoint(x: number, y: number, z: number, radius = 0.22): boolean {
    if (!this.isGrabbable()) return false;
    return Math.hypot(x - this.pos.x, y - this.pos.y, z - this.pos.z) <= radius;
  }

  public hitTestRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    radius = 0.18,
  ): boolean {
    if (!this.isGrabbable()) return false;
    const vx = this.pos.x - ox;
    const vy = this.pos.y - oy;
    const vz = this.pos.z - oz;
    const along = vx * dx + vy * dy + vz * dz;
    if (along <= 0) return false;
    const dirLenSq = dx * dx + dy * dy + dz * dz;
    if (dirLenSq < 1e-8) return false;
    const invLenSq = 1 / dirLenSq;
    const px = ox + dx * along * invLenSq;
    const py = oy + dy * along * invLenSq;
    const pz = oz + dz * along * invLenSq;
    const ex = this.pos.x - px;
    const ey = this.pos.y - py;
    const ez = this.pos.z - pz;
    return ex * ex + ey * ey + ez * ez <= radius * radius;
  }

  public getStimulus(): BallStimulus | null {
    if (!this.active || this.heldByUser || (!this.fetchable && !this.carried)) return null;
    this.scratchStim.active = this.active;
    this.scratchStim.carried = this.carried;
    this.scratchStim.x = this.pos.x;
    this.scratchStim.y = this.pos.y;
    this.scratchStim.z = this.pos.z;
    return this.scratchStim;
  }

  private recordBounce(
    intensity: number,
    out: FetchBallStepResult,
    onBounce?: FetchBallBounceCallback,
  ): void {
    let note: number | undefined;
    if (this.rainbowMode) {
      note = this.bounceNoteIdx++;
    }
    out.bounced = true;
    if (intensity > out.bounceIntensity) out.bounceIntensity = intensity;
    out.rainbowNoteIdx = note;
    out.bounceCount += 1;
    onBounce?.(intensity, note, this.pos.x, this.pos.y, this.pos.z);
  }

  public step(
    dt: number,
    area: RoomPlayArea,
    carrierMouth?: ToyVec3Like | null,
    onBounce?: FetchBallBounceCallback,
    out: FetchBallStepResult = this.scratchStepResult,
  ): FetchBallStepResult {
    const safeFloorY = Number.isFinite(area.floorY) ? area.floorY : 0;
    out.supportY = safeFloorY;
    out.bounced = false;
    out.bounceIntensity = 0;
    out.rainbowNoteIdx = undefined;
    out.bounceCount = 0;

    if (!this.active || !Number.isFinite(dt) || dt <= 0) {
      this.lastSupportY = safeFloorY;
      return out;
    }
    const safeDt = Math.min(0.05, dt);

    if (this.bloomAge < 1) {
      this.bloomAge = Math.min(1, this.bloomAge + safeDt / 0.3);
    }
    if (this.squash > 0.001) {
      this.squash *= Math.exp(-safeDt * 13);
    } else {
      this.squash = 0;
    }

    if (this.carried) {
      if (
        carrierMouth &&
        Number.isFinite(carrierMouth.x) &&
        Number.isFinite(carrierMouth.y) &&
        Number.isFinite(carrierMouth.z)
      ) {
        this.pos.x = carrierMouth.x;
        this.pos.y = carrierMouth.y;
        this.pos.z = carrierMouth.z;
      }
      this.lastSupportY = safeFloorY;
      return out;
    }

    if (this.heldByUser) {
      this.lastSupportY = safeFloorY;
      return out;
    }

    const res = stepBallisticBody(
      this.pos,
      this.vel,
      area,
      FETCH_BALL_BALLISTIC_CONFIG,
      safeDt,
      this.scratchBallistic,
    );
    out.supportY = res.supportY;
    this.lastSupportY = res.supportY;

    if (res.floorBounced) {
      this.squash = Math.min(0.32, res.floorImpactSpeed * 0.085);
      this.recordBounce(Math.min(1, res.floorImpactSpeed / 3.5), out, onBounce);
    }

    if (res.roomBounced && res.roomImpactSpeed > FETCH_BALL_WALL_BOUNCE_MIN_SPEED) {
      this.recordBounce(Math.min(1, res.roomImpactSpeed / 3.5), out, onBounce);
    }

    return out;
  }
}
