import type { SpeciesId } from '../domain/species.ts';

/**
 * Pure-TypeScript acoustic design profiles, spatial panning/attenuation math,
 * musical celebration signatures, and pediatric ear-safety constants.
 * Zero Web Audio / DOM / Three.js imports for Godot 4 OpenXR portability and Vitest testing.
 */

export type VocalOscType = 'sine' | 'triangle' | 'sawtooth';
export type SerenadeTimbre = 'puppy_voice' | 'avian_flute' | 'calf_horn' | 'gentle_cello';

export interface SpeciesAudioProfile {
  id: SpeciesId;
  /** Base vocal pitch multiplier synced with SpeciesConfig. */
  pitchMultiplier: number;
  /** Primary vocal-tract cavity resonance (Hz) — lower = bigger chest/neck, higher = brighter beak/snout. */
  formant1Hz: number;
  formant1Q: number;
  /** Secondary mouth/beak articulation resonance (Hz). */
  formant2Hz: number;
  formant2Q: number;
  /** Core glottal source wave fed into the formant resonators. */
  vocalWaveform: VocalOscType;
  /** Optional avian syrinx coupled harmonic ratio (0 = disabled, >0 = dual-voice bird/pterosaur trill). */
  syrinxHarmonicRatio: number;
  /** Subtle organic breath-air noise mixed into vocals (0..0.35). */
  breathMix: number;
  /** Natural vocal vibrato speed (Hz) and depth (fractional frequency ratio). */
  vibratoHz: number;
  vibratoDepth: number;
  /** Warm purr/rumble carrier base (Hz) and flutter LFO speed (Hz). */
  purrBaseHz: number;
  purrLfoHz: number;
  /** Grounded footstep fundamental (Hz) and plush weight gain (0.04..0.11). */
  footstepBaseHz: number;
  footstepGain: number;
  /** Musical role in Lv 6 Dino Sing-Along & Playdate harmony. */
  serenadeTimbre: SerenadeTimbre;
}

export const SPECIES_AUDIO_PROFILES: Record<SpeciesId, SpeciesAudioProfile> = {
  rex_baby: {
    id: 'rex_baby',
    pitchMultiplier: 1.0,
    formant1Hz: 680,
    formant1Q: 2.8,
    formant2Hz: 1680,
    formant2Q: 3.4,
    vocalWaveform: 'sawtooth',
    syrinxHarmonicRatio: 0,
    breathMix: 0.14,
    vibratoHz: 6.4,
    vibratoDepth: 0.022,
    purrBaseHz: 122,
    purrLfoHz: 21,
    footstepBaseHz: 118,
    footstepGain: 0.068,
    serenadeTimbre: 'puppy_voice',
  },
  ptero_mini: {
    id: 'ptero_mini',
    pitchMultiplier: 1.42,
    formant1Hz: 1260,
    formant1Q: 3.6,
    formant2Hz: 2480,
    formant2Q: 4.0,
    vocalWaveform: 'triangle',
    syrinxHarmonicRatio: 1.5,
    breathMix: 0.19,
    vibratoHz: 9.2,
    vibratoDepth: 0.028,
    purrBaseHz: 235,
    purrLfoHz: 26,
    footstepBaseHz: 172,
    footstepGain: 0.046,
    serenadeTimbre: 'avian_flute',
  },
  trike_baby: {
    id: 'trike_baby',
    pitchMultiplier: 0.86,
    formant1Hz: 460,
    formant1Q: 2.5,
    formant2Hz: 1220,
    formant2Q: 3.2,
    vocalWaveform: 'sawtooth',
    syrinxHarmonicRatio: 0,
    breathMix: 0.16,
    vibratoHz: 5.4,
    vibratoDepth: 0.018,
    purrBaseHz: 108,
    purrLfoHz: 18,
    footstepBaseHz: 98,
    footstepGain: 0.078,
    serenadeTimbre: 'calf_horn',
  },
  brachio_baby: {
    id: 'brachio_baby',
    pitchMultiplier: 0.74,
    formant1Hz: 370,
    formant1Q: 3.1,
    formant2Hz: 960,
    formant2Q: 3.5,
    vocalWaveform: 'triangle',
    syrinxHarmonicRatio: 0,
    breathMix: 0.18,
    vibratoHz: 4.8,
    vibratoDepth: 0.02,
    purrBaseHz: 146,
    purrLfoHz: 11,
    footstepBaseHz: 84,
    footstepGain: 0.092,
    serenadeTimbre: 'gentle_cello',
  },
};

export function getSpeciesAudioProfile(speciesId: SpeciesId): SpeciesAudioProfile {
  return SPECIES_AUDIO_PROFILES[speciesId];
}

export interface ResolvedSpeciesVocalParams {
  /** Clamped glottal fundamental frequency (Hz) after applying `profile.pitchMultiplier`. */
  rootHz: number;
  /** Primary vocal-tract cavity resonance (Hz) after applying `vowelOpen`. */
  formant1Hz: number;
  /** Secondary mouth/beak articulation resonance (Hz) after applying `vowelOpen`. */
  formant2Hz: number;
  /** Optional avian syrinx coupled harmonic frequency (Hz), or `0` when disabled. */
  syrinxHz: number;
  /** Natural vocal vibrato speed (Hz) for this species. */
  vibratoHz: number;
  /** Primary glottal oscillator waveform for this species. */
  vocalWaveform: VocalOscType;
}

/**
 * Pure-TS vocal scaling resolver mirroring `playSpeciesVocal` formant & glottal frequency clamping.
 * Allows deterministic cross-species verification across all playable species without Web Audio.
 */
export function resolveSpeciesVocalFrequencies(
  speciesId: SpeciesId,
  baseHz: number,
  vowelOpen = 1.0,
): ResolvedSpeciesVocalParams {
  const profile = SPECIES_AUDIO_PROFILES[speciesId];
  const rootHz = Math.max(70, Math.min(2600, baseHz * profile.pitchMultiplier));
  const clampedOpen = Math.max(0.55, Math.min(1.65, vowelOpen));
  const formant1Hz = Math.max(180, Math.min(3400, profile.formant1Hz * clampedOpen));
  const formant2Hz = Math.max(400, Math.min(4400, profile.formant2Hz * clampedOpen));
  const syrinxHz = profile.syrinxHarmonicRatio > 0 ? Math.min(5400, rootHz * profile.syrinxHarmonicRatio) : 0;
  return {
    rootHz,
    formant1Hz,
    formant2Hz,
    syrinxHz,
    vibratoHz: profile.vibratoHz,
    vocalWaveform: profile.vocalWaveform,
  };
}

/**
 * Pediatric hearing comfort & ear-safety mastering constants (research/xr-kids-apps/02_SAFETY_PRIVACY_AND_COMPLIANCE.md).
 * Kids' ear canals resonate strongly around 3–4.5 kHz, so a gentle comfort dip + warm top-end rolloff
 * + mandatory soft limiter keeps strap speakers and headphones plush and never piercing.
 */
export const PEDIATRIC_AUDIO_SAFETY = {
  /** Soft limiter threshold (dBFS) to cap multi-dino choruses and snow/sneeze peaks. */
  limiterThresholdDb: -6,
  limiterKneeDb: 12,
  limiterRatio: 12,
  limiterAttackSec: 0.003,
  limiterReleaseSec: 0.12,
  /** Gentle dip inside the pediatric ear-canal harshness peak (3.6 kHz). */
  comfortNotchHz: 3600,
  comfortNotchGainDb: -2.8,
  comfortNotchQ: 1.15,
  /** Warm storybook lowpass ceiling removing brittle digital aliasing. */
  warmLowpassHz: 11200,
  /** Pre-baked living-room warmth impulse duration (seconds). */
  roomReverbDurationSec: 0.42,
  roomReverbWetGain: 0.24,
  /** Minimum anti-click envelope attack ramp (seconds). */
  minAttackSec: 0.004,
  /** Maximum stereo pan magnitude — keeps headphones/Quest strap speakers comfortable for kids. */
  maxStereoPan: 0.82,
  /** Minimum distance gain floor — keeps across-room dinos cozy and audible. */
  minDistanceGain: 0.48,
  /** Muffled lowpass cutoff when hiding under furniture or peeping inside an unhatched egg. */
  muffledLowpassHz: 940,
} as const;

export interface ListenerPose {
  x: number;
  y: number;
  z: number;
  /** Unit forward vector (camera look direction). */
  fwdX: number;
  fwdY: number;
  fwdZ: number;
  /** Unit right vector (camera +X direction). */
  rightX: number;
  rightY: number;
  rightZ: number;
}

export interface SpatialSource {
  x: number;
  y: number;
  z: number;
  muffled?: boolean;
}

export interface SpatialAudioParams {
  /** Stereo pan in [-0.82, +0.82], negative = left, positive = right. */
  pan: number;
  /** Distance loudness attenuation in [0.48, 1.0]. */
  distanceGain: number;
  /** Lowpass filter cutoff in Hz (940 when muffled under a table/egg, 18000 when clear). */
  muffleCutoffHz: number;
  /** Subtle wet room-reverb send gain (0.12 close up -> 0.32 across the room). */
  reverbSend: number;
  /** True when the sound originates behind the player (subtle natural pinna darkening). */
  isBehind: boolean;
}

export const NEUTRAL_SPATIAL_PARAMS: SpatialAudioParams = {
  pan: 0,
  distanceGain: 1,
  muffleCutoffHz: 18000,
  reverbSend: 0.16,
  isBehind: false,
};

/**
 * Zero-GC pure-TS 3D spatial solver writing kid-comfortable stereo pan, distance gain,
 * rear-pinna warmth, under-table muffle cutoff, and room reverb depth directly into `out`.
 */
export function computeSpatialAudioParamsInto(
  listener: ListenerPose,
  x: number,
  y: number,
  z: number,
  muffled: boolean,
  out: SpatialAudioParams,
): SpatialAudioParams {
  const dx = x - listener.x;
  const dy = y - listener.y;
  const dz = z - listener.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  const dist = Math.sqrt(distSq);

  let pan = 0;
  let isBehind = false;
  if (dist > 0.04) {
    const invD = 1 / dist;
    const nx = dx * invD;
    const ny = dy * invD;
    const nz = dz * invD;
    const rightDot = nx * listener.rightX + ny * listener.rightY + nz * listener.rightZ;
    const fwdDot = nx * listener.fwdX + ny * listener.fwdY + nz * listener.fwdZ;
    // Soften extreme close-range pan snaps within 0.35 m of the face
    const nearScale = Math.min(1, dist / 0.35);
    pan = Math.max(
      -PEDIATRIC_AUDIO_SAFETY.maxStereoPan,
      Math.min(
        PEDIATRIC_AUDIO_SAFETY.maxStereoPan,
        rightDot * PEDIATRIC_AUDIO_SAFETY.maxStereoPan * nearScale,
      ),
    );
    isBehind = fwdDot < -0.25;
  }

  // Smooth cozy inverse-distance curve: full volume up to 1.0 m, tapering gently to 0.48 by ~4.8 m
  const effectiveDist = Math.max(0, dist - 1.0);
  const rawGain = 1 / (1 + effectiveDist * 0.28);
  const distanceGain = Math.max(PEDIATRIC_AUDIO_SAFETY.minDistanceGain, Math.min(1, rawGain));

  // Slightly more living-room reverb as the dino wanders across the room
  const reverbSend = Math.max(0.12, Math.min(0.32, 0.13 + Math.min(dist, 4.0) * 0.045));

  // Muffled under a table/egg (~940 Hz), subtly warmed behind head (~6200 Hz), crisp in front (18000 Hz)
  let muffleCutoffHz = 18000;
  if (muffled) {
    muffleCutoffHz = PEDIATRIC_AUDIO_SAFETY.muffledLowpassHz;
  } else if (isBehind) {
    muffleCutoffHz = 6200;
  }

  out.pan = pan;
  out.distanceGain = distanceGain;
  out.muffleCutoffHz = muffleCutoffHz;
  out.reverbSend = reverbSend;
  out.isBehind = isBehind;
  return out;
}

/**
 * Pure-TS 3D spatial solver mapping a world-space dino/toy/nest coordinate relative to the
 * active camera/headset into kid-comfortable stereo pan, distance gain, rear-pinna warmth,
 * under-table muffle cutoff, and room reverb depth.
 */
export function computeSpatialAudioParams(listener: ListenerPose, source: SpatialSource): SpatialAudioParams {
  return computeSpatialAudioParamsInto(listener, source.x, source.y, source.z, Boolean(source.muffled), {
    pan: 0,
    distanceGain: 1,
    muffleCutoffHz: 18000,
    reverbSend: 0.16,
    isBehind: false,
  });
}

/**
 * Distinct musical celebration signatures so every progression tier has its own
 * recognizable key, melody, and storybook instrument (never 15 identical C-major beeps!).
 */
export const CELEBRATION_SIGNATURES = {
  /** Bubbly hatch arrival in warm C major7 sparkle. */
  hatchPop: [523.25, 659.25, 783.99, 987.77, 1046.5] as readonly number[],
  /** Sunlit Daily Golden Stamp in F Lydian marimba + harp bloom. */
  goldenStamp: [349.23, 440.0, 523.25, 659.25, 783.99] as readonly number[],
  /** First-Moment Milestone Sticker in bright D major storybook harp. */
  milestoneSticker: [587.33, 739.99, 880.0, 1174.66, 1479.98] as readonly number[],
  /** Grand Bond Level Up fanfare in G major -> soaring resolution. */
  bondLevelUp: [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66] as readonly number[],
  /** Delicate music-box celesta Keepsake trinket chord in E minor9 -> G major6 glow. */
  keepsakeUnlock: [659.25, 987.77, 1174.66, 1567.98] as readonly number[],
  /** Cozy Homecoming Reunion Spark in warm A major harp+marimba. */
  reunionSpark: [440.0, 554.37, 659.25, 880.0, 1108.73] as readonly number[],
  /** Botanical Nest Bloom ascending pentatonic harp glissando. */
  nestBloom: [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1318.51] as readonly number[],
  /** Playdate Best Buddies / Pack Family twin-voice celebration intervals. */
  herdTierPairs: [
    [523.25, 659.25],
    [587.33, 739.99],
    [659.25, 783.99],
    [783.99, 1046.5],
  ] as readonly (readonly [number, number])[],
  /** Mood-Match / Desire Fulfilled cheerful 3-note bright sparkle. */
  moodMatch: [659.25, 880.0, 1318.51] as readonly number[],
  /** Pentatonic scale for joyful kid-proof toys (Xylophone, Rainbow Ball, Bubble streaks, Warm Plinks). */
  pentatonicC5: [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51] as readonly number[],
} as const;

/**
 * Bounded anti-machine-gun micro-variation helper.
 * Maps a unit random value `u` in [0, 1) to `1 + [-maxPct, +maxPct]` safely clamped.
 */
export function microJitter(u: number, maxPct = 0.05): number {
  const clampedU = Math.max(0, Math.min(1, u));
  const clampedPct = Math.max(0, Math.min(0.2, maxPct));
  return 1 + (clampedU * 2 - 1) * clampedPct;
}

/**
 * Soft per-category polyphony throttle intervals (seconds) to keep 4-dino Playdates
 * and rapid toddler tapping crisp, legible, and free of harsh distortion.
 */
export const CUE_COOLDOWN_SEC = {
  footstep: 0.075,
  chirp: 0.09,
  bubble: 0.038,
  ui: 0.032,
  rustle: 0.065,
} as const;

export type CueCooldownCategory = keyof typeof CUE_COOLDOWN_SEC;
