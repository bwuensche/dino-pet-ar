/**
 * Explainable Utility AI Scorer (`src/core/mind/mindScorer.ts`).
 *
 * Evaluates every eligible `(ActivitySpec, RoomInterest)` candidate using:
 *  - Species Temperament Profile (`SPECIES_MIND_PROFILES`)
 *  - Live Moods, Bond Level, Quirk & Time of Day
 *  - Natural Energy Rhythm pacing (alternates playful bursts & calm inspection)
 *  - Short-Term Memory boredom decay & per-activity cooldowns
 *
 * Writes the top-4 candidates and winning rationale directly into a pre-allocated
 * `MindDecisionTrace` (zero heap allocations per deliberation!).
 */

import type { PetPersonalityQuirk } from '../domain/bondingV3.ts';
import type { MoodScores } from '../domain/petState.ts';
import type { SpeciesId } from '../domain/species.ts';
import { MIND_ACTIVITY_CATALOG } from './activityCatalog.ts';
import { findBestInterestByKind } from './roomInterestCatalog.ts';
import { getActivityBoredomMultiplier } from './shortTermMemory.ts';
import { getSpeciesMindProfile } from './speciesMindProfiles.ts';
import type {
  ActivityCategory,
  ActivityCooldownSlot,
  ActivityId,
  ActivitySpec,
  MindDecisionTrace,
  MindScoreCandidate,
  RoomInterest,
  RoomInterestPool,
  ShortTermMemory,
  TimeOfDayPhase,
} from './types.ts';

export const MIND_SCORE_MIN_THRESHOLD = 0.26;
export const TRACE_TOP_CANDIDATES = 4;

export function createMindDecisionTrace(): MindDecisionTrace {
  const topCandidates: MindScoreCandidate[] = [];
  for (let i = 0; i < TRACE_TOP_CANDIDATES; i++) {
    topCandidates.push({ activityId: null, interestLabel: '', score: 0 });
  }
  return {
    chosenId: null,
    chosenLabel: '',
    chosenScore: 0,
    reason: 'idle',
    beatIndex: 0,
    beatCount: 0,
    beatKind: null,
    topCandidates,
    candidateCount: 0,
  };
}

export function resetMindDecisionTrace(trace: MindDecisionTrace): void {
  trace.chosenId = null;
  trace.chosenLabel = '';
  trace.chosenScore = 0;
  trace.reason = 'idle';
  trace.beatIndex = 0;
  trace.beatCount = 0;
  trace.beatKind = null;
  trace.candidateCount = 0;
  for (let i = 0; i < trace.topCandidates.length; i++) {
    trace.topCandidates[i].activityId = null;
    trace.topCandidates[i].interestLabel = '';
    trace.topCandidates[i].score = 0;
  }
}

export interface MindDeliberationContext {
  readonly speciesId: SpeciesId;
  readonly moods: MoodScores;
  readonly bondLevel: number;
  readonly quirk: PetPersonalityQuirk | null;
  readonly energyRhythm: number;
  readonly timeOfDay: TimeOfDayPhase;
  readonly playerIdleSec: number;
  readonly dinoX: number;
  readonly dinoZ: number;
  readonly playerX: number;
  readonly playerZ: number;
  readonly isFlying: boolean;
  readonly onElevatedSurface: boolean;
  readonly livingRoomVisible?: boolean;
  readonly interests: RoomInterestPool;
  readonly memory: ShortTermMemory;
  readonly cooldowns: readonly ActivityCooldownSlot[];
  readonly rng: () => number;
}

export interface MindSelectionResult {
  activity: ActivitySpec;
  interest: RoomInterest | null;
  score: number;
}

const SCORE_INPUT_SCRATCH: {
  speciesId: SpeciesId;
  moods: MoodScores;
  bondLevel: number;
  quirk: PetPersonalityQuirk | null;
  energyRhythm: number;
  timeOfDay: TimeOfDayPhase;
  playerIdleSec: number;
  playerDistM: number;
  isFlying: boolean;
  onElevatedSurface: boolean;
  interest: RoomInterest | null;
  interestDistM: number;
  memory: ShortTermMemory;
} = {
  speciesId: 'rex_baby',
  moods: { curiosity: 0.5, playfulness: 0.5, hunger: 0.2, sleepiness: 0.2, affection: 0.5 },
  bondLevel: 1,
  quirk: null,
  energyRhythm: 0.5,
  timeOfDay: 'afternoon',
  playerIdleSec: 0,
  playerDistM: 1.5,
  isFlying: false,
  onElevatedSurface: false,
  interest: null,
  interestDistM: 0,
  memory: { entries: [], writeCursor: 0 },
};

const SELECTION_RESULT_SCRATCH: MindSelectionResult = {
  activity: MIND_ACTIVITY_CATALOG[0],
  interest: null,
  score: 0,
};

function isOnCooldown(cooldowns: readonly ActivityCooldownSlot[], id: ActivityId): boolean {
  for (let i = 0; i < cooldowns.length; i++) {
    if (cooldowns[i].id === id && cooldowns[i].remainingSec > 0) return true;
  }
  return false;
}

function computeEnergyRhythmFit(category: ActivityCategory, energyRhythm: number): number {
  switch (category) {
    case 'mischief':
    case 'invite':
      return 0.72 + energyRhythm * 0.52;
    case 'cozy':
      return 1.24 - energyRhythm * 0.52;
    case 'explore':
    case 'species_signature':
      return 0.88 + (1 - Math.abs(energyRhythm - 0.55)) * 0.24;
  }
}

function insertTraceCandidate(
  trace: MindDecisionTrace,
  id: ActivityId,
  interestLabel: string,
  score: number,
): void {
  const slots = trace.topCandidates;
  let insertAt = -1;
  for (let i = 0; i < slots.length; i++) {
    if (i >= trace.candidateCount || score > slots[i].score) {
      insertAt = i;
      break;
    }
  }
  if (insertAt < 0) return;
  const maxIdx = Math.min(slots.length - 1, trace.candidateCount);
  for (let j = maxIdx; j > insertAt; j--) {
    slots[j].activityId = slots[j - 1].activityId;
    slots[j].interestLabel = slots[j - 1].interestLabel;
    slots[j].score = slots[j - 1].score;
  }
  slots[insertAt].activityId = id;
  slots[insertAt].interestLabel = interestLabel;
  slots[insertAt].score = score;
  if (trace.candidateCount < slots.length) {
    trace.candidateCount += 1;
  }
}

/**
 * Selects the highest-scoring eligible autonomous activity and populates `outTrace` in-place.
 */
export function selectBestMindActivity(
  dctx: MindDeliberationContext,
  outTrace: MindDecisionTrace,
  catalog: readonly ActivitySpec[] = MIND_ACTIVITY_CATALOG,
): MindSelectionResult | null {
  resetMindDecisionTrace(outTrace);
  const profile = getSpeciesMindProfile(dctx.speciesId);
  const playerDistM = Math.hypot(dctx.playerX - dctx.dinoX, dctx.playerZ - dctx.dinoZ);

  let bestActivity: ActivitySpec | null = null;
  let bestInterest: RoomInterest | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < catalog.length; i++) {
    const spec = catalog[i];
    if (spec.allowedSpecies && !spec.allowedSpecies.includes(dctx.speciesId)) continue;
    if (spec.minBondLevel !== undefined && dctx.bondLevel < spec.minBondLevel) continue;
    if (spec.requiresGround && (dctx.isFlying || dctx.onElevatedSurface)) continue;
    if (spec.livingRoomOnly && !dctx.livingRoomVisible) continue;
    if (isOnCooldown(dctx.cooldowns, spec.id)) continue;

    let matchedInterest: RoomInterest | null = null;
    if (spec.requiredInterest !== null) {
      matchedInterest = findBestInterestByKind(dctx.interests, spec.requiredInterest, dctx.dinoX, dctx.dinoZ);
      if (!matchedInterest) continue;
    }

    const interestDistM = matchedInterest
      ? Math.hypot(matchedInterest.approachX - dctx.dinoX, matchedInterest.approachZ - dctx.dinoZ)
      : 0;

    SCORE_INPUT_SCRATCH.speciesId = dctx.speciesId;
    SCORE_INPUT_SCRATCH.moods = dctx.moods;
    SCORE_INPUT_SCRATCH.bondLevel = dctx.bondLevel;
    SCORE_INPUT_SCRATCH.quirk = dctx.quirk;
    SCORE_INPUT_SCRATCH.energyRhythm = dctx.energyRhythm;
    SCORE_INPUT_SCRATCH.timeOfDay = dctx.timeOfDay;
    SCORE_INPUT_SCRATCH.playerIdleSec = dctx.playerIdleSec;
    SCORE_INPUT_SCRATCH.playerDistM = playerDistM;
    SCORE_INPUT_SCRATCH.isFlying = dctx.isFlying;
    SCORE_INPUT_SCRATCH.onElevatedSurface = dctx.onElevatedSurface;
    SCORE_INPUT_SCRATCH.interest = matchedInterest;
    SCORE_INPUT_SCRATCH.interestDistM = interestDistM;
    SCORE_INPUT_SCRATCH.memory = dctx.memory;

    const rawBase = spec.score(SCORE_INPUT_SCRATCH);
    if (!Number.isFinite(rawBase) || rawBase <= 0) continue;

    const catWeight = profile.categoryWeights[spec.category] ?? 1.0;
    const actWeight = profile.activityWeights[spec.id] ?? 1.0;
    const boredom = getActivityBoredomMultiplier(dctx.memory, spec.id);
    const rhythmFit = computeEnergyRhythmFit(spec.category, dctx.energyRhythm);
    const interestBoost = matchedInterest ? 0.78 + matchedInterest.salience * 0.34 : 1.0;
    const jitter = 0.88 + dctx.rng() * 0.24;

    const finalScore = rawBase * catWeight * actWeight * boredom * rhythmFit * interestBoost * jitter;
    if (!Number.isFinite(finalScore) || finalScore <= 0) continue;

    const interestLabel = matchedInterest?.label ?? 'Room';
    insertTraceCandidate(outTrace, spec.id, interestLabel, finalScore);

    if (finalScore > bestScore) {
      bestScore = finalScore;
      bestActivity = spec;
      bestInterest = matchedInterest;
    }
  }

  if (!bestActivity || bestScore < MIND_SCORE_MIN_THRESHOLD) {
    outTrace.reason = 'below_threshold';
    return null;
  }

  outTrace.chosenId = bestActivity.id;
  outTrace.chosenLabel = bestActivity.label;
  outTrace.chosenScore = bestScore;
  outTrace.reason = `${profile.archetype}:${bestActivity.category}`;
  outTrace.beatIndex = 0;
  outTrace.beatCount = bestActivity.beats.length;
  outTrace.beatKind = bestActivity.beats[0]?.kind ?? null;

  SELECTION_RESULT_SCRATCH.activity = bestActivity;
  SELECTION_RESULT_SCRATCH.interest = bestInterest;
  SELECTION_RESULT_SCRATCH.score = bestScore;
  return SELECTION_RESULT_SCRATCH;
}
