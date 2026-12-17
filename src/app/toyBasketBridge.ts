/**
 * Unified App-Layer Toy Basket Orchestration Bridge (`src/app/toyBasketBridge.ts`).
 *
 * Single deep module owning all cross-platform Toy Basket runtime wiring across
 * `playroomLoop.ts`, `playroomActions.ts`, `worldHotspots.ts`, `mindBridge.ts`, and `brainEventRouter.ts`:
 *  - Living Room & AR automatic placement synchronization (`syncToyBasketPlacement`)
 *  - Per-frame simulation stepping, spatial audio, particles & Playdate Jack-in-the-Box startles (`stepToyBasketWithFeedback`)
 *  - Direct 3D basket / toy taps, Room-menu & Quest 3 Quick Ring actions (`triggerToyBasketAction`, `handleToyBasketHit`)
 *  - Autonomous Dino Mind basket picks (`handleMindPickBasketToy`) & BrainEvent routing (`handleBasketToyBrainEvent`)
 */

import * as THREE from 'three';
import type { SpeciesId } from '../core/domain/species.ts';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import { clampToPlayArea, isPointInNestZone, isPointWalkable } from '../core/navigation/roomGraph.ts';
import {
  computeDefaultArBasketSpot,
  isBalloonCelebrateStreak,
  TOY_BASKET_RADIUS,
  type BasketToyBrainEvent,
  type BasketToyKind,
  type BasketToyStimulus,
} from '../core/sims/toyBasketSim.ts';
import type {
  BandJamPort,
  CompanionPoolPort,
  LivingRoomPort,
  PlayroomActionsPort,
  SessionPort,
  WorldSubsystemsPort,
} from './playroomRuntime.ts';

export type { BasketToyBrainEvent };

/** Filters the active Basket Toy stimulus so Playdate buddies only pile in for Jack-in-the-Box or if carrying. */
export function resolveBasketStimulusForSlot(
  stim: BasketToyStimulus | null,
  speciesId: SpeciesId,
  leadSpeciesId: SpeciesId,
  playdateActive: boolean,
): BasketToyStimulus | null {
  if (!stim) return null;
  if (stim.phase === 'carried') return stim.carrierSpecies === speciesId ? stim : null;
  if (stim.kind === 'jack_box' || !playdateActive) return stim;
  const preferred = stim.pickerSpecies ?? leadSpeciesId;
  return speciesId === preferred ? stim : null;
}

export interface ToyBasketPlacementHost {
  readonly world: Pick<WorldSubsystemsPort, 'roomWorld' | 'toys' | 'toySims' | 'nestPos'>;
  readonly livingRoom?: LivingRoomPort;
  readonly session?: Pick<SessionPort, 'is3DLivingRoomVisible' | 'isActivePlay'>;
}

export interface ToyBasketStepHost {
  readonly world: Pick<WorldSubsystemsPort, 'roomWorld' | 'toySims' | 'particles' | 'audio'>;
  readonly pool?: Pick<CompanionPoolPort, 'activeSlots' | 'getActiveSlotBySpecies'>;
}

export interface ToyBasketHitHost {
  readonly world: Pick<WorldSubsystemsPort, 'roomWorld' | 'toySims' | 'particles' | 'audio'>;
  readonly gimmicks?: Pick<GimmickCoordinator, 'activate'>;
  readonly pool?: Pick<CompanionPoolPort, 'brain' | 'getGimmickCtx'>;
  readonly actions?: Pick<PlayroomActionsPort, 'showBondToast'>;
}

export interface ToyBasketActionHost extends ToyBasketHitHost {
  readonly world: Pick<
    WorldSubsystemsPort,
    'roomWorld' | 'toys' | 'toySims' | 'particles' | 'audio' | 'nestPos' | 'playerHeadWorld'
  >;
  readonly session?: Pick<SessionPort, 'is3DLivingRoomVisible'>;
  readonly actions?: Pick<PlayroomActionsPort, 'showBondToast' | 'updateHintForState' | 'updateTabletHint'>;
}

export interface ToyBasketMindHost {
  readonly world: Pick<WorldSubsystemsPort, 'toySims' | 'particles' | 'audio'> & {
    readonly roomWorld?: WorldSubsystemsPort['roomWorld'];
  };
  readonly livingRoom?: LivingRoomPort;
  readonly bandJam?: Pick<BandJamPort, 'isActive'>;
  readonly gimmicks?: Pick<GimmickCoordinator, 'activate'>;
  readonly pool?: Pick<CompanionPoolPort, 'getGimmickCtx'>;
  readonly actions?: Pick<PlayroomActionsPort, 'showBondToast'>;
}

export interface ToyBasketBrainEventHost {
  readonly world: Pick<WorldSubsystemsPort, 'roomWorld' | 'toySims' | 'particles' | 'audio'>;
  readonly pool?: Pick<CompanionPoolPort, 'persistActiveRoster'>;
  readonly actions?: Pick<PlayroomActionsPort, 'showBondToast'>;
}

interface ToyBasketToastAudioHost {
  readonly world: Pick<WorldSubsystemsPort, 'audio'>;
  readonly actions?: Pick<PlayroomActionsPort, 'showBondToast'>;
}

const SCRATCH_SPOT = { x: 0, y: 0, z: 0 };
const SCRATCH_POS = new THREE.Vector3();
const SCRATCH_MOUTH = new THREE.Vector3();
const SCRATCH_TALON = new THREE.Vector3();
const SCRATCH_STEP_OPTS: {
  carrierMouth: THREE.Vector3 | null;
  carrierTalon: THREE.Vector3 | null;
  carrierIsFlyer: boolean;
} = { carrierMouth: null, carrierTalon: null, carrierIsFlyer: false };

const DUCK_COLORS = [0xffd43b, 0xff7f32, 0xffffff];
const BALLOON_COLORS = [0xff7896, 0xffe066, 0xffffff];
const BALLOON_CELEBRATE_COLORS = [0xff7896, 0xffd43b, 0x62d9cb, 0x95a8f2, 0xffffff];
const JACK_POP_COLORS = [0xffd43b, 0xf26b5b, 0x34bfb3, 0x95a8f2, 0xffffff];
const BASKET_SPARKLE_COLORS = [0x62d9cb, 0xf59e0b, 0xff8577, 0xffd43b];

const BASKET_TOY_TOAST_META: Record<
  BasketToyKind,
  { readonly playerMsg: string; readonly dinoMsg: string; readonly iconText: string }
> = {
  squeaky_duck: {
    playerMsg: '🧺 Squeaky Duck popped out! Tap to squeak!',
    dinoMsg: '🧺 Your dino picked the Squeaky Duck!',
    iconText: '🧺 🐥 ✨',
  },
  keepy_balloon: {
    playerMsg: '🧺 Keepy-Uppy Balloon! Tap to bounce it up!',
    dinoMsg: '🧺 Your dino picked the Keepy-Uppy Balloon!',
    iconText: '🧺 🎈 ✨',
  },
  jack_box: {
    playerMsg: '🧺 Musical Jack-in-the-Box! Wait for the POP!',
    dinoMsg: '🧺 Your dino wound up the Jack-in-the-Box!',
    iconText: '🧺 🎪 ✨',
  },
  cuddle_plush: {
    playerMsg: '🧺 Cozy Snuggle Plushie! Watch your dino carry it!',
    dinoMsg: '🧺 Your dino picked the Cozy Snuggle Plushie!',
    iconText: '🧺 🧸 💛',
  },
};

function playToyPopAudioAndToast(host: ToyBasketToastAudioHost, kind: BasketToyKind, byDino: boolean): void {
  const { toys } = host.world.audio;
  // Note: jack_box wind note 0 emits on the first stepJackBox tick, avoiding a double Note 0 on pop!
  if (kind === 'squeaky_duck') toys.playRubberDuckSqueak(byDino ? 1.04 : 1.06);
  else if (kind === 'keepy_balloon') toys.playBalloonBoing(1, false);
  else if (kind === 'cuddle_plush') toys.playPlushieCuddleChime();

  const meta = BASKET_TOY_TOAST_META[kind];
  host.actions?.showBondToast?.(byDino ? meta.dinoMsg : meta.playerMsg, byDino ? 2200 : 2300, {
    tone: byDino ? 'info' : 'action',
    iconText: meta.iconText,
  });
}

/** Keeps the portable Toy Basket synced cleanly across 3D Living Room, AR/Photo Playroom & Menu Showcase. */
export function syncToyBasketPlacement(host: ToyBasketPlacementHost, hidingNestAndDinos: boolean): void {
  const basket = host.world.toySims.basket;
  if (!basket) return;
  const lrActor = host.livingRoom?.livingRoomActor;
  const isActive = host.session?.isActivePlay?.() ?? true;
  if (hidingNestAndDinos || !isActive) {
    if (basket.placed) basket.hideBasket();
    lrActor?.setStaticToyBasketHidden?.(false);
    return;
  }

  const area = host.world.roomWorld?.playArea;
  if (!area) return;
  const lrVisible = host.session?.is3DLivingRoomVisible?.() ?? false;
  if (lrVisible) {
    if (!basket.placed || basket.placementMode !== 'living_room') {
      basket.placeInLivingRoom(area.floorY);
    } else {
      basket.basketY = area.floorY;
    }
    const loaded =
      typeof host.world.toys?.isToyBasketLoaded === 'function' && host.world.toys.isToyBasketLoaded();
    lrActor?.setStaticToyBasketHidden?.(loaded);
  } else {
    lrActor?.setStaticToyBasketHidden?.(false);
    const overlapsNest =
      basket.placed &&
      area.nestZone !== undefined &&
      isPointInNestZone(area.nestZone, basket.basketX, basket.basketZ, TOY_BASKET_RADIUS + 0.06);
    if (!basket.placed || basket.placementMode !== 'ar' || overlapsNest) {
      const nest = host.world.nestPos ?? { x: 0, y: area.floorY, z: 0 };
      computeDefaultArBasketSpot(nest, area, SCRATCH_SPOT);
      const faceYaw = Math.atan2(nest.x - SCRATCH_SPOT.x, nest.z - SCRATCH_SPOT.z);
      basket.placeInAr(SCRATCH_SPOT.x, SCRATCH_SPOT.y, SCRATCH_SPOT.z, faceYaw, true);
    } else {
      basket.basketY = area.floorY;
    }
  }
}

/** Steps `ToyBasketSim` and dispatches spatial audio, particles, and Playdate Jack-in-the-Box startles. */
export function stepToyBasketWithFeedback(host: ToyBasketStepHost, dt: number): void {
  const { toySims, roomWorld, audio, particles } = host.world;
  const basket = toySims.basket;
  if (!roomWorld || !basket || typeof toySims.stepBasket !== 'function') return;

  const carrierSid = basket.carrierSpecies;
  const carrierSlot = carrierSid ? host.pool?.getActiveSlotBySpecies?.(carrierSid) : undefined;
  const stillCarrying =
    carrierSlot !== null &&
    carrierSlot !== undefined &&
    carrierSlot.brain.state === 'BASKET_TOY_PLAY' &&
    (carrierSlot.lastSnapshot === null ||
      carrierSlot.lastSnapshot.carryingBasketToyKind === basket.activeKind);
  if (basket.phase === 'carried' && !stillCarrying) {
    // Carrier was interrupted (pet/beckon/treat) or dismissed from Playdate -> drop cleanly to floor!
    basket.dinoDropCarriedToy(basket.x, roomWorld.playArea.floorY, basket.z, false);
  }
  if (basket.phase === 'carried' && carrierSlot) {
    carrierSlot.actor.getMouthWorldPosition(SCRATCH_MOUTH);
    carrierSlot.actor.getTalonWorldPosition(SCRATCH_TALON);
    SCRATCH_STEP_OPTS.carrierMouth = SCRATCH_MOUTH;
    SCRATCH_STEP_OPTS.carrierTalon = SCRATCH_TALON;
    SCRATCH_STEP_OPTS.carrierIsFlyer = carrierSlot.speciesId === 'ptero_mini';
  } else {
    SCRATCH_STEP_OPTS.carrierMouth = null;
    SCRATCH_STEP_OPTS.carrierTalon = null;
    SCRATCH_STEP_OPTS.carrierIsFlyer = false;
  }

  const events = toySims.stepBasket(dt, roomWorld.playArea, SCRATCH_STEP_OPTS);
  const activeSlots = host.pool?.activeSlots;
  for (let i = 0; i < events.length; i++) {
    const bev = events[i];
    if (bev.type === 'basket_duck_squeak') {
      audio.pushWorldSource(bev.x, bev.y + 0.06, bev.z, false);
      try {
        audio.toys.playRubberDuckSqueak(bev.pitchSeed);
      } finally {
        audio.popWorldSource();
      }
      SCRATCH_POS.set(bev.x, bev.y + 0.08, bev.z);
      particles.burstSparkles(SCRATCH_POS, DUCK_COLORS, 7);
    } else if (bev.type === 'basket_jack_wind_note') {
      audio.pushWorldSource(bev.x, bev.y, bev.z, false);
      try {
        audio.toys.playJackBoxWindNote(bev.noteIndex);
      } finally {
        audio.popWorldSource();
      }
      SCRATCH_POS.set(bev.x, bev.y + 0.06, bev.z);
      particles.burstMusicalNotes(SCRATCH_POS, 2, true);
    } else if (bev.type === 'basket_jack_pop') {
      audio.pushWorldSource(bev.x, bev.y, bev.z, false);
      try {
        audio.toys.playJackBoxPop();
      } finally {
        audio.popWorldSource();
      }
      SCRATCH_POS.set(bev.x, bev.y + 0.08, bev.z);
      particles.burstSparkles(SCRATCH_POS, JACK_POP_COLORS, 22);
      if (activeSlots) {
        for (let di = 0; di < activeSlots.length; di++) {
          activeSlots[di].brain.triggerJackBoxStartle(bev.x, bev.z);
        }
      }
    }
  }
}

/** Handles direct 3D ray clicks, touch taps, and Quest 3 bare-hand pokes on the basket or active toy. */
export function handleToyBasketHit(host: ToyBasketHitHost, hit: 'basket' | 'active_toy'): boolean {
  const { world, gimmicks, pool, actions } = host;
  const basket = world.toySims.basket;
  const leadBrain = pool?.brain;
  const area = world.roomWorld?.playArea;
  if (!basket || !area || !leadBrain?.isHatchedAndReady()) return false;

  if (hit === 'active_toy') {
    if (gimmicks && pool?.getGimmickCtx) {
      gimmicks.activate('toy_basket', pool.getGimmickCtx(), { phase: 'active' });
    }
    const kind = basket.interactWithActiveToy(area, leadBrain.x, leadBrain.z);
    if (!kind) return false;
    SCRATCH_POS.set(basket.x, basket.y + 0.1, basket.z);
    world.audio.pushWorldSource(basket.x, basket.y + 0.08, basket.z, false);
    try {
      if (kind === 'squeaky_duck') {
        world.audio.toys.playRubberDuckSqueak(0.96 + Math.random() * 0.22);
        world.particles.burstSparkles(SCRATCH_POS, DUCK_COLORS, 10);
      } else if (kind === 'keepy_balloon') {
        const streak = basket.balloonRallyStreak;
        const celebrate = isBalloonCelebrateStreak(streak);
        world.audio.toys.playBalloonBoing(streak, celebrate);
        world.particles.burstSparkles(
          SCRATCH_POS,
          celebrate ? BALLOON_CELEBRATE_COLORS : BALLOON_COLORS,
          celebrate ? 18 : 10,
        );
        if (celebrate) {
          actions?.showBondToast?.(`🎈 Keepy-Uppy Streak ×${streak}!! ✨`, 2100, {
            tone: 'celebration',
            iconText: '🎈 🌟 ✨',
          });
        }
      } else if (kind === 'jack_box') {
        if (basket.jackLastNoteIdx >= 0) {
          world.audio.toys.playJackBoxWindNote(basket.jackLastNoteIdx);
        }
        world.particles.burstMusicalNotes(SCRATCH_POS, 3, true);
      } else {
        world.audio.toys.playPlushieCuddleChime();
        world.particles.burstHearts(SCRATCH_POS, 7);
      }
    } finally {
      world.audio.popWorldSource();
    }
    return true;
  }

  // Tapped the Woven Toy Basket itself -> pop out the next surprise toy!
  if (gimmicks && pool?.getGimmickCtx) {
    gimmicks.activate('toy_basket', pool.getGimmickCtx(), { phase: 'active' });
  }
  const nextKind = basket.pickNextKindForPlayer();
  basket.popToyOut(nextKind, area, leadBrain.x, leadBrain.z, false);
  SCRATCH_POS.set(basket.basketX, basket.basketY + 0.24, basket.basketZ);
  world.particles.burstSparkles(SCRATCH_POS, BASKET_SPARKLE_COLORS, 16);
  world.audio.pushWorldSource(basket.basketX, basket.basketY + 0.2, basket.basketZ, false);
  try {
    world.audio.world.playBasketRustle();
    playToyPopAudioAndToast(host, nextKind, false);
  } finally {
    world.audio.popWorldSource();
  }
  return true;
}

/** Room-menu & Quest 3 Quick Ring trigger: places/moves basket in AR and pops a surprise toy! */
export function triggerToyBasketAction(host: ToyBasketActionHost, customPos?: THREE.Vector3): void {
  const { world, pool, session } = host;
  const brain = pool?.brain;
  const basket = world.toySims.basket;
  const area = world.roomWorld?.playArea;
  if (!basket || !area || !brain?.isHatchedAndReady()) return;

  if (typeof world.toys?.ensureToyBasketLoaded === 'function') {
    void world.toys.ensureToyBasketLoaded();
  }
  const isArMode = !(session?.is3DLivingRoomVisible?.() ?? false);
  const head = world.playerHeadWorld ?? { x: 0, y: 1.4, z: 1.2 };

  if (isArMode) {
    if (customPos) {
      const clamped = clampToPlayArea(area, customPos.x, customPos.z);
      const validCustom =
        isPointWalkable(area, clamped.x, clamped.z, false) &&
        !(area.nestZone && isPointInNestZone(area.nestZone, clamped.x, clamped.z, TOY_BASKET_RADIUS + 0.08));
      if (validCustom) {
        const faceYaw = Math.atan2(head.x - clamped.x, head.z - clamped.z);
        basket.placeInAr(clamped.x, area.floorY, clamped.z, faceYaw, true);
      } else {
        const nest = world.nestPos ?? { x: 0, y: area.floorY, z: 0 };
        computeDefaultArBasketSpot(nest, area, SCRATCH_SPOT);
        const faceYaw = Math.atan2(head.x - SCRATCH_SPOT.x, head.z - SCRATCH_SPOT.z);
        basket.placeInAr(SCRATCH_SPOT.x, SCRATCH_SPOT.y, SCRATCH_SPOT.z, faceYaw, true);
      }
    } else if (!basket.placed || basket.placementMode !== 'ar') {
      const nest = world.nestPos ?? { x: 0, y: area.floorY, z: 0 };
      computeDefaultArBasketSpot(nest, area, SCRATCH_SPOT);
      const faceYaw = Math.atan2(head.x - SCRATCH_SPOT.x, head.z - SCRATCH_SPOT.z);
      basket.placeInAr(SCRATCH_SPOT.x, SCRATCH_SPOT.y, SCRATCH_SPOT.z, faceYaw, true);
    }
  } else if (!basket.placed) {
    basket.placeInLivingRoom(area.floorY);
  }

  handleToyBasketHit(host, 'basket');
  host.actions?.updateHintForState?.();
  host.actions?.updateTabletHint?.();
}

/** Autonomous Dino Mind basket raid: picks a species-weighted toy in BOTH Living Room and AR! */
export function handleMindPickBasketToy(
  host: ToyBasketMindHost,
  speciesId: SpeciesId,
  toPlayerX: number,
  toPlayerZ: number,
  scratchPos: THREE.Vector3,
): void {
  const basket = host.world.toySims.basket;
  if (!basket?.placed || host.bandJam?.isActive?.()) return;
  host.livingRoom?.livingRoomController.triggerBasketWiggle();
  host.world.audio.world.playBasketRustle();
  host.world.particles.burstSparkles(scratchPos, BASKET_SPARKLE_COLORS, 16);
  const area = host.world.roomWorld?.playArea;
  if (!area) return;
  if (host.gimmicks && host.pool?.getGimmickCtx) {
    host.gimmicks.activate('toy_basket', host.pool.getGimmickCtx(), { phase: 'active' });
  }
  const picked = basket.pickKindForDino(speciesId);
  basket.popToyOut(picked, area, toPlayerX, toPlayerZ, true, speciesId);
  playToyPopAudioAndToast(host, picked, true);
}

/** Routes dino-initiated Basket Toy BrainEvents into `ToyBasketSim`, audio, particles & toasts. */
export function handleBasketToyBrainEvent(
  ev: BasketToyBrainEvent,
  host: ToyBasketBrainEventHost,
  speciesId: SpeciesId,
  scratchPos: THREE.Vector3,
): void {
  const basket = host.world.toySims.basket;
  if (!basket) return;
  switch (ev.type) {
    case 'basket_duck_play':
      basket.dinoPlayDuck(speciesId, ev.dirX, ev.dirZ, ev.carryNow);
      host.world.audio.toys.playRubberDuckSqueak(0.95 + Math.random() * 0.22);
      scratchPos.set(ev.x, ev.y + 0.08, ev.z);
      host.world.particles.burstSparkles(scratchPos, DUCK_COLORS, 8);
      if (!ev.carryNow) host.pool?.persistActiveRoster?.();
      break;
    case 'basket_balloon_bat': {
      const area = host.world.roomWorld?.playArea;
      if (!area) break;
      const res = basket.batBalloon(ev.towardX, ev.towardZ, true, area);
      host.world.audio.toys.playBalloonBoing(res.streak, res.celebrate);
      scratchPos.set(ev.x, ev.y + 0.1, ev.z);
      host.world.particles.burstSparkles(
        scratchPos,
        res.celebrate ? BALLOON_CELEBRATE_COLORS : BALLOON_COLORS,
        res.celebrate ? 18 : 9,
      );
      if (res.celebrate) {
        host.actions?.showBondToast?.(`🎈 Keepy-Uppy Streak ×${res.streak}!! ✨`, 2100, {
          tone: 'celebration',
          iconText: '🎈 🌟 ✨',
        });
      }
      host.pool?.persistActiveRoster?.();
      break;
    }
    case 'basket_jack_poke':
      basket.dinoPokeJackBox();
      break;
    case 'basket_plush_pickup':
      basket.dinoPickUpToy(speciesId);
      host.world.audio.toys.playPlushieCuddleChime();
      scratchPos.set(ev.x, ev.y + 0.08, ev.z);
      host.world.particles.burstHearts(scratchPos, 5);
      break;
    case 'basket_toy_drop':
      basket.dinoDropCarriedToy(ev.x, ev.y, ev.z, ev.atNest);
      host.world.audio.toys.playPlushieCuddleChime();
      scratchPos.set(ev.x, ev.y + 0.1, ev.z);
      host.world.particles.burstHearts(scratchPos, 8);
      host.actions?.showBondToast?.(
        ev.atNest
          ? '🧸 Tucked the Cozy Plushie by the Nest! 💛'
          : '🧸 Your dino brought you the Cozy Plushie! 💛',
        2200,
        { tone: 'celebration', iconText: ev.atNest ? '🧸 🪺 💛' : '🧸 💛 ✨' },
      );
      host.pool?.persistActiveRoster?.();
      break;
  }
}
