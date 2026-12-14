/**
 * Companion Tap Behavior & Tool Classification Rules (`src/core/input/tapPriority.ts`).
 *
 * Pure TypeScript (zero Three.js / DOM / WebXR imports — Godot 4 portable).
 * Shared across Desktop, Android AR, iOS Camera AR, Photo Playroom, Touch 3D Living Room,
 * and Meta Quest 3 for companion tap precedence (`resolveDinoTapBehavior`) and pure tool
 * classification (`isFloorTreatTool`, `isFlickThrowableTool`).
 */

import type { DesktopTool } from '../hud/kidMenu.ts';
import type { BrainState } from '../brain/types.ts';

export const NEST_SLEEP_DELEGATE_RADIUS_M = 0.42;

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
