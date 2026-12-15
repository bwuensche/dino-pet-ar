/**
 * Deterministic Zero-GC Beat Activity Runner (`src/core/mind/beatRunner.ts`).
 *
 * Steps any declarative `ActivitySpec` through its ordered `StoryBeatSpec[]`
 * (`notice -> approach -> act -> cheeky_check -> payoff`), enforcing strict
 * `maxDurationSec` ceilings so no beat can ever hang or deadlock, and supporting
 * instantaneous clean abort on any player input.
 */

import type { SpeciesId } from '../domain/species.ts';
import { resolveBeatClip } from './activityCatalog.ts';
import type { ActivitySpec, BeatRunnerState, BeatStepOutput, RoomInterest, StoryBeatSpec } from './types.ts';

export function createBeatRunnerState(): BeatRunnerState {
  return {
    active: false,
    activity: null,
    beatIndex: 0,
    beatElapsedSec: 0,
    totalElapsedSec: 0,
    propActionFired: false,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    approachX: 0,
    approachZ: 0,
    interestId: '',
    interestKind: 'open_floor',
    interestLabel: '',
  };
}

export function resetBeatRunnerState(runner: BeatRunnerState): void {
  runner.active = false;
  runner.activity = null;
  runner.beatIndex = 0;
  runner.beatElapsedSec = 0;
  runner.totalElapsedSec = 0;
  runner.propActionFired = false;
  runner.targetX = 0;
  runner.targetY = 0;
  runner.targetZ = 0;
  runner.approachX = 0;
  runner.approachZ = 0;
  runner.interestId = '';
  runner.interestKind = 'open_floor';
  runner.interestLabel = '';
}

export function createBeatStepOutput(): BeatStepOutput {
  return {
    status: 'idle',
    beatChanged: false,
    beatKind: 'notice',
    clip: 'idle',
    morph: 'neutral',
    gaze: 'ahead',
    needMove: false,
    moveStyle: 'walk',
    stopDistM: 0.3,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    approachX: 0,
    approachZ: 0,
    thoughtBubble: null,
    emitChirpEnergy: 0,
    emitPropAction: 'none',
    emitSparkle: 'none',
  };
}

function writeBeatFields(
  out: BeatStepOutput,
  runner: BeatRunnerState,
  beat: StoryBeatSpec,
  speciesId: SpeciesId,
  beatChanged: boolean,
): void {
  out.status = 'running';
  out.beatChanged = beatChanged;
  out.beatKind = beat.kind;
  out.clip = resolveBeatClip(beat, speciesId);
  out.morph = beat.morph;
  out.gaze = beat.gaze;
  out.needMove = beat.kind === 'approach';
  out.moveStyle = beat.moveStyle ?? 'walk';
  out.stopDistM = beat.stopDistM ?? 0.3;
  out.targetX = runner.targetX;
  out.targetY = runner.targetY;
  out.targetZ = runner.targetZ;
  out.approachX = runner.approachX;
  out.approachZ = runner.approachZ;
  out.thoughtBubble = beat.thoughtBubble ?? null;
  out.emitChirpEnergy = beatChanged && beat.chirpEnergy ? beat.chirpEnergy : 0;
  out.emitPropAction = 'none';
  out.emitSparkle = beatChanged && beat.sparkle ? beat.sparkle : 'none';
}

export function startBeatActivity(
  runner: BeatRunnerState,
  out: BeatStepOutput,
  activity: ActivitySpec,
  interest: RoomInterest | null,
  speciesId: SpeciesId,
  fallbackX: number,
  fallbackY: number,
  fallbackZ: number,
): boolean {
  if (activity.beats.length === 0) {
    resetBeatRunnerState(runner);
    out.status = 'aborted';
    return false;
  }
  runner.active = true;
  runner.activity = activity;
  runner.beatIndex = 0;
  runner.beatElapsedSec = 0;
  runner.totalElapsedSec = 0;
  runner.propActionFired = false;
  runner.targetX = interest ? interest.x : fallbackX;
  runner.targetY = interest ? interest.y : fallbackY;
  runner.targetZ = interest ? interest.z : fallbackZ;
  runner.approachX = interest ? interest.approachX : fallbackX;
  runner.approachZ = interest ? interest.approachZ : fallbackZ;
  runner.interestId = interest ? interest.id : 'self';
  runner.interestKind = interest ? interest.kind : 'open_floor';
  runner.interestLabel = interest ? interest.label : 'Room';

  writeBeatFields(out, runner, activity.beats[0], speciesId, true);
  return true;
}

export function abortBeatActivity(runner: BeatRunnerState, out: BeatStepOutput): void {
  resetBeatRunnerState(runner);
  out.status = 'aborted';
  out.beatChanged = false;
  out.needMove = false;
  out.thoughtBubble = null;
  out.emitChirpEnergy = 0;
  out.emitPropAction = 'none';
  out.emitSparkle = 'none';
}

/**
 * Advances the active beat sequence by `dt` seconds.
 * `moveStatus` is only inspected when the current beat is `'approach'`.
 */
export function stepBeatRunner(
  runner: BeatRunnerState,
  out: BeatStepOutput,
  dt: number,
  speciesId: SpeciesId,
  moveStatus: 'moving' | 'arrived' | 'stuck',
): BeatStepOutput {
  const activity = runner.activity;
  if (!runner.active || !activity || runner.beatIndex >= activity.beats.length) {
    out.status = 'idle';
    out.beatChanged = false;
    out.needMove = false;
    out.emitChirpEnergy = 0;
    out.emitPropAction = 'none';
    out.emitSparkle = 'none';
    return out;
  }

  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  runner.beatElapsedSec += safeDt;
  runner.totalElapsedSec += safeDt;

  const beat = activity.beats[runner.beatIndex];
  const hardLimit = Math.max(0.15, Math.min(beat.maxDurationSec, 12.0));

  // If an approach beat gets physically blocked/stuck, abort gracefully so the dino never stalls!
  if (beat.kind === 'approach' && moveStatus === 'stuck') {
    abortBeatActivity(runner, out);
    return out;
  }

  const approachDone = beat.kind === 'approach' && moveStatus === 'arrived';
  const durationDone =
    beat.kind === 'approach'
      ? runner.beatElapsedSec >= hardLimit
      : runner.beatElapsedSec >= Math.min(beat.durationSec, hardLimit);

  if (approachDone || durationDone) {
    // If an approach beat timed out without arriving, abort gracefully instead of miming in mid-air
    if (beat.kind === 'approach' && !approachDone) {
      abortBeatActivity(runner, out);
      return out;
    }

    runner.beatIndex += 1;
    runner.beatElapsedSec = 0;
    runner.propActionFired = false;

    if (runner.beatIndex >= activity.beats.length) {
      resetBeatRunnerState(runner);
      out.status = 'completed';
      out.beatChanged = false;
      out.needMove = false;
      out.thoughtBubble = null;
      out.emitChirpEnergy = 0;
      out.emitPropAction = 'none';
      out.emitSparkle = 'none';
      return out;
    }

    const nextBeat = activity.beats[runner.beatIndex];
    writeBeatFields(out, runner, nextBeat, speciesId, true);
    return out;
  }

  writeBeatFields(out, runner, beat, speciesId, false);

  // Fire optional world-prop action once at the configured normalized beat point
  if (!runner.propActionFired && beat.propAction && beat.propAction !== 'none') {
    const trigFrac = beat.propTriggerFrac ?? 0.45;
    const denom = Math.max(0.15, Math.min(beat.durationSec, hardLimit));
    if (runner.beatElapsedSec / denom >= trigFrac) {
      runner.propActionFired = true;
      out.emitPropAction = beat.propAction;
    }
  }

  return out;
}
