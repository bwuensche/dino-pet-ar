/**
 * Pure-TS Procedural Facial Morph & Wing-Fold Drape Solver (`src/core/facialMorphSolver.ts`).
 *
 * Maps a `BrainSnapshot` + monotonic `elapsedSec` + `dt` into damped weights for the 4 core
 * facial morph targets (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce`) plus
 * `ptero_mini`'s wrist-locked `wing_fold_drape` PSD morph.
 *
 * 100% pure TypeScript (zero Three.js / DOM / WebXR — Godot 4 OpenXR portable) and strictly
 * zero-GC per frame via pre-allocated state & output structs.
 */

import type { BrainSnapshot, BrainState, DinoClipName } from './brain/types.ts';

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
  'tug_tumble',
]);

/** Matches `ptero_animations.py` `_sample_wing_fold_drape()` smoothstep(68°, 110°). */
export const WING_FOLD_DRAPE_MIN_RAD = 1.187;
export const WING_FOLD_DRAPE_MAX_RAD = 1.92;

type StateMorphProfile =
  | 'neutral'
  | 'happy'
  | 'peek'
  | 'calm_mood'
  | 'bliss_touch'
  | 'fierce_stalk'
  | 'fierce_spar'
  | 'eating'
  | 'snow_react'
  | 'snowman_smash'
  | 'trick'
  | 'tug_pull'
  | 'tug_approach';

/** Compile-time exhaustive facial expression profile for all 79 `BrainState`s. */
const BRAIN_STATE_MORPH_PROFILE: Record<BrainState, StateMorphProfile> = {
  EGG_IDLE: 'neutral',
  EGG_HATCHING: 'neutral',
  IDLE: 'calm_mood',
  WANDER: 'calm_mood',
  APPROACH_PLAYER: 'calm_mood',
  HAPPY_HOP: 'happy',
  PETTED: 'bliss_touch',
  TICKLED: 'bliss_touch',
  SEEK_TREAT: 'neutral',
  EATING: 'eating',
  SNEEZING: 'neutral',
  FETCH_CHASE: 'happy',
  FETCH_RETURN: 'happy',
  FIREFLY_STALK: 'fierce_stalk',
  FIREFLY_POUNCE: 'happy',
  HOP_APPROACH: 'neutral',
  HOP_UP: 'neutral',
  HOP_DOWN: 'neutral',
  HIDE_APPROACH: 'neutral',
  UNDER_HIDE: 'neutral',
  UNDER_PEEK: 'peek',
  HIDE_POUNCE_OUT: 'neutral',
  TRICK: 'trick',
  SLEEPING: 'neutral',
  TAKEOFF: 'neutral',
  FLY_PATROL: 'neutral',
  FLY_TO_TARGET: 'neutral',
  LANDING: 'neutral',
  APPROACH_HAND_PERCH: 'neutral',
  HAND_PERCHED: 'calm_mood',
  AIR_FISH_INTERCEPT: 'neutral',
  THERMAL_SOAR: 'happy',
  CLAP_RECALL: 'neutral',
  HOOP_RUN: 'happy',
  TREASURE_SWOOP: 'neutral',
  TREASURE_RETURN: 'neutral',
  GROOMING_PREEN: 'bliss_touch',
  FLY_TO_ROOST: 'neutral',
  HIGH_ROOSTED: 'calm_mood',
  FLY_TO_WALL: 'neutral',
  WALL_CLINGING: 'neutral',
  SPAR_PREP: 'fierce_spar',
  SPAR_CHARGE: 'fierce_spar',
  SPAR_BOOP: 'happy',
  MELON_CHASE: 'fierce_stalk',
  MELON_NUDGE: 'happy',
  BUBBLE_CHASE: 'neutral',
  BUBBLE_POP: 'happy',
  BUDDY_GREET: 'happy',
  BUDDY_PLAY: 'happy',
  BUDDY_SPAR: 'fierce_spar',
  BUDDY_FLYBY: 'neutral',
  BUDDY_CHEER: 'happy',
  BUDDY_PARADE: 'neutral',
  BUDDY_GATHER_POSE: 'happy',
  BUDDY_PASS: 'happy',
  BUDDY_CUDDLE_JOIN: 'happy',
  BUDDY_BAND_JAM: 'happy',
  BUDDY_SKY_BOOP: 'happy',
  BUDDY_FAREWELL: 'happy',
  SNOW_CHASE: 'neutral',
  SNOW_REACT: 'snow_react',
  SNOW_BOMBER_SWOOP: 'neutral',
  SNOW_BOMBER_FLY: 'neutral',
  SNOWMAN_SMASH: 'snowman_smash',
  XYLOPHONE_APPROACH: 'neutral',
  XYLOPHONE_PLAY: 'happy',
  GIFT_BRING: 'happy',
  SURPRISE_EMOTE: 'happy',
  TABLE_PEEK_APPROACH: 'neutral',
  TABLE_PEEK: 'peek',
  RING_TOSS_CHASE: 'neutral',
  RING_TOSS_CATCH: 'happy',
  NECK_HUG: 'bliss_touch',
  STOMP_DANCE: 'happy',
  TUG_APPROACH: 'tug_approach',
  TUG_PULL: 'tug_pull',
  TUG_TUMBLE: 'neutral',
  TUG_RETURN: 'happy',
};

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

  // Organic natural blink cycle (every ~2.6-5.0s, paused while sleeping)
  let naturalBlink = 0;
  if (snapshot.state !== 'SLEEPING') {
    if (state.blinkProgress > 0) {
      state.blinkProgress += safeDt / 0.17;
      if (state.blinkProgress >= 1) {
        state.blinkProgress = 0;
        state.blinkTimer = 2.6 + (Math.sin(safeElapsed * 13.7) * 0.5 + 0.5) * 2.4;
      } else {
        naturalBlink = Math.sin(state.blinkProgress * Math.PI);
      }
    } else {
      state.blinkTimer -= safeDt;
      if (state.blinkTimer <= 0) {
        state.blinkProgress = 0.01;
      }
    }
  }

  let targetSmile = 0;
  let targetBlink = AMBIENT_BLINK_SUPPRESSED_CLIPS.has(snapshot.clip) ? 0 : naturalBlink;
  let targetPuff = 0;
  let targetFierce = 0;

  const profile = BRAIN_STATE_MORPH_PROFILE[snapshot.state];
  if (snapshot.fullTummyDeclineActive) {
    targetPuff = 0.95;
    targetSmile = 0.58;
    targetBlink = Math.max(targetBlink, 0.35);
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
