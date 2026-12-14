import { clampToPlayArea, type RoomPlayArea } from '../navigation/roomGraph.ts';
import type { SpeciesId } from '../domain/species.ts';
import { stepBallisticBody, type BallisticBodyConfig, type BallisticStepResult } from './toyPhysics.ts';

export const MAX_SNOWBALLS = 4;
export const MAX_FROST_PATCHES = 6;
export const BASE_SNOWBALL_RADIUS = 0.044;
export const MAX_SNOWBALL_RADIUS = 0.155;
const SNOWBALL_GRAVITY = -7.2;
const SNOWBALL_MAX_SPEED = 4.5;
const SNOWBALL_MAX_LIFE_SEC = 16.0;
const FROST_PATCH_LIFE_SEC = 5.5;
const SNOWMAN_STACK_RADIUS = 0.62;
const SNOWMAN_MAX_LIFE_SEC = 30.0;

export type SnowballOwner = 'player' | 'dino' | 'bomber';
export type SnowballMode = 'held' | 'airborne' | 'rolling' | 'talon_carried';

export interface SnowballSlot {
  id: number;
  active: boolean;
  owner: SnowballOwner;
  mode: SnowballMode;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  growing: boolean;
  rollDistance: number;
  spinX: number;
  spinZ: number;
  age: number;
  hasBouncedFloor: boolean;
  canBuildSnowman: boolean;
  carrierSpecies: SpeciesId | null;
  sourceSpecies: SpeciesId | null;
  trailTimer: number;
}

export interface FrostPatchSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  radius: number;
  age: number;
  life: number;
}

export interface SnowmanState {
  active: boolean;
  /** 0 = inactive, 1 = snow base mound, 2 = torso + stick arms, 3 = full AR Snowman ready to smash! */
  stage: 0 | 1 | 2 | 3;
  x: number;
  y: number;
  z: number;
  yaw: number;
  age: number;
  popPulse: number;
  smashed: boolean;
  smashTimer: number;
}

export interface DinoColliderInfo {
  speciesId: SpeciesId;
  x: number;
  y: number;
  z: number;
  scale: number;
  isFlying: boolean;
  hatched: boolean;
}

export interface SnowballStimulus {
  id: number;
  owner: SnowballOwner;
  mode: SnowballMode;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  growing: boolean;
  carrierSpecies: SpeciesId | null;
}

export interface SnowmanStimulus {
  active: boolean;
  stage: 0 | 1 | 2 | 3;
  x: number;
  y: number;
  z: number;
  readyToSmash: boolean;
}

export type SnowballEvent =
  | { type: 'poof'; x: number; y: number; z: number; radius: number; big: boolean; fromShred?: boolean }
  | { type: 'player_splash'; x: number; y: number; z: number; fromBomber: boolean }
  | {
      type: 'dino_direct_hit';
      speciesId: SpeciesId;
      snowballId: number;
      x: number;
      y: number;
      z: number;
      highAirborne: boolean;
      speed: number;
    }
  | { type: 'giant_pop'; x: number; y: number; z: number; radius: number }
  | { type: 'snowman_stack'; stage: 1 | 2 | 3; x: number; y: number; z: number }
  | { type: 'snowman_smash'; speciesId: SpeciesId; x: number; y: number; z: number }
  | { type: 'roll_trail'; x: number; y: number; z: number; radius: number }
  | { type: 'buddy_splash'; speciesId: SpeciesId; x: number; y: number; z: number };

/**
 * Pure TypeScript zero-GC Winter Snowball & Mini AR Snowman physics engine.
 * Supports:
 * - Soft floor rolling vs. powdery wall/impact POOF bursts + melting floor frost patches
 * - Direct-hit detection on dinos (T-Rex Snow-on-Snout, Trike Horn-Kebab, Ptero Mid-Air Shred!)
 * - Triceratops growing giant snowball bulldozer (6 cm -> 15.5 cm -> giant snow confetti burst!)
 * - Pterodactyl talon-carried Snowball Bomber drops
 * - Dino throw-back Snowball Fight with player edge frost splash
 * - 3-snowball Build-a-Snowman stack -> Dino Snowman Smash explosion!
 */
export class SnowballSim {
  public readonly snowballs: SnowballSlot[] = [];
  public readonly frostPatches: FrostPatchSlot[] = [];
  public readonly snowman: SnowmanState = {
    active: false,
    stage: 0,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    age: 0,
    popPulse: 0,
    smashed: false,
    smashTimer: 0,
  };

  private nextId = 1;
  private patchCursor = 0;
  private readonly events: SnowballEvent[] = [];
  private readonly scratchPos = { x: 0, y: 0, z: 0 };
  private readonly scratchVel = { x: 0, y: 0, z: 0 };
  private readonly scratchBallisticConfig: BallisticBodyConfig = {
    radius: BASE_SNOWBALL_RADIUS,
    gravity: SNOWBALL_GRAVITY,
    floorRestitution: 0.24,
    floorBounceMinSpeed: 0.75,
    floorBounceHorizDamping: 0.72,
    floorRollDrag: 1.55,
    floorStopSpeed: 0.04,
    applyRollDragOnBounce: false,
    wallRestitution: 0.24,
  };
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

  constructor() {
    for (let i = 0; i < MAX_SNOWBALLS; i++) {
      this.snowballs.push({
        id: 0,
        active: false,
        owner: 'player',
        mode: 'rolling',
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: BASE_SNOWBALL_RADIUS,
        growing: false,
        rollDistance: 0,
        spinX: 0,
        spinZ: 0,
        age: 0,
        hasBouncedFloor: false,
        canBuildSnowman: true,
        carrierSpecies: null,
        sourceSpecies: null,
        trailTimer: 0,
      });
    }
    for (let i = 0; i < MAX_FROST_PATCHES; i++) {
      this.frostPatches.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        radius: 0.14,
        age: 0,
        life: FROST_PATCH_LIFE_SEC,
      });
    }
  }

  private allocSnowballSlot(): SnowballSlot {
    for (let i = 0; i < this.snowballs.length; i++) {
      if (!this.snowballs[i].active) return this.snowballs[i];
    }
    // Recycle oldest non-held, non-talon-carried snowball
    let oldest = this.snowballs[0];
    for (let i = 1; i < this.snowballs.length; i++) {
      const s = this.snowballs[i];
      if (s.mode === 'held' || s.mode === 'talon_carried') continue;
      if (oldest.mode === 'held' || oldest.mode === 'talon_carried' || s.age > oldest.age) {
        oldest = s;
      }
    }
    return oldest;
  }

  private spawnFrostPatch(x: number, floorY: number, z: number, radius: number): void {
    const p = this.frostPatches[this.patchCursor];
    this.patchCursor = (this.patchCursor + 1) % this.frostPatches.length;
    p.active = true;
    p.x = x;
    p.y = floorY + 0.005;
    p.z = z;
    p.radius = Math.max(0.1, Math.min(0.38, radius));
    p.age = 0;
    p.life = FROST_PATCH_LIFE_SEC;
  }

  /** Holds a player snowball in Quest 3 hand Carry Mode (reuses any currently held slot). */
  public holdSnowball(x: number, y: number, z: number): number {
    let slot = this.snowballs.find((s) => s.active && s.mode === 'held');
    if (!slot) {
      slot = this.allocSnowballSlot();
      slot.id = this.nextId++;
    }
    slot.active = true;
    slot.owner = 'player';
    slot.mode = 'held';
    slot.x = Number.isFinite(x) ? x : 0;
    slot.y = Number.isFinite(y) ? y : BASE_SNOWBALL_RADIUS;
    slot.z = Number.isFinite(z) ? z : 0;
    slot.vx = 0;
    slot.vy = 0;
    slot.vz = 0;
    slot.radius = BASE_SNOWBALL_RADIUS;
    slot.growing = false;
    slot.rollDistance = 0;
    slot.age = 0;
    slot.hasBouncedFloor = false;
    slot.canBuildSnowman = true;
    slot.carrierSpecies = null;
    slot.sourceSpecies = null;
    slot.trailTimer = 0;
    return slot.id;
  }

  /** Launches a snowball from player hand, tablet flick, desktop click, or dino throw-back! */
  public throwSnowball(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    opts?: {
      owner?: SnowballOwner;
      sourceSpecies?: SpeciesId | null;
      canBuildSnowman?: boolean;
      radius?: number;
      reuseHeld?: boolean;
    },
  ): number {
    let slot =
      opts?.reuseHeld === true ? this.snowballs.find((s) => s.active && s.mode === 'held') : undefined;
    if (!slot) {
      slot = this.allocSnowballSlot();
      slot.id = this.nextId++;
    }
    const svx = Number.isFinite(vx) ? vx : 0;
    const svy = Number.isFinite(vy) ? vy : 0;
    const svz = Number.isFinite(vz) ? vz : 0;
    const speed = Math.hypot(svx, svy, svz);
    const scale = speed > SNOWBALL_MAX_SPEED ? SNOWBALL_MAX_SPEED / speed : 1;

    slot.active = true;
    slot.owner = opts?.owner ?? 'player';
    slot.mode = 'airborne';
    slot.x = Number.isFinite(x) ? x : 0;
    slot.y = Number.isFinite(y) ? y : BASE_SNOWBALL_RADIUS;
    slot.z = Number.isFinite(z) ? z : 0;
    slot.vx = svx * scale;
    slot.vy = svy * scale;
    slot.vz = svz * scale;
    slot.radius =
      opts?.radius !== undefined && Number.isFinite(opts.radius) && opts.radius > 0
        ? opts.radius
        : BASE_SNOWBALL_RADIUS;
    slot.growing = false;
    slot.rollDistance = 0;
    slot.age = 0;
    slot.hasBouncedFloor = false;
    slot.canBuildSnowman = opts?.canBuildSnowman ?? slot.owner === 'player';
    slot.carrierSpecies = null;
    slot.sourceSpecies = opts?.sourceSpecies ?? null;
    slot.trailTimer = 0;
    return slot.id;
  }

  /** Spawns a gently rolling floor snowball (ideal for floor taps so dinos can chase/chomp/bulldoze!). */
  public rollSnowballOnFloor(
    x: number,
    floorY: number,
    z: number,
    vx: number,
    vz: number,
    owner: SnowballOwner = 'player',
  ): number {
    const slot = this.allocSnowballSlot();
    slot.id = this.nextId++;
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    slot.active = true;
    slot.owner = owner;
    slot.mode = 'rolling';
    slot.x = Number.isFinite(x) ? x : 0;
    slot.y = safeFloorY + BASE_SNOWBALL_RADIUS;
    slot.z = Number.isFinite(z) ? z : 0;
    slot.vx = Number.isFinite(vx) ? vx : 0;
    slot.vy = 0;
    slot.vz = Number.isFinite(vz) ? vz : 0;
    slot.radius = BASE_SNOWBALL_RADIUS;
    slot.growing = false;
    slot.rollDistance = 0;
    slot.age = 0;
    slot.hasBouncedFloor = true;
    slot.canBuildSnowman = owner === 'player';
    slot.carrierSpecies = null;
    slot.sourceSpecies = null;
    slot.trailTimer = 0;
    return slot.id;
  }

  /** Baby Triceratops head-pushes a rolling snowball — activates cartoon growing snowball physics! */
  public pushSnowballGrowing(snowballId: number, dirX: number, dirZ: number, pushSpeed = 1.65): boolean {
    const slot = this.snowballs.find((s) => s.active && s.id === snowballId);
    if (!slot) return false;
    const len = Math.hypot(dirX, dirZ) || 1;
    slot.mode = 'rolling';
    slot.growing = true;
    slot.owner = 'dino';
    slot.sourceSpecies = 'trike_baby';
    slot.vx = (dirX / len) * pushSpeed;
    slot.vz = (dirZ / len) * pushSpeed;
    slot.vy = 0;
    slot.age = Math.min(slot.age, 4.0);
    return true;
  }

  /** Baby T-Rex kicks/bats a floor snowball playfully back toward the player (or buddy)! */
  public kickSnowballToward(
    snowballId: number,
    targetX: number,
    targetY: number,
    targetZ: number,
    sourceSpecies: SpeciesId,
  ): boolean {
    const slot = this.snowballs.find((s) => s.active && s.id === snowballId);
    if (!slot) return false;
    const dx = targetX - slot.x;
    const dz = targetZ - slot.z;
    const dist = Math.max(0.45, Math.hypot(dx, dz));
    const flightTime = Math.min(0.82, Math.max(0.42, dist / 2.5));
    const vx = dx / flightTime;
    const vz = dz / flightTime;
    const vy = Math.max(
      1.25,
      Math.min(2.85, (targetY - slot.y - 0.5 * SNOWBALL_GRAVITY * flightTime * flightTime) / flightTime),
    );
    slot.owner = 'dino';
    slot.sourceSpecies = sourceSpecies;
    slot.mode = 'airborne';
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.growing = false;
    slot.canBuildSnowman = false;
    slot.hasBouncedFloor = false;
    slot.age = 0;
    return true;
  }

  /** Mini Pterodactyl snatches a snowball in its talons for a Snowball Bomber run! */
  public attachToTalons(snowballId: number, speciesId: SpeciesId): boolean {
    const slot = this.snowballs.find((s) => s.active && s.id === snowballId);
    if (!slot) return false;
    slot.mode = 'talon_carried';
    slot.owner = 'bomber';
    slot.carrierSpecies = speciesId;
    slot.sourceSpecies = speciesId;
    slot.vx = 0;
    slot.vy = 0;
    slot.vz = 0;
    slot.canBuildSnowman = false;
    slot.age = 0;
    return true;
  }

  public syncTalonCarried(speciesId: SpeciesId, x: number, y: number, z: number): void {
    for (let i = 0; i < this.snowballs.length; i++) {
      const s = this.snowballs[i];
      if (s.active && s.mode === 'talon_carried' && s.carrierSpecies === speciesId) {
        s.x = x;
        s.y = y;
        s.z = z;
      }
    }
  }

  /** Mini Pterodactyl drops its talon-carried snowball straight down from above! */
  public dropFromTalons(speciesId: SpeciesId, vx = 0, vz = 0): boolean {
    const slot = this.snowballs.find(
      (s) => s.active && s.mode === 'talon_carried' && s.carrierSpecies === speciesId,
    );
    if (!slot) return false;
    slot.mode = 'airborne';
    slot.owner = 'bomber';
    slot.carrierSpecies = null;
    slot.sourceSpecies = speciesId;
    slot.vx = vx;
    slot.vy = -0.35;
    slot.vz = vz;
    slot.hasBouncedFloor = false;
    slot.canBuildSnowman = false;
    slot.age = 0;
    return true;
  }

  /** Consumes/pops a snowball cleanly (e.g., T-Rex chomp brain-freeze or Ptero mid-air shred!). */
  public popSnowball(
    snowballId: number,
    opts?: { big?: boolean; fromShred?: boolean; floorY?: number },
  ): boolean {
    const slot = this.snowballs.find((s) => s.active && s.id === snowballId);
    if (!slot) return false;
    const x = slot.x;
    const y = slot.y;
    const z = slot.z;
    const r = slot.radius;
    slot.active = false;
    slot.carrierSpecies = null;
    const fy = opts?.floorY ?? Math.max(0, y - r);
    this.spawnFrostPatch(x, fy, z, opts?.big ? 0.28 : 0.16);
    this.events.push({
      type: 'poof',
      x,
      y,
      z,
      radius: r,
      big: Boolean(opts?.big),
      fromShred: opts?.fromShred,
    });
    return true;
  }

  /** Dino charges/pounces into the built Mini AR Snowman -> epic snow explosion! */
  public smashSnowman(speciesId: SpeciesId): boolean {
    if (!this.snowman.active || this.snowman.smashed || this.snowman.stage < 3) return false;
    this.snowman.smashed = true;
    this.snowman.smashTimer = 0.75;
    this.spawnFrostPatch(this.snowman.x, this.snowman.y, this.snowman.z, 0.36);
    this.events.push({
      type: 'snowman_smash',
      speciesId,
      x: this.snowman.x,
      y: this.snowman.y + 0.18,
      z: this.snowman.z,
    });
    return true;
  }

  /** Adds snow tiers toward building the Mini AR Snowman at a walkable room location. */
  public addSnowmanTier(
    x: number,
    floorY: number,
    z: number,
    playerX: number,
    playerZ: number,
    area: RoomPlayArea,
    tiersToAdd = 1,
  ): boolean {
    if (this.snowman.active && !this.snowman.smashed && this.snowman.stage >= 3) {
      return false;
    }
    if (!this.snowman.active || this.snowman.smashed) {
      const clamped = clampToPlayArea(area, x, z);
      this.snowman.active = true;
      this.snowman.smashed = false;
      this.snowman.smashTimer = 0;
      this.snowman.x = clamped.x;
      this.snowman.y = floorY;
      this.snowman.z = clamped.z;
      this.snowman.yaw = Math.atan2(playerX - clamped.x, playerZ - clamped.z);
      this.snowman.stage = Math.min(3, Math.max(1, tiersToAdd)) as 1 | 2 | 3;
      this.snowman.age = 0;
      this.snowman.popPulse = 1.0;
      this.events.push({
        type: 'snowman_stack',
        stage: this.snowman.stage,
        x: this.snowman.x,
        y: this.snowman.y,
        z: this.snowman.z,
      });
      return true;
    }

    const dist = Math.hypot(x - this.snowman.x, z - this.snowman.z);
    if (dist <= SNOWMAN_STACK_RADIUS) {
      const nextStage = Math.min(3, this.snowman.stage + tiersToAdd) as 1 | 2 | 3;
      if (nextStage > this.snowman.stage) {
        this.snowman.stage = nextStage;
        this.snowman.age = 0;
        this.snowman.popPulse = 1.0;
        this.snowman.yaw = Math.atan2(playerX - this.snowman.x, playerZ - this.snowman.z);
        this.events.push({
          type: 'snowman_stack',
          stage: nextStage,
          x: this.snowman.x,
          y: this.snowman.y,
          z: this.snowman.z,
        });
        return true;
      }
    }
    return false;
  }

  public getBestSnowballForSpecies(
    speciesId: SpeciesId,
    dinoX: number,
    dinoZ: number,
  ): SnowballStimulus | null {
    let best: SnowballSlot | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.snowballs.length; i++) {
      const s = this.snowballs[i];
      if (!s.active || s.mode === 'held') continue;
      if (s.mode === 'talon_carried' && s.carrierSpecies !== speciesId) continue;
      // Don't immediately chase our own freshly flung return snowball!
      if (s.owner === 'dino' && s.sourceSpecies === speciesId && !s.growing && s.age < 1.2) continue;
      if (s.owner === 'bomber' && s.sourceSpecies === speciesId && s.mode === 'airborne') continue;
      const d = Math.hypot(s.x - dinoX, s.z - dinoZ);
      const bonus = s.mode === 'rolling' ? -0.35 : 0;
      if (d + bonus < bestScore) {
        bestScore = d + bonus;
        best = s;
      }
    }
    if (!best) return null;
    return {
      id: best.id,
      owner: best.owner,
      mode: best.mode,
      x: best.x,
      y: best.y,
      z: best.z,
      vx: best.vx,
      vy: best.vy,
      vz: best.vz,
      radius: best.radius,
      growing: best.growing,
      carrierSpecies: best.carrierSpecies,
    };
  }

  public getSnowmanStimulus(): SnowmanStimulus | null {
    if (!this.snowman.active || this.snowman.smashed) return null;
    return {
      active: true,
      stage: this.snowman.stage,
      x: this.snowman.x,
      y: this.snowman.y,
      z: this.snowman.z,
      readyToSmash: this.snowman.stage >= 3,
    };
  }

  public hasActiveSnow(): boolean {
    if (this.snowman.active) return true;
    for (let i = 0; i < this.snowballs.length; i++) {
      if (this.snowballs[i].active) return true;
    }
    return false;
  }

  public clearAll(): void {
    for (let i = 0; i < this.snowballs.length; i++) {
      this.snowballs[i].active = false;
      this.snowballs[i].carrierSpecies = null;
    }
    for (let i = 0; i < this.frostPatches.length; i++) {
      this.frostPatches[i].active = false;
    }
    this.snowman.active = false;
    this.snowman.stage = 0;
    this.snowman.smashed = false;
  }

  public step(
    dt: number,
    area: RoomPlayArea,
    dinos: readonly DinoColliderInfo[],
    playerHead: { x: number; y: number; z: number },
  ): readonly SnowballEvent[] {
    this.events.length = 0;
    if (!Number.isFinite(dt) || dt <= 0) {
      return this.events;
    }
    const safeDt = Math.min(0.05, dt);
    const safeHeadX = Number.isFinite(playerHead.x) ? playerHead.x : area.centerX;
    const safeHeadY = Number.isFinite(playerHead.y) ? playerHead.y : area.floorY + 1.4;
    const safeHeadZ = Number.isFinite(playerHead.z) ? playerHead.z : area.centerZ;

    // 1. Update melting frost patches
    for (let i = 0; i < this.frostPatches.length; i++) {
      const p = this.frostPatches[i];
      if (!p.active) continue;
      p.age += safeDt;
      if (p.age >= p.life) {
        p.active = false;
      }
    }

    // 2. Update Mini AR Snowman timers
    if (this.snowman.active) {
      if (this.snowman.popPulse > 0) {
        this.snowman.popPulse = Math.max(0, this.snowman.popPulse - safeDt * 3.2);
      }
      if (this.snowman.smashed) {
        this.snowman.smashTimer -= safeDt;
        if (this.snowman.smashTimer <= 0) {
          this.snowman.active = false;
          this.snowman.stage = 0;
          this.snowman.smashed = false;
        }
      } else {
        this.snowman.age += safeDt;
        if (this.snowman.age >= SNOWMAN_MAX_LIFE_SEC) {
          this.snowman.active = false;
          this.snowman.stage = 0;
        }
      }
    }

    // 3. Simulate active snowballs
    for (let i = 0; i < this.snowballs.length; i++) {
      const s = this.snowballs[i];
      if (!s.active) continue;
      if (s.mode === 'held' || s.mode === 'talon_carried') continue;

      s.age += safeDt;
      if (s.age >= SNOWBALL_MAX_LIFE_SEC) {
        this.spawnFrostPatch(s.x, area.floorY, s.z, Math.max(0.14, s.radius * 2.1));
        s.active = false;
        continue;
      }

      const prevX = s.x;
      const prevZ = s.z;
      const wasAirborne = s.mode === 'airborne';
      const preSpeed = Math.hypot(s.vx, s.vy, s.vz);

      this.scratchPos.x = s.x;
      this.scratchPos.y = s.y;
      this.scratchPos.z = s.z;
      this.scratchVel.x = s.vx;
      this.scratchVel.y = s.vy;
      this.scratchVel.z = s.vz;
      this.scratchBallisticConfig.radius = s.radius;
      this.scratchBallisticConfig.gravity = wasAirborne ? SNOWBALL_GRAVITY : 0;
      this.scratchBallisticConfig.floorRestitution = s.hasBouncedFloor ? 0 : 0.24;
      this.scratchBallisticConfig.floorBounceMinSpeed = s.hasBouncedFloor ? Infinity : 0.75;
      this.scratchBallisticConfig.floorRollDrag = s.growing ? 0.58 : 1.55;

      const bRes = stepBallisticBody(
        this.scratchPos,
        this.scratchVel,
        area,
        this.scratchBallisticConfig,
        safeDt,
        this.scratchBallistic,
      );
      s.x = this.scratchPos.x;
      s.y = this.scratchPos.y;
      s.z = this.scratchPos.z;
      s.vx = this.scratchVel.x;
      s.vy = this.scratchVel.y;
      s.vz = this.scratchVel.z;

      // Rolling spin visuals
      const dxStep = s.x - prevX;
      const dzStep = s.z - prevZ;
      const stepDist = Math.hypot(dxStep, dzStep);
      if (stepDist > 1e-5 && s.radius > 1e-4) {
        s.spinX += dzStep / s.radius;
        s.spinZ -= dxStep / s.radius;
      }

      // Check player splash from dino-thrown / bomber snowballs!
      if ((s.owner === 'dino' || s.owner === 'bomber') && wasAirborne) {
        const distPlayer = Math.hypot(s.x - safeHeadX, s.y - safeHeadY, s.z - safeHeadZ);
        if (distPlayer < 0.48) {
          s.active = false;
          this.events.push({
            type: 'player_splash',
            x: s.x,
            y: s.y,
            z: s.z,
            fromBomber: s.owner === 'bomber',
          });
          this.events.push({
            type: 'poof',
            x: s.x,
            y: s.y,
            z: s.z,
            radius: s.radius,
            big: false,
          });
          continue;
        }
      }

      // Direct hit check against active hatched dinos!
      if (wasAirborne && s.age > 0.04) {
        let hitDino = false;
        const speed = Math.max(preSpeed, Math.hypot(s.vx, s.vy, s.vz));
        for (let dIdx = 0; dIdx < dinos.length; dIdx++) {
          const d = dinos[dIdx];
          if (!d.hatched) continue;
          if (s.sourceSpecies === d.speciesId && s.age < 0.65) continue;
          const hitCenterY = d.y + (d.isFlying ? 0.14 : 0.22) * d.scale;
          const hitRadius = (d.isFlying ? 0.28 : 0.23) * d.scale + s.radius;
          const dist = Math.hypot(s.x - d.x, s.y - hitCenterY, s.z - d.z);
          if (dist <= hitRadius) {
            hitDino = true;
            const highAirborne = s.y > area.floorY + 0.48 && (d.isFlying || d.speciesId === 'ptero_mini');
            if (s.owner === 'bomber') {
              // Bomber drop splashing a Playdate ground buddy!
              s.active = false;
              this.spawnFrostPatch(d.x, area.floorY, d.z, 0.24);
              this.events.push({ type: 'poof', x: s.x, y: s.y, z: s.z, radius: s.radius, big: true });
              this.events.push({
                type: 'buddy_splash',
                speciesId: d.speciesId,
                x: d.x,
                y: d.y + 0.24,
                z: d.z,
              });
            } else {
              // Direct playful hit on a dino!
              s.active = false;
              this.spawnFrostPatch(d.x, area.floorY, d.z, 0.18);
              this.events.push({
                type: 'poof',
                x: s.x,
                y: s.y,
                z: s.z,
                radius: s.radius,
                big: highAirborne,
                fromShred: highAirborne && d.speciesId === 'ptero_mini',
              });
              this.events.push({
                type: 'dino_direct_hit',
                speciesId: d.speciesId,
                snowballId: s.id,
                x: s.x,
                y: s.y,
                z: s.z,
                highAirborne,
                speed,
              });
            }
            break;
          }
        }
        if (hitDino) continue;
      }

      // Check stacking onto an in-progress Mini AR Snowman (when tossed/rolled right onto it!)
      if (s.canBuildSnowman && this.snowman.active && !this.snowman.smashed && this.snowman.stage < 3) {
        const distSnowmanXZ = Math.hypot(s.x - this.snowman.x, s.z - this.snowman.z);
        const heightOk = s.y <= area.floorY + 0.42;
        if (
          distSnowmanXZ <= SNOWMAN_STACK_RADIUS * 0.72 &&
          heightOk &&
          (s.hasBouncedFloor || bRes.floorHit || s.mode === 'rolling' || s.vy < 0)
        ) {
          const tiers = s.radius >= 0.105 ? 2 : 1;
          s.active = false;
          this.addSnowmanTier(this.snowman.x, area.floorY, this.snowman.z, safeHeadX, safeHeadZ, area, tiers);
          this.events.push({
            type: 'poof',
            x: this.snowman.x,
            y: area.floorY + 0.16,
            z: this.snowman.z,
            radius: s.radius,
            big: this.snowman.stage >= 3,
          });
          continue;
        }
      }

      // Floor landing & rolling transition (physics already resolved by `stepBallisticBody`)
      if (bRes.floorHit) {
        if (s.owner === 'bomber' && bRes.floorImpactSpeed > 1.2) {
          // Bomber snowball explodes in a joyful snow shower on impact!
          s.active = false;
          this.spawnFrostPatch(s.x, area.floorY, s.z, 0.28);
          this.events.push({ type: 'poof', x: s.x, y: s.y, z: s.z, radius: s.radius, big: true });
          // Check if it splashed close to player or a ground buddy!
          const playerXZ = Math.hypot(s.x - playerHead.x, s.z - playerHead.z);
          if (playerXZ < 0.85) {
            this.events.push({ type: 'player_splash', x: s.x, y: s.y, z: s.z, fromBomber: true });
          }
          for (let dIdx = 0; dIdx < dinos.length; dIdx++) {
            const d = dinos[dIdx];
            if (!d.hatched || d.speciesId === s.sourceSpecies) continue;
            if (Math.hypot(s.x - d.x, s.z - d.z) < 0.75) {
              this.events.push({
                type: 'buddy_splash',
                speciesId: d.speciesId,
                x: d.x,
                y: d.y + 0.24,
                z: d.z,
              });
            }
          }
          continue;
        }

        if (bRes.floorBounced) {
          s.hasBouncedFloor = true;
          this.spawnFrostPatch(s.x, area.floorY, s.z, 0.12);
          // Start a Snowman base mound if a player snowball lands cleanly and no snowman is active yet!
          if (s.canBuildSnowman && !this.snowman.active) {
            const nearbyPeer = this.snowballs.find(
              (other) =>
                other.active &&
                other.id !== s.id &&
                other.canBuildSnowman &&
                other.mode === 'rolling' &&
                Math.hypot(other.x - s.x, other.z - s.z) < SNOWMAN_STACK_RADIUS,
            );
            if (nearbyPeer) {
              const mx = (s.x + nearbyPeer.x) * 0.5;
              const mz = (s.z + nearbyPeer.z) * 0.5;
              nearbyPeer.active = false;
              s.active = false;
              this.addSnowmanTier(mx, area.floorY, mz, playerHead.x, playerHead.z, area, 2);
              this.events.push({
                type: 'poof',
                x: mx,
                y: area.floorY + 0.14,
                z: mz,
                radius: 0.08,
                big: false,
              });
              continue;
            }
          }
        } else {
          s.mode = 'rolling';
          s.hasBouncedFloor = true;
          if (s.vx === 0 && s.vz === 0) {
            // Resting player snowball next to another resting/rolling player snowball starts stacking!
            if (s.canBuildSnowman && !this.snowman.active && s.age > 0.35) {
              const peer = this.snowballs.find(
                (other) =>
                  other.active &&
                  other.id !== s.id &&
                  other.canBuildSnowman &&
                  other.mode === 'rolling' &&
                  Math.hypot(other.x - s.x, other.z - s.z) < SNOWMAN_STACK_RADIUS,
              );
              if (peer) {
                const mx = (s.x + peer.x) * 0.5;
                const mz = (s.z + peer.z) * 0.5;
                peer.active = false;
                s.active = false;
                this.addSnowmanTier(mx, area.floorY, mz, playerHead.x, playerHead.z, area, 2);
                this.events.push({
                  type: 'poof',
                  x: mx,
                  y: area.floorY + 0.14,
                  z: mz,
                  radius: 0.08,
                  big: false,
                });
                continue;
              }
            }
          }
        }
      }

      // Triceratops Cartoon Growing Snowball Physics!
      if (s.growing && s.mode === 'rolling' && stepDist > 0.001) {
        s.rollDistance += stepDist;
        s.radius = Math.min(MAX_SNOWBALL_RADIUS, BASE_SNOWBALL_RADIUS + s.rollDistance * 0.068);
        s.y = Math.max(s.y, area.floorY + s.radius);
        s.trailTimer += safeDt;
        if (s.trailTimer >= 0.09) {
          s.trailTimer = 0;
          this.events.push({ type: 'roll_trail', x: s.x, y: area.floorY + 0.04, z: s.z, radius: s.radius });
        }
        // Reached giant size -> EPIC SNOW CONFETTI BURST (or instant Snowman build if near a mound!)
        if (s.radius >= MAX_SNOWBALL_RADIUS - 0.004) {
          const sx = s.x;
          const sy = s.y;
          const sz = s.z;
          const sr = s.radius;
          s.active = false;
          this.spawnFrostPatch(sx, area.floorY, sz, 0.34);
          this.events.push({ type: 'giant_pop', x: sx, y: sy, z: sz, radius: sr });
          // Giant snowball burst leaves a Snowman base ready for 1 more snowball (or finishes an active snowman!)
          if (!this.snowman.active) {
            this.addSnowmanTier(sx, area.floorY, sz, playerHead.x, playerHead.z, area, 2);
          } else if (!this.snowman.smashed && this.snowman.stage < 3) {
            this.addSnowmanTier(
              this.snowman.x,
              area.floorY,
              this.snowman.z,
              playerHead.x,
              playerHead.z,
              area,
              2,
            );
          }
          continue;
        }
      }

      if (bRes.roomBounced) {
        // Hard wall/furniture impact explodes the snowball in a powdery POOF!
        if (s.growing && s.radius >= 0.095) {
          const sx = s.x;
          const sy = s.y;
          const sz = s.z;
          const sr = s.radius;
          s.active = false;
          this.spawnFrostPatch(sx, area.floorY, sz, 0.32);
          this.events.push({ type: 'giant_pop', x: sx, y: sy, z: sz, radius: sr });
        } else if (bRes.roomImpactSpeed >= 1.85 && !bRes.onSurfaceTop) {
          const sx = s.x;
          const sy = s.y;
          const sz = s.z;
          const sr = s.radius;
          s.active = false;
          this.spawnFrostPatch(sx, area.floorY, sz, 0.16);
          this.events.push({ type: 'poof', x: sx, y: sy, z: sz, radius: sr, big: false });
        }
      }
    }

    return this.events;
  }
}
