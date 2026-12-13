import { getHerdFamiliarityTier, getHerdPairKey, type HerdFamiliarityTier } from './bondingV3.ts';
import type { PetBrain, TreatType } from './petBrain.ts';
import type { TrickId } from './petState.ts';
import { clampToPlayArea, type RoomPlayArea } from './roomGraph.ts';
import type { PetRosterSave } from './saveStore.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from './species.ts';

export interface PlaydateMember {
  speciesId: SpeciesId;
  brain: PetBrain;
}

export interface GroupPoseSlot {
  speciesId: SpeciesId;
  x: number;
  y: number;
  z: number;
  faceX: number;
  faceZ: number;
}

export interface PlaydateEvent {
  type:
    | 'buddy_greet'
    | 'buddy_tag'
    | 'buddy_spar'
    | 'buddy_flyby'
    | 'buddy_sky_boop'
    | 'buddy_cheer'
    | 'buddy_parade'
    | 'buddy_yawn'
    | 'buddy_sneeze_startle'
    | 'buddy_highfive'
    | 'buddy_pass'
    | 'buddy_cuddle_join'
    | 'buddy_band_started'
    | 'gather_pose_started'
    | 'gather_pose_wave'
    | 'chorus_started'
    | 'herd_tier_up';
  a: SpeciesId;
  b?: SpeciesId;
  count?: number;
  tier?: HerdFamiliarityTier;
}

export interface PlaydateSelectionState {
  mode: 'single' | 'custom' | 'all';
  activeIds: SpeciesId[];
  hatchedIds: SpeciesId[];
  leadId: SpeciesId;
  isMulti: boolean;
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

/**
 * Records a synchronized Co-op Playdate moment between two species, advancing Pairwise Herd Familiarity
 * (0-2 Curious Playmates -> 3-6 Best Buddies -> 7+ Pack Family) without passive solo XP farming!
 */
export function recordHerdCoopMoment(
  roster: PetRosterSave,
  a: SpeciesId,
  b: SpeciesId,
): { pairKey: string; count: number; tier: HerdFamiliarityTier; tierUp: boolean } {
  if (a === b) {
    return { pairKey: getHerdPairKey(a, b), count: 0, tier: 'curious_playmates', tierUp: false };
  }
  if (!roster.herdFamiliarity) {
    roster.herdFamiliarity = {};
  }
  const pairKey = getHerdPairKey(a, b);
  const prev = roster.herdFamiliarity[pairKey] ?? 0;
  const prevTier = getHerdFamiliarityTier(prev);
  const next = prev + 1;
  roster.herdFamiliarity[pairKey] = next;
  const nextTier = getHerdFamiliarityTier(next);
  return { pairKey, count: next, tier: nextTier, tierUp: nextTier !== prevTier };
}

export function getHerdFamiliarityBetween(
  roster: PetRosterSave,
  a: SpeciesId,
  b: SpeciesId,
): { count: number; tier: HerdFamiliarityTier } {
  const count = roster.herdFamiliarity?.[getHerdPairKey(a, b)] ?? 0;
  return { count, tier: getHerdFamiliarityTier(count) };
}

/** Playdate Mode requires at least 2 hatched companions so dinos can actually play together! */
export function canActivatePlaydate(roster: PetRosterSave): boolean {
  return getHatchedSpeciesIds(roster).length >= 2;
}

/**
 * Resolves which species should be live in the room right now:
 * - Single Mode (or if the currently selected species is still an unhatched egg): [activeSpeciesId]
 * - Playdate 'all' Mode (>= 2 hatched dinos): all hatched species!
 * - Playdate 'custom' Mode: chosen hatched subset (always including activeSpeciesId when hatched).
 */
export function getActiveCompanionIds(roster: PetRosterSave): SpeciesId[] {
  const activeProfile = roster.profiles[roster.activeSpeciesId];
  if (roster.displayMode === 'single' || !activeProfile?.hatched) {
    return [roster.activeSpeciesId];
  }
  const hatched = getHatchedSpeciesIds(roster);
  if (hatched.length < 2) {
    return [roster.activeSpeciesId];
  }
  if (roster.displayMode === 'all') {
    return hatched;
  }
  // Custom subset: keep canonical species order, validate hatched, and guarantee lead is included
  const requested = new Set<SpeciesId>(roster.playdateMembers ?? []);
  requested.add(roster.activeSpeciesId);
  const chosen = hatched.filter((sid) => requested.has(sid));
  if (chosen.length < 2) {
    return [roster.activeSpeciesId];
  }
  return chosen;
}

export function getPlaydateSelectionState(roster: PetRosterSave): PlaydateSelectionState {
  const hatchedIds = getHatchedSpeciesIds(roster);
  const activeIds = getActiveCompanionIds(roster);
  const isMulti = activeIds.length >= 2;
  const mode: 'single' | 'custom' | 'all' = !isMulti
    ? 'single'
    : activeIds.length >= hatchedIds.length
      ? 'all'
      : 'custom';
  return {
    mode,
    activeIds,
    hatchedIds,
    leadId: roster.activeSpeciesId,
    isMulti,
  };
}

/**
 * Invites or dismisses a single hatched dino in the current Playdate session!
 * - Never dismisses the last remaining companion in the room.
 * - Automatically shifts `activeSpeciesId` if the current Lead Dino is dismissed.
 * - Automatically collapses to `displayMode: 'single'` at 1 dino or `'all'` when all hatched are active.
 */
export function togglePlaydateMember(
  roster: PetRosterSave,
  speciesId: SpeciesId,
): {
  changed: boolean;
  invited: SpeciesId | null;
  removed: SpeciesId | null;
  activeIds: SpeciesId[];
} {
  if (!roster.profiles[speciesId]?.hatched) {
    return { changed: false, invited: null, removed: null, activeIds: getActiveCompanionIds(roster) };
  }
  const hatched = getHatchedSpeciesIds(roster);
  const current = getActiveCompanionIds(roster).filter((sid) => roster.profiles[sid]?.hatched);
  const isCurrentlyIn = current.includes(speciesId);

  if (isCurrentlyIn) {
    if (current.length <= 1) {
      return { changed: false, invited: null, removed: null, activeIds: current };
    }
    const next = current.filter((sid) => sid !== speciesId);
    if (roster.activeSpeciesId === speciesId) {
      roster.activeSpeciesId = next[0];
    }
    roster.playdateMembers = next;
    roster.displayMode = next.length <= 1 ? 'single' : next.length >= hatched.length ? 'all' : 'custom';
    return { changed: true, invited: null, removed: speciesId, activeIds: getActiveCompanionIds(roster) };
  }

  // Inviting a hatched friend into the session!
  const nextSet = new Set<SpeciesId>(current);
  if (!roster.profiles[roster.activeSpeciesId]?.hatched && hatched.length > 0) {
    roster.activeSpeciesId = speciesId;
  }
  nextSet.add(speciesId);
  const next = hatched.filter((sid) => nextSet.has(sid));
  roster.playdateMembers = next;
  roster.displayMode = next.length <= 1 ? 'single' : next.length >= hatched.length ? 'all' : 'custom';
  return { changed: true, invited: speciesId, removed: null, activeIds: getActiveCompanionIds(roster) };
}

export function setPlaydateAll(roster: PetRosterSave): SpeciesId[] {
  const hatched = getHatchedSpeciesIds(roster);
  if (hatched.length < 2) {
    roster.displayMode = 'single';
    roster.playdateMembers = [roster.activeSpeciesId];
    return getActiveCompanionIds(roster);
  }
  if (!roster.profiles[roster.activeSpeciesId]?.hatched) {
    roster.activeSpeciesId = hatched[0];
  }
  roster.displayMode = 'all';
  roster.playdateMembers = [...hatched];
  return getActiveCompanionIds(roster);
}

export function setPlaydateSolo(roster: PetRosterSave, speciesId?: SpeciesId): SpeciesId[] {
  if (speciesId && roster.profiles[speciesId]) {
    roster.activeSpeciesId = speciesId;
  }
  roster.displayMode = 'single';
  roster.playdateMembers = [roster.activeSpeciesId];
  return getActiveCompanionIds(roster);
}

/** Returns each species' favorite treat for Playdate Picnic Snack Scatter! */
export function getFavoriteTreatForSpecies(speciesId: SpeciesId): TreatType {
  if (speciesId === 'ptero_mini') return 'fish';
  if (speciesId === 'trike_baby') return 'fern';
  if (speciesId === 'brachio_baby') return 'leaf_branch';
  return 'berry';
}

/**
 * Computes neat cuddle-pile nap offsets around the shared Cozy Floor Nest:
 * - Slot 0 curls up right inside the cozy center leaf bowl `(0, 0)` (hopping in over the front rim!).
 * - Slots 1–3 curl up in a cozy outer semicircle arc in front of the nest (`r ≈ 0.58–0.60 m`,
 *   pairwise `>= 0.52 m` apart) completely clear of the twig rim, Lv 2–8 ferns, Keepsake Nook,
 *   Wishing Pond, Musical Toadstools, and back Vine Arch!
 */
export function computeCuddleNapOffset(index: number, total: number): { x: number; z: number } {
  if (total <= 1 || index <= 0) return { x: 0, z: 0 };
  if (total === 2) {
    return { x: -0.32, z: 0.48 };
  }
  if (total === 3) {
    return index === 1 ? { x: -0.38, z: 0.46 } : { x: 0.38, z: 0.46 };
  }
  const outerSlots: ReadonlyArray<{ x: number; z: number }> = [
    { x: -0.46, z: 0.36 },
    { x: 0.0, z: 0.6 },
    { x: 0.48, z: 0.36 },
  ];
  return outerSlots[(index - 1) % outerSlots.length];
}

/**
 * Computes a tiered photo semicircle in front of the player camera/headset for Gather & Group Pose:
 * - Ground dinos (`rex_baby`, `trike_baby`) line up cleanly in front left/right (`±0.34m`).
 * - Flying dino (`ptero_mini`) hovers centered slightly behind (`+0.24m`) at `floorY + 0.62m`.
 */
export function computeGroupPoseSlots(
  members: readonly PlaydateMember[],
  playerX: number,
  playerZ: number,
  forwardX: number,
  forwardZ: number,
  area: RoomPlayArea,
): GroupPoseSlot[] {
  const flen = Math.hypot(forwardX, forwardZ);
  const fx = flen > 1e-4 ? forwardX / flen : 0;
  const fz = flen > 1e-4 ? forwardZ / flen : -1;
  // Lateral right vector perpendicular to forward on XZ plane
  const rx = -fz;
  const rz = fx;

  const anchor = clampToPlayArea(area, playerX + fx * 1.32, playerZ + fz * 1.32);
  const groundMembers = members.filter((m) => !m.brain.isFlyingSpecies() && m.brain.isHatchedAndReady());
  const flyMembers = members.filter((m) => m.brain.isFlyingSpecies() && m.brain.isHatchedAndReady());

  // Put tall gentle Baby Brachiosaurus slightly behind the front row when 3+ ground dinos pose together!
  const frontGround = groundMembers.filter(
    (m) => !(groundMembers.length >= 3 && m.speciesId === 'brachio_baby'),
  );
  const backGround = groundMembers.filter((m) => groundMembers.length >= 3 && m.speciesId === 'brachio_baby');

  const slots: GroupPoseSlot[] = [];
  const frontCount = frontGround.length;
  for (let i = 0; i < frontCount; i++) {
    const spacing = frontCount >= 3 ? 0.54 : 0.66;
    const lateral = frontCount === 1 ? 0 : (i - (frontCount - 1) * 0.5) * spacing;
    const rawX = anchor.x + rx * lateral;
    const rawZ = anchor.z + rz * lateral;
    const clamped = clampToPlayArea(area, rawX, rawZ);
    slots.push({
      speciesId: frontGround[i].speciesId,
      x: clamped.x,
      y: area.floorY,
      z: clamped.z,
      faceX: playerX,
      faceZ: playerZ,
    });
  }

  for (let i = 0; i < backGround.length; i++) {
    const lateral = backGround.length === 1 ? 0 : (i - (backGround.length - 1) * 0.5) * 0.6;
    const rawX = anchor.x + fx * 0.34 + rx * lateral;
    const rawZ = anchor.z + fz * 0.34 + rz * lateral;
    const clamped = clampToPlayArea(area, rawX, rawZ);
    slots.push({
      speciesId: backGround[i].speciesId,
      x: clamped.x,
      y: area.floorY,
      z: clamped.z,
      faceX: playerX,
      faceZ: playerZ,
    });
  }

  for (let i = 0; i < flyMembers.length; i++) {
    const lateral = flyMembers.length === 1 ? 0 : (i - (flyMembers.length - 1) * 0.5) * 0.6;
    const rawX = anchor.x + fx * 0.24 + rx * lateral;
    const rawZ = anchor.z + fz * 0.24 + rz * lateral;
    const clamped = clampToPlayArea(area, rawX, rawZ);
    slots.push({
      speciesId: flyMembers[i].speciesId,
      x: clamped.x,
      y: area.floorY + 0.62,
      z: clamped.z,
      faceX: playerX,
      faceZ: playerZ,
    });
  }

  return slots;
}

/**
 * Pure-TypeScript Multi-Dino Playdate Coordinator (zero Three.js / WebXR imports).
 * Orchestrates:
 * - Soft personal-space separation & shared toy arbitration
 * - Pillar 1: Species-Specific Trio Chemistry (T-Rex ↔ Trike Play-Spar, Ptero Low Flyby & Shadow Chase, Melon Bowling Cheer Squad)
 * - Pillar 2: Contagious Moments (Follow-the-Leader Parade, Contagious Yawn → Cuddle-Pile Nap, Spicy Pepper Sneeze Chain, Copycat Tricks & Buddy High-Five)
 * - Pillar 3: Playdate-Only Tools (Picnic Snack Scatter matching & Gather Herd / Group Pose formation)
 */
export class PlaydateDirector {
  private greetCooldown = 6.0;
  private tagCooldown = 10.0;
  private pairChemistryCooldown = 8.0;
  private yawnChainCooldown = 0;
  private cuddleJoinCooldown = 0;
  private ballClaimedBy: SpeciesId | null = null;
  private ballPassRallyCount = 0;
  private ballPassPlayerTarget: SpeciesId | null = null;
  private ballLastPasserId: SpeciesId | null = null;
  private ballPassTargetId: SpeciesId | null = null;
  private ballPassLockTimer = 0;
  private lastPairChemistryKind: 'spar' | 'sky_boop' | 'flyby' | null = null;
  private readonly pairCandidates: Array<'spar' | 'sky_boop' | 'flyby'> = [];
  private flybyBuddyCursor = 0;
  private amberBuddyCursor = 0;
  private bomberBuddyCursor = 0;
  private bandBeatCount = 0;
  private gatherPoseWavePending = false;
  private readonly rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  public getBallClaimedBy(): SpeciesId | null {
    return this.ballClaimedBy;
  }

  public setBallClaimedBy(speciesId: SpeciesId | null): void {
    this.ballClaimedBy = speciesId;
  }

  public clearBallClaim(): void {
    this.ballClaimedBy = null;
    this.ballPassRallyCount = 0;
    this.ballPassPlayerTarget = null;
    this.ballLastPasserId = null;
    this.ballPassTargetId = null;
    this.ballPassLockTimer = 0;
  }

  public getBallPassRallyCount(): number {
    return this.ballPassRallyCount;
  }

  /**
   * Player-in-the-loop Pass-Around Fetch: tapping any buddy mid-rally calls the next pass directly to them!
   */
  public callPassToBuddy(targetId: SpeciesId): void {
    this.ballPassPlayerTarget = targetId;
  }

  /**
   * Decides whether a dino that just picked up the Fetch Ball in Playdate should pass it to a buddy
   * instead of walking straight back solo.
   */
  public pickBallPassReceiver(
    members: readonly PlaydateMember[],
    holderId: SpeciesId,
  ): { receiver: PlaydateMember; rallyStep: number } | null {
    if (members.length < 2) return null;
    const holder = members.find((m) => m.speciesId === holderId);
    if (!holder) return null;
    const maxPasses = this.ballPassPlayerTarget ? 4 : 2;
    if (this.ballPassRallyCount >= maxPasses) {
      this.ballPassPlayerTarget = null;
      this.ballPassTargetId = null;
      this.ballPassLockTimer = 0;
      this.ballClaimedBy = holderId;
      return null;
    }

    // 1. Honor explicit player tap-to-call buddy first!
    if (this.ballPassPlayerTarget && this.ballPassPlayerTarget !== holderId) {
      const requested = members.find((m) => m.speciesId === this.ballPassPlayerTarget);
      this.ballPassPlayerTarget = null;
      if (
        requested &&
        requested.brain.isHatchedAndReady() &&
        !requested.brain.isFlyingSpecies() &&
        requested.brain.state !== 'SLEEPING' &&
        requested.brain.state !== 'EATING' &&
        requested.brain.state !== 'SNEEZING'
      ) {
        this.ballPassRallyCount += 1;
        this.ballLastPasserId = holderId;
        this.ballPassTargetId = requested.speciesId;
        this.ballPassLockTimer = 3.6;
        this.ballClaimedBy = requested.speciesId;
        return { receiver: requested, rallyStep: this.ballPassRallyCount };
      }
    }

    // 2. Otherwise pick the best ready ground buddy within 0.65..3.4m (preferring a fresh buddy!)
    let best: PlaydateMember | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === holderId || m.brain.isFlyingSpecies()) continue;
      if (!m.brain.isCalmForPlaydate() || m.brain.perchedOnHand || m.brain.currentSurfaceId !== null)
        continue;
      const d = Math.hypot(m.brain.x - holder.brain.x, m.brain.z - holder.brain.z);
      if (d < 0.62 || d > 3.5) continue;
      const repeatPenalty = m.speciesId === this.ballLastPasserId ? 0.9 : 0;
      const score = Math.abs(d - 1.55) + repeatPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    if (!best) {
      this.ballPassTargetId = null;
      this.ballPassLockTimer = 0;
      this.ballClaimedBy = holderId;
      return null;
    }
    this.ballPassRallyCount += 1;
    this.ballLastPasserId = holderId;
    this.ballPassTargetId = best.speciesId;
    this.ballPassLockTimer = 3.6;
    this.ballClaimedBy = best.speciesId;
    return { receiver: best, rallyStep: this.ballPassRallyCount };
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

    // Keep intended pass receiver locked while the passer telegraphs & launches the pass!
    if (this.ballPassTargetId && this.ballPassLockTimer > 0) {
      const target = members.find((m) => m.speciesId === this.ballPassTargetId);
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
        this.ballClaimedBy = target.speciesId;
        return target.speciesId;
      }
      this.ballPassTargetId = null;
      this.ballPassLockTimer = 0;
    }

    // Keep existing claimant if still actively fetching or carrying the ball (excluding a dino in BUDDY_PASS)
    if (this.ballClaimedBy) {
      const existing = members.find((m) => m.speciesId === this.ballClaimedBy);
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
      if (m.speciesId === this.ballLastPasserId && m.brain.isBallDropCoolingDown()) {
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
    this.ballClaimedBy = bestId;
    return bestId;
  }

  /** Celebrates with nearby buddies when one companion returns the Fetch Ball! */
  public notifyBallReturned(members: readonly PlaydateMember[], fetcherId: SpeciesId): void {
    this.clearBallClaim();
    const fetcher = members.find((m) => m.speciesId === fetcherId);
    if (!fetcher) return;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === fetcherId) continue;
      if (!m.brain.isCalmForPlaydate() && m.brain.state !== 'FLY_PATROL') continue;
      const d = Math.hypot(m.brain.x - fetcher.brain.x, m.brain.z - fetcher.brain.z);
      if (d <= 2.6) {
        m.brain.awardBuddyBonus(5, true);
      }
    }
  }

  /**
   * Playdate 2.0 — Group Cuddle Chain: when one dino is being petted steadily, up to 2 nearby calm
   * ground buddies trot up beside it (mesh-safe 0.50m spacing) and lean in for multi-dino petting!
   */
  public notifyBuddyPetting(
    members: readonly PlaydateMember[],
    pettedId: SpeciesId,
    playerX: number,
    playerZ: number,
    area: RoomPlayArea,
  ): SpeciesId[] {
    if (this.cuddleJoinCooldown > 0 || members.length < 2) return [];
    const petted = members.find((m) => m.speciesId === pettedId);
    if (!petted || petted.brain.isFlyingState() || petted.brain.currentSurfaceId !== null) return [];

    // Compute lateral vector perpendicular to petted -> player so buddies flank cleanly on left/right!
    const toPx = playerX - petted.brain.x;
    const toPz = playerZ - petted.brain.z;
    const len = Math.hypot(toPx, toPz);
    const fx = len > 1e-4 ? toPx / len : 0;
    const fz = len > 1e-4 ? toPz / len : 1;
    const rx = -fz;
    const rz = fx;

    const joined: SpeciesId[] = [];
    for (let i = 0; i < members.length && joined.length < 2; i++) {
      const m = members[i];
      if (m.speciesId === pettedId || m.brain.isFlyingSpecies()) continue;
      if (!m.brain.isCalmForPlaydate() || m.brain.perchedOnHand || m.brain.currentSurfaceId !== null)
        continue;
      const d = Math.hypot(m.brain.x - petted.brain.x, m.brain.z - petted.brain.z);
      if (d < 0.38 || d > 2.35) continue;
      const sideSign = joined.length === 0 ? -1 : 1;
      const slotX = petted.brain.x + rx * 0.52 * sideSign + fx * 0.08;
      const slotZ = petted.brain.z + rz * 0.52 * sideSign + fz * 0.08;
      if (m.brain.startBuddyCuddleJoin(pettedId, slotX, slotZ, playerX, playerZ, area, 5.0)) {
        joined.push(m.speciesId);
      }
    }
    if (joined.length > 0) {
      this.cuddleJoinCooldown = 9.5;
    }
    return joined;
  }

  /**
   * Playdate 2.0 — Fast Belly Tickle Giggle Chain: ripples playful wiggles & giggles to nearby buddies!
   */
  public notifyFastTickleGiggle(members: readonly PlaydateMember[], tickledId: SpeciesId): number {
    const tickled = members.find((m) => m.speciesId === tickledId);
    if (!tickled || members.length < 2) return 0;
    let giggled = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === tickledId || m.brain.perchedOnHand) continue;
      if (
        !m.brain.isCalmForPlaydate() &&
        m.brain.state !== 'BUDDY_CUDDLE_JOIN' &&
        m.brain.state !== 'FLY_PATROL'
      ) {
        continue;
      }
      const d = Math.hypot(m.brain.x - tickled.brain.x, m.brain.z - tickled.brain.z);
      if (d <= 2.4) {
        if (m.brain.isFlyingState()) {
          m.brain.awardBuddyBonus(6, true);
          giggled++;
        } else if (m.brain.triggerChorusEmote('happy_dance', 0.12 + giggled * 0.14)) {
          giggled++;
        }
      }
    }
    return giggled;
  }

  /**
   * Playdate 2.0 — Player-Conducted Dino Band Jam: gathers active companions into a musical arc facing
   * the player's Dino Tambourine!
   */
  public triggerBandJam(
    members: readonly PlaydateMember[],
    playerX: number,
    playerZ: number,
    forwardX: number,
    forwardZ: number,
    area: RoomPlayArea,
    durationSec = 13.0,
  ): GroupPoseSlot[] {
    const slots = computeGroupPoseSlots(members, playerX, playerZ, forwardX, forwardZ, area);
    this.bandBeatCount = 0;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const m = members.find((mem) => mem.speciesId === s.speciesId);
      if (m) {
        m.brain.startBuddyBandJam(s.x, s.y, s.z, s.faceX, s.faceZ, area, durationSec);
      }
    }
    return slots;
  }

  public isBandJamActive(members: readonly PlaydateMember[]): boolean {
    for (let i = 0; i < members.length; i++) {
      if (members[i].brain.state === 'BUDDY_BAND_JAM') return true;
    }
    return false;
  }

  public triggerBandBeat(members: readonly PlaydateMember[], soloSpeciesId: SpeciesId | null = null): number {
    this.bandBeatCount += 1;
    let answered = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.brain.state !== 'BUDDY_BAND_JAM') continue;
      const isSolo = soloSpeciesId !== null && m.speciesId === soloSpeciesId;
      if (soloSpeciesId !== null && !isSolo) {
        // Non-solo buddies bob gently on the beat while spotlighting the tapped soloist!
        m.brain.triggerBandBeat(this.bandBeatCount, false);
        continue;
      }
      if (m.brain.triggerBandBeat(this.bandBeatCount, isSolo)) {
        answered++;
      }
    }
    return answered;
  }

  public getBandBeatCount(): number {
    return this.bandBeatCount;
  }

  public stopBandJam(members: readonly PlaydateMember[]): void {
    for (let i = 0; i < members.length; i++) {
      members[i].brain.stopBuddyBandJam();
    }
  }

  /**
   * Player Jump-In during Rex ↔ Trike Play-Spar: turns the duel into a 3-Way Victory High-Five!
   */
  public trySparPlayerJumpIn(members: readonly PlaydateMember[], playerX: number, playerZ: number): boolean {
    let triggered = false;
    for (let i = 0; i < members.length; i++) {
      if (members[i].brain.state === 'BUDDY_SPAR') {
        if (members[i].brain.triggerSparPlayerHighFive(playerX, playerZ)) {
          triggered = true;
        }
      }
    }
    return triggered;
  }

  /**
   * Player Jump-In during Ptero Low Flyby: Thermal or Bubbles boost Ptero into a Turbo Barrel-Roll + buddy cheer!
   */
  public tryFlybyPlayerJumpIn(members: readonly PlaydateMember[]): boolean {
    const ptero = members.find((m) => m.speciesId === 'ptero_mini' && m.brain.state === 'BUDDY_FLYBY');
    if (!ptero) return false;
    if (!ptero.brain.triggerFlybyTurboBoost()) return false;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === 'ptero_mini') continue;
      if (m.brain.state === 'BUDDY_PLAY' || m.brain.isCalmForPlaydate()) {
        m.brain.awardBuddyBonus(8, true);
      }
    }
    return true;
  }

  /**
   * When one companion eats a shared treat, any nearby buddy that was racing for the same treat
   * gracefully clears its treat target and does an adorable curious head-tilt!
   * (Skipped for buddies pursuing a *different* Picnic treat slot!)
   */
  public notifyTreatEaten(
    members: readonly PlaydateMember[],
    eaterId: SpeciesId,
    hasOtherActiveTreats = false,
  ): void {
    if (hasOtherActiveTreats) return;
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
   * Pillar 1.3 — Melon Bowling Cheer Squad: when Baby Triceratops lines up a melon shot,
   * nearby calm ground buddies turn to watch eagerly!
   */
  public notifyMelonBowlingStart(
    members: readonly PlaydateMember[],
    bowlerId: SpeciesId,
    targetX: number,
    targetZ: number,
  ): number {
    let cheering = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === bowlerId || m.brain.isFlyingSpecies()) continue;
      if (!m.brain.isCalmForPairChemistry()) continue;
      const d = Math.hypot(m.brain.x - targetX, m.brain.z - targetZ);
      if (d <= 3.0) {
        if (m.brain.startBuddyCheer(targetX, targetZ, 4.5, bowlerId)) {
          cheering++;
        }
      }
    }
    return cheering;
  }

  /**
   * Pillar 1.3 — Melon Bowling Strike Celebration: watching buddies erupt into happy hops or spins!
   */
  public notifyMelonStrike(members: readonly PlaydateMember[], bowlerId: SpeciesId): number {
    let celebrated = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === bowlerId) continue;
      if (m.brain.state === 'BUDDY_CHEER' || m.brain.isCalmForPlaydate() || m.brain.state === 'FLY_PATROL') {
        if (!m.brain.isFlyingState() && this.rng() < 0.45) {
          m.brain.triggerChorusEmote('trick_spin', celebrated * 0.14);
        } else {
          m.brain.awardBuddyBonus(6, true);
        }
        celebrated++;
      }
    }
    return celebrated;
  }

  /**
   * Baby T-Rex Tug-of-War Cheer Squad: nearby calm buddies watch and cheer as T-Rex tugs!
   */
  public notifyTugStart(
    members: readonly PlaydateMember[],
    tuggerId: SpeciesId,
    targetX: number,
    targetZ: number,
  ): number {
    let cheering = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === tuggerId || m.brain.isFlyingSpecies()) continue;
      if (!m.brain.isCalmForPairChemistry()) continue;
      const d = Math.hypot(m.brain.x - targetX, m.brain.z - targetZ);
      if (d <= 3.0 && m.brain.startBuddyCheer(targetX, targetZ, 4.5, tuggerId)) {
        cheering++;
      }
    }
    return cheering;
  }

  /**
   * Baby T-Rex Tug-of-War Tumble Giggle: when Rex tumbles onto its rump, watching buddies burst into giggles!
   */
  public notifyTugTumble(
    members: readonly PlaydateMember[],
    tuggerId: SpeciesId,
    rexX: number,
    rexZ: number,
  ): number {
    let giggled = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === tuggerId) continue;
      if (m.brain.state === 'BUDDY_CHEER' || m.brain.isCalmForPlaydate()) {
        m.brain.queueDelayedReaction('pepper_startle', 0.16 + giggled * 0.14, {
          partnerId: tuggerId,
          targetX: rexX,
          targetZ: rexZ,
        });
        m.brain.awardBuddyBonus(8, false);
        giggled++;
      }
    }
    return giggled;
  }

  /**
   * Autonomous Playdate Dino-vs-Dino Tug-of-War: if the Tug Rope rests on the floor near Rex and
   * another calm ground buddy (Trike or Brachio), both clamp opposite ends for a 4s tug match!
   */
  public tryStartBuddyTug(
    members: readonly PlaydateMember[],
    ropeX: number,
    ropeZ: number,
  ): SpeciesId | null {
    const rex = members.find((m) => m.speciesId === 'rex_baby');
    if (!rex || !rex.brain.isHatchedAndReady()) return null;
    if (!rex.brain.isCalmForPairChemistry() && rex.brain.state !== 'TUG_APPROACH') return null;

    let bestBuddy: PlaydateMember | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === 'rex_baby' || m.brain.isFlyingSpecies()) continue;
      if (!m.brain.isCalmForPairChemistry()) continue;
      const d = Math.hypot(m.brain.x - ropeX, m.brain.z - ropeZ);
      const sep = Math.hypot(m.brain.x - rex.brain.x, m.brain.z - rex.brain.z);
      if (d <= 1.25 && sep >= 0.28 && sep <= 1.35 && d < bestDist) {
        bestDist = d;
        bestBuddy = m;
      }
    }
    if (!bestBuddy) return null;

    const okRex = rex.brain.startBuddyTug(bestBuddy.brain.x, bestBuddy.brain.z, 4.0);
    const okBuddy = bestBuddy.brain.startBuddyTug(rex.brain.x, rex.brain.z, 4.0);
    if (!okRex || !okBuddy) {
      rex.brain.stopTugCleanly();
      bestBuddy.brain.stopTugCleanly();
      return null;
    }
    return bestBuddy.speciesId;
  }

  /**
   * Pillar 2.1 — Follow-the-Leader Parade: when the Lead Dino is beckoned or led across the room,
   * calm buddies fall into a trailing conga line (and Ptero flies escort overhead)!
   */
  public notifyLeaderMove(
    members: readonly PlaydateMember[],
    leadId: SpeciesId,
    destX: number,
    destZ: number,
    area: RoomPlayArea,
  ): number {
    const leader = members.find((m) => m.speciesId === leadId);
    if (!leader || members.length < 2) return 0;
    const travelDist = Math.hypot(destX - leader.brain.x, destZ - leader.brain.z);
    if (travelDist < 0.85) return 0;

    const dirX = (destX - leader.brain.x) / travelDist;
    const dirZ = (destZ - leader.brain.z) / travelDist;
    let joined = 0;
    let groundRank = 1;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === leadId) continue;
      if ((!m.brain.isCalmForPlaydate() && m.brain.state !== 'FLY_PATROL') || m.brain.perchedOnHand) continue;
      if (m.brain.isFlyingSpecies()) {
        if (m.brain.startBuddyParade(destX, destZ, area, 4.4)) {
          joined++;
        }
      } else {
        const trailX = destX - dirX * (0.58 * groundRank);
        const trailZ = destZ - dirZ * (0.58 * groundRank);
        if (m.brain.startBuddyParade(trailX, trailZ, area, 4.8)) {
          groundRank++;
          joined++;
        }
      }
    }
    return joined;
  }

  /**
   * Pillar 2.2 — Contagious Yawn → Synchronized Cuddle-Pile Nap!
   * When any dino yawns or heads to the nest to sleep, nearby calm buddies catch the yawn 1.0–1.8s later
   * and (if headingToNap) trot over to curl up in their assigned Cozy Floor Nest cuddle-pile slots!
   */
  public notifyContagiousYawn(
    members: readonly PlaydateMember[],
    yawnerId: SpeciesId,
    headingToNap: boolean,
  ): number {
    if (!headingToNap && this.yawnChainCooldown > 0) return 0;
    const yawner = members.find((m) => m.speciesId === yawnerId);
    if (!yawner || members.length < 2) return 0;
    if (headingToNap) {
      this.syncNapOffsets(members);
    }
    let caught = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === yawnerId) continue;
      const eligibleForYawn =
        m.brain.isCalmForPlaydate() ||
        m.brain.state === 'BUDDY_CUDDLE_JOIN' ||
        (headingToNap && m.brain.state === 'FLY_PATROL');
      if (!eligibleForYawn || m.brain.perchedOnHand) continue;
      const dist = Math.hypot(m.brain.x - yawner.brain.x, m.brain.z - yawner.brain.z);
      if (dist <= 3.4) {
        const delay = 1.0 + caught * 0.45 + this.rng() * 0.35;
        if (m.brain.queueDelayedReaction(headingToNap ? 'yawn_nap' : 'yawn', delay)) {
          caught++;
        }
      }
    }
    if (caught > 0) {
      this.yawnChainCooldown = 14.0;
    }
    return caught;
  }

  /**
   * Pillar 2.3 — Spicy Pepper Sneeze Chain Reaction!
   * Nearby buddies startle with `shy_peek` -> `curious_tilt` + giggles!
   */
  public notifyPepperSneeze(members: readonly PlaydateMember[], sneezerId: SpeciesId): number {
    const sneezer = members.find((m) => m.speciesId === sneezerId);
    if (!sneezer || members.length < 2) return 0;
    let startled = 0;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === sneezerId) continue;
      if (!m.brain.isCalmForPlaydate() || m.brain.perchedOnHand || m.brain.isFlyingState()) continue;
      const dist = Math.hypot(m.brain.x - sneezer.brain.x, m.brain.z - sneezer.brain.z);
      if (dist <= 2.5) {
        const delay = 0.14 + startled * 0.14;
        if (
          m.brain.queueDelayedReaction('pepper_startle', delay, {
            partnerId: sneezerId,
            targetX: sneezer.brain.x,
            targetZ: sneezer.brain.z,
          })
        ) {
          startled++;
        }
      }
    }
    return startled;
  }

  /**
   * Pillar 2.4 — Copycat Tricks & Buddy High-Five across all 7 tricks!
   * When `trickId === 'trick_highfive'` and two ground dinos are close (`<= 1.6m`),
   * they turn to face each other for a joyful Buddy High-Five connect burst!
   */
  public triggerCopycatTricks(
    members: readonly PlaydateMember[],
    trickId: TrickId,
    leadSpeciesId: SpeciesId,
  ): { joined: number; buddyHighFive: boolean } {
    if (trickId === 'trick_highfive' && members.length >= 2) {
      const lead = members.find((m) => m.speciesId === leadSpeciesId);
      let pairA: PlaydateMember | null = null;
      let pairB: PlaydateMember | null = null;

      // Prefer pairing the Lead Dino (when grounded) with its closest calm ground buddy within 1.65m!
      if (lead && !lead.brain.isFlyingSpecies()) {
        let bestDist = 1.65;
        for (let i = 0; i < members.length; i++) {
          const m = members[i];
          if (m.speciesId === leadSpeciesId || m.brain.isFlyingSpecies()) continue;
          if (!m.brain.isCalmForPlaydate() || m.brain.perchedOnHand) continue;
          const d = Math.hypot(m.brain.x - lead.brain.x, m.brain.z - lead.brain.z);
          if (d < bestDist) {
            bestDist = d;
            pairA = lead;
            pairB = m;
          }
        }
      }

      // If Lead is flying (e.g. ptero_mini) or out of range, still pair any 2 nearby calm ground buddies!
      if (!pairA || !pairB) {
        let bestDist = 1.65;
        for (let i = 0; i < members.length; i++) {
          const a = members[i];
          if (a.brain.isFlyingSpecies() || !a.brain.isCalmForPlaydate() || a.brain.perchedOnHand) continue;
          for (let j = i + 1; j < members.length; j++) {
            const b = members[j];
            if (b.brain.isFlyingSpecies() || !b.brain.isCalmForPlaydate() || b.brain.perchedOnHand) continue;
            const d = Math.hypot(b.brain.x - a.brain.x, b.brain.z - a.brain.z);
            if (d < bestDist) {
              bestDist = d;
              pairA = a;
              pairB = b;
            }
          }
        }
      }

      if (pairA && pairB) {
        let joined = 0;
        if (pairA.brain.triggerBuddyHighFive(pairB.speciesId, pairB.brain.x, pairB.brain.z, 0)) {
          joined++;
        }
        if (pairB.brain.triggerBuddyHighFive(pairA.speciesId, pairA.brain.x, pairA.brain.z, 0.12)) {
          joined++;
        }
        // Any remaining companions (including flying Lead Ptero!) copy along happily!
        for (let i = 0; i < members.length; i++) {
          const m = members[i];
          if (m.speciesId === pairA.speciesId || m.speciesId === pairB.speciesId) continue;
          const delay = m.speciesId === leadSpeciesId ? 0 : 0.28;
          if (m.brain.triggerChorusEmote(trickId, delay)) {
            joined++;
          }
        }
        return { joined, buddyHighFive: true };
      }
    }

    let joined = 0;
    let buddyOrder = 1;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      const delay = m.speciesId === leadSpeciesId ? 0 : 0.22 + (buddyOrder++ - 1) * 0.16;
      if (m.brain.triggerChorusEmote(trickId, delay)) {
        joined++;
      }
    }
    return { joined, buddyHighFive: false };
  }

  /**
   * Triggers a staggered multi-dino Party Dance or Group Rawr harmony across all hatched companions!
   */
  public triggerGroupChorus(
    members: readonly PlaydateMember[],
    trickId: TrickId,
    leadSpeciesId: SpeciesId,
  ): number {
    return this.triggerCopycatTricks(members, trickId, leadSpeciesId).joined;
  }

  /**
   * Pillar 3.2 — Gather Herd & Group Pose Mode!
   * Calls all hatched companions into a tiered semicircle facing the player/camera.
   */
  public triggerGatherPose(
    members: readonly PlaydateMember[],
    playerX: number,
    playerZ: number,
    forwardX: number,
    forwardZ: number,
    area: RoomPlayArea,
    holdDurationSec = 6.8,
  ): GroupPoseSlot[] {
    const slots = computeGroupPoseSlots(members, playerX, playerZ, forwardX, forwardZ, area);
    let started = 0;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const m = members.find((mem) => mem.speciesId === s.speciesId);
      if (m && m.brain.startBuddyGatherPose(s.x, s.y, s.z, s.faceX, s.faceZ, area, holdDurationSec)) {
        started++;
      }
    }
    this.gatherPoseWavePending = started >= 2;
    return slots;
  }

  public isGatherPoseActive(members: readonly PlaydateMember[]): boolean {
    for (let i = 0; i < members.length; i++) {
      if (members[i].brain.isHeadingToGatherPose()) return true;
    }
    return false;
  }

  public isGatherPoseReady(members: readonly PlaydateMember[]): boolean {
    for (let i = 0; i < members.length; i++) {
      if (members[i].brain.isGatherPoseArrived()) return true;
    }
    return false;
  }

  /**
   * Optional Playdate twist: when Mini Pterodactyl scavenges an Amber Gem without an offered hand,
   * it may deliver the treasure beside a rotating calm grounded buddy (clamped inside the play area)!
   */
  public pickAmberBuddyTarget(
    members: readonly PlaydateMember[],
    pteroId: SpeciesId,
    area?: RoomPlayArea,
  ): { partnerId: SpeciesId; x: number; z: number } | null {
    if (members.length < 2 || this.rng() >= 0.5) return null;
    const n = members.length;
    for (let step = 0; step < n; step++) {
      const idx = (this.amberBuddyCursor + step) % n;
      const m = members[idx];
      if (m.speciesId === pteroId || m.brain.isFlyingSpecies()) continue;
      if (m.brain.isCalmForPlaydate()) {
        this.amberBuddyCursor = (idx + 1) % n;
        const dropX = m.brain.x + 0.22;
        const dropZ = m.brain.z + 0.14;
        if (area) {
          const safe = clampToPlayArea(area, dropX, dropZ);
          return { partnerId: m.speciesId, x: safe.x, z: safe.z };
        }
        return { partnerId: m.speciesId, x: m.brain.x, z: m.brain.z };
      }
    }
    return null;
  }

  /**
   * Rotates Mini Pterodactyl's Winter Snowball Bomber target cleanly across all hatched ground buddies!
   */
  public pickSnowBomberBuddyTarget(
    members: readonly PlaydateMember[],
    pteroId: SpeciesId,
  ): { partnerId: SpeciesId; x: number; z: number } | null {
    const n = members.length;
    if (n < 2) return null;
    for (let step = 0; step < n; step++) {
      const idx = (this.bomberBuddyCursor + step) % n;
      const m = members[idx];
      if (m.speciesId === pteroId || m.brain.isFlyingSpecies() || !m.brain.isHatchedAndReady()) continue;
      return { partnerId: m.speciesId, x: m.brain.x, z: m.brain.z };
    }
    return null;
  }

  public advanceSnowBomberTarget(memberCount: number): void {
    if (memberCount > 1) {
      this.bomberBuddyCursor = (this.bomberBuddyCursor + 1) % memberCount;
    }
  }

  /**
   * Per-frame Playdate Mode tick:
   * 1. Soft personal-space separation
   * 2. Live Ptero-flyby gaze tracking & Gather Pose synchronized wave
   * 3. Species-specific Trio Chemistry (T-Rex ↔ Trike Play-Spar & Ptero Low Flyby)
   * 4. Friendly Nose-Boop Greetings & Playful Zoomie Tag
   */
  public step(dtRaw: number, members: readonly PlaydateMember[], area: RoomPlayArea): PlaydateEvent | null {
    if (members.length < 2) return null;
    const dt = Math.min(Math.max(dtRaw, 0), 0.05);

    if (this.greetCooldown > 0) this.greetCooldown = Math.max(0, this.greetCooldown - dt);
    if (this.tagCooldown > 0) this.tagCooldown = Math.max(0, this.tagCooldown - dt);
    if (this.pairChemistryCooldown > 0) {
      this.pairChemistryCooldown = Math.max(0, this.pairChemistryCooldown - dt);
    }
    if (this.yawnChainCooldown > 0) {
      this.yawnChainCooldown = Math.max(0, this.yawnChainCooldown - dt);
    }
    if (this.cuddleJoinCooldown > 0) {
      this.cuddleJoinCooldown = Math.max(0, this.cuddleJoinCooldown - dt);
    }
    if (this.ballPassLockTimer > 0) {
      this.ballPassLockTimer = Math.max(0, this.ballPassLockTimer - dt);
      if (this.ballPassLockTimer === 0) {
        this.ballPassTargetId = null;
      }
    }

    // 1. Soft personal-space separation so grounded dinos never clip meshes into each other!
    const minSep = 0.44;
    for (let i = 0; i < members.length; i++) {
      const a = members[i].brain;
      if (
        !a.isHatchedAndReady() ||
        a.isFlyingState() ||
        a.perchedOnHand ||
        a.state === 'SLEEPING' ||
        (area.nestZone && a.isInsideNestBed(area))
      ) {
        continue;
      }
      for (let j = i + 1; j < members.length; j++) {
        const b = members[j].brain;
        if (
          !b.isHatchedAndReady() ||
          b.isFlyingState() ||
          b.perchedOnHand ||
          b.state === 'SLEEPING' ||
          (area.nestZone && b.isInsideNestBed(area))
        ) {
          continue;
        }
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

    // 2a. Keep shadow-chasing ground dinos looking up at a low-swooping Mini Pterodactyl!
    const ptero = members.find((m) => m.speciesId === 'ptero_mini');
    if (ptero && ptero.brain.state === 'BUDDY_FLYBY') {
      for (let i = 0; i < members.length; i++) {
        const m = members[i];
        if (!m.brain.isFlyingSpecies() && m.brain.state === 'BUDDY_PLAY') {
          m.brain.updateBuddyLookTarget(ptero.brain.x, ptero.brain.y, ptero.brain.z);
        }
      }
    }

    // 2b. Synchronized wave when all Gather Pose members (including taking-off Ptero!) have reached their photo spots!
    if (this.gatherPoseWavePending) {
      let posingCount = 0;
      let arrivedCount = 0;
      for (let i = 0; i < members.length; i++) {
        if (members[i].brain.isHeadingToGatherPose()) {
          posingCount++;
          if (members[i].brain.isGatherPoseArrived()) arrivedCount++;
        }
      }
      if (posingCount === 0) {
        this.gatherPoseWavePending = false;
      } else if (arrivedCount === posingCount) {
        this.gatherPoseWavePending = false;
        let idx = 0;
        for (let i = 0; i < members.length; i++) {
          if (members[i].brain.isGatherPoseArrived()) {
            members[i].brain.triggerGatherPoseWave('photo_pose', idx * 0.14);
            idx++;
          }
        }
        return { type: 'gather_pose_wave', a: members[0].speciesId, count: arrivedCount };
      }
    }

    // 3. Pillar 1 — Species-Specific Pair Chemistry (fair anti-repeat selection across Spar, Sky Boop & Low Flyby!)
    if (this.pairChemistryCooldown <= 0) {
      const rex = members.find((m) => m.speciesId === 'rex_baby');
      const trike = members.find((m) => m.speciesId === 'trike_baby');
      const brachio = members.find((m) => m.speciesId === 'brachio_baby');
      const pteroReady = Boolean(
        ptero &&
        !ptero.brain.perchedOnHand &&
        (ptero.brain.state === 'FLY_PATROL' || ptero.brain.isCalmForPairChemistry()),
      );

      const canSpar = Boolean(
        rex &&
        trike &&
        rex.brain.isCalmForPairChemistry() &&
        trike.brain.isCalmForPairChemistry() &&
        rex.brain.currentSurfaceId === null &&
        trike.brain.currentSurfaceId === null &&
        (() => {
          const d = Math.hypot(rex.brain.x - trike.brain.x, rex.brain.z - trike.brain.z);
          return d >= 0.58 && d <= 1.58;
        })(),
      );

      const canSkyBoop = Boolean(
        ptero &&
        pteroReady &&
        brachio &&
        brachio.brain.isCalmForPairChemistry() &&
        brachio.brain.currentSurfaceId === null &&
        (() => {
          const d = Math.hypot(brachio.brain.x - ptero.brain.x, brachio.brain.z - ptero.brain.z);
          return d >= 0.45 && d <= 2.85;
        })(),
      );

      let flybyGround: PlaydateMember | null = null;
      let flybyGroundIdx = -1;
      if (ptero && pteroReady) {
        const n = members.length;
        for (let step = 0; step < n; step++) {
          const idx = (this.flybyBuddyCursor + step) % n;
          const ground = members[idx];
          if (ground.brain.isFlyingSpecies() || !ground.brain.isCalmForPairChemistry()) continue;
          if (ground.brain.currentSurfaceId !== null) continue;
          const d = Math.hypot(ground.brain.x - ptero.brain.x, ground.brain.z - ptero.brain.z);
          if (d >= 0.45 && d <= 2.65) {
            flybyGround = ground;
            flybyGroundIdx = idx;
            break;
          }
        }
      }

      this.pairCandidates.length = 0;
      if (canSpar) this.pairCandidates.push('spar');
      if (canSkyBoop) this.pairCandidates.push('sky_boop');
      if (flybyGround) this.pairCandidates.push('flyby');

      if (this.pairCandidates.length > 0) {
        // Rotate fairly so Ptero Low Flyby never crowds out Rex↔Trike Play-Spar or Brachio↔Ptero Sky Boop!
        if (this.pairCandidates.length >= 2 && this.lastPairChemistryKind !== null) {
          const lastIdx = this.pairCandidates.indexOf(this.lastPairChemistryKind);
          if (lastIdx >= 0) {
            this.pairCandidates.splice(lastIdx, 1);
          }
        }
        const chosenIdx = Math.min(
          this.pairCandidates.length - 1,
          Math.floor(this.rng() * this.pairCandidates.length),
        );
        const chosen = this.pairCandidates[chosenIdx];

        if (chosen === 'spar' && rex && trike) {
          const okR = rex.brain.startBuddySpar('trike_baby', trike.brain.x, trike.brain.z, area);
          const okT = trike.brain.startBuddySpar('rex_baby', rex.brain.x, rex.brain.z, area);
          if (okR && okT) {
            this.lastPairChemistryKind = 'spar';
            this.pairChemistryCooldown = 22.0 + this.rng() * 10.0;
            this.greetCooldown = Math.max(this.greetCooldown, 10.0);
            return { type: 'buddy_spar', a: 'rex_baby', b: 'trike_baby' };
          }
        } else if (chosen === 'sky_boop' && ptero && brachio) {
          const boopY = area.floorY + 0.56;
          const okP = ptero.brain.startBuddySkyBoop(
            'brachio_baby',
            brachio.brain.x,
            boopY,
            brachio.brain.z,
            area,
          );
          const okB = brachio.brain.startBuddySkyBoop(
            'ptero_mini',
            ptero.brain.x,
            boopY,
            ptero.brain.z,
            area,
          );
          if (okP && okB) {
            this.lastPairChemistryKind = 'sky_boop';
            this.pairChemistryCooldown = 21.0 + this.rng() * 9.0;
            this.greetCooldown = Math.max(this.greetCooldown, 10.0);
            return { type: 'buddy_sky_boop', a: 'ptero_mini', b: 'brachio_baby' };
          }
        } else if (chosen === 'flyby' && ptero && flybyGround) {
          const dx = flybyGround.brain.x - ptero.brain.x;
          const dz = flybyGround.brain.z - ptero.brain.z;
          const d = Math.hypot(dx, dz);
          const nx = d > 1e-4 ? dx / d : 1;
          const nz = d > 1e-4 ? dz / d : 0;
          const exit = clampToPlayArea(
            area,
            flybyGround.brain.x + nx * 1.35,
            flybyGround.brain.z + nz * 1.35,
          );
          const okP = ptero.brain.startBuddyFlyby(
            flybyGround.speciesId,
            flybyGround.brain.x,
            flybyGround.brain.z,
            exit.x,
            exit.z,
            area,
          );
          const okG = flybyGround.brain.startBuddyShadowChase(
            'ptero_mini',
            exit.x,
            exit.z,
            area.floorY + 0.78,
            area,
            3.2,
          );
          if (okP && okG) {
            this.lastPairChemistryKind = 'flyby';
            this.flybyBuddyCursor = (flybyGroundIdx + 1) % members.length;
            this.pairChemistryCooldown = 20.0 + this.rng() * 10.0;
            this.tagCooldown = Math.max(this.tagCooldown, 10.0);
            return { type: 'buddy_flyby', a: 'ptero_mini', b: flybyGround.speciesId };
          }
        }
      }
    }

    // 4. Friendly Greeting / Nose-Boop when two calm companions pass within 0.92m
    if (this.greetCooldown <= 0) {
      for (let i = 0; i < members.length; i++) {
        const a = members[i];
        if (!a.brain.isCalmForPairChemistry() || a.brain.isFlyingState() || a.brain.perchedOnHand) {
          continue;
        }
        for (let j = i + 1; j < members.length; j++) {
          const b = members[j];
          if (!b.brain.isCalmForPairChemistry() || b.brain.isFlyingState() || b.brain.perchedOnHand) {
            continue;
          }
          if (Math.abs(a.brain.y - b.brain.y) > 0.28) continue;
          const dist = Math.hypot(a.brain.x - b.brain.x, a.brain.z - b.brain.z);
          if (dist <= 0.92 && dist >= 0.22) {
            const okA = a.brain.startBuddyGreet(b.speciesId, b.brain.x, b.brain.z, 1.88, true, b.brain.y);
            const okB = b.brain.startBuddyGreet(a.speciesId, a.brain.x, a.brain.z, 1.88, true, a.brain.y);
            if (okA || okB) {
              this.greetCooldown = 18.0 + this.rng() * 8.0;
              return { type: 'buddy_greet', a: a.speciesId, b: b.speciesId };
            }
          }
        }
      }
    }

    // 5. Playful Zoomie Tag: when one ground dino runs happily, a calm ground buddy trots along!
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
          if (buddy.brain.isFlyingSpecies() || !buddy.brain.isCalmForPairChemistry()) continue;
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
