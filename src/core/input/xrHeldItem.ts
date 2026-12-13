/**
 * Pure-TS Meta Quest 3 Held-Item & Quick Ring Dwell State Rules (`src/core/input/xrHeldItem.ts`).
 *
 * Centralizes `HeldItemKind`, `HELD_ITEM_TO_GIMMICK`, `CONSUMABLE_TREAT_KINDS`, the `280 ms`
 * hand-tracking occlusion grace, `< 240 ms` / `< 0.55 m/s` quick-tap carry promotion, carry-mode
 * flick launch thresholds, and Quick Ring fingertip dwell timings (`0.38 s` species vs `0.16 s`
 * regular slots) — zero Three.js/DOM imports so it stays 100% unit-testable & Godot 4 portable.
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
  bubbleEmitTimer?: number;
}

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
export const XR_CARRY_FLICK_MIN_ELAPSED_SEC = 0.35;
export const XR_CARRY_FLICK_BALL_SPEED_MPS = 1.55;
export const XR_CARRY_FLICK_OTHER_SPEED_MPS = 1.35;
export const XR_QUICK_RING_SPECIES_DWELL_SEC = 0.38;
export const XR_QUICK_RING_SLOT_DWELL_SEC = 0.16;

/**
 * Advances occlusion tracking-loss grace (`280 ms`) for a held item.
 * Returns `'drop'` when tracking has been lost for `>= 280 ms`, `'occluded'` while waiting in grace,
 * or `'tracked'` when hand tracking is live (resetting `lostTrackTime = 0`).
 */
export function stepHeldItemTracking(
  item: HeldItemState,
  dt: number,
  tracked: boolean,
): 'tracked' | 'occluded' | 'drop' {
  if (!tracked) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    item.lostTrackTime += safeDt;
    return item.lostTrackTime >= XR_OCCLUSION_GRACE_SEC ? 'drop' : 'occluded';
  }
  item.lostTrackTime = 0;
  return 'tracked';
}

/**
 * Returns `true` when a brisk flick while carrying a ball, snowball, fish, or amber gem
 * should launch the item directly without requiring a pinch-release cycle.
 */
export function shouldFlickLaunchCarryItem(item: HeldItemState, handSpeedMps: number): boolean {
  if (item.mode !== 'carry') return false;
  if (item.kind !== 'ball' && item.kind !== 'snowball' && item.kind !== 'fish' && item.kind !== 'amber') {
    return false;
  }
  if (item.heldElapsed <= XR_CARRY_FLICK_MIN_ELAPSED_SEC) return false;
  const speedThreshold =
    item.kind === 'ball' ? XR_CARRY_FLICK_BALL_SPEED_MPS : XR_CARRY_FLICK_OTHER_SPEED_MPS;
  return handSpeedMps > speedThreshold;
}

/**
 * Smart Quick-Tap Protection: a brief pinch-tap (`< 240 ms`) with a slow hand (`< 0.55 m/s`)
 * straight out of the Quick Ring promotes the item into `'carry'` instead of flinging it away.
 */
export function shouldPromoteQuickTapToCarry(item: HeldItemState, handSpeedMps: number): boolean {
  return (
    item.mode === 'pinch' &&
    item.heldElapsed < XR_QUICK_TAP_MAX_ELAPSED_SEC &&
    handSpeedMps < XR_QUICK_TAP_MAX_SPEED_MPS
  );
}

/**
 * Returns required fingertip dwell duration for a Quest 3 Quick Ring slot
 * (longer `380 ms` on `'species'` so kids don't switch dinos accidentally!).
 */
export function getQuickRingDwellSec(action: QuickRingAction): number {
  return action === 'species' ? XR_QUICK_RING_SPECIES_DWELL_SEC : XR_QUICK_RING_SLOT_DWELL_SEC;
}
