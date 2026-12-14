/**
 * Pure-TS Aerial & Floating Toys simulation:
 * - Floating Prehistoric Firefly (smooth target follow, playful nudge, 0.09 s trail timer)
 * - Rising Thermal Updraft Column (8.5 s duration, 0.14 s mote timer)
 * - 3-Slot Floating Sky Hoops pool (`spawnHoopCourse`, pass-burst fade)
 * - Glinting Prehistoric Amber Treasure Stone (`stepBallisticBody()` physics, `amberLive`,
 *   talon carry, 0.42 s glint timer, point hit-test)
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

export interface FireflyStimulus {
  active: boolean;
  x: number;
  y: number;
  z: number;
}

export interface ThermalStimulus {
  active: boolean;
  x: number;
  z: number;
  baseY: number;
  topY: number;
  radius: number;
}

export interface HoopStimulus {
  id: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  radius: number;
  passed: boolean;
}

export interface TreasureStimulus {
  active: boolean;
  carriedByTalons: boolean;
  heldByUser: boolean;
  x: number;
  y: number;
  z: number;
}

export const AERIAL_MAX_THROW_SPEED = 4.4;
export const AERIAL_GRAVITY = -7.8;
export const THERMAL_DURATION_SEC = 8.5;
export const THERMAL_RADIUS = 0.56;
export const MAX_SKY_HOOPS = 3;
export const SKY_HOOP_RADIUS = 0.34;
export const SKY_HOOP_PASS_FADE_SEC = 0.55;
export const AMBER_RADIUS = 0.036;
export const FIREFLY_TRAIL_INTERVAL_SEC = 0.09;
export const THERMAL_MOTE_INTERVAL_SEC = 0.14;
export const AMBER_GLINT_INTERVAL_SEC = 0.42;

const AMBER_BALLISTIC_CONFIG: Readonly<BallisticBodyConfig> = {
  radius: AMBER_RADIUS,
  gravity: AERIAL_GRAVITY,
  floorRestitution: 0.45,
  floorBounceMinSpeed: 0.35,
  floorBounceHorizDamping: 0.72,
  stopHorizOnFloorSettle: true,
  wallRestitution: 0.55,
};

export interface SkyHoopSlotState {
  id: number;
  active: boolean;
  passed: boolean;
  passFade: number;
  bloomAge: number;
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface AerialToyStepCallbacks {
  readonly onFireflyTrail?: (x: number, y: number, z: number) => void;
  readonly onThermalMote?: (x: number, y: number, z: number) => void;
  readonly onAmberGlint?: (x: number, y: number, z: number) => void;
}

export class AerialToySim {
  // Floating Prehistoric Firefly
  public fireflyActive = false;
  public readonly fireflyPos: ToyVec3Like = { x: 0, y: 0, z: 0 };
  public readonly fireflyTarget: ToyVec3Like = { x: 0, y: 0, z: 0 };
  public fireflyClock = 0;
  public fireflyBloomAge = 1;
  public fireflySwayX = 0;
  public fireflyBobY = 0;
  private fireflyTrailTimer = 0;

  // Rising Thermal Updraft Column
  public thermalActive = false;
  public thermalTimer = 0;
  public thermalClock = 0;
  public thermalX = 0;
  public thermalZ = 0;
  public thermalFloorY = 0;
  public thermalBaseY = 0;
  public thermalTopY = 2.0;
  public readonly thermalRadius = THERMAL_RADIUS;
  private thermalMoteTimer = 0;

  // Floating Sky Hoops (zero-GC 3-slot pool)
  public readonly skyHoops: readonly SkyHoopSlotState[];
  public hoopClock = 0;
  private nextHoopId = 1;
  private readonly hoopStimBuf: HoopStimulus[] = [];
  private readonly hoopStimPool: HoopStimulus[];

  // Glinting Prehistoric Amber Treasure Stone (talon-fetch!)
  public amberActive = false;
  public amberFetchable = false;
  public amberCarriedByTalons = false;
  public amberHeldByUser = false;
  public readonly amberPos: ToyVec3Like = { x: 0, y: 0, z: 0 };
  public readonly amberVel: ToyVec3Like = { x: 0, y: 0, z: 0 };
  public amberBloomAge = 1;
  private amberGlintTimer = 0;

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
  private readonly scratchFireflyStim: FireflyStimulus = {
    active: true,
    x: 0,
    y: 0,
    z: 0,
  };
  private readonly scratchThermalStim: ThermalStimulus = {
    active: true,
    x: 0,
    z: 0,
    baseY: 0,
    topY: 0,
    radius: THERMAL_RADIUS,
  };
  private readonly scratchTreasureStim: TreasureStimulus = {
    active: true,
    carriedByTalons: false,
    heldByUser: false,
    x: 0,
    y: 0,
    z: 0,
  };

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    const hoops: SkyHoopSlotState[] = [];
    const stimPool: HoopStimulus[] = [];
    for (let i = 0; i < MAX_SKY_HOOPS; i++) {
      hoops.push({
        id: 0,
        active: false,
        passed: false,
        passFade: 0,
        bloomAge: 1,
        x: 0,
        y: 1.2,
        z: 0,
        facingYaw: 0,
        nx: 0,
        ny: 0,
        nz: 1,
      });
      stimPool.push({
        id: 0,
        x: 0,
        y: 0,
        z: 0,
        nx: 0,
        ny: 0,
        nz: 1,
        radius: SKY_HOOP_RADIUS,
        passed: false,
      });
    }
    this.skyHoops = hoops;
    this.hoopStimPool = stimPool;
  }

  public clearAll(): void {
    this.setFireflyActive(false);
    this.clearThermal();
    this.clearHoops();
    this.hideTreasure();
  }

  // ---- Floating Prehistoric Firefly ----
  public setFireflyActive(active: boolean, initX?: number, initY?: number, initZ?: number): void {
    if (active && !this.fireflyActive) {
      this.fireflyBloomAge = 0;
      this.fireflyTrailTimer = 0;
    }
    this.fireflyActive = active;
    if (active && initX !== undefined && initY !== undefined && initZ !== undefined) {
      const sx = Number.isFinite(initX) ? initX : 0;
      const sy = Number.isFinite(initY) ? initY : 0.16;
      const sz = Number.isFinite(initZ) ? initZ : 0;
      this.fireflyPos.x = sx;
      this.fireflyPos.y = sy;
      this.fireflyPos.z = sz;
      this.fireflyTarget.x = sx;
      this.fireflyTarget.y = sy;
      this.fireflyTarget.z = sz;
    }
  }

  public setFireflyTarget(x: number, y: number, z: number): void {
    if (!this.fireflyActive) return;
    if (Number.isFinite(x)) this.fireflyTarget.x = x;
    if (Number.isFinite(y)) this.fireflyTarget.y = y;
    if (Number.isFinite(z)) this.fireflyTarget.z = z;
  }

  public nudgeFireflyPlayfully(area: RoomPlayArea): void {
    if (!this.fireflyActive) return;
    const angle = this.rng() * Math.PI * 2;
    const minX = area.centerX - area.halfWidth + 0.35;
    const maxX = area.centerX + area.halfWidth - 0.35;
    const minZ = area.centerZ - area.halfDepth + 0.35;
    const maxZ = area.centerZ + area.halfDepth - 0.35;
    const nx =
      minX <= maxX
        ? Math.max(minX, Math.min(maxX, this.fireflyTarget.x + Math.cos(angle) * 0.7))
        : area.centerX;
    const nz =
      minZ <= maxZ
        ? Math.max(minZ, Math.min(maxZ, this.fireflyTarget.z + Math.sin(angle) * 0.7))
        : area.centerZ;
    this.fireflyTarget.x = nx;
    this.fireflyTarget.y = (Number.isFinite(area.floorY) ? area.floorY : 0) + 0.16;
    this.fireflyTarget.z = nz;
  }

  public isFireflyActive(): boolean {
    return this.fireflyActive;
  }

  public getFireflyStimulus(): FireflyStimulus | null {
    if (!this.fireflyActive) return null;
    this.scratchFireflyStim.active = true;
    this.scratchFireflyStim.x = this.fireflyPos.x;
    this.scratchFireflyStim.y = this.fireflyPos.y;
    this.scratchFireflyStim.z = this.fireflyPos.z;
    return this.scratchFireflyStim;
  }

  // ---- Bare-Hand Swirling Thermal Updraft Column ----
  public spawnThermal(x: number, z: number, floorY: number): void {
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    this.thermalActive = true;
    this.thermalTimer = THERMAL_DURATION_SEC;
    this.thermalClock = 0;
    this.thermalMoteTimer = 0;
    this.thermalX = Number.isFinite(x) ? x : 0;
    this.thermalZ = Number.isFinite(z) ? z : 0;
    this.thermalFloorY = safeFloorY;
    this.thermalBaseY = safeFloorY + 0.08;
    this.thermalTopY = safeFloorY + 2.02;
  }

  public clearThermal(): void {
    this.thermalActive = false;
    this.thermalTimer = 0;
    this.thermalMoteTimer = 0;
  }

  public isThermalActive(): boolean {
    return this.thermalActive;
  }

  public getThermalStimulus(): ThermalStimulus | null {
    if (!this.thermalActive) return null;
    this.scratchThermalStim.active = true;
    this.scratchThermalStim.x = this.thermalX;
    this.scratchThermalStim.z = this.thermalZ;
    this.scratchThermalStim.baseY = this.thermalBaseY;
    this.scratchThermalStim.topY = this.thermalTopY;
    this.scratchThermalStim.radius = this.thermalRadius;
    return this.scratchThermalStim;
  }

  // ---- Floating Sky Hoops ----
  public spawnHoop(x: number, y: number, z: number, facingYaw: number): number {
    let slot: SkyHoopSlotState | null = null;
    for (let i = 0; i < this.skyHoops.length; i++) {
      if (!this.skyHoops[i].active) {
        slot = this.skyHoops[i];
        break;
      }
    }
    if (!slot) {
      for (let i = 0; i < this.skyHoops.length; i++) {
        if (this.skyHoops[i].passed) {
          slot = this.skyHoops[i];
          break;
        }
      }
    }
    if (!slot) slot = this.skyHoops[0];

    const safeYaw = Number.isFinite(facingYaw) ? facingYaw : 0;
    slot.id = this.nextHoopId++;
    slot.active = true;
    slot.passed = false;
    slot.passFade = 0;
    slot.bloomAge = 0;
    slot.x = Number.isFinite(x) ? x : 0;
    slot.y = Number.isFinite(y) ? y : 1.2;
    slot.z = Number.isFinite(z) ? z : 0;
    slot.facingYaw = safeYaw;
    slot.nx = Math.sin(safeYaw);
    slot.ny = 0;
    slot.nz = Math.cos(safeYaw);
    return slot.id;
  }

  public spawnHoopCourse(floorY: number): void {
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    this.clearHoops();
    this.spawnHoop(-0.92, safeFloorY + 1.12, -0.3, 0.52);
    this.spawnHoop(0.02, safeFloorY + 1.38, -0.78, 0.04);
    this.spawnHoop(0.92, safeFloorY + 1.1, -0.22, -0.58);
  }

  public markHoopPassed(id: number): void {
    for (let i = 0; i < this.skyHoops.length; i++) {
      const slot = this.skyHoops[i];
      if (slot.active && slot.id === id) {
        if (slot.passed) return;
        slot.passed = true;
        slot.passFade = 0;
        return;
      }
    }
  }

  public clearHoops(): void {
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      s.active = false;
      s.passed = false;
      s.passFade = 0;
    }
    this.hoopStimBuf.length = 0;
  }

  public hasActiveHoops(): boolean {
    for (let i = 0; i < this.skyHoops.length; i++) {
      if (this.skyHoops[i].active && !this.skyHoops[i].passed) return true;
    }
    return false;
  }

  public getHoopStimuli(): readonly HoopStimulus[] {
    this.hoopStimBuf.length = 0;
    let count = 0;
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      if (!s.active) continue;
      const out = this.hoopStimPool[count++];
      out.id = s.id;
      out.x = s.x;
      out.y = s.y;
      out.z = s.z;
      out.nx = s.nx;
      out.ny = s.ny;
      out.nz = s.nz;
      out.radius = SKY_HOOP_RADIUS;
      out.passed = s.passed;
      this.hoopStimBuf.push(out);
    }
    return this.hoopStimBuf;
  }

  // ---- Glinting Prehistoric Amber Treasure Stone ----
  public isAmberLive(): boolean {
    return this.amberActive && (this.amberFetchable || this.amberCarriedByTalons || this.amberHeldByUser);
  }

  public isTreasureGrabbable(): boolean {
    return this.amberActive && !this.amberCarriedByTalons && !this.amberHeldByUser;
  }

  public hitTestTreasurePoint(x: number, y: number, z: number, radius = 0.2): boolean {
    if (!this.isTreasureGrabbable()) return false;
    return Math.hypot(x - this.amberPos.x, y - this.amberPos.y, z - this.amberPos.z) <= radius;
  }

  public holdTreasure(x: number, y: number, z: number, dt = 0): void {
    const sx = Number.isFinite(x) ? x : 0;
    const sy = Number.isFinite(y) ? y : AMBER_RADIUS;
    const sz = Number.isFinite(z) ? z : 0;
    const wasActive = this.amberActive;
    if (!wasActive) {
      this.amberBloomAge = 0;
      this.amberGlintTimer = 0;
    }
    this.amberActive = true;
    this.amberFetchable = false;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = true;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
    const dist = Math.hypot(sx - this.amberPos.x, sy - this.amberPos.y, sz - this.amberPos.z);
    if (wasActive && safeDt > 0 && dist > 0.025) {
      const k = 1 - Math.exp(-safeDt * 24);
      this.amberPos.x += (sx - this.amberPos.x) * k;
      this.amberPos.y += (sy - this.amberPos.y) * k;
      this.amberPos.z += (sz - this.amberPos.z) * k;
    } else {
      this.amberPos.x = sx;
      this.amberPos.y = sy;
      this.amberPos.z = sz;
    }
    this.amberVel.x = 0;
    this.amberVel.y = 0;
    this.amberVel.z = 0;
  }

  public throwTreasure(ox: number, oy: number, oz: number, vx: number, vy: number, vz: number): void {
    if (!this.amberActive) this.amberBloomAge = 0;
    this.amberActive = true;
    this.amberFetchable = true;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    this.amberPos.x = Number.isFinite(ox) ? ox : 0;
    this.amberPos.y = Number.isFinite(oy) ? oy : AMBER_RADIUS;
    this.amberPos.z = Number.isFinite(oz) ? oz : 0;
    let svx = Number.isFinite(vx) ? vx : 0;
    let svy = Number.isFinite(vy) ? vy : 0;
    let svz = Number.isFinite(vz) ? vz : 0;
    const speed = Math.hypot(svx, svy, svz);
    if (speed > AERIAL_MAX_THROW_SPEED) {
      const mul = AERIAL_MAX_THROW_SPEED / speed;
      svx *= mul;
      svy *= mul;
      svz *= mul;
    }
    this.amberVel.x = svx;
    this.amberVel.y = svy;
    this.amberVel.z = svz;
  }

  public spawnTreasureInRoom(x: number, floorY: number, z: number): void {
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    this.amberActive = true;
    this.amberBloomAge = 0;
    this.amberGlintTimer = 0;
    this.amberFetchable = true;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    this.amberPos.x = Number.isFinite(x) ? x : 0;
    this.amberPos.y = safeFloorY + 0.55;
    this.amberPos.z = Number.isFinite(z) ? z : 0;
    this.amberVel.x = (this.rng() - 0.5) * 0.4;
    this.amberVel.y = 0.95;
    this.amberVel.z = (this.rng() - 0.5) * 0.4;
  }

  public setTreasureCarriedByTalons(carried: boolean): void {
    this.amberCarriedByTalons = carried;
    if (carried) {
      this.amberHeldByUser = false;
      this.amberVel.x = 0;
      this.amberVel.y = 0;
      this.amberVel.z = 0;
    }
  }

  public deliverTreasureAt(x: number, y: number, z: number, toHand: boolean): void {
    this.amberCarriedByTalons = false;
    this.amberFetchable = false; // Delivered gift rests gleaming in palm or nest until thrown again!
    this.amberHeldByUser = false;
    this.amberActive = true;
    this.amberPos.x = Number.isFinite(x) ? x : 0;
    this.amberPos.y = Number.isFinite(y) ? y : AMBER_RADIUS;
    this.amberPos.z = Number.isFinite(z) ? z : 0;
    this.amberVel.x = 0;
    this.amberVel.y = toHand ? 0.15 : 0.32;
    this.amberVel.z = 0;
  }

  public hideTreasure(): void {
    this.amberActive = false;
    this.amberFetchable = false;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    this.amberGlintTimer = 0;
    this.amberVel.x = 0;
    this.amberVel.y = 0;
    this.amberVel.z = 0;
  }

  public getTreasureStimulus(): TreasureStimulus | null {
    if (!this.amberActive || this.amberHeldByUser || (!this.amberFetchable && !this.amberCarriedByTalons)) {
      return null;
    }
    this.scratchTreasureStim.active = this.amberActive;
    this.scratchTreasureStim.carriedByTalons = this.amberCarriedByTalons;
    this.scratchTreasureStim.heldByUser = this.amberHeldByUser;
    this.scratchTreasureStim.x = this.amberPos.x;
    this.scratchTreasureStim.y = this.amberPos.y;
    this.scratchTreasureStim.z = this.amberPos.z;
    return this.scratchTreasureStim;
  }

  public step(
    dt: number,
    area: RoomPlayArea,
    dinoTalon?: ToyVec3Like | null,
    callbacks?: AerialToyStepCallbacks,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const safeDt = Math.min(0.05, dt);

    // 1. Floating Firefly
    if (this.fireflyActive) {
      this.fireflyClock += safeDt;
      if (this.fireflyBloomAge < 1) {
        this.fireflyBloomAge = Math.min(1, this.fireflyBloomAge + safeDt / 0.32);
      }
      const follow = 1 - Math.exp(-safeDt * 6.5);
      this.fireflyPos.x += (this.fireflyTarget.x - this.fireflyPos.x) * follow;
      this.fireflyPos.y += (this.fireflyTarget.y - this.fireflyPos.y) * follow;
      this.fireflyPos.z += (this.fireflyTarget.z - this.fireflyPos.z) * follow;
      this.fireflyBobY = Math.sin(this.fireflyClock * 5.2) * 0.022;
      this.fireflySwayX = Math.cos(this.fireflyClock * 3.8) * 0.016;

      this.fireflyTrailTimer += safeDt;
      if (this.fireflyTrailTimer >= FIREFLY_TRAIL_INTERVAL_SEC) {
        this.fireflyTrailTimer = 0;
        callbacks?.onFireflyTrail?.(
          this.fireflyPos.x + this.fireflySwayX,
          this.fireflyPos.y + this.fireflyBobY,
          this.fireflyPos.z,
        );
      }
    }

    // 2. Swirling Gossamer Thermal Updraft Column
    if (this.thermalActive) {
      this.thermalTimer -= safeDt;
      this.thermalClock += safeDt;
      if (this.thermalTimer <= 0) {
        this.clearThermal();
      } else {
        const spanH = Math.max(0.6, this.thermalTopY - this.thermalBaseY);
        this.thermalMoteTimer += safeDt;
        if (this.thermalMoteTimer >= THERMAL_MOTE_INTERVAL_SEC) {
          this.thermalMoteTimer = 0;
          const ang = this.thermalClock * 3.2;
          const r = this.thermalRadius * (0.45 + this.rng() * 0.55);
          callbacks?.onThermalMote?.(
            this.thermalX + Math.cos(ang) * r,
            this.thermalBaseY + this.rng() * (spanH * 0.75),
            this.thermalZ + Math.sin(ang) * r,
          );
        }
      }
    }

    // 3. Floating Sky Hoops
    this.hoopClock += safeDt;
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      if (!s.active) continue;
      if (s.passed) {
        s.passFade += safeDt;
        if (s.passFade >= SKY_HOOP_PASS_FADE_SEC) {
          s.active = false;
        }
      } else if (s.bloomAge < 1) {
        s.bloomAge = Math.min(1, s.bloomAge + safeDt / 0.36);
      }
    }

    // 4. Glinting Prehistoric Amber Treasure Stone
    if (this.amberActive) {
      if (this.amberBloomAge < 1) {
        this.amberBloomAge = Math.min(1, this.amberBloomAge + safeDt / 0.3);
      }
      if (this.amberCarriedByTalons) {
        if (
          dinoTalon &&
          Number.isFinite(dinoTalon.x) &&
          Number.isFinite(dinoTalon.y) &&
          Number.isFinite(dinoTalon.z)
        ) {
          this.amberPos.x = dinoTalon.x;
          this.amberPos.y = dinoTalon.y;
          this.amberPos.z = dinoTalon.z;
        }
      } else if (!this.amberHeldByUser) {
        stepBallisticBody(
          this.amberPos,
          this.amberVel,
          area,
          AMBER_BALLISTIC_CONFIG,
          safeDt,
          this.scratchBallistic,
        );
      }
      if (this.isAmberLive()) {
        this.amberGlintTimer += safeDt;
        if (this.amberGlintTimer >= AMBER_GLINT_INTERVAL_SEC) {
          this.amberGlintTimer = 0;
          callbacks?.onAmberGlint?.(this.amberPos.x, this.amberPos.y, this.amberPos.z);
        }
      }
    }
  }
}
