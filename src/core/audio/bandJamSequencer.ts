/**
 * Pure-TS, zero-GC 120 BPM Dino Band Jam Sequencer (`src/core/audio/bandJamSequencer.ts`).
 *
 * Owns beat timing accumulation, solo-spotlight timer, beat debounce, and step dispatch
 * across arrived Playdate band members (Godot 4 portable & 100% unit-testable).
 */

import {
  BAND_JAM_STEP_SEC,
  BAND_JAM_TOTAL_STEPS,
  getBandStepEvent,
  type BandStepEvent,
} from './bandJamMusic.ts';
import type { SpeciesId } from '../domain/species.ts';

export const BAND_BEAT_DEBOUNCE_MS = 140;
export const BAND_SOLO_DURATION_SEC = 1.35;

export interface BandSequencerPose {
  readonly speciesId: SpeciesId;
  readonly arrived: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export class BandJamSequencer {
  private active = false;
  private stepAccum = 0;
  private stepIndex = 0;
  private soloSpecies: SpeciesId | null = null;
  private soloTimer = 0;
  private lastBeatMs = -Infinity;

  public isActive(): boolean {
    return this.active;
  }

  public getSoloSpecies(): SpeciesId | null {
    return this.soloSpecies;
  }

  public getStepIndex(): number {
    return this.stepIndex;
  }

  public start(): void {
    this.active = true;
    this.stepAccum = 0;
    this.stepIndex = 0;
    this.soloSpecies = null;
    this.soloTimer = 0;
  }

  /** Stops sequencing and returns `true` if music had been active (so caller may play finale). */
  public stop(): boolean {
    const wasActive = this.active;
    this.active = false;
    this.stepAccum = 0;
    this.soloSpecies = null;
    this.soloTimer = 0;
    return wasActive;
  }

  /**
   * Registers a player conductor beat or species solo tap (debounced at `140 ms`).
   * Returns `false` if debounced, `true` if accepted.
   */
  public triggerBeat(nowMs: number, soloSpeciesId: SpeciesId | null): boolean {
    if (nowMs - this.lastBeatMs < BAND_BEAT_DEBOUNCE_MS) return false;
    this.lastBeatMs = nowMs;
    if (soloSpeciesId !== null) {
      this.soloSpecies = soloSpeciesId;
      this.soloTimer = BAND_SOLO_DURATION_SEC;
    }
    return true;
  }

  /**
   * Advances the 120 BPM step clock (capped at 2 catch-up steps/frame, zero allocations)
   * and invokes `onStep` for each arrived band member that has a note on the current 8th-note step.
   */
  public step<T extends BandSequencerPose>(
    dt: number,
    poses: readonly T[],
    onStep: (pose: T, stepEvent: BandStepEvent, stepIndex: number) => void,
  ): void {
    if (!this.active) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;

    if (this.soloTimer > 0) {
      this.soloTimer = Math.max(0, this.soloTimer - safeDt);
      if (this.soloTimer === 0) this.soloSpecies = null;
    }

    let anyArrived = false;
    for (let i = 0; i < poses.length; i++) {
      if (poses[i].arrived) {
        anyArrived = true;
        break;
      }
    }
    if (!anyArrived) return;

    this.stepAccum = Math.min(this.stepAccum + safeDt, BAND_JAM_STEP_SEC * 2);
    let stepsRun = 0;
    while (this.stepAccum >= BAND_JAM_STEP_SEC && stepsRun < 2) {
      this.stepAccum -= BAND_JAM_STEP_SEC;
      stepsRun++;
      const curStep = this.stepIndex;
      for (let i = 0; i < poses.length; i++) {
        const pose = poses[i];
        if (!pose.arrived) continue;
        const stepEv = getBandStepEvent(pose.speciesId, curStep, this.soloSpecies);
        if (!stepEv) continue;
        onStep(pose, stepEv, curStep);
      }
      this.stepIndex = (curStep + 1) % BAND_JAM_TOTAL_STEPS;
    }
  }
}
