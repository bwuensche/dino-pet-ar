import { CELEBRATION_SIGNATURES, getSpeciesAudioProfile } from '../../core/audio/audioDesign.ts';
import {
  BAND_CONDUCTOR_CHORD_HZ,
  BAND_FINALE_CADENCE_HZ,
  getBandSoloRiffSequence,
  type BandStepEvent,
} from '../../core/audio/bandJamMusic.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import {
  playBambooChimeNote,
  playBongoHit,
  playCelestaNote,
  playHarpPluck,
  playKalimbaNote,
  playMarimbaNote,
  playPanFluteNote,
  playPlushBassNote,
  playSpeciesVocal,
  playTambourineHit,
  playWoodBlockTap,
} from './audioInstruments.ts';
import { type AudioBusContext, bindCuePack, type BoundCuePack, type CueGate } from './types.ts';

const BAND_FINALE_CHEER_HZ: Record<SpeciesId, number> = {
  rex_baby: 370,
  ptero_mini: 760,
  trike_baby: 290,
  brachio_baby: 245,
};

const BAND_SOLO_CHEER_HZ: Record<SpeciesId, number> = {
  rex_baby: 355,
  ptero_mini: 740,
  trike_baby: 285,
  brachio_baby: 240,
};

// =========================================================================
// Musical Toys, Instruments & Record Player
// =========================================================================

/** Bouncy joyful marimba + woodblock baby dance groove! */
export function playDanceBeatCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [523.25, 659.25, 587.33, 783.99, 1046.5];
  for (let idx = 0; idx < notes.length; idx++) {
    const t = now + idx * 0.21;
    playMarimbaNote(bus, { freq: notes[idx], startTime: t, duration: 0.24, gain: 0.11, bendFromRatio: 0.96 });
    if (idx % 2 === 0) {
      playWoodBlockTap(bus, {
        startTime: t + 0.1,
        freq: 720,
        gain: 0.055,
        duration: 0.05,
        crispness: 0.15,
      });
    }
  }
}

const XYLOPHONE_BAR_FREQS = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5] as const;

/** Lv 8 Interactive Floor Mini-Xylophone resonant rosewood bar strike (6 pentatonic bars C5..C6)! */
export function playXylophoneBarCue(c: AudioBusContext, barIndex: number): void {
  const hz = XYLOPHONE_BAR_FREQS[Math.max(0, Math.min(XYLOPHONE_BAR_FREQS.length - 1, barIndex))];
  playMarimbaNote(c.getBus(), {
    freq: hz,
    startTime: c.ctx.currentTime,
    duration: 0.44,
    gain: 0.155,
    reverbMul: 1.15,
  });
}

/** Lv 8 Floor Mini-Xylophone WebAudio clock-scheduled 3-note intro arpeggio (bars 0, 2, 4 at 0/90/180 ms). */
export function playXylophoneIntroArpeggioCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const bars = [0, 2, 4] as const;
  for (let i = 0; i < bars.length; i++) {
    playMarimbaNote(bus, {
      freq: XYLOPHONE_BAR_FREQS[bars[i]],
      startTime: now + i * 0.09,
      duration: 0.44,
      gain: 0.155,
      reverbMul: 1.15,
    });
  }
}

/** Warm hollow wooden kalimba/mushroom drum note when poking the 6 Lv 6 Musical Toadstools! */
export function playNestToadstoolNoteCue(c: AudioBusContext, freqHz: number): void {
  const base = Math.max(260, Math.min(1800, freqHz));
  playKalimbaNote(c.getBus(), {
    freq: base,
    startTime: c.ctx.currentTime,
    duration: 0.38,
    gain: 0.145,
  });
}

/** Plays a single zero-GC acoustic note from the back-left living room Record Player! */
export function playRecordBeatNoteCue(
  c: AudioBusContext,
  instrument: 'marimba' | 'kalimba' | 'celesta' | 'harp',
  freqHz: number,
  duration: number,
  gain: number,
): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  switch (instrument) {
    case 'marimba':
      playMarimbaNote(bus, { freq: freqHz, startTime: now, duration, gain, reverbMul: 1.1 });
      break;
    case 'kalimba':
      playKalimbaNote(bus, { freq: freqHz, startTime: now, duration, gain, reverbMul: 1.25 });
      break;
    case 'celesta':
      playCelestaNote(bus, { freq: freqHz, startTime: now, duration, gain, reverbMul: 1.35 });
      break;
    case 'harp':
      playHarpPluck(bus, { freq: freqHz, startTime: now, duration, gain, reverbMul: 1.2 });
      break;
  }
}

// =========================================================================
// Playdate 2.0 Dino Band Jam Orchestra
// =========================================================================

/** Cheerful 3-tap acoustic count-in + bright welcome chord as dinos trot to their instruments! */
export function playBandCountInCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  playWoodBlockTap(bus, { startTime: now, freq: 620, gain: 0.1, duration: 0.06, crispness: 0.4 });
  playWoodBlockTap(bus, { startTime: now + 0.17, freq: 620, gain: 0.1, duration: 0.06, crispness: 0.4 });
  playWoodBlockTap(bus, { startTime: now + 0.34, freq: 780, gain: 0.125, duration: 0.07, crispness: 0.45 });
  playTambourineHit(bus, { startTime: now + 0.48, stroke: 'accent', gain: 0.11 });
  playBambooChimeNote(bus, { freq: 523.25, startTime: now + 0.49, duration: 0.42, gain: 0.07 });
  playBambooChimeNote(bus, { freq: 659.25, startTime: now + 0.55, duration: 0.42, gain: 0.068 });
  playBambooChimeNote(bus, { freq: 783.99, startTime: now + 0.61, duration: 0.46, gain: 0.072 });
}

/** Live 120 BPM acoustic groove step for one arrived dinosaur's real 3D instrument! */
export function playBandStepCue(c: AudioBusContext, ev: BandStepEvent): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const vel = Math.max(0.2, Math.min(1.25, ev.velocity));

  switch (ev.speciesId) {
    case 'rex_baby':
      if (ev.bongoStroke) {
        playBongoHit(bus, { startTime: now, stroke: ev.bongoStroke, gain: 0.135 * vel });
      }
      if (ev.vocalAdLib) {
        playSpeciesVocal(bus, getSpeciesAudioProfile('rex_baby'), {
          startTime: now + 0.04,
          duration: 0.24,
          baseHz: 345,
          alreadyScaled: true,
          pitchCurve: [
            { at: 0, ratio: 0.94 },
            { at: 0.55, ratio: 1.24 },
            { at: 1, ratio: 1.06 },
          ],
          gain: 0.078 * vel,
          attack: 0.024,
        });
      }
      break;
    case 'trike_baby':
      if (ev.tambourineStroke) {
        playTambourineHit(bus, { startTime: now, stroke: ev.tambourineStroke, gain: 0.115 * vel });
      }
      if (ev.vocalAdLib) {
        playSpeciesVocal(bus, getSpeciesAudioProfile('trike_baby'), {
          startTime: now + 0.03,
          duration: 0.22,
          baseHz: 265,
          alreadyScaled: true,
          pitchCurve: [
            { at: 0, ratio: 0.92 },
            { at: 0.5, ratio: 1.18 },
            { at: 1, ratio: 1.0 },
          ],
          gain: 0.072 * vel,
          attack: 0.025,
        });
      }
      break;
    case 'brachio_baby':
      if (ev.bassHz) {
        playPlushBassNote(bus, { freq: ev.bassHz, startTime: now, duration: 0.38, gain: 0.145 * vel });
      }
      if (ev.freqHz) {
        playBambooChimeNote(bus, {
          freq: ev.freqHz,
          startTime: now + (ev.bassHz ? 0.015 : 0),
          duration: ev.durationSec ?? 0.52,
          gain: 0.088 * vel,
        });
      }
      if (ev.vocalAdLib) {
        playSpeciesVocal(bus, getSpeciesAudioProfile('brachio_baby'), {
          startTime: now + 0.06,
          duration: 0.42,
          baseHz: 220,
          alreadyScaled: true,
          pitchCurve: [
            { at: 0, ratio: 0.96 },
            { at: 0.55, ratio: 1.12 },
            { at: 1, ratio: 1.02 },
          ],
          gain: 0.075 * vel,
          attack: 0.045,
        });
      }
      break;
    case 'ptero_mini':
      if (ev.freqHz) {
        playPanFluteNote(bus, {
          freq: ev.freqHz,
          startTime: now,
          duration: ev.durationSec ?? 0.3,
          gain: 0.105 * vel,
        });
      }
      if (ev.vocalAdLib) {
        playSpeciesVocal(bus, getSpeciesAudioProfile('ptero_mini'), {
          startTime: now + 0.05,
          duration: 0.28,
          baseHz: 710,
          alreadyScaled: true,
          pitchCurve: [
            { at: 0, ratio: 0.94 },
            { at: 0.45, ratio: 1.24 },
            { at: 1, ratio: 1.12 },
          ],
          gain: 0.068 * vel,
          attack: 0.022,
        });
      }
      break;
  }
}

/** Conductor Accent shimmer & sparkle chord on `Z` / Quest 3 tambourine shake! */
export function playBandConductorAccentCue(c: AudioBusContext, beatIndex: number): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const isBig = beatIndex % 4 === 0;
  playTambourineHit(bus, {
    startTime: now,
    stroke: isBig ? 'accent' : 'thump',
    gain: isBig ? 0.13 : 0.1,
  });
  const chordLen = isBig ? BAND_CONDUCTOR_CHORD_HZ.length : 2;
  for (let i = 0; i < chordLen; i++) {
    const idx = (beatIndex + i) % BAND_CONDUCTOR_CHORD_HZ.length;
    playCelestaNote(bus, {
      freq: BAND_CONDUCTOR_CHORD_HZ[idx],
      startTime: now + i * 0.045,
      duration: 0.34,
      gain: isBig ? 0.068 : 0.054,
    });
  }
}

/** Warm "Ta-Da!" 2-chord Storybook Finale Cadence when the band finishes its set! */
export function playBandFinaleCadenceCue(c: AudioBusContext, activeSpecies: readonly SpeciesId[]): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  const gChord = BAND_FINALE_CADENCE_HZ[0];
  playBongoHit(bus, { startTime: now, stroke: 'high', gain: 0.11 });
  playTambourineHit(bus, { startTime: now, stroke: 'thump', gain: 0.1 });
  for (let i = 0; i < gChord.length; i++) {
    playBambooChimeNote(bus, {
      freq: gChord[i],
      startTime: now + i * 0.028,
      duration: 0.32,
      gain: 0.058,
    });
  }

  const t2 = now + 0.24;
  const cChord = BAND_FINALE_CADENCE_HZ[1];
  playPlushBassNote(bus, { freq: 130.81, startTime: t2, duration: 0.62, gain: 0.16 });
  playBongoHit(bus, { startTime: t2, stroke: 'slap', gain: 0.14 });
  playTambourineHit(bus, { startTime: t2, stroke: 'accent', gain: 0.135 });
  for (let i = 0; i < cChord.length; i++) {
    playBambooChimeNote(bus, {
      freq: cChord[i],
      startTime: t2 + i * 0.036,
      duration: 0.72,
      gain: 0.072,
    });
  }
  if (activeSpecies.includes('ptero_mini')) {
    playPanFluteNote(bus, { freq: 1046.5, startTime: t2 + 0.05, duration: 0.56, gain: 0.095 });
  }

  const cheerCount = Math.min(2, activeSpecies.length);
  for (let i = 0; i < cheerCount; i++) {
    const sid = activeSpecies[i];
    playSpeciesVocal(bus, getSpeciesAudioProfile(sid), {
      startTime: t2 + 0.12 + i * 0.09,
      duration: 0.26,
      baseHz: BAND_FINALE_CHEER_HZ[sid],
      alreadyScaled: true,
      pitchCurve: [
        { at: 0, ratio: 0.95 },
        { at: 0.55, ratio: 1.28 },
        { at: 1, ratio: 1.15 },
      ],
      gain: 0.078,
      attack: 0.025,
    });
  }
}

/** Distinct 4-part Dino Band Jam species Solo Riff / beat accent matched to each dino's real instrument! */
export function playBandSpeciesRiffCue(
  c: AudioBusContext,
  speciesId: SpeciesId,
  beatIndex: number,
  isSolo: boolean,
): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();

  if (isSolo) {
    const seq = getBandSoloRiffSequence(speciesId);
    for (let i = 0; i < seq.length; i++) {
      const n = seq[i];
      const t = now + n.delaySec;
      switch (speciesId) {
        case 'rex_baby':
          playBongoHit(bus, { startTime: t, stroke: n.bongoStroke ?? 'high', gain: 0.15 * n.velocity });
          break;
        case 'trike_baby':
          playTambourineHit(bus, {
            startTime: t,
            stroke: n.tambourineStroke ?? 'accent',
            gain: 0.135 * n.velocity,
          });
          break;
        case 'brachio_baby':
          if (i === 0) {
            playPlushBassNote(bus, { freq: 130.81, startTime: t, duration: 0.48, gain: 0.16 });
          }
          playBambooChimeNote(bus, {
            freq: n.freqHz,
            startTime: t,
            duration: n.durationSec,
            gain: 0.105 * n.velocity,
          });
          break;
        case 'ptero_mini':
          playPanFluteNote(bus, {
            freq: n.freqHz,
            startTime: t,
            duration: n.durationSec,
            gain: 0.12 * n.velocity,
          });
          break;
      }
    }
    playSpeciesVocal(bus, getSpeciesAudioProfile(speciesId), {
      startTime: now + 0.36,
      duration: 0.3,
      baseHz: BAND_SOLO_CHEER_HZ[speciesId],
      alreadyScaled: true,
      pitchCurve: [
        { at: 0, ratio: 0.94 },
        { at: 0.55, ratio: 1.3 },
        { at: 1, ratio: 1.1 },
      ],
      gain: 0.095,
      attack: 0.025,
    });
    return;
  }

  const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
  const hz = scale[beatIndex % scale.length];
  switch (speciesId) {
    case 'brachio_baby':
      playPlushBassNote(bus, { freq: 130.81, startTime: now, duration: 0.34, gain: 0.13 });
      playBambooChimeNote(bus, { freq: hz, startTime: now + 0.02, duration: 0.42, gain: 0.082 });
      break;
    case 'trike_baby':
      playTambourineHit(bus, { startTime: now, stroke: 'thump', gain: 0.11 });
      break;
    case 'ptero_mini':
      playPanFluteNote(bus, { freq: hz, startTime: now, duration: 0.24, gain: 0.095 });
      break;
    case 'rex_baby':
      playBongoHit(bus, {
        startTime: now,
        stroke: beatIndex % 2 === 0 ? 'low' : 'high',
        gain: 0.125,
      });
      break;
  }
}

// =========================================================================
// Distinct Celebration & Progression Signatures
// =========================================================================

/** Cheerful 3-note celesta+harp sparkle on Mood Match! */
export function playMoodMatchChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let idx = 0; idx < CELEBRATION_SIGNATURES.moodMatch.length; idx++) {
    playCelestaNote(bus, {
      freq: CELEBRATION_SIGNATURES.moodMatch[idx],
      startTime: now + idx * 0.06,
      duration: 0.28,
      gain: 0.082,
    });
  }
}

/** Warm celebratory harp+kalimba triad when fulfilling a dino's Thought Bubble! */
export function playThoughtFulfilledChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const notes = [659.25, 880.0, 1174.66];
  for (let idx = 0; idx < notes.length; idx++) {
    playHarpPluck(bus, { freq: notes[idx], startTime: now + idx * 0.055, duration: 0.3, gain: 0.088 });
  }
}

/** Sunlit F-Lydian marimba + harp bloom celebrating a Daily Golden Heart Stamp! */
export function playGoldenStampChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let i = 0; i < CELEBRATION_SIGNATURES.goldenStamp.length; i++) {
    const hz = CELEBRATION_SIGNATURES.goldenStamp[i];
    const t = now + i * 0.066;
    playMarimbaNote(bus, { freq: hz, startTime: t, duration: 0.36, gain: 0.105 });
    if (i >= 2) {
      playHarpPluck(bus, { freq: hz * 2, startTime: t + 0.015, duration: 0.38, gain: 0.048 });
    }
  }
}

/** Sparkling D-major storybook harp arpeggio for First-Moment Milestone Stickers! */
export function playMilestoneStickerChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let i = 0; i < CELEBRATION_SIGNATURES.milestoneSticker.length; i++) {
    const hz = CELEBRATION_SIGNATURES.milestoneSticker[i];
    const t = now + i * 0.055;
    playHarpPluck(bus, { freq: hz, startTime: t, duration: 0.36, gain: 0.092 });
    if (i >= 3) {
      playCelestaNote(bus, { freq: hz, startTime: t + 0.01, duration: 0.4, gain: 0.055 });
    }
  }
}

/** Grand G-major storybook Bond Level Up fanfare (warm marimba bass + shimmering celesta crown)! */
export function playLevelUpFanfareCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let idx = 0; idx < CELEBRATION_SIGNATURES.bondLevelUp.length; idx++) {
    const freq = CELEBRATION_SIGNATURES.bondLevelUp[idx];
    const t = now + idx * 0.078;
    playMarimbaNote(bus, { freq, startTime: t, duration: 0.38, gain: 0.115 });
    playHarpPluck(bus, { freq: freq * 1.5, startTime: t + 0.018, duration: 0.42, gain: 0.052 });
  }
  playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.44, duration: 0.56, gain: 0.088 });
}

/** Delicate music-box celesta sparkle for Keepsake unlocks! */
export function playKeepsakeUnlockChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let i = 0; i < CELEBRATION_SIGNATURES.keepsakeUnlock.length; i++) {
    playCelestaNote(bus, {
      freq: CELEBRATION_SIGNATURES.keepsakeUnlock[i],
      startTime: now + i * 0.068,
      duration: 0.48,
      gain: 0.088,
    });
  }
}

/** Joyous A-major homecoming harp + marimba flourish for Welcome-Back Reunion Spark! */
export function playReunionSparkFanfareCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let i = 0; i < CELEBRATION_SIGNATURES.reunionSpark.length; i++) {
    const hz = CELEBRATION_SIGNATURES.reunionSpark[i];
    const t = now + i * 0.072;
    playHarpPluck(bus, { freq: hz, startTime: t, duration: 0.44, gain: 0.095 });
    if (i === 0 || i === 4) {
      playMarimbaNote(bus, { freq: hz * 0.5, startTime: t, duration: 0.38, gain: 0.075 });
    }
  }
}

/** Warm twin-harmony celebration when Playdate dinos reach Best Buddies or Pack Family! */
export function playHerdTierFanfareCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  for (let i = 0; i < CELEBRATION_SIGNATURES.herdTierPairs.length; i++) {
    const [a, b] = CELEBRATION_SIGNATURES.herdTierPairs[i];
    const t = now + i * 0.1;
    playMarimbaNote(bus, { freq: a, startTime: t, duration: 0.34, gain: 0.085 });
    playHarpPluck(bus, { freq: b, startTime: t + 0.015, duration: 0.38, gain: 0.078 });
  }
}

/** Light warm marimba plink for regular Extended-Play hearts & progressive bout shimmer. */
export function playWarmPlinkCue(c: AudioBusContext, step = 0): void {
  const scale = CELEBRATION_SIGNATURES.pentatonicC5;
  const hz = scale[Math.abs(step) % 5];
  playMarimbaNote(c.getBus(), {
    freq: hz,
    startTime: c.ctx.currentTime,
    duration: 0.18,
    gain: 0.068,
  });
}

/** Warm 2-note curiosity bell when a new Golden Desire Thought Bubble appears! */
export function playDesireChimeCue(c: AudioBusContext): void {
  const now = c.ctx.currentTime;
  const bus = c.getBus();
  const vp = Math.max(0.84, Math.min(1.24, c.profile.pitchMultiplier));
  playCelestaNote(bus, { freq: 659.25 * vp, startTime: now, duration: 0.24, gain: 0.062 });
  playCelestaNote(bus, { freq: 880.0 * vp, startTime: now + 0.085, duration: 0.3, gain: 0.07 });
}

const BAND_CUES = {
  playDanceBeat: playDanceBeatCue,
  playXylophoneBar: playXylophoneBarCue,
  playXylophoneIntroArpeggio: playXylophoneIntroArpeggioCue,
  playNestToadstoolNote: playNestToadstoolNoteCue,
  playRecordBeatNote: playRecordBeatNoteCue,
  playBandCountIn: playBandCountInCue,
  playBandStep: playBandStepCue,
  playBandConductorAccent: playBandConductorAccentCue,
  playBandFinaleCadence: playBandFinaleCadenceCue,
  playBandSpeciesRiff: playBandSpeciesRiffCue,
  playMoodMatchChime: playMoodMatchChimeCue,
  playThoughtFulfilledChime: playThoughtFulfilledChimeCue,
  playGoldenStampChime: playGoldenStampChimeCue,
  playMilestoneStickerChime: playMilestoneStickerChimeCue,
  playLevelUpFanfare: playLevelUpFanfareCue,
  playKeepsakeUnlockChime: playKeepsakeUnlockChimeCue,
  playReunionSparkFanfare: playReunionSparkFanfareCue,
  playHerdTierFanfare: playHerdTierFanfareCue,
  playWarmPlink: playWarmPlinkCue,
  playDesireChime: playDesireChimeCue,
} as const;

const BAND_AUTO_UNLOCK_KEYS: ReadonlySet<keyof typeof BAND_CUES> = new Set(['playNestToadstoolNote']);

export type BandCues = BoundCuePack<typeof BAND_CUES>;

export function createBandCues(c: AudioBusContext, canEmit: CueGate): BandCues {
  return bindCuePack(BAND_CUES, c, canEmit, BAND_AUTO_UNLOCK_KEYS);
}
