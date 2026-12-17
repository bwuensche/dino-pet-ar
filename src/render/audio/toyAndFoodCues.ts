import { CELEBRATION_SIGNATURES, microJitter } from '../../core/audio/audioDesign.ts';
import type { TreatType } from '../../core/domain/gimmickTypes.ts';
import {
  playCelestaNote,
  playHarpPluck,
  playKalimbaNote,
  playMarimbaNote,
  playNoiseLayer,
  playPlushBassNote,
  playSpeciesVocal,
  playWoodBlockTap,
} from './audioInstruments.ts';
import {
  type AudioBusContext,
  bindCuePack,
  type BoundCuePack,
  type CueGate,
  playPitchSweepTone,
} from './types.ts';
import { playChirpAt, playGiggleCue } from './vocalCues.ts';
import { playSleighBellJingleCue } from './worldAndUiCues.ts';

// =========================================================================
// Tactile Eating & Treats
// =========================================================================

export function playChompCue(c: AudioBusContext, crunchy = false): void {
  playTreatBiteCue(c, crunchy ? 'biscuit' : 'berry', 1, 2, false);
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playWoodBlockTap(bus, { startTime: now + 0.21, freq: 265, gain: 0.13, duration: 0.075, crispness: 0.35 });
  if (crunchy) {
    playNoiseLayer(bus, 'crackle', {
      startTime: now + 0.21,
      duration: 0.11,
      gain: 0.18,
      filterType: 'bandpass',
      freqStart: 2100,
      freqEnd: 1300,
      q: 1.3,
      attack: 0.005,
    });
  }
}

/**
 * Rich tactile per-bite foley synced to phased eating jaw snaps:
 * juicy berry squish-pop, flaky multi-crackle biscuit, crisp fibrous fern/leaf tear,
 * fiery sizzling pepper snap, or splashy fish chomp!
 */
export function playTreatBiteCue(
  c: AudioBusContext,
  treat: TreatType,
  biteIndex: number,
  totalBites: number,
  slowChew = false,
): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const vp = Math.sqrt(Math.max(0.74, Math.min(1.42, c.profile.pitchMultiplier)));
  const stepPitch =
    (1 + (biteIndex - 1) * 0.075 + (biteIndex >= totalBites ? 0.06 : 0)) * microJitter(Math.random(), 0.04);
  const volScale = slowChew ? 0.78 : 1.0;

  // 1. Jaw-snap body thump / juicy pop + 2. Layered pre-baked noise texture
  switch (treat) {
    case 'berry':
      playPitchSweepTone(bus, {
        startTime: now,
        duration: slowChew ? 0.135 : 0.1,
        freqStart: 240 * stepPitch * vp,
        freqMid: 480 * stepPitch * vp,
        freqMidAt: 0.032,
        freqEnd: 125 * vp,
        freqEndAt: slowChew ? 0.12 : 0.09,
        gain: 0.18 * volScale,
        attack: 0.008,
        type: 'sine',
        reverbMul: 0.45,
      });
      playNoiseLayer(bus, 'pink', {
        startTime: now + 0.008,
        duration: 0.095,
        gain: 0.11 * volScale,
        filterType: 'bandpass',
        freqStart: 1050 * stepPitch,
        freqEnd: 620,
        q: 2.4,
        attack: 0.008,
      });
      break;
    case 'pepper':
      playPitchSweepTone(bus, {
        startTime: now,
        duration: 0.09,
        freqStart: 390 * vp,
        freqEnd: 140,
        freqEndAt: 0.075,
        gain: 0.19,
        attack: 0.006,
        type: 'triangle',
        reverbMul: 0.45,
      });
      playNoiseLayer(bus, 'crackle', {
        startTime: now,
        duration: 0.09,
        gain: 0.17,
        filterType: 'bandpass',
        freqStart: 2900,
        freqEnd: 1800,
        q: 1.8,
        attack: 0.004,
      });
      playNoiseLayer(bus, 'white', {
        startTime: now + 0.04,
        duration: 0.19,
        gain: 0.095,
        filterType: 'highpass',
        freqStart: 3200,
        freqEnd: 1900,
        q: 1.0,
        attack: 0.02,
      });
      break;
    case 'biscuit':
      playPitchSweepTone(bus, {
        startTime: now,
        duration: slowChew ? 0.12 : 0.095,
        freqStart: 240 * stepPitch * vp,
        freqEnd: 86,
        freqEndAt: slowChew ? 0.105 : 0.082,
        gain: 0.165 * volScale,
        attack: 0.006,
        type: 'triangle',
        reverbMul: 0.45,
      });
      playNoiseLayer(bus, 'crackle', {
        startTime: now,
        duration: slowChew ? 0.14 : 0.11,
        gain: 0.22 * volScale,
        filterType: 'bandpass',
        freqStart: 1950 * stepPitch,
        freqEnd: 1200,
        q: 1.3,
        attack: 0.005,
        reverbMul: 0.25,
      });
      playNoiseLayer(bus, 'crackle', {
        startTime: now + 0.042,
        duration: 0.085,
        gain: 0.13 * volScale,
        filterType: 'bandpass',
        freqStart: 2700 * stepPitch,
        freqEnd: 1700,
        q: 1.6,
        attack: 0.005,
        reverbMul: 0.2,
      });
      break;
    case 'fern':
    case 'leaf_branch':
      playPitchSweepTone(bus, {
        startTime: now,
        duration: slowChew ? 0.12 : 0.095,
        freqStart: 240 * stepPitch * vp,
        freqEnd: 86,
        freqEndAt: slowChew ? 0.105 : 0.082,
        gain: 0.165 * volScale,
        attack: 0.006,
        type: 'triangle',
        reverbMul: 0.45,
      });
      playNoiseLayer(bus, 'crackle', {
        startTime: now,
        duration: slowChew ? 0.14 : 0.11,
        gain: 0.17 * volScale,
        filterType: 'bandpass',
        freqStart: 2650 * stepPitch,
        freqEnd: 1650,
        q: 1.8,
        attack: 0.006,
        reverbMul: 0.3,
      });
      playNoiseLayer(bus, 'pink', {
        startTime: now + 0.015,
        duration: 0.12,
        gain: 0.08 * volScale,
        filterType: 'bandpass',
        freqStart: 1450,
        freqEnd: 950,
        q: 1.5,
        attack: 0.01,
      });
      break;
    case 'fish':
      playPitchSweepTone(bus, {
        startTime: now,
        duration: slowChew ? 0.12 : 0.095,
        freqStart: 240 * stepPitch * vp,
        freqEnd: 86,
        freqEndAt: slowChew ? 0.105 : 0.082,
        gain: 0.165 * volScale,
        attack: 0.006,
        type: 'triangle',
        reverbMul: 0.45,
      });
      playNoiseLayer(bus, 'pink', {
        startTime: now,
        duration: 0.105,
        gain: 0.15 * volScale,
        filterType: 'bandpass',
        freqStart: 1550 * stepPitch,
        freqEnd: 880,
        q: 1.6,
        attack: 0.006,
      });
      break;
  }
}

/** Adorable cartoon ascending "glup!" swallow bubble right on chin-up gulp toss. */
export function playGulpCue(c: AudioBusContext, slowChew = false): void {
  const now = c.ctx.currentTime;
  const vp = Math.max(0.76, Math.min(1.36, c.profile.pitchMultiplier));
  const dur = slowChew ? 0.18 : 0.14;

  playPitchSweepTone(c.getBus(), {
    startTime: now,
    duration: dur + 0.02,
    freqStart: 160 * vp,
    freqMid: 430 * vp,
    freqMidAt: dur * 0.62,
    freqEnd: 240 * vp,
    freqEndAt: dur,
    gain: slowChew ? 0.135 : 0.165,
    attack: 0.025,
    reverbMul: 0.5,
    tailPad: 0.01,
  });
}

/** Slower, blissful chewing rhythm on Treat #3 right before the dino's tummy is cozily full! */
export function playSlowChewCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  for (let i = 0; i < 3; i++) {
    playSpeciesVocal(bus, profile, {
      startTime: now + i * 0.25,
      duration: 0.16,
      baseHz: 235 + i * 12,
      pitchCurve: [
        { at: 0, ratio: 1.06 },
        { at: 0.6, ratio: 0.88 },
        { at: 1, ratio: 0.96 },
      ],
      gain: 0.075,
      attack: 0.028,
      vowelOpenStart: 0.68,
      vowelOpenEnd: 0.74,
      vibratoScale: 0.4,
      waveformOverride: 'sine',
    });
  }
}

// =========================================================================
// Fetch Ball, Firefly, Soap Bubbles, Picnic & Gifts
// =========================================================================

/** Springy rubber-ball boing + crisp floor slap! */
export function playBallBounceCue(c: AudioBusContext, intensity = 0.7): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const jitter = microJitter(Math.random(), 0.05);
  const base = (175 + intensity * 115) * jitter;

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.145,
    freqStart: base,
    freqMid: base * 1.72,
    freqMidAt: 0.05,
    freqEnd: base * 0.88,
    freqEndAt: 0.135,
    gain: Math.min(0.21, 0.075 + intensity * 0.13),
    attack: 0.005,
    reverbMul: 0.55,
    tailPad: 0.015,
  });

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.032,
    gain: Math.min(0.11, 0.035 + intensity * 0.065),
    filterType: 'bandpass',
    freqStart: 1150,
    freqEnd: 520,
    q: 1.4,
    attack: 0.004,
    reverbMul: 0.25,
  });
}

/** Playful catch yip when grabbing a fetch ball! */
export function playBallCatchYipCue(c: AudioBusContext): void {
  playSpeciesVocal(c.getBus(), c.profile, {
    startTime: c.ctx.currentTime,
    duration: 0.12,
    baseHz: 490,
    pitchCurve: [
      { at: 0, ratio: 0.94 },
      { at: 1, ratio: 1.56 },
    ],
    gain: 0.11,
    attack: 0.012,
    vowelOpenStart: 0.95,
    vowelOpenEnd: 1.25,
    vibratoScale: 0.4,
  });
}

/** Soft double-bounce plush plop when dropping the fetch ball at your feet! */
export function playBallDropPlopCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const offsets = [0, 0.085];
  for (let idx = 0; idx < offsets.length; idx++) {
    playPitchSweepTone(bus, {
      startTime: now + offsets[idx],
      duration: 0.095,
      freqStart: idx === 0 ? 275 : 310,
      freqEnd: idx === 0 ? 135 : 185,
      freqEndAt: 0.08,
      gain: idx === 0 ? 0.095 : 0.048,
      attack: 0.007,
      reverbMul: 0.45,
      tailPad: 0.015,
    });
  }
}

/** Soft playful air whoosh when tossing a ball, ring, melon, or treat! */
export function playThrowWhooshCue(c: AudioBusContext): void {
  playNoiseLayer(c.getBus(), 'pink', {
    startTime: c.ctx.currentTime,
    duration: 0.15,
    gain: 0.11,
    filterType: 'bandpass',
    freqStart: 380,
    freqEnd: 1550,
    q: 1.5,
    attack: 0.032,
    reverbMul: 0.5,
  });
}

/** Twinkling magical celesta firefly chime! */
export function playFireflyChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const scale = CELEBRATION_SIGNATURES.pentatonicC5;
  const hz = scale[Math.floor(Math.random() * scale.length)] * 1.5;
  playCelestaNote(bus, { freq: hz, startTime: now, duration: 0.3, gain: 0.068, reverbMul: 1.3 });
  playCelestaNote(bus, {
    freq: hz * 1.25,
    startTime: now + 0.045,
    duration: 0.24,
    gain: 0.042,
    reverbMul: 1.3,
  });
}

/** Crisp wet watery "bloop-pop!" climbing a joyful pentatonic scale on combo streaks! */
export function playBubblePopCue(
  c: AudioBusContext,
  sizeTier: 'small' | 'medium' | 'giant' = 'medium',
  streak = 1,
): void {
  if (!c.tryConsumeCooldown('bubble')) return;

  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const scale = CELEBRATION_SIGNATURES.pentatonicC5;
  const scaleHz = scale[Math.max(0, Math.min(scale.length - 1, streak - 1))];
  const tierMul = sizeTier === 'giant' ? 0.64 : sizeTier === 'small' ? 1.24 : 0.92;
  const f0 = scaleHz * tierMul * microJitter(Math.random(), 0.035);

  playPitchSweepTone(bus, {
    startTime: now,
    duration: sizeTier === 'giant' ? 0.12 : 0.088,
    freqStart: f0 * 0.62,
    freqEnd: f0 * 2.08,
    freqEndAt: sizeTier === 'giant' ? 0.08 : 0.058,
    gain: sizeTier === 'giant' ? 0.19 : 0.16,
    attack: 0.008,
    reverbMul: 0.75,
    tailPad: 0.015,
  });

  playNoiseLayer(bus, 'white', {
    startTime: now,
    duration: 0.026,
    gain: 0.065,
    filterType: 'bandpass',
    freqStart: Math.min(4400, f0 * 3.2),
    q: 2.2,
    attack: 0.004,
    reverbMul: 0.4,
  });

  if (streak >= 3) {
    playCelestaNote(bus, { freq: scaleHz * 1.5, startTime: now + 0.015, duration: 0.22, gain: 0.05 });
  }
}

/** Airy soapy fizz + sparkling celesta droplets when blowing bubbles! */
export function playBubbleBlowCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.16,
    gain: 0.055,
    filterType: 'bandpass',
    freqStart: 1400,
    freqEnd: 2600,
    q: 2.2,
    attack: 0.025,
  });
  const notes = [587.33, 783.99, 1046.5];
  for (let idx = 0; idx < notes.length; idx++) {
    playCelestaNote(bus, { freq: notes[idx], startTime: now + idx * 0.042, duration: 0.16, gain: 0.058 });
  }
}

/** Soft sparkly rising bubble-wand shimmer during continuous manipulation! */
export function playBubbleWandShimmerCue(c: AudioBusContext): void {
  if (!c.tryConsumeCooldown('bubble')) return;
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const scale = CELEBRATION_SIGNATURES.pentatonicC5;
  const hz = scale[Math.floor(Math.random() * scale.length)];
  playCelestaNote(bus, { freq: hz * 1.25, startTime: now, duration: 0.16, gain: 0.048 });
}

/** Lv 7 Musical Rainbow Fetch Ball rosewood marimba + celesta sparkle bounce! */
export function playRainbowBallChimeCue(c: AudioBusContext, noteIndex: number, intensity = 0.8): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const scale = CELEBRATION_SIGNATURES.pentatonicC5;
  const hz = scale[Math.abs(noteIndex) % scale.length];
  const amp = Math.max(0.05, Math.min(0.15, intensity * 0.14));

  playMarimbaNote(bus, { freq: hz, startTime: now, duration: 0.36, gain: amp, reverbMul: 1.1 });
  playCelestaNote(bus, {
    freq: hz * 2,
    startTime: now + 0.01,
    duration: 0.24,
    gain: amp * 0.34,
    reverbMul: 1.25,
  });
}

/** Bright ascending marimba cascade when tossing a Playdate Picnic Snack Scatter! */
export function playPicnicScatterCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [523.25, 659.25, 783.99, 1046.5];
  for (let idx = 0; idx < notes.length; idx++) {
    playMarimbaNote(bus, {
      freq: notes[idx],
      startTime: now + idx * 0.054,
      duration: 0.22,
      gain: 0.1,
      bendFromRatio: 0.95,
    });
  }
}

/** Warm twinkling celesta+harp fanfare for Lv 7+ Welcome-Home Gift Drop! */
export function playWelcomeGiftDropCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [587.33, 783.99, 987.77, 1174.66];
  for (let i = 0; i < notes.length; i++) {
    playHarpPluck(bus, { freq: notes[i], startTime: now + i * 0.072, duration: 0.38, gain: 0.095 });
  }
  playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.25, duration: 0.42, gain: 0.068 });
}

/** Playdate 2.0: Ascending pentatonic marimba bounce chime for Dino Pass-Around Fetch combos! */
export function playPassBounceChimeCue(c: AudioBusContext, comboStep: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
  const idx = Math.max(0, Math.min(pentatonic.length - 1, comboStep - 1));
  const root = pentatonic[idx];
  playKalimbaNote(bus, { freq: root, startTime: now, duration: 0.24, gain: 0.12 });
  playCelestaNote(bus, { freq: root * 1.5, startTime: now + 0.055, duration: 0.26, gain: 0.065 });
}

// =========================================================================
// Winter Snowball Fight & Build-a-Snowman
// =========================================================================

/** Soft powdery snow POOF impact (pink+crackle snow puff + plush low thump!). */
export function playSnowPoofCue(c: AudioBusContext, big = false): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: big ? 0.29 : 0.18,
    gain: big ? 0.22 : 0.15,
    filterType: 'bandpass',
    freqStart: big ? 1650 : 2100,
    freqEnd: 380,
    q: 1.15,
    attack: 0.014,
  });
  playNoiseLayer(bus, 'crackle', {
    startTime: now,
    duration: big ? 0.18 : 0.1,
    gain: big ? 0.11 : 0.07,
    filterType: 'bandpass',
    freqStart: 2800,
    freqEnd: 1400,
    q: 1.6,
    attack: 0.008,
  });

  playPitchSweepTone(bus, {
    startTime: now,
    duration: big ? 0.16 : 0.095,
    freqStart: big ? 150 : 190,
    freqEnd: 56,
    freqEndAt: big ? 0.14 : 0.085,
    gain: big ? 0.17 : 0.105,
    attack: 0.007,
    reverbMul: 0.7,
  });
}

/** Authentic crisp packing-snow crunch as Triceratops rolls a growing giant snowball! */
export function playSnowCrunchRollCue(c: AudioBusContext): void {
  playNoiseLayer(c.getBus(), 'crackle', {
    startTime: c.ctx.currentTime,
    duration: 0.11,
    gain: 0.095,
    filterType: 'bandpass',
    freqStart: 2700 * microJitter(Math.random(), 0.08),
    freqEnd: 1650,
    q: 1.4,
    attack: 0.015,
    reverbMul: 0.3,
  });
}

/** Hilarious cartoon brain-freeze rapid chattering-teeth clicks + shivering vocal trill! */
export function playBrainFreezeShiverCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playSpeciesVocal(bus, c.profile, {
    startTime: now,
    duration: 0.54,
    baseHz: 480,
    pitchCurve: [
      { at: 0, ratio: 0.96 },
      { at: 1, ratio: 1.44 },
    ],
    gain: 0.12,
    attack: 0.04,
    vowelOpenStart: 1.1,
    vowelOpenEnd: 1.35,
    vibratoScale: 3.4,
  });

  for (let i = 0; i < 6; i++) {
    playWoodBlockTap(bus, {
      startTime: now + 0.05 + i * 0.072,
      freq: 1450 + (i % 2) * 240,
      gain: 0.055,
      duration: 0.028,
      crispness: 0.45,
    });
  }
}

/** Playful cartoon FWIP! whoosh when a dino kicks, flings, or drops a snowball back! */
export function playSnowFlingCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.16,
    freqStart: 240,
    freqEnd: 860,
    freqEndAt: 0.14,
    gain: 0.115,
    attack: 0.02,
    reverbMul: 0.55,
  });

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.13,
    gain: 0.075,
    filterType: 'bandpass',
    freqStart: 620,
    freqEnd: 2100,
    q: 1.8,
    attack: 0.02,
  });
}

/** Magical winter celesta + harp chime as snowballs stack into a Mini AR Snowman! */
export function playSnowmanBuildChimeCue(c: AudioBusContext, stage: 1 | 2 | 3): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  let chord: readonly number[];
  switch (stage) {
    case 1:
      chord = [587.33, 880];
      break;
    case 2:
      chord = [659.25, 880, 1174.66];
      break;
    case 3:
      chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      break;
  }
  for (let i = 0; i < chord.length; i++) {
    playCelestaNote(bus, { freq: chord[i], startTime: now + i * 0.058, duration: 0.36, gain: 0.09 });
  }
  if (stage === 3) {
    playSleighBellJingleCue(c, true);
  }
}

/** Epic powdery snow burst + sleigh-bell cascade + joyful species giggle on Snowman Smash! */
export function playSnowmanSmashCue(c: AudioBusContext): void {
  playSnowPoofCue(c, true);
  playSleighBellJingleCue(c, false);
  playGiggleCue(c);
}

// =========================================================================
// Dino Tug-of-War Rope
// =========================================================================

/** Playful Baby T-Rex jaw-clamp onto the Tug-of-War Rope! */
export function playTugBiteCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playWoodBlockTap(bus, { startTime: now, freq: 310, gain: 0.12, duration: 0.055, crispness: 0.25 });
  playSpeciesVocal(bus, c.profile, {
    startTime: now + 0.02,
    duration: 0.22,
    baseHz: 255,
    pitchCurve: [
      { at: 0, ratio: 0.88 },
      { at: 0.45, ratio: 1.24 },
      { at: 1, ratio: 0.96 },
    ],
    gain: 0.11,
    attack: 0.015,
    vowelOpenStart: 0.72,
    vowelOpenEnd: 0.58,
    vibratoScale: 1.2,
  });
}

/** Cozy muffled puppy tug-growl + taut braided rope creak scaled by live tension! */
export function playTugGrowlCreakCue(c: AudioBusContext, tension01: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const t = Math.max(0, Math.min(1, tension01));

  playSpeciesVocal(bus, c.profile, {
    startTime: now,
    duration: 0.26 + t * 0.12,
    baseHz: 185 + t * 55,
    pitchCurve: [
      { at: 0, ratio: 0.92 },
      { at: 0.35, ratio: 1.14 },
      { at: 0.7, ratio: 0.95 },
      { at: 1, ratio: 1.06 },
    ],
    gain: 0.085 + t * 0.045,
    attack: 0.025,
    vowelOpenStart: 0.45,
    vowelOpenEnd: 0.55,
    vibratoScale: 1.75,
  });

  playNoiseLayer(bus, 'crackle', {
    startTime: now + 0.03,
    duration: 0.14 + t * 0.08,
    gain: 0.035 + t * 0.035,
    filterType: 'bandpass',
    freqStart: 420 + t * 320,
    freqEnd: 680 + t * 440,
    q: 3.4,
    attack: 0.02,
    reverbMul: 0.4,
  });
}

/** Elastic cartoon rubbery BOING + sparkle chime when player tugs the rope free! */
export function playTugPopBoingCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playMarimbaNote(bus, {
    freq: 293.66,
    startTime: now,
    duration: 0.34,
    gain: 0.145,
    bendFromRatio: 0.62,
  });
  playMarimbaNote(bus, {
    freq: 587.33,
    startTime: now + 0.055,
    duration: 0.28,
    gain: 0.125,
    bendFromRatio: 0.82,
  });
  playCelestaNote(bus, { freq: 1046.5, startTime: now + 0.08, duration: 0.36, gain: 0.085 });
  playCelestaNote(bus, { freq: 1318.51, startTime: now + 0.15, duration: 0.38, gain: 0.075 });
  playChirpAt(now + 0.12, 0.96, bus, c.profile);
}

/** Hilarious soft cushioned rump-plop + delighted baby giggle when Rex tumbles backward! */
export function playTugTumblePlopCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playPlushBassNote(bus, { freq: 110, startTime: now, duration: 0.24, gain: 0.16 });
  playMarimbaNote(bus, {
    freq: 220,
    startTime: now + 0.02,
    duration: 0.22,
    gain: 0.11,
    bendFromRatio: 1.38,
  });
  playChirpAt(now + 0.18, 0.95, bus, c.profile);
  playCelestaNote(bus, { freq: 880, startTime: now + 0.24, duration: 0.28, gain: 0.07 });
  playCelestaNote(bus, { freq: 1174.66, startTime: now + 0.33, duration: 0.3, gain: 0.075 });
}

/** Hilarious rubber-ducky dual-formant squeak for the Squeaky Duck basket toy! */
export function playRubberDuckSqueakCue(c: AudioBusContext, pitchSeed = 1.0): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const p = Math.max(0.82, Math.min(1.26, pitchSeed));

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.145,
    freqStart: 920 * p,
    freqMid: 1580 * p,
    freqMidAt: 0.048,
    freqEnd: 1080 * p,
    freqEndAt: 0.135,
    gain: 0.16,
    attack: 0.008,
    type: 'triangle',
    reverbMul: 0.4,
  });
  playPitchSweepTone(bus, {
    startTime: now + 0.01,
    duration: 0.12,
    freqStart: 1840 * p,
    freqMid: 2680 * p,
    freqMidAt: 0.045,
    freqEnd: 1750 * p,
    freqEndAt: 0.11,
    gain: 0.08,
    attack: 0.006,
    type: 'sine',
    reverbMul: 0.35,
  });
}

/** Soft rubbery Keepy-Uppy Balloon boing + pentatonic streak celebration shimmer! */
export function playBalloonBoingCue(c: AudioBusContext, streak = 1, celebrate = false): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
  const baseF = 240 + Math.min(7, Math.max(0, streak - 1)) * 28;

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.18,
    freqStart: baseF * 0.72,
    freqMid: baseF * 1.42,
    freqMidAt: 0.055,
    freqEnd: baseF * 1.08,
    freqEndAt: 0.165,
    gain: 0.17,
    attack: 0.007,
    type: 'sine',
    reverbMul: 0.5,
  });
  const noteFreq = pentatonic[(Math.max(1, streak) - 1) % pentatonic.length];
  playKalimbaNote(bus, { freq: noteFreq, startTime: now + 0.02, duration: 0.28, gain: 0.095 });

  if (celebrate) {
    playCelestaNote(bus, { freq: 783.99, startTime: now + 0.06, duration: 0.34, gain: 0.09 });
    playCelestaNote(bus, { freq: 1046.5, startTime: now + 0.14, duration: 0.38, gain: 0.095 });
    playCelestaNote(bus, { freq: 1318.51, startTime: now + 0.22, duration: 0.44, gain: 0.1 });
  }
}

/** Classic cheerful 6-note escalating music-box crank note for Musical Jack-in-the-Box! */
export function playJackBoxWindNoteCue(c: AudioBusContext, noteIndex: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const melody = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77];
  const freq = melody[Math.max(0, noteIndex) % melody.length];
  playCelestaNote(bus, { freq, startTime: now, duration: 0.28, gain: 0.115 });
  playWoodBlockTap(bus, {
    startTime: now,
    freq: 380 + noteIndex * 35,
    gain: 0.065,
    duration: 0.04,
    crispness: 0.5,
  });
}

/** Springy cartoon BOING + sparkling fanfare when the Jack-in-the-Box puppet pops out! */
export function playJackBoxPopCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.34,
    freqStart: 195,
    freqMid: 840,
    freqMidAt: 0.09,
    freqEnd: 460,
    freqEndAt: 0.32,
    gain: 0.2,
    attack: 0.006,
    type: 'triangle',
    reverbMul: 0.6,
  });
  playCelestaNote(bus, { freq: 1046.5, startTime: now + 0.06, duration: 0.36, gain: 0.105 });
  playCelestaNote(bus, { freq: 1318.51, startTime: now + 0.13, duration: 0.4, gain: 0.095 });
  playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.2, duration: 0.45, gain: 0.09 });
}

/** Warm cozy felt-harp heart chime when a dino cuddles or delivers the Snuggle Plushie! */
export function playPlushieCuddleChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playHarpPluck(bus, { freq: 523.25, startTime: now, duration: 0.46, gain: 0.095 });
  playHarpPluck(bus, { freq: 659.25, startTime: now + 0.09, duration: 0.5, gain: 0.095 });
  playHarpPluck(bus, { freq: 783.99, startTime: now + 0.18, duration: 0.56, gain: 0.1 });
}

const TOY_CUES = {
  playChomp: playChompCue,
  playTreatBite: playTreatBiteCue,
  playGulp: playGulpCue,
  playSlowChew: playSlowChewCue,
  playBallBounce: playBallBounceCue,
  playBallCatchYip: playBallCatchYipCue,
  playBallDropPlop: playBallDropPlopCue,
  playThrowWhoosh: playThrowWhooshCue,
  playFireflyChime: playFireflyChimeCue,
  playBubblePop: playBubblePopCue,
  playBubbleBlow: playBubbleBlowCue,
  playBubbleWandShimmer: playBubbleWandShimmerCue,
  playSnowPoof: playSnowPoofCue,
  playSnowCrunchRoll: playSnowCrunchRollCue,
  playBrainFreezeShiver: playBrainFreezeShiverCue,
  playSnowFling: playSnowFlingCue,
  playSnowmanBuildChime: playSnowmanBuildChimeCue,
  playSnowmanSmash: playSnowmanSmashCue,
  playRainbowBallChime: playRainbowBallChimeCue,
  playPicnicScatter: playPicnicScatterCue,
  playWelcomeGiftDrop: playWelcomeGiftDropCue,
  playPassBounceChime: playPassBounceChimeCue,
  playTugBite: playTugBiteCue,
  playTugGrowlCreak: playTugGrowlCreakCue,
  playTugPopBoing: playTugPopBoingCue,
  playTugTumblePlop: playTugTumblePlopCue,
  playRubberDuckSqueak: playRubberDuckSqueakCue,
  playBalloonBoing: playBalloonBoingCue,
  playJackBoxWindNote: playJackBoxWindNoteCue,
  playJackBoxPop: playJackBoxPopCue,
  playPlushieCuddleChime: playPlushieCuddleChimeCue,
} as const;

export type ToyCues = BoundCuePack<typeof TOY_CUES>;

export function createToyCues(c: AudioBusContext, canEmit: CueGate): ToyCues {
  return bindCuePack(TOY_CUES, c, canEmit);
}
