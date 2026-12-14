import { describe, expect, it } from 'vitest';
import type { DesktopTool } from '../../../src/core/hud/kidMenu.ts';
import {
  isFlickThrowableTool,
  isFloorTreatTool,
  NEST_SLEEP_DELEGATE_RADIUS_M,
  resolveDinoTapBehavior,
} from '../../../src/core/input/tapPriority.ts';

describe('Companion Tap Behavior & Tool Classification (src/core/input/tapPriority.ts)', () => {
  it('resolves companion tap behaviors across Playdate, Fetch Pass, Bedtime Nest, and High-Five/Pat', () => {
    expect(
      resolveDinoTapBehavior({
        playdateActive: true,
        state: 'BUDDY_BAND_JAM',
        ballActiveOrCarried: true,
        carryingBall: false,
        isFlyingSpecies: false,
        distToNestM: 0.1,
      }),
    ).toBe('band_jam_solo');

    expect(
      resolveDinoTapBehavior({
        playdateActive: true,
        state: 'BUDDY_SPAR',
        ballActiveOrCarried: true,
        carryingBall: false,
        isFlyingSpecies: false,
        distToNestM: 0.1,
      }),
    ).toBe('spar_jump_in');

    expect(
      resolveDinoTapBehavior({
        playdateActive: true,
        state: 'IDLE',
        ballActiveOrCarried: true,
        carryingBall: false,
        isFlyingSpecies: false,
        distToNestM: 1.0,
      }),
    ).toBe('fetch_pass_call');

    // Already carrying ball OR flying species skips fetch_pass_call
    expect(
      resolveDinoTapBehavior({
        playdateActive: true,
        state: 'IDLE',
        ballActiveOrCarried: true,
        carryingBall: true,
        isFlyingSpecies: false,
        distToNestM: 1.0,
      }),
    ).toBe('high_five_or_pat');
    expect(
      resolveDinoTapBehavior({
        playdateActive: true,
        state: 'IDLE',
        ballActiveOrCarried: true,
        carryingBall: false,
        isFlyingSpecies: true,
        distToNestM: 1.0,
      }),
    ).toBe('high_five_or_pat');

    // Sleeping inside cozy nest delegates to bedtime soothe/wake ritual
    expect(
      resolveDinoTapBehavior({
        playdateActive: false,
        state: 'SLEEPING',
        ballActiveOrCarried: false,
        carryingBall: false,
        isFlyingSpecies: false,
        distToNestM: NEST_SLEEP_DELEGATE_RADIUS_M - 0.05,
      }),
    ).toBe('nest_bedtime_cushion');

    // Sleeping outside nest stays normal pat/high-five
    expect(
      resolveDinoTapBehavior({
        playdateActive: false,
        state: 'SLEEPING',
        ballActiveOrCarried: false,
        carryingBall: false,
        isFlyingSpecies: false,
        distToNestM: NEST_SLEEP_DELEGATE_RADIUS_M + 0.2,
      }),
    ).toBe('high_five_or_pat');
  });

  it('classifies all DesktopTools into floor treats and flick-throwable tools', () => {
    const allTools: readonly DesktopTool[] = [
      'hand',
      'berry',
      'biscuit',
      'pepper',
      'fish',
      'fern',
      'leaf_branch',
      'ball',
      'snowball',
      'bubbles',
      'firefly',
      'amber',
      'melon',
      'flower_ring',
      'tug_rope',
    ];
    const floorTreats = allTools.filter((t) => isFloorTreatTool(t));
    expect(floorTreats).toEqual(['berry', 'biscuit', 'pepper', 'fern', 'leaf_branch']);

    const flickable = allTools.filter((t) => isFlickThrowableTool(t));
    expect(flickable).toEqual([
      'berry',
      'biscuit',
      'pepper',
      'fish',
      'fern',
      'leaf_branch',
      'ball',
      'snowball',
      'amber',
      'melon',
      'flower_ring',
    ]);
  });
});
