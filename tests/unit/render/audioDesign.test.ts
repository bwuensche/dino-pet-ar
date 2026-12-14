import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CELEBRATION_SIGNATURES,
  computeSpatialAudioParams,
  computeSpatialAudioParamsInto,
  getSpeciesAudioProfile,
  type ListenerPose,
  microJitter,
  PEDIATRIC_AUDIO_SAFETY,
  resolveSpeciesVocalFrequencies,
  type SpatialAudioParams,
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
interface MockAudioParam {
  value: number;
  setTargetHistory: Array<{ target: number; startTime: number; timeConstant: number }>;
  cancelCount: number;
  setValueAtTime(v: number): MockAudioParam;
  linearRampToValueAtTime(): MockAudioParam;
  exponentialRampToValueAtTime(): MockAudioParam;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): MockAudioParam;
  cancelScheduledValues(): MockAudioParam;
}

const makeMockParam = (initial = 0, onSet?: (v: number) => void): MockAudioParam => {
  let current = initial;
  return {
    get value() {
      return current;
    },
    set value(v: number) {
      current = v;
      onSet?.(v);
    },
    setTargetHistory: [],
    cancelCount: 0,
    setValueAtTime(v: number) {
      current = v;
      onSet?.(v);
      return this;
    },
    linearRampToValueAtTime() {
      return this;
    },
    exponentialRampToValueAtTime() {
      return this;
    },
    setTargetAtTime(target: number, startTime: number, timeConstant: number) {
      current = target;
      this.setTargetHistory.push({ target, startTime, timeConstant });
      return this;
    },
    cancelScheduledValues() {
      this.cancelCount++;
      return this;
    },
  };
};

interface MockAudioContextOpts {
  initialState?: AudioContextState;
  resumeTransitionsToRunning?: boolean;
}

function createMockAudioContext(opts: MockAudioContextOpts = {}) {
  let time = 1.0;
  let state: AudioContextState = opts.initialState ?? 'running';
  let resumeTransitionsToRunning = opts.resumeTransitionsToRunning ?? true;
  let createBufferCount = 0;
  let pannerCount = 0;
  let biquadCount = 0;
  let resumeCalls = 0;
  let closeCalls = 0;
  const directDestSenders: string[] = [];
  const capturedOscStartHz: number[] = [];
  const capturedBandpassHz: number[] = [];
  const capturedPans: number[] = [];
  const capturedLowpassHz: number[] = [];
  const gainNodes: Array<{ gain: MockAudioParam }> = [];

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
    get state(): AudioContextState {
      return state;
    },
    destination,
    resume: () => {
      resumeCalls++;
      if (resumeTransitionsToRunning && state !== 'closed' && state !== 'running') {
        state = 'running';
      }
      return Promise.resolve();
    },
    close: () => {
      closeCalls++;
      state = 'closed';
      return Promise.resolve();
    },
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
    createGain: () => {
      const gainParam = makeMockParam(1);
      const node = makeNode('gain', { gain: gainParam });
      gainNodes.push({ gain: gainParam });
      return node;
    },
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
        } else if (node.type === 'lowpass') {
          capturedLowpassHz.push(hz);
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
        pan: makeMockParam(0, (p) => {
          capturedPans.push(p);
        }),
      });
    },
  };

  return {
    ctx: ctx as unknown as AudioContext,
    advanceTime: (sec: number) => ctx.advanceTime(sec),
    setState: (next: AudioContextState) => {
      state = next;
    },
    setResumeTransitionsToRunning: (v: boolean) => {
      resumeTransitionsToRunning = v;
    },
    getCreateBufferCount: () => createBufferCount,
    getPannerCount: () => pannerCount,
    getBiquadCount: () => biquadCount,
    getResumeCalls: () => resumeCalls,
    getCloseCalls: () => closeCalls,
    getDirectDestSenders: () => directDestSenders,
    // initAudioGraph creates dryBus at index 0 and masterGain at index 1
    getMasterGainParam: () => gainNodes[1]?.gain,
    clearCapturedFrequencies: () => {
      capturedOscStartHz.length = 0;
      capturedBandpassHz.length = 0;
      capturedPans.length = 0;
      capturedLowpassHz.length = 0;
    },
    getCapturedOscStartHz: () => [...capturedOscStartHz],
    getCapturedBandpassHz: () => [...capturedBandpassHz],
    getCapturedPans: () => [...capturedPans],
    getCapturedLowpassHz: () => [...capturedLowpassHz],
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

  it('computes kid-comfortable 3D stereo pan, distance floor, rear warmth, and under-table muffle (including zero-GC Into variant)', () => {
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

    // Zero-GC computeSpatialAudioParamsInto writes directly into the provided scratch object
    const out: SpatialAudioParams = {
      pan: 0,
      distanceGain: 1,
      muffleCutoffHz: 18000,
      reverbSend: 0.16,
      isBehind: false,
    };
    const returned = computeSpatialAudioParamsInto(listener, -1.4, 0.4, 0.2, false, out);
    expect(returned).toBe(out);
    expect(out).toEqual(left);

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

  it('executes every cue across all 5 domain sub-facades with 0 per-tap buffer allocs and 100% limiter routing', () => {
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

    // Dead & legacy APIs are fully removed
    expect('playTambourineJingle' in engine).toBe(false);
    expect('playTambourineJingle' in engine.band).toBe(false);
    expect('getMasterVolume' in engine).toBe(false);
    expect('setSpeciesVoice' in engine).toBe(false);
    expect('withSpeciesVoice' in engine).toBe(false);
    expect('canPlayBuddyChirp' in engine).toBe(false);
    expect('withWorldSource' in engine).toBe(false);
    expect('withSpecies' in engine).toBe(false);
    expect('withSpeciesAndPosition' in engine).toBe(false);

    engine.setListenerPose(0, 1.2, 1.5, 0, 0, -1, 1, 0, 0);

    // 1. Vocals sub-facade across all 4 species + spatial positions + under-table muffle
    for (const sid of ALL_SPECIES_IDS) {
      engine.pushSpeciesAndWorldSource(sid, -1.1, 0.35, 0.2, sid === 'trike_baby');
      try {
        mock.advanceTime(0.2);
        engine.vocals.playChirp(0.85);
        engine.vocals.playPurr(0.75);
        engine.vocals.playGiggle();
        engine.vocals.playTinyRawr();
        engine.vocals.playCuriousTilt();
        engine.vocals.playCozyYawn();
        engine.vocals.playContentedHum();
        engine.vocals.playSleepSigh();
        engine.vocals.playConfusedQuestion();
        engine.vocals.playSneakyGiggle();
        engine.vocals.playPeekabooPop();
        engine.vocals.playWaveHello();
        engine.vocals.playFootstep();
        engine.vocals.playHopBoing(true);
        engine.vocals.playHopBoing(false);
        engine.vocals.playDinoSerenade(0);
      } finally {
        engine.popSpeciesAndWorldSource();
      }
    }

    mock.advanceTime(0.2);
    // 2. World sub-facade
    engine.world.playEggTap(0.5);
    engine.world.playHatchPop();
    engine.world.playEggWigglePeep(2);
    engine.world.playPhotoShutter();
    engine.world.playUiPop(1.1);
    engine.world.playUiOpen();
    engine.world.playUiMysteryShimmer();
    engine.world.playSleighBellJingle(false);
    engine.world.playNestTuckInLullaby(false);
    engine.world.playNestTuckInLullaby(true);
    engine.world.playNestFernRustle();
    engine.world.playNestBlossomPop();
    engine.world.playNestPondSplash();
    engine.world.playNestAuroraChime();
    engine.world.playNestBloomFanfare();
    engine.world.playNestKeepsakeChime();
    engine.world.playLampSwitch(true);
    engine.world.playWindowBreeze(true);
    engine.world.playRoomClockChime(1);
    engine.world.playCushionSquish();
    engine.world.playBasketRustle();
    engine.world.playRecordNeedleDrop(true);
    engine.world.playStarProjectorToggle(true);
    engine.world.playCuckooChirp();
    engine.world.playCorkboardChime(4);

    // Remaining vocal cues
    engine.vocals.playSneezeInhale();
    engine.vocals.playSneezeBlast();
    engine.vocals.playSpinWhoosh();
    engine.vocals.playHighFiveSlap();
    engine.vocals.playTummyRumble();
    engine.vocals.playPeekABoo();
    engine.vocals.playSillyWiggle();
    engine.vocals.playPlayfulBow();
    engine.vocals.playTailChase();
    engine.vocals.playLullabyHum();
    engine.vocals.playSkyBoopDuet();

    // 3. Toys sub-facade
    engine.toys.playChomp(true);
    engine.toys.playTreatBite('berry', 1, 2, false);
    engine.toys.playTreatBite('biscuit', 2, 2, false);
    engine.toys.playTreatBite('fern', 1, 2, true);
    engine.toys.playTreatBite('leaf_branch', 1, 2, false);
    engine.toys.playTreatBite('pepper', 1, 1, false);
    engine.toys.playTreatBite('fish', 1, 1, false);
    engine.toys.playGulp(false);
    engine.toys.playSlowChew();
    engine.toys.playBallBounce(0.75);
    engine.toys.playBallCatchYip();
    engine.toys.playBallDropPlop();
    engine.toys.playThrowWhoosh();
    engine.toys.playFireflyChime();
    engine.toys.playBubblePop('giant', 4);
    mock.advanceTime(0.1);
    engine.toys.playBubbleBlow();
    engine.toys.playBubbleWandShimmer();
    engine.toys.playSnowPoof(true);
    engine.toys.playSnowCrunchRoll();
    engine.toys.playBrainFreezeShiver();
    engine.toys.playSnowFling();
    engine.toys.playSnowmanBuildChime(3);
    engine.toys.playSnowmanSmash();
    engine.toys.playRainbowBallChime(3, 0.8);
    engine.toys.playPicnicScatter();
    engine.toys.playWelcomeGiftDrop();
    engine.toys.playPassBounceChime(2);
    engine.toys.playTugBite();
    engine.toys.playTugGrowlCreak(0.75);
    engine.toys.playTugPopBoing();
    engine.toys.playTugTumblePlop();

    // 4. Gimmicks sub-facade
    engine.gimmicks.playWingFlap(0.8);
    engine.gimmicks.playFishCatchSnap();
    engine.gimmicks.playThermalWhoosh();
    engine.gimmicks.playBarrelRollTrill();
    engine.gimmicks.playClapSound();
    engine.gimmicks.playClapRecallShriek();
    engine.gimmicks.playHoopWhooshChime(3);
    engine.gimmicks.playTreasureGlint();
    engine.gimmicks.playTreasureDeliverChime();
    engine.gimmicks.playAvianPreenTrill('crest');
    engine.gimmicks.playAvianPreenTrill('wing');
    engine.gimmicks.playWallClawCling();
    engine.gimmicks.playHighRoostLand();
    engine.gimmicks.playHandPerchTouchdown();
    engine.gimmicks.playSparPawScrape();
    engine.gimmicks.playSparBoop();
    engine.gimmicks.playMelonRollNudge();
    engine.gimmicks.playBowlingBlocksClatter(3);
    engine.gimmicks.playFrillPurrRumble('frill');
    engine.gimmicks.playBrachioRingCatch(3);
    engine.gimmicks.playBrachioRingShake();
    engine.gimmicks.playBrachioNeckHug();
    engine.gimmicks.playBrachioStompBeat(2);
    engine.gimmicks.playBrachioPeekOrPuff(true);

    // 5. Band sub-facade
    engine.band.playDanceBeat();
    engine.band.playXylophoneBar(4);
    engine.band.playXylophoneIntroArpeggio();
    engine.band.playNestToadstoolNote(659.25);
    engine.band.playRecordBeatNote('marimba', 523.25, 0.25, 0.08);
    engine.band.playRecordBeatNote('kalimba', 659.25, 0.25, 0.08);
    engine.band.playRecordBeatNote('celesta', 783.99, 0.25, 0.08);
    engine.band.playRecordBeatNote('harp', 880.0, 0.25, 0.08);
    engine.band.playMoodMatchChime();
    engine.band.playThoughtFulfilledChime();
    engine.band.playGoldenStampChime();
    engine.band.playMilestoneStickerChime();
    engine.band.playLevelUpFanfare();
    engine.band.playKeepsakeUnlockChime();
    engine.band.playReunionSparkFanfare();
    engine.band.playHerdTierFanfare();
    engine.band.playWarmPlink(2);
    engine.band.playDesireChime();
    engine.band.playBandCountIn();
    engine.band.playBandConductorAccent(4);
    for (const sid of ALL_SPECIES_IDS) {
      for (let step = 0; step < BAND_JAM_TOTAL_STEPS; step += 4) {
        const ev = getBandStepEvent(sid, step, null);
        if (ev) {
          engine.pushWorldSource(0.6, 0.3, -1.2, false);
          try {
            engine.band.playBandStep(ev);
          } finally {
            engine.popWorldSource();
          }
        }
      }
      engine.band.playBandSpeciesRiff(sid, 1, false);
      engine.band.playBandSpeciesRiff(sid, 2, true);
    }
    engine.band.playBandFinaleCadence(ALL_SPECIES_IDS);

    // Zero runtime AudioBuffer allocations after initial pre-bake!
    expect(mock.getCreateBufferCount()).toBe(initBuffers);
    // Still ONLY the master DynamicsCompressorNode connected to ctx.destination!
    expect(mock.getDirectDestSenders()).toEqual(['compressor']);
    // Spatial panning and formant/muffle filters actually engaged!
    expect(mock.getPannerCount()).toBeGreaterThan(10);
    expect(mock.getBiquadCount()).toBeGreaterThan(40);
    // Species context restored cleanly after pushSpeciesAndWorldSource / popSpeciesAndWorldSource
    expect(engine.getActiveSpeciesId()).toBe('rex_baby');
  });

  it('smoothly ramps masterGain to 0 on setMuted(true), ignores setMasterVolume while muted, and restores updated volume on unmute', () => {
    const mock = createMockAudioContext();
    const engine = new AudioEngine();
    engine.attachContextForTesting(mock.ctx);
    const masterGain = mock.getMasterGainParam();
    expect(masterGain.value).toBeCloseTo(0.85, 5);

    // Mute ramps masterGain smoothly down to 0 and blocks cue emissions
    engine.setMuted(true);
    expect(engine.isMuted()).toBe(true);
    expect(masterGain.cancelCount).toBe(1);
    expect(masterGain.value).toBe(0);
    expect(masterGain.setTargetHistory.at(-1)?.target).toBe(0);

    mock.clearCapturedFrequencies();
    engine.vocals.playChirp(0.8);
    expect(mock.getCapturedOscStartHz()).toHaveLength(0);

    // Adjusting master volume while muted stores the new level without un-silencing masterGain
    const historyLenBeforeVol = masterGain.setTargetHistory.length;
    engine.setMasterVolume(0.55);
    expect(masterGain.setTargetHistory.length).toBe(historyLenBeforeVol);
    expect(masterGain.value).toBe(0);

    // Unmuting restores the newly configured volume (0.55)
    engine.setMuted(false);
    expect(engine.isMuted()).toBe(false);
    expect(masterGain.value).toBeCloseTo(0.55, 5);
    expect(masterGain.setTargetHistory.at(-1)?.target).toBeCloseTo(0.55, 5);

    mock.clearCapturedFrequencies();
    engine.vocals.playChirp(0.8);
    expect(mock.getCapturedOscStartHz().length).toBeGreaterThan(0);
  });

  it('auto-resumes suspended AudioContext on canEmit() and retries silent-buffer unlock until ctx.state === running', async () => {
    const mock = createMockAudioContext({
      initialState: 'suspended',
      resumeTransitionsToRunning: false,
    });
    const engine = new AudioEngine();
    engine.attachContextForTesting(mock.ctx);

    // Simulate non-gesture unlock attempt (browser keeps context suspended)
    const winStub = globalThis as unknown as { window?: unknown };
    const hadWindow = 'window' in winStub;
    const prevWindow = winStub.window;
    winStub.window = {};
    try {
      const buffersAfterInit = mock.getCreateBufferCount();
      engine.unlock();
      await Promise.resolve();
      // Silent buffer attempted once, resume called once, but state remained suspended so unlockedOnce did NOT latch
      expect(mock.getCreateBufferCount()).toBe(buffersAfterInit + 1);
      expect(mock.getResumeCalls()).toBe(1);

      // Next real gesture transitions suspended -> running: unlock retries silent buffer and latches!
      mock.setResumeTransitionsToRunning(true);
      engine.unlock();
      await Promise.resolve();
      expect(mock.getCreateBufferCount()).toBe(buffersAfterInit + 2);
      expect(mock.ctx.state).toBe('running');

      // Once running & latched, subsequent unlock() calls do NOT allocate another silent buffer
      engine.unlock();
      expect(mock.getCreateBufferCount()).toBe(buffersAfterInit + 2);

      // If OS later suspends the context (e.g., tab switch), canEmit() auto-resumes it
      mock.setState('suspended');
      const resumesBeforeEmit = mock.getResumeCalls();
      engine.vocals.playChirp(0.75);
      expect(mock.getResumeCalls()).toBe(resumesBeforeEmit + 1);
      expect(mock.ctx.state).toBe('running');

      // On iOS/iPadOS Safari (WebKit), lock-screen/call interruptions set state to 'interrupted';
      // both canEmit() and unlock() must auto-resume it, while 'closed' must never call resume().
      mock.setState('interrupted');
      const resumesBeforeInterruptedEmit = mock.getResumeCalls();
      engine.vocals.playChirp(0.75);
      expect(mock.getResumeCalls()).toBe(resumesBeforeInterruptedEmit + 1);
      expect(mock.ctx.state).toBe('running');

      mock.setState('interrupted');
      const resumesBeforeInterruptedUnlock = mock.getResumeCalls();
      engine.unlock();
      expect(mock.getResumeCalls()).toBe(resumesBeforeInterruptedUnlock + 1);
      expect(mock.ctx.state).toBe('running');

      mock.setState('closed');
      const resumesBeforeClosed = mock.getResumeCalls();
      engine.vocals.playChirp(0.75);
      engine.unlock();
      expect(mock.getResumeCalls()).toBe(resumesBeforeClosed);
    } finally {
      if (hadWindow) winStub.window = prevWindow;
      else delete winStub.window;
    }
  });

  it('supports zero-GC nested push/pop species and world-source scoping with exact restoration and underflow safety', () => {
    const mock = createMockAudioContext();
    const engine = new AudioEngine();
    engine.attachContextForTesting(mock.ctx);
    engine.setListenerPose(0, 1.2, 1.5, 0, 0, -1, 1, 0, 0);
    engine.setSpecies('rex_baby');

    engine.pushSpeciesAndWorldSource('ptero_mini', -1.5, 0.5, 0.2, false);
    try {
      expect(engine.getActiveSpeciesId()).toBe('ptero_mini');
      mock.clearCapturedFrequencies();
      engine.toys.playBallBounce(0.7);
      const outerPan = mock.getCapturedPans()[0];
      expect(outerPan).toBeLessThan(-0.3);

      // Nested push overrides both species and spatial source (right side + under-table muffled)
      engine.pushSpeciesAndWorldSource('brachio_baby', 1.5, 0.3, 0.2, true);
      try {
        expect(engine.getActiveSpeciesId()).toBe('brachio_baby');
        mock.clearCapturedFrequencies();
        engine.toys.playBallBounce(0.7);
        const innerPan = mock.getCapturedPans()[0];
        expect(innerPan).toBeGreaterThan(0.3);
        expect(mock.getCapturedLowpassHz()).toContain(PEDIATRIC_AUDIO_SAFETY.muffledLowpassHz);
      } finally {
        engine.popSpeciesAndWorldSource();
      }

      // Outer scope is restored intact (ptero_mini + left pan + unmuffled)
      expect(engine.getActiveSpeciesId()).toBe('ptero_mini');
      mock.clearCapturedFrequencies();
      engine.toys.playBallBounce(0.7);
      expect(mock.getCapturedPans()[0]).toBeCloseTo(outerPan, 5);
      expect(mock.getCapturedLowpassHz()).not.toContain(PEDIATRIC_AUDIO_SAFETY.muffledLowpassHz);
    } finally {
      engine.popSpeciesAndWorldSource();
    }

    // Base scope restored (rex_baby + centered neutral pan)
    expect(engine.getActiveSpeciesId()).toBe('rex_baby');
    mock.clearCapturedFrequencies();
    engine.toys.playBallBounce(0.7);
    expect(mock.getCapturedPans()).toHaveLength(0);

    // Extra pops safely no-op without corrupting state
    engine.popSpecies();
    engine.popWorldSource();
    expect(engine.getActiveSpeciesId()).toBe('rex_baby');
  });

  it('folds lead/buddy chirp cooldown into audio.vocals.playChirp(energy, priority)', () => {
    const mock = createMockAudioContext();
    const engine = new AudioEngine();
    engine.attachContextForTesting(mock.ctx);

    // Lead chirp emits and records cooldown timestamp
    mock.clearCapturedFrequencies();
    engine.vocals.playChirp(0.8, 'lead');
    expect(mock.getCapturedOscStartHz().length).toBeGreaterThan(0);

    // Buddy chirp within 90 ms is suppressed
    mock.advanceTime(0.04);
    mock.clearCapturedFrequencies();
    engine.vocals.playChirp(0.8, 'buddy');
    expect(mock.getCapturedOscStartHz()).toHaveLength(0);

    // Another lead chirp within 90 ms ALWAYS emits and refreshes cooldown timestamp
    mock.advanceTime(0.02);
    mock.clearCapturedFrequencies();
    engine.vocals.playChirp(0.8);
    expect(mock.getCapturedOscStartHz().length).toBeGreaterThan(0);

    // Buddy chirp 50 ms after the refreshed lead chirp is still suppressed
    mock.advanceTime(0.05);
    mock.clearCapturedFrequencies();
    engine.vocals.playChirp(0.8, 'buddy');
    expect(mock.getCapturedOscStartHz()).toHaveLength(0);

    // Buddy chirp once >= 90 ms has elapsed emits cleanly
    mock.advanceTime(0.05);
    mock.clearCapturedFrequencies();
    engine.vocals.playChirp(0.8, 'buddy');
    expect(mock.getCapturedOscStartHz().length).toBeGreaterThan(0);

    // Back-to-back buddy chirp within 90 ms is staggered
    mock.advanceTime(0.03);
    mock.clearCapturedFrequencies();
    engine.vocals.playChirp(0.8, 'buddy');
    expect(mock.getCapturedOscStartHz()).toHaveLength(0);
  });

  it('installs passive document gesture unlock listeners once, auto-removes on running, and cleans up in dispose()', () => {
    const added: string[] = [];
    const removed: string[] = [];
    const docStub = {
      addEventListener: (type: string) => added.push(type),
      removeEventListener: (type: string) => removed.push(type),
    };
    const globalRef = globalThis as unknown as { document?: unknown };
    const hadDoc = 'document' in globalRef;
    const prevDoc = globalRef.document;
    globalRef.document = docStub;

    try {
      const mock = createMockAudioContext({ initialState: 'suspended' });
      const engine = new AudioEngine();
      expect(added).toEqual(['pointerdown', 'keydown', 'touchend']);

      // Attaching suspended context keeps listeners; dispose() removes listeners and closes AudioContext
      engine.attachContextForTesting(mock.ctx);
      expect(removed).toEqual([]);

      engine.dispose();
      expect(removed).toEqual(['pointerdown', 'keydown', 'touchend']);
      expect(mock.getCloseCalls()).toBe(1);

      // Post-dispose cue emissions are safely ignored
      mock.clearCapturedFrequencies();
      engine.vocals.playChirp(0.9);
      engine.world.playUiPop(1.0);
      expect(mock.getCapturedOscStartHz()).toHaveLength(0);
    } finally {
      if (hadDoc) globalRef.document = prevDoc;
      else delete globalRef.document;
    }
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
    engine.setSpecies('rex_baby');

    // Deterministic jitter so frequency uniqueness proves species scaling (not random jitter!)
    const randSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const formantVocalMatrix: readonly { name: string; invoke: (eng: AudioEngine) => void }[] = [
        { name: 'playChirp', invoke: (e) => e.vocals.playChirp(0.75) },
        { name: 'playGiggle', invoke: (e) => e.vocals.playGiggle() },
        { name: 'playTinyRawr', invoke: (e) => e.vocals.playTinyRawr() },
        { name: 'playCuriousTilt', invoke: (e) => e.vocals.playCuriousTilt() },
        { name: 'playCozyYawn', invoke: (e) => e.vocals.playCozyYawn() },
        { name: 'playContentedHum', invoke: (e) => e.vocals.playContentedHum() },
        { name: 'playSleepSigh', invoke: (e) => e.vocals.playSleepSigh() },
        { name: 'playConfusedQuestion', invoke: (e) => e.vocals.playConfusedQuestion() },
        { name: 'playSneakyGiggle', invoke: (e) => e.vocals.playSneakyGiggle() },
        { name: 'playWaveHello', invoke: (e) => e.vocals.playWaveHello() },
        { name: 'playSneezeBlast', invoke: (e) => e.vocals.playSneezeBlast() },
        { name: 'playTummyRumble', invoke: (e) => e.vocals.playTummyRumble() },
        { name: 'playHopBoing', invoke: (e) => e.vocals.playHopBoing(true) },
        { name: 'playDinoSerenade', invoke: (e) => e.vocals.playDinoSerenade(0) },
      ];

      for (const cue of formantVocalMatrix) {
        const primaryOscBySpecies = new Set<number>();
        const formantSigBySpecies = new Set<string>();

        for (const sid of ALL_SPECIES_IDS) {
          mock.advanceTime(0.25);
          mock.clearCapturedFrequencies();
          engine.pushSpecies(sid);
          try {
            cue.invoke(engine);
          } finally {
            engine.popSpecies();
          }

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
        { name: 'playPurr', invoke: (e) => e.vocals.playPurr(0.4) },
        { name: 'playFootstep', invoke: (e) => e.vocals.playFootstep() },
      ];

      for (const cue of carrierVocalMatrix) {
        const primaryOscBySpecies = new Set<number>();
        for (const sid of ALL_SPECIES_IDS) {
          mock.advanceTime(0.25);
          mock.clearCapturedFrequencies();
          engine.pushSpecies(sid);
          try {
            cue.invoke(engine);
          } finally {
            engine.popSpecies();
          }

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
