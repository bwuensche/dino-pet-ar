import {
  PEDIATRIC_AUDIO_SAFETY,
  type CueCooldownCategory,
  type SpatialAudioParams,
  type SpeciesAudioProfile,
} from '../../core/audio/audioDesign.ts';
import { attachAutoDisconnect, type AudioCueBus, routeCueOutput } from './audioInstruments.ts';

export type ChirpPriority = 'lead' | 'buddy';
export type CueGate = (autoUnlock?: boolean) => boolean;

/**
 * Shared runtime bus & species context handed by `AudioEngine` to every modular cue pack.
 * Pre-allocated once on `AudioEngine` so cue playback creates zero wrapper allocations.
 */
export interface AudioBusContext {
  readonly ctx: AudioContext;
  readonly profile: SpeciesAudioProfile;
  readonly activeSpatial: SpatialAudioParams;
  getBus(spatialOverride?: SpatialAudioParams): AudioCueBus;
  /** Zero-GC variant of `getBus()` reusing a pre-allocated spatial scratch with an overridden lowpass cutoff. */
  getBusWithMuffleCutoff(muffleCutoffHz: number): AudioCueBus;
  tryConsumeCooldown(category: CueCooldownCategory): boolean;
  /** Unconditionally records the cooldown timestamp (e.g., lead chirps stagger subsequent buddy chirps). */
  recordCooldown(category: CueCooldownCategory): void;
}

export type BoundCuePack<T extends Record<string, (c: AudioBusContext, ...args: never[]) => void>> = {
  readonly [K in keyof T]: T[K] extends (c: AudioBusContext, ...args: infer A) => void
    ? (...args: A) => void
    : never;
};

/**
 * Constructs a typed domain sub-facade ONCE on `AudioEngine` over the shared `canEmit()` gate.
 * Uses fixed-arity wrappers (up to 4 cue arguments) to avoid per-call rest-args array allocations.
 */
export function bindCuePack<T extends Record<string, (c: AudioBusContext, ...args: never[]) => void>>(
  pack: T,
  c: AudioBusContext,
  canEmit: CueGate,
  autoUnlockKeys?: ReadonlySet<keyof T>,
): BoundCuePack<T> {
  const bound: Record<string, unknown> = {};
  for (const key of Object.keys(pack) as (keyof T & string)[]) {
    const fn = pack[key] as unknown as (
      ctx: AudioBusContext,
      a?: unknown,
      b?: unknown,
      d?: unknown,
      e?: unknown,
    ) => void;
    const autoUnlock = autoUnlockKeys?.has(key) ?? false;
    bound[key] = (a?: unknown, b?: unknown, d?: unknown, e?: unknown) => {
      if (!canEmit(autoUnlock)) return;
      fn(c, a, b, d, e);
    };
  }
  return bound as BoundCuePack<T>;
}

export interface PitchSweepToneOpts {
  startTime: number;
  duration: number;
  freqStart: number;
  freqMid?: number;
  freqMidAt?: number;
  freqEnd: number;
  freqEndAt?: number;
  gain: number;
  attack?: number;
  type?: OscillatorType;
  reverbMul?: number;
  tailPad?: number;
}

/**
 * Reusable single-oscillator pitch-sweep + anti-click envelope helper routed through `routeCueOutput`.
 * Replaces repetitive raw `createOscillator` + `createGain` boilerplate across cue packs.
 */
export function playPitchSweepTone(bus: AudioCueBus, opts: PitchSweepToneOpts): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.03, opts.duration);
  const attack = Math.max(PEDIATRIC_AUDIO_SAFETY.minAttackSec, Math.min(dur * 0.45, opts.attack ?? 0.008));
  const out = routeCueOutput(bus, opts.reverbMul ?? 0.55);

  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(Math.max(30, opts.freqStart), t);
  if (opts.freqMid !== undefined && opts.freqMidAt !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqMid), t + opts.freqMidAt);
  }
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), t + (opts.freqEndAt ?? dur));
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(Math.max(0.001, opts.gain), t + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g).connect(out);
  attachAutoDisconnect(osc, [g], out);
  osc.start(t);
  osc.stop(t + dur + (opts.tailPad ?? 0.02));
}
