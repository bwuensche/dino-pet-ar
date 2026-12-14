/**
 * Pure-TS Tug-of-War Rope simulation & catenary solver for Baby T-Rex (`rex_baby`)
 * and Playdate Dino-vs-Dino tug chemistry.
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & zero-GC per frame).
 */

import type { SpeciesId } from '../domain/species.ts';

export type TugRopeMode =
  | 'inactive'
  | 'held_invite'
  | 'floor_rest'
  | 'tug_player'
  | 'tug_buddy'
  | 'carried_rex';

export interface TugVec3 {
  x: number;
  y: number;
  z: number;
}

export type TugRopeEvent =
  | { type: 'tug_bite'; isBuddyTug: boolean }
  | { type: 'tug_creak'; tension01: number; intensity01: number }
  | { type: 'tug_player_pop_win'; pos: TugVec3 }
  | { type: 'tug_rex_tumble_win'; pos: TugVec3 }
  | { type: 'tug_buddy_finish'; pos: TugVec3; buddySpecies: SpeciesId };

export const TUG_ROPE_REST_LEN = 0.28;
export const TUG_ROPE_TAUT_LEN = 0.35;
export const TUG_ROPE_MAX_LEN = 0.56;
export const TUG_ROPE_FLOOR_RADIUS = 0.022;
export const TUG_MIN_TUMBLE_SEC = 0.52;
export const TUG_MIN_TUMBLE_TENSION = 0.24;
export const TUG_CURVE_SEGMENTS = 14;

/** Pure helper: smoothly compute normalized rope tension [0..1] from anchor separation. */
export function computeRopeTension01(distanceM: number): number {
  if (!Number.isFinite(distanceM) || distanceM <= TUG_ROPE_REST_LEN) return 0;
  const t = (distanceM - TUG_ROPE_REST_LEN) / (TUG_ROPE_MAX_LEN - TUG_ROPE_REST_LEN);
  return Math.max(0, Math.min(1, t));
}

/**
 * Pure-TS zero-GC catenary curve sampler for the live flexing braided rope.
 * Writes `(segments + 1) * 3` floats into `outFlat` from `endA` to `endB`,
 * clamping sagging points safely above `floorY + TUG_ROPE_FLOOR_RADIUS`.
 *
 * Rhythmic twang frequency is strictly capped <= 1.4 Hz for AR comfort.
 */
export function sampleTugRopeCurve(
  endA: TugVec3,
  endB: TugVec3,
  tension01: number,
  floorY: number,
  twangPhase: number,
  twangAmp: number,
  outFlat: Float32Array,
  segments: number = TUG_CURVE_SEGMENTS,
): void {
  const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
  const ax = Number.isFinite(endA.x) ? endA.x : 0;
  const ay = Number.isFinite(endA.y) ? endA.y : safeFloorY + TUG_ROPE_FLOOR_RADIUS;
  const az = Number.isFinite(endA.z) ? endA.z : 0;
  const bx = Number.isFinite(endB.x) ? endB.x : 0;
  const by = Number.isFinite(endB.y) ? endB.y : safeFloorY + TUG_ROPE_FLOOR_RADIUS;
  const bz = Number.isFinite(endB.z) ? endB.z : TUG_ROPE_REST_LEN;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  const clampedTension = Number.isFinite(tension01) ? Math.max(0, Math.min(1, tension01)) : 0;

  // Slack sag drops cleanly as tension increases; never dips below floorY + radius.
  const slack = Math.max(0, 1 - clampedTension);
  const excessLen = Math.max(0, TUG_ROPE_REST_LEN * 1.15 - dist);
  const sagDepth = (0.045 + excessLen * 0.42) * slack * Math.sqrt(slack);

  // Perpendicular horizontal axis for subtle elastic vibration when pulled taut
  const horizLen = Math.hypot(dx, dz);
  const perpX = horizLen > 1e-4 ? -dz / horizLen : 0;
  const perpZ = horizLen > 1e-4 ? dx / horizLen : 1;
  const safePhase = Number.isFinite(twangPhase) ? twangPhase : 0;
  const safeAmp = Number.isFinite(twangAmp) ? twangAmp : 0;
  const vib = Math.sin(safePhase) * safeAmp * clampedTension * 0.012;

  const minY = safeFloorY + TUG_ROPE_FLOOR_RADIUS;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const parabola = 4 * t * (1 - t); // 0 at ends, 1 at midpoint
    const x = ax + dx * t + perpX * vib * parabola;
    let y = ay + dy * t - sagDepth * parabola + vib * 0.45 * parabola;
    const z = az + dz * t + perpZ * vib * parabola;
    if (i > 0 && i < segments && y < minY) {
      y = minY;
    }
    const base = i * 3;
    outFlat[base] = x;
    outFlat[base + 1] = y;
    outFlat[base + 2] = z;
  }
}

export interface TugRopeStimulus {
  active: boolean;
  mode: 'held_invite' | 'floor_rest' | 'tug_player' | 'tug_buddy' | 'carried_rex';
  x: number;
  y: number;
  z: number;
  playerEndX: number;
  playerEndY: number;
  playerEndZ: number;
  tension01: number;
  liftFactor01: number;
  isBuddyTug?: boolean;
}

export interface TugRopeSnapshot {
  mode: TugRopeMode;
  endA: TugVec3;
  endB: TugVec3;
  floorPos: TugVec3;
  floorYaw: number;
  tension01: number;
  pullMeter01: number;
  liftFactor01: number;
  activeTugSec: number;
  buddySpecies: SpeciesId | null;
  twangPhase: number;
  twangAmp: number;
}

export class TugRopeSim {
  public mode: TugRopeMode = 'inactive';
  public readonly endA: TugVec3 = { x: 0, y: 0.25, z: 0 };
  public readonly endB: TugVec3 = { x: 0, y: 0.25, z: 0.28 };
  public readonly floorPos: TugVec3 = { x: 0, y: TUG_ROPE_FLOOR_RADIUS, z: 0 };
  public floorYaw = 0;
  public tension01 = 0;
  public pullMeter01 = 0;
  public liftFactor01 = 0;
  public activeTugSec = 0;
  public recentPeakTension = 0;
  public buddySpecies: SpeciesId | null = null;
  public twangPhase = 0;
  public twangAmp = 0;

  private readonly prevPlayerEnd: TugVec3 = { x: 0, y: 0.25, z: 0.28 };
  private hasPrevPlayerEnd = false;
  private creakCooldown = 0;
  private buddyDuration = 4.2;
  /** True only after an explicit player floor drop so Playdate Dino-vs-Dino tug runs at most once per drop. */
  private buddyEligible = false;
  private readonly events: TugRopeEvent[] = [];
  private readonly scratchStim: TugRopeStimulus = {
    active: false,
    mode: 'floor_rest',
    x: 0,
    y: 0,
    z: 0,
    playerEndX: 0,
    playerEndY: 0,
    playerEndZ: 0,
    tension01: 0,
    liftFactor01: 0,
    isBuddyTug: false,
  };

  public reset(): void {
    this.mode = 'inactive';
    this.tension01 = 0;
    this.pullMeter01 = 0;
    this.liftFactor01 = 0;
    this.activeTugSec = 0;
    this.recentPeakTension = 0;
    this.buddySpecies = null;
    this.buddyEligible = false;
    this.twangPhase = 0;
    this.twangAmp = 0;
    this.hasPrevPlayerEnd = false;
    this.creakCooldown = 0;
    this.events.length = 0;
  }

  public isActive(): boolean {
    return this.mode !== 'inactive';
  }

  public isBuddyEligible(): boolean {
    return this.buddyEligible && this.mode === 'floor_rest';
  }

  /** Zero-GC ray-sphere hit test against a resting floor rope or active buddy tug midpoint. */
  public hitTestFloorRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    radius = 0.2,
  ): boolean {
    if (this.mode !== 'floor_rest' && this.mode !== 'tug_buddy') return false;
    const cx = this.mode === 'floor_rest' ? this.floorPos.x : (this.endA.x + this.endB.x) * 0.5;
    const cy = this.mode === 'floor_rest' ? this.floorPos.y + 0.04 : (this.endA.y + this.endB.y) * 0.5;
    const cz = this.mode === 'floor_rest' ? this.floorPos.z : (this.endA.z + this.endB.z) * 0.5;
    const vx = cx - ox;
    const vy = cy - oy;
    const vz = cz - oz;
    const dirLenSq = dx * dx + dy * dy + dz * dz;
    if (dirLenSq < 1e-8) return false;
    const invLen = 1 / Math.sqrt(dirLenSq);
    const ndx = dx * invLen;
    const ndy = dy * invLen;
    const ndz = dz * invLen;
    const tca = vx * ndx + vy * ndy + vz * ndz;
    const d2 = vx * vx + vy * vy + vz * vz - tca * tca;
    const r2 = radius * radius;
    if (d2 > r2) return false;
    const thc = Math.sqrt(r2 - d2);
    return tca + thc >= 0;
  }

  /** Zero-GC stimulus projection (`null` when inactive or passively resting on the floor). */
  public getStimulus(): TugRopeStimulus | null {
    if (!this.isActive() || this.mode === 'floor_rest') return null;
    this.scratchStim.active = true;
    this.scratchStim.mode = this.mode as TugRopeStimulus['mode'];
    this.scratchStim.x = this.endA.x;
    this.scratchStim.y = this.endA.y;
    this.scratchStim.z = this.endA.z;
    this.scratchStim.playerEndX = this.endB.x;
    this.scratchStim.playerEndY = this.endB.y;
    this.scratchStim.playerEndZ = this.endB.z;
    this.scratchStim.tension01 = this.tension01;
    this.scratchStim.liftFactor01 = this.liftFactor01;
    this.scratchStim.isBuddyTug = this.mode === 'tug_buddy';
    return this.scratchStim;
  }

  /** Player picks up / dangles the rope to invite Baby T-Rex. */
  public startPlayerInvite(handPos: TugVec3, floorY: number): void {
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    const hx = Number.isFinite(handPos.x) ? handPos.x : 0;
    const hy = Number.isFinite(handPos.y) ? handPos.y : safeFloorY + 0.25;
    const hz = Number.isFinite(handPos.z) ? handPos.z : 0;
    this.mode = 'held_invite';
    this.buddySpecies = null;
    this.buddyEligible = false;
    this.tension01 = 0;
    this.pullMeter01 = 0;
    this.liftFactor01 = 0;
    this.activeTugSec = 0;
    this.recentPeakTension = 0;
    this.twangAmp = 0.2;
    this.endB.x = hx;
    this.endB.y = Math.max(safeFloorY + 0.08, hy);
    this.endB.z = hz;
    // Dangling free end hangs naturally below player's hand
    this.endA.x = this.endB.x;
    this.endA.y = Math.max(safeFloorY + TUG_ROPE_FLOOR_RADIUS, this.endB.y - TUG_ROPE_REST_LEN * 0.88);
    this.endA.z = this.endB.z;
    this.prevPlayerEnd.x = this.endB.x;
    this.prevPlayerEnd.y = this.endB.y;
    this.prevPlayerEnd.z = this.endB.z;
    this.hasPrevPlayerEnd = true;
  }

  /** Update player's hand/cursor anchor while inviting or actively tugging. */
  public setPlayerAnchor(handPos: TugVec3, floorY: number): void {
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    if (Number.isFinite(handPos.x)) this.endB.x = handPos.x;
    if (Number.isFinite(handPos.y)) this.endB.y = Math.max(safeFloorY + 0.06, handPos.y);
    if (Number.isFinite(handPos.z)) this.endB.z = handPos.z;
  }

  /** Place the rope resting on the floor (from drop, toss, or win). */
  public placeOnFloor(pos: TugVec3, floorY: number, yaw = 0, allowPlaydateBuddyTug = false): void {
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    const px = Number.isFinite(pos.x) ? pos.x : 0;
    const pz = Number.isFinite(pos.z) ? pos.z : 0;
    const safeYaw = Number.isFinite(yaw) ? yaw : 0;
    this.mode = 'floor_rest';
    this.buddySpecies = null;
    this.buddyEligible = allowPlaydateBuddyTug;
    this.tension01 = 0;
    this.pullMeter01 = 0;
    this.liftFactor01 = 0;
    this.activeTugSec = 0;
    this.recentPeakTension = 0;
    this.twangAmp = 0;
    this.hasPrevPlayerEnd = false;
    this.floorPos.x = px;
    this.floorPos.y = safeFloorY + TUG_ROPE_FLOOR_RADIUS;
    this.floorPos.z = pz;
    this.floorYaw = safeYaw;
    const half = TUG_ROPE_REST_LEN * 0.45;
    const c = Math.cos(safeYaw);
    const s = Math.sin(safeYaw);
    this.endA.x = px - c * half;
    this.endA.y = this.floorPos.y;
    this.endA.z = pz + s * half;
    this.endB.x = px + c * half;
    this.endB.y = this.floorPos.y;
    this.endB.z = pz - s * half;
  }

  /** Baby T-Rex clamps onto the player-held rope -> LIVE TUG-OF-WAR! */
  public startPlayerTug(rexMouth: TugVec3): void {
    this.mode = 'tug_player';
    this.buddySpecies = null;
    this.buddyEligible = false;
    if (Number.isFinite(rexMouth.x)) this.endA.x = rexMouth.x;
    if (Number.isFinite(rexMouth.y)) this.endA.y = rexMouth.y;
    if (Number.isFinite(rexMouth.z)) this.endA.z = rexMouth.z;
    this.activeTugSec = 0;
    this.pullMeter01 = 0.06;
    this.recentPeakTension = 0.18;
    this.twangAmp = 0.75;
    this.creakCooldown = 0.25;
    this.prevPlayerEnd.x = this.endB.x;
    this.prevPlayerEnd.y = this.endB.y;
    this.prevPlayerEnd.z = this.endB.z;
    this.hasPrevPlayerEnd = true;
    this.events.push({ type: 'tug_bite', isBuddyTug: false });
  }

  /** Playdate Dino-vs-Dino Tug-of-War: Rex + a ground buddy grab opposite ends! */
  public startBuddyTug(
    rexMouth: TugVec3,
    buddyMouth: TugVec3,
    buddySpecies: SpeciesId,
    durationSec = 4.2,
  ): void {
    this.mode = 'tug_buddy';
    this.buddySpecies = buddySpecies;
    this.buddyEligible = false;
    if (Number.isFinite(rexMouth.x)) this.endA.x = rexMouth.x;
    if (Number.isFinite(rexMouth.y)) this.endA.y = rexMouth.y;
    if (Number.isFinite(rexMouth.z)) this.endA.z = rexMouth.z;
    if (Number.isFinite(buddyMouth.x)) this.endB.x = buddyMouth.x;
    if (Number.isFinite(buddyMouth.y)) this.endB.y = buddyMouth.y;
    if (Number.isFinite(buddyMouth.z)) this.endB.z = buddyMouth.z;
    this.activeTugSec = 0;
    this.pullMeter01 = 0;
    this.tension01 = 0.45;
    this.recentPeakTension = 0.5;
    const safeDur = Number.isFinite(durationSec) ? durationSec : 4.2;
    this.buddyDuration = Math.max(2.6, Math.min(5.6, safeDur));
    this.twangAmp = 0.65;
    this.creakCooldown = 0.35;
    this.events.push({ type: 'tug_bite', isBuddyTug: true });
  }

  /** Rex carries the sculpted full rope proudly in its jaws (during tumble recovery / return). */
  public startRexCarry(rexMouth: TugVec3): void {
    this.mode = 'carried_rex';
    this.buddySpecies = null;
    this.buddyEligible = false;
    this.tension01 = 0;
    this.pullMeter01 = 0;
    this.liftFactor01 = 0;
    if (Number.isFinite(rexMouth.x)) this.endA.x = rexMouth.x;
    if (Number.isFinite(rexMouth.y)) this.endA.y = rexMouth.y;
    if (Number.isFinite(rexMouth.z)) this.endA.z = rexMouth.z;
  }

  /**
   * Player releases finger / mouse / hand pinch.
   * - If actively tugging with sufficient time & tension -> Rex tumbles backward onto its rump (`tug_rex_tumble_win`)!
   * - Otherwise cleanly drops the rope onto the floor.
   */
  public releasePlayerHold(floorY: number, dropYaw = 0): 'rex_tumble_win' | 'dropped' | 'none' {
    if (this.mode === 'tug_player') {
      const shouldTumble =
        this.activeTugSec >= TUG_MIN_TUMBLE_SEC && this.recentPeakTension >= TUG_MIN_TUMBLE_TENSION;
      const winPos: TugVec3 = { x: this.endA.x, y: this.endA.y, z: this.endA.z };
      if (shouldTumble) {
        this.startRexCarry(winPos);
        this.events.push({ type: 'tug_rex_tumble_win', pos: winPos });
        return 'rex_tumble_win';
      }
      this.placeOnFloor(
        { x: (this.endA.x + this.endB.x) * 0.5, y: floorY, z: (this.endA.z + this.endB.z) * 0.5 },
        floorY,
        dropYaw,
        true,
      );
      return 'dropped';
    }
    if (this.mode === 'held_invite') {
      this.placeOnFloor({ x: this.endB.x, y: floorY, z: this.endB.z }, floorY, dropYaw, true);
      return 'dropped';
    }
    this.buddyEligible = false;
    return 'none';
  }

  /**
   * Advance rope physics by `dt` seconds.
   * Returns newly emitted events (and clears the internal queue).
   */
  public update(
    dt: number,
    floorY: number,
    rexMouth: TugVec3 | null,
    buddyMouth: TugVec3 | null,
  ): TugRopeEvent[] {
    if (!Number.isFinite(dt) || dt <= 0) {
      return [];
    }
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
    const validRexMouth =
      rexMouth && Number.isFinite(rexMouth.x) && Number.isFinite(rexMouth.y) && Number.isFinite(rexMouth.z)
        ? rexMouth
        : null;
    const validBuddyMouth =
      buddyMouth &&
      Number.isFinite(buddyMouth.x) &&
      Number.isFinite(buddyMouth.y) &&
      Number.isFinite(buddyMouth.z)
        ? buddyMouth
        : null;
    this.creakCooldown = Math.max(0, this.creakCooldown - safeDt);

    // Strictly <= 1.35 Hz (8.48 rad/s) AR-safe phase integration
    const targetFreqRad = 3.6 + this.tension01 * 4.6;
    this.twangPhase = (this.twangPhase + safeDt * targetFreqRad) % (Math.PI * 2);
    this.twangAmp = Math.max(0, this.twangAmp - safeDt * 1.1);

    if (this.mode === 'held_invite') {
      // Gentle swinging pendulum dangle under the player's hand/cursor
      const swing = Math.sin(this.twangPhase * 0.72) * 0.042;
      const targetAx = this.endB.x + swing;
      const targetAy = Math.max(safeFloorY + TUG_ROPE_FLOOR_RADIUS, this.endB.y - TUG_ROPE_REST_LEN * 0.88);
      const targetAz = this.endB.z + Math.cos(this.twangPhase * 0.55) * 0.025;
      const blend = Math.min(1, safeDt * 11);
      this.endA.x += (targetAx - this.endA.x) * blend;
      this.endA.y += (targetAy - this.endA.y) * blend;
      this.endA.z += (targetAz - this.endA.z) * blend;
      this.tension01 = 0.04;
      this.liftFactor01 = 0;
    } else if (this.mode === 'tug_player' && validRexMouth) {
      this.endA.x = validRexMouth.x;
      this.endA.y = validRexMouth.y;
      this.endA.z = validRexMouth.z;
      this.activeTugSec += safeDt;

      const dx = this.endB.x - this.endA.x;
      const dy = this.endB.y - this.endA.y;
      const dz = this.endB.z - this.endA.z;
      const dist = Math.hypot(dx, dy, dz);

      // Measure player's pull/wiggle speed for instant tactile responsiveness
      let playerPullSpeed = 0;
      if (this.hasPrevPlayerEnd) {
        const vx = (this.endB.x - this.prevPlayerEnd.x) / safeDt;
        const vy = (this.endB.y - this.prevPlayerEnd.y) / safeDt;
        const vz = (this.endB.z - this.prevPlayerEnd.z) / safeDt;
        playerPullSpeed = Math.min(4.0, Math.hypot(vx, vy, vz));
      }
      this.prevPlayerEnd.x = this.endB.x;
      this.prevPlayerEnd.y = this.endB.y;
      this.prevPlayerEnd.z = this.endB.z;
      this.hasPrevPlayerEnd = true;

      const rawTension = computeRopeTension01(dist);
      const velocityBoost = Math.min(0.28, playerPullSpeed * 0.16);
      const targetTension = Math.max(0, Math.min(1, rawTension + velocityBoost));
      this.tension01 += (targetTension - this.tension01) * Math.min(1, safeDt * 12);
      if (this.tension01 > this.recentPeakTension) {
        this.recentPeakTension = this.tension01;
      }

      // Quest 3 playful front-lift factor when hand is lifted above Rex's snout
      const liftHeight = Math.max(0, dy - 0.16);
      const targetLift = this.tension01 > 0.35 ? Math.min(1, liftHeight / 0.22) : 0;
      this.liftFactor01 += (targetLift - this.liftFactor01) * Math.min(1, safeDt * 8);

      // Build tug-win meter when player pulls taut OR wiggles energetically
      if (this.tension01 > 0.34 || playerPullSpeed > 0.45) {
        const gain =
          (Math.max(0, this.tension01 - 0.26) * 0.42 + Math.min(0.45, playerPullSpeed * 0.22)) * safeDt;
        this.pullMeter01 = Math.min(1, this.pullMeter01 + gain);
        this.twangAmp = Math.max(this.twangAmp, 0.35 + this.tension01 * 0.65);
      } else {
        // Gentle decay so pauses feel cozy without punishing
        this.pullMeter01 = Math.max(0.05, this.pullMeter01 - safeDt * 0.08);
      }

      // Rhythmic creak & terrier tug impulse event
      if (this.creakCooldown <= 0 && this.tension01 > 0.28) {
        this.creakCooldown = Math.max(0.42, 0.85 - this.tension01 * 0.35);
        this.events.push({
          type: 'tug_creak',
          tension01: this.tension01,
          intensity01: Math.min(1, this.tension01 * 0.75 + this.pullMeter01 * 0.25),
        });
      }

      // Pop free! Player wins the tug-of-war!
      if (this.pullMeter01 >= 1.0 || dist > TUG_ROPE_MAX_LEN + 0.18) {
        const popPos: TugVec3 = {
          x: (this.endA.x + this.endB.x) * 0.5,
          y: (this.endA.y + this.endB.y) * 0.5,
          z: (this.endA.z + this.endB.z) * 0.5,
        };
        // Keep the rope in the player's hand ready for Round 2!
        this.startPlayerInvite(this.endB, safeFloorY);
        this.twangAmp = 1.0;
        this.events.push({ type: 'tug_player_pop_win', pos: popPos });
      }
    } else if (this.mode === 'tug_buddy' && validRexMouth && validBuddyMouth && this.buddySpecies) {
      this.endA.x = validRexMouth.x;
      this.endA.y = validRexMouth.y;
      this.endA.z = validRexMouth.z;
      this.endB.x = validBuddyMouth.x;
      this.endB.y = validBuddyMouth.y;
      this.endB.z = validBuddyMouth.z;
      this.activeTugSec += safeDt;

      const dist = Math.hypot(
        this.endB.x - this.endA.x,
        this.endB.y - this.endA.y,
        this.endB.z - this.endA.z,
      );
      const pulse = 0.5 + 0.5 * Math.sin(this.activeTugSec * 4.4);
      this.tension01 = Math.max(0.32, Math.min(0.95, computeRopeTension01(dist) * 0.65 + pulse * 0.38));
      this.twangAmp = Math.max(this.twangAmp, 0.45 + pulse * 0.35);

      if (this.creakCooldown <= 0) {
        this.creakCooldown = 0.75;
        this.events.push({ type: 'tug_creak', tension01: this.tension01, intensity01: 0.6 });
      }

      if (this.activeTugSec >= this.buddyDuration) {
        const buddy = this.buddySpecies;
        const midPos: TugVec3 = {
          x: (this.endA.x + this.endB.x) * 0.5,
          y: (this.endA.y + this.endB.y) * 0.5,
          z: (this.endA.z + this.endB.z) * 0.5,
        };
        this.startRexCarry(validRexMouth);
        this.events.push({ type: 'tug_buddy_finish', pos: midPos, buddySpecies: buddy });
      }
    } else if (this.mode === 'carried_rex' && validRexMouth) {
      this.endA.x = validRexMouth.x;
      this.endA.y = validRexMouth.y;
      this.endA.z = validRexMouth.z;
      this.tension01 = 0;
      this.liftFactor01 = 0;
    }

    if (this.events.length === 0) return [];
    const drained = this.events.slice();
    this.events.length = 0;
    return drained;
  }

  public getSnapshot(): TugRopeSnapshot {
    return {
      mode: this.mode,
      endA: { ...this.endA },
      endB: { ...this.endB },
      floorPos: { ...this.floorPos },
      floorYaw: this.floorYaw,
      tension01: this.tension01,
      pullMeter01: this.pullMeter01,
      liftFactor01: this.liftFactor01,
      activeTugSec: this.activeTugSec,
      buddySpecies: this.buddySpecies,
      twangPhase: this.twangPhase,
      twangAmp: this.twangAmp,
    };
  }
}
