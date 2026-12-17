/**
 * Mind-to-Body Bridge (`src/core/brain/mindHandlers.ts`).
 *
 * Connects the pure-TS leaf `src/core/mind/` deliberation & beat runner
 * to `PetBrain`'s locomotion, animation clipNonce, facial morphs, gaze lookAt,
 * and world events — while keeping `AUTONOMOUS_BEAT` tier `'calm'` so any player
 * tap, toy, pet, or bedtime interrupts instantaneously with zero leaked state.
 */

import { getPendingMilestone } from '../domain/bondProgression.ts';
import { getPersonalityQuirk } from '../domain/bondingV3.ts';
import { getMoodScore, type PetMood, type ThoughtBubbleKind } from '../domain/petState.ts';
import type { SpeciesId } from '../domain/species.ts';
import {
  clampToPlayArea,
  findFloorPathDetailed,
  type RoomPlayArea,
  type Vec2,
} from '../navigation/roomGraph.ts';
import { faceToward, followPath, resetStuckTracker } from './locomotion.ts';
import { MIND_ACTIVITY_CATALOG } from '../mind/activityCatalog.ts';
import {
  abortBeatActivity,
  createBeatRunnerState,
  createBeatStepOutput,
  resetBeatRunnerState,
  startBeatActivity,
  stepBeatRunner,
} from '../mind/beatRunner.ts';
import {
  createMindDecisionTrace,
  resetMindDecisionTrace,
  selectBestMindActivity,
  type MindDeliberationContext,
} from '../mind/mindScorer.ts';
import { createRoomInterestPool, populateRoomInterests } from '../mind/roomInterestCatalog.ts';
import {
  createShortTermMemory,
  getMostRecentMemoryAge,
  recordMemory,
  resetShortTermMemory,
  stepMemoryAges,
} from '../mind/shortTermMemory.ts';
import { getSpeciesMindProfile } from '../mind/speciesMindProfiles.ts';
import {
  createMindEnvironmentSnapshot,
  resetMindEnvironmentSnapshot,
  type ActivityCooldownSlot,
  type ActivityId,
  type ActivitySpec,
  type BeatStepOutput,
  type ContagionSignal,
  type MemoryEventKind,
  type MindEnvironmentSnapshot,
  type MindRuntimeState,
  type RoomInterest,
} from '../mind/types.ts';
import type { BrainContext, BrainSnapshot, DinoClipName, StateStepFn, WorldPoint3 } from './types.ts';

export function createSnapshotScratch(): BrainSnapshot {
  return {
    state: 'EGG_IDLE',
    clip: 'idle',
    clipNonce: 0,
    mood: 'curious',
    moodIntensity: 0.5,
    tummyFullness01: 0,
    boutProgress01: 0,
    waitingForHeldTreat: false,
    awaitingHighFive: false,
    carryingGiftKind: null,
    quirk: null,
    hasReunionSpark: false,
    isSlowChewing: false,
    eatingTreatType: null,
    eatingTreatId: null,
    eatingBiteStage: 0,
    eatingGulping: false,
    fullTummyDeclineActive: false,
    menuAnticipationActive: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    scale: 1,
    eggTapProgress: 0,
    carryingBall: false,
    carryingBasketToyKind: null,
    carryingTugRope: false,
    tugTension01: 0,
    tugLift01: 0,
    carryingTreasure: false,
    carryingSnowballInTalons: false,
    snoutSnowVisible: false,
    hornSnowVisible: false,
    neckSnowVisible: false,
    stackedRingsCount: 0,
    currentSurfaceId: null,
    airborneHeight: 0,
    isFlying: false,
    isHandPerched: false,
    perchedHandSide: null,
    roostLabel: null,
    isWallClinging: false,
    wallNormalX: 0,
    wallNormalZ: 0,
    groomZone: null,
    hoopCombo: 0,
    isUnderTable: false,
    underTableCrouch: 0,
    overheadCeilingY: null,
    hideoutLabel: null,
    thoughtBubble: null,
    thoughtBubbleIsGolden: false,
    thoughtBubbleSource: null,
    activeDesireCategory: null,
    pendingMilestone: null,
    activeTrick: null,
    activeSurprise: null,
    sneezeInhaling: false,
    snowReactKind: null,
    snowReactPhase: 0,
    snowmanSmashPhase: null,
    xylophoneNoteNonce: 0,
    bandBeatNonce: 0,
    fishCatchAnimScale: 1,
    fishCatchImpactNonce: 0,
    playFlourish: 'none',
    slowPetCalm01: 0,
    buddyFarewellProgress01: 0,
    beatMorphMood: null,
    activeMindActivityId: null,
    contactReaction: null,
    lookAtPlayer: false,
    lookAtWorldPoint: null,
  };
}

export function createMindRuntimeState(speciesId: SpeciesId): MindRuntimeState {
  const profile = getSpeciesMindProfile(speciesId);
  const cooldowns: ActivityCooldownSlot[] = [];
  for (let i = 0; i < MIND_ACTIVITY_CATALOG.length; i++) {
    cooldowns.push({ id: MIND_ACTIVITY_CATALOG[i].id, remainingSec: 0 });
  }
  return {
    memory: createShortTermMemory(),
    interestPool: createRoomInterestPool(),
    runner: createBeatRunnerState(),
    stepOut: createBeatStepOutput(),
    trace: createMindDecisionTrace(),
    env: createMindEnvironmentSnapshot(),
    cooldowns,
    energyRhythm: profile.energyBaseline,
    deliberationCooldownSec: 3.2,
    activeMorph: null,
    activeThought: null,
    activeClip: 'idle',
    activeGaze: 'ahead',
    focusPoint: { x: 0, y: 0, z: 0 },
    lastPlayerX: 0,
    lastPlayerZ: 0,
    hasLastPlayerPos: false,
    inferredPlayerIdleSec: 0,
    pepperCautionTreatId: null,
    pepperCautionTimer: 0,
    contagionActive: false,
    contagionKind: 'open_floor',
    contagionLabel: '',
    contagionPos: { x: 0, y: 0, z: 0 },
  };
}

export function resetMindRuntimeState(mind: MindRuntimeState, speciesId: SpeciesId): void {
  const profile = getSpeciesMindProfile(speciesId);
  resetShortTermMemory(mind.memory);
  mind.interestPool.count = 0;
  resetBeatRunnerState(mind.runner);
  mind.stepOut.status = 'idle';
  mind.stepOut.beatChanged = false;
  mind.stepOut.needMove = false;
  mind.stepOut.thoughtBubble = null;
  mind.stepOut.emitChirpEnergy = 0;
  mind.stepOut.emitPropAction = 'none';
  mind.stepOut.emitSparkle = 'none';
  resetMindDecisionTrace(mind.trace);
  resetMindEnvironmentSnapshot(mind.env);
  for (let i = 0; i < mind.cooldowns.length; i++) {
    mind.cooldowns[i].remainingSec = 0;
  }
  mind.energyRhythm = profile.energyBaseline;
  mind.deliberationCooldownSec = 3.2;
  mind.activeMorph = null;
  mind.activeThought = null;
  mind.activeClip = 'idle';
  mind.activeGaze = 'ahead';
  mind.focusPoint.x = 0;
  mind.focusPoint.y = 0;
  mind.focusPoint.z = 0;
  mind.lastPlayerX = 0;
  mind.lastPlayerZ = 0;
  mind.hasLastPlayerPos = false;
  mind.inferredPlayerIdleSec = 0;
  mind.pepperCautionTreatId = null;
  mind.pepperCautionTimer = 0;
  mind.contagionActive = false;
  mind.contagionKind = 'open_floor';
  mind.contagionLabel = '';
  mind.contagionPos.x = 0;
  mind.contagionPos.y = 0;
  mind.contagionPos.z = 0;
}

export function syncMindEnvironment(ctx: BrainContext, incoming: MindEnvironmentSnapshot | undefined): void {
  if (!incoming) return;
  const dst = ctx.mind.env;
  dst.timeOfDay = incoming.timeOfDay;
  dst.sunbeamActive = incoming.sunbeamActive;
  dst.sunbeamX = incoming.sunbeamX;
  dst.sunbeamY = incoming.sunbeamY;
  dst.sunbeamZ = incoming.sunbeamZ;
  dst.nestPondUnlocked = incoming.nestPondUnlocked;
  dst.nestToadstoolUnlocked = incoming.nestToadstoolUnlocked;
  dst.idleBallActive = incoming.idleBallActive;
  dst.idleBallX = incoming.idleBallX;
  dst.idleBallY = incoming.idleBallY;
  dst.idleBallZ = incoming.idleBallZ;
  dst.idleMelonActive = incoming.idleMelonActive;
  dst.idleMelonX = incoming.idleMelonX;
  dst.idleMelonY = incoming.idleMelonY;
  dst.idleMelonZ = incoming.idleMelonZ;
  dst.livingRoomVisible = incoming.livingRoomVisible;
  dst.livingRoomBlocksStacked = incoming.livingRoomBlocksStacked;
  dst.livingRoomRecordPlaying = incoming.livingRoomRecordPlaying;
  dst.livingRoomStarGlobeOn = incoming.livingRoomStarGlobeOn;
  dst.toyBasketPlaced = incoming.toyBasketPlaced;
  dst.toyBasketX = incoming.toyBasketX;
  dst.toyBasketY = incoming.toyBasketY;
  dst.toyBasketZ = incoming.toyBasketZ;
  dst.toyBasketHasActiveToy = incoming.toyBasketHasActiveToy;
  dst.playerIdleSec = incoming.playerIdleSec;
  dst.playerMovedRecently = incoming.playerMovedRecently;
  dst.playerLookingAtDino = incoming.playerLookingAtDino;
}

export function recordMindEvent(ctx: BrainContext, kind: MemoryEventKind, tag: string): void {
  recordMemory(ctx.mind.memory, kind, tag);
  if (kind === 'was_petted' || kind === 'played_fetch') {
    ctx.mind.inferredPlayerIdleSec = 0;
  }
}

/**
 * Short-Term Comedic Memory (#6 preview): if this dino sneezed from a Spicy Pepper within the last
 * 90 seconds, returns `true` during a brief 0.65 s suspicious-sniff pause before biting a new pepper!
 */
export function stepSpicyPepperCaution(ctx: BrainContext, treatId: number, dt: number): boolean {
  const mind = ctx.mind;
  if (getMostRecentMemoryAge(mind.memory, 'sneeze_pepper') > 90) return false;
  if (mind.pepperCautionTreatId !== treatId) {
    mind.pepperCautionTreatId = treatId;
    mind.pepperCautionTimer = 0.65;
    ctx.clipNonce += 1;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.45 });
    ctx.pendingEvents.push({
      type: 'mind_beat_fx',
      style: 'question',
      x: ctx.x,
      y: ctx.y + 0.34,
      z: ctx.z,
    });
    return true;
  }
  if (mind.pepperCautionTimer > 0) {
    mind.pepperCautionTimer = Math.max(0, mind.pepperCautionTimer - dt);
    return mind.pepperCautionTimer > 0;
  }
  return false;
}

function setActivityCooldown(mind: MindRuntimeState, id: ActivityId, seconds: number): void {
  for (let i = 0; i < mind.cooldowns.length; i++) {
    if (mind.cooldowns[i].id === id) {
      mind.cooldowns[i].remainingSec = Math.max(mind.cooldowns[i].remainingSec, seconds);
      return;
    }
  }
}

export function abortAutonomousBeat(ctx: BrainContext): void {
  const mind = ctx.mind;
  if (mind.runner.active) {
    abortBeatActivity(mind.runner, mind.stepOut);
  }
  mind.activeMorph = null;
  mind.activeThought = null;
  mind.activeClip = 'idle';
  mind.activeGaze = 'ahead';
  mind.contagionActive = false;
  mind.trace.beatKind = null;
}

export function abortDirectedBeat(ctx: BrainContext): void {
  if (ctx.state === 'AUTONOMOUS_BEAT') {
    abortAutonomousBeat(ctx);
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nav.pathQueue = [];
    ctx.nav.isRunning = false;
    ctx.core.playAction.wanderStyle = 'normal';
  }
}

/**
 * Starts a Playdate-directed cartoon story activity on this brain through the shared
 * `AUTONOMOUS_BEAT` runner (preserving instant 1-tap player interruptibility & bounded durations).
 */
export function startDirectedBeatActivity(
  ctx: BrainContext,
  activity: ActivitySpec,
  interest: RoomInterest | null,
  area: RoomPlayArea,
  forcePreempt = false,
): boolean {
  if (!ctx.isHatchedAndReady() || ctx.isMidJump() || ctx.flight.perchedOnHand) return false;
  const canPreempt =
    forcePreempt &&
    (ctx.isCalmRoam() ||
      ctx.state === 'APPROACH_PLAYER' ||
      ctx.state === 'HAPPY_HOP' ||
      ctx.state === 'SURPRISE_EMOTE');
  if ((!ctx.isCalmRoam() && !canPreempt) || ctx.core.wantNap) return false;
  if (
    activity.requiresGround &&
    (ctx.isFlyingState() ||
      ctx.nav.currentSurfaceId !== null ||
      ctx.flight.currentRoostId !== null ||
      ctx.state === 'WALL_CLINGING')
  ) {
    return false;
  }

  const mind = ctx.mind;
  if (mind.runner.active) {
    abortAutonomousBeat(ctx);
  }
  const started = startBeatActivity(
    mind.runner,
    mind.stepOut,
    activity,
    interest,
    ctx.profile.speciesId,
    ctx.x,
    ctx.y,
    ctx.z,
  );
  if (!started) return false;

  resetMindDecisionTrace(mind.trace);
  mind.trace.chosenId = activity.id;
  mind.trace.chosenLabel = activity.label;
  mind.trace.chosenScore = 1.0;
  mind.trace.reason = 'playdate_story';
  mind.trace.beatIndex = 0;
  mind.trace.beatCount = activity.beats.length;
  mind.trace.beatKind = activity.beats[0]?.kind ?? null;

  ctx.state = 'AUTONOMOUS_BEAT';
  ctx.stateTimer = 0;
  applyBeatEntrySideEffects(ctx, area, mind.stepOut);
  // Directed story beats do not re-broadcast solo contagion to prevent feedback loops
  mind.contagionActive = false;
  return true;
}

const CONTAGION_SCRATCH = { kind: 'open_floor' as RoomInterest['kind'], label: '', x: 0, y: 0, z: 0 };

export function getActiveContagionSignal(ctx: BrainContext): Readonly<ContagionSignal> | null {
  const mind = ctx.mind;
  if (ctx.state !== 'AUTONOMOUS_BEAT' || !mind.contagionActive) return null;
  CONTAGION_SCRATCH.kind = mind.contagionKind;
  CONTAGION_SCRATCH.label = mind.contagionLabel;
  CONTAGION_SCRATCH.x = mind.contagionPos.x;
  CONTAGION_SCRATCH.y = mind.contagionPos.y;
  CONTAGION_SCRATCH.z = mind.contagionPos.z;
  return CONTAGION_SCRATCH;
}

/**
 * Runs once per tick from `PetBrain.stepCooldownsAndTimers()`.
 * Guarantees structural zero-leak cleanup whenever any external state interrupts `AUTONOMOUS_BEAT`.
 */
export function stepMindBackground(ctx: BrainContext, dt: number, playerPos: Vec2): void {
  const mind = ctx.mind;
  stepMemoryAges(mind.memory, dt);

  if (mind.deliberationCooldownSec > 0) {
    mind.deliberationCooldownSec = Math.max(0, mind.deliberationCooldownSec - dt);
  }
  for (let i = 0; i < mind.cooldowns.length; i++) {
    if (mind.cooldowns[i].remainingSec > 0) {
      mind.cooldowns[i].remainingSec = Math.max(0, mind.cooldowns[i].remainingSec - dt);
    }
  }

  // Gently recover energyRhythm toward the species baseline so watching has natural ebb & flow
  const baseline = getSpeciesMindProfile(ctx.profile.speciesId).energyBaseline;
  mind.energyRhythm += (baseline - mind.energyRhythm) * Math.min(1, dt * 0.045);

  // Track fallback player idle duration using an anchor so normal walking resets idle cleanly!
  if (!ctx.isCalmForPlaydate() && ctx.state !== 'SLEEPING') {
    mind.inferredPlayerIdleSec = 0;
    mind.lastPlayerX = playerPos.x;
    mind.lastPlayerZ = playerPos.z;
    mind.hasLastPlayerPos = true;
  } else if (!mind.hasLastPlayerPos) {
    mind.lastPlayerX = playerPos.x;
    mind.lastPlayerZ = playerPos.z;
    mind.hasLastPlayerPos = true;
  } else {
    const moved = Math.hypot(playerPos.x - mind.lastPlayerX, playerPos.z - mind.lastPlayerZ);
    if (moved > 0.16) {
      mind.inferredPlayerIdleSec = 0;
      mind.lastPlayerX = playerPos.x;
      mind.lastPlayerZ = playerPos.z;
    } else {
      mind.inferredPlayerIdleSec = Math.min(600, mind.inferredPlayerIdleSec + dt);
    }
  }

  // Structural guarantee: if ANY stimulus/trick/bedtime/playdate preempted AUTONOMOUS_BEAT, clean up immediately!
  if (ctx.state !== 'AUTONOMOUS_BEAT' && (mind.runner.active || mind.activeMorph !== null)) {
    abortAutonomousBeat(ctx);
  }
  if (ctx.state !== 'SEEK_TREAT' && mind.pepperCautionTimer > 0) {
    mind.pepperCautionTimer = 0;
  }
}

function getMoodForBeatThought(kind: ThoughtBubbleKind): PetMood | null {
  if (kind === 'pet_heart') return 'affectionate';
  if (kind === 'curious_sparkle' || kind === 'trick_star') return 'curious';
  if (kind === 'sleep_moon') return 'sleepy';
  if (kind === 'play_ball' || kind === 'play_melon' || kind === 'play_bubbles' || kind === 'music_note') {
    return 'playful';
  }
  return null;
}

function applyBeatEntrySideEffects(ctx: BrainContext, area: RoomPlayArea, out: BeatStepOutput): void {
  const mind = ctx.mind;
  mind.activeClip = out.clip;
  mind.activeMorph = out.morph;
  mind.activeThought = out.thoughtBubble;
  mind.activeGaze = out.gaze;
  mind.focusPoint.x = out.targetX;
  mind.focusPoint.y = out.targetY;
  mind.focusPoint.z = out.targetZ;

  mind.trace.beatIndex = mind.runner.beatIndex;
  mind.trace.beatKind = out.beatKind;

  if (out.beatChanged) {
    ctx.clipNonce += 1;
    if (
      out.thoughtBubble !== null &&
      ctx.bond.activeThought === null &&
      ctx.bond.activeDesireCategory === null &&
      getPendingMilestone(ctx.profile) === null &&
      ctx.bond.thoughtCooldownTimer <= 0 &&
      ctx.bond.desireCooldownTimer > 12.0
    ) {
      const moodKey = getMoodForBeatThought(out.thoughtBubble);
      const blockedByMoodCooldown = moodKey !== null && ctx.bond.moodThoughtCooldowns[moodKey] > 0;
      const moodStrongEnough = moodKey !== null ? getMoodScore(ctx.moods, moodKey) >= 0.56 : true;
      if (!blockedByMoodCooldown && moodStrongEnough) {
        ctx.bond.activeThought = out.thoughtBubble;
        ctx.bond.thoughtSource = 'mood';
        ctx.bond.thoughtVisibleTimer = 3.0;
      }
    }
    if (out.emitChirpEnergy > 0) {
      ctx.pendingEvents.push({ type: 'chirp', energy: out.emitChirpEnergy });
    }
    if (out.emitSparkle !== 'none') {
      ctx.pendingEvents.push({
        type: 'mind_beat_fx',
        style: out.emitSparkle,
        x: ctx.x,
        y: ctx.y + 0.32,
        z: ctx.z,
      });
    }
    if (out.needMove) {
      const goal = clampToPlayArea(area, out.approachX, out.approachZ);
      const res = findFloorPathDetailed(area, ctx.x, ctx.z, goal.x, goal.z);
      ctx.nav.pathQueue = res.path;
      ctx.nav.lastPathReachable = res.reachable;
      ctx.nav.isRunning = out.moveStyle === 'run' || out.moveStyle === 'zoomie';
      ctx.core.playAction.wanderStyle =
        out.moveStyle === 'sniff' ? 'sniff' : out.moveStyle === 'zoomie' ? 'zoomie' : 'normal';
      resetStuckTracker(ctx);
    } else {
      ctx.nav.pathQueue = [];
      ctx.nav.isRunning = false;
      ctx.core.playAction.wanderStyle = 'normal';
    }

    // Publish lightweight curiosity contagion signal on solo notice/act beats only (never re-broadcast directed stories!)
    if (mind.trace.reason !== 'playdate_story' && (out.beatKind === 'notice' || out.beatKind === 'act')) {
      mind.contagionActive = true;
      mind.contagionKind = mind.runner.interestKind;
      mind.contagionLabel = mind.runner.interestLabel;
      mind.contagionPos.x = out.targetX;
      mind.contagionPos.y = out.targetY;
      mind.contagionPos.z = out.targetZ;
    } else {
      mind.contagionActive = false;
    }
  }
}

type MutableDelibCtx = { -readonly [K in keyof MindDeliberationContext]: MindDeliberationContext[K] };

const DELIB_CTX_SCRATCH = {
  speciesId: 'rex_baby',
  moods: { curiosity: 0.5, playfulness: 0.5, hunger: 0.2, sleepiness: 0.2, affection: 0.5 },
  bondLevel: 1,
  quirk: null,
  energyRhythm: 0.5,
  timeOfDay: 'afternoon',
  playerIdleSec: 0,
  dinoX: 0,
  dinoZ: 0,
  playerX: 0,
  playerZ: 1.5,
  isFlying: false,
  onElevatedSurface: false,
  interests: createRoomInterestPool(),
  memory: createShortTermMemory(),
  cooldowns: [] as readonly ActivityCooldownSlot[],
  rng: Math.random,
} as MutableDelibCtx;

/**
 * Deliberates via `DinoMind` utility scorer and starts a multi-beat `AUTONOMOUS_BEAT`
 * if an eligible activity scores above threshold. Returns `false` to let `stepIdle`
 * fall back cleanly to classic wander/hop/hide/flight rhythms.
 */
export function tryStartAutonomousMindActivity(
  ctx: BrainContext,
  area: RoomPlayArea,
  playerPos: Vec2,
): boolean {
  const mind = ctx.mind;
  if (mind.deliberationCooldownSec > 0 || ctx.core.wantNap) return false;
  if (
    ctx.state !== 'IDLE' ||
    ctx.isFlyingState() ||
    ctx.flight.perchedOnHand ||
    ctx.flight.currentRoostId !== null
  ) {
    return false;
  }

  const effectiveIdleSec = Math.max(mind.env.playerIdleSec, mind.inferredPlayerIdleSec);
  populateRoomInterests(
    mind.interestPool,
    area,
    mind.env,
    ctx.x,
    ctx.z,
    playerPos.x,
    playerPos.z,
    ctx.nav.nestX,
    ctx.nav.nestZ,
    effectiveIdleSec,
  );

  DELIB_CTX_SCRATCH.speciesId = ctx.profile.speciesId;
  DELIB_CTX_SCRATCH.moods = ctx.moods;
  DELIB_CTX_SCRATCH.bondLevel = ctx.profile.bondLevel;
  DELIB_CTX_SCRATCH.quirk = getPersonalityQuirk(ctx.profile.bondV3);
  DELIB_CTX_SCRATCH.energyRhythm = mind.energyRhythm;
  DELIB_CTX_SCRATCH.timeOfDay = mind.env.timeOfDay;
  DELIB_CTX_SCRATCH.playerIdleSec = effectiveIdleSec;
  DELIB_CTX_SCRATCH.dinoX = ctx.x;
  DELIB_CTX_SCRATCH.dinoZ = ctx.z;
  DELIB_CTX_SCRATCH.playerX = playerPos.x;
  DELIB_CTX_SCRATCH.playerZ = playerPos.z;
  DELIB_CTX_SCRATCH.isFlying = ctx.isFlyingState();
  DELIB_CTX_SCRATCH.onElevatedSurface =
    ctx.nav.currentSurfaceId !== null || ctx.flight.currentRoostId !== null;
  DELIB_CTX_SCRATCH.livingRoomVisible = mind.env.livingRoomVisible;
  DELIB_CTX_SCRATCH.interests = mind.interestPool;
  DELIB_CTX_SCRATCH.memory = mind.memory;
  DELIB_CTX_SCRATCH.cooldowns = mind.cooldowns;
  DELIB_CTX_SCRATCH.rng = ctx.rng;

  const picked = selectBestMindActivity(DELIB_CTX_SCRATCH, mind.trace);

  if (!picked) return false;

  const started = startBeatActivity(
    mind.runner,
    mind.stepOut,
    picked.activity,
    picked.interest,
    ctx.profile.speciesId,
    ctx.x,
    ctx.y,
    ctx.z,
  );
  if (!started) return false;

  ctx.state = 'AUTONOMOUS_BEAT';
  ctx.stateTimer = 0;
  applyBeatEntrySideEffects(ctx, area, mind.stepOut);
  return true;
}

export const stepAutonomousBeat: StateStepFn = (ctx, dt, area, playerPos, cfg) => {
  const mind = ctx.mind;
  if (!mind.runner.active || !mind.runner.activity) {
    abortAutonomousBeat(ctx);
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.2;
    return;
  }

  const activeActivity = mind.runner.activity;
  if (
    activeActivity.requiredInterest !== null &&
    activeActivity.requiredInterest.startsWith('room_') &&
    !mind.env.livingRoomVisible
  ) {
    abortDirectedBeat(ctx);
    return;
  }
  const activeInterestId = mind.runner.interestId;
  const out = mind.stepOut;

  let moveStatus: 'moving' | 'arrived' | 'stuck' = 'arrived';
  if (out.needMove) {
    const dist = Math.hypot(out.approachX - ctx.x, out.approachZ - ctx.z);
    if (dist <= out.stopDistM) {
      moveStatus = 'arrived';
      ctx.nav.pathQueue = [];
      ctx.nav.isRunning = false;
    } else {
      const styleMult =
        out.moveStyle === 'sniff'
          ? 0.78
          : out.moveStyle === 'stalk'
            ? 0.66
            : out.moveStyle === 'zoomie'
              ? 1.16
              : 1.0;
      const baseSpeed =
        out.moveStyle === 'run' || out.moveStyle === 'zoomie' ? cfg.runSpeedMps : cfg.walkSpeedMps;
      const stepRes = followPath(ctx, area, baseSpeed * styleMult, dt, ctx.nav.isRunning);
      if (stepRes === 'arrived') {
        const remain = Math.hypot(out.approachX - ctx.x, out.approachZ - ctx.z);
        moveStatus = remain <= out.stopDistM + 0.25 ? 'arrived' : 'stuck';
      } else {
        moveStatus = stepRes;
      }
    }
  } else {
    if (out.gaze === 'player') {
      faceToward(ctx, playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.15);
    } else if (out.gaze === 'interest') {
      faceToward(ctx, out.targetX, out.targetZ, dt, cfg.turnSpeedRadPerSec * 1.45);
    }
  }

  stepBeatRunner(mind.runner, out, dt, ctx.profile.speciesId, moveStatus);

  if (out.emitPropAction !== 'none') {
    ctx.pendingEvents.push({
      type: 'mind_prop_poke',
      action: out.emitPropAction,
      x: out.targetX,
      y: out.targetY,
      z: out.targetZ,
      fromX: ctx.x,
      fromZ: ctx.z,
      toPlayerX: playerPos.x,
      toPlayerZ: playerPos.z,
    });
  }

  if (out.status === 'completed') {
    const profile = getSpeciesMindProfile(ctx.profile.speciesId);
    recordMemory(mind.memory, 'activity_done', activeActivity.id);
    if (activeInterestId) {
      recordMemory(mind.memory, 'visited_interest', activeInterestId);
    }
    setActivityCooldown(mind, activeActivity.id, activeActivity.cooldownSec);
    mind.energyRhythm = Math.max(0.05, Math.min(0.98, mind.energyRhythm + activeActivity.energyDelta));
    mind.deliberationCooldownSec =
      profile.idlePauseMinSec + ctx.rng() * (profile.idlePauseMaxSec - profile.idlePauseMinSec);
    abortAutonomousBeat(ctx);
    ctx.nav.pathQueue = [];
    ctx.nav.isRunning = false;
    ctx.core.playAction.wanderStyle = 'normal';
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 1.4 + ctx.rng() * 1.6;
    return;
  }

  if (out.status === 'aborted' || out.status === 'idle') {
    setActivityCooldown(mind, activeActivity.id, Math.max(6, activeActivity.cooldownSec * 0.4));
    mind.deliberationCooldownSec = 1.6;
    abortAutonomousBeat(ctx);
    ctx.nav.pathQueue = [];
    ctx.nav.isRunning = false;
    ctx.core.playAction.wanderStyle = 'normal';
    ctx.state = 'IDLE';
    ctx.stateTimer = 0;
    ctx.nextActionDelay = 0.9 + ctx.rng() * 1.0;
    return;
  }

  applyBeatEntrySideEffects(ctx, area, out);
};

export function getAutonomousBeatClip(ctx: BrainContext): DinoClipName {
  return ctx.mind.activeClip;
}

export function getSeekTreatClip(ctx: BrainContext): DinoClipName {
  if (ctx.flight.seekingAirTreat) return 'fly_flap';
  if (ctx.mind.pepperCautionTimer > 0) return 'curious_tilt';
  return ctx.core.waitingForHeldTreat ? 'idle' : 'run';
}

export function getAutonomousBeatLookAt(ctx: BrainContext, out: WorldPoint3): WorldPoint3 | null {
  const mind = ctx.mind;
  if (!mind.runner.active) return null;
  if (mind.activeGaze === 'interest') {
    out.x = mind.focusPoint.x;
    out.y = mind.focusPoint.y;
    out.z = mind.focusPoint.z;
    return out;
  }
  if (mind.activeGaze === 'sky') {
    out.x = ctx.x + Math.sin(ctx.yaw) * 0.9;
    out.y = ctx.y + 1.35;
    out.z = ctx.z + Math.cos(ctx.yaw) * 0.9;
    return out;
  }
  if (mind.activeGaze === 'ahead') {
    out.x = ctx.x + Math.sin(ctx.yaw) * 1.4;
    out.y = ctx.y + 0.34;
    out.z = ctx.z + Math.cos(ctx.yaw) * 1.4;
    return out;
  }
  // `'player'` returns null so STATE_SPECS.AUTONOMOUS_BEAT.lookAtPlayer tracks the player's eyes!
  return null;
}
