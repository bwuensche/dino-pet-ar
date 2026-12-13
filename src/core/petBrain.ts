import { getSpeciesConfig, type SpeciesId } from './species.ts';
import type { BubbleTarget } from './bubbles.ts';
import type { SnowballStimulus, SnowmanStimulus } from './snowballs.ts';
import type { BrainStimulusPriority, GimmickId } from './gimmickCoordinator.ts';
import {
  getPersonalityQuirk,
  refillCharges,
  syncBondV3CalendarAndOfflineRefill,
  type BondPillar,
} from './bondingV3.ts';
import {
  completeBondMilestone,
  createInitialMoods,
  getDominantMood,
  getMoodScore,
  getPendingMilestone,
  getPetScale,
  isGiftBringerUnlocked,
  isReturningAfterBreak,
  recordDailyVisit,
  stepCozyMoods,
  syncUnlocksForLevel,
  type MoodScores,
  type PetProfile,
  type ThoughtBubbleKind,
  type TrickId,
} from './petState.ts';
import {
  clampToPlayArea,
  findFloorPath,
  findHopSurfaceAt,
  getHideoutById,
  getHighRoostById,
  getHopSurfaceById,
  getObstacleClearanceAndNormal,
  isPointInNestZone,
  isPointWalkable,
  type RoomPlayArea,
  type Vec2,
  type WallClingSpot,
} from './roomGraph.ts';
import { grantBond, showStampHintBubble, updateThoughtBubble } from './brain/bondAndThoughts.ts';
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
} from './brain/coreStateHandlers.ts';
import {
  commandHighRoost,
  commandTakeoff,
  commandWallCling,
  findHoopById,
  getTargetHandOffer,
  setHandPerchOffers,
  setHoopStimuli,
  setThermalStimulus,
  setTreasureStimulus,
  triggerClapRecall,
} from './brain/flightHandlers.ts';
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
} from './brain/locomotion.ts';
import {
  awardBuddyBonus,
  nudgeFloorPosition,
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
} from './brain/playdateHandlers.ts';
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
} from './brain/speciesGimmickHandlers.ts';
import { clearGimmickInBrain, getActiveClipForBrain, STATE_HANDLERS } from './brain/stateRegistry.ts';
import {
  BRAIN_STATE_PRIORITY,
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
} from './brain/types.ts';
import { onSnowballDirectHit, onSnowBuddySplash, setSnowStimuli } from './brain/winterHandlers.ts';

// Re-export all public types, constants, and pure helpers for 100% backwards-compatibility
export {
  BRAIN_STATE_PRIORITY,
  computeUnderFurnitureCrouch,
  getTreatEatingSpec,
  ONE_SHOT_STATE_DURATIONS,
  SLOW_CHEW_ANIM_SCALE,
  SURPRISE_EMOTE_CATALOG,
  SURPRISE_EMOTE_TIMING,
  type BallStimulus,
  type BondActivityCategory,
  type BrainEvent,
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
} from './brain/types.ts';

// Zero-GC fallback player position when caller passes NaN/Infinity coordinates
const FALLBACK_PLAYER_POS: Vec2 = { x: 0, z: 0 };
// Shared empty array returned by drainEvents() on steady-state frames with zero events
const EMPTY_EVENTS: BrainEvent[] = [];

export class PetBrain implements BrainContext {
  public readonly profile: PetProfile;
  public readonly moods: MoodScores;
  public state: BrainState;
  public x = 0;
  public y = 0;
  public z = 0;
  public yaw = 0;
  public pitch = 0;
  public roll = 0;

  /** @internal Shared runtime clock, timers, events & RNG for `src/core/brain/` modules */
  public stateTimer = 0;
  public nextActionDelay = 2.5;
  public clipNonce = 0;
  public pendingEvents: BrainEvent[] = [];
  public readonly rng: () => number;

  /** @internal Pre-allocated grouped transient state bags (allocated ONCE, reset in-place!) */
  public readonly hide: HideState;
  public readonly flight: FlightState;
  public readonly gimmick: SpeciesGimmickState;
  public readonly tug: TugState;
  public readonly winter: WinterState;
  public readonly playdate: PlaydateState;
  public readonly core: CoreInteractionState;
  public readonly nav: NavState;
  public readonly bond: BondRuntimeState;
  /** @internal Pre-allocated scratch point reused by `getSnapshot().lookAtWorldPoint` (zero-GC!) */
  public readonly lookAtScratch: WorldPoint3 = { x: 0, y: 0, z: 0 };

  // Backwards-compatible public property accessors backed directly by grouped state bags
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

    this.x = nestPos.x;
    this.y = floorY;
    this.z = nestPos.z;
    this.state = profile.hatched ? 'HAPPY_HOP' : 'EGG_IDLE';
    if (profile.hatched) {
      this.pendingEvents.push({ type: 'happy_hop' });
      this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
      if (isReturningAfterBreak(profile, nowMs)) {
        this.pendingEvents.push({ type: 'welcome_back' });
        if (isGiftBringerUnlocked(profile.bondLevel)) {
          this.core.pendingWelcomeGift = true;
          this.core.welcomeGiftKind = pickWelcomeGiftKind(this);
        }
      }
      const nowDate = new Date(nowMs);
      const v3Sync = syncBondV3CalendarAndOfflineRefill(this.profile.bondV3, nowDate, true);
      if (v3Sync.reunionAdded > 0 || (v3Sync.isNewDay && this.profile.bondV3.reunionBank > 0)) {
        this.pendingEvents.push({
          type: 'reunion_spark_ready',
          reunionBank: this.profile.bondV3.reunionBank,
          daysAway: Math.max(2, v3Sync.daysAway),
        });
      }
      const visit = recordDailyVisit(this.profile, nowDate);
      if (visit.awardBonus) {
        this.pendingEvents.push({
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
      this.pendingEvents.push({
        type: 'reunion_spark_ready',
        reunionBank: this.profile.bondV3.reunionBank,
        daysAway: sync.daysAway,
      });
    }
  }

  /** Called when player equips a wearable — triggers proud twirl + Bonding v3 `wearable` bout (15m recharge). */
  public notifyWearableEquipped(): void {
    if (!this.isHatchedAndReady()) return;
    grantBond(this, 12, 'wearable');
    if (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'HAND_PERCHED') {
      this.clipNonce += 1;
      this.state = 'HAPPY_HOP';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'happy_hop' });
      this.pendingEvents.push({ type: 'chirp', energy: 0.92 });
    }
  }

  public setNestPosition(x: number, y: number, z: number): void {
    this.nav.nestX = x;
    this.nav.nestZ = z;
    this.x = x;
    this.y = y;
    this.z = z;
    this.nav.currentSurfaceId = null;
    this.nav.hopIsNestTransition = false;
    this.nav.pathQueue = [];
    this.nav.pendingHopTarget = null;
    resetStuckTracker(this);
  }

  /**
   * Updates only the home nest anchor coordinates (e.g. when a WebXR `XRAnchor` compensates
   * for subtle SLAM tracking drift) without teleporting an active roaming/perched dino.
   */
  public updateNestAnchor(x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    this.nav.nestX = x;
    this.nav.nestZ = z;
    if (this.state === 'EGG_IDLE') {
      this.x = x;
      this.y = y;
      this.z = z;
    }
  }

  public tapEgg(): boolean {
    if (this.state !== 'EGG_IDLE') return false;
    const cfg = getSpeciesConfig(this.profile.speciesId);
    this.core.eggTaps += 1;
    const progress = Math.min(1, this.core.eggTaps / cfg.eggTapsToHatch);
    this.pendingEvents.push({
      type: 'egg_tap',
      progress,
      taps: this.core.eggTaps,
      required: cfg.eggTapsToHatch,
    });

    if (this.core.eggTaps >= cfg.eggTapsToHatch) {
      this.state = 'EGG_HATCHING';
      this.stateTimer = 0;
      this.profile.hatched = true;
      recordDailyVisit(this.profile);
      syncBondV3CalendarAndOfflineRefill(this.profile.bondV3, new Date(), true);
      completeBondMilestone(this.profile, 'first_hello');
      grantBond(this, 25, 'hatch', { bypassModifiers: true });
      this.pendingEvents.push({ type: 'egg_hatch' });
      return true;
    }
    return false;
  }

  /**
   * Complete, field-leak-proof reset back to an unhatched egg.
   * Resets every pre-allocated transient state bag in-place so the runtime state matches
   * a freshly constructed unhatched `PetBrain` bit-for-bit.
   */
  public resetToEgg(nestPos: Vec2, floorY: number): void {
    this.profile.hatched = false;
    Object.assign(this.moods, createInitialMoods());
    this.state = 'EGG_IDLE';
    this.x = nestPos.x;
    this.y = floorY;
    this.z = nestPos.z;
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.stateTimer = 0;
    this.nextActionDelay = 2.5;
    this.clipNonce = 0;
    this.pendingEvents.length = 0;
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
  }

  // ============================================================================
  // State & Species Predicates
  // ============================================================================

  public isHatchedAndReady(): boolean {
    return this.state !== 'EGG_IDLE' && this.state !== 'EGG_HATCHING';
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
    return (
      this.state === 'TAKEOFF' ||
      this.state === 'FLY_PATROL' ||
      this.state === 'FLY_TO_TARGET' ||
      this.state === 'APPROACH_HAND_PERCH' ||
      this.state === 'LANDING' ||
      this.state === 'AIR_FISH_INTERCEPT' ||
      this.state === 'THERMAL_SOAR' ||
      this.state === 'CLAP_RECALL' ||
      this.state === 'HOOP_RUN' ||
      this.state === 'TREASURE_SWOOP' ||
      this.state === 'TREASURE_RETURN' ||
      this.state === 'FLY_TO_ROOST' ||
      this.state === 'FLY_TO_WALL' ||
      (this.state === 'BUBBLE_CHASE' && this.core.bubbleChaseFlying) ||
      this.state === 'BUDDY_FLYBY' ||
      (this.state === 'BUDDY_PARADE' && this.playdate.paradeFlying) ||
      (this.state === 'BUDDY_GATHER_POSE' && this.playdate.gatherFlying) ||
      (this.state === 'BUDDY_BAND_JAM' && this.playdate.bandFlying) ||
      (this.state === 'BUDDY_SKY_BOOP' && this.playdate.skyBoopFlying) ||
      this.state === 'SNOW_BOMBER_SWOOP' ||
      this.state === 'SNOW_BOMBER_FLY' ||
      (this.state === 'SNOWMAN_SMASH' && this.winter.snowmanSmashFlying) ||
      (this.state === 'GIFT_BRING' && this.core.giftBringFlying) ||
      (this.state === 'XYLOPHONE_APPROACH' && this.core.xyloApproachFlying)
    );
  }

  public isMidJump(): boolean {
    return this.state === 'HOP_UP' || this.state === 'HOP_DOWN';
  }

  public isUnderTableState(): boolean {
    return (
      this.state === 'UNDER_HIDE' ||
      this.state === 'UNDER_PEEK' ||
      this.state === 'HIDE_POUNCE_OUT' ||
      (this.state === 'HIDE_APPROACH' && this.hide.approachPhase === 'duck_under')
    );
  }

  public canEnterStimulus(priority: BrainStimulusPriority, opts?: { allowFromHandPerch?: boolean }): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (opts?.allowFromHandPerch && this.state === 'HAND_PERCHED') return true;
    const tier = BRAIN_STATE_PRIORITY[this.state];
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
    clearGimmickInBrain(this, id);
  }

  // ============================================================================
  // Flight & Falconry Public API
  // ============================================================================

  public setHandPerchStimulus(perch: HandPerchStimulus | null): void {
    const side: HandPerchSide = perch?.side ?? 'right';
    if (side === 'left') {
      setHandPerchOffers(this, perch, null);
    } else {
      setHandPerchOffers(this, null, perch);
    }
  }

  public setHandPerchOffers(left: HandPerchStimulus | null, right: HandPerchStimulus | null): void {
    setHandPerchOffers(this, left, right);
  }

  public setThermalStimulus(thermal: ThermalStimulus | null): void {
    setThermalStimulus(this, thermal);
  }

  public triggerClapRecall(area: RoomPlayArea, playerPos: Vec2, playerEyeY?: number): boolean {
    return triggerClapRecall(this, area, playerPos, playerEyeY);
  }

  public commandTakeoff(area: RoomPlayArea): boolean {
    return commandTakeoff(this, area);
  }

  public commandHighRoost(area: RoomPlayArea, preferredRoostId?: string, desiredSpot?: Vec2): boolean {
    return commandHighRoost(this, area, preferredRoostId, desiredSpot);
  }

  public commandWallCling(area: RoomPlayArea, preferredSpot?: WallClingSpot): boolean {
    return commandWallCling(this, area, preferredSpot);
  }

  public setHoopStimuli(hoops: HoopStimulus[]): void {
    setHoopStimuli(this, hoops);
  }

  public setTreasureStimulus(treasure: TreasureStimulus | null): void {
    setTreasureStimulus(this, treasure);
  }

  // ============================================================================
  // Species-Exclusive Gimmicks Public API
  // ============================================================================

  public triggerGroomPreen(zone?: GroomZone): boolean {
    return triggerGroomPreen(this, zone);
  }

  public peekOverTableOrCouch(area: RoomPlayArea, playerPos: Vec2, surfaceId?: string): boolean {
    return peekOverTableOrCouch(this, area, playerPos, surfaceId);
  }

  public setFlowerRingStimulus(ring: FlowerRingStimulus | null): void {
    setFlowerRingStimulus(this, ring);
  }

  public triggerNeckHug(): boolean {
    return triggerNeckHug(this);
  }

  public triggerStompDance(): boolean {
    return triggerStompDance(this);
  }

  public setSparOfferStimulus(offer: SparOfferStimulus | null): void {
    setSparOfferStimulus(this, offer);
  }

  public triggerPlaySpar(
    targetX: number,
    targetY: number,
    targetZ: number,
    side: HandPerchSide = 'right',
  ): boolean {
    return triggerPlaySpar(this, targetX, targetY, targetZ, side);
  }

  public setMelonStimulus(melon: MelonStimulus | null): void {
    setMelonStimulus(this, melon);
  }

  public notifyMelonStrike(pinsKnocked: number, x: number, y: number, z: number): void {
    notifyMelonStrike(this, pinsKnocked, x, y, z);
  }

  public setTugRopeStimulus(rope: TugRopeStimulus | null): void {
    setTugRopeStimulus(this, rope);
  }

  public notifyTugPlayerPopWin(): void {
    notifyTugPlayerPopWin(this);
  }

  public notifyTugRexTumbleWin(): void {
    notifyTugRexTumbleWin(this);
  }

  public startBuddyTug(partnerX: number, partnerZ: number, durationSec = 4.2): boolean {
    return startBuddyTug(this, partnerX, partnerZ, durationSec);
  }

  public stopTugCleanly(): void {
    clearGimmickInBrain(this, 'tug_rope');
  }

  // ============================================================================
  // Winter Snowball & Snowman Public API
  // ============================================================================

  public setSnowStimuli(
    snowball: SnowballStimulus | null,
    snowman: SnowmanStimulus | null,
    bomberTarget: Vec2 | null = null,
  ): void {
    setSnowStimuli(this, snowball, snowman, bomberTarget);
  }

  public onSnowballDirectHit(snowballId: number, highAirborne: boolean): void {
    onSnowballDirectHit(this, snowballId, highAirborne);
  }

  public onSnowBuddySplash(): void {
    onSnowBuddySplash(this);
  }

  // ============================================================================
  // Core Care, Toys, Nest, Tricks & Bubbles Public API
  // ============================================================================

  public applyPetting(zone: PetZone, dt: number, strokeTravelM = 0): void {
    applyPetting(this, zone, dt, strokeTravelM);
  }

  public registerQuickPat(zone: PetZone = 'head'): boolean {
    return registerQuickPat(this, zone);
  }

  public setTreatStimulus(treat: TreatStimulus | null): void {
    setTreatStimulus(this, treat);
  }

  public setBallStimulus(ball: BallStimulus | null): void {
    setBallStimulus(this, ball);
  }

  public setFireflyStimulus(firefly: FireflyStimulus | null): void {
    setFireflyStimulus(this, firefly);
  }

  public hopToSurface(area: RoomPlayArea, surfaceId: string, desiredLanding?: Vec2): boolean {
    return hopToSurface(this, area, surfaceId, desiredLanding);
  }

  public hopDownToFloor(area: RoomPlayArea, onLanded?: () => void): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.nav.currentSurfaceId === null) {
      onLanded?.();
      return false;
    }
    initiateHopDown(this, area, onLanded ?? null);
    return true;
  }

  public isInsideNestBed(area?: RoomPlayArea | null): boolean {
    return isInsideNestBed(this, area);
  }

  public isHeadingToSleep(): boolean {
    return (
      this.state === 'SLEEPING' || this.core.wantNap || this.playdate.delayedReaction?.kind === 'yawn_nap'
    );
  }

  public toggleNap(area?: RoomPlayArea): void {
    toggleNap(this, area);
  }

  public sootheSleepingInNest(): boolean {
    if (!this.isHatchedAndReady() || this.state !== 'SLEEPING') return false;
    this.bond.restPresenceSec += 2.2;
    this.moods.affection = Math.min(1, this.moods.affection + 0.16);
    this.bond.moodThoughtCooldowns.affectionate = Math.max(this.bond.moodThoughtCooldowns.affectionate, 60);
    this.pendingEvents.push({ type: 'pet_purr', zone: 'head' });
    this.pendingEvents.push({ type: 'sleep_zzz' });
    return true;
  }

  public showStampHintBubble(pillar: BondPillar): ThoughtBubbleKind | null {
    return showStampHintBubble(this, pillar);
  }

  public triggerMenuAnticipation(tool: string): void {
    if (!this.isHatchedAndReady()) return;
    if (this.state === 'SLEEPING') return;
    this.core.menuAnticipationTimer = 0.85;
    this.pendingEvents.push({ type: 'menu_anticipation', tool });
    if (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'HAND_PERCHED') {
      this.pendingEvents.push({ type: 'chirp', energy: 0.76 });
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
    reactToNestInteraction(this, kind, area);
  }

  public hideUnderTable(area: RoomPlayArea, playerPos: Vec2, hideoutId?: string): boolean {
    return hideUnderTable(this, area, playerPos, hideoutId);
  }

  public triggerPeekabooPounceOut(area?: RoomPlayArea): boolean {
    return triggerPeekabooPounceOut(this, area);
  }

  public beckonTo(area: RoomPlayArea, targetX: number, targetZ: number, targetY?: number): void {
    beckonTo(this, area, targetX, targetZ, targetY);
  }

  public celebrateHop(awardBond = true): void {
    celebrateHop(this, awardBond);
  }

  public performTrick(trickId: TrickId, awardXp = true): boolean {
    return performTrick(this, trickId, awardXp);
  }

  public triggerSurpriseEmote(emoteOverride?: SurpriseEmoteId, distToPlayer = 1.6): boolean {
    return triggerSurpriseEmote(this, emoteOverride, distToPlayer);
  }

  public getSurpriseCooldownRemaining(): number {
    return this.core.surpriseCooldown;
  }

  public triggerWelcomeGift(area?: RoomPlayArea, playerPos?: Vec2): boolean {
    return triggerWelcomeGift(this, area, playerPos);
  }

  public setXylophoneStimulus(xylo: XylophoneStimulus | null): void {
    setXylophoneStimulus(this, xylo);
  }

  public inviteToXylophone(xylo: XylophoneStimulus, area: RoomPlayArea): boolean {
    return inviteToXylophone(this, xylo, area);
  }

  public tryCompleteHighFive(worldPoint?: WorldPoint3): boolean {
    return tryCompleteHighFive(this, worldPoint);
  }

  public isAwaitingHighFive(): boolean {
    return (
      this.state === 'TRICK' &&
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
    dropBallHere(this);
  }

  public beginPhasedEating(
    treatType: TreatType,
    treatId: number | undefined,
    wasHeld: boolean,
    isFavHerb: boolean,
  ): void {
    beginPhasedEating(this, treatType, treatId, wasHeld, isFavHerb);
  }

  public drainEvents(): BrainEvent[] {
    if (this.pendingEvents.length === 0) return EMPTY_EVENTS;
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  public isBallDropCoolingDown(): boolean {
    return this.core.ballDropCooldown > 0;
  }

  public canStartBubbleChase(): boolean {
    return this.nav.bubbleGiveUpCooldown <= 0 && this.canEnterStimulus('ambient');
  }

  public canTrackOrChaseBubble(): boolean {
    return this.state === 'BUBBLE_CHASE' || this.canStartBubbleChase();
  }

  public setBubbleStimulus(target: BubbleTarget | null): void {
    setBubbleStimulus(this, target);
  }

  // ============================================================================
  // Multi-Dino Playdate Public API
  // ============================================================================

  public isInCoordinatedPlaydateState(): boolean {
    return (
      this.state === 'BUDDY_SPAR' ||
      this.state === 'BUDDY_SKY_BOOP' ||
      this.state === 'BUDDY_FLYBY' ||
      this.state === 'BUDDY_PASS' ||
      this.state === 'BUDDY_BAND_JAM' ||
      this.state === 'BUDDY_GATHER_POSE' ||
      this.state === 'BUDDY_FAREWELL'
    );
  }

  public isCalmForPlaydate(): boolean {
    return (
      this.isHatchedAndReady() &&
      (this.state === 'IDLE' ||
        this.state === 'WANDER' ||
        this.state === 'HIGH_ROOSTED' ||
        this.state === 'BUDDY_CHEER' ||
        this.state === 'BUDDY_PARADE')
    );
  }

  public isCalmForPairChemistry(): boolean {
    return (
      this.isHatchedAndReady() &&
      (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'HIGH_ROOSTED')
    );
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
    return startBuddyGreet(this, partnerId, partnerX, partnerZ, durationSec, awardXp, partnerY);
  }

  public startBuddyPlay(targetX: number, targetZ: number, area: RoomPlayArea, durationSec = 2.8): boolean {
    return startBuddyPlay(this, targetX, targetZ, area, durationSec);
  }

  public startBuddySpar(
    partnerId: SpeciesId,
    partnerX: number,
    partnerZ: number,
    area: RoomPlayArea,
  ): boolean {
    return startBuddySpar(this, partnerId, partnerX, partnerZ, area);
  }

  public startBuddyFlyby(
    partnerId: SpeciesId,
    overX: number,
    overZ: number,
    exitX: number,
    exitZ: number,
    area: RoomPlayArea,
  ): boolean {
    return startBuddyFlyby(this, partnerId, overX, overZ, exitX, exitZ, area);
  }

  public startBuddyShadowChase(
    partnerId: SpeciesId,
    targetX: number,
    targetZ: number,
    targetY: number,
    area: RoomPlayArea,
    durationSec = 3.2,
  ): boolean {
    return startBuddyShadowChase(this, partnerId, targetX, targetZ, targetY, area, durationSec);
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
    return startBuddyCheer(this, targetX, targetZ, durationSec, partnerId);
  }

  public startBuddyParade(targetX: number, targetZ: number, area: RoomPlayArea, durationSec = 4.5): boolean {
    return startBuddyParade(this, targetX, targetZ, area, durationSec);
  }

  public updateBuddyParadeTarget(targetX: number, targetZ: number, area: RoomPlayArea): void {
    updateBuddyParadeTarget(this, targetX, targetZ, area);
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
    return startBuddyGatherPose(this, slotX, slotY, slotZ, faceX, faceZ, area, holdDurationSec);
  }

  public isGatherPoseArrived(): boolean {
    return this.state === 'BUDDY_GATHER_POSE' && this.playdate.gatherArrived;
  }

  public isHeadingToGatherPose(): boolean {
    return (
      this.state === 'BUDDY_GATHER_POSE' ||
      (this.state === 'TAKEOFF' && this.flight.takeoffNextState === 'BUDDY_GATHER_POSE')
    );
  }

  public triggerGatherPoseWave(emote: 'photo_pose' | 'happy_dance' | 'curious_tilt', delaySec = 0): boolean {
    return triggerGatherPoseWave(this, emote, delaySec);
  }

  public updateSlowPetLullaby(dt: number, strokeTravelM: number): void {
    updateSlowPetLullaby(this, dt, strokeTravelM);
  }

  public startBuddyPass(receiverId: SpeciesId, targetX: number, targetZ: number): boolean {
    return startBuddyPass(this, receiverId, targetX, targetZ);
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
    return startBuddyCuddleJoin(this, partnerId, slotX, slotZ, lookX, lookZ, area, durationSec);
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
    return startBuddyBandJam(this, slotX, slotY, slotZ, faceX, faceZ, area, durationSec);
  }

  public triggerBandBeat(beatIndex: number, isSolo = false): boolean {
    return triggerBandBeat(this, beatIndex, isSolo);
  }

  public stopBuddyBandJam(): void {
    stopBuddyBandJam(this);
  }

  public startBuddySkyBoop(
    partnerId: SpeciesId,
    targetX: number,
    targetY: number,
    targetZ: number,
    area: RoomPlayArea,
  ): boolean {
    return startBuddySkyBoop(this, partnerId, targetX, targetY, targetZ, area);
  }

  public triggerSparPlayerHighFive(playerX: number, playerZ: number): boolean {
    return triggerSparPlayerHighFive(this, playerX, playerZ);
  }

  public triggerFlybyTurboBoost(): boolean {
    return triggerFlybyTurboBoost(this);
  }

  public startBuddyFarewell(playerX: number, playerZ: number, durationSec = 0.85): void {
    startBuddyFarewell(this, playerX, playerZ, durationSec);
  }

  public queueDelayedReaction(
    kind: 'yawn' | 'yawn_nap' | 'pepper_startle' | 'copycat_trick' | 'buddy_highfive',
    delaySec: number,
    opts?: { trick?: TrickId; partnerId?: SpeciesId; targetX?: number; targetZ?: number },
  ): boolean {
    return queueDelayedReaction(this, kind, delaySec, opts);
  }

  public triggerChorusEmote(trickId: TrickId, delaySec = 0): boolean {
    return triggerChorusEmote(this, trickId, delaySec);
  }

  public triggerBuddyHighFive(
    partnerId: SpeciesId,
    partnerX: number,
    partnerZ: number,
    delaySec = 0,
  ): boolean {
    return triggerBuddyHighFive(this, partnerId, partnerX, partnerZ, delaySec);
  }

  public awardBuddyBonus(amount = 5, triggerHop = true): void {
    awardBuddyBonus(this, amount, triggerHop);
  }

  public nudgeFloorPosition(dx: number, dz: number, area: RoomPlayArea): void {
    nudgeFloorPosition(this, dx, dz, area);
  }

  // ============================================================================
  // Main Tick Update (Zero-GC Prelude + Exhaustive O(1) STATE_HANDLERS Dispatch)
  // ============================================================================

  public update(dtRaw: number, area: RoomPlayArea, playerPos: Vec2): void {
    const dt = Number.isFinite(dtRaw) ? Math.min(Math.max(dtRaw, 0), 0.05) : 0;
    if (!isValidArea(area)) {
      sanitizePose(this, null);
      return;
    }
    let safePlayerPos: Vec2;
    if (Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z)) {
      safePlayerPos = playerPos;
    } else {
      FALLBACK_PLAYER_POS.x = area.centerX;
      FALLBACK_PLAYER_POS.z = area.centerZ + 1.2;
      safePlayerPos = FALLBACK_PLAYER_POS;
    }
    const cfg = getSpeciesConfig(this.profile.speciesId);
    sanitizePose(this, area);

    if (this.state !== this.nav.lastTrackedState) {
      resetStuckTracker(this);
    }

    // Gentle continuous self-extrication if a live room scan overlaps the dino's floor spot
    if (
      this.isHatchedAndReady() &&
      !this.isMidJump() &&
      !this.isFlyingState() &&
      !this.flight.perchedOnHand &&
      this.nav.currentSurfaceId === null &&
      !this.isUnderTableState() &&
      this.state !== 'WALL_CLINGING'
    ) {
      if (!isPointWalkable(area, this.x, this.z, true)) {
        const freed = clampToPlayArea(area, this.x, this.z);
        const exDx = freed.x - this.x;
        const exDz = freed.z - this.z;
        const exDist = Math.hypot(exDx, exDz);
        if (exDist > 1e-4) {
          const slideStep = Math.min(exDist, Math.min(0.035, 0.95 * dt));
          this.x += (exDx / exDist) * slideStep;
          this.z += (exDz / exDist) * slideStep;
        } else {
          const clr = getObstacleClearanceAndNormal(area, this.x, this.z, this.nav.clrScratch);
          if (clr.nx !== 0 || clr.nz !== 0) {
            const slideStep = Math.min(0.035, 0.95 * dt);
            this.x += clr.nx * slideStep;
            this.z += clr.nz * slideStep;
          }
        }
      } else if (area.nestZone && isPointInNestZone(area.nestZone, this.x, this.z, -0.02)) {
        const restingInBed =
          this.state === 'SLEEPING' ||
          this.state === 'PETTED' ||
          this.state === 'TICKLED' ||
          this.state === 'TRICK' ||
          this.state === 'SURPRISE_EMOTE' ||
          this.state === 'HAPPY_HOP' ||
          this.state === 'EATING' ||
          this.state === 'SNEEZING';
        if (!restingInBed && !this.core.wantNap) {
          const resumeState = this.state;
          const resumeRun = this.nav.isRunning;
          const resumeGoal =
            this.nav.pathQueue.length > 0 ? { ...this.nav.pathQueue[this.nav.pathQueue.length - 1] } : null;
          const preferToward = resumeGoal ?? safePlayerPos;
          const shouldResume = resumeState !== 'IDLE';
          beginNestHopOut(
            this,
            area,
            preferToward,
            shouldResume
              ? () => {
                  this.state = resumeState;
                  this.stateTimer = 0;
                  this.nav.isRunning = resumeRun;
                  if (resumeGoal) {
                    this.nav.pathQueue = findFloorPath(area, this.x, this.z, resumeGoal.x, resumeGoal.z);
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
      const replacement = findHopSurfaceAt(area, this.x, this.z, 0.22);
      if (replacement) {
        this.nav.currentSurfaceId = replacement.id;
      } else if (this.isHatchedAndReady() && !this.isMidJump() && !this.isFlyingState()) {
        const safeLand = clampToPlayArea(area, this.x, this.z);
        beginParabolicJump(this, area, null, safeLand, 'down');
      } else {
        this.nav.currentSurfaceId = null;
      }
    }
    if (this.flight.currentRoostId !== null && !getHighRoostById(area, this.flight.currentRoostId)) {
      this.flight.currentRoostId = null;
    }

    this.stepCooldownsAndTimers(dt, area);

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
        this.pendingEvents.push({ type: 'hand_perch_takeoff' });
        f.flyWaypointsLeft = flickedUp ? 1 : 2 + Math.floor(this.rng() * 3);
        sampleFlightPointInto(this, area, f.flyTarget);
        startTakeoff(this, 'FLY_PATROL');
      } else {
        const followBlend = 1 - Math.exp(-dt * 18);
        this.x += (perch.x - this.x) * followBlend;
        this.y += (perch.y - this.y) * followBlend;
        this.z += (perch.z - this.z) * followBlend;
      }
    } else if (
      !this.isMidJump() &&
      !this.isFlyingState() &&
      !f.seekingAirTreat &&
      this.state !== 'WALL_CLINGING' &&
      this.state !== 'BUBBLE_POP' &&
      this.state !== 'HIDE_POUNCE_OUT'
    ) {
      this.y = getCurrentSupportY(this, area);
    }

    if (!this.isFlyingState() && !f.seekingAirTreat && this.state !== 'WALL_CLINGING') {
      const levelBlend = 1 - Math.exp(-dt * 10);
      this.pitch += (0 - this.pitch) * levelBlend;
      this.roll += (0 - this.roll) * levelBlend;
    }

    // Dispatch current state handler via compile-time exhaustive O(1) table
    STATE_HANDLERS[this.state](this, dt, area, safePlayerPos, cfg);

    sanitizePose(this, area);
    this.nav.lastTrackedState = this.state;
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
    if (this.state !== 'SLEEPING') {
      b.restPresenceSec = 0;
      b.restAwardedThisNap = false;
    }

    this.stateTimer += dt;
    if (c.pounceCooldown > 0) c.pounceCooldown = Math.max(0, c.pounceCooldown - dt);
    if (h.cooldown > 0) h.cooldown = Math.max(0, h.cooldown - dt);
    if (
      c.surpriseCooldown > 0 &&
      this.profile.hatched &&
      this.state !== 'EGG_IDLE' &&
      this.state !== 'EGG_HATCHING' &&
      this.state !== 'SLEEPING' &&
      this.state !== 'SURPRISE_EMOTE'
    ) {
      c.surpriseCooldown = Math.max(0, c.surpriseCooldown - dt);
    }

    const overheadCeil = getDinoOverheadCeilingY(this, area);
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
        performChorusNow(this, queued);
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
            this.state === 'BUDDY_CUDDLE_JOIN' ||
            (reaction.kind === 'yawn_nap' && this.state === 'FLY_PATROL'));
        if (canReact) {
          switch (reaction.kind) {
            case 'yawn':
              performChorusNow(this, 'yawn_stretch');
              break;
            case 'yawn_nap':
              if (this.isFlyingState()) {
                this.toggleNap(area);
              } else if (performChorusNow(this, 'yawn_stretch')) {
                c.wantNap = true;
              }
              break;
            case 'pepper_startle':
              if (reaction.targetX !== undefined && reaction.targetZ !== undefined) {
                p.targetX = reaction.targetX;
                p.targetZ = reaction.targetZ;
                const partnerY = reaction.partnerId
                  ? this.y + getSpeciesConfig(reaction.partnerId).baseHeightMeters * 0.72
                  : this.y + 0.25;
                p.lookTarget = { x: reaction.targetX, y: partnerY, z: reaction.targetZ };
              }
              if (performChorusNow(this, 'shy_peek')) {
                c.trickClipOverride = 'startle_giggle';
                c.activeTrickDuration = 1.88;
              }
              break;
            case 'copycat_trick':
              if (reaction.trick) {
                performChorusNow(this, reaction.trick);
              }
              break;
            case 'buddy_highfive':
              if (reaction.partnerId) {
                p.highFiveBuddyPartnerId = reaction.partnerId;
                p.highFiveBuddyTargetX = reaction.targetX ?? this.x;
                p.highFiveBuddyTargetZ = reaction.targetZ ?? this.z;
                p.highFiveBuddySent = false;
                performChorusNow(this, 'trick_highfive');
              }
              break;
          }
        }
      }
    }

    if (this.isHatchedAndReady()) {
      const activePlay =
        this.state === 'FETCH_CHASE' ||
        this.state === 'FETCH_RETURN' ||
        this.state === 'FIREFLY_STALK' ||
        this.state === 'FIREFLY_POUNCE' ||
        this.state === 'SPAR_PREP' ||
        this.state === 'SPAR_CHARGE' ||
        this.state === 'SPAR_BOOP' ||
        this.state === 'MELON_CHASE' ||
        this.state === 'MELON_NUDGE' ||
        this.state === 'TUG_APPROACH' ||
        this.state === 'TUG_PULL' ||
        this.state === 'TUG_TUMBLE' ||
        this.state === 'TUG_RETURN' ||
        this.state === 'BUBBLE_CHASE' ||
        this.state === 'BUBBLE_POP' ||
        this.state === 'BUDDY_PLAY' ||
        this.state === 'BUDDY_SPAR' ||
        this.state === 'BUDDY_FLYBY' ||
        this.state === 'BUDDY_PARADE' ||
        this.state === 'BUDDY_GATHER_POSE' ||
        this.state === 'BUDDY_PASS' ||
        this.state === 'BUDDY_BAND_JAM' ||
        this.state === 'BUDDY_SKY_BOOP' ||
        this.state === 'TRICK' ||
        this.state === 'HOP_UP' ||
        this.isFlyingState();
      stepCozyMoods(this.moods, dt, this.state === 'SLEEPING', activePlay);
      updateThoughtBubble(this, dt, (area.hideouts?.length ?? 0) > 0);
    }

    if (c.fullTummyDeclineTimer > 0) c.fullTummyDeclineTimer = Math.max(0, c.fullTummyDeclineTimer - dt);
    if (c.menuAnticipationTimer > 0) c.menuAnticipationTimer = Math.max(0, c.menuAnticipationTimer - dt);
    if (this.tug.cooldown > 0) this.tug.cooldown = Math.max(0, this.tug.cooldown - dt);
    if (p.slowPetCooldown > 0) p.slowPetCooldown = Math.max(0, p.slowPetCooldown - dt);
    if (p.fastTickleCooldown > 0) p.fastTickleCooldown = Math.max(0, p.fastTickleCooldown - dt);
    if (this.state !== 'PETTED' && this.state !== 'GROOMING_PREEN') {
      p.slowPetSec = Math.max(0, p.slowPetSec - dt * 0.8);
    }
    if (this.state !== 'TICKLED') {
      p.fastTickleSec = Math.max(0, p.fastTickleSec - dt * 1.1);
    }
  }

  public getActiveClip(): DinoClipName {
    return getActiveClipForBrain(this);
  }

  private setLookAtScratch(x: number, y: number, z: number): WorldPoint3 {
    this.lookAtScratch.x = x;
    this.lookAtScratch.y = y;
    this.lookAtScratch.z = z;
    return this.lookAtScratch;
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

    let lookAtWorldPoint: WorldPoint3 | null = null;
    if (
      (this.state === 'SEEK_TREAT' || this.state === 'EATING' || this.state === 'AIR_FISH_INTERCEPT') &&
      c.activeTreat
    ) {
      lookAtWorldPoint = this.setLookAtScratch(c.activeTreat.x, c.activeTreat.y, c.activeTreat.z);
    } else if (this.state === 'FETCH_CHASE' && c.activeBall?.active) {
      lookAtWorldPoint = this.setLookAtScratch(c.activeBall.x, c.activeBall.y, c.activeBall.z);
    } else if (
      (this.state === 'FIREFLY_STALK' || this.state === 'FIREFLY_POUNCE') &&
      c.activeFirefly?.active
    ) {
      lookAtWorldPoint = this.setLookAtScratch(c.activeFirefly.x, c.activeFirefly.y, c.activeFirefly.z);
    } else if (this.state === 'TREASURE_SWOOP' && f.activeTreasure?.active) {
      lookAtWorldPoint = this.setLookAtScratch(f.activeTreasure.x, f.activeTreasure.y, f.activeTreasure.z);
    } else if (this.state === 'HOOP_RUN') {
      const hoop = findHoopById(f.activeHoops, f.targetHoopId);
      if (hoop) lookAtWorldPoint = this.setLookAtScratch(hoop.x, hoop.y, hoop.z);
    } else if (this.state === 'APPROACH_HAND_PERCH') {
      const targetHand = getTargetHandOffer(this);
      if (targetHand?.offered) {
        lookAtWorldPoint = this.setLookAtScratch(targetHand.x, targetHand.y, targetHand.z);
      }
    } else if (this.state === 'SPAR_PREP' || this.state === 'SPAR_CHARGE' || this.state === 'SPAR_BOOP') {
      lookAtWorldPoint = this.setLookAtScratch(g.sparTarget.x, g.sparTarget.y, g.sparTarget.z);
    } else if ((this.state === 'MELON_CHASE' || this.state === 'MELON_NUDGE') && g.activeMelon?.active) {
      lookAtWorldPoint = this.setLookAtScratch(g.activeMelon.x, g.activeMelon.y, g.activeMelon.z);
    } else if (this.state === 'BUBBLE_CHASE' && c.activeBubble) {
      lookAtWorldPoint = this.setLookAtScratch(c.activeBubble.x, c.activeBubble.y, c.activeBubble.z);
    } else if (this.state === 'BUBBLE_POP') {
      lookAtWorldPoint = this.setLookAtScratch(c.bubblePopPos.x, c.bubblePopPos.y, c.bubblePopPos.z);
    } else if ((this.state === 'SNOW_CHASE' || this.state === 'SNOW_BOMBER_SWOOP') && w.activeSnowball) {
      lookAtWorldPoint = this.setLookAtScratch(w.activeSnowball.x, w.activeSnowball.y, w.activeSnowball.z);
    } else if (this.state === 'SNOWMAN_SMASH') {
      lookAtWorldPoint = this.setLookAtScratch(
        w.snowmanSmashTarget.x,
        w.snowmanSmashTarget.y + 0.2,
        w.snowmanSmashTarget.z,
      );
    } else if (
      this.state === 'BUDDY_GREET' ||
      this.state === 'BUDDY_SPAR' ||
      this.state === 'BUDDY_CHEER' ||
      this.state === 'BUDDY_PASS' ||
      this.state === 'BUDDY_CUDDLE_JOIN' ||
      this.state === 'BUDDY_SKY_BOOP'
    ) {
      lookAtWorldPoint = p.lookTarget
        ? this.setLookAtScratch(p.lookTarget.x, p.lookTarget.y, p.lookTarget.z)
        : this.setLookAtScratch(p.targetX, this.y + 0.25, p.targetZ);
    } else if (this.state === 'BUDDY_PLAY' && p.lookTarget) {
      lookAtWorldPoint = this.setLookAtScratch(p.lookTarget.x, p.lookTarget.y, p.lookTarget.z);
    } else if (this.state === 'TRICK' && c.trickClipOverride === 'startle_giggle' && p.lookTarget) {
      lookAtWorldPoint = this.setLookAtScratch(p.lookTarget.x, p.lookTarget.y, p.lookTarget.z);
    } else if (this.state === 'TRICK' && p.highFiveBuddyPartnerId !== null) {
      lookAtWorldPoint = this.setLookAtScratch(
        p.highFiveBuddyTargetX,
        this.y + getSpeciesConfig(p.highFiveBuddyPartnerId).baseHeightMeters * 0.72,
        p.highFiveBuddyTargetZ,
      );
    } else if (
      (this.state === 'XYLOPHONE_APPROACH' || this.state === 'XYLOPHONE_PLAY') &&
      c.activeXylophone?.active
    ) {
      lookAtWorldPoint = this.setLookAtScratch(
        c.activeXylophone.x,
        c.activeXylophone.y + 0.05,
        c.activeXylophone.z,
      );
    } else if (this.state === 'RING_TOSS_CHASE' && g.activeFlowerRing?.active) {
      lookAtWorldPoint = this.setLookAtScratch(
        g.activeFlowerRing.x,
        g.activeFlowerRing.y,
        g.activeFlowerRing.z,
      );
    } else if (this.state === 'TUG_APPROACH' && t.activeTugRope?.active) {
      lookAtWorldPoint = this.setLookAtScratch(t.activeTugRope.x, t.activeTugRope.y, t.activeTugRope.z);
    } else if (this.state === 'TUG_PULL') {
      if (t.isBuddyPull) {
        lookAtWorldPoint = this.setLookAtScratch(t.buddyTargetX, this.y + 0.24, t.buddyTargetZ);
      } else if (t.activeTugRope?.active) {
        lookAtWorldPoint = this.setLookAtScratch(
          t.activeTugRope.playerEndX,
          t.activeTugRope.playerEndY,
          t.activeTugRope.playerEndZ,
        );
      }
    } else if (
      c.heldToyLookTarget &&
      (this.state === 'IDLE' || this.state === 'WANDER' || this.state === 'APPROACH_PLAYER')
    ) {
      lookAtWorldPoint = this.setLookAtScratch(
        c.heldToyLookTarget.x,
        c.heldToyLookTarget.y,
        c.heldToyLookTarget.z,
      );
    }

    const supportY = area ? getCurrentSupportY(this, area) : 0;
    const isWallClinging = this.state === 'WALL_CLINGING' && f.activeWallCling !== null;
    const activeRoost = area ? getHighRoostById(area, f.currentRoostId) : null;
    const airborneHeight = this.isMidJump()
      ? Math.max(0, this.y - Math.min(n.hopStart.y, n.hopEnd.y))
      : f.perchedOnHand || isWallClinging
        ? 0
        : Math.max(0, this.y - supportY);

    const activeHideout = area ? getHideoutById(area, h.activeHideoutId) : null;
    const isUnderTable = this.isUnderTableState();
    const liveOverheadCeilingY = area ? getDinoOverheadCeilingY(this, area) : null;
    const overheadCeilingY = liveOverheadCeilingY ?? (h.crouchBlend > 0.01 ? h.lastOverheadCeilingY : null);
    const dominantMood = getDominantMood(this.moods);
    const moodIntensity = getMoodScore(this.moods, dominantMood);
    const tummyFullness01 = Math.max(0, Math.min(1, 1 - this.profile.bondV3.charges.feed / 3));
    const boutProgress01 =
      this.state === 'PETTED' || this.state === 'TICKLED' || this.state === 'GROOMING_PREEN'
        ? Math.min(1, b.petBoutSec / 0.75)
        : this.state === 'SLEEPING' && b.restPresenceSec > 0
          ? Math.min(1, b.restPresenceSec / 5.0)
          : b.bubbleBurstPopCount > 0
            ? Math.min(1, b.bubbleBurstPopCount / 3)
            : 0;
    const thoughtSource = b.activeThought ? b.thoughtSource : null;
    const thoughtBubbleIsGolden =
      b.activeThought !== null && (thoughtSource === 'desire' || thoughtSource === 'milestone');

    return {
      state: this.state,
      clip: this.getActiveClip(),
      clipNonce: this.clipNonce,
      mood: dominantMood,
      moodIntensity,
      tummyFullness01,
      boutProgress01,
      waitingForHeldTreat: c.waitingForHeldTreat,
      awaitingHighFive: this.isAwaitingHighFive(),
      carryingGiftKind: this.state === 'GIFT_BRING' ? c.welcomeGiftKind : null,
      quirk: getPersonalityQuirk(this.profile.bondV3),
      hasReunionSpark: this.profile.bondV3.reunionBank > 0,
      isSlowChewing: this.state === 'EATING' && c.slowChewActive,
      eatingTreatType: this.state === 'EATING' ? c.eatingTreatType : null,
      eatingTreatId: this.state === 'EATING' ? c.eatingTreatId : null,
      eatingBiteStage: this.state === 'EATING' ? c.eatingBitesDone : 0,
      eatingGulping: this.state === 'EATING' && c.eatingGulpSent,
      fullTummyDeclineActive: c.fullTummyDeclineTimer > 0,
      menuAnticipationActive: c.menuAnticipationTimer > 0,
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      pitch: this.pitch,
      roll: this.roll,
      scale: getPetScale(this.profile),
      eggTapProgress: Math.min(1, c.eggTaps / cfg.eggTapsToHatch),
      carryingBall: c.carryingBall,
      carryingTugRope: t.carryingTugRope,
      tugTension01:
        this.state === 'TUG_PULL' ? (t.isBuddyPull ? 0.68 : (t.activeTugRope?.tension01 ?? 0.45)) : 0,
      tugLift01: this.state === 'TUG_PULL' && !t.isBuddyPull ? (t.activeTugRope?.liftFactor01 ?? 0) : 0,
      carryingTreasure: f.carryingTreasure,
      carryingSnowballInTalons: w.carryingSnowballInTalons,
      snoutSnowVisible: w.snoutSnowVisible,
      hornSnowVisible: w.hornSnowVisible,
      neckSnowVisible: w.neckSnowVisible,
      stackedRingsCount: g.stackedRingsCount,
      currentSurfaceId: n.currentSurfaceId,
      airborneHeight,
      isFlying: this.isFlyingState() || f.seekingAirTreat,
      isHandPerched: f.perchedOnHand,
      perchedHandSide: f.perchedHandSide,
      roostLabel: activeRoost?.label ?? (isWallClinging ? (f.activeWallCling?.label ?? 'wall') : null),
      isWallClinging,
      wallNormalX: isWallClinging ? f.activeWallCling!.nx : 0,
      wallNormalZ: isWallClinging ? f.activeWallCling!.nz : 0,
      groomZone: this.state === 'GROOMING_PREEN' ? g.activeGroomZone : null,
      hoopCombo: f.hoopCombo,
      isUnderTable,
      underTableCrouch: h.crouchBlend,
      overheadCeilingY,
      hideoutLabel: activeHideout?.label ?? null,
      thoughtBubble: b.activeThought,
      thoughtBubbleIsGolden,
      thoughtBubbleSource: thoughtSource,
      activeDesireCategory: b.activeDesireCategory,
      pendingMilestone: getPendingMilestone(this.profile),
      activeTrick: this.state === 'TRICK' ? c.activeTrick : null,
      activeSurprise: this.state === 'SURPRISE_EMOTE' ? c.activeSurprise : null,
      sneezeInhaling:
        (this.state === 'SNEEZING' && !c.sneezeBlasted) ||
        (this.state === 'SNOW_REACT' &&
          !w.reactActionSent &&
          ((w.reactKind === 'brain_freeze' && w.reactPhase === 2) ||
            (w.reactKind === 'nose_boop' && w.reactPhase === 1))),
      snowReactKind: this.state === 'SNOW_REACT' ? w.reactKind : null,
      snowReactPhase: this.state === 'SNOW_REACT' ? w.reactPhase : 0,
      snowmanSmashPhase: this.state === 'SNOWMAN_SMASH' ? w.snowmanSmashPhase : null,
      xylophoneNoteNonce: c.xylophoneNoteNonce,
      bandBeatNonce: p.bandBeatNonce,
      slowPetCalm01: Math.max(0, Math.min(1, p.slowPetSec / 2.6)),
      buddyFarewellProgress01:
        this.state === 'BUDDY_FAREWELL'
          ? Math.max(0, Math.min(1, this.stateTimer / Math.max(0.1, p.farewellDuration)))
          : 0,
      lookAtPlayer:
        lookAtWorldPoint === null &&
        (this.state === 'IDLE' ||
          this.state === 'HAND_PERCHED' ||
          this.state === 'HIGH_ROOSTED' ||
          this.state === 'WALL_CLINGING' ||
          this.state === 'CLAP_RECALL' ||
          this.state === 'GROOMING_PREEN' ||
          this.state === 'EGG_HATCHING' ||
          this.state === 'HAPPY_HOP' ||
          this.state === 'TRICK' ||
          this.state === 'PETTED' ||
          this.state === 'TICKLED' ||
          this.state === 'FETCH_RETURN' ||
          this.state === 'UNDER_HIDE' ||
          this.state === 'UNDER_PEEK' ||
          this.state === 'HIDE_POUNCE_OUT' ||
          this.state === 'BUDDY_GATHER_POSE' ||
          this.state === 'BUDDY_BAND_JAM' ||
          this.state === 'BUDDY_FAREWELL' ||
          this.state === 'TABLE_PEEK' ||
          this.state === 'NECK_HUG' ||
          this.state === 'STOMP_DANCE' ||
          this.state === 'TUG_TUMBLE' ||
          this.state === 'TUG_RETURN' ||
          this.state === 'GIFT_BRING'),
      lookAtWorldPoint,
    };
  }
}
