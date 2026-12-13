/**
 * Canonical Tap & Pointer Priority Rules (`src/core/input/tapPriority.ts`).
 *
 * Pure TypeScript (zero Three.js / DOM / WebXR imports — Godot 4 portable).
 * Single source of truth for Desktop, Android AR, iOS Camera AR, Photo Playroom,
 * Touch 3D Living Room, and Quest 3 companion tap precedence so interactive toys,
 * companions, Cozy Nest hotspots, Living Room Easter eggs, and floor beckoning
 * never drift across platforms.
 */

import type { DesktopTool } from '../hud/kidMenu.ts';
import type { BrainState } from '../brain/petBrain.ts';
import type { SpeciesId } from '../domain/species.ts';

export const NEST_SLEEP_DELEGATE_RADIUS_M = 0.42;

export type HandTapAction =
  | { readonly kind: 'xylophone_bar'; readonly barIndex: number }
  | { readonly kind: 'welcome_gift' }
  | { readonly kind: 'bubble'; readonly bubbleId: number }
  | { readonly kind: 'tambourine' }
  | { readonly kind: 'band_instrument'; readonly speciesId: SpeciesId }
  | { readonly kind: 'floor_ball' }
  | { readonly kind: 'floor_tug_rope' }
  | { readonly kind: 'companion' }
  | { readonly kind: 'nest_hotspot' }
  | { readonly kind: 'living_room_hotspot' }
  | { readonly kind: 'aerial_surface' }
  | { readonly kind: 'surface_beckon' }
  | { readonly kind: 'none' };

/**
 * Lazy probe table evaluated strictly in canonical priority order by `resolveHandTapAction`.
 * Short-circuiting lives here (not duplicated in callers) so reordering priorities in one place
 * deterministically controls both hit-testing and side-effecting probes.
 */
export interface HandTapProbes {
  readonly hitXylophoneBar: () => number | null;
  readonly hitWelcomeGift: () => boolean;
  readonly hitBubbleId: () => number | null;
  readonly hitTambourine: () => boolean;
  readonly hitBandInstrument: () => SpeciesId | null;
  readonly hitFloorBall: () => boolean;
  readonly hitFloorTugRope: () => boolean;
  readonly hitCompanion: () => boolean;
  readonly hitNestHotspot: () => boolean;
  readonly hitLivingRoomHotspot: () => boolean;
  readonly isFlyingSpecies: boolean;
  readonly hasSurfaceHit: boolean;
  readonly hasAerialHit: () => boolean;
  /** Handheld touch modes project horizon taps onto the floor even when `hasSurfaceHit` is false. */
  readonly fallbackToHorizonFloor: boolean;
}

/**
 * Resolves a default `'hand'`-tool tap in strict canonical priority order with lazy short-circuiting:
 * Xylophone > Welcome Gift > Bubble > Band Tambourine/Instrument > Floor Ball >
 * Floor Tug Rope > Companion > Cozy Nest > Living Room > Aerial Roost / Floor Beckon.
 */
export function resolveHandTapAction(p: HandTapProbes): HandTapAction {
  const xyloBar = p.hitXylophoneBar();
  if (xyloBar !== null) return { kind: 'xylophone_bar', barIndex: xyloBar };
  if (p.hitWelcomeGift()) return { kind: 'welcome_gift' };
  const bubbleId = p.hitBubbleId();
  if (bubbleId !== null) return { kind: 'bubble', bubbleId };
  if (p.hitTambourine()) return { kind: 'tambourine' };
  const bandInst = p.hitBandInstrument();
  if (bandInst !== null) return { kind: 'band_instrument', speciesId: bandInst };
  if (p.hitFloorBall()) return { kind: 'floor_ball' };
  if (p.hitFloorTugRope()) return { kind: 'floor_tug_rope' };
  if (p.hitCompanion()) return { kind: 'companion' };
  if (p.hitNestHotspot()) return { kind: 'nest_hotspot' };
  if (p.hitLivingRoomHotspot()) return { kind: 'living_room_hotspot' };
  if (p.isFlyingSpecies && !p.hasSurfaceHit && p.hasAerialHit()) {
    return { kind: 'aerial_surface' };
  }
  if (p.hasSurfaceHit || p.fallbackToHorizonFloor) {
    return { kind: 'surface_beckon' };
  }
  return { kind: 'none' };
}

export type DinoTapAction =
  | 'band_jam_solo'
  | 'spar_jump_in'
  | 'fetch_pass_call'
  | 'nest_bedtime_cushion'
  | 'high_five_or_pat';

export interface DinoTapContext {
  readonly playdateActive: boolean;
  readonly state: BrainState;
  readonly ballActiveOrCarried: boolean;
  readonly carryingBall: boolean;
  readonly isFlyingSpecies: boolean;
  readonly distToNestM: number;
}

/**
 * Resolves what happens when a player taps a hatched companion across Desktop, Handheld & Quest 3.
 */
export function resolveDinoTapBehavior(ctx: DinoTapContext): DinoTapAction {
  if (ctx.playdateActive && ctx.state === 'BUDDY_BAND_JAM') {
    return 'band_jam_solo';
  }
  if (ctx.playdateActive && ctx.state === 'BUDDY_SPAR') {
    return 'spar_jump_in';
  }
  if (ctx.playdateActive && ctx.ballActiveOrCarried && !ctx.carryingBall && !ctx.isFlyingSpecies) {
    return 'fetch_pass_call';
  }
  if (ctx.state === 'SLEEPING' && ctx.distToNestM < NEST_SLEEP_DELEGATE_RADIUS_M) {
    return 'nest_bedtime_cushion';
  }
  return 'high_five_or_pat';
}

/**
 * Bedtime Nest Cushion taps must ALWAYS take priority even while an ongoing non-hand tool
 * (firefly, bubbles, ball, tug rope, treat, etc.) is selected.
 * Uses a lazy probe so `'hand'` taps skip redundant cushion raycasting.
 */
export function shouldHonorNestCushionOverTool(tool: DesktopTool, probeNestCushion: () => boolean): boolean {
  return tool !== 'hand' && probeNestCushion();
}

export type FloorTreatTool = 'berry' | 'biscuit' | 'pepper' | 'fern' | 'leaf_branch';

export function isFloorTreatTool(tool: DesktopTool): tool is FloorTreatTool {
  return (
    tool === 'berry' || tool === 'biscuit' || tool === 'pepper' || tool === 'fern' || tool === 'leaf_branch'
  );
}

export type FlickThrowableTool =
  | 'ball'
  | 'snowball'
  | 'fish'
  | 'amber'
  | 'melon'
  | 'flower_ring'
  | FloorTreatTool;

export function isFlickThrowableTool(tool: DesktopTool): tool is FlickThrowableTool {
  return (
    tool === 'ball' ||
    tool === 'snowball' ||
    tool === 'fish' ||
    tool === 'amber' ||
    tool === 'melon' ||
    tool === 'flower_ring' ||
    isFloorTreatTool(tool)
  );
}
