import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { WorldHotspotController, type WorldHotspotHost } from '../../src/app/worldHotspots.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
import { LivingRoomController } from '../../src/core/gameplay/livingRoom.ts';
import { NestInteractionController } from '../../src/core/gameplay/nestInteractions.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';

function createHotspotHarness(opts?: {
  hitKind?: 'toy_basket' | 'record_player' | null;
  nestHit?: { kind: 'cushion' | 'ferns'; index: number } | null;
  bandJamActive?: boolean;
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
  const showBondToast = vi.fn<(msg: string) => void>();

  const slot = {
    speciesId: 'rex_baby' as const,
    brain: {
      state: 'IDLE' as const,
      x: 0.8,
      z: 0.4,
      profile,
      isHatchedAndReady: () => true,
      sootheSleepingInNest: vi.fn<() => void>(),
      toggleNap: vi.fn<() => void>(),
      reactToNestInteraction: vi.fn<() => void>(),
      showStampHintBubble: vi.fn<() => void>(),
      triggerSurpriseEmote,
      celebrateHop: vi.fn<() => void>(),
      triggerStompDance: vi.fn<() => void>(),
      hopToSurface: vi.fn<() => boolean>(() => true),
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
      },
      particles: {
        burstSparkles: vi.fn<() => void>(),
        burstHearts: vi.fn<() => void>(),
        burstMusicalNotes: vi.fn<() => void>(),
        spawnFireflyMote: vi.fn<() => void>(),
      },
      audio: {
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
        },
        toys: {
          playThrowWhoosh: vi.fn<() => void>(),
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
        root: { visible: true },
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
    controller: new WorldHotspotController(host),
    callDinosToBedtime,
    stopBandJamMusic,
    activateGimmick,
    setFireflyActive,
    setFireflyTarget,
    spawnBubble,
    throwBall,
    triggerSurpriseEmote,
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

  it('alternates living-room basket surprises (bubbles -> ball) and stops Band Jam when record player starts', () => {
    const ray = new THREE.Raycaster();
    const basketHarness = createHotspotHarness({ hitKind: 'toy_basket' });
    expect(basketHarness.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(basketHarness.activateGimmick).toHaveBeenCalledWith('bubbles', expect.anything());
    expect(basketHarness.spawnBubble).toHaveBeenCalledTimes(3);

    expect(basketHarness.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(basketHarness.activateGimmick).toHaveBeenCalledWith('fetch_ball', expect.anything(), {
      phase: 'active',
    });
    expect(basketHarness.throwBall).toHaveBeenCalledTimes(1);

    const recordHarness = createHotspotHarness({ hitKind: 'record_player', bandJamActive: true });
    expect(recordHarness.controller.tryInteractLivingRoomByRay(ray)).toBe(true);
    expect(recordHarness.stopBandJamMusic).toHaveBeenCalledWith(false);
    expect(recordHarness.triggerSurpriseEmote).toHaveBeenCalledTimes(1);
  });
});
