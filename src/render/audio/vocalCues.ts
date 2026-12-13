import {
  CELEBRATION_SIGNATURES,
  getSpeciesAudioProfile,
  microJitter,
  type SpeciesAudioProfile,
} from '../../core/audio/audioDesign.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import {
  type AudioCueBus,
  playCelestaNote,
  playHarpPluck,
  playMarimbaNote,
  playNoiseLayer,
  playSpeciesVocal,
  playWoodBlockTap,
  routeCueOutput,
} from '../audioInstruments.ts';
import { type AudioBusContext, playPitchSweepTone } from './types.ts';

const FOOTSTEP_BRUSH_NOISE: Record<SpeciesId, 'pink' | 'brown'> = {
  rex_baby: 'pink',
  ptero_mini: 'pink',
  trike_baby: 'pink',
  brachio_baby: 'brown',
};

const FOOTSTEP_BRUSH_HZ: Record<SpeciesId, number> = {
  rex_baby: 620,
  ptero_mini: 1450,
  trike_baby: 620,
  brachio_baby: 620,
};

/** Sample-accurate species chirp scheduled at an explicit Web Audio timestamp. */
export function playChirpAt(
  startTime: number,
  energy: number,
  bus: AudioCueBus,
  profile: SpeciesAudioProfile,
): void {
  const jitter = microJitter(Math.random(), 0.055);
  const baseHz = (420 + energy * 165) * jitter;

  switch (profile.id) {
    case 'ptero_mini':
      // Crisp double-inflection avian syrinx chirp
      playSpeciesVocal(bus, profile, {
        startTime,
        duration: 0.21,
        baseHz,
        pitchCurve: [
          { at: 0, ratio: 0.94 },
          { at: 0.34, ratio: 1.54 + energy * 0.2 },
          { at: 0.72, ratio: 1.18 },
          { at: 1, ratio: 0.96 },
        ],
        gain: 0.13,
        attack: 0.015,
        vowelOpenStart: 0.95,
        vowelOpenEnd: 1.22,
        vibratoScale: 1.15,
      });
      break;
    case 'trike_baby':
      // Warm bouncy calf-honk chirp!
      playSpeciesVocal(bus, profile, {
        startTime,
        duration: 0.22,
        baseHz: baseHz * 0.96,
        pitchCurve: [
          { at: 0, ratio: 0.88 },
          { at: 0.42, ratio: 1.38 + energy * 0.18 },
          { at: 1, ratio: 1.08 },
        ],
        gain: 0.145,
        attack: 0.02,
        vowelOpenStart: 0.86,
        vowelOpenEnd: 1.18,
      });
      break;
    case 'brachio_baby':
      // Singing gentle-giant wooden-flute call!
      playSpeciesVocal(bus, profile, {
        startTime,
        duration: 0.29,
        baseHz: baseHz * 0.94,
        pitchCurve: [
          { at: 0, ratio: 0.86 },
          { at: 0.48, ratio: 1.34 + energy * 0.16 },
          { at: 1, ratio: 1.14 },
        ],
        gain: 0.145,
        attack: 0.028,
        vowelOpenStart: 0.9,
        vowelOpenEnd: 1.15,
        vibratoScale: 1.05,
        reverbMul: 1.15,
      });
      break;
    case 'rex_baby':
      // Playful puppy-like Baby T-Rex yip!
      playSpeciesVocal(bus, profile, {
        startTime,
        duration: 0.21,
        baseHz,
        pitchCurve: [
          { at: 0, ratio: 0.92 },
          { at: 0.42, ratio: 1.46 + energy * 0.2 },
          { at: 1, ratio: 1.16 },
        ],
        gain: 0.14,
        attack: 0.016,
        vowelOpenStart: 0.92,
        vowelOpenEnd: 1.26,
      });
      break;
  }
}

export function playChirpCue(c: AudioBusContext, energy = 0.7): void {
  playChirpAt(c.ctx.currentTime, energy, c.getBus(), c.profile);
}

/**
 * Warm cozy purr that subtly rises in pitch & harmonic glow as `progress01` builds during petting!
 */
export function playPurrCue(c: AudioBusContext, progress01 = 0): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const out = routeCueOutput(bus, 0.75);
  const p = Math.max(0, Math.min(1, progress01));
  // Gentle +3 semitone bloom across continuous petting bout (Pokémon-Amie / E7 Slow Light delight!)
  const boutLift = Math.pow(2, (p * 3) / 12);

  const carrier = c.ctx.createOscillator();
  const sub = c.ctx.createOscillator();
  const lfo = c.ctx.createOscillator();
  const lfoGain = c.ctx.createGain();
  const filter = c.ctx.createBiquadFilter();
  const outGain = c.ctx.createGain();

  const baseHz = profile.purrBaseHz * microJitter(Math.random(), 0.04) * boutLift;
  carrier.type = 'triangle';
  carrier.frequency.setValueAtTime(baseHz, now);
  carrier.frequency.exponentialRampToValueAtTime(baseHz * 1.12, now + 0.24);
  carrier.frequency.exponentialRampToValueAtTime(baseHz * 0.96, now + 0.52);

  sub.type = 'sine';
  sub.frequency.setValueAtTime(baseHz * 0.5, now);

  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(profile.purrLfoHz, now);
  lfoGain.gain.setValueAtTime(0.042, now);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(1400, profile.formant1Hz * (0.95 + p * 0.35)), now);
  filter.Q.setValueAtTime(1.4, now);

  const subGain = c.ctx.createGain();
  subGain.gain.value = 0.35;

  outGain.gain.setValueAtTime(0.001, now);
  outGain.gain.linearRampToValueAtTime(0.095 + p * 0.025, now + 0.08);
  outGain.gain.linearRampToValueAtTime(0.08 + p * 0.02, now + 0.42);
  outGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

  lfo.connect(lfoGain).connect(outGain.gain);
  carrier.connect(filter);
  sub.connect(subGain).connect(filter);
  filter.connect(outGain).connect(out);

  carrier.start(now);
  sub.start(now);
  lfo.start(now);
  carrier.stop(now + 0.58);
  sub.stop(now + 0.58);
  lfo.stop(now + 0.58);

  // Subtle soft celesta warmth sparkle when petting approaches full Cozy Heart crescendo
  if (p > 0.35) {
    const sparkleIdx = Math.min(CELEBRATION_SIGNATURES.pentatonicC5.length - 1, Math.floor(p * 5));
    playCelestaNote(bus, {
      freq: CELEBRATION_SIGNATURES.pentatonicC5[sparkleIdx],
      startTime: now + 0.06,
      duration: 0.26,
      gain: 0.028 + p * 0.024,
      reverbMul: 1.2,
    });
  }
}

/** Bubbly 3-syllable species-voiced belly giggle! */
export function playGiggleCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const jitter = microJitter(Math.random(), 0.045);
  const bases = [540 * jitter, 650 * jitter, 790 * jitter];

  for (let idx = 0; idx < bases.length; idx++) {
    playSpeciesVocal(bus, profile, {
      startTime: now + idx * 0.088,
      duration: 0.088,
      baseHz: bases[idx],
      pitchCurve: [
        { at: 0, ratio: 0.92 },
        { at: 0.65, ratio: 1.28 },
        { at: 1, ratio: 1.08 },
      ],
      gain: 0.115 + idx * 0.01,
      attack: 0.012,
      vowelOpenStart: 1.05,
      vowelOpenEnd: 1.28,
      vibratoScale: 0.5,
    });
  }
}

/** Expressive species-tailored mini-roar / soaring raptor call with sweeping jaw-open formants! */
export function playTinyRawrCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;

  switch (profile.id) {
    case 'ptero_mini':
      // Dramatic soaring hawk-raptor cry
      playSpeciesVocal(bus, profile, {
        startTime: now,
        duration: 0.56,
        baseHz: 620,
        pitchCurve: [
          { at: 0, ratio: 0.96 },
          { at: 0.25, ratio: 1.65 },
          { at: 0.62, ratio: 1.32 },
          { at: 1, ratio: 0.84 },
        ],
        gain: 0.15,
        attack: 0.035,
        vowelOpenStart: 0.95,
        vowelOpenEnd: 1.38,
        vibratoScale: 2.1,
        breathScale: 1.3,
        reverbMul: 1.2,
      });
      break;
    case 'brachio_baby':
      // Proud singing gentle-giant horn-call!
      playSpeciesVocal(bus, profile, {
        startTime: now,
        duration: 0.66,
        baseHz: 310,
        pitchCurve: [
          { at: 0, ratio: 0.86 },
          { at: 0.3, ratio: 1.52 },
          { at: 0.68, ratio: 1.35 },
          { at: 1, ratio: 0.88 },
        ],
        gain: 0.16,
        attack: 0.048,
        vowelOpenStart: 0.82,
        vowelOpenEnd: 1.35,
        vibratoScale: 1.5,
        reverbMul: 1.3,
      });
      break;
    case 'rex_baby':
    case 'trike_baby':
      // Adorable fierce-cute baby dino "rr-AAH-wr!" with opening mouth formants + breathy puff
      playSpeciesVocal(bus, profile, {
        startTime: now,
        duration: 0.6,
        baseHz: 330,
        pitchCurve: [
          { at: 0, ratio: 0.9 },
          { at: 0.26, ratio: 1.64 },
          { at: 0.6, ratio: 1.25 },
          { at: 1, ratio: 0.78 },
        ],
        gain: 0.155,
        attack: 0.04,
        vowelOpenStart: 0.78,
        vowelOpenEnd: 1.42,
        vibratoScale: 2.2,
        breathScale: 1.4,
      });
      playNoiseLayer(bus, 'pink', {
        startTime: now + 0.04,
        duration: 0.36,
        gain: 0.065,
        filterType: 'bandpass',
        freqStart: profile.formant1Hz * 1.1,
        freqEnd: profile.formant1Hz * 0.75,
        q: 1.8,
        attack: 0.04,
      });
      break;
  }
}

/** Sweet inquisitive "mrrp?" rising formant glide on curious head-tilt! */
export function playCuriousTiltCue(c: AudioBusContext): void {
  playSpeciesVocal(c.getBus(), c.profile, {
    startTime: c.ctx.currentTime,
    duration: 0.3,
    baseHz: 390,
    pitchCurve: [
      { at: 0, ratio: 0.94 },
      { at: 0.55, ratio: 1.56 },
      { at: 1, ratio: 1.82 },
    ],
    gain: 0.125,
    attack: 0.025,
    vowelOpenStart: 0.85,
    vowelOpenEnd: 1.28,
    vibratoScale: 0.8,
  });
}

/** Warm rising-then-sighing baby dino yawn with soft breathy exhale! */
export function playCozyYawnCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playSpeciesVocal(bus, c.profile, {
    startTime: now + 0.1,
    duration: 1.18,
    baseHz: 330,
    pitchCurve: [
      { at: 0, ratio: 0.95 },
      { at: 0.36, ratio: 1.48 },
      { at: 0.72, ratio: 1.02 },
      { at: 1, ratio: 0.62 },
    ],
    gain: 0.11,
    attack: 0.24,
    vowelOpenStart: 0.82,
    vowelOpenEnd: 1.32,
    vibratoScale: 0.65,
    breathScale: 1.5,
    waveformOverride: 'triangle',
  });

  playNoiseLayer(bus, 'pink', {
    startTime: now + 0.24,
    duration: 0.9,
    gain: 0.038,
    filterType: 'bandpass',
    freqStart: 950,
    freqEnd: 420,
    q: 1.2,
    attack: 0.2,
    reverbMul: 0.7,
  });
}

/** Warm, soft contented hum for Happy Satiation & full tummy (never a negative buzz!). */
export function playContentedHumCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const notes = [360, 450];
  for (let idx = 0; idx < notes.length; idx++) {
    playSpeciesVocal(bus, profile, {
      startTime: now + idx * 0.13,
      duration: 0.24,
      baseHz: notes[idx],
      pitchCurve: [
        { at: 0, ratio: 0.96 },
        { at: 0.55, ratio: 1.04 },
        { at: 1, ratio: 1.0 },
      ],
      gain: 0.088,
      attack: 0.035,
      vowelOpenStart: 0.72,
      vowelOpenEnd: 0.78,
      vibratoScale: 0.5,
      waveformOverride: 'sine',
    });
  }
}

/** Soft sleepy breathy purr-sigh accompanying floating Zzz letters! */
export function playSleepSighCue(c: AudioBusContext): void {
  playSpeciesVocal(c.getBus(), c.profile, {
    startTime: c.ctx.currentTime,
    duration: 0.48,
    baseHz: 265,
    pitchCurve: [
      { at: 0, ratio: 1.04 },
      { at: 1, ratio: 0.72 },
    ],
    gain: 0.052,
    attack: 0.11,
    vowelOpenStart: 0.68,
    vowelOpenEnd: 0.6,
    vibratoScale: 0.35,
    breathScale: 1.8,
    waveformOverride: 'sine',
  });
}

/** Adorable downward-then-upward "mrrp?" question chirp when a toy is unreachable behind furniture! */
export function playConfusedQuestionCue(c: AudioBusContext): void {
  playSpeciesVocal(c.getBus(), c.profile, {
    startTime: c.ctx.currentTime,
    duration: 0.31,
    baseHz: 430,
    pitchCurve: [
      { at: 0, ratio: 1.04 },
      { at: 0.36, ratio: 0.76 },
      { at: 1, ratio: 1.44 },
    ],
    gain: 0.11,
    attack: 0.024,
    vowelOpenStart: 0.9,
    vowelOpenEnd: 1.24,
    vibratoScale: 0.7,
  });
}

/** Soft sneaky two-note giggle chirp (automatically muffled when hiding under a table!). */
export function playSneakyGiggleCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const notes = [490, 620];
  for (let i = 0; i < notes.length; i++) {
    playSpeciesVocal(bus, profile, {
      startTime: now + i * 0.095,
      duration: 0.095,
      baseHz: notes[i],
      pitchCurve: [
        { at: 0, ratio: 0.94 },
        { at: 0.7, ratio: 1.22 },
        { at: 1, ratio: 1.1 },
      ],
      gain: 0.09,
      attack: 0.014,
      vowelOpenStart: 0.85,
      vowelOpenEnd: 1.05,
      vibratoScale: 0.5,
    });
  }
}

/** Playful bouncy 3-note "Peek-a-BOO!" surprise pop when springing out from under a table! */
export function playPeekabooPopCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  // Pop out unmuffled so the reveal feels bright and crisp!
  const crispBus = c.getBus({
    ...c.activeSpatial,
    muffleCutoffHz: 18000,
  });

  playMarimbaNote(crispBus, { freq: 587.33, startTime: now, duration: 0.15, gain: 0.095 });
  playMarimbaNote(crispBus, { freq: 739.99, startTime: now + 0.075, duration: 0.16, gain: 0.105 });
  playCelestaNote(crispBus, { freq: 1046.5, startTime: now + 0.15, duration: 0.34, gain: 0.115 });
  playChirpAt(now + 0.145, 1.0, crispBus, c.profile);
}

/** Friendly 2-beat rising "hi-hi!" wave chirp + warm celesta sparkle! */
export function playWaveHelloCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;

  playSpeciesVocal(bus, profile, {
    startTime: now + 0.12,
    duration: 0.17,
    baseHz: 480,
    pitchCurve: [
      { at: 0, ratio: 0.94 },
      { at: 1, ratio: 1.52 },
    ],
    gain: 0.12,
    attack: 0.02,
    vowelOpenStart: 0.95,
    vowelOpenEnd: 1.25,
  });
  playSpeciesVocal(bus, profile, {
    startTime: now + 0.44,
    duration: 0.21,
    baseHz: 540,
    pitchCurve: [
      { at: 0, ratio: 0.96 },
      { at: 1, ratio: 1.64 },
    ],
    gain: 0.13,
    attack: 0.02,
    vowelOpenStart: 1.0,
    vowelOpenEnd: 1.32,
  });
  playCelestaNote(bus, { freq: 1046.5, startTime: now + 0.68, duration: 0.38, gain: 0.075 });
}

/** Hilarious cartoon multi-bubble belly gurgle clearly audible on Quest 3 & tablet speakers! */
export function playTummyRumbleCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const out = routeCueOutput(bus, 0.55);
  const vp = Math.max(0.74, Math.min(1.26, c.profile.pitchMultiplier));

  // Warm modulated low-mid tummy growl
  const osc = c.ctx.createOscillator();
  const lfo = c.ctx.createOscillator();
  const lfoGain = c.ctx.createGain();
  const filter = c.ctx.createBiquadFilter();
  const gain = c.ctx.createGain();

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(165 * vp, now);
  osc.frequency.linearRampToValueAtTime(112 * vp, now + 0.22);
  osc.frequency.linearRampToValueAtTime(208 * vp, now + 0.36);
  osc.frequency.linearRampToValueAtTime(128 * vp, now + 0.56);

  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(17, now);
  lfoGain.gain.setValueAtTime(26, now);
  lfo.connect(lfoGain).connect(osc.frequency);

  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(340 * vp, now);
  filter.frequency.linearRampToValueAtTime(520 * vp, now + 0.34);
  filter.frequency.linearRampToValueAtTime(280 * vp, now + 0.56);
  filter.Q.setValueAtTime(2.1, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.14, now + 0.07);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

  osc.connect(filter).connect(gain).connect(out);
  osc.start(now);
  lfo.start(now);
  osc.stop(now + 0.6);
  lfo.stop(now + 0.6);

  // 3 tiny comical inner belly "bloop-bloop" bubbles!
  const bubbleOffsets = [0.09, 0.24, 0.39];
  for (let idx = 0; idx < bubbleOffsets.length; idx++) {
    const f0 = (210 + idx * 45) * vp;
    playPitchSweepTone(bus, {
      startTime: now + bubbleOffsets[idx],
      duration: 0.075,
      freqStart: f0,
      freqEnd: f0 * 1.62,
      freqEndAt: 0.065,
      gain: 0.065,
      attack: 0.012,
      reverbMul: 0.55,
      tailPad: 0.01,
    });
  }
}

/** Comedic 2-beat breathy "ah... ah..." rising sneeze inhale! */
export function playSneezeInhaleCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;

  playSpeciesVocal(bus, profile, {
    startTime: now,
    duration: 0.17,
    baseHz: 330,
    pitchCurve: [
      { at: 0, ratio: 0.9 },
      { at: 1, ratio: 1.55 },
    ],
    gain: 0.085,
    attack: 0.03,
    vowelOpenStart: 0.9,
    vowelOpenEnd: 1.3,
    breathScale: 2.2,
    vibratoScale: 0.3,
  });
  playSpeciesVocal(bus, profile, {
    startTime: now + 0.21,
    duration: 0.22,
    baseHz: 440,
    pitchCurve: [
      { at: 0, ratio: 1.0 },
      { at: 1, ratio: 1.85 },
    ],
    gain: 0.115,
    attack: 0.035,
    vowelOpenStart: 1.05,
    vowelOpenEnd: 1.48,
    breathScale: 2.6,
    vibratoScale: 0.4,
  });
}

/** Punchy cartoon "ACHOO!" blast + breath puff + tiny adorable post-sneeze sniffle! */
export function playSneezeBlastCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const vp = Math.max(0.74, Math.min(1.36, profile.pitchMultiplier));

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.28,
    gain: 0.28,
    filterType: 'bandpass',
    freqStart: 2400 * vp,
    freqEnd: 480 * vp,
    q: 1.15,
    attack: 0.005,
    reverbMul: 0.9,
  });

  playSpeciesVocal(bus, profile, {
    startTime: now,
    duration: 0.21,
    baseHz: 780,
    pitchCurve: [
      { at: 0, ratio: 1.28 },
      { at: 0.35, ratio: 0.86 },
      { at: 1, ratio: 0.36 },
    ],
    gain: 0.18,
    attack: 0.006,
    vowelOpenStart: 1.45,
    vowelOpenEnd: 0.72,
    vibratoScale: 0.4,
  });

  playNoiseLayer(bus, 'pink', {
    startTime: now + 0.32,
    duration: 0.085,
    gain: 0.055,
    filterType: 'bandpass',
    freqStart: 1400 * vp,
    freqEnd: 2400 * vp,
    q: 2.6,
    attack: 0.015,
    reverbMul: 0.3,
  });
}

/** Soft cushioned paw/hoof/talon footstep with subtle surface brush & organic micro-jitter! */
export function playFootstepCue(c: AudioBusContext): void {
  if (!c.tryConsumeCooldown('footstep')) return;

  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const jitter = microJitter(Math.random(), 0.07);
  const f0 = profile.footstepBaseHz * jitter;

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.072,
    freqStart: f0,
    freqEnd: Math.max(36, f0 * 0.42),
    freqEndAt: 0.062,
    gain: profile.footstepGain,
    attack: 0.005,
    reverbMul: 0.35,
    tailPad: 0.008,
  });

  playNoiseLayer(bus, FOOTSTEP_BRUSH_NOISE[profile.id], {
    startTime: now,
    duration: 0.045,
    gain: profile.footstepGain * 0.42,
    filterType: 'bandpass',
    freqStart: FOOTSTEP_BRUSH_HZ[profile.id] * jitter,
    freqEnd: 320,
    q: 1.5,
    attack: 0.004,
    reverbMul: 0.2,
  });
}

/** Springy takeoff boing + cute vocal hop-yip when jumping onto or off furniture! */
export function playHopBoingCue(c: AudioBusContext, isUp = true): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const vp = Math.max(0.76, Math.min(1.35, profile.pitchMultiplier));

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.16,
    freqStart: (isUp ? 255 : 410) * vp,
    freqEnd: (isUp ? 545 : 230) * vp,
    freqEndAt: 0.14,
    gain: 0.095,
    attack: 0.012,
    reverbMul: 0.6,
  });

  if (isUp) {
    playSpeciesVocal(bus, profile, {
      startTime: now + 0.02,
      duration: 0.11,
      baseHz: 420,
      pitchCurve: [
        { at: 0, ratio: 0.92 },
        { at: 1, ratio: 1.38 },
      ],
      gain: 0.068,
      attack: 0.015,
      vibratoScale: 0.3,
    });
  }
}

/** Whirling air-whoosh + bouncy rosewood marimba swirl! */
export function playSpinWhooshCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.45,
    gain: 0.085,
    filterType: 'bandpass',
    freqStart: 420,
    freqEnd: 1420,
    q: 2.0,
    attack: 0.08,
  });
  const notes = [440, 554.37, 659.25, 880, 659.25, 987.77];
  for (let idx = 0; idx < notes.length; idx++) {
    playMarimbaNote(bus, { freq: notes[idx], startTime: now + idx * 0.088, duration: 0.17, gain: 0.095 });
  }
}

/** Crisp tiny high-five smack + sample-accurate joyful species cheer! */
export function playHighFiveSlapCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const tSlap = now + 0.42;

  playNoiseLayer(bus, 'white', {
    startTime: tSlap,
    duration: 0.085,
    gain: 0.22,
    filterType: 'bandpass',
    freqStart: 1850,
    freqEnd: 950,
    q: 1.3,
    attack: 0.004,
    reverbMul: 0.6,
  });
  playWoodBlockTap(bus, { startTime: tSlap, freq: 380, gain: 0.1, duration: 0.055, crispness: 0.2 });
  playCelestaNote(bus, { freq: 1046.5, startTime: tSlap + 0.025, duration: 0.28, gain: 0.065 });
  playChirpAt(tSlap + 0.04, 0.96, bus, c.profile);
}

/** Shy quiet dip followed by big joyful pop-out "BOO!" vocal chirp (sample-accurate!). */
export function playPeekABooCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;

  playSpeciesVocal(bus, profile, {
    startTime: now + 0.08,
    duration: 0.22,
    baseHz: 450,
    pitchCurve: [
      { at: 0, ratio: 1.04 },
      { at: 1, ratio: 0.72 },
    ],
    gain: 0.075,
    attack: 0.025,
    vowelOpenStart: 0.8,
    vowelOpenEnd: 0.68,
    vibratoScale: 0.4,
  });
  playChirpAt(now + 0.82, 1.0, bus, profile);
  playCelestaNote(bus, { freq: 1174.66, startTime: now + 0.84, duration: 0.3, gain: 0.065 });
}

/** Bouncy goofy elastic marimba-boing groove for silly_wiggle! */
export function playSillyWiggleCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [440, 587.33, 493.88, 659.25, 880];
  for (let idx = 0; idx < notes.length; idx++) {
    playMarimbaNote(bus, {
      freq: notes[idx],
      startTime: now + 0.08 + idx * 0.22,
      duration: 0.22,
      gain: 0.105,
      bendFromRatio: idx % 2 === 0 ? 0.86 : 1.16,
    });
  }
}

/** Whimsical storybook harp + celesta "ta-da!" flourish for playful_bow! */
export function playPlayfulBowCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const arpeggio = [
    { t: 0.1, f: 523.25, dur: 0.24 },
    { t: 0.24, f: 659.25, dur: 0.26 },
    { t: 0.4, f: 783.99, dur: 0.32 },
    { t: 1.04, f: 1046.5, dur: 0.46 },
  ];
  for (const n of arpeggio) {
    playHarpPluck(bus, { freq: n.f, startTime: now + n.t, duration: n.dur, gain: 0.092 });
  }
  playCelestaNote(bus, { freq: 1567.98, startTime: now + 1.06, duration: 0.42, gain: 0.065 });
}

/** Playful swirling marimba chase + comical dizzy cartoon boing! */
export function playTailChaseCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const out = routeCueOutput(bus, 0.7);
  const swirl = [392, 466.16, 523.25, 622.25, 698.46, 783.99];
  for (let idx = 0; idx < swirl.length; idx++) {
    playMarimbaNote(bus, {
      freq: swirl[idx],
      startTime: now + 0.16 + idx * 0.13,
      duration: 0.15,
      gain: 0.088,
      bendFromRatio: 0.92,
    });
  }

  // Comical rubbery dizzy stop boing
  const boingT = now + 1.22;
  const boing = c.ctx.createOscillator();
  const vib = c.ctx.createOscillator();
  const vibG = c.ctx.createGain();
  const boingG = c.ctx.createGain();
  boing.type = 'sine';
  boing.frequency.setValueAtTime(320, boingT);
  boing.frequency.exponentialRampToValueAtTime(660, boingT + 0.18);
  vib.type = 'sine';
  vib.frequency.setValueAtTime(22, boingT);
  vibG.gain.setValueAtTime(34, boingT);
  vib.connect(vibG).connect(boing.frequency);
  boingG.gain.setValueAtTime(0.001, boingT);
  boingG.gain.linearRampToValueAtTime(0.115, boingT + 0.018);
  boingG.gain.exponentialRampToValueAtTime(0.001, boingT + 0.26);
  boing.connect(boingG).connect(out);
  boing.start(boingT);
  vib.start(boingT);
  boing.stop(boingT + 0.28);
  vib.stop(boingT + 0.28);
}

/**
 * Lv 6 Dino Sing-Along / Serenade!
 * Every species sings the pentatonic melody in its own biological vocal-tract timbre
 * (puppy voice, avian flute, warm calf horn, or gentle cello) with 3-part Playdate harmony!
 */
export function playDinoSerenadeCue(c: AudioBusContext, harmonyPart: 0 | 1 | 2 = 0): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const baseMelody = [523.25, 587.33, 659.25, 783.99, 659.25, 1046.5];
  const ratio = harmonyPart === 1 ? 1.25 : harmonyPart === 2 ? 0.75 : 1.0;
  const stepSec = 0.27;

  for (let idx = 0; idx < baseMelody.length; idx++) {
    const t = now + idx * stepSec;
    const dur = idx === baseMelody.length - 1 ? 0.58 : 0.25;
    playSpeciesVocal(bus, profile, {
      startTime: t,
      duration: dur,
      baseHz: baseMelody[idx] * ratio,
      pitchCurve: [
        { at: 0, ratio: 0.95 },
        { at: 0.2, ratio: 1.0 },
        { at: 1, ratio: 1.01 },
      ],
      gain: harmonyPart === 0 ? 0.125 : 0.082,
      attack: 0.032,
      vowelOpenStart: 0.96,
      vowelOpenEnd: 1.15,
      vibratoScale: 1.15,
      reverbMul: 1.35,
    });
  }
}

/** Playdate 2.0: Warm pentatonic Slow-Pet Lullaby hum (E7 Slow Light calm bedtime cue!). */
export function playLullabyHumCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [329.63, 392.0, 493.88];
  for (let i = 0; i < notes.length; i++) {
    playCelestaNote(bus, {
      freq: notes[i],
      startTime: now + i * 0.14,
      duration: 0.52,
      gain: 0.055,
    });
  }
}

/** Playdate 2.0: Brachio ↔ Ptero "Sky-High Nose Boop" duet harmonic trill! */
export function playSkyBoopDuetCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playSpeciesVocal(bus, getSpeciesAudioProfile('brachio_baby'), {
    startTime: now,
    duration: 0.42,
    baseHz: 185,
    alreadyScaled: true,
    pitchCurve: [
      { at: 0, ratio: 0.98 },
      { at: 0.5, ratio: 1.24 },
      { at: 1, ratio: 1.12 },
    ],
    gain: 0.11,
    attack: 0.05,
  });
  playSpeciesVocal(bus, getSpeciesAudioProfile('ptero_mini'), {
    startTime: now + 0.08,
    duration: 0.34,
    baseHz: 680,
    alreadyScaled: true,
    pitchCurve: [
      { at: 0, ratio: 0.94 },
      { at: 0.5, ratio: 1.28 },
      { at: 1, ratio: 1.1 },
    ],
    gain: 0.095,
    attack: 0.03,
  });
  playCelestaNote(bus, { freq: 1046.5, startTime: now + 0.14, duration: 0.3, gain: 0.06 });
}
