import type { SpeciesId } from '../domain/species.ts';

/** Narrow structural view of a Playdate member's brain needed for fetch-ball claim & pass-around rally arbitration. */
export interface BallRallyMember {
  readonly speciesId: SpeciesId;
  readonly brain: {
    readonly state: string;
    readonly x: number;
    readonly z: number;
    readonly perchedOnHand: boolean;
    readonly currentSurfaceId: string | null;
    readonly carryingBall: boolean;
    isHatchedAndReady(): boolean;
    isFlyingSpecies(): boolean;
    isCalmForPlaydate(): boolean;
    isBallDropCoolingDown(): boolean;
  };
}

/**
 * Stateful fetch-ball claim & pass-around rally coordinator for Multi-Dino Playdate Mode.
 * Composed by `PlaydateDirector` to ensure only one companion claims a thrown ball at a time
 * and pass-around receivers remain locked until the passer releases the ball.
 */
export class PlaydateBallRally {
  private claimedBy: SpeciesId | null = null;
  private passRallyCount = 0;
  private passPlayerTarget: SpeciesId | null = null;
  private lastPasserId: SpeciesId | null = null;
  private passTargetId: SpeciesId | null = null;
  private passLockTimer = 0;

  public clear(): void {
    this.claimedBy = null;
    this.passRallyCount = 0;
    this.passPlayerTarget = null;
    this.lastPasserId = null;
    this.passTargetId = null;
    this.passLockTimer = 0;
  }

  public step(dt: number): void {
    if (this.passLockTimer > 0) {
      this.passLockTimer = Math.max(0, this.passLockTimer - dt);
      if (this.passLockTimer === 0) {
        this.passTargetId = null;
      }
    }
  }

  public getPassRallyCount(): number {
    return this.passRallyCount;
  }

  /**
   * Player-in-the-loop Pass-Around Fetch: tapping any buddy mid-rally calls the next pass directly to them!
   */
  public callPassToBuddy(targetId: SpeciesId): void {
    this.passPlayerTarget = targetId;
  }

  /**
   * Decides whether a dino that just picked up the Fetch Ball in Playdate should pass it to a buddy
   * instead of walking straight back solo.
   */
  public pickPassReceiver<T extends BallRallyMember>(
    members: readonly T[],
    holderId: SpeciesId,
  ): { receiver: T; rallyStep: number } | null {
    if (members.length < 2) return null;
    const holder = members.find((m) => m.speciesId === holderId);
    if (!holder) return null;
    const maxPasses = this.passPlayerTarget ? 4 : 2;
    if (this.passRallyCount >= maxPasses) {
      this.passPlayerTarget = null;
      this.passTargetId = null;
      this.passLockTimer = 0;
      this.claimedBy = holderId;
      return null;
    }

    // 1. Honor explicit player tap-to-call buddy first!
    if (this.passPlayerTarget && this.passPlayerTarget !== holderId) {
      const requested = members.find((m) => m.speciesId === this.passPlayerTarget);
      this.passPlayerTarget = null;
      if (
        requested &&
        requested.brain.isHatchedAndReady() &&
        !requested.brain.isFlyingSpecies() &&
        requested.brain.state !== 'SLEEPING' &&
        requested.brain.state !== 'EATING' &&
        requested.brain.state !== 'SNEEZING'
      ) {
        this.passRallyCount += 1;
        this.lastPasserId = holderId;
        this.passTargetId = requested.speciesId;
        this.passLockTimer = 3.6;
        this.claimedBy = requested.speciesId;
        return { receiver: requested, rallyStep: this.passRallyCount };
      }
    }

    // 2. Otherwise pick the best ready ground buddy within 0.62..3.5m (preferring a fresh buddy!)
    let best: T | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === holderId || m.brain.isFlyingSpecies()) continue;
      if (!m.brain.isCalmForPlaydate() || m.brain.perchedOnHand || m.brain.currentSurfaceId !== null)
        continue;
      const d = Math.hypot(m.brain.x - holder.brain.x, m.brain.z - holder.brain.z);
      if (d < 0.62 || d > 3.5) continue;
      const repeatPenalty = m.speciesId === this.lastPasserId ? 0.9 : 0;
      const score = Math.abs(d - 1.55) + repeatPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    if (!best) {
      this.passTargetId = null;
      this.passLockTimer = 0;
      this.claimedBy = holderId;
      return null;
    }
    this.passRallyCount += 1;
    this.lastPasserId = holderId;
    this.passTargetId = best.speciesId;
    this.passLockTimer = 3.6;
    this.claimedBy = best.speciesId;
    return { receiver: best, rallyStep: this.passRallyCount };
  }

  /**
   * Picks the best ground companion to chase a newly thrown Fetch Ball so two dinos
   * never fight awkwardly over one ball; the runner-up becomes a cheering buddy!
   */
  public pickChaser(
    members: readonly BallRallyMember[],
    ballX: number,
    ballZ: number,
    leadSpeciesId: SpeciesId,
  ): SpeciesId | null {
    if (members.length <= 1) {
      this.claimedBy = members[0]?.speciesId ?? null;
      return this.claimedBy;
    }

    // Keep intended pass receiver locked while the passer telegraphs & launches the pass!
    if (this.passTargetId && this.passLockTimer > 0) {
      const target = members.find((m) => m.speciesId === this.passTargetId);
      if (
        target &&
        target.brain.isHatchedAndReady() &&
        !target.brain.isFlyingSpecies() &&
        target.brain.state !== 'EATING' &&
        target.brain.state !== 'SNEEZING' &&
        target.brain.state !== 'SLEEPING' &&
        target.brain.state !== 'PETTED' &&
        target.brain.state !== 'TICKLED' &&
        target.brain.state !== 'BUDDY_PASS'
      ) {
        this.claimedBy = target.speciesId;
        return target.speciesId;
      }
      this.passTargetId = null;
      this.passLockTimer = 0;
    }

    // Keep existing claimant if still actively fetching or carrying the ball (excluding a dino in BUDDY_PASS)
    if (this.claimedBy) {
      const existing = members.find((m) => m.speciesId === this.claimedBy);
      if (
        existing &&
        existing.brain.state !== 'BUDDY_PASS' &&
        (existing.brain.carryingBall ||
          existing.brain.state === 'FETCH_CHASE' ||
          existing.brain.state === 'FETCH_RETURN')
      ) {
        return existing.speciesId;
      }
    }

    let bestId: SpeciesId | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (!m.brain.isHatchedAndReady()) continue;
      if (m.brain.isFlyingSpecies()) continue;
      if (
        m.brain.state === 'EATING' ||
        m.brain.state === 'SNEEZING' ||
        m.brain.state === 'SLEEPING' ||
        m.brain.state === 'PETTED' ||
        m.brain.state === 'TICKLED' ||
        m.brain.state === 'BUDDY_PASS'
      ) {
        continue;
      }
      if (m.speciesId === this.lastPasserId && m.brain.isBallDropCoolingDown()) {
        continue;
      }
      const d = Math.hypot(ballX - m.brain.x, ballZ - m.brain.z);
      const leadBonus = m.speciesId === leadSpeciesId ? -0.18 : 0;
      const score = d + leadBonus;
      if (score < bestScore) {
        bestScore = score;
        bestId = m.speciesId;
      }
    }

    if (!bestId && members.length > 0) {
      bestId = leadSpeciesId;
    }
    this.claimedBy = bestId;
    return bestId;
  }
}
