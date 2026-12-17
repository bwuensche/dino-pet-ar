import type { BodyContactSignal } from '../domain/dinoBody.ts';
import { getSpeciesConfig, type SpeciesId } from '../domain/species.ts';
import type { BubbleTarget } from '../sims/bubbleSim.ts';
import type { SnowballStimulus, SnowmanStimulus } from '../sims/snowballSim.ts';
import type { BrainStimulusPriority, GimmickId } from '../domain/gimmickTypes.ts';
import {
  getPersonalityQuirk,
  refillCharges,
  syncBondV3CalendarAndOfflineRefill,
  type BondPillar,
} from '../domain/bondingV3.ts';
import {
  completeBondMilestone,
  getPendingMilestone,
  isGiftBringerUnlocked,
  syncUnlocksForLevel,
} from '../domain/bondProgression.ts';
import {
  createInitialMoods,
  getDominantMood,
  getMoodScore,
  getPetScale,
  isReturningAfterBreak,
  recordDailyVisit,
  stepCozyMoods,
  type MoodScores,
  type PetProfile,
  type ThoughtBubbleKind,
  type TrickId,
} from '../domain/petState.ts';
import {
  clampToPlayArea,
  findFloorPath,
  findHopSurfaceAt,
  getHideoutById,
  getHighRoostById,
  getHopSurfaceById,
  getObstacleClearanceAndNormal,
  isPointInNestZone,
  isPointOnHighRoost,
  isPointWalkable,
  type RoomPlayArea,
  type Vec2,
  type WallClingSpot,
} from '../navigation/roomGraph.ts';
import {
  applyPeerDisplacement,
  getActiveContactReaction,
  grantBond,
  receiveBodyContact,
  showStampHintBubble,
  stepContactTimers,
  updateThoughtBubble,
} from './bondAndThoughts.ts';
import {
  applyPetting,
  beckonTo,
  beginPhasedEating,
  celebrateHop,
  dropBallHere,
  hideUnderTable,
  hopToSurface,
  inviteToXylophone,
  performTrick,
  pickWelcomeGiftKind,
  reactToNestInteraction,
  registerQuickPat,
  setBallStimulus,
  setBubbleStimulus,
  setFireflyStimulus,
  setTreatStimulus,
  setXylophoneStimulus,
  toggleNap,
  triggerPeekabooPounceOut,
  triggerSurpriseEmote,
  triggerWelcomeGift,
  tryCompleteHighFive,
} from './coreStateHandlers.ts';
import {
  resolvePlayFlourish,
  setBasketToyStimulus,
  triggerJackBoxStartle,
} from './fetchAndFireflyHandlers.ts';
import {
  commandHighRoost,
  commandTakeoff,
  commandWallCling,
  setHandPerchOffers,
  setHoopStimuli,
  setThermalStimulus,
  setTreasureStimulus,
  triggerClapRecall,
} from './flightHandlers.ts';
import {
  beginNestHopOut,
  beginParabolicJump,
  getCurrentSupportY,
  getDinoOverheadCeilingY,
  initiateHopDown,
  isInsideNestBed,
  resetStuckTracker,
  sampleFlightPointInto,
  sanitizePose,
  startTakeoff,
} from './locomotion.ts';
import {
  awardBuddyBonus,
  performChorusNow,
  queueDelayedReaction,
  startBuddyBandJam,
  startBuddyCheer,
  startBuddyCuddleJoin,
  startBuddyFarewell,
  startBuddyFlyby,
  startBuddyGatherPose,
  startBuddyGreet,
  startBuddyParade,
  startBuddyPass,
  startBuddyPlay,
  startBuddyShadowChase,
  startBuddySkyBoop,
  startBuddySpar,
  stopBuddyBandJam,
  triggerBandBeat,
  triggerBuddyHighFive,
  triggerChorusEmote,
  triggerFlybyTurboBoost,
  triggerGatherPoseWave,
  triggerSparPlayerHighFive,
  updateBuddyParadeTarget,
  updateSlowPetLullaby,
} from './playdateHandlers.ts';
import {
  notifyMelonStrike,
  notifyTugPlayerPopWin,
  notifyTugRexTumbleWin,
  peekOverTableOrCouch,
  setFlowerRingStimulus,
  setMelonStimulus,
  setSparOfferStimulus,
  setTugRopeStimulus,
  startBuddyTug,
  triggerGroomPreen,
  triggerNeckHug,
  triggerPlaySpar,
  triggerStompDance,
} from './speciesGimmickHandlers.ts';
import {
  abortDirectedBeat,
  createMindRuntimeState,
  createSnapshotScratch,
  getActiveContagionSignal,
  resetMindRuntimeState,
  startDirectedBeatActivity,
  stepMindBackground,
  syncMindEnvironment,
} from './mindHandlers.ts';
import type {
  ActivitySpec,
  ContagionSignal,
  MindDecisionTrace,
  MindRuntimeState,
  RoomInterest,
} from '../mind/types.ts';
import {
  BRAIN_STATE_MORPH_PROFILE,
  BRAIN_STATE_PRIORITY,
  clearGimmickInBrain,
  getActiveClipForBrain,
  getLookAtForBrain,
  isActivePlayStateForBrain,
  isFlyingStateForBrain,
  STATE_SPECS,
} from './stateRegistry.ts';
import {
  createBondRuntimeState,
  createCoreInteractionState,
  createFlightState,
  createHideState,
  createNavState,
  createPlaydateState,
  createSpeciesGimmickState,
  createTugState,
  createWinterState,
  isValidArea,
  resetBondRuntimeState,
  resetCoreInteractionState,
  resetFlightState,
  resetHideState,
  resetNavState,
  resetPlaydateState,
  resetSpeciesGimmickState,
  resetTugState,
  resetWinterState,
  type BallStimulus,
  type BondRuntimeState,
  type BrainContext,
  type BrainEvent,
  type BrainFrameInputs,
  type BrainSnapshot,
  type BrainState,
  type CoreInteractionState,
  type DinoClipName,
  type FireflyStimulus,
  type FlightState,
  type FlowerRingStimulus,
  type GroomZone,
  type HandPerchSide,
  type HandPerchStimulus,
  type HideState,
  type HoopStimulus,
  type MelonStimulus,
  type NavState,
  type PetZone,
  type PlaydateState,
  type SparOfferStimulus,
  type SpeciesGimmickState,
  type SurpriseEmoteId,
  type ThermalStimulus,
  type TreasureStimulus,
  type TreatStimulus,
  type TreatType,
  type TugRopeStimulus,
  type TugState,
  type WinterState,
  type WorldPoint3,
  type XylophoneStimulus,
} from './types.ts';
import { onSnowballDirectHit, onSnowBuddySplash, setSnowStimuli } from './winterHandlers.ts';

// Re-export all public types, constants, and pure helpers for 100% backwards-compatibility
export { BRAIN_STATE_MORPH_PROFILE, BRAIN_STATE_PRIORITY, STATE_SPECS };
export {
  computeUnderFurnitureCrouch,
  createBrainFrameInputs,
  getTreatEatingSpec,
  ONE_SHOT_STATE_DURATIONS,
  resetBrainFrameInputs,
  SLOW_CHEW_ANIM_SCALE,
  SURPRISE_EMOTE_CATALOG,
  SURPRISE_EMOTE_TIMING,
  type BallStimulus,
  type BondActivityCategory,
  type BrainEvent,
  type BrainFrameInputs,
  type BrainSnapshot,
  type BrainState,
  type BrainStateTier,
  type DinoClipName,
  type FireflyStimulus,
  type FlowerRingStimulus,
  type GroomZone,
  type HandPerchSide,
  type HandPerchStimulus,
  type HoopStimulus,
  type MelonStimulus,
  type PetZone,
  type SparOfferStimulus,
  type StateMorphProfile,
  type StateSpec,
  type SurpriseEmoteId,
  type SurpriseEmoteMeta,
  type ThermalStimulus,
  type TreasureStimulus,
  type TreatEatingSpec,
  type TreatStimulus,
  type TreatType,
  type TugRopeStimulus,
  type UnderFurnitureCrouchFit,
  type WelcomeGiftKind,
  type WorldPoint3,
  type XylophoneStimulus,
} from './types.ts';

// Zero-GC fallback player position when caller passes NaN/Infinity coordinates or omits playerPos
const FALLBACK_PLAYER_POS: Vec2 = { x: 0, z: 0 };
// Shared empty array returned by drainEvents() on steady-state frames with zero events
const EMPTY_EVENTS: BrainEvent[] = [];

function isRoostStationaryState(state: BrainState): boolean {
  return (
    state === 'HIGH_ROOSTED' ||
    state === 'PETTED' ||
    state === 'TICKLED' ||
    state === 'GROOMING_PREEN' ||
    state === 'SURPRISE_EMOTE' ||
    state === 'TRICK' ||
    state === 'HAPPY_HOP' ||
    state === 'EATING' ||
    state === 'SNEEZING'
  );
}

function isBrainFrameInputs(value: Vec2 | BrainFrameInputs): value is BrainFrameInputs {
  return 'playerPos' in value;
}

export class PetBrain {
  public readonly profile: PetProfile;
  public readonly moods: MoodScores;

  private readonly rng: () => number;
  private readonly hide: HideState;
  private readonly flight: FlightState;
  private readonly gimmick: SpeciesGimmickState;
  private readonly tug: TugState;
  private readonly winter: WinterState;
  private readonly playdate: PlaydateState;
  private readonly core: CoreInteractionState;
  private readonly nav: NavState;
  private readonly bond: BondRuntimeState;
  private readonly mind: MindRuntimeState;
  private readonly ctx: BrainContext;
  private readonly lookAtScratch: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private readonly snapshotScratch: BrainSnapshot = createSnapshotScratch();

  // Public pose & state accessors backed directly by the encapsulated BrainContext
  public get state(): BrainState {
    return this.ctx.state;
  }
  public set state(v: BrainState) {
    this.ctx.state = v;
  }
  public get x(): number {
    return this.ctx.x;
  }
  public set x(v: number) {
    this.ctx.x = v;
  }
  public get y(): number {
    return this.ctx.y;
  }
  public set y(v: number) {
    this.ctx.y = v;
  }
  public get z(): number {
    return this.ctx.z;
  }
  public set z(v: number) {
    this.ctx.z = v;
  }
  public get yaw(): number {
    return this.ctx.yaw;
  }
  public set yaw(v: number) {
    this.ctx.yaw = v;
  }
  public get pitch(): number {
    return this.ctx.pitch;
  }
  public set pitch(v: number) {
    this.ctx.pitch = v;
  }
  public get roll(): number {
    return this.ctx.roll;
  }
  public set roll(v: number) {
    this.ctx.roll = v;
  }

  // Public carrier & surface accessors backed directly by private state bags
  public get carryingBall(): boolean {
    return this.core.carryingBall;
  }
  public set carryingBall(v: boolean) {
    this.core.carryingBall = v;
  }

  public get carryingTreasure(): boolean {
    return this.flight.carryingTreasure;
  }
  public set carryingTreasure(v: boolean) {
    this.flight.carryingTreasure = v;
  }

  public get currentSurfaceId(): string | null {
    return this.nav.currentSurfaceId;
  }
  public set currentSurfaceId(v: string | null) {
    this.nav.currentSurfaceId = v;
  }

  public get activeHideoutId(): string | null {
    return this.hide.activeHideoutId;
  }
  public set activeHideoutId(v: string | null) {
    this.hide.activeHideoutId = v;
  }

  public get perchedOnHand(): boolean {
    return this.flight.perchedOnHand;
  }
  public set perchedOnHand(v: boolean) {
    this.flight.perchedOnHand = v;
  }

  public get perchedHandSide(): HandPerchSide | null {
    return this.flight.perchedHandSide;
  }
  public set perchedHandSide(v: HandPerchSide | null) {
    this.flight.perchedHandSide = v;
  }

  public get currentRoostId(): string | null {
    return this.flight.currentRoostId;
  }
  public set currentRoostId(v: string | null) {
    this.flight.currentRoostId = v;
  }

  public get carryingSnowballInTalons(): boolean {
    return this.winter.carryingSnowballInTalons;
  }
  public set carryingSnowballInTalons(v: boolean) {
    this.winter.carryingSnowballInTalons = v;
  }

  public get carryingTugRope(): boolean {
    return this.tug.carryingTugRope;
  }
  public set carryingTugRope(v: boolean) {
    this.tug.carryingTugRope = v;
  }

  constructor(
    profile: PetProfile,
    nestPos: Vec2 = { x: 0, z: 0 },
    floorY = 0,
    rng: () => number = Math.random,
    nowMs = Date.now(),
  ) {
    this.profile = profile;
    syncUnlocksForLevel(this.profile);
    this.moods = createInitialMoods();
    this.rng = rng;

    this.hide = createHideState();
    this.flight = createFlightState();
    this.gimmick = createSpeciesGimmickState();
    this.tug = createTugState();
    this.winter = createWinterState();
    this.playdate = createPlaydateState();
    this.core = createCoreInteractionState(this.rng);
    this.nav = createNavState(nestPos.x, nestPos.z);
    this.bond = createBondRuntimeState();
    this.mind = createMindRuntimeState(profile.speciesId);

    this.ctx = {
      profile: this.profile,
      moods: this.moods,
      state: profile.hatched ? 'HAPPY_HOP' : 'EGG_IDLE',
      x: nestPos.x,
      y: floorY,
      z: nestPos.z,
      yaw: 0,
      pitch: 0,
      roll: 0,
      stateTimer: 0,
      nextActionDelay: 2.5,
      clipNonce: 0,
      pendingEvents: [],
      rng: this.rng,
      hide: this.hide,
      flight: this.flight,
      gimmick: this.gimmick,
      tug: this.tug,
      winter: this.winter,
      playdate: this.playdate,
      core: this.core,
      nav: this.nav,
      bond: this.bond,
      mind: this.mind,
      isHatchedAndReady: () => this.isHatchedAndReady(),
      isFlyingSpecies: () => this.isFlyingSpecies(),
      isRex: () => this.isRex(),
      isTriceratops: () => this.isTriceratops(),
      isBrachiosaurus: () => this.isBrachiosaurus(),
      isFlyingState: () => this.isFlyingState(),
      isMidJump: () => this.isMidJump(),
      canEnterStimulus: (priority, opts) => this.canEnterStimulus(priority, opts),
      isCalmRoam: () => this.isCalmRoam(),
      isCalmForPlaydate: () => this.isCalmForPlaydate(),
      isCalmForPairChemistry: () => this.isCalmForPairChemistry(),
      celebrateHop: (awardBond) => this.celebrateHop(awardBond),
      performTrick: (trickId, awardXp) => this.performTrick(trickId, awardXp),
      dropBallHere: () => this.dropBallHere(),
      beginPhasedEating: (treatType, treatId, wasHeld, isFavHerb) =>
        this.beginPhasedEating(treatType, treatId, wasHeld, isFavHerb),
      triggerSurpriseEmote: (emoteOverride, distToPlayer) =>
        this.triggerSurpriseEmote(emoteOverride, distToPlayer),
      triggerPeekabooPounceOut: (area) => this.triggerPeekabooPounceOut(area),
      peekOverTableOrCouch: (area, playerPos, surfaceId) =>
        this.peekOverTableOrCouch(area, playerPos, surfaceId),
      commandHighRoost: (area, preferredRoostId, desiredSpot) =>
        this.commandHighRoost(area, preferredRoostId, desiredSpot),
      commandWallCling: (area, preferredSpot) => this.commandWallCling(area, preferredSpot),
      applyPetting: (zone, dt, strokeTravelM, touchPos) =>
        this.applyPetting(zone, dt, strokeTravelM, touchPos),
      updateSlowPetLullaby: (dt, strokeTravelM) => this.updateSlowPetLullaby(dt, strokeTravelM),
      notifyTugRexTumbleWin: () => this.notifyTugRexTumbleWin(),
    };

    if (profile.hatched) {
      this.ctx.pendingEvents.push({ type: 'happy_hop' });
      this.ctx.pendingEvents.push({ type: 'chirp', energy: 0.9 });
      if (isReturningAfterBreak(profile, nowMs)) {
        this.ctx.pendingEvents.push({ type: 'welcome_back' });
        if (isGiftBringerUnlocked(profile.bondLevel)) {
          this.core.pendingWelcomeGift = true;
          this.core.welcomeGiftKind = pickWelcomeGiftKind(this.ctx);
        }
      }
      const nowDate = new Date(nowMs);
      const v3Sync = syncBondV3CalendarAndOfflineRefill(this.profile.bondV3, nowDate, true);
      if (v3Sync.reunionAdded > 0 || (v3Sync.isNewDay && this.profile.bondV3.reunionBank > 0)) {
        this.ctx.pendingEvents.push({
          type: 'reunion_spark_ready',
          reunionBank: this.profile.bondV3.reunionBank,
          daysAway: Math.max(2, v3Sync.daysAway),
        });
      }
      const visit = recordDailyVisit(this.profile, nowDate);
      if (visit.awardBonus) {
        this.ctx.pendingEvents.push({
          type: 'daily_visit_bonus',
          visitDays: visit.visitDays,
          bonusXp: v3Sync.reunionAdded,
          reunionBank: this.profile.bondV3.reunionBank,
        });
      }
    }
  }

  /** Inform PetBrain whether Playdate Mode is currently active (for Desire Bubble category selection). */
  public setPlaydateActiveHint(active: boolean): void {
    this.bond.playdateActiveHint = active;
  }

  /** Lazy calendar-day & offline charge sync (call on tab visibility resume). */
  public syncCalendarNow(now = new Date()): void {
    if (!this.profile.hatched) return;
    const sync = syncBondV3CalendarAndOfflineRefill(this.profile.bondV3, now, true);
    if (sync.reunionAdded > 0) {
      this.ctx.pendingEvents.push({
        type: 'reunion_spark_ready',
        reunionBank: this.profile.bondV3.reunionBank,
        daysAway: sync.daysAway,
      });
    }
  }

  /** Called when player equips a wearable — triggers proud twirl + Bonding v3 `wearable` bout (15m recharge). */
  public notifyWearableEquipped(): void {
    if (!this.isHatchedAndReady()) return;
    grantBond(this.ctx, 12, 'wearable');
    if (this.isCalmRoam() || this.ctx.state === 'HAND_PERCHED') {
      this.ctx.clipNonce += 1;
      this.ctx.state = 'HAPPY_HOP';
      this.ctx.stateTimer = 0;
      this.ctx.pendingEvents.push({ type: 'happy_hop' });
      this.ctx.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    }
  }

  public setNestPosition(x: number, y: number, z: number): void {
    this.nav.nestX = x;
    this.nav.nestZ = z;
    this.ctx.x = x;
    this.ctx.y = y;
    this.ctx.z = z;
    this.nav.currentSurfaceId = null;
    this.nav.hopIsNestTransition = false;
    this.nav.pathQueue = [];
    this.nav.pendingHopTarget = null;
    resetStuckTracker(this.ctx);
  }

  /**
   * Updates only the home nest anchor coordinates (e.g. when a WebXR `XRAnchor` compensates
   * for subtle SLAM tracking drift) without teleporting an active roaming/perched dino.
   */
  public updateNestAnchor(x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    this.nav.nestX = x;
    this.nav.nestZ = z;
    if (this.ctx.state === 'EGG_IDLE') {
      this.ctx.x = x;
      this.ctx.y = y;
      this.ctx.z = z;
    }
  }

  public tapEgg(): boolean {
    if (this.ctx.state !== 'EGG_IDLE') return false;
    const cfg = getSpeciesConfig(this.profile.speciesId);
    this.core.eggTaps += 1;
    const progress = Math.min(1, this.core.eggTaps / cfg.eggTapsToHatch);
    this.ctx.pendingEvents.push({
      type: 'egg_tap',
      progress,
      taps: this.core.eggTaps,
      required: cfg.eggTapsToHatch,
    });

    if (this.core.eggTaps >= cfg.eggTapsToHatch) {
      this.ctx.state = 'EGG_HATCHING';
      this.ctx.stateTimer = 0;
      this.profile.hatched = true;
      recordDailyVisit(this.profile);
      syncBondV3CalendarAndOfflineRefill(this.profile.bondV3, new Date(), true);
      completeBondMilestone(this.profile, 'first_hello');
      grantBond(this.ctx, 25, 'hatch', { bypassModifiers: true });
      this.ctx.pendingEvents.push({ type: 'egg_hatch' });
      return true;
    }
    return false;
  }

  /**
   * Complete, field-leak-proof reset back to an unhatched egg.
   * Resets every pre-allocated transient state bag in-place so the runtime state matches
   * a freshly constructed unhatched `PetBrain`.
   */
  public resetToEgg(nestPos: Vec2, floorY: number): void {
    this.profile.hatched = false;
    Object.assign(this.moods, createInitialMoods());
    this.ctx.state = 'EGG_IDLE';
    this.ctx.x = nestPos.x;
    this.ctx.y = floorY;
    this.ctx.z = nestPos.z;
    this.ctx.yaw = 0;
    this.ctx.pitch = 0;
    this.ctx.roll = 0;
    this.ctx.stateTimer = 0;
    this.ctx.nextActionDelay = 2.5;
    this.ctx.clipNonce = 0;
    this.ctx.pendingEvents.length = 0;
    this.lookAtScratch.x = 0;
    this.lookAtScratch.y = 0;
    this.lookAtScratch.z = 0;

    resetHideState(this.hide);
    resetFlightState(this.flight);
    resetSpeciesGimmickState(this.gimmick);
    resetTugState(this.tug);
    resetWinterState(this.winter);
    resetPlaydateState(this.playdate);
    resetCoreInteractionState(this.core, this.rng);
    resetNavState(this.nav, nestPos.x, nestPos.z);
    resetBondRuntimeState(this.bond);
    resetMindRuntimeState(this.mind, this.profile.speciesId);
  }

  // ============================================================================
  // State & Species Predicates
  // ============================================================================

  public isHatchedAndReady(): boolean {
    return this.ctx.state !== 'EGG_IDLE' && this.ctx.state !== 'EGG_HATCHING';
  }

  public isFlyingSpecies(): boolean {
    return getSpeciesConfig(this.profile.speciesId).locomotionMode === 'flying';
  }

  public isRex(): boolean {
    return this.profile.speciesId === 'rex_baby';
  }

  public isTriceratops(): boolean {
    return this.profile.speciesId === 'trike_baby';
  }

  public isBrachiosaurus(): boolean {
    return this.profile.speciesId === 'brachio_baby';
  }

  public isFlyingState(): boolean {
    return isFlyingStateForBrain(this.ctx);
  }

  public isMidJump(): boolean {
    return this.ctx.state === 'HOP_UP' || this.ctx.state === 'HOP_DOWN';
  }

  public isUnderTableState(): boolean {
    return (
      this.ctx.state === 'UNDER_HIDE' ||
      this.ctx.state === 'UNDER_PEEK' ||
      this.ctx.state === 'HIDE_POUNCE_OUT' ||
      (this.ctx.state === 'HIDE_APPROACH' && this.hide.approachPhase === 'duck_under')
    );
  }

  public canEnterStimulus(priority: BrainStimulusPriority, opts?: { allowFromHandPerch?: boolean }): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (opts?.allowFromHandPerch && this.ctx.state === 'HAND_PERCHED') return true;
    const tier = BRAIN_STATE_PRIORITY[this.ctx.state];
    switch (priority) {
      case 'ambient':
        return tier === 'calm';
      case 'play_toy':
      case 'player_direct':
        return tier === 'calm' || tier === 'light_social';
      case 'treat':
      case 'group_event':
        return tier === 'calm' || tier === 'light_social' || tier === 'active_gimmick';
      case 'bedtime':
        return true;
    }
  }

  public clearGimmick(id: GimmickId): void {
    clearGimmickInBrain(this.ctx, id);
  }

  // --- Flight & Falconry Public API ---

  public setHandPerchStimulus(perch: HandPerchStimulus | null): void {
    const side: HandPerchSide = perch?.side ?? 'right';
    if (side === 'left') {
      setHandPerchOffers(this.ctx, perch, null);
    } else {
      setHandPerchOffers(this.ctx, null, perch);
    }
  }

  public setHandPerchOffers(left: HandPerchStimulus | null, right: HandPerchStimulus | null): void {
    setHandPerchOffers(this.ctx, left, right);
  }

  public setThermalStimulus(thermal: ThermalStimulus | null): void {
    setThermalStimulus(this.ctx, thermal);
  }

  public triggerClapRecall(area: RoomPlayArea, playerPos: Vec2, playerEyeY?: number): boolean {
    return triggerClapRecall(this.ctx, area, playerPos, playerEyeY);
  }

  public commandTakeoff(area: RoomPlayArea): boolean {
    return commandTakeoff(this.ctx, area);
  }

  public commandHighRoost(area: RoomPlayArea, preferredRoostId?: string, desiredSpot?: Vec2): boolean {
    return commandHighRoost(this.ctx, area, preferredRoostId, desiredSpot);
  }

  public commandWallCling(area: RoomPlayArea, preferredSpot?: WallClingSpot): boolean {
    return commandWallCling(this.ctx, area, preferredSpot);
  }

  public setHoopStimuli(hoops: readonly HoopStimulus[]): void {
    setHoopStimuli(this.ctx, hoops);
  }

  public setTreasureStimulus(treasure: TreasureStimulus | null): void {
    setTreasureStimulus(this.ctx, treasure);
  }

  // --- Species-Exclusive Gimmicks Public API ---

  public triggerGroomPreen(zone?: GroomZone): boolean {
    return triggerGroomPreen(this.ctx, zone);
  }

  public peekOverTableOrCouch(area: RoomPlayArea, playerPos: Vec2, surfaceId?: string): boolean {
    return peekOverTableOrCouch(this.ctx, area, playerPos, surfaceId);
  }

  public setFlowerRingStimulus(ring: FlowerRingStimulus | null): void {
    setFlowerRingStimulus(this.ctx, ring);
  }

  public triggerNeckHug(): boolean {
    return triggerNeckHug(this.ctx);
  }

  public triggerStompDance(): boolean {
    return triggerStompDance(this.ctx);
  }

  public setSparOfferStimulus(offer: SparOfferStimulus | null): void {
    setSparOfferStimulus(this.ctx, offer);
  }

  public triggerPlaySpar(
    targetX: number,
    targetY: number,
    targetZ: number,
    side: HandPerchSide = 'right',
  ): boolean {
    return triggerPlaySpar(this.ctx, targetX, targetY, targetZ, side);
  }

  public setMelonStimulus(melon: MelonStimulus | null): void {
    setMelonStimulus(this.ctx, melon);
  }

  public notifyMelonStrike(pinsKnocked: number, x: number, y: number, z: number): void {
    notifyMelonStrike(this.ctx, pinsKnocked, x, y, z);
  }

  public setTugRopeStimulus(rope: TugRopeStimulus | null): void {
    setTugRopeStimulus(this.ctx, rope);
  }

  public notifyTugPlayerPopWin(): void {
    notifyTugPlayerPopWin(this.ctx);
  }

  public notifyTugRexTumbleWin(): void {
    notifyTugRexTumbleWin(this.ctx);
  }

  public startBuddyTug(partnerX: number, partnerZ: number, durationSec = 4.2): boolean {
    return startBuddyTug(this.ctx, partnerX, partnerZ, durationSec);
  }

  public stopTugCleanly(): void {
    clearGimmickInBrain(this.ctx, 'tug_rope');
  }

  // ============================================================================
  // Winter Snowball & Snowman Public API
  // ============================================================================

  public setSnowStimuli(
    snowball: SnowballStimulus | null,
    snowman: SnowmanStimulus | null,
    bomberTarget: Vec2 | null = null,
  ): void {
    setSnowStimuli(this.ctx, snowball, snowman, bomberTarget);
  }

  public onSnowballDirectHit(snowballId: number, highAirborne: boolean): void {
    onSnowballDirectHit(this.ctx, snowballId, highAirborne);
  }

  public onSnowBuddySplash(): void {
    onSnowBuddySplash(this.ctx);
  }

  // ============================================================================
  // Core Care, Toys, Nest, Tricks & Bubbles Public API
  // ============================================================================

  public applyPetting(zone: PetZone, dt: number, strokeTravelM = 0, touchPos?: Readonly<WorldPoint3>): void {
    applyPetting(this.ctx, zone, dt, strokeTravelM, touchPos);
  }

  public registerQuickPat(zone: PetZone = 'head'): boolean {
    return registerQuickPat(this.ctx, zone);
  }

  public setTreatStimulus(treat: TreatStimulus | null): void {
    setTreatStimulus(this.ctx, treat);
  }

  public setBallStimulus(ball: BallStimulus | null): void {
    setBallStimulus(this.ctx, ball);
  }

  public setFireflyStimulus(firefly: FireflyStimulus | null): void {
    setFireflyStimulus(this.ctx, firefly);
  }

  public hopToSurface(area: RoomPlayArea, surfaceId: string, desiredLanding?: Vec2): boolean {
    return hopToSurface(this.ctx, area, surfaceId, desiredLanding);
  }

  public hopDownToFloor(area: RoomPlayArea, onLanded?: () => void): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.nav.currentSurfaceId === null) {
      onLanded?.();
      return false;
    }
    initiateHopDown(this.ctx, area, onLanded ?? null);
    return true;
  }

  public isInsideNestBed(area?: RoomPlayArea | null): boolean {
    return isInsideNestBed(this.ctx, area);
  }

  public isHeadingToSleep(): boolean {
    return (
      this.ctx.state === 'SLEEPING' || this.core.wantNap || this.playdate.delayedReaction?.kind === 'yawn_nap'
    );
  }

  public toggleNap(area?: RoomPlayArea): void {
    toggleNap(this.ctx, area);
  }

  public sootheSleepingInNest(): boolean {
    if (!this.isHatchedAndReady() || this.ctx.state !== 'SLEEPING') return false;
    this.bond.restPresenceSec += 2.2;
    this.moods.affection = Math.min(1, this.moods.affection + 0.16);
    this.bond.moodThoughtCooldowns.affectionate = Math.max(this.bond.moodThoughtCooldowns.affectionate, 60);
    this.ctx.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
    this.ctx.pendingEvents.push({ type: 'sleep_zzz' });
    return true;
  }

  public showStampHintBubble(pillar: BondPillar): ThoughtBubbleKind | null {
    return showStampHintBubble(this.ctx, pillar);
  }

  public triggerMenuAnticipation(tool: string): void {
    if (!this.isHatchedAndReady()) return;
    if (this.ctx.state === 'SLEEPING') return;
    this.core.menuAnticipationTimer = 0.85;
    this.ctx.pendingEvents.push({ type: 'menu_anticipation', tool });
    if (this.isCalmRoam() || this.ctx.state === 'HAND_PERCHED') {
      this.ctx.pendingEvents.push({ type: 'chirp', energy: 0.76 });
    }
  }

  public setHeldToyLookTarget(target: WorldPoint3 | null): void {
    if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.y) || !Number.isFinite(target.z)) {
      this.core.heldToyLookTarget = null;
      return;
    }
    if (!this.core.heldToyLookTarget) {
      this.core.heldToyLookTarget = { x: target.x, y: target.y, z: target.z };
    } else {
      this.core.heldToyLookTarget.x = target.x;
      this.core.heldToyLookTarget.y = target.y;
      this.core.heldToyLookTarget.z = target.z;
    }
  }

  public reactToNestInteraction(
    kind: 'bloom' | 'melody' | 'pond_peek' | 'blossom_sneeze',
    area?: RoomPlayArea,
  ): void {
    reactToNestInteraction(this.ctx, kind, area);
  }
  public hideUnderTable(area: RoomPlayArea, playerPos: Vec2, hideoutId?: string): boolean {
    return hideUnderTable(this.ctx, area, playerPos, hideoutId);
  }
  public triggerPeekabooPounceOut(area?: RoomPlayArea): boolean {
    return triggerPeekabooPounceOut(this.ctx, area);
  }
  public beckonTo(area: RoomPlayArea, targetX: number, targetZ: number, targetY?: number): void {
    beckonTo(this.ctx, area, targetX, targetZ, targetY);
  }
  public celebrateHop(awardBond = true): void {
    celebrateHop(this.ctx, awardBond);
  }
  public performTrick(trickId: TrickId, awardXp = true): boolean {
    return performTrick(this.ctx, trickId, awardXp);
  }
  public triggerSurpriseEmote(emoteOverride?: SurpriseEmoteId, distToPlayer = 1.6): boolean {
    return triggerSurpriseEmote(this.ctx, emoteOverride, distToPlayer);
  }
  public getSurpriseCooldownRemaining(): number {
    return this.core.surpriseCooldown;
  }
  public triggerWelcomeGift(area?: RoomPlayArea, playerPos?: Vec2): boolean {
    return triggerWelcomeGift(this.ctx, area, playerPos);
  }
  public setXylophoneStimulus(xylo: XylophoneStimulus | null): void {
    setXylophoneStimulus(this.ctx, xylo);
  }
  public setBasketToyStimulus(stim: import('./types.ts').BasketToyStimulus | null): void {
    setBasketToyStimulus(this.ctx, stim);
  }
  public triggerJackBoxStartle(boxX: number, boxZ: number): boolean {
    return triggerJackBoxStartle(this.ctx, boxX, boxZ);
  }
  public inviteToXylophone(xylo: XylophoneStimulus, area: RoomPlayArea): boolean {
    return inviteToXylophone(this.ctx, xylo, area);
  }
  public tryCompleteHighFive(worldPoint?: WorldPoint3): boolean {
    return tryCompleteHighFive(this.ctx, worldPoint);
  }

  public isAwaitingHighFive(): boolean {
    return (
      this.ctx.state === 'TRICK' &&
      this.core.activeTrick === 'trick_highfive' &&
      !this.core.highFiveConnectedThisTrick
    );
  }

  public cycleAndPerformTrick(): TrickId | null {
    const unlocked = this.profile.unlockedTricks as TrickId[];
    if (unlocked.length === 0) {
      this.celebrateHop();
      return null;
    }
    const pick = unlocked[this.core.trickCycleIdx % unlocked.length];
    this.core.trickCycleIdx = (this.core.trickCycleIdx + 1) % unlocked.length;
    this.performTrick(pick);
    return pick;
  }

  public dropBallHere(): void {
    dropBallHere(this.ctx);
  }

  public beginPhasedEating(
    treatType: TreatType,
    treatId: number | undefined,
    wasHeld: boolean,
    isFavHerb: boolean,
  ): void {
    beginPhasedEating(this.ctx, treatType, treatId, wasHeld, isFavHerb);
  }

  public drainEvents(): BrainEvent[] {
    if (this.ctx.pendingEvents.length === 0) return EMPTY_EVENTS;
    const out = this.ctx.pendingEvents;
    this.ctx.pendingEvents = [];
    return out;
  }

  public isBallDropCoolingDown(): boolean {
    return this.core.ballDropCooldown > 0;
  }

  public canStartBubbleChase(): boolean {
    return this.nav.bubbleGiveUpCooldown <= 0 && this.canEnterStimulus('ambient');
  }

  public canTrackOrChaseBubble(): boolean {
    return this.ctx.state === 'BUBBLE_CHASE' || this.canStartBubbleChase();
  }

  public setBubbleStimulus(target: BubbleTarget | null): void {
    setBubbleStimulus(this.ctx, target);
  }

  private isCalmRoam(): boolean {
    const st = this.ctx.state;
    return st === 'IDLE' || st === 'WANDER' || st === 'AUTONOMOUS_BEAT';
  }

  // Multi-Dino Playdate Public API
  public isInCoordinatedPlaydateState(): boolean {
    return STATE_SPECS[this.ctx.state].tier === 'coordinated_playdate';
  }

  public isCalmForPlaydate(): boolean {
    const st = this.ctx.state;
    return (
      this.isHatchedAndReady() &&
      (this.isCalmRoam() || st === 'HIGH_ROOSTED' || st === 'BUDDY_CHEER' || st === 'BUDDY_PARADE')
    );
  }

  public isCalmForPairChemistry(): boolean {
    return this.isHatchedAndReady() && (this.isCalmRoam() || this.ctx.state === 'HIGH_ROOSTED');
  }

  public setNapOffset(offsetX: number, offsetZ: number): void {
    this.playdate.napOffsetX = offsetX;
    this.playdate.napOffsetZ = offsetZ;
  }

  public startBuddyGreet(
    partnerId: SpeciesId,
    partnerX: number,
    partnerZ: number,
    durationSec = 1.88,
    awardXp = true,
    partnerY?: number,
  ): boolean {
    return startBuddyGreet(this.ctx, partnerId, partnerX, partnerZ, durationSec, awardXp, partnerY);
  }

  public startBuddyPlay(targetX: number, targetZ: number, area: RoomPlayArea, durationSec = 2.8): boolean {
    return startBuddyPlay(this.ctx, targetX, targetZ, area, durationSec);
  }

  public startBuddySpar(
    partnerId: SpeciesId,
    partnerX: number,
    partnerZ: number,
    area: RoomPlayArea,
  ): boolean {
    return startBuddySpar(this.ctx, partnerId, partnerX, partnerZ, area);
  }

  public startBuddyFlyby(
    partnerId: SpeciesId,
    overX: number,
    overZ: number,
    exitX: number,
    exitZ: number,
    area: RoomPlayArea,
  ): boolean {
    return startBuddyFlyby(this.ctx, partnerId, overX, overZ, exitX, exitZ, area);
  }

  public startBuddyShadowChase(
    partnerId: SpeciesId,
    targetX: number,
    targetZ: number,
    targetY: number,
    area: RoomPlayArea,
    durationSec = 3.2,
  ): boolean {
    return startBuddyShadowChase(this.ctx, partnerId, targetX, targetZ, targetY, area, durationSec);
  }

  public updateBuddyLookTarget(x: number, y: number, z: number): void {
    if (this.playdate.lookTarget) {
      this.playdate.lookTarget.x = x;
      this.playdate.lookTarget.y = y;
      this.playdate.lookTarget.z = z;
    } else {
      this.playdate.lookTarget = { x, y, z };
    }
  }

  public startBuddyCheer(
    targetX: number,
    targetZ: number,
    durationSec = 4.2,
    partnerId?: SpeciesId,
  ): boolean {
    return startBuddyCheer(this.ctx, targetX, targetZ, durationSec, partnerId);
  }

  public startBuddyParade(targetX: number, targetZ: number, area: RoomPlayArea, durationSec = 4.5): boolean {
    return startBuddyParade(this.ctx, targetX, targetZ, area, durationSec);
  }

  public updateBuddyParadeTarget(targetX: number, targetZ: number, area: RoomPlayArea): void {
    updateBuddyParadeTarget(this.ctx, targetX, targetZ, area);
  }

  public startBuddyGatherPose(
    slotX: number,
    slotY: number,
    slotZ: number,
    faceX: number,
    faceZ: number,
    area: RoomPlayArea,
    holdDurationSec = 6.5,
  ): boolean {
    return startBuddyGatherPose(this.ctx, slotX, slotY, slotZ, faceX, faceZ, area, holdDurationSec);
  }

  public isGatherPoseArrived(): boolean {
    return this.ctx.state === 'BUDDY_GATHER_POSE' && this.playdate.gatherArrived;
  }

  public isHeadingToGatherPose(): boolean {
    return (
      this.ctx.state === 'BUDDY_GATHER_POSE' ||
      (this.ctx.state === 'TAKEOFF' && this.flight.takeoffNextState === 'BUDDY_GATHER_POSE')
    );
  }

  public triggerGatherPoseWave(emote: 'photo_pose' | 'happy_dance' | 'curious_tilt', delaySec = 0): boolean {
    return triggerGatherPoseWave(this.ctx, emote, delaySec);
  }

  public updateSlowPetLullaby(dt: number, strokeTravelM: number): void {
    updateSlowPetLullaby(this.ctx, dt, strokeTravelM);
  }

  public startBuddyPass(receiverId: SpeciesId, targetX: number, targetZ: number): boolean {
    return startBuddyPass(this.ctx, receiverId, targetX, targetZ);
  }

  public startBuddyCuddleJoin(
    partnerId: SpeciesId,
    slotX: number,
    slotZ: number,
    lookX: number,
    lookZ: number,
    area: RoomPlayArea,
    durationSec = 4.6,
  ): boolean {
    return startBuddyCuddleJoin(this.ctx, partnerId, slotX, slotZ, lookX, lookZ, area, durationSec);
  }

  public startBuddyBandJam(
    slotX: number,
    slotY: number,
    slotZ: number,
    faceX: number,
    faceZ: number,
    area: RoomPlayArea,
    durationSec = 12.0,
  ): boolean {
    return startBuddyBandJam(this.ctx, slotX, slotY, slotZ, faceX, faceZ, area, durationSec);
  }

  public triggerBandBeat(beatIndex: number, isSolo = false): boolean {
    return triggerBandBeat(this.ctx, beatIndex, isSolo);
  }

  public stopBuddyBandJam(): void {
    stopBuddyBandJam(this.ctx);
  }

  public startBuddySkyBoop(
    partnerId: SpeciesId,
    targetX: number,
    targetY: number,
    targetZ: number,
    area: RoomPlayArea,
  ): boolean {
    return startBuddySkyBoop(this.ctx, partnerId, targetX, targetY, targetZ, area);
  }

  public triggerSparPlayerHighFive(playerX: number, playerZ: number): boolean {
    return triggerSparPlayerHighFive(this.ctx, playerX, playerZ);
  }

  public triggerFlybyTurboBoost(): boolean {
    return triggerFlybyTurboBoost(this.ctx);
  }

  public startBuddyFarewell(playerX: number, playerZ: number, durationSec = 0.85): void {
    startBuddyFarewell(this.ctx, playerX, playerZ, durationSec);
  }

  public queueDelayedReaction(
    kind: 'yawn' | 'yawn_nap' | 'pepper_startle' | 'copycat_trick' | 'buddy_highfive',
    delaySec: number,
    opts?: { trick?: TrickId; partnerId?: SpeciesId; targetX?: number; targetZ?: number },
  ): boolean {
    return queueDelayedReaction(this.ctx, kind, delaySec, opts);
  }

  public triggerChorusEmote(trickId: TrickId, delaySec = 0): boolean {
    return triggerChorusEmote(this.ctx, trickId, delaySec);
  }

  public triggerBuddyHighFive(
    partnerId: SpeciesId,
    partnerX: number,
    partnerZ: number,
    delaySec = 0,
  ): boolean {
    return triggerBuddyHighFive(this.ctx, partnerId, partnerX, partnerZ, delaySec);
  }

  public awardBuddyBonus(amount = 5, triggerHop = true): void {
    awardBuddyBonus(this.ctx, amount, triggerHop);
  }

  public nudgeFloorPosition(dx: number, dz: number, area: RoomPlayArea): void {
    applyPeerDisplacement(this.ctx, dx, dz, 0, area, false);
  }
  public isLandingToHand(): boolean {
    return this.ctx.state === 'LANDING' && this.flight.landToHand;
  }
  public applyPeerDisplacement(dx: number, dz: number, dy: number, area: RoomPlayArea, force = false): void {
    applyPeerDisplacement(this.ctx, dx, dz, dy, area, force);
  }
  public receiveBodyContact(signal: Readonly<BodyContactSignal>): void {
    receiveBodyContact(this.ctx, signal);
  }

  // ============================================================================
  // Main Tick Update (Frame Inputs + Zero-GC Prelude + Exhaustive STATE_SPECS Dispatch)
  // ============================================================================

  private applyFrameInputs(inputs: BrainFrameInputs): void {
    this.bond.playdateActiveHint = inputs.playdateActive;
    if (inputs.peers !== undefined) this.nav.peerNav.peers = inputs.peers;
    syncMindEnvironment(this.ctx, inputs.mindEnv);
    this.setHeldToyLookTarget(inputs.heldToyLookTarget);

    // Apply in deterministic priority order: treat -> player_direct -> play_toy -> ambient
    setTreatStimulus(this.ctx, inputs.treat);
    if (inputs.leftHandPerch !== undefined || inputs.rightHandPerch !== undefined) {
      setHandPerchOffers(this.ctx, inputs.leftHandPerch ?? null, inputs.rightHandPerch ?? null);
    }
    if (inputs.sparOffer !== undefined) {
      setSparOfferStimulus(this.ctx, inputs.sparOffer);
    }
    setThermalStimulus(this.ctx, inputs.thermal);
    setHoopStimuli(this.ctx, inputs.hoops);
    setTreasureStimulus(this.ctx, inputs.treasure);
    setBallStimulus(this.ctx, inputs.ball);
    setFireflyStimulus(this.ctx, inputs.firefly);
    setMelonStimulus(this.ctx, inputs.melon);
    setFlowerRingStimulus(this.ctx, inputs.flowerRing);
    setTugRopeStimulus(this.ctx, inputs.tugRope);
    if (inputs.winterActive) {
      setSnowStimuli(this.ctx, inputs.snowball, inputs.snowman, inputs.snowBomberTarget);
    }
    setXylophoneStimulus(this.ctx, inputs.xylophone);
    setBasketToyStimulus(this.ctx, inputs.basketToy ?? null);
    setBubbleStimulus(this.ctx, inputs.bubble);
  }

  public update(dtRaw: number, area: RoomPlayArea, playerPosOrInputs?: Vec2 | BrainFrameInputs): void {
    const dt = Number.isFinite(dtRaw) ? Math.min(Math.max(dtRaw, 0), 0.05) : 0;
    if (!isValidArea(area)) {
      sanitizePose(this.ctx, null);
      return;
    }

    let rawPlayerPos: Vec2 | undefined;
    if (playerPosOrInputs) {
      if (isBrainFrameInputs(playerPosOrInputs)) {
        rawPlayerPos = playerPosOrInputs.playerPos;
        this.applyFrameInputs(playerPosOrInputs);
      } else {
        rawPlayerPos = playerPosOrInputs;
      }
    }

    let safePlayerPos: Vec2;
    if (rawPlayerPos && Number.isFinite(rawPlayerPos.x) && Number.isFinite(rawPlayerPos.z)) {
      safePlayerPos = rawPlayerPos;
    } else {
      FALLBACK_PLAYER_POS.x = area.centerX;
      FALLBACK_PLAYER_POS.z = area.centerZ + 1.2;
      safePlayerPos = FALLBACK_PLAYER_POS;
    }
    const cfg = getSpeciesConfig(this.profile.speciesId);
    sanitizePose(this.ctx, area);

    if (this.ctx.state !== this.nav.lastTrackedState) {
      resetStuckTracker(this.ctx);
    }

    // Gentle continuous self-extrication if a live room scan overlaps the dino's floor spot
    if (
      this.isHatchedAndReady() &&
      !this.isMidJump() &&
      !this.isFlyingState() &&
      !this.flight.perchedOnHand &&
      this.nav.currentSurfaceId === null &&
      this.flight.currentRoostId === null &&
      !this.isUnderTableState() &&
      this.ctx.state !== 'HIGH_ROOSTED' &&
      this.ctx.state !== 'WALL_CLINGING'
    ) {
      if (!isPointWalkable(area, this.ctx.x, this.ctx.z, true)) {
        const freed = clampToPlayArea(area, this.ctx.x, this.ctx.z);
        const exDx = freed.x - this.ctx.x;
        const exDz = freed.z - this.ctx.z;
        const exDist = Math.hypot(exDx, exDz);
        if (exDist > 1e-4) {
          const slideStep = Math.min(exDist, Math.min(0.035, 0.95 * dt));
          this.ctx.x += (exDx / exDist) * slideStep;
          this.ctx.z += (exDz / exDist) * slideStep;
        } else {
          const clr = getObstacleClearanceAndNormal(area, this.ctx.x, this.ctx.z, this.nav.clrScratch);
          if (clr.nx !== 0 || clr.nz !== 0) {
            const slideStep = Math.min(0.035, 0.95 * dt);
            this.ctx.x += clr.nx * slideStep;
            this.ctx.z += clr.nz * slideStep;
          }
        }
      } else if (area.nestZone && isPointInNestZone(area.nestZone, this.ctx.x, this.ctx.z, -0.02)) {
        const restingInBed =
          this.ctx.state === 'SLEEPING' ||
          this.ctx.state === 'PETTED' ||
          this.ctx.state === 'TICKLED' ||
          this.ctx.state === 'TRICK' ||
          this.ctx.state === 'SURPRISE_EMOTE' ||
          this.ctx.state === 'HAPPY_HOP' ||
          this.ctx.state === 'EATING' ||
          this.ctx.state === 'SNEEZING';
        if (!restingInBed && !this.core.wantNap) {
          const resumeState = this.ctx.state;
          const resumeRun = this.nav.isRunning;
          const resumeGoal =
            this.nav.pathQueue.length > 0 ? { ...this.nav.pathQueue[this.nav.pathQueue.length - 1] } : null;
          const preferToward = resumeGoal ?? safePlayerPos;
          const shouldResume = resumeState !== 'IDLE';
          beginNestHopOut(
            this.ctx,
            area,
            preferToward,
            shouldResume
              ? () => {
                  this.ctx.state = resumeState;
                  this.ctx.stateTimer = 0;
                  this.nav.isRunning = resumeRun;
                  if (resumeGoal) {
                    this.nav.pathQueue = findFloorPath(
                      area,
                      this.ctx.x,
                      this.ctx.z,
                      resumeGoal.x,
                      resumeGoal.z,
                    );
                  }
                }
              : null,
          );
          return;
        }
      }
    }

    // Re-adopt shifted elevated surface ID or hop smoothly down if removed during live room re-bake
    if (this.nav.currentSurfaceId !== null && !getHopSurfaceById(area, this.nav.currentSurfaceId)) {
      const replacement = findHopSurfaceAt(area, this.ctx.x, this.ctx.z, 0.22);
      if (replacement) {
        this.nav.currentSurfaceId = replacement.id;
      } else if (this.isHatchedAndReady() && !this.isMidJump() && !this.isFlyingState()) {
        const safeLand = clampToPlayArea(area, this.ctx.x, this.ctx.z);
        beginParabolicJump(this.ctx, area, null, safeLand, 'down');
      } else {
        this.nav.currentSurfaceId = null;
      }
    }
    if (this.flight.currentRoostId !== null) {
      const activeRoost = getHighRoostById(area, this.flight.currentRoostId);
      const validRoostPose =
        activeRoost !== null &&
        isPointOnHighRoost(activeRoost, this.ctx.x, this.ctx.z, 0.16) &&
        isRoostStationaryState(this.ctx.state);
      if (!validRoostPose && !this.isFlyingState() && !this.isMidJump()) {
        this.flight.currentRoostId = null;
        if (
          this.isFlyingSpecies() &&
          this.ctx.y > area.floorY + 0.16 &&
          (this.ctx.state === 'HIGH_ROOSTED' ||
            this.ctx.state === 'IDLE' ||
            this.ctx.state === 'WANDER' ||
            this.ctx.state === 'AUTONOMOUS_BEAT')
        ) {
          this.flight.flyWaypointsLeft = Math.max(1, this.flight.flyWaypointsLeft || 2);
          sampleFlightPointInto(this.ctx, area, this.flight.flyTarget);
          if (this.ctx.y >= area.floorY + 0.55) {
            this.ctx.state = 'FLY_PATROL';
            this.ctx.stateTimer = 0;
            this.ctx.nav.pathQueue = [];
            this.ctx.pendingEvents.push({ type: 'wing_flap', intensity: 0.85 });
          } else {
            startTakeoff(this.ctx, 'FLY_PATROL');
          }
        }
      }
    }

    this.stepCooldownsAndTimers(dt, area);
    stepMindBackground(this.ctx, dt, safePlayerPos);

    // Keep perched flying dino glued smoothly to the player's moving hand, and launch on flick or hand-drop
    const f = this.flight;
    if (f.perchedOnHand) {
      const perch = f.perchedHandSide ? f.handOffers[f.perchedHandSide] : f.activeHandPerch;
      const flickedUp = Boolean(perch && (perch.handVelY > 0.72 || perch.handSpeed > 1.25));
      const shouldLaunch = !perch || !perch.offered || flickedUp;

      if (shouldLaunch) {
        f.perchedOnHand = false;
        f.perchedHandSide = null;
        f.boomerangPending = flickedUp;
        f.handPerchCooldown = flickedUp ? 1.55 : 2.0;
        this.ctx.pendingEvents.push({ type: 'hand_perch_takeoff' });
        f.flyWaypointsLeft = flickedUp ? 1 : 2 + Math.floor(this.rng() * 3);
        sampleFlightPointInto(this.ctx, area, f.flyTarget);
        startTakeoff(this.ctx, 'FLY_PATROL');
      } else {
        const followBlend = 1 - Math.exp(-dt * 18);
        this.ctx.x += (perch.x - this.ctx.x) * followBlend;
        this.ctx.y += (perch.y - this.ctx.y) * followBlend;
        this.ctx.z += (perch.z - this.ctx.z) * followBlend;
      }
    } else if (
      !this.isMidJump() &&
      !this.isFlyingState() &&
      !f.seekingAirTreat &&
      this.ctx.state !== 'WALL_CLINGING' &&
      this.ctx.state !== 'BUBBLE_POP' &&
      this.ctx.state !== 'HIDE_POUNCE_OUT'
    ) {
      this.ctx.y = getCurrentSupportY(this.ctx, area);
    }

    if (!this.isFlyingState() && !f.seekingAirTreat && this.ctx.state !== 'WALL_CLINGING') {
      const levelBlend = 1 - Math.exp(-dt * 10);
      this.ctx.pitch += (0 - this.ctx.pitch) * levelBlend;
      this.ctx.roll += (0 - this.ctx.roll) * levelBlend;
    }

    // Dispatch current state handler via compile-time exhaustive O(1) STATE_SPECS table
    STATE_SPECS[this.ctx.state].step(this.ctx, dt, area, safePlayerPos, cfg);

    sanitizePose(this.ctx, area);
    this.nav.lastTrackedState = this.ctx.state;
  }

  private stepCooldownsAndTimers(dt: number, area: RoomPlayArea): void {
    const f = this.flight;
    const g = this.gimmick;
    const c = this.core;
    const h = this.hide;
    const n = this.nav;
    const b = this.bond;
    const p = this.playdate;

    if (f.handPerchCooldown > 0) f.handPerchCooldown = Math.max(0, f.handPerchCooldown - dt);
    if (f.shuttleCooldown > 0) f.shuttleCooldown = Math.max(0, f.shuttleCooldown - dt);
    if (g.ringCatchCooldown > 0) g.ringCatchCooldown = Math.max(0, g.ringCatchCooldown - dt);
    if (f.treasureDeliverCooldown > 0) {
      f.treasureDeliverCooldown = Math.max(0, f.treasureDeliverCooldown - dt);
    }
    if (c.xylophoneCooldown > 0) c.xylophoneCooldown = Math.max(0, c.xylophoneCooldown - dt);
    if (c.basket.cooldown > 0) c.basket.cooldown = Math.max(0, c.basket.cooldown - dt);
    if (f.hoopComboTimer > 0) {
      f.hoopComboTimer = Math.max(0, f.hoopComboTimer - dt);
      if (f.hoopComboTimer === 0) f.hoopCombo = 0;
    }

    b.bondClockSec += dt;
    if (this.profile.hatched) {
      refillCharges(this.profile.bondV3, dt);
    }
    if (b.petBoutIdleDecay > 0) {
      b.petBoutIdleDecay = Math.max(0, b.petBoutIdleDecay - dt);
      if (b.petBoutIdleDecay === 0) {
        b.petBoutSec = 0;
        b.petBoutTravelM = 0;
      }
    }
    if (b.bubbleBurstResetTimer > 0) {
      b.bubbleBurstResetTimer = Math.max(0, b.bubbleBurstResetTimer - dt);
      if (b.bubbleBurstResetTimer === 0) b.bubbleBurstPopCount = 0;
    }
    if (this.ctx.state !== 'SLEEPING') {
      b.restPresenceSec = 0;
      b.restAwardedThisNap = false;
    }

    this.ctx.stateTimer += dt;
    if (c.pounceCooldown > 0) c.pounceCooldown = Math.max(0, c.pounceCooldown - dt);
    if (h.cooldown > 0) h.cooldown = Math.max(0, h.cooldown - dt);
    if (
      c.surpriseCooldown > 0 &&
      this.profile.hatched &&
      this.ctx.state !== 'EGG_IDLE' &&
      this.ctx.state !== 'EGG_HATCHING' &&
      this.ctx.state !== 'SLEEPING' &&
      this.ctx.state !== 'SURPRISE_EMOTE'
    ) {
      c.surpriseCooldown = Math.max(0, c.surpriseCooldown - dt);
    }

    const overheadCeil = getDinoOverheadCeilingY(this.ctx, area);
    const targetCrouch = overheadCeil !== null ? 1.0 : 0.0;
    if (overheadCeil !== null) {
      h.lastOverheadCeilingY = overheadCeil;
    }
    const crouchRate = targetCrouch > h.crouchBlend ? 18.0 : 8.5;
    h.crouchBlend += (targetCrouch - h.crouchBlend) * (1 - Math.exp(-dt * crouchRate));
    if (overheadCeil === null && h.crouchBlend < 0.015) {
      h.crouchBlend = 0;
      h.lastOverheadCeilingY = null;
    }

    if (c.ballDropCooldown > 0) c.ballDropCooldown = Math.max(0, c.ballDropCooldown - dt);
    if (n.treatGiveUpCooldown > 0) n.treatGiveUpCooldown = Math.max(0, n.treatGiveUpCooldown - dt);
    if (n.fireflyGiveUpCooldown > 0) n.fireflyGiveUpCooldown = Math.max(0, n.fireflyGiveUpCooldown - dt);
    if (n.bubbleGiveUpCooldown > 0) n.bubbleGiveUpCooldown = Math.max(0, n.bubbleGiveUpCooldown - dt);
    if (g.sparCooldown > 0) g.sparCooldown = Math.max(0, g.sparCooldown - dt);
    if (g.melonNudgeCooldown > 0) g.melonNudgeCooldown = Math.max(0, g.melonNudgeCooldown - dt);
    if (this.winter.cooldown > 0) this.winter.cooldown = Math.max(0, this.winter.cooldown - dt);
    if (c.treatHoldGrace > 0) c.treatHoldGrace = Math.max(0, c.treatHoldGrace - dt);
    if (n.repathTimer > 0) n.repathTimer = Math.max(0, n.repathTimer - dt);
    if (n.recentStuckTimer > 0) {
      n.recentStuckTimer = Math.max(0, n.recentStuckTimer - dt);
      if (n.recentStuckTimer === 0) n.recentStuckSpot = null;
    }
    if (b.tummyRumbleCooldown > 0) b.tummyRumbleCooldown = Math.max(0, b.tummyRumbleCooldown - dt);
    if (b.fetchStreakTimer > 0) {
      b.fetchStreakTimer = Math.max(0, b.fetchStreakTimer - dt);
      if (b.fetchStreakTimer === 0) b.fetchStreakCount = 0;
    }
    if (b.fireflyStreakTimer > 0) {
      b.fireflyStreakTimer = Math.max(0, b.fireflyStreakTimer - dt);
      if (b.fireflyStreakTimer === 0) b.fireflyStreakCount = 0;
    }
    if (c.bubbleStreakTimer > 0) {
      c.bubbleStreakTimer = Math.max(0, c.bubbleStreakTimer - dt);
      if (c.bubbleStreakTimer === 0) c.bubbleStreakCount = 0;
    }

    if (p.chorusPendingTrick !== null) {
      p.chorusDelayTimer -= dt;
      if (p.chorusDelayTimer <= 0) {
        const queued = p.chorusPendingTrick;
        p.chorusPendingTrick = null;
        performChorusNow(this.ctx, queued);
      }
    }
    if (p.delayedReaction !== null) {
      p.delayedReaction.timer -= dt;
      if (p.delayedReaction.timer <= 0) {
        const reaction = p.delayedReaction;
        p.delayedReaction = null;
        const canReact =
          !this.isMidJump() &&
          !f.perchedOnHand &&
          (this.isCalmForPlaydate() ||
            this.ctx.state === 'BUDDY_CUDDLE_JOIN' ||
            (reaction.kind === 'yawn_nap' && this.ctx.state === 'FLY_PATROL'));
        if (canReact) {
          switch (reaction.kind) {
            case 'yawn':
              performChorusNow(this.ctx, 'yawn_stretch');
              break;
            case 'yawn_nap':
              if (this.isFlyingState()) {
                this.toggleNap(area);
              } else if (performChorusNow(this.ctx, 'yawn_stretch')) {
                c.wantNap = true;
              }
              break;
            case 'pepper_startle':
              if (reaction.targetX !== undefined && reaction.targetZ !== undefined) {
                p.targetX = reaction.targetX;
                p.targetZ = reaction.targetZ;
                const partnerY = reaction.partnerId
                  ? this.ctx.y + getSpeciesConfig(reaction.partnerId).baseHeightMeters * 0.72
                  : this.ctx.y + 0.25;
                p.lookTarget = { x: reaction.targetX, y: partnerY, z: reaction.targetZ };
              }
              if (performChorusNow(this.ctx, 'shy_peek')) {
                c.trickClipOverride = 'startle_giggle';
                c.activeTrickDuration = 1.88;
              }
              break;
            case 'copycat_trick':
              if (reaction.trick) {
                performChorusNow(this.ctx, reaction.trick);
              }
              break;
            case 'buddy_highfive':
              if (reaction.partnerId) {
                p.highFiveBuddyPartnerId = reaction.partnerId;
                p.highFiveBuddyTargetX = reaction.targetX ?? this.ctx.x;
                p.highFiveBuddyTargetZ = reaction.targetZ ?? this.ctx.z;
                p.highFiveBuddySent = false;
                performChorusNow(this.ctx, 'trick_highfive');
              }
              break;
          }
        }
      }
    }

    if (this.isHatchedAndReady()) {
      stepCozyMoods(this.moods, dt, this.ctx.state === 'SLEEPING', isActivePlayStateForBrain(this.ctx));
      updateThoughtBubble(this.ctx, dt, (area.hideouts?.length ?? 0) > 0);
    }

    if (c.fullTummyDeclineTimer > 0) c.fullTummyDeclineTimer = Math.max(0, c.fullTummyDeclineTimer - dt);
    if (c.menuAnticipationTimer > 0) c.menuAnticipationTimer = Math.max(0, c.menuAnticipationTimer - dt);
    if (this.tug.cooldown > 0) this.tug.cooldown = Math.max(0, this.tug.cooldown - dt);
    if (p.slowPetCooldown > 0) p.slowPetCooldown = Math.max(0, p.slowPetCooldown - dt);
    if (p.fastTickleCooldown > 0) p.fastTickleCooldown = Math.max(0, p.fastTickleCooldown - dt);
    const stNow = this.ctx.state;
    if (stNow !== 'PETTED' && stNow !== 'GROOMING_PREEN') p.slowPetSec = Math.max(0, p.slowPetSec - dt * 0.8);
    if (stNow !== 'TICKLED') p.fastTickleSec = Math.max(0, p.fastTickleSec - dt * 1.1);
    stepContactTimers(this.ctx, dt);
  }

  public getActiveClip(): DinoClipName {
    return getActiveClipForBrain(this.ctx);
  }

  public getSnapshot(area?: RoomPlayArea): BrainSnapshot {
    const cfg = getSpeciesConfig(this.profile.speciesId);
    const c = this.core;
    const f = this.flight;
    const g = this.gimmick;
    const t = this.tug;
    const w = this.winter;
    const p = this.playdate;
    const h = this.hide;
    const n = this.nav;
    const b = this.bond;
    const st = this.ctx.state;

    const lookAtWorldPoint = getLookAtForBrain(this.ctx, this.lookAtScratch);
    const supportY = area ? getCurrentSupportY(this.ctx, area) : 0;
    const isWallClinging = st === 'WALL_CLINGING' && f.activeWallCling !== null;
    const activeRoost = area ? getHighRoostById(area, f.currentRoostId) : null;
    const airborneHeight = this.isMidJump()
      ? Math.max(0, this.ctx.y - Math.min(n.hopStart.y, n.hopEnd.y))
      : f.perchedOnHand || isWallClinging
        ? 0
        : Math.max(0, this.ctx.y - supportY);

    const activeHideout = area ? getHideoutById(area, h.activeHideoutId) : null;
    const isUnderTable = this.isUnderTableState();
    const liveOverheadCeilingY = area ? getDinoOverheadCeilingY(this.ctx, area) : null;
    const overheadCeilingY = liveOverheadCeilingY ?? (h.crouchBlend > 0.01 ? h.lastOverheadCeilingY : null);
    const dominantMood = getDominantMood(this.moods);
    const moodIntensity = getMoodScore(this.moods, dominantMood);
    const tummyFullness01 = Math.max(0, Math.min(1, 1 - this.profile.bondV3.charges.feed / 3));
    const boutProgress01 =
      st === 'PETTED' || st === 'TICKLED' || st === 'GROOMING_PREEN'
        ? Math.min(1, b.petBoutSec / 0.75)
        : st === 'SLEEPING' && b.restPresenceSec > 0
          ? Math.min(1, b.restPresenceSec / 5.0)
          : b.bubbleBurstPopCount > 0
            ? Math.min(1, b.bubbleBurstPopCount / 3)
            : 0;
    const thoughtSource = b.activeThought ? b.thoughtSource : null;
    const thoughtBubbleIsGolden =
      b.activeThought !== null && (thoughtSource === 'desire' || thoughtSource === 'milestone');

    const s = this.snapshotScratch;
    s.state = st;
    s.clip = this.getActiveClip();
    s.clipNonce = this.ctx.clipNonce;
    s.mood = dominantMood;
    s.moodIntensity = moodIntensity;
    s.tummyFullness01 = tummyFullness01;
    s.boutProgress01 = boutProgress01;
    s.waitingForHeldTreat = c.waitingForHeldTreat;
    s.awaitingHighFive = this.isAwaitingHighFive();
    s.carryingGiftKind = st === 'GIFT_BRING' ? c.welcomeGiftKind : null;
    s.quirk = getPersonalityQuirk(this.profile.bondV3);
    s.hasReunionSpark = this.profile.bondV3.reunionBank > 0;
    s.isSlowChewing = st === 'EATING' && c.slowChewActive;
    s.eatingTreatType = st === 'EATING' ? c.eatingTreatType : null;
    s.eatingTreatId = st === 'EATING' ? c.eatingTreatId : null;
    s.eatingBiteStage = st === 'EATING' ? c.eatingBitesDone : 0;
    s.eatingGulping = st === 'EATING' && c.eatingGulpSent;
    s.fullTummyDeclineActive = c.fullTummyDeclineTimer > 0;
    s.menuAnticipationActive = c.menuAnticipationTimer > 0;
    s.x = this.ctx.x;
    s.y = this.ctx.y;
    s.z = this.ctx.z;
    s.yaw = this.ctx.yaw;
    s.pitch = this.ctx.pitch;
    s.roll = this.ctx.roll;
    s.scale = getPetScale(this.profile);
    s.eggTapProgress = Math.min(1, c.eggTaps / cfg.eggTapsToHatch);
    s.carryingBall = c.carryingBall;
    s.carryingBasketToyKind = c.basket.carryingKind;
    s.carryingTugRope = t.carryingTugRope;
    s.tugTension01 = st === 'TUG_PULL' ? (t.isBuddyPull ? 0.68 : (t.activeTugRope?.tension01 ?? 0.45)) : 0;
    s.tugLift01 = st === 'TUG_PULL' && !t.isBuddyPull ? (t.activeTugRope?.liftFactor01 ?? 0) : 0;
    s.carryingTreasure = f.carryingTreasure;
    s.carryingSnowballInTalons = w.carryingSnowballInTalons;
    s.snoutSnowVisible = w.snoutSnowVisible;
    s.hornSnowVisible = w.hornSnowVisible;
    s.neckSnowVisible = w.neckSnowVisible;
    s.stackedRingsCount = g.stackedRingsCount;
    s.currentSurfaceId = n.currentSurfaceId;
    s.airborneHeight = airborneHeight;
    s.isFlying = this.isFlyingState() || f.seekingAirTreat;
    s.isHandPerched = f.perchedOnHand;
    s.perchedHandSide = f.perchedHandSide;
    s.roostLabel = activeRoost?.label ?? (isWallClinging ? (f.activeWallCling?.label ?? 'wall') : null);
    s.isWallClinging = isWallClinging;
    s.wallNormalX = isWallClinging ? f.activeWallCling!.nx : 0;
    s.wallNormalZ = isWallClinging ? f.activeWallCling!.nz : 0;
    s.groomZone = st === 'GROOMING_PREEN' ? g.activeGroomZone : null;
    s.hoopCombo = f.hoopCombo;
    s.isUnderTable = isUnderTable;
    s.underTableCrouch = h.crouchBlend;
    s.overheadCeilingY = overheadCeilingY;
    s.hideoutLabel = activeHideout?.label ?? null;
    s.thoughtBubble = b.activeThought;
    s.thoughtBubbleIsGolden = thoughtBubbleIsGolden;
    s.thoughtBubbleSource = thoughtSource;
    s.activeDesireCategory = b.activeDesireCategory;
    s.pendingMilestone = getPendingMilestone(this.profile);
    s.activeTrick = st === 'TRICK' ? c.activeTrick : null;
    s.activeSurprise = st === 'SURPRISE_EMOTE' ? c.activeSurprise : null;
    s.sneezeInhaling =
      (st === 'SNEEZING' && !c.sneezeBlasted) ||
      (st === 'SNOW_REACT' &&
        !w.reactActionSent &&
        ((w.reactKind === 'brain_freeze' && w.reactPhase === 2) ||
          (w.reactKind === 'nose_boop' && w.reactPhase === 1)));
    s.snowReactKind = st === 'SNOW_REACT' ? w.reactKind : null;
    s.snowReactPhase = st === 'SNOW_REACT' ? w.reactPhase : 0;
    s.snowmanSmashPhase = st === 'SNOWMAN_SMASH' ? w.snowmanSmashPhase : null;
    s.xylophoneNoteNonce = c.xylophoneNoteNonce;
    s.bandBeatNonce = p.bandBeatNonce;
    const fp = f.fishInterceptPhase;
    s.fishCatchAnimScale =
      st !== 'AIR_FISH_INTERCEPT' ? 1.0 : fp === 'takeoff_surge' ? 1.38 : fp === 'bank_pursuit' ? 1.24 : 1.0;
    s.fishCatchImpactNonce = f.fishCatchImpactNonce;
    s.playFlourish = resolvePlayFlourish(this.ctx);
    s.slowPetCalm01 = Math.max(0, Math.min(1, p.slowPetSec / 2.6));
    s.buddyFarewellProgress01 =
      st === 'BUDDY_FAREWELL'
        ? Math.max(0, Math.min(1, this.ctx.stateTimer / Math.max(0.1, p.farewellDuration)))
        : 0;
    s.beatMorphMood = st === 'AUTONOMOUS_BEAT' ? this.mind.activeMorph : null;
    s.activeMindActivityId = st === 'AUTONOMOUS_BEAT' ? (this.mind.runner.activity?.id ?? null) : null;
    s.contactReaction = getActiveContactReaction(this.ctx);
    s.lookAtPlayer = lookAtWorldPoint === null && STATE_SPECS[st].lookAtPlayer;
    s.lookAtWorldPoint = lookAtWorldPoint;
    return s;
  }

  public getMindDecisionTrace(): Readonly<MindDecisionTrace> {
    return this.mind.trace;
  }
  public getActiveMindActivityId(): string | null {
    return this.ctx.state === 'AUTONOMOUS_BEAT' ? (this.mind.runner.activity?.id ?? null) : null;
  }
  public startDirectedBeatActivity(
    activity: ActivitySpec,
    interest: RoomInterest | null,
    area: RoomPlayArea,
    forcePreempt = false,
  ): boolean {
    return startDirectedBeatActivity(this.ctx, activity, interest, area, forcePreempt);
  }
  public abortDirectedBeat(): void {
    abortDirectedBeat(this.ctx);
  }
  public getActiveContagionSignal(): Readonly<ContagionSignal> | null {
    return getActiveContagionSignal(this.ctx);
  }
}
