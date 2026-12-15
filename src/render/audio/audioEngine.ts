import {
  computeSpatialAudioParamsInto,
  CUE_COOLDOWN_SEC,
  type CueCooldownCategory,
  getSpeciesAudioProfile,
  type ListenerPose,
  NEUTRAL_SPATIAL_PARAMS,
  PEDIATRIC_AUDIO_SAFETY,
  type SpatialAudioParams,
  type SpeciesAudioProfile,
} from '../../core/audio/audioDesign.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import { type AudioCueBus, type AudioNoiseBank, createAudioNoiseBank } from './audioInstruments.ts';
import { type BandCues, createBandCues } from './bandAndMusicCues.ts';
import { createGimmickCues, type GimmickCues } from './speciesGimmickCues.ts';
import { createToyCues, type ToyCues } from './toyAndFoodCues.ts';
import type { AudioBusContext } from './types.ts';
import { createVocalCues, type VocalCues } from './vocalCues.ts';
import { createWorldCues, type WorldCues } from './worldAndUiCues.ts';

function cloneNeutralSpatial(): SpatialAudioParams {
  return {
    pan: NEUTRAL_SPATIAL_PARAMS.pan,
    distanceGain: NEUTRAL_SPATIAL_PARAMS.distanceGain,
    muffleCutoffHz: NEUTRAL_SPATIAL_PARAMS.muffleCutoffHz,
    reverbSend: NEUTRAL_SPATIAL_PARAMS.reverbSend,
    isBehind: NEUTRAL_SPATIAL_PARAMS.isBehind,
  };
}

/**
 * Storybook Acoustic Toy-Box Web Audio Engine (Mastering, Spatial Scoping & Lifecycle Deep Module).
 *
 * 100% procedural Web Audio with zero external downloads (instant offline PWA):
 * - Pediatric ear-safety mastering chain:
 *   `dryBus + warmRoomReverb -> comfortEQ (-2.8 dB @ 3.6 kHz) -> warmLowpass (11.2 kHz) -> masterGain -> DynamicsCompressorNode (-6 dB) -> destination`
 * - Pre-baked zero-GC multi-color noise bank (`white`, `pink`, `brown`, `crackle`) + cozy living-room stereo impulse response
 * - 5 typed domain sub-facades (`world`, `vocals`, `toys`, `gimmicks`, `band`) constructed once over one shared `canEmit()` gate
 * - Zero-GC stack-backed species & spatial source scoping (`push*`/`pop*`), passive document-level gesture unlock,
 *   suspended/interrupted-context auto-resume, smooth mute ramp, and clean `dispose()`.
 */
export class AudioEngine {
  private static readonly INITIAL_SCOPE_DEPTH = 16;

  private ctx: AudioContext | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private reverbConvolver: ConvolverNode | null = null;
  private reverbConnected = false;
  private comfortEq: BiquadFilterNode | null = null;
  private warmLowpass: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterVolume = 0.85;
  private noiseBank: AudioNoiseBank | null = null;
  private muted = false;
  private unlockedOnce = false;
  private disposed = false;
  private gestureListenersAttached = false;
  private activeSpeciesId: SpeciesId = 'rex_baby';
  private listenerInitialized = false;

  private readonly speciesStack: SpeciesId[] = Array.from(
    { length: AudioEngine.INITIAL_SCOPE_DEPTH },
    () => 'rex_baby',
  );
  private speciesStackDepth = 0;

  private readonly spatialStack: SpatialAudioParams[] = Array.from(
    { length: AudioEngine.INITIAL_SCOPE_DEPTH + 1 },
    () => cloneNeutralSpatial(),
  );
  private spatialStackDepth = 0;
  private activeSpatial: SpatialAudioParams = this.spatialStack[0];
  private readonly muffleSpatialScratch: SpatialAudioParams = cloneNeutralSpatial();

  private readonly listenerPose: ListenerPose = {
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

  private readonly lastCueTimeSec: Record<CueCooldownCategory, number> = {
    footstep: -10,
    chirp: -10,
    bubble: -10,
    ui: -10,
    rustle: -10,
  };

  /** Pre-allocated zero-GC context facade passed to modular cue packs. */
  private readonly busCtx: AudioBusContext;
  /** Reused zero-GC `AudioCueBus` scratch returned by `getBus()`. */
  private busScratch: AudioCueBus | null = null;

  /** 1. Egg Hatching, UI, Nest & Living Room World Cues. */
  public readonly world: WorldCues;
  /** 2. Core 4-Species Expressive Vocals, Emotes & Locomotion. */
  public readonly vocals: VocalCues;
  /** 3. Treats, Toys, Bubbles, Snowballs & Tug-of-War Rope. */
  public readonly toys: ToyCues;
  /** 4. Species-Exclusive Gimmicks (Pterodactyl, Triceratops, Brachiosaurus). */
  public readonly gimmicks: GimmickCues;
  /** 5. Band Jam Orchestra, Instruments & Progression Celebrations. */
  public readonly band: BandCues;

  private readonly onUserGestureUnlock = (): void => {
    this.unlock();
  };

  constructor() {
    const readCtx = (): AudioContext => {
      if (!this.ctx) throw new Error('AudioContext not initialized');
      return this.ctx;
    };
    const readSpeciesId = (): SpeciesId => this.activeSpeciesId;
    const readSpatial = (): SpatialAudioParams => this.activeSpatial;
    const getBus = (spatialOverride?: SpatialAudioParams): AudioCueBus => this.getBus(spatialOverride);
    const getBusWithMuffleCutoff = (muffleCutoffHz: number): AudioCueBus =>
      this.getBusWithMuffleCutoff(muffleCutoffHz);
    const tryConsumeCooldown = (category: CueCooldownCategory): boolean => this.tryConsumeCooldown(category);
    const recordCooldown = (category: CueCooldownCategory): void => this.recordCooldown(category);

    this.busCtx = {
      get ctx(): AudioContext {
        return readCtx();
      },
      get profile(): SpeciesAudioProfile {
        return getSpeciesAudioProfile(readSpeciesId());
      },
      get activeSpatial(): SpatialAudioParams {
        return readSpatial();
      },
      getBus,
      getBusWithMuffleCutoff,
      tryConsumeCooldown,
      recordCooldown,
    };

    const canEmit = (autoUnlock = false): boolean => this.canEmit(autoUnlock);
    this.world = createWorldCues(this.busCtx, canEmit);
    this.vocals = createVocalCues(this.busCtx, canEmit);
    this.toys = createToyCues(this.busCtx, canEmit);
    this.gimmicks = createGimmickCues(this.busCtx, canEmit);
    this.band = createBandCues(this.busCtx, canEmit);

    this.installGestureUnlockListeners();
  }

  private installGestureUnlockListeners(): void {
    if (this.gestureListenersAttached || this.disposed || typeof document === 'undefined') return;
    const opts: AddEventListenerOptions = { passive: true, capture: true };
    document.addEventListener('pointerdown', this.onUserGestureUnlock, opts);
    document.addEventListener('keydown', this.onUserGestureUnlock, opts);
    document.addEventListener('touchend', this.onUserGestureUnlock, opts);
    this.gestureListenersAttached = true;
  }

  private removeGestureUnlockListeners(): void {
    if (!this.gestureListenersAttached || typeof document === 'undefined') return;
    const opts: EventListenerOptions = { capture: true };
    document.removeEventListener('pointerdown', this.onUserGestureUnlock, opts);
    document.removeEventListener('keydown', this.onUserGestureUnlock, opts);
    document.removeEventListener('touchend', this.onUserGestureUnlock, opts);
    this.gestureListenersAttached = false;
  }

  private markUnlockedIfRunning(): void {
    if (this.ctx && this.ctx.state === 'running') {
      this.unlockedOnce = true;
      this.removeGestureUnlockListeners();
    }
  }

  public setMasterVolume(volume01: number): void {
    this.masterVolume = Math.max(0.1, Math.min(1.0, volume01));
    if (!this.muted && this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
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

  private getOutputNode(): AudioNode {
    if (!this.ctx) throw new Error('AudioContext not initialized');
    return this.dryBus ?? this.masterGain ?? this.ctx.destination;
  }

  private getBus(spatialOverride?: SpatialAudioParams): AudioCueBus {
    if (!this.ctx) throw new Error('AudioContext not initialized');
    const dryOut = this.getOutputNode();
    const spatial = spatialOverride ?? this.activeSpatial;
    if (!this.busScratch) {
      this.busScratch = {
        ctx: this.ctx,
        dryOut,
        reverbSend: this.reverbSend,
        noiseBank: this.noiseBank,
        spatial,
      };
    } else {
      this.busScratch.ctx = this.ctx;
      this.busScratch.dryOut = dryOut;
      this.busScratch.reverbSend = this.reverbSend;
      this.busScratch.noiseBank = this.noiseBank;
      this.busScratch.spatial = spatial;
    }
    return this.busScratch;
  }

  private getBusWithMuffleCutoff(muffleCutoffHz: number): AudioCueBus {
    const src = this.activeSpatial;
    const dst = this.muffleSpatialScratch;
    dst.pan = src.pan;
    dst.distanceGain = src.distanceGain;
    dst.muffleCutoffHz = muffleCutoffHz;
    dst.reverbSend = src.reverbSend;
    dst.isBehind = src.isBehind;
    return this.getBus(dst);
  }

  public setSpecies(speciesId: SpeciesId): void {
    this.activeSpeciesId = speciesId;
  }

  /** Zero-GC species scope push (pair with `popSpecies()` in `try/finally`). */
  public pushSpecies(speciesId: SpeciesId): void {
    if (this.speciesStackDepth >= this.speciesStack.length) {
      this.speciesStack.push(this.activeSpeciesId);
    } else {
      this.speciesStack[this.speciesStackDepth] = this.activeSpeciesId;
    }
    this.speciesStackDepth += 1;
    this.activeSpeciesId = speciesId;
  }

  /** Restores the previous species pushed via `pushSpecies()`. */
  public popSpecies(): void {
    if (this.speciesStackDepth > 0) {
      this.speciesStackDepth -= 1;
      this.activeSpeciesId = this.speciesStack[this.speciesStackDepth];
    }
  }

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

  /** Zero-GC spatial source push (pair with `popWorldSource()` in `try/finally`). */
  public pushWorldSource(x: number, y: number, z: number, muffled = false): void {
    const nextDepth = this.spatialStackDepth + 1;
    if (nextDepth >= this.spatialStack.length) {
      this.spatialStack.push(cloneNeutralSpatial());
    }
    this.spatialStackDepth = nextDepth;
    const slot = this.spatialStack[nextDepth];
    if (this.listenerInitialized) {
      computeSpatialAudioParamsInto(this.listenerPose, x, y, z, muffled, slot);
    } else {
      slot.pan = NEUTRAL_SPATIAL_PARAMS.pan;
      slot.distanceGain = NEUTRAL_SPATIAL_PARAMS.distanceGain;
      slot.muffleCutoffHz = muffled
        ? PEDIATRIC_AUDIO_SAFETY.muffledLowpassHz
        : NEUTRAL_SPATIAL_PARAMS.muffleCutoffHz;
      slot.reverbSend = NEUTRAL_SPATIAL_PARAMS.reverbSend;
      slot.isBehind = NEUTRAL_SPATIAL_PARAMS.isBehind;
    }
    this.activeSpatial = slot;
  }

  /** Restores the previous spatial source pushed via `pushWorldSource()`. */
  public popWorldSource(): void {
    if (this.spatialStackDepth > 0) {
      this.spatialStackDepth -= 1;
    }
    this.activeSpatial = this.spatialStack[this.spatialStackDepth];
  }

  /** Combined zero-GC species + spatial push (pair with `popSpeciesAndWorldSource()` in `try/finally`). */
  public pushSpeciesAndWorldSource(
    speciesId: SpeciesId,
    x: number,
    y: number,
    z: number,
    muffled = false,
  ): void {
    this.pushSpecies(speciesId);
    this.pushWorldSource(x, y, z, muffled);
  }

  /** Restores both spatial source and species pushed via `pushSpeciesAndWorldSource()`. */
  public popSpeciesAndWorldSource(): void {
    this.popWorldSource();
    this.popSpecies();
  }

  private tryConsumeCooldown(category: CueCooldownCategory): boolean {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    if (now - this.lastCueTimeSec[category] < CUE_COOLDOWN_SEC[category]) return false;
    this.lastCueTimeSec[category] = now;
    return true;
  }

  private recordCooldown(category: CueCooldownCategory): void {
    if (!this.ctx) return;
    this.lastCueTimeSec[category] = this.ctx.currentTime;
  }

  private resumeIfNotRunning(): void {
    if (!this.ctx || this.ctx.state === 'closed') return;
    // WebKit/iOS Safari transitions AudioContext.state to non-standard 'interrupted'
    // after lock-screen, app-switch, or call interruptions; resume any non-running live state.
    if ((this.ctx.state as string) !== 'running') {
      const ctxRef = this.ctx;
      void ctxRef
        .resume()
        .then(() => {
          if (this.ctx === ctxRef && !this.disposed) {
            this.markUnlockedIfRunning();
          }
        })
        .catch(() => {});
    }
  }

  private canEmit(autoUnlock = false): boolean {
    if (this.disposed || this.muted) return false;
    if (!this.ctx) {
      if (autoUnlock) this.unlock();
      if (!this.ctx) return false;
    }
    if (this.ctx.state === 'closed') return false;
    this.resumeIfNotRunning();
    return true;
  }

  public unlock(): void {
    if (this.disposed || typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.initAudioGraph(this.ctx);
      }
    }
    if (!this.ctx || this.ctx.state === 'closed') return;

    this.resumeIfNotRunning();

    if (!this.unlockedOnce) {
      try {
        const silentBuf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(this.getOutputNode());
        src.start(0);
      } catch {
        // Ignore if context is not yet ready
      }
      this.markUnlockedIfRunning();
    }
  }

  public attachContextForTesting(ctx: AudioContext): void {
    this.disposed = false;
    this.ctx = ctx;
    this.initAudioGraph(ctx);
    this.unlockedOnce = ctx.state === 'running';
    if (this.unlockedOnce) {
      this.removeGestureUnlockListeners();
    }
  }

  private initAudioGraph(ctx: AudioContext): void {
    const dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.masterVolume;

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
        if (!this.muted) {
          reverbSend.connect(convolver);
        }
        convolver.connect(reverbWet);
        reverbWet.connect(mixDestination);
        this.reverbSend = reverbSend;
        this.reverbConvolver = convolver;
        this.reverbConnected = !this.muted;
      } catch {
        this.reverbSend = null;
        this.reverbConvolver = null;
        this.reverbConnected = false;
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
    if (this.muted === muted) return;
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      const target = muted ? 0 : this.masterVolume;
      if (typeof this.masterGain.gain.cancelScheduledValues === 'function') {
        this.masterGain.gain.cancelScheduledValues(now);
      }
      this.masterGain.gain.setTargetAtTime(target, now, 0.015);
    }
    // Bypass stereo ConvolverNode while muted to save audio-thread FFT CPU on mobile/Quest
    if (this.reverbSend && this.reverbConvolver) {
      if (muted && this.reverbConnected) {
        try {
          this.reverbSend.disconnect(this.reverbConvolver);
        } catch {
          // Ignore if already disconnected in headless mocks
        }
        this.reverbConnected = false;
      } else if (!muted && !this.reverbConnected) {
        this.reverbSend.connect(this.reverbConvolver);
        this.reverbConnected = true;
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public dispose(): void {
    this.disposed = true;
    this.removeGestureUnlockListeners();
    const ctx = this.ctx;
    this.ctx = null;
    this.dryBus = null;
    this.reverbSend = null;
    this.reverbConvolver = null;
    this.reverbConnected = false;
    this.comfortEq = null;
    this.warmLowpass = null;
    this.masterGain = null;
    this.limiter = null;
    this.noiseBank = null;
    this.busScratch = null;
    this.unlockedOnce = false;
    if (ctx && typeof ctx.close === 'function' && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }
}
