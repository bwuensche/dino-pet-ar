import {
  computeSpatialAudioParams,
  CUE_COOLDOWN_SEC,
  type CueCooldownCategory,
  getSpeciesAudioProfile,
  inferSpeciesIdFromVoice,
  type ListenerPose,
  NEUTRAL_SPATIAL_PARAMS,
  PEDIATRIC_AUDIO_SAFETY,
  type SpatialAudioParams,
  type SpeciesAudioProfile,
} from '../../core/audio/audioDesign.ts';
import type { BandStepEvent } from '../../core/audio/bandJamMusic.ts';
import type { TreatType } from '../../core/domain/gimmickTypes.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import { type AudioCueBus, type AudioNoiseBank, createAudioNoiseBank } from './audioInstruments.ts';
import * as bandCues from './bandAndMusicCues.ts';
import * as gimmickCues from './speciesGimmickCues.ts';
import * as toyCues from './toyAndFoodCues.ts';
import type { AudioBusContext } from './types.ts';
import * as vocalCues from './vocalCues.ts';
import * as worldCues from './worldAndUiCues.ts';

/**
 * Storybook Acoustic Toy-Box Web Audio Engine (Mastering & Routing Facade).
 *
 * 100% procedural Web Audio with zero external downloads (instant offline PWA):
 * - Pediatric ear-safety mastering chain:
 *   `dryBus + warmRoomReverb -> comfortEQ (-2.8 dB @ 3.6 kHz) -> warmLowpass (11.2 kHz) -> masterGain -> DynamicsCompressorNode (-6 dB) -> destination`
 * - Pre-baked zero-GC multi-color noise bank (`white`, `pink`, `brown`, `crackle`) + cozy living-room stereo impulse response
 * - Single-source 4-species vocal profiles via `SPECIES_AUDIO_PROFILES` (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`)
 * - 5 modular cue packs under `src/render/audio/` receiving a pre-allocated zero-GC `AudioBusContext`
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
  private listenerInitialized = false;
  private activeSpatial: SpatialAudioParams = NEUTRAL_SPATIAL_PARAMS;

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

  constructor() {
    const readCtx = (): AudioContext => {
      if (!this.ctx) throw new Error('AudioContext not initialized');
      return this.ctx;
    };
    const readSpeciesId = (): SpeciesId => this.activeSpeciesId;
    const readSpatial = (): SpatialAudioParams => this.activeSpatial;
    const getBus = (spatialOverride?: SpatialAudioParams): AudioCueBus => this.getBus(spatialOverride);
    const tryConsumeCooldown = (category: CueCooldownCategory): boolean => this.tryConsumeCooldown(category);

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
      tryConsumeCooldown,
    };
  }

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

  public setSpecies(speciesId: SpeciesId): void {
    this.activeSpeciesId = speciesId;
  }

  public withSpecies(speciesId: SpeciesId, fn: () => void): void {
    const prevSpecies = this.activeSpeciesId;
    this.activeSpeciesId = speciesId;
    try {
      fn();
    } finally {
      this.activeSpeciesId = prevSpecies;
    }
  }

  public setSpeciesVoice(pitchMultiplier: number, isPterosaur: boolean): void {
    const clampedPitch = Math.max(0.6, Math.min(2.2, pitchMultiplier));
    this.activeSpeciesId = inferSpeciesIdFromVoice(clampedPitch, isPterosaur);
  }

  public withSpeciesVoice(pitchMultiplier: number, isPterosaur: boolean, fn: () => void): void {
    const prevSpecies = this.activeSpeciesId;
    this.setSpeciesVoice(pitchMultiplier, isPterosaur);
    try {
      fn();
    } finally {
      this.activeSpeciesId = prevSpecies;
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

  public withWorldSource(x: number, y: number, z: number, muffled: boolean, fn: () => void): void {
    const prevSpatial = this.activeSpatial;
    this.activeSpatial = this.listenerInitialized
      ? computeSpatialAudioParams(this.listenerPose, { x, y, z, muffled })
      : muffled
        ? { ...NEUTRAL_SPATIAL_PARAMS, muffleCutoffHz: PEDIATRIC_AUDIO_SAFETY.muffledLowpassHz }
        : NEUTRAL_SPATIAL_PARAMS;
    try {
      fn();
    } finally {
      this.activeSpatial = prevSpatial;
    }
  }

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

  public canPlayBuddyChirp(): boolean {
    if (!this.ctx) return true;
    return this.tryConsumeCooldown('chirp');
  }

  private tryConsumeCooldown(category: CueCooldownCategory): boolean {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    if (now - this.lastCueTimeSec[category] < CUE_COOLDOWN_SEC[category]) return false;
    this.lastCueTimeSec[category] = now;
    return true;
  }

  private canEmit(autoUnlock = false): boolean {
    if (this.muted) return false;
    if (autoUnlock && !this.ctx) this.unlock();
    return this.ctx !== null;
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

  public attachContextForTesting(ctx: AudioContext): void {
    this.ctx = ctx;
    this.unlockedOnce = true;
    this.initAudioGraph(ctx);
  }

  private initAudioGraph(ctx: AudioContext): void {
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

  // 1. Egg Hatching, UI, Nest & Living Room World Cues
  public playEggTap(progress: number): void {
    if (this.canEmit()) worldCues.playEggTapCue(this.busCtx, progress);
  }
  public playHatchPop(): void {
    if (this.canEmit()) worldCues.playHatchPopCue(this.busCtx);
  }
  public playEggWigglePeep(taps = 0): void {
    if (this.canEmit()) worldCues.playEggWigglePeepCue(this.busCtx, taps);
  }
  public playPhotoShutter(): void {
    if (this.canEmit()) worldCues.playPhotoShutterCue(this.busCtx);
  }
  public playUiPop(pitchScale = 1.0): void {
    if (this.canEmit(true)) worldCues.playUiPopCue(this.busCtx, pitchScale);
  }
  public playUiOpen(): void {
    if (this.canEmit(true)) worldCues.playUiOpenCue(this.busCtx);
  }
  public playUiMysteryShimmer(): void {
    if (this.canEmit(true)) worldCues.playUiMysteryShimmerCue(this.busCtx);
  }
  public playSleighBellJingle(soft = false): void {
    if (this.canEmit()) worldCues.playSleighBellJingleCue(this.busCtx, soft);
  }
  public playNestTuckInLullaby(isWake = false): void {
    if (this.canEmit(true)) worldCues.playNestTuckInLullabyCue(this.busCtx, isWake);
  }
  public playNestFernRustle(): void {
    if (this.canEmit(true)) worldCues.playNestFernRustleCue(this.busCtx);
  }
  public playNestBlossomPop(): void {
    if (this.canEmit(true)) worldCues.playNestBlossomPopCue(this.busCtx);
  }
  public playNestPondSplash(): void {
    if (this.canEmit(true)) worldCues.playNestPondSplashCue(this.busCtx);
  }
  public playNestAuroraChime(): void {
    if (this.canEmit(true)) worldCues.playNestAuroraChimeCue(this.busCtx);
  }
  public playNestBloomFanfare(): void {
    if (this.canEmit(true)) worldCues.playNestBloomFanfareCue(this.busCtx);
  }
  public playNestKeepsakeChime(): void {
    if (this.canEmit(true)) worldCues.playNestKeepsakeChimeCue(this.busCtx);
  }
  public playLampSwitch(lampOn: boolean): void {
    if (this.canEmit()) worldCues.playLampSwitchCue(this.busCtx, lampOn);
  }
  public playWindowBreeze(winter: boolean): void {
    if (this.canEmit()) worldCues.playWindowBreezeCue(this.busCtx, winter);
  }
  public playRoomClockChime(modeIndex: number): void {
    if (this.canEmit()) worldCues.playRoomClockChimeCue(this.busCtx, modeIndex);
  }
  public playCushionSquish(): void {
    if (this.canEmit()) worldCues.playCushionSquishCue(this.busCtx);
  }
  public playBasketRustle(): void {
    if (this.canEmit()) worldCues.playBasketRustleCue(this.busCtx);
  }
  public playRecordNeedleDrop(starting: boolean): void {
    if (this.canEmit()) worldCues.playRecordNeedleDropCue(this.busCtx, starting);
  }
  public playStarProjectorToggle(on: boolean): void {
    if (this.canEmit()) worldCues.playStarProjectorToggleCue(this.busCtx, on);
  }
  public playCuckooChirp(): void {
    if (this.canEmit()) worldCues.playCuckooChirpCue(this.busCtx);
  }
  public playCorkboardChime(earnedCount: number): void {
    if (this.canEmit()) worldCues.playCorkboardChimeCue(this.busCtx, earnedCount);
  }

  // 2. Core 4-Species Expressive Vocals, Emotes & Locomotion
  public playChirp(energy = 0.7): void {
    if (this.canEmit()) vocalCues.playChirpCue(this.busCtx, energy);
  }
  public playPurr(progress01 = 0): void {
    if (this.canEmit()) vocalCues.playPurrCue(this.busCtx, progress01);
  }
  public playGiggle(): void {
    if (this.canEmit()) vocalCues.playGiggleCue(this.busCtx);
  }
  public playTinyRawr(): void {
    if (this.canEmit()) vocalCues.playTinyRawrCue(this.busCtx);
  }
  public playCuriousTilt(): void {
    if (this.canEmit()) vocalCues.playCuriousTiltCue(this.busCtx);
  }
  public playCozyYawn(): void {
    if (this.canEmit()) vocalCues.playCozyYawnCue(this.busCtx);
  }
  public playContentedHum(): void {
    if (this.canEmit()) vocalCues.playContentedHumCue(this.busCtx);
  }
  public playSleepSigh(): void {
    if (this.canEmit()) vocalCues.playSleepSighCue(this.busCtx);
  }
  public playConfusedQuestion(): void {
    if (this.canEmit()) vocalCues.playConfusedQuestionCue(this.busCtx);
  }
  public playSneakyGiggle(): void {
    if (this.canEmit()) vocalCues.playSneakyGiggleCue(this.busCtx);
  }
  public playPeekabooPop(): void {
    if (this.canEmit()) vocalCues.playPeekabooPopCue(this.busCtx);
  }
  public playWaveHello(): void {
    if (this.canEmit()) vocalCues.playWaveHelloCue(this.busCtx);
  }
  public playTummyRumble(): void {
    if (this.canEmit()) vocalCues.playTummyRumbleCue(this.busCtx);
  }
  public playSneezeInhale(): void {
    if (this.canEmit()) vocalCues.playSneezeInhaleCue(this.busCtx);
  }
  public playSneezeBlast(): void {
    if (this.canEmit()) vocalCues.playSneezeBlastCue(this.busCtx);
  }
  public playFootstep(): void {
    if (this.canEmit()) vocalCues.playFootstepCue(this.busCtx);
  }
  public playHopBoing(isUp = true): void {
    if (this.canEmit()) vocalCues.playHopBoingCue(this.busCtx, isUp);
  }
  public playSpinWhoosh(): void {
    if (this.canEmit()) vocalCues.playSpinWhooshCue(this.busCtx);
  }
  public playHighFiveSlap(): void {
    if (this.canEmit()) vocalCues.playHighFiveSlapCue(this.busCtx);
  }
  public playPeekABoo(): void {
    if (this.canEmit()) vocalCues.playPeekABooCue(this.busCtx);
  }
  public playSillyWiggle(): void {
    if (this.canEmit()) vocalCues.playSillyWiggleCue(this.busCtx);
  }
  public playPlayfulBow(): void {
    if (this.canEmit()) vocalCues.playPlayfulBowCue(this.busCtx);
  }
  public playTailChase(): void {
    if (this.canEmit()) vocalCues.playTailChaseCue(this.busCtx);
  }
  public playDinoSerenade(harmonyPart: 0 | 1 | 2 = 0): void {
    if (this.canEmit()) vocalCues.playDinoSerenadeCue(this.busCtx, harmonyPart);
  }
  public playLullabyHum(): void {
    if (this.canEmit()) vocalCues.playLullabyHumCue(this.busCtx);
  }
  public playSkyBoopDuet(): void {
    if (this.canEmit()) vocalCues.playSkyBoopDuetCue(this.busCtx);
  }

  // 3. Treats, Toys, Bubbles, Snowballs & Tug-of-War Rope
  public playChomp(crunchy = false): void {
    if (this.canEmit()) toyCues.playChompCue(this.busCtx, crunchy);
  }
  public playTreatBite(treat: TreatType, biteIndex: number, totalBites: number, slowChew = false): void {
    if (this.canEmit()) toyCues.playTreatBiteCue(this.busCtx, treat, biteIndex, totalBites, slowChew);
  }
  public playGulp(slowChew = false): void {
    if (this.canEmit()) toyCues.playGulpCue(this.busCtx, slowChew);
  }
  public playSlowChew(): void {
    if (this.canEmit()) toyCues.playSlowChewCue(this.busCtx);
  }
  public playBallBounce(intensity = 0.7): void {
    if (this.canEmit()) toyCues.playBallBounceCue(this.busCtx, intensity);
  }
  public playBallCatchYip(): void {
    if (this.canEmit()) toyCues.playBallCatchYipCue(this.busCtx);
  }
  public playBallDropPlop(): void {
    if (this.canEmit()) toyCues.playBallDropPlopCue(this.busCtx);
  }
  public playThrowWhoosh(): void {
    if (this.canEmit()) toyCues.playThrowWhooshCue(this.busCtx);
  }
  public playFireflyChime(): void {
    if (this.canEmit()) toyCues.playFireflyChimeCue(this.busCtx);
  }
  public playBubblePop(sizeTier: 'small' | 'medium' | 'giant' = 'medium', streak = 1): void {
    if (this.canEmit()) toyCues.playBubblePopCue(this.busCtx, sizeTier, streak);
  }
  public playBubbleBlow(): void {
    if (this.canEmit()) toyCues.playBubbleBlowCue(this.busCtx);
  }
  public playBubbleWandShimmer(): void {
    if (this.canEmit()) toyCues.playBubbleWandShimmerCue(this.busCtx);
  }
  public playSnowPoof(big = false): void {
    if (this.canEmit()) toyCues.playSnowPoofCue(this.busCtx, big);
  }
  public playSnowCrunchRoll(): void {
    if (this.canEmit()) toyCues.playSnowCrunchRollCue(this.busCtx);
  }
  public playBrainFreezeShiver(): void {
    if (this.canEmit()) toyCues.playBrainFreezeShiverCue(this.busCtx);
  }
  public playSnowFling(): void {
    if (this.canEmit()) toyCues.playSnowFlingCue(this.busCtx);
  }
  public playSnowmanBuildChime(stage: 1 | 2 | 3): void {
    if (this.canEmit()) toyCues.playSnowmanBuildChimeCue(this.busCtx, stage);
  }
  public playSnowmanSmash(): void {
    if (this.canEmit()) toyCues.playSnowmanSmashCue(this.busCtx);
  }
  public playRainbowBallChime(noteIndex: number, intensity = 0.8): void {
    if (this.canEmit()) toyCues.playRainbowBallChimeCue(this.busCtx, noteIndex, intensity);
  }
  public playPicnicScatter(): void {
    if (this.canEmit()) toyCues.playPicnicScatterCue(this.busCtx);
  }
  public playWelcomeGiftDrop(): void {
    if (this.canEmit()) toyCues.playWelcomeGiftDropCue(this.busCtx);
  }
  public playPassBounceChime(comboStep: number): void {
    if (this.canEmit()) toyCues.playPassBounceChimeCue(this.busCtx, comboStep);
  }
  public playTugBite(): void {
    if (this.canEmit()) toyCues.playTugBiteCue(this.busCtx);
  }
  public playTugGrowlCreak(tension01: number): void {
    if (this.canEmit()) toyCues.playTugGrowlCreakCue(this.busCtx, tension01);
  }
  public playTugPopBoing(): void {
    if (this.canEmit()) toyCues.playTugPopBoingCue(this.busCtx);
  }
  public playTugTumblePlop(): void {
    if (this.canEmit()) toyCues.playTugTumblePlopCue(this.busCtx);
  }

  // 4. Species-Exclusive Gimmicks (Pterodactyl, Triceratops, Brachiosaurus)
  public playWingFlap(intensity = 0.7): void {
    if (this.canEmit()) gimmickCues.playWingFlapCue(this.busCtx, intensity);
  }
  public playFishCatchSnap(): void {
    if (this.canEmit()) gimmickCues.playFishCatchSnapCue(this.busCtx);
  }
  public playThermalWhoosh(): void {
    if (this.canEmit()) gimmickCues.playThermalWhooshCue(this.busCtx);
  }
  public playBarrelRollTrill(): void {
    if (this.canEmit()) gimmickCues.playBarrelRollTrillCue(this.busCtx);
  }
  public playClapSound(): void {
    if (this.canEmit()) gimmickCues.playClapSoundCue(this.busCtx);
  }
  public playClapRecallShriek(): void {
    if (this.canEmit()) gimmickCues.playClapRecallShriekCue(this.busCtx);
  }
  public playHoopWhooshChime(combo = 1): void {
    if (this.canEmit()) gimmickCues.playHoopWhooshChimeCue(this.busCtx, combo);
  }
  public playTreasureGlint(): void {
    if (this.canEmit()) gimmickCues.playTreasureGlintCue(this.busCtx);
  }
  public playTreasureDeliverChime(): void {
    if (this.canEmit()) gimmickCues.playTreasureDeliverChimeCue(this.busCtx);
  }
  public playAvianPreenTrill(zone: 'crest' | 'wing'): void {
    if (this.canEmit()) gimmickCues.playAvianPreenTrillCue(this.busCtx, zone);
  }
  public playWallClawCling(): void {
    if (this.canEmit()) gimmickCues.playWallClawClingCue(this.busCtx);
  }
  public playHighRoostLand(): void {
    if (this.canEmit()) gimmickCues.playHighRoostLandCue(this.busCtx);
  }
  public playHandPerchTouchdown(): void {
    if (this.canEmit()) gimmickCues.playHandPerchTouchdownCue(this.busCtx);
  }
  public playSparPawScrape(): void {
    if (this.canEmit()) gimmickCues.playSparPawScrapeCue(this.busCtx);
  }
  public playSparBoop(): void {
    if (this.canEmit()) gimmickCues.playSparBoopCue(this.busCtx);
  }
  public playMelonRollNudge(): void {
    if (this.canEmit()) gimmickCues.playMelonRollNudgeCue(this.busCtx);
  }
  public playBowlingBlocksClatter(pinsKnocked: number): void {
    if (this.canEmit()) gimmickCues.playBowlingBlocksClatterCue(this.busCtx, pinsKnocked);
  }
  public playFrillPurrRumble(zone: 'frill' | 'horns'): void {
    if (this.canEmit()) gimmickCues.playFrillPurrRumbleCue(this.busCtx, zone);
  }
  public playBrachioRingCatch(stackCount: number): void {
    if (this.canEmit()) gimmickCues.playBrachioRingCatchCue(this.busCtx, stackCount);
  }
  public playBrachioRingShake(): void {
    if (this.canEmit()) gimmickCues.playBrachioRingShakeCue(this.busCtx);
  }
  public playBrachioNeckHug(): void {
    if (this.canEmit()) gimmickCues.playBrachioNeckHugCue(this.busCtx);
  }
  public playBrachioStompBeat(beat: number): void {
    if (this.canEmit()) gimmickCues.playBrachioStompBeatCue(this.busCtx, beat);
  }
  public playBrachioPeekOrPuff(isPuff = false): void {
    if (this.canEmit()) gimmickCues.playBrachioPeekOrPuffCue(this.busCtx, isPuff);
  }

  // 5. Band Jam Orchestra, Instruments & Progression Celebrations
  public playDanceBeat(): void {
    if (this.canEmit()) bandCues.playDanceBeatCue(this.busCtx);
  }
  public playXylophoneBar(barIndex: number): void {
    if (this.canEmit()) bandCues.playXylophoneBarCue(this.busCtx, barIndex);
  }
  public playXylophoneIntroArpeggio(): void {
    if (this.canEmit()) bandCues.playXylophoneIntroArpeggioCue(this.busCtx);
  }
  public playNestToadstoolNote(freqHz: number): void {
    if (this.canEmit(true)) bandCues.playNestToadstoolNoteCue(this.busCtx, freqHz);
  }
  public playRecordBeatNote(
    instrument: 'marimba' | 'kalimba' | 'celesta' | 'harp',
    freqHz: number,
    duration: number,
    gain: number,
  ): void {
    if (this.canEmit()) bandCues.playRecordBeatNoteCue(this.busCtx, instrument, freqHz, duration, gain);
  }
  public playTambourineJingle(accent = false): void {
    if (this.canEmit()) bandCues.playTambourineJingleCue(this.busCtx, accent);
  }
  public playBandCountIn(): void {
    if (this.canEmit()) bandCues.playBandCountInCue(this.busCtx);
  }
  public playBandStep(ev: BandStepEvent): void {
    if (this.canEmit()) bandCues.playBandStepCue(this.busCtx, ev);
  }
  public playBandConductorAccent(beatIndex: number): void {
    if (this.canEmit()) bandCues.playBandConductorAccentCue(this.busCtx, beatIndex);
  }
  public playBandFinaleCadence(activeSpecies: readonly SpeciesId[]): void {
    if (this.canEmit()) bandCues.playBandFinaleCadenceCue(this.busCtx, activeSpecies);
  }
  public playBandSpeciesRiff(speciesId: SpeciesId, beatIndex: number, isSolo: boolean): void {
    if (this.canEmit()) bandCues.playBandSpeciesRiffCue(this.busCtx, speciesId, beatIndex, isSolo);
  }
  public playMoodMatchChime(): void {
    if (this.canEmit()) bandCues.playMoodMatchChimeCue(this.busCtx);
  }
  public playThoughtFulfilledChime(): void {
    if (this.canEmit()) bandCues.playThoughtFulfilledChimeCue(this.busCtx);
  }
  public playGoldenStampChime(): void {
    if (this.canEmit()) bandCues.playGoldenStampChimeCue(this.busCtx);
  }
  public playMilestoneStickerChime(): void {
    if (this.canEmit()) bandCues.playMilestoneStickerChimeCue(this.busCtx);
  }
  public playLevelUpFanfare(): void {
    if (this.canEmit()) bandCues.playLevelUpFanfareCue(this.busCtx);
  }
  public playKeepsakeUnlockChime(): void {
    if (this.canEmit()) bandCues.playKeepsakeUnlockChimeCue(this.busCtx);
  }
  public playReunionSparkFanfare(): void {
    if (this.canEmit()) bandCues.playReunionSparkFanfareCue(this.busCtx);
  }
  public playHerdTierFanfare(): void {
    if (this.canEmit()) bandCues.playHerdTierFanfareCue(this.busCtx);
  }
  public playWarmPlink(step = 0): void {
    if (this.canEmit()) bandCues.playWarmPlinkCue(this.busCtx, step);
  }
  public playDesireChime(): void {
    if (this.canEmit()) bandCues.playDesireChimeCue(this.busCtx);
  }
}
