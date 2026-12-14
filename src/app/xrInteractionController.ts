/**
 * Quest 3 & WebXR Hand-Tracking / Controller Interaction Controller (`src/app/xrInteractionController.ts`).
 *
 * Deep module owning:
 *  - Held-item lifecycle (`heldItem`, 280 ms hand-tracking occlusion grace, quick-tap carry promotion,
 *    carry flick launches, drop re-grab cooldown, tambourine & bubble-wand streaming)
 *  - Palm-Up 8-Slot 3D Quick Ring activation (`activateQuickRingSlot`) & fingertip dwell progress
 *  - Per-frame XR hand & controller interactions (`processFrame` / `processCurrentSnapshots`):
 *    Room Scan panel poke, bare-hand egg tap, floor toy pickup, xylophone poke, welcome-gift pickup,
 *    firefly ray-aim, bubble popping, nest hotspot poke/ray, Bond Lv 4+ High-Five, Playdate Jump-Ins
 *    (routed via `src/core/input/tapPriority.ts`), petting/tickling, clap recall / Playdate gather,
 *    thermal swipe, dual-palm falconry perching, Triceratops shield-palm Play-Spar, and beckoning.
 *  - WebXR controller `selectstart` fallback (`attachControllers` / `dispose`).
 *
 * Zero per-frame allocations inside `processFrame()` / `processCurrentSnapshots()` (reuses
 * pre-allocated scratch vectors, raycaster, hit-array buffer, hand arrays, and stimulus objects
 * to stay locked at 72-90 FPS on Meta Quest 3).
 */

import * as THREE from 'three';
import type { BubblePopEvent } from '../core/sims/bubbleSim.ts';
import type { PlayroomToySims } from '../core/sims/playroomToysSim.ts';
import {
  QUICK_RING_TO_GIMMICK,
  type GimmickCoordinator,
  type GimmickId,
  type GimmickTransitionContext,
} from '../core/gameplay/gimmickCoordinator.ts';
import type { CelebrationToastOptions } from '../core/hud/kidMenu.ts';
import type { HandPerchStimulus, PetBrain, PetZone, SparOfferStimulus } from '../core/brain/petBrain.ts';
import { cycleUnlockedWearable, getPetDisplayName, type TrickId } from '../core/domain/petState.ts';
import {
  canActivatePlaydate,
  type PlaydateDirector,
  type PlaydateMember,
} from '../core/gameplay/playdateDirector.ts';
import type { PetRosterSave } from '../core/persistence/saveStore.ts';
import { getEffectiveEquippedWearable, isSantaWearable } from '../core/domain/seasons.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { resolveDinoTapBehavior } from '../core/input/tapPriority.ts';
import {
  getQuickRingDwellSec,
  HELD_ITEM_TO_GIMMICK,
  shouldFlickLaunchCarryItem,
  shouldPromoteQuickTapToCarry,
  stepHeldItemTracking,
  XR_DROP_REGRAB_COOLDOWN_SEC,
  type HeldItemState,
  type HeldMode,
} from '../core/input/xrHeldItem.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import type { DinoActor } from '../render/dino/dinoActor.ts';
import type { EggNestActor } from '../render/scene/eggNestActor.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';
import type { ToyManager } from '../render/toys/toyManager.ts';
import {
  friendActionToSpeciesId,
  type QuickRing3D,
  type QuickRingAction,
} from '../render/xrUi/quickRing3D.ts';
import type { RoomScanPanel3D } from '../render/xrUi/roomScanPanel3D.ts';
import type { HandSnapshot, XrInputAdapter } from '../xr/inputAdapter.ts';
import type { RoomWorld } from '../xr/spatial/roomWorld.ts';
import type { WorldHotspotController } from './worldHotspots.ts';

export type HeldItem = HeldItemState | null;

export interface CompanionSlotView {
  readonly speciesId: SpeciesId;
  readonly brain: PetBrain;
  readonly actor: DinoActor;
}

export interface CompanionZoneHit {
  slot: CompanionSlotView;
  zone: PetZone;
}

export interface XrInteractionHost {
  readonly renderer?: THREE.WebGLRenderer;
  readonly scene?: THREE.Scene;
  readonly xrInput: XrInputAdapter;
  readonly quickRing: QuickRing3D;
  readonly roomScanPanel3D: RoomScanPanel3D;
  readonly roomWorld: RoomWorld;
  readonly eggNest: EggNestActor;
  readonly worldHotspots: WorldHotspotController;
  readonly toys: ToyManager;
  readonly toySims: PlayroomToySims;
  readonly particles: ParticlePool;
  readonly audio: AudioEngine;
  readonly gimmicks: GimmickCoordinator;
  readonly playdateDirector: PlaydateDirector;
  readonly playerHeadWorld: THREE.Vector3;
  readonly nestPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly arRightPerchRing: THREE.Mesh;
  readonly arLeftPerchRing: THREE.Mesh;
  readonly arSparShieldRing: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  readonly getRoster: () => PetRosterSave;
  readonly getLeadBrain: () => PetBrain;
  readonly getLeadActor: () => DinoActor;
  readonly getActiveSlots: () => readonly CompanionSlotView[];
  readonly getActiveMembers: () => readonly PlaydateMember[];
  readonly getActiveSlotBySpecies: (sid: SpeciesId) => CompanionSlotView | null;
  readonly findActiveCompanionByPoint: (pt: THREE.Vector3, out?: CompanionZoneHit) => CompanionZoneHit | null;
  readonly findActiveCompanionByPetRay: (
    rc: THREE.Raycaster,
    out?: CompanionZoneHit,
  ) => CompanionZoneHit | null;
  readonly findActiveCompanionByHitRay: (rc: THREE.Raycaster) => CompanionSlotView | null;

  readonly isArActive?: () => boolean;
  readonly isTabletOverlayActive?: () => boolean;
  readonly isArNestPlaced?: () => boolean;
  readonly placeQuestNestAtReticle?: (reticlePos: THREE.Vector3) => void;
  readonly isPlaydateActive: () => boolean;
  readonly isWinterSeasonActive: () => boolean;
  readonly isQuestScanningRoom: () => boolean;
  readonly getQuestPanelPokeLockUntilMs: () => number;
  readonly getGimmickCtx: () => GimmickTransitionContext;

  readonly finishQuestRoomScan: () => void;
  readonly markQuestEggAnchorPlaced: () => void;
  readonly focusLeadSpecies: (sid: SpeciesId, pulseHalo?: boolean) => void;
  readonly switchSpecies: (nextId: SpeciesId) => Promise<void>;
  readonly togglePlaydateMode: () => Promise<boolean>;
  readonly togglePlaydateMemberInRoom: (speciesId: SpeciesId) => Promise<void>;
  readonly triggerPicnicScatter: (originOverride?: THREE.Vector3) => void;
  readonly triggerGatherPose: () => void;
  readonly triggerBandJam: (holdPositionOverride?: THREE.Vector3) => void;
  readonly hitBandJamBeat: (soloSpeciesId?: SpeciesId | null) => void;
  readonly toggleXylophoneAction: (customPos?: THREE.Vector3) => void;
  readonly spawnMelonBowlingAction: () => void;
  readonly triggerBrachioStompDanceAction: () => void;
  readonly handleTugPlayerRelease: () => void;
  readonly popBubbleWithJuice: (ev: BubblePopEvent, streak?: number) => void;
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
  readonly showBondToast: (msg: string, durationMs?: number, opts?: CelebrationToastOptions) => void;
  readonly persistActiveRoster: () => void;
  readonly nowMs?: () => number;
}

export class XrInteractionController {
  private heldItem: HeldItem = null;
  private lastHandEggTapMs = 0;
  private lastPetHapticMs = 0;
  private lastBubbleWandAudioMs = 0;
  private lastHoveredRingSlot: QuickRingAction | null = null;
  private ringTouchSlot: QuickRingAction | null = null;
  private ringTouchDwell = 0;
  private lastRingTriggerMs = 0;
  private dropRegrabCooldown = 0;
  private playdateTrickCycleIdx = 0;

  private controllersAttached = false;
  private readonly controllerListeners: Array<{
    controller: THREE.XRTargetRaySpace;
    handler: () => void;
  }> = [];

  // Pre-allocated zero-GC scratch containers for 72-90 FPS Quest 3 frame loop
  private readonly raycaster = new THREE.Raycaster();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchCarryPos = new THREE.Vector3();
  private readonly scratchVel = new THREE.Vector3();
  private readonly scratchReticle = new THREE.Vector3();
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchHits: THREE.Intersection[] = [];
  private readonly scratchPointHit: CompanionZoneHit = {
    slot: null as unknown as CompanionSlotView,
    zone: 'head',
  };
  private readonly scratchRayHit: CompanionZoneHit = {
    slot: null as unknown as CompanionSlotView,
    zone: 'head',
  };
  private readonly handsRightFirst: [HandSnapshot, HandSnapshot];
  private readonly handsLeftFirst: [HandSnapshot, HandSnapshot];
  private readonly scratchRightPerch: HandPerchStimulus = {
    side: 'right',
    offered: true,
    x: 0,
    y: 0,
    z: 0,
    facingYaw: 0,
    handSpeed: 0,
    handVelY: 0,
  };
  private readonly scratchLeftPerch: HandPerchStimulus = {
    side: 'left',
    offered: true,
    x: 0,
    y: 0,
    z: 0,
    facingYaw: 0,
    handSpeed: 0,
    handVelY: 0,
  };
  private readonly scratchSparOffer: SparOfferStimulus = {
    offered: true,
    side: 'right',
    x: 0,
    y: 0,
    z: 0,
  };
  private readonly scratchDinoTapCtx = {
    playdateActive: false,
    state: 'IDLE' as PetBrain['state'],
    ballActiveOrCarried: false,
    carryingBall: false,
    isFlyingSpecies: false,
    distToNestM: 99,
  };

  constructor(private readonly host: XrInteractionHost) {
    this.handsRightFirst = [host.xrInput.right.snapshot, host.xrInput.left.snapshot];
    this.handsLeftFirst = [host.xrInput.left.snapshot, host.xrInput.right.snapshot];
  }

  public attachControllers(): void {
    if (this.controllersAttached || !this.host.renderer || !this.host.scene) return;
    this.controllersAttached = true;
    for (let i = 0; i < 2; i++) {
      const controller = this.host.renderer.xr.getController(i);
      const handler = () => this.onXrControllerSelectStart(controller);
      controller.addEventListener('selectstart', handler);
      this.host.scene.add(controller);
      this.controllerListeners.push({ controller, handler });
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.controllerListeners.length; i++) {
      const { controller, handler } = this.controllerListeners[i];
      controller.removeEventListener('selectstart', handler);
      this.host.scene?.remove(controller);
    }
    this.controllerListeners.length = 0;
    this.controllersAttached = false;
    this.heldItem = null;
  }

  public getHeldItem(): HeldItem {
    return this.heldItem;
  }

  public isHoldingGimmick(id: GimmickId): boolean {
    return this.heldItem !== null && HELD_ITEM_TO_GIMMICK[this.heldItem.kind] === id;
  }

  public clearHeldItem(): void {
    this.heldItem = null;
  }

  public clearHeldItemForGimmick(id: GimmickId): void {
    if (this.heldItem && HELD_ITEM_TO_GIMMICK[this.heldItem.kind] === id) {
      this.heldItem = null;
    }
  }

  private getNowMs(): number {
    return this.host.nowMs ? this.host.nowMs() : performance.now();
  }

  public activateQuickRingSlot(slot: QuickRingAction, handPos: THREE.Vector3, mode: HeldMode): void {
    const { host, scratchPos } = this;
    const { audio, xrInput, gimmicks, toys, toySims, particles, playerHeadWorld, nestPos } = host;
    const brain = host.getLeadBrain();
    const dinoActor = host.getLeadActor();
    const roster = host.getRoster();
    const winterSeasonActive = host.isWinterSeasonActive();

    audio.unlock();
    xrInput.pulseHaptics('right', 0.45, 50);
    xrInput.closeControllerRing();
    this.lastRingTriggerMs = this.getNowMs();
    this.ringTouchSlot = null;
    this.ringTouchDwell = 0;

    const ringGimmickId = QUICK_RING_TO_GIMMICK[slot];
    if (ringGimmickId && slot !== 'firefly' && slot !== 'xylophone' && slot !== 'tambourine') {
      const holdPhase =
        slot === 'amber' ||
        slot === 'flower_ring' ||
        slot === 'tug_rope' ||
        slot === 'ball' ||
        slot === 'snowball' ||
        slot === 'berry' ||
        slot === 'biscuit' ||
        slot === 'pepper' ||
        slot === 'fish' ||
        slot === 'fern' ||
        slot === 'leaf_branch';
      if (slot !== 'snowball' || winterSeasonActive) {
        gimmicks.activate(ringGimmickId, host.getGimmickCtx(), {
          phase: holdPhase ? 'held' : 'active',
          uses: slot === 'hoop' ? 3 : slot === 'snowball' ? 4 : undefined,
        });
      }
    }

    switch (slot) {
      case 'picnic':
        host.triggerPicnicScatter(handPos);
        break;
      case 'trick':
        if (host.isPlaydateActive()) {
          const unlocked = brain.profile.unlockedTricks;
          const pickTrick: TrickId =
            unlocked.length > 0
              ? (unlocked[this.playdateTrickCycleIdx % unlocked.length] as TrickId)
              : 'happy_dance';
          this.playdateTrickCycleIdx += 1;
          host.playdateDirector.triggerCopycatTricks(
            host.getActiveMembers(),
            pickTrick,
            roster.activeSpeciesId,
          );
        } else {
          brain.cycleAndPerformTrick();
        }
        host.persistActiveRoster();
        break;
      case 'bubbles':
        // Center Bubble Hub: immediate 5-bubble fountain + wave-to-stream Bubble Wand when pinched!
        host.spawnBubbleFountain(handPos.x, handPos.y + 0.06, handPos.z, 5, 0, 0.2, 0, true);
        if (mode === 'pinch') {
          this.heldItem = {
            kind: 'bubbles',
            side: 'right',
            mode: 'pinch',
            heldElapsed: 0,
            lostTrackTime: 0,
            bubbleEmitTimer: 0.14,
          };
        }
        brain.triggerMenuAnticipation('bubbles');
        break;
      case 'species': {
        const idx = ALL_SPECIES_IDS.indexOf(roster.activeSpeciesId);
        const atLastSpecies = idx === ALL_SPECIES_IDS.length - 1;
        if (host.isPlaydateActive()) {
          roster.displayMode = 'single';
          void host.switchSpecies(ALL_SPECIES_IDS[0]);
        } else if (atLastSpecies && canActivatePlaydate(roster)) {
          void host.togglePlaydateMode();
        } else {
          const nextId = ALL_SPECIES_IDS[(idx + 1) % ALL_SPECIES_IDS.length];
          void host.switchSpecies(nextId);
        }
        break;
      }
      case 'wearable': {
        const equippedId = cycleUnlockedWearable(brain.profile, winterSeasonActive);
        dinoActor.applyWearables(
          getEffectiveEquippedWearable(brain.profile.equippedHat, winterSeasonActive),
          getEffectiveEquippedWearable(brain.profile.equippedNeck, winterSeasonActive),
          getEffectiveEquippedWearable(brain.profile.equippedFace, winterSeasonActive),
        );
        dinoActor.getHeadWorldPosition(scratchPos);
        const anySantaEquipped =
          isSantaWearable(equippedId) ||
          isSantaWearable(brain.profile.equippedHat) ||
          isSantaWearable(brain.profile.equippedNeck) ||
          isSantaWearable(brain.profile.equippedFace);
        particles.burstSparkles(
          scratchPos,
          anySantaEquipped ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
          16,
        );
        if (anySantaEquipped && equippedId) {
          audio.playSleighBellJingle(false);
        }
        audio.playChirp(0.9);
        if (equippedId) {
          brain.notifyWearableEquipped();
        }
        host.persistActiveRoster();
        break;
      }
      case 'xylophone': {
        const placeAt = scratchPos.set(handPos.x, host.roomWorld.playArea.floorY, handPos.z);
        host.toggleXylophoneAction(placeAt);
        break;
      }
      case 'tambourine':
        host.triggerBandJam(handPos);
        if (toys.isTambourineActive()) {
          this.heldItem = {
            kind: 'tambourine',
            side: 'right',
            mode: 'carry',
            heldElapsed: 0,
            lostTrackTime: 0,
          };
        }
        break;
      case 'friend_rex':
      case 'friend_ptero':
      case 'friend_trike':
      case 'friend_brachio': {
        const friendId = friendActionToSpeciesId(slot)!;
        void host.togglePlaydateMemberInRoom(friendId);
        break;
      }
      case 'firefly':
        if (toys.isFireflyActive()) {
          gimmicks.dismiss('firefly', 'manual_toggle', host.getGimmickCtx());
        } else {
          gimmicks.activate('firefly', host.getGimmickCtx());
          toys.setFireflyActive(true, handPos);
          audio.playFireflyChime();
          brain.triggerMenuAnticipation('firefly');
        }
        break;
      case 'hoop': {
        const dx = playerHeadWorld.x - handPos.x;
        const dz = playerHeadWorld.z - handPos.z;
        const len = Math.max(0.05, Math.hypot(dx, dz));
        const hoopX = handPos.x - (dx / len) * 0.25;
        const hoopY = Math.max(nestPos.y + 0.85, handPos.y + 0.08);
        const hoopZ = handPos.z - (dz / len) * 0.25;
        const facingYaw = Math.atan2(dx, dz);
        toys.spawnHoop(hoopX, hoopY, hoopZ, facingYaw);
        scratchPos.set(hoopX, hoopY, hoopZ);
        particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 14);
        audio.playHoopWhooshChime(1);
        break;
      }
      case 'amber':
        this.heldItem = { kind: 'amber', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
        toys.holdTreasure(handPos);
        particles.burstSparkles(handPos, [0xffd466, 0xf5a623, 0xffffff], 10);
        audio.playTreasureGlint();
        brain.triggerMenuAnticipation('amber');
        break;
      case 'melon':
        host.spawnMelonBowlingAction();
        brain.triggerMenuAnticipation('melon');
        break;
      case 'flower_ring':
        this.heldItem = { kind: 'flower_ring', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
        toys.holdFlowerRing(handPos);
        particles.burstSparkles(handPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 10);
        audio.playChirp(0.86);
        brain.triggerMenuAnticipation('flower_ring');
        break;
      case 'tug_rope':
        this.heldItem = { kind: 'tug_rope', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
        toys.startTugInvite(handPos, nestPos.y);
        particles.burstSparkles(handPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
        audio.playUiPop(1.08);
        brain.triggerMenuAnticipation('tug_rope');
        break;
      case 'stomp_dance':
        host.triggerBrachioStompDanceAction();
        break;
      case 'ball':
        this.heldItem = { kind: 'ball', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
        toys.holdBall(handPos);
        particles.burstSparkles(handPos, [0x62d9cb, 0xffe37d], 8);
        audio.playUiPop(1.08);
        brain.triggerMenuAnticipation('ball');
        break;
      case 'snowball':
        if (!winterSeasonActive) return;
        this.heldItem = { kind: 'snowball', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
        toySims.snowball.holdSnowball(handPos.x, handPos.y, handPos.z);
        particles.burstSnowFlurry(handPos, 8, false);
        audio.playSnowCrunchRoll();
        brain.triggerMenuAnticipation('snowball');
        break;
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fish':
      case 'fern':
      case 'leaf_branch':
        this.heldItem = { kind: slot, side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
        toys.holdTreat(slot, handPos);
        particles.burstSparkles(
          handPos,
          slot === 'pepper'
            ? [0xff7043, 0xffd166]
            : slot === 'fern' || slot === 'leaf_branch'
              ? [0x45b85a, 0x8ce06c, 0xffe37d]
              : [0xffe37d, 0x62d9cb],
          8,
        );
        audio.playUiPop(1.04);
        brain.triggerMenuAnticipation(slot);
        break;
    }
  }

  public processFrame(frame: XRFrame, refSpace: XRReferenceSpace, dt: number): void {
    this.host.xrInput.update(frame, refSpace, this.host.playerHeadWorld, dt);
    this.processCurrentSnapshots(dt);
  }

  /**
   * Runs one interaction tick against the current `xrInput.left/right.snapshot` state.
   * Split from `processFrame` so unit tests can exercise hand-tracking / Quick Ring / petting /
   * perching / held-item rules directly without constructing a browser `XRFrame`.
   */
  public processCurrentSnapshots(dt: number): void {
    const {
      host,
      raycaster,
      scratchPos,
      scratchCarryPos,
      scratchVel,
      scratchHits,
      scratchPointHit,
      scratchRayHit,
      handsRightFirst,
      handsLeftFirst,
    } = this;
    const {
      xrInput,
      quickRing,
      roomScanPanel3D,
      roomWorld,
      eggNest,
      worldHotspots,
      toys,
      toySims,
      particles,
      audio,
      gimmicks,
      playdateDirector,
      playerHeadWorld,
      nestPos,
      arRightPerchRing,
      arLeftPerchRing,
      arSparShieldRing,
    } = host;

    const leftHand = xrInput.left.snapshot;
    const rightHand = xrInput.right.snapshot;
    handsRightFirst[0] = rightHand;
    handsRightFirst[1] = leftHand;
    handsLeftFirst[0] = leftHand;
    handsLeftFirst[1] = rightHand;

    const brain = host.getLeadBrain();
    const roster = host.getRoster();
    const activeSlots = host.getActiveSlots();
    const activeMembers = host.getActiveMembers();

    // 0. Meta Quest 3 Guided Room Scan / Verification Panel (direct fingertip poke OR ray-pinch on "✅ Done")
    if (host.isQuestScanningRoom()) {
      quickRing.setTargetPose(false);
      let anyHover = false;
      const nowMs = this.getNowMs();
      for (let hi = 0; hi < 2; hi++) {
        const h = handsRightFirst[hi];
        if (!h.tracked) continue;
        const touching = roomScanPanel3D.isPointTouchingDone(h.tipPos);
        const rayHit = roomScanPanel3D.isRayHittingDone(h.rayOrigin, h.rayDir);
        if (touching || rayHit) {
          anyHover = true;
          if (
            (rayHit && h.pinchJustStarted) ||
            (touching && (h.pinchJustStarted || nowMs >= host.getQuestPanelPokeLockUntilMs()))
          ) {
            xrInput.pulseHaptics(h.side, 0.5, 55);
            host.finishQuestRoomScan();
            return;
          }
        }
      }
      roomScanPanel3D.setHovered(anyHover);
      return;
    }

    // 1. Bare-hand egg touch before hatching (still allow Quick Ring 'species' slot so you can always switch back!)
    if (brain.state === 'EGG_IDLE') {
      const ringReqEgg = xrInput.isQuickRingRequested();
      quickRing.setTargetPose(ringReqEgg, leftHand.palmPos, playerHeadWorld);
      if (quickRing.isVisible() && rightHand.tracked) {
        const hit = quickRing.hitTestSlotWithDist(rightHand.tipPos);
        if (hit?.kind === 'species' && rightHand.pinchJustStarted) {
          this.activateQuickRingSlot('species', rightHand.tipPos, 'pinch');
          return;
        }
      }
      const nowMs = this.getNowMs();
      if (nowMs - this.lastHandEggTapMs >= 420) {
        for (let hi = 0; hi < 2; hi++) {
          const h = handsRightFirst[hi];
          if (!h.tracked) continue;
          const dist = Math.hypot(
            h.tipPos.x - nestPos.x,
            h.tipPos.y - (nestPos.y + 0.13),
            h.tipPos.z - nestPos.z,
          );
          if (dist < 0.17) {
            host.markQuestEggAnchorPlaced();
            this.lastHandEggTapMs = nowMs;
            xrInput.pulseHaptics(h.side, 0.4, 45);
            brain.tapEgg();
            host.persistActiveRoster();
            return;
          }
        }
      }
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    // 2. Held Treat or Fetch Ball (supports both Pinch-Hold AND Touch/Tap Carry + occlusion grace!)
    if (this.heldItem) {
      const held = this.heldItem;
      toys.setBallHighlight(false);

      const activeHand = held.side === 'right' ? rightHand : leftHand;
      held.heldElapsed += dt;

      // Playdate 2.0: Held Dino Tambourine — shake to conduct, poke/ray-pinch any dino or instrument for a Solo Riff,
      // or poke the Quick Ring tambourine slot to wrap up Band Jam cleanly!
      if (held.kind === 'tambourine') {
        if (!toys.isTambourineActive()) {
          this.heldItem = null;
          return;
        }
        const ringReqTamb = xrInput.isQuickRingRequested();
        quickRing.setTargetPose(ringReqTamb, leftHand.palmPos, playerHeadWorld);
        if (quickRing.isVisible() && rightHand.tracked) {
          const hit = quickRing.hitTestSlotWithDist(rightHand.tipPos);
          if (hit?.kind === 'tambourine' && rightHand.pinchJustStarted) {
            this.activateQuickRingSlot('tambourine', rightHand.tipPos, 'pinch');
            if (!toys.isTambourineActive()) this.heldItem = null;
            return;
          }
        }
        if (activeHand.tracked) {
          const yaw = Math.atan2(
            playerHeadWorld.x - activeHand.tipPos.x,
            playerHeadWorld.z - activeHand.tipPos.z,
          );
          toys.setTambourinePose(activeHand.tipPos, yaw);
        }
        // Check either hand tapping/ray-pinching a 3D Band Instrument or Band Jam dino for a Solo Riff!
        let soloTriggered = false;
        for (let hi = 0; hi < 2; hi++) {
          const h = handsLeftFirst[hi];
          if (!h.tracked) continue;
          const directPet =
            h.speed > 0.06 ? host.findActiveCompanionByPoint(h.tipPos, scratchPointHit) : null;
          if (directPet && directPet.slot.brain.state === 'BUDDY_BAND_JAM') {
            host.hitBandJamBeat(directPet.slot.speciesId);
            xrInput.pulseHaptics(h.side, 0.42, 42);
            soloTriggered = true;
            break;
          }
          if (h.pinchJustStarted && !quickRing.isVisible()) {
            raycaster.set(h.rayOrigin, h.rayDir);
            const hitBandInst = toys.hitTestBandInstrument(raycaster.ray);
            if (hitBandInst !== null) {
              host.hitBandJamBeat(hitBandInst);
              xrInput.pulseHaptics(h.side, 0.42, 42);
              soloTriggered = true;
              break;
            }
            const rayPet =
              host.findActiveCompanionByPetRay(raycaster, scratchRayHit)?.slot ??
              host.findActiveCompanionByHitRay(raycaster);
            if (rayPet && rayPet.brain.state === 'BUDDY_BAND_JAM') {
              host.hitBandJamBeat(rayPet.speciesId);
              xrInput.pulseHaptics(h.side, 0.42, 42);
              soloTriggered = true;
              break;
            }
          }
        }
        if (
          !soloTriggered &&
          activeHand.tracked &&
          (activeHand.speed > 0.65 || activeHand.pinchJustStarted)
        ) {
          host.hitBandJamBeat(null);
          xrInput.pulseHaptics(held.side, 0.35, 36);
        }
        return;
      }

      // Keep Quick Ring tucked away cleanly while holding an object so it never gets in the way
      quickRing.setTargetPose(false);

      // Magic Bubble Wand: wave your pinched hand through the air to trail shimmering rainbow bubbles!
      if (held.kind === 'bubbles') {
        if (!activeHand.tracked || !activeHand.pinching) {
          this.heldItem = null;
          return;
        }
        held.bubbleEmitTimer = (held.bubbleEmitTimer ?? 0) - dt;
        if (held.bubbleEmitTimer <= 0 && (activeHand.speed > 0.12 || held.heldElapsed > 0.35)) {
          held.bubbleEmitTimer = activeHand.speed > 0.45 ? 0.1 : 0.2;
          host.spawnBubbleFountain(
            activeHand.tipPos.x,
            activeHand.tipPos.y + 0.03,
            activeHand.tipPos.z,
            2,
            activeHand.velocity.x * 0.25,
            0.16,
            activeHand.velocity.z * 0.25,
            false,
          );
          const nowWandMs = this.getNowMs();
          if (nowWandMs - this.lastBubbleWandAudioMs >= 220) {
            this.lastBubbleWandAudioMs = nowWandMs;
            audio.playBubbleWandShimmer();
          }
          xrInput.pulseHaptics(held.side, 0.14, 18);
        }
        return;
      }

      if (!activeHand.tracked) {
        // 280ms tracking-loss grace prevents hand-over-hand Quest 3 occlusion from dropping treats!
        const trackState = stepHeldItemTracking(held, dt, false);
        if (trackState === 'drop') {
          scratchVel.set(0, 0.18, 0);
          this.releaseHeldItemOnDrop(held, scratchCarryPos, scratchVel);
          this.heldItem = null;
          this.dropRegrabCooldown = XR_DROP_REGRAB_COOLDOWN_SEC;
        }
        return;
      }

      stepHeldItemTracking(held, dt, true);

      // In 'carry' mode nestle slightly toward palm; in 'pinch' mode glue cleanly to fingertips
      if (held.mode === 'carry') {
        scratchCarryPos.lerpVectors(activeHand.tipPos, activeHand.palmPos, 0.35);
      } else {
        scratchCarryPos.copy(activeHand.tipPos);
      }

      if (held.mode === 'carry') {
        this.syncHeldToyPose(held, scratchCarryPos, dt);

        // Pinching while carrying transitions smoothly to pinch-hold so releasing throws it!
        if (activeHand.pinchJustStarted) {
          held.mode = 'pinch';
          held.heldElapsed = Math.max(held.heldElapsed, 0.28);
          xrInput.pulseHaptics(held.side, 0.25, 25);
          return;
        }

        // Brisk throwing flick while carrying the ball, snowball, fish, or amber gem launches it directly!
        if (shouldFlickLaunchCarryItem(held, activeHand.speed)) {
          scratchVel.copy(activeHand.velocity).multiplyScalar(1.25);
          if (held.kind === 'ball') {
            gimmicks.activate('fetch_ball', host.getGimmickCtx(), { phase: 'active' });
            toys.throwBall(scratchCarryPos, scratchVel);
            audio.playThrowWhoosh();
          } else if (held.kind === 'snowball') {
            gimmicks.activate('snowball', host.getGimmickCtx(), { phase: 'active', uses: 4 });
            toySims.snowball.throwSnowball(
              scratchCarryPos.x,
              scratchCarryPos.y,
              scratchCarryPos.z,
              scratchVel.x,
              scratchVel.y,
              scratchVel.z,
              { reuseHeld: true },
            );
            audio.playSnowFling();
          } else if (held.kind === 'amber') {
            gimmicks.activate('amber_treasure', host.getGimmickCtx(), { phase: 'active' });
            toys.throwTreasure(scratchCarryPos, scratchVel);
            audio.playThrowWhoosh();
          } else if (held.kind === 'fish') {
            gimmicks.activate('treat', host.getGimmickCtx(), { phase: 'active', uses: 1 });
            toys.tossTreat('fish', scratchCarryPos, scratchVel);
            audio.playThrowWhoosh();
          }
          xrInput.pulseHaptics(held.side, 0.5, 65);
          this.heldItem = null;
          this.dropRegrabCooldown = XR_DROP_REGRAB_COOLDOWN_SEC;
        }
        return;
      }

      // 'pinch' mode: keep holding while pinching; release throws (or converts quick menu tap to carry!)
      if (activeHand.pinching) {
        this.syncHeldToyPose(held, scratchCarryPos, dt);
        return;
      }

      // Smart Quick-Tap Protection: a brief pinch-tap (< 240ms) with slow hand right out of the menu
      // keeps the treat/ball safely in your hand ('carry') instead of flinging it away!
      if (shouldPromoteQuickTapToCarry(held, activeHand.speed)) {
        held.mode = 'carry';
        return;
      }

      // Genuine release: launch with smoothed 5-frame rolling hand velocity (gentle drop/lob if hand was still)
      scratchVel.copy(activeHand.velocity).multiplyScalar(1.25);
      this.releaseHeldItemOnThrow(held, activeHand.rayDir, scratchCarryPos, scratchVel);
      this.heldItem = null;
      this.dropRegrabCooldown = XR_DROP_REGRAB_COOLDOWN_SEC;
      return;
    }

    // 3. Palm-Up 3D Quick Ring above left palm (or toggled via Y/B on Touch Plus)
    const ringRequested = xrInput.isQuickRingRequested();
    quickRing.setTargetPose(ringRequested, leftHand.palmPos, playerHeadWorld);

    // Check right hand (or controller) pinching OR touching icons straight out of the 3D Quick Ring!
    if (quickRing.isVisible() && rightHand.tracked) {
      const hit = quickRing.hitTestSlotWithDist(rightHand.tipPos);
      const hoveredSlot = hit?.kind ?? null;
      if (hoveredSlot && hoveredSlot !== this.lastHoveredRingSlot) {
        xrInput.pulseHaptics('right', 0.14, 18);
      }
      this.lastHoveredRingSlot = hoveredSlot;

      const nowMs = this.getNowMs();
      if (hoveredSlot && rightHand.pinchJustStarted) {
        this.activateQuickRingSlot(hoveredSlot, rightHand.tipPos, 'pinch');
        return;
      }

      // Direct fingertip touch without pinching (longer 380ms dwell on 'species' so you don't switch dinos accidentally!)
      if (hit && hit.dist < 0.042 && !rightHand.pinching && nowMs - this.lastRingTriggerMs >= 480) {
        const requiredDwell = getQuickRingDwellSec(hit.kind);
        if (this.ringTouchSlot === hit.kind) {
          this.ringTouchDwell += dt;
          quickRing.setTouchDwellProgress(hit.kind, this.ringTouchDwell / requiredDwell);
          if (this.ringTouchDwell >= requiredDwell) {
            quickRing.setTouchDwellProgress(null, 0);
            this.activateQuickRingSlot(hit.kind, rightHand.tipPos, 'carry');
            return;
          }
        } else {
          this.ringTouchSlot = hit.kind;
          this.ringTouchDwell = 0;
          quickRing.setTouchDwellProgress(hit.kind, 0.05);
        }
      } else {
        this.ringTouchSlot = null;
        this.ringTouchDwell = 0;
        quickRing.setTouchDwellProgress(null, 0);
      }
    } else {
      this.lastHoveredRingSlot = null;
      this.ringTouchSlot = null;
      this.ringTouchDwell = 0;
      quickRing.setTouchDwellProgress(null, 0);
    }

    // 4. Floor Ball & Floor Treat Pickup (either hand: direct physical grab OR standing distance-pinch!)
    if (this.dropRegrabCooldown > 0) {
      this.dropRegrabCooldown = Math.max(0, this.dropRegrabCooldown - dt);
    }
    let ballHovered = false;
    for (let hi = 0; hi < 2; hi++) {
      const h = handsRightFirst[hi];
      if (!h.tracked) continue;
      // Direct fingertip poke on Lv 8 Floor Mini-Xylophone keys or Welcome-Home Gift pickup!
      const pokedBar = toys.hitTestXylophonePoint(h.tipPos);
      if (pokedBar !== null) {
        audio.unlock();
        if (toys.strikeXylophoneBar(pokedBar)) {
          gimmicks.touchActivity('xylophone');
          xrInput.pulseHaptics(h.side, 0.35, 35);
          const xyloStim = toys.getXylophoneStimulus();
          if (xyloStim && brain.state !== 'XYLOPHONE_PLAY' && brain.state !== 'XYLOPHONE_APPROACH') {
            brain.inviteToXylophone(xyloStim, roomWorld.playArea);
          }
        }
      }
      if (toys.tryCollectWelcomeGiftPoint(h.tipPos, scratchPos)) {
        audio.unlock();
        gimmicks.recordUse('welcome_gift', host.getGimmickCtx());
        particles.burstGoldenHearts(scratchPos, 10);
        particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 16);
        audio.playWelcomeGiftDrop();
        xrInput.pulseHaptics(h.side, 0.5, 55);
      }
      raycaster.set(h.rayOrigin, h.rayDir);
      const nearBall = toys.hitTestBallPoint(h.tipPos, 0.22);
      const aimedBall = !quickRing.isVisible() && toys.hitTestBallRay(raycaster.ray, 0.18);
      if (nearBall || aimedBall) {
        ballHovered = true;
      }

      if (this.dropRegrabCooldown > 0) continue;

      const wantGrabBall =
        (nearBall || aimedBall) &&
        (h.pinchJustStarted || (h.pinching && toys.hitTestBallPoint(h.tipPos, 0.14)));

      if (wantGrabBall) {
        audio.unlock();
        toys.getBallPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
        audio.playChirp(0.8);
        xrInput.pulseHaptics(h.side, 0.45, 55);
        gimmicks.activate('fetch_ball', host.getGimmickCtx(), { phase: 'held' });
        this.heldItem = { kind: 'ball', side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.holdBall(h.tipPos, dt);
        toys.setBallHighlight(false);
        return;
      }

      // Direct physical or ray-pinch re-grab of a resting floor Tug-of-War Rope!
      if (!quickRing.isVisible() && h.pinchJustStarted && toys.hitTestFloorTugRope(raycaster.ray, 0.24)) {
        audio.unlock();
        particles.burstSparkles(h.tipPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
        audio.playUiPop(1.08);
        xrInput.pulseHaptics(h.side, 0.42, 50);
        gimmicks.activate('tug_rope', host.getGimmickCtx(), { phase: 'held' });
        this.heldItem = { kind: 'tug_rope', side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.startTugInvite(h.tipPos, nestPos.y);
        return;
      }

      // Direct physical pickup of a delivered Amber Gem (to re-toss!)
      if (h.pinchJustStarted && toys.hitTestTreasurePoint(h.tipPos, 0.2)) {
        audio.unlock();
        toys.getTreasurePosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 10);
        audio.playTreasureGlint();
        xrInput.pulseHaptics(h.side, 0.4, 45);
        gimmicks.activate('amber_treasure', host.getGimmickCtx(), { phase: 'held' });
        this.heldItem = { kind: 'amber', side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.holdTreasure(h.tipPos, dt);
        toys.setBallHighlight(false);
        return;
      }

      // Direct physical pickup of a treat resting on the floor (before the dino reaches it)
      if (h.pinchJustStarted && toys.hitTestTreatPoint(h.tipPos, 0.18)) {
        audio.unlock();
        const treatKind = toys.getActiveTreatType();
        toys.getTreatPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb], 8);
        xrInput.pulseHaptics(h.side, 0.35, 45);
        gimmicks.activate('treat', host.getGimmickCtx(), { phase: 'held' });
        this.heldItem = { kind: treatKind, side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.holdTreat(treatKind, h.tipPos, dt);
        toys.setBallHighlight(false);
        return;
      }
    }
    toys.setBallHighlight(ballHovered);

    // 5. Floating Firefly Aiming (index finger or controller ray onto floor OR real Quest couch/table!)
    if (toys.isFireflyActive() && rightHand.tracked) {
      raycaster.set(rightHand.rayOrigin, rightHand.rayDir);
      scratchHits.length = 0;
      raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
      if (scratchHits.length > 0) {
        const pt = scratchHits[0].point;
        scratchPos.set(pt.x, pt.y + 0.15, pt.z);
        toys.setFireflyTarget(scratchPos);
      }
    }

    // 6. Direct Hand / Controller Petting, Tickling, Fingertip Bubble Popping & Bond Lv 4+ Interactive 3D High-Five!
    let nestHandledThisFrame = false;
    const playdateActive = host.isPlaydateActive();
    let anyCarryingBall = false;
    if (playdateActive) {
      for (let i = 0; i < activeSlots.length; i++) {
        if (activeSlots[i].brain.carryingBall) {
          anyCarryingBall = true;
          break;
        }
      }
    }
    const ballActiveOrCarried =
      playdateActive && (Boolean(toys.getBallStimulus()?.active) || anyCarryingBall);

    for (let hi = 0; hi < 2; hi++) {
      const h = handsRightFirst[hi];
      if (!h.tracked) continue;
      // Pop any floating soap bubble directly with bare fingertips!
      const handPop = toySims.bubbles.popNearPoint(h.tipPos.x, h.tipPos.y, h.tipPos.z, 0.055, true, null);
      if (handPop) {
        host.popBubbleWithJuice(handPop, 1);
        xrInput.pulseHaptics(h.side, 0.24, 24);
      }
      // Poke or tap interactive Cozy Floor Nest upgrades directly with bare fingertips (or ray pinch!)
      const nestPoke = eggNest.resolveHandPokeHotspot(h.tipPos);
      if (nestPoke && (h.speed > 0.04 || h.pinchJustStarted)) {
        if (worldHotspots.activateNestHotspot(nestPoke.kind, nestPoke.index)) {
          nestHandledThisFrame = true;
          xrInput.pulseHaptics(h.side, 0.28, 30);
        }
      } else if (h.pinchJustStarted && !this.heldItem) {
        raycaster.set(h.rayOrigin, h.rayDir);
        const nestHandled = toys.isFireflyActive()
          ? worldHotspots.tryInteractNestCushionByRay(raycaster)
          : worldHotspots.tryInteractNestByRay(raycaster);
        if (nestHandled) {
          nestHandledThisFrame = true;
          xrInput.pulseHaptics(h.side, 0.24, 28);
        }
      }
      let highFiveDone = false;
      for (let i = 0; i < activeSlots.length; i++) {
        const s = activeSlots[i];
        if (s.brain.isAwaitingHighFive() && s.brain.tryCompleteHighFive(h.tipPos)) {
          xrInput.pulseHaptics(h.side, 0.55, 60);
          highFiveDone = true;
          break;
        }
      }
      if (highFiveDone) continue;

      // Hoist direct fingertip companion lookup ONCE per hand (zero duplicate scan!)
      const hitPet = host.findActiveCompanionByPoint(h.tipPos, scratchPointHit);

      // Playdate 2.0 Quest 3 Jump-Ins routed via canonical `resolveDinoTapBehavior`!
      if (playdateActive) {
        const directHitSlot = h.speed > 0.05 || h.pinchJustStarted ? (hitPet?.slot ?? null) : null;
        let rayHitSlot: CompanionSlotView | null = null;
        if (!directHitSlot && h.pinchJustStarted && !quickRing.isVisible()) {
          raycaster.set(h.rayOrigin, h.rayDir);
          rayHitSlot =
            host.findActiveCompanionByPetRay(raycaster, scratchRayHit)?.slot ??
            host.findActiveCompanionByHitRay(raycaster);
        }
        const jumpInSlot = directHitSlot ?? rayHitSlot;
        if (jumpInSlot) {
          const tapCtx = this.scratchDinoTapCtx;
          tapCtx.playdateActive = true;
          tapCtx.state = jumpInSlot.brain.state;
          tapCtx.ballActiveOrCarried = ballActiveOrCarried;
          tapCtx.carryingBall = jumpInSlot.brain.carryingBall;
          tapCtx.isFlyingSpecies = jumpInSlot.brain.isFlyingSpecies();
          tapCtx.distToNestM = 99;
          const behavior = resolveDinoTapBehavior(tapCtx);
          if (behavior === 'spar_jump_in') {
            if (playdateDirector.trySparPlayerJumpIn(activeMembers, playerHeadWorld.x, playerHeadWorld.z)) {
              xrInput.pulseHaptics(h.side, 0.55, 60);
              nestHandledThisFrame = true;
              host.persistActiveRoster();
              continue;
            }
          } else if (behavior === 'fetch_pass_call') {
            playdateDirector.callPassToBuddy(jumpInSlot.speciesId);
            const hCfg = getSpeciesConfig(jumpInSlot.speciesId);
            jumpInSlot.actor.pulseLeadFocusHalo(hCfg.accentHex);
            jumpInSlot.actor.getHeadWorldPosition(scratchPos);
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
            audio.withSpeciesVoice(hCfg.voicePitchMultiplier, jumpInSlot.speciesId === 'ptero_mini', () =>
              audio.playChirp(0.95),
            );
            xrInput.pulseHaptics(h.side, 0.35, 40);
            host.showBondToast(
              `🎾 Passing next to ${getPetDisplayName(jumpInSlot.brain.profile, true)}!`,
              1800,
              {
                tone: 'action',
                iconText: `🎾 ${hCfg.emoji} ✨`,
              },
            );
            nestHandledThisFrame = true;
            continue;
          }
        }
      }

      if (hitPet && (h.speed > 0.05 || h.pinching)) {
        if (hitPet.slot.speciesId !== roster.activeSpeciesId) {
          host.focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        hitPet.slot.brain.applyPetting(hitPet.zone, dt, h.speed * dt);
        if (playdateActive) {
          playdateDirector.notifyBuddyPetting(
            activeMembers,
            hitPet.slot.speciesId,
            playerHeadWorld.x,
            playerHeadWorld.z,
            roomWorld.playArea,
          );
        }
        const nowMs = this.getNowMs();
        if (nowMs - this.lastPetHapticMs > 260) {
          this.lastPetHapticMs = nowMs;
          xrInput.pulseHaptics(h.side, hitPet.zone === 'belly' ? 0.35 : 0.2, 35);
        }
      }
    }

    // 6.4 Falconry Bare-Hand Clap Recall (or Playdate Gather & Group Pose when Playdate Mode is ON!)
    const activePteroSlot = host.getActiveSlotBySpecies('ptero_mini');
    const pteroReady = Boolean(activePteroSlot && activePteroSlot.brain.isHatchedAndReady());

    if (xrInput.clapJustDetected && !this.heldItem && playdateActive) {
      audio.unlock();
      xrInput.pulseHaptics('left', 0.45, 50);
      xrInput.pulseHaptics('right', 0.45, 50);
      host.triggerGatherPose();
    } else if (pteroReady && activePteroSlot && xrInput.clapJustDetected && !this.heldItem) {
      audio.unlock();
      audio.playClapSound();
      xrInput.pulseHaptics('left', 0.45, 50);
      xrInput.pulseHaptics('right', 0.45, 50);
      activePteroSlot.brain.triggerClapRecall(
        roomWorld.playArea,
        { x: playerHeadWorld.x, z: playerHeadWorld.z },
        playerHeadWorld.y,
      );
    }

    if (pteroReady && activePteroSlot) {
      const pteroBrain = activePteroSlot.brain;
      if (!this.heldItem && !pteroBrain.perchedOnHand && !quickRing.isVisible()) {
        const swipeHand = rightHand.updraftJustSwiped
          ? rightHand
          : leftHand.updraftJustSwiped
            ? leftHand
            : null;
        if (swipeHand) {
          audio.unlock();
          gimmicks.activate('thermal', host.getGimmickCtx());
          toys.spawnThermal(swipeHand.palmPos.x, swipeHand.palmPos.z, nestPos.y);
          if (playdateActive) {
            playdateDirector.tryFlybyPlayerJumpIn(activeMembers);
          }
          audio.playThermalWhoosh();
          xrInput.pulseHaptics(swipeHand.side, 0.35, 55);
          particles.burstSparkles(swipeHand.palmPos, [0x8ef5e8, 0xffe49e, 0xffffff], 14);
        }
      }
    }

    // 6.5 Falconry Hand-Perch & Two-Hand Shuttle Detection on BOTH Left & Right Open Steady Palms!
    if (pteroReady && activePteroSlot && !this.heldItem) {
      const pteroBrain = activePteroSlot.brain;
      const rightOffered = rightHand.tracked && rightHand.perchOfferHeld && !quickRing.isVisible();
      const leftOffered = leftHand.tracked && leftHand.perchOfferHeld && !quickRing.isVisible();

      let rightStim: HandPerchStimulus | null = null;
      if (rightOffered) {
        const rp = this.scratchRightPerch;
        rp.x = rightHand.perchPos.x;
        rp.y = rightHand.perchPos.y;
        rp.z = rightHand.perchPos.z;
        rp.facingYaw = Math.atan2(
          playerHeadWorld.x - rightHand.perchPos.x,
          playerHeadWorld.z - rightHand.perchPos.z,
        );
        rp.handSpeed = rightHand.speed;
        rp.handVelY = rightHand.velocity.y;
        rightStim = rp;
      }

      let leftStim: HandPerchStimulus | null = null;
      if (leftOffered) {
        const lp = this.scratchLeftPerch;
        lp.x = leftHand.perchPos.x;
        lp.y = leftHand.perchPos.y;
        lp.z = leftHand.perchPos.z;
        lp.facingYaw = Math.atan2(
          playerHeadWorld.x - leftHand.perchPos.x,
          playerHeadWorld.z - leftHand.perchPos.z,
        );
        lp.handSpeed = leftHand.speed;
        lp.handVelY = leftHand.velocity.y;
        leftStim = lp;
      }

      pteroBrain.setHandPerchOffers(leftStim, rightStim);

      const pteroIncoming = pteroBrain.state === 'APPROACH_HAND_PERCH';
      const nowMs = this.getNowMs();
      const perchPulse = pteroIncoming
        ? 1.0 + Math.sin(nowMs * 0.008) * 0.16
        : 1.0 + Math.sin(nowMs * 0.004) * 0.05;
      const perchOpacity = pteroIncoming ? 0.78 : 0.45;
      arRightPerchRing.visible = Boolean(
        rightStim && !(pteroBrain.perchedOnHand && pteroBrain.perchedHandSide === 'right'),
      );
      if (arRightPerchRing.visible && rightStim) {
        arRightPerchRing.position.set(rightStim.x, rightStim.y + 0.005, rightStim.z);
        arRightPerchRing.scale.setScalar(perchPulse);
        (arRightPerchRing.material as THREE.MeshBasicMaterial).opacity = perchOpacity;
      }
      arLeftPerchRing.visible = Boolean(
        leftStim && !(pteroBrain.perchedOnHand && pteroBrain.perchedHandSide === 'left'),
      );
      if (arLeftPerchRing.visible && leftStim) {
        arLeftPerchRing.position.set(leftStim.x, leftStim.y + 0.005, leftStim.z);
        arLeftPerchRing.scale.setScalar(perchPulse);
        (arLeftPerchRing.material as THREE.MeshBasicMaterial).opacity = perchOpacity;
      }
    } else {
      activePteroSlot?.brain.setHandPerchOffers(null, null);
      arRightPerchRing.visible = false;
      arLeftPerchRing.visible = false;
    }

    // 6B. Bare-Hand Vertical "Shield Palm" Play-Spar Offer (auto-routes to active Baby Triceratops!)
    const activeTrikeSlot = host.getActiveSlotBySpecies('trike_baby');
    if (
      activeTrikeSlot &&
      activeTrikeSlot.brain.isHatchedAndReady() &&
      !quickRing.isVisible() &&
      !toys.isFireflyActive()
    ) {
      const sparHand =
        rightHand.tracked && rightHand.sparOfferHeld
          ? rightHand
          : leftHand.tracked && leftHand.sparOfferHeld
            ? leftHand
            : null;
      if (sparHand) {
        const sp = this.scratchSparOffer;
        sp.side = sparHand.side;
        sp.x = sparHand.palmPos.x;
        sp.y = sparHand.palmPos.y;
        sp.z = sparHand.palmPos.z;
        activeTrikeSlot.brain.setSparOfferStimulus(sp);
        arSparShieldRing.visible = true;
        arSparShieldRing.position.set(sparHand.palmPos.x, sparHand.palmPos.y, sparHand.palmPos.z);
        arSparShieldRing.lookAt(activeTrikeSlot.brain.x, sparHand.palmPos.y, activeTrikeSlot.brain.z);
        const charging =
          activeTrikeSlot.brain.state === 'SPAR_PREP' || activeTrikeSlot.brain.state === 'SPAR_CHARGE';
        const nowMs = this.getNowMs();
        const sparPulse = charging
          ? 1.08 + Math.sin(nowMs * 0.0072) * 0.14
          : 1.0 + Math.sin(nowMs * 0.005) * 0.06;
        arSparShieldRing.scale.setScalar(sparPulse);
        arSparShieldRing.material.opacity = charging ? 0.85 : 0.52;
      } else {
        activeTrikeSlot.brain.setSparOfferStimulus(null);
        arSparShieldRing.visible = false;
      }
    } else {
      activeTrikeSlot?.brain.setSparOfferStimulus(null);
      arSparShieldRing.visible = false;
    }

    // 7. Pinching toward floor, couch, high shelf, or vertical wall with empty hand beckons/roosts/wall-clings!
    if (
      !nestHandledThisFrame &&
      rightHand.tracked &&
      rightHand.pinchJustStarted &&
      !quickRing.isVisible() &&
      !toys.isFireflyActive() &&
      !brain.perchedOnHand
    ) {
      raycaster.set(rightHand.rayOrigin, rightHand.rayDir);
      const targets = brain.isFlyingSpecies()
        ? roomWorld.getAerialRaycastTargets()
        : roomWorld.getSurfaceRaycastTargets();
      scratchHits.length = 0;
      raycaster.intersectObjects(targets, false, scratchHits);
      if (scratchHits.length > 0) {
        const pt = scratchHits[0].point;
        brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
        if (playdateActive) {
          playdateDirector.notifyLeaderMove(
            activeMembers,
            roster.activeSpeciesId,
            pt.x,
            pt.z,
            roomWorld.playArea,
          );
        }
        particles.burstSparkles(pt, [0x62d9cb, 0xfbbf24], 8);
        audio.playUiPop(1.12);
      }
    }
  }

  private syncHeldToyPose(held: HeldItemState, pos: THREE.Vector3, dt: number): void {
    const { toys, toySims, nestPos } = this.host;
    switch (held.kind) {
      case 'ball':
        toys.holdBall(pos, dt);
        break;
      case 'snowball':
        toySims.snowball.holdSnowball(pos.x, pos.y, pos.z);
        break;
      case 'amber':
        toys.holdTreasure(pos, dt);
        break;
      case 'melon':
        toys.holdMelon(pos);
        break;
      case 'flower_ring':
        toys.holdFlowerRing(pos);
        break;
      case 'tug_rope':
        toys.updateTugPlayerAnchor(pos, nestPos.y);
        break;
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fish':
      case 'fern':
      case 'leaf_branch':
        toys.holdTreat(held.kind, pos, dt);
        break;
      case 'bubbles':
      case 'tambourine':
        break;
    }
  }

  private releaseHeldItemOnDrop(held: HeldItemState, pos: THREE.Vector3, vel: THREE.Vector3): void {
    const { host } = this;
    const { gimmicks, toys, toySims, roomWorld } = host;
    switch (held.kind) {
      case 'ball':
        gimmicks.activate('fetch_ball', host.getGimmickCtx(), { phase: 'active' });
        toys.getBallPosition(pos);
        toys.throwBall(pos, vel);
        break;
      case 'snowball':
        gimmicks.activate('snowball', host.getGimmickCtx(), { phase: 'active', uses: 4 });
        toySims.snowball.throwSnowball(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, { reuseHeld: true });
        break;
      case 'amber':
        gimmicks.activate('amber_treasure', host.getGimmickCtx(), { phase: 'active' });
        toys.getTreasurePosition(pos);
        toys.throwTreasure(pos, vel);
        break;
      case 'melon':
        gimmicks.activate('melon_bowling', host.getGimmickCtx(), { phase: 'active' });
        toys.throwMelon(pos, vel, roomWorld.playArea);
        break;
      case 'flower_ring':
        gimmicks.activate('flower_ring', host.getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.releaseFlowerRing(pos, vel);
        break;
      case 'tug_rope':
        host.handleTugPlayerRelease();
        break;
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fish':
      case 'fern':
      case 'leaf_branch':
        gimmicks.activate('treat', host.getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.getTreatPosition(pos);
        toys.tossTreat(held.kind, pos, vel);
        break;
      case 'bubbles':
      case 'tambourine':
        break;
    }
  }

  private releaseHeldItemOnThrow(
    held: HeldItemState,
    rayDir: THREE.Vector3,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
  ): void {
    const { host } = this;
    const { gimmicks, toys, toySims, audio, xrInput, roomWorld } = host;
    switch (held.kind) {
      case 'ball':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.45);
          vel.y = Math.max(vel.y, 0.78);
        }
        gimmicks.activate('fetch_ball', host.getGimmickCtx(), { phase: 'active' });
        toys.throwBall(pos, vel);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(held.side, 0.5, 65);
        break;
      case 'snowball':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.55);
          vel.y = Math.max(vel.y, 0.72);
        }
        gimmicks.activate('snowball', host.getGimmickCtx(), { phase: 'active', uses: 4 });
        toySims.snowball.throwSnowball(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, { reuseHeld: true });
        audio.playSnowFling();
        xrInput.pulseHaptics(held.side, 0.45, 55);
        break;
      case 'amber':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.35);
          vel.y = Math.max(vel.y, 0.82);
        }
        gimmicks.activate('amber_treasure', host.getGimmickCtx(), { phase: 'active' });
        toys.throwTreasure(pos, vel);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(held.side, 0.45, 55);
        break;
      case 'melon':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.25);
          vel.y = Math.max(vel.y, 0.45);
        }
        gimmicks.activate('melon_bowling', host.getGimmickCtx(), { phase: 'active' });
        toys.throwMelon(pos, vel, roomWorld.playArea);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(held.side, 0.45, 55);
        break;
      case 'flower_ring':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.45);
          vel.y = Math.max(vel.y, 0.95);
        }
        gimmicks.activate('flower_ring', host.getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.releaseFlowerRing(pos, vel);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(held.side, 0.45, 55);
        break;
      case 'tug_rope':
        host.handleTugPlayerRelease();
        xrInput.pulseHaptics(held.side, 0.42, 50);
        break;
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fish':
      case 'fern':
      case 'leaf_branch':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(0.45);
          vel.y = Math.max(0.22, vel.y);
        }
        gimmicks.activate('treat', host.getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.tossTreat(held.kind, pos, vel);
        audio.playThrowWhoosh();
        xrInput.pulseHaptics(held.side, 0.3, 40);
        break;
      case 'bubbles':
      case 'tambourine':
        break;
    }
  }

  private onXrControllerSelectStart(controller: THREE.Group): void {
    const { host, scratchMat, scratchPos, scratchDir, scratchReticle, raycaster, scratchHits } = this;
    if (!host.isArActive?.() || host.isTabletOverlayActive?.()) return;
    host.audio.unlock();

    if (host.isQuestScanningRoom()) {
      scratchMat.identity().extractRotation(controller.matrixWorld);
      scratchPos.setFromMatrixPosition(controller.matrixWorld);
      scratchDir.set(0, 0, -1).applyMatrix4(scratchMat).normalize();
      if (host.roomScanPanel3D.isRayHittingDone(scratchPos, scratchDir)) {
        host.finishQuestRoomScan();
      }
      return;
    }

    if (!host.isArNestPlaced?.() && host.roomWorld.getReticlePosition(scratchReticle)) {
      host.placeQuestNestAtReticle?.(scratchReticle);
      return;
    }

    const brain = host.getLeadBrain();
    if (brain.state === 'EGG_IDLE') {
      scratchMat.identity().extractRotation(controller.matrixWorld);
      scratchPos.setFromMatrixPosition(controller.matrixWorld);
      scratchDir.set(0, 0, -1).applyMatrix4(scratchMat).normalize();
      raycaster.set(scratchPos, scratchDir);
      scratchHits.length = 0;
      raycaster.intersectObject(host.eggNest.eggTapTarget, false, scratchHits);
      if (scratchHits.length > 0 || scratchPos.distanceTo(host.eggNest.root.position) < 0.65) {
        brain.tapEgg();
        host.persistActiveRoster();
      }
    }
  }
}
