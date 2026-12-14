/**
 * Pure-TS Meta Quest 3 Held-Item Controller & Quick Ring Dwell Rules (`src/core/input/xrHeldItem.ts`).
 *
 * Deep zero-GC state machine (`HeldItemController`) governing:
 *  - Held-item lifecycle (`kind`, `side`, `mode: 'pinch' | 'carry'`, `heldElapsed`, `lostTrackTime`,
 *    `bubbleEmitTimer`) and `dropRegrabCooldown` (`350 ms`)
 *  - `280 ms` hand-tracking occlusion grace before dropping
 *  - `< 240 ms` / `< 0.55 m/s` smart quick-tap carry promotion
 *  - Carry -> Pinch smooth re-grab transition (`heldElapsed` clamped `>= 0.28 s`)
 *  - Carry-mode flick launch thresholds (`1.55 m/s` ball vs `1.35 m/s` snowball/fish/amber)
 *  - Magic Bubble Wand streaming cadence (`0.14 s` initial, `0.10 s` fast vs `0.20 s` slow)
 *  - Quick Ring fingertip dwell timings (`0.38 s` species vs `0.16 s` regular slots)
 *
 * Zero Three.js/DOM/WebXR imports — 100% unit-testable and Godot 4 portable.
 */

import type { GimmickId } from '../domain/gimmickTypes.ts';
import type { QuickRingAction } from '../hud/kidMenu.ts';

export type HeldMode = 'pinch' | 'carry';

export type HeldItemKind =
  | 'berry'
  | 'biscuit'
  | 'pepper'
  | 'fish'
  | 'fern'
  | 'leaf_branch'
  | 'flower_ring'
  | 'tug_rope'
  | 'amber'
  | 'melon'
  | 'ball'
  | 'bubbles'
  | 'snowball'
  | 'tambourine';

export type XrHandSide = 'left' | 'right';

export interface HeldItemState {
  kind: HeldItemKind;
  side: XrHandSide;
  mode: HeldMode;
  heldElapsed: number;
  lostTrackTime: number;
  bubbleEmitTimer: number;
}

export interface HeldItemHandInput {
  readonly tracked: boolean;
  readonly pinching: boolean;
  readonly pinchJustStarted: boolean;
  readonly speed: number;
}

export type HeldItemStepKind =
  | 'none'
  | 'sync_pose'
  | 'emit_bubbles'
  | 'flick_launch'
  | 'release_throw'
  | 'drop'
  | 'mode_switched_to_pinch'
  | 'promoted_to_carry';

export interface HeldItemStepNone {
  readonly kind: 'none';
}

export interface HeldItemStepCommand {
  readonly kind: Exclude<HeldItemStepKind, 'none'>;
  readonly itemKind: HeldItemKind;
  readonly side: XrHandSide;
  readonly mode: HeldMode;
}

export type HeldItemStepResult = HeldItemStepNone | HeldItemStepCommand;

export const HELD_ITEM_TO_GIMMICK: Record<HeldItemKind, GimmickId> = {
  berry: 'treat',
  biscuit: 'treat',
  pepper: 'treat',
  fish: 'treat',
  fern: 'treat',
  leaf_branch: 'treat',
  flower_ring: 'flower_ring',
  tug_rope: 'tug_rope',
  amber: 'amber_treasure',
  melon: 'melon_bowling',
  ball: 'fetch_ball',
  bubbles: 'bubbles',
  snowball: 'snowball',
  tambourine: 'band_jam',
};

/** Explicit allowlist of consumable treats (never an inverted denylist!). */
export const CONSUMABLE_TREAT_KINDS: ReadonlySet<string> = new Set<HeldItemKind>([
  'berry',
  'biscuit',
  'pepper',
  'fish',
  'fern',
  'leaf_branch',
]);

export function isConsumableTreatKind(kind: string | null | undefined): boolean {
  return typeof kind === 'string' && CONSUMABLE_TREAT_KINDS.has(kind);
}

export const XR_OCCLUSION_GRACE_SEC = 0.28;
export const XR_DROP_REGRAB_COOLDOWN_SEC = 0.35;
export const XR_QUICK_TAP_MAX_ELAPSED_SEC = 0.24;
export const XR_QUICK_TAP_MAX_SPEED_MPS = 0.55;
export const XR_CARRY_TO_PINCH_MIN_ELAPSED_SEC = 0.28;
export const XR_CARRY_FLICK_MIN_ELAPSED_SEC = 0.35;
export const XR_CARRY_FLICK_BALL_SPEED_MPS = 1.55;
export const XR_CARRY_FLICK_OTHER_SPEED_MPS = 1.35;
export const XR_BUBBLE_WAND_INITIAL_DELAY_SEC = 0.14;
export const XR_BUBBLE_WAND_MIN_SPEED_MPS = 0.12;
export const XR_BUBBLE_WAND_IDLE_EMIT_SEC = 0.35;
export const XR_BUBBLE_WAND_FAST_SPEED_MPS = 0.45;
export const XR_BUBBLE_WAND_FAST_INTERVAL_SEC = 0.1;
export const XR_BUBBLE_WAND_SLOW_INTERVAL_SEC = 0.2;
export const XR_QUICK_RING_SPECIES_DWELL_SEC = 0.38;
export const XR_QUICK_RING_SLOT_DWELL_SEC = 0.16;

function sanitizeDt(dt: number): number {
  return Number.isFinite(dt) && dt > 0 ? dt : 0;
}

function sanitizeSpeed(speed: number): number {
  return Number.isFinite(speed) && speed > 0 ? speed : 0;
}

/**
 * Pure-TS, zero-GC Quest 3 held-item state machine.
 * Reuses a single internal `HeldItemState` and two pre-allocated step result objects so
 * 72-90 FPS WebXR frames allocate zero heap memory.
 */
export class HeldItemController {
  private holding = false;
  private dropRegrabCooldown = 0;

  private readonly state: HeldItemState = {
    kind: 'ball',
    side: 'right',
    mode: 'pinch',
    heldElapsed: 0,
    lostTrackTime: 0,
    bubbleEmitTimer: 0,
  };

  private readonly noneResult: HeldItemStepNone = { kind: 'none' };
  private readonly commandResult: {
    kind: HeldItemStepCommand['kind'];
    itemKind: HeldItemKind;
    side: XrHandSide;
    mode: HeldMode;
  } = {
    kind: 'sync_pose',
    itemKind: 'ball',
    side: 'right',
    mode: 'pinch',
  };

  public pickup(kind: HeldItemKind, side: XrHandSide, mode: HeldMode): void {
    this.state.kind = kind;
    this.state.side = side;
    this.state.mode = mode;
    this.state.heldElapsed = 0;
    this.state.lostTrackTime = 0;
    this.state.bubbleEmitTimer = kind === 'bubbles' ? XR_BUBBLE_WAND_INITIAL_DELAY_SEC : 0;
    this.dropRegrabCooldown = 0;
    this.holding = true;
  }

  public clear(): void {
    this.holding = false;
  }

  public reset(): void {
    this.holding = false;
    this.dropRegrabCooldown = 0;
  }

  public clearIfMatchesGimmick(id: GimmickId): boolean {
    if (this.holding && HELD_ITEM_TO_GIMMICK[this.state.kind] === id) {
      this.holding = false;
      return true;
    }
    return false;
  }

  public getCurrent(): Readonly<HeldItemState> | null {
    return this.holding ? this.state : null;
  }

  public isHolding(): boolean {
    return this.holding;
  }

  public isHoldingGimmick(id: GimmickId): boolean {
    return this.holding && HELD_ITEM_TO_GIMMICK[this.state.kind] === id;
  }

  public canGrabFloorItem(): boolean {
    return !this.holding && this.dropRegrabCooldown <= 0;
  }

  public getDropRegrabCooldown(): number {
    return this.dropRegrabCooldown;
  }

  public tickCooldown(dt: number): void {
    if (this.dropRegrabCooldown > 0) {
      this.dropRegrabCooldown = Math.max(0, this.dropRegrabCooldown - sanitizeDt(dt));
    }
  }

  /**
   * Advances the held-item state machine by one frame and returns a pre-allocated command
   * describing the side effect (if any) the host should execute. Zero per-frame allocations.
   */
  public step(dt: number, handInput: HeldItemHandInput): HeldItemStepResult {
    const safeDt = sanitizeDt(dt);

    if (!this.holding) {
      this.tickCooldown(safeDt);
      return this.noneResult;
    }

    const s = this.state;
    const safeSpeed = sanitizeSpeed(handInput.speed);
    s.heldElapsed += safeDt;

    // Dino Tambourine stays held while Band Jam is active (cleared explicitly by host/gimmick)
    if (s.kind === 'tambourine') {
      if (handInput.tracked) {
        s.lostTrackTime = 0;
      }
      return this.emitCommand('sync_pose', s.kind, s.side, s.mode);
    }

    // Magic Bubble Wand streams while tracked + pinched; stops cleanly without drop cooldown
    if (s.kind === 'bubbles') {
      if (!handInput.tracked || !handInput.pinching) {
        this.holding = false;
        return this.noneResult;
      }
      s.lostTrackTime = 0;
      s.bubbleEmitTimer -= safeDt;
      if (
        s.bubbleEmitTimer <= 0 &&
        (safeSpeed > XR_BUBBLE_WAND_MIN_SPEED_MPS || s.heldElapsed > XR_BUBBLE_WAND_IDLE_EMIT_SEC)
      ) {
        s.bubbleEmitTimer =
          safeSpeed > XR_BUBBLE_WAND_FAST_SPEED_MPS
            ? XR_BUBBLE_WAND_FAST_INTERVAL_SEC
            : XR_BUBBLE_WAND_SLOW_INTERVAL_SEC;
        return this.emitCommand('emit_bubbles', s.kind, s.side, s.mode);
      }
      return this.noneResult;
    }

    // 280 ms hand-tracking occlusion grace prevents hand-over-hand Quest 3 occlusion from dropping treats
    if (!handInput.tracked) {
      s.lostTrackTime += safeDt;
      if (s.lostTrackTime >= XR_OCCLUSION_GRACE_SEC) {
        const { kind, side, mode } = s;
        this.holding = false;
        this.dropRegrabCooldown = XR_DROP_REGRAB_COOLDOWN_SEC;
        return this.emitCommand('drop', kind, side, mode);
      }
      return this.noneResult;
    }
    s.lostTrackTime = 0;

    if (s.mode === 'carry') {
      // Pinching while carrying transitions smoothly to pinch-hold so releasing throws it
      if (handInput.pinchJustStarted) {
        s.mode = 'pinch';
        s.heldElapsed = Math.max(s.heldElapsed, XR_CARRY_TO_PINCH_MIN_ELAPSED_SEC);
        return this.emitCommand('mode_switched_to_pinch', s.kind, s.side, 'pinch');
      }

      // Brisk flick while carrying ball, snowball, fish, or amber launches directly
      if (this.shouldFlickLaunch(safeSpeed)) {
        const { kind, side, mode } = s;
        this.holding = false;
        this.dropRegrabCooldown = XR_DROP_REGRAB_COOLDOWN_SEC;
        return this.emitCommand('flick_launch', kind, side, mode);
      }

      return this.emitCommand('sync_pose', s.kind, s.side, 'carry');
    }

    // 'pinch' mode: keep holding while pinching; release throws or promotes quick slow menu tap to carry
    if (handInput.pinching) {
      return this.emitCommand('sync_pose', s.kind, s.side, 'pinch');
    }

    if (this.shouldPromoteQuickTap(safeSpeed)) {
      s.mode = 'carry';
      return this.emitCommand('promoted_to_carry', s.kind, s.side, 'carry');
    }

    const { kind, side, mode } = s;
    this.holding = false;
    this.dropRegrabCooldown = XR_DROP_REGRAB_COOLDOWN_SEC;
    return this.emitCommand('release_throw', kind, side, mode);
  }

  private shouldFlickLaunch(handSpeedMps: number): boolean {
    const s = this.state;
    if (s.kind !== 'ball' && s.kind !== 'snowball' && s.kind !== 'fish' && s.kind !== 'amber') {
      return false;
    }
    if (s.heldElapsed <= XR_CARRY_FLICK_MIN_ELAPSED_SEC) return false;
    const speedThreshold = s.kind === 'ball' ? XR_CARRY_FLICK_BALL_SPEED_MPS : XR_CARRY_FLICK_OTHER_SPEED_MPS;
    return handSpeedMps > speedThreshold;
  }

  private shouldPromoteQuickTap(handSpeedMps: number): boolean {
    return this.state.heldElapsed < XR_QUICK_TAP_MAX_ELAPSED_SEC && handSpeedMps < XR_QUICK_TAP_MAX_SPEED_MPS;
  }

  private emitCommand(
    kind: HeldItemStepCommand['kind'],
    itemKind: HeldItemKind,
    side: XrHandSide,
    mode: HeldMode,
  ): HeldItemStepCommand {
    this.commandResult.kind = kind;
    this.commandResult.itemKind = itemKind;
    this.commandResult.side = side;
    this.commandResult.mode = mode;
    return this.commandResult;
  }
}

/**
 * Returns required fingertip dwell duration for a Quest 3 Quick Ring slot
 * (longer `380 ms` on `'species'` so kids don't switch dinos accidentally!).
 */
export function getQuickRingDwellSec(action: QuickRingAction): number {
  return action === 'species' ? XR_QUICK_RING_SPECIES_DWELL_SEC : XR_QUICK_RING_SLOT_DWELL_SEC;
}
