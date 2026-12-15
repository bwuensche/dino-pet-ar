import { CELEBRATION_SIGNATURES, microJitter, NEUTRAL_SPATIAL_PARAMS } from '../../core/audio/audioDesign.ts';
import {
  playCelestaNote,
  playHarpPluck,
  playKalimbaNote,
  playMarimbaNote,
  playNoiseLayer,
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
import { playChirpAt } from './vocalCues.ts';

// =========================================================================
// Egg Hatching & Arrival
// =========================================================================

/** Hollow ceramic-shell knock + delicate crackle + muffled baby peep rising with hatch progress! */
export function playEggTapCue(c: AudioBusContext, progress: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  const p = Math.max(0, Math.min(1, progress));

  playWoodBlockTap(bus, {
    startTime: now,
    freq: 310 + p * 155,
    gain: 0.18,
    duration: 0.095,
    crispness: 0.55 + p * 0.35,
  });

  playNoiseLayer(bus, 'crackle', {
    startTime: now + 0.015,
    duration: 0.065 + p * 0.05,
    gain: 0.08 + p * 0.09,
    filterType: 'bandpass',
    freqStart: 2400 + p * 900,
    freqEnd: 1600,
    q: 1.8,
    attack: 0.005,
    reverbMul: 0.3,
  });

  const muffledBus = c.getBusWithMuffleCutoff(Math.min(c.activeSpatial.muffleCutoffHz, 1280 + p * 520));
  playSpeciesVocal(muffledBus, profile, {
    startTime: now + 0.065,
    duration: 0.17,
    baseHz: 510 + p * 170,
    pitchCurve: [
      { at: 0, ratio: 0.92 },
      { at: 0.6, ratio: 1.38 },
      { at: 1, ratio: 1.24 },
    ],
    gain: 0.095 + p * 0.03,
    attack: 0.018,
    vowelOpenStart: 0.85,
    vowelOpenEnd: 1.15,
    reverbMul: 0.5,
  });
}

/** Bubbly shell-pop + crisp crackle scatter + storybook harp/celesta arrival + baby's first chirp! */
export function playHatchPopCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.15,
    freqStart: 185,
    freqEnd: 790,
    freqEndAt: 0.11,
    gain: 0.24,
    attack: 0.008,
    reverbMul: 0.9,
  });

  playNoiseLayer(bus, 'crackle', {
    startTime: now,
    duration: 0.18,
    gain: 0.18,
    filterType: 'bandpass',
    freqStart: 2800,
    freqEnd: 1100,
    q: 1.2,
    attack: 0.005,
  });

  for (let idx = 0; idx < CELEBRATION_SIGNATURES.hatchPop.length; idx++) {
    const freq = CELEBRATION_SIGNATURES.hatchPop[idx];
    const t = now + 0.075 + idx * 0.068;
    playHarpPluck(bus, { freq, startTime: t, duration: 0.42, gain: 0.088 });
    if (idx >= 2) {
      playCelestaNote(bus, { freq: freq * 2, startTime: t + 0.012, duration: 0.36, gain: 0.045 });
    }
  }

  // Sample-accurate baby's first hello chirp (zero setTimeout voice-leak!)
  playChirpAt(now + 0.36, 0.96, bus, profile);
}

/** Cute muffled baby peep from inside an unhatched egg inviting toddlers to tap! */
export function playEggWigglePeepCue(c: AudioBusContext, taps = 0): void {
  const now = c.ctx.currentTime;
  const profile = c.profile;
  const muffledBus = c.getBusWithMuffleCutoff(Math.min(c.activeSpatial.muffleCutoffHz, 1050));

  playWoodBlockTap(muffledBus, {
    startTime: now,
    freq: 260 + taps * 35,
    gain: 0.07,
    duration: 0.055,
    crispness: 0.25,
  });

  for (let i = 0; i < 2; i++) {
    playSpeciesVocal(muffledBus, profile, {
      startTime: now + 0.03 + i * 0.115,
      duration: 0.1,
      baseHz: 510 + taps * 42 + i * 38,
      pitchCurve: [
        { at: 0, ratio: 0.94 },
        { at: 0.7, ratio: 1.32 },
        { at: 1, ratio: 1.22 },
      ],
      gain: 0.072,
      attack: 0.015,
      vibratoScale: 0.5,
    });
  }
}

// =========================================================================
// Storybook Menu UI Pops & Photo Shutter
// =========================================================================

/** Crisp mechanical camera shutter double-click + bright flash sparkle! */
export function playPhotoShutterCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus(NEUTRAL_SPATIAL_PARAMS);
  for (let i = 0; i < 2; i++) {
    const t = now + i * 0.052;
    playNoiseLayer(bus, 'white', {
      startTime: t,
      duration: 0.036,
      gain: 0.2,
      filterType: 'highpass',
      freqStart: 2200 + i * 600,
      attack: 0.004,
      reverbMul: 0.3,
    });
    playWoodBlockTap(bus, {
      startTime: t,
      freq: 1150 + i * 260,
      gain: 0.075,
      duration: 0.03,
      crispness: 0.4,
    });
  }
  playCelestaNote(bus, { freq: 1174.66, startTime: now + 0.09, duration: 0.3, gain: 0.082 });
}

/** Soft cozy rosewood-marimba tap pop for kid menu buttons (centered, never harsh!). */
export function playUiPopCue(c: AudioBusContext, pitchScale = 1.0): void {
  if (!c.tryConsumeCooldown('ui')) return;
  const base = 520 * Math.max(0.7, Math.min(1.5, pitchScale)) * microJitter(Math.random(), 0.025);
  playMarimbaNote(c.getBus(NEUTRAL_SPATIAL_PARAMS), {
    freq: base,
    startTime: c.ctx.currentTime,
    duration: 0.095,
    gain: 0.078,
    bendFromRatio: 0.92,
    reverbMul: 0.45,
  });
}

/** Warm ascending two-note harp/marimba bloom when opening a tray, drawer, or modal. */
export function playUiOpenCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus(NEUTRAL_SPATIAL_PARAMS);
  playMarimbaNote(bus, { freq: 440, startTime: now, duration: 0.14, gain: 0.068, reverbMul: 0.55 });
  playHarpPluck(bus, { freq: 659.25, startTime: now + 0.045, duration: 0.22, gain: 0.068, reverbMul: 0.7 });
}

/** Playful sparkling celesta chime when tapping a "Next Surprise!" mystery gift tile. */
export function playUiMysteryShimmerCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus(NEUTRAL_SPATIAL_PARAMS);
  const notes = [587.33, 739.99, 987.77, 1318.51];
  for (let i = 0; i < notes.length; i++) {
    playCelestaNote(bus, { freq: notes[i], startTime: now + i * 0.05, duration: 0.22, gain: 0.062 });
  }
}

/** Sparkling metallic sleigh-bell cluster shake for Winter Santa outfit! */
export function playSleighBellJingleCue(c: AudioBusContext, soft = false): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const bellFreqs = soft ? [2093, 2637, 3136] : [1760, 2093, 2637, 3136, 3951];
  for (let i = 0; i < bellFreqs.length; i++) {
    playCelestaNote(bus, {
      freq: bellFreqs[i] * microJitter(Math.random(), 0.02),
      startTime: now + i * (soft ? 0.03 : 0.038),
      duration: soft ? 0.16 : 0.25,
      gain: soft ? 0.032 : 0.048,
      reverbMul: 1.2,
    });
  }
  playNoiseLayer(bus, 'white', {
    startTime: now,
    duration: soft ? 0.1 : 0.18,
    gain: soft ? 0.022 : 0.042,
    filterType: 'highpass',
    freqStart: 4800,
    q: 1.0,
    attack: 0.015,
  });
}

// =========================================================================
// Cozy Floor Nest Toy-Box & 3D Living Room Easter Eggs
// =========================================================================

/** Cozy velvet harp lullaby triad when patting the nest cushion to tuck in or wake up! */
export function playNestTuckInLullabyCue(c: AudioBusContext, isWake = false): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = isWake ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 587.33, 493.88, 392.0];
  for (let i = 0; i < notes.length; i++) {
    const hz = notes[i];
    const t = now + i * (isWake ? 0.075 : 0.12);
    playHarpPluck(bus, { freq: hz, startTime: t, duration: isWake ? 0.36 : 0.52, gain: 0.088 });
    if (i === notes.length - 1) {
      playCelestaNote(bus, { freq: hz * 2, startTime: t + 0.02, duration: 0.48, gain: 0.042 });
    }
  }
}

/** Soft leafy pink-noise brush + twin twinkling firefly celesta bells when poking Lv 2 Nest Ferns. */
export function playNestFernRustleCue(c: AudioBusContext): void {
  if (!c.tryConsumeCooldown('rustle')) return;
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.19,
    gain: 0.115,
    filterType: 'bandpass',
    freqStart: 1750,
    freqEnd: 1120,
    q: 1.7,
    attack: 0.04,
    reverbMul: 0.6,
  });
  playCelestaNote(bus, { freq: 1174.66, startTime: now + 0.065, duration: 0.26, gain: 0.058 });
  playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.145, duration: 0.3, gain: 0.052 });
}

/** Dewy petal pop + airy harp bloom when poking Lv 4 Nest Blossoms. */
export function playNestBlossomPopCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [659.25, 880.0, 1174.66];
  for (let i = 0; i < notes.length; i++) {
    playHarpPluck(bus, { freq: notes[i], startTime: now + i * 0.048, duration: 0.28, gain: 0.078 });
  }
}

/** Liquid water-droplet plop + shimmering wishing harmonic when splashing Lv 7 Wishing Pond! */
export function playNestPondSplashCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.14,
    freqStart: 380,
    freqEnd: 1020,
    freqEndAt: 0.095,
    gain: 0.12,
    attack: 0.01,
    reverbMul: 1.15,
  });

  playNoiseLayer(bus, 'pink', {
    startTime: now + 0.01,
    duration: 0.14,
    gain: 0.07,
    filterType: 'bandpass',
    freqStart: 1900,
    freqEnd: 740,
    q: 1.5,
    attack: 0.012,
  });
  playCelestaNote(bus, { freq: 1318.51, startTime: now + 0.06, duration: 0.44, gain: 0.072 });
}

/** Ethereal cascading crystal wind-chimes when tapping Lv 8 Starlight Vine Arch & Lanterns! */
export function playNestAuroraChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [783.99, 987.77, 1174.66, 1567.98, 1975.53];
  for (let i = 0; i < notes.length; i++) {
    playCelestaNote(bus, {
      freq: notes[i],
      startTime: now + i * 0.062,
      duration: 0.48,
      gain: 0.062,
      reverbMul: 1.5,
    });
  }
}

/** Magical botanical harp glissando celebrating a sprouting Lv 2–8 Nest Bloom Ceremony! */
export function playNestBloomFanfareCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let i = 0; i < CELEBRATION_SIGNATURES.nestBloom.length; i++) {
    const hz = CELEBRATION_SIGNATURES.nestBloom[i];
    const t = now + i * 0.062;
    playHarpPluck(bus, { freq: hz, startTime: t, duration: 0.46, gain: 0.088 });
    if (i >= 4) {
      playCelestaNote(bus, { freq: hz * 2, startTime: t + 0.012, duration: 0.4, gain: 0.042 });
    }
  }
}

/** Delicate music-box treasure glint when tapping the Keepsake Treasure Nook or Stamp Tablets. */
export function playNestKeepsakeChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [880.0, 1174.66, 1396.91];
  for (let i = 0; i < notes.length; i++) {
    playCelestaNote(bus, { freq: notes[i], startTime: now + i * 0.055, duration: 0.34, gain: 0.072 });
  }
}

/** Crisp brass pull-chain click + warm amber glow chord when toggling the 3D Living Room lamp! */
export function playLampSwitchCue(c: AudioBusContext, lampOn: boolean): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playWoodBlockTap(bus, {
    startTime: now,
    freq: lampOn ? 1420 : 1080,
    gain: 0.11,
    duration: 0.036,
    crispness: 0.55,
  });
  const freqs = lampOn ? [523.25, 659.25] : [587.33, 440.0];
  for (let i = 0; i < freqs.length; i++) {
    playHarpPluck(bus, { freq: freqs[i], startTime: now + 0.025 + i * 0.055, duration: 0.28, gain: 0.058 });
  }
}

/** Airy storybook window breeze swell + gentle pentatonic wind-chime flutter! */
export function playWindowBreezeCue(c: AudioBusContext, winter: boolean): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.72,
    gain: 0.072,
    filterType: 'bandpass',
    freqStart: winter ? 740 : 480,
    freqEnd: winter ? 1380 : 860,
    q: 2.2,
    attack: 0.18,
    reverbMul: 1.25,
  });
  const chimes = winter ? [1046.5, 1318.5, 1568.0] : [783.99, 987.77, 1174.66];
  for (let i = 0; i < chimes.length; i++) {
    playCelestaNote(bus, { freq: chimes[i], startTime: now + 0.07 + i * 0.09, duration: 0.38, gain: 0.048 });
  }
}

/** Warm carved-oak wall clock chime cycling Morning / Golden Hour / Cozy Night! */
export function playRoomClockChimeCue(c: AudioBusContext, modeIndex: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const chords = [
    [523.25, 659.25, 783.99], // Morning: bright C major
    [440.0, 554.37, 659.25], // Golden Hour: warm A major
    [392.0, 493.88, 587.33], // Cozy Night: dreamy G lullaby
  ];
  const notes = chords[((modeIndex % chords.length) + chords.length) % chords.length];
  for (let i = 0; i < notes.length; i++) {
    playKalimbaNote(bus, {
      freq: notes[i],
      startTime: now + i * 0.11,
      duration: 0.42,
      gain: 0.085,
      reverbMul: 1.3,
    });
  }
}

/** Soft cozy fabric puff + plush springy sofa cushion squish! */
export function playCushionSquishCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.185,
    freqStart: 215,
    freqMid: 125,
    freqMidAt: 0.085,
    freqEnd: 255,
    freqEndAt: 0.165,
    gain: 0.085,
    attack: 0.018,
    reverbMul: 0.45,
    tailPad: 0.015,
  });

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.12,
    gain: 0.055,
    filterType: 'lowpass',
    freqStart: 680,
    freqEnd: 280,
    attack: 0.018,
  });
}

/** Crisp woven wicker crackle + hollow wooden toy block clinks! */
export function playBasketRustleCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playNoiseLayer(bus, 'crackle', {
    startTime: now,
    duration: 0.17,
    gain: 0.075,
    filterType: 'bandpass',
    freqStart: 1350,
    freqEnd: 820,
    q: 1.6,
    attack: 0.02,
  });
  playWoodBlockTap(bus, {
    startTime: now + 0.03,
    freq: 640,
    gain: 0.075,
    duration: 0.065,
    crispness: 0.35,
  });
  playWoodBlockTap(bus, {
    startTime: now + 0.095,
    freq: 890,
    gain: 0.068,
    duration: 0.06,
    crispness: 0.35,
  });
}

/** Cozy vintage turntable needle drop & warm vinyl crackle cue! */
export function playRecordNeedleDropCue(c: AudioBusContext, starting: boolean): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playWoodBlockTap(bus, {
    startTime: now,
    freq: starting ? 980 : 720,
    gain: 0.085,
    duration: 0.032,
    crispness: 0.5,
  });
  playNoiseLayer(bus, 'crackle', {
    startTime: now + 0.02,
    duration: 0.22,
    gain: 0.035,
    filterType: 'bandpass',
    freqStart: 2200,
    freqEnd: 1400,
    q: 1.8,
    attack: 0.015,
  });
  const notes = starting ? [523.25, 659.25, 783.99] : [659.25, 523.25];
  for (let i = 0; i < notes.length; i++) {
    playHarpPluck(bus, { freq: notes[i], startTime: now + 0.05 + i * 0.055, duration: 0.28, gain: 0.055 });
  }
}

/** Dreamy shimmering celestial chime when toggling the back-right Starlight Projector Globe! */
export function playStarProjectorToggleCue(c: AudioBusContext, on: boolean): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = on ? [523.25, 659.25, 783.99, 1046.5, 1318.51] : [1046.5, 783.99, 523.25];
  for (let i = 0; i < notes.length; i++) {
    const hz = notes[i];
    playCelestaNote(bus, {
      freq: hz,
      startTime: now + i * 0.068,
      duration: 0.48,
      gain: on ? 0.068 : 0.052,
      reverbMul: 1.45,
    });
    if (on && i % 2 === 0) {
      playHarpPluck(bus, { freq: hz * 0.5, startTime: now + i * 0.068, duration: 0.45, gain: 0.048 });
    }
  }
}

/** Playful storybook 2-note wooden Cuckoo-Birdie chirp ("cuck-oo!") atop the wall clock! */
export function playCuckooChirpCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes: readonly [number, number, number][] = [
    [0.24, 987.77, 0.13], // B5 ("cuck-")
    [0.44, 783.99, 0.2], // G5 ("-oo!")
  ];
  for (const [offset, freq, dur] of notes) {
    playPitchSweepTone(bus, {
      startTime: now + offset,
      duration: dur,
      freqStart: freq * 1.03,
      freqEnd: freq,
      freqEndAt: dur * 0.7,
      gain: 0.088,
      attack: 0.018,
      type: 'triangle',
      reverbMul: 0.95,
    });
  }
}

/** Sparkling storybook stamp-board chime scaling cleanly with today's earned Daily Golden Stamps! */
export function playCorkboardChimeCue(c: AudioBusContext, earnedCount: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 1046.5];
  const count = Math.max(2, Math.min(5, earnedCount));
  for (let i = 0; i < count; i++) {
    playKalimbaNote(bus, {
      freq: pentatonic[i],
      startTime: now + i * 0.075,
      duration: 0.34,
      gain: 0.075,
      reverbMul: 1.25,
    });
    playCelestaNote(bus, {
      freq: pentatonic[i] * 2,
      startTime: now + i * 0.075 + 0.02,
      duration: 0.3,
      gain: 0.036,
      reverbMul: 1.35,
    });
  }
}

/** Crystalline ascending mirror shimmer when tapping or admiring the Storybook Floor Mirror. */
export function playMirrorShimmerCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [880.0, 1174.66, 1567.98, 2093.0];
  for (let i = 0; i < notes.length; i++) {
    playCelestaNote(bus, {
      freq: notes[i],
      startTime: now + i * 0.042,
      duration: 0.34,
      gain: 0.056 - i * 0.006,
      reverbMul: 1.4,
    });
  }
}

/** Playful 4-tap wooden block clatter when knocking down the Wooden Block Tower! */
export function playBlocksTumbleCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const hits = [
    { t: 0.0, hz: 420, g: 0.11 },
    { t: 0.075, hz: 540, g: 0.095 },
    { t: 0.16, hz: 360, g: 0.09 },
    { t: 0.255, hz: 480, g: 0.075 },
    { t: 0.36, hz: 310, g: 0.055 },
  ];
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    playWoodBlockTap(bus, { freq: h.hz, startTime: now + h.t, gain: h.g, duration: 0.065 });
  }
}

/** Ascending cheerful wooden marimba pop-up as tumbled blocks magically spring-stack! */
export function playBlocksRestackCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [392.0, 493.88, 587.33, 783.99];
  for (let i = 0; i < notes.length; i++) {
    const t = now + i * 0.11;
    playMarimbaNote(bus, { freq: notes[i], startTime: t, duration: 0.18, gain: 0.088 });
    playWoodBlockTap(bus, { freq: notes[i] * 1.15, startTime: t + 0.012, gain: 0.05, duration: 0.05 });
  }
  playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.44, duration: 0.35, gain: 0.05 });
}

/** Airy pentatonic bamboo & celesta wind-chime cascade when spinning the Hanging Mobile! */
export function playMobileChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [659.25, 783.99, 987.77, 1318.51, 1567.98];
  for (let i = 0; i < notes.length; i++) {
    const t = now + i * 0.062;
    playKalimbaNote(bus, { freq: notes[i], startTime: t, duration: 0.36, gain: 0.062 });
    playCelestaNote(bus, {
      freq: notes[i] * 2,
      startTime: t + 0.02,
      duration: 0.38,
      gain: 0.032,
      reverbMul: 1.5,
    });
  }
}

const WORLD_CUES = {
  playEggTap: playEggTapCue,
  playHatchPop: playHatchPopCue,
  playEggWigglePeep: playEggWigglePeepCue,
  playPhotoShutter: playPhotoShutterCue,
  playUiPop: playUiPopCue,
  playUiOpen: playUiOpenCue,
  playUiMysteryShimmer: playUiMysteryShimmerCue,
  playSleighBellJingle: playSleighBellJingleCue,
  playNestTuckInLullaby: playNestTuckInLullabyCue,
  playNestFernRustle: playNestFernRustleCue,
  playNestBlossomPop: playNestBlossomPopCue,
  playNestPondSplash: playNestPondSplashCue,
  playNestAuroraChime: playNestAuroraChimeCue,
  playNestBloomFanfare: playNestBloomFanfareCue,
  playNestKeepsakeChime: playNestKeepsakeChimeCue,
  playLampSwitch: playLampSwitchCue,
  playWindowBreeze: playWindowBreezeCue,
  playRoomClockChime: playRoomClockChimeCue,
  playCushionSquish: playCushionSquishCue,
  playBasketRustle: playBasketRustleCue,
  playRecordNeedleDrop: playRecordNeedleDropCue,
  playStarProjectorToggle: playStarProjectorToggleCue,
  playCuckooChirp: playCuckooChirpCue,
  playCorkboardChime: playCorkboardChimeCue,
  playMirrorShimmer: playMirrorShimmerCue,
  playBlocksTumble: playBlocksTumbleCue,
  playBlocksRestack: playBlocksRestackCue,
  playMobileChime: playMobileChimeCue,
} as const;

const WORLD_AUTO_UNLOCK_KEYS: ReadonlySet<keyof typeof WORLD_CUES> = new Set([
  'playUiPop',
  'playUiOpen',
  'playUiMysteryShimmer',
  'playNestTuckInLullaby',
  'playNestFernRustle',
  'playNestBlossomPop',
  'playNestPondSplash',
  'playNestAuroraChime',
  'playNestBloomFanfare',
  'playNestKeepsakeChime',
]);

export type WorldCues = BoundCuePack<typeof WORLD_CUES>;

export function createWorldCues(c: AudioBusContext, canEmit: CueGate): WorldCues {
  return bindCuePack(WORLD_CUES, c, canEmit, WORLD_AUTO_UNLOCK_KEYS);
}
