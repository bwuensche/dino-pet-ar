import {
  PEDIATRIC_AUDIO_SAFETY,
  type SpatialAudioParams,
  type SpeciesAudioProfile,
} from '../../core/audio/audioDesign.ts';

/**
 * Reusable Storybook Acoustic Instruments, Formant Creature Synth & Pre-Baked Noise/IR Bank.
 * Zero per-tap AudioBuffer allocations; routes strictly via `AudioCueBus` (`masterGain -> EQ -> limiter`).
 */

export type NoiseKind = 'white' | 'pink' | 'brown' | 'crackle';

export interface AudioNoiseBank {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
  crackle: AudioBuffer;
  roomIR: AudioBuffer;
}

export interface AudioCueBus {
  ctx: AudioContext;
  /** Dry master bus (upstream of masterGain -> pediatricEq -> limiter). */
  dryOut: AudioNode;
  /** Shared cozy living-room reverb send (upstream of ConvolverNode -> masterGain). */
  reverbSend: AudioNode | null;
  noiseBank: AudioNoiseBank | null;
  spatial: SpatialAudioParams;
}

/** Deterministic fast LCG so pre-baked buffers sound warm, consistent, and test-reproducible. */
function makePrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Allocates all reusable noise & impulse-response buffers ONCE during `AudioEngine.unlock()`.
 * Total memory footprint: ~250 KB across all 5 buffers.
 */
export function createAudioNoiseBank(ctx: AudioContext): AudioNoiseBank {
  const sr = Math.max(22050, ctx.sampleRate || 44100);
  const rand = makePrng(0x5a17d10);

  // 1. White noise (0.55 s) — crisp snaps, sizzles, splashes, sleigh shimmer
  const whiteLen = Math.floor(sr * 0.55);
  const white = ctx.createBuffer(1, whiteLen, sr);
  const whiteData = white.getChannelData(0);
  for (let i = 0; i < whiteLen; i++) {
    whiteData[i] = rand() * 2 - 1;
  }

  // 2. Pink noise (0.65 s, Paul Kellet 7-pole approximation) — organic breath, leaves, wind, soft wings
  const pinkLen = Math.floor(sr * 0.65);
  const pink = ctx.createBuffer(1, pinkLen, sr);
  const pinkData = pink.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < pinkLen; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    pinkData[i] = Math.max(-1, Math.min(1, sample));
  }

  // 3. Brown / soft-rumble noise (0.55 s) — plush stomps, snow thumps, cushion puffs
  const brownLen = Math.floor(sr * 0.55);
  const brown = ctx.createBuffer(1, brownLen, sr);
  const brownData = brown.getChannelData(0);
  let lastOut = 0;
  for (let i = 0; i < brownLen; i++) {
    const w = rand() * 2 - 1;
    lastOut = (lastOut + 0.032 * w) / 1.032;
    brownData[i] = Math.max(-1, Math.min(1, lastOut * 3.1));
  }

  // 4. Crisp organic crackle (0.45 s) — flaky biscuits, egg-shell cracks, leafy fern tears, packing snow
  const crackleLen = Math.floor(sr * 0.45);
  const crackle = ctx.createBuffer(1, crackleLen, sr);
  const crackleData = crackle.getChannelData(0);
  let prev = 0;
  for (let i = 0; i < crackleLen; i++) {
    const u = rand();
    let burst = 0;
    if (u > 0.962) {
      burst = (rand() * 2 - 1) * (0.65 + rand() * 0.35);
    } else if (u > 0.86) {
      burst = (rand() * 2 - 1) * 0.24;
    } else {
      burst = (rand() * 2 - 1) * 0.05;
    }
    // Slight high-pass crispness
    const hp = burst - prev * 0.42;
    prev = burst;
    crackleData[i] = Math.max(-1, Math.min(1, hp));
  }

  // 5. Warm Cozy Living-Room Impulse Response (0.42 s stereo) — wooden walls, braided rug, plush sofa warmth
  const irLen = Math.floor(sr * PEDIATRIC_AUDIO_SAFETY.roomReverbDurationSec);
  const roomIR = ctx.createBuffer(2, irLen, sr);
  const tapTimesSec = [0.008, 0.015, 0.024, 0.037, 0.053, 0.071];
  const tapGainsL = [0.58, 0.42, 0.31, 0.24, 0.16, 0.1];
  const tapGainsR = [0.46, 0.54, 0.28, 0.27, 0.14, 0.11];

  for (let ch = 0; ch < 2; ch++) {
    const data = roomIR.getChannelData(ch);
    const tapGains = ch === 0 ? tapGainsL : tapGainsR;
    // Early reflections
    for (let tIdx = 0; tIdx < tapTimesSec.length; tIdx++) {
      const sampleIdx = Math.min(irLen - 1, Math.floor((tapTimesSec[tIdx] + ch * 0.0023) * sr));
      data[sampleIdx] += tapGains[tIdx] * (tIdx % 2 === 0 ? 1 : -1);
    }
    // Soft low-passed diffuse wooden-room tail
    let lp = 0;
    for (let i = 0; i < irLen; i++) {
      const tNorm = i / irLen;
      const env = Math.pow(1 - tNorm, 2.65) * 0.22;
      const w = (rand() * 2 - 1) * env;
      lp = lp * 0.72 + w * 0.28;
      data[i] = Math.max(-1, Math.min(1, data[i] + lp));
    }
  }

  return { white, pink, brown, crackle, roomIR };
}

/**
 * Creates a lightweight spatialized cue outlet feeding BOTH the dry master bus
 * and (optionally) the shared living-room reverb bus.
 * Uses `StereoPannerNode` (universally fast & Safari/Quest-safe) + distance gain
 * + optional lowpass filter when muffled under furniture or behind the listener.
 */
const outletChainMap = new WeakMap<AudioNode, AudioNode[]>();

function disconnectNodes(nodes: readonly AudioNode[]): void {
  for (let i = 0; i < nodes.length; i++) {
    try {
      nodes[i].disconnect();
    } catch {
      // Ignore already-disconnected or mock nodes
    }
  }
}

/** Disconnects transient AudioNodes on `ended` (prevents iOS WebKit audio-thread creep). */
export function attachAutoDisconnect(
  source: AudioScheduledSourceNode,
  extraNodes: readonly AudioNode[],
  outlet?: AudioNode,
): void {
  if (typeof source.addEventListener !== 'function') return;
  source.addEventListener(
    'ended',
    () => {
      disconnectNodes([source, ...extraNodes]);
      const chain = outlet ? outletChainMap.get(outlet) : undefined;
      if (outlet && chain) {
        outletChainMap.delete(outlet);
        disconnectNodes(chain);
      }
    },
    { once: true },
  );
}

export function routeCueOutput(bus: AudioCueBus, reverbSendMultiplier = 1.0): AudioNode {
  const { ctx, dryOut, reverbSend, spatial } = bus;
  const needPan = Math.abs(spatial.pan) > 0.025 && typeof ctx.createStereoPanner === 'function';
  const needMuffle = spatial.muffleCutoffHz < 15000;
  const needDistGain = spatial.distanceGain < 0.99;
  const wantReverb = reverbSend !== null && reverbSendMultiplier > 0.01 && spatial.reverbSend > 0.01;
  if (!needPan && !needMuffle && !needDistGain && !wantReverb) return dryOut;

  const input = ctx.createGain();
  input.gain.value = spatial.distanceGain;
  const chain: AudioNode[] = [input];
  let head: AudioNode = input;
  if (needMuffle) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = spatial.muffleCutoffHz;
    lp.Q.value = 0.75;
    head = head.connect(lp);
    chain.push(lp);
  }
  if (needPan) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = spatial.pan;
    head = head.connect(panner);
    chain.push(panner);
  }
  head.connect(dryOut);
  if (wantReverb && reverbSend) {
    const sendGain = ctx.createGain();
    sendGain.gain.value = Math.min(0.45, spatial.reverbSend * reverbSendMultiplier);
    head.connect(sendGain).connect(reverbSend);
    chain.push(sendGain);
  }
  outletChainMap.set(input, chain);
  return input;
}

export interface NoiseLayerOpts {
  startTime: number;
  duration: number;
  gain: number;
  filterType?: BiquadFilterType;
  freqStart: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
  reverbMul?: number;
  /** Offset into pre-baked buffer (0..0.25 s) for natural anti-repetition texture variation. */
  bufferOffset?: number;
  /** Optional shared cue outlet so callers avoid creating duplicate spatial/reverb node chains. */
  targetOut?: AudioNode;
}

/** Plays a shaped slice from the pre-baked noise bank (zero buffer allocations). */
export function playNoiseLayer(bus: AudioCueBus, kind: NoiseKind, opts: NoiseLayerOpts): void {
  if (!bus.noiseBank) return;
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.02, opts.duration);
  const attack = Math.max(PEDIATRIC_AUDIO_SAFETY.minAttackSec, Math.min(dur * 0.45, opts.attack ?? 0.012));

  const src = ctx.createBufferSource();
  src.buffer = bus.noiseBank[kind];
  if (dur > src.buffer.duration * 0.85) {
    src.loop = true;
  }

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType ?? 'bandpass';
  filter.frequency.setValueAtTime(Math.max(40, opts.freqStart), t);
  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), t + dur);
  }
  filter.Q.setValueAtTime(opts.q ?? 1.4, t);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0008, t);
  g.gain.linearRampToValueAtTime(Math.max(0.001, opts.gain), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

  const ownedOut = opts.targetOut ? undefined : routeCueOutput(bus, opts.reverbMul ?? 0.4);
  const out = opts.targetOut ?? ownedOut!;
  src.connect(filter).connect(g).connect(out);
  attachAutoDisconnect(src, [filter, g], ownedOut);

  const offset = Math.max(0, Math.min(0.22, opts.bufferOffset ?? Math.random() * 0.16));
  src.start(t, offset);
  src.stop(t + dur + 0.025);
}

export interface AcousticNoteOpts {
  freq: number;
  startTime: number;
  duration?: number;
  gain?: number;
  reverbMul?: number;
  /** Subtle upward or downward pitch bend ratio at note attack (e.g. 0.96 -> 1.0). */
  bendFromRatio?: number;
}

/**
 * Warm rosewood Marimba / Wooden Xylophone bar:
 * soft felt-mallet tap + sine fundamental + fast-decaying 3.98x wooden bar 2nd mode!
 */
export function playMarimbaNote(bus: AudioCueBus, opts: AcousticNoteOpts): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.08, opts.duration ?? 0.34);
  const gain = opts.gain ?? 0.13;
  const hz = Math.max(130, Math.min(3600, opts.freq));
  const out = routeCueOutput(bus, opts.reverbMul ?? 0.9);

  // Fundamental rosewood bar body
  const body = ctx.createOscillator();
  const bodyG = ctx.createGain();
  body.type = 'sine';
  const startHz = hz * (opts.bendFromRatio ?? 1.018);
  body.frequency.setValueAtTime(startHz, t);
  body.frequency.exponentialRampToValueAtTime(hz, t + 0.018);
  bodyG.gain.setValueAtTime(0.0008, t);
  bodyG.gain.linearRampToValueAtTime(gain, t + 0.006);
  bodyG.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  body.connect(bodyG).connect(out);
  attachAutoDisconnect(body, [bodyG], out);
  body.start(t);
  body.stop(t + dur + 0.02);

  // Rosewood 2nd overtone (~3.98x fundamental, decays quickly for authentic woody "tok")
  const overHz = Math.min(7800, hz * 3.98);
  const over = ctx.createOscillator();
  const overG = ctx.createGain();
  over.type = 'sine';
  over.frequency.setValueAtTime(overHz, t);
  overG.gain.setValueAtTime(0.0008, t);
  overG.gain.linearRampToValueAtTime(gain * 0.22, t + 0.004);
  overG.gain.exponentialRampToValueAtTime(0.0008, t + Math.min(0.085, dur * 0.3));
  over.connect(overG).connect(out);
  over.start(t);
  over.stop(t + Math.min(0.1, dur * 0.35));

  // Soft felt-mallet knock transient
  if (bus.noiseBank) {
    const src = ctx.createBufferSource();
    src.buffer = bus.noiseBank.pink;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(Math.min(3200, hz * 2.4), t);
    bp.Q.setValueAtTime(2.0, t);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0008, t);
    ng.gain.linearRampToValueAtTime(gain * 0.28, t + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0008, t + 0.024);
    src.connect(bp).connect(ng).connect(out);
    src.start(t, Math.random() * 0.18);
    src.stop(t + 0.032);
  }
}

/**
 * Warm hollow wooden Kalimba / Toadstool Drum tine:
 * resonant gourd cavity body + warm slightly detuned metallic tine overtone (2.94x).
 */
export function playKalimbaNote(bus: AudioCueBus, opts: AcousticNoteOpts): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.12, opts.duration ?? 0.38);
  const gain = opts.gain ?? 0.13;
  const hz = Math.max(180, Math.min(2800, opts.freq));
  const out = routeCueOutput(bus, opts.reverbMul ?? 1.0);

  const body = ctx.createOscillator();
  const bodyG = ctx.createGain();
  body.type = 'sine';
  body.frequency.setValueAtTime(hz * 0.94, t);
  body.frequency.exponentialRampToValueAtTime(hz, t + 0.022);
  bodyG.gain.setValueAtTime(0.0008, t);
  bodyG.gain.linearRampToValueAtTime(gain, t + 0.007);
  bodyG.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  body.connect(bodyG).connect(out);
  attachAutoDisconnect(body, [bodyG], out);
  body.start(t);
  body.stop(t + dur + 0.02);

  const tine = ctx.createOscillator();
  const tineG = ctx.createGain();
  tine.type = 'triangle';
  tine.frequency.setValueAtTime(Math.min(7200, hz * 2.94), t);
  tineG.gain.setValueAtTime(0.0008, t);
  tineG.gain.linearRampToValueAtTime(gain * 0.26, t + 0.004);
  tineG.gain.exponentialRampToValueAtTime(0.0008, t + Math.min(0.11, dur * 0.34));
  tine.connect(tineG).connect(out);
  tine.start(t);
  tine.stop(t + Math.min(0.13, dur * 0.4));
}

/**
 * Sparkling Storybook Celesta / Music-Box Bell:
 * pure glassy fundamental + octave warmth + crystalline 4.02x bell shimmer.
 */
export function playCelestaNote(bus: AudioCueBus, opts: AcousticNoteOpts): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.16, opts.duration ?? 0.46);
  const gain = opts.gain ?? 0.095;
  const hz = Math.max(260, Math.min(3400, opts.freq));
  const out = routeCueOutput(bus, opts.reverbMul ?? 1.35);

  const f1 = ctx.createOscillator();
  const g1 = ctx.createGain();
  f1.type = 'sine';
  f1.frequency.setValueAtTime(hz, t);
  g1.gain.setValueAtTime(0.0008, t);
  g1.gain.linearRampToValueAtTime(gain, t + 0.008);
  g1.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  f1.connect(g1).connect(out);
  attachAutoDisconnect(f1, [g1], out);
  f1.start(t);
  f1.stop(t + dur + 0.025);

  const f2 = ctx.createOscillator();
  const g2 = ctx.createGain();
  f2.type = 'sine';
  f2.frequency.setValueAtTime(Math.min(8200, hz * 2.003), t);
  g2.gain.setValueAtTime(0.0008, t);
  g2.gain.linearRampToValueAtTime(gain * 0.34, t + 0.006);
  g2.gain.exponentialRampToValueAtTime(0.0008, t + dur * 0.56);
  f2.connect(g2).connect(out);
  f2.start(t);
  f2.stop(t + dur * 0.6);

  if (hz * 4.02 < 9500) {
    const f3 = ctx.createOscillator();
    const g3 = ctx.createGain();
    f3.type = 'sine';
    f3.frequency.setValueAtTime(hz * 4.02, t);
    g3.gain.setValueAtTime(0.0008, t);
    g3.gain.linearRampToValueAtTime(gain * 0.14, t + 0.004);
    g3.gain.exponentialRampToValueAtTime(0.0008, t + Math.min(0.14, dur * 0.28));
    f3.connect(g3).connect(out);
    f3.start(t);
    f3.stop(t + Math.min(0.16, dur * 0.32));
  }
}

/** Plucked Storybook Harp string: triangle + octave overtone through a fast-mellowing lowpass. */
export function playHarpPluck(bus: AudioCueBus, opts: AcousticNoteOpts): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.18, opts.duration ?? 0.52);
  const gain = opts.gain ?? 0.1;
  const hz = Math.max(160, Math.min(2600, opts.freq));
  const out = routeCueOutput(bus, opts.reverbMul ?? 1.45);
  const osc = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const lp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(hz, t);
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(hz * 2.0, t);
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(Math.min(6800, hz * 5.2), t);
  lp.frequency.exponentialRampToValueAtTime(Math.max(420, hz * 1.45), t + dur * 0.72);
  lp.Q.setValueAtTime(1.1, t);
  const subG = ctx.createGain();
  subG.gain.value = 0.24;
  g.gain.setValueAtTime(0.0008, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.009);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  osc.connect(lp);
  osc2.connect(subG).connect(lp);
  lp.connect(g).connect(out);
  attachAutoDisconnect(osc, [osc2, subG, lp, g], out);
  osc.start(t);
  osc2.start(t);
  osc.stop(t + dur + 0.025);
  osc2.stop(t + dur + 0.025);
}

/**
 * Hollow tactile Wood Block / Ceramic Egg / Bowling Pin knock:
 * dual pitch-dropping cavity tones + tiny crisp impact crack.
 */
export function playWoodBlockTap(
  bus: AudioCueBus,
  opts: { startTime: number; freq: number; gain?: number; duration?: number; crispness?: number },
): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const hz = Math.max(140, Math.min(2400, opts.freq));
  const dur = Math.max(0.045, opts.duration ?? 0.09);
  const gain = opts.gain ?? 0.16;
  const out = routeCueOutput(bus, 0.55);

  const body = ctx.createOscillator();
  const bg = ctx.createGain();
  body.type = 'triangle';
  body.frequency.setValueAtTime(hz * 1.15, t);
  body.frequency.exponentialRampToValueAtTime(hz * 0.62, t + dur * 0.75);
  bg.gain.setValueAtTime(0.0008, t);
  bg.gain.linearRampToValueAtTime(gain, t + 0.004);
  bg.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  body.connect(bg).connect(out);
  attachAutoDisconnect(body, [bg], out);
  body.start(t);
  body.stop(t + dur + 0.015);

  const ring = ctx.createOscillator();
  const rg = ctx.createGain();
  ring.type = 'sine';
  ring.frequency.setValueAtTime(Math.min(4800, hz * 2.18), t);
  ring.frequency.exponentialRampToValueAtTime(Math.min(4200, hz * 1.85), t + dur * 0.55);
  rg.gain.setValueAtTime(0.0008, t);
  rg.gain.linearRampToValueAtTime(gain * 0.34, t + 0.004);
  rg.gain.exponentialRampToValueAtTime(0.0008, t + dur * 0.65);
  ring.connect(rg).connect(out);
  ring.start(t);
  ring.stop(t + dur * 0.75);

  if (bus.noiseBank && (opts.crispness ?? 0.35) > 0.02) {
    playNoiseLayer(bus, 'crackle', {
      startTime: t,
      duration: 0.028,
      gain: gain * (opts.crispness ?? 0.35),
      filterType: 'bandpass',
      freqStart: Math.min(3600, hz * 2.8),
      q: 1.8,
      attack: 0.004,
      targetOut: out,
    });
  }
}

export interface PitchKeyframe {
  /** Normalized time offset in [0..1] across `duration`. */
  at: number;
  /** Frequency multiplier applied to `baseHz` (or direct Hz if `absoluteHz` is true). */
  ratio: number;
}

export interface SpeciesVocalOpts {
  startTime: number;
  duration: number;
  /** Base fundamental Hz before `profile.pitchMultiplier` is applied (unless `alreadyScaled` is true). */
  baseHz: number;
  alreadyScaled?: boolean;
  /** Pitch envelope keyframes (start ratio at 0, targets through 1). */
  pitchCurve: readonly PitchKeyframe[];
  gain?: number;
  attack?: number;
  /** Multiplier for formant opening (`1.0` neutral, `> 1.15` bright wide-open mouth, `< 0.8` cozy closed hum). */
  vowelOpenStart?: number;
  vowelOpenEnd?: number;
  /** Optional vibrato override multiplier (`0` = none, `1` = species default, `2` = expressive trill/roar). */
  vibratoScale?: number;
  /** Optional breathiness multiplier (`1` = species default). */
  breathScale?: number;
  /** Optional override for waveform (e.g. `'sine'` for super-soft lullaby sigh). */
  waveformOverride?: OscillatorType;
  reverbMul?: number;
}

/**
 * Biological 4-Species Formant Creature Synthesizer:
 * Routes a species-tailored glottal oscillator (+ optional Pterosaur syrinx harmonic + subtle breath noise)
 * through dual parallel vocal-tract bandpass formant cavities (F1 chest/throat + F2 mouth/beak),
 * giving Baby T-Rex, Mini Pterodactyl, Baby Triceratops, and Baby Brachiosaurus unmistakable Pixar voices!
 */
export function playSpeciesVocal(
  bus: AudioCueBus,
  profile: SpeciesAudioProfile,
  opts: SpeciesVocalOpts,
): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.055, opts.duration);
  const attack = Math.max(PEDIATRIC_AUDIO_SAFETY.minAttackSec, Math.min(dur * 0.42, opts.attack ?? 0.02));
  const gain = opts.gain ?? 0.13;
  const scale = opts.alreadyScaled ? 1.0 : profile.pitchMultiplier;
  const rootHz = Math.max(70, Math.min(2600, opts.baseHz * scale));
  const out = routeCueOutput(bus, opts.reverbMul ?? 0.85);

  const sourceBus = ctx.createGain();
  sourceBus.gain.value = 1.0;

  // Primary glottal oscillator
  const osc = ctx.createOscillator();
  osc.type = opts.waveformOverride ?? profile.vocalWaveform;
  const firstRatio = opts.pitchCurve[0]?.ratio ?? 1.0;
  osc.frequency.setValueAtTime(Math.max(55, rootHz * firstRatio), t);
  for (let i = 1; i < opts.pitchCurve.length; i++) {
    const kf = opts.pitchCurve[i];
    const targetHz = Math.max(55, Math.min(4800, rootHz * kf.ratio));
    osc.frequency.exponentialRampToValueAtTime(targetHz, t + dur * Math.max(0.02, Math.min(1, kf.at)));
  }

  // Optional warm sub-fundamental body for triangle/sawtooth voices so small speakers hear full warmth
  const sub = ctx.createOscillator();
  const subG = ctx.createGain();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(Math.max(55, rootHz * firstRatio), t);
  for (let i = 1; i < opts.pitchCurve.length; i++) {
    const kf = opts.pitchCurve[i];
    sub.frequency.exponentialRampToValueAtTime(
      Math.max(55, Math.min(4800, rootHz * kf.ratio)),
      t + dur * Math.max(0.02, Math.min(1, kf.at)),
    );
  }
  subG.gain.value = 0.42;
  osc.connect(sourceBus);
  sub.connect(subG).connect(sourceBus);

  // Pterosaur avian syrinx coupled harmonic oscillator (adds realistic bird/raptor shimmer!)
  let syrinxOsc: OscillatorNode | null = null;
  if (profile.syrinxHarmonicRatio > 0) {
    syrinxOsc = ctx.createOscillator();
    const syrinxG = ctx.createGain();
    syrinxOsc.type = 'sine';
    const r = profile.syrinxHarmonicRatio;
    syrinxOsc.frequency.setValueAtTime(Math.min(5400, rootHz * firstRatio * r), t);
    for (let i = 1; i < opts.pitchCurve.length; i++) {
      const kf = opts.pitchCurve[i];
      syrinxOsc.frequency.exponentialRampToValueAtTime(
        Math.min(5400, Math.max(90, rootHz * kf.ratio * r)),
        t + dur * Math.max(0.02, Math.min(1, kf.at)),
      );
    }
    syrinxG.gain.value = 0.28;
    syrinxOsc.connect(syrinxG).connect(sourceBus);
  }

  // Organic vocal vibrato / flutter
  let vibOsc: OscillatorNode | null = null;
  const vibScale = opts.vibratoScale ?? 1.0;
  if (vibScale > 0.05 && dur >= 0.09) {
    vibOsc = ctx.createOscillator();
    const vibG = ctx.createGain();
    vibOsc.type = 'sine';
    vibOsc.frequency.setValueAtTime(profile.vibratoHz * (0.85 + Math.min(2.2, vibScale) * 0.25), t);
    vibG.gain.setValueAtTime(rootHz * profile.vibratoDepth * vibScale, t);
    vibOsc.connect(vibG);
    vibG.connect(osc.frequency);
    vibG.connect(sub.frequency);
    if (syrinxOsc) vibG.connect(syrinxOsc.frequency);
  }

  // Subtle organic breath aspiration pink noise
  let breathSrc: AudioBufferSourceNode | null = null;
  const breathAmt = profile.breathMix * (opts.breathScale ?? 1.0);
  if (bus.noiseBank && breathAmt > 0.02) {
    breathSrc = ctx.createBufferSource();
    breathSrc.buffer = bus.noiseBank.pink;
    if (dur > breathSrc.buffer.duration * 0.85) breathSrc.loop = true;
    const breathG = ctx.createGain();
    breathG.gain.value = Math.min(0.45, breathAmt);
    breathSrc.connect(breathG).connect(sourceBus);
  }

  // Parallel vocal-tract formant resonators (F1 throat/chest + F2 mouth/beak) + soft warm direct body
  const openStart = Math.max(0.55, Math.min(1.65, opts.vowelOpenStart ?? 1.0));
  const openEnd = Math.max(0.55, Math.min(1.65, opts.vowelOpenEnd ?? openStart));

  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass';
  f1.frequency.setValueAtTime(Math.max(180, Math.min(3400, profile.formant1Hz * openStart)), t);
  if (openEnd !== openStart) {
    f1.frequency.exponentialRampToValueAtTime(
      Math.max(180, Math.min(3400, profile.formant1Hz * openEnd)),
      t + dur,
    );
  }
  f1.Q.setValueAtTime(profile.formant1Q, t);

  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass';
  f2.frequency.setValueAtTime(Math.max(400, Math.min(4400, profile.formant2Hz * openStart)), t);
  if (openEnd !== openStart) {
    f2.frequency.exponentialRampToValueAtTime(
      Math.max(400, Math.min(4400, profile.formant2Hz * openEnd)),
      t + dur,
    );
  }
  f2.Q.setValueAtTime(profile.formant2Q, t);

  // Soft warm fundamental bridge so melody pitch always reads clearly even on tiny tablet/phone speakers
  const bodyLp = ctx.createBiquadFilter();
  bodyLp.type = 'lowpass';
  bodyLp.frequency.setValueAtTime(Math.min(2600, Math.max(480, rootHz * 2.2)), t);

  const f1Gain = ctx.createGain();
  f1Gain.gain.value = 0.82;
  const f2Gain = ctx.createGain();
  f2Gain.gain.value = 0.44;
  const bodyBridgeGain = ctx.createGain();
  bodyBridgeGain.gain.value = 0.36;

  const envGain = ctx.createGain();
  envGain.gain.setValueAtTime(0.0008, t);
  envGain.gain.linearRampToValueAtTime(gain, t + attack);
  if (dur > attack + 0.06) {
    envGain.gain.setTargetAtTime(gain * 0.72, t + attack + (dur - attack) * 0.35, dur * 0.28);
  }
  envGain.gain.exponentialRampToValueAtTime(0.0008, t + dur);

  sourceBus.connect(f1).connect(f1Gain).connect(envGain);
  sourceBus.connect(f2).connect(f2Gain).connect(envGain);
  sourceBus.connect(bodyLp).connect(bodyBridgeGain).connect(envGain);
  envGain.connect(out);
  attachAutoDisconnect(osc, [sub, sourceBus, f1, f2, bodyLp, f1Gain, f2Gain, bodyBridgeGain, envGain], out);
  const stopAt = t + dur + 0.03;
  osc.start(t);
  sub.start(t);
  osc.stop(stopAt);
  sub.stop(stopAt);
  if (syrinxOsc) {
    syrinxOsc.start(t);
    syrinxOsc.stop(stopAt);
  }
  if (vibOsc) {
    vibOsc.start(t);
    vibOsc.stop(stopAt);
  }
  if (breathSrc) {
    breathSrc.start(t, Math.random() * 0.2);
    breathSrc.stop(stopAt);
  }
}

/**
 * Twin Carved-Oak Jungle Bongos (`rex_baby` — `inst_rex_bongo`):
 * Authentic taut-skin pitch drop + resonant wooden oak shell 2nd partial + crisp palm/slap transient!
 */
export function playBongoHit(
  bus: AudioCueBus,
  opts: { startTime: number; stroke: 'low' | 'high' | 'slap'; gain?: number },
): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const gain = opts.gain ?? 0.14;
  const out = routeCueOutput(bus, 0.72);

  const isLow = opts.stroke === 'low';
  const isSlap = opts.stroke === 'slap';
  const fStart = isLow ? 258 : isSlap ? 465 : 395;
  const fEnd = isLow ? 162 : isSlap ? 305 : 278;
  const dur = isLow ? 0.19 : isSlap ? 0.13 : 0.15;

  // Resonant drumhead membrane fundamental
  const body = ctx.createOscillator();
  const bodyG = ctx.createGain();
  body.type = 'sine';
  body.frequency.setValueAtTime(fStart, t);
  body.frequency.exponentialRampToValueAtTime(fEnd, t + 0.048);
  bodyG.gain.setValueAtTime(0.0008, t);
  bodyG.gain.linearRampToValueAtTime(gain, t + 0.005);
  bodyG.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  body.connect(bodyG).connect(out);
  attachAutoDisconnect(body, [bodyG], out);
  body.start(t);
  body.stop(t + dur + 0.02);

  // Carved-oak cavity 2nd partial (~1.62x) for warm woody hollow punch
  const wood = ctx.createOscillator();
  const woodG = ctx.createGain();
  wood.type = 'triangle';
  wood.frequency.setValueAtTime(fStart * 1.62, t);
  wood.frequency.exponentialRampToValueAtTime(fEnd * 1.56, t + 0.042);
  woodG.gain.setValueAtTime(0.0008, t);
  woodG.gain.linearRampToValueAtTime(gain * (isSlap ? 0.42 : 0.28), t + 0.004);
  woodG.gain.exponentialRampToValueAtTime(0.0008, t + dur * 0.62);
  wood.connect(woodG).connect(out);
  wood.start(t);
  wood.stop(t + dur * 0.68 + 0.02);

  // Palm / rim-slap skin transient using pre-baked noise bank
  if (bus.noiseBank) {
    playNoiseLayer(bus, isSlap ? 'crackle' : 'pink', {
      startTime: t,
      duration: isSlap ? 0.042 : 0.028,
      gain: gain * (isSlap ? 0.56 : 0.3),
      filterType: 'bandpass',
      freqStart: isSlap ? 1680 : isLow ? 780 : 1220,
      q: isSlap ? 2.1 : 1.4,
      attack: 0.004,
      targetOut: out,
    });
  }
}

/**
 * Amber-Jingle Tripod Tambourine (`trike_baby` — `inst_trike_tambourine`):
 * Warm parchment drumhead thump (on `thump`/`accent`) + sparkling brass zill jingle shimmer!
 */
export function playTambourineHit(
  bus: AudioCueBus,
  opts: { startTime: number; stroke: 'thump' | 'shake' | 'accent'; gain?: number },
): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const gain = opts.gain ?? 0.12;
  const out = routeCueOutput(bus, 0.85);
  const isShakeOnly = opts.stroke === 'shake';
  const isAccent = opts.stroke === 'accent';

  if (!isShakeOnly) {
    const head = ctx.createOscillator();
    const hg = ctx.createGain();
    head.type = 'triangle';
    head.frequency.setValueAtTime(isAccent ? 248 : 215, t);
    head.frequency.exponentialRampToValueAtTime(116, t + 0.085);
    hg.gain.setValueAtTime(0.0008, t);
    hg.gain.linearRampToValueAtTime(gain * (isAccent ? 1.1 : 0.88), t + 0.005);
    hg.gain.exponentialRampToValueAtTime(0.0008, t + 0.115);
    head.connect(hg).connect(out);
    head.start(t);
    head.stop(t + 0.13);
  }

  // Sparkling golden brass zill pairs (safely above 3.6 kHz pediatric notch and below 11.2 kHz rolloff)
  const zillFreqs = isAccent ? [4180, 5420, 6680] : [4340, 5680];
  const zillDur = isAccent ? 0.19 : isShakeOnly ? 0.085 : 0.14;
  for (let i = 0; i < zillFreqs.length; i++) {
    const z = ctx.createOscillator();
    const zg = ctx.createGain();
    z.type = 'sine';
    z.frequency.setValueAtTime(zillFreqs[i], t + i * 0.008);
    zg.gain.setValueAtTime(0.0008, t + i * 0.008);
    zg.gain.linearRampToValueAtTime(gain * (isShakeOnly ? 0.16 : 0.24), t + i * 0.008 + 0.006);
    zg.gain.exponentialRampToValueAtTime(0.0008, t + i * 0.008 + zillDur);
    z.connect(zg).connect(out);
    if (i === zillFreqs.length - 1) attachAutoDisconnect(z, [zg], out);
    z.start(t + i * 0.008);
    z.stop(t + i * 0.008 + zillDur + 0.02);
  }

  // Airy metallic zill brush transient
  if (bus.noiseBank) {
    playNoiseLayer(bus, 'white', {
      startTime: t,
      duration: isAccent ? 0.14 : isShakeOnly ? 0.075 : 0.105,
      gain: gain * (isAccent ? 0.34 : isShakeOnly ? 0.22 : 0.26),
      filterType: 'bandpass',
      freqStart: isAccent ? 6200 : 5800,
      q: 2.2,
      attack: 0.005,
      targetOut: out,
    });
  }
}

/**
 * Golden Bamboo Wind-Chime Tree (`brachio_baby` — `inst_brachio_chimes`):
 * Resonant hollow bamboo-and-brass tube (fundamental + authentic 2.756x free-bar overtone + gentle striker tap).
 */
export function playBambooChimeNote(bus: AudioCueBus, opts: AcousticNoteOpts): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.22, opts.duration ?? 0.56);
  const gain = opts.gain ?? 0.095;
  const hz = Math.max(220, Math.min(2800, opts.freq));
  const out = routeCueOutput(bus, opts.reverbMul ?? 1.45);

  // Singing tubular fundamental
  const f1 = ctx.createOscillator();
  const g1 = ctx.createGain();
  f1.type = 'sine';
  f1.frequency.setValueAtTime(hz * 1.006, t);
  f1.frequency.exponentialRampToValueAtTime(hz, t + 0.025);
  g1.gain.setValueAtTime(0.0008, t);
  g1.gain.linearRampToValueAtTime(gain, t + 0.009);
  g1.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  f1.connect(g1).connect(out);
  attachAutoDisconnect(f1, [g1], out);
  f1.start(t);
  f1.stop(t + dur + 0.03);

  // Authentic free-free chime tube 2nd partial (~2.756x) for sunlit Studio Ghibli sparkle
  if (hz * 2.756 < 9200) {
    const f2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    f2.type = 'sine';
    f2.frequency.setValueAtTime(hz * 2.756, t);
    g2.gain.setValueAtTime(0.0008, t);
    g2.gain.linearRampToValueAtTime(gain * 0.24, t + 0.005);
    g2.gain.exponentialRampToValueAtTime(0.0008, t + dur * 0.42);
    f2.connect(g2).connect(out);
    f2.start(t);
    f2.stop(t + dur * 0.46 + 0.02);
  }

  // Soft wooden clapper knock
  if (bus.noiseBank) {
    playNoiseLayer(bus, 'pink', {
      startTime: t,
      duration: 0.024,
      gain: gain * 0.26,
      filterType: 'bandpass',
      freqStart: Math.min(3000, hz * 2.1),
      q: 2.2,
      attack: 0.004,
      targetOut: out,
    });
  }
}

/**
 * Warm Plush Storybook Upright-Bass / Gentle-Giant Foot Stomp (`brachio_baby` bass foundation):
 * Deep rounded acoustic string/foot thump keeping the whole band grounded and groovy.
 */
export function playPlushBassNote(bus: AudioCueBus, opts: AcousticNoteOpts): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.18, opts.duration ?? 0.36);
  const gain = opts.gain ?? 0.14;
  const hz = Math.max(65, Math.min(260, opts.freq));
  const out = routeCueOutput(bus, opts.reverbMul ?? 0.55);

  const osc = ctx.createOscillator();
  const lp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(hz * 1.04, t);
  osc.frequency.exponentialRampToValueAtTime(hz, t + 0.032);
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(hz * 4.2, t);
  lp.frequency.exponentialRampToValueAtTime(Math.max(180, hz * 1.8), t + dur * 0.7);
  g.gain.setValueAtTime(0.0008, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  osc.connect(lp).connect(g).connect(out);
  attachAutoDisconnect(osc, [lp, g], out);
  osc.start(t);
  osc.stop(t + dur + 0.025);
}

/**
 * Beak-Held Golden Bamboo Pan-Flute (`ptero_mini` — `inst_ptero_panflute`):
 * Lyrical Andean/Zelda blown bamboo pipe with organic breath chiff, closed-pipe 3rd harmonic,
 * and gentle natural vibrato!
 */
export function playPanFluteNote(bus: AudioCueBus, opts: AcousticNoteOpts): void {
  const { ctx } = bus;
  const t = opts.startTime;
  const dur = Math.max(0.12, opts.duration ?? 0.32);
  const gain = opts.gain ?? 0.1;
  const hz = Math.max(260, Math.min(2400, opts.freq));
  const out = routeCueOutput(bus, opts.reverbMul ?? 1.45);

  // Blown closed-pipe fundamental + soft odd 3rd harmonic
  const f1 = ctx.createOscillator();
  const f3 = ctx.createOscillator();
  const f3Gain = ctx.createGain();
  const env = ctx.createGain();

  f1.type = 'sine';
  f1.frequency.setValueAtTime(hz * 0.985, t);
  f1.frequency.exponentialRampToValueAtTime(hz, t + 0.028);

  f3.type = 'sine';
  f3.frequency.setValueAtTime(Math.min(7800, hz * 3.0), t);
  f3Gain.gain.value = 0.09;

  // Expressive gentle vibrato fading in slightly after attack
  const vib = ctx.createOscillator();
  const vibG = ctx.createGain();
  vib.type = 'sine';
  vib.frequency.setValueAtTime(5.6, t);
  vibG.gain.setValueAtTime(0, t);
  vibG.gain.linearRampToValueAtTime(hz * 0.0085, t + Math.min(0.11, dur * 0.45));
  vib.connect(vibG).connect(f1.frequency);

  env.gain.setValueAtTime(0.0008, t);
  env.gain.linearRampToValueAtTime(gain, t + 0.022);
  if (dur > 0.12) {
    env.gain.setTargetAtTime(gain * 0.78, t + 0.05, dur * 0.38);
  }
  env.gain.exponentialRampToValueAtTime(0.0008, t + dur);

  f1.connect(env);
  f3.connect(f3Gain).connect(env);
  env.connect(out);
  attachAutoDisconnect(f1, [f3, f3Gain, vib, vibG, env], out);
  const stopAt = t + dur + 0.03;
  f1.start(t);
  f3.start(t);
  vib.start(t);
  f1.stop(stopAt);
  f3.stop(stopAt);
  vib.stop(stopAt);

  // Authentic breath-across-bamboo chiff transient
  if (bus.noiseBank) {
    playNoiseLayer(bus, 'pink', {
      startTime: t,
      duration: Math.min(0.11, dur * 0.55),
      gain: gain * 0.32,
      filterType: 'bandpass',
      freqStart: Math.min(4200, hz * 1.48),
      q: 2.8,
      attack: 0.012,
      targetOut: out,
    });
  }
}
