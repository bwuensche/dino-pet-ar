import { getSpeciesConfig } from './species.ts';
import {
  addBondXp,
  createInitialMoods,
  getDominantMood,
  getPetScale,
  isReturningAfterBreak,
  stepCozyMoods,
  syncUnlocksForLevel,
  TRICK_CATALOG,
  type MoodScores,
  type PetMood,
  type PetProfile,
  type TrickId,
} from './petState.ts';
import {
  clampToHopSurface,
  clampToPlayArea,
  findFloorPath,
  findHopSurfaceAt,
  getHopSurfaceById,
  hasClearFloorLine,
  nearestLaunchPoint,
  sampleHopSurfacePoint,
  sampleWanderPoint,
  stepFloorSafe,
  type HopSurface,
  type RoomPlayArea,
  type Vec2,
} from './roomGraph.ts';

export type BrainState =
  | 'EGG_IDLE'
  | 'EGG_HATCHING'
  | 'IDLE'
  | 'WANDER'
  | 'APPROACH_PLAYER'
  | 'HAPPY_HOP'
  | 'PETTED'
  | 'TICKLED'
  | 'SEEK_TREAT'
  | 'EATING'
  | 'SNEEZING'
  | 'FETCH_CHASE'
  | 'FETCH_RETURN'
  | 'FIREFLY_STALK'
  | 'FIREFLY_POUNCE'
  | 'HOP_APPROACH'
  | 'HOP_UP'
  | 'HOP_DOWN'
  | 'TRICK'
  | 'SLEEPING';

export type DinoClipName =
  | 'idle'
  | 'walk'
  | 'run'
  | 'happy_hop'
  | 'hatch_pop'
  | 'pet_purr'
  | 'tickle_squirm'
  | 'eat_chomp'
  | 'sneeze_puff'
  | 'stalk_crouch'
  | 'pounce'
  | 'sleep_loop'
  | 'jump_up'
  | 'jump_down'
  | 'trick_rawr'
  | 'trick_spin'
  | 'trick_highfive'
  | 'curious_tilt'
  | 'yawn_stretch'
  | 'happy_dance'
  | 'shy_peek';

export type PetZone = 'head' | 'chin' | 'belly';
export type TreatType = 'berry' | 'biscuit' | 'pepper';

export interface WorldPoint3 {
  x: number;
  y: number;
  z: number;
}

export interface TreatStimulus {
  type: TreatType;
  x: number;
  y: number;
  z: number;
  held: boolean;
}

export interface BallStimulus {
  active: boolean;
  carried: boolean;
  x: number;
  y: number;
  z: number;
}

export interface FireflyStimulus {
  active: boolean;
  x: number;
  y: number;
  z: number;
}

export type BrainEvent =
  | { type: 'egg_tap'; progress: number; taps: number; required: number }
  | { type: 'egg_hatch' }
  | { type: 'chirp'; energy: number }
  | { type: 'happy_hop' }
  | { type: 'footstep' }
  | { type: 'bond_level_up'; level: number }
  | { type: 'pet_purr'; zone: PetZone }
  | { type: 'tickle_giggle' }
  | { type: 'treat_consumed'; treat: TreatType }
  | { type: 'sneeze_inhale' }
  | { type: 'sneeze_blast' }
  | { type: 'ball_pickup' }
  | { type: 'ball_drop'; x: number; z: number }
  | { type: 'firefly_pounce' }
  | { type: 'hop_jump'; direction: 'up' | 'down'; surfaceLabel: string }
  | { type: 'hop_land'; direction: 'up' | 'down' }
  | { type: 'trick_start'; trick: TrickId }
  | { type: 'tummy_rumble' }
  | { type: 'welcome_back' }
  | { type: 'sleep_zzz' };

export interface BrainSnapshot {
  state: BrainState;
  clip: DinoClipName;
  /** Monotonic counter incremented when a one-shot animation is explicitly triggered so repeats restart cleanly. */
  clipNonce: number;
  mood: PetMood;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  eggTapProgress: number;
  carryingBall: boolean;
  currentSurfaceId: string | null;
  /** Height in meters above the supporting surface (used to soften contact shadow while leaping). */
  airborneHeight: number;
  lookAtPlayer: boolean;
  lookAtWorldPoint: WorldPoint3 | null;
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class PetBrain {
  public readonly profile: PetProfile;
  public readonly moods: MoodScores;
  public state: BrainState;
  public x = 0;
  public y = 0;
  public z = 0;
  public yaw = 0;
  public carryingBall = false;
  public currentSurfaceId: string | null = null;

  private nestX: number;
  private nestZ: number;
  private eggTaps = 0;
  private stateTimer = 0;
  private nextActionDelay = 2.5;
  private stepAccum = 0;
  private pathQueue: Vec2[] = [];
  private isRunning = false;
  private pendingEvents: BrainEvent[] = [];
  private rng: () => number;

  // M2 interaction timers & active stimuli
  private petHoldTimer = 0;
  private petFeedbackCooldown = 0;
  private activeTreat: TreatStimulus | null = null;
  private treatWasHeld = false;
  private treatHoldGrace = 0;
  private waitingForHeldTreat = false;
  private eatingTreatType: TreatType = 'berry';
  private sneezeInhaled = false;
  private sneezeBlasted = false;
  private activeBall: BallStimulus | null = null;
  private activeFirefly: FireflyStimulus | null = null;
  private pounceStartX = 0;
  private pounceStartZ = 0;
  private pounceTargetX = 0;
  private pounceTargetZ = 0;
  private pounceCooldown = 0;
  private ballDropCooldown = 0;
  private zzzTimer = 0;
  private wantNap = false;

  // M3 Couch/Table Hopping state
  private pendingHopTarget: { surfaceId: string | null; launchPoint: Vec2; landingPoint: Vec2 } | null = null;
  private hopStart: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private hopEnd: WorldPoint3 = { x: 0, y: 0, z: 0 };
  private hopDuration = 0.72;
  private hopPeakExtra = 0.22;
  private hopDestinationSurfaceId: string | null = null;
  private hopLandingAction: (() => void) | null = null;
  private elevatedWandersLeft = 0;
  private repathTimer = 0;

  // M4+ Tricks, Emotes & Cozy Mood cues
  private activeTrick: TrickId = 'trick_rawr';
  private activeTrickDuration = 1.3;
  private trickCycleIdx = 0;
  private clipNonce = 0;
  private tummyRumbleCooldown = 12;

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
    this.nestX = nestPos.x;
    this.nestZ = nestPos.z;
    this.x = nestPos.x;
    this.y = floorY;
    this.z = nestPos.z;
    this.state = profile.hatched ? 'HAPPY_HOP' : 'EGG_IDLE';
    if (profile.hatched) {
      this.pendingEvents.push({ type: 'happy_hop' });
      this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
      if (isReturningAfterBreak(profile, nowMs)) {
        this.pendingEvents.push({ type: 'welcome_back' });
      }
    }
  }

  public setNestPosition(x: number, y: number, z: number): void {
    this.nestX = x;
    this.nestZ = z;
    this.x = x;
    this.y = y;
    this.z = z;
    this.currentSurfaceId = null;
    this.pathQueue = [];
    this.pendingHopTarget = null;
  }

  public tapEgg(): boolean {
    if (this.state !== 'EGG_IDLE') return false;
    const cfg = getSpeciesConfig(this.profile.speciesId);
    this.eggTaps += 1;
    const progress = Math.min(1, this.eggTaps / cfg.eggTapsToHatch);
    this.pendingEvents.push({
      type: 'egg_tap',
      progress,
      taps: this.eggTaps,
      required: cfg.eggTapsToHatch,
    });

    if (this.eggTaps >= cfg.eggTapsToHatch) {
      this.state = 'EGG_HATCHING';
      this.stateTimer = 0;
      this.profile.hatched = true;
      this.grantBond(25);
      this.pendingEvents.push({ type: 'egg_hatch' });
      return true;
    }
    return false;
  }

  public resetToEgg(nestPos: Vec2, floorY: number): void {
    this.profile.hatched = false;
    this.eggTaps = 0;
    this.carryingBall = false;
    this.currentSurfaceId = null;
    this.activeTreat = null;
    this.activeBall = null;
    this.activeFirefly = null;
    this.wantNap = false;
    this.pendingHopTarget = null;
    this.hopLandingAction = null;
    this.state = 'EGG_IDLE';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.nestX = nestPos.x;
    this.nestZ = nestPos.z;
    this.x = nestPos.x;
    this.y = floorY;
    this.z = nestPos.z;
  }

  public isHatchedAndReady(): boolean {
    return this.state !== 'EGG_IDLE' && this.state !== 'EGG_HATCHING';
  }

  private isMidJump(): boolean {
    return this.state === 'HOP_UP' || this.state === 'HOP_DOWN';
  }

  public applyPetting(zone: PetZone, dt: number): void {
    if (!this.isHatchedAndReady() || this.isMidJump()) return;
    if (this.state === 'EATING' || this.state === 'SNEEZING' || this.state === 'FIREFLY_POUNCE') return;

    this.wantNap = false;
    this.petHoldTimer = 0.65;
    const nextState: BrainState = zone === 'belly' ? 'TICKLED' : 'PETTED';
    if (this.state !== nextState) {
      this.state = nextState;
      this.stateTimer = 0;
      this.pathQueue = [];
      this.pendingHopTarget = null;
      this.petFeedbackCooldown = 0;
    }

    this.moods.affection = Math.min(1, this.moods.affection + dt * 0.25);
    this.moods.sleepiness = Math.max(0.05, this.moods.sleepiness - dt * 0.1);

    this.petFeedbackCooldown -= dt;
    if (this.petFeedbackCooldown <= 0) {
      this.petFeedbackCooldown = zone === 'belly' ? 0.55 : 0.7;
      this.grantBond(5);
      if (zone === 'belly') {
        this.pendingEvents.push({ type: 'tickle_giggle' });
      } else {
        this.pendingEvents.push({ type: 'pet_purr', zone });
      }
    }
  }

  public setTreatStimulus(treat: TreatStimulus | null): void {
    const nowHeld = Boolean(treat?.held);
    if (nowHeld && !this.treatWasHeld) {
      // Brief grace window when user first grabs a treat so it never vanishes on the grab frame
      this.treatHoldGrace = 0.4;
    }
    this.treatWasHeld = nowHeld;
    this.activeTreat = treat;
    if (!treat) {
      this.waitingForHeldTreat = false;
    }
    if (treat && this.isHatchedAndReady() && !this.isMidJump() && this.state !== 'EATING' && this.state !== 'SNEEZING') {
      this.wantNap = false;
      if (this.carryingBall) {
        this.dropBallHere();
      }
      if (this.state !== 'SEEK_TREAT' && this.state !== 'HOP_APPROACH') {
        this.state = 'SEEK_TREAT';
        this.stateTimer = 0;
        this.waitingForHeldTreat = false;
      }
    }
  }

  public setBallStimulus(ball: BallStimulus | null): void {
    this.activeBall = ball;
    if (!ball || !ball.active) {
      this.carryingBall = false;
      if (this.state === 'FETCH_CHASE' || this.state === 'FETCH_RETURN') {
        this.state = 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }

    if (
      !ball.carried &&
      !this.carryingBall &&
      this.ballDropCooldown <= 0 &&
      this.isHatchedAndReady() &&
      !this.isMidJump() &&
      this.state !== 'HAPPY_HOP' &&
      this.state !== 'EATING' &&
      this.state !== 'SNEEZING' &&
      this.state !== 'PETTED' &&
      this.state !== 'TICKLED' &&
      this.state !== 'SEEK_TREAT' &&
      this.state !== 'HOP_APPROACH'
    ) {
      this.wantNap = false;
      this.state = 'FETCH_CHASE';
      this.stateTimer = 0;
    }
  }

  public setFireflyStimulus(firefly: FireflyStimulus | null): void {
    this.activeFirefly = firefly;
    if (!firefly || !firefly.active) {
      if (this.state === 'FIREFLY_STALK') {
        this.state = 'IDLE';
        this.stateTimer = 0;
      }
      return;
    }

    if (
      this.isHatchedAndReady() &&
      !this.isMidJump() &&
      this.state !== 'EATING' &&
      this.state !== 'SNEEZING' &&
      this.state !== 'PETTED' &&
      this.state !== 'TICKLED' &&
      this.state !== 'SEEK_TREAT' &&
      this.state !== 'FETCH_CHASE' &&
      this.state !== 'FETCH_RETURN' &&
      this.state !== 'FIREFLY_POUNCE' &&
      this.state !== 'HOP_APPROACH'
    ) {
      this.wantNap = false;
      if (this.state !== 'FIREFLY_STALK') {
        this.state = 'FIREFLY_STALK';
        this.stateTimer = 0;
      }
    }
  }

  /**
   * Command the dino to playfully hop onto an elevated HopSurface (couch, coffee table, bed),
   * or hop back down to the floor if already perched on it!
   */
  public hopToSurface(area: RoomPlayArea, surfaceId: string, desiredLanding?: Vec2): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    const surface = getHopSurfaceById(area, surfaceId);
    if (!surface || surface.launchPoints.length === 0) return false;

    const landing = desiredLanding
      ? clampToHopSurface(surface, desiredLanding.x, desiredLanding.z)
      : sampleHopSurfacePoint(surface, this.rng);

    // Already on this elevated surface: just walk right over to the landing point!
    if (this.currentSurfaceId === surface.id) {
      this.pathQueue = [landing];
      this.isRunning = false;
      this.state = 'APPROACH_PLAYER';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'chirp', energy: 0.7 });
      return true;
    }

    // Perched on a *different* surface: hop down first, then chain hopping up!
    if (this.currentSurfaceId !== null) {
      this.initiateHopDown(area, () => {
        this.hopToSurface(area, surfaceId, landing);
      });
      return true;
    }

    // On floor: run A* path to nearest launch point, then jump up onto the surface!
    const launch = nearestLaunchPoint(surface, this.x, this.z);
    this.pendingHopTarget = {
      surfaceId: surface.id,
      launchPoint: launch,
      landingPoint: landing,
    };
    this.hopLandingAction = null;
    this.pathQueue = findFloorPath(area, this.x, this.z, launch.x, launch.z);
    this.isRunning = Math.hypot(launch.x - this.x, launch.z - this.z) > 0.9;
    this.state = 'HOP_APPROACH';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
    return true;
  }

  public hopDownToFloor(area: RoomPlayArea, onLanded?: () => void): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (this.currentSurfaceId === null) {
      onLanded?.();
      return false;
    }
    this.initiateHopDown(area, onLanded ?? null);
    return true;
  }

  private initiateHopDown(area: RoomPlayArea, onLanded: (() => void) | null): void {
    const surface = getHopSurfaceById(area, this.currentSurfaceId);
    if (!surface) {
      this.currentSurfaceId = null;
      this.y = area.floorY;
      onLanded?.();
      return;
    }

    const landingFloor = nearestLaunchPoint(surface, this.x, this.z);
    // Walk to the couch edge closest to the floor landing spot, then jump down!
    const edgePoint = clampToHopSurface(surface, landingFloor.x, landingFloor.z);
    this.pendingHopTarget = {
      surfaceId: null,
      launchPoint: edgePoint,
      landingPoint: landingFloor,
    };
    this.hopLandingAction = onLanded;
    this.pathQueue = [edgePoint];
    this.isRunning = false;
    this.state = 'HOP_APPROACH';
    this.stateTimer = 0;
  }

  private beginParabolicJump(
    area: RoomPlayArea,
    targetSurface: HopSurface | null,
    landingPt: Vec2,
    direction: 'up' | 'down',
  ): void {
    this.hopStart = { x: this.x, y: this.y, z: this.z };
    const endY = targetSurface ? targetSurface.surfaceY : area.floorY;
    this.hopEnd = { x: landingPt.x, y: endY, z: landingPt.z };
    this.hopDestinationSurfaceId = targetSurface ? targetSurface.id : null;
    this.hopDuration = direction === 'up' ? 0.74 : 0.64;
    this.hopPeakExtra = direction === 'up' ? 0.24 : 0.16;
    this.state = direction === 'up' ? 'HOP_UP' : 'HOP_DOWN';
    this.stateTimer = 0;
    this.pendingHopTarget = null;
    this.pathQueue = [];
    this.yaw = Math.atan2(this.hopEnd.x - this.hopStart.x, this.hopEnd.z - this.hopStart.z);
    this.pendingEvents.push({
      type: 'hop_jump',
      direction,
      surfaceLabel: targetSurface?.label ?? 'floor',
    });
    this.pendingEvents.push({ type: 'chirp', energy: direction === 'up' ? 0.92 : 0.7 });
  }

  public toggleNap(area?: RoomPlayArea): void {
    if (!this.isHatchedAndReady() || this.isMidJump()) return;
    if (this.state === 'SLEEPING') {
      this.wantNap = false;
      this.activeTrick = 'yawn_stretch';
      this.activeTrickDuration = 1.92;
      this.clipNonce += 1;
      this.state = 'TRICK';
      this.stateTimer = 0;
      this.pendingEvents.push({ type: 'trick_start', trick: 'yawn_stretch' });
      return;
    }
    this.wantNap = true;
    this.activeFirefly = null;
    if (this.carryingBall) this.dropBallHere();

    if (this.currentSurfaceId !== null && area) {
      // Hop down to floor first, then walk to Cozy Nest to sleep!
      this.initiateHopDown(area, () => {
        this.wantNap = true;
        this.pathQueue = findFloorPath(area, this.x, this.z, this.nestX, this.nestZ);
        this.isRunning = false;
        this.state = 'WANDER';
        this.stateTimer = 0;
      });
      return;
    }

    this.pathQueue = area
      ? findFloorPath(area, this.x, this.z, this.nestX, this.nestZ)
      : [{ x: this.nestX, z: this.nestZ }];
    this.isRunning = false;
    this.state = 'WANDER';
    this.stateTimer = 0;
  }

  public beckonTo(area: RoomPlayArea, targetX: number, targetZ: number, targetY?: number): void {
    if (!this.isHatchedAndReady() || this.isMidJump()) return;
    if (this.state === 'EATING' || this.state === 'SNEEZING') return;
    this.wantNap = false;

    // Check if the user tapped on an elevated HopSurface (e.g. sofa or coffee table!)
    const elevatedClick = targetY !== undefined && targetY > area.floorY + 0.16;
    const hitSurface = elevatedClick ? findHopSurfaceAt(area, targetX, targetZ, 0.08) : null;
    if (hitSurface) {
      this.hopToSurface(area, hitSurface.id, { x: targetX, z: targetZ });
      return;
    }

    // User tapped on the floor: if currently perched on couch/table, hop down first!
    const safeFloor = clampToPlayArea(area, targetX, targetZ);
    if (this.currentSurfaceId !== null) {
      this.initiateHopDown(area, () => {
        this.beckonTo(area, safeFloor.x, safeFloor.z, area.floorY);
      });
      return;
    }

    const dist = Math.hypot(safeFloor.x - this.x, safeFloor.z - this.z);
    if (dist < 0.22) {
      this.celebrateHop();
      return;
    }
    this.pathQueue = findFloorPath(area, this.x, this.z, safeFloor.x, safeFloor.z);
    this.isRunning = dist > 1.1;
    this.state = 'APPROACH_PLAYER';
    this.stateTimer = 0;
    this.pendingEvents.push({ type: 'chirp', energy: 0.75 });
  }

  public celebrateHop(): void {
    if (!this.isHatchedAndReady() || this.isMidJump()) return;
    this.wantNap = false;
    this.clipNonce += 1;
    this.state = 'HAPPY_HOP';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.grantBond(10);
    this.pendingEvents.push({ type: 'happy_hop' });
    this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
  }

  public performTrick(trickId: TrickId, awardXp = true): boolean {
    if (!this.isHatchedAndReady() || this.isMidJump()) return false;
    if (!this.profile.unlockedTricks.includes(trickId)) return false;
    const meta = TRICK_CATALOG.find((t) => t.id === trickId);
    if (!meta) return false;

    this.wantNap = false;
    this.activeTrick = trickId;
    this.activeTrickDuration = meta.durationSec;
    this.clipNonce += 1;
    this.state = 'TRICK';
    this.stateTimer = 0;
    this.pathQueue = [];
    this.moods.playfulness = Math.min(1, this.moods.playfulness + 0.15);
    if (awardXp) {
      this.grantBond(15);
    }
    this.pendingEvents.push({ type: 'trick_start', trick: trickId });
    return true;
  }

  public cycleAndPerformTrick(): TrickId | null {
    const unlocked = this.profile.unlockedTricks as TrickId[];
    if (unlocked.length === 0) {
      this.celebrateHop();
      return null;
    }
    const pick = unlocked[this.trickCycleIdx % unlocked.length];
    this.trickCycleIdx = (this.trickCycleIdx + 1) % unlocked.length;
    this.performTrick(pick);
    return pick;
  }

  public drainEvents(): BrainEvent[] {
    if (this.pendingEvents.length === 0) return [];
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  private grantBond(xp: number): void {
    const res = addBondXp(this.profile, xp);
    if (res.leveledUp) {
      this.pendingEvents.push({ type: 'bond_level_up', level: res.newLevel });
    }
  }

  private dropBallHere(): void {
    if (!this.carryingBall) return;
    this.carryingBall = false;
    this.ballDropCooldown = 1.2;
    this.activeBall = null;
    const dropX = this.x + Math.sin(this.yaw) * 0.24;
    const dropZ = this.z + Math.cos(this.yaw) * 0.24;
    this.pendingEvents.push({ type: 'ball_drop', x: dropX, z: dropZ });
  }

  private getCurrentSupportY(area: RoomPlayArea): number {
    const surf = getHopSurfaceById(area, this.currentSurfaceId);
    return surf ? surf.surfaceY : area.floorY;
  }

  public update(dtRaw: number, area: RoomPlayArea, playerPos: Vec2): void {
    const dt = Math.min(Math.max(dtRaw, 0), 0.05);
    const cfg = getSpeciesConfig(this.profile.speciesId);

    // If the elevated surface vanished (e.g. room scan updated), drop safely to floor
    if (this.currentSurfaceId !== null && !getHopSurfaceById(area, this.currentSurfaceId)) {
      this.currentSurfaceId = null;
    }

    if (!this.isMidJump()) {
      this.y = this.getCurrentSupportY(area);
    }

    this.stateTimer += dt;
    if (this.pounceCooldown > 0) this.pounceCooldown = Math.max(0, this.pounceCooldown - dt);
    if (this.ballDropCooldown > 0) this.ballDropCooldown = Math.max(0, this.ballDropCooldown - dt);
    if (this.treatHoldGrace > 0) this.treatHoldGrace = Math.max(0, this.treatHoldGrace - dt);
    if (this.repathTimer > 0) this.repathTimer = Math.max(0, this.repathTimer - dt);
    if (this.tummyRumbleCooldown > 0) this.tummyRumbleCooldown = Math.max(0, this.tummyRumbleCooldown - dt);

    if (this.isHatchedAndReady()) {
      const activePlay =
        this.state === 'FETCH_CHASE' ||
        this.state === 'FETCH_RETURN' ||
        this.state === 'FIREFLY_STALK' ||
        this.state === 'FIREFLY_POUNCE' ||
        this.state === 'TRICK' ||
        this.state === 'HOP_UP';
      stepCozyMoods(this.moods, dt, this.state === 'SLEEPING', activePlay);
    }

    switch (this.state) {
      case 'EGG_IDLE':
        this.yaw = Math.atan2(playerPos.x - this.x, playerPos.z - this.z);
        break;

      case 'EGG_HATCHING':
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec);
        if (this.stateTimer >= cfg.hatchAnimDurationSec) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 2.0;
          this.pendingEvents.push({ type: 'chirp', energy: 0.7 });
        }
        break;

      case 'HAPPY_HOP':
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec);
        if (this.stateTimer >= cfg.happyHopDurationSec) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 1.8;
        }
        break;

      case 'TRICK':
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 1.1);
        if (this.stateTimer >= this.activeTrickDuration) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 1.5;
        }
        break;

      case 'HOP_APPROACH': {
        if (!this.pendingHopTarget) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        const reached = this.followPath(area, this.isRunning ? cfg.runSpeedMps : cfg.walkSpeedMps * 1.1, dt, this.isRunning);
        if (reached || this.stateTimer > 8.0) {
          const destSurf = getHopSurfaceById(area, this.pendingHopTarget.surfaceId);
          const dir: 'up' | 'down' = destSurf ? 'up' : 'down';
          this.beginParabolicJump(area, destSurf, this.pendingHopTarget.landingPoint, dir);
        }
        break;
      }

      case 'HOP_UP':
      case 'HOP_DOWN': {
        const crouchLead = 0.14;
        const landTail = 0.10;
        const flightDur = Math.max(0.15, this.hopDuration - crouchLead - landTail);
        const u = Math.max(0, Math.min(1, (this.stateTimer - crouchLead) / flightDur));

        this.x = this.hopStart.x + (this.hopEnd.x - this.hopStart.x) * u;
        this.z = this.hopStart.z + (this.hopEnd.z - this.hopStart.z) * u;
        const baseLinearY = this.hopStart.y + (this.hopEnd.y - this.hopStart.y) * u;
        const peakBase = Math.max(this.hopStart.y, this.hopEnd.y) - baseLinearY;
        const arch = 4 * u * (1 - u) * (this.hopPeakExtra + peakBase * 0.35);
        this.y = baseLinearY + arch;

        if (this.stateTimer >= this.hopDuration) {
          const dir: 'up' | 'down' = this.state === 'HOP_UP' ? 'up' : 'down';
          this.x = this.hopEnd.x;
          this.y = this.hopEnd.y;
          this.z = this.hopEnd.z;
          this.currentSurfaceId = this.hopDestinationSurfaceId;
          this.elevatedWandersLeft = this.currentSurfaceId ? 2 : 0;
          this.pendingEvents.push({ type: 'hop_land', direction: dir });
          if (dir === 'up') {
            this.grantBond(12);
          }

          const cb = this.hopLandingAction;
          this.hopLandingAction = null;
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.6 + this.rng() * 1.4;
          cb?.();
        }
        break;
      }

      case 'PETTED':
      case 'TICKLED':
        this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.7);
        this.petHoldTimer -= dt;
        if (this.petHoldTimer <= 0) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 1.5;
        }
        break;

      case 'SEEK_TREAT': {
        if (!this.activeTreat) {
          this.waitingForHeldTreat = false;
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        if (this.currentSurfaceId !== null && this.activeTreat.y < this.y - 0.18) {
          this.waitingForHeldTreat = false;
          this.initiateHopDown(area, () => {
            if (this.activeTreat) {
              this.state = 'SEEK_TREAT';
              this.stateTimer = 0;
            }
          });
          break;
        }
        const safeTreat = this.clampToCurrentSurface(area, this.activeTreat.x, this.activeTreat.z);
        const horizDist = Math.hypot(safeTreat.x - this.x, safeTreat.z - this.z);
        const scale = getPetScale(this.profile);
        const mouthReachMaxY = this.y + 0.44 * scale;
        const withinVerticalReach = this.activeTreat.y <= mouthReachMaxY && this.activeTreat.y >= this.y - 0.14;
        const canEatHeld = !this.activeTreat.held || this.treatHoldGrace <= 0;

        this.faceToward(this.activeTreat.x, this.activeTreat.z, dt, cfg.turnSpeedRadPerSec * 1.3);

        // Require true 3D mouth proximity so a treat held up at chest height is NEVER eaten telekinetically!
        const eatHorizDist = this.activeTreat.held ? 0.30 : 0.34;
        if (horizDist <= eatHorizDist && withinVerticalReach && canEatHeld) {
          this.waitingForHeldTreat = false;
          this.eatingTreatType = this.activeTreat.type;
          this.activeTreat = null;
          this.treatWasHeld = false;
          this.pathQueue = [];
          this.state = 'EATING';
          this.stateTimer = 0;
          this.moods.hunger = Math.max(0.05, this.moods.hunger - 0.35);
          this.grantBond(15);
          this.pendingEvents.push({ type: 'treat_consumed', treat: this.eatingTreatType });
          break;
        }

        // If treat is held high in the user's hand and dino is already right underneath, stop politely & gaze up!
        if (horizDist <= 0.42 && (!withinVerticalReach || !canEatHeld)) {
          this.waitingForHeldTreat = true;
          this.pathQueue = [];
          break;
        }

        this.waitingForHeldTreat = false;
        if (this.repathTimer <= 0 || this.pathQueue.length === 0) {
          this.repathTimer = 0.35;
          this.pathQueue =
            this.currentSurfaceId === null
              ? findFloorPath(area, this.x, this.z, safeTreat.x, safeTreat.z)
              : [safeTreat];
        }
        const speed = horizDist > 0.85 ? cfg.runSpeedMps : cfg.walkSpeedMps * 1.15;
        this.followPath(area, speed, dt, horizDist > 0.85);
        break;
      }

      case 'EATING': {
        const eatDuration = this.eatingTreatType === 'pepper' ? 0.45 : 1.12;
        if (this.stateTimer >= eatDuration) {
          if (this.eatingTreatType === 'pepper') {
            this.state = 'SNEEZING';
            this.stateTimer = 0;
            this.sneezeInhaled = false;
            this.sneezeBlasted = false;
          } else {
            this.state = 'HAPPY_HOP';
            this.stateTimer = 0;
            this.pendingEvents.push({ type: 'happy_hop' });
            this.pendingEvents.push({ type: 'chirp', energy: 0.9 });
          }
        }
        break;
      }

      case 'SNEEZING': {
        if (!this.sneezeInhaled && this.stateTimer >= 0.42) {
          this.sneezeInhaled = true;
          this.pendingEvents.push({ type: 'sneeze_inhale' });
        }
        if (!this.sneezeBlasted && this.stateTimer >= 0.90) {
          this.sneezeBlasted = true;
          this.pendingEvents.push({ type: 'sneeze_blast' });
          const back = this.clampToCurrentSurface(
            area,
            this.x - Math.sin(this.yaw) * 0.07,
            this.z - Math.cos(this.yaw) * 0.07,
          );
          this.x = back.x;
          this.z = back.z;
        }
        if (this.stateTimer >= 1.52) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.6;
          this.pendingEvents.push({ type: 'chirp', energy: 0.85 });
        }
        break;
      }

      case 'FETCH_CHASE': {
        if (!this.activeBall || !this.activeBall.active || this.activeBall.carried) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        if (this.currentSurfaceId !== null && this.activeBall.y < this.y - 0.16) {
          this.initiateHopDown(area, () => {
            if (this.activeBall?.active && !this.activeBall.carried) {
              this.state = 'FETCH_CHASE';
              this.stateTimer = 0;
            }
          });
          break;
        }
        const safeBall = this.clampToCurrentSurface(area, this.activeBall.x, this.activeBall.z);
        const dist = Math.hypot(safeBall.x - this.x, safeBall.z - this.z);
        if (dist <= 0.28 && Math.abs(this.activeBall.y - this.y) < 0.28) {
          this.carryingBall = true;
          this.pathQueue = [];
          this.state = 'FETCH_RETURN';
          this.stateTimer = 0;
          this.pendingEvents.push({ type: 'ball_pickup' });
          this.pendingEvents.push({ type: 'chirp', energy: 0.8 });
          break;
        }
        if (this.repathTimer <= 0 || this.pathQueue.length === 0) {
          this.repathTimer = 0.25;
          this.pathQueue =
            this.currentSurfaceId === null
              ? findFloorPath(area, this.x, this.z, safeBall.x, safeBall.z)
              : [safeBall];
        }
        this.followPath(area, cfg.runSpeedMps * 1.1, dt, true);
        break;
      }

      case 'FETCH_RETURN': {
        if (!this.carryingBall) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }
        const toDinoX = this.x - playerPos.x;
        const toDinoZ = this.z - playerPos.z;
        const len = Math.max(0.01, Math.hypot(toDinoX, toDinoZ));
        const goal = clampToPlayArea(area, playerPos.x + (toDinoX / len) * 0.65, playerPos.z + (toDinoZ / len) * 0.65);
        const dist = Math.hypot(goal.x - this.x, goal.z - this.z);

        if (dist <= 0.22 || this.stateTimer > 8.0) {
          this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 2);
          this.dropBallHere();
          this.grantBond(20);
          this.state = 'HAPPY_HOP';
          this.stateTimer = 0;
          this.pendingEvents.push({ type: 'happy_hop' });
          this.pendingEvents.push({ type: 'chirp', energy: 1.0 });
          break;
        }
        if (this.repathTimer <= 0 || this.pathQueue.length === 0) {
          this.repathTimer = 0.35;
          this.pathQueue = findFloorPath(area, this.x, this.z, goal.x, goal.z);
        }
        this.followPath(area, cfg.walkSpeedMps * 1.25, dt, false);
        break;
      }

      case 'FIREFLY_STALK': {
        if (!this.activeFirefly || !this.activeFirefly.active) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          break;
        }

        // If Firefly hovers over an elevated couch/table, hop up eagerly to chase it!
        const flySurf =
          this.activeFirefly.y > area.floorY + 0.28
            ? findHopSurfaceAt(area, this.activeFirefly.x, this.activeFirefly.z, 0.08)
            : null;
        if (flySurf && this.currentSurfaceId !== flySurf.id) {
          this.hopToSurface(area, flySurf.id, { x: this.activeFirefly.x, z: this.activeFirefly.z });
          break;
        }
        if (!flySurf && this.currentSurfaceId !== null && this.activeFirefly.y < this.y - 0.12) {
          this.initiateHopDown(area, () => {
            if (this.activeFirefly?.active) {
              this.state = 'FIREFLY_STALK';
              this.stateTimer = 0;
            }
          });
          break;
        }

        const safeFly = this.clampToCurrentSurface(area, this.activeFirefly.x, this.activeFirefly.z);
        const dist = Math.hypot(safeFly.x - this.x, safeFly.z - this.z);
        this.faceToward(this.activeFirefly.x, this.activeFirefly.z, dt, cfg.turnSpeedRadPerSec * 1.2);

        if (dist > 0.56) {
          if (this.repathTimer <= 0 || this.pathQueue.length === 0) {
            this.repathTimer = 0.3;
            this.pathQueue =
              this.currentSurfaceId === null
                ? findFloorPath(area, this.x, this.z, safeFly.x, safeFly.z)
                : [safeFly];
          }
          this.followPath(area, cfg.walkSpeedMps * 0.55, dt, false);
        } else if (this.stateTimer >= 0.95 && this.pounceCooldown <= 0) {
          this.state = 'FIREFLY_POUNCE';
          this.stateTimer = 0;
          this.pounceStartX = this.x;
          this.pounceStartZ = this.z;
          const lungeDist = Math.min(0.36, Math.max(0.18, dist - 0.1));
          const lungeGoal = this.clampToCurrentSurface(
            area,
            this.x + Math.sin(this.yaw) * lungeDist,
            this.z + Math.cos(this.yaw) * lungeDist,
          );
          this.pounceTargetX = lungeGoal.x;
          this.pounceTargetZ = lungeGoal.z;
          this.pounceCooldown = 1.6;
          this.grantBond(12);
          this.pendingEvents.push({ type: 'firefly_pounce' });
          this.pendingEvents.push({ type: 'chirp', energy: 0.95 });
        }
        break;
      }

      case 'FIREFLY_POUNCE': {
        const lungeT = Math.max(0, Math.min(1, (this.stateTimer - 0.14) / 0.44));
        const eased = 1 - Math.pow(1 - lungeT, 2);
        this.x = this.pounceStartX + (this.pounceTargetX - this.pounceStartX) * eased;
        this.z = this.pounceStartZ + (this.pounceTargetZ - this.pounceStartZ) * eased;

        if (this.stateTimer >= 0.92) {
          if (this.activeFirefly?.active) {
            this.state = 'FIREFLY_STALK';
            this.stateTimer = 0;
          } else {
            this.state = 'IDLE';
            this.stateTimer = 0;
            this.nextActionDelay = 1.8;
          }
        }
        break;
      }

      case 'SLEEPING': {
        this.zzzTimer += dt;
        if (this.zzzTimer >= 1.8) {
          this.zzzTimer = 0;
          this.pendingEvents.push({ type: 'sleep_zzz' });
        }
        break;
      }

      case 'IDLE':
        if (this.activeTreat) {
          this.state = 'SEEK_TREAT';
          this.stateTimer = 0;
          break;
        }
        if (this.activeBall?.active && !this.activeBall.carried && this.ballDropCooldown <= 0) {
          this.state = 'FETCH_CHASE';
          this.stateTimer = 0;
          break;
        }
        if (this.activeFirefly?.active) {
          this.state = 'FIREFLY_STALK';
          this.stateTimer = 0;
          break;
        }
        if (Math.hypot(playerPos.x - this.x, playerPos.z - this.z) < 2.2) {
          this.faceToward(playerPos.x, playerPos.z, dt, cfg.turnSpeedRadPerSec * 0.45);
        }
        if (this.moods.hunger >= 0.72 && this.tummyRumbleCooldown <= 0) {
          this.tummyRumbleCooldown = 22;
          this.pendingEvents.push({ type: 'tummy_rumble' });
        }
        if (this.moods.sleepiness >= 0.86 && this.stateTimer >= 1.2) {
          // Cozy autonomous nap: curl up right on the couch or trot to Cozy Floor Nest!
          if (this.currentSurfaceId !== null) {
            this.state = 'SLEEPING';
            this.stateTimer = 0;
            this.zzzTimer = 0.6;
          } else {
            this.toggleNap(area);
          }
          break;
        }
        if (this.stateTimer >= this.nextActionDelay) {
          // If perched on a couch/table: explore up top or playfully hop back down
          if (this.currentSurfaceId !== null) {
            const surf = getHopSurfaceById(area, this.currentSurfaceId);
            if (!surf || this.elevatedWandersLeft <= 0) {
              this.initiateHopDown(area, null);
            } else {
              this.elevatedWandersLeft -= 1;
              this.pathQueue = [sampleHopSurfacePoint(surf, this.rng)];
              this.isRunning = false;
              this.state = 'WANDER';
              this.stateTimer = 0;
            }
          } else if (area.hopSurfaces.length > 0 && this.rng() < 0.20) {
            // Playfully hop onto a couch or table autonomously!
            const pick = area.hopSurfaces[Math.floor(this.rng() * area.hopSurfaces.length)];
            this.hopToSurface(area, pick.id);
          } else if (this.moods.sleepiness >= 0.58 && this.rng() < 0.35) {
            // Cozy sleepy stretch & big baby yawn!
            this.performTrick('yawn_stretch', false);
          } else if (Math.hypot(playerPos.x - this.x, playerPos.z - this.z) < 2.2 && this.rng() < 0.26) {
            // Adorable autonomous puppy head-tilt while looking at the player!
            this.performTrick('curious_tilt', false);
          } else {
            const pt = sampleWanderPoint(area, this.x, this.z, this.rng);
            this.pathQueue = findFloorPath(area, this.x, this.z, pt.x, pt.z);
            // Bond Level 5 occasional joyful zoomies burst!
            this.isRunning = this.profile.bondLevel >= 5 && this.rng() < 0.35;
            this.state = 'WANDER';
            this.stateTimer = 0;
          }
        }
        break;

      case 'WANDER':
      case 'APPROACH_PLAYER': {
        if (this.pathQueue.length === 0) {
          this.state = 'IDLE';
          this.stateTimer = 0;
          this.nextActionDelay = 1.8 + this.rng() * 2.0;
          break;
        }

        const speed = this.isRunning ? cfg.runSpeedMps : cfg.walkSpeedMps;
        const arrived = this.followPath(area, speed, dt, this.isRunning);
        if (arrived || this.stateTimer > 12.0) {
          const wasApproach = this.state === 'APPROACH_PLAYER';
          this.pathQueue = [];
          this.isRunning = false;
          if (this.wantNap) {
            this.wantNap = false;
            this.state = 'SLEEPING';
            this.stateTimer = 0;
            this.zzzTimer = 0.8;
          } else if (wasApproach) {
            this.celebrateHop();
          } else {
            this.state = 'IDLE';
            this.stateTimer = 0;
            this.nextActionDelay = 2.0 + this.rng() * 2.8;
          }
        }
        break;
      }
    }
  }

  private clampToCurrentSurface(area: RoomPlayArea, x: number, z: number): Vec2 {
    const surf = getHopSurfaceById(area, this.currentSurfaceId);
    if (surf) return clampToHopSurface(surf, x, z);
    return clampToPlayArea(area, x, z);
  }

  private followPath(area: RoomPlayArea, speed: number, dt: number, fast: boolean): boolean {
    while (this.pathQueue.length > 0) {
      const next = this.pathQueue[0];
      const dist = Math.hypot(next.x - this.x, next.z - this.z);
      const tol = this.pathQueue.length > 1 ? 0.16 : 0.12;
      if (dist <= tol) {
        this.pathQueue.shift();
        continue;
      }

      // If Quest 3 updated the room mesh mid-walk and an obstacle now blocks the active segment, replan!
      if (
        this.currentSurfaceId === null &&
        this.repathTimer <= 0 &&
        dist > 0.22 &&
        !hasClearFloorLine(area, this.x, this.z, next.x, next.z)
      ) {
        this.repathTimer = 0.45;
        const finalGoal = this.pathQueue[this.pathQueue.length - 1];
        const replanned = findFloorPath(area, this.x, this.z, finalGoal.x, finalGoal.z);
        this.pathQueue = replanned;
        if (this.pathQueue.length === 0) return true;
        const freshNext = this.pathQueue[0];
        if (Math.hypot(freshNext.x - this.x, freshNext.z - this.z) <= 0.12) {
          this.pathQueue.shift();
          continue;
        }
        this.moveToward(area, freshNext.x, freshNext.z, speed, dt, fast);
        return false;
      }

      this.moveToward(area, next.x, next.z, speed, dt, fast);
      return false;
    }
    return true;
  }

  private moveToward(area: RoomPlayArea, tx: number, tz: number, maxSpeed: number, dt: number, fast: boolean): void {
    const cfg = getSpeciesConfig(this.profile.speciesId);
    const dx = tx - this.x;
    const dz = tz - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return;

    const desiredYaw = Math.atan2(dx, dz);
    const diff = normalizeAngle(desiredYaw - this.yaw);
    const maxTurn = cfg.turnSpeedRadPerSec * (fast ? 1.35 : 1.0) * dt;
    this.yaw = normalizeAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));

    const alignFactor = Math.max(0.25, Math.cos(Math.min(Math.abs(diff), Math.PI * 0.5)));
    const step = Math.min(dist, maxSpeed * alignFactor * dt);
    const candX = this.x + Math.sin(this.yaw) * step;
    const candZ = this.z + Math.cos(this.yaw) * step;
    const nextPos =
      this.currentSurfaceId === null
        ? stepFloorSafe(area, this.x, this.z, candX, candZ)
        : this.clampToCurrentSurface(area, candX, candZ);
    const moved = Math.hypot(nextPos.x - this.x, nextPos.z - this.z);
    this.x = nextPos.x;
    this.z = nextPos.z;

    this.stepAccum += moved;
    const stride = fast ? 0.22 : 0.18;
    if (this.stepAccum >= stride) {
      this.stepAccum -= stride;
      this.pendingEvents.push({ type: 'footstep' });
    }
  }

  private faceToward(targetX: number, targetZ: number, dt: number, turnSpeed: number): void {
    const desired = Math.atan2(targetX - this.x, targetZ - this.z);
    const diff = normalizeAngle(desired - this.yaw);
    const maxTurn = turnSpeed * dt;
    this.yaw = normalizeAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
  }

  public getActiveClip(): DinoClipName {
    switch (this.state) {
      case 'EGG_HATCHING':
        return 'hatch_pop';
      case 'HAPPY_HOP':
        return 'happy_hop';
      case 'HOP_UP':
        return 'jump_up';
      case 'HOP_DOWN':
        return 'jump_down';
      case 'TRICK':
        return this.activeTrick;
      case 'PETTED':
        return 'pet_purr';
      case 'TICKLED':
        return 'tickle_squirm';
      case 'EATING':
        return 'eat_chomp';
      case 'SNEEZING':
        return 'sneeze_puff';
      case 'FIREFLY_STALK':
        return 'stalk_crouch';
      case 'FIREFLY_POUNCE':
        return 'pounce';
      case 'SLEEPING':
        return 'sleep_loop';
      case 'FETCH_CHASE':
        return 'run';
      case 'SEEK_TREAT':
        return this.waitingForHeldTreat ? 'idle' : 'run';
      case 'FETCH_RETURN':
        return 'walk';
      case 'HOP_APPROACH':
      case 'WANDER':
      case 'APPROACH_PLAYER':
        return this.isRunning ? 'run' : 'walk';
      case 'EGG_IDLE':
      case 'IDLE':
      default:
        return 'idle';
    }
  }

  public getSnapshot(area?: RoomPlayArea): BrainSnapshot {
    const cfg = getSpeciesConfig(this.profile.speciesId);
    let lookAtWorldPoint: WorldPoint3 | null = null;
    if ((this.state === 'SEEK_TREAT' || this.state === 'EATING') && this.activeTreat) {
      lookAtWorldPoint = { x: this.activeTreat.x, y: this.activeTreat.y, z: this.activeTreat.z };
    } else if (this.state === 'FETCH_CHASE' && this.activeBall?.active) {
      lookAtWorldPoint = { x: this.activeBall.x, y: this.activeBall.y, z: this.activeBall.z };
    } else if ((this.state === 'FIREFLY_STALK' || this.state === 'FIREFLY_POUNCE') && this.activeFirefly?.active) {
      lookAtWorldPoint = { x: this.activeFirefly.x, y: this.activeFirefly.y, z: this.activeFirefly.z };
    }

    const supportY = area ? this.getCurrentSupportY(area) : 0;
    const airborneHeight = this.isMidJump() ? Math.max(0, this.y - Math.min(this.hopStart.y, this.hopEnd.y)) : Math.max(0, this.y - supportY);

    return {
      state: this.state,
      clip: this.getActiveClip(),
      clipNonce: this.clipNonce,
      mood: getDominantMood(this.moods),
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      scale: getPetScale(this.profile),
      eggTapProgress: Math.min(1, this.eggTaps / cfg.eggTapsToHatch),
      carryingBall: this.carryingBall,
      currentSurfaceId: this.currentSurfaceId,
      airborneHeight,
      lookAtPlayer:
        lookAtWorldPoint === null &&
        (this.state === 'IDLE' ||
          this.state === 'EGG_HATCHING' ||
          this.state === 'HAPPY_HOP' ||
          this.state === 'TRICK' ||
          this.state === 'PETTED' ||
          this.state === 'TICKLED' ||
          this.state === 'FETCH_RETURN'),
      lookAtWorldPoint,
    };
  }
}
