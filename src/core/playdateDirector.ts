import type { PetBrain } from './petBrain.ts';
import type { RoomPlayArea } from './roomGraph.ts';
import type { PetRosterSave } from './saveStore.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from './species.ts';

export interface PlaydateMember {
  speciesId: SpeciesId;
  brain: PetBrain;
}

export interface PlaydateEvent {
  type: 'buddy_greet' | 'buddy_tag' | 'chorus_started';
  a: SpeciesId;
  b?: SpeciesId;
  count?: number;
}

/**
 * Returns every species in the roster whose egg has been hatched.
 */
export function getHatchedSpeciesIds(roster: PetRosterSave): SpeciesId[] {
  const out: SpeciesId[] = [];
  for (const sid of ALL_SPECIES_IDS) {
    if (roster.profiles[sid]?.hatched) {
      out.push(sid);
    }
  }
  return out;
}

/** Playdate Mode requires at least 2 hatched companions so dinos can actually play together! */
export function canActivatePlaydate(roster: PetRosterSave): boolean {
  return getHatchedSpeciesIds(roster).length >= 2;
}

/**
 * Resolves which species should be live in the room right now:
 * - Single Mode (or if the currently selected species is still an unhatched egg): [activeSpeciesId]
 * - Playdate Mode (displayMode === 'all' with >= 2 hatched dinos): all hatched species!
 */
export function getActiveCompanionIds(roster: PetRosterSave): SpeciesId[] {
  const activeProfile = roster.profiles[roster.activeSpeciesId];
  if (roster.displayMode !== 'all' || !activeProfile?.hatched) {
    return [roster.activeSpeciesId];
  }
  const hatched = getHatchedSpeciesIds(roster);
  if (hatched.length < 2) {
    return [roster.activeSpeciesId];
  }
  return hatched;
}

/**
 * Computes neat cuddle-pile radial offsets around the shared Cozy Floor Nest so
 * 2 or 3 sleeping dinos curl up beside each other without overlapping.
 */
export function computeCuddleNapOffset(index: number, total: number): { x: number; z: number } {
  if (total <= 1) return { x: 0, z: 0 };
  if (total === 2) {
    return { x: index === 0 ? -0.25 : 0.25, z: 0.04 };
  }
  const angle = (index / total) * Math.PI * 2 - Math.PI * 0.5;
  return {
    x: Math.cos(angle) * 0.28,
    z: Math.sin(angle) * 0.28,
  };
}

/**
 * Pure-TypeScript Multi-Dino Playdate Coordinator (zero Three.js / WebXR imports).
 * Orchestrates dino-to-dino personal space separation, toy arbitration, friendly greetings,
 * playful zoomie tag, cuddle-pile nest offsets, and 3-part synchronized chorus dances!
 */
export class PlaydateDirector {
  private greetCooldown = 6.0;
  private tagCooldown = 10.0;
  private ballClaimedBy: SpeciesId | null = null;
  private readonly rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  public getBallClaimedBy(): SpeciesId | null {
    return this.ballClaimedBy;
  }

  public clearBallClaim(): void {
    this.ballClaimedBy = null;
  }

  /**
   * Assigns cozy radial nap offsets around the shared nest for all active companions.
   */
  public syncNapOffsets(members: readonly PlaydateMember[]): void {
    for (let i = 0; i < members.length; i++) {
      const off = computeCuddleNapOffset(i, members.length);
      members[i].brain.setNapOffset(off.x, off.z);
    }
  }

  /**
   * Picks the best ground companion to chase a newly thrown Fetch Ball so two dinos
   * never fight awkwardly over one ball; the runner-up becomes a cheering buddy!
   */
  public pickBallChaser(
    members: readonly PlaydateMember[],
    ballX: number,
    ballZ: number,
    leadSpeciesId: SpeciesId,
  ): SpeciesId | null {
    if (members.length <= 1) {
      this.ballClaimedBy = members[0]?.speciesId ?? null;
      return this.ballClaimedBy;
    }

    // Keep existing claimant if still actively fetching or carrying the ball
    if (this.ballClaimedBy) {
      const existing = members.find((m) => m.speciesId === this.ballClaimedBy);
      if (
        existing &&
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
        m.brain.state === 'TICKLED'
      ) {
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

    // If only flying species are present, fall back to the lead
    if (!bestId && members.length > 0) {
      bestId = leadSpeciesId;
    }
    this.ballClaimedBy = bestId;
    return bestId;
  }

  /** Celebrates with nearby buddies when one companion returns the Fetch Ball! */
  public notifyBallReturned(members: readonly PlaydateMember[], fetcherId: SpeciesId): void {
    this.ballClaimedBy = null;
    const fetcher = members.find((m) => m.speciesId === fetcherId);
    if (!fetcher) return;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === fetcherId) continue;
      if (!m.brain.isCalmForPlaydate()) continue;
      const d = Math.hypot(m.brain.x - fetcher.brain.x, m.brain.z - fetcher.brain.z);
      if (d <= 2.6) {
        m.brain.awardBuddyBonus(5, true);
      }
    }
  }

  /**
   * When one companion eats a shared treat, any nearby buddy that was racing for the same treat
   * gracefully clears its treat target and does an adorable curious head-tilt!
   */
  public notifyTreatEaten(members: readonly PlaydateMember[], eaterId: SpeciesId): void {
    const eater = members.find((m) => m.speciesId === eaterId);
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === eaterId) continue;
      const wasSeeking = m.brain.state === 'SEEK_TREAT' || m.brain.state === 'AIR_FISH_INTERCEPT';
      m.brain.setTreatStimulus(null);
      if (wasSeeking && eater) {
        const d = Math.hypot(m.brain.x - eater.brain.x, m.brain.z - eater.brain.z);
        if (d <= 1.25 && !m.brain.isFlyingState()) {
          m.brain.performTrick('curious_tilt', false);
        }
      }
    }
  }

  /**
   * Triggers a staggered multi-dino Party Dance or Group Rawr harmony across all hatched companions!
   */
  public triggerGroupChorus(
    members: readonly PlaydateMember[],
    trickId: 'happy_dance' | 'trick_rawr',
    leadSpeciesId: SpeciesId,
  ): number {
    let joined = 0;
    let buddyOrder = 1;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      const delay = m.speciesId === leadSpeciesId ? 0 : buddyOrder++ * 0.16;
      if (m.brain.triggerChorusEmote(trickId, delay)) {
        joined++;
      }
    }
    return joined;
  }

  /**
   * Optional Playdate twist: when Mini Pterodactyl scavenges an Amber Gem without an offered hand,
   * it may deliver the treasure beside a calm grounded buddy!
   */
  public pickAmberBuddyTarget(
    members: readonly PlaydateMember[],
    pteroId: SpeciesId,
  ): { partnerId: SpeciesId; x: number; z: number } | null {
    if (members.length < 2 || this.rng() >= 0.5) return null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === pteroId || m.brain.isFlyingSpecies()) continue;
      if (m.brain.isCalmForPlaydate()) {
        return { partnerId: m.speciesId, x: m.brain.x, z: m.brain.z };
      }
    }
    return null;
  }

  /**
   * Per-frame Playdate Mode tick: soft personal-space separation + emergent buddy greetings & zoomie tag!
   */
  public step(dtRaw: number, members: readonly PlaydateMember[], area: RoomPlayArea): PlaydateEvent | null {
    if (members.length < 2) return null;
    const dt = Math.min(Math.max(dtRaw, 0), 0.05);

    if (this.greetCooldown > 0) this.greetCooldown = Math.max(0, this.greetCooldown - dt);
    if (this.tagCooldown > 0) this.tagCooldown = Math.max(0, this.tagCooldown - dt);

    // 1. Soft personal-space separation so grounded dinos never clip meshes into each other!
    const minSep = 0.44;
    for (let i = 0; i < members.length; i++) {
      const a = members[i].brain;
      if (!a.isHatchedAndReady() || a.isFlyingState() || a.perchedOnHand) continue;
      for (let j = i + 1; j < members.length; j++) {
        const b = members[j].brain;
        if (!b.isHatchedAndReady() || b.isFlyingState() || b.perchedOnHand) continue;
        if (Math.abs(a.y - b.y) > 0.25) continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist < minSep) {
          const nx = dist > 1e-4 ? dx / dist : 1;
          const nz = dist > 1e-4 ? dz / dist : 0;
          const push = Math.min(0.06, (minSep - dist) * Math.min(1, dt * 6.5)) * 0.5;
          a.nudgeFloorPosition(-nx * push, -nz * push, area);
          b.nudgeFloorPosition(nx * push, nz * push, area);
        }
      }
    }

    // 2. Friendly Greeting / Nose-Boop when two calm companions pass within 0.90m
    if (this.greetCooldown <= 0) {
      for (let i = 0; i < members.length; i++) {
        const a = members[i];
        if (!a.brain.isCalmForPlaydate() || a.brain.isFlyingState() || a.brain.perchedOnHand) {
          continue;
        }
        for (let j = i + 1; j < members.length; j++) {
          const b = members[j];
          if (!b.brain.isCalmForPlaydate() || b.brain.isFlyingState() || b.brain.perchedOnHand) {
            continue;
          }
          if (Math.abs(a.brain.y - b.brain.y) > 0.28) continue;
          const dist = Math.hypot(a.brain.x - b.brain.x, a.brain.z - b.brain.z);
          if (dist <= 0.92 && dist >= 0.22) {
            const okA = a.brain.startBuddyGreet(b.speciesId, b.brain.x, b.brain.z, 2.0, true);
            const okB = b.brain.startBuddyGreet(a.speciesId, a.brain.x, a.brain.z, 2.0, true);
            if (okA || okB) {
              this.greetCooldown = 18.0 + this.rng() * 8.0;
              return { type: 'buddy_greet', a: a.speciesId, b: b.speciesId };
            }
          }
        }
      }
    }

    // 3. Playful Zoomie Tag: when one ground dino runs happily, a calm ground buddy trots along!
    if (this.tagCooldown <= 0) {
      for (let i = 0; i < members.length; i++) {
        const runner = members[i];
        const isRunningPlayfully =
          !runner.brain.isFlyingSpecies() &&
          runner.brain.getActiveClip() === 'run' &&
          (runner.brain.state === 'WANDER' ||
            runner.brain.state === 'APPROACH_PLAYER' ||
            runner.brain.state === 'FETCH_CHASE');
        if (!isRunningPlayfully) continue;

        for (let j = 0; j < members.length; j++) {
          if (i === j) continue;
          const buddy = members[j];
          if (buddy.brain.isFlyingSpecies() || !buddy.brain.isCalmForPlaydate()) continue;
          const dist = Math.hypot(runner.brain.x - buddy.brain.x, runner.brain.z - buddy.brain.z);
          if (dist >= 0.55 && dist <= 1.85) {
            if (buddy.brain.startBuddyPlay(runner.brain.x, runner.brain.z, area, 2.6)) {
              this.tagCooldown = 16.0 + this.rng() * 8.0;
              return { type: 'buddy_tag', a: buddy.speciesId, b: runner.speciesId };
            }
          }
        }
      }
    }

    return null;
  }
}
