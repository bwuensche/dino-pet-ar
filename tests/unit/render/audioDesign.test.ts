import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CELEBRATION_SIGNATURES,
  computeSpatialAudioParams,
  getSpeciesAudioProfile,
  inferSpeciesIdFromVoice,
  type ListenerPose,
  microJitter,
  PEDIATRIC_AUDIO_SAFETY,
  resolveSpeciesVocalFrequencies,
  SPECIES_AUDIO_PROFILES,
} from '../../../src/core/audio/audioDesign.ts';
import {
  BAND_JAM_BPM,
  BAND_JAM_STEP_SEC,
  BAND_JAM_TOTAL_STEPS,
  getBandSoloRiffSequence,
  getBandStepEvent,
} from '../../../src/core/audio/bandJamMusic.ts';
import { ALL_SPECIES_IDS } from '../../../src/core/domain/species.ts';
import { AudioEngine } from '../../../src/render/audio/audioEngine.ts';

/**
 * Lightweight mock Web Audio AudioContext verifying that EVERY single AudioEngine cue:
 * 1. Executes cleanly with zero runtime exceptions.
 * 2. Connects ZERO cue nodes directly to `ctx.destination` (100% routed via masterGain -> limiter).
 * 3. Allocates ZERO `AudioBuffer`s after initial `initAudioGraph` / `unlock()`.
 * 4. Applies StereoPannerNode panning & lowpass muffle filter when spatial/under-table mode is active.
 */
const makeMockParam = (initial = 0, onSet?: (v: number) => void) => ({
  value: initial,
  setValueAtTime(v: number) {
    this.value = v;
    onSet?.(v);
    return this;
  },
  linearRampToValueAtTime() {
    return this;
  },
  exponentialRampToValueAtTime() {
    return this;
  },
  setTargetAtTime() {
    return this;
  },
});

function createMockAudioContext() {
  let time = 1.0;
  let createBufferCount = 0;
  let pannerCount = 0;
  let biquadCount = 0;
  const directDestSenders: string[] = [];
  const capturedOscStartHz: number[] = [];
  const capturedBandpassHz: number[] = [];

  const destination = { __kind: 'destination' };

  const makeNode = (kind: string, extra: Record<string, unknown> = {}) => {
    const node: Record<string, unknown> = {
      __kind: kind,
      connect(target: Record<string, unknown>) {
        if (target === destination) {
          directDestSenders.push(kind);
        }
        return target;
      },
      disconnect() {},
      ...extra,
    };
    return node;
  };

  const ctx = {
    get currentTime() {
      return time;
    },
    advanceTime(sec: number) {
      time += sec;
    },
    sampleRate: 44100,
    state: 'running',
    destination,
    resume: () => Promise.resolve(),
    createBuffer(channels: number, length: number, sampleRate: number) {
      createBufferCount++;
      const arrays = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (ch: number) => arrays[ch] ?? arrays[0],
      };
    },
    createGain: () => makeNode('gain', { gain: makeMockParam(1) }),
    createOscillator: () => {
      let recordedFirst = false;
      return makeNode('oscillator', {
        type: 'sine',
        frequency: makeMockParam(440, (hz) => {
          if (!recordedFirst) {
            recordedFirst = true;
            capturedOscStartHz.push(hz);
          }
        }),
        start() {},
        stop() {},
      });
    },
    createBufferSource: () =>
      makeNode('bufferSource', {
        buffer: null,
        loop: false,
        start() {},
        stop() {},
      }),
    createBiquadFilter: () => {
      biquadCount++;
      let recordedBp = false;
      const node = makeNode('biquad', {
        type: 'lowpass',
        Q: makeMockParam(1),
        gain: makeMockParam(0),
      });
      node.frequency = makeMockParam(1000, (hz) => {
        if (node.type === 'bandpass' && !recordedBp) {
          recordedBp = true;
          capturedBandpassHz.push(hz);
        }
      });
      return node;
    },
    createDynamicsCompressor: () =>
      makeNode('compressor', {
        threshold: makeMockParam(-6),
        knee: makeMockParam(12),
        ratio: makeMockParam(12),
        attack: makeMockParam(0.003),
        release: makeMockParam(0.12),
      }),
    createConvolver: () =>
      makeNode('convolver', {
        normalize: true,
        buffer: null,
      }),
    createStereoPanner: () => {
      pannerCount++;
      return makeNode('stereoPanner', {
        pan: makeMockParam(0),
      });
    },
  };

  return {
    ctx: ctx as unknown as AudioContext,
    advanceTime: (sec: number) => ctx.advanceTime(sec),
    getCreateBufferCount: () => createBufferCount,
    getPannerCount: () => pannerCount,
    getBiquadCount: () => biquadCount,
    getDirectDestSenders: () => directDestSenders,
    clearCapturedFrequencies: () => {
      capturedOscStartHz.length = 0;
      capturedBandpassHz.length = 0;
    },
    getCapturedOscStartHz: () => [...capturedOscStartHz],
    getCapturedBandpassHz: () => [...capturedBandpassHz],
  };
}

describe('Storybook Acoustic Toy-Box Audio Design & Spatial Math', () => {
  it('defines distinct, ear-safe biological formant profiles for all 4 playable species', () => {
    const f1Values = new Set<number>();
    const f2Values = new Set<number>();
    const timbres = new Set<string>();

    for (const sid of ALL_SPECIES_IDS) {
      const p = getSpeciesAudioProfile(sid);
      expect(p.id).toBe(sid);
      expect(p.formant1Hz).toBeGreaterThanOrEqual(300);
      expect(p.formant1Hz).toBeLessThanOrEqual(1600);
      expect(p.formant2Hz).toBeGreaterThan(p.formant1Hz);
      expect(p.formant2Hz).toBeLessThanOrEqual(3000);
      expect(p.breathMix).toBeGreaterThan(0);
      expect(p.breathMix).toBeLessThanOrEqual(0.35);
      f1Values.add(p.formant1Hz);
      f2Values.add(p.formant2Hz);
      timbres.add(p.serenadeTimbre);
    }

    expect(f1Values.size).toBe(4);
    expect(f2Values.size).toBe(4);
    expect(timbres.size).toBe(4);
    expect(SPECIES_AUDIO_PROFILES.ptero_mini.syrinxHarmonicRatio).toBeGreaterThan(1);
    expect(SPECIES_AUDIO_PROFILES.brachio_baby.footstepBaseHz).toBeLessThan(
      SPECIES_AUDIO_PROFILES.rex_baby.footstepBaseHz,
    );

    // Backwards-compatible pitch/isPterosaur inference
    expect(inferSpeciesIdFromVoice(1.0, false)).toBe('rex_baby');
    expect(inferSpeciesIdFromVoice(1.42, true)).toBe('ptero_mini');
    expect(inferSpeciesIdFromVoice(0.86, false)).toBe('trike_baby');
    expect(inferSpeciesIdFromVoice(0.74, false)).toBe('brachio_baby');
  });

  it('gives every progression tier its own distinct musical celebration signature', () => {
    const keys = [
      CELEBRATION_SIGNATURES.hatchPop,
      CELEBRATION_SIGNATURES.goldenStamp,
      CELEBRATION_SIGNATURES.milestoneSticker,
      CELEBRATION_SIGNATURES.bondLevelUp,
      CELEBRATION_SIGNATURES.keepsakeUnlock,
      CELEBRATION_SIGNATURES.reunionSpark,
      CELEBRATION_SIGNATURES.nestBloom,
    ].map((seq) => seq.join(','));

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('computes kid-comfortable 3D stereo pan, distance floor, rear warmth, and under-table muffle', () => {
    const listener: ListenerPose = {
      x: 0,
      y: 1.2,
      z: 1.5,
      fwdX: 0,
      fwdY: 0,
      fwdZ: -1,
      rightX: 1,
      rightY: 0,
      rightZ: 0,
    };

    const left = computeSpatialAudioParams(listener, { x: -1.4, y: 0.4, z: 0.2, muffled: false });
    const right = computeSpatialAudioParams(listener, { x: 1.4, y: 0.4, z: 0.2, muffled: false });
    expect(left.pan).toBeLessThan(-0.3);
    expect(right.pan).toBeGreaterThan(0.3);
    expect(Math.abs(left.pan + right.pan)).toBeLessThan(1e-6);
    expect(Math.abs(left.pan)).toBeLessThanOrEqual(PEDIATRIC_AUDIO_SAFETY.maxStereoPan);
    expect(left.isBehind).toBe(false);
    expect(left.muffleCutoffHz).toBeGreaterThan(15000);

    // Far across the room still stays audible above the cozy floor
    const far = computeSpatialAudioParams(listener, { x: 0, y: 0.4, z: -12, muffled: false });
    expect(far.distanceGain).toBeGreaterThanOrEqual(PEDIATRIC_AUDIO_SAFETY.minDistanceGain);
    expect(far.distanceGain).toBeLessThan(0.7);
    expect(far.reverbSend).toBeGreaterThan(0.25);

    // Behind the listener gets natural pinna warmth
    const behind = computeSpatialAudioParams(listener, { x: 0, y: 0.4, z: 3.5, muffled: false });
    expect(behind.isBehind).toBe(true);
    expect(behind.muffleCutoffHz).toBeLessThan(8000);
    expect(behind.muffleCutoffHz).toBeGreaterThan(3000);

    // Hiding under a table gets playful lowpass muffle!
    const muffled = computeSpatialAudioParams(listener, { x: -0.8, y: 0.2, z: 0.0, muffled: true });
    expect(muffled.muffleCutoffHz).toBeLessThanOrEqual(1100);
  });

  it('bounds micro-variation jitter strictly within configured tolerance', () => {
    expect(microJitter(0, 0.05)).toBeCloseTo(0.95, 5);
    expect(microJitter(0.5, 0.05)).toBeCloseTo(1.0, 5);
    expect(microJitter(1, 0.05)).toBeCloseTo(1.05, 5);
  });

  it('executes every AudioEngine cue cleanly with 0 per-tap buffer allocs and 100% limiter routing', () => {
    const mock = createMockAudioContext();
    const engine = new AudioEngine();
    engine.attachContextForTesting(mock.ctx);

    // Init allocates exactly the 5 pre-baked buffers (white, pink, brown, crackle, roomIR)
    const initBuffers = mock.getCreateBufferCount();
    expect(initBuffers).toBe(5);
    expect(engine.hasLimiter()).toBe(true);
    expect(engine.hasRoomReverb()).toBe(true);
    expect(engine.hasPediatricEq()).toBe(true);
    expect(mock.getDirectDestSenders()).toEqual(['compressor']);

    engine.setListenerPose(0, 1.2, 1.5, 0, 0, -1, 1, 0, 0);

    // Exercise every cue across all 4 species + spatial positions + under-table muffle
    for (const sid of ALL_SPECIES_IDS) {
      engine.withSpeciesAndPosition(sid, -1.1, 0.35, 0.2, sid === 'trike_baby', () => {
        mock.advanceTime(0.2);
        engine.playChirp(0.85);
        engine.playPurr(0.75);
        engine.playGiggle();
        engine.playTinyRawr();
        engine.playCuriousTilt();
        engine.playCozyYawn();
        engine.playContentedHum();
        engine.playSleepSigh();
        engine.playConfusedQuestion();
        engine.playSneakyGiggle();
        engine.playPeekabooPop();
        engine.playWaveHello();
        engine.playFootstep();
        engine.playHopBoing(true);
        engine.playHopBoing(false);
        engine.playDinoSerenade(0);
      });
    }

    // Exercise all remaining toys, gimmicks, celebrations, nest & living-room props
    mock.advanceTime(0.2);
    engine.playEggTap(0.5);
    engine.playHatchPop();
    engine.playEggWigglePeep(2);
    engine.playWingFlap(0.8);
    engine.playChomp(true);
    engine.playTreatBite('berry', 1, 2, false);
    engine.playTreatBite('biscuit', 2, 2, false);
    engine.playTreatBite('fern', 1, 2, true);
    engine.playTreatBite('leaf_branch', 1, 2, false);
    engine.playTreatBite('pepper', 1, 1, false);
    engine.playTreatBite('fish', 1, 1, false);
    engine.playGulp(false);
    engine.playSlowChew();
    engine.playSneezeInhale();
    engine.playSneezeBlast();
    engine.playBallBounce(0.75);
    engine.playBallCatchYip();
    engine.playBallDropPlop();
    engine.playFireflyChime();
    engine.playSpinWhoosh();
    engine.playHighFiveSlap();
    engine.playMoodMatchChime();
    engine.playLevelUpFanfare();
    engine.playTummyRumble();
    engine.playDanceBeat();
    engine.playPeekABoo();
    engine.playSillyWiggle();
    engine.playPlayfulBow();
    engine.playTailChase();
    engine.playFishCatchSnap();
    engine.playThermalWhoosh();
    engine.playBarrelRollTrill();
    engine.playClapSound();
    engine.playClapRecallShriek();
    engine.playHoopWhooshChime(3);
    engine.playTreasureGlint();
    engine.playTreasureDeliverChime();
    engine.playAvianPreenTrill('crest');
    engine.playAvianPreenTrill('wing');
    engine.playWallClawCling();
    engine.playHighRoostLand();
    engine.playHandPerchTouchdown();
    engine.playSparPawScrape();
    engine.playSparBoop();
    engine.playMelonRollNudge();
    engine.playBowlingBlocksClatter(3);
    engine.playFrillPurrRumble('frill');
    engine.playBubblePop('giant', 4);
    mock.advanceTime(0.1);
    engine.playBubbleBlow();
    engine.playBubbleWandShimmer();
    engine.playThoughtFulfilledChime();
    engine.playPicnicScatter();
    engine.playPhotoShutter();
    engine.playGoldenStampChime();
    engine.playReunionSparkFanfare();
    engine.playSleighBellJingle(false);
    engine.playSnowPoof(true);
    engine.playSnowCrunchRoll();
    engine.playBrainFreezeShiver();
    engine.playSnowFling();
    engine.playSnowmanBuildChime(3);
    engine.playSnowmanSmash();
    engine.playRainbowBallChime(3, 0.8);
    engine.playXylophoneBar(4);
    engine.playXylophoneIntroArpeggio();
    engine.playWelcomeGiftDrop();
    engine.playBrachioRingCatch(3);
    engine.playBrachioRingShake();
    engine.playBrachioNeckHug();
    engine.playBrachioStompBeat(2);
    engine.playBrachioPeekOrPuff(true);
    engine.playUiPop(1.1);
    engine.playUiOpen();
    engine.playUiMysteryShimmer();
    engine.playNestTuckInLullaby(false);
    engine.playNestTuckInLullaby(true);
    engine.playNestFernRustle();
    engine.playNestBlossomPop();
    engine.playNestToadstoolNote(659.25);
    engine.playNestPondSplash();
    engine.playNestAuroraChime();
    engine.playNestBloomFanfare();
    engine.playNestKeepsakeChime();
    engine.playWarmPlink(2);
    engine.playMilestoneStickerChime();
    engine.playKeepsakeUnlockChime();
    engine.playHerdTierFanfare();
    engine.playThrowWhoosh();
    engine.playDesireChime();
    engine.playLampSwitch(true);
    engine.playWindowBreeze(true);
    engine.playRoomClockChime(1);
    engine.playCushionSquish();
    engine.playBasketRustle();
    engine.playRecordNeedleDrop(true);
    engine.playRecordBeatNote('marimba', 523.25, 0.25, 0.08);
    engine.playRecordBeatNote('kalimba', 659.25, 0.25, 0.08);
    engine.playRecordBeatNote('celesta', 783.99, 0.25, 0.08);
    engine.playRecordBeatNote('harp', 880.0, 0.25, 0.08);
    engine.playStarProjectorToggle(true);
    engine.playCuckooChirp();
    engine.playCorkboardChime(4);
    engine.playTambourineJingle(true);
    engine.playPassBounceChime(2);
    engine.playLullabyHum();
    engine.playSkyBoopDuet();
    engine.playTugBite();
    engine.playTugGrowlCreak(0.75);
    engine.playTugPopBoing();
    engine.playTugTumblePlop();
    engine.playBandCountIn();
    engine.playBandConductorAccent(4);
    for (const sid of ALL_SPECIES_IDS) {
      for (let step = 0; step < BAND_JAM_TOTAL_STEPS; step += 4) {
        const ev = getBandStepEvent(sid, step, null);
        if (ev) {
          engine.withWorldSource(0.6, 0.3, -1.2, false, () => engine.playBandStep(ev));
        }
      }
      engine.playBandSpeciesRiff(sid, 1, false);
      engine.playBandSpeciesRiff(sid, 2, true);
    }
    engine.playBandFinaleCadence(ALL_SPECIES_IDS);

    // Zero runtime AudioBuffer allocations after initial pre-bake!
    expect(mock.getCreateBufferCount()).toBe(initBuffers);
    // Still ONLY the master DynamicsCompressorNode connected to ctx.destination!
    expect(mock.getDirectDestSenders()).toEqual(['compressor']);
    // Spatial panning and formant/muffle filters actually engaged!
    expect(mock.getPannerCount()).toBeGreaterThan(10);
    expect(mock.getBiquadCount()).toBeGreaterThan(40);
    // Species context restored cleanly after withSpeciesAndPosition
    expect(engine.getActiveSpeciesId()).toBe('rex_baby');
  });

  it('guardrail: audioInstruments.ts never references ctx.destination directly', () => {
    const raw = readFileSync(resolve(process.cwd(), 'src/render/audio/audioInstruments.ts'), 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/\.destination\b/);
  });

  it('Band Jam 120 BPM 4-piece score assigns distinct acoustic stems, solo ducking, and multi-note Solo Riffs to all 4 species', () => {
    expect(BAND_JAM_BPM).toBe(120);
    expect(BAND_JAM_STEP_SEC).toBeCloseTo(0.25, 6);
    expect(BAND_JAM_TOTAL_STEPS).toBe(64);

    for (const sid of ALL_SPECIES_IDS) {
      let activeSteps = 0;
      let adLibs = 0;
      for (let step = 0; step < BAND_JAM_TOTAL_STEPS; step++) {
        const normal = getBandStepEvent(sid, step, null);
        if (!normal) continue;
        activeSteps++;
        if (normal.vocalAdLib) adLibs++;
        expect(normal.velocity).toBeGreaterThan(0);
        expect(normal.velocity).toBeLessThanOrEqual(1.25);

        // Verify accompaniment gently ducks when another species is playing a Solo Riff
        const otherSid = sid === 'rex_baby' ? 'brachio_baby' : 'rex_baby';
        const ducked = getBandStepEvent(sid, step, otherSid);
        expect(ducked).not.toBeNull();
        expect(ducked!.velocity).toBeLessThan(normal.velocity);
      }
      expect(
        activeSteps,
        `${sid} should play active musical steps across the 8-bar score`,
      ).toBeGreaterThanOrEqual(16);
      expect(
        adLibs,
        `${sid} should include at least 1 vocal ad-lib phrase turnaround`,
      ).toBeGreaterThanOrEqual(1);

      const solo = getBandSoloRiffSequence(sid);
      expect(solo.length, `${sid} solo riff should have >= 4 expressive notes`).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < solo.length; i++) {
        expect(solo[i].delaySec).toBeGreaterThan(solo[i - 1].delaySec);
      }
    }
  });

  it('4-species audio scaling matrix: core vocal cues resolve distinct pitch & formant frequencies across all 4 species with zero legacy voicePitch/isPterosaur fields', () => {
    // 1. Pure-TS scaling matrix across ALL_SPECIES_IDS for every core vocal cue base frequency
    const coreVocalBases: readonly { label: string; baseHz: number; vowelOpen: number }[] = [
      { label: 'chirp', baseHz: 535, vowelOpen: 0.95 },
      { label: 'giggle', baseHz: 650, vowelOpen: 1.05 },
      { label: 'tinyRawr', baseHz: 330, vowelOpen: 0.85 },
      { label: 'curiousTilt', baseHz: 390, vowelOpen: 0.85 },
      { label: 'cozyYawn', baseHz: 330, vowelOpen: 0.82 },
      { label: 'contentedHum', baseHz: 360, vowelOpen: 0.72 },
      { label: 'sleepSigh', baseHz: 265, vowelOpen: 0.68 },
      { label: 'confusedQuestion', baseHz: 430, vowelOpen: 0.9 },
      { label: 'waveHello', baseHz: 480, vowelOpen: 0.95 },
      { label: 'sneezeBlast', baseHz: 780, vowelOpen: 1.45 },
      { label: 'dinoSerenade', baseHz: 523.25, vowelOpen: 0.96 },
    ];

    for (const cue of coreVocalBases) {
      const roots = new Set<number>();
      const f1s = new Set<number>();
      const f2s = new Set<number>();
      for (const sid of ALL_SPECIES_IDS) {
        const resolved = resolveSpeciesVocalFrequencies(sid, cue.baseHz, cue.vowelOpen);
        roots.add(Number(resolved.rootHz.toFixed(2)));
        f1s.add(Number(resolved.formant1Hz.toFixed(2)));
        f2s.add(Number(resolved.formant2Hz.toFixed(2)));
        const expectedSyrinxHz =
          sid === 'ptero_mini'
            ? Math.min(5400, resolved.rootHz * SPECIES_AUDIO_PROFILES.ptero_mini.syrinxHarmonicRatio)
            : 0;
        expect(resolved.syrinxHz, `${cue.label} (${sid}) syrinx harmonic scaling`).toBeCloseTo(
          expectedSyrinxHz,
          5,
        );
      }
      expect(roots.size, `${cue.label} must produce 4 distinct root pitches`).toBe(ALL_SPECIES_IDS.length);
      expect(f1s.size, `${cue.label} must produce 4 distinct F1 formants`).toBe(ALL_SPECIES_IDS.length);
      expect(f2s.size, `${cue.label} must produce 4 distinct F2 formants`).toBe(ALL_SPECIES_IDS.length);
    }

    // 2. Runtime AudioEngine verification: zero legacy voicePitch / isPterosaur dual state
    const mock = createMockAudioContext();
    const engine = new AudioEngine();
    expect('voicePitch' in engine).toBe(false);
    expect('isPterosaur' in engine).toBe(false);

    engine.attachContextForTesting(mock.ctx);
    const initBuffers = mock.getCreateBufferCount();

    // Backwards-compatible setSpeciesVoice / withSpeciesVoice still route cleanly via SPECIES_AUDIO_PROFILES
    engine.setSpeciesVoice(1.42, true);
    expect(engine.getActiveSpeciesId()).toBe('ptero_mini');
    engine.withSpeciesVoice(0.74, false, () => {
      expect(engine.getActiveSpeciesId()).toBe('brachio_baby');
    });
    expect(engine.getActiveSpeciesId()).toBe('ptero_mini');
    engine.setSpecies('rex_baby');

    // Deterministic jitter so frequency uniqueness proves species scaling (not random jitter!)
    const randSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const formantVocalMatrix: readonly { name: string; invoke: (eng: AudioEngine) => void }[] = [
        { name: 'playChirp', invoke: (e) => e.playChirp(0.75) },
        { name: 'playGiggle', invoke: (e) => e.playGiggle() },
        { name: 'playTinyRawr', invoke: (e) => e.playTinyRawr() },
        { name: 'playCuriousTilt', invoke: (e) => e.playCuriousTilt() },
        { name: 'playCozyYawn', invoke: (e) => e.playCozyYawn() },
        { name: 'playContentedHum', invoke: (e) => e.playContentedHum() },
        { name: 'playSleepSigh', invoke: (e) => e.playSleepSigh() },
        { name: 'playConfusedQuestion', invoke: (e) => e.playConfusedQuestion() },
        { name: 'playSneakyGiggle', invoke: (e) => e.playSneakyGiggle() },
        { name: 'playWaveHello', invoke: (e) => e.playWaveHello() },
        { name: 'playSneezeBlast', invoke: (e) => e.playSneezeBlast() },
        { name: 'playTummyRumble', invoke: (e) => e.playTummyRumble() },
        { name: 'playHopBoing', invoke: (e) => e.playHopBoing(true) },
        { name: 'playDinoSerenade', invoke: (e) => e.playDinoSerenade(0) },
      ];

      for (const cue of formantVocalMatrix) {
        const primaryOscBySpecies = new Set<number>();
        const formantSigBySpecies = new Set<string>();

        for (const sid of ALL_SPECIES_IDS) {
          mock.advanceTime(0.25);
          mock.clearCapturedFrequencies();
          engine.withSpecies(sid, () => cue.invoke(engine));

          const oscHz = mock.getCapturedOscStartHz();
          expect(oscHz.length, `${cue.name} (${sid}) should schedule oscillators`).toBeGreaterThan(0);
          primaryOscBySpecies.add(Number(oscHz[0].toFixed(2)));

          const bpHz = mock.getCapturedBandpassHz();
          expect(bpHz.length, `${cue.name} (${sid}) should schedule formant filters`).toBeGreaterThan(0);
          formantSigBySpecies.add(
            bpHz
              .slice(0, 2)
              .map((v) => v.toFixed(1))
              .join(','),
          );
        }

        expect(
          primaryOscBySpecies.size,
          `${cue.name} must produce distinct primary pitches across all 4 species`,
        ).toBe(ALL_SPECIES_IDS.length);
        expect(
          formantSigBySpecies.size,
          `${cue.name} must produce distinct formant cavities across all 4 species`,
        ).toBe(ALL_SPECIES_IDS.length);
      }

      const carrierVocalMatrix: readonly { name: string; invoke: (eng: AudioEngine) => void }[] = [
        { name: 'playPurr', invoke: (e) => e.playPurr(0.4) },
        { name: 'playFootstep', invoke: (e) => e.playFootstep() },
      ];

      for (const cue of carrierVocalMatrix) {
        const primaryOscBySpecies = new Set<number>();
        for (const sid of ALL_SPECIES_IDS) {
          mock.advanceTime(0.25);
          mock.clearCapturedFrequencies();
          engine.withSpecies(sid, () => cue.invoke(engine));

          const oscHz = mock.getCapturedOscStartHz();
          expect(oscHz.length, `${cue.name} (${sid}) should schedule carrier oscillators`).toBeGreaterThan(0);
          primaryOscBySpecies.add(Number(oscHz[0].toFixed(2)));
        }
        expect(
          primaryOscBySpecies.size,
          `${cue.name} must produce distinct carrier pitches across all 4 species`,
        ).toBe(ALL_SPECIES_IDS.length);
      }
    } finally {
      randSpy.mockRestore();
    }

    expect(mock.getCreateBufferCount()).toBe(initBuffers);
    expect(mock.getDirectDestSenders()).toEqual(['compressor']);
  });

  it('guardrail: modular src/render/audio/*.ts cue packs contain zero setTimeout, setInterval, createBuffer, direct destination connects, or legacy voicePitch/isPterosaur fields', () => {
    const audioDir = resolve(process.cwd(), 'src/render/audio');
    const allAudioFiles = readdirSync(audioDir).filter((f) => f.endsWith('.ts'));
    expect(allAudioFiles).toHaveLength(8);
    expect(new Set(allAudioFiles)).toEqual(
      new Set([
        'audioEngine.ts',
        'audioInstruments.ts',
        'bandAndMusicCues.ts',
        'speciesGimmickCues.ts',
        'toyAndFoodCues.ts',
        'types.ts',
        'vocalCues.ts',
        'worldAndUiCues.ts',
      ]),
    );
    const packFiles = allAudioFiles.filter((f) => f !== 'audioEngine.ts' && f !== 'audioInstruments.ts');
    expect(packFiles).toHaveLength(6);

    for (const file of packFiles) {
      const raw = readFileSync(resolve(audioDir, file), 'utf8');
      const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code, `${file} must never connect directly to ctx.destination`).not.toMatch(/\.destination\b/);
      expect(code, `${file} must never use setTimeout`).not.toMatch(/\bsetTimeout\s*\(/);
      expect(code, `${file} must never use setInterval`).not.toMatch(/\bsetInterval\s*\(/);
      expect(code, `${file} must never allocate AudioBuffers via createBuffer`).not.toMatch(
        /\bcreateBuffer\s*\(/,
      );
      expect(code, `${file} must not reference legacy voicePitch/isPterosaur state`).not.toMatch(
        /\b(?:voicePitch|isPterosaur)\b/,
      );
    }

    const engineRaw = readFileSync(resolve(process.cwd(), 'src/render/audio/audioEngine.ts'), 'utf8');
    const engineCode = engineRaw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(engineCode).not.toMatch(/\bprivate\s+(?:voicePitch|isPterosaur)\b/);
    expect(engineCode).not.toMatch(/\bsetInterval\s*\(/);
  });
});
