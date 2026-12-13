import {
  CELEBRATION_SIGNATURES,
  computeSpatialAudioParams,
  CUE_COOLDOWN_SEC,
  getSpeciesAudioProfile,
  inferSpeciesIdFromVoice,
  type ListenerPose,
  microJitter,
  NEUTRAL_SPATIAL_PARAMS,
  PEDIATRIC_AUDIO_SAFETY,
  type SpatialAudioParams,
  type SpeciesAudioProfile,
} from '../core/audioDesign.ts';
import {
  BAND_CONDUCTOR_CHORD_HZ,
  BAND_FINALE_CADENCE_HZ,
  getBandSoloRiffSequence,
  type BandStepEvent,
} from '../core/bandJamMusic.ts';
import type { TreatType } from '../core/petBrain.ts';
import type { SpeciesId } from '../core/species.ts';
import {
  type AudioCueBus,
  type AudioNoiseBank,
  createAudioNoiseBank,
  playBambooChimeNote,
  playBongoHit,
  playCelestaNote,
  playHarpPluck,
  playKalimbaNote,
  playMarimbaNote,
  playNoiseLayer,
  playPanFluteNote,
  playPlushBassNote,
  playSpeciesVocal,
  playTambourineHit,
  playWoodBlockTap,
  routeCueOutput,
} from './audioInstruments.ts';

/**
 * Storybook Acoustic Toy-Box Web Audio Engine.
 *
 * 100% procedural Web Audio with zero external downloads (instant offline PWA):
 * - Pediatric ear-safety mastering chain: `dryBus + warmRoomReverb -> comfortEQ -> warmLowpass -> masterGain -> DynamicsCompressorNode (-6 dB) -> destination`
 * - Pre-baked zero-GC multi-color noise bank (`white`, `pink`, `brown`, `crackle`) + cozy living-room stereo impulse response
 * - True 4-species formant vocal-tract synthesis (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`)
 * - Physical-inspired acoustic instruments (Rosewood Marimba, Hollow Kalimba, Glass Celesta, Plucked Harp, Wood Blocks)
 * - Lightweight 3D stereo panning, distance attenuation, rear-head warmth, and under-table muffled hideout filtering
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private reverbConvolver: ConvolverNode | null = null;
  private comfortEq: BiquadFilterNode | null = null;
  private warmLowpass: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterVolume = 0.85;
  private noiseBank: AudioNoiseBank | null = null;
  private muted = false;
  private unlockedOnce = false;

  private activeSpeciesId: SpeciesId = 'rex_baby';
  private voicePitch = 1.0;
  private isPterosaur = false;

  private listenerPose: ListenerPose = {
    x: 0,
    y: 1.25,
    z: 1.4,
    fwdX: 0,
    fwdY: 0,
    fwdZ: -1,
    rightX: 1,
    rightY: 0,
    rightZ: 0,
  };
  private listenerInitialized = false;
  private activeSpatial: SpatialAudioParams = NEUTRAL_SPATIAL_PARAMS;

  private lastChirpTimeSec = -10;
  private lastFootstepTimeSec = -10;
  private lastBubbleTimeSec = -10;
  private lastUiTimeSec = -10;
  private lastRustleTimeSec = -10;

  public setMasterVolume(volume01: number): void {
    this.masterVolume = Math.max(0.1, Math.min(1.0, volume01));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public hasLimiter(): boolean {
    return this.limiter !== null;
  }

  public hasRoomReverb(): boolean {
    return this.reverbConvolver !== null;
  }

  public hasPediatricEq(): boolean {
    return this.comfortEq !== null && this.warmLowpass !== null;
  }

  public getActiveSpeciesId(): SpeciesId {
    return this.activeSpeciesId;
  }

  /**
   * Returns the master dry bus upstream of `comfortEq -> warmLowpass -> masterGain -> DynamicsCompressorNode`.
   * Every sound node in the engine routes through this bus (never directly to `ctx.destination`).
   */
  private getOutputNode(): AudioNode {
    if (!this.ctx) {
      throw new Error('AudioContext not initialized');
    }
    return this.dryBus ?? this.masterGain ?? this.ctx.destination;
  }

  private getBus(spatialOverride?: SpatialAudioParams): AudioCueBus {
    if (!this.ctx) {
      throw new Error('AudioContext not initialized');
    }
    return {
      ctx: this.ctx,
      dryOut: this.getOutputNode(),
      reverbSend: this.reverbSend,
      noiseBank: this.noiseBank,
      spatial: spatialOverride ?? this.activeSpatial,
    };
  }

  private getProfile(): SpeciesAudioProfile {
    return getSpeciesAudioProfile(this.activeSpeciesId);
  }

  public setSpecies(speciesId: SpeciesId): void {
    this.activeSpeciesId = speciesId;
    const profile = getSpeciesAudioProfile(speciesId);
    this.voicePitch = profile.pitchMultiplier;
    this.isPterosaur = speciesId === 'ptero_mini';
  }

  public withSpecies(speciesId: SpeciesId, fn: () => void): void {
    const prevSpecies = this.activeSpeciesId;
    const prevPitch = this.voicePitch;
    const prevPtero = this.isPterosaur;
    this.setSpecies(speciesId);
    try {
      fn();
    } finally {
      this.activeSpeciesId = prevSpecies;
      this.voicePitch = prevPitch;
      this.isPterosaur = prevPtero;
    }
  }

  public setSpeciesVoice(pitchMultiplier: number, isPterosaur: boolean): void {
    this.voicePitch = Math.max(0.6, Math.min(2.2, pitchMultiplier));
    this.isPterosaur = isPterosaur;
    this.activeSpeciesId = inferSpeciesIdFromVoice(this.voicePitch, isPterosaur);
  }

  /**
   * Temporarily routes vocal pitch & formant timbre to a specific companion species during Playdate Mode
   * so T-Rex, Pterodactyl, Triceratops, and Brachiosaurus always sound unmistakably like themselves!
   */
  public withSpeciesVoice(pitchMultiplier: number, isPterosaur: boolean, fn: () => void): void {
    const prevSpecies = this.activeSpeciesId;
    const prevPitch = this.voicePitch;
    const prevPtero = this.isPterosaur;
    this.setSpeciesVoice(pitchMultiplier, isPterosaur);
    try {
      fn();
    } finally {
      this.activeSpeciesId = prevSpecies;
      this.voicePitch = prevPitch;
      this.isPterosaur = prevPtero;
    }
  }

  /**
   * Updates the active 3D listener (camera/headset) pose once per animation frame with zero allocations.
   */
  public setListenerPose(
    x: number,
    y: number,
    z: number,
    fwdX: number,
    fwdY: number,
    fwdZ: number,
    rightX: number,
    rightY: number,
    rightZ: number,
  ): void {
    this.listenerPose.x = x;
    this.listenerPose.y = y;
    this.listenerPose.z = z;
    this.listenerPose.fwdX = fwdX;
    this.listenerPose.fwdY = fwdY;
    this.listenerPose.fwdZ = fwdZ;
    this.listenerPose.rightX = rightX;
    this.listenerPose.rightY = rightY;
    this.listenerPose.rightZ = rightZ;
    this.listenerInitialized = true;
  }

  /**
   * Temporarily routes all cues emitted inside `fn()` from a 3D world position (with optional under-table
   * or inside-egg muffled lowpass filtering).
   */
  public withWorldSource(x: number, y: number, z: number, muffled: boolean, fn: () => void): void {
    const prevSpatial = this.activeSpatial;
    this.activeSpatial = this.listenerInitialized
      ? computeSpatialAudioParams(this.listenerPose, { x, y, z, muffled })
      : muffled
        ? {
            ...NEUTRAL_SPATIAL_PARAMS,
            muffleCutoffHz: PEDIATRIC_AUDIO_SAFETY.muffledLowpassHz,
          }
        : NEUTRAL_SPATIAL_PARAMS;
    try {
      fn();
    } finally {
      this.activeSpatial = prevSpatial;
    }
  }

  /** Convenience wrapper combining species vocal-tract identity + 3D spatial source + under-table muffle. */
  public withSpeciesAndPosition(
    speciesId: SpeciesId,
    x: number,
    y: number,
    z: number,
    muffled: boolean,
    fn: () => void,
  ): void {
    this.withSpecies(speciesId, () => {
      this.withWorldSource(x, y, z, muffled, fn);
    });
  }

  /** Soft polyphony guard (~85 ms stagger) so simultaneous multi-dino chirps never muddle or clip. */
  public canPlayBuddyChirp(): boolean {
    if (!this.ctx) return true;
    const now = this.ctx.currentTime;
    if (now - this.lastChirpTimeSec < CUE_COOLDOWN_SEC.chirp) return false;
    this.lastChirpTimeSec = now;
    return true;
  }

  private allowThrottled(lastSec: number, cooldownSec: number): boolean {
    if (!this.ctx) return false;
    return this.ctx.currentTime - lastSec >= cooldownSec;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.initAudioGraph(this.ctx);
      }
    }
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      // iOS Safari reliably unlocks WebKit audio when a 1-sample silent buffer plays inside a touch gesture
      if (!this.unlockedOnce) {
        try {
          const silentBuf = this.ctx.createBuffer(1, 1, 22050);
          const src = this.ctx.createBufferSource();
          src.buffer = silentBuf;
          src.connect(this.getOutputNode());
          src.start(0);
          this.unlockedOnce = true;
        } catch {
          // Ignore if context is not yet ready
        }
      }
    }
  }

  /**
   * Allows tests to inject a mock/offline AudioContext cleanly without touching `window`.
   */
  public attachContextForTesting(ctx: AudioContext): void {
    this.ctx = ctx;
    this.unlockedOnce = true;
    this.initAudioGraph(ctx);
  }

  private initAudioGraph(ctx: AudioContext): void {
    // Pediatric-safe mastering chain:
    // dryBus + (reverbSend -> ConvolverNode -> reverbWetGain) -> comfortEq (-2.8 dB @ 3.6 kHz)
    //   -> warmLowpass (11.2 kHz) -> masterGain -> DynamicsCompressorNode (-6 dB) -> ctx.destination
    const dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.masterVolume;

    let mixDestination: AudioNode = masterGain;

    if (typeof ctx.createBiquadFilter === 'function') {
      const comfortEq = ctx.createBiquadFilter();
      comfortEq.type = 'peaking';
      comfortEq.frequency.value = PEDIATRIC_AUDIO_SAFETY.comfortNotchHz;
      comfortEq.Q.value = PEDIATRIC_AUDIO_SAFETY.comfortNotchQ;
      comfortEq.gain.value = PEDIATRIC_AUDIO_SAFETY.comfortNotchGainDb;

      const warmLowpass = ctx.createBiquadFilter();
      warmLowpass.type = 'lowpass';
      warmLowpass.frequency.value = PEDIATRIC_AUDIO_SAFETY.warmLowpassHz;
      warmLowpass.Q.value = 0.65;

      comfortEq.connect(warmLowpass);
      warmLowpass.connect(masterGain);
      this.comfortEq = comfortEq;
      this.warmLowpass = warmLowpass;
      mixDestination = comfortEq;
    }

    dryBus.connect(mixDestination);

    this.noiseBank = createAudioNoiseBank(ctx);

    if (typeof ctx.createConvolver === 'function') {
      try {
        const reverbSend = ctx.createGain();
        reverbSend.gain.value = 1.0;
        const convolver = ctx.createConvolver();
        convolver.normalize = true;
        convolver.buffer = this.noiseBank.roomIR;
        const reverbWet = ctx.createGain();
        reverbWet.gain.value = PEDIATRIC_AUDIO_SAFETY.roomReverbWetGain;
        reverbSend.connect(convolver);
        convolver.connect(reverbWet);
        reverbWet.connect(mixDestination);
        this.reverbSend = reverbSend;
        this.reverbConvolver = convolver;
      } catch {
        this.reverbSend = null;
        this.reverbConvolver = null;
      }
    }

    if (this.ctx && typeof this.ctx.createDynamicsCompressor === 'function') {
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = PEDIATRIC_AUDIO_SAFETY.limiterThresholdDb;
      limiter.knee.value = PEDIATRIC_AUDIO_SAFETY.limiterKneeDb;
      limiter.ratio.value = PEDIATRIC_AUDIO_SAFETY.limiterRatio;
      limiter.attack.value = PEDIATRIC_AUDIO_SAFETY.limiterAttackSec;
      limiter.release.value = PEDIATRIC_AUDIO_SAFETY.limiterReleaseSec;
      masterGain.connect(limiter);
      limiter.connect(this.ctx.destination);
      this.limiter = limiter;
    } else if (this.ctx) {
      masterGain.connect(this.ctx.destination);
    }

    this.dryBus = dryBus;
    this.masterGain = masterGain;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private playChirpAt(
    startTime: number,
    energy: number,
    bus: AudioCueBus,
    profile: SpeciesAudioProfile,
  ): void {
    const jitter = microJitter(Math.random(), 0.055);
    const baseHz = (420 + energy * 165) * jitter;

    if (profile.id === 'ptero_mini') {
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
    } else if (profile.id === 'trike_baby') {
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
    } else if (profile.id === 'brachio_baby') {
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
    } else {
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
    }
  }

  // =========================================================================
  // 1. Egg Hatching & Arrival
  // =========================================================================

  /** Hollow ceramic-shell knock + delicate crackle + muffled baby peep rising with hatch progress! */
  public playEggTap(progress: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const p = Math.max(0, Math.min(1, progress));

    // Hollow ceramic egg shell knock
    playWoodBlockTap(bus, {
      startTime: now,
      freq: 310 + p * 155,
      gain: 0.18,
      duration: 0.095,
      crispness: 0.55 + p * 0.35,
    });

    // Tiny spiderweb crackle as cracks grow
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

    // Muffled excited baby peep from inside the shell
    const muffledBus = this.getBus({
      ...this.activeSpatial,
      muffleCutoffHz: Math.min(this.activeSpatial.muffleCutoffHz, 1280 + p * 520),
    });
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
  public playHatchPop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const out = routeCueOutput(bus, 0.9);

    // Joyful bubbly cork-pop
    const popOsc = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(185, now);
    popOsc.frequency.exponentialRampToValueAtTime(790, now + 0.11);
    popGain.gain.setValueAtTime(0.001, now);
    popGain.gain.linearRampToValueAtTime(0.24, now + 0.008);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    popOsc.connect(popGain).connect(out);
    popOsc.start(now);
    popOsc.stop(now + 0.17);

    // Shell burst crackle scatter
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

    // Warm storybook harp + celesta welcome bloom (C major7 sparkle)
    CELEBRATION_SIGNATURES.hatchPop.forEach((freq, idx) => {
      const t = now + 0.075 + idx * 0.068;
      playHarpPluck(bus, { freq, startTime: t, duration: 0.42, gain: 0.088 });
      if (idx >= 2) {
        playCelestaNote(bus, { freq: freq * 2, startTime: t + 0.012, duration: 0.36, gain: 0.045 });
      }
    });

    // Sample-accurate baby's first hello chirp (zero setTimeout voice-leak!)
    this.playChirpAt(now + 0.36, 0.96, bus, profile);
  }

  /** Cute muffled baby peep from inside an unhatched egg inviting toddlers to tap! */
  public playEggWigglePeep(taps = 0): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const profile = this.getProfile();
    const muffledBus = this.getBus({
      ...this.activeSpatial,
      muffleCutoffHz: Math.min(this.activeSpatial.muffleCutoffHz, 1050),
    });

    // Tiny shell wobble rattle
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
  // 2. Core 4-Species Expressive Vocals
  // =========================================================================

  public playChirp(energy = 0.7): void {
    if (this.muted || !this.ctx) return;
    this.playChirpAt(this.ctx.currentTime, energy, this.getBus(), this.getProfile());
  }

  /**
   * Warm cozy purr that subtly rises in pitch & harmonic glow as `progress01` builds during petting!
   */
  public playPurr(progress01 = 0): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const out = routeCueOutput(bus, 0.75);
    const p = Math.max(0, Math.min(1, progress01));
    // Gentle +3 semitone bloom across continuous petting bout (Pokémon-Amie / E7 Slow Light delight!)
    const boutLift = Math.pow(2, (p * 3) / 12);

    const carrier = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const outGain = this.ctx.createGain();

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

    const subGain = this.ctx.createGain();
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
  public playGiggle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const jitter = microJitter(Math.random(), 0.045);
    const bases = [540 * jitter, 650 * jitter, 790 * jitter];

    bases.forEach((hz, idx) => {
      playSpeciesVocal(bus, profile, {
        startTime: now + idx * 0.088,
        duration: 0.088,
        baseHz: hz,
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
    });
  }

  /** Expressive species-tailored mini-roar / soaring raptor call with sweeping jaw-open formants! */
  public playTinyRawr(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

    if (profile.id === 'ptero_mini') {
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
    } else if (profile.id === 'brachio_baby') {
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
    } else {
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
    }
  }

  /** Sweet inquisitive "mrrp?" rising formant glide on curious head-tilt! */
  public playCuriousTilt(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    playSpeciesVocal(this.getBus(), this.getProfile(), {
      startTime: now,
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
  public playCozyYawn(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

    playSpeciesVocal(bus, profile, {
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
  public playContentedHum(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const notes = [360, 450];
    notes.forEach((hz, idx) => {
      playSpeciesVocal(bus, profile, {
        startTime: now + idx * 0.13,
        duration: 0.24,
        baseHz: hz,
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
    });
  }

  /** Soft sleepy breathy purr-sigh accompanying floating Zzz letters! */
  public playSleepSigh(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

    playSpeciesVocal(bus, profile, {
      startTime: now,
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
  public playConfusedQuestion(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    playSpeciesVocal(this.getBus(), this.getProfile(), {
      startTime: now,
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
  public playSneakyGiggle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const notes = [490, 620];
    notes.forEach((hz, i) => {
      playSpeciesVocal(bus, profile, {
        startTime: now + i * 0.095,
        duration: 0.095,
        baseHz: hz,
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
    });
  }

  /** Playful bouncy 3-note "Peek-a-BOO!" surprise pop when springing out from under a table! */
  public playPeekabooPop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    // Pop out unmuffled so the reveal feels bright and crisp!
    const crispBus = this.getBus({
      ...this.activeSpatial,
      muffleCutoffHz: 18000,
    });

    playMarimbaNote(crispBus, { freq: 587.33, startTime: now, duration: 0.15, gain: 0.095 });
    playMarimbaNote(crispBus, { freq: 739.99, startTime: now + 0.075, duration: 0.16, gain: 0.105 });
    playCelestaNote(crispBus, { freq: 1046.5, startTime: now + 0.15, duration: 0.34, gain: 0.115 });
    this.playChirpAt(now + 0.145, 1.0, crispBus, profile);
    void bus;
  }

  /** Friendly 2-beat rising "hi-hi!" wave chirp + warm celesta sparkle! */
  public playWaveHello(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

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

  // =========================================================================
  // 3. Tactile Eating, Treats, Tummy Rumble & Cartoon Sneeze
  // =========================================================================

  public playChomp(crunchy = false): void {
    if (this.muted || !this.ctx) return;
    this.playTreatBite(crunchy ? 'biscuit' : 'berry', 1, 2, false);
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    // Second rapid chomp beat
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
  public playTreatBite(treat: TreatType, biteIndex: number, totalBites: number, slowChew = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.45);
    const vp = Math.sqrt(Math.max(0.74, Math.min(1.42, this.voicePitch)));
    const stepPitch =
      (1 + (biteIndex - 1) * 0.075 + (biteIndex >= totalBites ? 0.06 : 0)) * microJitter(Math.random(), 0.04);
    const volScale = slowChew ? 0.78 : 1.0;

    // 1. Jaw-snap body thump / juicy pop
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    if (treat === 'berry') {
      // Wet juicy berry squish-pop!
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240 * stepPitch * vp, now);
      osc.frequency.exponentialRampToValueAtTime(480 * stepPitch * vp, now + 0.032);
      osc.frequency.exponentialRampToValueAtTime(125 * vp, now + (slowChew ? 0.12 : 0.09));
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18 * volScale, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (slowChew ? 0.135 : 0.1));
    } else if (treat === 'pepper') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(390 * vp, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.075);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.19, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240 * stepPitch * vp, now);
      osc.frequency.exponentialRampToValueAtTime(86, now + (slowChew ? 0.105 : 0.082));
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.165 * volScale, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (slowChew ? 0.12 : 0.095));
    }
    osc.connect(gain).connect(out);
    osc.start(now);
    osc.stop(now + 0.15);

    // 2. Layered texture noise from pre-baked noise bank (zero GC!)
    if (treat === 'biscuit') {
      // Double-burst flaky biscuit crunch!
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
    } else if (treat === 'fern' || treat === 'leaf_branch') {
      // Crisp fresh leafy tear + stalk snap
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
    } else if (treat === 'berry') {
      // Juicy wet squish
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
    } else if (treat === 'pepper') {
      // Crisp pepper crunch + fiery steam sizzle!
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
    } else {
      // Splashy silvery fish bite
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
    }
  }

  /** Adorable cartoon ascending "glup!" swallow bubble right on chin-up gulp toss. */
  public playGulp(slowChew = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.5);
    const vp = Math.max(0.76, Math.min(1.36, this.voicePitch));
    const dur = slowChew ? 0.18 : 0.14;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160 * vp, now);
    osc.frequency.exponentialRampToValueAtTime(430 * vp, now + dur * 0.62);
    osc.frequency.exponentialRampToValueAtTime(240 * vp, now + dur);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(slowChew ? 0.135 : 0.165, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.02);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  /** Slower, blissful chewing rhythm on Treat #3 right before the dino's tummy is cozily full! */
  public playSlowChew(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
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

  /** Hilarious cartoon multi-bubble belly gurgle clearly audible on Quest 3 & tablet speakers! */
  public playTummyRumble(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.55);
    const vp = Math.max(0.74, Math.min(1.26, this.voicePitch));

    // Warm modulated low-mid tummy growl
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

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
    bubbleOffsets.forEach((off, idx) => {
      const t = now + off;
      const b = this.ctx!.createOscillator();
      const bg = this.ctx!.createGain();
      b.type = 'sine';
      const f0 = (210 + idx * 45) * vp;
      b.frequency.setValueAtTime(f0, t);
      b.frequency.exponentialRampToValueAtTime(f0 * 1.62, t + 0.065);
      bg.gain.setValueAtTime(0.001, t);
      bg.gain.linearRampToValueAtTime(0.065, t + 0.012);
      bg.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      b.connect(bg).connect(out);
      b.start(t);
      b.stop(t + 0.085);
    });
  }

  /** Comedic 2-beat breathy "ah... ah..." rising sneeze inhale! */
  public playSneezeInhale(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

    // Two adorable breathy rising gasps ("ah... AHH...")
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
  public playSneezeBlast(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const vp = Math.max(0.74, Math.min(1.36, this.voicePitch));

    // Explosive warm puff of air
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

    // Vocal squeak-burst ("CHOO!")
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

    // Cute tiny embarrassed post-sneeze sniffle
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

  // =========================================================================
  // 4. Locomotion, Flight & Tactile Toy Foley
  // =========================================================================

  /** Soft cushioned paw/hoof/talon footstep with subtle surface brush & organic micro-jitter! */
  public playFootstep(): void {
    if (this.muted || !this.ctx) return;
    if (!this.allowThrottled(this.lastFootstepTimeSec, CUE_COOLDOWN_SEC.footstep)) return;
    this.lastFootstepTimeSec = this.ctx.currentTime;

    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const out = routeCueOutput(bus, 0.35);
    const jitter = microJitter(Math.random(), 0.07);

    // Cushioned weight thump
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const f0 = profile.footstepBaseHz * jitter;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(36, f0 * 0.42), now + 0.062);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(profile.footstepGain, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
    osc.connect(gain).connect(out);
    osc.start(now);
    osc.stop(now + 0.08);

    // Soft braided-rug / claw micro-brush texture
    playNoiseLayer(bus, profile.id === 'brachio_baby' ? 'brown' : 'pink', {
      startTime: now,
      duration: 0.045,
      gain: profile.footstepGain * 0.42,
      filterType: 'bandpass',
      freqStart: profile.id === 'ptero_mini' ? 1450 * jitter : 620 * jitter,
      freqEnd: 320,
      q: 1.5,
      attack: 0.004,
      reverbMul: 0.2,
    });
  }

  /** Realistic soft leathery aerodynamic wingbeat whoosh + low air-vortex thump! */
  public playWingFlap(intensity = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.65);
    const jitter = microJitter(Math.random(), 0.06);

    // Air-vortex soft low puff
    const puff = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    puff.type = 'sine';
    puff.frequency.setValueAtTime((115 + intensity * 40) * jitter, now);
    puff.frequency.exponentialRampToValueAtTime(52, now + 0.13);
    pg.gain.setValueAtTime(0.001, now);
    pg.gain.linearRampToValueAtTime(Math.min(0.11, 0.04 + intensity * 0.065), now + 0.03);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    puff.connect(pg).connect(out);
    puff.start(now);
    puff.stop(now + 0.16);

    // Leathery membrane swoop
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

  /** Springy rubber-ball boing + crisp floor slap! */
  public playBallBounce(intensity = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.55);
    const jitter = microJitter(Math.random(), 0.05);
    const base = (175 + intensity * 115) * jitter;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.72, now + 0.05);
    osc.frequency.exponentialRampToValueAtTime(base * 0.88, now + 0.135);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.21, 0.075 + intensity * 0.13), now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.145);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.16);

    // Soft rubber floor slap transient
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
  public playBallCatchYip(): void {
    if (this.muted || !this.ctx) return;
    playSpeciesVocal(this.getBus(), this.getProfile(), {
      startTime: this.ctx.currentTime,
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
  public playBallDropPlop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.45);
    [0, 0.085].forEach((off, idx) => {
      const t = now + off;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 275 : 310, t);
      osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 135 : 185, t + 0.08);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.095 : 0.048, t + 0.007);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + 0.11);
    });
  }

  /** Springy takeoff boing + cute vocal hop-yip when jumping onto or off furniture! */
  public playHopBoing(isUp = true): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const out = routeCueOutput(bus, 0.6);
    const vp = Math.max(0.76, Math.min(1.35, this.voicePitch));

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime((isUp ? 255 : 410) * vp, now);
    osc.frequency.exponentialRampToValueAtTime((isUp ? 545 : 230) * vp, now + 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.095, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.18);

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

  /** Soft playful air whoosh when tossing a ball, ring, melon, or treat! */
  public playThrowWhoosh(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    playNoiseLayer(this.getBus(), 'pink', {
      startTime: now,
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
  public playFireflyChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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

  // =========================================================================
  // 5. Tricks & Emotes
  // =========================================================================

  /** Whirling air-whoosh + bouncy rosewood marimba swirl! */
  public playSpinWhoosh(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
    notes.forEach((f, idx) => {
      playMarimbaNote(bus, { freq: f, startTime: now + idx * 0.088, duration: 0.17, gain: 0.095 });
    });
  }

  /** Crisp tiny high-five smack + sample-accurate joyful species cheer! */
  public playHighFiveSlap(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const tSlap = now + 0.42;

    // Crisp fleshy paw-slap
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
    this.playChirpAt(tSlap + 0.04, 0.96, bus, profile);
  }

  /** Bouncy joyful marimba + woodblock baby dance groove! */
  public playDanceBeat(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [523.25, 659.25, 587.33, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.21;
      playMarimbaNote(bus, { freq, startTime: t, duration: 0.24, gain: 0.11, bendFromRatio: 0.96 });
      if (idx % 2 === 0) {
        playWoodBlockTap(bus, {
          startTime: t + 0.1,
          freq: 720,
          gain: 0.055,
          duration: 0.05,
          crispness: 0.15,
        });
      }
    });
  }

  /** Shy quiet dip followed by big joyful pop-out "BOO!" vocal chirp (sample-accurate!). */
  public playPeekABoo(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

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
    this.playChirpAt(now + 0.82, 1.0, bus, profile);
    playCelestaNote(bus, { freq: 1174.66, startTime: now + 0.84, duration: 0.3, gain: 0.065 });
  }

  /** Bouncy goofy elastic marimba-boing groove for silly_wiggle! */
  public playSillyWiggle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [440, 587.33, 493.88, 659.25, 880];
    notes.forEach((freq, idx) => {
      const t = now + 0.08 + idx * 0.22;
      playMarimbaNote(bus, {
        freq,
        startTime: t,
        duration: 0.22,
        gain: 0.105,
        bendFromRatio: idx % 2 === 0 ? 0.86 : 1.16,
      });
    });
  }

  /** Whimsical storybook harp + celesta "ta-da!" flourish for playful_bow! */
  public playPlayfulBow(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
  public playTailChase(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.7);
    const swirl = [392, 466.16, 523.25, 622.25, 698.46, 783.99];
    swirl.forEach((f, idx) => {
      playMarimbaNote(bus, {
        freq: f,
        startTime: now + 0.16 + idx * 0.13,
        duration: 0.15,
        gain: 0.088,
        bendFromRatio: 0.92,
      });
    });

    // Comical rubbery dizzy stop boing
    const boingT = now + 1.22;
    const boing = this.ctx.createOscillator();
    const vib = this.ctx.createOscillator();
    const vibG = this.ctx.createGain();
    const boingG = this.ctx.createGain();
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
  public playDinoSerenade(harmonyPart: 0 | 1 | 2 = 0): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const baseMelody = [523.25, 587.33, 659.25, 783.99, 659.25, 1046.5];
    const ratio = harmonyPart === 1 ? 1.25 : harmonyPart === 2 ? 0.75 : 1.0;
    const stepSec = 0.27;

    baseMelody.forEach((hz, idx) => {
      const t = now + idx * stepSec;
      const dur = idx === baseMelody.length - 1 ? 0.58 : 0.25;
      playSpeciesVocal(bus, profile, {
        startTime: t,
        duration: dur,
        baseHz: hz * ratio,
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
    });
  }

  // =========================================================================
  // 6. Pterodactyl Aerial & Falconry Cues
  // =========================================================================

  /** Crisp hollow beak clack + watery droplet splash + silvery celesta sparkle! */
  public playFishCatchSnap(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();

    playWoodBlockTap(bus, { startTime: now, freq: 640, gain: 0.2, duration: 0.06, crispness: 0.65 });
    playNoiseLayer(bus, 'pink', {
      startTime: now + 0.015,
      duration: 0.14,
      gain: 0.12,
      filterType: 'bandpass',
      freqStart: 2200,
      freqEnd: 780,
      q: 1.4,
      attack: 0.008,
    });
    const notes = [880, 1174.66, 1567.98];
    notes.forEach((f, idx) => {
      playCelestaNote(bus, { freq: f, startTime: now + 0.03 + idx * 0.048, duration: 0.24, gain: 0.085 });
    });
  }

  /** Swirling dual-band rising air-current whoosh + airy flute glide! */
  public playThermalWhoosh(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 1.15);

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

    const chime = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(392, now);
    chime.frequency.exponentialRampToValueAtTime(784, now + 0.34);
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.07, now + 0.09);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    chime.connect(cg).connect(out);
    chime.start(now);
    chime.stop(now + 0.4);
  }

  /** Joyful soaring syrinx trill + circular wind-whip for 360° barrel roll! */
  public playBarrelRollTrill(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
    notes.forEach((f, idx) => {
      playHarpPluck(bus, { freq: f, startTime: now + idx * 0.062, duration: 0.24, gain: 0.092 });
    });
  }

  /** Realistic layered fleshy double-palm hand clap for Falconry Clap Recall! */
  public playClapSound(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
  public playClapRecallShriek(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + 0.05;
    playSpeciesVocal(this.getBus(), this.getProfile(), {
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
  public playHoopWhooshChime(combo = 1): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
    notes.forEach((f, idx) => {
      playCelestaNote(bus, { freq: f, startTime: now + idx * 0.052, duration: 0.3, gain: 0.095 });
    });
  }

  /** Crystalline faceted amber-gem glint chime! */
  public playTreasureGlint(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    playCelestaNote(bus, { freq: 1046.5, startTime: now, duration: 0.24, gain: 0.088 });
    playCelestaNote(bus, { freq: 1318.51, startTime: now + 0.055, duration: 0.3, gain: 0.092 });
  }

  /** Warm rewarding harp+celesta gift-delivery fanfare for Shiny Amber delivery! */
  public playTreasureDeliverChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, idx) => {
      playHarpPluck(bus, { freq: f, startTime: now + idx * 0.062, duration: 0.36, gain: 0.095 });
    });
    playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.22, duration: 0.36, gain: 0.065 });
  }

  /** Soft silky affectionate avian preening trill + gentle feather brush! */
  public playAvianPreenTrill(zone: 'crest' | 'wing'): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

    playSpeciesVocal(bus, profile, {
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
  public playWallClawCling(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    for (let i = 0; i < 3; i++) {
      playWoodBlockTap(bus, {
        startTime: now + i * 0.036,
        freq: 1220 + i * 180,
        gain: 0.095,
        duration: 0.036,
        crispness: 0.55,
      });
    }
    this.playWingFlap(0.5);
  }

  /** Soft wooden-shelf talon touchdown + proud perched trill! */
  public playHighRoostLand(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    playWoodBlockTap(bus, { startTime: now, freq: 210, gain: 0.12, duration: 0.075, crispness: 0.35 });
    playWoodBlockTap(bus, { startTime: now + 0.04, freq: 340, gain: 0.065, duration: 0.05, crispness: 0.3 });
  }

  /** Gentle feathered touchdown + proud affectionate avian greeting trill on hand perch! */
  public playHandPerchTouchdown(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    this.playWingFlap(0.32);

    const notes = [580, 760];
    notes.forEach((hz, i) => {
      playSpeciesVocal(bus, profile, {
        startTime: now + 0.065 + i * 0.075,
        duration: 0.12,
        baseHz: hz,
        pitchCurve: [
          { at: 0, ratio: 0.96 },
          { at: 1, ratio: 1.18 },
        ],
        gain: 0.09,
        attack: 0.015,
        vibratoScale: 1.2,
      });
    });
  }

  // =========================================================================
  // 7. Triceratops & Brachiosaurus Signature Gimmicks
  // =========================================================================

  /** Playful double hoof-scrape & comical nasal calf-snort before Play-Spar charge! */
  public playSparPawScrape(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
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
  public playSparBoop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.7);

    // Cushioned palm bonk
    const bonk = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    bonk.type = 'sine';
    bonk.frequency.setValueAtTime(235, now);
    bonk.frequency.exponentialRampToValueAtTime(86, now + 0.11);
    bg.gain.setValueAtTime(0.001, now);
    bg.gain.linearRampToValueAtTime(0.22, now + 0.006);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    bonk.connect(bg).connect(out);
    bonk.start(now);
    bonk.stop(now + 0.14);

    // Cartoon elastic recoil boing
    const boing = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    boing.type = 'triangle';
    boing.frequency.setValueAtTime(260, now + 0.055);
    boing.frequency.exponentialRampToValueAtTime(540, now + 0.18);
    og.gain.setValueAtTime(0.001, now + 0.055);
    og.gain.linearRampToValueAtTime(0.11, now + 0.075);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    boing.connect(og).connect(out);
    boing.start(now + 0.055);
    boing.stop(now + 0.26);
  }

  /** Heavy hollow ripe-melon thump when Triceratops bowls the Prehistoric Melon! */
  public playMelonRollNudge(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
  public playBowlingBlocksClatter(pinsKnocked: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
      // Secondary wooden tumble bounce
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
      strikeNotes.forEach((f, idx) => {
        playMarimbaNote(bus, { freq: f, startTime: now + 0.14 + idx * 0.055, duration: 0.32, gain: 0.115 });
      });
      playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.34, duration: 0.4, gain: 0.075 });
    }
  }

  /** Deep warm bassy Triceratops chest purr-rumble + soft frill-scratch rustle! */
  public playFrillPurrRumble(zone: 'frill' | 'horns'): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.7);

    const carrier = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const outGain = this.ctx.createGain();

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

  /** Baby Brachiosaurus Long-Neck Flower Ring-Toss ascending kalimba+harp catch chord (stack 1..3)! */
  public playBrachioRingCatch(stackCount: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const base = stackCount >= 3 ? 659.25 : stackCount === 2 ? 523.25 : 440.0;
    const notes = [base, base * 1.25, base * 1.5];
    notes.forEach((hz, i) => {
      playKalimbaNote(bus, { freq: hz, startTime: now + i * 0.06, duration: 0.3, gain: 0.115 });
    });
    if (stackCount >= 3) {
      playCelestaNote(bus, { freq: base * 2, startTime: now + 0.18, duration: 0.42, gain: 0.075 });
    }
  }

  /** Baby Brachiosaurus celebratory 3-ring floral bell cascade! */
  public playBrachioRingShake(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((hz, i) => {
      playCelestaNote(bus, { freq: hz, startTime: now + i * 0.052, duration: 0.32, gain: 0.088 });
    });
  }

  /** Warm resonant cello-like gentle-giant hum for Cozy Long-Neck Hug! */
  public playBrachioNeckHug(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    playSpeciesVocal(this.getBus(), getSpeciesAudioProfile('brachio_baby'), {
      startTime: now,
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
  public playBrachioStompBeat(beat: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.8);

    // Cushioned plush stomp drum
    const drum = this.ctx.createOscillator();
    const dg = this.ctx.createGain();
    drum.type = 'sine';
    drum.frequency.setValueAtTime(126, now);
    drum.frequency.exponentialRampToValueAtTime(48, now + 0.17);
    dg.gain.setValueAtTime(0.001, now);
    dg.gain.linearRampToValueAtTime(0.18, now + 0.008);
    dg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    drum.connect(dg).connect(out);
    drum.start(now);
    drum.stop(now + 0.22);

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
  public playBrachioPeekOrPuff(isPuff = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    playSpeciesVocal(bus, getSpeciesAudioProfile('brachio_baby'), {
      startTime: now,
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

  // =========================================================================
  // 8. Soap Bubbles, Winter Snowballs & Musical Toys
  // =========================================================================

  /** Crisp wet watery "bloop-pop!" climbing a joyful pentatonic scale on combo streaks! */
  public playBubblePop(sizeTier: 'small' | 'medium' | 'giant' = 'medium', streak = 1): void {
    if (this.muted || !this.ctx) return;
    if (!this.allowThrottled(this.lastBubbleTimeSec, CUE_COOLDOWN_SEC.bubble)) return;
    this.lastBubbleTimeSec = this.ctx.currentTime;

    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.75);
    const scale = CELEBRATION_SIGNATURES.pentatonicC5;
    const scaleHz = scale[Math.max(0, Math.min(scale.length - 1, streak - 1))];
    const tierMul = sizeTier === 'giant' ? 0.64 : sizeTier === 'small' ? 1.24 : 0.92;
    const f0 = scaleHz * tierMul * microJitter(Math.random(), 0.035);

    // Resonant liquid bubble film pop
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0 * 0.62, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 2.08, now + (sizeTier === 'giant' ? 0.08 : 0.058));
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(sizeTier === 'giant' ? 0.19 : 0.16, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + (sizeTier === 'giant' ? 0.12 : 0.088));
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.13);

    // Tiny sparkling water-mist snap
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
  public playBubbleBlow(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
    notes.forEach((freq, idx) => {
      playCelestaNote(bus, { freq, startTime: now + idx * 0.042, duration: 0.16, gain: 0.058 });
    });
  }

  /** Soft sparkly rising bubble-wand shimmer during continuous manipulation! */
  public playBubbleWandShimmer(): void {
    if (this.muted || !this.ctx) return;
    if (!this.allowThrottled(this.lastBubbleTimeSec, CUE_COOLDOWN_SEC.bubble)) return;
    this.lastBubbleTimeSec = this.ctx.currentTime;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const scale = CELEBRATION_SIGNATURES.pentatonicC5;
    const hz = scale[Math.floor(Math.random() * scale.length)];
    playCelestaNote(bus, { freq: hz * 1.25, startTime: now, duration: 0.16, gain: 0.048 });
  }

  /** Sparkling metallic sleigh-bell cluster shake for Winter Santa outfit! */
  public playSleighBellJingle(soft = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const bellFreqs = soft ? [2093, 2637, 3136] : [1760, 2093, 2637, 3136, 3951];
    bellFreqs.forEach((hz, i) => {
      playCelestaNote(bus, {
        freq: hz * microJitter(Math.random(), 0.02),
        startTime: now + i * (soft ? 0.03 : 0.038),
        duration: soft ? 0.16 : 0.25,
        gain: soft ? 0.032 : 0.048,
        reverbMul: 1.2,
      });
    });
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

  /** Soft powdery snow POOF impact (pink+crackle snow puff + plush low thump!). */
  public playSnowPoof(big = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.7);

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

    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(big ? 150 : 190, now);
    thump.frequency.exponentialRampToValueAtTime(56, now + (big ? 0.14 : 0.085));
    tg.gain.setValueAtTime(0.001, now);
    tg.gain.linearRampToValueAtTime(big ? 0.17 : 0.105, now + 0.007);
    tg.gain.exponentialRampToValueAtTime(0.001, now + (big ? 0.16 : 0.095));
    thump.connect(tg).connect(out);
    thump.start(now);
    thump.stop(now + 0.18);
  }

  /** Authentic crisp packing-snow crunch as Triceratops rolls a growing giant snowball! */
  public playSnowCrunchRoll(): void {
    if (this.muted || !this.ctx) return;
    playNoiseLayer(this.getBus(), 'crackle', {
      startTime: this.ctx.currentTime,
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
  public playBrainFreezeShiver(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

    playSpeciesVocal(bus, profile, {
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

    // Rapid comical chattering baby teeth!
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
  public playSnowFling(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.55);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.115, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.18);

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
  public playSnowmanBuildChime(stage: 1 | 2 | 3): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const chord =
      stage === 1
        ? [587.33, 880]
        : stage === 2
          ? [659.25, 880, 1174.66]
          : [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((hz, i) => {
      playCelestaNote(bus, { freq: hz, startTime: now + i * 0.058, duration: 0.36, gain: 0.09 });
    });
    if (stage === 3) {
      this.playSleighBellJingle(true);
    }
  }

  /** Epic powdery snow burst + sleigh-bell cascade + joyful species giggle on Snowman Smash! */
  public playSnowmanSmash(): void {
    this.playSnowPoof(true);
    this.playSleighBellJingle(false);
    this.playGiggle();
  }

  /** Lv 7 Musical Rainbow Fetch Ball rosewood marimba + celesta sparkle bounce! */
  public playRainbowBallChime(noteIndex: number, intensity = 0.8): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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

  /** Lv 8 Interactive Floor Mini-Xylophone resonant rosewood bar strike (6 pentatonic bars C5..C6)! */
  public playXylophoneBar(barIndex: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const barFreqs = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const hz = barFreqs[Math.max(0, Math.min(barFreqs.length - 1, barIndex))];
    playMarimbaNote(bus, { freq: hz, startTime: now, duration: 0.44, gain: 0.155, reverbMul: 1.15 });
  }

  // =========================================================================
  // 9. Distinct Celebration & Progression Signatures
  // =========================================================================

  /** Cheerful 3-note celesta+harp sparkle on Mood Match! */
  public playMoodMatchChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    CELEBRATION_SIGNATURES.moodMatch.forEach((freq, idx) => {
      playCelestaNote(bus, { freq, startTime: now + idx * 0.06, duration: 0.28, gain: 0.082 });
    });
  }

  /** Warm celebratory harp+kalimba triad when fulfilling a dino's Thought Bubble! */
  public playThoughtFulfilledChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [659.25, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      playHarpPluck(bus, { freq, startTime: now + idx * 0.055, duration: 0.3, gain: 0.088 });
    });
  }

  /** Sunlit F-Lydian marimba + harp bloom celebrating a Daily Golden Heart Stamp! */
  public playGoldenStampChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    CELEBRATION_SIGNATURES.goldenStamp.forEach((hz, i) => {
      const t = now + i * 0.066;
      playMarimbaNote(bus, { freq: hz, startTime: t, duration: 0.36, gain: 0.105 });
      if (i >= 2) {
        playHarpPluck(bus, { freq: hz * 2, startTime: t + 0.015, duration: 0.38, gain: 0.048 });
      }
    });
  }

  /** Sparkling D-major storybook harp arpeggio for First-Moment Milestone Stickers! */
  public playMilestoneStickerChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    CELEBRATION_SIGNATURES.milestoneSticker.forEach((hz, i) => {
      const t = now + i * 0.055;
      playHarpPluck(bus, { freq: hz, startTime: t, duration: 0.36, gain: 0.092 });
      if (i >= 3) {
        playCelestaNote(bus, { freq: hz, startTime: t + 0.01, duration: 0.4, gain: 0.055 });
      }
    });
  }

  /** Grand G-major storybook Bond Level Up fanfare (warm marimba bass + shimmering celesta crown)! */
  public playLevelUpFanfare(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    CELEBRATION_SIGNATURES.bondLevelUp.forEach((freq, idx) => {
      const t = now + idx * 0.078;
      playMarimbaNote(bus, { freq, startTime: t, duration: 0.38, gain: 0.115 });
      playHarpPluck(bus, { freq: freq * 1.5, startTime: t + 0.018, duration: 0.42, gain: 0.052 });
    });
    playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.44, duration: 0.56, gain: 0.088 });
  }

  /** Delicate music-box celesta sparkle for Keepsake unlocks! */
  public playKeepsakeUnlockChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    CELEBRATION_SIGNATURES.keepsakeUnlock.forEach((hz, i) => {
      playCelestaNote(bus, { freq: hz, startTime: now + i * 0.068, duration: 0.48, gain: 0.088 });
    });
  }

  /** Joyous A-major homecoming harp + marimba flourish for Welcome-Back Reunion Spark! */
  public playReunionSparkFanfare(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    CELEBRATION_SIGNATURES.reunionSpark.forEach((hz, i) => {
      const t = now + i * 0.072;
      playHarpPluck(bus, { freq: hz, startTime: t, duration: 0.44, gain: 0.095 });
      if (i === 0 || i === 4) {
        playMarimbaNote(bus, { freq: hz * 0.5, startTime: t, duration: 0.38, gain: 0.075 });
      }
    });
  }

  /** Warm twin-harmony celebration when Playdate dinos reach Best Buddies or Pack Family! */
  public playHerdTierFanfare(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    CELEBRATION_SIGNATURES.herdTierPairs.forEach(([a, b], i) => {
      const t = now + i * 0.1;
      playMarimbaNote(bus, { freq: a, startTime: t, duration: 0.34, gain: 0.085 });
      playHarpPluck(bus, { freq: b, startTime: t + 0.015, duration: 0.38, gain: 0.078 });
    });
  }

  /** Warm twinkling celesta+harp fanfare for Lv 7+ Welcome-Home Gift Drop! */
  public playWelcomeGiftDrop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [587.33, 783.99, 987.77, 1174.66];
    notes.forEach((hz, i) => {
      playHarpPluck(bus, { freq: hz, startTime: now + i * 0.072, duration: 0.38, gain: 0.095 });
    });
    playCelestaNote(bus, { freq: 1567.98, startTime: now + 0.25, duration: 0.42, gain: 0.068 });
  }

  /** Light warm marimba plink for regular Extended-Play hearts & progressive bout shimmer. */
  public playWarmPlink(step = 0): void {
    if (this.muted || !this.ctx) return;
    const scale = CELEBRATION_SIGNATURES.pentatonicC5;
    const hz = scale[Math.abs(step) % 5];
    playMarimbaNote(this.getBus(), {
      freq: hz,
      startTime: this.ctx.currentTime,
      duration: 0.18,
      gain: 0.068,
    });
  }

  /** Warm 2-note curiosity bell when a new Golden Desire Thought Bubble appears! */
  public playDesireChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const vp = Math.max(0.84, Math.min(1.24, this.voicePitch));
    playCelestaNote(bus, { freq: 659.25 * vp, startTime: now, duration: 0.24, gain: 0.062 });
    playCelestaNote(bus, { freq: 880.0 * vp, startTime: now + 0.085, duration: 0.3, gain: 0.07 });
  }

  /** Bright ascending marimba cascade when tossing a Playdate Picnic Snack Scatter! */
  public playPicnicScatter(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      playMarimbaNote(bus, {
        freq,
        startTime: now + idx * 0.054,
        duration: 0.22,
        gain: 0.1,
        bendFromRatio: 0.95,
      });
    });
  }

  /** Crisp mechanical camera shutter double-click + bright flash sparkle! */
  public playPhotoShutter(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus(NEUTRAL_SPATIAL_PARAMS);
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

  // =========================================================================
  // 10. Storybook Menu UI Pops (<= 50 ms Instant Multimodal Ack)
  // =========================================================================

  /** Soft cozy rosewood-marimba tap pop for kid menu buttons (centered, never harsh!). */
  public playUiPop(pitchScale = 1.0): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    if (!this.allowThrottled(this.lastUiTimeSec, CUE_COOLDOWN_SEC.ui)) return;
    this.lastUiTimeSec = this.ctx.currentTime;

    const base = 520 * Math.max(0.7, Math.min(1.5, pitchScale)) * microJitter(Math.random(), 0.025);
    playMarimbaNote(this.getBus(NEUTRAL_SPATIAL_PARAMS), {
      freq: base,
      startTime: this.ctx.currentTime,
      duration: 0.095,
      gain: 0.078,
      bendFromRatio: 0.92,
      reverbMul: 0.45,
    });
  }

  /** Warm ascending two-note harp/marimba bloom when opening a tray, drawer, or modal. */
  public playUiOpen(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus(NEUTRAL_SPATIAL_PARAMS);
    playMarimbaNote(bus, { freq: 440, startTime: now, duration: 0.14, gain: 0.068, reverbMul: 0.55 });
    playHarpPluck(bus, { freq: 659.25, startTime: now + 0.045, duration: 0.22, gain: 0.068, reverbMul: 0.7 });
  }

  /** Playful sparkling celesta chime when tapping a "Next Surprise!" mystery gift tile. */
  public playUiMysteryShimmer(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus(NEUTRAL_SPATIAL_PARAMS);
    const notes = [587.33, 739.99, 987.77, 1318.51];
    notes.forEach((hz, i) => {
      playCelestaNote(bus, { freq: hz, startTime: now + i * 0.05, duration: 0.22, gain: 0.062 });
    });
  }

  // =========================================================================
  // 11. Interactive Cozy Floor Nest Toy-Box & 3D Living Room Props
  // =========================================================================

  /** Cozy velvet harp lullaby triad when patting the nest cushion to tuck in or wake up! */
  public playNestTuckInLullaby(isWake = false): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = isWake ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 587.33, 493.88, 392.0];
    notes.forEach((hz, i) => {
      const t = now + i * (isWake ? 0.075 : 0.12);
      playHarpPluck(bus, { freq: hz, startTime: t, duration: isWake ? 0.36 : 0.52, gain: 0.088 });
      if (i === notes.length - 1) {
        playCelestaNote(bus, { freq: hz * 2, startTime: t + 0.02, duration: 0.48, gain: 0.042 });
      }
    });
  }

  /** Soft leafy pink-noise brush + twin twinkling firefly celesta bells when poking Lv 2 Nest Ferns. */
  public playNestFernRustle(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    if (!this.allowThrottled(this.lastRustleTimeSec, CUE_COOLDOWN_SEC.rustle)) return;
    this.lastRustleTimeSec = this.ctx.currentTime;

    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
  public playNestBlossomPop(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [659.25, 880.0, 1174.66];
    notes.forEach((hz, i) => {
      playHarpPluck(bus, { freq: hz, startTime: now + i * 0.048, duration: 0.28, gain: 0.078 });
    });
  }

  /** Warm hollow wooden kalimba/mushroom drum note when poking the 6 Lv 6 Musical Toadstools! */
  public playNestToadstoolNote(freqHz: number): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const base = Math.max(260, Math.min(1800, freqHz));
    playKalimbaNote(this.getBus(), {
      freq: base,
      startTime: this.ctx.currentTime,
      duration: 0.38,
      gain: 0.145,
    });
  }

  /** Liquid water-droplet plop + shimmering wishing harmonic when splashing Lv 7 Wishing Pond! */
  public playNestPondSplash(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 1.15);

    const drop = this.ctx.createOscillator();
    const gd = this.ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(380, now);
    drop.frequency.exponentialRampToValueAtTime(1020, now + 0.095);
    gd.gain.setValueAtTime(0.001, now);
    gd.gain.linearRampToValueAtTime(0.12, now + 0.01);
    gd.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    drop.connect(gd).connect(out);
    drop.start(now);
    drop.stop(now + 0.16);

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
  public playNestAuroraChime(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [783.99, 987.77, 1174.66, 1567.98, 1975.53];
    notes.forEach((hz, i) => {
      playCelestaNote(bus, {
        freq: hz,
        startTime: now + i * 0.062,
        duration: 0.48,
        gain: 0.062,
        reverbMul: 1.5,
      });
    });
  }

  /** Magical botanical harp glissando celebrating a sprouting Lv 2–8 Nest Bloom Ceremony! */
  public playNestBloomFanfare(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    CELEBRATION_SIGNATURES.nestBloom.forEach((hz, i) => {
      const t = now + i * 0.062;
      playHarpPluck(bus, { freq: hz, startTime: t, duration: 0.46, gain: 0.088 });
      if (i >= 4) {
        playCelestaNote(bus, { freq: hz * 2, startTime: t + 0.012, duration: 0.4, gain: 0.042 });
      }
    });
  }

  /** Delicate music-box treasure glint when tapping the Keepsake Treasure Nook or Stamp Tablets. */
  public playNestKeepsakeChime(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = [880.0, 1174.66, 1396.91];
    notes.forEach((hz, i) => {
      playCelestaNote(bus, { freq: hz, startTime: now + i * 0.055, duration: 0.34, gain: 0.072 });
    });
  }

  /** Crisp brass pull-chain click + warm amber glow chord when toggling the 3D Living Room lamp! */
  public playLampSwitch(lampOn: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();

    playWoodBlockTap(bus, {
      startTime: now,
      freq: lampOn ? 1420 : 1080,
      gain: 0.11,
      duration: 0.036,
      crispness: 0.55,
    });
    const freqs = lampOn ? [523.25, 659.25] : [587.33, 440.0];
    freqs.forEach((hz, i) => {
      playHarpPluck(bus, { freq: hz, startTime: now + 0.025 + i * 0.055, duration: 0.28, gain: 0.058 });
    });
  }

  /** Airy storybook window breeze swell + gentle pentatonic wind-chime flutter! */
  public playWindowBreeze(winter: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
    chimes.forEach((hz, i) => {
      playCelestaNote(bus, { freq: hz, startTime: now + 0.07 + i * 0.09, duration: 0.38, gain: 0.048 });
    });
  }

  /** Warm carved-oak wall clock chime cycling Morning / Golden Hour / Cozy Night! */
  public playRoomClockChime(modeIndex: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const chords = [
      [523.25, 659.25, 783.99], // Morning: bright C major
      [440.0, 554.37, 659.25], // Golden Hour: warm A major
      [392.0, 493.88, 587.33], // Cozy Night: dreamy G lullaby
    ];
    const notes = chords[((modeIndex % chords.length) + chords.length) % chords.length];
    notes.forEach((hz, i) => {
      playKalimbaNote(bus, {
        freq: hz,
        startTime: now + i * 0.11,
        duration: 0.42,
        gain: 0.085,
        reverbMul: 1.3,
      });
    });
  }

  /** Soft cozy fabric puff + plush springy sofa cushion squish! */
  public playCushionSquish(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.45);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(215, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.085);
    osc.frequency.exponentialRampToValueAtTime(255, now + 0.165);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.085, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.185);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + 0.2);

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
  public playBasketRustle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
  public playRecordNeedleDrop(starting: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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
    notes.forEach((hz, i) => {
      playHarpPluck(bus, { freq: hz, startTime: now + 0.05 + i * 0.055, duration: 0.28, gain: 0.055 });
    });
  }

  /** Plays a single zero-GC acoustic note from the back-left living room Record Player! */
  public playRecordBeatNote(
    instrument: 'marimba' | 'kalimba' | 'celesta' | 'harp',
    freqHz: number,
    duration: number,
    gain: number,
  ): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    if (instrument === 'marimba') {
      playMarimbaNote(bus, { freq: freqHz, startTime: now, duration, gain, reverbMul: 1.1 });
    } else if (instrument === 'kalimba') {
      playKalimbaNote(bus, { freq: freqHz, startTime: now, duration, gain, reverbMul: 1.25 });
    } else if (instrument === 'celesta') {
      playCelestaNote(bus, { freq: freqHz, startTime: now, duration, gain, reverbMul: 1.35 });
    } else {
      playHarpPluck(bus, { freq: freqHz, startTime: now, duration, gain, reverbMul: 1.2 });
    }
  }

  /** Dreamy shimmering celestial chime when toggling the back-right Starlight Projector Globe! */
  public playStarProjectorToggle(on: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const notes = on ? [523.25, 659.25, 783.99, 1046.5, 1318.51] : [1046.5, 783.99, 523.25];
    notes.forEach((hz, i) => {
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
    });
  }

  /** Playful storybook 2-note wooden Cuckoo-Birdie chirp ("cuck-oo!") atop the wall clock! */
  public playCuckooChirp(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.95);
    const notes: readonly [number, number, number][] = [
      [0.24, 987.77, 0.13], // B5 ("cuck-")
      [0.44, 783.99, 0.2], // G5 ("-oo!")
    ];
    for (const [offset, freq, dur] of notes) {
      const t = now + offset;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * 1.03, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + dur * 0.7);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.088, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  /** Sparkling storybook stamp-board chime scaling cleanly with today's earned Daily Golden Stamps! */
  public playCorkboardChime(earnedCount: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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

  /** Playdate 2.0: Crisp carved-oak drum tap + shimmering golden brass jingle zills (`toy_tambourine`)! */
  public playTambourineJingle(accent = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const out = routeCueOutput(bus, 0.72);

    // Warm parchment drumhead thump
    const head = this.ctx.createOscillator();
    const hg = this.ctx.createGain();
    head.type = 'triangle';
    head.frequency.setValueAtTime(accent ? 245 : 210, now);
    head.frequency.exponentialRampToValueAtTime(118, now + 0.09);
    hg.gain.setValueAtTime(0.001, now);
    hg.gain.linearRampToValueAtTime(accent ? 0.16 : 0.12, now + 0.006);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    head.connect(hg).connect(out);
    head.start(now);
    head.stop(now + 0.12);

    // Metallic brass jingle shimmer (high-band filtered crackle + twin harmonic pings)
    playNoiseLayer(bus, 'crackle', {
      startTime: now + 0.004,
      duration: accent ? 0.24 : 0.16,
      gain: accent ? 0.09 : 0.065,
      filterType: 'bandpass',
      freqStart: 4200,
      freqEnd: 5800,
      q: 2.4,
      attack: 0.008,
    });
    const zills = accent ? [2637.0, 3136.0, 3951.0] : [2637.0, 3520.0];
    zills.forEach((hz, i) => {
      playCelestaNote(bus, {
        freq: hz,
        startTime: now + i * 0.018,
        duration: accent ? 0.2 : 0.13,
        gain: accent ? 0.048 : 0.036,
      });
    });
  }

  /** Playdate 2.0: Ascending pentatonic marimba bounce chime for Dino Pass-Around Fetch combos! */
  public playPassBounceChime(comboStep: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const idx = Math.max(0, Math.min(pentatonic.length - 1, comboStep - 1));
    const root = pentatonic[idx];
    playKalimbaNote(bus, { freq: root, startTime: now, duration: 0.24, gain: 0.12 });
    playCelestaNote(bus, { freq: root * 1.5, startTime: now + 0.055, duration: 0.26, gain: 0.065 });
  }

  /** Playdate 2.0: Warm pentatonic Slow-Pet Lullaby hum (E7 Slow Light calm bedtime cue!). */
  public playLullabyHum(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    [329.63, 392.0, 493.88].forEach((hz, i) => {
      playCelestaNote(bus, {
        freq: hz,
        startTime: now + i * 0.14,
        duration: 0.52,
        gain: 0.055,
      });
    });
  }

  /** Playdate 2.0: Brachio ↔ Ptero "Sky-High Nose Boop" duet harmonic trill! */
  public playSkyBoopDuet(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    // Low gentle Brachio bass hum + high shimmering Ptero trill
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

  /**
   * Playdate 2.0 Band Jam: Cheerful 3-tap acoustic count-in + bright welcome chord
   * as dinos trot to their instruments!
   */
  public playBandCountIn(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    // Crisp upbeat 1-2-3 woody drumstick count-in!
    playWoodBlockTap(bus, { startTime: now, freq: 620, gain: 0.1, duration: 0.06, crispness: 0.4 });
    playWoodBlockTap(bus, { startTime: now + 0.17, freq: 620, gain: 0.1, duration: 0.06, crispness: 0.4 });
    playWoodBlockTap(bus, { startTime: now + 0.34, freq: 780, gain: 0.125, duration: 0.07, crispness: 0.45 });
    playTambourineHit(bus, { startTime: now + 0.48, stroke: 'accent', gain: 0.11 });
    playBambooChimeNote(bus, { freq: 523.25, startTime: now + 0.49, duration: 0.42, gain: 0.07 });
    playBambooChimeNote(bus, { freq: 659.25, startTime: now + 0.55, duration: 0.42, gain: 0.068 });
    playBambooChimeNote(bus, { freq: 783.99, startTime: now + 0.61, duration: 0.46, gain: 0.072 });
  }

  /**
   * Playdate 2.0 Band Jam: Live 120 BPM acoustic groove step for one arrived dinosaur's real 3D instrument!
   * Spatially panned to that dinosaur's world position when wrapped in `withWorldSource(...)`.
   */
  public playBandStep(ev: BandStepEvent): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const vel = Math.max(0.2, Math.min(1.25, ev.velocity));

    if (ev.speciesId === 'rex_baby') {
      if (ev.bongoStroke) {
        playBongoHit(bus, {
          startTime: now,
          stroke: ev.bongoStroke,
          gain: 0.135 * vel,
        });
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
      return;
    }

    if (ev.speciesId === 'trike_baby') {
      if (ev.tambourineStroke) {
        playTambourineHit(bus, {
          startTime: now,
          stroke: ev.tambourineStroke,
          gain: 0.115 * vel,
        });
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
      return;
    }

    if (ev.speciesId === 'brachio_baby') {
      if (ev.bassHz) {
        playPlushBassNote(bus, {
          freq: ev.bassHz,
          startTime: now,
          duration: 0.38,
          gain: 0.145 * vel,
        });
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
      return;
    }

    // `ptero_mini` — Soaring Golden Bamboo Pan-Flute lead melody!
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
  }

  /**
   * Playdate 2.0 Band Jam: Conductor Accent shimmer & sparkle chord on `Z` / Quest 3 tambourine shake!
   */
  public playBandConductorAccent(beatIndex: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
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

  /**
   * Playdate 2.0 Band Jam: Warm "Ta-Da!" 2-chord Storybook Finale Cadence when the band finishes its set!
   */
  public playBandFinaleCadence(activeSpecies: readonly SpeciesId[]): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();

    // Beat 1: Bright G major pickup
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

    // Beat 2: Radiant C major "Ta-Da!" resolution + pan-flute flourish + happy mini-cheers!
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
    // Quick joyful cheer voices from up to 2 participating dinos!
    const cheerCount = Math.min(2, activeSpecies.length);
    for (let i = 0; i < cheerCount; i++) {
      const sid = activeSpecies[i];
      const prof = getSpeciesAudioProfile(sid);
      playSpeciesVocal(bus, prof, {
        startTime: t2 + 0.12 + i * 0.09,
        duration: 0.26,
        baseHz: sid === 'ptero_mini' ? 760 : sid === 'brachio_baby' ? 245 : sid === 'trike_baby' ? 290 : 370,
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

  /**
   * Playdate 2.0: Distinct 4-part Dino Band Jam species Solo Riff / beat accent matched to each dino's real instrument!
   */
  public playBandSpeciesRiff(speciesId: SpeciesId, beatIndex: number, isSolo: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();

    if (isSolo) {
      const seq = getBandSoloRiffSequence(speciesId);
      for (let i = 0; i < seq.length; i++) {
        const n = seq[i];
        const t = now + n.delaySec;
        if (speciesId === 'rex_baby') {
          playBongoHit(bus, { startTime: t, stroke: n.bongoStroke ?? 'high', gain: 0.15 * n.velocity });
        } else if (speciesId === 'trike_baby') {
          playTambourineHit(bus, {
            startTime: t,
            stroke: n.tambourineStroke ?? 'accent',
            gain: 0.135 * n.velocity,
          });
        } else if (speciesId === 'brachio_baby') {
          if (i === 0) {
            playPlushBassNote(bus, { freq: 130.81, startTime: t, duration: 0.48, gain: 0.16 });
          }
          playBambooChimeNote(bus, {
            freq: n.freqHz,
            startTime: t,
            duration: n.durationSec,
            gain: 0.105 * n.velocity,
          });
        } else {
          playPanFluteNote(bus, {
            freq: n.freqHz,
            startTime: t,
            duration: n.durationSec,
            gain: 0.12 * n.velocity,
          });
        }
      }
      // Signature joyful dino exclamation crowning every Solo Riff!
      const prof = getSpeciesAudioProfile(speciesId);
      playSpeciesVocal(bus, prof, {
        startTime: now + 0.36,
        duration: 0.3,
        baseHz:
          speciesId === 'ptero_mini'
            ? 740
            : speciesId === 'brachio_baby'
              ? 240
              : speciesId === 'trike_baby'
                ? 285
                : 355,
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

    // Crisp non-solo accent hit matched to each dino's real instrument
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const hz = scale[beatIndex % scale.length];
    if (speciesId === 'brachio_baby') {
      playPlushBassNote(bus, { freq: 130.81, startTime: now, duration: 0.34, gain: 0.13 });
      playBambooChimeNote(bus, { freq: hz, startTime: now + 0.02, duration: 0.42, gain: 0.082 });
    } else if (speciesId === 'trike_baby') {
      playTambourineHit(bus, { startTime: now, stroke: 'thump', gain: 0.11 });
    } else if (speciesId === 'ptero_mini') {
      playPanFluteNote(bus, { freq: hz, startTime: now, duration: 0.24, gain: 0.095 });
    } else {
      playBongoHit(bus, {
        startTime: now,
        stroke: beatIndex % 2 === 0 ? 'low' : 'high',
        gain: 0.125,
      });
    }
  }

  /** Playful Baby T-Rex jaw-clamp onto the Tug-of-War Rope! */
  public playTugBite(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

    playWoodBlockTap(bus, { startTime: now, freq: 310, gain: 0.12, duration: 0.055, crispness: 0.25 });
    playSpeciesVocal(bus, profile, {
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
  public playTugGrowlCreak(tension01: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();
    const t = Math.max(0, Math.min(1, tension01));

    // Playful low muffled terrier "grrr-rawr!" growl
    playSpeciesVocal(bus, profile, {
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

    // Subtle woven rope stretch creak using shared noise buffer!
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
  public playTugPopBoing(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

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
    this.playChirpAt(now + 0.12, 0.96, bus, profile);
  }

  /** Hilarious soft cushioned rump-plop + delighted baby giggle when Rex tumbles backward! */
  public playTugTumblePlop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bus = this.getBus();
    const profile = this.getProfile();

    // Cushioned comedic boing-thump on rump landing
    playPlushBassNote(bus, { freq: 110, startTime: now, duration: 0.24, gain: 0.16 });
    playMarimbaNote(bus, {
      freq: 220,
      startTime: now + 0.02,
      duration: 0.22,
      gain: 0.11,
      bendFromRatio: 1.38,
    });
    // Happy bouncy giggle chirp right after the plop!
    this.playChirpAt(now + 0.18, 0.95, bus, profile);
    playCelestaNote(bus, { freq: 880, startTime: now + 0.24, duration: 0.28, gain: 0.07 });
    playCelestaNote(bus, { freq: 1174.66, startTime: now + 0.33, duration: 0.3, gain: 0.075 });
  }
}
