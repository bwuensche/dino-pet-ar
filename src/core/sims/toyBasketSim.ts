/**
 * Pure-TS Interactive Toy Basket & 4 Basket Toys Simulator (`src/core/sims/toyBasketSim.ts`).
 *
 * Powers the portable Woven Toy Basket (3D Living Room + Meta Quest 3 + Handheld AR + Photo Playroom)
 * and its 4 kid-delighting toys:
 *  - `squeaky_duck`  — Squishy rubber duck with pitch-varied squeaks & species shake/boop physics
 *  - `keepy_balloon` — Slow-mo Keepy-Uppy floating balloon on a tethered star weight with streak celebrations
 *  - `jack_box`      — Winding 6-note musical Jack-in-the-Box with spring-popped puppet & dino startle-giggle
 *  - `cuddle_plush`  — Knitted baby plushie carried proudly in mouth/talons to the player or Cozy Floor Nest
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & Vitest testable), zero per-frame GC.
 */

import type { SpeciesId } from '../domain/species.ts';
import {
  clampToPlayArea,
  isPointInNestZone,
  isPointWalkable,
  type RoomPlayArea,
} from '../navigation/roomGraph.ts';
import { resolveToyRoomCollision, type ToyBounceResult, type ToyVec3Like } from './toyPhysics.ts';

export type BasketToyKind = 'squeaky_duck' | 'keepy_balloon' | 'jack_box' | 'cuddle_plush';

export const ALL_BASKET_TOY_KINDS: readonly BasketToyKind[] = [
  'squeaky_duck',
  'keepy_balloon',
  'jack_box',
  'cuddle_plush',
] as const;

export type BasketPlacementMode = 'hidden' | 'living_room' | 'ar';
export type BasketToyPhase = 'in_basket' | 'popping' | 'active' | 'carried' | 'resting';
export type JackBoxPhase = 'closed' | 'winding' | 'popped';
export type PlushDeliveryTarget = 'player' | 'nest';

export const TOY_BASKET_RADIUS = 0.22;
export const LIVING_ROOM_BASKET_X = 1.74;
export const LIVING_ROOM_BASKET_Z = 0.44;
export const SQUEAKY_DUCK_RADIUS = 0.055;
export const JACK_BOX_RADIUS = 0.072;
export const CUDDLE_PLUSH_RADIUS = 0.058;
export const BALLOON_RADIUS = 0.088;

export interface BasketToyStimulus {
  kind: BasketToyKind;
  phase: BasketToyPhase;
  x: number;
  y: number;
  z: number;
  jackPhase: JackBoxPhase;
  deliveryTarget: PlushDeliveryTarget;
  rallyStreak: number;
  carrierSpecies: SpeciesId | null;
  pickerSpecies: SpeciesId | null;
}

/** Single source of truth for Keepy-Uppy Balloon rainbow celebration streaks (`3, 5, 8, 10, 15, ...`). */
export function isBalloonCelebrateStreak(streak: number): boolean {
  return streak === 3 || streak === 5 || streak === 8 || (streak > 8 && streak % 5 === 0);
}

export type BasketToyBrainEvent =
  | {
      type: 'basket_duck_play';
      carryNow: boolean;
      dirX: number;
      dirZ: number;
      x: number;
      y: number;
      z: number;
    }
  | { type: 'basket_balloon_bat'; towardX: number; towardZ: number; x: number; y: number; z: number }
  | { type: 'basket_jack_poke'; x: number; y: number; z: number }
  | { type: 'basket_plush_pickup'; x: number; y: number; z: number }
  | { type: 'basket_toy_drop'; kind: BasketToyKind; atNest: boolean; x: number; y: number; z: number };

export interface BasketToyBrainState {
  active: BasketToyStimulus | null;
  cooldown: number;
  carryingKind: BasketToyKind | null;
  approachFlying: boolean;
  actionSent: boolean;
  carryTarget: { x: number; z: number };
  carryToNest: boolean;
  clip: string;
}

export function createBasketToyBrainState(): BasketToyBrainState {
  const s = { carryTarget: { x: 0, z: 0 } } as BasketToyBrainState;
  resetBasketToyBrainState(s);
  return s;
}

export function resetBasketToyBrainState(s: BasketToyBrainState): void {
  s.active = null;
  s.cooldown = 0;
  s.carryingKind = null;
  s.approachFlying = false;
  s.actionSent = false;
  s.carryTarget.x = 0;
  s.carryTarget.z = 0;
  s.carryToNest = false;
  s.clip = 'happy_hop';
}

type EvPos = { readonly x: number; readonly y: number; readonly z: number };
export type ToyBasketEvent =
  | ({ readonly type: 'basket_duck_squeak'; readonly pitchSeed: number; readonly byDino: boolean } & EvPos)
  | ({ readonly type: 'basket_jack_wind_note'; readonly noteIndex: number } & EvPos)
  | ({ readonly type: 'basket_jack_pop' } & EvPos);

export interface BasketToyStepOptions {
  readonly carrierMouth?: ToyVec3Like | null;
  readonly carrierTalon?: ToyVec3Like | null;
  readonly carrierIsFlyer?: boolean;
}

const JACK_WIND_DURATION_SEC = 2.04;
const JACK_NOTE_COUNT = 6;
const JACK_POPPED_HOLD_SEC = 4.6;
const BALLOON_GRAVITY = -1.25;
const BALLOON_MIN_CLEARANCE = 0.2;
const BALLOON_MAX_CLEARANCE = 1.12;
const BALLOON_REST_HEIGHT = 0.36;
const BALLOON_TETHER_MAX_XZ = 1.25;
const TOY_REST_TTL_SEC = 14.0;

/**
 * Finds a walkable, furniture-free spot near the Cozy Floor Nest (`~0.88–1.08 m` away)
 * for automatically placing the portable Toy Basket in AR / Photo Playroom sessions.
 */
export function computeDefaultArBasketSpot(
  nestPos: ToyVec3Like,
  area: RoomPlayArea,
  out: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const floorY = area.floorY;
  // Prefer front-right, front-left, right, left, then closer ring so the basket sits naturally in sight.
  const candidates = [
    0.92, 0.34, -0.92, 0.34, 0.86, -0.28, -0.86, -0.28, 0.72, 0.56, -0.72, 0.56, 0.64, 0.0, -0.64, 0.0,
  ];
  for (let i = 0; i < candidates.length; i += 2) {
    const cx = nestPos.x + candidates[i];
    const cz = nestPos.z + candidates[i + 1];
    if (area.nestZone && isPointInNestZone(area.nestZone, cx, cz, TOY_BASKET_RADIUS + 0.12)) continue;
    if (isPointWalkable(area, cx, cz, false)) {
      out.x = cx;
      out.y = floorY;
      out.z = cz;
      return out;
    }
  }

  // Guaranteed safe clamped fallback outside the nest
  const fallback = clampToPlayArea(area, nestPos.x + 0.78, nestPos.z + 0.24);
  out.x = fallback.x;
  out.y = floorY;
  out.z = fallback.z;
  return out;
}

const SPECIES_PREFERRED_ORDER: Record<SpeciesId, readonly BasketToyKind[]> = {
  rex_baby: ['squeaky_duck', 'jack_box', 'keepy_balloon', 'cuddle_plush'],
  ptero_mini: ['keepy_balloon', 'squeaky_duck', 'cuddle_plush', 'jack_box'],
  trike_baby: ['jack_box', 'squeaky_duck', 'keepy_balloon', 'cuddle_plush'],
  brachio_baby: ['keepy_balloon', 'cuddle_plush', 'jack_box', 'squeaky_duck'],
};

export class ToyBasketSim {
  private readonly rng: () => number;

  // Portable basket fixture state
  public placed = false;
  public placementMode: BasketPlacementMode = 'hidden';
  public basketX = LIVING_ROOM_BASKET_X;
  public basketY = 0;
  public basketZ = LIVING_ROOM_BASKET_Z;
  public basketYaw = 0;
  public basketWiggleTimer = 0;
  public basketBloomAge = 1.0;

  // Active popped-out toy state (1 active featured basket toy at a time)
  public activeKind: BasketToyKind | null = null;
  public phase: BasketToyPhase = 'in_basket';
  public carrierSpecies: SpeciesId | null = null;
  public pickerSpecies: SpeciesId | null = null;
  public x = 0;
  public y = 0;
  public z = 0;
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public yaw = 0;
  public bloomAge = 0;
  public squash = 0;
  public squashVel = 0;
  public age = 0;
  public restAge = 0;
  public playBoutsCompleted = 0;

  // Duck specific
  public squeakNonce = 0;
  public duckWobblePhase = 0;

  // Balloon specific
  public balloonAnchorX = 0;
  public balloonAnchorY = 0;
  public balloonAnchorZ = 0;
  public balloonRallyStreak = 0;
  public balloonBounceNonce = 0;
  public balloonBobPhase = 0;

  // Jack-in-the-Box specific
  public jackPhase: JackBoxPhase = 'closed';
  public jackWindProgress = 0;
  public jackCrankAngle = 0;
  public jackLastNoteIdx = -1;
  public jackLidAngle = 0;
  public jackPuppetHeight = 0;
  public jackPuppetVel = 0;
  public jackPuppetSwayPhase = 0;
  public jackPopTimer = 0;
  public jackFreshPopAge = 99;

  // Cuddle Plush specific
  public plushDeliveryTarget: PlushDeliveryTarget = 'player';
  public plushCuddlePulse = 0;

  // Selection anti-repeat state
  private playerCycleIndex = 0;
  private lastPickedKind: BasketToyKind | null = null;

  // Pre-allocated zero-GC buffers
  private readonly eventBuf: ToyBasketEvent[] = [];
  private readonly scratchStimulus: BasketToyStimulus = {
    kind: 'squeaky_duck',
    phase: 'in_basket',
    x: 0,
    y: 0,
    z: 0,
    jackPhase: 'closed',
    deliveryTarget: 'player',
    rallyStreak: 0,
    carrierSpecies: null,
    pickerSpecies: null,
  };
  private readonly scratchCollisionPos = { x: 0, y: 0, z: 0 };
  private readonly scratchCollisionVel = { x: 0, y: 0, z: 0 };
  private readonly scratchBounce: ToyBounceResult = {
    bounced: false,
    impactSpeed: 0,
    onSurfaceTop: false,
  };

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  // ---- Basket Placement (Living Room & AR) ----

  public placeInLivingRoom(floorY = 0): void {
    this.placed = true;
    this.placementMode = 'living_room';
    this.basketX = LIVING_ROOM_BASKET_X;
    this.basketY = floorY;
    this.basketZ = LIVING_ROOM_BASKET_Z;
    this.basketYaw = -0.35;
    this.basketBloomAge = 1.0;
  }

  public placeInAr(x: number, y: number, z: number, yaw = 0, animateBloom = true): void {
    const moved =
      !this.placed || this.placementMode !== 'ar' || Math.hypot(x - this.basketX, z - this.basketZ) > 0.05;
    this.placed = true;
    this.placementMode = 'ar';
    this.basketX = x;
    this.basketY = y;
    this.basketZ = z;
    this.basketYaw = yaw;
    if (animateBloom && moved) {
      this.basketBloomAge = 0;
      this.basketWiggleTimer = 0.72;
    } else if (!animateBloom) {
      this.basketBloomAge = 1.0;
    }
  }

  public hideBasket(): void {
    this.tuckActiveToy();
    this.placed = false;
    this.placementMode = 'hidden';
    this.basketWiggleTimer = 0;
  }

  public triggerBasketWiggle(duration = 0.82): void {
    this.basketWiggleTimer = Math.max(this.basketWiggleTimer, duration);
  }

  // ---- Selecting & Popping Toys Out of the Basket ----

  /** Cycles cleanly through all 4 basket toys for player taps so kids discover every toy immediately. */
  public pickNextKindForPlayer(): BasketToyKind {
    const kind = ALL_BASKET_TOY_KINDS[this.playerCycleIndex % ALL_BASKET_TOY_KINDS.length];
    this.playerCycleIndex = (this.playerCycleIndex + 1) % ALL_BASKET_TOY_KINDS.length;
    this.lastPickedKind = kind;
    return kind;
  }

  /** Picks a species-weighted non-repeating toy for autonomous Dino Mind basket raids (zero-GC). */
  public pickKindForDino(speciesId: SpeciesId): BasketToyKind {
    const pref = SPECIES_PREFERRED_ORDER[speciesId];
    const limit = this.rng() < 0.65 ? 2 : pref.length;
    let count = 0;
    for (let i = 0; i < limit; i++) {
      if (pref[i] !== this.lastPickedKind) count += 1;
    }
    let chosen = pref[0];
    if (count > 0) {
      let pick = Math.floor(this.rng() * count) % count;
      for (let i = 0; i < limit; i++) {
        if (pref[i] === this.lastPickedKind) continue;
        if (pick === 0) {
          chosen = pref[i];
          break;
        }
        pick -= 1;
      }
    }
    this.lastPickedKind = chosen;
    return chosen;
  }

  /**
   * Pops a toy out of the woven basket toward `targetX, targetZ` (or into the play center).
   * Cleanly tucks any prior active basket toy back inside first.
   */
  public popToyOut(
    kind: BasketToyKind,
    area: RoomPlayArea,
    targetX?: number,
    targetZ?: number,
    byDino = false,
    pickerSpecies: SpeciesId | null = null,
  ): BasketToyKind {
    this.eventBuf.length = 0;
    this.resetToyState();
    this.activeKind = kind;
    this.phase = 'popping';
    this.carrierSpecies = null;
    this.pickerSpecies = byDino ? pickerSpecies : null;
    this.bloomAge = 0;
    this.triggerBasketWiggle(0.85);

    const floorY = area.floorY;
    const bx = this.placed ? this.basketX : 0;
    const bz = this.placed ? this.basketZ : 0;
    const by = this.placed ? this.basketY : floorY;

    // Direction from basket toward target (or room center)
    const goalX = targetX ?? (this.placementMode === 'living_room' ? 0.35 : bx * 0.35);
    const goalZ = targetZ ?? (this.placementMode === 'living_room' ? 0.12 : bz * 0.35);
    let dx = goalX - bx;
    let dz = goalZ - bz;
    let dist = Math.hypot(dx, dz);
    if (dist < 0.08) {
      dx = -0.8;
      dz = 0.25;
      dist = Math.hypot(dx, dz);
    }
    const dirX = dx / dist;
    const dirZ = dz / dist;

    // Land gently in open walkable space `0.55..0.95 m` in front of the basket
    const throwDist =
      kind === 'jack_box'
        ? Math.min(0.62, Math.max(0.46, dist * 0.55))
        : Math.min(0.95, Math.max(0.58, dist * 0.72));
    const landing = clampToPlayArea(area, bx + dirX * throwDist, bz + dirZ * throwDist);
    const ldx = landing.x - bx;
    const ldz = landing.z - bz;

    this.x = bx + dirX * 0.08;
    this.y = by + 0.27;
    this.z = bz + dirZ * 0.08;
    this.yaw = Math.atan2(ldx, ldz);

    if (kind === 'keepy_balloon') {
      // Balloon floats out buoyantly above its golden star weight
      this.balloonAnchorX = landing.x;
      this.balloonAnchorY = floorY;
      this.balloonAnchorZ = landing.z;
      this.vx = ldx * 1.35;
      this.vy = 1.15;
      this.vz = ldz * 1.35;
      this.balloonRallyStreak = 0;
      this.phase = 'active';
    } else if (kind === 'jack_box') {
      // Jack-in-the-Box hops cleanly onto the rug and immediately starts its suspenseful wind-up!
      this.vx = ldx * 1.6;
      this.vy = 1.55;
      this.vz = ldz * 1.6;
      this.startJackWind(0);
    } else if (kind === 'cuddle_plush') {
      this.vx = ldx * 1.55;
      this.vy = 1.75;
      this.vz = ldz * 1.55;
      this.plushDeliveryTarget = this.rng() < 0.55 ? 'player' : 'nest';
    } else {
      // squeaky_duck: playful bouncy arc!
      this.vx = ldx * 1.85;
      this.vy = 2.05;
      this.vz = ldz * 1.85;
    }

    if (kind === 'squeaky_duck') {
      this.squeakNonce += 1;
      this.squash = 0.42;
      this.squashVel = -1.6;
    }
    return kind;
  }

  /** Tucks any active basket toy cleanly back inside the basket (called by GimmickCoordinator teardown!). */
  public tuckActiveToy(): void {
    this.resetToyState();
  }

  public clearAll(): void {
    this.resetToyState();
    this.eventBuf.length = 0;
  }

  // ---- Direct Player / Dino Interactions With the Active Toy ----

  /** Player taps/pokes the active basket toy on the floor or in the air! */
  public interactWithActiveToy(
    area: RoomPlayArea,
    targetTowardX?: number,
    targetTowardZ?: number,
  ): BasketToyKind | null {
    if (!this.activeKind || this.phase === 'in_basket') return null;
    this.restAge = 0;
    const kind = this.activeKind;

    if (kind === 'squeaky_duck') {
      // Bounce & squeak toward the dino/open room!
      this.carrierSpecies = null;
      this.phase = 'active';
      const dx = (targetTowardX ?? 0) - this.x;
      const dz = (targetTowardZ ?? 0) - this.z;
      const d = Math.hypot(dx, dz);
      const dirX = d > 0.08 ? dx / d : Math.sin(this.yaw);
      const dirZ = d > 0.08 ? dz / d : Math.cos(this.yaw);
      this.vx = dirX * 1.15;
      this.vy = 1.65;
      this.vz = dirZ * 1.15;
      this.emitDuckSqueak(false);
      return kind;
    }

    if (kind === 'keepy_balloon') {
      this.batBalloon(
        targetTowardX ?? this.balloonAnchorX,
        targetTowardZ ?? this.balloonAnchorZ,
        false,
        area,
      );
      return kind;
    }

    if (kind === 'jack_box') {
      this.phase = 'active';
      if (this.jackPhase === 'winding') {
        this.jackWindProgress = Math.min(0.95, this.jackWindProgress + 0.22);
        this.squash = 0.16;
      } else {
        this.startJackWind(this.jackPhase === 'popped' ? 0.24 : 0.2);
      }
      return kind;
    }

    // cuddle_plush: gentle cozy hop & call dino to come scoop & nuzzle it!
    this.carrierSpecies = null;
    this.phase = 'active';
    this.vy = 0.95;
    this.squash = 0.26;
    this.plushCuddlePulse = 1.0;
    this.plushDeliveryTarget = this.plushDeliveryTarget === 'player' ? 'nest' : 'player';
    return kind;
  }

  /** Dino squeaks/shakes/boops the duck! */
  public dinoPlayDuck(
    speciesId: SpeciesId,
    impulseDirX: number,
    impulseDirZ: number,
    carryNow: boolean,
  ): void {
    if (this.activeKind !== 'squeaky_duck') return;
    this.restAge = 0;
    this.emitDuckSqueak(true);
    if (carryNow) {
      this.phase = 'carried';
      this.carrierSpecies = speciesId;
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
    } else {
      this.carrierSpecies = null;
      const spd = speciesId === 'trike_baby' ? 1.55 : speciesId === 'brachio_baby' ? 0.55 : 0.95;
      const lift = speciesId === 'ptero_mini' ? 0.45 : speciesId === 'trike_baby' ? 1.35 : 1.15;
      this.vx = impulseDirX * spd;
      this.vy = lift;
      this.vz = impulseDirZ * spd;
      this.playBoutsCompleted += 1;
      this.phase = this.playBoutsCompleted >= 2 ? 'resting' : 'active';
    }
  }

  /** Dino releases carried duck or cuddle plushie onto the floor/nest. */
  public dinoDropCarriedToy(dropX: number, floorY: number, dropZ: number, _atNest = false): void {
    if (!this.activeKind || this.phase !== 'carried') return;
    const kind = this.activeKind;
    this.carrierSpecies = null;
    this.x = dropX;
    this.y = floorY + (kind === 'cuddle_plush' ? 0.01 : 0.08);
    this.z = dropZ;
    this.vx = 0;
    this.vy = kind === 'squeaky_duck' ? 0.72 : 0.25;
    this.vz = 0;
    this.squash = 0.28;
    this.restAge = 0;
    this.playBoutsCompleted += 1;
    this.phase = 'resting';
    if (kind === 'squeaky_duck') {
      this.squeakNonce += 1;
      this.squash = 0.42;
      this.squashVel = -1.6;
    } else if (kind === 'cuddle_plush') {
      this.plushCuddlePulse = 1.0;
    }
  }

  /** Dino picks up the cuddle plushie (or duck) into its mouth/talons. */
  public dinoPickUpToy(speciesId: SpeciesId): boolean {
    if (this.activeKind !== 'cuddle_plush' && this.activeKind !== 'squeaky_duck') return false;
    if (this.phase === 'carried' && this.carrierSpecies !== speciesId) return false;
    this.phase = 'carried';
    this.carrierSpecies = speciesId;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.restAge = 0;
    if (this.activeKind === 'squeaky_duck') {
      this.emitDuckSqueak(true);
    }
    return true;
  }

  /** Bats the Keepy-Uppy Balloon upward with joyful streak tracking! */
  public batBalloon(
    towardX: number,
    towardZ: number,
    byDino: boolean,
    area: RoomPlayArea,
  ): { streak: number; celebrate: boolean } {
    if (this.activeKind !== 'keepy_balloon') return { streak: 0, celebrate: false };
    this.phase = 'active';
    this.restAge = 0;
    this.balloonRallyStreak += 1;
    this.balloonBounceNonce += 1;
    this.squash = 0.34;

    const dx = towardX - this.x;
    const dz = towardZ - this.z;
    const d = Math.hypot(dx, dz);
    const drift = Math.min(0.68, Math.max(0.24, d * 0.45));
    const jitter = (this.rng() - 0.5) * 0.45;
    const ang = d > 0.06 ? Math.atan2(dz, dx) + jitter : this.rng() * Math.PI * 2;
    this.vx = Math.cos(ang) * drift;
    this.vz = Math.sin(ang) * drift;
    this.vy = byDino ? 1.12 + this.rng() * 0.2 : 1.24 + this.rng() * 0.18;

    const clampedAnchor = clampToPlayArea(
      area,
      this.x * 0.65 + this.balloonAnchorX * 0.35,
      this.z * 0.65 + this.balloonAnchorZ * 0.35,
    );
    this.balloonAnchorX = clampedAnchor.x;
    this.balloonAnchorY = area.floorY;
    this.balloonAnchorZ = clampedAnchor.z;

    const celebrate = isBalloonCelebrateStreak(this.balloonRallyStreak);
    if (byDino) {
      this.playBoutsCompleted += 1;
      if (this.playBoutsCompleted >= 4) this.phase = 'resting';
    } else {
      this.playBoutsCompleted = 0;
    }
    return { streak: this.balloonRallyStreak, celebrate };
  }

  /** Dino pokes a closed Jack-in-the-Box to start it winding (or finishes reacting after pop). */
  public dinoPokeJackBox(): void {
    if (this.activeKind !== 'jack_box') return;
    this.restAge = 0;
    if (this.jackPhase === 'closed') {
      this.phase = 'active';
      this.startJackWind(0.18);
    } else if (this.jackPhase === 'popped') {
      // Dino reacted to pop — transition gently to resting so it doesn't loop forever!
      this.playBoutsCompleted += 1;
      this.phase = 'resting';
    }
  }

  // ---- Per-Frame Zero-GC Simulation Step ----

  public step(dt: number, area: RoomPlayArea, opts?: BasketToyStepOptions): readonly ToyBasketEvent[] {
    this.eventBuf.length = 0;
    if (!Number.isFinite(dt) || dt <= 0) return this.eventBuf;
    const clampedDt = Math.min(dt, 0.05);
    if (this.basketWiggleTimer > 0) this.basketWiggleTimer = Math.max(0, this.basketWiggleTimer - clampedDt);
    if (this.basketBloomAge < 1.0)
      this.basketBloomAge = Math.min(1.0, this.basketBloomAge + clampedDt / 0.36);
    if (!this.activeKind || this.phase === 'in_basket') return this.eventBuf;

    this.age += clampedDt;
    if (this.bloomAge < 1.0) this.bloomAge = Math.min(1.0, this.bloomAge + clampedDt / 0.34);
    if (this.plushCuddlePulse > 0)
      this.plushCuddlePulse = Math.max(0, this.plushCuddlePulse - clampedDt * 1.4);

    this.squashVel += (-110 * this.squash - 14 * this.squashVel) * clampedDt;
    this.squash += this.squashVel * clampedDt;
    if (Math.abs(this.squash) < 0.002 && Math.abs(this.squashVel) < 0.01) {
      this.squash = 0;
      this.squashVel = 0;
    }

    if (this.phase === 'carried') {
      const anchor = opts?.carrierIsFlyer ? (opts.carrierTalon ?? opts.carrierMouth) : opts?.carrierMouth;
      if (anchor) {
        this.x = anchor.x;
        this.y = anchor.y;
        this.z = anchor.z;
      }
      this.duckWobblePhase += clampedDt * 6.8;
      return this.eventBuf;
    }

    if (this.activeKind === 'keepy_balloon') {
      this.stepBalloon(clampedDt, area);
    } else if (this.activeKind === 'jack_box') {
      this.stepJackBox(clampedDt, area);
    } else {
      const r = this.activeKind === 'squeaky_duck' ? SQUEAKY_DUCK_RADIUS : CUDDLE_PLUSH_RADIUS;
      this.stepGroundedToy(clampedDt, area, r);
    }

    if (this.phase === 'resting') {
      this.restAge += clampedDt;
      if (this.restAge >= TOY_REST_TTL_SEC) this.tuckActiveToy();
    }
    return this.eventBuf;
  }

  public getStimulus(): BasketToyStimulus | null {
    // Keep returning stimulus while 'carried' so the carrying dino's PetBrain finishes its delivery & drop!
    if (!this.activeKind || this.phase === 'in_basket' || this.phase === 'resting') {
      return null;
    }
    const s = this.scratchStimulus;
    s.kind = this.activeKind;
    s.phase = this.phase;
    s.x = this.x;
    s.y = this.y;
    s.z = this.z;
    s.jackPhase = this.jackPhase;
    s.deliveryTarget = this.plushDeliveryTarget;
    s.rallyStreak = this.balloonRallyStreak;
    s.carrierSpecies = this.carrierSpecies;
    s.pickerSpecies = this.pickerSpecies;
    return s;
  }

  public hasActiveToy(): boolean {
    return this.activeKind !== null && this.phase !== 'in_basket';
  }
  public isResting(): boolean {
    return this.activeKind !== null && this.phase === 'resting';
  }

  // ---- Internal Physics Helpers ----

  private startJackWind(squash: number): void {
    this.jackPhase = 'winding';
    this.jackWindProgress = 0;
    this.jackLastNoteIdx = -1;
    this.jackLidAngle = 0;
    this.jackPuppetHeight = 0;
    this.jackPuppetVel = 0;
    this.jackFreshPopAge = 99;
    if (squash > 0) this.squash = squash;
  }

  private emitDuckSqueak(byDino: boolean): void {
    this.squeakNonce += 1;
    this.squash = 0.42;
    this.squashVel = -1.6;
    const pitchSeed = 0.9 + this.rng() * 0.24;
    this.eventBuf.push({ type: 'basket_duck_squeak', x: this.x, y: this.y, z: this.z, pitchSeed, byDino });
  }

  private resolveRoomBounds(
    area: RoomPlayArea,
    radius: number,
    restitution: number,
    dt: number,
    yOverride?: number,
  ): void {
    const p = this.scratchCollisionPos;
    const v = this.scratchCollisionVel;
    p.x = this.x;
    p.y = yOverride ?? this.y;
    p.z = this.z;
    v.x = this.vx;
    v.y = this.vy;
    v.z = this.vz;
    resolveToyRoomCollision(p, v, area, radius, restitution, dt, this.scratchBounce);
    this.x = p.x;
    this.z = p.z;
    this.vx = v.x;
    this.vz = v.z;
    if (yOverride === undefined) {
      this.y = p.y;
      this.vy = v.y;
    }
  }

  private stepGroundedToy(dt: number, area: RoomPlayArea, radius: number): void {
    const floorY = area.floorY;
    this.vy -= 9.2 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    this.resolveRoomBounds(area, radius, this.activeKind === 'squeaky_duck' ? 0.52 : 0.3, dt);

    if (this.y <= floorY) {
      this.y = floorY;
      if (this.vy < -0.55) {
        const impact = Math.min(1, Math.abs(this.vy) / 3.5);
        this.vy = -this.vy * (this.activeKind === 'squeaky_duck' ? 0.48 : 0.26);
        this.vx *= 0.78;
        this.vz *= 0.78;
        this.squash = Math.max(this.squash, 0.22 + impact * 0.18);
        if (this.activeKind === 'squeaky_duck' && impact > 0.34) this.emitDuckSqueak(false);
      } else {
        this.vy = 0;
        const drag = Math.exp(-6.2 * dt);
        this.vx *= drag;
        this.vz *= drag;
        if (Math.hypot(this.vx, this.vz) < 0.03) {
          this.vx = 0;
          this.vz = 0;
        }
        if (this.phase === 'popping') this.phase = 'active';
      }
    }

    const horizSpd = Math.hypot(this.vx, this.vz);
    if (horizSpd > 0.08) {
      this.yaw = Math.atan2(this.vx, this.vz);
      this.duckWobblePhase += dt * Math.min(7.2, horizSpd * 4.5);
    }
  }

  private stepBalloon(dt: number, area: RoomPlayArea): void {
    const floorY = area.floorY;
    // Gentle slow-mo Keepy-Uppy hover (bob <= 1.05 Hz, safely below 1.5 Hz!)
    this.balloonBobPhase += dt * 4.2;
    const minY = floorY + BALLOON_MIN_CLEARANCE;
    const maxY = floorY + BALLOON_MAX_CLEARANCE;

    if (this.phase === 'resting') {
      const targetY = floorY + BALLOON_REST_HEIGHT + Math.sin(this.balloonBobPhase) * 0.055;
      this.vy = (this.vy + (targetY - this.y) * 5.2 * dt) * Math.exp(-3.4 * dt);
      const damp = Math.exp(-2.8 * dt);
      this.vx = (this.vx + (this.balloonAnchorX - this.x) * 2.4 * dt) * damp;
      this.vz = (this.vz + (this.balloonAnchorZ - this.z) * 2.4 * dt) * damp;
    } else {
      const hDrag = Math.exp(-1.15 * dt);
      this.vy = (this.vy + BALLOON_GRAVITY * dt) * Math.exp(-0.55 * dt);
      this.vx *= hDrag;
      this.vz *= hDrag;
      const adx = this.x - this.balloonAnchorX;
      const adz = this.z - this.balloonAnchorZ;
      const aDist = Math.hypot(adx, adz);
      if (aDist > BALLOON_TETHER_MAX_XZ) {
        const pull = ((aDist - BALLOON_TETHER_MAX_XZ) * 3.8 * dt) / aDist;
        this.vx -= adx * pull;
        this.vz -= adz * pull;
      }
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    this.resolveRoomBounds(area, BALLOON_RADIUS, 0.55, dt, Math.max(floorY + 0.1, this.y));

    if (this.y > maxY) {
      this.y = maxY;
      if (this.vy > 0) this.vy = -this.vy * 0.35;
    }
    if (this.y <= minY) {
      this.y = minY;
      if (this.vy < -0.25 && this.phase === 'active') {
        this.vy = Math.abs(this.vy) * 0.42;
        this.squash = 0.24;
        this.balloonRallyStreak = 0;
        if (this.age > 5.0) this.phase = 'resting';
      } else {
        this.vy = 0.12;
      }
    }
  }

  private stepJackBox(dt: number, area: RoomPlayArea): void {
    this.stepGroundedToy(dt, area, JACK_BOX_RADIUS);
    if (this.jackPhase === 'winding') {
      this.jackWindProgress = Math.min(1.0, this.jackWindProgress + dt / JACK_WIND_DURATION_SEC);
      this.jackCrankAngle += dt * 7.5;
      const noteIdx = Math.min(JACK_NOTE_COUNT - 1, Math.floor(this.jackWindProgress * JACK_NOTE_COUNT));
      if (noteIdx > this.jackLastNoteIdx) {
        this.jackLastNoteIdx = noteIdx;
        this.squash = 0.12 + noteIdx * 0.018;
        this.eventBuf.push({
          type: 'basket_jack_wind_note',
          x: this.x,
          y: this.y + 0.12,
          z: this.z,
          noteIndex: noteIdx,
        });
      }
      if (this.jackWindProgress >= 1.0) {
        this.jackPhase = 'popped';
        this.jackPopTimer = 0;
        this.jackFreshPopAge = 0;
        this.jackLidAngle = 0.15;
        this.jackPuppetHeight = 0.04;
        this.jackPuppetVel = 7.4;
        this.jackPuppetSwayPhase = 0;
        this.squash = -0.28;
        this.eventBuf.push({ type: 'basket_jack_pop', x: this.x, y: this.y + 0.16, z: this.z });
      }
    } else if (this.jackPhase === 'popped') {
      this.jackPopTimer += dt;
      this.jackFreshPopAge += dt;
      this.jackLidAngle += (1.96 - this.jackLidAngle) * Math.min(1, dt * 16);
      this.jackPuppetVel += ((1.0 - this.jackPuppetHeight) * 95 - this.jackPuppetVel * 7.2) * dt;
      this.jackPuppetHeight = Math.max(0, this.jackPuppetHeight + this.jackPuppetVel * dt);
      this.jackPuppetSwayPhase += dt * 7.2;
      if (this.jackPopTimer >= JACK_POPPED_HOLD_SEC) {
        this.jackPhase = 'closed';
        this.phase = 'resting';
        this.jackLidAngle = 0;
        this.jackPuppetHeight = 0;
        this.jackPuppetVel = 0;
      }
    } else {
      this.jackLidAngle += (0 - this.jackLidAngle) * Math.min(1, dt * 12);
      this.jackPuppetHeight += (0 - this.jackPuppetHeight) * Math.min(1, dt * 14);
      this.jackFreshPopAge = 99;
    }
  }

  private resetToyState(): void {
    this.activeKind = null;
    this.phase = 'in_basket';
    this.carrierSpecies = null;
    this.pickerSpecies = null;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.bloomAge = 0;
    this.squash = 0;
    this.squashVel = 0;
    this.age = 0;
    this.restAge = 0;
    this.playBoutsCompleted = 0;
    this.balloonRallyStreak = 0;
    this.jackPhase = 'closed';
    this.jackWindProgress = 0;
    this.jackLastNoteIdx = -1;
    this.jackLidAngle = 0;
    this.jackPuppetHeight = 0;
    this.jackPuppetVel = 0;
    this.jackPopTimer = 0;
    this.jackFreshPopAge = 99;
    this.plushCuddlePulse = 0;
  }
}
