/**
 * Cross-Platform Playroom Gameplay Actions & HUD Hints (`src/app/playroomActions.ts`).
 *
 * Deep module owning:
 *  - Deduplicated Desktop + Tablet/Handheld gameplay triggers (tools, tricks, wearables, costumes,
 *    naps, couch hops, hideout, xylophone, hand/screen perch, thermal, hoops, groom, spar, melon
 *    bowling, Brachiosaurus peek/hug/stomp, high roost, wall cling, soap bubbles).
 *  - Scoped gimmick audio timers (cancelled automatically by `GimmickCoordinator` on dismiss/preempt).
 *  - Desktop & Tablet HUD hint/status readouts, celebration toasts, bond-bar pulses, Stamp Card
 *    toggling, and Winter Snowball edge-frost splash feedback.
 */

import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BubblePopEvent } from '../core/sims/bubbleSim.ts';
import type { PlayroomToySims } from '../core/sims/playroomToysSim.ts';
import type { GimmickCoordinator, GimmickId } from '../core/gameplay/gimmickCoordinator.ts';
import type { CelebrationToastOptions, DesktopTool } from '../core/hud/kidMenu.ts';
import type { BrainState, HandPerchSide } from '../core/brain/petBrain.ts';
import {
  clearAllWearables,
  getBondProgress,
  getPetDisplayName,
  isXylophoneUnlocked,
  toggleCostumeSet,
  toggleEquipWearable,
  type CostumeSetId,
  type TrickId,
  type WearableId,
} from '../core/domain/petState.ts';
import type { PlaydateDirector } from '../core/gameplay/playdateDirector.ts';
import { getEffectiveEquippedWearable, isSantaWearable } from '../core/domain/seasons.ts';
import { getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { computeForwardFloorSpot } from '../core/input/tabletGestures.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';
import type { ToyManager } from '../render/toys/toyManager.ts';
import type { EntryScreen } from '../ui/entryScreen.ts';
import type { PlayroomHud, PlayroomHudCallbacks, PlayroomHudLayout } from '../ui/playroomHud.ts';
import type { StampCardModal } from '../ui/stampCardModal.ts';
import type { RoomWorld } from '../xr/spatial/roomWorld.ts';
import { BUBBLE_RAINBOW_COLORS } from './brainEventRouter.ts';
import type { CompanionPool } from './companionPool.ts';
import type { DesktopPerchHandRig } from './playroomLoop.ts';
import type { SessionController } from './sessionController.ts';

export type HudActionSource = 'desktop' | 'tablet';

export interface PlayroomActionsHost {
  readonly container: HTMLElement;
  readonly controls: OrbitControls;
  readonly roomWorld: RoomWorld;
  readonly toys: ToyManager;
  readonly toySims: PlayroomToySims;
  readonly particles: ParticlePool;
  readonly audio: AudioEngine;
  readonly playdateDirector: PlaydateDirector;
  readonly desktopRightHand: DesktopPerchHandRig;
  readonly desktopLeftHand: DesktopPerchHandRig;
  readonly arRightPerchRing: THREE.Mesh;
  readonly arLeftPerchRing: THREE.Mesh;
  readonly playerHeadWorld: THREE.Vector3;
  readonly nestPos: { x: number; y: number; z: number };

  readonly getPool: () => CompanionPool;
  readonly getSession: () => SessionController;
  readonly getGimmicks: () => GimmickCoordinator;
  readonly getEntryScreen?: () => EntryScreen;
  readonly getDesktopHud: () => PlayroomHud;
  readonly getHandheldHud: () => PlayroomHud;
  readonly getStampCard: () => StampCardModal;
  readonly isWinterSeasonActive: () => boolean;
}

const SPECIES_BUBBLE_CHASE_HINTS: Record<SpeciesId, string> = {
  rex_baby: 'Chasing floating rainbow Soap Bubbles to leap-snap!',
  ptero_mini: 'Spotted floating Soap Bubbles! Swooping in to pop them mid-air!',
  trike_baby: 'Trotting after a giant Soap Bubble for a gentle nose-horn boop!',
  brachio_baby: 'Stretching tall to nose-pop floating Soap Bubbles & puff giant bubbles back!',
};

const SPECIES_DEFAULT_DESKTOP_HINTS: Record<SpeciesId, string | null> = {
  rex_baby: null,
  ptero_mini:
    'H/L = Hand Shuttle • C = Clap • T = Thermal • G = Hoops • R = High Roost • W = Wall Cling • P = Groom • 7 = Fish • 8 = Amber!',
  trike_baby:
    'B = Play-Spar Boop • N = Melon Bowling • P = Scratch Frill • 9 = Fern • 0 = Melon • Drag over frill or horns!',
  brachio_baby:
    'A = Leaf Branch • D = Flower Ring • E = Peek Table • Q = Neck Hug • S = Stomp Dance • P = Rub Neck!',
};

const DESKTOP_TOOL_HINTS: Record<Exclude<DesktopTool, 'hand'>, string> = {
  snowball:
    '❄️ Click a dino to snow-boop it, click the floor to roll snowballs, or toss 3 in one spot to build & SMASH a Mini Snowman!',
  bubbles: 'Click or drag anywhere to blow shimmering Soap Bubbles! Click bubbles to pop them!',
  firefly: 'Glide your mouse across the floor or sofa to lead the glowing Firefly!',
  fish: 'Click anywhere in the room to toss a shimmering Fish high into the air for a mid-air catch!',
  amber: 'Click anywhere in the room to toss a glinting Amber Gem for talon-scavenger fetch!',
  fern: 'Click on the floor to toss a Crunchy Leafy Fern — Baby Triceratops favorite!',
  melon: 'Click on the floor to roll a Prehistoric Melon & spawn 3 Soft Bowling Blocks!',
  leaf_branch:
    'Click anywhere to hold/toss a Treetop Leaf-Branch — watch Baby Brachio stretch high to nibble it!',
  flower_ring: 'Click to toss a glowing Flower Ring onto Baby Brachio’s long neck!',
  tug_rope: 'Click & drag to wiggle and tug! Pull hard to pop free, or let go mid-tug to watch T-Rex tumble!',
  ball: 'Click anywhere in the room to throw the Fetch Ball!',
  pepper: 'Click on the floor to toss a Spicy Volcano Pepper!',
  berry: 'Click on the floor to toss a Prehistoric Berry!',
  biscuit: 'Click on the floor to toss a Dino-Biscuit!',
};

const TABLET_TOOL_HINTS: Record<Exclude<DesktopTool, 'hand'>, string> = {
  snowball: '❄️ Flick up or tap a dino/floor to throw snowballs & build a Snowman!',
  bubbles: '🫧 Tap or drag anywhere to blow shimmering Soap Bubbles!',
  ball: '🎾 Flick up or tap the floor to throw the ball!',
  firefly: '✨ Hold & drag your finger to lead the firefly!',
  fish: '🐟 Flick up to toss a fish for a mid-air catch!',
  amber: '💎 Flick up or tap floor to toss a shiny Amber Gem!',
  fern: '🌿 Flick up or tap floor to toss a Crunchy Leafy Fern!',
  melon: '🍈 Flick up or tap floor to roll a Melon & bowl blocks!',
  leaf_branch: '🌿 Flick up or tap to toss a Treetop Leaf-Branch for Baby Brachio!',
  flower_ring: '⭕ Flick up or tap to toss a glowing Flower Ring onto Brachio’s long neck!',
  tug_rope: '🪢 Hold & drag to play Tug-of-War — lift your finger mid-tug to watch T-Rex tumble!',
  pepper: '🌶️ Flick up or tap floor — watch out for the sneeze!',
  berry: '🫐 Flick up or tap the floor to feed your dino!',
  biscuit: '🫐 Flick up or tap the floor to feed your dino!',
};

export class PlayroomActions {
  private desktopRightHandOffered = false;
  private desktopLeftHandOffered = false;
  private groomToggleWing = false;

  private readonly gimmickAudioTimers = new Map<GimmickId, ReturnType<typeof setTimeout>[]>();
  private frostSplashEl: HTMLDivElement | null = null;
  private frostSplashTimer: ReturnType<typeof setTimeout> | null = null;

  // Reusable scratch vectors (zero per-call allocation on hot actions)
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchCarryPos = new THREE.Vector3();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchCamFwd = new THREE.Vector3();
  private readonly scratchCamRight = new THREE.Vector3();
  private readonly scratchCamUp = new THREE.Vector3();

  constructor(private readonly host: PlayroomActionsHost) {
    if (typeof document !== 'undefined') {
      const el = document.createElement('div');
      el.className = 'frost-splash-overlay';
      el.setAttribute('aria-hidden', 'true');
      host.container.appendChild(el);
      this.frostSplashEl = el;
    }
  }

  public isDesktopRightHandOffered(): boolean {
    return this.desktopRightHandOffered;
  }

  public isDesktopLeftHandOffered(): boolean {
    return this.desktopLeftHandOffered;
  }

  public bindToyCallbacks(): void {
    const { host } = this;
    host.toys.onBallBounce = (intensity, rainbowNoteIdx, pos) => {
      const playBounce = () => {
        if (rainbowNoteIdx !== undefined) {
          host.audio.playRainbowBallChime(rainbowNoteIdx, intensity);
        } else {
          host.audio.playBallBounce(intensity);
        }
      };
      if (pos) {
        host.audio.withWorldSource(pos.x, pos.y, pos.z, false, playBounce);
      } else {
        playBounce();
      }
      if (rainbowNoteIdx !== undefined && pos) {
        host.particles.burstSparkles(pos, [0xf05454, 0xff9a3c, 0xffe054, 0x4cc97a, 0x45b8e6, 0xa774f5], 8);
      }
    };
    host.toys.onXylophoneNote = (barIndex, pos) => {
      host.audio.withWorldSource(pos.x, pos.y, pos.z, false, () => {
        host.audio.playXylophoneBar(barIndex);
      });
      host.particles.burstMusicalNotes(pos, 5, true);
    };
    host.toys.onFireflyTrail = (pos) => {
      host.particles.spawnFireflyMote(pos);
    };
    host.toys.onFishTrail = (pos) => {
      host.particles.burstSparkles(pos, [0xa6f0ff, 0xe8fbff, 0x7be6da], 2);
    };
    host.toys.onThermalMote = (pos) => {
      host.particles.spawnFireflyMote(pos);
    };
    host.toys.onAmberGlint = (pos) => {
      host.particles.burstSparkles(pos, [0xffd466, 0xf5a623, 0xffffff], 2);
    };
    host.toys.onMelonBlockStrike = (pinsKnocked, pos) => {
      const pool = host.getPool();
      const trikeSlot = pool.getActiveSlotBySpecies('trike_baby');
      (trikeSlot?.brain ?? pool.brain).notifyMelonStrike(pinsKnocked, pos.x, pos.y, pos.z);
      if (pool.isPlaydateActive()) {
        host.playdateDirector.notifyMelonStrike(pool.activeMembers, 'trike_baby');
      }
    };
  }

  public dispose(): void {
    for (const id of this.gimmickAudioTimers.keys()) {
      this.cancelGimmickAudioTimers(id);
    }
    this.gimmickAudioTimers.clear();
    if (this.frostSplashTimer !== null) {
      globalThis.clearTimeout(this.frostSplashTimer);
      this.frostSplashTimer = null;
    }
    this.frostSplashEl?.remove();
    this.frostSplashEl = null;
  }

  // ---- Scoped Gimmick Audio Timers ----

  public cancelGimmickAudioTimers(id: GimmickId): void {
    const list = this.gimmickAudioTimers.get(id);
    if (!list || list.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      globalThis.clearTimeout(list[i]);
    }
    list.length = 0;
  }

  public scheduleGimmickAudio(id: GimmickId, delayMs: number, fn: () => void): void {
    const existing = this.gimmickAudioTimers.get(id);
    const list = existing ?? [];
    if (!existing) {
      this.gimmickAudioTimers.set(id, list);
    }
    const tid = globalThis.setTimeout(() => {
      const idx = list.indexOf(tid);
      if (idx >= 0) list.splice(idx, 1);
      if (this.host.getGimmicks().isActiveOrResting(id)) {
        fn();
      }
    }, delayMs);
    list.push(tid);
  }

  // ---- Perch Offer State ----

  public clearDesktopHandPerchOffers(): void {
    const desktopHud = this.host.getDesktopHud();
    if (this.desktopRightHandOffered) {
      this.desktopRightHandOffered = false;
      this.host.desktopRightHand.group.visible = false;
      desktopHud.setHandPerchOffered('right', false);
    }
    if (this.desktopLeftHandOffered) {
      this.desktopLeftHandOffered = false;
      this.host.desktopLeftHand.group.visible = false;
      desktopHud.setHandPerchOffered('left', false);
    }
  }

  public clearHandPerchOffersState(): void {
    const session = this.host.getSession();
    const desktopHud = this.host.getDesktopHud();
    this.desktopRightHandOffered = false;
    this.desktopLeftHandOffered = false;
    this.host.desktopRightHand.group.visible = false;
    this.host.desktopLeftHand.group.visible = false;
    this.host.arRightPerchRing.visible = false;
    this.host.arLeftPerchRing.visible = false;
    session.syncScreenPerchOffer(false);
    desktopHud.setHandPerchOffered('right', false);
    desktopHud.setHandPerchOffered('left', false);
  }

  // ---- HUD Feedback, Toasts, Stamp Card & Hints ----

  public openStampCard(): void {
    const session = this.host.getSession();
    const pool = this.host.getPool();
    const handheldHud = this.host.getHandheldHud();
    const stampCard = this.host.getStampCard();
    const targetParent = session.tabletOverlayActive ? handheldHud.overlayRoot : document.body;
    if (stampCard.root.parentElement !== targetParent) {
      targetParent.appendChild(stampCard.root);
    }
    stampCard.toggle(pool.brain.profile, pool.roster);
  }

  public pulseBondBar(): void {
    const session = this.host.getSession();
    if (session.tabletOverlayActive) {
      this.host.getHandheldHud().pulseBondBar();
    } else if (session.desktopInteractive) {
      this.host.getDesktopHud().pulseBondBar();
    }
  }

  public showBondToast(msg: string, durationMs = 3000, opts?: CelebrationToastOptions): void {
    const session = this.host.getSession();
    if (session.tabletOverlayActive) {
      this.host.getHandheldHud().showCelebrationToast(msg, durationMs, opts);
    } else if (session.desktopInteractive) {
      this.host.getDesktopHud().showCelebrationToast(msg, durationMs, opts);
    }
  }

  public triggerFrostEdgeSplash(): void {
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const session = host.getSession();
    if (session.isArActive && !session.isHandheldAr) {
      // Meta Quest 3 stereo: sprinkle a cute 3D snowflake burst just in front of gaze (zero HUD blocking!)
      session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      scratchPos.copy(scratchCamPos).addScaledVector(scratchCamFwd, 0.52).addScaledVector(scratchCamUp, 0.08);
      host.particles.burstSnowFlurry(scratchPos, 18, false);
      return;
    }
    const frostSplashEl = this.frostSplashEl;
    if (!frostSplashEl) return;
    const targetParent = session.tabletOverlayActive ? host.getHandheldHud().overlayRoot : host.container;
    if (frostSplashEl.parentElement !== targetParent) {
      targetParent.appendChild(frostSplashEl);
    }
    frostSplashEl.innerHTML = [
      { left: '6%', top: '8%', delay: '0s' },
      { left: '86%', top: '11%', delay: '0.06s' },
      { left: '14%', top: '80%', delay: '0.09s' },
      { left: '82%', top: '78%', delay: '0.04s' },
      { left: '48%', top: '6%', delay: '0.12s' },
      { left: '5%', top: '46%', delay: '0.08s' },
      { left: '90%', top: '48%', delay: '0.1s' },
    ]
      .map(
        (f) =>
          `<span class="frost-splash-flake" style="left:${f.left};top:${f.top};animation-delay:${f.delay}">❄️</span>`,
      )
      .join('');
    frostSplashEl.classList.add('active');
    if (this.frostSplashTimer !== null) {
      globalThis.clearTimeout(this.frostSplashTimer);
    }
    this.frostSplashTimer = globalThis.setTimeout(() => {
      frostSplashEl.classList.remove('active');
      this.frostSplashTimer = null;
    }, 1500);
  }

  public updateHintForState(): void {
    const { host } = this;
    const pool = host.getPool();
    const brain = pool.brain;
    const desktopHud = host.getDesktopHud();
    const cfg = getSpeciesConfig(brain.profile.speciesId);
    const petName = getPetDisplayName(brain.profile, true);
    const snap = brain.getSnapshot(host.roomWorld.playArea);
    if (snap.state === 'EGG_IDLE') {
      const tapsDone = Math.round(snap.eggTapProgress * cfg.eggTapsToHatch);
      desktopHud.setHint(`Tap the speckled ${petName} egg to hatch it! (${tapsDone}/${cfg.eggTapsToHatch})`);
      desktopHud.setStateReadout(`${petName} Egg (${tapsDone}/${cfg.eggTapsToHatch} taps)`);
      desktopHud.syncProfileUnlocks(brain.profile);
      return;
    }

    const stateLabels: Partial<Record<BrainState, string>> = {
      EGG_HATCHING: `Welcome, ${getPetDisplayName(brain.profile, false)}!`,
      PETTED: 'Purring happily! Keep stroking its head or chin!',
      TICKLED: 'Hehe! Tickling makes it wiggle happily!',
      SEEK_TREAT:
        cfg.locomotionMode === 'flying'
          ? 'Ooh, a treat! Swooping right over!'
          : 'Ooh, a treat! Running right over!',
      EATING: 'Chomp chomp! Delicious!',
      SNEEZING: 'Whoa—Spicy Volcano Pepper! Wait for it... ACHOO!',
      FETCH_CHASE: 'Chasing after the glowing fetch ball!',
      FETCH_RETURN: 'Bringing the ball right back to you!',
      FIREFLY_STALK: 'Shhh... stalking the firefly!',
      FIREFLY_POUNCE: 'POUNCE!!',
      HOP_APPROACH: 'Lining up to hop onto the furniture!',
      HOP_UP: 'Boing! Hopping up!',
      HOP_DOWN: 'Hopping smoothly down!',
      TAKEOFF: 'Spreading wings and launching into flight!',
      FLY_PATROL:
        'Soaring gracefully around your living room! Press H/L to offer a hand, T for Thermal, or 7 to toss a Fish!',
      FLY_TO_TARGET: 'Flying smoothly over to land!',
      LANDING: 'Flaring wings for a soft touchdown!',
      APPROACH_HAND_PERCH: 'Spotted your outstretched hand! Swooping in to land!',
      HAND_PERCHED:
        'Perched on your hand! Offer your other hand (L/H) to shuttle across, stroke to pet, or flick/F to launch!',
      AIR_FISH_INTERCEPT: 'Eyes locked on the fish!! Diving for a mid-air snatch!',
      THERMAL_SOAR: 'Catching the rising thermal updraft! Spreading wings wide to spiral skyward!',
      CLAP_RECALL: 'Answered your clap! Swooping right back to you — offer a hand to land!',
      HOOP_RUN:
        snap.hoopCombo > 0
          ? `Threading the Sky Hoops!! (${snap.hoopCombo}× Combo!)`
          : 'Lining up to thread straight through the floating Sky Hoops!',
      TREASURE_SWOOP: 'Spotted the glinting Amber Gem! Swooping in with talons outstretched!',
      TREASURE_RETURN: 'Carrying the shiny Amber Gem in its talons! Offer your hand to receive the gift!',
      GROOMING_PREEN:
        snap.groomZone === 'frill'
          ? 'Leaning its scalloped frill blissfully into your hand with cozy rumbles!'
          : snap.groomZone === 'horns'
            ? 'Pressing its tiny horns lovingly against your fingers for a scratch!'
            : snap.groomZone === 'dome' || snap.groomZone === 'long_neck'
              ? 'Leaning its soft curving neck lovingly into your hand with warm bassy purr-hums!'
              : snap.groomZone === 'wing'
                ? 'Stretching its wings blissfully as you preen its wing shoulders!'
                : 'Leaning its crest lovingly into your fingers with soft avian trills!',
      TABLE_PEEK_APPROACH: 'Trotting beside the furniture to peek right over the edge!',
      TABLE_PEEK: 'Peek-a-boo!! Craning its long neck over the edge to say hi!',
      RING_TOSS_CHASE: 'Trotting eagerly to catch the glowing pastel Flower Ring!',
      RING_TOSS_CATCH: 'RING CATCH!! Stacking glowing flower rings right around its long neck!',
      NECK_HUG: 'Warm cozy Long-Neck Hug with happy gentle-giant purr-hums! 🤗',
      STOMP_DANCE: 'Gentle-Giant Stomp Dance!! Rippling pastel starlight across the floor! 🌟',
      SPAR_PREP: 'Lowering its frill and scraping its foot — ready for a playful palm boop!',
      SPAR_CHARGE: 'Here comes the adorable mini-charge!!',
      SPAR_BOOP: 'BOOP!! Comic bouncy recoil & happy baby triceratops grin!',
      MELON_CHASE: 'Trotting behind the Prehistoric Melon to line up a bowling strike!',
      MELON_NUDGE: 'Nudging the Prehistoric Melon rolling straight into the blocks!',
      BUBBLE_CHASE: SPECIES_BUBBLE_CHASE_HINTS[cfg.id],
      BUBBLE_POP: 'POP!! Rainbow soap bubble burst!',
      BUDDY_GREET: 'Saying hi to a dino buddy with happy chirps & hearts!',
      BUDDY_PLAY: 'Playdate zoomie tag across the living room!',
      BUDDY_SPAR: 'T-Rex & Triceratops playful boop duel!!',
      BUDDY_FLYBY: 'Mini Pterodactyl swooping low over a buddy — chase my shadow!',
      BUDDY_CHEER: 'Cheering on Baby Triceratops at Melon Bowling!',
      BUDDY_PARADE: 'Follow-the-leader dino parade across the living room!',
      BUDDY_GATHER_POSE: 'Group Pose ready! Everyone say rawr for the camera!',
      FLY_TO_ROOST: 'Soaring up to a high-altitude roost to survey the room!',
      HIGH_ROOSTED: `Perched high on the ${snap.roostLabel ?? 'shelf'}, surveying the room like a hawk!`,
      FLY_TO_WALL: 'Swooping toward the wall/window frame to hook its wing-wrist claws!',
      WALL_CLINGING: `Clinging to the ${snap.roostLabel ?? 'wall'} with its 3 hooked wing-wrist claws!`,
      TRICK: 'Look at that trick!!',
      SLEEPING: 'Curled up for a cozy nap (zZz)',
      SNOW_CHASE: 'Sprinting after the winter snowball! ❄️',
      SNOW_REACT: 'Brrr! Frosty snow giggles! ❄️',
      SNOW_BOMBER_SWOOP: 'Swooping in to snatch that snowball! ❄️🦅',
      SNOW_BOMBER_FLY: 'Watch out below — cheeky Snowball Bomber overhead! ❄️',
      SNOWMAN_SMASH: 'Target locked — MINI SNOWMAN SMASH!! ☃️💥',
    };

    const activeTool = desktopHud.getActiveTool();
    const defaultHint =
      activeTool !== 'hand'
        ? DESKTOP_TOOL_HINTS[activeTool]
        : (SPECIES_DEFAULT_DESKTOP_HINTS[cfg.id] ??
          (snap.currentSurfaceId
            ? 'Perched up high! Click the floor to hop down, or pet & play up here!'
            : 'Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!'));

    const surfaceTag = snap.isHandPerched
      ? ` • Perched on ${snap.perchedHandSide === 'left' ? 'Left' : 'Right'} Hand`
      : snap.isWallClinging
        ? ` • Clinging on ${snap.roostLabel ?? 'wall'}`
        : snap.roostLabel
          ? ` • Roosted on ${snap.roostLabel}`
          : snap.isFlying
            ? ' • In Flight'
            : snap.currentSurfaceId
              ? ` • On ${snap.currentSurfaceId.replace('mock_', '')}`
              : '';
    const moodLabel = snap.mood.charAt(0).toUpperCase() + snap.mood.slice(1);
    const bondProg = getBondProgress(brain.profile);
    desktopHud.setHint(stateLabels[snap.state] ?? defaultHint);
    desktopHud.setStateReadout(
      `${cfg.shortName} • ${moodLabel} • Lv ${bondProg.level} ${bondProg.title}${surfaceTag}`,
    );
    desktopHud.syncProfileUnlocks(brain.profile);
  }

  public updateTabletHint(): void {
    const { host } = this;
    const pool = host.getPool();
    const session = host.getSession();
    const brain = pool.brain;
    const handheldHud = host.getHandheldHud();
    const cfg = getSpeciesConfig(brain.profile.speciesId);
    const snap = brain.getSnapshot(host.roomWorld.playArea);
    handheldHud.syncProfileUnlocks(brain.profile);

    if (session.xrOrientationMismatch) {
      handheldHud.setHint('📱 Rotate back, or tap ✖️ & Start AR to switch orientation', {
        persist: true,
      });
      return;
    }
    if (session.tabletLockingFloorForScan) {
      handheldHud.setHint('🎯 Step 1/2: Aim at the floor & tap to lock exact floor height!');
      return;
    }
    if (session.tabletScanningRoom) {
      handheldHud.setHint(
        session.isHandheldAr
          ? `🔍 ${host.roomWorld.getHandheldSpatialSummary()}`
          : '🔍 Step 2/2: Pan around furniture, then tap Done & Save!',
      );
      return;
    }
    if (session.isHandheldAr && host.roomWorld.isDebugWireframeEnabled()) {
      handheldHud.setHint(`🔍 ${host.roomWorld.getHandheldSpatialSummary()}`, { persist: true });
      return;
    }
    if (session.tabletPlacingNest) {
      handheldHud.setHint(
        session.isPhotoPlayroomActive
          ? '📍 Tap any floor spot in your room photo to move your Cozy Nest!'
          : session.isCameraArActive
            ? '🎯 Aim your camera at the floor & tap to place your nest!'
            : session.savedRoomScan && !session.savedRoomAppliedInSession
              ? '💾 Line up the glowing room outline with your furniture & tap!'
              : '🎯 Point at the floor and tap to place your nest!',
      );
      return;
    }
    if (snap.state === 'EGG_IDLE') {
      const tapsDone = Math.round(snap.eggTapProgress * cfg.eggTapsToHatch);
      handheldHud.setHint(`🥚 Tap the egg to hatch ${cfg.shortName}! (${tapsDone}/${cfg.eggTapsToHatch})`);
      return;
    }
    if (snap.isHandPerched) {
      handheldHud.setHint('🦅 Rub its crest/wings to groom • Swipe up to fly!');
      return;
    }

    const tool = handheldHud.getActiveTool();
    if (tool !== 'hand') {
      handheldHud.setHint(TABLET_TOOL_HINTS[tool]);
      return;
    }
    if (snap.state === 'PETTED' || snap.state === 'GROOMING_PREEN') {
      handheldHud.setHint('❤️ Purring happily! Keep rubbing gently!');
    } else if (snap.state === 'TICKLED') {
      handheldHud.setHint('😆 Hehe! Tickle time!');
    } else if (snap.state === 'SNEEZING') {
      handheldHud.setHint('🌶️ Wait for it… ACHOO!!');
    } else if (snap.state === 'SLEEPING') {
      handheldHud.setHint('😴 Shhh… taking a cozy nap!');
    } else if (snap.state === 'HIDE_APPROACH') {
      handheldHud.setHint('🙈 Scampering under the table to hide!');
    } else if (snap.state === 'UNDER_HIDE') {
      handheldHud.setHint('🙈 Shhh… hiding under the table! Wait for it…');
    } else if (snap.state === 'UNDER_PEEK') {
      handheldHud.setHint('👀 Peek-a-boo! Lurking under the table — tap to make it pounce!');
    } else if (session.isPhotoPlayroomActive) {
      handheldHud.setHint('🖐️ Lay flat & play! Pet dino or tap floor!');
    } else if (session.isTouchLivingRoom) {
      handheldHud.setHint('🤚 Rub dino to pet • Tap floor to call • Drag room to look around!');
    } else {
      handheldHud.setHint('🤚 Rub dino to pet • Tap floor to call over!');
    }
  }

  private refreshHintsForSource(source: HudActionSource): void {
    if (source === 'tablet') {
      this.updateTabletHint();
    } else {
      this.updateHintForState();
    }
  }

  // ---- Soap Bubbles ----

  public popBubbleWithJuice(ev: BubblePopEvent, streak = 1): void {
    const { host, scratchPos } = this;
    scratchPos.set(ev.x, ev.y, ev.z);
    host.particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, ev.sizeTier === 'giant' ? 16 : 11);
    host.audio.withWorldSource(ev.x, ev.y, ev.z, false, () => {
      host.audio.playBubblePop(ev.sizeTier, streak);
    });
  }

  public spawnBubbleFountain(
    x: number,
    y: number,
    z: number,
    count = 5,
    dirX = 0,
    dirY = 0.18,
    dirZ = 0,
    playSound = true,
  ): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    host.getGimmicks().activate('bubbles', pool.getGimmickCtx());
    host.toySims.bubbles.spawnBurst(x, y, z, count, dirX, dirY, dirZ);
    scratchPos.set(x, y, z);
    host.particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, 7);
    if (playSound) {
      host.audio.withWorldSource(x, y, z, false, () => {
        host.audio.playBubbleBlow();
      });
    }
    if (pool.isPlaydateActive()) {
      host.playdateDirector.tryFlybyPlayerJumpIn(pool.activeMembers);
    }
  }

  // ---- Tool Selection & Species-Specific Gameplay Actions ----

  /** Unified tool-selection transition shared by Desktop Preview, Tablet/iOS HUD & Photo Playroom! */
  public applySelectedTool(tool: DesktopTool): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    const brain = pool.brain;
    host.audio.unlock();
    const ctx = pool.getGimmickCtx();
    host.getGimmicks().selectTool(tool, ctx);
    if (tool === 'firefly') {
      host.getGimmicks().activate('firefly', ctx);
      scratchPos.set(brain.x + 0.35, host.nestPos.y + 0.16, brain.z + 0.35);
      host.toys.setFireflyActive(true, scratchPos);
      host.audio.playFireflyChime();
    }
    if (tool !== 'hand' && brain.isHatchedAndReady()) {
      brain.triggerMenuAnticipation(tool);
    }
  }

  public selectDesktopTool(tool: DesktopTool): void {
    this.applySelectedTool(tool);
    this.updateHintForState();
  }

  public toggleDesktopHandPerch(side: HandPerchSide): boolean {
    const { host } = this;
    const pool = host.getPool();
    const session = host.getSession();
    host.audio.unlock();
    if (!getSpeciesConfig(pool.brain.profile.speciesId).canPerchOnHand) {
      this.desktopRightHandOffered = false;
      this.desktopLeftHandOffered = false;
      host.desktopRightHand.group.visible = false;
      host.desktopLeftHand.group.visible = false;
      return false;
    }
    if (side === 'right') {
      this.desktopRightHandOffered = !this.desktopRightHandOffered;
      host.desktopRightHand.group.visible = this.desktopRightHandOffered && !session.isArActive;
    } else {
      this.desktopLeftHandOffered = !this.desktopLeftHandOffered;
      host.desktopLeftHand.group.visible = this.desktopLeftHandOffered && !session.isArActive;
    }
    if (this.desktopRightHandOffered || this.desktopLeftHandOffered) {
      host.getGimmicks().activate('hand_perch', pool.getGimmickCtx());
      host.controls.target.set(0.0, 0.94, 0.42);
    } else {
      host.getGimmicks().dismiss('hand_perch', 'manual_toggle', pool.getGimmickCtx());
      host.controls.target.set(0.0, 0.28, 0.0);
    }
    this.updateHintForState();
    return side === 'right' ? this.desktopRightHandOffered : this.desktopLeftHandOffered;
  }

  public toggleTabletScreenPerch(): boolean {
    const { host } = this;
    const pool = host.getPool();
    const session = host.getSession();
    host.audio.unlock();
    if (!getSpeciesConfig(pool.brain.profile.speciesId).canPerchOnHand || !pool.brain.isHatchedAndReady()) {
      session.tabletScreenPerchOffered = false;
      return false;
    }
    session.tabletScreenPerchOffered = !session.tabletScreenPerchOffered;
    if (session.tabletScreenPerchOffered) {
      host.getGimmicks().activate('hand_perch', pool.getGimmickCtx());
    } else {
      host.getGimmicks().dismiss('hand_perch', 'manual_toggle', pool.getGimmickCtx());
      if (pool.brain.perchedOnHand) {
        pool.brain.commandTakeoff(host.roomWorld.playArea);
      }
    }
    this.updateTabletHint();
    return session.tabletScreenPerchOffered;
  }

  public commandTakeoff(source: HudActionSource): void {
    const { host } = this;
    host.audio.unlock();
    if (source === 'tablet') {
      host.getSession().syncScreenPerchOffer(false);
    } else {
      this.clearDesktopHandPerchOffers();
    }
    host.getPool().brain.commandTakeoff(host.roomWorld.playArea);
    this.refreshHintsForSource(source);
  }

  public triggerDesktopClapRecall(source: HudActionSource = 'desktop'): void {
    const { host } = this;
    const pool = host.getPool();
    host.audio.unlock();
    if (!pool.brain.isFlyingSpecies() || !pool.brain.isHatchedAndReady()) return;
    host.getGimmicks().activate('clap_recall', pool.getGimmickCtx());
    host.audio.playClapSound();
    pool.brain.triggerClapRecall(
      host.roomWorld.playArea,
      { x: host.playerHeadWorld.x, z: host.playerHeadWorld.z },
      host.playerHeadWorld.y,
    );
    this.refreshHintsForSource(source);
  }

  public spawnDesktopThermal(): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    host.audio.unlock();
    const pteroSlot = pool.getActiveSlotBySpecies('ptero_mini');
    if (!pteroSlot || !pteroSlot.brain.isHatchedAndReady()) return;
    host.getGimmicks().activate('thermal', pool.getGimmickCtx());
    host.toys.spawnThermal(0.0, -0.22, host.nestPos.y);
    if (pool.isPlaydateActive()) {
      host.playdateDirector.tryFlybyPlayerJumpIn(pool.activeMembers);
    }
    host.audio.playThermalWhoosh();
    scratchPos.set(0.0, host.nestPos.y + 0.35, -0.22);
    host.particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 16);
    host.controls.target.set(0.0, 0.92, -0.18);
    this.updateHintForState();
  }

  public spawnTabletThermal(): void {
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const pool = host.getPool();
    host.audio.unlock();
    const pteroSlot = pool.getActiveSlotBySpecies('ptero_mini');
    if (!pteroSlot || !pteroSlot.brain.isHatchedAndReady()) return;
    host.getGimmicks().activate('thermal', pool.getGimmickCtx());
    host.getSession().getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const spot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, host.nestPos.y, 1.05);
    host.toys.spawnThermal(spot.x, spot.z, host.nestPos.y);
    if (pool.isPlaydateActive()) {
      host.playdateDirector.tryFlybyPlayerJumpIn(pool.activeMembers);
    }
    host.audio.playThermalWhoosh();
    scratchPos.set(spot.x, host.nestPos.y + 0.35, spot.z);
    host.particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 18);
    this.updateTabletHint();
  }

  public spawnDesktopHoops(): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    host.audio.unlock();
    if (!pool.brain.isFlyingSpecies() || !pool.brain.isHatchedAndReady()) return;
    if (host.toys.hasActiveHoops()) {
      host.getGimmicks().dismiss('sky_hoops', 'manual_toggle', pool.getGimmickCtx());
    } else {
      host.getGimmicks().activate('sky_hoops', pool.getGimmickCtx(), { uses: 3 });
      host.toys.spawnHoopCourse(host.nestPos.y);
      host.audio.playHoopWhooshChime(1);
      scratchPos.set(0.0, host.nestPos.y + 1.25, -0.5);
      host.particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 18);
      host.controls.target.set(0.0, 1.05, -0.35);
    }
    this.updateHintForState();
  }

  public spawnTabletHoops(): void {
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const pool = host.getPool();
    host.audio.unlock();
    if (!pool.brain.isFlyingSpecies() || !pool.brain.isHatchedAndReady()) return;
    if (host.toys.hasActiveHoops()) {
      host.getGimmicks().dismiss('sky_hoops', 'manual_toggle', pool.getGimmickCtx());
      this.updateTabletHint();
      return;
    }
    host.getGimmicks().activate('sky_hoops', pool.getGimmickCtx(), { uses: 3 });
    host.getSession().getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const center = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, host.nestPos.y, 1.35);
    const baseYaw = Math.atan2(scratchCamPos.x - center.x, scratchCamPos.z - center.z);
    const offsets: Array<[number, number, number]> = [
      [-0.55, 1.05, 0.15],
      [0.0, 1.28, -0.18],
      [0.55, 1.08, 0.15],
    ];
    for (const [ox, oy, oz] of offsets) {
      const hx = center.x + scratchCamRight.x * ox + scratchCamFwd.x * oz;
      const hz = center.z + scratchCamRight.z * ox + scratchCamFwd.z * oz;
      const hy = host.nestPos.y + oy;
      host.toys.spawnHoop(hx, hy, hz, baseYaw);
    }
    host.audio.playHoopWhooshChime(1);
    scratchPos.set(center.x, host.nestPos.y + 1.2, center.z);
    host.particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 18);
    this.updateTabletHint();
  }

  public triggerDesktopGroom(fromTablet = false): void {
    const { host } = this;
    const brain = host.getPool().brain;
    host.audio.unlock();
    if (!brain.isHatchedAndReady()) return;
    switch (brain.profile.speciesId) {
      case 'ptero_mini': {
        const zone = this.groomToggleWing ? 'wing' : 'crest';
        this.groomToggleWing = !this.groomToggleWing;
        brain.triggerGroomPreen(zone);
        break;
      }
      case 'trike_baby': {
        const zone = this.groomToggleWing ? 'horns' : 'frill';
        this.groomToggleWing = !this.groomToggleWing;
        brain.triggerGroomPreen(zone);
        break;
      }
      case 'brachio_baby': {
        const zone = this.groomToggleWing ? 'dome' : 'long_neck';
        this.groomToggleWing = !this.groomToggleWing;
        brain.triggerGroomPreen(zone);
        break;
      }
      case 'rex_baby':
        return;
    }
    this.updateHintForState();
    if (fromTablet) this.updateTabletHint();
  }

  public triggerPlaySparAction(): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    const brain = pool.brain;
    host.audio.unlock();
    if (!brain.isTriceratops() || !brain.isHatchedAndReady()) return;
    host.getGimmicks().activate('play_spar', pool.getGimmickCtx());
    // Position the virtual play-spar palm ~0.85m in front of the Triceratops toward the player!
    const dx = host.playerHeadWorld.x - brain.x;
    const dz = host.playerHeadWorld.z - brain.z;
    const d = Math.hypot(dx, dz);
    const nx = d > 0.05 ? dx / d : Math.sin(brain.yaw);
    const nz = d > 0.05 ? dz / d : Math.cos(brain.yaw);
    const sparDist = Math.min(0.95, Math.max(0.55, d * 0.65));
    const tx = brain.x + nx * sparDist;
    const tz = brain.z + nz * sparDist;
    const ty = brain.y + 0.25;
    if (brain.triggerPlaySpar(tx, ty, tz, 'right')) {
      scratchPos.set(tx, ty, tz);
      host.particles.burstSparkles(scratchPos, [0xf0c975, 0xd86e46, 0xffffff], 14);
      this.updateHintForState();
      if (host.getSession().tabletOverlayActive) this.updateTabletHint();
    }
  }

  public spawnMelonBowlingAction(): void {
    const { host, scratchPos, scratchDir, scratchCarryPos } = this;
    const pool = host.getPool();
    host.audio.unlock();
    const trikeSlot = pool.getActiveSlotBySpecies('trike_baby');
    const bowlerBrain = trikeSlot?.brain ?? pool.brain;
    const bowlerActor = trikeSlot?.actor ?? pool.actor;
    if (!bowlerBrain.isTriceratops() || !bowlerBrain.isHatchedAndReady()) return;
    host.getGimmicks().activate('melon_bowling', pool.getGimmickCtx(), { phase: 'active' });
    scratchPos.set(bowlerBrain.x, bowlerBrain.y, bowlerBrain.z);
    bowlerActor.getForwardDirection(scratchDir);
    host.toys.spawnMelonBowlingLane(scratchPos, scratchDir, host.roomWorld.playArea);
    if (pool.isPlaydateActive()) {
      host.playdateDirector.notifyMelonBowlingStart(
        pool.activeMembers,
        'trike_baby',
        bowlerBrain.x + scratchDir.x * 0.72,
        bowlerBrain.z + scratchDir.z * 0.72,
      );
    }
    host.particles.burstSparkles(
      scratchCarryPos.set(
        bowlerBrain.x + scratchDir.x * 0.52,
        bowlerBrain.y + 0.14,
        bowlerBrain.z + scratchDir.z * 0.52,
      ),
      [0x8ce076, 0xf0c975, 0xffffff],
      14,
    );
    host.audio.playChirp(0.88);
    this.updateHintForState();
    if (host.getSession().tabletOverlayActive) this.updateTabletHint();
  }

  public triggerBrachioTablePeekAction(): void {
    const { host } = this;
    const pool = host.getPool();
    host.audio.unlock();
    const brachioSlot = pool.getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? pool.brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    host.getGimmicks().activate('table_peek', pool.getGimmickCtx());
    if (
      bBrain.peekOverTableOrCouch(host.roomWorld.playArea, {
        x: host.playerHeadWorld.x,
        z: host.playerHeadWorld.z,
      })
    ) {
      this.updateHintForState();
      if (host.getSession().tabletOverlayActive) this.updateTabletHint();
    }
  }

  public triggerBrachioNeckHugAction(): void {
    const { host } = this;
    const pool = host.getPool();
    host.audio.unlock();
    const brachioSlot = pool.getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? pool.brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    host.getGimmicks().activate('neck_hug', pool.getGimmickCtx());
    if (bBrain.triggerNeckHug()) {
      this.updateHintForState();
      if (host.getSession().tabletOverlayActive) this.updateTabletHint();
    }
  }

  public triggerBrachioStompDanceAction(): void {
    const { host } = this;
    const pool = host.getPool();
    host.audio.unlock();
    const brachioSlot = pool.getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? pool.brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    host.getGimmicks().activate('stomp_dance', pool.getGimmickCtx());
    if (bBrain.triggerStompDance()) {
      this.updateHintForState();
      if (host.getSession().tabletOverlayActive) this.updateTabletHint();
    }
  }

  public triggerDesktopHighRoost(fromTablet = false): void {
    const { host } = this;
    const brain = host.getPool().brain;
    host.audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    this.clearDesktopHandPerchOffers();
    if (brain.commandHighRoost(host.roomWorld.playArea)) {
      host.controls.target.set(0.0, 1.24, -1.65);
      this.updateHintForState();
    }
    if (fromTablet) this.updateTabletHint();
  }

  public triggerDesktopWallCling(fromTablet = false): void {
    const { host } = this;
    const brain = host.getPool().brain;
    host.audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    this.clearDesktopHandPerchOffers();
    if (brain.commandWallCling(host.roomWorld.playArea)) {
      host.controls.target.set(-0.9, 1.32, -0.75);
      this.updateHintForState();
    }
    if (fromTablet) this.updateTabletHint();
  }

  public toggleXylophoneAction(customPos?: THREE.Vector3): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    const brain = pool.brain;
    host.audio.unlock();
    if (!brain.isHatchedAndReady() || !isXylophoneUnlocked(brain.profile.bondLevel)) {
      host.audio.playWarmPlink();
      this.showBondToast('🎁 Keep playing together to unlock a musical surprise!', 2400, {
        tone: 'info',
        iconText: '🎁 🎶',
      });
      return;
    }
    if (host.toys.isXylophoneActive() && !customPos) {
      host.getGimmicks().dismiss('xylophone', 'manual_toggle', pool.getGimmickCtx());
      host.audio.playUiPop(0.88);
      this.showBondToast('🎶 Mini-Xylophone tucked away!', 1600, {
        tone: 'info',
        iconText: '🎶 🧺',
      });
      return;
    }
    host.getGimmicks().activate('xylophone', pool.getGimmickCtx());
    let placePos: THREE.Vector3;
    let faceYaw: number;
    if (customPos) {
      placePos = customPos;
      faceYaw = Math.atan2(host.playerHeadWorld.x - customPos.x, host.playerHeadWorld.z - customPos.z);
    } else {
      const dx = brain.x - host.playerHeadWorld.x;
      const dz = brain.z - host.playerHeadWorld.z;
      const len = Math.max(0.05, Math.hypot(dx, dz));
      placePos = scratchPos.set(
        brain.x - (dx / len) * 0.42,
        host.roomWorld.playArea.floorY,
        brain.z - (dz / len) * 0.42,
      );
      faceYaw = Math.atan2(dx, dz);
    }
    host.toys.placeXylophone(placePos, faceYaw, host.roomWorld.playArea);
    host.particles.burstSparkles(placePos, [0xf05454, 0xffe054, 0x4cc97a, 0x45b8e6, 0xa774f5], 16);
    host.audio.playXylophoneBar(0);
    this.scheduleGimmickAudio('xylophone', 90, () => host.audio.playXylophoneBar(2));
    this.scheduleGimmickAudio('xylophone', 180, () => host.audio.playXylophoneBar(4));
    const xyloStim = host.toys.getXylophoneStimulus();
    if (xyloStim) {
      brain.inviteToXylophone(xyloStim, host.roomWorld.playArea);
    }
    this.showBondToast('🎶 Floor Mini-Xylophone ready! Tap keys or watch your dino jam!', 2600, {
      tone: 'action',
      iconText: '🎶 🎹 ✨',
    });
    this.updateHintForState();
    this.updateTabletHint();
  }

  // ---- Shared Desktop / Tablet Action Handlers ----

  public triggerTrickAction(trickId: TrickId, source: HudActionSource): void {
    const { host } = this;
    const pool = host.getPool();
    host.audio.unlock();
    if (source === 'tablet') {
      host.getHandheldHud().clearNewUnlockItem('trick', trickId);
    } else {
      host.getDesktopHud().clearNewUnlockItem('trick', trickId);
    }
    host.getGimmicks().activate('trick', pool.getGimmickCtx());
    if (pool.isPlaydateActive()) {
      const res = host.playdateDirector.triggerCopycatTricks(
        pool.activeMembers,
        trickId,
        pool.roster.activeSpeciesId,
      );
      if (res.buddyHighFive) {
        this.showBondToast('🙌 Buddy High-Five!!', 2000, {
          tone: 'celebration',
          iconText: '🙌 💛',
        });
      }
      pool.persistActiveRoster();
      this.refreshHintsForSource(source);
      return;
    }
    if (pool.brain.performTrick(trickId)) {
      pool.persistActiveRoster();
      this.refreshHintsForSource(source);
    }
  }

  public toggleWearableAction(wearableId: WearableId, source: HudActionSource): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    const brain = pool.brain;
    const actor = pool.actor;
    const winterSeasonActive = host.isWinterSeasonActive();
    host.audio.unlock();
    if (source === 'tablet') {
      host.getHandheldHud().clearNewUnlockItem('wearable', wearableId);
    } else {
      host.getDesktopHud().clearNewUnlockItem('wearable', wearableId);
    }
    if (!toggleEquipWearable(brain.profile, wearableId, winterSeasonActive)) return;
    actor.applyWearables(
      getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
      getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
      getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
    );
    actor.getHeadWorldPosition(scratchPos);
    const nowEquipped =
      brain.profile.equippedHat === wearableId ||
      brain.profile.equippedNeck === wearableId ||
      brain.profile.equippedFace === wearableId;
    host.particles.burstSparkles(
      scratchPos,
      isSantaWearable(wearableId) ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
      16,
    );
    if (isSantaWearable(wearableId) && nowEquipped) {
      host.audio.playSleighBellJingle(false);
    }
    host.audio.playChirp(0.85);
    if (nowEquipped) {
      brain.notifyWearableEquipped();
    }
    pool.persistActiveRoster();
    this.refreshHintsForSource(source);
  }

  public toggleCostumeSetAction(setId: CostumeSetId, source: HudActionSource): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    const brain = pool.brain;
    const actor = pool.actor;
    const winterSeasonActive = host.isWinterSeasonActive();
    host.audio.unlock();
    const res = toggleCostumeSet(brain.profile, setId, winterSeasonActive);
    if (!res.changed || !res.set) return;
    const desktopHud = host.getDesktopHud();
    const handheldHud = host.getHandheldHud();
    desktopHud.clearNewUnlockItem('wearable', res.set.hat);
    desktopHud.clearNewUnlockItem('wearable', res.set.neck);
    desktopHud.clearNewUnlockItem('wearable', res.set.face);
    handheldHud.clearNewUnlockItem('wearable', res.set.hat);
    handheldHud.clearNewUnlockItem('wearable', res.set.neck);
    handheldHud.clearNewUnlockItem('wearable', res.set.face);
    actor.applyWearables(
      getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
      getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
      getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
    );
    actor.getHeadWorldPosition(scratchPos);
    host.particles.burstSparkles(
      scratchPos,
      setId === 'winter_santa' ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
      res.equipped ? 24 : 12,
    );
    if (setId === 'winter_santa' && res.equipped) {
      host.audio.playSleighBellJingle(true);
    } else {
      host.audio.playChirp(res.equipped ? 1.05 : 0.78);
    }
    if (res.equipped) {
      brain.notifyWearableEquipped();
      this.showBondToast(`${res.set.emoji} ${res.set.label} outfit on!`, 2200, {
        tone: 'celebration',
        iconText: `${res.set.emoji} ✨`,
      });
    }
    pool.persistActiveRoster();
    this.refreshHintsForSource(source);
  }

  public clearWearablesAction(source: HudActionSource): void {
    const { host, scratchPos } = this;
    const pool = host.getPool();
    host.audio.unlock();
    if (!clearAllWearables(pool.brain.profile)) return;
    pool.actor.applyWearables(null, null, null);
    pool.actor.getHeadWorldPosition(scratchPos);
    host.particles.burstSparkles(scratchPos, [0xffffff, 0x93c5fd], 10);
    host.audio.playChirp(0.75);
    pool.persistActiveRoster();
    this.refreshHintsForSource(source);
  }

  public toggleNapAction(source: HudActionSource): void {
    const { host } = this;
    const pool = host.getPool();
    host.audio.unlock();
    if (pool.brain.state === 'SLEEPING') {
      pool.brain.toggleNap(host.roomWorld.playArea);
      if (pool.isPlaydateActive()) {
        for (let i = 0; i < pool.activeSlots.length; i++) {
          if (
            pool.activeSlots[i].speciesId !== pool.roster.activeSpeciesId &&
            pool.activeSlots[i].brain.state === 'SLEEPING'
          ) {
            pool.activeSlots[i].brain.toggleNap(host.roomWorld.playArea);
          }
        }
      }
    } else {
      pool.callDinosToBedtime();
    }
    this.refreshHintsForSource(source);
  }

  public triggerHappyHopAction(source: HudActionSource): void {
    const { host } = this;
    const pool = host.getPool();
    host.audio.unlock();
    pool.brain.celebrateHop();
    pool.persistActiveRoster();
    this.refreshHintsForSource(source);
  }

  public toggleCouchHopAction(source: HudActionSource): void {
    const { host } = this;
    const brain = host.getPool().brain;
    host.audio.unlock();
    if (brain.currentSurfaceId !== null) {
      brain.hopDownToFloor(host.roomWorld.playArea);
    } else if (host.roomWorld.playArea.hopSurfaces.length > 0) {
      brain.hopToSurface(host.roomWorld.playArea, host.roomWorld.playArea.hopSurfaces[0].id);
    }
    this.refreshHintsForSource(source);
  }

  public toggleTableHideAction(source: HudActionSource): void {
    const { host } = this;
    const pool = host.getPool();
    host.audio.unlock();
    host.getGimmicks().activate('table_hide', pool.getGimmickCtx());
    const ok = pool.brain.hideUnderTable(host.roomWorld.playArea, {
      x: host.playerHeadWorld.x,
      z: host.playerHeadWorld.z,
    });
    if (!ok) {
      host.audio.playConfusedQuestion();
      this.showBondToast(
        source === 'tablet'
          ? '🙈 Scan a table or desk first so your dino can hide underneath!'
          : '🙈 Scan a table or desk first so your dino can hide beneath it!',
        2600,
        { tone: 'info', iconText: '🙈 ❓' },
      );
    }
    this.refreshHintsForSource(source);
  }

  public toggleMuteAction(): boolean {
    const { host } = this;
    host.audio.unlock();
    const nextMuted = !host.audio.isMuted();
    host.audio.setMuted(nextMuted);
    host.getEntryScreen?.().setMuted(nextMuted);
    host.getDesktopHud().setMuted(nextMuted);
    host.getHandheldHud().setMuted(nextMuted);
    return nextMuted;
  }

  /**
   * Shared HUD action callbacks identical across Desktop and Handheld `PlayroomHud` layouts.
   * Eliminates Desktop/Handheld handler duplication in `src/main.ts`.
   */
  public buildSharedHudCallbacks(source: HudActionSource) {
    const isTablet = source === 'tablet';
    return {
      onSelectSpecies: async (speciesId: Parameters<CompanionPool['switchSpecies']>[0]) => {
        this.host.audio.unlock();
        await this.host.getPool().switchSpecies(speciesId);
        if (isTablet) this.updateTabletHint();
      },
      onTogglePlaydate: async () => {
        const active = await this.host.getPool().togglePlaydateMode();
        if (isTablet) this.updateTabletHint();
        return active;
      },
      onTogglePlaydateMember: async (sid: Parameters<CompanionPool['togglePlaydateMemberInRoom']>[0]) =>
        this.host.getPool().togglePlaydateMemberInRoom(sid),
      onInviteAllPlaydate: async () => this.host.getPool().inviteAllPlaydateFriends(),
      onSoloPlaydate: async () => this.host.getPool().setSoloPlaydateMode(),
      onTriggerPartyChorus: () => {
        this.host.getPool().triggerPartyChorus();
        if (isTablet) this.updateTabletHint();
      },
      onTriggerBandJam: () => {
        this.host.getPool().triggerBandJam();
        if (isTablet) this.updateTabletHint();
      },
      onPicnicScatter: () => {
        this.host.getPool().triggerPicnicScatter();
        if (isTablet) this.updateTabletHint();
      },
      onGatherPose: () => {
        this.host.getPool().triggerGatherPose();
        if (isTablet) this.updateTabletHint();
      },
      onCapturePhoto: () => this.host.getPool().captureGroupPhoto(),
      onClapRecall: () => this.triggerDesktopClapRecall(source),
      onGroomPreen: () => this.triggerDesktopGroom(isTablet),
      onHighRoost: () => this.triggerDesktopHighRoost(isTablet),
      onWallCling: () => this.triggerDesktopWallCling(isTablet),
      onCommandTakeoff: () => this.commandTakeoff(source),
      onPlaySpar: () => this.triggerPlaySparAction(),
      onSpawnMelonBowling: () => this.spawnMelonBowlingAction(),
      onBrachioTablePeek: () => this.triggerBrachioTablePeekAction(),
      onBrachioNeckHug: () => this.triggerBrachioNeckHugAction(),
      onBrachioStompDance: () => this.triggerBrachioStompDanceAction(),
      onHappyHop: () => this.triggerHappyHopAction(source),
      onToggleCouchHop: () => this.toggleCouchHopAction(source),
      onToggleTableHide: () => this.toggleTableHideAction(source),
      onToggleXylophone: () => {
        if (isTablet) this.host.getHandheldHud().clearNewUnlockItem('xylophone');
        this.host.getDesktopHud().clearNewUnlockItem('xylophone');
        this.toggleXylophoneAction();
      },
      onCycleTimeOfDay: () => this.host.getSession().cycleRoomTimeOfDay(),
      onToggleNap: () => this.toggleNapAction(source),
      onTriggerTrick: (trickId: TrickId) => this.triggerTrickAction(trickId, source),
      onToggleWearable: (wearableId: WearableId) => this.toggleWearableAction(wearableId, source),
      onToggleCostumeSet: (setId: CostumeSetId) => this.toggleCostumeSetAction(setId, source),
      onClearWearables: () => this.clearWearablesAction(source),
      onToggleMute: () => this.toggleMuteAction(),
      onOpenStampCard: () => {
        this.host.audio.unlock();
        this.openStampCard();
      },
      onUiPop: (pitchScale?: number) => this.host.audio.playUiPop(pitchScale),
      onUiOpen: () => this.host.audio.playUiOpen(),
      onUiMystery: () => this.host.audio.playUiMysteryShimmer(),
    };
  }

  /**
   * Builds the complete `PlayroomHudCallbacks` wiring for either `'desktop'` or `'handheld'`
   * layout, keeping `src/main.ts` a thin composition root.
   */
  public buildPlayroomHudCallbacks(
    layout: PlayroomHudLayout,
    opts?: { onDesktopMenuReturned?: () => void },
  ): PlayroomHudCallbacks {
    const isDesktop = layout === 'desktop';
    const base = this.buildSharedHudCallbacks(isDesktop ? 'desktop' : 'tablet');
    if (isDesktop) {
      return {
        ...base,
        onShowcaseGreet: () => this.host.getSession().triggerMenuShowcaseGreet(true),
        onToggleHandPerch: (side) => this.toggleDesktopHandPerch(side),
        onSpawnThermal: () => this.spawnDesktopThermal(),
        onSpawnHoops: () => this.spawnDesktopHoops(),
        onSelectTool: (tool) => this.selectDesktopTool(tool),
        onToggleRoomDebug: () => this.host.getSession().toggleRoomDebugWireframe(false),
        onTogglePhotoBackdrop: () => this.host.getSession().toggleDesktopPhotoBackdrop(),
        onResetEgg: () => {
          this.host.audio.unlock();
          this.host.getPool().resetEgg();
        },
        onExit: () => {
          this.host.getSession().exitPlayToMenu({ resetCameraFov: true });
          opts?.onDesktopMenuReturned?.();
        },
      };
    }
    return {
      ...base,
      onSelectTool: (tool) => {
        this.applySelectedTool(tool);
        this.updateTabletHint();
      },
      onToggleScreenPerch: () => this.toggleTabletScreenPerch(),
      onSpawnThermal: () => this.spawnTabletThermal(),
      onSpawnHoops: () => this.spawnTabletHoops(),
      onStartMoveNest: () => this.host.getSession().toggleTabletMoveNest(),
      onConfirmPlaceNest: () => this.host.getSession().confirmOrDismissTabletNestPlacement(),
      onFinishRoomScan: () => this.host.getSession().finishTabletRoomScan(),
      onToggleRoomDebug: () => this.host.getSession().toggleRoomDebugWireframe(true),
      onClearSavedRoom: () => this.host.getSession().clearSavedRoomData(true),
      onEditPhotoRoom: () => this.host.getSession().openPhotoPlayroomModal(false),
      onTogglePhotoBackdrop: () => this.host.getSession().toggleTabletPhotoBackdrop(),
      onSnapCameraPlayroom: () => this.host.getSession().snapCameraToPhotoPlayroom(),
      onResetEgg: () => {
        this.host.audio.unlock();
        this.host.getPool().resetEgg();
        this.updateTabletHint();
      },
      onExit: () => this.host.getSession().exitActivePlaySession(),
    };
  }

  /** Pre-bound action callbacks shared by InputDirector, XrInteractionController, WorldHotspots & PlayroomLoop. */
  public getBindings() {
    return {
      isDesktopRightHandOffered: () => this.isDesktopRightHandOffered(),
      isDesktopLeftHandOffered: () => this.isDesktopLeftHandOffered(),
      clearDesktopHandPerchOffers: () => this.clearDesktopHandPerchOffers(),
      toggleDesktopHandPerch: (side: HandPerchSide) => this.toggleDesktopHandPerch(side),
      triggerDesktopClapRecall: () => this.triggerDesktopClapRecall('desktop'),
      spawnDesktopThermal: () => this.spawnDesktopThermal(),
      spawnDesktopHoops: () => this.spawnDesktopHoops(),
      triggerDesktopGroom: () => this.triggerDesktopGroom(false),
      triggerDesktopHighRoost: () => this.triggerDesktopHighRoost(false),
      triggerDesktopWallCling: () => this.triggerDesktopWallCling(false),
      triggerPlaySparAction: () => this.triggerPlaySparAction(),
      spawnMelonBowlingAction: () => this.spawnMelonBowlingAction(),
      triggerBrachioTablePeekAction: () => this.triggerBrachioTablePeekAction(),
      triggerBrachioNeckHugAction: () => this.triggerBrachioNeckHugAction(),
      triggerBrachioStompDanceAction: () => this.triggerBrachioStompDanceAction(),
      toggleXylophoneAction: (pos?: THREE.Vector3) => this.toggleXylophoneAction(pos),
      selectDesktopTool: (tool: DesktopTool) => this.selectDesktopTool(tool),
      applySelectedTool: (tool: DesktopTool) => this.applySelectedTool(tool),
      spawnTabletThermal: () => this.spawnTabletThermal(),
      popBubbleWithJuice: (ev: BubblePopEvent, streak?: number) => this.popBubbleWithJuice(ev, streak),
      spawnBubbleFountain: (
        x: number,
        y: number,
        z: number,
        count?: number,
        dirX?: number,
        dirY?: number,
        dirZ?: number,
        playSound?: boolean,
      ) => this.spawnBubbleFountain(x, y, z, count, dirX, dirY, dirZ, playSound),
      triggerFrostEdgeSplash: () => this.triggerFrostEdgeSplash(),
      pulseBondBar: () => this.pulseBondBar(),
      showBondToast: (msg: string, dur?: number, opts?: CelebrationToastOptions) =>
        this.showBondToast(msg, dur, opts),
      updateHintForState: () => this.updateHintForState(),
      updateTabletHint: () => this.updateTabletHint(),
    };
  }
}
