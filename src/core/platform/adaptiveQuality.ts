/**
 * Pure-TS Adaptive Quality & Dynamic Resolution Controller (`src/core/platform/adaptiveQuality.ts`).
 *
 * Monitors smoothed frame times (EWMA) with hysteresis hold timers to keep phones, tablets,
 * and Meta Quest 3 fluent (targeting 50-60 FPS on mobile/tablet and 72-90 FPS on Quest 3)
 * without ever oscillating between quality tiers. Zero Three.js or DOM imports.
 */

import type { PlaySessionMode } from './sessionState.ts';

export type AdaptiveQualityTier = 0 | 1 | 2 | 3;

export interface AdaptiveQualityProfile {
  readonly tier: AdaptiveQualityTier;
  /** Multiplier applied to the base target pixel ratio in non-XR modes. */
  readonly dprScale: number;
  /** Shadow map render cadence (1 = every frame, 2 = every 2nd, 3 = every 3rd, 4 = every 4th). */
  readonly shadowCadence: 1 | 2 | 3 | 4;
  /** Shadow map resolution ceiling on handheld devices (`1024` or `512`). */
  readonly handheldShadowCap: 512 | 1024;
  /** Maximum active particle slots rendered in `ParticlePool`. */
  readonly maxParticles: number;
  /** When true, only hero dino body/membrane silhouettes cast shadows (skips small accessories & sub-meshes). */
  readonly reducedShadowDetail: boolean;
}

export const ADAPTIVE_QUALITY_PROFILES: readonly AdaptiveQualityProfile[] = [
  {
    tier: 0,
    dprScale: 1.0,
    shadowCadence: 1,
    handheldShadowCap: 1024,
    maxParticles: 144,
    reducedShadowDetail: false,
  },
  {
    tier: 1,
    dprScale: 0.85,
    shadowCadence: 2,
    handheldShadowCap: 1024,
    maxParticles: 96,
    reducedShadowDetail: true,
  },
  {
    tier: 2,
    dprScale: 0.72,
    shadowCadence: 2,
    handheldShadowCap: 512,
    maxParticles: 64,
    reducedShadowDetail: true,
  },
  {
    tier: 3,
    dprScale: 0.6,
    shadowCadence: 4,
    handheldShadowCap: 512,
    maxParticles: 48,
    reducedShadowDetail: true,
  },
];

interface ModeThresholds {
  readonly stepDownMs: number;
  readonly stepUpMs: number;
  readonly maxTier: AdaptiveQualityTier;
}

const THRESHOLDS_QUEST: ModeThresholds = { stepDownMs: 15.6, stepUpMs: 12.2, maxTier: 2 };
// 60 Hz display VSync lands around ~16.7 ms; require sustained > 23.5 ms (< 42.5 FPS)
// to step down and sustained < 18.2 ms (> 55 FPS) to step back up cleanly.
const THRESHOLDS_HANDHELD: ModeThresholds = { stepDownMs: 23.5, stepUpMs: 18.2, maxTier: 3 };
// Desktop Preview / Showcase: keep crisp Tier 0 unless sustaining < 35 FPS.
const THRESHOLDS_DESKTOP: ModeThresholds = { stepDownMs: 28.0, stepUpMs: 18.2, maxTier: 2 };

function getModeThresholds(modeKind: PlaySessionMode['kind'], isHandheldDevice: boolean): ModeThresholds {
  if (modeKind === 'xr_quest') {
    return THRESHOLDS_QUEST;
  }
  if (
    isHandheldDevice ||
    modeKind === 'touch_3d' ||
    modeKind === 'photo_playroom' ||
    modeKind === 'camera_ar' ||
    modeKind === 'xr_handheld'
  ) {
    return THRESHOLDS_HANDHELD;
  }
  return THRESHOLDS_DESKTOP;
}

export interface AdaptiveQualityOptions {
  readonly isHandheldDevice: boolean;
  readonly initialTier?: AdaptiveQualityTier;
  readonly stepDownHoldSec?: number;
  readonly stepUpHoldSec?: number;
  readonly dprResizeCooldownSec?: number;
  readonly ewmaAlpha?: number;
}

export class AdaptiveQualityController {
  private isHandheldDevice: boolean;
  private readonly stepDownHoldSec: number;
  private readonly stepUpHoldSec: number;
  private readonly dprResizeCooldownSec: number;
  private readonly ewmaAlpha: number;

  private tier: AdaptiveQualityTier = 0;
  private ewmaMs = 16.67;
  private hasSample = false;
  private overBudgetSec = 0;
  private underBudgetSec = 0;
  private dprCooldownRemainingSec = 0;
  private lastModeKind: PlaySessionMode['kind'] | null = null;
  private shadowSkipRemaining = 0;
  private forceShadowNext = true;

  constructor(opts: AdaptiveQualityOptions) {
    this.isHandheldDevice = opts.isHandheldDevice;
    const init = opts.initialTier;
    this.tier = init === 0 || init === 1 || init === 2 || init === 3 ? init : 0;
    this.stepDownHoldSec = opts.stepDownHoldSec ?? 1.6;
    this.stepUpHoldSec = opts.stepUpHoldSec ?? 5.0;
    this.dprResizeCooldownSec = opts.dprResizeCooldownSec ?? 5.5;
    this.ewmaAlpha = opts.ewmaAlpha ?? 0.08;
  }

  public canApplyDprChange(): boolean {
    return this.dprCooldownRemainingSec <= 0;
  }

  public markDprApplied(): void {
    this.dprCooldownRemainingSec = this.dprResizeCooldownSec;
  }

  public setHandheldDevice(handheld: boolean): void {
    this.isHandheldDevice = handheld;
  }

  public getTier(): AdaptiveQualityTier {
    return this.tier;
  }

  public getProfile(): AdaptiveQualityProfile {
    return ADAPTIVE_QUALITY_PROFILES[this.tier];
  }

  public getSmoothedFrameMs(): number {
    return this.ewmaMs;
  }

  public requestImmediateShadowUpdate(): void {
    this.forceShadowNext = true;
    this.shadowSkipRemaining = 0;
  }

  /**
   * Computes the effective non-XR pixel ratio for the active quality tier, clamped safely
   * above `0.75` so text/edges never blur excessively on 1x screens.
   */
  public resolveEffectivePixelRatio(basePixelRatio: number): number {
    const safeBase = Number.isFinite(basePixelRatio) && basePixelRatio > 0 ? basePixelRatio : 1;
    const scaled = safeBase * this.getProfile().dprScale;
    const minDpr = Math.min(safeBase, 0.75);
    return Math.round(Math.max(minDpr, Math.min(safeBase, scaled)) * 100) / 100;
  }

  /**
   * Decides whether Three.js should re-render the directional shadow map on this frame.
   * Honors `shadowCadence` (`1` = every frame, `2` = every 2nd, `3` = every 3rd, `4` = every 4th)
   * and always renders immediately after mode switches or explicit `requestImmediateShadowUpdate()`.
   */
  public consumeShadowUpdateDue(): boolean {
    const cadence = this.getProfile().shadowCadence;
    if (this.forceShadowNext || cadence <= 1) {
      this.forceShadowNext = false;
      this.shadowSkipRemaining = cadence > 1 ? cadence - 1 : 0;
      return true;
    }
    if (this.shadowSkipRemaining > 0) {
      this.shadowSkipRemaining--;
      return false;
    }
    this.shadowSkipRemaining = cadence - 1;
    return true;
  }

  /**
   * Feeds a measured frame interval (ms) into the EWMA governor.
   * Returns `true` when the active quality tier changed so the host can re-apply DPR/shadow caps.
   */
  public recordFrame(frameDeltaMs: number, modeKind: PlaySessionMode['kind']): boolean {
    if (this.lastModeKind !== modeKind) {
      this.lastModeKind = modeKind;
      this.overBudgetSec = 0;
      this.underBudgetSec = 0;
      this.forceShadowNext = true;
      this.shadowSkipRemaining = 0;
      const thresholds = getModeThresholds(modeKind, this.isHandheldDevice);
      if (this.tier > thresholds.maxTier) {
        this.tier = thresholds.maxTier;
        return true;
      }
    }

    // Ignore tab-resume pauses, shader-compile outliers, and non-finite deltas
    if (!Number.isFinite(frameDeltaMs) || frameDeltaMs <= 1 || frameDeltaMs > 250) {
      return false;
    }

    const dtSec = Math.min(0.1, frameDeltaMs * 0.001);
    if (this.dprCooldownRemainingSec > 0) {
      this.dprCooldownRemainingSec = Math.max(0, this.dprCooldownRemainingSec - dtSec);
    }
    if (!this.hasSample) {
      this.hasSample = true;
      this.ewmaMs = frameDeltaMs;
    } else {
      this.ewmaMs += (frameDeltaMs - this.ewmaMs) * this.ewmaAlpha;
    }

    const thresholds = getModeThresholds(modeKind, this.isHandheldDevice);

    if (this.ewmaMs > thresholds.stepDownMs && this.tier < thresholds.maxTier) {
      this.overBudgetSec += dtSec;
      this.underBudgetSec = 0;
      if (this.overBudgetSec >= this.stepDownHoldSec) {
        this.tier = (this.tier + 1) as AdaptiveQualityTier;
        this.overBudgetSec = 0;
        this.forceShadowNext = true;
        return true;
      }
    } else if (this.ewmaMs < thresholds.stepUpMs && this.tier > 0) {
      this.underBudgetSec += dtSec;
      this.overBudgetSec = 0;
      if (this.underBudgetSec >= this.stepUpHoldSec) {
        this.tier = (this.tier - 1) as AdaptiveQualityTier;
        this.underBudgetSec = 0;
        this.forceShadowNext = true;
        return true;
      }
    } else {
      this.overBudgetSec = Math.max(0, this.overBudgetSec - dtSec * 0.5);
      this.underBudgetSec = Math.max(0, this.underBudgetSec - dtSec * 0.5);
    }

    return false;
  }

  public reset(): void {
    this.tier = 0;
    this.ewmaMs = 16.67;
    this.hasSample = false;
    this.overBudgetSec = 0;
    this.underBudgetSec = 0;
    this.dprCooldownRemainingSec = 0;
    this.shadowSkipRemaining = 0;
    this.forceShadowNext = true;
  }
}
