/** Exhaustive, zero-GC BrainEvent Router bridging PetBrain events to audio, particles, props, haptics, Playdate & HUD. */

import * as THREE from 'three';
import {
  ALL_BOND_PILLARS,
  BOND_PILLAR_META,
  getHerdFamiliarityLabel,
  getPersonalityQuirkLabel,
} from '../core/domain/bondingV3.ts';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import type { QuickRingAction } from '../core/hud/kidMenu.ts';
import type { BrainEvent } from '../core/brain/petBrain.ts';
import { getLevelUnlockDetails } from '../core/domain/bondProgression.ts';
import { getPetDisplayName } from '../core/domain/petState.ts';
import { hasEffectiveSantaWearable } from '../core/domain/wearables.ts';
import { canActivatePlaydate, recordHerdCoopMoment } from '../core/gameplay/playdateRoster.ts';
import { getSpeciesConfig } from '../core/domain/species.ts';
import { isConsumableTreatKind } from '../core/input/xrHeldItem.ts';
import { getMaxTreatBiteStage } from '../core/sims/treatPoolSim.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import { handleDinoContactEvent, handleMindBeatFxEvent, handleMindPropPokeEvent } from './mindBridge.ts';
import { handleBasketToyBrainEvent, type BasketToyBrainEvent } from './toyBasketBridge.ts';
import {
  BUBBLE_RAINBOW_COLORS,
  type ArHardwarePort,
  type BandJamPort,
  type BrainEventRouterPort,
  type CompanionPoolPort,
  type CompanionSlot,
  type HeldItem,
  type LivingRoomPort,
  type PlayroomActionsPort,
  type SessionPort,
  type WorldSubsystemsPort,
  type XrInteractionsPort,
} from './playroomRuntime.ts';

export { BUBBLE_RAINBOW_COLORS };

export interface BrainEventHost {
  readonly world: Pick<
    WorldSubsystemsPort,
    | 'roomWorld'
    | 'eggNest'
    | 'toys'
    | 'toySims'
    | 'particles'
    | 'audio'
    | 'playdateDirector'
    | 'nestPos'
    | 'playerHeadWorld'
    | 'isWinterSeasonActive'
  > & { readonly nestInteractions?: WorldSubsystemsPort['nestInteractions'] };
  readonly livingRoom: LivingRoomPort;
  readonly ar: Pick<ArHardwarePort, 'xrInput' | 'quickRing'>;
  readonly gimmicks: GimmickCoordinator;
  readonly pool: Pick<
    CompanionPoolPort,
    | 'roster'
    | 'activeSlots'
    | 'activeMembers'
    | 'companions'
    | 'getActiveSlotBySpecies'
    | 'isPlaydateActive'
    | 'getGimmickCtx'
    | 'syncPlaydateUi'
    | 'persistActiveRoster'
  >;
  readonly bandJam: Pick<BandJamPort, 'isActive'>;
  readonly session: Pick<SessionPort, 'isMenuShowcaseActive' | 'hasInteractive2dHud'>;
  readonly actions: Pick<
    PlayroomActionsPort,
    'popBubbleWithJuice' | 'pulseBondBar' | 'showBondToast' | 'strikeXylophoneBar'
  >;
  readonly xr: Pick<XrInteractionsPort, 'getHeldItem' | 'clearHeldItem'>;
  readonly hud: Pick<PlayroomHud, 'markNewUnlocks' | 'openFunTab' | 'setHint'>;
  readonly nowMs?: () => number;
}

export interface BrainEventDispatchContext {
  host: BrainEventHost;
  slot: CompanionSlot;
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

function isHoldingConsumableTreat(held: HeldItem): held is NonNullable<HeldItem> {
  return Boolean(held && isConsumableTreatKind(held.kind));
}

// ---- Cohesive Domain Handler Sub-Tables (composed into exhaustive BRAIN_EVENT_HANDLERS) ----

const EGG_AND_LOCOMOTION_HANDLERS = {
  egg_tap(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.eggNest.onEggTap(ev.progress);
    host.world.audio.world.playEggTap(ev.progress);
    scratchPos.set(host.world.nestPos.x, host.world.nestPos.y + 0.16, host.world.nestPos.z);
    host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0xf6eed4], 8);
  },
  egg_wiggle_invite(ev, ctx) {
    const { host, isLead, eggTapsToHatch } = ctx;
    host.world.eggNest.triggerEggInviteWiggle(ev.eggTaps / Math.max(1, eggTapsToHatch));
    if (isLead && !host.session.isMenuShowcaseActive()) {
      host.world.audio.world.playEggWigglePeep(ev.eggTaps);
    }
  },
  egg_hatch(_ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.eggNest.triggerHatchPop();
    host.world.audio.world.playHatchPop();
    host.ar.xrInput.pulseHaptics('left', 0.42, 70);
    host.ar.xrInput.pulseHaptics('right', 0.42, 70);
    scratchPos.set(host.world.nestPos.x, host.world.nestPos.y + 0.18, host.world.nestPos.z);
    host.world.particles.burstGoldenHearts(scratchPos, 8);
    host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0x45b7aa, 0xf6eed4, 0xefea9e], 26);
    host.pool.persistActiveRoster();
    host.pool.syncPlaydateUi();
    if (canActivatePlaydate(host.pool.roster) && !host.pool.isPlaydateActive()) {
      host.actions.showBondToast('🎉 Hatched! Tap 🐾 Playdate to bring your dinos together!', 3600, {
        tone: 'celebration',
        iconText: '🎉 🐾 ✨',
      });
    }
  },
  chirp(ev, ctx) {
    ctx.host.world.audio.vocals.playChirp(ev.energy, ctx.isLead ? 'lead' : 'buddy');
  },
  happy_hop(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const sBrain = slot.brain;
    scratchPos.set(sBrain.x, sBrain.y + 0.32, sBrain.z);
    host.world.particles.burstHearts(scratchPos, 4);
    if (hasEffectiveSantaWearable(sBrain.profile, host.world.isWinterSeasonActive())) {
      host.world.audio.world.playSleighBellJingle(true);
    }
  },
  footstep(_ev, ctx) {
    if (ctx.isLead) ctx.host.world.audio.vocals.playFootstep();
  },
  wing_flap(ev, ctx) {
    ctx.host.world.audio.gimmicks.playWingFlap(ev.intensity);
  },
  hop_jump(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.vocals.playHopBoing(ev.direction === 'up');
    scratchPos.set(slot.brain.x, slot.brain.y + 0.05, slot.brain.z);
    host.world.particles.burstDustPuffs(scratchPos, 6, 0xe7dec8);
  },
  hop_land(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const sBrain = slot.brain;
    host.world.audio.vocals.playFootstep();
    scratchPos.set(sBrain.x, sBrain.y + 0.03, sBrain.z);
    host.world.particles.burstDustPuffs(scratchPos, 6, 0xe7dec8);
    if (host.livingRoom.livingRoomActor.root.visible && sBrain.y > 0.25 && sBrain.z < -1.0) {
      host.livingRoom.livingRoomController.triggerSympatheticPillowBounce();
    }
    host.pool.persistActiveRoster();
  },
  hide_duck_in(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.vocals.playSneakyGiggle();
    scratchPos.set(ev.x, ev.y + 0.04, ev.z);
    host.world.particles.burstDustPuffs(scratchPos, 6, 0xd8c8f5);
  },
  hide_rustle_giggle(ev, ctx) {
    const { host, isLead, scratchPos } = ctx;
    if (isLead) host.world.audio.vocals.playSneakyGiggle();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstDustPuffs(scratchPos, 4, 0xd8c8f5);
  },
  hide_peek_out(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.vocals.playChirp(0.76);
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0xa78bfa, 0xffe37d, 0xffffff], 8);
  },
  hide_peekaboo_pounce(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.vocals.playPeekabooPop();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xa78bfa, 0xffe37d, 0xffffff], 22);
    host.actions.showBondToast('🙈 Peek-a-BOO!!', 2000, { tone: 'action', iconText: '🙈 👀 ✨' });
    host.pool.persistActiveRoster();
  },
  perch_locator_chirp(_ev, ctx) {
    ctx.host.world.audio.vocals.playChirp(0.76, ctx.isLead ? 'lead' : 'buddy');
  },
  target_unreachable(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.vocals.playConfusedQuestion();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstQuestionMarks(scratchPos, 2);
  },
  menu_anticipation(_ev, ctx) {
    // Bi-directional Menu -> Dino anticipation: immediate visual perk sparkle + subtle species chirp!
    // (When IDLE/WANDER/AUTONOMOUS_BEAT/HAND_PERCHED, PetBrain already emits a companion `chirp` event in the same batch.)
    const { host, slot, isLead, scratchPos } = ctx;
    if (!isLead || host.session.isMenuShowcaseActive()) return;
    const state = slot.brain.state;
    if (state !== 'IDLE' && state !== 'WANDER' && state !== 'AUTONOMOUS_BEAT' && state !== 'HAND_PERCHED') {
      host.world.audio.vocals.playChirp(0.66);
    }
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.08;
    host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 6);
  },
} satisfies Partial<BrainEventHandlerMap>;

const AERIAL_AND_SPECIES_HANDLERS = {
  hand_perch_land(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.gimmicks.playHandPerchTouchdown();
    host.ar.xrInput.pulseHaptics(ev.side, 0.38, 65);
    scratchPos.set(slot.brain.x, slot.brain.y + 0.04, slot.brain.z);
    host.world.particles.burstSparkles(scratchPos, [0xf4c97a, 0xffe37d, 0xffffff], 12);
    host.pool.persistActiveRoster();
  },
  hand_shuttle_land(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.gimmicks.playHandPerchTouchdown();
    host.ar.xrInput.pulseHaptics(ev.side, 0.55, 85);
    scratchPos.set(slot.brain.x, slot.brain.y + 0.08, slot.brain.z);
    host.world.particles.burstGoldenHearts(scratchPos, 6);
    host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xf4c97a, 0xffffff], 18);
    host.pool.persistActiveRoster();
  },
  hand_perch_takeoff(_ev, ctx) {
    ctx.host.world.audio.gimmicks.playWingFlap(0.95);
    ctx.host.ar.xrInput.pulseHaptics('right', 0.42, 50);
  },
  air_fish_catch(ev, ctx) {
    const { host, scratchPos } = ctx;
    const isHeroicDive = ev.style === 'dive_stoop';
    ctx.caughtFishMidAirThisFrame = true;
    host.world.audio.gimmicks.playFishCatchSnap(isHeroicDive);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(
      scratchPos,
      isHeroicDive ? [0xa6f0ff, 0xe8fbff, 0xffe37d, 0xffffff] : [0xa6f0ff, 0xe8fbff, 0x62d9cb, 0xffe37d],
      isHeroicDive ? 32 : 26,
    );
    host.ar.xrInput.pulseHaptics('right', isHeroicDive ? 0.56 : 0.48, isHeroicDive ? 85 : 70);
  },
  fish_dive_whoosh(_ev, ctx) {
    ctx.host.world.audio.gimmicks.playFishDiveWhoosh();
  },
  fish_gulp_toss(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.toys.playGulp(false);
    slot.actor.getMouthWorldPosition(scratchPos);
    if (!Number.isFinite(scratchPos.x)) scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0xa6f0ff, 0xffffff], 14);
  },
  thermal_barrel_roll(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.gimmicks.playBarrelRollTrill();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.14, slot.brain.z);
    host.world.particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 24);
    host.pool.persistActiveRoster();
  },
  clap_recall_shriek(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.gimmicks.playClapRecallShriek();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.18, slot.brain.z);
    host.world.particles.burstSparkles(scratchPos, [0xf4c97a, 0xffe37d, 0xffffff], 14);
  },
  hoop_pass(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.toySims.aerial.markHoopPassed(ev.hoopId);
    if (!host.world.toySims.aerial.hasActiveHoops()) {
      host.gimmicks.recordUse('sky_hoops', host.pool.getGimmickCtx(), 3);
    }
    host.world.audio.gimmicks.playHoopWhooshChime(ev.combo);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 24);
    host.ar.xrInput.pulseHaptics('right', 0.45, 65);
    host.pool.persistActiveRoster();
  },
  treasure_pickup(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.toySims.aerial.setTreasureCarriedByTalons(true);
    host.world.audio.gimmicks.playTreasureGlint();
    slot.actor.getTalonWorldPosition(scratchPos);
    host.world.particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 16);
  },
  treasure_deliver(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    let deliverX = ev.x;
    let deliverZ = ev.z;
    if (!ev.toHand && host.pool.isPlaydateActive()) {
      const buddyGift = host.world.playdateDirector.pickAmberBuddyTarget(
        host.pool.activeMembers,
        slot.speciesId,
        host.world.roomWorld.playArea,
      );
      if (buddyGift) {
        deliverX = buddyGift.x;
        deliverZ = buddyGift.z;
        const buddySlot = host.pool.getActiveSlotBySpecies(buddyGift.partnerId);
        buddySlot?.brain.awardBuddyBonus(6, true);
      }
    }
    host.world.toySims.aerial.deliverTreasureAt(deliverX, ev.y, deliverZ, ev.toHand);
    host.gimmicks.enterRest('amber_treasure');
    host.world.audio.gimmicks.playTreasureDeliverChime();
    scratchPos.set(deliverX, ev.y, deliverZ);
    host.world.particles.burstGoldenHearts(scratchPos, 5);
    host.world.particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0x7ef2e4, 0xffffff], 22);
    host.ar.xrInput.pulseHaptics('right', 0.5, 75);
    host.pool.persistActiveRoster();
  },
  high_roost_land(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.gimmicks.playHighRoostLand();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.04, slot.brain.z);
    host.world.particles.burstDustPuffs(scratchPos, 6, 0xf4e3c2);
    host.pool.persistActiveRoster();
  },
  wall_cling_grab(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.gimmicks.playWallClawCling();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.14, slot.brain.z);
    host.world.particles.burstDustPuffs(scratchPos, 6, 0xe8dff0);
    host.ar.xrInput.pulseHaptics('right', 0.3, 45);
    host.pool.persistActiveRoster();
  },
  wall_cling_release(_ev, ctx) {
    ctx.host.world.audio.gimmicks.playWingFlap(0.85);
  },
  groom_preen(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    if (ev.zone === 'frill' || ev.zone === 'horns') {
      host.world.audio.gimmicks.playFrillPurrRumble(ev.zone);
    } else if (ev.zone === 'dome' || ev.zone === 'long_neck') {
      host.world.audio.gimmicks.playBrachioNeckHug();
    } else {
      host.world.audio.gimmicks.playAvianPreenTrill(ev.zone);
    }
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.04;
    host.world.particles.burstSparkles(
      scratchPos,
      ev.zone === 'frill' || ev.zone === 'horns'
        ? [0xd86e46, 0xf0c975, 0xffffff]
        : ev.zone === 'dome' || ev.zone === 'long_neck'
          ? [0x6da6f2, 0xa78bfa, 0xffe37d, 0xffffff]
          : [0xf4c97a, 0xffe49e, 0xffffff],
      10,
    );
    host.world.particles.burstHearts(scratchPos, 4);
    host.pool.persistActiveRoster();
  },
  spar_paw_scrape(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.gimmicks.playSparPawScrape();
    scratchPos.set(slot.brain.x, slot.brain.y + 0.04, slot.brain.z);
    host.world.particles.burstDustPuffs(scratchPos, 6, 0xe6c391);
  },
  spar_boop_hit(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.gimmicks.playSparBoop();
    host.world.audio.vocals.playChirp(0.95);
    host.ar.xrInput.pulseHaptics(ev.side, 0.72, 95);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0xf0c975, 0xd86e46, 0xffffff], 22);
    host.world.particles.burstHearts(scratchPos, 5);
    host.actions.showBondToast('🛡️ BOOP! Play-Spar!', 1800, {
      tone: 'action',
      iconText: '🛡️ 🦕 💥',
    });
    host.pool.persistActiveRoster();
  },
  melon_nudge(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.toySims.bowling.nudgeMelon(ev.dirX, ev.dirZ);
    host.world.audio.gimmicks.playMelonRollNudge();
    if (host.pool.isPlaydateActive()) {
      host.world.playdateDirector.notifyBuddyCheerSquad(host.pool.activeMembers, slot.speciesId, ev.x, ev.z);
    }
    scratchPos.set(ev.x, ev.y + 0.06, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0x8ce076, 0xf0c975, 0xffffff], 14);
    host.pool.persistActiveRoster();
  },
  melon_strike(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.gimmicks.playBowlingBlocksClatter(ev.pinsKnocked);
    scratchPos.set(ev.x, ev.y + 0.1, ev.z);
    host.world.particles.burstSparkles(
      scratchPos,
      ev.pinsKnocked >= 3 ? [0xffd84d, 0x8ce076, 0xd86e46, 0xffffff] : [0x8ce076, 0xf0c975],
      ev.pinsKnocked >= 3 ? 28 : 16,
    );
    host.actions.showBondToast(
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
    host.pool.persistActiveRoster();
  },
  brachio_table_peek(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.gimmicks.playBrachioPeekOrPuff(false);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0x6da6f2, 0xa78bfa, 0xffe37d], 14);
  },
  brachio_ring_catch(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.gimmicks.recordUse('flower_ring', host.pool.getGimmickCtx());
    host.world.audio.gimmicks.playBrachioRingCatch(ev.stackCount);
    host.ar.xrInput.pulseHaptics('right', 0.4, 55);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 14 + ev.stackCount * 4);
    host.actions.showBondToast(`⭕ Ring Catch! (${ev.stackCount}/3)`, 2200, {
      tone: 'action',
      iconText: `${'⭕'.repeat(Math.min(3, Math.max(1, ev.stackCount)))} ✨`,
    });
    host.pool.persistActiveRoster();
  },
  brachio_ring_shake(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.gimmicks.playBrachioRingShake();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstGoldenHearts(scratchPos, 8);
    host.world.particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b, 0xa78bfa], 24);
    host.actions.showBondToast('🌈 3-Ring Shake Celebration!!', 2600, {
      tone: 'celebration',
      iconText: '🌈 ⭕ ✨',
    });
  },
  brachio_neck_hug(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.gimmicks.playBrachioNeckHug();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstHearts(scratchPos, 10);
  },
  brachio_stomp_beat(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.gimmicks.playBrachioStompBeat(ev.beat);
    host.ar.xrInput.pulseHaptics('left', 0.28, 40);
    host.ar.xrInput.pulseHaptics('right', 0.28, 40);
    host.world.toys.spawnStompRipple(ev.x, ev.y, ev.z);
    if (host.livingRoom.livingRoomActor.root.visible) {
      host.livingRoom.livingRoomController.triggerSympatheticPillowBounce();
    }
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.world.particles.burstMusicalNotes(scratchPos, 3, true);
  },
  brachio_bubble_puff(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const sBrain = slot.brain;
    host.world.audio.gimmicks.playBrachioPeekOrPuff(true);
    for (let b = 0; b < 3; b++) {
      const spread = (b - 1) * 0.24;
      host.world.toySims.bubbles.spawnBubble(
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
    host.world.particles.burstSparkles(scratchPos, [0x7dc4ff, 0xe8fbff, 0xa78bfa], 12);
  },
  tug_bite(ev, ctx) {
    const { host, slot, scratchTugMouth } = ctx;
    slot.actor.getMouthWorldPosition(scratchTugMouth);
    if (!ev.isBuddyTug) {
      host.gimmicks.activate('tug_rope', host.pool.getGimmickCtx(), { phase: 'active' });
      host.world.toySims.tugRope.startPlayerTug(scratchTugMouth);
    }
    host.world.audio.toys.playTugBite();
    host.ar.xrInput.pulseHaptics('right', 0.48, 60);
    host.world.particles.burstSparkles(scratchTugMouth, [0xeb654b, 0xe6b56a, 0x42beb0], 14);
    if (host.pool.isPlaydateActive()) {
      host.world.playdateDirector.notifyBuddyCheerSquad(
        host.pool.activeMembers,
        slot.speciesId,
        slot.brain.x,
        slot.brain.z,
      );
    }
  },
  tug_skid_dust(ev, ctx) {
    const { host, scratchPos } = ctx;
    scratchPos.set(ev.x, ev.y + 0.03, ev.z);
    host.world.particles.burstDustPuffs(scratchPos, 5);
  },
  tug_tumble_plop(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.toys.playTugTumblePlop();
    scratchPos.set(ev.x, ev.y + 0.05, ev.z);
    host.world.particles.burstDustPuffs(scratchPos, 11);
    host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0xeb654b, 0x62d9cb], 14);
    if (host.pool.isPlaydateActive()) {
      const pdArea = host.world.roomWorld.playArea;
      host.world.playdateDirector.notifyTugTumble(
        host.pool.activeMembers,
        slot.speciesId,
        ev.x,
        ev.z,
        pdArea,
      );
    }
  },
  tug_pop_win(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.toys.playTugPopBoing();
    host.ar.xrInput.pulseHaptics('right', 0.55, 70);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstGoldenHearts(scratchPos, 6);
    host.world.particles.burstSparkles(scratchPos, [0xeb654b, 0xffe37d, 0x42beb0, 0xffffff], 22);
    host.actions.showBondToast('🪢 BOING! You tugged it free!', 2300, {
      tone: 'celebration',
      iconText: '🪢 🦖 ✨',
    });
    host.pool.persistActiveRoster();
  },
  tug_floor_pickup(_ev, ctx) {
    const { host, slot, scratchTugMouth } = ctx;
    slot.actor.getMouthWorldPosition(scratchTugMouth);
    host.world.toySims.tugRope.startRexCarry(scratchTugMouth);
    host.world.audio.toys.playTugBite();
  },
  tug_drop(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.toySims.tugRope.placeOnFloor(scratchPos, host.world.nestPos.y, slot.brain.yaw);
    host.gimmicks.enterRest('tug_rope', { allowAutonomousTrigger: false });
    host.world.audio.world.playUiPop(0.95);
    host.world.particles.burstSparkles(scratchPos, [0xe6b56a, 0x42beb0], 8);
  },
} satisfies Partial<BrainEventHandlerMap>;

const PLAYDATE_HANDLERS = {
  buddy_greet_chirp(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.world.audio.vocals.playChirp(0.85, 'buddy');
    const herdRes = recordHerdCoopMoment(host.pool.roster, slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstHearts(scratchPos, 5);
    host.pool.persistActiveRoster();
  },
  buddy_spar_boop(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.world.audio.gimmicks.playSparBoop();
    const herdRes = recordHerdCoopMoment(host.pool.roster, slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstGoldenHearts(scratchPos, 6);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0xd86e46, 0x62d9cb, 0xffffff], 14);
  },
  buddy_ball_pass(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    slot.actor.getMouthWorldPosition(scratchPos);
    host.gimmicks.activate('fetch_ball', host.pool.getGimmickCtx(), { phase: 'active' });
    host.world.toySims.fetchBall.launchBuddyPass(
      scratchPos.x,
      host.world.roomWorld.playArea.floorY,
      scratchPos.z,
      ev.toX,
      ev.toZ,
      ev.passStyle,
    );
    const rally = Math.max(1, host.world.playdateDirector.getBallPassRallyCount());
    host.world.audio.toys.playPassBounceChime(rally);
    host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 14);
    const herdRes = recordHerdCoopMoment(host.pool.roster, slot.speciesId, ev.receiverId);
    celebrateHerdTierUp(herdRes, scratchPos.x, scratchPos.y + 0.15, scratchPos.z);
    const recvCfg = getSpeciesConfig(ev.receiverId);
    host.actions.showBondToast(`🎾 Dino Pass x${rally}! Over to ${recvCfg.shortName}!`, 1800, {
      tone: 'action',
      iconText: `🎾 ${getSpeciesConfig(slot.speciesId).emoji} ${recvCfg.emoji}`,
    });
    host.pool.persistActiveRoster();
  },
  buddy_sky_boop_connect(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.world.audio.vocals.playSkyBoopDuet();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstGoldenHearts(scratchPos, 8);
    host.world.particles.burstSparkles(scratchPos, [0x7aa4f0, 0xf5c84b, 0xffffff], 16);
    const herdRes = recordHerdCoopMoment(host.pool.roster, slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    host.actions.showBondToast('🦒🦅 Sky-High Nose Boop!!', 2200, {
      tone: 'celebration',
      iconText: '🦒 🦅 💛',
    });
    host.pool.persistActiveRoster();
  },
  buddy_spar_highfive(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.world.audio.vocals.playHighFiveSlap();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstGoldenHearts(scratchPos, 8);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xd86e46, 0xffffff], 18);
    const herdRes = recordHerdCoopMoment(host.pool.roster, slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    host.actions.showBondToast('🙌 3-Way Play-Spar High-Five!!', 2200, {
      tone: 'celebration',
      iconText: '🙌 🦖 🦕',
    });
    host.pool.persistActiveRoster();
  },
  buddy_flyby_turbo(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.gimmicks.playThermalWhoosh();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0x7ef2e4, 0xffe37d, 0xffffff], 22);
    host.actions.showBondToast('🦅 Turbo Flyby Barrel-Roll!!', 2100, {
      tone: 'celebration',
      iconText: '🦅 🌪️ ✨',
    });
    host.pool.persistActiveRoster();
  },
  buddy_band_riff(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    if (ev.isSolo || !host.bandJam.isActive()) {
      host.world.audio.pushWorldSource(ev.x, ev.y, ev.z, false);
      try {
        host.world.audio.band.playBandSpeciesRiff(slot.speciesId, ev.beatIndex, ev.isSolo);
      } finally {
        host.world.audio.popWorldSource();
      }
    }
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstMusicalNotes(scratchPos, ev.isSolo ? 7 : 3, true);
    if (slot.speciesId === 'brachio_baby') {
      host.world.toys.spawnStompRipple(slot.brain.x, host.world.roomWorld.playArea.floorY, slot.brain.z);
    }
  },
  buddy_highfive_connect(ev, ctx) {
    const { host, slot, scratchPos, celebrateHerdTierUp } = ctx;
    host.world.audio.vocals.playHighFiveSlap();
    const herdRes = recordHerdCoopMoment(host.pool.roster, slot.speciesId, ev.partnerId);
    celebrateHerdTierUp(herdRes, ev.x, ev.y, ev.z);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstGoldenHearts(scratchPos, 7);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0x62d9cb, 0xffffff], 14);
    host.pool.persistActiveRoster();
  },
  buddy_pose_ready(ev, ctx) {
    const { host, scratchPos } = ctx;
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0x9bf6ff, 0xff9ec4, 0xffffff], 14);
    host.pool.persistActiveRoster();
  },
  slow_pet_lullaby(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.vocals.playLullabyHum();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0xa78bfa, 0xffffff], 14);
    host.world.particles.burstGoldenHearts(scratchPos, 6);
    if (host.pool.isPlaydateActive()) {
      host.world.playdateDirector.notifyContagiousYawn(host.pool.activeMembers, slot.speciesId, true);
    }
    slot.brain.toggleNap(host.world.roomWorld.playArea);
    host.actions.showBondToast(
      host.pool.isPlaydateActive()
        ? '🌙 Slow-Pet Lullaby… Cuddle-Pile Nap time!'
        : `🌙 Slow-Pet Lullaby… ${getPetDisplayName(slot.brain.profile, true)} is drifting to sleep!`,
      2600,
      { tone: 'celebration', iconText: '🌙 🐾 💛' },
    );
    host.pool.persistActiveRoster();
  },
  fast_tickle_giggle(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    if (host.pool.isPlaydateActive()) {
      const giggled = host.world.playdateDirector.notifyFastTickleGiggle(
        host.pool.activeMembers,
        slot.speciesId,
      );
      if (giggled > 0) {
        scratchPos.set(ev.x, ev.y, ev.z);
        host.world.particles.burstHearts(scratchPos, 7);
        host.actions.showBondToast('😂 Contagious Tickle Giggles!!', 1900, {
          tone: 'celebration',
          iconText: '😂 🐾 💛',
        });
      }
    }
  },
  autonomous_nap_start(_ev, ctx) {
    const { host, slot } = ctx;
    if (host.pool.isPlaydateActive()) {
      host.world.playdateDirector.notifyContagiousYawn(host.pool.activeMembers, slot.speciesId, true);
    }
  },
} satisfies Partial<BrainEventHandlerMap>;

const WINTER_HANDLERS = {
  snow_brain_freeze(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.toySims.snowball.popSnowball(ev.snowballId, {
      big: false,
      floorY: host.world.roomWorld.playArea.floorY,
    });
    host.world.audio.toys.playChomp(true);
    host.world.audio.toys.playBrainFreezeShiver();
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.world.particles.burstSnowFlurry(scratchPos, 14, false);
    host.actions.showBondToast('🥶 BRAIN FREEZE!!', 1900, { tone: 'action', iconText: '🥶 ❄️' });
    host.pool.persistActiveRoster();
  },
  snow_neck_catch(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.toySims.snowball.popSnowball(ev.snowballId, {
      big: false,
      floorY: host.world.roomWorld.playArea.floorY,
    });
    host.world.audio.toys.playSnowPoof(false);
    host.world.audio.gimmicks.playBrachioPeekOrPuff(false);
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.world.particles.burstSnowFlurry(scratchPos, 16, false);
    host.actions.showBondToast('❄️ Frosty Neck Ring!!', 1900, { tone: 'action', iconText: '❄️ 🦕' });
    host.pool.persistActiveRoster();
  },
  snow_frost_sneeze(ev, ctx) {
    const { host, slot, scratchPos, scratchDir, scratchVel } = ctx;
    host.world.audio.vocals.playSneezeBlast();
    host.world.audio.toys.playSnowPoof(false);
    slot.actor.getMouthWorldPosition(scratchPos);
    slot.actor.getForwardDirection(scratchDir);
    host.world.particles.burstFrostSneeze(scratchPos, scratchDir);
    if (ev.flingBack) {
      scratchVel.set(
        host.world.playerHeadWorld.x - scratchPos.x,
        0,
        host.world.playerHeadWorld.z - scratchPos.z,
      );
      const dist = Math.max(0.6, Math.hypot(scratchVel.x, scratchVel.z));
      const ft = Math.min(0.75, Math.max(0.38, dist / 2.6));
      scratchVel.x /= ft;
      scratchVel.z /= ft;
      scratchVel.y = (host.world.playerHeadWorld.y - 0.1 - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
      host.world.toySims.snowball.throwSnowball(
        scratchPos.x,
        scratchPos.y,
        scratchPos.z,
        scratchVel.x,
        scratchVel.y,
        scratchVel.z,
        { owner: 'dino', sourceSpecies: slot.speciesId, canBuildSnowman: false },
      );
      host.world.audio.toys.playSnowFling();
    }
    host.pool.persistActiveRoster();
  },
  snow_kick(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.toySims.snowball.kickSnowballToward(
      ev.snowballId,
      ev.targetX,
      ev.targetY,
      ev.targetZ,
      slot.speciesId,
    );
    host.world.audio.toys.playSnowFling();
    host.world.audio.vocals.playChirp(0.95);
    scratchPos.set(ev.x, ev.y + 0.06, ev.z);
    host.world.particles.burstSnowFlurry(scratchPos, 12, false);
    host.actions.showBondToast('❄️ Snowball Fight! Incoming!!', 1800, {
      tone: 'action',
      iconText: '❄️ 🦖 💨',
    });
    host.pool.persistActiveRoster();
  },
  snow_trike_push(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.toySims.snowball.pushSnowballGrowing(ev.snowballId, ev.dirX, ev.dirZ, 1.72);
    host.world.audio.gimmicks.playSparBoop();
    host.world.audio.toys.playSnowCrunchRoll();
    scratchPos.set(ev.x, ev.y + 0.06, ev.z);
    host.world.particles.burstSnowFlurry(scratchPos, 14, false);
    host.actions.showBondToast('🦕 Giant Growing Snowball Roll!!', 2000, {
      tone: 'action',
      iconText: '🦕 ❄️ ⛄',
    });
    host.pool.persistActiveRoster();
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
    host.world.toySims.snowball.throwSnowball(
      scratchPos.x,
      scratchPos.y + 0.08,
      scratchPos.z,
      scratchVel.x,
      scratchVel.y,
      scratchVel.z,
      { owner: 'dino', sourceSpecies: slot.speciesId, canBuildSnowman: false },
    );
    host.world.audio.toys.playSnowFling();
    host.world.audio.vocals.playChirp(0.92);
    host.world.particles.burstSnowFlurry(scratchPos, 14, false);
    host.actions.showBondToast('🦕 Horn-Kebab FLING!! ❄️', 1900, {
      tone: 'action',
      iconText: '🦕 ❄️ 💨',
    });
    host.pool.persistActiveRoster();
  },
  snow_bomber_grab(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.toySims.snowball.attachToTalons(ev.snowballId, slot.speciesId);
    host.world.audio.toys.playSnowCrunchRoll();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSnowFlurry(scratchPos, 10, false);
    host.actions.showBondToast('🦅 Snowball Bomber taking off!! ❄️', 2000, {
      tone: 'action',
      iconText: '🦅 ❄️ ☁️',
    });
  },
  snow_bomber_drop(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.toySims.snowball.dropFromTalons(slot.speciesId, ev.vx, ev.vz);
    if (host.pool.isPlaydateActive()) {
      host.world.playdateDirector.advanceSnowBomberTarget(host.pool.activeMembers.length);
    }
    host.world.audio.toys.playSnowFling();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSnowFlurry(scratchPos, 12, false);
    host.pool.persistActiveRoster();
  },
  snow_air_shred(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.toySims.snowball.popSnowball(ev.snowballId, {
      big: true,
      fromShred: true,
      floorY: host.world.roomWorld.playArea.floorY,
    });
    host.world.audio.toys.playSnowPoof(true);
    host.world.audio.world.playSleighBellJingle(true);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSnowCurtain(scratchPos);
    host.actions.showBondToast('🦅 Mid-Air Snow Shred!! ✨❄️', 2100, {
      tone: 'action',
      iconText: '🦅 ❄️ ✨',
    });
    host.pool.persistActiveRoster();
  },
  snowman_smash_impact(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.toySims.snowball.smashSnowman(slot.speciesId);
    host.world.audio.toys.playSnowmanSmash();
    host.ar.xrInput.pulseHaptics('left', 0.45, 75);
    host.ar.xrInput.pulseHaptics('right', 0.45, 75);
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSnowmanExplosion(scratchPos);
    host.actions.showBondToast('☃️💥 SNOWMAN SMASH!!', 2400, { tone: 'action', iconText: '☃️ 💥' });
    host.pool.persistActiveRoster();
  },
  snow_buddy_shake(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.vocals.playGiggle();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSnowFlurry(scratchPos, 12, false);
    host.actions.showBondToast('❄️ Snow Shake-Off!!', 1900, { tone: 'action', iconText: '❄️ ✨' });
    host.pool.persistActiveRoster();
  },
  snow_neck_shake(ev, ctx) {
    const { host, scratchPos } = ctx;
    host.world.audio.toys.playSnowPoof(true);
    host.world.audio.gimmicks.playBrachioRingShake();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstSnowFlurry(scratchPos, 24, false);
  },
} satisfies Partial<BrainEventHandlerMap>;

const CARE_AND_TOY_HANDLERS = {
  pet_purr(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.vocals.playPurr(slot.lastSnapshot?.boutProgress01 ?? 0);
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.06;
    host.world.particles.burstHearts(scratchPos, 5);
    host.pool.persistActiveRoster();
  },
  tickle_giggle(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.vocals.playGiggle();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstHearts(scratchPos, 6);
    host.pool.persistActiveRoster();
  },
  treat_consumed(ev, ctx) {
    const { host, slot } = ctx;
    if (ctx.caughtFishMidAirThisFrame) {
      host.world.toySims.treats.startMidAirFishSwallow(ev.treatId, slot.speciesId);
    } else {
      const keepHeld = Boolean(ev.wasHeld && isHoldingConsumableTreat(host.xr.getHeldItem()));
      host.world.toySims.treats.claimTreatForEating(ev.treatId, slot.speciesId, keepHeld);
    }
    if (host.pool.isPlaydateActive()) {
      host.world.playdateDirector.notifyTreatEaten(
        host.pool.activeMembers,
        slot.speciesId,
        host.world.toySims.treats.getActiveTreatCount() > 0,
      );
    }
    host.pool.persistActiveRoster();
  },
  treat_bite(ev, ctx) {
    const { host, slot, scratchPos, scratchDir } = ctx;
    slot.actor.getMouthWorldPosition(scratchPos);
    slot.actor.getForwardDirection(scratchDir);
    host.world.audio.toys.playTreatBite(ev.treat, ev.biteIndex, ev.totalBites, ev.slowChew);
    host.world.particles.burstFoodCrumbs(scratchPos, ev.treat, scratchDir, ev.isFinalBite ? 11 : 8);

    const held = host.xr.getHeldItem();
    const holdingTreat = isHoldingConsumableTreat(held);
    const maxStage = getMaxTreatBiteStage(ev.treat);

    if (ev.treat === 'pepper') {
      host.world.toySims.treats.advanceTreatBite(ev.treatId, 1, maxStage, !holdingTreat);
      host.world.particles.burstSparkles(scratchPos, [0xff5722, 0xffd166], 10);
      if (holdingTreat) {
        host.ar.xrInput.pulseHaptics(held.side, 0.36, 48);
      }
    } else if (ev.isFinalBite) {
      host.world.toySims.treats.consumeTreat(ev.treatId);
      if (host.world.toySims.treats.getActiveTreatCount() === 0) {
        host.gimmicks.recordUse('treat', host.pool.getGimmickCtx(), 4);
      }
      host.world.particles.burstSparkles(
        scratchPos,
        ev.treat === 'fern' || ev.treat === 'leaf_branch'
          ? [0x45b85a, 0x8ce06c, 0xffe37d]
          : [0xffe37d, 0x62d9cb, 0xff9ec4],
        10,
      );
      if (holdingTreat) {
        host.ar.xrInput.pulseHaptics(held.side, 0.44, 58);
        host.xr.clearHeldItem();
      }
    } else {
      host.world.toySims.treats.advanceTreatBite(ev.treatId, ev.biteIndex, maxStage, !holdingTreat);
      if (holdingTreat) {
        host.ar.xrInput.pulseHaptics(held.side, 0.28, 36);
      }
    }
  },
  treat_gulp(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.toys.playGulp(ev.slowChew);
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.05;
    host.world.particles.burstHearts(scratchPos, ev.slowChew ? 4 : 3);
  },
  treat_eat_finished(ev, ctx) {
    const { host, slot } = ctx;
    host.world.toySims.treats.finishEatenTreatsBy(slot.speciesId, false);
    const held = host.xr.getHeldItem();
    if (ev.treat === 'pepper' && held && held.kind === 'pepper') {
      host.xr.clearHeldItem();
    }
  },
  sneeze_inhale(_ev, ctx) {
    ctx.host.world.audio.vocals.playSneezeInhale();
  },
  sneeze_blast(_ev, ctx) {
    const { host, slot, scratchPos, scratchDir } = ctx;
    host.world.audio.vocals.playSneezeBlast();
    host.ar.xrInput.pulseHaptics('right', 0.36, 55);
    slot.actor.getMouthWorldPosition(scratchPos);
    slot.actor.getForwardDirection(scratchDir);
    host.world.particles.burstSneezePuff(scratchPos, scratchDir);
    if (host.pool.isPlaydateActive()) {
      host.world.playdateDirector.notifyPepperSneeze(
        host.pool.activeMembers,
        slot.speciesId,
        host.world.roomWorld.playArea,
      );
    }
  },
  ball_pickup(_ev, ctx) {
    const { host, slot } = ctx;
    const sBrain = slot.brain;
    host.world.toySims.fetchBall.setCarriedByDino(true);
    host.world.audio.toys.playBallCatchYip();
    if (host.pool.isPlaydateActive()) {
      const passPick = host.world.playdateDirector.pickBallPassReceiver(
        host.pool.activeMembers,
        slot.speciesId,
      );
      if (passPick) {
        sBrain.startBuddyPass(
          passPick.receiver.speciesId,
          passPick.receiver.brain.x,
          passPick.receiver.brain.z,
        );
        passPick.receiver.brain.startBuddyCheer(sBrain.x, sBrain.z, 0.42, slot.speciesId);
        const recvSlot = host.pool.companions.get(passPick.receiver.speciesId);
        recvSlot?.actor.triggerMoodCheer();
      }
    }
  },
  ball_drop(ev, ctx) {
    const { host, slot } = ctx;
    host.world.toySims.fetchBall.dropAt(ev.x, host.world.roomWorld.playArea.floorY, ev.z);
    host.gimmicks.enterRest('fetch_ball');
    host.world.audio.toys.playBallDropPlop();
    if (host.pool.isPlaydateActive()) {
      host.world.playdateDirector.notifyBallReturned(host.pool.activeMembers, slot.speciesId);
    }
    host.pool.persistActiveRoster();
  },
  fetch_skid_brake(ev, ctx) {
    const { host, scratchPos } = ctx;
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstDustPuffs(scratchPos, 7, 0xe7dec8);
    host.world.audio.vocals.playChirp(0.75);
  },
  firefly_pounce(_ev, ctx) {
    const { host, scratchPos } = ctx;
    const fp = host.world.toySims.aerial.fireflyPos;
    scratchPos.set(fp.x, fp.y, fp.z);
    host.world.particles.burstSparkles(scratchPos, [0xffe97d, 0x62d9cb, 0xffffff], 16);
    host.world.toySims.aerial.nudgeFireflyPlayfully(host.world.roomWorld.playArea);
    host.world.audio.toys.playFireflyChime();
    host.pool.persistActiveRoster();
  },
  firefly_whiff_giggle(ev, ctx) {
    const { host, scratchPos } = ctx;
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstDustPuffs(scratchPos, 6, 0xf4eead);
    host.world.audio.vocals.playGiggle();
  },
  bubble_pop(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const popped = host.world.toySims.bubbles.popById(ev.bubbleId, false, slot.speciesId);
    if (popped) {
      host.actions.popBubbleWithJuice(popped, ev.streak);
    } else {
      scratchPos.set(ev.x, ev.y, ev.z);
      host.world.particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, 12);
      host.world.audio.toys.playBubblePop('medium', ev.streak);
    }
    host.pool.persistActiveRoster();
  },
  trick_start(ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    slot.actor.getHeadWorldPosition(scratchPos);
    switch (ev.trick) {
      case 'trick_rawr':
        host.world.audio.vocals.playTinyRawr();
        host.world.particles.burstSparkles(scratchPos, [0xff8c42, 0xffd166, 0x62d9cb], 16);
        break;
      case 'trick_spin':
        host.world.audio.vocals.playSpinWhoosh();
        host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
        break;
      case 'curious_tilt':
        host.world.audio.vocals.playCuriousTilt();
        host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xf4eead], 8);
        break;
      case 'yawn_stretch':
        host.world.audio.vocals.playCozyYawn();
        host.world.particles.burstDustPuffs(scratchPos, 5, 0xf4eead);
        if (host.pool.isPlaydateActive()) {
          host.world.playdateDirector.notifyContagiousYawn(host.pool.activeMembers, slot.speciesId, false);
        }
        break;
      case 'happy_dance':
        host.world.audio.band.playDanceBeat();
        host.world.particles.burstMusicalNotes(scratchPos, 4, true);
        host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffd166, 0xff9ec4, 0xffffff], 14);
        break;
      case 'shy_peek':
        host.world.audio.vocals.playPeekABoo();
        host.world.particles.burstHearts(scratchPos, 6);
        break;
      case 'trick_serenade': {
        const idx = host.pool.activeSlots.findIndex((s) => s.speciesId === slot.speciesId);
        const partIdx = (Math.max(0, idx) % 3) as 0 | 1 | 2;
        host.world.audio.vocals.playDinoSerenade(partIdx);
        host.world.particles.burstMusicalNotes(scratchPos, 8, true);
        if (isLead) {
          host.actions.showBondToast(
            host.pool.isPlaydateActive()
              ? '🎵🎶 Dino 3-Part Harmony Chorus!!'
              : `🎵 ${getPetDisplayName(slot.brain.profile, true)} is singing a serenade!`,
            2400,
            {
              tone: 'celebration',
              iconText: host.pool.isPlaydateActive() ? '🎵 🎶 🐾' : '🎵 🎶 ✨',
            },
          );
        }
        break;
      }
      case 'trick_highfive':
        host.world.audio.vocals.playHighFiveSlap();
        host.world.particles.burstHearts(scratchPos, 7);
        break;
    }
    host.pool.persistActiveRoster();
  },
  surprise_emote(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    slot.actor.getHeadWorldPosition(scratchPos);
    switch (ev.emote) {
      case 'wave_hello':
        host.world.audio.vocals.playWaveHello();
        host.world.particles.burstHearts(scratchPos, 6);
        host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
        break;
      case 'silly_wiggle':
        host.world.audio.vocals.playSillyWiggle();
        host.world.particles.burstSparkles(scratchPos, [0xff9ec4, 0xffd166, 0x62d9cb, 0xa78bfa], 18);
        break;
      case 'playful_bow':
        host.world.audio.vocals.playPlayfulBow();
        host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0xf4c97a, 0xffffff], 16);
        break;
      case 'tail_chase':
        host.world.audio.vocals.playTailChase();
        host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffd166, 0xff9ec4], 15);
        break;
    }
  },
  xylophone_note(ev, ctx) {
    ctx.host.gimmicks.touchActivity('xylophone');
    ctx.host.actions.strikeXylophoneBar(ev.barIndex);
  },
  welcome_gift_start(ev, ctx) {
    const { host, slot } = ctx;
    host.gimmicks.activate('welcome_gift', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
    host.world.toySims.keepsakes.showWelcomeGiftCarried(ev.giftKind, slot.brain.isFlyingSpecies());
  },
  welcome_gift_deliver(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.toySims.keepsakes.dropWelcomeGiftAt(ev.x, ev.y, ev.z);
    host.world.audio.toys.playWelcomeGiftDrop();
    scratchPos.set(ev.x, ev.y + 0.08, ev.z);
    host.world.particles.burstGoldenHearts(scratchPos, 10);
    host.world.particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 18);
    host.actions.showBondToast(
      `🎁 ${getPetDisplayName(slot.brain.profile, true)} brought you a welcome-home gift!`,
      3200,
      { tone: 'celebration', iconText: '🎁 💛 ✨' },
    );
    host.pool.persistActiveRoster();
  },
  tummy_rumble(_ev, ctx) {
    ctx.host.world.audio.vocals.playTummyRumble();
  },
  tummy_full_decline(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.toySims.treats.consumeTreat(ev.treatId);
    if (host.world.toySims.treats.getActiveTreatCount() === 0) {
      host.gimmicks.recordUse('treat', host.pool.getGimmickCtx(), 4);
    }
    const held = host.xr.getHeldItem();
    if (isHoldingConsumableTreat(held)) {
      host.ar.xrInput.pulseHaptics(held.side, 0.2, 35);
      host.xr.clearHeldItem();
    }
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.08;
    host.world.particles.burstMusicalNotes(scratchPos, 6);
    host.world.audio.vocals.playContentedHum();
    host.actions.showBondToast(
      `😋 ${getPetDisplayName(slot.brain.profile, true)}'s tummy is happily full!`,
      2600,
      {
        tone: 'info',
        iconText: '😋 🎵',
      },
    );
  },
  slow_chew_enjoy(_ev, ctx) {
    ctx.host.world.audio.toys.playSlowChew();
  },
  sleep_zzz(_ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    if (isLead) host.world.audio.vocals.playSleepSigh();
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.05;
    host.world.particles.spawnSleepZzz(scratchPos);
  },
  welcome_back(_ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    host.world.audio.vocals.playWaveHello();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstHearts(scratchPos, 10);
    if (isLead) {
      host.hud.setHint(`Welcome back! ${getPetDisplayName(slot.brain.profile, false)} missed you!`);
    }
  },
} satisfies Partial<BrainEventHandlerMap>;

const BOND_AND_PROGRESS_HANDLERS = {
  thought_fulfilled(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    slot.thoughtBubble.triggerFulfilledPop();
    host.world.audio.band.playThoughtFulfilledChime();
    slot.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.12;
    host.world.particles.burstGoldenHearts(scratchPos, 7);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0x9bf6ff], 14);
  },
  desire_started(_ev, ctx) {
    if (ctx.isLead) {
      ctx.host.world.audio.band.playDesireChime();
    }
  },
  quirk_emerged(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const qLabel = getPersonalityQuirkLabel(ev.quirk);
    host.world.audio.vocals.playWaveHello();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstGoldenHearts(scratchPos, 8);
    if (qLabel) {
      host.actions.showBondToast(`✨ ${getPetDisplayName(slot.brain.profile, true)} is a ${qLabel}!`, 3200, {
        tone: 'celebration',
        iconText: '✨ 💛',
      });
    }
  },
  bond_xp_gained(ev, ctx) {
    const { host, slot, isLead, scratchPos, scratchStampTarget } = ctx;
    const nowMs = host.nowMs ? host.nowMs() : performance.now();
    if (ev.earnedStamp || ev.fulfilledDesire || ev.moodMatch) {
      if (ev.earnedStamp || nowMs - ctx.lastMoodMatchCueMs > 1800) {
        ctx.lastMoodMatchCueMs = nowMs;
        slot.actor.triggerMoodCheer();
        slot.actor.getHeadWorldPosition(scratchPos);
        if (ev.earnedStamp) {
          host.world.audio.band.playGoldenStampChime();
          host.ar.xrInput.pulseHaptics('right', 0.36, 55);
          const pillarIdx = ev.pillar ? ALL_BOND_PILLARS.indexOf(ev.pillar) : -1;
          if (pillarIdx >= 0) {
            host.world.eggNest.getHotspotWorldPosition('stamp', pillarIdx, scratchStampTarget);
            host.world.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 8);
          } else {
            scratchStampTarget.set(host.world.nestPos.x, host.world.nestPos.y, host.world.nestPos.z);
            host.world.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 8);
          }
          host.world.particles.burstGoldenHearts(scratchPos, 9);
          const pillarMeta = ev.pillar ? BOND_PILLAR_META[ev.pillar] : null;
          if (pillarMeta) {
            const petName = getPetDisplayName(slot.brain.profile, true);
            const sparkSuffix = ev.usedReunionSpark ? ' ✨2×!' : '';
            host.actions.showBondToast(
              `${pillarMeta.emoji} ${petName} earned a Golden Stamp!${sparkSuffix}`,
              2800,
              {
                tone: 'celebration',
                iconText: `${pillarMeta.emoji} ⭐${ev.usedReunionSpark ? '✨' : ''}`,
              },
            );
          }
        } else {
          host.world.audio.band.playMoodMatchChime();
          host.world.audio.vocals.playChirp(0.92);
          host.world.particles.burstGoldenHearts(scratchPos, 8);
          host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff4b0, 0x62d9cb], 10);
        }
        if (isLead) host.actions.pulseBondBar();
      }
    } else if (ev.amount > 0) {
      slot.actor.getHeadWorldPosition(scratchPos);
      host.world.particles.burstHearts(scratchPos, 3);
      if (isLead) {
        host.world.audio.band.playWarmPlink(Math.floor(nowMs * 0.004) % 5);
        host.actions.pulseBondBar();
      }
    }
    host.pool.persistActiveRoster();
  },
  happy_satiated(_ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    const nowMs = host.nowMs ? host.nowMs() : performance.now();
    if (nowMs - ctx.lastSatiatedCueMs > 1600) {
      ctx.lastSatiatedCueMs = nowMs;
      slot.actor.getHeadWorldPosition(scratchPos);
      scratchPos.y += 0.08;
      host.world.particles.burstMusicalNotes(scratchPos, 5);
      host.world.audio.vocals.playContentedHum();
    }
  },
  reunion_spark_ready(_ev, ctx) {
    const { host, slot, scratchPos, scratchStampTarget } = ctx;
    host.world.audio.band.playReunionSparkFanfare();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstGoldenHearts(scratchPos, 10);
    scratchStampTarget.set(host.world.nestPos.x, host.world.nestPos.y, host.world.nestPos.z);
    host.world.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 7);
    host.actions.showBondToast('✨ Welcome back! Golden Stamps shine 2× bright!', 3200, {
      tone: 'celebration',
      iconText: '✨ 💛 💛',
    });
    host.pool.persistActiveRoster();
  },
  milestone_unlocked(ev, ctx) {
    const { host, slot, scratchPos, scratchStampTarget } = ctx;
    host.world.audio.band.playMilestoneStickerChime();
    host.ar.xrInput.pulseHaptics('right', 0.4, 60);
    slot.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstGoldenHearts(scratchPos, 10);
    scratchStampTarget.set(host.world.nestPos.x, host.world.nestPos.y, host.world.nestPos.z);
    host.world.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 9);
    host.actions.showBondToast(`${ev.milestone.emoji} Sticker: ${ev.milestone.label}!`, 3000, {
      tone: 'celebration',
      iconText: `${ev.milestone.emoji} ⭐`,
    });
    host.pool.persistActiveRoster();
  },
  milestone_invitation(ev, ctx) {
    const { host, slot, scratchPos } = ctx;
    host.world.audio.band.playMoodMatchChime();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff5b8, 0xffffff], 14);
    host.actions.showBondToast(
      `${ev.milestone.emoji} Ready to grow! ${ev.milestone.hintBySpecies[slot.speciesId]}`,
      3600,
      { tone: 'info', iconText: `${ev.milestone.emoji} ✨` },
    );
  },
  bond_level_up(ev, ctx) {
    const { host, slot, isLead, scratchPos, scratchStampTarget } = ctx;
    const sBrain = slot.brain;
    host.world.audio.band.playLevelUpFanfare();
    host.ar.xrInput.pulseHaptics('left', 0.46, 75);
    host.ar.xrInput.pulseHaptics('right', 0.46, 75);
    scratchPos.set(sBrain.x, sBrain.y + 0.35, sBrain.z);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0x45b7aa, 0xffffff], 32);
    host.world.particles.burstGoldenHearts(scratchPos, 10);
    scratchStampTarget.set(host.world.nestPos.x, host.world.nestPos.y, host.world.nestPos.z);
    host.world.particles.launchHeartSparkArc(scratchPos, scratchStampTarget, 10);
    slot.actor.triggerLevelUpReveal(ev.unlockedWearables[0]);
    if (isLead) host.actions.pulseBondBar();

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
    if (beaconSlot) host.ar.quickRing.triggerUnlockBeacon(beaconSlot);

    const details = getLevelUnlockDetails(ev.level);
    const unlockedNames = [...details.wearables.map((w) => w.label), ...details.tricks.map((t) => t.label)];
    if (ev.level === 7) unlockedNames.push('Rainbow Ball', 'Gift Bringer');
    if (ev.level === 8) unlockedNames.push('Xylophone', 'Sparkle Trail');
    const unlockSuffix = unlockedNames.length > 0 ? ` • New: ${unlockedNames.join(', ')}!` : '';
    const preferDress = ev.unlockedWearables.length > 0;
    const preferPlay = ev.unlockedTricks.length > 0 || hasXyloUnlock;
    host.actions.showBondToast(
      `💛 ${getPetDisplayName(sBrain.profile, true)} Lv ${ev.level}${unlockSuffix}`,
      4200,
      {
        tone: 'celebration',
        iconText: `💛 ${preferDress ? '👑' : '🎪'} ✨`,
        actionLabel: preferDress ? '👑 Try On!' : preferPlay ? '🎪 Try It!' : undefined,
        onAction:
          preferDress || preferPlay
            ? () => {
                if (host.session.hasInteractive2dHud()) host.hud.openFunTab(preferDress ? 'dressup' : 'play');
              }
            : undefined,
      },
    );
    host.pool.persistActiveRoster();
  },
  keepsake_tier_up(ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    host.world.audio.band.playKeepsakeUnlockChime();
    scratchPos.set(host.world.nestPos.x, host.world.nestPos.y + 0.22, host.world.nestPos.z);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0xfff09e, 0x62d9cb], 24);
    slot.brain.reactToNestInteraction('bloom', host.world.roomWorld.playArea);
    if (isLead) host.actions.pulseBondBar();
    const ksLabel = ev.keepsake
      ? `${ev.keepsake.emoji} New Keepsake: ${ev.keepsake.label}!`
      : `✦ Cozy Keepsake #${ev.tier}!`;
    host.actions.showBondToast(ksLabel, 3400, {
      tone: 'celebration',
      iconText: `${ev.keepsake?.emoji ?? '✦'} 🪺 ✨`,
    });
    host.pool.persistActiveRoster();
  },
  high_five_connect(ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    slot.actor.triggerMoodCheer();
    host.world.audio.vocals.playHighFiveSlap();
    host.world.audio.band.playMoodMatchChime();
    scratchPos.set(ev.x, ev.y, ev.z);
    host.world.particles.burstGoldenHearts(scratchPos, 12);
    host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 18);
    if (isLead) host.actions.pulseBondBar();
    host.pool.persistActiveRoster();
  },
  daily_visit_bonus(ev, ctx) {
    const { host, slot, isLead, scratchPos } = ctx;
    slot.actor.triggerMoodCheer();
    host.world.audio.band.playMoodMatchChime();
    slot.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstGoldenHearts(scratchPos, 10);
    if (isLead) host.actions.pulseBondBar();
    const sparkText =
      (ev.reunionBank ?? 0) > 0 ? ' ✨ Welcome-Back Spark Ready!' : ' A brand-new cozy day to play!';
    host.actions.showBondToast(`🌟 Day ${ev.visitDays} Together!${sparkText}`, 3200, {
      tone: 'celebration',
      iconText: (ev.reunionBank ?? 0) > 0 ? '🌟 💛 ✨' : '🌟 💛',
    });
    host.pool.persistActiveRoster();
  },
} satisfies Partial<BrainEventHandlerMap>;

const routeBasketEv = (ev: BasketToyBrainEvent, ctx: BrainEventDispatchContext): void =>
  handleBasketToyBrainEvent(ev, ctx.host, ctx.slot.speciesId, ctx.scratchPos);

export const BRAIN_EVENT_HANDLERS: BrainEventHandlerMap = {
  ...EGG_AND_LOCOMOTION_HANDLERS,
  ...AERIAL_AND_SPECIES_HANDLERS,
  ...PLAYDATE_HANDLERS,
  ...WINTER_HANDLERS,
  ...CARE_AND_TOY_HANDLERS,
  ...BOND_AND_PROGRESS_HANDLERS,
  mind_beat_fx: (ev, ctx) => handleMindBeatFxEvent(ev, ctx.host, ctx.scratchPos),
  mind_prop_poke: (ev, ctx) => handleMindPropPokeEvent(ev, ctx.host, ctx.scratchPos, ctx.slot.speciesId),
  basket_duck_play: routeBasketEv,
  basket_balloon_bat: routeBasketEv,
  basket_jack_poke: routeBasketEv,
  basket_plush_pickup: routeBasketEv,
  basket_toy_drop: routeBasketEv,
  dino_contact: handleDinoContactEvent,
};

/** Stateful, zero-GC router owning cue throttle timestamps & pre-allocated scratch vectors. */
export class BrainEventRouter implements BrainEventRouterPort {
  private readonly ctx: BrainEventDispatchContext;

  constructor(private readonly host: BrainEventHost) {
    const scratchPos = new THREE.Vector3();
    const celebrateHerdTierUp: BrainEventDispatchContext['celebrateHerdTierUp'] = (res, x, y, z) => {
      if (!res.tierUp) return;
      this.host.world.audio.band.playHerdTierFanfare();
      scratchPos.set(x, y + 0.14, z);
      this.host.world.particles.burstGoldenHearts(scratchPos, 10);
      this.host.actions.showBondToast(
        `💛 ${getHerdFamiliarityLabel(res.tier)}! Your dinos are closer friends!`,
        3400,
        { tone: 'celebration', iconText: '🐾 💛 ✨' },
      );
    };

    this.ctx = {
      host,
      slot: null as unknown as CompanionSlot,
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

  public dispatch(slot: CompanionSlot, events: readonly BrainEvent[]): void {
    if (events.length === 0) return;
    const sBrain = slot.brain;
    const sCfg = getSpeciesConfig(slot.speciesId);
    const ctx = this.ctx;
    ctx.slot = slot;
    ctx.isLead = slot.speciesId === this.host.pool.roster.activeSpeciesId;
    ctx.eggTapsToHatch = sCfg.eggTapsToHatch;
    ctx.caughtFishMidAirThisFrame = false;

    const isUnderTableMuffled = sBrain.state === 'UNDER_HIDE' || sBrain.state === 'UNDER_PEEK';
    const soundY = sBrain.y + sCfg.baseHeightMeters * 0.68;
    this.host.world.audio.pushSpeciesAndWorldSource(
      slot.speciesId,
      sBrain.x,
      soundY,
      sBrain.z,
      isUnderTableMuffled,
    );
    try {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const handler = BRAIN_EVENT_HANDLERS[ev.type] as (
          event: BrainEvent,
          context: BrainEventDispatchContext,
        ) => void;
        handler(ev, ctx);
      }
    } finally {
      this.host.world.audio.popSpeciesAndWorldSource();
    }
  }
}
