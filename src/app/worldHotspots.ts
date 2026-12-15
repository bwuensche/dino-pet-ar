/**
 * World Hotspot Interaction Controller (`src/app/worldHotspots.ts`).
 *
 * Deep module owning Cozy Floor Nest interactive sanctuary hotspots (Bedtime Tuck-In/Wake-Up,
 * Firefly Ferns, Blossom Petals, Musical Toadstool Drums, Wishing Pond, Vine Lanterns, Stamp
 * Tablets, Keepsake Nook) AND 3D Living Room Easter-Egg hotspots (Lamp, Window, Plant, Cushions,
 * Portraits, Surprise Toy Basket, Cuckoo Clock, Record Player, Star Globe, Window Bench,
 * Corkboard, Floor Pouf) behind narrow `PlayroomRuntime` port slices.
 */

import * as THREE from 'three';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import {
  RECORD_TRACK_META,
  ROOM_TIME_OF_DAY_META,
  ROOM_TIME_OF_DAY_ORDER,
} from '../core/gameplay/livingRoom.ts';
import type { NestHotspotKind } from '../core/gameplay/nestInteractions.ts';
import { getBondProgress } from '../core/domain/bondProgression.ts';
import { getActivitySpecById } from '../core/mind/activityCatalog.ts';
import type { RoomInterest } from '../core/mind/types.ts';
import { clampToPlayArea } from '../core/navigation/roomGraph.ts';
import type {
  BandJamPort,
  CompanionPoolPort,
  LivingRoomPort,
  PlayroomActionsPort,
  SessionPort,
  WorldHotspotPort,
  WorldSubsystemsPort,
} from './playroomRuntime.ts';

export interface WorldHotspotHost {
  readonly world: Pick<
    WorldSubsystemsPort,
    | 'roomWorld'
    | 'eggNest'
    | 'nestInteractions'
    | 'toys'
    | 'toySims'
    | 'particles'
    | 'audio'
    | 'nestPos'
    | 'isWinterSeasonActive'
  >;
  readonly livingRoom: LivingRoomPort;
  readonly gimmicks: GimmickCoordinator;
  readonly pool: Pick<
    CompanionPoolPort,
    | 'brain'
    | 'activeSlots'
    | 'isPlaydateActive'
    | 'getGimmickCtx'
    | 'callDinosToBedtime'
    | 'persistActiveRoster'
  >;
  readonly bandJam: Pick<BandJamPort, 'isActive' | 'stop'>;
  readonly session: Pick<SessionPort, 'restoreDefaultLighting' | 'syncLivingRoomHudState'>;
  readonly actions: Pick<
    PlayroomActionsPort,
    'spawnBubbleFountain' | 'showBondToast' | 'updateHintForState' | 'updateTabletHint'
  >;
  readonly nowSec?: () => number;
}

const MIRROR_TAP_INTEREST_SCRATCH: RoomInterest = {
  id: 'room_mirror',
  kind: 'room_mirror',
  x: 2.0,
  y: 0.38,
  z: 0.86,
  approachX: 1.46,
  approachZ: 0.98,
  label: 'Storybook Mirror',
  salience: 1.0,
  surfaceId: null,
  hideoutId: null,
  roostId: null,
};

const BLOCKS_TAP_INTEREST_SCRATCH: RoomInterest = {
  id: 'room_blocks',
  kind: 'room_blocks',
  x: -1.05,
  y: 0.24,
  z: 0.76,
  approachX: -0.73,
  approachZ: 0.72,
  label: 'Wooden Block Tower',
  salience: 1.0,
  surfaceId: null,
  hideoutId: null,
  roostId: null,
};

const MOBILE_TAP_INTEREST_SCRATCH: RoomInterest = {
  id: 'room_mobile',
  kind: 'room_mobile',
  x: -1.34,
  y: 1.06,
  z: 0.1,
  approachX: -1.18,
  approachZ: 0.16,
  label: 'Starlight Wind-Chime Mobile',
  salience: 1.0,
  surfaceId: null,
  hideoutId: null,
  roostId: null,
};

export class WorldHotspotController implements WorldHotspotPort {
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchCarryPos = new THREE.Vector3();
  private readonly scratchVel = new THREE.Vector3();
  private basketSurpriseToggle = 0;

  constructor(private readonly host: WorldHotspotHost) {}

  private getNowSec(): number {
    return this.host.nowSec ? this.host.nowSec() : performance.now() * 0.001;
  }

  public activateNestHotspot(kind: NestHotspotKind, index: number): boolean {
    const { host, scratchPos, scratchCarryPos } = this;
    const { world, gimmicks, pool, actions } = host;
    const leadBrain = pool.brain;
    const activeSlots = pool.activeSlots;
    const playArea = world.roomWorld.playArea;

    let bestLevel = leadBrain.profile.bondLevel;
    let bestKeepsake = getBondProgress(leadBrain.profile).keepsakeTier;
    for (let i = 0; i < activeSlots.length; i++) {
      const sp = activeSlots[i].brain.profile;
      if (!sp.hatched) continue;
      const prog = getBondProgress(sp);
      if (prog.level > bestLevel) bestLevel = prog.level;
      if (prog.keepsakeTier > bestKeepsake) bestKeepsake = prog.keepsakeTier;
    }

    const outcome = world.nestInteractions.handleHotspotTap(kind, index, {
      hatched: leadBrain.profile.hatched || pool.isPlaydateActive(),
      bondLevel: bestLevel,
      keepsakeCount: bestKeepsake,
      stampsToday: leadBrain.profile.bondV3?.stampsToday ?? [],
      dinoState: leadBrain.state,
      dinoDistToNestM: Math.hypot(leadBrain.x - world.nestPos.x, leadBrain.z - world.nestPos.z),
      nowSec: this.getNowSec(),
    });
    if (!outcome) return false;

    world.eggNest.getHotspotWorldPosition(kind, index, scratchPos);

    world.audio.pushWorldSource(scratchPos.x, scratchPos.y, scratchPos.z, false);
    try {
      switch (outcome.type) {
        case 'tuck_in_call':
          world.audio.world.playNestTuckInLullaby(false);
          world.particles.burstSparkles(scratchPos, [0xffe37d, 0xa8e6cf, 0xffffff], 14);
          pool.callDinosToBedtime();
          actions.showBondToast('🌙 Cozy bedtime! Calling your buddy to the nest...', 2400, {
            iconText: '🌙 🪺 zZz',
          });
          break;

        case 'tuck_in_soothe':
          world.audio.world.playNestTuckInLullaby(false);
          world.particles.burstHearts(scratchPos, 5);
          for (let i = 0; i < activeSlots.length; i++) {
            activeSlots[i].brain.sootheSleepingInNest();
          }
          actions.showBondToast('💛 Sweet dreams! Tap the nest again to wake up.', 2200, {
            iconText: '💛 🌙 zZz',
          });
          break;

        case 'wake_up_call':
          world.audio.world.playNestTuckInLullaby(true);
          world.particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
          for (let i = 0; i < activeSlots.length; i++) {
            if (activeSlots[i].brain.state === 'SLEEPING') {
              activeSlots[i].brain.toggleNap(playArea);
            }
          }
          actions.showBondToast('☀️ Good morning! Big cozy stretch!', 2200, {
            iconText: '☀️ 🦖 ✨',
          });
          break;

        case 'fern_fireflies':
          world.audio.world.playNestFernRustle();
          for (let i = 0; i < 6; i++) {
            scratchCarryPos.set(
              scratchPos.x + (Math.random() - 0.5) * 0.16,
              scratchPos.y + 0.06 + Math.random() * 0.12,
              scratchPos.z + (Math.random() - 0.5) * 0.16,
            );
            world.particles.spawnFireflyMote(scratchCarryPos);
          }
          world.particles.burstSparkles(scratchPos, [0x8ce06c, 0xffe875, 0xffffff], 12);
          scratchCarryPos.set(scratchPos.x, scratchPos.y + 0.18, scratchPos.z);
          gimmicks.activate('firefly', pool.getGimmickCtx());
          world.toySims.aerial.setFireflyActive(true);
          world.toySims.aerial.setFireflyTarget(scratchCarryPos.x, scratchCarryPos.y, scratchCarryPos.z);
          break;

        case 'blossom_petals':
          world.audio.world.playNestBlossomPop();
          world.particles.burstSparkles(scratchPos, [0xff8a7a, 0xffe066, 0xffb3c6, 0xffffff], 18);
          if (outcome.triggerSniffSneeze) {
            leadBrain.reactToNestInteraction('blossom_sneeze', playArea);
          }
          break;

        case 'mushroom_note':
          world.audio.band.playNestToadstoolNote(outcome.freqHz);
          world.particles.burstMusicalNotes(scratchPos, 4, true);
          world.particles.burstSparkles(
            scratchPos,
            outcome.index % 2 === 0 ? [0x5eead4, 0xd8fff9] : [0xc084fc, 0xf0e0ff],
            8,
          );
          if (outcome.melodyDance) {
            for (let i = 0; i < activeSlots.length; i++) {
              activeSlots[i].brain.reactToNestInteraction('melody', playArea);
            }
          }
          break;

        case 'pond_wish':
          world.audio.world.playNestPondSplash();
          world.particles.burstSparkles(scratchPos, [0x67e8f9, 0x5eead4, 0xffffff], 16);
          if (outcome.spawnWishingBubble) {
            actions.spawnBubbleFountain(
              scratchPos.x,
              scratchPos.y + 0.08,
              scratchPos.z,
              2,
              0,
              0.22,
              0,
              false,
            );
          }
          leadBrain.reactToNestInteraction('pond_peek', playArea);
          break;

        case 'aurora_chime':
          world.audio.world.playNestAuroraChime();
          world.particles.burstSparkles(scratchPos, [0x67e8f9, 0xc084fc, 0xfde047, 0xf9a8d4], 22);
          world.particles.burstMusicalNotes(scratchPos, 5, true);
          break;

        case 'stamp_tap':
          world.audio.world.playNestKeepsakeChime();
          world.particles.burstSparkles(
            scratchPos,
            outcome.alreadyEarned ? [0xffe066, 0xffb703] : [0x62d9cb, 0xffffff],
            10,
          );
          if (!outcome.alreadyEarned) {
            leadBrain.showStampHintBubble(outcome.pillar);
          }
          break;

        case 'keepsake_chime':
          world.audio.world.playNestKeepsakeChime();
          world.particles.burstGoldenHearts(scratchPos, 6);
          world.particles.burstSparkles(scratchPos, [0xffe066, 0x67e8f9, 0xf472b6], 14);
          actions.showBondToast(
            `✨ Keepsake Treasure Nook — ${outcome.visibleCharms} sculpted charm${outcome.visibleCharms === 1 ? '' : 's'}!`,
            2400,
            {
              tone: 'celebration',
              iconText: `✨ 🪺 ${'💎'.repeat(Math.min(3, Math.max(1, outcome.visibleCharms)))}`,
            },
          );
          break;
      }
    } finally {
      world.audio.popWorldSource();
    }

    pool.persistActiveRoster();
    actions.updateHintForState();
    actions.updateTabletHint();
    return true;
  }

  public hitsNestCushionByRay(ray: THREE.Raycaster): boolean {
    const hit = this.host.world.eggNest.hitTestHotspot(ray);
    return hit?.kind === 'cushion';
  }

  public tryInteractNestCushionByRay(ray: THREE.Raycaster): boolean {
    if (!this.hitsNestCushionByRay(ray)) return false;
    return this.activateNestHotspot('cushion', 0);
  }

  public tryInteractNestByRay(ray: THREE.Raycaster): boolean {
    const hit = this.host.world.eggNest.hitTestHotspot(ray);
    if (!hit) return false;
    return this.activateNestHotspot(hit.kind, hit.index);
  }

  private canAnyGroundDinoStartBlockTopple(): boolean {
    const { pool } = this.host;
    const check = (b: typeof pool.brain): boolean => {
      if (!b.isHatchedAndReady() || typeof b.startDirectedBeatActivity !== 'function') return false;
      if (b.isFlyingState?.() || Boolean(b.currentSurfaceId)) return false;
      return (
        b.state === 'IDLE' ||
        b.state === 'WANDER' ||
        b.state === 'AUTONOMOUS_BEAT' ||
        b.state === 'APPROACH_PLAYER' ||
        b.state === 'HAPPY_HOP' ||
        b.state === 'SURPRISE_EMOTE'
      );
    };
    if (check(pool.brain)) return true;
    for (let i = 0; i < pool.activeSlots.length; i++) {
      if (check(pool.activeSlots[i].brain)) return true;
    }
    return false;
  }

  private startBlockToppleOnBestDino(): boolean {
    const { world, pool } = this.host;
    const blocksSpec = getActivitySpecById('blocks_cheeky_topple');
    if (!blocksSpec) return false;
    const area = world.roomWorld.playArea;
    const spot = clampToPlayArea(area, -0.73, 0.72);
    BLOCKS_TAP_INTEREST_SCRATCH.y = area.floorY + 0.24;
    BLOCKS_TAP_INTEREST_SCRATCH.approachX = spot.x;
    BLOCKS_TAP_INTEREST_SCRATCH.approachZ = spot.z;

    const leadBrain = pool.brain;
    if (
      leadBrain.isHatchedAndReady() &&
      typeof leadBrain.startDirectedBeatActivity === 'function' &&
      leadBrain.startDirectedBeatActivity(blocksSpec, BLOCKS_TAP_INTEREST_SCRATCH, area, true)
    ) {
      return true;
    }
    for (let i = 0; i < pool.activeSlots.length; i++) {
      const b = pool.activeSlots[i].brain;
      if (b === leadBrain || !b.isHatchedAndReady()) continue;
      if (
        typeof b.startDirectedBeatActivity === 'function' &&
        b.startDirectedBeatActivity(blocksSpec, BLOCKS_TAP_INTEREST_SCRATCH, area, true)
      ) {
        return true;
      }
    }
    return false;
  }

  private hasDinoAlreadyHeadingToBlocks(): boolean {
    const slots = this.host.pool.activeSlots;
    for (let i = 0; i < slots.length; i++) {
      const b = slots[i].brain;
      if (b.state === 'AUTONOMOUS_BEAT' && b.getMindDecisionTrace?.().chosenId === 'blocks_cheeky_topple') {
        return true;
      }
    }
    const lead = this.host.pool.brain;
    return (
      lead.state === 'AUTONOMOUS_BEAT' && lead.getMindDecisionTrace?.().chosenId === 'blocks_cheeky_topple'
    );
  }

  public tryInteractLivingRoomByRay(ray: THREE.Raycaster): boolean {
    const { host, scratchPos, scratchVel } = this;
    const { world, livingRoom, gimmicks, pool, bandJam, session, actions } = host;

    if (!livingRoom.livingRoomActor.root.visible) return false;
    const hit = livingRoom.livingRoomActor.hitTestHotspot(ray);
    if (!hit) return false;

    const shouldInviteDinoToTopple =
      hit.kind === 'block_tower' &&
      livingRoom.livingRoomController.blockTowerState === 'stacked' &&
      !this.hasDinoAlreadyHeadingToBlocks() &&
      this.canAnyGroundDinoStartBlockTopple();

    const outcome = livingRoom.livingRoomController.handleHotspotTap(hit.kind, hit.variant, {
      nowSec: this.getNowSec(),
      winter: world.isWinterSeasonActive(),
      inviteDinoToTopple: shouldInviteDinoToTopple,
    });
    if (!outcome) return false;

    const leadBrain = pool.brain;
    const activeSlots = pool.activeSlots;
    const wp = hit.worldPoint;

    switch (outcome.type) {
      case 'lamp_toggled': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playLampSwitch(outcome.lampOn);
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(
          hit.worldPoint,
          outcome.lampOn ? [0xffdf8a, 0xffb347, 0xffffff] : [0x8ea4d8, 0xdce6ff],
          14,
        );
        session.restoreDefaultLighting(false, false);
        if (outcome.suggestCozySleep) {
          actions.showBondToast('🌙 Cozy night-light dimmed — sleepy dino time!', 2200, {
            tone: 'info',
            iconText: '🌙 💡 💤',
          });
          for (let i = 0; i < activeSlots.length; i++) {
            activeSlots[i].brain.triggerSurpriseEmote('playful_bow');
          }
        }
        return true;
      }
      case 'window_breeze': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playWindowBreeze(outcome.winter);
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(
          hit.worldPoint,
          outcome.winter ? [0xe8f6ff, 0xa5d8ff, 0xffffff] : [0xfff4c2, 0x99e2b4, 0xffffff],
          16,
        );
        for (let i = 0; i < activeSlots.length; i++) {
          activeSlots[i].brain.triggerSurpriseEmote('wave_hello');
        }
        return true;
      }
      case 'plant_rustle': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playNestFernRustle();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0x74c67a, 0xb7e48a, 0xffe066], 14);
        return true;
      }
      case 'cushion_squish': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playCushionSquish();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstHearts(hit.worldPoint, 4);
        return true;
      }
      case 'portrait_sparkle': {
        world.audio.world.playUiPop(1.22);
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.band.playDesireChime();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0xffe066, 0x62d9cb, 0xff9a8b], 16);
        if (leadBrain.isHatchedAndReady()) {
          leadBrain.celebrateHop(false);
        }
        return true;
      }
      case 'basket_rustle': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playBasketRustle();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0x62d9cb, 0xf59e0b, 0xff8577], 16);
        if (leadBrain.isHatchedAndReady()) {
          this.basketSurpriseToggle = (this.basketSurpriseToggle + 1) % 2;
          if (this.basketSurpriseToggle === 1) {
            gimmicks.activate('bubbles', pool.getGimmickCtx());
            for (let b = 0; b < 3; b++) {
              world.toySims.bubbles.spawnBubble(
                1.68 - b * 0.06,
                0.34 + b * 0.05,
                0.42 - b * 0.06,
                -0.48 - b * 0.08,
                0.36 + b * 0.06,
                -0.22 + (b - 1) * 0.14,
                b === 1 ? 'giant' : 'medium',
                null,
              );
            }
            actions.showBondToast('🧺 Surprise bubbles popped out of the toy basket!', 2200, {
              tone: 'info',
              iconText: '🧺 🫧 ✨',
            });
          } else {
            gimmicks.activate('fetch_ball', pool.getGimmickCtx(), { phase: 'active' });
            scratchPos.set(1.66, 0.36, 0.4);
            scratchVel.set(-1.35, 1.85, -0.58);
            world.toySims.fetchBall.throwBall(
              scratchPos.x,
              scratchPos.y,
              scratchPos.z,
              scratchVel.x,
              scratchVel.y,
              scratchVel.z,
            );
            world.audio.pushWorldSource(1.66, 0.36, 0.4, false);
            try {
              world.audio.toys.playThrowWhoosh();
            } finally {
              world.audio.popWorldSource();
            }
            actions.showBondToast('🧺 Surprise fetch ball bounced out of the basket!', 2200, {
              tone: 'info',
              iconText: '🧺 🎾 ✨',
            });
          }
        }
        return true;
      }
      case 'clock_cycle_time': {
        const meta = ROOM_TIME_OF_DAY_META[outcome.nextTimeOfDay];
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playRoomClockChime(ROOM_TIME_OF_DAY_ORDER.indexOf(outcome.nextTimeOfDay));
          world.audio.world.playCuckooChirp();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0xffe066, 0xf6c453, 0xffffff], 16);
        session.restoreDefaultLighting(false, false);
        session.syncLivingRoomHudState();
        for (let i = 0; i < activeSlots.length; i++) {
          if (activeSlots[i].brain.isHatchedAndReady()) {
            activeSlots[i].brain.triggerSurpriseEmote('wave_hello');
          }
        }
        actions.showBondToast(meta.toastText, 2400, { tone: 'info', iconText: meta.toastIconText });
        return true;
      }
      case 'record_player_cycled': {
        const meta = RECORD_TRACK_META[outcome.track];
        if (outcome.playing && bandJam.isActive()) {
          bandJam.stop(false);
        }
        world.audio.pushWorldSource(-1.46, 0.62, -1.88, false);
        try {
          world.audio.world.playRecordNeedleDrop(outcome.playing);
        } finally {
          world.audio.popWorldSource();
        }
        scratchPos.set(-1.46, 0.72, -1.88);
        if (outcome.playing) {
          world.particles.burstMusicalNotes(scratchPos, 6, true);
        } else {
          world.particles.burstSparkles(scratchPos, [0xffe066, 0xd8c3a5], 10);
        }
        for (let i = 0; i < activeSlots.length; i++) {
          const sBrain = activeSlots[i].brain;
          if (!sBrain.isHatchedAndReady()) continue;
          if (outcome.vibe === 'dance') {
            if (activeSlots[i].speciesId === 'brachio_baby') {
              sBrain.triggerStompDance();
            } else {
              sBrain.triggerSurpriseEmote(i % 2 === 0 ? 'silly_wiggle' : 'tail_chase');
            }
          } else if (outcome.vibe === 'lullaby') {
            sBrain.triggerSurpriseEmote('playful_bow');
          }
        }
        actions.showBondToast(meta.toastText, 2400, { tone: 'info', iconText: meta.toastIconText });
        return true;
      }
      case 'star_globe_toggled': {
        world.audio.pushWorldSource(1.6, 1.1, -1.94, false);
        try {
          world.audio.world.playStarProjectorToggle(outcome.projectorOn);
        } finally {
          world.audio.popWorldSource();
        }
        scratchPos.set(1.6, 1.15, -1.94);
        world.particles.burstSparkles(
          scratchPos,
          outcome.projectorOn ? [0xffe57f, 0x8be9fd, 0xc3a6ff, 0xffffff] : [0x7b8ec4, 0xdbe6ff],
          outcome.projectorOn ? 22 : 12,
        );
        if (outcome.projectorOn) {
          for (let i = 0; i < activeSlots.length; i++) {
            const sBrain = activeSlots[i].brain;
            if (!sBrain.isHatchedAndReady()) continue;
            if (activeSlots[i].speciesId === 'brachio_baby') {
              sBrain.triggerStompDance();
            } else if (activeSlots[i].speciesId === 'ptero_mini') {
              sBrain.triggerSurpriseEmote('wave_hello');
            } else {
              sBrain.celebrateHop(false);
            }
          }
          actions.showBondToast('✨ Starlight Globe on — drifting dino constellations!', 2400, {
            tone: 'info',
            iconText: '✨ 🌌 ⭐',
          });
        } else {
          actions.showBondToast('🌙 Starlight Globe paused', 1900, {
            tone: 'info',
            iconText: '🌙 ✨',
          });
        }
        return true;
      }
      case 'window_bench_hop': {
        world.audio.pushWorldSource(-1.94, 0.44, -0.35, false);
        try {
          world.audio.world.playCushionSquish();
        } finally {
          world.audio.popWorldSource();
        }
        scratchPos.set(-1.94, 0.48, -0.35);
        world.particles.burstSparkles(scratchPos, [0xfff2b2, 0xffe066, 0x99e2b4], 16);
        if (leadBrain.isHatchedAndReady()) {
          leadBrain.hopToSurface(world.roomWorld.playArea, 'mock_window_bench', { x: -1.94, z: -0.26 });
          actions.showBondToast('☀️ Hopping up to sunbathe on the window bench!', 2300, {
            tone: 'info',
            iconText: '☀️ 🛋️ ✨',
          });
        }
        return true;
      }
      case 'corkboard_chime': {
        const earned = leadBrain.profile.bondV3?.stampsToday?.length ?? 0;
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playCorkboardChime(earned);
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0xffd24c, 0x62d9cb, 0xff9a8b, 0xffffff], 18);
        if (leadBrain.isHatchedAndReady()) {
          leadBrain.celebrateHop(false);
        }
        actions.showBondToast(
          earned > 0
            ? `⭐ Dino Art Board — ${earned}/5 Golden Stamps shining today!`
            : '⭐ Dino Art Board — earn Golden Stamps to light up the stars!',
          2400,
          { tone: 'info', iconText: '⭐ 🖼️ ✨' },
        );
        return true;
      }
      case 'floor_pouf_squish': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playCushionSquish();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstHearts(hit.worldPoint, 5);
        if (leadBrain.isHatchedAndReady()) {
          leadBrain.triggerSurpriseEmote('silly_wiggle');
        }
        return true;
      }
      case 'mirror_shimmer': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playMirrorShimmer();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0xfff5cc, 0xa5e8ff, 0xffffff], 16);
        if (leadBrain.isHatchedAndReady()) {
          const mirrorSpec = getActivitySpecById('mirror_self_discovery');
          const area = world.roomWorld.playArea;
          const spot = clampToPlayArea(area, 1.46, 0.98);
          MIRROR_TAP_INTEREST_SCRATCH.y = area.floorY + 0.38;
          MIRROR_TAP_INTEREST_SCRATCH.approachX = spot.x;
          MIRROR_TAP_INTEREST_SCRATCH.approachZ = spot.z;
          const startedMirror =
            mirrorSpec !== null &&
            typeof leadBrain.startDirectedBeatActivity === 'function' &&
            leadBrain.startDirectedBeatActivity(mirrorSpec, MIRROR_TAP_INTEREST_SCRATCH, area, true);
          if (!startedMirror) {
            leadBrain.beckonTo(area, spot.x, spot.z);
          }
        }
        actions.showBondToast('🪞 Storybook Mirror — who is that cute dino?!', 2200, {
          tone: 'info',
          iconText: '🪞 ✨ 🦖',
        });
        return true;
      }
      case 'blocks_wobble_invite': {
        const started = this.startBlockToppleOnBestDino();
        if (!started && livingRoom.livingRoomController.knockDownBlocks(0.65, 0.35)) {
          world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
          try {
            world.audio.world.playBlocksTumble();
          } finally {
            world.audio.popWorldSource();
          }
          world.particles.burstDustPuffs(hit.worldPoint, 8);
          world.particles.burstSparkles(hit.worldPoint, [0xf59e0b, 0x62d9cb, 0xff8577], 12);
          actions.showBondToast('🧱 Timber! Tap blocks to stack them!', 2300, {
            tone: 'info',
            iconText: '🧱 💥 ✨',
          });
          return true;
        }
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playUiPop(0.88);
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0xffe066, 0xf59e0b, 0x62d9cb], 12);
        actions.showBondToast('🧱 Watch out — here comes your dino to bash the tower!', 2300, {
          tone: 'info',
          iconText: '🧱 👀 🦖',
        });
        return true;
      }
      case 'blocks_knocked': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playBlocksTumble();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstDustPuffs(hit.worldPoint, 8);
        world.particles.burstSparkles(hit.worldPoint, [0xf59e0b, 0x62d9cb, 0xff8577], 12);
        for (let i = 0; i < activeSlots.length; i++) {
          if (activeSlots[i].brain.isHatchedAndReady()) {
            activeSlots[i].brain.celebrateHop(false);
          }
        }
        actions.showBondToast('🧱 Timber! Tap blocks to stack them!', 2300, {
          tone: 'info',
          iconText: '🧱 💥 ✨',
        });
        return true;
      }
      case 'blocks_restacked': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playBlocksRestack();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0xffe066, 0x62d9cb, 0xff9a8b, 0xffffff], 18);
        // Invite the best available ground dino to sneak over and bash the freshly stacked tower!
        this.startBlockToppleOnBestDino();
        actions.showBondToast('🧱✨ All stacked — watch out, dinos!', 2200, {
          tone: 'info',
          iconText: '🧱 ✨ 🦖',
        });
        return true;
      }
      case 'mobile_spun': {
        world.audio.pushWorldSource(wp.x, wp.y, wp.z, false);
        try {
          world.audio.world.playMobileChime();
        } finally {
          world.audio.popWorldSource();
        }
        world.particles.burstSparkles(hit.worldPoint, [0xffe066, 0x8be9fd, 0xff9a8b, 0xffffff], 18);
        world.particles.burstMusicalNotes(hit.worldPoint, 4, true);
        if (leadBrain.isHatchedAndReady()) {
          const mobileSpec = getActivitySpecById('mobile_chime_play');
          const area = world.roomWorld.playArea;
          const spot = clampToPlayArea(area, -1.18, 0.16);
          MOBILE_TAP_INTEREST_SCRATCH.y = area.floorY + 1.06;
          MOBILE_TAP_INTEREST_SCRATCH.approachX = spot.x;
          MOBILE_TAP_INTEREST_SCRATCH.approachZ = spot.z;
          const startedMobile =
            mobileSpec !== null &&
            typeof leadBrain.startDirectedBeatActivity === 'function' &&
            leadBrain.startDirectedBeatActivity(mobileSpec, MOBILE_TAP_INTEREST_SCRATCH, area, true);
          if (!startedMobile) {
            leadBrain.triggerSurpriseEmote('wave_hello');
          }
        }
        actions.showBondToast('🎐 Starlight Wind-Chime Mobile spinning!', 2200, {
          tone: 'info',
          iconText: '🎐 ✨ ♪',
        });
        return true;
      }
    }
  }
}
