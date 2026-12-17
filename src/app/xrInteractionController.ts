/**
 * Quest 3 & WebXR Hand-Tracking / Controller Interaction Controller (`src/app/xrInteractionController.ts`).
 *
 * Deep module owning:
 *  - Held-item lifecycle (`heldItem`, 280 ms hand-tracking occlusion grace, quick-tap carry promotion,
 *    carry flick launches, drop re-grab cooldown, tambourine & bubble-wand streaming)
 *  - Palm-Up 8-Slot 3D Quick Ring activation (`activateQuickRingSlot`) & fingertip dwell progress
 *  - Per-frame XR hand & controller interactions (`processFrame` / `processCurrentSnapshots`)
 *  - WebXR controller `selectstart` fallback (`attachControllers` / `dispose`).
 *
 * Zero per-frame allocations inside `processFrame()` / `processCurrentSnapshots()`.
 */

import * as THREE from 'three';
import {
  QUICK_RING_TO_GIMMICK,
  type GimmickCoordinator,
  type GimmickId,
} from '../core/gameplay/gimmickCoordinator.ts';
import type { HandPerchStimulus, PetBrain, SparOfferStimulus } from '../core/brain/petBrain.ts';
import { getPetDisplayName, type TrickId } from '../core/domain/petState.ts';
import {
  cycleUnlockedWearable,
  getEffectiveOutfit,
  hasEffectiveSantaWearable,
} from '../core/domain/wearables.ts';
import { canActivatePlaydate } from '../core/gameplay/playdateRoster.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig } from '../core/domain/species.ts';
import { resolveDinoTapBehavior } from '../core/input/tapPriority.ts';
import {
  getQuickRingDwellSec,
  HeldItemController,
  type HeldItemKind,
  type HeldMode,
  type XrHandSide,
} from '../core/input/xrHeldItem.ts';
import { friendActionToSpeciesId, type QuickRingAction } from '../render/xrUi/quickRing3D.ts';
import type { HandSnapshot } from '../xr/inputAdapter.ts';
import type {
  ArHardwarePort,
  BandJamPort,
  CompanionPoolPort,
  CompanionSlot,
  CompanionZoneHit,
  HeldItem,
  InputDirectorPort,
  PlayroomActionsPort,
  RenderContextPort,
  SessionPort,
  WorldHotspotPort,
  WorldSubsystemsPort,
  XrInteractionsPort,
} from './playroomRuntime.ts';

export type { HeldItem };

export interface XrInteractionHost {
  readonly render?: Pick<RenderContextPort, 'renderer' | 'scene'>;
  readonly world: Pick<
    WorldSubsystemsPort,
    | 'roomWorld'
    | 'eggNest'
    | 'toys'
    | 'toySims'
    | 'particles'
    | 'audio'
    | 'playdateDirector'
    | 'playerHeadWorld'
    | 'nestPos'
    | 'isWinterSeasonActive'
  >;
  readonly ar: Pick<ArHardwarePort, 'xrInput' | 'quickRing' | 'roomScanPanel3D' | 'guides'>;
  readonly gimmicks: GimmickCoordinator;
  readonly hotspots: Pick<
    WorldHotspotPort,
    | 'activateNestHotspot'
    | 'tryInteractNestByRay'
    | 'tryInteractNestCushionByRay'
    | 'tryInteractToyBasketByRay'
    | 'tryInteractToyBasketByPoint'
  >;
  readonly pool: Pick<
    CompanionPoolPort,
    | 'roster'
    | 'brain'
    | 'actor'
    | 'activeSlots'
    | 'activeMembers'
    | 'getActiveSlotBySpecies'
    | 'findByPoint'
    | 'findByPetRay'
    | 'findByHitRay'
    | 'isPlaydateActive'
    | 'getGimmickCtx'
    | 'focusLeadSpecies'
    | 'switchSpecies'
    | 'togglePlaydateMode'
    | 'togglePlaydateMemberInRoom'
    | 'triggerPicnicScatter'
    | 'triggerGatherPose'
    | 'persistActiveRoster'
  >;
  readonly bandJam: Pick<BandJamPort, 'trigger' | 'hitBeat'>;
  readonly session: Pick<
    SessionPort,
    | 'isQuestScanningRoom'
    | 'getQuestPanelPokeLockUntilMs'
    | 'finishQuestRoomScan'
    | 'markQuestEggAnchorPlaced'
  > &
    Partial<
      Pick<
        SessionPort,
        'isWebXrActive' | 'isHandheldOverlayActive' | 'isArNestPlaced' | 'placeQuestNestAtReticle'
      >
    >;
  readonly actions: Pick<
    PlayroomActionsPort,
    | 'toggleXylophoneAction'
    | 'triggerToyBasketAction'
    | 'strikeXylophoneBar'
    | 'spawnMelonBowlingAction'
    | 'triggerBrachioStompDanceAction'
    | 'popBubbleWithJuice'
    | 'spawnBubbleFountain'
    | 'showBondToast'
  >;
  readonly input: Pick<InputDirectorPort, 'handleTugPlayerRelease'>;
  readonly nowMs?: () => number;
}

export class XrInteractionController implements XrInteractionsPort {
  private readonly heldItems = new HeldItemController();
  private lastHandEggTapMs = 0;
  private lastPetHapticMs = 0;
  private lastBubbleWandAudioMs = 0;
  private lastHoveredRingSlot: QuickRingAction | null = null;
  private ringTouchSlot: QuickRingAction | null = null;
  private ringTouchDwell = 0;
  private lastRingTriggerMs = 0;
  private lastBasketPokeMs = 0;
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
    slot: null as unknown as CompanionSlot,
    zone: 'head',
  };
  private readonly scratchRayHit: CompanionZoneHit = {
    slot: null as unknown as CompanionSlot,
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
  private readonly scratchHeldHandInput = {
    tracked: false,
    pinching: false,
    pinchJustStarted: false,
    speed: 0,
  };

  constructor(private readonly host: XrInteractionHost) {
    this.handsRightFirst = [host.ar.xrInput.right.snapshot, host.ar.xrInput.left.snapshot];
    this.handsLeftFirst = [host.ar.xrInput.left.snapshot, host.ar.xrInput.right.snapshot];
  }

  public attachControllers(): void {
    if (this.controllersAttached || !this.host.render?.renderer || !this.host.render?.scene) return;
    this.controllersAttached = true;
    for (let i = 0; i < 2; i++) {
      const controller = this.host.render.renderer.xr.getController(i);
      const handler = () => this.onXrControllerSelectStart(controller);
      controller.addEventListener('selectstart', handler);
      this.host.render.scene.add(controller);
      this.controllerListeners.push({ controller, handler });
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.controllerListeners.length; i++) {
      const { controller, handler } = this.controllerListeners[i];
      controller.removeEventListener('selectstart', handler);
      this.host.render?.scene.remove(controller);
    }
    this.controllerListeners.length = 0;
    this.controllersAttached = false;
    this.heldItems.reset();
  }

  public getHeldItem(): HeldItem {
    return this.heldItems.getCurrent();
  }

  public isHoldingGimmick(id: GimmickId): boolean {
    return this.heldItems.isHoldingGimmick(id);
  }

  public clearHeldItem(): void {
    this.heldItems.clear();
  }

  public clearHeldItemForGimmick(id: GimmickId): void {
    this.heldItems.clearIfMatchesGimmick(id);
  }

  private getNowMs(): number {
    return this.host.nowMs ? this.host.nowMs() : performance.now();
  }

  public activateQuickRingSlot(slot: QuickRingAction, handPos: THREE.Vector3, mode: HeldMode): void {
    const { host, scratchPos } = this;
    const { audio, toys, toySims, particles, playerHeadWorld, nestPos } = host.world;
    const { xrInput } = host.ar;
    const { gimmicks } = host;
    const brain = host.pool.brain;
    const dinoActor = host.pool.actor;
    const roster = host.pool.roster;
    const winterSeasonActive = host.world.isWinterSeasonActive();

    audio.unlock();
    xrInput.pulseHaptics('right', 0.45, 50);
    xrInput.closeControllerRing();
    this.lastRingTriggerMs = this.getNowMs();
    this.ringTouchSlot = null;
    this.ringTouchDwell = 0;

    const ringGimmickId = QUICK_RING_TO_GIMMICK[slot];
    if (
      ringGimmickId &&
      slot !== 'firefly' &&
      slot !== 'xylophone' &&
      slot !== 'toy_basket' &&
      slot !== 'tambourine'
    ) {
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
        gimmicks.activate(ringGimmickId, host.pool.getGimmickCtx(), {
          phase: holdPhase ? 'held' : 'active',
          uses: slot === 'hoop' ? 3 : slot === 'snowball' ? 4 : undefined,
        });
      }
    }

    switch (slot) {
      case 'picnic':
        host.pool.triggerPicnicScatter(handPos);
        break;
      case 'trick':
        if (host.pool.isPlaydateActive()) {
          const unlocked = brain.profile.unlockedTricks;
          const pickTrick: TrickId =
            unlocked.length > 0
              ? (unlocked[this.playdateTrickCycleIdx % unlocked.length] as TrickId)
              : 'happy_dance';
          this.playdateTrickCycleIdx += 1;
          host.world.playdateDirector.triggerCopycatTricks(
            host.pool.activeMembers,
            pickTrick,
            roster.activeSpeciesId,
          );
        } else {
          brain.cycleAndPerformTrick();
        }
        host.pool.persistActiveRoster();
        break;
      case 'bubbles':
        // Center Bubble Hub: immediate 5-bubble fountain + wave-to-stream Bubble Wand when pinched!
        host.actions.spawnBubbleFountain(handPos.x, handPos.y + 0.06, handPos.z, 5, 0, 0.2, 0, true);
        if (mode === 'pinch') {
          this.heldItems.pickup('bubbles', 'right', 'pinch');
        }
        brain.triggerMenuAnticipation('bubbles');
        break;
      case 'species': {
        const idx = ALL_SPECIES_IDS.indexOf(roster.activeSpeciesId);
        const atLastSpecies = idx === ALL_SPECIES_IDS.length - 1;
        if (host.pool.isPlaydateActive()) {
          roster.displayMode = 'single';
          void host.pool.switchSpecies(ALL_SPECIES_IDS[0]);
        } else if (atLastSpecies && canActivatePlaydate(roster)) {
          void host.pool.togglePlaydateMode();
        } else {
          const nextId = ALL_SPECIES_IDS[(idx + 1) % ALL_SPECIES_IDS.length];
          void host.pool.switchSpecies(nextId);
        }
        break;
      }
      case 'wearable': {
        const equippedId = cycleUnlockedWearable(brain.profile, winterSeasonActive);
        const outfit = getEffectiveOutfit(brain.profile, winterSeasonActive);
        dinoActor.applyWearables(outfit.hat, outfit.neck, outfit.face);
        dinoActor.getHeadWorldPosition(scratchPos);
        const anySantaEquipped = hasEffectiveSantaWearable(brain.profile, winterSeasonActive);
        particles.burstSparkles(
          scratchPos,
          anySantaEquipped ? [0xff4d5a, 0xffffff, 0xffd84d] : [0xffd84d, 0x62d9cb, 0xffffff],
          16,
        );
        if (anySantaEquipped && equippedId) {
          audio.world.playSleighBellJingle(false);
        }
        audio.vocals.playChirp(0.9);
        if (equippedId) {
          brain.notifyWearableEquipped();
        }
        host.pool.persistActiveRoster();
        break;
      }
      case 'xylophone': {
        const placeAt = scratchPos.set(handPos.x, host.world.roomWorld.playArea.floorY, handPos.z);
        host.actions.toggleXylophoneAction(placeAt);
        break;
      }
      case 'toy_basket': {
        const placeAt = scratchPos.set(handPos.x, host.world.roomWorld.playArea.floorY, handPos.z);
        host.actions.triggerToyBasketAction(placeAt);
        break;
      }
      case 'tambourine':
        host.bandJam.trigger(handPos);
        if (toys.isTambourineActive()) {
          this.heldItems.pickup('tambourine', 'right', 'carry');
        }
        break;
      case 'friend_rex':
      case 'friend_ptero':
      case 'friend_trike':
      case 'friend_brachio': {
        const friendId = friendActionToSpeciesId(slot)!;
        void host.pool.togglePlaydateMemberInRoom(friendId);
        break;
      }
      case 'firefly':
        if (toySims.aerial.isFireflyActive()) {
          gimmicks.dismiss('firefly', 'manual_toggle', host.pool.getGimmickCtx());
        } else {
          gimmicks.activate('firefly', host.pool.getGimmickCtx());
          toySims.aerial.setFireflyActive(true, handPos.x, handPos.y, handPos.z);
          audio.toys.playFireflyChime();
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
        toySims.aerial.spawnHoop(hoopX, hoopY, hoopZ, facingYaw);
        scratchPos.set(hoopX, hoopY, hoopZ);
        particles.burstSparkles(scratchPos, [0xe6b450, 0x7ef2e4, 0xffffff], 14);
        audio.gimmicks.playHoopWhooshChime(1);
        break;
      }
      case 'amber':
        this.heldItems.pickup('amber', 'right', mode);
        toySims.aerial.holdTreasure(handPos.x, handPos.y, handPos.z);
        particles.burstSparkles(handPos, [0xffd466, 0xf5a623, 0xffffff], 10);
        audio.gimmicks.playTreasureGlint();
        brain.triggerMenuAnticipation('amber');
        break;
      case 'melon':
        host.actions.spawnMelonBowlingAction();
        brain.triggerMenuAnticipation('melon');
        break;
      case 'flower_ring':
        this.heldItems.pickup('flower_ring', 'right', mode);
        toySims.flowerRing.hold(handPos.x, handPos.y, handPos.z);
        particles.burstSparkles(handPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 10);
        audio.vocals.playChirp(0.86);
        brain.triggerMenuAnticipation('flower_ring');
        break;
      case 'tug_rope':
        this.heldItems.pickup('tug_rope', 'right', mode);
        toySims.tugRope.startPlayerInvite(handPos, nestPos.y);
        particles.burstSparkles(handPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
        audio.world.playUiPop(1.08);
        brain.triggerMenuAnticipation('tug_rope');
        break;
      case 'stomp_dance':
        host.actions.triggerBrachioStompDanceAction();
        break;
      case 'ball':
        this.heldItems.pickup('ball', 'right', mode);
        toySims.fetchBall.hold(handPos.x, handPos.y, handPos.z);
        particles.burstSparkles(handPos, [0x62d9cb, 0xffe37d], 8);
        audio.world.playUiPop(1.08);
        brain.triggerMenuAnticipation('ball');
        break;
      case 'snowball':
        if (!winterSeasonActive) return;
        this.heldItems.pickup('snowball', 'right', mode);
        toySims.snowball.holdSnowball(handPos.x, handPos.y, handPos.z);
        particles.burstSnowFlurry(handPos, 8, false);
        audio.toys.playSnowCrunchRoll();
        brain.triggerMenuAnticipation('snowball');
        break;
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fish':
      case 'fern':
      case 'leaf_branch':
        this.heldItems.pickup(slot, 'right', mode);
        toySims.treats.holdTreat(slot, handPos.x, handPos.y, handPos.z);
        particles.burstSparkles(
          handPos,
          slot === 'pepper'
            ? [0xff7043, 0xffd166]
            : slot === 'fern' || slot === 'leaf_branch'
              ? [0x45b85a, 0x8ce06c, 0xffe37d]
              : [0xffe37d, 0x62d9cb],
          8,
        );
        audio.world.playUiPop(1.04);
        brain.triggerMenuAnticipation(slot);
        break;
    }
  }

  public processFrame(frame: XRFrame, refSpace: XRReferenceSpace, dt: number): void {
    this.host.ar.xrInput.update(frame, refSpace, this.host.world.playerHeadWorld, dt);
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
      roomWorld,
      eggNest,
      toys,
      toySims,
      particles,
      audio,
      playdateDirector,
      playerHeadWorld,
      nestPos,
    } = host.world;
    const { xrInput, quickRing, roomScanPanel3D, guides } = host.ar;
    const { arRightPerchRing, arLeftPerchRing, arSparShieldRing } = guides;
    const { gimmicks, hotspots: worldHotspots } = host;

    const leftHand = xrInput.left.snapshot;
    const rightHand = xrInput.right.snapshot;
    handsRightFirst[0] = rightHand;
    handsRightFirst[1] = leftHand;
    handsLeftFirst[0] = leftHand;
    handsLeftFirst[1] = rightHand;

    const brain = host.pool.brain;
    const roster = host.pool.roster;
    const activeSlots = host.pool.activeSlots;
    const activeMembers = host.pool.activeMembers;

    // 0. Meta Quest 3 Guided Room Scan / Verification Panel (direct fingertip poke OR ray-pinch on "✅ Done")
    if (host.session.isQuestScanningRoom()) {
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
            (touching && (h.pinchJustStarted || nowMs >= host.session.getQuestPanelPokeLockUntilMs()))
          ) {
            xrInput.pulseHaptics(h.side, 0.5, 55);
            host.session.finishQuestRoomScan();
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
            host.session.markQuestEggAnchorPlaced();
            this.lastHandEggTapMs = nowMs;
            xrInput.pulseHaptics(h.side, 0.4, 45);
            brain.tapEgg();
            host.pool.persistActiveRoster();
            return;
          }
        }
      }
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    // 2. Held Treat or Fetch Ball (delegated to pure-TS zero-GC HeldItemController)
    const held = this.heldItems.getCurrent();
    if (held) {
      toys.setBallHighlight(false);

      const activeHand = held.side === 'right' ? rightHand : leftHand;
      const handInput = this.scratchHeldHandInput;
      handInput.tracked = activeHand.tracked;
      handInput.pinching = activeHand.pinching;
      handInput.pinchJustStarted = activeHand.pinchJustStarted;
      handInput.speed = activeHand.speed;

      // Playdate 2.0: Held Dino Tambourine — shake to conduct, poke/ray-pinch any dino or instrument for a Solo Riff,
      // or poke the Quick Ring tambourine slot to wrap up Band Jam cleanly!
      if (held.kind === 'tambourine') {
        if (!toys.isTambourineActive()) {
          this.heldItems.clear();
          return;
        }
        this.heldItems.step(dt, handInput);
        const ringReqTamb = xrInput.isQuickRingRequested();
        quickRing.setTargetPose(ringReqTamb, leftHand.palmPos, playerHeadWorld);
        if (quickRing.isVisible() && rightHand.tracked) {
          const hit = quickRing.hitTestSlotWithDist(rightHand.tipPos);
          if (hit?.kind === 'tambourine' && rightHand.pinchJustStarted) {
            this.activateQuickRingSlot('tambourine', rightHand.tipPos, 'pinch');
            if (!toys.isTambourineActive()) this.heldItems.clear();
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
          const directPet = h.speed > 0.06 ? host.pool.findByPoint(h.tipPos, scratchPointHit) : null;
          if (directPet && directPet.slot.brain.state === 'BUDDY_BAND_JAM') {
            host.bandJam.hitBeat(directPet.slot.speciesId);
            xrInput.pulseHaptics(h.side, 0.42, 42);
            soloTriggered = true;
            break;
          }
          if (h.pinchJustStarted && !quickRing.isVisible()) {
            raycaster.set(h.rayOrigin, h.rayDir);
            const hitBandInst = toys.hitTestBandInstrument(raycaster.ray);
            if (hitBandInst !== null) {
              host.bandJam.hitBeat(hitBandInst);
              xrInput.pulseHaptics(h.side, 0.42, 42);
              soloTriggered = true;
              break;
            }
            const rayPet =
              host.pool.findByPetRay(raycaster, scratchRayHit)?.slot ?? host.pool.findByHitRay(raycaster);
            if (rayPet && rayPet.brain.state === 'BUDDY_BAND_JAM') {
              host.bandJam.hitBeat(rayPet.speciesId);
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
          host.bandJam.hitBeat(null);
          xrInput.pulseHaptics(held.side, 0.35, 36);
        }
        return;
      }

      // Keep Quick Ring tucked away cleanly while holding an object so it never gets in the way
      quickRing.setTargetPose(false);

      // In 'carry' mode nestle slightly toward palm; in 'pinch' mode glue cleanly to fingertips
      if (activeHand.tracked) {
        if (held.mode === 'carry') {
          scratchCarryPos.lerpVectors(activeHand.tipPos, activeHand.palmPos, 0.35);
        } else {
          scratchCarryPos.copy(activeHand.tipPos);
        }
      }

      const step = this.heldItems.step(dt, handInput);
      switch (step.kind) {
        case 'none':
        case 'promoted_to_carry':
          return;
        case 'sync_pose':
          this.syncHeldToyPose(step.itemKind, scratchCarryPos, dt);
          return;
        case 'mode_switched_to_pinch':
          this.syncHeldToyPose(step.itemKind, scratchCarryPos, dt);
          xrInput.pulseHaptics(step.side, 0.25, 25);
          return;
        case 'emit_bubbles': {
          host.actions.spawnBubbleFountain(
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
            audio.toys.playBubbleWandShimmer();
          }
          xrInput.pulseHaptics(step.side, 0.14, 18);
          return;
        }
        case 'flick_launch':
          scratchVel.copy(activeHand.velocity).multiplyScalar(1.25);
          this.releaseHeldItemOnFlick(step.itemKind, step.side, scratchCarryPos, scratchVel);
          return;
        case 'release_throw':
          scratchVel.copy(activeHand.velocity).multiplyScalar(1.25);
          this.releaseHeldItemOnThrow(
            step.itemKind,
            step.side,
            activeHand.rayDir,
            scratchCarryPos,
            scratchVel,
          );
          return;
        case 'drop':
          scratchVel.set(0, 0.18, 0);
          this.releaseHeldItemOnDrop(step.itemKind, scratchCarryPos, scratchVel);
          return;
      }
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
    this.heldItems.tickCooldown(dt);
    let ballHovered = false;
    for (let hi = 0; hi < 2; hi++) {
      const h = handsRightFirst[hi];
      if (!h.tracked) continue;
      // Direct fingertip poke on Lv 8 Floor Mini-Xylophone keys or Welcome-Home Gift pickup!
      const pokedBar = toys.hitTestXylophonePoint(h.tipPos);
      if (pokedBar !== null) {
        if (host.actions.strikeXylophoneBar(pokedBar)) {
          gimmicks.touchActivity('xylophone');
          xrInput.pulseHaptics(h.side, 0.35, 35);
          const xyloStim = toySims.keepsakes.getXylophoneStimulus();
          if (xyloStim && brain.state !== 'XYLOPHONE_PLAY' && brain.state !== 'XYLOPHONE_APPROACH') {
            brain.inviteToXylophone(xyloStim, roomWorld.playArea);
          }
        }
      }
      const tp = h.tipPos;
      if (toySims.keepsakes.tryCollectWelcomeGiftPoint(tp.x, tp.y, tp.z, scratchPos)) {
        gimmicks.recordUse('welcome_gift', host.pool.getGimmickCtx());
        particles.burstGoldenHearts(scratchPos, 10);
        particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 16);
        audio.toys.playWelcomeGiftDrop();
        xrInput.pulseHaptics(h.side, 0.5, 55);
      }
      const ro = h.rayOrigin;
      const rd = h.rayDir;
      const nearBall = toySims.fetchBall.hitTestPoint(tp.x, tp.y, tp.z, 0.22);
      const aimedBall =
        !quickRing.isVisible() && toySims.fetchBall.hitTestRay(ro.x, ro.y, ro.z, rd.x, rd.y, rd.z, 0.18);
      if (nearBall || aimedBall) ballHovered = true;

      if (!this.heldItems.canGrabFloorItem()) continue;

      const wantGrabBall =
        (nearBall || aimedBall) &&
        (h.pinchJustStarted || (h.pinching && toySims.fetchBall.hitTestPoint(tp.x, tp.y, tp.z, 0.14)));

      if (wantGrabBall) {
        const bp = toySims.fetchBall.pos;
        scratchPos.set(bp.x, bp.y, bp.z);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
        audio.vocals.playChirp(0.8);
        xrInput.pulseHaptics(h.side, 0.45, 55);
        gimmicks.activate('fetch_ball', host.pool.getGimmickCtx(), { phase: 'held' });
        this.heldItems.pickup('ball', h.side, 'pinch');
        toySims.fetchBall.hold(tp.x, tp.y, tp.z, dt);
        toys.setBallHighlight(false);
        return;
      }

      // Direct physical or ray-pinch re-grab of a resting floor Tug-of-War Rope!
      if (
        !quickRing.isVisible() &&
        h.pinchJustStarted &&
        toySims.tugRope.hitTestFloorRay(ro.x, ro.y, ro.z, rd.x, rd.y, rd.z, 0.24)
      ) {
        particles.burstSparkles(tp, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
        audio.world.playUiPop(1.08);
        xrInput.pulseHaptics(h.side, 0.42, 50);
        gimmicks.activate('tug_rope', host.pool.getGimmickCtx(), { phase: 'held' });
        this.heldItems.pickup('tug_rope', h.side, 'pinch');
        toySims.tugRope.startPlayerInvite(tp, nestPos.y);
        return;
      }

      // Direct physical pickup of a delivered Amber Gem (to re-toss!)
      if (h.pinchJustStarted && toySims.aerial.hitTestTreasurePoint(tp.x, tp.y, tp.z, 0.2)) {
        const ap = toySims.aerial.amberPos;
        scratchPos.set(ap.x, ap.y, ap.z);
        particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 10);
        audio.gimmicks.playTreasureGlint();
        xrInput.pulseHaptics(h.side, 0.4, 45);
        gimmicks.activate('amber_treasure', host.pool.getGimmickCtx(), { phase: 'held' });
        this.heldItems.pickup('amber', h.side, 'pinch');
        toySims.aerial.holdTreasure(tp.x, tp.y, tp.z, dt);
        toys.setBallHighlight(false);
        return;
      }

      // Direct physical pickup of a treat resting on the floor (before the dino reaches it)
      if (h.pinchJustStarted && toySims.treats.hitTestTreatPoint(tp.x, tp.y, tp.z, 0.18)) {
        const treatKind = toySims.treats.getActiveTreatType();
        const trp = toySims.treats.slots[0].pos;
        scratchPos.set(trp.x, trp.y, trp.z);
        particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb], 8);
        xrInput.pulseHaptics(h.side, 0.35, 45);
        gimmicks.activate('treat', host.pool.getGimmickCtx(), { phase: 'held' });
        this.heldItems.pickup(treatKind, h.side, 'pinch');
        toySims.treats.holdTreat(treatKind, tp.x, tp.y, tp.z, dt);
        toys.setBallHighlight(false);
        return;
      }
    }
    toys.setBallHighlight(ballHovered);

    // 5. Floating Firefly Aiming (index finger or controller ray onto floor OR real Quest couch/table!)
    if (toySims.aerial.isFireflyActive() && rightHand.tracked) {
      raycaster.set(rightHand.rayOrigin, rightHand.rayDir);
      scratchHits.length = 0;
      raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
      if (scratchHits.length > 0) {
        const pt = scratchHits[0].point;
        toySims.aerial.setFireflyTarget(pt.x, pt.y + 0.15, pt.z);
      }
    }

    // 6. Direct Hand / Controller Petting, Tickling, Fingertip Bubble Popping & Bond Lv 4+ Interactive 3D High-Five!
    let nestHandledThisFrame = false;
    const playdateActive = host.pool.isPlaydateActive();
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
      playdateActive && (Boolean(toySims.fetchBall.getStimulus()?.active) || anyCarryingBall);

    for (let hi = 0; hi < 2; hi++) {
      const h = handsRightFirst[hi];
      if (!h.tracked) continue;
      const pokeNowMs = this.getNowMs();
      // Pop any floating soap bubble directly with bare fingertips!
      const handPop = toySims.bubbles.popNearPoint(h.tipPos.x, h.tipPos.y, h.tipPos.z, 0.055, true, null);
      if (handPop) {
        host.actions.popBubbleWithJuice(handPop, 1);
        xrInput.pulseHaptics(h.side, 0.24, 24);
      }
      const nestPoke = eggNest.resolveHandPokeHotspot(h.tipPos);
      if (nestPoke && (h.speed > 0.04 || h.pinchJustStarted)) {
        if (worldHotspots.activateNestHotspot(nestPoke.kind, nestPoke.index)) {
          nestHandledThisFrame = true;
          xrInput.pulseHaptics(h.side, 0.28, 30);
        }
      } else if (
        (h.speed > 0.04 || h.pinchJustStarted) &&
        pokeNowMs - this.lastBasketPokeMs >= 280 &&
        worldHotspots.tryInteractToyBasketByPoint(h.tipPos)
      ) {
        this.lastBasketPokeMs = pokeNowMs;
        nestHandledThisFrame = true;
        xrInput.pulseHaptics(h.side, 0.3, 32);
      } else if (h.pinchJustStarted && !this.heldItems.isHolding()) {
        raycaster.set(h.rayOrigin, h.rayDir);
        const nestHit = toySims.aerial.isFireflyActive()
          ? worldHotspots.tryInteractNestCushionByRay(raycaster)
          : worldHotspots.tryInteractNestByRay(raycaster);
        const basketHit = !nestHit && worldHotspots.tryInteractToyBasketByRay(raycaster);
        if (nestHit || basketHit) {
          if (basketHit) this.lastBasketPokeMs = pokeNowMs;
          nestHandledThisFrame = true;
          xrInput.pulseHaptics(h.side, basketHit ? 0.28 : 0.24, basketHit ? 30 : 28);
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
      const hitPet = host.pool.findByPoint(h.tipPos, scratchPointHit);

      // Playdate 2.0 Quest 3 Jump-Ins routed via canonical `resolveDinoTapBehavior`!
      if (playdateActive) {
        const directHitSlot = h.speed > 0.05 || h.pinchJustStarted ? (hitPet?.slot ?? null) : null;
        let rayHitSlot: CompanionSlot | null = null;
        if (!directHitSlot && h.pinchJustStarted && !quickRing.isVisible()) {
          raycaster.set(h.rayOrigin, h.rayDir);
          rayHitSlot =
            host.pool.findByPetRay(raycaster, scratchRayHit)?.slot ?? host.pool.findByHitRay(raycaster);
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
              host.pool.persistActiveRoster();
              continue;
            }
          } else if (behavior === 'fetch_pass_call') {
            playdateDirector.callPassToBuddy(jumpInSlot.speciesId);
            const hCfg = getSpeciesConfig(jumpInSlot.speciesId);
            jumpInSlot.actor.pulseLeadFocusHalo(hCfg.accentHex);
            jumpInSlot.actor.getHeadWorldPosition(scratchPos);
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
            audio.pushSpecies(jumpInSlot.speciesId);
            try {
              audio.vocals.playChirp(0.95);
            } finally {
              audio.popSpecies();
            }
            xrInput.pulseHaptics(h.side, 0.35, 40);
            host.actions.showBondToast(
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
          host.pool.focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        hitPet.slot.brain.applyPetting(hitPet.zone, dt, h.speed * dt, h.tipPos);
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
    const activePteroSlot = host.pool.getActiveSlotBySpecies('ptero_mini');
    const pteroReady = Boolean(activePteroSlot && activePteroSlot.brain.isHatchedAndReady());

    if (xrInput.clapJustDetected && !this.heldItems.isHolding() && playdateActive) {
      xrInput.pulseHaptics('left', 0.45, 50);
      xrInput.pulseHaptics('right', 0.45, 50);
      host.pool.triggerGatherPose();
    } else if (pteroReady && activePteroSlot && xrInput.clapJustDetected && !this.heldItems.isHolding()) {
      audio.gimmicks.playClapSound();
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
      if (!this.heldItems.isHolding() && !pteroBrain.perchedOnHand && !quickRing.isVisible()) {
        const swipeHand = rightHand.updraftJustSwiped
          ? rightHand
          : leftHand.updraftJustSwiped
            ? leftHand
            : null;
        if (swipeHand) {
          gimmicks.activate('thermal', host.pool.getGimmickCtx());
          toySims.aerial.spawnThermal(swipeHand.palmPos.x, swipeHand.palmPos.z, nestPos.y);
          if (playdateActive) {
            playdateDirector.tryFlybyPlayerJumpIn(activeMembers);
          }
          audio.gimmicks.playThermalWhoosh();
          xrInput.pulseHaptics(swipeHand.side, 0.35, 55);
          particles.burstSparkles(swipeHand.palmPos, [0x8ef5e8, 0xffe49e, 0xffffff], 14);
        }
      }
    }

    // 6.5 Falconry Hand-Perch & Two-Hand Shuttle Detection on BOTH Left & Right Open Steady Palms!
    if (pteroReady && activePteroSlot && !this.heldItems.isHolding()) {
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
    const activeTrikeSlot = host.pool.getActiveSlotBySpecies('trike_baby');
    if (
      activeTrikeSlot &&
      activeTrikeSlot.brain.isHatchedAndReady() &&
      !quickRing.isVisible() &&
      !toySims.aerial.isFireflyActive()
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
      !toySims.aerial.isFireflyActive() &&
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
        audio.world.playUiPop(1.12);
      }
    }
  }

  private syncHeldToyPose(kind: HeldItemKind, pos: THREE.Vector3, dt: number): void {
    const { toySims, nestPos } = this.host.world;
    switch (kind) {
      case 'ball':
        toySims.fetchBall.hold(pos.x, pos.y, pos.z, dt);
        break;
      case 'snowball':
        toySims.snowball.holdSnowball(pos.x, pos.y, pos.z);
        break;
      case 'amber':
        toySims.aerial.holdTreasure(pos.x, pos.y, pos.z, dt);
        break;
      case 'melon':
        toySims.bowling.holdMelon(pos.x, pos.y, pos.z);
        break;
      case 'flower_ring':
        toySims.flowerRing.hold(pos.x, pos.y, pos.z);
        break;
      case 'tug_rope':
        toySims.tugRope.setPlayerAnchor(pos, nestPos.y);
        break;
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fish':
      case 'fern':
      case 'leaf_branch':
        toySims.treats.holdTreat(kind, pos.x, pos.y, pos.z, dt);
        break;
      case 'bubbles':
      case 'tambourine':
        break;
    }
  }

  private releaseHeldItemOnFlick(
    kind: HeldItemKind,
    side: XrHandSide,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
  ): void {
    const { host } = this;
    const { gimmicks } = host;
    const { toySims, audio } = host.world;
    const { xrInput } = host.ar;
    if (kind === 'ball') {
      gimmicks.activate('fetch_ball', host.pool.getGimmickCtx(), { phase: 'active' });
      toySims.fetchBall.throwBall(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z);
      audio.toys.playThrowWhoosh();
    } else if (kind === 'snowball') {
      gimmicks.activate('snowball', host.pool.getGimmickCtx(), { phase: 'active', uses: 4 });
      toySims.snowball.throwSnowball(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, { reuseHeld: true });
      audio.toys.playSnowFling();
    } else if (kind === 'amber') {
      gimmicks.activate('amber_treasure', host.pool.getGimmickCtx(), { phase: 'active' });
      toySims.aerial.throwTreasure(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z);
      audio.toys.playThrowWhoosh();
    } else if (kind === 'fish') {
      gimmicks.activate('treat', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
      toySims.treats.tossTreat('fish', pos.x, pos.y, pos.z, vel.x, vel.y, vel.z);
      audio.toys.playThrowWhoosh();
    }
    xrInput.pulseHaptics(side, 0.5, 65);
  }

  private releaseHeldItemOnDrop(kind: HeldItemKind, pos: THREE.Vector3, vel: THREE.Vector3): void {
    const { host } = this;
    const { gimmicks } = host;
    const { toySims, roomWorld } = host.world;
    switch (kind) {
      case 'ball': {
        gimmicks.activate('fetch_ball', host.pool.getGimmickCtx(), { phase: 'active' });
        const bp = toySims.fetchBall.pos;
        toySims.fetchBall.throwBall(bp.x, bp.y, bp.z, vel.x, vel.y, vel.z);
        break;
      }
      case 'snowball':
        gimmicks.activate('snowball', host.pool.getGimmickCtx(), { phase: 'active', uses: 4 });
        toySims.snowball.throwSnowball(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, { reuseHeld: true });
        break;
      case 'amber': {
        gimmicks.activate('amber_treasure', host.pool.getGimmickCtx(), { phase: 'active' });
        const ap = toySims.aerial.amberPos;
        toySims.aerial.throwTreasure(ap.x, ap.y, ap.z, vel.x, vel.y, vel.z);
        break;
      }
      case 'melon':
        gimmicks.activate('melon_bowling', host.pool.getGimmickCtx(), { phase: 'active' });
        toySims.bowling.throwMelon(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, roomWorld.playArea);
        break;
      case 'flower_ring':
        gimmicks.activate('flower_ring', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
        toySims.flowerRing.release(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z);
        break;
      case 'tug_rope':
        host.input.handleTugPlayerRelease();
        break;
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fish':
      case 'fern':
      case 'leaf_branch': {
        gimmicks.activate('treat', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
        const trp = toySims.treats.slots[0].pos;
        toySims.treats.tossTreat(kind, trp.x, trp.y, trp.z, vel.x, vel.y, vel.z);
        break;
      }
      case 'bubbles':
      case 'tambourine':
        break;
    }
  }

  private releaseHeldItemOnThrow(
    kind: HeldItemKind,
    side: XrHandSide,
    rayDir: THREE.Vector3,
    pos: THREE.Vector3,
    vel: THREE.Vector3,
  ): void {
    const { host } = this;
    const { gimmicks } = host;
    const { toySims, audio, roomWorld } = host.world;
    const { xrInput } = host.ar;
    switch (kind) {
      case 'ball':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.45);
          vel.y = Math.max(vel.y, 0.78);
        }
        gimmicks.activate('fetch_ball', host.pool.getGimmickCtx(), { phase: 'active' });
        toySims.fetchBall.throwBall(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z);
        audio.toys.playThrowWhoosh();
        xrInput.pulseHaptics(side, 0.5, 65);
        break;
      case 'snowball':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.55);
          vel.y = Math.max(vel.y, 0.72);
        }
        gimmicks.activate('snowball', host.pool.getGimmickCtx(), { phase: 'active', uses: 4 });
        toySims.snowball.throwSnowball(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, { reuseHeld: true });
        audio.toys.playSnowFling();
        xrInput.pulseHaptics(side, 0.45, 55);
        break;
      case 'amber':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.35);
          vel.y = Math.max(vel.y, 0.82);
        }
        gimmicks.activate('amber_treasure', host.pool.getGimmickCtx(), { phase: 'active' });
        toySims.aerial.throwTreasure(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z);
        audio.toys.playThrowWhoosh();
        xrInput.pulseHaptics(side, 0.45, 55);
        break;
      case 'melon':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.25);
          vel.y = Math.max(vel.y, 0.45);
        }
        gimmicks.activate('melon_bowling', host.pool.getGimmickCtx(), { phase: 'active' });
        toySims.bowling.throwMelon(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, roomWorld.playArea);
        audio.toys.playThrowWhoosh();
        xrInput.pulseHaptics(side, 0.45, 55);
        break;
      case 'flower_ring':
        if (vel.length() < 0.35) {
          vel.copy(rayDir).multiplyScalar(1.45);
          vel.y = Math.max(vel.y, 0.95);
        }
        gimmicks.activate('flower_ring', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
        toySims.flowerRing.release(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z);
        audio.toys.playThrowWhoosh();
        xrInput.pulseHaptics(side, 0.45, 55);
        break;
      case 'tug_rope':
        host.input.handleTugPlayerRelease();
        xrInput.pulseHaptics(side, 0.42, 50);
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
        gimmicks.activate('treat', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
        toySims.treats.tossTreat(kind, pos.x, pos.y, pos.z, vel.x, vel.y, vel.z);
        audio.toys.playThrowWhoosh();
        xrInput.pulseHaptics(side, 0.3, 40);
        break;
      case 'bubbles':
      case 'tambourine':
        break;
    }
  }

  private onXrControllerSelectStart(controller: THREE.Group): void {
    const { host, scratchMat, scratchPos, scratchDir, scratchReticle, raycaster, scratchHits } = this;
    if (!host.session.isWebXrActive?.() || host.session.isHandheldOverlayActive?.()) return;
    host.world.audio.unlock();

    if (host.session.isQuestScanningRoom()) {
      scratchMat.identity().extractRotation(controller.matrixWorld);
      scratchPos.setFromMatrixPosition(controller.matrixWorld);
      scratchDir.set(0, 0, -1).applyMatrix4(scratchMat).normalize();
      if (host.ar.roomScanPanel3D.isRayHittingDone(scratchPos, scratchDir)) {
        host.session.finishQuestRoomScan();
      }
      return;
    }

    if (!host.session.isArNestPlaced?.() && host.world.roomWorld.getReticlePosition(scratchReticle)) {
      host.session.placeQuestNestAtReticle?.(scratchReticle);
      return;
    }

    const brain = host.pool.brain;
    if (brain.state === 'EGG_IDLE') {
      scratchMat.identity().extractRotation(controller.matrixWorld);
      scratchPos.setFromMatrixPosition(controller.matrixWorld);
      scratchDir.set(0, 0, -1).applyMatrix4(scratchMat).normalize();
      raycaster.set(scratchPos, scratchDir);
      scratchHits.length = 0;
      raycaster.intersectObject(host.world.eggNest.eggTapTarget, false, scratchHits);
      if (scratchHits.length > 0 || scratchPos.distanceTo(host.world.eggNest.root.position) < 0.65) {
        brain.tapEgg();
        host.pool.persistActiveRoster();
      }
    }
  }
}
