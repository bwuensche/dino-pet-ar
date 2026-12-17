/**
 * Unified pure-TS Playroom Toy Sims owner (`PlayroomToySims`).
 *
 * Composes all 9 pure-TS toy simulations (`bubbles`, `snowball`, `treats`, `bowling`, `tugRope`,
 * `fetchBall`, `aerial`, `flowerRing`, `keepsakes`) behind one zero-GC coordination seam with
 * unified stepping and `clearGimmick()` / `clearAll()` teardown helpers.
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & Vitest testable).
 */

import type { GimmickId } from '../domain/gimmickTypes.ts';
import type { RoomPlayArea } from '../navigation/roomGraph.ts';
import { AerialToySim, type AerialToyStepCallbacks } from './aerialToySim.ts';
import { BowlingSim, type BowlingStepResult } from './bowlingSim.ts';
import { BubbleSim } from './bubbleSim.ts';
import { FetchBallSim, type FetchBallBounceCallback, type FetchBallStepResult } from './fetchBallSim.ts';
import { FlowerRingSim } from './flowerRingSim.ts';
import { KeepsakeToySim } from './keepsakeToySim.ts';
import { SnowballSim, type DinoColliderInfo, type SnowballEvent } from './snowballSim.ts';
import { ToyBasketSim, type BasketToyStepOptions, type ToyBasketEvent } from './toyBasketSim.ts';
import type { ToyVec3Like } from './toyPhysics.ts';
import { TreatPoolSim, type TreatSlotState } from './treatPoolSim.ts';
import { TugRopeSim, type TugRopeEvent, type TugVec3 } from './tugRopeSim.ts';

export interface PlayroomToySimsOptions {
  readonly rng?: () => number;
  readonly bubbles?: BubbleSim;
  readonly snowball?: SnowballSim;
  readonly treats?: TreatPoolSim;
  readonly bowling?: BowlingSim;
  readonly tugRope?: TugRopeSim;
  readonly fetchBall?: FetchBallSim;
  readonly aerial?: AerialToySim;
  readonly flowerRing?: FlowerRingSim;
  readonly keepsakes?: KeepsakeToySim;
  readonly basket?: ToyBasketSim;
}

export interface PlayroomToysStepOptions {
  readonly carrierMouth?: ToyVec3Like | null;
  readonly carrierTalon?: ToyVec3Like | null;
  readonly onFishTrail?: (slot: TreatSlotState) => void;
  readonly onBallBounce?: FetchBallBounceCallback;
  readonly aerialCallbacks?: AerialToyStepCallbacks;
  readonly bowlingOut?: BowlingStepResult;
  readonly fetchBallOut?: FetchBallStepResult;
}

export interface PlayroomToySimsStepOptions extends PlayroomToysStepOptions {
  readonly stepSnowball?: boolean;
  readonly snowDinos?: readonly DinoColliderInfo[];
  readonly playerHead?: ToyVec3Like;
  readonly stepTugRope?: boolean;
  readonly rexMouth?: TugVec3 | null;
  readonly buddyMouth?: TugVec3 | null;
}

export interface PlayroomToysTickResult {
  bowling: BowlingStepResult;
  fetchBall: FetchBallStepResult;
  flowerRingAutoCleared: boolean;
}

export interface PlayroomToySimsStepResult extends PlayroomToysTickResult {
  activeBubbles: number;
  snowEvents: readonly SnowballEvent[];
  tugEvents: readonly TugRopeEvent[];
}

const EMPTY_SNOW_EVENTS: readonly SnowballEvent[] = [];
const EMPTY_TUG_EVENTS: readonly TugRopeEvent[] = [];
const EMPTY_DINO_COLLIDERS: readonly DinoColliderInfo[] = [];
const DEFAULT_PLAYER_HEAD: ToyVec3Like = { x: 0, y: 1.4, z: 1.2 };

/**
 * Pure-TS owner of all 9 active playroom toy simulations:
 * - `bubbles` (`BubbleSim`)
 * - `snowball` (`SnowballSim`)
 * - `treats` (`TreatPoolSim`)
 * - `bowling` (`BowlingSim`)
 * - `tugRope` (`TugRopeSim`)
 * - `fetchBall` (`FetchBallSim`)
 * - `aerial` (`AerialToySim`: firefly, thermal, sky hoops, amber treasure)
 * - `flowerRing` (`FlowerRingSim`)
 * - `keepsakes` (`KeepsakeToySim`: Lv 8 floor mini-xylophone & Lv 7+ welcome-home gift)
 */
export class PlayroomToySims {
  public readonly bubbles: BubbleSim;
  public readonly snowball: SnowballSim;
  public readonly treats: TreatPoolSim;
  public readonly bowling: BowlingSim;
  public readonly tugRope: TugRopeSim;
  public readonly fetchBall: FetchBallSim;
  public readonly aerial: AerialToySim;
  public readonly flowerRing: FlowerRingSim;
  public readonly keepsakes: KeepsakeToySim;
  public readonly basket: ToyBasketSim;

  private readonly scratchBowlingResult: BowlingStepResult = {
    melonSupportY: 0,
    melonBounced: false,
    melonBounceIntensity: 0,
    strikeKnockedCount: 0,
    strikePosX: 0,
    strikePosY: 0,
    strikePosZ: 0,
    autoCleared: false,
  };

  private readonly scratchFetchBallResult: FetchBallStepResult = {
    supportY: 0,
    bounced: false,
    bounceIntensity: 0,
    rainbowNoteIdx: undefined,
    bounceCount: 0,
  };

  private readonly scratchToysTickResult: PlayroomToysTickResult;
  private readonly scratchStepResult: PlayroomToySimsStepResult;

  constructor(opts?: PlayroomToySimsOptions) {
    const rng = opts?.rng ?? Math.random;
    this.bubbles = opts?.bubbles ?? new BubbleSim(rng);
    this.snowball = opts?.snowball ?? new SnowballSim();
    this.treats = opts?.treats ?? new TreatPoolSim(rng);
    this.bowling = opts?.bowling ?? new BowlingSim(rng);
    this.tugRope = opts?.tugRope ?? new TugRopeSim();
    this.fetchBall = opts?.fetchBall ?? new FetchBallSim(rng);
    this.aerial = opts?.aerial ?? new AerialToySim(rng);
    this.flowerRing = opts?.flowerRing ?? new FlowerRingSim();
    this.keepsakes = opts?.keepsakes ?? new KeepsakeToySim();
    this.basket = opts?.basket ?? new ToyBasketSim(rng);

    this.scratchToysTickResult = {
      bowling: this.scratchBowlingResult,
      fetchBall: this.scratchFetchBallResult,
      flowerRingAutoCleared: false,
    };
    this.scratchStepResult = {
      activeBubbles: 0,
      bowling: this.scratchBowlingResult,
      fetchBall: this.scratchFetchBallResult,
      flowerRingAutoCleared: false,
      snowEvents: EMPTY_SNOW_EVENTS,
      tugEvents: EMPTY_TUG_EVENTS,
    };
  }

  /** Resets/clears all 9 pure-TS toy simulations cleanly. */
  public clearAll(): void {
    this.bubbles.clear();
    this.snowball.clearAll();
    this.treats.clearAll();
    this.bowling.clear();
    this.tugRope.reset();
    this.fetchBall.hide();
    this.aerial.clearAll();
    this.flowerRing.clear();
    this.keepsakes.clearAll();
    this.basket.clearAll();
  }

  /**
   * Clears the simulation backing `id` if it is owned by one of the 9 pure-TS sims.
   * Returns `true` when handled, `false` for visual-only (`band_jam`) or instant/hand gimmicks.
   */
  public clearGimmick(id: GimmickId): boolean {
    switch (id) {
      case 'bubbles':
        this.bubbles.clear();
        return true;
      case 'snowball':
        this.snowball.clearAll();
        return true;
      case 'treat':
        this.treats.clearAll();
        return true;
      case 'melon_bowling':
        this.bowling.clear();
        return true;
      case 'tug_rope':
        this.tugRope.reset();
        return true;
      case 'fetch_ball':
        this.fetchBall.hide();
        return true;
      case 'firefly':
        this.aerial.setFireflyActive(false);
        return true;
      case 'thermal':
        this.aerial.clearThermal();
        return true;
      case 'sky_hoops':
        this.aerial.clearHoops();
        return true;
      case 'amber_treasure':
        this.aerial.hideTreasure();
        return true;
      case 'flower_ring':
        this.flowerRing.clear();
        return true;
      case 'xylophone':
        this.keepsakes.clearXylophone();
        return true;
      case 'welcome_gift':
        this.keepsakes.clearWelcomeGift();
        return true;
      case 'toy_basket':
        this.basket.tuckActiveToy();
        return true;
      case 'hand_perch':
      case 'band_jam':
      case 'play_spar':
      case 'table_hide':
      case 'table_peek':
      case 'neck_hug':
      case 'stomp_dance':
      case 'clap_recall':
      case 'gather_pose':
      case 'party_chorus':
      case 'trick':
        return false;
    }
  }

  /** Steps floating soap bubbles and returns the remaining active bubble count. */
  public stepBubbles(dt: number, area: RoomPlayArea): number {
    return this.bubbles.step(dt, area);
  }

  /** Steps winter snowballs, frost patches, and snowman timers. */
  public stepSnowball(
    dt: number,
    area: RoomPlayArea,
    dinos: readonly DinoColliderInfo[],
    playerHead: ToyVec3Like,
  ): readonly SnowballEvent[] {
    return this.snowball.step(dt, area, dinos, playerHead);
  }

  /** Steps the 4-slot treat pool and melon bowling lane together. */
  public stepFloorToys(
    dt: number,
    area: RoomPlayArea,
    onFishTrail?: (slot: TreatSlotState) => void,
    bowlingOut: BowlingStepResult = this.scratchBowlingResult,
  ): BowlingStepResult {
    this.treats.step(dt, area, onFishTrail);
    return this.bowling.step(dt, area, bowlingOut);
  }

  /**
   * Steps all non-bubble, non-snowball, non-tug playroom toys (`treats`, `fetchBall`, `aerial`,
   * `bowling`, `flowerRing`, `keepsakes`) with zero per-frame allocations.
   */
  public stepPlayroomToys(
    dt: number,
    area: RoomPlayArea,
    opts?: PlayroomToysStepOptions,
  ): Readonly<PlayroomToysTickResult> {
    const out = this.scratchToysTickResult;
    this.treats.step(dt, area, opts?.onFishTrail);
    out.fetchBall = this.fetchBall.step(
      dt,
      area,
      opts?.carrierMouth,
      opts?.onBallBounce,
      opts?.fetchBallOut ?? this.scratchFetchBallResult,
    );
    this.aerial.step(dt, area, opts?.carrierTalon, opts?.aerialCallbacks);
    out.bowling = this.bowling.step(dt, area, opts?.bowlingOut ?? this.scratchBowlingResult);
    out.flowerRingAutoCleared = this.flowerRing.step(dt, area);
    this.keepsakes.step(dt, opts?.carrierMouth, opts?.carrierTalon);
    return out;
  }

  /** Steps the Baby T-Rex Tug-of-War catenary rope simulation. */
  public stepTugRope(
    dt: number,
    floorY: number,
    rexMouth: TugVec3 | null,
    buddyMouth: TugVec3 | null,
  ): TugRopeEvent[] {
    return this.tugRope.update(dt, floorY, rexMouth, buddyMouth);
  }

  /** Steps the portable Toy Basket & its 4 interactive basket toys. */
  public stepBasket(dt: number, area: RoomPlayArea, opts?: BasketToyStepOptions): readonly ToyBasketEvent[] {
    return this.basket.step(dt, area, opts);
  }

  /**
   * Unified zero-GC tick advancing bubbles, treats, fetchBall, aerial, bowling, flowerRing,
   * keepsakes, and optionally snowball & tug rope.
   * Useful for headless simulation loops and unit/integration tests.
   */
  public step(
    dt: number,
    area: RoomPlayArea,
    opts?: PlayroomToySimsStepOptions,
  ): Readonly<PlayroomToySimsStepResult> {
    const out = this.scratchStepResult;
    out.activeBubbles = this.bubbles.step(dt, area);
    const toysTick = this.stepPlayroomToys(dt, area, opts);
    out.bowling = toysTick.bowling;
    out.fetchBall = toysTick.fetchBall;
    out.flowerRingAutoCleared = toysTick.flowerRingAutoCleared;
    out.snowEvents = opts?.stepSnowball
      ? this.snowball.step(
          dt,
          area,
          opts.snowDinos ?? EMPTY_DINO_COLLIDERS,
          opts.playerHead ?? DEFAULT_PLAYER_HEAD,
        )
      : EMPTY_SNOW_EVENTS;
    out.tugEvents = opts?.stepTugRope
      ? this.tugRope.update(dt, area.floorY, opts.rexMouth ?? null, opts.buddyMouth ?? null)
      : EMPTY_TUG_EVENTS;
    return out;
  }
}
