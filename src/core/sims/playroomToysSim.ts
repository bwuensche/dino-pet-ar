/**
 * Unified pure-TS Playroom Toy Sims owner (`PlayroomToySims`).
 *
 * Composes all 5 pure-TS toy simulations (`bubbles`, `snowball`, `treats`, `bowling`, `tugRope`)
 * behind one zero-GC coordination seam with unified stepping and reset/clear helpers.
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & Vitest testable).
 */

import type { GimmickId } from '../domain/gimmickTypes.ts';
import type { RoomPlayArea } from '../navigation/roomGraph.ts';
import { BowlingSim, type BowlingStepResult } from './bowlingSim.ts';
import { BubbleSim } from './bubbleSim.ts';
import { SnowballSim, type DinoColliderInfo, type SnowballEvent } from './snowballSim.ts';
import { type ToyVec3Like } from './toyPhysics.ts';
import { TreatPoolSim, type TreatSlotState } from './treatPoolSim.ts';
import { TugRopeSim, type TugRopeEvent, type TugVec3 } from './tugRopeSim.ts';

export interface PlayroomToySimsOptions {
  readonly rng?: () => number;
  readonly bubbles?: BubbleSim;
  readonly snowball?: SnowballSim;
  readonly treats?: TreatPoolSim;
  readonly bowling?: BowlingSim;
  readonly tugRope?: TugRopeSim;
}

export interface PlayroomToySimsStepOptions {
  readonly onFishTrail?: (slot: TreatSlotState) => void;
  readonly bowlingOut?: BowlingStepResult;
  readonly stepSnowball?: boolean;
  readonly snowDinos?: readonly DinoColliderInfo[];
  readonly playerHead?: ToyVec3Like;
  readonly stepTugRope?: boolean;
  readonly rexMouth?: TugVec3 | null;
  readonly buddyMouth?: TugVec3 | null;
}

export interface PlayroomToySimsStepResult {
  activeBubbles: number;
  bowling: BowlingStepResult;
  snowEvents: readonly SnowballEvent[];
  tugEvents: readonly TugRopeEvent[];
}

const EMPTY_SNOW_EVENTS: readonly SnowballEvent[] = [];
const EMPTY_TUG_EVENTS: readonly TugRopeEvent[] = [];
const EMPTY_DINO_COLLIDERS: readonly DinoColliderInfo[] = [];
const DEFAULT_PLAYER_HEAD: ToyVec3Like = { x: 0, y: 1.4, z: 1.2 };

/**
 * Pure-TS owner of the 5 active playroom toy simulations:
 * - `bubbles` (`BubbleSim`)
 * - `snowball` (`SnowballSim`)
 * - `treats` (`TreatPoolSim`)
 * - `bowling` (`BowlingSim`)
 * - `tugRope` (`TugRopeSim`)
 */
export class PlayroomToySims {
  public readonly bubbles: BubbleSim;
  public readonly snowball: SnowballSim;
  public readonly treats: TreatPoolSim;
  public readonly bowling: BowlingSim;
  public readonly tugRope: TugRopeSim;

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

  private readonly scratchStepResult: PlayroomToySimsStepResult;

  constructor(opts?: PlayroomToySimsOptions) {
    const rng = opts?.rng ?? Math.random;
    this.bubbles = opts?.bubbles ?? new BubbleSim(rng);
    this.snowball = opts?.snowball ?? new SnowballSim();
    this.treats = opts?.treats ?? new TreatPoolSim(rng);
    this.bowling = opts?.bowling ?? new BowlingSim(rng);
    this.tugRope = opts?.tugRope ?? new TugRopeSim();
    this.scratchStepResult = {
      activeBubbles: 0,
      bowling: this.scratchBowlingResult,
      snowEvents: EMPTY_SNOW_EVENTS,
      tugEvents: EMPTY_TUG_EVENTS,
    };
  }

  /** Resets/clears all 5 pure-TS toy simulations cleanly. */
  public clearAll(): void {
    this.bubbles.clear();
    this.snowball.clearAll();
    this.treats.clearAll();
    this.bowling.clear();
    this.tugRope.reset();
  }

  /**
   * Clears the simulation backing `id` if it is one of the 5 pure-TS sims owned here.
   * Returns `true` when handled, `false` for renderer-embedded or instant gimmicks.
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
      case 'firefly':
      case 'thermal':
      case 'sky_hoops':
      case 'amber_treasure':
      case 'hand_perch':
      case 'flower_ring':
      case 'xylophone':
      case 'welcome_gift':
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

  /** Steps the Baby T-Rex Tug-of-War catenary rope simulation. */
  public stepTugRope(
    dt: number,
    floorY: number,
    rexMouth: TugVec3 | null,
    buddyMouth: TugVec3 | null,
  ): TugRopeEvent[] {
    return this.tugRope.update(dt, floorY, rexMouth, buddyMouth);
  }

  /**
   * Unified zero-GC tick advancing bubbles, treats, bowling, and optionally snowball & tug rope.
   * Useful for headless simulation loops and unit/integration tests.
   */
  public step(
    dt: number,
    area: RoomPlayArea,
    opts?: PlayroomToySimsStepOptions,
  ): Readonly<PlayroomToySimsStepResult> {
    const out = this.scratchStepResult;
    out.activeBubbles = this.bubbles.step(dt, area);
    out.bowling = this.stepFloorToys(
      dt,
      area,
      opts?.onFishTrail,
      opts?.bowlingOut ?? this.scratchBowlingResult,
    );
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
