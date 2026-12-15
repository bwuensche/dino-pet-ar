/**
 * Pure-TS Melon Bowling simulation (3-pin triangle layout, melon rolling/friction/wall bounce,
 * pin knock physics, strike batching, and resting auto-despawn) for Baby Triceratops (`trike_baby`).
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & zero-GC per frame).
 */

import { clampToPlayArea, type RoomPlayArea } from '../navigation/roomGraph.ts';
import {
  BOWLING_MELON_RADIUS,
  stepBallisticBody,
  type BallisticBodyConfig,
  type BallisticStepResult,
  type ToyVec3Like,
} from './toyPhysics.ts';

export interface MelonStimulus {
  active: boolean;
  heldByUser: boolean;
  x: number;
  y: number;
  z: number;
  moving: boolean;
  /** Optional target center of standing Bowling Blocks so the Triceratops aims its head-nudge! */
  targetBlockX?: number;
  targetBlockZ?: number;
}

export const MAX_BOWLING_PINS = 3;
export const BOWLING_GRAVITY = -7.8;
export const BOWLING_MAX_THROW_SPEED = 3.6;
export const BOWLING_PIN_COLLISION_EXTRA_RADIUS = 0.068;
export const BOWLING_PIN_BASE_Y_OFFSET = 0.0745;
export const BOWLING_PIN_FLOOR_MIN_Y_OFFSET = 0.04;
export const BOWLING_STRIKE_BATCH_SEC = 0.22;
export const BOWLING_PIN_FADE_START_SEC = 2.6;
export const BOWLING_PIN_FADE_DUR_SEC = 0.8;
export const BOWLING_IDLE_DESPAWN_SEC = 5.0;

const MELON_BALLISTIC_CONFIG: Readonly<BallisticBodyConfig> = {
  radius: BOWLING_MELON_RADIUS,
  gravity: BOWLING_GRAVITY,
  floorRestitution: 0.35,
  floorBounceMinSpeed: 0.35,
  floorRollDrag: 1.45,
  floorStopSpeed: 0.04,
  applyRollDragOnBounce: true,
  wallRestitution: 0.58,
};

const PIN_BALLISTIC_CONFIG: Readonly<BallisticBodyConfig> = {
  radius: BOWLING_PIN_FLOOR_MIN_Y_OFFSET,
  gravity: BOWLING_GRAVITY,
  floorRestitution: 0.35,
  floorBounceMinSpeed: 0.35,
  floorRollDrag: 4.0,
  applyRollDragOnBounce: true,
  wallRestitution: 0,
  resolveRoomCollision: false,
};

/** 3-pin triangle layout offsets `[rightM, forwardM]` relative to pin triangle center. */
export const BOWLING_TRIANGLE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, -0.09],
  [-0.105, 0.09],
  [0.105, 0.09],
];

export interface BowlingPinSlotState {
  active: boolean;
  knocked: boolean;
  fadeTimer: number;
  opacity: number;
  bloomAge: number;
  bloomDelay: number;
  pos: ToyVec3Like;
  vel: ToyVec3Like;
  rot: ToyVec3Like;
  rotVel: ToyVec3Like;
}

export interface BowlingStepResult {
  melonSupportY: number;
  melonBounced: boolean;
  melonBounceIntensity: number;
  strikeKnockedCount: number;
  strikePosX: number;
  strikePosY: number;
  strikePosZ: number;
  autoCleared: boolean;
}

export class BowlingSim {
  public melonActive = false;
  public melonHeldByUser = false;
  public melonBloomAge = 1;
  public melonSquash = 0;
  public melonIdleTimer = 0;
  public lastMelonSupportY = 0;
  public laneNonce = 0;
  public readonly melonPos: ToyVec3Like = { x: 0, y: BOWLING_MELON_RADIUS, z: 0 };
  public readonly melonVel: ToyVec3Like = { x: 0, y: 0, z: 0 };
  public readonly pins: readonly BowlingPinSlotState[];

  private pendingKnocked = 0;
  private strikeBatchTimer = 0;
  private readonly lastHitPos: ToyVec3Like = { x: 0, y: 0, z: 0 };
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
  private readonly scratchStim: MelonStimulus = {
    active: true,
    heldByUser: false,
    x: 0,
    y: 0,
    z: 0,
    moving: false,
    targetBlockX: undefined,
    targetBlockZ: undefined,
  };
  private readonly scratchResult: BowlingStepResult = {
    melonSupportY: 0,
    melonBounced: false,
    melonBounceIntensity: 0,
    strikeKnockedCount: 0,
    strikePosX: 0,
    strikePosY: 0,
    strikePosZ: 0,
    autoCleared: false,
  };

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    const pinList: BowlingPinSlotState[] = [];
    for (let i = 0; i < MAX_BOWLING_PINS; i++) {
      pinList.push({
        active: false,
        knocked: false,
        fadeTimer: 0,
        opacity: 1,
        bloomAge: 1,
        bloomDelay: i * 0.06,
        pos: { x: 0, y: 0, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        rot: { x: 0, y: i * 0.4, z: 0 },
        rotVel: { x: 0, y: 0, z: 0 },
      });
    }
    this.pins = pinList;
  }

  public holdMelon(x: number, y: number, z: number): void {
    if (!this.melonActive) this.melonBloomAge = 0;
    this.melonSquash = 0;
    this.melonActive = true;
    this.melonHeldByUser = true;
    this.melonIdleTimer = 0;
    this.melonPos.x = Number.isFinite(x) ? x : 0;
    this.melonPos.y = Number.isFinite(y) ? y : BOWLING_MELON_RADIUS;
    this.melonPos.z = Number.isFinite(z) ? z : 0;
    this.melonVel.x = 0;
    this.melonVel.y = 0;
    this.melonVel.z = 0;
  }

  public throwMelon(
    originX: number,
    originY: number,
    originZ: number,
    vx: number,
    vy: number,
    vz: number,
    area: RoomPlayArea,
  ): void {
    this.melonActive = true;
    this.melonHeldByUser = false;
    this.melonIdleTimer = 0;
    this.lastMelonSupportY = Number.isFinite(area.floorY) ? area.floorY : 0;
    this.melonPos.x = Number.isFinite(originX) ? originX : area.centerX;
    this.melonPos.y = Number.isFinite(originY) ? originY : area.floorY + BOWLING_MELON_RADIUS;
    this.melonPos.z = Number.isFinite(originZ) ? originZ : area.centerZ;

    let svx = Number.isFinite(vx) ? vx : 0;
    let svy = Number.isFinite(vy) ? vy : 0;
    let svz = Number.isFinite(vz) ? vz : 0;
    const speed = Math.hypot(svx, svy, svz);
    if (speed > BOWLING_MAX_THROW_SPEED) {
      const mul = BOWLING_MAX_THROW_SPEED / speed;
      svx *= mul;
      svy *= mul;
      svz *= mul;
    }
    this.melonVel.x = svx;
    this.melonVel.y = svy;
    this.melonVel.z = svz;

    // If no standing bowling pins exist, set up a fresh triangle ~1.15m along the throw direction!
    if (!this.hasStandingPins()) {
      const hLen = Math.hypot(svx, svz);
      const dx = hLen > 0.1 ? svx / hLen : 0;
      const dz = hLen > 0.1 ? svz / hLen : -1;
      const pinCenter = clampToPlayArea(area, this.melonPos.x + dx * 1.15, this.melonPos.z + dz * 1.15);
      this.spawnTriangleAt(pinCenter.x, pinCenter.z, dx, dz, area.floorY);
    }
  }

  public spawnLane(dinoX: number, dinoZ: number, fwdX: number, fwdZ: number, area: RoomPlayArea): void {
    const safeDinoX = Number.isFinite(dinoX) ? dinoX : area.centerX;
    const safeDinoZ = Number.isFinite(dinoZ) ? dinoZ : area.centerZ;
    const safeFwdX = Number.isFinite(fwdX) ? fwdX : 0;
    const safeFwdZ = Number.isFinite(fwdZ) ? fwdZ : 1;
    const safeFloorY = Number.isFinite(area.floorY) ? area.floorY : 0;
    const fLen = Math.hypot(safeFwdX, safeFwdZ);
    const dx = fLen > 0.05 ? safeFwdX / fLen : 0;
    const dz = fLen > 0.05 ? safeFwdZ / fLen : 1;

    const melonPt = clampToPlayArea(area, safeDinoX + dx * 0.52, safeDinoZ + dz * 0.52);
    const pinsPt = clampToPlayArea(area, melonPt.x + dx * 0.92, melonPt.z + dz * 0.92);

    this.melonActive = true;
    this.melonHeldByUser = false;
    this.melonBloomAge = 0;
    this.melonSquash = 0;
    this.melonIdleTimer = 0;
    this.lastMelonSupportY = safeFloorY;
    this.laneNonce += 1;
    this.melonPos.x = melonPt.x;
    this.melonPos.y = safeFloorY + BOWLING_MELON_RADIUS;
    this.melonPos.z = melonPt.z;
    this.melonVel.x = 0;
    this.melonVel.y = 0;
    this.melonVel.z = 0;

    this.spawnTriangleAt(pinsPt.x, pinsPt.z, dx, dz, safeFloorY);
  }

  public spawnTriangleAt(cx: number, cz: number, dirX: number, dirZ: number, floorY: number): void {
    const safeCx = Number.isFinite(cx) ? cx : 0;
    const safeCz = Number.isFinite(cz) ? cz : 0;
    const safeDirX = Number.isFinite(dirX) ? dirX : 0;
    const safeDirZ = Number.isFinite(dirZ) ? dirZ : 1;
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    const len = Math.hypot(safeDirX, safeDirZ);
    const dx = len > 1e-4 ? safeDirX / len : 0;
    const dz = len > 1e-4 ? safeDirZ / len : 1;
    const rightX = -dz;
    const rightZ = dx;

    this.pendingKnocked = 0;
    this.strikeBatchTimer = 0;

    for (let i = 0; i < this.pins.length; i++) {
      const slot = this.pins[i];
      const [ox, oz] = BOWLING_TRIANGLE_OFFSETS[i];
      slot.active = true;
      slot.knocked = false;
      slot.fadeTimer = 0;
      slot.opacity = 1;
      slot.bloomAge = 0;
      slot.bloomDelay = i * 0.06;
      slot.pos.x = safeCx + rightX * ox + dx * oz;
      slot.pos.y = safeFloorY + BOWLING_PIN_BASE_Y_OFFSET;
      slot.pos.z = safeCz + rightZ * ox + dz * oz;
      slot.vel.x = 0;
      slot.vel.y = 0;
      slot.vel.z = 0;
      slot.rot.x = 0;
      slot.rot.y = i * 0.4;
      slot.rot.z = 0;
      slot.rotVel.x = 0;
      slot.rotVel.y = 0;
      slot.rotVel.z = 0;
    }
  }

  public nudgeMelon(dirX: number, dirZ: number): void {
    if (!this.melonActive || this.melonHeldByUser) return;
    const safeDirX = Number.isFinite(dirX) ? dirX : 0;
    const safeDirZ = Number.isFinite(dirZ) ? dirZ : 1;
    const len = Math.hypot(safeDirX, safeDirZ);
    const nx = len > 1e-4 ? safeDirX / len : 0;
    const nz = len > 1e-4 ? safeDirZ / len : 1;
    this.melonVel.x = nx * 2.15;
    this.melonVel.y = 0.28;
    this.melonVel.z = nz * 2.15;
    this.melonSquash = 0.16;
    this.melonIdleTimer = 0;
  }

  /** Gently nudges a resting melon (with no active bowling pins) toward a target point! */
  public nudgeToward(targetX: number, targetZ: number, speedMps = 1.05): boolean {
    if (!this.melonActive || this.melonHeldByUser || this.hasStandingPins()) return false;
    if (!Number.isFinite(targetX) || !Number.isFinite(targetZ) || !Number.isFinite(speedMps)) {
      return false;
    }
    const dx = targetX - this.melonPos.x;
    const dz = targetZ - this.melonPos.z;
    const dist = Math.hypot(dx, dz);
    const nx = dist > 1e-4 ? dx / dist : 0;
    const nz = dist > 1e-4 ? dz / dist : 1;
    const safeSpeed = Math.max(0.2, Math.min(1.8, speedMps));
    this.melonVel.x = nx * safeSpeed;
    this.melonVel.y = 0.16;
    this.melonVel.z = nz * safeSpeed;
    this.melonSquash = 0.14;
    return true;
  }

  public clear(): void {
    this.melonActive = false;
    this.melonHeldByUser = false;
    this.melonBloomAge = 1;
    this.melonSquash = 0;
    this.melonIdleTimer = 0;
    this.melonVel.x = 0;
    this.melonVel.y = 0;
    this.melonVel.z = 0;
    this.pendingKnocked = 0;
    this.strikeBatchTimer = 0;
    for (let i = 0; i < this.pins.length; i++) {
      const slot = this.pins[i];
      slot.active = false;
      slot.knocked = false;
      slot.fadeTimer = 0;
      slot.opacity = 1;
      slot.vel.x = 0;
      slot.vel.y = 0;
      slot.vel.z = 0;
      slot.rotVel.x = 0;
      slot.rotVel.y = 0;
      slot.rotVel.z = 0;
    }
  }

  public isMelonActive(): boolean {
    return this.melonActive;
  }

  public isMelonHeldByUser(): boolean {
    return this.melonHeldByUser;
  }

  public hasStandingPins(): boolean {
    for (let i = 0; i < this.pins.length; i++) {
      if (this.pins[i].active && !this.pins[i].knocked) return true;
    }
    return false;
  }

  public getStandingPinCount(): number {
    let n = 0;
    for (let i = 0; i < this.pins.length; i++) {
      if (this.pins[i].active && !this.pins[i].knocked) n++;
    }
    return n;
  }

  public getMelonStimulus(): MelonStimulus | null {
    if (!this.melonActive) return null;
    let sumX = 0;
    let sumZ = 0;
    let standing = 0;
    for (let i = 0; i < this.pins.length; i++) {
      const slot = this.pins[i];
      if (slot.active && !slot.knocked) {
        sumX += slot.pos.x;
        sumZ += slot.pos.z;
        standing += 1;
      }
    }
    // Resting melon with zero standing pins never re-triggers Trike chase/nudge loops!
    if (standing === 0) return null;
    const speed = Math.hypot(this.melonVel.x, this.melonVel.z);
    this.scratchStim.active = true;
    this.scratchStim.heldByUser = this.melonHeldByUser;
    this.scratchStim.x = this.melonPos.x;
    this.scratchStim.y = this.melonPos.y;
    this.scratchStim.z = this.melonPos.z;
    this.scratchStim.moving = speed > 0.22;
    this.scratchStim.targetBlockX = sumX / standing;
    this.scratchStim.targetBlockZ = sumZ / standing;
    return this.scratchStim;
  }

  /**
   * Advances melon & pin physics by `dt` seconds with zero heap allocations and NaN-safe clamping.
   */
  public step(
    dt: number,
    area: RoomPlayArea,
    out: BowlingStepResult = this.scratchResult,
  ): BowlingStepResult {
    const safeFloorY = Number.isFinite(area.floorY) ? area.floorY : 0;
    out.melonSupportY = safeFloorY;
    out.melonBounced = false;
    out.melonBounceIntensity = 0;
    out.strikeKnockedCount = 0;
    out.strikePosX = 0;
    out.strikePosY = 0;
    out.strikePosZ = 0;
    out.autoCleared = false;

    if (!Number.isFinite(dt) || dt <= 0) {
      if (!this.melonActive || this.melonHeldByUser) {
        this.lastMelonSupportY = safeFloorY;
      }
      return out;
    }
    const safeDt = Math.min(0.05, dt);

    // 1. Melon physics
    if (this.melonActive) {
      if (this.melonBloomAge < 1) {
        this.melonBloomAge = Math.min(1, this.melonBloomAge + safeDt / 0.34);
      }
      if (this.melonSquash > 0.001) {
        this.melonSquash *= Math.exp(-safeDt * 11);
      } else {
        this.melonSquash = 0;
      }

      this.lastMelonSupportY = safeFloorY;
      if (!this.melonHeldByUser) {
        const bRes = stepBallisticBody(
          this.melonPos,
          this.melonVel,
          area,
          MELON_BALLISTIC_CONFIG,
          safeDt,
          this.scratchBallistic,
        );
        out.melonSupportY = bRes.supportY;
        this.lastMelonSupportY = bRes.supportY;
        if (bRes.floorBounced) {
          this.melonSquash = Math.min(0.24, bRes.floorImpactSpeed * 0.075);
          out.melonBounced = true;
          out.melonBounceIntensity = Math.min(0.8, bRes.floorImpactSpeed / 3.5);
        }
        if (bRes.roomBounced && bRes.roomImpactSpeed > 0.4) {
          out.melonBounced = true;
          out.melonBounceIntensity = Math.max(
            out.melonBounceIntensity,
            Math.min(1, bRes.roomImpactSpeed / 3.5),
          );
        }

        // Collide rolling melon with standing bowling pins
        const melonSpeed = Math.hypot(this.melonVel.x, this.melonVel.z);
        if (melonSpeed > 0.18) {
          const hitDist = BOWLING_MELON_RADIUS + BOWLING_PIN_COLLISION_EXTRA_RADIUS;
          for (let i = 0; i < this.pins.length; i++) {
            const pin = this.pins[i];
            if (!pin.active || pin.knocked) continue;
            const dx = pin.pos.x - this.melonPos.x;
            const dz = pin.pos.z - this.melonPos.z;
            const dist = Math.hypot(dx, dz);
            if (dist < hitDist) {
              pin.knocked = true;
              pin.fadeTimer = 0;
              const invD = 1 / Math.max(0.02, dist);
              const pushSpeed = Math.max(1.1, melonSpeed * 0.95);
              pin.vel.x = (dx * invD + this.melonVel.x * 0.25) * pushSpeed;
              pin.vel.y = 0.95 + this.rng() * 0.45;
              pin.vel.z = (dz * invD + this.melonVel.z * 0.25) * pushSpeed;
              pin.rotVel.x = (this.rng() - 0.5) * 9;
              pin.rotVel.y = (this.rng() - 0.5) * 6;
              pin.rotVel.z = (this.rng() - 0.5) * 9;
              this.pendingKnocked += 1;
              this.strikeBatchTimer = BOWLING_STRIKE_BATCH_SEC;
              this.lastHitPos.x = pin.pos.x;
              this.lastHitPos.y = pin.pos.y;
              this.lastHitPos.z = pin.pos.z;
            }
          }
        }

        // Gently auto-despawn resting melon if all pins were cleared for > 5s
        if (!this.hasStandingPins() && melonSpeed < 0.06) {
          this.melonIdleTimer += safeDt;
          if (this.melonIdleTimer > BOWLING_IDLE_DESPAWN_SEC) {
            this.clear();
            out.autoCleared = true;
          }
        } else {
          this.melonIdleTimer = 0;
        }
      }
    }

    // 2. Flush strike batch timer (collects multi-pin strikes within 0.22s into one celebration)
    if (this.strikeBatchTimer > 0) {
      this.strikeBatchTimer -= safeDt;
      if (this.strikeBatchTimer <= 0 && this.pendingKnocked > 0) {
        out.strikeKnockedCount = this.pendingKnocked;
        out.strikePosX = this.lastHitPos.x;
        out.strikePosY = this.lastHitPos.y;
        out.strikePosZ = this.lastHitPos.z;
        this.pendingKnocked = 0;
      }
    }

    // 3. Step pin bloom, knocked flight, tumble, and fade-out
    for (let i = 0; i < this.pins.length; i++) {
      const pin = this.pins[i];
      if (!pin.active) continue;
      if (pin.bloomAge < 1) {
        pin.bloomAge = Math.min(1, pin.bloomAge + safeDt / 0.36);
      }
      if (!pin.knocked) continue;

      pin.fadeTimer += safeDt;
      const pinRes = stepBallisticBody(
        pin.pos,
        pin.vel,
        area,
        PIN_BALLISTIC_CONFIG,
        safeDt,
        this.scratchBallistic,
      );
      if (pinRes.floorHit) {
        const rotDrag = Math.exp(-safeDt * 4.5);
        pin.rotVel.x *= rotDrag;
        pin.rotVel.y *= rotDrag;
        pin.rotVel.z *= rotDrag;
      }

      pin.rot.x += pin.rotVel.x * safeDt;
      pin.rot.y += pin.rotVel.y * safeDt;
      pin.rot.z += pin.rotVel.z * safeDt;

      if (pin.fadeTimer > BOWLING_PIN_FADE_START_SEC) {
        const fade = Math.max(0, 1 - (pin.fadeTimer - BOWLING_PIN_FADE_START_SEC) / BOWLING_PIN_FADE_DUR_SEC);
        pin.opacity = fade;
        if (fade <= 0.01) {
          pin.active = false;
        }
      }
    }

    return out;
  }
}
