import * as THREE from 'three';

interface ActionFadeState {
  action: THREE.AnimationAction;
  /** True whenever this action is currently playing or clamped-at-end inside the mixer. */
  playing: boolean;
  /** Exact current effective weight managed by SmoothClipBlender (0..1). */
  weight: number;
  /** True while a linear weight ramp is actively running. */
  fading: boolean;
  startWeight: number;
  targetWeight: number;
  elapsed: number;
  duration: number;
}

/**
 * Full-body 360-degree spin clips whose `root` bone crosses 180 deg yaw mid-clip.
 * If interrupted mid-spin while still advancing, crossing 180 deg during a crossfade
 * causes a ~150 deg quaternion antipode flip in Three.js shortest-path SLERP.
 * Freezing their playback timeScale during fade-out keeps `root` on one side of the
 * antipode so the dino smoothly unwinds back to the next clip instead of snapping!
 */
const FULL_SPIN_CLIPS = new Set<string>(['trick_spin', 'tail_chase']);

/**
 * Zero-GC continuous AnimationAction crossfader.
 *
 * Three.js's built-in `AnimationAction.fadeOut(d)` / `crossFadeTo(next, d)` hardcode
 * `_scheduleFading(d, 1, 0)` starting from weight `1` regardless of the action's current
 * `getEffectiveWeight()`. When a transition is interrupted mid-crossfade (e.g. rapid floor
 * taps or petting mid-turn), `fadeOut()` jumps the outgoing action's weight from e.g. `0.25`
 * up to `1.0` on frame 0 — causing visible 1-frame pose pops (up to ~30 deg on wing rigs).
 *
 * `SmoothClipBlender` linearly blends every active action (including clamped finished
 * one-shots where `isRunning()` is false!) from its exact current weight (`startWeight -> targetWeight`)
 * while keeping total active weight locked to `1.0` so `PropertyMixer` never bleeds toward rest/T-pose.
 */
export class SmoothClipBlender {
  private readonly states = new Map<string, ActionFadeState>();
  private readonly fadingStates: ActionFadeState[] = [];
  private currentClip: string | null = null;
  private currentClipNonce = -1;

  public bind(actions: Map<string, THREE.AnimationAction>): void {
    this.states.clear();
    this.fadingStates.length = 0;
    this.currentClip = null;
    this.currentClipNonce = -1;
    for (const [name, action] of actions.entries()) {
      action.stop();
      this.states.set(name, {
        action,
        playing: false,
        weight: 0,
        fading: false,
        startWeight: 0,
        targetWeight: 0,
        elapsed: 0,
        duration: 0,
      });
    }
  }

  public clear(): void {
    this.states.clear();
    this.fadingStates.length = 0;
    this.currentClip = null;
    this.currentClipNonce = -1;
  }

  public getCurrentClip(): string | null {
    return this.currentClip;
  }

  /** Sum of effective weights across all currently playing/clamped actions (should stay 1.0 after first play). */
  public getTotalActiveWeight(): number {
    let sum = 0;
    for (const st of this.states.values()) {
      if (st.playing) sum += st.weight;
    }
    return sum;
  }

  /** Snapshot of currently active action weights (used by `?animReview=` studio HUD). */
  public getActiveWeights(): Array<{ clip: string; weight: number }> {
    const out: Array<{ clip: string; weight: number }> = [];
    for (const [clip, st] of this.states.entries()) {
      if (st.playing && st.weight > 0.001) {
        out.push({ clip, weight: st.weight });
      }
    }
    return out;
  }

  public play(name: string, fadeSec: number, shouldLoop: boolean, clipNonce = -1): void {
    const nextState = this.states.get(name);
    if (!nextState) return;

    // Never restart an already-playing clip on subsequent frames unless its one-shot nonce explicitly bumped
    if (this.currentClip === name && (shouldLoop || this.currentClipNonce === clipNonce)) {
      return;
    }

    const next = nextState.action;
    next.setLoop(shouldLoop ? THREE.LoopRepeat : THREE.LoopOnce, shouldLoop ? Infinity : 1);
    next.clampWhenFinished = !shouldLoop;

    const prevExists = this.currentClip !== null && this.states.has(this.currentClip);
    const useFade = fadeSec > 0 && prevExists;

    if (!useFade) {
      this.fadingStates.length = 0;
      for (const [k, st] of this.states.entries()) {
        st.fading = false;
        st.action.stopFading();
        if (k === name) {
          st.action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          st.playing = true;
          st.weight = 1;
        } else {
          st.action.stop();
          st.playing = false;
          st.weight = 0;
        }
      }
      this.currentClip = name;
      this.currentClipNonce = clipNonce;
      return;
    }

    // Measure current actual weights BEFORE mutating anything
    const reuseNextPhase = nextState.playing && shouldLoop && nextState.weight > 0.001;
    const nextStartW = reuseNextPhase ? nextState.weight : 0;

    let sumOutgoing = 0;
    for (const [k, st] of this.states.entries()) {
      if (k === name) continue;
      if (st.playing && st.weight > 0.001) {
        sumOutgoing += st.weight;
      }
    }

    // If no outgoing action has meaningful weight, start cleanly at weight 1
    if (sumOutgoing <= 0.001) {
      this.fadingStates.length = 0;
      for (const [k, st] of this.states.entries()) {
        st.fading = false;
        st.action.stopFading();
        if (k === name) {
          st.action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          st.playing = true;
          st.weight = 1;
        } else {
          st.action.stop();
          st.playing = false;
          st.weight = 0;
        }
      }
      this.currentClip = name;
      this.currentClipNonce = clipNonce;
      return;
    }

    // Normalize outgoing weights only when total active weight would otherwise dip below 1
    // (e.g. a one-shot clip explicitly re-triggered while still fading out) so PropertyMixer
    // never blends toward rest/T-pose.
    const desiredOutgoingSum = Math.max(0, 1 - nextStartW);
    const outScale =
      Math.abs(sumOutgoing - desiredOutgoingSum) > 0.001 ? desiredOutgoingSum / sumOutgoing : 1;

    this.fadingStates.length = 0;
    for (const [k, st] of this.states.entries()) {
      st.action.stopFading();
      if (k === name) {
        if (reuseNextPhase) {
          st.action.enabled = true;
          st.action.paused = false;
          st.action.setEffectiveTimeScale(1);
          st.action.setEffectiveWeight(nextStartW);
        } else {
          st.action.reset().setEffectiveTimeScale(1).setEffectiveWeight(nextStartW).play();
        }
        st.playing = true;
        st.weight = nextStartW;
        st.fading = true;
        st.startWeight = nextStartW;
        st.targetWeight = 1;
        st.elapsed = 0;
        st.duration = fadeSec;
        this.fadingStates.push(st);
      } else if (st.playing && st.weight > 0.001) {
        const startW = st.weight * outScale;
        st.action.enabled = true;
        if (FULL_SPIN_CLIPS.has(k)) {
          st.action.setEffectiveTimeScale(0);
        }
        st.action.setEffectiveWeight(startW);
        st.weight = startW;
        st.fading = true;
        st.startWeight = startW;
        st.targetWeight = 0;
        st.elapsed = 0;
        st.duration = fadeSec;
        this.fadingStates.push(st);
      } else {
        st.fading = false;
        st.playing = false;
        st.weight = 0;
        st.action.stop();
      }
    }

    this.currentClip = name;
    this.currentClipNonce = clipNonce;
  }

  /** Advance active fade weights by `dt` seconds — call immediately before `mixer.update(dt)`. */
  public step(dt: number): void {
    const fading = this.fadingStates;
    if (dt <= 0 || fading.length === 0) return;
    let writeIdx = 0;
    for (let i = 0; i < fading.length; i++) {
      const st = fading[i];
      if (!st.fading) continue;
      st.elapsed += dt;
      const u = st.duration > 0 ? Math.min(1, st.elapsed / st.duration) : 1;
      const w = st.startWeight + (st.targetWeight - st.startWeight) * u;
      st.weight = w;
      st.action.setEffectiveWeight(w);
      if (u >= 1) {
        st.fading = false;
        if (st.targetWeight <= 0) {
          st.playing = false;
          st.weight = 0;
          st.action.stop();
        }
      } else {
        fading[writeIdx++] = st;
      }
    }
    fading.length = writeIdx;
  }
}
