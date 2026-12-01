/**
 * Procedural Web Audio synthesizer for Milestones 1 & 2.
 * Zero external audio assets needed; cleanly abstracted behind cue methods so
 * curated .ogg clips can layer or drop in later without changing callers.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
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
    tapOsc.connect(tapGain).connect(this.ctx.destination);
    tapOsc.start(now);
    tapOsc.stop(now + 0.1);

    const peep = this.ctx.createOscillator();
    const peepGain = this.ctx.createGain();
    peep.type = 'sine';
    const startP = 520 + progress * 180;
    peep.frequency.setValueAtTime(startP, now + 0.06);
    peep.frequency.exponentialRampToValueAtTime(startP * 1.38, now + 0.18);
    peepGain.gain.setValueAtTime(0.001, now + 0.06);
    peepGain.gain.linearRampToValueAtTime(0.09, now + 0.10);
    peepGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    peep.connect(peepGain).connect(this.ctx.destination);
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
    popOsc.connect(popGain).connect(this.ctx.destination);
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
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.30);
    });

    setTimeout(() => this.playChirp(0.95), 340);
  }

  public playChirp(energy = 0.7): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    const jitter = 0.94 + Math.random() * 0.12;
    const f0 = (440 + energy * 180) * jitter;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * (1.42 + energy * 0.22), now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.12, now + 0.21);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);

    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playPurr(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    const carrier = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const outGain = this.ctx.createGain();

    carrier.type = 'triangle';
    carrier.frequency.setValueAtTime(118 + Math.random() * 14, now);
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(20, now);
    lfoGain.gain.setValueAtTime(0.045, now);

    outGain.gain.setValueAtTime(0.001, now);
    outGain.gain.linearRampToValueAtTime(0.085, now + 0.08);
    outGain.gain.linearRampToValueAtTime(0.075, now + 0.42);
    outGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

    lfo.connect(lfoGain).connect(outGain.gain);
    carrier.connect(outGain).connect(this.ctx.destination);

    carrier.start(now);
    lfo.start(now);
    carrier.stop(now + 0.58);
    lfo.stop(now + 0.58);
  }

  public playGiggle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const pitches = [620, 760, 910];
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
      osc.connect(gain).connect(this.ctx.destination);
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
      osc.connect(gain).connect(this.ctx.destination);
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
        src.connect(filter).connect(ng).connect(this.ctx.destination);
        src.start(t);
        src.stop(t + 0.12);
      }
    }
  }

  public playSneezeInhale(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.36);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.40);
  }

  public playSneezeBlast(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Punchy cartoon ACHOO! burst
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200, now);
      filter.frequency.exponentialRampToValueAtTime(520, now + 0.24);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(filter).connect(gain).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.30);
    }

    const squeak = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    squeak.type = 'triangle';
    squeak.frequency.setValueAtTime(980, now);
    squeak.frequency.exponentialRampToValueAtTime(240, now + 0.19);
    sg.gain.setValueAtTime(0.18, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    squeak.connect(sg).connect(this.ctx.destination);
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
    osc.connect(gain).connect(this.ctx.destination);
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
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playFootstep(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.055);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playTinyRawr(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Hilarious fierce-but-squeaky baby T-Rex mini roar!
    const osc = this.ctx.createOscillator();
    const vibrato = this.ctx.createOscillator();
    const vibGain = this.ctx.createGain();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(580, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.62);

    vibrato.frequency.setValueAtTime(34, now);
    vibGain.gain.setValueAtTime(24, now);
    vibrato.connect(vibGain).connect(osc.frequency);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);

    osc.connect(filter).connect(gain).connect(this.ctx.destination);
    osc.start(now);
    vibrato.start(now);
    osc.stop(now + 0.7);
    vibrato.stop(now + 0.7);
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
      osc.connect(g).connect(this.ctx.destination);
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
      src.connect(filter).connect(ng).connect(this.ctx.destination);
      src.start(tSlap);
      src.stop(tSlap + 0.1);
    }
    setTimeout(() => this.playChirp(0.95), 450);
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
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playTummyRumble(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.linearRampToValueAtTime(62, now + 0.28);
    osc.frequency.linearRampToValueAtTime(84, now + 0.45);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.52);
  }

  public playCuriousTilt(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Sweet inquisitive puppy "mrrp?" rising glide
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(710, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(820, now + 0.28);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  public playCozyYawn(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Warm rising-then-sighing baby dino yawn
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.55);
    osc.frequency.exponentialRampToValueAtTime(220, now + 1.25);
    gain.gain.setValueAtTime(0.001, now + 0.12);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.42);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.32);
    osc.connect(gain).connect(this.ctx.destination);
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
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.20);
    });
  }

  public playPeekABoo(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Quiet shy dip followed by joyful pop-out "BOO!" chirp at ~0.82s
    const shy = this.ctx.createOscillator();
    const shyG = this.ctx.createGain();
    shy.type = 'sine';
    shy.frequency.setValueAtTime(480, now + 0.08);
    shy.frequency.exponentialRampToValueAtTime(340, now + 0.26);
    shyG.gain.setValueAtTime(0.001, now + 0.08);
    shyG.gain.linearRampToValueAtTime(0.06, now + 0.12);
    shyG.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    shy.connect(shyG).connect(this.ctx.destination);
    shy.start(now + 0.08);
    shy.stop(now + 0.30);

    setTimeout(() => this.playChirp(1.0), 820);
  }
}
