import { getSpeciesAudioProfile, microJitter } from '../../core/audio/audioDesign.ts';
import {
  playCelestaNote,
  playHarpPluck,
  playKalimbaNote,
  playMarimbaNote,
  playNoiseLayer,
  playSpeciesVocal,
  playWoodBlockTap,
  routeCueOutput,
} from './audioInstruments.ts';
import {
  type AudioBusContext,
  bindCuePack,
  type BoundCuePack,
  type CueGate,
  playPitchSweepTone,
} from './types.ts';

// =========================================================================
// Pterodactyl Aerial & Falconry Cues
// =========================================================================

/** Realistic soft leathery aerodynamic wingbeat whoosh + low air-vortex thump! */
export function playWingFlapCue(c: AudioBusContext, intensity = 0.7): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const jitter = microJitter(Math.random(), 0.06);

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.15,
    freqStart: (115 + intensity * 40) * jitter,
    freqEnd: 52,
    freqEndAt: 0.13,
    gain: Math.min(0.11, 0.04 + intensity * 0.065),
    attack: 0.03,
    reverbMul: 0.65,
    tailPad: 0.01,
  });

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.22,
    gain: Math.min(0.2, 0.075 + intensity * 0.11),
    filterType: 'bandpass',
    freqStart: (380 + intensity * 190) * jitter,
    freqEnd: 130,
    q: 1.45,
    attack: 0.045,
    reverbMul: 0.65,
  });
}

/** Crisp hollow beak clack + watery droplet splash + silvery celesta sparkle! */
export function playFishCatchSnapCue(c: AudioBusContext, heroicDive = false): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playWoodBlockTap(bus, {
    startTime: now,
    freq: heroicDive ? 700 : 640,
    gain: heroicDive ? 0.23 : 0.2,
    duration: 0.06,
    crispness: 0.72,
  });
  playNoiseLayer(bus, 'pink', {
    startTime: now + 0.015,
    duration: heroicDive ? 0.17 : 0.14,
    gain: heroicDive ? 0.145 : 0.12,
    filterType: 'bandpass',
    freqStart: heroicDive ? 2500 : 2200,
    freqEnd: 760,
    q: 1.4,
    attack: 0.008,
  });
  const notes = heroicDive ? [880, 1174.66, 1567.98, 2093.0] : [880, 1174.66, 1567.98];
  for (let idx = 0; idx < notes.length; idx++) {
    playCelestaNote(bus, {
      freq: notes[idx],
      startTime: now + 0.03 + idx * 0.044,
      duration: 0.26,
      gain: 0.088,
    });
  }
}

/** Silky peregrine-falcon stoop air-rush whoosh as ptero tucks its wings into a dive! */
export function playFishDiveWhooshCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.34,
    gain: 0.135,
    filterType: 'bandpass',
    freqStart: 1450,
    freqEnd: 520,
    q: 2.2,
    attack: 0.045,
    reverbMul: 0.65,
  });
  playPitchSweepTone(bus, {
    startTime: now + 0.01,
    duration: 0.28,
    freqStart: 640,
    freqEnd: 310,
    freqEndAt: 0.26,
    gain: 0.048,
    attack: 0.03,
    type: 'sine',
    reverbMul: 0.55,
  });
}

/** Swirling dual-band rising air-current whoosh + airy flute glide! */
export function playThermalWhooshCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.44,
    gain: 0.15,
    filterType: 'bandpass',
    freqStart: 240,
    freqEnd: 1120,
    q: 2.6,
    attack: 0.11,
    reverbMul: 1.1,
  });

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.38,
    freqStart: 392,
    freqEnd: 784,
    freqEndAt: 0.34,
    gain: 0.07,
    attack: 0.09,
    reverbMul: 1.15,
  });
}

/** Joyful soaring syrinx trill + circular wind-whip for 360° barrel roll! */
export function playBarrelRollTrillCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.32,
    gain: 0.1,
    filterType: 'bandpass',
    freqStart: 540,
    freqEnd: 1650,
    q: 2.2,
    attack: 0.06,
  });
  const notes = [659.25, 880, 1108.73, 1318.51];
  for (let idx = 0; idx < notes.length; idx++) {
    playHarpPluck(bus, { freq: notes[idx], startTime: now + idx * 0.062, duration: 0.24, gain: 0.092 });
  }
}

/** Realistic layered fleshy double-palm hand clap for Falconry Clap Recall! */
export function playClapSoundCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let i = 0; i < 3; i++) {
    playNoiseLayer(bus, 'white', {
      startTime: now + i * 0.011,
      duration: 0.065 + i * 0.015,
      gain: i === 2 ? 0.18 : 0.14,
      filterType: 'bandpass',
      freqStart: 1250 + i * 320,
      freqEnd: 880,
      q: 1.35,
      attack: 0.004,
      reverbMul: 0.75,
    });
  }
}

/** Eager answering falconry raptor shriek when recalled by a clap! */
export function playClapRecallShriekCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime + 0.05;
  playSpeciesVocal(c.getBus(), c.profile, {
    startTime: now,
    duration: 0.44,
    baseHz: 680,
    pitchCurve: [
      { at: 0, ratio: 0.96 },
      { at: 0.2, ratio: 1.62 },
      { at: 0.5, ratio: 1.12 },
      { at: 0.7, ratio: 1.48 },
      { at: 1, ratio: 0.86 },
    ],
    gain: 0.145,
    attack: 0.024,
    vowelOpenStart: 1.0,
    vowelOpenEnd: 1.34,
    vibratoScale: 1.6,
    reverbMul: 1.25,
  });
}

/** Ascending wind-ring whoosh + crystalline combo harp/celesta chord when threading a Sky Hoop! */
export function playHoopWhooshChimeCue(c: AudioBusContext, combo = 1): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const semiBoost = Math.pow(2, Math.min(8, (combo - 1) * 2) / 12);

  playNoiseLayer(bus, 'pink', {
    startTime: now,
    duration: 0.22,
    gain: 0.13,
    filterType: 'bandpass',
    freqStart: 620,
    freqEnd: 1680,
    q: 2.0,
    attack: 0.03,
  });

  const notes = [587.33 * semiBoost, 880 * semiBoost, 1174.66 * semiBoost];
  for (let idx = 0; idx < notes.length; idx++) {
    playCelestaNote(bus, { freq: notes[idx], startTime: now + idx * 0.052, duration: 0.3, gain: 0.095 });
  }
}

/** Crystalline faceted amber-gem glint chime! */
export function playTreasureGlintCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playCelestaNote(bus, { freq: 1046.5, startTime: now, duration: 0.24, gain: 0.088 });
  playCelestaNote(bus, { freq: 1318.51, startTime: now + 0.055, duration: 0.3, gain: 0.092 });
}

/** Warm rewarding harp+celesta gift-delivery fanfare for Shiny Amber delivery! */
export function playTreasureDeliverChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [659.25, 783.99, 1046.5, 1318.51];
  for (let idx = 0; idx < notes.length; idx++) {
    playHarpPluck(bus, { freq: notes[idx], startTime: now + idx * 0.062, duration: 0.36, gain: 0.095 });
  }
  playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.22, duration: 0.36, gain: 0.065 });
}

/** Soft silky affectionate avian preening trill + gentle feather brush! */
export function playAvianPreenTrillCue(c: AudioBusContext, zone: 'crest' | 'wing'): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playSpeciesVocal(bus, c.profile, {
    startTime: now,
    duration: 0.48,
    baseHz: zone === 'crest' ? 280 : 230,
    alreadyScaled: true,
    pitchCurve: [
      { at: 0, ratio: 1.0 },
      { at: 0.45, ratio: 1.24 },
      { at: 1, ratio: 0.94 },
    ],
    gain: 0.11,
    attack: 0.055,
    vowelOpenStart: 0.82,
    vowelOpenEnd: 0.98,
    vibratoScale: 2.6,
    waveformOverride: 'sine',
  });

  playNoiseLayer(bus, 'pink', {
    startTime: now + 0.04,
    duration: 0.22,
    gain: 0.036,
    filterType: 'bandpass',
    freqStart: 2100,
    freqEnd: 1300,
    q: 1.6,
    attack: 0.04,
  });
}

/** Crisp triple wing-claw grip-click + soft wing settle on vertical wall cling! */
export function playWallClawClingCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let i = 0; i < 3; i++) {
    playWoodBlockTap(bus, {
      startTime: now + i * 0.036,
      freq: 1220 + i * 180,
      gain: 0.095,
      duration: 0.036,
      crispness: 0.55,
    });
  }
  playWingFlapCue(c, 0.5);
}

/** Soft wooden-shelf talon touchdown + proud perched trill! */
export function playHighRoostLandCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playWoodBlockTap(bus, { startTime: now, freq: 210, gain: 0.12, duration: 0.075, crispness: 0.35 });
  playWoodBlockTap(bus, { startTime: now + 0.04, freq: 340, gain: 0.065, duration: 0.05, crispness: 0.3 });
}

/** Gentle feathered touchdown + proud affectionate avian greeting trill on hand perch! */
export function playHandPerchTouchdownCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  playWingFlapCue(c, 0.32);

  const notes = [580, 760];
  for (let i = 0; i < notes.length; i++) {
    playSpeciesVocal(bus, profile, {
      startTime: now + 0.065 + i * 0.075,
      duration: 0.12,
      baseHz: notes[i],
      pitchCurve: [
        { at: 0, ratio: 0.96 },
        { at: 1, ratio: 1.18 },
      ],
      gain: 0.09,
      attack: 0.015,
      vibratoScale: 1.2,
    });
  }
}

// =========================================================================
// Triceratops Signature Gimmicks
// =========================================================================

/** Playful double hoof-scrape & comical nasal calf-snort before Play-Spar charge! */
export function playSparPawScrapeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const profile = c.profile;
  for (let i = 0; i < 2; i++) {
    const t = now + i * 0.24;
    playNoiseLayer(bus, 'crackle', {
      startTime: t,
      duration: 0.14,
      gain: 0.145,
      filterType: 'bandpass',
      freqStart: 560 + i * 120,
      freqEnd: 340,
      q: 1.6,
      attack: 0.025,
    });
    playSpeciesVocal(bus, profile, {
      startTime: t + 0.02,
      duration: 0.14,
      baseHz: 185 + i * 24,
      pitchCurve: [
        { at: 0, ratio: 1.08 },
        { at: 1, ratio: 0.74 },
      ],
      gain: 0.115,
      attack: 0.02,
      vowelOpenStart: 0.78,
      vowelOpenEnd: 0.96,
      breathScale: 2.0,
    });
  }
}

/** Comedic cushioned palm-boop thump + springy recoil boing! */
export function playSparBoopCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.13,
    freqStart: 235,
    freqEnd: 86,
    freqEndAt: 0.11,
    gain: 0.22,
    attack: 0.006,
    reverbMul: 0.7,
    tailPad: 0.01,
  });

  playPitchSweepTone(bus, {
    startTime: now + 0.055,
    duration: 0.185,
    freqStart: 260,
    freqEnd: 540,
    freqEndAt: 0.125,
    gain: 0.11,
    attack: 0.02,
    type: 'triangle',
    reverbMul: 0.7,
  });
}

/** Heavy hollow ripe-melon thump when Triceratops bowls the Prehistoric Melon! */
export function playMelonRollNudgeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playWoodBlockTap(bus, { startTime: now, freq: 185, gain: 0.22, duration: 0.13, crispness: 0.2 });
  playNoiseLayer(bus, 'brown', {
    startTime: now,
    duration: 0.12,
    gain: 0.12,
    filterType: 'lowpass',
    freqStart: 420,
    freqEnd: 160,
    q: 1.0,
    attack: 0.006,
  });
}

/** Authentic cascading hollow wooden bowling blocks + cheerful strike marimba/celesta chord! */
export function playBowlingBlocksClatterCue(c: AudioBusContext, pinsKnocked: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const count = Math.max(1, Math.min(3, pinsKnocked));
  for (let i = 0; i < count; i++) {
    const t = now + i * 0.058;
    playWoodBlockTap(bus, {
      startTime: t,
      freq: (580 + i * 145) * microJitter(Math.random(), 0.05),
      gain: 0.18,
      duration: 0.09,
      crispness: 0.5,
    });
    playWoodBlockTap(bus, {
      startTime: t + 0.095,
      freq: 460 + i * 120,
      gain: 0.085,
      duration: 0.065,
      crispness: 0.3,
    });
  }
  if (count >= 3) {
    const strikeNotes = [523.25, 659.25, 783.99, 1046.5];
    for (let idx = 0; idx < strikeNotes.length; idx++) {
      playMarimbaNote(bus, {
        freq: strikeNotes[idx],
        startTime: now + 0.14 + idx * 0.055,
        duration: 0.32,
        gain: 0.115,
      });
    }
    playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.34, duration: 0.4, gain: 0.075 });
  }
}

/** Deep warm bassy Triceratops chest purr-rumble + soft frill-scratch rustle! */
export function playFrillPurrRumbleCue(c: AudioBusContext, zone: 'frill' | 'horns'): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const out = routeCueOutput(bus, 0.7);

  const carrier = c.ctx.createOscillator();
  const lfo = c.ctx.createOscillator();
  const lfoGain = c.ctx.createGain();
  const filter = c.ctx.createBiquadFilter();
  const outGain = c.ctx.createGain();

  const baseFreq = zone === 'horns' ? 142 : 114;
  carrier.type = 'sawtooth';
  carrier.frequency.setValueAtTime(baseFreq, now);
  carrier.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, now + 0.24);
  carrier.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, now + 0.52);

  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(19, now);
  lfoGain.gain.setValueAtTime(15, now);
  lfo.connect(lfoGain).connect(carrier.frequency);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(420, now);
  filter.Q.setValueAtTime(1.8, now);

  outGain.gain.setValueAtTime(0.001, now);
  outGain.gain.linearRampToValueAtTime(0.14, now + 0.07);
  outGain.gain.exponentialRampToValueAtTime(0.001, now + 0.54);

  carrier.connect(filter).connect(outGain).connect(out);
  carrier.start(now);
  lfo.start(now);
  carrier.stop(now + 0.56);
  lfo.stop(now + 0.56);

  playNoiseLayer(bus, 'pink', {
    startTime: now + 0.02,
    duration: 0.24,
    gain: 0.032,
    filterType: 'bandpass',
    freqStart: 1200,
    freqEnd: 780,
    q: 1.5,
    attack: 0.04,
  });
}

// =========================================================================
// Brachiosaurus Signature Gimmicks
// =========================================================================

/** Baby Brachiosaurus Long-Neck Flower Ring-Toss ascending kalimba+harp catch chord (stack 1..3)! */
export function playBrachioRingCatchCue(c: AudioBusContext, stackCount: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const base = stackCount >= 3 ? 659.25 : stackCount === 2 ? 523.25 : 440.0;
  const notes = [base, base * 1.25, base * 1.5];
  for (let i = 0; i < notes.length; i++) {
    playKalimbaNote(bus, { freq: notes[i], startTime: now + i * 0.06, duration: 0.3, gain: 0.115 });
  }
  if (stackCount >= 3) {
    playCelestaNote(bus, { freq: base * 2, startTime: now + 0.18, duration: 0.42, gain: 0.075 });
  }
}

/** Baby Brachiosaurus celebratory 3-ring floral bell cascade! */
export function playBrachioRingShakeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  for (let i = 0; i < notes.length; i++) {
    playCelestaNote(bus, { freq: notes[i], startTime: now + i * 0.052, duration: 0.32, gain: 0.088 });
  }
}

/** Warm resonant cello-like gentle-giant hum for Cozy Long-Neck Hug! */
export function playBrachioNeckHugCue(c: AudioBusContext): void {
  playSpeciesVocal(c.getBus(), getSpeciesAudioProfile('brachio_baby'), {
    startTime: c.ctx.currentTime,
    duration: 0.76,
    baseHz: 168,
    alreadyScaled: true,
    pitchCurve: [
      { at: 0, ratio: 0.96 },
      { at: 0.46, ratio: 1.32 },
      { at: 1, ratio: 1.1 },
    ],
    gain: 0.145,
    attack: 0.1,
    vowelOpenStart: 0.85,
    vowelOpenEnd: 1.08,
    vibratoScale: 1.35,
    reverbMul: 1.35,
  });
}

/** Cushioned musical Gentle-Giant Stomp Dance sub-thump + rosewood marimba + starlight twinkle! */
export function playBrachioStompBeatCue(c: AudioBusContext, beat: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  playPitchSweepTone(bus, {
    startTime: now,
    duration: 0.2,
    freqStart: 126,
    freqEnd: 48,
    freqEndAt: 0.17,
    gain: 0.18,
    attack: 0.008,
    reverbMul: 0.8,
  });

  playNoiseLayer(bus, 'brown', {
    startTime: now,
    duration: 0.11,
    gain: 0.095,
    filterType: 'lowpass',
    freqStart: 280,
    freqEnd: 110,
    attack: 0.006,
  });

  const melody = [392.0, 440.0, 523.25, 659.25];
  const hz = melody[(Math.max(1, beat) - 1) % melody.length];
  playMarimbaNote(bus, { freq: hz, startTime: now, duration: 0.34, gain: 0.12 });
  playCelestaNote(bus, { freq: hz * 2, startTime: now + 0.025, duration: 0.28, gain: 0.048 });
}

/** Playful wooden slide-flute for Over-Table Peek & bubbly giant nose-puff! */
export function playBrachioPeekOrPuffCue(c: AudioBusContext, isPuff = false): void {
  playSpeciesVocal(c.getBus(), getSpeciesAudioProfile('brachio_baby'), {
    startTime: c.ctx.currentTime,
    duration: 0.27,
    baseHz: isPuff ? 290 : 320,
    alreadyScaled: true,
    pitchCurve: [
      { at: 0, ratio: 0.92 },
      { at: 0.72, ratio: isPuff ? 1.92 : 1.66 },
      { at: 1, ratio: isPuff ? 1.72 : 1.54 },
    ],
    gain: 0.125,
    attack: 0.024,
    vowelOpenStart: 0.88,
    vowelOpenEnd: 1.24,
    breathScale: isPuff ? 2.2 : 1.1,
    waveformOverride: 'sine',
  });
}

const GIMMICK_CUES = {
  playWingFlap: playWingFlapCue,
  playFishCatchSnap: playFishCatchSnapCue,
  playFishDiveWhoosh: playFishDiveWhooshCue,
  playThermalWhoosh: playThermalWhooshCue,
  playBarrelRollTrill: playBarrelRollTrillCue,
  playClapSound: playClapSoundCue,
  playClapRecallShriek: playClapRecallShriekCue,
  playHoopWhooshChime: playHoopWhooshChimeCue,
  playTreasureGlint: playTreasureGlintCue,
  playTreasureDeliverChime: playTreasureDeliverChimeCue,
  playAvianPreenTrill: playAvianPreenTrillCue,
  playWallClawCling: playWallClawClingCue,
  playHighRoostLand: playHighRoostLandCue,
  playHandPerchTouchdown: playHandPerchTouchdownCue,
  playSparPawScrape: playSparPawScrapeCue,
  playSparBoop: playSparBoopCue,
  playMelonRollNudge: playMelonRollNudgeCue,
  playBowlingBlocksClatter: playBowlingBlocksClatterCue,
  playFrillPurrRumble: playFrillPurrRumbleCue,
  playBrachioRingCatch: playBrachioRingCatchCue,
  playBrachioRingShake: playBrachioRingShakeCue,
  playBrachioNeckHug: playBrachioNeckHugCue,
  playBrachioStompBeat: playBrachioStompBeatCue,
  playBrachioPeekOrPuff: playBrachioPeekOrPuffCue,
} as const;

export type GimmickCues = BoundCuePack<typeof GIMMICK_CUES>;

export function createGimmickCues(c: AudioBusContext, canEmit: CueGate): GimmickCues {
  return bindCuePack(GIMMICK_CUES, c, canEmit);
}
