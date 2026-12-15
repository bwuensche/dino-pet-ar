/**
 * Pure-TS Procedural Facial Morph & Wing-Fold Drape Solver (`src/core/brain/facialMorphSolver.ts`).
 *
 * Maps a `BrainSnapshot` + monotonic `elapsedSec` + `dt` into damped weights for the 4 core
 * facial morph targets (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce`) plus
 * `ptero_mini`'s wrist-locked `wing_fold_drape` PSD morph.
 *
 * 100% pure TypeScript (zero Three.js / DOM / WebXR — Godot 4 OpenXR portable) and strictly
 * zero-GC per frame via pre-allocated state & output structs.
 */

import { BRAIN_STATE_MORPH_PROFILE } from './stateRegistry.ts';
import type { BrainSnapshot, BrainState, DinoClipName } from './types.ts';

/**
 * Clips with authored single-eye winks or delicate closed-eye -> wide-eye comedy arcs where
 * random procedural ambient blinks are suppressed so the authored eye acting stays razor-sharp.
 */
export const AMBIENT_BLINK_SUPPRESSED_CLIPS = new Set<DinoClipName>([
  'photo_pose',
  'buddy_boop',
  'startle_giggle',
  'cuddle_nuzzle',
  'sky_boop_hover',
  'fish_lunge_snap',
  'fish_gulp_soar',
  'talon_snatch',
  'tug_tumble',
]);

/** Matches `ptero_animations.py` `_sample_wing_fold_drape()` smoothstep(68°, 110°). */
export const WING_FOLD_DRAPE_MIN_RAD = 1.187;
export const WING_FOLD_DRAPE_MAX_RAD = 1.92;

export interface FacialMorphState {
  blinkTimer: number;
  blinkProgress: number;
  smileBlend: number;
  blinkBlend: number;
  puffBlend: number;
  fierceBlend: number;
  wingDrapeBlend: number;
}

export interface FacialMorphWeights {
  happy_smile: number;
  blink_crescent: number;
  puff_cheeks: number;
  brow_fierce: number;
  wing_fold_drape: number;
}

export function createFacialMorphState(): FacialMorphState {
  return {
    blinkTimer: 2.6,
    blinkProgress: 0,
    smileBlend: 0,
    blinkBlend: 0,
    puffBlend: 0,
    fierceBlend: 0,
    wingDrapeBlend: 1,
  };
}

export function resetFacialMorphState(state: FacialMorphState): void {
  state.blinkTimer = 2.6;
  state.blinkProgress = 0;
  state.smileBlend = 0;
  state.blinkBlend = 0;
  state.puffBlend = 0;
  state.fierceBlend = 0;
  state.wingDrapeBlend = 1;
}

export function createFacialMorphWeights(): FacialMorphWeights {
  return {
    happy_smile: 0,
    blink_crescent: 0,
    puff_cheeks: 0,
    brow_fierce: 0,
    wing_fold_drape: 1,
  };
}

export function isCalmMoodBrainState(state: BrainState): boolean {
  return BRAIN_STATE_MORPH_PROFILE[state] === 'calm_mood';
}

export function isBlissTouchBrainState(state: BrainState): boolean {
  return BRAIN_STATE_MORPH_PROFILE[state] === 'bliss_touch';
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** Pure smoothstep(68°, 110°) wrist-angle -> `wing_fold_drape` PSD weight (1:1 with `ptero_animations.py`). */
export function computeWingFoldDrapeTarget(minFoldRad: number): number {
  if (!Number.isFinite(minFoldRad)) return 1;
  const t = clamp01(
    (minFoldRad - WING_FOLD_DRAPE_MIN_RAD) / (WING_FOLD_DRAPE_MAX_RAD - WING_FOLD_DRAPE_MIN_RAD),
  );
  return t * t * (3 - 2 * t);
}

/** Smoothly tracks (or snaps during review scrubbing) `state.wingDrapeBlend` to the live wrist fold angle. */
export function stepWingFoldDrape(
  state: FacialMorphState,
  minFoldRad: number,
  dt: number,
  snap = false,
): number {
  const target = computeWingFoldDrapeTarget(minFoldRad);
  if (snap) {
    state.wingDrapeBlend = target;
  } else {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const prev = Number.isFinite(state.wingDrapeBlend) ? state.wingDrapeBlend : target;
    state.wingDrapeBlend = clamp01(prev + (target - prev) * (1 - Math.exp(-safeDt * 28.0)));
  }
  return state.wingDrapeBlend;
}

/**
 * Advances the organic ambient blink cycle (~2.6–5.0 s interval, 0.17 s blink curve) and returns
 * the instantaneous `[0, 1]` blink weight. When `suppressed` is true (e.g. `SLEEPING` or authored
 * wink/comedy clips), the countdown pauses and `0` is returned cleanly.
 */
export function stepAmbientBlink(
  state: FacialMorphState,
  dt: number,
  elapsedSec: number,
  suppressed: boolean,
): number {
  if (suppressed) return 0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  if (state.blinkProgress > 0) {
    state.blinkProgress += safeDt / 0.17;
    if (state.blinkProgress >= 1) {
      state.blinkProgress = 0;
      state.blinkTimer = 2.6 + (Math.sin(safeElapsed * 13.7) * 0.5 + 0.5) * 2.4;
      return 0;
    }
    return Math.sin(state.blinkProgress * Math.PI);
  }
  state.blinkTimer -= safeDt;
  if (state.blinkTimer <= 0) {
    state.blinkProgress = 0.01;
  }
  return 0;
}

/**
 * Advances organic blinking + solves & smoothly blends the 4 facial morph weights (plus optional
 * `wing_fold_drape`) directly into pre-allocated `out` (zero allocations per frame!).
 */
export function stepFacialMorphs(
  state: FacialMorphState,
  out: FacialMorphWeights,
  snapshot: BrainSnapshot,
  dt: number,
  elapsedSec: number,
  minWingFoldRad?: number,
): FacialMorphWeights {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;

  // Organic natural blink cycle (every ~2.6-5.0s, paused while sleeping or on wink/comedy clips)
  const naturalBlink = stepAmbientBlink(
    state,
    safeDt,
    safeElapsed,
    snapshot.state === 'SLEEPING' || AMBIENT_BLINK_SUPPRESSED_CLIPS.has(snapshot.clip),
  );

  let targetSmile = 0;
  let targetBlink = naturalBlink;
  let targetPuff = 0;
  let targetFierce = 0;

  const profile = BRAIN_STATE_MORPH_PROFILE[snapshot.state];
  if (snapshot.fullTummyDeclineActive) {
    targetPuff = 0.95;
    targetSmile = 0.58;
    targetBlink = Math.max(targetBlink, 0.35);
  } else if (snapshot.state === 'AUTONOMOUS_BEAT' && snapshot.beatMorphMood) {
    switch (snapshot.beatMorphMood) {
      case 'happy':
        targetSmile = 0.86;
        break;
      case 'cheeky':
        targetSmile = 0.9;
        targetBlink = Math.max(targetBlink, 0.28);
        break;
      case 'fierce':
        targetFierce = 0.86;
        break;
      case 'cozy':
        targetSmile = 0.72;
        targetBlink = Math.max(targetBlink, 0.65);
        break;
      case 'curious':
        targetSmile = 0.42;
        break;
      case 'shy':
        targetSmile = 0.54;
        targetBlink = Math.max(targetBlink, 0.32);
        break;
      case 'neutral':
        break;
    }
  } else if (profile === 'eating') {
    if (snapshot.eatingTreatType === 'pepper' && snapshot.eatingBiteStage >= 1) {
      targetFierce = 0.45;
      targetPuff = 0.35;
      targetBlink = 0;
    } else if (snapshot.eatingGulping) {
      targetSmile = 0.95;
      targetBlink = Math.max(targetBlink, 0.78);
      targetPuff = 0;
    } else if (snapshot.isSlowChewing) {
      const chewWave = 0.5 + 0.5 * Math.sin(safeElapsed * 5.6); // 0.89 Hz (<= 1.5 Hz safe)
      targetSmile = 0.78;
      targetBlink = Math.max(targetBlink, 0.62);
      targetPuff = snapshot.eatingBiteStage >= 1 ? 0.55 + chewWave * 0.3 : 0.2;
    } else {
      const chewWave = 0.5 + 0.5 * Math.sin(safeElapsed * 7.8); // 1.24 Hz (<= 1.5 Hz safe)
      targetSmile = 0.68;
      targetPuff = snapshot.eatingBiteStage >= 1 ? 0.48 + chewWave * 0.34 : 0.15;
    }
  } else if (snapshot.isSlowChewing) {
    targetSmile = 0.72;
    targetBlink = Math.max(targetBlink, 0.62);
  } else if (profile === 'bliss_touch') {
    targetSmile = 0.82;
    targetBlink = Math.max(targetBlink, 0.68);
  } else if (snapshot.sneezeInhaling) {
    targetPuff = 0.85;
  } else if (snapshot.playFlourish === 'bubble_puff_inhale') {
    targetPuff = 0.92;
    targetBlink = Math.max(targetBlink, 0.35);
  } else if (snapshot.playFlourish === 'bubble_surprise') {
    targetSmile = 0.84;
    targetBlink = Math.max(targetBlink, 0.45);
  } else {
    switch (profile) {
      case 'snow_react':
        if (snapshot.snowReactKind === 'brain_freeze' && snapshot.snowReactPhase === 1) {
          targetFierce = 0.72;
          targetPuff = 0.55;
        } else if (snapshot.snowReactKind === 'horn_kebab' && snapshot.snowReactPhase >= 1) {
          targetFierce = 0.75;
        } else {
          targetSmile = 0.58;
        }
        break;
      case 'snowman_smash':
        if (snapshot.snowmanSmashPhase === 'celebrate') {
          targetSmile = 0.92;
          targetBlink = Math.max(targetBlink, 0.38);
        } else {
          targetFierce = 0.88;
        }
        break;
      case 'trick':
        switch (snapshot.activeTrick) {
          case 'trick_rawr':
            targetFierce = 0.85;
            break;
          case 'yawn_stretch':
            targetBlink = Math.max(targetBlink, 0.78);
            break;
          case 'trick_serenade':
            targetSmile = 0.82;
            targetBlink = Math.max(targetBlink, 0.35);
            break;
          case 'curious_tilt':
            targetSmile = 0.45;
            break;
          case 'shy_peek':
          case 'happy_dance':
          case 'trick_spin':
          case 'trick_highfive':
          case null:
            targetSmile = 0.86;
            break;
        }
        break;
      case 'tug_pull': {
        const tension = clamp01(snapshot.tugTension01);
        targetFierce = 0.72 + tension * 0.25;
        targetSmile = 0.34;
        targetPuff = tension * 0.24;
        break;
      }
      case 'tug_approach':
        targetFierce = 0.68;
        targetSmile = 0.42;
        break;
      case 'fierce_stalk':
        targetFierce = 0.65;
        break;
      case 'fierce_spar':
        targetFierce = 0.85;
        break;
      case 'happy':
        targetSmile = 0.76;
        break;
      case 'peek':
        targetSmile = snapshot.menuAnticipationActive || snapshot.waitingForHeldTreat ? 0.76 : 0.62;
        break;
      case 'calm_mood':
        if (snapshot.menuAnticipationActive || snapshot.waitingForHeldTreat) {
          targetSmile = 0.76;
        } else {
          const mInt = Math.max(0.35, clamp01(snapshot.moodIntensity));
          switch (snapshot.mood) {
            case 'affectionate':
              targetSmile = 0.52 * mInt;
              break;
            case 'playful':
              targetSmile = 0.38 * mInt;
              targetFierce = 0.24 * mInt;
              break;
            case 'sleepy':
              targetBlink = Math.max(targetBlink, 0.42 * mInt);
              break;
            case 'hungry':
              targetSmile = 0.1;
              break;
            case 'curious':
              break;
          }
        }
        break;
      case 'neutral':
        if (snapshot.menuAnticipationActive || snapshot.waitingForHeldTreat) {
          targetSmile = 0.76;
        }
        break;
    }
  }

  const slowCalm = clamp01(snapshot.slowPetCalm01);
  if (slowCalm > 0.2 && (snapshot.state === 'PETTED' || snapshot.state === 'GROOMING_PREEN')) {
    targetBlink = Math.max(targetBlink, 0.35 + slowCalm * 0.55);
    targetSmile = Math.max(targetSmile, 0.72);
  }

  const mBlend = 1 - Math.exp(-safeDt * 9.0);
  const bBlend = 1 - Math.exp(-safeDt * 18.0);
  state.smileBlend = clamp01(state.smileBlend + (clamp01(targetSmile) - state.smileBlend) * mBlend);
  state.blinkBlend = clamp01(state.blinkBlend + (clamp01(targetBlink) - state.blinkBlend) * bBlend);
  state.puffBlend = clamp01(state.puffBlend + (clamp01(targetPuff) - state.puffBlend) * mBlend);
  state.fierceBlend = clamp01(state.fierceBlend + (clamp01(targetFierce) - state.fierceBlend) * mBlend);

  out.happy_smile = state.smileBlend;
  out.blink_crescent = state.blinkBlend;
  out.puff_cheeks = state.puffBlend;
  out.brow_fierce = state.fierceBlend;
  out.wing_fold_drape =
    minWingFoldRad !== undefined
      ? stepWingFoldDrape(state, minWingFoldRad, safeDt, false)
      : clamp01(state.wingDrapeBlend);
  return out;
}
