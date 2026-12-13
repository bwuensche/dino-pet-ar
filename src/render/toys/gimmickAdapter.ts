/**
 * Production `GimmickRuntimeAdapter` bridging the pure-TS `GimmickCoordinator`
 * to Three.js (`ToyManager`), pure-TS world sims (`BubbleSim`, `SnowballSim`),
 * `PlaydateDirector`, scoped audio timers, and platform input/drag state.
 *
 * This module is the ONLY authorized teardown site for `ToyManager` prop dismissal
 * methods (enforced by CI in `tests/assetAndGuardrails.test.ts`), guaranteeing
 * zero forgotten cleanups across Desktop, Tablet/iOS, Photo Playroom, and Quest 3.
 */

import type { BubbleSim } from '../../core/sims/bubbleSim.ts';
import type {
  DismissReason,
  GimmickId,
  GimmickRuntimeAdapter,
} from '../../core/gameplay/gimmickCoordinator.ts';
import type { PlaydateDirector } from '../../core/gameplay/playdateDirector.ts';
import type { SnowballSim } from '../../core/sims/snowballSim.ts';
import type { ToyManager } from './toyManager.ts';

export interface ProductionGimmickAdapterDeps {
  readonly toys: ToyManager;
  readonly bubbleSim: BubbleSim;
  readonly snowballSim: SnowballSim;
  readonly playdateDirector: PlaydateDirector;
  readonly clearTugInputState: () => void;
  readonly clearHandPerchOffers: () => void;
  readonly stopBandJam: (playFinale: boolean) => void;
  readonly clearHeldInputIfMatches: (id: GimmickId) => void;
  readonly cancelScopedAudio: (id: GimmickId, reason: DismissReason) => void;
}

const noopTeardown = (): void => {
  // Instant/emote actions have no persistent 3D prop; PetBrain state teardown is handled by GimmickCoordinator.
};

/**
 * Exhaustively maps every `GimmickId` to its runtime teardown handler.
 * Adding a new `GimmickId` without wiring its teardown here is a TypeScript compile error!
 */
export function createProductionGimmickAdapter(deps: ProductionGimmickAdapterDeps): GimmickRuntimeAdapter {
  const { toys, bubbleSim, snowballSim, playdateDirector } = deps;

  const teardown: Record<GimmickId, (reason: DismissReason) => void> = {
    treat: () => {
      toys.consumeTreat();
    },
    fetch_ball: () => {
      toys.hideBall();
      playdateDirector.clearBallClaim();
    },
    firefly: () => {
      toys.setFireflyActive(false);
    },
    bubbles: () => {
      bubbleSim.clear();
    },
    tug_rope: () => {
      deps.clearTugInputState();
      toys.hideTugRope();
    },
    thermal: () => {
      toys.clearThermal();
    },
    sky_hoops: () => {
      toys.clearHoops();
    },
    amber_treasure: () => {
      toys.hideTreasure();
    },
    hand_perch: () => {
      deps.clearHandPerchOffers();
    },
    melon_bowling: () => {
      toys.clearMelonBowling();
    },
    flower_ring: () => {
      toys.clearFlowerRing();
    },
    snowball: () => {
      snowballSim.clearAll();
    },
    xylophone: () => {
      toys.clearXylophone();
    },
    welcome_gift: () => {
      toys.clearWelcomeGift();
    },
    band_jam: (reason) => {
      toys.hideTambourine();
      toys.hideBandInstruments();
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
    cancelScopedAudio: deps.cancelScopedAudio,
    clearHeldInputIfMatches: deps.clearHeldInputIfMatches,
  };
}
