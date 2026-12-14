/**
 * Pure-TS high-Bond keepsake toy simulation:
 * - Lv 8 Interactive Floor Mini-Xylophone (6 bars with 0.14 s cooldowns, 0.42 s glow timers,
 *   45 s idle TTL, `clampToPlayArea`)
 * - Lv 7+ Welcome-Home Gift Bringer (`hidden | carried | floor` FSM, 14.0 s floor TTL with
 *   1.2 s shrink-fade, flying/ground carrier flag, zero-GC point/ray collect math)
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & zero-GC per frame).
 */

import { clampToPlayArea, type RoomPlayArea } from '../navigation/roomGraph.ts';
import type { ToyVec3Like } from './toyPhysics.ts';

export type WelcomeGiftKind = 'star_pebble' | 'meadow_blossom' | 'sky_feather' | 'cloud_blossom';
export type WelcomeGiftState = 'hidden' | 'carried' | 'floor';

export interface XylophoneStimulus {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export const XYLO_BAR_COUNT = 6;
export const XYLO_BAR_COOLDOWN_SEC = 0.14;
export const XYLO_BAR_GLOW_SEC = 0.42;
export const XYLO_IDLE_TTL_SEC = 45.0;
export const WELCOME_GIFT_FLOOR_TTL_SEC = 14.0;
export const WELCOME_GIFT_FADE_SEC = 1.2;
export const WELCOME_GIFT_POINT_COLLECT_RADIUS = 0.24;
export const WELCOME_GIFT_RAY_COLLECT_RADIUS = 0.16;

export class KeepsakeToySim {
  // Lv 8 Floor Mini-Xylophone
  public xyloActive = false;
  public readonly xyloPos: ToyVec3Like = { x: 0, y: 0, z: 0 };
  public xyloYaw = 0;
  public xyloIdleTimer = 0;
  public xyloBloomAge = 1;
  public readonly xyloBarGlowTimers: number[] = [0, 0, 0, 0, 0, 0];
  public readonly xyloBarCooldowns: number[] = [0, 0, 0, 0, 0, 0];

  // Lv 7+ Welcome-Home Gift Bringer
  public welcomeGiftState: WelcomeGiftState = 'hidden';
  public welcomeGiftKind: WelcomeGiftKind = 'star_pebble';
  public welcomeGiftCarrierIsFlying = false;
  public welcomeGiftFloorTimer = 0;
  public welcomeGiftClock = 0;
  public welcomeGiftBloomAge = 1;
  public readonly welcomeGiftPos: ToyVec3Like = { x: 0, y: 0, z: 0 };

  private readonly scratchXyloStim: XylophoneStimulus = {
    active: true,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
  };

  public clearAll(): void {
    this.clearXylophone();
    this.clearWelcomeGift();
  }

  // ---- Lv 8 Interactive Floor Mini-Xylophone ----
  public placeXylophone(x: number, z: number, faceYaw: number, area: RoomPlayArea): void {
    const sx = Number.isFinite(x) ? x : area.centerX;
    const sz = Number.isFinite(z) ? z : area.centerZ;
    const clamped = clampToPlayArea(area, sx, sz);
    const safeFloorY = Number.isFinite(area.floorY) ? area.floorY : 0;
    this.xyloActive = true;
    this.xyloIdleTimer = 0;
    this.xyloBloomAge = 0;
    this.xyloPos.x = clamped.x;
    this.xyloPos.y = safeFloorY + 0.002;
    this.xyloPos.z = clamped.z;
    this.xyloYaw = Number.isFinite(faceYaw) ? faceYaw : 0;
    for (let i = 0; i < XYLO_BAR_COUNT; i++) {
      this.xyloBarCooldowns[i] = 0;
      this.xyloBarGlowTimers[i] = 0;
    }
  }

  public clearXylophone(): void {
    this.xyloActive = false;
    this.xyloIdleTimer = 0;
    for (let i = 0; i < XYLO_BAR_COUNT; i++) {
      this.xyloBarCooldowns[i] = 0;
      this.xyloBarGlowTimers[i] = 0;
    }
  }

  public isXylophoneActive(): boolean {
    return this.xyloActive;
  }

  public getXylophoneStimulus(): XylophoneStimulus | null {
    if (!this.xyloActive) return null;
    this.scratchXyloStim.active = true;
    this.scratchXyloStim.x = this.xyloPos.x;
    this.scratchXyloStim.y = this.xyloPos.y;
    this.scratchXyloStim.z = this.xyloPos.z;
    this.scratchXyloStim.yaw = this.xyloYaw;
    return this.scratchXyloStim;
  }

  /**
   * Attempts to strike one of the 6 xylophone bars.
   * Returns the clamped bar index `[0..5]` if accepted, or `null` if inactive or on 0.14 s cooldown.
   */
  public strikeXylophoneBar(barIndex: number): number | null {
    if (!this.xyloActive) return null;
    const safeIdx = Number.isFinite(barIndex) ? barIndex : 0;
    const idx = Math.max(0, Math.min(XYLO_BAR_COUNT - 1, Math.floor(safeIdx)));
    if (this.xyloBarCooldowns[idx] > 0) return null;
    this.xyloBarCooldowns[idx] = XYLO_BAR_COOLDOWN_SEC;
    this.xyloBarGlowTimers[idx] = XYLO_BAR_GLOW_SEC;
    this.xyloIdleTimer = 0;
    return idx;
  }

  // ---- Lv 7+ Welcome-Home Gift Bringer ----
  public showWelcomeGiftCarried(kind: WelcomeGiftKind, isFlying: boolean): void {
    this.welcomeGiftKind = kind;
    this.welcomeGiftState = 'carried';
    this.welcomeGiftCarrierIsFlying = isFlying;
    this.welcomeGiftFloorTimer = 0;
    this.welcomeGiftBloomAge = 0;
  }

  public dropWelcomeGiftAt(x: number, y: number, z: number): void {
    this.welcomeGiftState = 'floor';
    this.welcomeGiftFloorTimer = WELCOME_GIFT_FLOOR_TTL_SEC;
    this.welcomeGiftPos.x = Number.isFinite(x) ? x : 0;
    this.welcomeGiftPos.y = (Number.isFinite(y) ? y : 0) + 0.04;
    this.welcomeGiftPos.z = Number.isFinite(z) ? z : 0;
  }

  public clearWelcomeGift(): void {
    this.welcomeGiftState = 'hidden';
    this.welcomeGiftFloorTimer = 0;
  }

  public getWelcomeGiftFadeScale(): number {
    if (this.welcomeGiftState === 'hidden') return 0;
    if (this.welcomeGiftState === 'carried') return 1;
    return this.welcomeGiftFloorTimer <= WELCOME_GIFT_FADE_SEC
      ? Math.max(0.01, this.welcomeGiftFloorTimer / WELCOME_GIFT_FADE_SEC)
      : 1;
  }

  public tryCollectWelcomeGiftPoint(x: number, y: number, z: number, outPos?: ToyVec3Like): boolean {
    if (this.welcomeGiftState !== 'floor') return false;
    const dist = Math.hypot(x - this.welcomeGiftPos.x, y - this.welcomeGiftPos.y, z - this.welcomeGiftPos.z);
    if (dist > WELCOME_GIFT_POINT_COLLECT_RADIUS) return false;
    if (outPos) {
      outPos.x = this.welcomeGiftPos.x;
      outPos.y = this.welcomeGiftPos.y;
      outPos.z = this.welcomeGiftPos.z;
    }
    this.clearWelcomeGift();
    return true;
  }

  public tryCollectWelcomeGiftRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    outPos?: ToyVec3Like,
  ): boolean {
    if (this.welcomeGiftState !== 'floor') return false;
    const vx = this.welcomeGiftPos.x - ox;
    const vy = this.welcomeGiftPos.y - oy;
    const vz = this.welcomeGiftPos.z - oz;
    const along = vx * dx + vy * dy + vz * dz;
    if (along <= 0) return false;
    const dirLenSq = dx * dx + dy * dy + dz * dz;
    if (dirLenSq < 1e-8) return false;
    const normAlongSq = (along * along) / dirLenSq;
    const distSq = vx * vx + vy * vy + vz * vz - normAlongSq;
    if (distSq > WELCOME_GIFT_RAY_COLLECT_RADIUS * WELCOME_GIFT_RAY_COLLECT_RADIUS) return false;
    if (outPos) {
      outPos.x = this.welcomeGiftPos.x;
      outPos.y = this.welcomeGiftPos.y;
      outPos.z = this.welcomeGiftPos.z;
    }
    this.clearWelcomeGift();
    return true;
  }

  public step(dt: number, carrierMouth?: ToyVec3Like | null, carrierTalon?: ToyVec3Like | null): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const safeDt = Math.min(0.05, dt);

    // 1. Lv 8 Floor Mini-Xylophone timers & 45 s idle TTL
    if (this.xyloActive) {
      this.xyloIdleTimer += safeDt;
      if (this.xyloBloomAge < 1) {
        this.xyloBloomAge = Math.min(1, this.xyloBloomAge + safeDt / 0.36);
      }
      for (let i = 0; i < XYLO_BAR_COUNT; i++) {
        if (this.xyloBarCooldowns[i] > 0) {
          this.xyloBarCooldowns[i] = Math.max(0, this.xyloBarCooldowns[i] - safeDt);
        }
        if (this.xyloBarGlowTimers[i] > 0) {
          this.xyloBarGlowTimers[i] = Math.max(0, this.xyloBarGlowTimers[i] - safeDt);
        }
      }
      if (this.xyloIdleTimer > XYLO_IDLE_TTL_SEC) {
        this.clearXylophone();
      }
    }

    // 2. Lv 7+ Welcome-Home Gift Bringer FSM
    if (this.welcomeGiftState !== 'hidden') {
      this.welcomeGiftClock += safeDt;
      if (this.welcomeGiftBloomAge < 1) {
        this.welcomeGiftBloomAge = Math.min(1, this.welcomeGiftBloomAge + safeDt / 0.34);
      }
      if (this.welcomeGiftState === 'carried') {
        const anchor = this.welcomeGiftCarrierIsFlying && carrierTalon ? carrierTalon : carrierMouth;
        if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y) && Number.isFinite(anchor.z)) {
          this.welcomeGiftPos.x = anchor.x;
          this.welcomeGiftPos.y = anchor.y;
          this.welcomeGiftPos.z = anchor.z;
        }
      } else {
        this.welcomeGiftFloorTimer -= safeDt;
        if (this.welcomeGiftFloorTimer <= 0) {
          this.clearWelcomeGift();
        }
      }
    }
  }
}
