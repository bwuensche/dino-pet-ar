import { describe, expect, it, vi } from 'vitest';
import type { DesktopTool } from '../../../src/core/hud/kidMenu.ts';
import {
  isFlickThrowableTool,
  isFloorTreatTool,
  NEST_SLEEP_DELEGATE_RADIUS_M,
  resolveDinoTapBehavior,
  resolveHandTapAction,
  shouldHonorNestCushionOverTool,
  type HandTapProbes,
} from '../../../src/core/input/tapPriority.ts';

function emptyHandProbes(overrides?: Partial<HandTapProbes>): HandTapProbes {
  return {
    hitXylophoneBar: () => null,
    hitWelcomeGift: () => false,
    hitBubbleId: () => null,
    hitTambourine: () => false,
    hitBandInstrument: () => null,
    hitFloorBall: () => false,
    hitFloorTugRope: () => false,
    hitCompanion: () => false,
    hitNestHotspot: () => false,
    hitLivingRoomHotspot: () => false,
    isFlyingSpecies: false,
    hasSurfaceHit: false,
    hasAerialHit: () => false,
    fallbackToHorizonFloor: false,
    ...overrides,
  };
}

describe('Canonical Tap Priority Rules (src/core/input/tapPriority.ts)', () => {
  it('resolves hand-tool taps in strict canonical precedence order and lazily short-circuits lower probes', () => {
    const lowerSpy = vi.fn<() => boolean>(() => true);

    // Full stack: Xylophone beats everything AND never runs lower side-effecting probes
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitXylophoneBar: () => 3,
          hitWelcomeGift: lowerSpy,
          hitNestHotspot: lowerSpy,
          hitLivingRoomHotspot: lowerSpy,
          hasSurfaceHit: true,
        }),
      ),
    ).toEqual({ kind: 'xylophone_bar', barIndex: 3 });
    expect(lowerSpy).not.toHaveBeenCalled();

    // Welcome Gift beats Bubble & Companion
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitWelcomeGift: () => true,
          hitBubbleId: () => 2,
          hitCompanion: lowerSpy,
        }),
      ),
    ).toEqual({ kind: 'welcome_gift' });
    expect(lowerSpy).not.toHaveBeenCalled();

    // Bubble beats Band Instruments, Ball, Tug Rope, Companion
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitBubbleId: () => 7,
          hitTambourine: () => true,
          hitFloorBall: () => true,
          hitCompanion: () => true,
        }),
      ),
    ).toEqual({ kind: 'bubble', bubbleId: 7 });

    // Band Jam tambourine beats individual instrument & floor ball
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitTambourine: () => true,
          hitBandInstrument: () => 'rex_baby',
          hitFloorBall: () => true,
        }),
      ),
    ).toEqual({ kind: 'tambourine' });

    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitBandInstrument: () => 'trike_baby',
          hitFloorBall: () => true,
        }),
      ),
    ).toEqual({ kind: 'band_instrument', speciesId: 'trike_baby' });

    // Floor Ball beats Tug Rope & Companion; Tug Rope beats Companion
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitFloorBall: () => true,
          hitFloorTugRope: () => true,
          hitCompanion: () => true,
        }),
      ),
    ).toEqual({ kind: 'floor_ball' });

    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitFloorTugRope: () => true,
          hitCompanion: () => true,
        }),
      ),
    ).toEqual({ kind: 'floor_tug_rope' });

    // Companion beats Nest & Living Room; Nest beats Living Room
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitCompanion: () => true,
          hitNestHotspot: lowerSpy,
        }),
      ),
    ).toEqual({ kind: 'companion' });
    expect(lowerSpy).not.toHaveBeenCalled();

    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitNestHotspot: () => true,
          hitLivingRoomHotspot: lowerSpy,
        }),
      ),
    ).toEqual({ kind: 'nest_hotspot' });
    expect(lowerSpy).not.toHaveBeenCalled();

    expect(
      resolveHandTapAction(
        emptyHandProbes({
          hitLivingRoomHotspot: () => true,
          hasSurfaceHit: true,
        }),
      ),
    ).toEqual({ kind: 'living_room_hotspot' });
  });

  it('distinguishes flying aerial roosting, floor surface beckoning, and handheld horizon fallback', () => {
    // Flying species with NO surface hit routes to aerial surface
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          isFlyingSpecies: true,
          hasSurfaceHit: false,
          hasAerialHit: () => true,
        }),
      ),
    ).toEqual({ kind: 'aerial_surface' });

    // Flying species WITH surface hit prioritizes surface_beckon over aerial_surface
    const aerialSpy = vi.fn<() => boolean>(() => true);
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          isFlyingSpecies: true,
          hasSurfaceHit: true,
          hasAerialHit: aerialSpy,
        }),
      ),
    ).toEqual({ kind: 'surface_beckon' });
    expect(aerialSpy).not.toHaveBeenCalled();

    // Non-flying species ignores aerial-only hits when no surface hit & no horizon fallback
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          isFlyingSpecies: false,
          hasSurfaceHit: false,
          hasAerialHit: () => true,
          fallbackToHorizonFloor: false,
        }),
      ),
    ).toEqual({ kind: 'none' });

    // Handheld horizon fallback projects taps onto the floor
    expect(
      resolveHandTapAction(
        emptyHandProbes({
          fallbackToHorizonFloor: true,
        }),
      ),
    ).toEqual({ kind: 'surface_beckon' });
  });

  it('resolves companion tap behaviors, lazily guards nest cushion override, and classifies all DesktopTools', () => {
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

    // Lazy nest cushion guard never calls probe when tool === 'hand'
    const probeSpy = vi.fn<() => boolean>(() => true);
    expect(shouldHonorNestCushionOverTool('hand', probeSpy)).toBe(false);
    expect(probeSpy).not.toHaveBeenCalled();
    expect(shouldHonorNestCushionOverTool('firefly', probeSpy)).toBe(true);
    expect(probeSpy).toHaveBeenCalledTimes(1);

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
