import * as THREE from 'three';
import { ToyBasketSim } from '../../src/core/sims/toyBasketSim.ts';
import { describe, expect, it, vi } from 'vitest';
import { handleMindPropPokeEvent } from '../../src/app/mindBridge.ts';
import { WorldHotspotController, type WorldHotspotHost } from '../../src/app/worldHotspots.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
import { LivingRoomController } from '../../src/core/gameplay/livingRoom.ts';
import { NestInteractionController } from '../../src/core/gameplay/nestInteractions.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';

function createHotspotHarness(opts?: {
  hitKind?: 'toy_basket' | 'record_player' | 'floor_mirror' | 'block_tower' | 'wind_mobile' | null;
  nestHit?: { kind: 'cushion' | 'ferns'; index: number } | null;
  bandJamActive?: boolean;
  audioMuted?: boolean;
  livingRoomVisible?: boolean;
}) {
  const profile = createInitialProfileForSpecies('rex_baby');
  profile.hatched = true;
  profile.bondXp = 220;
  profile.bondLevel = 2;
  const playArea = createDefaultPlaypen();
  const nestInteractions = new NestInteractionController();
  const livingRoomController = new LivingRoomController();

  const callDinosToBedtime = vi.fn<() => void>();
  const stopBandJamMusic = vi.fn<(playFinale: boolean) => void>();
  const activateGimmick = vi.fn<(id: string) => void>();
  const setFireflyActive = vi.fn<(active: boolean) => void>();
  const setFireflyTarget = vi.fn<(p: THREE.Vector3) => void>();
  const spawnBubble = vi.fn<() => void>();
  const throwBall = vi.fn<(pos: THREE.Vector3, vel: THREE.Vector3) => void>();
  const triggerSurpriseEmote = vi.fn<(kind: string) => void>();
  const startDirectedBeatActivity = vi.fn<() => boolean>(() => true);
  const showBondToast = vi.fn<(msg: string) => void>();

  const slot = {
    speciesId: 'rex_baby' as const,
    brain: {
      state: 'IDLE' as string,
      x: 0.8,
      z: 0.4,
      currentSurfaceId: null as string | null,
      profile,
      isHatchedAndReady: () => true,
      isFlyingState: () => false,
      getMindDecisionTrace: () => ({ chosenId: null as string | null }),
      sootheSleepingInNest: vi.fn<() => void>(),
      toggleNap: vi.fn<() => void>(),
      reactToNestInteraction: vi.fn<() => void>(),
      showStampHintBubble: vi.fn<() => void>(),
      triggerSurpriseEmote,
      celebrateHop: vi.fn<() => void>(),
      triggerStompDance: vi.fn<() => void>(),
      hopToSurface: vi.fn<() => boolean>(() => true),
      beckonTo: vi.fn<() => void>(),
      startDirectedBeatActivity,
    },
  };

  let clockSec = 10;
  const hitKind = opts?.hitKind ?? null;
  const nestHit = opts?.nestHit ?? null;
  const host = {
    world: {
      roomWorld: { playArea },
      eggNest: {
        hitTestHotspot: () => nestHit,
        getHotspotWorldPosition: (_kind: string, _idx: number, out: THREE.Vector3) => out.set(0, 0.1, 0),
      },
      nestInteractions,
      toys: {},
      toySims: {
        bubbles: { spawnBubble },
        aerial: { setFireflyActive, setFireflyTarget },
        fetchBall: { throwBall },
        basket: (() => {
          const b = new ToyBasketSim(() => 0.4);
          b.placeInLivingRoom(0);
          return b;
        })(),
      },
      particles: {
        burstSparkles: vi.fn<() => void>(),
        burstHearts: vi.fn<() => void>(),
        burstMusicalNotes: vi.fn<() => void>(),
        burstDustPuffs: vi.fn<() => void>(),
        spawnFireflyMote: vi.fn<() => void>(),
      },
      audio: {
        isMuted: () => Boolean(opts?.audioMuted),
        pushWorldSource: vi.fn<() => void>(),
        popWorldSource: vi.fn<() => void>(),
        world: {
          playNestTuckInLullaby: vi.fn<() => void>(),
          playNestFernRustle: vi.fn<() => void>(),
          playNestBlossomPop: vi.fn<() => void>(),
          playNestPondSplash: vi.fn<() => void>(),
          playNestAuroraChime: vi.fn<() => void>(),
          playNestKeepsakeChime: vi.fn<() => void>(),
          playLampSwitch: vi.fn<() => void>(),
          playWindowBreeze: vi.fn<() => void>(),
          playCushionSquish: vi.fn<() => void>(),
          playUiPop: vi.fn<() => void>(),
          playBasketRustle: vi.fn<() => void>(),
          playRoomClockChime: vi.fn<() => void>(),
          playCuckooChirp: vi.fn<() => void>(),
          playRecordNeedleDrop: vi.fn<() => void>(),
          playStarProjectorToggle: vi.fn<() => void>(),
          playCorkboardChime: vi.fn<() => void>(),
          playMirrorShimmer: vi.fn<() => void>(),
          playBlocksTumble: vi.fn<() => void>(),
          playBlocksRestack: vi.fn<() => void>(),
          playMobileChime: vi.fn<() => void>(),
        },
        toys: {
          playThrowWhoosh: vi.fn<() => void>(),
          playRubberDuckSqueak: vi.fn<() => void>(),
          playBalloonBoing: vi.fn<() => void>(),
          playJackBoxWindNote: vi.fn<() => void>(),
          playJackBoxPop: vi.fn<() => void>(),
          playPlushieCuddleChime: vi.fn<() => void>(),
        },
        band: {
          playNestToadstoolNote: vi.fn<() => void>(),
          playDesireChime: vi.fn<() => void>(),
        },
      },
      nestPos: { x: 0, y: 0, z: 0 },
      isWinterSeasonActive: () => false,
    },
    livingRoom: {
      livingRoomActor: {
        root: { visible: opts?.livingRoomVisible ?? true },
        hitTestHotspot: () =>
          hitKind ? { kind: hitKind, variant: 'left', worldPoint: new THREE.Vector3(1.2, 0.4, 0.2) } : null,
      },
      livingRoomController,
    },
    gimmicks: { activate: activateGimmick },
    pool: {
      brain: slot.brain,
      activeSlots: [slot],
      isPlaydateActive: () => false,
      getGimmickCtx: () => ({}),
      callDinosToBedtime,
      persistActiveRoster: vi.fn<() => void>(),
    },
    bandJam: {
      isActive: () => opts?.bandJamActive ?? false,
      stop: stopBandJamMusic,
    },
    session: {
      restoreDefaultLighting: vi.fn<() => void>(),
      syncLivingRoomHudState: vi.fn<() => void>(),
    },
    actions: {
      spawnBubbleFountain: vi.fn<() => void>(),
      showBondToast,
      updateHintForState: vi.fn<() => void>(),
      updateTabletHint: vi.fn<() => void>(),
    },
    nowSec: () => {
      clockSec += 5;
      return clockSec;
    },
  } as unknown as WorldHotspotHost;

  return {
    host,
    livingRoomController,
    controller: new WorldHotspotController(host),
    callDinosToBedtime,
    stopBandJamMusic,
    activateGimmick,
    setFireflyActive,
    setFireflyTarget,
    spawnBubble,
    throwBall,
    triggerSurpriseEmote,
    startDirectedBeatActivity,
    showBondToast,
  };
}

describe('WorldHotspotController (src/app/worldHotspots.ts)', () => {
  it('routes nest cushion taps to bedtime tuck-in and fern taps to firefly gimmick activation via eggNest.hitTestHotspot', () => {
    const ray = new THREE.Raycaster();
    const cushionHarness = createHotspotHarness({ nestHit: { kind: 'cushion', index: 0 } });
    expect(cushionHarness.controller.hitsNestCushionByRay(ray)).toBe(true);
    expect(cushionHarness.controller.tryInteractNestCushionByRay(ray)).toBe(true);
    expect(cushionHarness.callDinosToBedtime).toHaveBeenCalledTimes(1);

    const fernHarness = createHotspotHarness({ nestHit: { kind: 'ferns', index: 0 } });
    expect(fernHarness.controller.hitsNestCushionByRay(ray)).toBe(false);
    expect(fernHarness.controller.tryInteractNestByRay(ray)).toBe(true);
    expect(fernHarness.activateGimmick).toHaveBeenCalledWith('firefly', expect.anything());
    expect(fernHarness.setFireflyActive).toHaveBeenCalledWith(true);
    expect(fernHarness.setFireflyTarget).toHaveBeenCalledTimes(1);
  });

  it('cycles portable Toy Basket surprises (duck -> balloon -> jack_box -> plush) and stops Band Jam when record player starts', () => {
    const ray = new THREE.Raycaster();
    const basketHarness = createHotspotHarness({ hitKind: 'toy_basket' });
    expect(basketHarness.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(basketHarness.activateGimmick).toHaveBeenCalledWith('toy_basket', expect.anything(), {
      phase: 'active',
    });

    expect(basketHarness.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(basketHarness.activateGimmick).toHaveBeenCalledTimes(2);

    const recordHarness = createHotspotHarness({ hitKind: 'record_player', bandJamActive: true });
    expect(recordHarness.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(recordHarness.stopBandJamMusic).toHaveBeenCalledWith(false);
    expect(recordHarness.triggerSurpriseEmote).toHaveBeenCalledTimes(1);
  });

  it('handles floor mirror, block tower, wind mobile taps and autonomous DinoMind living-room prop pokes', () => {
    const ray = new THREE.Raycaster();
    const mirrorH = createHotspotHarness({ hitKind: 'floor_mirror' });
    expect(mirrorH.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(mirrorH.livingRoomController.mirrorShimmerTimer).toBeGreaterThan(1.0);
    expect(mirrorH.startDirectedBeatActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'mirror_self_discovery' }),
      expect.objectContaining({ kind: 'room_mirror' }),
      expect.anything(),
      true,
    );

    // Tapping a stacked block tower while a ground dino is ready wobbles it & summons the dino to tower_bash it!
    const blocksH = createHotspotHarness({ hitKind: 'block_tower' });
    expect(blocksH.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(blocksH.livingRoomController.blockTowerState).toBe('stacked');
    expect(blocksH.livingRoomController.blockWobbleTimer).toBeGreaterThan(0.5);
    expect(blocksH.startDirectedBeatActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'blocks_cheeky_topple' }),
      expect.objectContaining({ kind: 'room_blocks' }),
      expect.anything(),
      true,
    );
    // Once tumbled, tapping the scattered blocks spring-restacks them and summons a dino again!
    expect(blocksH.livingRoomController.knockDownBlocks(-0.4, 0.2)).toBe(true);
    expect(blocksH.livingRoomController.blockTowerState).toBe('tumbled');
    expect(blocksH.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(blocksH.livingRoomController.blockTowerState).toBe('restacking');
    expect(blocksH.startDirectedBeatActivity).toHaveBeenCalledTimes(2);

    const mobileH = createHotspotHarness({ hitKind: 'wind_mobile' });
    expect(mobileH.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(mobileH.livingRoomController.mobileSpinVel).toBeGreaterThan(2.5);

    // Autonomous DinoMind prop pokes through mindBridge (toy basket spawns 3 real bubbles; DJ starts track; blocks topple)
    const scratch = new THREE.Vector3();
    const mindH = createHotspotHarness({ bandJamActive: false });
    handleMindPropPokeEvent(
      {
        type: 'mind_prop_poke',
        action: 'poke_toy_basket',
        x: 1.68,
        y: 0.24,
        z: 0.42,
        fromX: 1.36,
        fromZ: 0.46,
        toPlayerX: 0,
        toPlayerZ: 1.5,
      },
      mindH.host,
      scratch,
    );
    expect(mindH.activateGimmick).toHaveBeenCalledWith('bubbles', expect.anything());
    expect(mindH.spawnBubble).toHaveBeenCalledTimes(3);
    expect(mindH.livingRoomController.basketWiggleTimer).toBeGreaterThan(0.5);

    handleMindPropPokeEvent(
      {
        type: 'mind_prop_poke',
        action: 'nudge_record_player',
        x: -1.46,
        y: 0.68,
        z: -1.86,
        fromX: -1.34,
        fromZ: -1.36,
        toPlayerX: 0,
        toPlayerZ: 1.5,
      },
      mindH.host,
      scratch,
    );
    expect(mindH.livingRoomController.recordTrack).not.toBe('off');

    handleMindPropPokeEvent(
      {
        type: 'mind_prop_poke',
        action: 'knock_blocks',
        x: -1.05,
        y: 0.24,
        z: 0.76,
        fromX: -0.73,
        fromZ: 0.72,
        toPlayerX: 0,
        toPlayerZ: 1.5,
      },
      mindH.host,
      scratch,
    );
    expect(mindH.livingRoomController.blockTowerState).toBe('tumbled');

    // Autonomous DJ must NOT override active Band Jam
    const bandH = createHotspotHarness({ bandJamActive: true });
    handleMindPropPokeEvent(
      {
        type: 'mind_prop_poke',
        action: 'nudge_record_player',
        x: -1.46,
        y: 0.68,
        z: -1.86,
        fromX: -1.34,
        fromZ: -1.36,
        toPlayerX: 0,
        toPlayerZ: 1.5,
      },
      bandH.host,
      scratch,
    );
    expect(bandH.livingRoomController.recordTrack).toBe('off');

    // Autonomous DJ must respect audio mute
    const mutedH = createHotspotHarness({ audioMuted: true });
    handleMindPropPokeEvent(
      {
        type: 'mind_prop_poke',
        action: 'nudge_record_player',
        x: -1.46,
        y: 0.68,
        z: -1.86,
        fromX: -1.34,
        fromZ: -1.36,
        toPlayerX: 0,
        toPlayerZ: 1.5,
      },
      mutedH.host,
      scratch,
    );
    expect(mutedH.livingRoomController.recordTrack).toBe('off');

    // Hidden 3D Living Room (AR / Photo Playroom) must block invisible prop pokes
    const hiddenH = createHotspotHarness({ livingRoomVisible: false });
    handleMindPropPokeEvent(
      {
        type: 'mind_prop_poke',
        action: 'poke_toy_basket',
        x: 1.68,
        y: 0.24,
        z: 0.42,
        fromX: 1.36,
        fromZ: 0.46,
        toPlayerX: 0,
        toPlayerZ: 1.5,
      },
      hiddenH.host,
      scratch,
    );
    expect(hiddenH.spawnBubble).not.toHaveBeenCalled();
  });
});
