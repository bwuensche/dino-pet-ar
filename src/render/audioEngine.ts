import type { TreatType } from '../core/petBrain.ts';

/**
 * Procedural Web Audio synthesizer for Milestones 1 & 2.
 * Zero external audio assets needed; cleanly abstracted behind cue methods so
 * curated .ogg clips can layer or drop in later without changing callers.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterVolume = 0.85;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private voicePitch = 1.0;
  private isPterosaur = false;
  private lastChirpTimeSec = -10;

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

  private getOutputNode(): AudioNode {
    if (!this.ctx) {
      throw new Error('AudioContext not initialized');
    }
    return this.masterGain ?? this.ctx.destination;
  }

  public setSpeciesVoice(pitchMultiplier: number, isPterosaur: boolean): void {
    this.voicePitch = Math.max(0.6, Math.min(2.2, pitchMultiplier));
    this.isPterosaur = isPterosaur;
  }

  /**
   * Temporarily routes vocal pitch & timbre to a specific companion species during Playdate Mode
   * so T-Rex (1.0x), Pterodactyl (1.42x), and Triceratops (0.86x) always sound like themselves!
   */
  public withSpeciesVoice(pitchMultiplier: number, isPterosaur: boolean, fn: () => void): void {
    const prevPitch = this.voicePitch;
    const prevPtero = this.isPterosaur;
    this.setSpeciesVoice(pitchMultiplier, isPterosaur);
    try {
      fn();
    } finally {
      this.voicePitch = prevPitch;
      this.isPterosaur = prevPtero;
    }
  }

  /** Soft polyphony guard (~90 ms stagger) so simultaneous multi-dino chirps never clip. */
  public canPlayBuddyChirp(): boolean {
    if (!this.ctx) return true;
    const now = this.ctx.currentTime;
    if (now - this.lastChirpTimeSec < 0.09) return false;
    this.lastChirpTimeSec = now;
    return true;
  }

  private unlockedOnce = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        // Route all cues through a master volume node + soft-clipping limiter so simultaneous
        // Playdate choruses, Snowman Smash, or Sneeze Blasts never clip harsh full-scale audio
        // into Quest 3 strap speakers or kids' headphones.
        const masterGain = this.ctx.createGain();
        masterGain.gain.value = this.masterVolume;
        if (typeof this.ctx.createDynamicsCompressor === 'function') {
          const limiter = this.ctx.createDynamicsCompressor();
          limiter.threshold.value = -6;
          limiter.knee.value = 12;
          limiter.ratio.value = 12;
          limiter.attack.value = 0.003;
          limiter.release.value = 0.12;
          masterGain.connect(limiter);
          limiter.connect(this.ctx.destination);
          this.limiter = limiter;
        } else {
          masterGain.connect(this.ctx.destination);
        }
        this.masterGain = masterGain;
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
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

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playEggTap(progress: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    const tapOsc = this.ctx.createOscillator();
    const tapGain = this.ctx.createGain();
    tapOsc.type = 'triangle';
    tapOsc.frequency.setValueAtTime(290 + progress * 140, now);
    tapOsc.frequency.exponentialRampToValueAtTime(110, now + 0.08);
    tapGain.gain.setValueAtTime(0.22, now);
    tapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    tapOsc.connect(tapGain).connect(this.getOutputNode());
    tapOsc.start(now);
    tapOsc.stop(now + 0.1);

    const peep = this.ctx.createOscillator();
    const peepGain = this.ctx.createGain();
    peep.type = 'sine';
    const vp = Math.max(0.76, Math.min(1.38, this.voicePitch));
    const startP = (520 + progress * 180) * vp;
    peep.frequency.setValueAtTime(startP, now + 0.06);
    peep.frequency.exponentialRampToValueAtTime(startP * 1.38, now + 0.18);
    peepGain.gain.setValueAtTime(0.001, now + 0.06);
    peepGain.gain.linearRampToValueAtTime(0.09, now + 0.1);
    peepGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    peep.connect(peepGain).connect(this.getOutputNode());
    peep.start(now + 0.06);
    peep.stop(now + 0.24);
  }

  public playHatchPop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    const popOsc = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(200, now);
    popOsc.frequency.exponentialRampToValueAtTime(760, now + 0.11);
    popGain.gain.setValueAtTime(0.28, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    popOsc.connect(popGain).connect(this.getOutputNode());
    popOsc.start(now);
    popOsc.stop(now + 0.16);

    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + 0.08 + idx * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.3);
    });

    const vp = this.voicePitch;
    const isPtero = this.isPterosaur;
    setTimeout(() => this.withSpeciesVoice(vp, isPtero, () => this.playChirp(0.95)), 340);
  }

  public playChirp(energy = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    const jitter = 0.94 + Math.random() * 0.12;
    const f0 = (440 + energy * 180) * jitter * this.voicePitch;
    osc.type = this.isPterosaur ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(f0, now);
    if (this.isPterosaur) {
      // Crisp hawk/pterosaur double-inflection trill!
      osc.frequency.exponentialRampToValueAtTime(f0 * (1.52 + energy * 0.25), now + 0.065);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.92, now + 0.19);
    } else {
      osc.frequency.exponentialRampToValueAtTime(f0 * (1.42 + energy * 0.22), now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.12, now + 0.21);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.24);
  }

  /** Realistic soft leathery aerodynamic wingbeat whoosh-thump for flying species! */
  public playWingFlap(intensity = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.6, now);
      filter.frequency.setValueAtTime(340 + intensity * 180, now);
      filter.frequency.exponentialRampToValueAtTime(135, now + 0.19);

      const gain = this.ctx.createGain();
      const peak = Math.min(0.2, 0.07 + intensity * 0.11);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      src.connect(filter).connect(gain).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + 0.24);
    }
  }

  public playPurr(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    const carrier = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const outGain = this.ctx.createGain();

    carrier.type = 'triangle';
    const purrPitch = Math.max(0.75, Math.min(1.35, this.voicePitch));
    carrier.frequency.setValueAtTime((118 + Math.random() * 14) * purrPitch, now);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(20, now);
    lfoGain.gain.setValueAtTime(0.045, now);

    outGain.gain.setValueAtTime(0.001, now);
    outGain.gain.linearRampToValueAtTime(0.085, now + 0.08);
    outGain.gain.linearRampToValueAtTime(0.075, now + 0.42);
    outGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

    lfo.connect(lfoGain).connect(outGain.gain);
    carrier.connect(outGain).connect(this.getOutputNode());

    carrier.start(now);
    lfo.start(now);
    carrier.stop(now + 0.58);
    lfo.stop(now + 0.58);
  }

  public playGiggle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.78, Math.min(1.32, this.voicePitch));
    const pitches = [620 * vp, 760 * vp, 910 * vp];
    pitches.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.24, t + 0.065);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.085);
    });
  }

  public playChomp(crunchy = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (let bite = 0; bite < 2; bite++) {
      const t = now + bite * 0.22;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240 + bite * 45, t);
      osc.frequency.exponentialRampToValueAtTime(85, t + 0.08);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.11);

      if (crunchy && this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1750, t);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.16, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
        src.connect(filter).connect(ng).connect(this.getOutputNode());
        src.start(t);
        src.stop(t + 0.12);
      }
    }
  }

  /**
   * Tactile per-bite audio synced to phased eating jaw snaps:
   * juicy berry squish, crisp biscuit crunch, leafy fern/branch tear, fiery pepper snap, or splashy fish chomp!
   */
  public playTreatBite(treat: TreatType, biteIndex: number, totalBites: number, slowChew = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.76, Math.min(1.36, this.voicePitch));
    const stepPitch = 1 + (biteIndex - 1) * 0.08 + (biteIndex >= totalBites ? 0.06 : 0);
    const volScale = slowChew ? 0.78 : 1.0;

    // 1. Jaw-snap body thump / juicy pop
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    if (treat === 'berry') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320 * stepPitch * Math.sqrt(vp), now);
      osc.frequency.exponentialRampToValueAtTime(115 * Math.sqrt(vp), now + (slowChew ? 0.11 : 0.085));
      gain.gain.setValueAtTime(0.18 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (slowChew ? 0.13 : 0.095));
    } else if (treat === 'pepper') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(380 * Math.sqrt(vp), now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.07);
      gain.gain.setValueAtTime(0.19, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(245 * stepPitch * Math.sqrt(vp), now);
      osc.frequency.exponentialRampToValueAtTime(88, now + (slowChew ? 0.1 : 0.08));
      gain.gain.setValueAtTime(0.17 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (slowChew ? 0.12 : 0.095));
    }
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.14);

    // 2. Texture noise burst reusing preallocated `this.noiseBuffer` (zero GC!)
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      const ng = this.ctx.createGain();

      if (treat === 'biscuit') {
        filter.frequency.setValueAtTime(1850 * stepPitch, now);
        filter.Q.setValueAtTime(1.4, now);
        ng.gain.setValueAtTime(0.2 * volScale, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + (slowChew ? 0.14 : 0.11));
      } else if (treat === 'fern' || treat === 'leaf_branch') {
        filter.frequency.setValueAtTime(2550 * stepPitch, now);
        filter.Q.setValueAtTime(1.8, now);
        ng.gain.setValueAtTime(0.16 * volScale, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + (slowChew ? 0.13 : 0.1));
      } else if (treat === 'berry') {
        filter.frequency.setValueAtTime(980 * stepPitch, now);
        filter.Q.setValueAtTime(2.6, now);
        ng.gain.setValueAtTime(0.11 * volScale, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      } else if (treat === 'pepper') {
        filter.frequency.setValueAtTime(3100, now);
        filter.Q.setValueAtTime(2.1, now);
        ng.gain.setValueAtTime(0.16, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      } else {
        filter.frequency.setValueAtTime(1450 * stepPitch, now);
        filter.Q.setValueAtTime(1.6, now);
        ng.gain.setValueAtTime(0.14 * volScale, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      }

      src.connect(filter).connect(ng).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + 0.15);
    }
  }

  /** Adorable cartoon ascending "glup!" swallow cue right on f35 chin-up gulp toss. */
  public playGulp(slowChew = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.76, Math.min(1.36, this.voicePitch));
    const dur = slowChew ? 0.17 : 0.13;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(170 * vp, now);
    osc.frequency.exponentialRampToValueAtTime(410 * vp, now + dur * 0.65);
    osc.frequency.exponentialRampToValueAtTime(260 * vp, now + dur);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(slowChew ? 0.13 : 0.16, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.02);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  public playSneezeInhale(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.74, Math.min(1.36, this.voicePitch));
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340 * vp, now);
    osc.frequency.exponentialRampToValueAtTime(920 * vp, now + 0.36);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playSneezeBlast(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.74, Math.min(1.36, this.voicePitch));

    // Punchy cartoon ACHOO! burst
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200 * vp, now);
      filter.frequency.exponentialRampToValueAtTime(520 * vp, now + 0.24);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(filter).connect(gain).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + 0.3);
    }

    const squeak = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    squeak.type = 'triangle';
    squeak.frequency.setValueAtTime(980 * vp, now);
    squeak.frequency.exponentialRampToValueAtTime(240 * vp, now + 0.19);
    sg.gain.setValueAtTime(0.18, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    squeak.connect(sg).connect(this.getOutputNode());
    squeak.start(now);
    squeak.stop(now + 0.22);
  }

  public playBallBounce(intensity = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = 180 + intensity * 120;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.65, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(base * 0.85, now + 0.13);
    gain.gain.setValueAtTime(Math.min(0.22, 0.08 + intensity * 0.14), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playFireflyChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const f = 1046 + Math.random() * 260;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 1.25, now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.07, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playFootstep(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    // Gentle weight differentiation: Brachio (0.74) has deeper soft thuds, Ptero (1.42) light taps
    const weight = Math.max(0.72, Math.min(1.35, this.voicePitch));
    osc.frequency.setValueAtTime((115 + Math.random() * 22) * weight, now);
    osc.frequency.exponentialRampToValueAtTime(46 * weight, now + 0.06);
    const vol = weight < 0.82 ? 0.08 : 0.055;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playTinyRawr(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Pterosaur gets a keen, dramatic soaring raptor shriek; ground dinos scale with species voicePitch!
    const osc = this.ctx.createOscillator();
    const vibrato = this.ctx.createOscillator();
    const vibGain = this.ctx.createGain();
    const gain = this.ctx.createGain();
    const vp = Math.max(0.72, Math.min(1.45, this.voicePitch));

    osc.type = 'sawtooth';
    if (this.isPterosaur) {
      osc.frequency.setValueAtTime(860, now);
      osc.frequency.exponentialRampToValueAtTime(1480, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(720, now + 0.56);
      vibrato.frequency.setValueAtTime(46, now);
      vibGain.gain.setValueAtTime(42, now);
    } else {
      osc.frequency.setValueAtTime(340 * vp, now);
      osc.frequency.exponentialRampToValueAtTime(580 * vp, now + 0.16);
      osc.frequency.exponentialRampToValueAtTime(260 * vp, now + 0.62);
      vibrato.frequency.setValueAtTime(34 * vp, now);
      vibGain.gain.setValueAtTime(24 * vp, now);
    }
    vibrato.connect(vibGain).connect(osc.frequency);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(this.isPterosaur ? 2600 : 1400, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.64);

    osc.connect(filter).connect(gain).connect(this.getOutputNode());
    osc.start(now);
    vibrato.start(now);
    osc.stop(now + 0.66);
    vibrato.stop(now + 0.66);
  }

  public playSpinWhoosh(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880, 659.25, 880];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.095;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.1, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.14);
    });
  }

  public playHighFiveSlap(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Cute tiny high-five clap + joyful chirp!
    const tSlap = now + 0.42;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1900, tSlap);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.22, tSlap);
      ng.gain.exponentialRampToValueAtTime(0.001, tSlap + 0.09);
      src.connect(filter).connect(ng).connect(this.getOutputNode());
      src.start(tSlap);
      src.stop(tSlap + 0.1);
    }
    const vp = this.voicePitch;
    const isPtero = this.isPterosaur;
    setTimeout(() => this.withSpeciesVoice(vp, isPtero, () => this.playChirp(0.95)), 450);
  }

  public playMoodMatchChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.08, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  public playLevelUpFanfare(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.085;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playTummyRumble(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.74, Math.min(1.25, this.voicePitch));
    // Audible cartoon belly gurgle: warm modulated low-mid formant + soft rumble (audible on Quest/phone speakers!)
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175 * vp, now);
    osc.frequency.linearRampToValueAtTime(122 * vp, now + 0.24);
    osc.frequency.linearRampToValueAtTime(215 * vp, now + 0.36);
    osc.frequency.linearRampToValueAtTime(138 * vp, now + 0.54);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(16, now);
    lfoGain.gain.setValueAtTime(22, now);
    lfo.connect(lfoGain).connect(osc.frequency);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(460, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.115, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    osc.connect(filter).connect(gain).connect(this.getOutputNode());
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.58);
    lfo.stop(now + 0.58);
  }

  public playCuriousTilt(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.74, Math.min(1.38, this.voicePitch));
    // Sweet inquisitive puppy "mrrp?" rising glide
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420 * vp, now);
    osc.frequency.exponentialRampToValueAtTime(710 * vp, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(820 * vp, now + 0.28);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.32);
  }

  public playCozyYawn(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.74, Math.min(1.35, this.voicePitch));
    // Warm rising-then-sighing baby dino yawn
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360 * vp, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(520 * vp, now + 0.55);
    osc.frequency.exponentialRampToValueAtTime(220 * vp, now + 1.25);
    gain.gain.setValueAtTime(0.001, now + 0.12);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.42);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.32);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now + 0.12);
    osc.stop(now + 1.35);
  }

  public playDanceBeat(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Bouncy joyful 5-note baby dance melody!
    const notes = [523.25, 659.25, 587.33, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.22;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, t + 0.09);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  public playPeekABoo(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Quiet shy dip followed by joyful pop-out "BOO!" chirp at ~0.82s
    const shy = this.ctx.createOscillator();
    const shyG = this.ctx.createGain();
    const vp = Math.max(0.74, Math.min(1.38, this.voicePitch));
    const isPtero = this.isPterosaur;
    shy.type = 'sine';
    shy.frequency.setValueAtTime(480 * vp, now + 0.08);
    shy.frequency.exponentialRampToValueAtTime(340 * vp, now + 0.26);
    shyG.gain.setValueAtTime(0.001, now + 0.08);
    shyG.gain.linearRampToValueAtTime(0.06, now + 0.12);
    shyG.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    shy.connect(shyG).connect(this.getOutputNode());
    shy.start(now + 0.08);
    shy.stop(now + 0.3);

    setTimeout(() => this.withSpeciesVoice(vp, isPtero, () => this.playChirp(1.0)), 820);
  }

  /** Friendly 2-beat rising "hi-hi!" wave chirp + warm sparkle chime for rare wave_hello surprise! */
  public playWaveHello(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = this.voicePitch;
    const chirps = [
      { offset: 0.14, f0: 520 * vp, f1: 860 * vp, dur: 0.16 },
      { offset: 0.48, f0: 580 * vp, f1: 980 * vp, dur: 0.2 },
    ];
    for (const c of chirps) {
      const t = now + c.offset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(c.f0, t);
      osc.frequency.exponentialRampToValueAtTime(c.f1, t + c.dur);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + c.dur + 0.04);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + c.dur + 0.06);
    }
    const bell = this.ctx.createOscillator();
    const bellG = this.ctx.createGain();
    bell.type = 'triangle';
    bell.frequency.setValueAtTime(1046.5, now + 0.72);
    bellG.gain.setValueAtTime(0.001, now + 0.72);
    bellG.gain.linearRampToValueAtTime(0.065, now + 0.75);
    bellG.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    bell.connect(bellG).connect(this.getOutputNode());
    bell.start(now + 0.72);
    bell.stop(now + 1.08);
  }

  /** Bouncy goofy 5-beat marimba-boing wiggle groove for rare silly_wiggle surprise! */
  public playSillyWiggle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [440, 587.33, 493.88, 659.25, 880];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + 0.1 + idx * 0.23;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * 0.92, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, t + 0.08);
      osc.frequency.exponentialRampToValueAtTime(freq, t + 0.16);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.105, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.21);
    });
  }

  /** Whimsical glockenspiel "ta-da!" flourish for rare playful_bow surprise! */
  public playPlayfulBow(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const arpeggio = [
      { t: 0.12, f: 523.25, dur: 0.18 },
      { t: 0.26, f: 659.25, dur: 0.18 },
      { t: 0.42, f: 783.99, dur: 0.24 },
      { t: 1.08, f: 1046.5, dur: 0.32 },
    ];
    for (const n of arpeggio) {
      const start = now + n.t;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.f, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.095, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + n.dur);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(start);
      osc.stop(start + n.dur + 0.03);
    }
  }

  /** Playful rapid rising swirl + comical boing/giggle finish for rare tail_chase surprise! */
  public playTailChase(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const swirl = [392, 466.16, 523.25, 622.25, 698.46, 783.99];
    swirl.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + 0.18 + idx * 0.13;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.09);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.085, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.13);
    });
    // Comical dizzy stop boing + tiny giggle chirp
    const boingT = now + 1.24;
    const boing = this.ctx.createOscillator();
    const boingG = this.ctx.createGain();
    boing.type = 'sine';
    boing.frequency.setValueAtTime(340, boingT);
    boing.frequency.exponentialRampToValueAtTime(640, boingT + 0.16);
    boingG.gain.setValueAtTime(0.001, boingT);
    boingG.gain.linearRampToValueAtTime(0.11, boingT + 0.02);
    boingG.gain.exponentialRampToValueAtTime(0.001, boingT + 0.22);
    boing.connect(boingG).connect(this.getOutputNode());
    boing.start(boingT);
    boing.stop(boingT + 0.24);
  }

  /** Crisp mid-air beak snap + watery sparkle chime when Mini Pterodactyl snatches a tossed fish! */
  public playFishCatchSnap(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Crisp beak clack
    const snapOsc = this.ctx.createOscillator();
    const snapGain = this.ctx.createGain();
    snapOsc.type = 'triangle';
    snapOsc.frequency.setValueAtTime(620, now);
    snapOsc.frequency.exponentialRampToValueAtTime(160, now + 0.055);
    snapGain.gain.setValueAtTime(0.24, now);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    snapOsc.connect(snapGain).connect(this.getOutputNode());
    snapOsc.start(now);
    snapOsc.stop(now + 0.075);

    // Bright silvery water-splash sparkle notes
    const notes = [880, 1174.66, 1567.98];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + 0.03 + idx * 0.05;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.14);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.1, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  /** Warm rising swirling air-current whoosh when conjuring a Thermal Updraft! */
  public playThermalWhoosh(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(2.6, now);
      filter.frequency.setValueAtTime(240, now);
      filter.frequency.exponentialRampToValueAtTime(980, now + 0.36);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      src.connect(filter).connect(gain).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + 0.44);
    }
    const chime = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(392, now);
    chime.frequency.exponentialRampToValueAtTime(784, now + 0.32);
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.075, now + 0.08);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    chime.connect(cg).connect(this.getOutputNode());
    chime.start(now);
    chime.stop(now + 0.38);
  }

  /** Joyful soaring trill + air-roll whoosh for the 360° thermal barrel roll! */
  public playBarrelRollTrill(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 880, 1108.73, 1318.51];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.09, t + 0.11);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  /** Crisp hand-clap sound cue for Falconry Clap Recall! */
  public playClapSound(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.018;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.4, t);
      filter.frequency.setValueAtTime(1450 + i * 380, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.26, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      src.connect(filter).connect(gain).connect(this.getOutputNode());
      src.start(t);
      src.stop(t + 0.095);
    }
  }

  /** Eager answering falconry raptor shriek when recalled by a clap! */
  public playClapRecallShriek(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + 0.06;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const base = 780 * this.voicePitch;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.65, now + 0.085);
    osc.frequency.exponentialRampToValueAtTime(base * 1.15, now + 0.22);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.3);
    osc.frequency.exponentialRampToValueAtTime(base * 0.85, now + 0.44);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.48);
  }

  /** Ascending wind-ring whoosh + crystalline combo chime when threading through a Sky Hoop! */
  public playHoopWhooshChime(combo = 1): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const semiBoost = Math.pow(2, Math.min(8, (combo - 1) * 2) / 12);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(2.0, now);
      filter.frequency.setValueAtTime(620, now);
      filter.frequency.exponentialRampToValueAtTime(1600, now + 0.16);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(filter).connect(gain).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + 0.24);
    }

    const notes = [587.33 * semiBoost, 880 * semiBoost, 1174.66 * semiBoost];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  /** Crystalline amber-stone glint chime when spotting or snatching a Shiny Amber Gem! */
  public playTreasureGlint(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [1046.5, 1318.51];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.1, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.22);
    });
  }

  /** Warm rewarding gift-delivery fanfare when dropping the Shiny Amber into your palm or Cozy Nest! */
  public playTreasureDeliverChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /** Soft low affectionate avian preening trill when stroking behind the cranial crest or along folded wings! */
  public playAvianPreenTrill(zone: 'crest' | 'wing'): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const carrier = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const outGain = this.ctx.createGain();

    carrier.type = 'sine';
    const baseFreq = zone === 'crest' ? 310 : 255;
    carrier.frequency.setValueAtTime(baseFreq, now);
    carrier.frequency.exponentialRampToValueAtTime(baseFreq * 1.24, now + 0.22);
    carrier.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, now + 0.46);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(zone === 'crest' ? 28 : 22, now);
    lfoGain.gain.setValueAtTime(24, now);
    lfo.connect(lfoGain).connect(carrier.frequency);

    outGain.gain.setValueAtTime(0.001, now);
    outGain.gain.linearRampToValueAtTime(0.1, now + 0.06);
    outGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    carrier.connect(outGain).connect(this.getOutputNode());
    carrier.start(now);
    lfo.start(now);
    carrier.stop(now + 0.52);
    lfo.stop(now + 0.52);
  }

  /** Crisp triple wing-claw grip-click + brief leather rustle when hooking onto a vertical wall or window frame! */
  public playWallClawCling(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // 3 quick tiny keratin claw taps as wing-wrist claws hook on
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.038;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1450 + i * 210, t);
      osc.frequency.exponentialRampToValueAtTime(520, t + 0.025);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.032);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.04);
    }
    this.playWingFlap(0.55);
  }

  /** Soft wooden/shelf talon perch touchdown + proud high-altitude hawk chirp! */
  public playHighRoostLand(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(175, now);
    thump.frequency.exponentialRampToValueAtTime(72, now + 0.07);
    tg.gain.setValueAtTime(0.12, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    thump.connect(tg).connect(this.getOutputNode());
    thump.start(now);
    thump.stop(now + 0.09);
  }

  /** Playful double foot-scrape & cozy calf-snort before Baby Triceratops play-spar charge! */
  public playSparPawScrape(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.24;
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(520 + i * 110, t);
        bp.Q.value = 1.8;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        src.connect(bp).connect(g).connect(this.getOutputNode());
        src.start(t);
        src.stop(t + 0.15);
      }
      const grunt = this.ctx.createOscillator();
      const gg = this.ctx.createGain();
      grunt.type = 'triangle';
      grunt.frequency.setValueAtTime(155 + i * 22, t + 0.02);
      grunt.frequency.exponentialRampToValueAtTime(105, t + 0.13);
      gg.gain.setValueAtTime(0.001, t + 0.02);
      gg.gain.linearRampToValueAtTime(0.11, t + 0.045);
      gg.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      grunt.connect(gg).connect(this.getOutputNode());
      grunt.start(t + 0.02);
      grunt.stop(t + 0.16);
    }
  }

  /** Comedic soft palm-boop thump + delighted baby triceratops chirp! */
  public playSparBoop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bonk = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    bonk.type = 'sine';
    bonk.frequency.setValueAtTime(240, now);
    bonk.frequency.exponentialRampToValueAtTime(92, now + 0.11);
    bg.gain.setValueAtTime(0.24, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    bonk.connect(bg).connect(this.getOutputNode());
    bonk.start(now);
    bonk.stop(now + 0.14);

    // Cute bouncy recoil boing overtone
    const boing = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    boing.type = 'triangle';
    boing.frequency.setValueAtTime(280, now + 0.06);
    boing.frequency.exponentialRampToValueAtTime(520, now + 0.18);
    og.gain.setValueAtTime(0.001, now + 0.06);
    og.gain.linearRampToValueAtTime(0.11, now + 0.085);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    boing.connect(og).connect(this.getOutputNode());
    boing.start(now + 0.06);
    boing.stop(now + 0.26);
  }

  /** Sturdy fruity thump when Baby Triceratops nudges the Prehistoric Melon rolling across the floor! */
  public playMelonRollNudge(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.14);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /** Wooden bowling block clatter + cheerful strike chord when Prehistoric Melon topples blocks! */
  public playBowlingBlocksClatter(pinsKnocked: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const count = Math.max(1, Math.min(3, pinsKnocked));
    for (let i = 0; i < count; i++) {
      const t = now + i * 0.055;
      const clack = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      clack.type = 'triangle';
      clack.frequency.setValueAtTime(680 + i * 160, t);
      clack.frequency.exponentialRampToValueAtTime(240 + i * 50, t + 0.07);
      cg.gain.setValueAtTime(0.18, t);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      clack.connect(cg).connect(this.getOutputNode());
      clack.start(t);
      clack.stop(t + 0.1);
    }
    if (count >= 3) {
      const strikeNotes = [523.25, 659.25, 783.99, 1046.5];
      strikeNotes.forEach((f, idx) => {
        if (!this.ctx) return;
        const t = now + 0.12 + idx * 0.055;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.12, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        osc.connect(g).connect(this.getOutputNode());
        osc.start(t);
        osc.stop(t + 0.32);
      });
    }
  }

  /** Warm low bassy Triceratops purr-rumble when scratching its frill edge or horn bases! */
  public playFrillPurrRumble(zone: 'frill' | 'horns'): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const carrier = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const outGain = this.ctx.createGain();

    carrier.type = 'triangle';
    const baseFreq = zone === 'horns' ? 148 : 122;
    carrier.frequency.setValueAtTime(baseFreq, now);
    carrier.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, now + 0.24);
    carrier.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, now + 0.52);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(19, now);
    lfoGain.gain.setValueAtTime(16, now);
    lfo.connect(lfoGain).connect(carrier.frequency);

    outGain.gain.setValueAtTime(0.001, now);
    outGain.gain.linearRampToValueAtTime(0.13, now + 0.07);
    outGain.gain.exponentialRampToValueAtTime(0.001, now + 0.54);

    carrier.connect(outGain).connect(this.getOutputNode());
    carrier.start(now);
    lfo.start(now);
    carrier.stop(now + 0.56);
    lfo.stop(now + 0.56);
  }

  /** Crisp, bubbly wet "bloop-pop!" note scaled by bubble size and ascending combo streak! */
  public playBubblePop(sizeTier: 'small' | 'medium' | 'giant' = 'medium', streak = 1): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const baseFreq = sizeTier === 'giant' ? 320 : sizeTier === 'small' ? 560 : 440;
    const streakBoost = Math.pow(1.12, Math.max(0, Math.min(5, streak - 1)));
    const f0 = baseFreq * streakBoost;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0 * 0.72, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.95, now + 0.065);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** Soft airy shimmer when blowing a fresh fountain of rainbow soap bubbles! */
  public playBubbleBlow(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.15, t + 0.08);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.07, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.12);
    });
  }

  /** Warm celebratory chime when the player fulfills a dino's diegetic Thought Bubble! */
  public playThoughtFulfilledChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 880, 1174.66];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** Bright ascending pop-marimba cascade when tossing a Playdate Picnic Snack Scatter! */
  public playPicnicScatter(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, t + 0.09);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  /** Crisp playful camera shutter click + happy sparkle chime for Playdate Group Photo! */
  public playPhotoShutter(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      for (let i = 0; i < 2; i++) {
        const t = now + i * 0.055;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(2200 + i * 600, t);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.22, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
        src.connect(filter).connect(g).connect(this.getOutputNode());
        src.start(t);
        src.stop(t + 0.048);
      }
    }
    const chime = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(1046.5, now + 0.09);
    chime.frequency.exponentialRampToValueAtTime(1318.5, now + 0.24);
    cg.gain.setValueAtTime(0.001, now + 0.09);
    cg.gain.linearRampToValueAtTime(0.09, now + 0.11);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    chime.connect(cg).connect(this.getOutputNode());
    chime.start(now + 0.09);
    chime.stop(now + 0.32);
  }

  /** Soft sneaky two-note giggle chirp when ducking underneath a table hideout! */
  public playSneakyGiggle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [520, 650];
    notes.forEach((hz, i) => {
      const t = now + i * 0.09;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz * this.voicePitch, t);
      osc.frequency.exponentialRampToValueAtTime(hz * 1.18 * this.voicePitch, t + 0.07);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.1);
    });
  }

  /** Playful bouncy 3-note "Peek-a-BOO!" surprise fanfare when springing out from under a table! */
  public playPeekabooPop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 739.99, 1046.5];
    const delays = [0, 0.07, 0.145];
    notes.forEach((hz, i) => {
      const t = now + delays[i];
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = i === 2 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(hz * this.voicePitch, t);
      osc.frequency.exponentialRampToValueAtTime(hz * (i === 2 ? 1.14 : 1.06) * this.voicePitch, t + 0.11);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(i === 2 ? 0.14 : 0.09, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t + (i === 2 ? 0.24 : 0.11));
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + (i === 2 ? 0.26 : 0.12));
    });
  }

  /** Warm, soft contented hum chime for Happy Satiation (never a negative buzz!). */
  public playContentedHum(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.8, Math.min(1.25, this.voicePitch));
    const notes = [392.0 * vp, 493.88 * vp]; // Gentle cozy hum
    notes.forEach((hz, i) => {
      const t = now + i * 0.11;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      osc.frequency.exponentialRampToValueAtTime(hz * 1.02, t + 0.16);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** Warm ascending marimba/kalimba chord celebrating a Daily Golden Heart Stamp! */
  public playGoldenStampChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((hz, i) => {
      const t = now + i * 0.068;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /** Joyous homecoming sparkle flourish when returning with a Welcome-Back Reunion Spark! */
  public playReunionSparkFanfare(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((hz, i) => {
      const t = now + i * 0.075;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = i >= 3 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.1, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.4);
    });
  }

  /** Slower, blissful chewing rhythm on Treat #3 right before the dino's tummy is cozily full! */
  public playSlowChew(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.24;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240 * this.voicePitch, t);
      osc.frequency.exponentialRampToValueAtTime(160 * this.voicePitch, t + 0.14);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.18);
    }
  }

  /** Sparkling sleigh-bell jingle when equipping the Santa Hat or hopping in holiday style! */
  public playSleighBellJingle(soft = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bellFreqs = soft ? [2349, 2793, 3520] : [2093, 2637, 3136, 3520, 4186];
    const amp = soft ? 0.035 : 0.058;
    bellFreqs.forEach((hz, i) => {
      if (!this.ctx) return;
      const t = now + i * (soft ? 0.032 : 0.042);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      osc.frequency.exponentialRampToValueAtTime(hz * 1.015, t + 0.12);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + (soft ? 0.14 : 0.22));
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + (soft ? 0.16 : 0.24));
    });
  }

  /** Soft powdery snow POOF impact sound (filtered crunch + plush low thump!). */
  public playSnowPoof(big = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.2, now);
      filter.frequency.setValueAtTime(big ? 1650 : 2100, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + (big ? 0.26 : 0.16));
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(big ? 0.22 : 0.15, now + 0.018);
      ng.gain.exponentialRampToValueAtTime(0.001, now + (big ? 0.28 : 0.18));
      src.connect(filter).connect(ng).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + (big ? 0.3 : 0.2));
    }
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(big ? 155 : 195, now);
    thump.frequency.exponentialRampToValueAtTime(62, now + (big ? 0.13 : 0.08));
    tg.gain.setValueAtTime(big ? 0.18 : 0.11, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + (big ? 0.15 : 0.09));
    thump.connect(tg).connect(this.getOutputNode());
    thump.start(now);
    thump.stop(now + (big ? 0.16 : 0.1));
  }

  /** Crisp snow-packing crunch as Triceratops rolls a growing giant snowball! */
  public playSnowCrunchRoll(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2400, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.065, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(filter).connect(g).connect(this.getOutputNode());
    src.start(now);
    src.stop(now + 0.1);
  }

  /** Hilarious cartoon cold brain-freeze shiver trill! */
  public playBrainFreezeShiver(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520 * this.voicePitch, now);
    osc.frequency.exponentialRampToValueAtTime(760 * this.voicePitch, now + 0.52);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(26, now);
    lfoGain.gain.setValueAtTime(65, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

    lfo.connect(lfoGain).connect(osc.frequency);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.58);
    lfo.stop(now + 0.58);
  }

  /** Playful cartoon FWIP! whoosh when a dino kicks, flings, or drops a snowball back! */
  public playSnowFling(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.18);
  }

  /** Magical ascending winter glockenspiel chime as snowballs stack into a Mini AR Snowman! */
  public playSnowmanBuildChime(stage: 1 | 2 | 3): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const chord =
      stage === 1
        ? [587.33, 880]
        : stage === 2
          ? [659.25, 880, 1174.66]
          : [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((hz, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.06;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.095, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /** Epic powdery snow explosion + triumphant winter bell sparkle on Snowman Smash! */
  public playSnowmanSmash(): void {
    this.playSnowPoof(true);
    this.playSleighBellJingle(false);
    this.playGiggle();
  }

  /**
   * Lv 6 Dino Sing-Along / Serenade!
   * Plays an expressive melodic species-voiced 6-note dino song (or 3-part Playdate harmony voice!).
   */
  public playDinoSerenade(harmonyPart: 0 | 1 | 2 = 0): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Playful pentatonic melody in C major (harmonyPart 1 = upper 3rd, harmonyPart 2 = warm 5th!)
    const baseMelody = [523.25, 587.33, 659.25, 783.99, 659.25, 1046.5];
    const ratio = harmonyPart === 1 ? 1.25 : harmonyPart === 2 ? 0.75 : 1.0;
    const timbre: OscillatorType = this.isPterosaur ? 'sine' : 'triangle';
    const voiceScale = Math.max(0.76, Math.min(1.38, this.voicePitch));
    const stepSec = 0.27;

    baseMelody.forEach((hz, idx) => {
      if (!this.ctx) return;
      const t = now + idx * stepSec;
      const dur = idx === baseMelody.length - 1 ? 0.56 : 0.25;
      const freq = hz * voiceScale * ratio;

      const osc = this.ctx.createOscillator();
      const vib = this.ctx.createOscillator();
      const vibGain = this.ctx.createGain();
      const g = this.ctx.createGain();

      osc.type = timbre;
      osc.frequency.setValueAtTime(freq * 0.96, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + 0.05);

      vib.type = 'sine';
      vib.frequency.setValueAtTime(6.2, t);
      vibGain.gain.setValueAtTime(freq * 0.018, t);
      vib.connect(vibGain).connect(osc.frequency);

      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(harmonyPart === 0 ? 0.115 : 0.075, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);

      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      vib.start(t);
      osc.stop(t + dur + 0.03);
      vib.stop(t + dur + 0.03);
    });
  }

  /**
   * Lv 7 Musical Rainbow Fetch Ball bounce chime!
   * Plays an ascending pentatonic marimba note scaled by bounce intensity.
   */
  public playRainbowBallChime(noteIndex: number, intensity = 0.8): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
    const hz = scale[Math.abs(noteIndex) % scale.length];
    const amp = Math.max(0.04, Math.min(0.15, intensity * 0.14));

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const og = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(hz, now);
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(hz * 2.0, now);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(amp * 0.28, now + 0.006);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(g).connect(this.getOutputNode());
    overtone.connect(og).connect(this.getOutputNode());
    osc.start(now);
    overtone.start(now);
    osc.stop(now + 0.36);
    overtone.stop(now + 0.14);
  }

  /**
   * Lv 8 Floor Mini-Xylophone crisp resonant wooden/metal bar strike (6 pentatonic bars: C5..C6)!
   */
  public playXylophoneBar(barIndex: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const barFreqs = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const hz = barFreqs[Math.max(0, Math.min(barFreqs.length - 1, barIndex))];

    const main = this.ctx.createOscillator();
    const harmonic = this.ctx.createOscillator();
    const mg = this.ctx.createGain();
    const hg = this.ctx.createGain();

    main.type = 'sine';
    main.frequency.setValueAtTime(hz, now);
    harmonic.type = 'sine';
    harmonic.frequency.setValueAtTime(hz * 3.0, now); // Bright xylophone mallet overtone!

    mg.gain.setValueAtTime(0.001, now);
    mg.gain.linearRampToValueAtTime(0.16, now + 0.006);
    mg.gain.exponentialRampToValueAtTime(0.001, now + 0.44);

    hg.gain.setValueAtTime(0.001, now);
    hg.gain.linearRampToValueAtTime(0.055, now + 0.004);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    main.connect(mg).connect(this.getOutputNode());
    harmonic.connect(hg).connect(this.getOutputNode());
    main.start(now);
    harmonic.start(now);
    main.stop(now + 0.46);
    harmonic.stop(now + 0.1);
  }

  /** Warm twinkling gift-drop fanfare for Lv 7+ Welcome-Home Gift Bringer! */
  public playWelcomeGiftDrop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 783.99, 987.77, 1174.66];
    notes.forEach((hz, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.075;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /** Baby Brachiosaurus Long-Neck Flower Ring-Toss ascending catch chime (stack 1..3)! */
  public playBrachioRingCatch(stackCount: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const base = stackCount >= 3 ? 659.25 : stackCount === 2 ? 523.25 : 440.0;
    const notes = [base, base * 1.25, base * 1.5];
    notes.forEach((hz, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.13, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /** Baby Brachiosaurus celebratory 3-ring neck shake flourish! */
  public playBrachioRingShake(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((hz, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.27);
    });
  }

  /** Warm cozy bassy gentle-giant hum for Cozy Long-Neck Hug & dome/neck rubbing! */
  public playBrachioNeckHug(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(185, now + 0.72);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(9.5, now);
    lfoGain.gain.setValueAtTime(7, now);
    lfo.connect(lfoGain).connect(osc.frequency);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.13, now + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.78);
    lfo.stop(now + 0.78);
  }

  /** Cushioned musical Gentle-Giant Stomp Dance thump + rising marimba beat! */
  public playBrachioStompBeat(beat: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Cushioned low stomp drum
    const drum = this.ctx.createOscillator();
    const dg = this.ctx.createGain();
    drum.type = 'sine';
    drum.frequency.setValueAtTime(128, now);
    drum.frequency.exponentialRampToValueAtTime(52, now + 0.16);
    dg.gain.setValueAtTime(0.18, now);
    dg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    drum.connect(dg).connect(this.getOutputNode());
    drum.start(now);
    drum.stop(now + 0.21);

    // Cheerful marimba sparkle on top
    const melody = [392.0, 440.0, 523.25, 659.25];
    const hz = melody[(beat - 1) % melody.length];
    const bell = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    bell.type = 'triangle';
    bell.frequency.setValueAtTime(hz, now);
    bg.gain.setValueAtTime(0.001, now);
    bg.gain.linearRampToValueAtTime(0.12, now + 0.01);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    bell.connect(bg).connect(this.getOutputNode());
    bell.start(now);
    bell.stop(now + 0.34);
  }

  /** Cute playful rising slide-whistle chime for Over-Table Peek & giant bubble nose-puff! */
  public playBrachioPeekOrPuff(isPuff = false): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isPuff ? 290 : 310, now);
    osc.frequency.exponentialRampToValueAtTime(isPuff ? 620 : 540, now + 0.22);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Soft, cozy wooden-marimba pop for kid menu button taps (instant <=50 ms multimodal feedback). */
  public playUiPop(pitchScale = 1.0): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const base = 520 * Math.max(0.7, Math.min(1.5, pitchScale));
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.24, now + 0.045);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.068);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.075);
  }

  /** Warm ascending two-note bloom when opening a tray, drawer, or modal. */
  public playUiOpen(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [440, 587.33];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t = now + i * 0.045;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.065, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  /** Playful sparkling mystery chime when tapping a "Next Surprise!" gift tile. */
  public playUiMysteryShimmer(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t = now + i * 0.055;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.17);
    }
  }

  /** Cozy lullaby harp triad when patting the nest cushion to tuck in or wake up a dino. */
  public playNestTuckInLullaby(isWake = false): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = isWake ? [523.25, 659.25, 783.99] : [659.25, 587.33, 493.88, 392.0];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t = now + i * (isWake ? 0.08 : 0.11);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.085, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.36);
    }
  }

  /** Soft leafy rustle + twin twinkling firefly bells when poking Lv 2 Nest Ferns. */
  public playNestFernRustle(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    // Soft bandpassed leafy brush noise reusing pre-allocated noiseBuffer (zero GC!)
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600, now);
      filter.Q.setValueAtTime(1.8, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      src.connect(filter).connect(g).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + 0.19);
    }

    // Firefly twinkle notes
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      const t = now + 0.07 + i * 0.08;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 1174.66 : 1567.98, t);
      og.gain.setValueAtTime(0.001, t);
      og.gain.linearRampToValueAtTime(0.055, t + 0.012);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(og).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.24);
    }
  }

  /** Bubbly petal pop + airy harp chime when poking Lv 4 Nest Blossoms. */
  public playNestBlossomPop(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 880.0, 1174.66];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t = now + i * 0.05;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      osc.frequency.exponentialRampToValueAtTime(notes[i] * 1.06, t + 0.14);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.07, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.24);
    }
  }

  /** Warm hollow wooden kalimba/marimba bounce note when poking one of the 6 Lv 6 Musical Toadstools. */
  public playNestToadstoolNote(freqHz: number): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const base = Math.max(260, Math.min(1800, freqHz));

    const body = this.ctx.createOscillator();
    const gBody = this.ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(base * 0.94, now);
    body.frequency.exponentialRampToValueAtTime(base, now + 0.025);
    gBody.gain.setValueAtTime(0.001, now);
    gBody.gain.linearRampToValueAtTime(0.14, now + 0.008);
    gBody.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    body.connect(gBody).connect(this.getOutputNode());
    body.start(now);
    body.stop(now + 0.36);

    // Woody harmonic overtone (3x partial decaying fast like a kalimba/marimba tine)
    const over = this.ctx.createOscillator();
    const gOver = this.ctx.createGain();
    over.type = 'triangle';
    over.frequency.setValueAtTime(base * 2.98, now);
    gOver.gain.setValueAtTime(0.001, now);
    gOver.gain.linearRampToValueAtTime(0.045, now + 0.004);
    gOver.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    over.connect(gOver).connect(this.getOutputNode());
    over.start(now);
    over.stop(now + 0.095);
  }

  /** Liquid droplet plink + shimmering glass harmonic when splashing the Lv 7 Wishing Pond. */
  public playNestPondSplash(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    // Droplet pitch-sweep bloop
    const drop = this.ctx.createOscillator();
    const gd = this.ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(420, now);
    drop.frequency.exponentialRampToValueAtTime(980, now + 0.09);
    gd.gain.setValueAtTime(0.001, now);
    gd.gain.linearRampToValueAtTime(0.11, now + 0.01);
    gd.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    drop.connect(gd).connect(this.getOutputNode());
    drop.start(now);
    drop.stop(now + 0.16);

    // Shimmering wishing harmonic
    const bell = this.ctx.createOscillator();
    const gb = this.ctx.createGain();
    bell.type = 'sine';
    bell.frequency.setValueAtTime(1318.51, now + 0.06);
    gb.gain.setValueAtTime(0.001, now + 0.06);
    gb.gain.linearRampToValueAtTime(0.065, now + 0.08);
    gb.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    bell.connect(gb).connect(this.getOutputNode());
    bell.start(now + 0.06);
    bell.stop(now + 0.44);
  }

  /** Ethereal cascading wind-chimes when tapping the Lv 8 Starlight Vine Arch & Lanterns. */
  public playNestAuroraChime(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [783.99, 987.77, 1174.66, 1567.98, 1975.53];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t = now + i * 0.065;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.48);
    }
  }

  /** Magical botanical harp arpeggio celebrating a sprouting Lv 2–8 Nest Bloom Ceremony! */
  public playNestBloomFanfare(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t = now + i * 0.075;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.085, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.46);
    }
  }

  /** Warm music-box treasure glint when tapping the Keepsake Treasure Nook or Stamp Tablets. */
  public playNestKeepsakeChime(): void {
    if (this.muted) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [880.0, 1174.66, 1396.91];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const t = now + i * 0.055;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.068, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.3);
    }
  }

  /** Cute muffled baby peep from inside an unhatched egg inviting toddlers to tap! */
  public playEggWigglePeep(taps = 0): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.82, Math.min(1.38, this.voicePitch));
    const base = (520 + taps * 45) * vp;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(980, now);
    filter.connect(this.getOutputNode());
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.28, t + 0.07);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.065, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      osc.connect(g).connect(filter);
      osc.start(t);
      osc.stop(t + 0.11);
    }
  }

  /** Adorable downward-then-upward "mrrp?" question chirp when a toy is unreachable behind furniture! */
  public playConfusedQuestion(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.75, Math.min(1.38, this.voicePitch));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(460 * vp, now);
    osc.frequency.exponentialRampToValueAtTime(340 * vp, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(640 * vp, now + 0.27);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.095, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.32);
  }

  /** Gentle talon touchdown + proud avian greeting trill when Mini Pterodactyl lands on a hand! */
  public playHandPerchTouchdown(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.playWingFlap(0.35);
    const notes = [880, 1174.66];
    notes.forEach((hz, i) => {
      const t = now + 0.07 + i * 0.07;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      osc.frequency.exponentialRampToValueAtTime(hz * 1.12, t + 0.06);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.16);
    });
  }

  /** Playful catch yip when grabbing a fetch ball! */
  public playBallCatchYip(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.75, Math.min(1.4, this.voicePitch));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520 * vp, now);
    osc.frequency.exponentialRampToValueAtTime(840 * vp, now + 0.085);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.085, now + 0.014);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Soft bouncy plop when dropping the fetch ball at your feet! */
  public playBallDropPlop(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.09);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.08, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Springy takeoff boing-chirp when hopping onto or off furniture! */
  public playHopBoing(isUp = true): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.76, Math.min(1.35, this.voicePitch));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime((isUp ? 290 : 440) * vp, now);
    osc.frequency.exponentialRampToValueAtTime((isUp ? 560 : 250) * vp, now + 0.13);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.08, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /** Soft sleepy sigh/purr accompanying floating Zzz letters! */
  public playSleepSigh(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.75, Math.min(1.3, this.voicePitch));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(270 * vp, now);
    osc.frequency.exponentialRampToValueAtTime(195 * vp, now + 0.42);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.04, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.48);
  }

  /** Light warm marimba plink for regular Extended-Play hearts & progressive bout shimmer. */
  public playWarmPlink(step = 0): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0];
    const hz = scale[Math.abs(step) % scale.length];
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(hz, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.06, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.18);
  }

  /** Distinct sparkling sticker chime for First-Moment Milestone unlocks (separate from Daily Stamp!). */
  public playMilestoneStickerChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 739.99, 880.0, 1174.66, 1479.98];
    notes.forEach((hz, i) => {
      const t = now + i * 0.055;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = i >= 3 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.095, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.32);
    });
  }

  /** Distinct music-box celesta sparkle for Keepsake unlocks (separate from Level Up!). */
  public playKeepsakeUnlockChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 987.77, 1318.51, 1567.98];
    notes.forEach((hz, i) => {
      const t = now + i * 0.07;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }

  /** Warm twin-harmony celebration when two Playdate dinos reach Best Buddies or Pack Family! */
  public playHerdTierFanfare(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const pairs: Array<[number, number]> = [
      [523.25, 659.25],
      [659.25, 783.99],
      [783.99, 1046.5],
    ];
    pairs.forEach(([a, b], i) => {
      const t = now + i * 0.11;
      for (const hz of [a, b]) {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(hz, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.075, t + 0.018);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(g).connect(this.getOutputNode());
        osc.start(t);
        osc.stop(t + 0.36);
      }
    });
  }

  /** Soft playful air whoosh when tossing a ball, ring, melon, or treat! */
  public playThrowWhoosh(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + 0.12);
    filter.Q.setValueAtTime(1.5, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.035);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter).connect(g).connect(this.getOutputNode());
    src.start(now);
    src.stop(now + 0.15);
  }

  /** Soft sparkly rising pop for continuous bubble-wand painting (throttled live manipulation audio). */
  public playBubbleWandShimmer(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const startHz = 620 + Math.random() * 240;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(startHz * 1.45, now + 0.085);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.048, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /** Warm 2-note curiosity bell when a new Golden Desire Thought Bubble appears! */
  public playDesireChime(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vp = Math.max(0.84, Math.min(1.24, this.voicePitch));
    const notes = [659.25 * vp, 880 * vp];
    notes.forEach((hz, i) => {
      const t = now + i * 0.09;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  /** Crisp warm brass pull-chain click + soft amber chime when toggling the 3D Living Room floor lamp. */
  public playLampSwitch(lampOn: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Tactile metallic click transient
    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(lampOn ? 1480 : 1120, now);
    clickOsc.frequency.exponentialRampToValueAtTime(lampOn ? 620 : 410, now + 0.032);
    clickGain.gain.setValueAtTime(0.001, now);
    clickGain.gain.linearRampToValueAtTime(0.11, now + 0.004);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    clickOsc.connect(clickGain).connect(this.getOutputNode());
    clickOsc.start(now);
    clickOsc.stop(now + 0.045);

    // Soft warm glow chord (rising on, gentle sigh off)
    const freqs = lampOn ? [523.25, 659.25] : [587.33, 440.0];
    freqs.forEach((hz, i) => {
      const t = now + 0.025 + i * 0.055;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** Airy storybook breeze whoosh + gentle pentatonic wind-chime flutter when tapping the window! */
  public playWindowBreeze(winter: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(winter ? 760 : 520, now);
      filter.frequency.exponentialRampToValueAtTime(winter ? 1480 : 920, now + 0.28);
      filter.frequency.exponentialRampToValueAtTime(440, now + 0.72);
      filter.Q.setValueAtTime(2.2, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.065, now + 0.16);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
      src.connect(filter).connect(g).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + 0.78);
    }
    const chimes = winter ? [1046.5, 1318.5, 1568.0] : [783.99, 987.77, 1174.66];
    chimes.forEach((hz, i) => {
      const t = now + 0.07 + i * 0.09;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.042, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /** Warm carved-oak wall clock chime when cycling Morning / Golden Hour / Cozy Night! */
  public playRoomClockChime(modeIndex: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const chords = [
      [523.25, 659.25, 783.99], // Morning: bright C major triad
      [440.0, 554.37, 659.25], // Golden Hour: warm A major glow
      [392.0, 493.88, 587.33], // Cozy Night: dreamy G lullaby
    ];
    const notes = chords[((modeIndex % chords.length) + chords.length) % chords.length];
    notes.forEach((hz, i) => {
      const t = now + i * 0.11;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.068, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  /** Soft cozy plush cushion squish when tapping or landing on the sofa pillows! */
  public playCushionSquish(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.16);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(this.getOutputNode());
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /** Playful wicker rustle + wooden block clink when tapping the woven toy basket! */
  public playBasketRustle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1150, now);
      filter.Q.setValueAtTime(1.8, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.06, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      src.connect(filter).connect(g).connect(this.getOutputNode());
      src.start(now);
      src.stop(now + 0.18);
    }
    [680, 910].forEach((hz, i) => {
      const t = now + 0.03 + i * 0.065;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.1);
    });
  }
}
