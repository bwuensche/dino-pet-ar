/**
 * Production `GimmickRuntimeAdapter` bridging the pure-TS `GimmickCoordinator`
 * to Three.js (`ToyManager`), unified pure-TS `PlayroomToySims`, `PlaydateDirector`,
 * scoped audio timers, and platform input/drag state.
 *
 * This module is the ONLY authorized teardown site for `ToyManager.dismissGimmick()`
 * and `PlayroomToySims` dismissal helpers (enforced by CI in
 * `tests/guardrails/architectureGuardrails.test.ts`), guaranteeing zero forgotten
 * cleanups across Desktop, Tablet/iOS, Photo Playroom, and Quest 3.
 */

import type {
  DismissReason,
  GimmickId,
  GimmickRuntimeAdapter,
} from '../../core/gameplay/gimmickCoordinator.ts';
import type { PlaydateDirector } from '../../core/gameplay/playdateDirector.ts';
import type { PlayroomToySims } from '../../core/sims/playroomToysSim.ts';
import type { ToyManager } from './toyManager.ts';

export interface ProductionGimmickAdapterDeps {
  readonly toys: ToyManager;
  readonly toySims: PlayroomToySims;
  readonly playdateDirector: PlaydateDirector;
  readonly isBandJamActive: () => boolean;
  readonly isHeldGimmick: (id: GimmickId) => boolean;
  readonly clearTugInputState: () => void;
  readonly clearHandPerchOffers: () => void;
  readonly stopBandJam: (playFinale: boolean) => void;
  readonly clearHeldInputIfMatches: (id: GimmickId) => void;
}

const noopTeardown = (): void => {
  // Instant/emote actions have no persistent 3D prop; PetBrain state teardown is handled by GimmickCoordinator.
};

/**
 * Exhaustively maps every `GimmickId` to its runtime teardown handler and live sim probes.
 * Adding a new `GimmickId` without wiring its teardown here is a TypeScript compile error!
 */
export function createProductionGimmickAdapter(deps: ProductionGimmickAdapterDeps): GimmickRuntimeAdapter {
  const { toys, toySims, playdateDirector } = deps;

  const teardown: Record<GimmickId, (reason: DismissReason) => void> = {
    treat: () => {
      toys.dismissGimmick('treat');
    },
    fetch_ball: () => {
      toys.dismissGimmick('fetch_ball');
      playdateDirector.clearBallClaim();
    },
    firefly: () => {
      toys.dismissGimmick('firefly');
    },
    bubbles: () => {
      toySims.clearGimmick('bubbles');
    },
    tug_rope: () => {
      deps.clearTugInputState();
      toys.dismissGimmick('tug_rope');
    },
    thermal: () => {
      toys.dismissGimmick('thermal');
    },
    sky_hoops: () => {
      toys.dismissGimmick('sky_hoops');
    },
    amber_treasure: () => {
      toys.dismissGimmick('amber_treasure');
    },
    hand_perch: () => {
      deps.clearHandPerchOffers();
    },
    melon_bowling: () => {
      toys.dismissGimmick('melon_bowling');
    },
    flower_ring: () => {
      toys.dismissGimmick('flower_ring');
    },
    snowball: () => {
      toySims.clearGimmick('snowball');
    },
    xylophone: () => {
      toys.dismissGimmick('xylophone');
    },
    welcome_gift: () => {
      toys.dismissGimmick('welcome_gift');
    },
    toy_basket: () => {
      toys.dismissGimmick('toy_basket');
    },
    band_jam: (reason) => {
      toys.dismissGimmick('band_jam');
      deps.stopBandJam(reason === 'expired' || reason === 'manual_toggle');
    },
    play_spar: noopTeardown,
    table_hide: noopTeardown,
    table_peek: noopTeardown,
    neck_hug: noopTeardown,
    stomp_dance: noopTeardown,
    clap_recall: noopTeardown,
    gather_pose: noopTeardown,
    party_chorus: noopTeardown,
    trick: noopTeardown,
  };

  return {
    teardown,
    clearHeldInputIfMatches: deps.clearHeldInputIfMatches,
    shouldEnterRest: (id) => {
      if (id === 'melon_bowling') {
        return !toySims.bowling.hasStandingPins();
      }
      if (id === 'toy_basket') {
        return toySims.basket.isResting();
      }
      return false;
    },
    isSimDepleted: (id) => {
      if (id === 'band_jam') {
        return !deps.isBandJamActive();
      }
      if (id === 'bubbles') {
        return toySims.bubbles.getActiveCount() === 0 && !deps.isHeldGimmick('bubbles');
      }
      if (id === 'thermal') {
        return !toySims.aerial.isThermalActive();
      }
      if (id === 'flower_ring') {
        return !toySims.flowerRing.active && !deps.isHeldGimmick('flower_ring');
      }
      if (id === 'xylophone') {
        return !toySims.keepsakes.isXylophoneActive();
      }
      if (id === 'welcome_gift') {
        return toySims.keepsakes.welcomeGiftState === 'hidden';
      }
      if (id === 'snowball') {
        return !toySims.snowball.hasActiveSnow() && !deps.isHeldGimmick('snowball');
      }
      if (id === 'toy_basket') {
        return !toySims.basket.hasActiveToy();
      }
      return false;
    },
  };
}
