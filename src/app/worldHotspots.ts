/**
 * World Hotspot Interaction Controller (`src/app/worldHotspots.ts`).
 *
 * Deep module owning Cozy Floor Nest interactive sanctuary hotspots (Bedtime Tuck-In/Wake-Up,
 * Firefly Ferns, Blossom Petals, Musical Toadstool Drums, Wishing Pond, Vine Lanterns, Stamp
 * Tablets, Keepsake Nook) AND 3D Living Room Easter-Egg hotspots (Lamp, Window, Plant, Cushions,
 * Portraits, Surprise Toy Basket, Cuckoo Clock, Record Player, Star Globe, Window Bench,
 * Corkboard, Floor Pouf) behind an injected `WorldHotspotHost` seam.
 */

import * as THREE from 'three';
import type { PlayroomToySims } from '../core/sims/playroomToysSim.ts';
import type { GimmickCoordinator, GimmickTransitionContext } from '../core/gameplay/gimmickCoordinator.ts';
import type { CelebrationToastOptions } from '../core/hud/kidMenu.ts';
import {
  RECORD_TRACK_META,
  ROOM_TIME_OF_DAY_META,
  ROOM_TIME_OF_DAY_ORDER,
  type LivingRoomController,
} from '../core/gameplay/livingRoom.ts';
import type { NestHotspotKind } from '../core/gameplay/nestInteractions.ts';
import type { PetBrain } from '../core/brain/petBrain.ts';
import { getBondProgress } from '../core/domain/petState.ts';
import type { RoomPlayArea } from '../core/navigation/roomGraph.ts';
import type { SpeciesId } from '../core/domain/species.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import type { EggNestActor } from '../render/scene/eggNestActor.ts';
import type { LivingRoomActor } from '../render/scene/livingRoomActor.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';
import type { ToyManager } from '../render/toys/toyManager.ts';

export interface HotspotCompanionSlot {
  readonly speciesId: SpeciesId;
  readonly brain: Pick<
    PetBrain,
    | 'state'
    | 'x'
    | 'z'
    | 'profile'
    | 'isHatchedAndReady'
    | 'sootheSleepingInNest'
    | 'toggleNap'
    | 'reactToNestInteraction'
    | 'showStampHintBubble'
    | 'triggerSurpriseEmote'
    | 'celebrateHop'
    | 'triggerStompDance'
    | 'hopToSurface'
  >;
}

export interface WorldHotspotHost {
  readonly audio: AudioEngine;
  readonly particles: ParticlePool;
  readonly eggNest: EggNestActor;
  readonly livingRoomActor: Pick<LivingRoomActor, 'root' | 'hitTestHotspot'>;
  readonly livingRoomController: LivingRoomController;
  readonly toys: ToyManager;
  readonly toySims: PlayroomToySims;
  readonly gimmicks: GimmickCoordinator;
  readonly nestPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly getLeadBrain: () => HotspotCompanionSlot['brain'];
  readonly getActiveSlots: () => readonly HotspotCompanionSlot[];
  readonly getRoomPlayArea: () => RoomPlayArea;
  readonly isPlaydateActive: () => boolean;
  readonly isWinterSeasonActive: () => boolean;
  readonly isBandJamMusicActive: () => boolean;
  readonly stopBandJamMusic: (playFinale: boolean) => void;
  readonly getGimmickCtx: () => GimmickTransitionContext;
  readonly callDinosToBedtime: () => void;
  readonly spawnBubbleFountain: (
    x: number,
    y: number,
    z: number,
    count?: number,
    dirX?: number,
    dirY?: number,
    dirZ?: number,
    playSound?: boolean,
  ) => void;
  readonly restoreDefaultLighting: (snapImmediately: boolean, includeSky: boolean) => void;
  readonly syncLivingRoomHudState: () => void;
  readonly showBondToast: (msg: string, durationMs?: number, opts?: CelebrationToastOptions) => void;
  readonly persistActiveRoster: () => void;
  readonly refreshHints: () => void;
  readonly nowSec: () => number;
}

export class WorldHotspotController {
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchCarryPos = new THREE.Vector3();
  private readonly scratchVel = new THREE.Vector3();
  private basketSurpriseToggle = 0;

  constructor(private readonly host: WorldHotspotHost) {}

  public activateNestHotspot(kind: NestHotspotKind, index: number): boolean {
    const { host, scratchPos, scratchCarryPos } = this;
    const leadBrain = host.getLeadBrain();
    const activeSlots = host.getActiveSlots();
    const playArea = host.getRoomPlayArea();

    let bestLevel = leadBrain.profile.bondLevel;
    let bestKeepsake = getBondProgress(leadBrain.profile).keepsakeTier;
    for (let i = 0; i < activeSlots.length; i++) {
      const sp = activeSlots[i].brain.profile;
      if (!sp.hatched) continue;
      const prog = getBondProgress(sp);
      if (prog.level > bestLevel) bestLevel = prog.level;
      if (prog.keepsakeTier > bestKeepsake) bestKeepsake = prog.keepsakeTier;
    }

    const outcome = host.eggNest.interactions.handleHotspotTap(kind, index, {
      hatched: leadBrain.profile.hatched || host.isPlaydateActive(),
      bondLevel: bestLevel,
      keepsakeCount: bestKeepsake,
      stampsToday: leadBrain.profile.bondV3?.stampsToday ?? [],
      dinoState: leadBrain.state,
      dinoDistToNestM: Math.hypot(leadBrain.x - host.nestPos.x, leadBrain.z - host.nestPos.z),
      nowSec: host.nowSec(),
    });
    if (!outcome) return false;

    host.audio.unlock();
    host.eggNest.getHotspotWorldPosition(kind, index, scratchPos);

    host.audio.withWorldSource(scratchPos.x, scratchPos.y, scratchPos.z, false, () => {
      switch (outcome.type) {
        case 'tuck_in_call':
          host.audio.playNestTuckInLullaby(false);
          host.particles.burstSparkles(scratchPos, [0xffe37d, 0xa8e6cf, 0xffffff], 14);
          host.callDinosToBedtime();
          host.showBondToast('🌙 Cozy bedtime! Calling your buddy to the nest...', 2400, {
            iconText: '🌙 🪺 zZz',
          });
          break;

        case 'tuck_in_soothe':
          host.audio.playNestTuckInLullaby(false);
          host.particles.burstHearts(scratchPos, 5);
          for (let i = 0; i < activeSlots.length; i++) {
            activeSlots[i].brain.sootheSleepingInNest();
          }
          host.showBondToast('💛 Sweet dreams! Tap the nest again to wake up.', 2200, {
            iconText: '💛 🌙 zZz',
          });
          break;

        case 'wake_up_call':
          host.audio.playNestTuckInLullaby(true);
          host.particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
          for (let i = 0; i < activeSlots.length; i++) {
            if (activeSlots[i].brain.state === 'SLEEPING') {
              activeSlots[i].brain.toggleNap(playArea);
            }
          }
          host.showBondToast('☀️ Good morning! Big cozy stretch!', 2200, {
            iconText: '☀️ 🦖 ✨',
          });
          break;

        case 'fern_fireflies':
          host.audio.playNestFernRustle();
          for (let i = 0; i < 6; i++) {
            scratchCarryPos.set(
              scratchPos.x + (Math.random() - 0.5) * 0.16,
              scratchPos.y + 0.06 + Math.random() * 0.12,
              scratchPos.z + (Math.random() - 0.5) * 0.16,
            );
            host.particles.spawnFireflyMote(scratchCarryPos);
          }
          host.particles.burstSparkles(scratchPos, [0x8ce06c, 0xffe875, 0xffffff], 12);
          scratchCarryPos.set(scratchPos.x, scratchPos.y + 0.18, scratchPos.z);
          host.gimmicks.activate('firefly', host.getGimmickCtx());
          host.toys.setFireflyActive(true);
          host.toys.setFireflyTarget(scratchCarryPos);
          break;

        case 'blossom_petals':
          host.audio.playNestBlossomPop();
          host.particles.burstSparkles(scratchPos, [0xff8a7a, 0xffe066, 0xffb3c6, 0xffffff], 18);
          if (outcome.triggerSniffSneeze) {
            leadBrain.reactToNestInteraction('blossom_sneeze', playArea);
          }
          break;

        case 'mushroom_note':
          host.audio.playNestToadstoolNote(outcome.freqHz);
          host.particles.burstMusicalNotes(scratchPos, 4, true);
          host.particles.burstSparkles(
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
          host.audio.playNestPondSplash();
          host.particles.burstSparkles(scratchPos, [0x67e8f9, 0x5eead4, 0xffffff], 16);
          if (outcome.spawnWishingBubble) {
            host.spawnBubbleFountain(scratchPos.x, scratchPos.y + 0.08, scratchPos.z, 2, 0, 0.22, 0, false);
          }
          leadBrain.reactToNestInteraction('pond_peek', playArea);
          break;

        case 'aurora_chime':
          host.audio.playNestAuroraChime();
          host.particles.burstSparkles(scratchPos, [0x67e8f9, 0xc084fc, 0xfde047, 0xf9a8d4], 22);
          host.particles.burstMusicalNotes(scratchPos, 5, true);
          break;

        case 'stamp_tap':
          host.audio.playNestKeepsakeChime();
          host.particles.burstSparkles(
            scratchPos,
            outcome.alreadyEarned ? [0xffe066, 0xffb703] : [0x62d9cb, 0xffffff],
            10,
          );
          if (!outcome.alreadyEarned) {
            leadBrain.showStampHintBubble(outcome.pillar);
          }
          break;

        case 'keepsake_chime':
          host.audio.playNestKeepsakeChime();
          host.particles.burstGoldenHearts(scratchPos, 6);
          host.particles.burstSparkles(scratchPos, [0xffe066, 0x67e8f9, 0xf472b6], 14);
          host.showBondToast(
            `✨ Keepsake Treasure Nook — ${outcome.visibleCharms} sculpted charm${outcome.visibleCharms === 1 ? '' : 's'}!`,
            2400,
            {
              tone: 'celebration',
              iconText: `✨ 🪺 ${'💎'.repeat(Math.min(3, Math.max(1, outcome.visibleCharms)))}`,
            },
          );
          break;
      }
    });

    host.persistActiveRoster();
    host.refreshHints();
    return true;
  }

  public hitsNestCushionByRay(ray: THREE.Raycaster): boolean {
    const hotspotMeshes = this.host.eggNest.getInteractiveHotspotMeshes();
    if (hotspotMeshes.length === 0) return false;
    const hits = ray.intersectObjects(hotspotMeshes, false);
    if (hits.length === 0) return false;
    const ud = hits[0].object.userData as { nestHotspot?: NestHotspotKind };
    return ud.nestHotspot === 'cushion';
  }

  public tryInteractNestCushionByRay(ray: THREE.Raycaster): boolean {
    if (!this.hitsNestCushionByRay(ray)) return false;
    return this.activateNestHotspot('cushion', 0);
  }

  public tryInteractNestByRay(ray: THREE.Raycaster): boolean {
    const hotspotMeshes = this.host.eggNest.getInteractiveHotspotMeshes();
    if (hotspotMeshes.length === 0) return false;
    const hits = ray.intersectObjects(hotspotMeshes, false);
    if (hits.length === 0) return false;
    const ud = hits[0].object.userData as { nestHotspot?: NestHotspotKind; nestHotspotIndex?: number };
    if (!ud.nestHotspot) return false;
    return this.activateNestHotspot(ud.nestHotspot, ud.nestHotspotIndex ?? 0);
  }

  public tryInteractLivingRoomByRay(ray: THREE.Raycaster): boolean {
    const { host, scratchPos, scratchVel } = this;
    if (!host.livingRoomActor.root.visible) return false;
    const hit = host.livingRoomActor.hitTestHotspot(ray);
    if (!hit) return false;
    const outcome = host.livingRoomController.handleHotspotTap(hit.kind, hit.variant, {
      nowSec: host.nowSec(),
      winter: host.isWinterSeasonActive(),
    });
    if (!outcome) return false;

    const leadBrain = host.getLeadBrain();
    const activeSlots = host.getActiveSlots();
    host.audio.unlock();
    const wp = hit.worldPoint;

    switch (outcome.type) {
      case 'lamp_toggled': {
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () => host.audio.playLampSwitch(outcome.lampOn));
        host.particles.burstSparkles(
          hit.worldPoint,
          outcome.lampOn ? [0xffdf8a, 0xffb347, 0xffffff] : [0x8ea4d8, 0xdce6ff],
          14,
        );
        host.restoreDefaultLighting(false, false);
        if (outcome.suggestCozySleep) {
          host.showBondToast('🌙 Cozy night-light dimmed — sleepy dino time!', 2200, {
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
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () =>
          host.audio.playWindowBreeze(outcome.winter),
        );
        host.particles.burstSparkles(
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
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () => host.audio.playNestFernRustle());
        host.particles.burstSparkles(hit.worldPoint, [0x74c67a, 0xb7e48a, 0xffe066], 14);
        return true;
      }
      case 'cushion_squish': {
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () => host.audio.playCushionSquish());
        host.particles.burstHearts(hit.worldPoint, 4);
        return true;
      }
      case 'portrait_sparkle': {
        host.audio.playUiPop(1.22);
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () => host.audio.playDesireChime());
        host.particles.burstSparkles(hit.worldPoint, [0xffe066, 0x62d9cb, 0xff9a8b], 16);
        if (leadBrain.isHatchedAndReady()) {
          leadBrain.celebrateHop(false);
        }
        return true;
      }
      case 'basket_rustle': {
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () => host.audio.playBasketRustle());
        host.particles.burstSparkles(hit.worldPoint, [0x62d9cb, 0xf59e0b, 0xff8577], 16);
        if (leadBrain.isHatchedAndReady()) {
          this.basketSurpriseToggle = (this.basketSurpriseToggle + 1) % 2;
          if (this.basketSurpriseToggle === 1) {
            host.gimmicks.activate('bubbles', host.getGimmickCtx());
            for (let b = 0; b < 3; b++) {
              host.toySims.bubbles.spawnBubble(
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
            host.showBondToast('🧺 Surprise bubbles popped out of the toy basket!', 2200, {
              tone: 'info',
              iconText: '🧺 🫧 ✨',
            });
          } else {
            host.gimmicks.activate('fetch_ball', host.getGimmickCtx(), { phase: 'active' });
            scratchPos.set(1.66, 0.36, 0.4);
            scratchVel.set(-1.35, 1.85, -0.58);
            host.toys.throwBall(scratchPos, scratchVel);
            host.audio.withWorldSource(1.66, 0.36, 0.4, false, () => host.audio.playThrowWhoosh());
            host.showBondToast('🧺 Surprise fetch ball bounced out of the basket!', 2200, {
              tone: 'info',
              iconText: '🧺 🎾 ✨',
            });
          }
        }
        return true;
      }
      case 'clock_cycle_time': {
        const meta = ROOM_TIME_OF_DAY_META[outcome.nextTimeOfDay];
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () => {
          host.audio.playRoomClockChime(ROOM_TIME_OF_DAY_ORDER.indexOf(outcome.nextTimeOfDay));
          host.audio.playCuckooChirp();
        });
        host.particles.burstSparkles(hit.worldPoint, [0xffe066, 0xf6c453, 0xffffff], 16);
        host.restoreDefaultLighting(false, false);
        host.syncLivingRoomHudState();
        for (let i = 0; i < activeSlots.length; i++) {
          if (activeSlots[i].brain.isHatchedAndReady()) {
            activeSlots[i].brain.triggerSurpriseEmote('wave_hello');
          }
        }
        host.showBondToast(meta.toastText, 2400, { tone: 'info', iconText: meta.toastIconText });
        return true;
      }
      case 'record_player_cycled': {
        const meta = RECORD_TRACK_META[outcome.track];
        if (outcome.playing && host.isBandJamMusicActive()) {
          host.stopBandJamMusic(false);
        }
        host.audio.withWorldSource(-1.46, 0.62, -1.88, false, () =>
          host.audio.playRecordNeedleDrop(outcome.playing),
        );
        scratchPos.set(-1.46, 0.72, -1.88);
        if (outcome.playing) {
          host.particles.burstMusicalNotes(scratchPos, 6, true);
        } else {
          host.particles.burstSparkles(scratchPos, [0xffe066, 0xd8c3a5], 10);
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
        host.showBondToast(meta.toastText, 2400, { tone: 'info', iconText: meta.toastIconText });
        return true;
      }
      case 'star_globe_toggled': {
        host.audio.withWorldSource(1.6, 1.1, -1.94, false, () =>
          host.audio.playStarProjectorToggle(outcome.projectorOn),
        );
        scratchPos.set(1.6, 1.15, -1.94);
        host.particles.burstSparkles(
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
          host.showBondToast('✨ Starlight Globe on — drifting dino constellations!', 2400, {
            tone: 'info',
            iconText: '✨ 🌌 ⭐',
          });
        } else {
          host.showBondToast('🌙 Starlight Globe paused', 1900, {
            tone: 'info',
            iconText: '🌙 ✨',
          });
        }
        return true;
      }
      case 'window_bench_hop': {
        host.audio.withWorldSource(-1.94, 0.44, -0.35, false, () => host.audio.playCushionSquish());
        scratchPos.set(-1.94, 0.48, -0.35);
        host.particles.burstSparkles(scratchPos, [0xfff2b2, 0xffe066, 0x99e2b4], 16);
        if (leadBrain.isHatchedAndReady()) {
          leadBrain.hopToSurface(host.getRoomPlayArea(), 'mock_window_bench', { x: -1.94, z: -0.26 });
          host.showBondToast('☀️ Hopping up to sunbathe on the window bench!', 2300, {
            tone: 'info',
            iconText: '☀️ 🛋️ ✨',
          });
        }
        return true;
      }
      case 'corkboard_chime': {
        const earned = leadBrain.profile.bondV3?.stampsToday?.length ?? 0;
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () => host.audio.playCorkboardChime(earned));
        host.particles.burstSparkles(hit.worldPoint, [0xffd24c, 0x62d9cb, 0xff9a8b, 0xffffff], 18);
        if (leadBrain.isHatchedAndReady()) {
          leadBrain.celebrateHop(false);
        }
        host.showBondToast(
          earned > 0
            ? `⭐ Dino Art Board — ${earned}/5 Golden Stamps shining today!`
            : '⭐ Dino Art Board — earn Golden Stamps to light up the stars!',
          2400,
          { tone: 'info', iconText: '⭐ 🖼️ ✨' },
        );
        return true;
      }
      case 'floor_pouf_squish': {
        host.audio.withWorldSource(wp.x, wp.y, wp.z, false, () => host.audio.playCushionSquish());
        host.particles.burstHearts(hit.worldPoint, 5);
        if (leadBrain.isHatchedAndReady()) {
          leadBrain.triggerSurpriseEmote('silly_wiggle');
        }
        return true;
      }
    }
  }
}
