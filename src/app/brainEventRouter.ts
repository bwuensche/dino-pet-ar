/**
 * Exhaustive, zero-GC BrainEvent Router (`src/app/brainEventRouter.ts`).
 *
 * Bridges pure-TS `PetBrain` events (`BrainEvent`, 103 variants) to audio, particles,
 * 3D props, haptics, Playdate chemistry, HUD unlock beacons, and persistence through
 * an injected `BrainEventHost` seam (Production Three.js/WebXR/DOM adapter vs. Headless
 * Vitest test adapter).
 *
 * Adding any new `BrainEvent` variant to `src/core/brain/petBrain.ts` is a TypeScript compile
 * error here until registered in `BRAIN_EVENT_HANDLERS: BrainEventHandlerMap`!
 */

import * as THREE from 'three';
import {
  ALL_BOND_PILLARS,
  BOND_PILLAR_META,
  getHerdFamiliarityLabel,
  getPersonalityQuirkLabel,
} from '../core/domain/bondingV3.ts';
import type { BubblePopEvent } from '../core/sims/bubbleSim.ts';
import type { PlayroomToySims } from '../core/sims/playroomToysSim.ts';
import type { GimmickCoordinator, GimmickTransitionContext } from '../core/gameplay/gimmickCoordinator.ts';
import type { CelebrationToastOptions, FunDrawerTab, QuickRingAction } from '../core/hud/kidMenu.ts';
import type { LivingRoomController } from '../core/gameplay/livingRoom.ts';
import type { BrainEvent, BrainSnapshot, PetBrain } from '../core/brain/petBrain.ts';
import {
  getLevelUnlockDetails,
  getPetDisplayName,
  type TrickId,
  type WearableId,
} from '../core/domain/petState.ts';
import {
  canActivatePlaydate,
  recordHerdCoopMoment,
  type PlaydateDirector,
  type PlaydateMember,
} from '../core/gameplay/playdateDirector.ts';
import type { RoomPlayArea } from '../core/navigation/roomGraph.ts';
import type { PetRosterSave } from '../core/persistence/saveStore.ts';
import { isSantaWearable } from '../core/domain/seasons.ts';
import { getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { isConsumableTreatKind, type HeldItemKind } from '../core/input/xrHeldItem.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import type { DinoActor } from '../render/dino/dinoActor.ts';
import type { EggNestActor } from '../render/scene/eggNestActor.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';
import type { ToyManager } from '../render/toys/toyManager.ts';
import type { QuickRing3D } from '../render/xrUi/quickRing3D.ts';
import type { ThoughtBubble3D } from '../render/xrUi/thoughtBubble3D.ts';
import type { HandSide, XrInputAdapter } from '../xr/inputAdapter.ts';

export const BUBBLE_RAINBOW_COLORS = [0x9bf6ff, 0xffc6ff, 0xfdffb6, 0xa0c4ff, 0xffffff];

export interface CompanionEventSlot {
  readonly speciesId: SpeciesId;
  readonly brain: Pick<
    PetBrain,
    | 'state'
    | 'x'
    | 'y'
    | 'z'
    | 'yaw'
    | 'profile'
    | 'isFlyingSpecies'
    | 'awardBuddyBonus'
    | 'startBuddyPass'
    | 'startBuddyCheer'
    | 'toggleNap'
    | 'reactToNestInteraction'
  >;
  readonly actor: Pick<
    DinoActor,
    | 'getHeadWorldPosition'
    | 'getMouthWorldPosition'
    | 'getTalonWorldPosition'
    | 'getForwardDirection'
    | 'triggerMoodCheer'
    | 'triggerLevelUpReveal'
  >;
  readonly thoughtBubble: Pick<ThoughtBubble3D, 'triggerFulfilledPop'>;
  readonly lastSnapshot: Pick<BrainSnapshot, 'boutProgress01'> | null;
}

export interface HeldItemRef {
  readonly kind: HeldItemKind;
  readonly side: HandSide;
}

export interface BrainEventHudSink {
  markNewUnlocks: (payload: { tricks: TrickId[]; wearables: WearableId[]; xylophone: boolean }) => void;
  openFunTab: (tab: FunDrawerTab) => void;
  setHint: (text: string) => void;
  pulseBondBar: () => void;
  showBondToast: (msg: string, durationMs?: number, opts?: CelebrationToastOptions) => void;
}

/**
 * Injected adapter seam satisfied by `src/main.ts` in production and by lightweight
 * spy fakes in `tests/brainEventRouter.test.ts`.
 */
export interface BrainEventHost {
  readonly audio: AudioEngine;
  readonly particles: ParticlePool;
  readonly eggNest: EggNestActor;
  readonly toys: ToyManager;
  readonly toySims: PlayroomToySims;
  readonly playdateDirector: PlaydateDirector;
  readonly gimmicks: GimmickCoordinator;
  readonly xrInput: Pick<XrInputAdapter, 'pulseHaptics'>;
  readonly livingRoomController: Pick<LivingRoomController, 'triggerSympatheticPillowBounce'>;
  readonly isLivingRoomVisible: () => boolean;
  readonly quickRing: Pick<QuickRing3D, 'triggerUnlockBeacon'>;
  readonly hud: BrainEventHudSink;
  readonly nestPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly playerHeadWorld: THREE.Vector3;
  readonly getRoomPlayArea: () => RoomPlayArea;
  readonly getRoster: () => PetRosterSave;
  readonly getActiveMembers: () => readonly PlaydateMember[];
  readonly getActiveSlots: () => readonly CompanionEventSlot[];
  readonly getCompanionBySpecies: (speciesId: SpeciesId) => CompanionEventSlot | null | undefined;
  readonly getActiveSlotBySpecies: (speciesId: SpeciesId) => CompanionEventSlot | null | undefined;
  readonly isPlaydateActive: () => boolean;
  readonly isWinterSeasonActive: () => boolean;
  readonly isMenuShowcaseActive: () => boolean;
  readonly isBandJamMusicActive: () => boolean;
  readonly getHeldItem: () => HeldItemRef | null;
  readonly clearHeldItem: () => void;
  readonly getGimmickCtx: () => GimmickTransitionContext;
  readonly popBubbleWithJuice: (ev: BubblePopEvent, streak?: number) => void;
  readonly syncPlaydateUi: () => void;
  readonly persistActiveRoster: () => void;
  readonly nowMs: () => number;
}

export interface BrainEventDispatchContext {
  host: BrainEventHost;
  slot: CompanionEventSlot;
  isLead: boolean;
  eggTapsToHatch: number;
  caughtFishMidAirThisFrame: boolean;
  scratchPos: THREE.Vector3;
  scratchDir: THREE.Vector3;
  scratchVel: THREE.Vector3;
  scratchTugMouth: THREE.Vector3;
  scratchStampTarget: THREE.Vector3;
  lastMoodMatchCueMs: number;
  lastSatiatedCueMs: number;
  celebrateHerdTierUp: (
    res: { tierUp: boolean; tier: 'curious_playmates' | 'best_buddies' | 'pack_family' },
    x: number,
    y: number,
    z: number,
  ) => void;
}

/**
 * Compile-time exhaustive handler map over EVERY `BrainEvent` union member.
 * Adding a new event to `src/core/brain/petBrain.ts` without wiring it here fails `tsc`!
 */
export type BrainEventHandlerMap = {
  [K in BrainEvent['type']]: (ev: Extract<BrainEvent, { type: K }>, ctx: BrainEventDispatchContext) => void;
};

function isHoldingConsumableTreat(held: HeldItemRef | null): held is HeldItemRef {
  return Boolean(held && isConsumableTreatKind(held.kind));
}

// ---- Cohesive Domain Handler Sub-Tables (composed into exhaustive BRAIN_EVENT_HANDLERS) ----

const EGG_AND_LOCOMOTION_HANDLERS = {
  egg_tap(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.eggNest.onEggTap(ev.progress);
    host.audio.playEggTap(ev.progress);
    scratchPos.set(host.nestPos.x, host.nestPos.y + 0.16, host.nestPos.z);
    host.particles.burstSparkles(scratchPos, [0xffe37d, 0xf6eed4], 8);
  },
  egg_wiggle_invite(ev, ctx) {
    const { host, isLead, eggTapsToHatch } = ctx;
    host.eggNest.triggerEggInviteWiggle(ev.eggTaps / Math.max(1, eggTapsToHatch));
    if (isLead && !host.isMenuShowcaseActive()) {
      host.audio.playEggWigglePeep(ev.eggTaps);
    }
  },
  egg_hatch(_ev, ctx) {
    const { host, scratchPos } = ctx;
    host.eggNest.triggerHatchPop();
    host.audio.playHatchPop();
    host.xrInput.pulseHaptics('left', 0.42, 70);
    host.xrInput.pulseHaptics('right', 0.42, 70);
    scratchPos.set(host.nestPos.x, host.nestPos.y + 0.18, host.nestPos.z);
    host.particles.burstGoldenHearts(scratchPos, 8);
    host.particles.burstSparkles(scratchPos, [0xffe37d, 0x45b7aa, 0xf6eed4, 0xefea9e], 26);
    host.persistActiveRoster();
    host.syncPlaydateUi();
    if (canActivatePlaydate(host.getRoster()) && !host.isPlaydateActive()) {
      host.hud.showBondToast('🎉 Hatched! Tap 🐾 Playdate to bring your dinos together!', 3600, {
        tone: 'celebration',
        iconText: '🎉 🐾 ✨',
      });
    }
  },
  chirp(ev, ctx) {
    const { host, isLead } = ctx;
    if (isLead || host.audio.canPlayBuddyChirp()) {
      host.audio.playChirp(ev.energy);
    }
  },
  happy_hop(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const sBrain = slot.brain;
    scratchPos.set(sBrain.x, sBrain.y + 0.32, sBrain.z);
    host.particles.burstHearts(scratchPos, 4);
    if (
      host.isWinterSeasonActive() &&
      (isSantaWearable(sBrain.profile.equippedHat) ||
        isSantaWearable(sBrain.profile.equippedNeck) ||
        isSantaWearable(sBrain.profile.equippedFace))
    ) {
      host.audio.playSleighBellJingle(true);
    }
  },
  footstep(_ev, ctx) {
    if (ctx.isLead) ctx.host.audio.playFootstep();
  },
  wing_flap(ev, ctx) {
    ctx.host.audio.playWingFlap(ev.intensity);
  },
  hop_jump(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playHopBoing(ev.direction === 'up');
    scratchPos.set(slot.brain.x, slot.brain.y + 0.05, slot.brain.z);
    host.particles.burstDustPuffs(scratchPos, 6, 0xe7dec8);
  },
  hop_land(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const sBrain = slot.brain;
    host.audio.playFootstep();
    scratchPos.set(sBrain.x, sBrain.y + 0.03, sBrain.z);
    host.particles.burstDustPuffs(scratchPos, 6, 0xe7dec8);
    if (host.isLivingRoomVisible() && sBrain.y > 0.25 && sBrain.z < -1.0) {
      host.livingRoomController.triggerSympatheticPillowBounce();
    }
    host.persistActiveRoster();
  },
  hide_duck_in(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playSneakyGiggle();
    scratchPos.set(ev.x, ev.y + 0.04, ev.z);
    host.particles.burstDustPuffs(scratchPos, 6, 0xd8c8f5);
  },
  hide_rustle_giggle(ev, ctx) {
    const { host, isLead, scratchPos } = ctx;
    if (isLead) host.audio.playSneakyGiggle();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstDustPuffs(scratchPos, 4, 0xd8c8f5);
  },
  hide_peek_out(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playChirp(0.76);
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.particles.burstSparkles(scratchPos, [0xa78bfa, 0xffe37d, 0xffffff], 8);
  },
  hide_peekaboo_pounce(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playPeekabooPop();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0x62d9cb, 0xa78bfa, 0xffe37d, 0xffffff], 22);
    host.hud.showBondToast('🙈 Peek-a-BOO!!', 2000, { tone: 'action', iconText: '🙈 👀 ✨' });
    host.persistActiveRoster();
  },
  perch_locator_chirp(_ev, ctx) {
    const { host, isLead } = ctx;
    if (isLead || host.audio.canPlayBuddyChirp()) host.audio.playChirp(0.76);
  },
  target_unreachable(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playConfusedQuestion();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstQuestionMarks(scratchPos, 2);
  },
  menu_anticipation(_ev, ctx) {
    // Bi-directional Menu -> Dino anticipation: immediate visual perk sparkle + subtle species chirp!
    // (When IDLE/WANDER/HAND_PERCHED, PetBrain already emits a companion `chirp` event in the same batch.)
    const { host, slot, isLead, scratchPos } = ctx;
    if (!isLead || host.isMenuShowcaseActive()) return;
    const state = slot.brain.state;
    if (state !== 'IDLE' && state !== 'WANDER' && state !== 'HAND_PERCHED') {
      host.audio.playChirp(0.66);
    }
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.08;
    host.particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 6);
  },
} satisfies Partial<BrainEventHandlerMap>;

const AERIAL_AND_SPECIES_HANDLERS = {
  hand_perch_land(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playHandPerchTouchdown();
    host.xrInput.pulseHaptics(ev.side, 0.38, 65);
    scratchPos.set(slot.brain.x, slot.brain.y + 0.04, slot.brain.z);
    host.particles.burstSparkles(scratchPos, [0xf4c97a, 0xffe37d, 0xffffff], 12);
    host.persistActiveRoster();
  },
  hand_shuttle_land(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playHandPerchTouchdown();
    host.xrInput.pulseHaptics(ev.side, 0.55, 85);
    scratchPos.set(slot.brain.x, slot.brain.y + 0.08, slot.brain.z);
    host.particles.burstGoldenHearts(scratchPos, 6);
    host.particles.burstSparkles(scratchPos, [0x62d9cb, 0xf4c97a, 0xffffff], 18);
    host.persistActiveRoster();
  },
  hand_perch_takeoff(_ev, ctx) {
    ctx.host.audio.playWingFlap(0.95);
    ctx.host.xrInput.pulseHaptics('right', 0.42, 50);
  },
  air_fish_catch(ev, ctx) {
    const { host, scratchPos } = ctx;
    ctx.caughtFishMidAirThisFrame = true;
    host.audio.playFishCatchSnap();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0xa6f0ff, 0xe8fbff, 0x62d9cb, 0xffe37d], 26);
    host.xrInput.pulseHaptics('right', 0.48, 70);
  },
  thermal_barrel_roll(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playBarrelRollTrill();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.14, slot.brain.z);
    host.particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 24);
    host.persistActiveRoster();
  },
  clap_recall_shriek(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playClapRecallShriek();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.18, slot.brain.z);
    host.particles.burstSparkles(scratchPos, [0xf4c97a, 0xffe37d, 0xffffff], 14);
  },
  hoop_pass(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.toys.markHoopPassed(ev.hoopId);
    if (!host.toys.hasActiveHoops()) {
      host.gimmicks.recordUse('sky_hoops', host.getGimmickCtx(), 3);
    }
    host.audio.playHoopWhooshChime(ev.combo);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 24);
    host.xrInput.pulseHaptics('right', 0.45, 65);
    host.persistActiveRoster();
  },
  treasure_pickup(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.toys.setTreasureCarriedByTalons(true);
    host.audio.playTreasureGlint();
    slot.actor.getTalonWorldPosition(scratchPos);
    host.particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 16);
  },
  treasure_deliver(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    let deliverX = ev.x;
    let deliverZ = ev.z;
    if (!ev.toHand && host.isPlaydateActive()) {
      const buddyGift = host.playdateDirector.pickAmberBuddyTarget(
        host.getActiveMembers(),
        slot.speciesId,
        host.getRoomPlayArea(),
      );
      if (buddyGift) {
        deliverX = buddyGift.x;
        deliverZ = buddyGift.z;
        const buddySlot = host.getActiveSlotBySpecies(buddyGift.partnerId);
        buddySlot?.brain.awardBuddyBonus(6, true);
      }
    }
    host.toys.deliverTreasureAt(deliverX, ev.y, deliverZ, ev.toHand);
    host.gimmicks.enterRest('amber_treasure');
    host.audio.playTreasureDeliverChime();
    scratchPos.set(deliverX, ev.y, deliverZ);
    host.particles.burstGoldenHearts(scratchPos, 5);
    host.particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0x7ef2e4, 0xffffff], 22);
    host.xrInput.pulseHaptics('right', 0.5, 75);
    host.persistActiveRoster();
  },
  high_roost_land(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playHighRoostLand();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.04, slot.brain.z);
    host.particles.burstDustPuffs(scratchPos, 6, 0xf4e3c2);
    host.persistActiveRoster();
  },
  wall_cling_grab(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playWallClawCling();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.14, slot.brain.z);
    host.particles.burstDustPuffs(scratchPos, 6, 0xe8dff0);
    host.xrInput.pulseHaptics('right', 0.3, 45);
    host.persistActiveRoster();
  },
  wall_cling_release(_ev, ctx) {
    ctx.host.audio.playWingFlap(0.85);
  },
  groom_preen(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    if (ev.zone === 'frill' || ev.zone === 'horns') {
      host.audio.playFrillPurrRumble(ev.zone);
    } else if (ev.zone === 'dome' || ev.zone === 'long_neck') {
      host.audio.playBrachioNeckHug();
    } else {
      host.audio.playAvianPreenTrill(ev.zone);
    }
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.04;
    host.particles.burstSparkles(
      scratchPos,
      ev.zone === 'frill' || ev.zone === 'horns'
        ? [0xd86e46, 0xf0c975, 0xffffff]
        : ev.zone === 'dome' || ev.zone === 'long_neck'
          ? [0x6da6f2, 0xa78bfa, 0xffe37d, 0xffffff]
          : [0xf4c97a, 0xffe49e, 0xffffff],
      10,
    );
    host.particles.burstHearts(scratchPos, 4);
    host.persistActiveRoster();
  },
  spar_paw_scrape(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playSparPawScrape();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.04, slot.brain.z);
    host.particles.burstDustPuffs(scratchPos, 6, 0xe6c391);
  },
  spar_boop_hit(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playSparBoop();
    host.audio.playChirp(0.95);
    host.xrInput.pulseHaptics(ev.side, 0.72, 95);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0xf0c975, 0xd86e46, 0xffffff], 22);
    host.particles.burstHearts(scratchPos, 5);
    host.hud.showBondToast('🛡️ BOOP! Play-Spar!', 1800, {
      tone: 'action',
      iconText: '🛡️ 🦕 💥',
    });
    host.persistActiveRoster();
  },
  melon_nudge(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.toys.nudgeMelon(ev.dirX, ev.dirZ);
    host.audio.playMelonRollNudge();
    if (host.isPlaydateActive()) {
      host.playdateDirector.notifyMelonBowlingStart(host.getActiveMembers(), slot.speciesId, ev.x, ev.z);
    }
    scratchPos.set(ev.x, ev.y + 0.06, ev.z);
    host.particles.burstSparkles(scratchPos, [0x8ce076, 0xf0c975, 0xffffff], 14);
    host.persistActiveRoster();
  },
  melon_strike(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playBowlingBlocksClatter(ev.pinsKnocked);
    scratchPos.set(ev.x, ev.y + 0.1, ev.z);
    host.particles.burstSparkles(
      scratchPos,
      ev.pinsKnocked >= 3 ? [0xffd84d, 0x8ce076, 0xd86e46, 0xffffff] : [0x8ce076, 0xf0c975],
      ev.pinsKnocked >= 3 ? 28 : 16,
    );
    host.hud.showBondToast(
      ev.pinsKnocked >= 3
        ? '🎳 STRIKE!! All 3 Blocks Down!'
        : `🎳 Knocked ${ev.pinsKnocked} block${ev.pinsKnocked > 1 ? 's' : ''}!`,
      2200,
      {
        tone: ev.pinsKnocked >= 3 ? 'celebration' : 'action',
        iconText:
          ev.pinsKnocked >= 3 ? '🎳 💥 ✨' : `${'🎳'.repeat(Math.min(3, Math.max(1, ev.pinsKnocked)))} ✨`,
      },
    );
    host.persistActiveRoster();
  },
  brachio_table_peek(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playBrachioPeekOrPuff(false);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0x6da6f2, 0xa78bfa, 0xffe37d], 14);
  },
  brachio_ring_catch(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.gimmicks.recordUse('flower_ring', host.getGimmickCtx());
    host.audio.playBrachioRingCatch(ev.stackCount);
    host.xrInput.pulseHaptics('right', 0.4, 55);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 14 + ev.stackCount * 4);
    host.hud.showBondToast(`⭕ Ring Catch! (${ev.stackCount}/3)`, 2200, {
      tone: 'action',
      iconText: `${'⭕'.repeat(Math.min(3, Math.max(1, ev.stackCount)))} ✨`,
    });
    host.persistActiveRoster();
  },
  brachio_ring_shake(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playBrachioRingShake();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstGoldenHearts(scratchPos, 8);
    host.particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b, 0xa78bfa], 24);
    host.hud.showBondToast('🌈 3-Ring Shake Celebration!!', 2600, {
      tone: 'celebration',
      iconText: '🌈 ⭕ ✨',
    });
  },
  brachio_neck_hug(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playBrachioNeckHug();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstHearts(scratchPos, 10);
  },
  brachio_stomp_beat(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playBrachioStompBeat(ev.beat);
    host.xrInput.pulseHaptics('left', 0.28, 40);
    host.xrInput.pulseHaptics('right', 0.28, 40);
    host.toys.spawnStompRipple(ev.x, ev.y, ev.z);
    if (host.isLivingRoomVisible()) {
      host.livingRoomController.triggerSympatheticPillowBounce();
    }
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.particles.burstMusicalNotes(scratchPos, 3, true);
  },
  brachio_bubble_puff(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const sBrain = slot.brain;
    host.audio.playBrachioPeekOrPuff(true);
    for (let b = 0; b < 3; b++) {
      const spread = (b - 1) * 0.24;
      host.toySims.bubbles.spawnBubble(
        ev.x + Math.cos(sBrain.yaw) * spread * 0.35,
        ev.y + b * 0.04,
        ev.z - Math.sin(sBrain.yaw) * spread * 0.35,
        Math.sin(sBrain.yaw) * 0.42 + Math.cos(sBrain.yaw) * spread,
        0.2 + b * 0.04,
        Math.cos(sBrain.yaw) * 0.42 - Math.sin(sBrain.yaw) * spread,
        'giant',
        slot.speciesId,
      );
    }
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0x7dc4ff, 0xe8fbff, 0xa78bfa], 12);
  },
  tug_bite(ev, ctx) {
    const { host, slot, scratchTugMouth } = ctx;
    slot.actor.getMouthWorldPosition(scratchTugMouth);
    if (!ev.isBuddyTug) {
      host.gimmicks.activate('tug_rope', host.getGimmickCtx(), { phase: 'active' });
      host.toys.startTugPlayerPull(scratchTugMouth);
    }
    host.audio.playTugBite();
    host.xrInput.pulseHaptics('right', 0.48, 60);
    host.particles.burstSparkles(scratchTugMouth, [0xeb654b, 0xe6b56a, 0x42beb0], 14);
    if (host.isPlaydateActive()) {
      host.playdateDirector.notifyTugStart(
        host.getActiveMembers(),
        slot.speciesId,
        slot.brain.x,
        slot.brain.z,
      );
    }
  },
  tug_skid_dust(ev, ctx) {
    const { host, scratchPos } = ctx;
    scratchPos.set(ev.x, ev.y + 0.03, ev.z);
    host.particles.burstDustPuffs(scratchPos, 5);
  },
  tug_tumble_plop(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playTugTumblePlop();
    scratchPos.set(ev.x, ev.y + 0.05, ev.z);
    host.particles.burstDustPuffs(scratchPos, 11);
    host.particles.burstSparkles(scratchPos, [0xffe37d, 0xeb654b, 0x62d9cb], 14);
    if (host.isPlaydateActive()) {
      host.playdateDirector.notifyTugTumble(host.getActiveMembers(), slot.speciesId, ev.x, ev.z);
    }
  },
  tug_pop_win(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playTugPopBoing();
    host.xrInput.pulseHaptics('right', 0.55, 70);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstGoldenHearts(scratchPos, 6);
    host.particles.burstSparkles(scratchPos, [0xeb654b, 0xffe37d, 0x42beb0, 0xffffff], 22);
    host.hud.showBondToast('🪢 BOING! You tugged it free!', 2300, {
      tone: 'celebration',
      iconText: '🪢 🦖 ✨',
    });
    host.persistActiveRoster();
  },
  tug_floor_pickup(_ev, ctx) {
    const { host, slot, scratchTugMouth } = ctx;
    slot.actor.getMouthWorldPosition(scratchTugMouth);
    host.toys.startTugRexCarry(scratchTugMouth);
    host.audio.playTugBite();
  },
  tug_drop(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    scratchPos.set(ev.x, ev.y, ev.z);
    host.toys.placeTugOnFloor(scratchPos, host.nestPos.y, slot.brain.yaw);
    host.gimmicks.enterRest('tug_rope', { allowAutonomousTrigger: false });
    host.audio.playUiPop(0.95);
    host.particles.burstSparkles(scratchPos, [0xe6b56a, 0x42beb0], 8);
  },
} satisfies Partial<BrainEventHandlerMap>;

const PLAYDATE_HANDLERS = {
  buddy_greet_chirp(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    if (host.audio.canPlayBuddyChirp()) {
      host.audio.playChirp(0.85);
    }
    const herdRes = recordHerdCoopMoment(host.getRoster(), slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstHearts(scratchPos, 5);
    host.persistActiveRoster();
  },
  buddy_spar_boop(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.audio.playSparBoop();
    const herdRes = recordHerdCoopMoment(host.getRoster(), slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstGoldenHearts(scratchPos, 6);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0xd86e46, 0x62d9cb, 0xffffff], 14);
  },
  buddy_ball_pass(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    slot.actor.getMouthWorldPosition(scratchPos);
    host.gimmicks.activate('fetch_ball', host.getGimmickCtx(), { phase: 'active' });
    host.toys.launchBuddyPassBall(
      scratchPos.x,
      host.getRoomPlayArea().floorY,
      scratchPos.z,
      ev.toX,
      ev.toZ,
      ev.passStyle,
    );
    const rally = Math.max(1, host.playdateDirector.getBallPassRallyCount());
    host.audio.playPassBounceChime(rally);
    host.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 14);
    const herdRes = recordHerdCoopMoment(host.getRoster(), slot.speciesId, ev.receiverId);
    celebrateHerdTierUp(herdRes, scratchPos.x, scratchPos.y + 0.15, scratchPos.z);
    const recvCfg = getSpeciesConfig(ev.receiverId);
    host.hud.showBondToast(`🎾 Dino Pass x${rally}! Over to ${recvCfg.shortName}!`, 1800, {
      tone: 'action',
      iconText: `🎾 ${getSpeciesConfig(slot.speciesId).emoji} ${recvCfg.emoji}`,
    });
    host.persistActiveRoster();
  },
  buddy_sky_boop_connect(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.audio.playSkyBoopDuet();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstGoldenHearts(scratchPos, 8);
    host.particles.burstSparkles(scratchPos, [0x7aa4f0, 0xf5c84b, 0xffffff], 16);
    const herdRes = recordHerdCoopMoment(host.getRoster(), slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    host.hud.showBondToast('🦒🦅 Sky-High Nose Boop!!', 2200, {
      tone: 'celebration',
      iconText: '🦒 🦅 💛',
    });
    host.persistActiveRoster();
  },
  buddy_spar_highfive(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.audio.playHighFiveSlap();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstGoldenHearts(scratchPos, 8);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xd86e46, 0xffffff], 18);
    const herdRes = recordHerdCoopMoment(host.getRoster(), slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    host.hud.showBondToast('🙌 3-Way Play-Spar High-Five!!', 2200, {
      tone: 'celebration',
      iconText: '🙌 🦖 🦕',
    });
    host.persistActiveRoster();
  },
  buddy_flyby_turbo(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playThermalWhoosh();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0x7ef2e4, 0xffe37d, 0xffffff], 22);
    host.hud.showBondToast('🦅 Turbo Flyby Barrel-Roll!!', 2100, {
      tone: 'celebration',
      iconText: '🦅 🌪️ ✨',
    });
    host.persistActiveRoster();
  },
  buddy_band_riff(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    if (ev.isSolo) {
      host.audio.withWorldSource(ev.x, ev.y, ev.z, false, () => {
        host.audio.playBandSpeciesRiff(slot.speciesId, ev.beatIndex, true);
      });
    } else if (!host.isBandJamMusicActive()) {
      host.audio.withWorldSource(ev.x, ev.y, ev.z, false, () => {
        host.audio.playBandSpeciesRiff(slot.speciesId, ev.beatIndex, false);
      });
    }
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstMusicalNotes(scratchPos, ev.isSolo ? 7 : 3, true);
    if (slot.speciesId === 'brachio_baby') {
      host.toys.spawnStompRipple(slot.brain.x, host.getRoomPlayArea().floorY, slot.brain.z);
    }
  },
  buddy_highfive_connect(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.audio.playHighFiveSlap();
    const herdRes = recordHerdCoopMoment(host.getRoster(), slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstGoldenHearts(scratchPos, 7);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0x62d9cb, 0xffffff], 14);
    host.persistActiveRoster();
  },
  buddy_pose_ready(ev, ctx) {
    const { host, scratchPos } = ctx;
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0x9bf6ff, 0xff9ec4, 0xffffff], 14);
    host.persistActiveRoster();
  },
  slow_pet_lullaby(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playLullabyHum();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, [0xffe37d, 0xa78bfa, 0xffffff], 14);
    host.particles.burstGoldenHearts(scratchPos, 6);
    if (host.isPlaydateActive()) {
      host.playdateDirector.syncNapOffsets(host.getActiveMembers());
      host.playdateDirector.notifyContagiousYawn(host.getActiveMembers(), slot.speciesId, true);
    }
    slot.brain.toggleNap(host.getRoomPlayArea());
    host.hud.showBondToast(
      host.isPlaydateActive()
        ? '🌙 Slow-Pet Lullaby… Cuddle-Pile Nap time!'
        : `🌙 Slow-Pet Lullaby… ${getPetDisplayName(slot.brain.profile, true)} is drifting to sleep!`,
      2600,
      { tone: 'celebration', iconText: '🌙 🐾 💛' },
    );
    host.persistActiveRoster();
  },
  fast_tickle_giggle(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    if (host.isPlaydateActive()) {
      const giggled = host.playdateDirector.notifyFastTickleGiggle(host.getActiveMembers(), slot.speciesId);
      if (giggled > 0) {
        scratchPos.set(ev.x, ev.y, ev.z);
        host.particles.burstHearts(scratchPos, 7);
        host.hud.showBondToast('😂 Contagious Tickle Giggles!!', 1900, {
          tone: 'celebration',
          iconText: '😂 🐾 💛',
        });
      }
    }
  },
  autonomous_nap_start(_ev, ctx) {
    const { host, slot } = ctx;
    if (host.isPlaydateActive()) {
      host.playdateDirector.syncNapOffsets(host.getActiveMembers());
      host.playdateDirector.notifyContagiousYawn(host.getActiveMembers(), slot.speciesId, true);
    }
  },
} satisfies Partial<BrainEventHandlerMap>;

const WINTER_HANDLERS = {
  snow_brain_freeze(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.toySims.snowball.popSnowball(ev.snowballId, { big: false, floorY: host.getRoomPlayArea().floorY });
    host.audio.playChomp(true);
    host.audio.playBrainFreezeShiver();
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.particles.burstSnowFlurry(scratchPos, 14, false);
    host.hud.showBondToast('🥶 BRAIN FREEZE!!', 1900, { tone: 'action', iconText: '🥶 ❄️' });
    host.persistActiveRoster();
  },
  snow_neck_catch(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.toySims.snowball.popSnowball(ev.snowballId, { big: false, floorY: host.getRoomPlayArea().floorY });
    host.audio.playSnowPoof(false);
    host.audio.playBrachioPeekOrPuff(false);
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.particles.burstSnowFlurry(scratchPos, 16, false);
    host.hud.showBondToast('❄️ Frosty Neck Ring!!', 1900, { tone: 'action', iconText: '❄️ 🦕' });
    host.persistActiveRoster();
  },
  snow_frost_sneeze(ev, ctx) {
    const { host, slot, scratchPos, scratchDir, scratchVel } = ctx;
    host.audio.playSneezeBlast();
    host.audio.playSnowPoof(false);
    slot.actor.getMouthWorldPosition(scratchPos);
    slot.actor.getForwardDirection(scratchDir);
    host.particles.burstFrostSneeze(scratchPos, scratchDir);
    if (ev.flingBack) {
      scratchVel.set(host.playerHeadWorld.x - scratchPos.x, 0, host.playerHeadWorld.z - scratchPos.z);
      const dist = Math.max(0.6, Math.hypot(scratchVel.x, scratchVel.z));
      const ft = Math.min(0.75, Math.max(0.38, dist / 2.6));
      scratchVel.x /= ft;
      scratchVel.z /= ft;
      scratchVel.y = (host.playerHeadWorld.y - 0.1 - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
      host.toySims.snowball.throwSnowball(
        scratchPos.x,
        scratchPos.y,
        scratchPos.z,
        scratchVel.x,
        scratchVel.y,
        scratchVel.z,
        { owner: 'dino', sourceSpecies: slot.speciesId, canBuildSnowman: false },
      );
      host.audio.playSnowFling();
    }
    host.persistActiveRoster();
  },
  snow_kick(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.toySims.snowball.kickSnowballToward(
      ev.snowballId,
      ev.targetX,
      ev.targetY,
      ev.targetZ,
      slot.speciesId,
    );
    host.audio.playSnowFling();
    host.audio.playChirp(0.95);
    scratchPos.set(ev.x, ev.y + 0.06, ev.z);
    host.particles.burstSnowFlurry(scratchPos, 12, false);
    host.hud.showBondToast('❄️ Snowball Fight! Incoming!!', 1800, {
      tone: 'action',
      iconText: '❄️ 🦖 💨',
    });
    host.persistActiveRoster();
  },
  snow_trike_push(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.toySims.snowball.pushSnowballGrowing(ev.snowballId, ev.dirX, ev.dirZ, 1.72);
    host.audio.playSparBoop();
    host.audio.playSnowCrunchRoll();
    scratchPos.set(ev.x, ev.y + 0.06, ev.z);
    host.particles.burstSnowFlurry(scratchPos, 14, false);
    host.hud.showBondToast('🦕 Giant Growing Snowball Roll!!', 2000, {
      tone: 'action',
      iconText: '🦕 ❄️ ⛄',
    });
    host.persistActiveRoster();
  },
  snow_horn_fling(ev, ctx) {
    const { host, slot, scratchPos, scratchVel } = ctx;
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchVel.set(ev.targetX - scratchPos.x, 0, ev.targetZ - scratchPos.z);
    const dist = Math.max(0.6, Math.hypot(scratchVel.x, scratchVel.z));
    const ft = Math.min(0.75, Math.max(0.38, dist / 2.8));
    scratchVel.x /= ft;
    scratchVel.z /= ft;
    scratchVel.y = (ev.targetY - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
    host.toySims.snowball.throwSnowball(
      scratchPos.x,
      scratchPos.y + 0.08,
      scratchPos.z,
      scratchVel.x,
      scratchVel.y,
      scratchVel.z,
      { owner: 'dino', sourceSpecies: slot.speciesId, canBuildSnowman: false },
    );
    host.audio.playSnowFling();
    host.audio.playChirp(0.92);
    host.particles.burstSnowFlurry(scratchPos, 14, false);
    host.hud.showBondToast('🦕 Horn-Kebab FLING!! ❄️', 1900, {
      tone: 'action',
      iconText: '🦕 ❄️ 💨',
    });
    host.persistActiveRoster();
  },
  snow_bomber_grab(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.toySims.snowball.attachToTalons(ev.snowballId, slot.speciesId);
    host.audio.playSnowCrunchRoll();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSnowFlurry(scratchPos, 10, false);
    host.hud.showBondToast('🦅 Snowball Bomber taking off!! ❄️', 2000, {
      tone: 'action',
      iconText: '🦅 ❄️ ☁️',
    });
  },
  snow_bomber_drop(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.toySims.snowball.dropFromTalons(slot.speciesId, ev.vx, ev.vz);
    if (host.isPlaydateActive()) {
      host.playdateDirector.advanceSnowBomberTarget(host.getActiveMembers().length);
    }
    host.audio.playSnowFling();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSnowFlurry(scratchPos, 12, false);
    host.persistActiveRoster();
  },
  snow_air_shred(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.toySims.snowball.popSnowball(ev.snowballId, {
      big: true,
      fromShred: true,
      floorY: host.getRoomPlayArea().floorY,
    });
    host.audio.playSnowPoof(true);
    host.audio.playSleighBellJingle(true);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSnowCurtain(scratchPos);
    host.hud.showBondToast('🦅 Mid-Air Snow Shred!! ✨❄️', 2100, {
      tone: 'action',
      iconText: '🦅 ❄️ ✨',
    });
    host.persistActiveRoster();
  },
  snowman_smash_impact(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.toySims.snowball.smashSnowman(slot.speciesId);
    host.audio.playSnowmanSmash();
    host.xrInput.pulseHaptics('left', 0.45, 75);
    host.xrInput.pulseHaptics('right', 0.45, 75);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSnowmanExplosion(scratchPos);
    host.hud.showBondToast('☃️💥 SNOWMAN SMASH!!', 2400, { tone: 'action', iconText: '☃️ 💥' });
    host.persistActiveRoster();
  },
  snow_buddy_shake(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playGiggle();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSnowFlurry(scratchPos, 12, false);
    host.hud.showBondToast('❄️ Snow Shake-Off!!', 1900, { tone: 'action', iconText: '❄️ ✨' });
    host.persistActiveRoster();
  },
  snow_neck_shake(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.audio.playSnowPoof(true);
    host.audio.playBrachioRingShake();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSnowFlurry(scratchPos, 24, false);
  },
} satisfies Partial<BrainEventHandlerMap>;

const CARE_AND_TOY_HANDLERS = {
  pet_purr(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playPurr(slot.lastSnapshot?.boutProgress01 ?? 0);
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.06;
    host.particles.burstHearts(scratchPos, 5);
    host.persistActiveRoster();
  },
  tickle_giggle(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playGiggle();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstHearts(scratchPos, 6);
    host.persistActiveRoster();
  },
  treat_consumed(ev, ctx) {
    const { host, slot } = ctx;
    if (ctx.caughtFishMidAirThisFrame) {
      host.toys.startMidAirFishSwallow(ev.treatId, slot.speciesId);
    } else {
      const keepHeld = Boolean(ev.wasHeld && isHoldingConsumableTreat(host.getHeldItem()));
      host.toys.claimTreatForEating(ev.treatId, slot.speciesId, keepHeld);
    }
    if (host.isPlaydateActive()) {
      host.playdateDirector.notifyTreatEaten(
        host.getActiveMembers(),
        slot.speciesId,
        host.toys.getActiveTreatCount() > 0,
      );
    }
    host.persistActiveRoster();
  },
  treat_bite(ev, ctx) {
    const { host, slot, scratchPos, scratchDir } = ctx;
    slot.actor.getMouthWorldPosition(scratchPos);
    slot.actor.getForwardDirection(scratchDir);
    host.audio.playTreatBite(ev.treat, ev.biteIndex, ev.totalBites, ev.slowChew);
    host.particles.burstFoodCrumbs(scratchPos, ev.treat, scratchDir, ev.isFinalBite ? 11 : 8);

    const held = host.getHeldItem();
    const holdingTreat = isHoldingConsumableTreat(held);

    if (ev.treat === 'pepper') {
      host.toys.advanceTreatBite(ev.treatId, 1, !holdingTreat);
      host.particles.burstSparkles(scratchPos, [0xff5722, 0xffd166], 10);
      if (holdingTreat) {
        host.xrInput.pulseHaptics(held.side, 0.36, 48);
      }
    } else if (ev.isFinalBite) {
      host.toys.consumeTreat(ev.treatId);
      if (host.toys.getActiveTreatCount() === 0) {
        host.gimmicks.recordUse('treat', host.getGimmickCtx(), 4);
      }
      host.particles.burstSparkles(
        scratchPos,
        ev.treat === 'fern' || ev.treat === 'leaf_branch'
          ? [0x45b85a, 0x8ce06c, 0xffe37d]
          : [0xffe37d, 0x62d9cb, 0xff9ec4],
        10,
      );
      if (holdingTreat) {
        host.xrInput.pulseHaptics(held.side, 0.44, 58);
        host.clearHeldItem();
      }
    } else {
      host.toys.advanceTreatBite(ev.treatId, ev.biteIndex, !holdingTreat);
      if (holdingTreat) {
        host.xrInput.pulseHaptics(held.side, 0.28, 36);
      }
    }
  },
  treat_gulp(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playGulp(ev.slowChew);
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.05;
    host.particles.burstHearts(scratchPos, ev.slowChew ? 4 : 3);
  },
  treat_eat_finished(ev, ctx) {
    const { host, slot } = ctx;
    host.toys.finishEatenTreatsBy(slot.speciesId, false);
    const held = host.getHeldItem();
    if (ev.treat === 'pepper' && held && held.kind === 'pepper') {
      host.clearHeldItem();
    }
  },
  sneeze_inhale(_ev, ctx) {
    ctx.host.audio.playSneezeInhale();
  },
  sneeze_blast(_ev, ctx) {
    const { host, slot, scratchPos, scratchDir } = ctx;
    host.audio.playSneezeBlast();
    host.xrInput.pulseHaptics('right', 0.36, 55);
    slot.actor.getMouthWorldPosition(scratchPos);
    slot.actor.getForwardDirection(scratchDir);
    host.particles.burstSneezePuff(scratchPos, scratchDir);
    if (host.isPlaydateActive()) {
      host.playdateDirector.notifyPepperSneeze(host.getActiveMembers(), slot.speciesId);
    }
  },
  ball_pickup(_ev, ctx) {
    const { host, slot } = ctx;
    const sBrain = slot.brain;
    host.toys.setBallCarriedByDino(true);
    host.audio.playBallCatchYip();
    if (host.isPlaydateActive()) {
      const passPick = host.playdateDirector.pickBallPassReceiver(host.getActiveMembers(), slot.speciesId);
      if (passPick) {
        sBrain.startBuddyPass(
          passPick.receiver.speciesId,
          passPick.receiver.brain.x,
          passPick.receiver.brain.z,
        );
        passPick.receiver.brain.startBuddyCheer(sBrain.x, sBrain.z, 0.42, slot.speciesId);
        const recvSlot = host.getCompanionBySpecies(passPick.receiver.speciesId);
        recvSlot?.actor.triggerMoodCheer();
      }
    }
  },
  ball_drop(ev, ctx) {
    const { host, slot } = ctx;
    host.toys.dropBallAt(ev.x, host.getRoomPlayArea().floorY, ev.z);
    host.gimmicks.enterRest('fetch_ball');
    host.audio.playBallDropPlop();
    if (host.isPlaydateActive()) {
      host.playdateDirector.notifyBallReturned(host.getActiveMembers(), slot.speciesId);
    }
    host.persistActiveRoster();
  },
  firefly_pounce(_ev, ctx) {
    const { host, scratchPos } = ctx;
    host.toys.getFireflyPosition(scratchPos);
    host.particles.burstSparkles(scratchPos, [0xffe97d, 0x62d9cb, 0xffffff], 16);
    host.toys.nudgeFireflyPlayfully(host.getRoomPlayArea());
    host.audio.playFireflyChime();
    host.persistActiveRoster();
  },
  bubble_pop(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const popped = host.toySims.bubbles.popById(ev.bubbleId, false, slot.speciesId);
    if (popped) {
      host.popBubbleWithJuice(popped, ev.streak);
    } else {
      scratchPos.set(ev.x, ev.y, ev.z);
      host.particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, 12);
      host.audio.playBubblePop('medium', ev.streak);
    }
    host.persistActiveRoster();
  },
  trick_start(ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    slot.actor.getHeadWorldPosition(scratchPos);
    switch (ev.trick) {
      case 'trick_rawr':
        host.audio.playTinyRawr();
        host.particles.burstSparkles(scratchPos, [0xff8c42, 0xffd166, 0x62d9cb], 16);
        break;
      case 'trick_spin':
        host.audio.playSpinWhoosh();
        host.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
        break;
      case 'curious_tilt':
        host.audio.playCuriousTilt();
        host.particles.burstSparkles(scratchPos, [0x62d9cb, 0xf4eead], 8);
        break;
      case 'yawn_stretch':
        host.audio.playCozyYawn();
        host.particles.burstDustPuffs(scratchPos, 5, 0xf4eead);
        if (host.isPlaydateActive()) {
          host.playdateDirector.notifyContagiousYawn(host.getActiveMembers(), slot.speciesId, false);
        }
        break;
      case 'happy_dance':
        host.audio.playDanceBeat();
        host.particles.burstMusicalNotes(scratchPos, 4, true);
        host.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffd166, 0xff9ec4, 0xffffff], 14);
        break;
      case 'shy_peek':
        host.audio.playPeekABoo();
        host.particles.burstHearts(scratchPos, 6);
        break;
      case 'trick_serenade': {
        const idx = host.getActiveSlots().findIndex((s) => s.speciesId === slot.speciesId);
        const partIdx = (Math.max(0, idx) % 3) as 0 | 1 | 2;
        host.audio.playDinoSerenade(partIdx);
        host.particles.burstMusicalNotes(scratchPos, 8, true);
        if (isLead) {
          host.hud.showBondToast(
            host.isPlaydateActive()
              ? '🎵🎶 Dino 3-Part Harmony Chorus!!'
              : `🎵 ${getPetDisplayName(slot.brain.profile, true)} is singing a serenade!`,
            2400,
            {
              tone: 'celebration',
              iconText: host.isPlaydateActive() ? '🎵 🎶 🐾' : '🎵 🎶 ✨',
            },
          );
        }
        break;
      }
      case 'trick_highfive':
        host.audio.playHighFiveSlap();
        host.particles.burstHearts(scratchPos, 7);
        break;
    }
    host.persistActiveRoster();
  },
  surprise_emote(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    slot.actor.getHeadWorldPosition(scratchPos);
    switch (ev.emote) {
      case 'wave_hello':
        host.audio.playWaveHello();
        host.particles.burstHearts(scratchPos, 6);
        host.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
        break;
      case 'silly_wiggle':
        host.audio.playSillyWiggle();
        host.particles.burstSparkles(scratchPos, [0xff9ec4, 0xffd166, 0x62d9cb, 0xa78bfa], 18);
        break;
      case 'playful_bow':
        host.audio.playPlayfulBow();
        host.particles.burstSparkles(scratchPos, [0xffe37d, 0xf4c97a, 0xffffff], 16);
        break;
      case 'tail_chase':
        host.audio.playTailChase();
        host.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffd166, 0xff9ec4], 15);
        break;
    }
  },
  xylophone_note(ev, ctx) {
    ctx.host.gimmicks.touchActivity('xylophone');
    ctx.host.toys.strikeXylophoneBar(ev.barIndex);
  },
  welcome_gift_start(ev, ctx) {
    const { host, slot } = ctx;
    host.gimmicks.activate('welcome_gift', host.getGimmickCtx(), { phase: 'active', uses: 1 });
    host.toys.showWelcomeGiftCarried(ev.giftKind, slot.brain.isFlyingSpecies());
  },
  welcome_gift_deliver(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.toys.dropWelcomeGiftAt(ev.x, ev.y, ev.z);
    host.audio.playWelcomeGiftDrop();
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.particles.burstGoldenHearts(scratchPos, 10);
    host.particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 18);
    host.hud.showBondToast(
      `🎁 ${getPetDisplayName(slot.brain.profile, true)} brought you a welcome-home gift!`,
      3200,
      { tone: 'celebration', iconText: '🎁 💛 ✨' },
    );
    host.persistActiveRoster();
  },
  tummy_rumble(_ev, ctx) {
    ctx.host.audio.playTummyRumble();
  },
  tummy_full_decline(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.toys.consumeTreat(ev.treatId);
    if (host.toys.getActiveTreatCount() === 0) {
      host.gimmicks.recordUse('treat', host.getGimmickCtx(), 4);
    }
    const held = host.getHeldItem();
    if (isHoldingConsumableTreat(held)) {
      host.xrInput.pulseHaptics(held.side, 0.2, 35);
      host.clearHeldItem();
    }
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.08;
    host.particles.burstMusicalNotes(scratchPos, 6);
    host.audio.playContentedHum();
    host.hud.showBondToast(
      `😋 ${getPetDisplayName(slot.brain.profile, true)}'s tummy is happily full!`,
      2600,
      {
        tone: 'info',
        iconText: '😋 🎵',
      },
    );
  },
  slow_chew_enjoy(_ev, ctx) {
    ctx.host.audio.playSlowChew();
  },
  sleep_zzz(_ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    if (isLead) host.audio.playSleepSigh();
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.05;
    host.particles.spawnSleepZzz(scratchPos);
  },
  welcome_back(_ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    host.audio.playWaveHello();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstHearts(scratchPos, 10);
    if (isLead) {
      host.hud.setHint(`Welcome back! ${getPetDisplayName(slot.brain.profile, false)} missed you!`);
    }
  },
} satisfies Partial<BrainEventHandlerMap>;

const BOND_AND_PROGRESS_HANDLERS = {
  thought_fulfilled(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    slot.thoughtBubble.triggerFulfilledPop();
    host.audio.playThoughtFulfilledChime();
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.12;
    host.particles.burstGoldenHearts(scratchPos, 7);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0x9bf6ff], 14);
  },
  desire_started(_ev, ctx) {
    if (ctx.isLead) {
      ctx.host.audio.playDesireChime();
    }
  },
  quirk_emerged(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const qLabel = getPersonalityQuirkLabel(ev.quirk);
    host.audio.playWaveHello();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstGoldenHearts(scratchPos, 8);
    if (qLabel) {
      host.hud.showBondToast(`✨ ${getPetDisplayName(slot.brain.profile, true)} is a ${qLabel}!`, 3200, {
        tone: 'celebration',
        iconText: '✨ 💛',
      });
    }
  },
  bond_xp_gained(ev, ctx) {
    const { host, slot, isLead, scratchPos, scratchStampTarget } = ctx;
    const nowMs = host.nowMs();
    if (ev.earnedStamp || ev.fulfilledDesire || ev.moodMatch) {
      if (ev.earnedStamp || nowMs - ctx.lastMoodMatchCueMs > 1800) {
        ctx.lastMoodMatchCueMs = nowMs;
        slot.actor.triggerMoodCheer();
        slot.actor.getHeadWorldPosition(scratchPos);
        if (ev.earnedStamp) {
          host.audio.playGoldenStampChime();
          host.xrInput.pulseHaptics('right', 0.36, 55);
          const pillarIdx = ev.pillar ? ALL_BOND_PILLARS.indexOf(ev.pillar) : -1;
          if (pillarIdx >= 0) {
            host.eggNest.getHotspotWorldPosition('stamp', pillarIdx, scratchStampTarget);
            host.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 8);
          } else {
            scratchStampTarget.set(host.nestPos.x, host.nestPos.y, host.nestPos.z);
            host.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 8);
          }
          host.particles.burstGoldenHearts(scratchPos, 9);
          const pillarMeta = ev.pillar ? BOND_PILLAR_META[ev.pillar] : null;
          if (pillarMeta) {
            const petName = getPetDisplayName(slot.brain.profile, true);
            const sparkSuffix = ev.usedReunionSpark ? ' ✨2×!' : '';
            host.hud.showBondToast(
              `${pillarMeta.emoji} ${petName} earned a Golden Stamp!${sparkSuffix}`,
              2800,
              {
                tone: 'celebration',
                iconText: `${pillarMeta.emoji} ⭐${ev.usedReunionSpark ? '✨' : ''}`,
              },
            );
          }
        } else {
          host.audio.playMoodMatchChime();
          host.audio.playChirp(0.92);
          host.particles.burstGoldenHearts(scratchPos, 8);
          host.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff4b0, 0x62d9cb], 10);
        }
        if (isLead) host.hud.pulseBondBar();
      }
    } else if (ev.amount > 0) {
      slot.actor.getHeadWorldPosition(scratchPos);
      host.particles.burstHearts(scratchPos, 3);
      if (isLead) {
        host.audio.playWarmPlink(Math.floor(nowMs * 0.004) % 5);
        host.hud.pulseBondBar();
      }
    }
    host.persistActiveRoster();
  },
  happy_satiated(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const nowMs = host.nowMs();
    if (nowMs - ctx.lastSatiatedCueMs > 1600) {
      ctx.lastSatiatedCueMs = nowMs;
      slot.actor.getHeadWorldPosition(scratchPos);
      scratchPos.y += 0.08;
      host.particles.burstMusicalNotes(scratchPos, 5);
      host.audio.playContentedHum();
    }
  },
  reunion_spark_ready(_ev, ctx) {
    const { host, slot, scratchPos, scratchStampTarget } = ctx;
    host.audio.playReunionSparkFanfare();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstGoldenHearts(scratchPos, 10);
    scratchStampTarget.set(host.nestPos.x, host.nestPos.y, host.nestPos.z);
    host.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 7);
    host.hud.showBondToast('✨ Welcome back! Golden Stamps shine 2× bright!', 3200, {
      tone: 'celebration',
      iconText: '✨ 💛 💛',
    });
    host.persistActiveRoster();
  },
  milestone_unlocked(ev, ctx) {
    const { host, slot, scratchPos, scratchStampTarget } = ctx;
    host.audio.playMilestoneStickerChime();
    host.xrInput.pulseHaptics('right', 0.4, 60);
    slot.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstGoldenHearts(scratchPos, 10);
    scratchStampTarget.set(host.nestPos.x, host.nestPos.y, host.nestPos.z);
    host.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 9);
    host.hud.showBondToast(`${ev.milestone.emoji} Sticker: ${ev.milestone.label}!`, 3000, {
      tone: 'celebration',
      iconText: `${ev.milestone.emoji} ⭐`,
    });
    host.persistActiveRoster();
  },
  milestone_invitation(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.audio.playMoodMatchChime();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0xffffff], 14);
    host.hud.showBondToast(
      `${ev.milestone.emoji} Ready to grow! ${ev.milestone.hintBySpecies[slot.speciesId]}`,
      3600,
      { tone: 'info', iconText: `${ev.milestone.emoji} ✨` },
    );
  },
  bond_level_up(ev, ctx) {
    const { host, slot, isLead, scratchPos, scratchStampTarget } = ctx;
    const sBrain = slot.brain;
    host.audio.playLevelUpFanfare();
    host.xrInput.pulseHaptics('left', 0.46, 75);
    host.xrInput.pulseHaptics('right', 0.46, 75);
    scratchPos.set(sBrain.x, sBrain.y + 0.35, sBrain.z);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0x45b7aa, 0xffffff], 32);
    host.particles.burstGoldenHearts(scratchPos, 10);
    scratchStampTarget.set(host.nestPos.x, host.nestPos.y, host.nestPos.z);
    host.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 10);
    slot.actor.triggerLevelUpReveal(ev.unlockedWearables[0]);
    if (isLead) host.hud.pulseBondBar();

    const hasXyloUnlock = ev.level === 8;
    host.hud.markNewUnlocks({
      tricks: ev.unlockedTricks,
      wearables: ev.unlockedWearables,
      xylophone: hasXyloUnlock,
    });
    let beaconSlot: QuickRingAction | null = null;
    if (hasXyloUnlock) beaconSlot = 'xylophone';
    else if (ev.unlockedWearables.length > 0) beaconSlot = 'wearable';
    else if (ev.unlockedTricks.length > 0) beaconSlot = 'trick';
    if (beaconSlot) host.quickRing.triggerUnlockBeacon(beaconSlot);

    const details = getLevelUnlockDetails(ev.level);
    const unlockedNames = [...details.wearables.map((w) => w.label), ...details.tricks.map((t) => t.label)];
    if (ev.level === 7) unlockedNames.push('Rainbow Ball', 'Gift Bringer');
    if (ev.level === 8) unlockedNames.push('Xylophone', 'Sparkle Trail');
    const unlockSuffix = unlockedNames.length > 0 ? ` • New: ${unlockedNames.join(', ')}!` : '';
    const preferDress = ev.unlockedWearables.length > 0;
    const preferPlay = ev.unlockedTricks.length > 0 || hasXyloUnlock;
    host.hud.showBondToast(
      `💛 ${getPetDisplayName(sBrain.profile, true)} Lv ${ev.level}${unlockSuffix}`,
      4200,
      {
        tone: 'celebration',
        iconText: `💛 ${preferDress ? '👑' : '🎪'} ✨`,
        actionLabel: preferDress ? '👑 Try On!' : preferPlay ? '🎪 Try It!' : undefined,
        onAction:
          preferDress || preferPlay
            ? () => {
                host.hud.openFunTab(preferDress ? 'dressup' : 'play');
              }
            : undefined,
      },
    );
    host.persistActiveRoster();
  },
  keepsake_tier_up(ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    host.audio.playKeepsakeUnlockChime();
    scratchPos.set(host.nestPos.x, host.nestPos.y + 0.22, host.nestPos.z);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff09e, 0x62d9cb], 24);
    slot.brain.reactToNestInteraction('bloom', host.getRoomPlayArea());
    if (isLead) host.hud.pulseBondBar();
    const ksLabel = ev.keepsake
      ? `${ev.keepsake.emoji} New Keepsake: ${ev.keepsake.label}!`
      : `✦ Cozy Keepsake #${ev.tier}!`;
    host.hud.showBondToast(ksLabel, 3400, {
      tone: 'celebration',
      iconText: `${ev.keepsake?.emoji ?? '✦'} 🪺 ✨`,
    });
    host.persistActiveRoster();
  },
  high_five_connect(ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    slot.actor.triggerMoodCheer();
    host.audio.playHighFiveSlap();
    host.audio.playMoodMatchChime();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstGoldenHearts(scratchPos, 12);
    host.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 18);
    if (isLead) host.hud.pulseBondBar();
    host.persistActiveRoster();
  },
  daily_visit_bonus(ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    slot.actor.triggerMoodCheer();
    host.audio.playMoodMatchChime();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstGoldenHearts(scratchPos, 10);
    if (isLead) host.hud.pulseBondBar();
    const sparkText =
      (ev.reunionBank ?? 0) > 0 ? ' ✨ Welcome-Back Spark Ready!' : ' A brand-new cozy day to play!';
    host.hud.showBondToast(`🌟 Day ${ev.visitDays} Together!${sparkText}`, 3200, {
      tone: 'celebration',
      iconText: (ev.reunionBank ?? 0) > 0 ? '🌟 💛 ✨' : '🌟 💛',
    });
    host.persistActiveRoster();
  },
} satisfies Partial<BrainEventHandlerMap>;

/**
 * Single authoritative, compile-time exhaustive handler table covering ALL 103 `BrainEvent`s.
 */
export const BRAIN_EVENT_HANDLERS: BrainEventHandlerMap = {
  ...EGG_AND_LOCOMOTION_HANDLERS,
  ...AERIAL_AND_SPECIES_HANDLERS,
  ...PLAYDATE_HANDLERS,
  ...WINTER_HANDLERS,
  ...CARE_AND_TOY_HANDLERS,
  ...BOND_AND_PROGRESS_HANDLERS,
};

/**
 * Stateful, zero-GC router owning cue throttle timestamps & pre-allocated scratch vectors.
 */
export class BrainEventRouter {
  private readonly ctx: BrainEventDispatchContext;

  constructor(private readonly host: BrainEventHost) {
    const scratchPos = new THREE.Vector3();
    const celebrateHerdTierUp = (
      res: { tierUp: boolean; tier: 'curious_playmates' | 'best_buddies' | 'pack_family' },
      x: number,
      y: number,
      z: number,
    ): void => {
      if (!res.tierUp) return;
      this.host.audio.playHerdTierFanfare();
      scratchPos.set(x, y + 0.14, z);
      this.host.particles.burstGoldenHearts(scratchPos, 10);
      const tierLabel = getHerdFamiliarityLabel(res.tier);
      this.host.hud.showBondToast(`💛 ${tierLabel}! Your dinos are closer friends!`, 3400, {
        tone: 'celebration',
        iconText: '🐾 💛 ✨',
      });
    };

    this.ctx = {
      host,
      slot: null as unknown as CompanionEventSlot,
      isLead: true,
      eggTapsToHatch: 4,
      caughtFishMidAirThisFrame: false,
      scratchPos,
      scratchDir: new THREE.Vector3(),
      scratchVel: new THREE.Vector3(),
      scratchTugMouth: new THREE.Vector3(),
      scratchStampTarget: new THREE.Vector3(),
      lastMoodMatchCueMs: 0,
      lastSatiatedCueMs: 0,
      celebrateHerdTierUp,
    };
  }

  public dispatch(slot: CompanionEventSlot, events: readonly BrainEvent[]): void {
    if (events.length === 0) return;
    const sBrain = slot.brain;
    const sCfg = getSpeciesConfig(slot.speciesId);
    const ctx = this.ctx;
    ctx.slot = slot;
    ctx.isLead = slot.speciesId === this.host.getRoster().activeSpeciesId;
    ctx.eggTapsToHatch = sCfg.eggTapsToHatch;
    ctx.caughtFishMidAirThisFrame = false;

    const isUnderTableMuffled = sBrain.state === 'UNDER_HIDE' || sBrain.state === 'UNDER_PEEK';
    const soundY = sBrain.y + sCfg.baseHeightMeters * 0.68;
    this.host.audio.withSpeciesAndPosition(
      slot.speciesId,
      sBrain.x,
      soundY,
      sBrain.z,
      isUnderTableMuffled,
      () => {
        for (let i = 0; i < events.length; i++) {
          const ev = events[i];
          const handler = BRAIN_EVENT_HANDLERS[ev.type] as (
            event: BrainEvent,
            context: BrainEventDispatchContext,
          ) => void;
          handler(ev, ctx);
        }
      },
    );
  }
}
