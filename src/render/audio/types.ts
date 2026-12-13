import {
  PEDIATRIC_AUDIO_SAFETY,
  type CueCooldownCategory,
  type SpatialAudioParams,
  type SpeciesAudioProfile,
} from '../../core/audio/audioDesign.ts';
import { type AudioCueBus, routeCueOutput } from '../audioInstruments.ts';

/**
 * Shared runtime bus & species context handed by `AudioEngine` to every modular cue pack.
 * Pre-allocated once on `AudioEngine` so cue playback creates zero wrapper allocations.
 */
export interface AudioBusContext {
  readonly ctx: AudioContext;
  readonly profile: SpeciesAudioProfile;
  readonly activeSpatial: SpatialAudioParams;
  getBus(spatialOverride?: SpatialAudioParams): AudioCueBus;
  tryConsumeCooldown(category: CueCooldownCategory): boolean;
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
  osc.start(t);
  osc.stop(t + dur + (opts.tailPad ?? 0.02));
}
