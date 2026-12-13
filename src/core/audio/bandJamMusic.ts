import type { SpeciesId } from '../domain/species.ts';

/**
 * Pure-TypeScript 120 BPM 4-Piece Dino Band Jam musical score & stem engine.
 *
 * Designed to delight both kids and adults with a real sunny Storybook Acoustic
 * 8-bar (64 eighth-note step) composition in C Major (I -> V -> vi -> IV:
 * C -> G -> Am -> F, with Section A "Sunny Jungle Bounce" & Section B "Starlight Dance Break").
 *
 * Each dinosaur plays an authentic acoustic stem matched to its sculpted 3D instrument:
 *  - `rex_baby`     -> Twin Carved-Oak Jungle Bongos (syncopated low/high/slap rhythm + cheerful barks)
 *  - `trike_baby`   -> Tripod Amber-Jingle Tambourine (crispy backbeat thumps + off-beat brass zills)
 *  - `brachio_baby` -> Tall Golden Bamboo Chimes + Plush Bass Stomp (warm harmonic anchor + chime arpeggios)
 *  - `ptero_mini`   -> Beak-Held Golden Bamboo Pan-Flute (catchy, hummable pentatonic lead melody)
 *
 * Zero Web Audio / DOM / Three.js imports (Godot 4 OpenXR & Vitest portable).
 */

export const BAND_JAM_BPM = 120;
/** Duration of one eighth-note sequencer step at 120 BPM (0.25 s). */
export const BAND_JAM_STEP_SEC = 60 / BAND_JAM_BPM / 2;
/** Total eighth-note steps in the full 2-section (8-bar) composition before seamless loop. */
export const BAND_JAM_TOTAL_STEPS = 64;

export type BongoStrokeKind = 'low' | 'high' | 'slap';
export type TambourineStrokeKind = 'thump' | 'shake' | 'accent';

export interface BandStepEvent {
  speciesId: SpeciesId;
  step: number;
  bar: number;
  /** True on downbeats or melodic accents (drives subtle 3D instrument bounce & musical notes). */
  accent: boolean;
  /** Gain multiplier (0..1.25) allowing gentle groove dynamics & solo ducking. */
  velocity: number;
  /** Bongo stroke when `speciesId === 'rex_baby'`. */
  bongoStroke?: BongoStrokeKind;
  /** Tambourine stroke when `speciesId === 'trike_baby'`. */
  tambourineStroke?: TambourineStrokeKind;
  /** Primary musical pitch in Hz (Chimes / Pan-Flute / Bass). */
  freqHz?: number;
  /** Optional plush bass stomp root note Hz for Brachiosaurus. */
  bassHz?: number;
  /** Note duration in seconds (for melodic instruments). */
  durationSec?: number;
  /** Optional tiny joyful species vocal ad-lib on phrase turnarounds! */
  vocalAdLib?: boolean;
}

export interface BandSoloNote {
  delaySec: number;
  freqHz: number;
  durationSec: number;
  velocity: number;
  bongoStroke?: BongoStrokeKind;
  tambourineStroke?: TambourineStrokeKind;
}

// Equal-temperament C Major / A Minor sunny storybook frequencies (Hz)
const NOTE = {
  F2: 87.31,
  G2: 98.0,
  A2: 110.0,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  B3: 246.94,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
  C6: 1046.5,
} as const;

// 8-bar progression: [C, G, Am, F] (Section A) then [C, G, Am, F->G turnaround] (Section B)
const BAR_BASS_ROOTS: readonly number[] = [
  NOTE.C3,
  NOTE.G2,
  NOTE.A2,
  NOTE.F2,
  NOTE.C3,
  NOTE.G2,
  NOTE.A2,
  NOTE.F2,
];

// Brachiosaurus 4-note shimmering bamboo chime arpeggio per bar (bars 0..7)
const BAR_CHIME_ARPS: readonly (readonly [number, number, number, number])[] = [
  [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.E5], // Bar 0: C major
  [NOTE.B4, NOTE.D5, NOTE.G5, NOTE.D5], // Bar 1: G major
  [NOTE.C5, NOTE.E5, NOTE.A5, NOTE.E5], // Bar 2: A minor
  [NOTE.C5, NOTE.F5, NOTE.A5, NOTE.G5], // Bar 3: F add9 lift
  [NOTE.E5, NOTE.G5, NOTE.C6, NOTE.G5], // Bar 4: C high shimmer (Section B!)
  [NOTE.D5, NOTE.G5, NOTE.B4, NOTE.G5], // Bar 5: G sparkle
  [NOTE.E5, NOTE.A5, NOTE.C6, NOTE.A5], // Bar 6: Am soar
  [NOTE.F5, NOTE.A5, NOTE.G5, NOTE.D5], // Bar 7: F -> G turnaround!
];

// Pterodactyl Pan-Flute catchy 64-step melody (0 = rest, positive = Hz, duration in steps encoded below)
// Section A (steps 0..31): playful bouncy storybook theme
// Section B (steps 32..63): joyful soaring chorus variation!
const PTERO_MELODY_HZ: readonly number[] = [
  // Bar 0 (C): E5 - G5 - A5 G5 E5 -
  NOTE.E5,
  0,
  NOTE.G5,
  0,
  NOTE.A5,
  NOTE.G5,
  NOTE.E5,
  0,
  // Bar 1 (G): D5 - G5 - B4 D5 G5 -
  NOTE.D5,
  0,
  NOTE.G5,
  0,
  NOTE.D5,
  NOTE.E5,
  NOTE.D5,
  0,
  // Bar 2 (Am): E5 - A5 - G5 E5 C5 -
  NOTE.E5,
  0,
  NOTE.A5,
  0,
  NOTE.G5,
  NOTE.E5,
  NOTE.C5,
  0,
  // Bar 3 (F): D5 E5 F5 - G5 - - -
  NOTE.D5,
  NOTE.E5,
  NOTE.F5,
  0,
  NOTE.G5,
  0,
  0,
  0,
  // Bar 4 (C - Section B soar!): C6 - A5 G5 E5 - G5 -
  NOTE.C6,
  0,
  NOTE.A5,
  NOTE.G5,
  NOTE.E5,
  0,
  NOTE.G5,
  0,
  // Bar 5 (G): B4 D5 G5 - A5 G5 D5 -
  NOTE.D5,
  NOTE.G5,
  NOTE.A5,
  0,
  NOTE.G5,
  NOTE.E5,
  NOTE.D5,
  0,
  // Bar 6 (Am): A5 - G5 E5 C5 D5 E5 -
  NOTE.A5,
  0,
  NOTE.G5,
  NOTE.E5,
  NOTE.C5,
  NOTE.D5,
  NOTE.E5,
  0,
  // Bar 7 (F -> G bright lift!): F5 - A5 G5 D5 - G5 -
  NOTE.F5,
  0,
  NOTE.A5,
  NOTE.G5,
  NOTE.E5,
  0,
  NOTE.G5,
  0,
];

// Rex Jungle Bongo 8-step bar patterns (index 0..7 within each bar)
const REX_GROOVE_A: readonly (BongoStrokeKind | null)[] = [
  'low',
  null,
  'high',
  'high',
  'slap',
  null,
  'low',
  'high',
];

const REX_GROOVE_FILL: readonly (BongoStrokeKind | null)[] = [
  'low',
  'high',
  'low',
  'high',
  'slap',
  'high',
  'low',
  'slap',
];

// Trike Tripod Tambourine 8-step bar pattern (classic infectious backbeat + shimmering offbeats!)
const TRIKE_GROOVE: readonly (TambourineStrokeKind | null)[] = [
  'shake',
  null,
  'thump',
  'shake',
  'shake',
  'shake',
  'accent',
  'shake',
];

/**
 * Returns the scheduled musical event (if any) for a given species at `step` (0..63, wraps cleanly).
 * When another dino is spotlighting a Solo Riff (`soloSpeciesId !== null`), accompaniment stems
 * gently duck their velocity (~0.68x) so the soloist shines clearly!
 */
export function getBandStepEvent(
  speciesId: SpeciesId,
  rawStep: number,
  soloSpeciesId: SpeciesId | null = null,
): BandStepEvent | null {
  const step = ((rawStep % BAND_JAM_TOTAL_STEPS) + BAND_JAM_TOTAL_STEPS) % BAND_JAM_TOTAL_STEPS;
  const bar = Math.floor(step / 8);
  const sub = step % 8;
  const duck = soloSpeciesId !== null && soloSpeciesId !== speciesId ? 0.66 : 1.0;

  if (speciesId === 'rex_baby') {
    const isFillBar = bar === 3 || bar === 7;
    const stroke = isFillBar ? REX_GROOVE_FILL[sub] : REX_GROOVE_A[sub];
    if (!stroke) return null;
    const isAccent = sub === 0 || sub === 4 || (isFillBar && sub === 7);
    const vel = (stroke === 'slap' ? 0.96 : stroke === 'low' ? 0.92 : 0.78) * duck;
    return {
      speciesId,
      step,
      bar,
      accent: isAccent,
      velocity: vel,
      bongoStroke: stroke,
      vocalAdLib: isFillBar && sub === 7 && soloSpeciesId === null,
    };
  }

  if (speciesId === 'trike_baby') {
    const stroke = TRIKE_GROOVE[sub];
    if (!stroke) return null;
    const isAccent = stroke === 'thump' || stroke === 'accent';
    const vel = (stroke === 'accent' ? 0.95 : stroke === 'thump' ? 0.88 : 0.62) * duck;
    return {
      speciesId,
      step,
      bar,
      accent: isAccent,
      velocity: vel,
      tambourineStroke: stroke,
      vocalAdLib: bar === 7 && sub === 6 && soloSpeciesId === null,
    };
  }

  if (speciesId === 'brachio_baby') {
    // Plays lush Golden Bamboo Chimes on every quarter-note (sub 0, 2, 4, 6) + plush bass stomp on beats 1 & 3 (sub 0, 4)!
    if (sub % 2 !== 0) return null;
    const arpIdx = sub / 2;
    const chimeHz = BAR_CHIME_ARPS[bar][arpIdx];
    const hasBass = sub === 0 || sub === 4;
    const bassHz = hasBass ? BAR_BASS_ROOTS[bar] : undefined;
    const isAccent = sub === 0 || sub === 4;
    return {
      speciesId,
      step,
      bar,
      accent: isAccent,
      velocity: (isAccent ? 0.92 : 0.76) * duck,
      freqHz: chimeHz,
      bassHz,
      durationSec: 0.52,
      vocalAdLib: bar === 3 && sub === 4 && soloSpeciesId === null,
    };
  }

  // `ptero_mini` — Soaring Golden Bamboo Pan-Flute melody!
  const hz = PTERO_MELODY_HZ[step];
  if (!hz) return null;
  // Sustain longer whenever the following step is a rest so phrases breathe naturally
  const nextHz = PTERO_MELODY_HZ[(step + 1) % BAND_JAM_TOTAL_STEPS];
  const durationSec = nextHz === 0 ? 0.44 : 0.24;
  const isAccent = sub === 0 || sub === 4 || hz >= NOTE.A5;
  return {
    speciesId,
    step,
    bar,
    accent: isAccent,
    velocity: (isAccent ? 0.95 : 0.8) * duck,
    freqHz: hz,
    durationSec,
    vocalAdLib: bar === 7 && sub === 6 && soloSpeciesId === null,
  };
}

/**
 * Returns the showstopping multi-note Solo Riff sequence when a kid or adult taps a specific dino or instrument!
 */
export function getBandSoloRiffSequence(speciesId: SpeciesId): readonly BandSoloNote[] {
  if (speciesId === 'rex_baby') {
    // Energetic 5-hit tropical bongo roll ending in a crisp rim slap!
    return [
      { delaySec: 0.0, freqHz: 190, durationSec: 0.14, velocity: 0.95, bongoStroke: 'low' },
      { delaySec: 0.095, freqHz: 290, durationSec: 0.12, velocity: 0.88, bongoStroke: 'high' },
      { delaySec: 0.185, freqHz: 290, durationSec: 0.12, velocity: 0.92, bongoStroke: 'high' },
      { delaySec: 0.275, freqHz: 190, durationSec: 0.14, velocity: 0.96, bongoStroke: 'low' },
      { delaySec: 0.37, freqHz: 340, durationSec: 0.18, velocity: 1.05, bongoStroke: 'slap' },
    ];
  }
  if (speciesId === 'trike_baby') {
    // Sparkling triple-jingle tambourine flourish + proud boop accent!
    return [
      { delaySec: 0.0, freqHz: 230, durationSec: 0.12, velocity: 0.92, tambourineStroke: 'thump' },
      { delaySec: 0.1, freqHz: 320, durationSec: 0.1, velocity: 0.84, tambourineStroke: 'shake' },
      { delaySec: 0.19, freqHz: 320, durationSec: 0.1, velocity: 0.9, tambourineStroke: 'shake' },
      { delaySec: 0.3, freqHz: 255, durationSec: 0.22, velocity: 1.05, tambourineStroke: 'accent' },
    ];
  }
  if (speciesId === 'brachio_baby') {
    // Sweeping all 5 Golden Bamboo Chime tubes up a radiant C major pentatonic glissando!
    return [
      { delaySec: 0.0, freqHz: NOTE.C5, durationSec: 0.56, velocity: 0.92 },
      { delaySec: 0.085, freqHz: NOTE.D5, durationSec: 0.56, velocity: 0.92 },
      { delaySec: 0.17, freqHz: NOTE.E5, durationSec: 0.58, velocity: 0.96 },
      { delaySec: 0.255, freqHz: NOTE.G5, durationSec: 0.62, velocity: 1.0 },
      { delaySec: 0.34, freqHz: NOTE.C6, durationSec: 0.72, velocity: 1.05 },
    ];
  }
  // `ptero_mini` — Soaring 4-note pan-flute bird-flight arpeggio trill!
  return [
    { delaySec: 0.0, freqHz: NOTE.E5, durationSec: 0.18, velocity: 0.9 },
    { delaySec: 0.11, freqHz: NOTE.G5, durationSec: 0.18, velocity: 0.94 },
    { delaySec: 0.22, freqHz: NOTE.A5, durationSec: 0.2, velocity: 0.98 },
    { delaySec: 0.34, freqHz: NOTE.C6, durationSec: 0.44, velocity: 1.05 },
  ];
}

/** Uplifting C Major 9th sparkle chord frequencies for Conductor Accents & Finale Cadences. */
export const BAND_CONDUCTOR_CHORD_HZ: readonly number[] = [
  NOTE.C5,
  NOTE.E5,
  NOTE.G5,
  NOTE.D5 * 2, // D6 airy sparkle!
];

/** Warm "Ta-Da!" 2-hit ending cadence chord (G -> C major resolution). */
export const BAND_FINALE_CADENCE_HZ: readonly (readonly number[])[] = [
  [NOTE.G4, NOTE.B4, NOTE.D5, NOTE.G5],
  [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6],
];
