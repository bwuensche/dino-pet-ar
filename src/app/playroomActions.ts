/**
 * Cross-Platform Playroom Gameplay Actions & HUD Hints (`src/app/playroomActions.ts`).
 *
 * Deep module owning:
 *  - Deduplicated Desktop + Tablet/Handheld gameplay triggers (tools, tricks, wearables, costumes,
 *    naps, couch hops, hideout, xylophone, hand/screen perch, thermal, hoops, groom, spar, melon
 *    bowling, Brachiosaurus peek/hug/stomp, high roost, wall cling, soap bubbles).
 *  - Desktop & Tablet HUD hint/status readouts, celebration toasts, bond-bar pulses, Stamp Card
 *    toggling, and Winter Snowball edge-frost splash routing (3D snow burst on Quest 3 / DOM overlay on 2D).
 */

import * as THREE from 'three';
import type { AerialToyStepCallbacks } from '../core/sims/aerialToySim.ts';
import type { BubblePopEvent } from '../core/sims/bubbleSim.ts';
import type { FetchBallBounceCallback } from '../core/sims/fetchBallSim.ts';
import type { TreatSlotState } from '../core/sims/treatPoolSim.ts';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import type { CelebrationToastOptions, DesktopTool } from '../core/hud/kidMenu.ts';
import type { BrainState, HandPerchSide } from '../core/brain/petBrain.ts';
import { getBondProgress, isXylophoneUnlocked } from '../core/domain/bondProgression.ts';
import { getPetDisplayName, type TrickId } from '../core/domain/petState.ts';
import {
  clearAllWearables,
  getEffectiveOutfit,
  isSantaWearable,
  toggleCostumeSet,
  toggleEquipWearable,
  type CostumeSetId,
  type WearableId,
} from '../core/domain/wearables.ts';
import { getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { computeForwardFloorSpot } from '../core/input/tabletGestures.ts';
import type { EntryScreen } from '../ui/entryScreen.ts';
import type { PlayroomHud, PlayroomHudCallbacks } from '../ui/playroomHud.ts';
import type { StampCardModal } from '../ui/stampCardModal.ts';
import {
  BUBBLE_RAINBOW_COLORS,
  type ArHardwarePort,
  type BandJamPort,
  type CompanionPoolPort,
  type HudActionSource,
  type PlayroomActionsPort,
  type RenderContextPort,
  type ScreenOverlaysPort,
  type SessionPort,
  type WorldSubsystemsPort,
} from './playroomRuntime.ts';

export type { HudActionSource };

export interface PlayroomActionsHost {
  readonly render: Pick<RenderContextPort, 'container' | 'controls'>;
  readonly world: Pick<
    WorldSubsystemsPort,
    | 'roomWorld'
    | 'toys'
    | 'toySims'
    | 'particles'
    | 'audio'
    | 'playdateDirector'
    | 'playerHeadWorld'
    | 'nestPos'
    | 'isWinterSeasonActive'
  >;
  readonly ar: Pick<ArHardwarePort, 'guides'>;
  readonly overlays: Pick<ScreenOverlaysPort, 'triggerFrostEdgeSplash'>;
  readonly pool: CompanionPoolPort;
  readonly bandJam: Pick<BandJamPort, 'trigger'>;
  readonly session: SessionPort;
  readonly gimmicks: GimmickCoordinator;
  readonly hud: PlayroomHud;
  readonly stampCard: StampCardModal;
  readonly entryScreen?: Pick<EntryScreen, 'setMuted'>;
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

export class PlayroomActions implements PlayroomActionsPort {
  private desktopRightHandOffered = false;
  private desktopLeftHandOffered = false;
  private groomToggleWing = false;

  // Reusable scratch vectors (zero per-call allocation on hot actions)
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchCarryPos = new THREE.Vector3();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchCamFwd = new THREE.Vector3();
  private readonly scratchCamRight = new THREE.Vector3();
  private readonly scratchCamUp = new THREE.Vector3();

  constructor(private readonly host: PlayroomActionsHost) {}

  public isDesktopRightHandOffered(): boolean {
    return this.desktopRightHandOffered;
  }

  public isDesktopLeftHandOffered(): boolean {
    return this.desktopLeftHandOffered;
  }

  private readonly scratchToyCbPos = new THREE.Vector3();
  private readonly onToyFireflyMote = (x: number, y: number, z: number): void => {
    this.host.world.particles.spawnFireflyMote(this.scratchToyCbPos.set(x, y, z));
  };
  private readonly onToyFishTrail = (slot: TreatSlotState): void => {
    this.scratchToyCbPos.set(slot.pos.x, slot.pos.y, slot.pos.z);
    this.host.world.particles.burstSparkles(this.scratchToyCbPos, [0xa6f0ff, 0xe8fbff, 0x7be6da], 2);
  };
  private readonly onToyBallBounce: FetchBallBounceCallback = (intensity, rainbowNoteIdx, x, y, z) => {
    const { audio, particles } = this.host.world;
    audio.withWorldSource(x, y, z, false, () => {
      if (rainbowNoteIdx !== undefined) audio.playRainbowBallChime(rainbowNoteIdx, intensity);
      else audio.playBallBounce(intensity);
    });
    if (rainbowNoteIdx !== undefined) {
      particles.burstSparkles(
        this.scratchToyCbPos.set(x, y, z),
        [0xf05454, 0xff9a3c, 0xffe054, 0x4cc97a, 0x45b8e6, 0xa774f5],
        8,
      );
    }
  };
  private readonly toyAerialCallbacks: AerialToyStepCallbacks = {
    onFireflyTrail: this.onToyFireflyMote,
    onThermalMote: this.onToyFireflyMote,
    onAmberGlint: (x, y, z) => {
      this.host.world.particles.burstSparkles(
        this.scratchToyCbPos.set(x, y, z),
        [0xffd466, 0xf5a623, 0xffffff],
        2,
      );
    },
  };
  private readonly scratchToyStepOpts = {
    carrierMouth: null as THREE.Vector3 | null,
    carrierTalon: null as THREE.Vector3 | null,
    onFishTrail: this.onToyFishTrail,
    onBallBounce: this.onToyBallBounce,
    aerialCallbacks: this.toyAerialCallbacks,
  };

  public stepPlayroomToysWithFeedback(
    dt: number,
    carrierMouth: THREE.Vector3,
    carrierTalon: THREE.Vector3,
  ): void {
    const { host } = this;
    this.scratchToyStepOpts.carrierMouth = carrierMouth;
    this.scratchToyStepOpts.carrierTalon = carrierTalon;
    const res = host.world.toySims.stepPlayroomToys(
      dt,
      host.world.roomWorld.playArea,
      this.scratchToyStepOpts,
    );
    if (res.bowling.melonBounced) host.world.audio.playBallBounce(res.bowling.melonBounceIntensity);
    if (res.bowling.strikeKnockedCount > 0) {
      const pool = host.pool;
      const trikeSlot = pool.getActiveSlotBySpecies('trike_baby');
      (trikeSlot?.brain ?? pool.brain).notifyMelonStrike(
        res.bowling.strikeKnockedCount,
        res.bowling.strikePosX,
        res.bowling.strikePosY,
        res.bowling.strikePosZ,
      );
      if (pool.isPlaydateActive()) {
        host.world.playdateDirector.notifyMelonStrike(pool.activeMembers, 'trike_baby');
      }
    }
  }

  public strikeXylophoneBar(barIndex: number): boolean {
    const { host, scratchPos } = this;
    const struck = host.world.toySims.keepsakes.strikeXylophoneBar(barIndex);
    if (struck === null) return false;
    host.world.toys.getXylophoneBarWorldPosition(struck, scratchPos);
    host.world.audio.withWorldSource(scratchPos.x, scratchPos.y, scratchPos.z, false, () => {
      host.world.audio.playXylophoneBar(struck);
    });
    host.world.particles.burstMusicalNotes(scratchPos, 5, true);
    return true;
  }

  // ---- Perch Offer State ----

  public clearDesktopHandPerchOffers(): void {
    const hud = this.host.hud;
    if (this.desktopRightHandOffered) {
      this.desktopRightHandOffered = false;
      this.host.ar.guides.desktopRightHand.group.visible = false;
      hud.setHandPerchOffered('right', false);
    }
    if (this.desktopLeftHandOffered) {
      this.desktopLeftHandOffered = false;
      this.host.ar.guides.desktopLeftHand.group.visible = false;
      hud.setHandPerchOffered('left', false);
    }
  }

  public clearHandPerchOffersState(): void {
    const session = this.host.session;
    const hud = this.host.hud;
    this.desktopRightHandOffered = false;
    this.desktopLeftHandOffered = false;
    this.host.ar.guides.desktopRightHand.group.visible = false;
    this.host.ar.guides.desktopLeftHand.group.visible = false;
    this.host.ar.guides.arRightPerchRing.visible = false;
    this.host.ar.guides.arLeftPerchRing.visible = false;
    session.syncScreenPerchOffer(false);
    hud.setHandPerchOffered('right', false);
    hud.setHandPerchOffered('left', false);
  }

  // ---- HUD Feedback, Toasts, Stamp Card & Hints ----

  public openStampCard(): void {
    const { session, pool, hud, stampCard } = this.host;
    const targetParent = session.isHandheldOverlayActive() ? hud.getHandheldOverlayRoot() : document.body;
    if (stampCard.root.parentElement !== targetParent) targetParent.appendChild(stampCard.root);
    stampCard.toggle(pool.brain.profile, pool.roster);
  }

  public pulseBondBar(): void {
    if (this.host.session.hasInteractive2dHud()) this.host.hud.pulseBondBar();
  }

  public showBondToast(msg: string, durationMs = 3000, opts?: CelebrationToastOptions): void {
    if (this.host.session.hasInteractive2dHud()) this.host.hud.showCelebrationToast(msg, durationMs, opts);
  }

  public triggerFrostEdgeSplash(): void {
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const session = host.session;
    if (session.isQuestXrActive()) {
      // Meta Quest 3 stereo: sprinkle a cute 3D snowflake burst just in front of gaze (zero HUD blocking!)
      session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      scratchPos.copy(scratchCamPos).addScaledVector(scratchCamFwd, 0.52).addScaledVector(scratchCamUp, 0.08);
      host.world.particles.burstSnowFlurry(scratchPos, 18, false);
      return;
    }
    const targetParent = session.isHandheldOverlayActive()
      ? host.hud.getHandheldOverlayRoot()
      : host.render.container;
    host.overlays.triggerFrostEdgeSplash(targetParent);
  }

  public updateHintForState(): void {
    const { host } = this;
    const pool = host.pool;
    const brain = pool.brain;
    const hud = host.hud;
    const cfg = getSpeciesConfig(brain.profile.speciesId);
    const petName = getPetDisplayName(brain.profile, true);
    const snap = brain.getSnapshot(host.world.roomWorld.playArea);
    if (snap.state === 'EGG_IDLE') {
      const tapsDone = Math.round(snap.eggTapProgress * cfg.eggTapsToHatch);
      hud.setHint(`Tap the speckled ${petName} egg to hatch it! (${tapsDone}/${cfg.eggTapsToHatch})`);
      hud.setStateReadout(`${petName} Egg (${tapsDone}/${cfg.eggTapsToHatch} taps)`);
      hud.syncProfileUnlocks(brain.profile);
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

    const activeTool = hud.getActiveTool();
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
    hud.setHint(stateLabels[snap.state] ?? defaultHint);
    hud.setStateReadout(
      `${cfg.shortName} • ${moodLabel} • Lv ${bondProg.level} ${bondProg.title}${surfaceTag}`,
    );
    hud.syncProfileUnlocks(brain.profile);
  }

  public updateTabletHint(): void {
    const { host } = this;
    const pool = host.pool;
    const session = host.session;
    const brain = pool.brain;
    const hud = host.hud;
    const cfg = getSpeciesConfig(brain.profile.speciesId);
    const snap = brain.getSnapshot(host.world.roomWorld.playArea);
    hud.syncProfileUnlocks(brain.profile);

    const mode = session.getMode();
    if (session.hasXrOrientationMismatch()) {
      hud.setHint('📱 Rotate back, or tap ✖️ & Start AR to switch orientation', {
        persist: true,
      });
      return;
    }
    if (session.isLockingFloorForScan()) {
      hud.setHint('🎯 Step 1/2: Aim at the floor & tap to lock exact floor height!');
      return;
    }
    if (session.isTabletScanningRoom()) {
      hud.setHint(
        session.isHandheldXrActive()
          ? `🔍 ${host.world.roomWorld.getHandheldSpatialSummary()}`
          : '🔍 Step 2/2: Pan around furniture, then tap Done & Save!',
      );
      return;
    }
    if (session.isHandheldXrActive() && host.world.roomWorld.isDebugWireframeEnabled()) {
      hud.setHint(`🔍 ${host.world.roomWorld.getHandheldSpatialSummary()}`, { persist: true });
      return;
    }
    if (session.isTabletPlacingNest()) {
      hud.setHint(
        mode.kind === 'photo_playroom'
          ? '📍 Tap any floor spot in your room photo to move your Cozy Nest!'
          : mode.kind === 'camera_ar'
            ? '🎯 Aim your camera at the floor & tap to place your nest!'
            : session.hasUnappliedSavedRoom()
              ? '💾 Line up the glowing room outline with your furniture & tap!'
              : '🎯 Point at the floor and tap to place your nest!',
      );
      return;
    }
    if (snap.state === 'EGG_IDLE') {
      const tapsDone = Math.round(snap.eggTapProgress * cfg.eggTapsToHatch);
      hud.setHint(`🥚 Tap the egg to hatch ${cfg.shortName}! (${tapsDone}/${cfg.eggTapsToHatch})`);
      return;
    }
    if (snap.isHandPerched) {
      hud.setHint('🦅 Rub its crest/wings to groom • Swipe up to fly!');
      return;
    }

    const tool = hud.getActiveTool();
    if (tool !== 'hand') {
      hud.setHint(TABLET_TOOL_HINTS[tool]);
      return;
    }
    if (snap.state === 'PETTED' || snap.state === 'GROOMING_PREEN') {
      hud.setHint('❤️ Purring happily! Keep rubbing gently!');
    } else if (snap.state === 'TICKLED') {
      hud.setHint('😆 Hehe! Tickle time!');
    } else if (snap.state === 'SNEEZING') {
      hud.setHint('🌶️ Wait for it… ACHOO!!');
    } else if (snap.state === 'SLEEPING') {
      hud.setHint('😴 Shhh… taking a cozy nap!');
    } else if (snap.state === 'HIDE_APPROACH') {
      hud.setHint('🙈 Scampering under the table to hide!');
    } else if (snap.state === 'UNDER_HIDE') {
      hud.setHint('🙈 Shhh… hiding under the table! Wait for it…');
    } else if (snap.state === 'UNDER_PEEK') {
      hud.setHint('👀 Peek-a-boo! Lurking under the table — tap to make it pounce!');
    } else if (mode.kind === 'photo_playroom') {
      hud.setHint('🖐️ Lay flat & play! Pet dino or tap floor!');
    } else if (mode.kind === 'touch_3d') {
      hud.setHint('🤚 Rub dino to pet • Tap floor to call • Drag room to look around!');
    } else {
      hud.setHint('🤚 Rub dino to pet • Tap floor to call over!');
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
    host.world.particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, ev.sizeTier === 'giant' ? 16 : 11);
    host.world.audio.withWorldSource(ev.x, ev.y, ev.z, false, () => {
      host.world.audio.playBubblePop(ev.sizeTier, streak);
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
    const pool = host.pool;
    host.gimmicks.activate('bubbles', pool.getGimmickCtx());
    host.world.toySims.bubbles.spawnBurst(x, y, z, count, dirX, dirY, dirZ);
    scratchPos.set(x, y, z);
    host.world.particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, 7);
    if (playSound) {
      host.world.audio.withWorldSource(x, y, z, false, () => {
        host.world.audio.playBubbleBlow();
      });
    }
    if (pool.isPlaydateActive()) {
      host.world.playdateDirector.tryFlybyPlayerJumpIn(pool.activeMembers);
    }
  }

  // ---- Tool Selection & Species-Specific Gameplay Actions ----

  /** Unified tool-selection transition shared by Desktop Preview, Tablet/iOS HUD & Photo Playroom! */
  public applySelectedTool(tool: DesktopTool): void {
    const { host } = this;
    const pool = host.pool;
    const brain = pool.brain;
    host.world.audio.unlock();
    const ctx = pool.getGimmickCtx();
    host.gimmicks.selectTool(tool, ctx);
    if (tool === 'firefly') {
      host.gimmicks.activate('firefly', ctx);
      host.world.toySims.aerial.setFireflyActive(
        true,
        brain.x + 0.35,
        host.world.nestPos.y + 0.16,
        brain.z + 0.35,
      );
      host.world.audio.playFireflyChime();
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
    const pool = host.pool;
    const session = host.session;
    host.world.audio.unlock();
    if (!getSpeciesConfig(pool.brain.profile.speciesId).canPerchOnHand) {
      this.desktopRightHandOffered = false;
      this.desktopLeftHandOffered = false;
      host.ar.guides.desktopRightHand.group.visible = false;
      host.ar.guides.desktopLeftHand.group.visible = false;
      return false;
    }
    if (side === 'right') {
      this.desktopRightHandOffered = !this.desktopRightHandOffered;
      host.ar.guides.desktopRightHand.group.visible =
        this.desktopRightHandOffered && !session.isWebXrActive();
    } else {
      this.desktopLeftHandOffered = !this.desktopLeftHandOffered;
      host.ar.guides.desktopLeftHand.group.visible = this.desktopLeftHandOffered && !session.isWebXrActive();
    }
    if (this.desktopRightHandOffered || this.desktopLeftHandOffered) {
      host.gimmicks.activate('hand_perch', pool.getGimmickCtx());
      host.render.controls.target.set(0.0, 0.94, 0.42);
    } else {
      host.gimmicks.dismiss('hand_perch', 'manual_toggle', pool.getGimmickCtx());
      host.render.controls.target.set(0.0, 0.28, 0.0);
    }
    this.updateHintForState();
    return side === 'right' ? this.desktopRightHandOffered : this.desktopLeftHandOffered;
  }

  public toggleTabletScreenPerch(): boolean {
    const { host } = this;
    const pool = host.pool;
    const session = host.session;
    host.world.audio.unlock();
    if (!getSpeciesConfig(pool.brain.profile.speciesId).canPerchOnHand || !pool.brain.isHatchedAndReady()) {
      session.syncScreenPerchOffer(false);
      return false;
    }
    const offered = !session.isScreenPerchOffered();
    session.syncScreenPerchOffer(offered);
    if (offered) {
      host.gimmicks.activate('hand_perch', pool.getGimmickCtx());
    } else {
      host.gimmicks.dismiss('hand_perch', 'manual_toggle', pool.getGimmickCtx());
      if (pool.brain.perchedOnHand) {
        pool.brain.commandTakeoff(host.world.roomWorld.playArea);
      }
    }
    this.updateTabletHint();
    return offered;
  }

  public commandTakeoff(source: HudActionSource): void {
    const { host } = this;
    host.world.audio.unlock();
    if (source === 'tablet') {
      host.session.syncScreenPerchOffer(false);
    } else {
      this.clearDesktopHandPerchOffers();
    }
    host.pool.brain.commandTakeoff(host.world.roomWorld.playArea);
    this.refreshHintsForSource(source);
  }

  public triggerDesktopClapRecall(source: HudActionSource = 'desktop'): void {
    const { host } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    if (!pool.brain.isFlyingSpecies() || !pool.brain.isHatchedAndReady()) return;
    host.gimmicks.activate('clap_recall', pool.getGimmickCtx());
    host.world.audio.playClapSound();
    pool.brain.triggerClapRecall(
      host.world.roomWorld.playArea,
      { x: host.world.playerHeadWorld.x, z: host.world.playerHeadWorld.z },
      host.world.playerHeadWorld.y,
    );
    this.refreshHintsForSource(source);
  }

  public spawnDesktopThermal(): void {
    const { host, scratchPos } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    const pteroSlot = pool.getActiveSlotBySpecies('ptero_mini');
    if (!pteroSlot || !pteroSlot.brain.isHatchedAndReady()) return;
    host.gimmicks.activate('thermal', pool.getGimmickCtx());
    host.world.toySims.aerial.spawnThermal(0.0, -0.22, host.world.nestPos.y);
    if (pool.isPlaydateActive()) {
      host.world.playdateDirector.tryFlybyPlayerJumpIn(pool.activeMembers);
    }
    host.world.audio.playThermalWhoosh();
    scratchPos.set(0.0, host.world.nestPos.y + 0.35, -0.22);
    host.world.particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 16);
    host.render.controls.target.set(0.0, 0.92, -0.18);
    this.updateHintForState();
  }

  public spawnTabletThermal(): void {
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    const pteroSlot = pool.getActiveSlotBySpecies('ptero_mini');
    if (!pteroSlot || !pteroSlot.brain.isHatchedAndReady()) return;
    host.gimmicks.activate('thermal', pool.getGimmickCtx());
    host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const spot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, host.world.nestPos.y, 1.05);
    host.world.toySims.aerial.spawnThermal(spot.x, spot.z, host.world.nestPos.y);
    if (pool.isPlaydateActive()) {
      host.world.playdateDirector.tryFlybyPlayerJumpIn(pool.activeMembers);
    }
    host.world.audio.playThermalWhoosh();
    scratchPos.set(spot.x, host.world.nestPos.y + 0.35, spot.z);
    host.world.particles.burstSparkles(scratchPos, [0x8ef5e8, 0xffe49e, 0xffffff], 18);
    this.updateTabletHint();
  }

  public spawnDesktopHoops(): void {
    const { host, scratchPos } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    if (!pool.brain.isFlyingSpecies() || !pool.brain.isHatchedAndReady()) return;
    if (host.world.toySims.aerial.hasActiveHoops()) {
      host.gimmicks.dismiss('sky_hoops', 'manual_toggle', pool.getGimmickCtx());
    } else {
      host.gimmicks.activate('sky_hoops', pool.getGimmickCtx(), { uses: 3 });
      host.world.toySims.aerial.spawnHoopCourse(host.world.nestPos.y);
      host.world.audio.playHoopWhooshChime(1);
      scratchPos.set(0.0, host.world.nestPos.y + 1.25, -0.5);
      host.world.particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 18);
      host.render.controls.target.set(0.0, 1.05, -0.35);
    }
    this.updateHintForState();
  }

  public spawnTabletHoops(): void {
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    if (!pool.brain.isFlyingSpecies() || !pool.brain.isHatchedAndReady()) return;
    if (host.world.toySims.aerial.hasActiveHoops()) {
      host.gimmicks.dismiss('sky_hoops', 'manual_toggle', pool.getGimmickCtx());
      this.updateTabletHint();
      return;
    }
    host.gimmicks.activate('sky_hoops', pool.getGimmickCtx(), { uses: 3 });
    host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const center = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, host.world.nestPos.y, 1.35);
    const baseYaw = Math.atan2(scratchCamPos.x - center.x, scratchCamPos.z - center.z);
    const offsets: Array<[number, number, number]> = [
      [-0.55, 1.05, 0.15],
      [0.0, 1.28, -0.18],
      [0.55, 1.08, 0.15],
    ];
    for (const [ox, oy, oz] of offsets) {
      const hx = center.x + scratchCamRight.x * ox + scratchCamFwd.x * oz;
      const hz = center.z + scratchCamRight.z * ox + scratchCamFwd.z * oz;
      const hy = host.world.nestPos.y + oy;
      host.world.toySims.aerial.spawnHoop(hx, hy, hz, baseYaw);
    }
    host.world.audio.playHoopWhooshChime(1);
    scratchPos.set(center.x, host.world.nestPos.y + 1.2, center.z);
    host.world.particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 18);
    this.updateTabletHint();
  }

  public triggerDesktopGroom(fromTablet = false): void {
    const { host } = this;
    const brain = host.pool.brain;
    host.world.audio.unlock();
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
    const pool = host.pool;
    const brain = pool.brain;
    host.world.audio.unlock();
    if (!brain.isTriceratops() || !brain.isHatchedAndReady()) return;
    host.gimmicks.activate('play_spar', pool.getGimmickCtx());
    // Position the virtual play-spar palm ~0.85m in front of the Triceratops toward the player!
    const dx = host.world.playerHeadWorld.x - brain.x;
    const dz = host.world.playerHeadWorld.z - brain.z;
    const d = Math.hypot(dx, dz);
    const nx = d > 0.05 ? dx / d : Math.sin(brain.yaw);
    const nz = d > 0.05 ? dz / d : Math.cos(brain.yaw);
    const sparDist = Math.min(0.95, Math.max(0.55, d * 0.65));
    const tx = brain.x + nx * sparDist;
    const tz = brain.z + nz * sparDist;
    const ty = brain.y + 0.25;
    if (brain.triggerPlaySpar(tx, ty, tz, 'right')) {
      scratchPos.set(tx, ty, tz);
      host.world.particles.burstSparkles(scratchPos, [0xf0c975, 0xd86e46, 0xffffff], 14);
      this.updateHintForState();
      if (host.session.isHandheldOverlayActive()) this.updateTabletHint();
    }
  }

  public spawnMelonBowlingAction(): void {
    const { host, scratchDir, scratchCarryPos } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    const trikeSlot = pool.getActiveSlotBySpecies('trike_baby');
    const bowlerBrain = trikeSlot?.brain ?? pool.brain;
    const bowlerActor = trikeSlot?.actor ?? pool.actor;
    if (!bowlerBrain.isTriceratops() || !bowlerBrain.isHatchedAndReady()) return;
    host.gimmicks.activate('melon_bowling', pool.getGimmickCtx(), { phase: 'active' });
    bowlerActor.getForwardDirection(scratchDir);
    host.world.toySims.bowling.spawnLane(
      bowlerBrain.x,
      bowlerBrain.z,
      scratchDir.x,
      scratchDir.z,
      host.world.roomWorld.playArea,
    );
    if (pool.isPlaydateActive()) {
      host.world.playdateDirector.notifyBuddyCheerSquad(
        pool.activeMembers,
        'trike_baby',
        bowlerBrain.x + scratchDir.x * 0.72,
        bowlerBrain.z + scratchDir.z * 0.72,
      );
    }
    host.world.particles.burstSparkles(
      scratchCarryPos.set(
        bowlerBrain.x + scratchDir.x * 0.52,
        bowlerBrain.y + 0.14,
        bowlerBrain.z + scratchDir.z * 0.52,
      ),
      [0x8ce076, 0xf0c975, 0xffffff],
      14,
    );
    host.world.audio.playChirp(0.88);
    this.updateHintForState();
    if (host.session.isHandheldOverlayActive()) this.updateTabletHint();
  }

  public triggerBrachioTablePeekAction(): void {
    const { host } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    const brachioSlot = pool.getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? pool.brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    host.gimmicks.activate('table_peek', pool.getGimmickCtx());
    if (
      bBrain.peekOverTableOrCouch(host.world.roomWorld.playArea, {
        x: host.world.playerHeadWorld.x,
        z: host.world.playerHeadWorld.z,
      })
    ) {
      this.updateHintForState();
      if (host.session.isHandheldOverlayActive()) this.updateTabletHint();
    }
  }

  public triggerBrachioNeckHugAction(): void {
    const { host } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    const brachioSlot = pool.getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? pool.brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    host.gimmicks.activate('neck_hug', pool.getGimmickCtx());
    if (bBrain.triggerNeckHug()) {
      this.updateHintForState();
      if (host.session.isHandheldOverlayActive()) this.updateTabletHint();
    }
  }

  public triggerBrachioStompDanceAction(): void {
    const { host } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    const brachioSlot = pool.getActiveSlotBySpecies('brachio_baby');
    const bBrain = brachioSlot?.brain ?? pool.brain;
    if (!bBrain.isBrachiosaurus() || !bBrain.isHatchedAndReady()) return;
    host.gimmicks.activate('stomp_dance', pool.getGimmickCtx());
    if (bBrain.triggerStompDance()) {
      this.updateHintForState();
      if (host.session.isHandheldOverlayActive()) this.updateTabletHint();
    }
  }

  public triggerDesktopHighRoost(fromTablet = false): void {
    const { host } = this;
    const brain = host.pool.brain;
    host.world.audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    this.clearDesktopHandPerchOffers();
    if (brain.commandHighRoost(host.world.roomWorld.playArea)) {
      host.render.controls.target.set(0.0, 1.24, -1.65);
      this.updateHintForState();
    }
    if (fromTablet) this.updateTabletHint();
  }

  public triggerDesktopWallCling(fromTablet = false): void {
    const { host } = this;
    const brain = host.pool.brain;
    host.world.audio.unlock();
    if (!brain.isFlyingSpecies() || !brain.isHatchedAndReady()) return;
    this.clearDesktopHandPerchOffers();
    if (brain.commandWallCling(host.world.roomWorld.playArea)) {
      host.render.controls.target.set(-0.9, 1.32, -0.75);
      this.updateHintForState();
    }
    if (fromTablet) this.updateTabletHint();
  }

  public toggleXylophoneAction(customPos?: THREE.Vector3): void {
    const { host, scratchPos } = this;
    const pool = host.pool;
    const brain = pool.brain;
    host.world.audio.unlock();
    if (!brain.isHatchedAndReady() || !isXylophoneUnlocked(brain.profile.bondLevel)) {
      host.world.audio.playWarmPlink();
      this.showBondToast('🎁 Keep playing together to unlock a musical surprise!', 2400, {
        tone: 'info',
        iconText: '🎁 🎶',
      });
      return;
    }
    if (host.world.toySims.keepsakes.isXylophoneActive() && !customPos) {
      host.gimmicks.dismiss('xylophone', 'manual_toggle', pool.getGimmickCtx());
      host.world.audio.playUiPop(0.88);
      this.showBondToast('🎶 Mini-Xylophone tucked away!', 1600, {
        tone: 'info',
        iconText: '🎶 🧺',
      });
      return;
    }
    host.gimmicks.activate('xylophone', pool.getGimmickCtx());
    let placePos: THREE.Vector3;
    let faceYaw: number;
    if (customPos) {
      placePos = customPos;
      faceYaw = Math.atan2(
        host.world.playerHeadWorld.x - customPos.x,
        host.world.playerHeadWorld.z - customPos.z,
      );
    } else {
      const dx = brain.x - host.world.playerHeadWorld.x;
      const dz = brain.z - host.world.playerHeadWorld.z;
      const len = Math.max(0.05, Math.hypot(dx, dz));
      placePos = scratchPos.set(
        brain.x - (dx / len) * 0.42,
        host.world.roomWorld.playArea.floorY,
        brain.z - (dz / len) * 0.42,
      );
      faceYaw = Math.atan2(dx, dz);
    }
    host.world.toySims.keepsakes.placeXylophone(
      placePos.x,
      placePos.z,
      faceYaw,
      host.world.roomWorld.playArea,
    );
    host.world.particles.burstSparkles(placePos, [0xf05454, 0xffe054, 0x4cc97a, 0x45b8e6, 0xa774f5], 16);
    host.world.audio.playXylophoneIntroArpeggio();
    const xyloStim = host.world.toySims.keepsakes.getXylophoneStimulus();
    if (xyloStim) {
      brain.inviteToXylophone(xyloStim, host.world.roomWorld.playArea);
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
    const pool = host.pool;
    host.world.audio.unlock();
    host.hud.clearNewUnlockItem('trick', trickId);
    host.gimmicks.activate('trick', pool.getGimmickCtx());
    if (pool.isPlaydateActive()) {
      const res = host.world.playdateDirector.triggerCopycatTricks(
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
    const pool = host.pool;
    const brain = pool.brain;
    const actor = pool.actor;
    const winterSeasonActive = host.world.isWinterSeasonActive();
    host.world.audio.unlock();
    host.hud.clearNewUnlockItem('wearable', wearableId);
    if (!toggleEquipWearable(brain.profile, wearableId, winterSeasonActive)) return;
    const outfit = getEffectiveOutfit(brain.profile, winterSeasonActive);
    actor.applyWearables(outfit.hat, outfit.neck, outfit.face);
    actor.getHeadWorldPosition(scratchPos);
    const nowEquipped =
      brain.profile.equippedHat === wearableId ||
      brain.profile.equippedNeck === wearableId ||
      brain.profile.equippedFace === wearableId;
    host.world.particles.burstSparkles(
      scratchPos,
      isSantaWearable(wearableId) ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
      16,
    );
    if (isSantaWearable(wearableId) && nowEquipped) {
      host.world.audio.playSleighBellJingle(false);
    }
    host.world.audio.playChirp(0.85);
    if (nowEquipped) {
      brain.notifyWearableEquipped();
    }
    pool.persistActiveRoster();
    this.refreshHintsForSource(source);
  }

  public toggleCostumeSetAction(setId: CostumeSetId, source: HudActionSource): void {
    const { host, scratchPos } = this;
    const pool = host.pool;
    const brain = pool.brain;
    const actor = pool.actor;
    const winterSeasonActive = host.world.isWinterSeasonActive();
    host.world.audio.unlock();
    const res = toggleCostumeSet(brain.profile, setId, winterSeasonActive);
    if (!res.changed || !res.set) return;
    const hud = host.hud;
    hud.clearNewUnlockItem('wearable', res.set.hat);
    hud.clearNewUnlockItem('wearable', res.set.neck);
    hud.clearNewUnlockItem('wearable', res.set.face);
    const outfit = getEffectiveOutfit(brain.profile, winterSeasonActive);
    actor.applyWearables(outfit.hat, outfit.neck, outfit.face);
    actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstSparkles(
      scratchPos,
      setId === 'winter_santa' ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
      res.equipped ? 24 : 12,
    );
    if (setId === 'winter_santa' && res.equipped) {
      host.world.audio.playSleighBellJingle(true);
    } else {
      host.world.audio.playChirp(res.equipped ? 1.05 : 0.78);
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
    const pool = host.pool;
    host.world.audio.unlock();
    if (!clearAllWearables(pool.brain.profile)) return;
    pool.actor.applyWearables(null, null, null);
    pool.actor.getHeadWorldPosition(scratchPos);
    host.world.particles.burstSparkles(scratchPos, [0xffffff, 0x93c5fd], 10);
    host.world.audio.playChirp(0.75);
    pool.persistActiveRoster();
    this.refreshHintsForSource(source);
  }

  public toggleNapAction(source: HudActionSource): void {
    const { host } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    if (pool.brain.state === 'SLEEPING') {
      pool.brain.toggleNap(host.world.roomWorld.playArea);
      if (pool.isPlaydateActive()) {
        for (let i = 0; i < pool.activeSlots.length; i++) {
          if (
            pool.activeSlots[i].speciesId !== pool.roster.activeSpeciesId &&
            pool.activeSlots[i].brain.state === 'SLEEPING'
          ) {
            pool.activeSlots[i].brain.toggleNap(host.world.roomWorld.playArea);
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
    const pool = host.pool;
    host.world.audio.unlock();
    pool.brain.celebrateHop();
    pool.persistActiveRoster();
    this.refreshHintsForSource(source);
  }

  public toggleCouchHopAction(source: HudActionSource): void {
    const { host } = this;
    const brain = host.pool.brain;
    host.world.audio.unlock();
    if (brain.currentSurfaceId !== null) {
      brain.hopDownToFloor(host.world.roomWorld.playArea);
    } else if (host.world.roomWorld.playArea.hopSurfaces.length > 0) {
      brain.hopToSurface(host.world.roomWorld.playArea, host.world.roomWorld.playArea.hopSurfaces[0].id);
    }
    this.refreshHintsForSource(source);
  }

  public toggleTableHideAction(source: HudActionSource): void {
    const { host } = this;
    const pool = host.pool;
    host.world.audio.unlock();
    host.gimmicks.activate('table_hide', pool.getGimmickCtx());
    const ok = pool.brain.hideUnderTable(host.world.roomWorld.playArea, {
      x: host.world.playerHeadWorld.x,
      z: host.world.playerHeadWorld.z,
    });
    if (!ok) {
      host.world.audio.playConfusedQuestion();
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
    host.world.audio.unlock();
    const nextMuted = !host.world.audio.isMuted();
    host.world.audio.setMuted(nextMuted);
    host.entryScreen?.setMuted(nextMuted);
    host.hud.setMuted(nextMuted);
    return nextMuted;
  }

  private getActiveHudSource(): HudActionSource {
    return this.host.session.isHandheldOverlayActive() ? 'tablet' : 'desktop';
  }

  private refreshHintsForActiveMode(): void {
    this.refreshHintsForSource(this.getActiveHudSource());
  }

  /**
   * Shared HUD action callbacks reused by both `EntryScreen` and the unified `PlayroomHud`.
   */
  public buildSharedHudCallbacks() {
    const { host } = this;
    const syncTablet = () => {
      if (host.session.isHandheldOverlayActive()) this.updateTabletHint();
    };
    return {
      onSelectSpecies: async (speciesId: SpeciesId) => {
        host.world.audio.unlock();
        await host.pool.switchSpecies(speciesId);
        syncTablet();
      },
      onTogglePlaydate: async () => {
        const active = await host.pool.togglePlaydateMode();
        syncTablet();
        return active;
      },
      onTogglePlaydateMember: async (sid: SpeciesId) => host.pool.togglePlaydateMemberInRoom(sid),
      onInviteAllPlaydate: async () => host.pool.inviteAllPlaydateFriends(),
      onSoloPlaydate: async () => host.pool.setSoloPlaydateMode(),
      onTriggerPartyChorus: () => {
        host.pool.triggerPartyChorus();
        syncTablet();
      },
      onTriggerBandJam: () => {
        host.bandJam.trigger();
        syncTablet();
      },
      onPicnicScatter: () => {
        host.pool.triggerPicnicScatter();
        syncTablet();
      },
      onGatherPose: () => {
        host.pool.triggerGatherPose();
        syncTablet();
      },
      onCapturePhoto: () => host.pool.captureGroupPhoto(),
      onClapRecall: () => this.triggerDesktopClapRecall(this.getActiveHudSource()),
      onGroomPreen: () => this.triggerDesktopGroom(host.session.isHandheldOverlayActive()),
      onHighRoost: () => this.triggerDesktopHighRoost(host.session.isHandheldOverlayActive()),
      onWallCling: () => this.triggerDesktopWallCling(host.session.isHandheldOverlayActive()),
      onCommandTakeoff: () => this.commandTakeoff(this.getActiveHudSource()),
      onPlaySpar: () => this.triggerPlaySparAction(),
      onSpawnMelonBowling: () => this.spawnMelonBowlingAction(),
      onBrachioTablePeek: () => this.triggerBrachioTablePeekAction(),
      onBrachioNeckHug: () => this.triggerBrachioNeckHugAction(),
      onBrachioStompDance: () => this.triggerBrachioStompDanceAction(),
      onHappyHop: () => this.triggerHappyHopAction(this.getActiveHudSource()),
      onToggleCouchHop: () => this.toggleCouchHopAction(this.getActiveHudSource()),
      onToggleTableHide: () => this.toggleTableHideAction(this.getActiveHudSource()),
      onToggleXylophone: () => {
        host.hud.clearNewUnlockItem('xylophone');
        this.toggleXylophoneAction();
      },
      onCycleTimeOfDay: () => host.session.cycleRoomTimeOfDay(),
      onToggleNap: () => this.toggleNapAction(this.getActiveHudSource()),
      onTriggerTrick: (trickId: TrickId) => this.triggerTrickAction(trickId, this.getActiveHudSource()),
      onToggleWearable: (wearableId: WearableId) =>
        this.toggleWearableAction(wearableId, this.getActiveHudSource()),
      onToggleCostumeSet: (setId: CostumeSetId) =>
        this.toggleCostumeSetAction(setId, this.getActiveHudSource()),
      onClearWearables: () => this.clearWearablesAction(this.getActiveHudSource()),
      onToggleMute: () => this.toggleMuteAction(),
      onOpenStampCard: () => {
        host.world.audio.unlock();
        this.openStampCard();
      },
      onUiPop: (pitchScale?: number) => host.world.audio.playUiPop(pitchScale),
      onUiOpen: () => host.world.audio.playUiOpen(),
      onUiMystery: () => host.world.audio.playUiMysteryShimmer(),
    };
  }

  public buildPlayroomHudCallbacks(opts?: { onDesktopMenuReturned?: () => void }): PlayroomHudCallbacks {
    const { host } = this;
    return {
      ...this.buildSharedHudCallbacks(),
      onShowcaseGreet: () => host.session.triggerMenuShowcaseGreet(true),
      onSelectTool: (tool) => {
        this.applySelectedTool(tool);
        this.refreshHintsForActiveMode();
      },
      onToggleHandPerch: (side) => this.toggleDesktopHandPerch(side),
      onToggleScreenPerch: () => this.toggleTabletScreenPerch(),
      onSpawnThermal: () =>
        host.session.isHandheldOverlayActive() ? this.spawnTabletThermal() : this.spawnDesktopThermal(),
      onSpawnHoops: () =>
        host.session.isHandheldOverlayActive() ? this.spawnTabletHoops() : this.spawnDesktopHoops(),
      onStartMoveNest: () => host.session.toggleTabletMoveNest(),
      onConfirmPlaceNest: () => host.session.confirmOrDismissTabletNestPlacement(),
      onFinishRoomScan: () => host.session.finishTabletRoomScan(),
      onToggleRoomDebug: () => host.session.toggleRoomDebugWireframe(host.session.isHandheldOverlayActive()),
      onClearSavedRoom: () => host.session.clearSavedRoomData(true),
      onEditPhotoRoom: () => host.session.openPhotoPlayroomModal(false),
      onTogglePhotoBackdrop: () =>
        host.session.isHandheldOverlayActive()
          ? host.session.toggleTabletPhotoBackdrop()
          : host.session.toggleDesktopPhotoBackdrop(),
      onSnapCameraPlayroom: () => host.session.snapCameraToPhotoPlayroom(),
      onResetEgg: () => {
        host.world.audio.unlock();
        host.pool.resetEgg();
        this.refreshHintsForActiveMode();
      },
      onExit: () => {
        if (host.session.isHandheldOverlayActive()) {
          host.session.exitActivePlaySession();
        } else {
          host.session.exitPlayToMenu({ resetCameraFov: true });
          opts?.onDesktopMenuReturned?.();
        }
      },
    };
  }
}
