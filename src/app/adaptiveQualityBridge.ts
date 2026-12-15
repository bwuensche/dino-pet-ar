/**
 * Runtime Three.js / WebXR bridge for `AdaptiveQualityController` (`src/app/adaptiveQualityBridge.ts`).
 *
 * Applies pure-TS adaptive quality tiers (dynamic non-XR DPR scaling, shadow-map update cadence,
 * handheld shadow-map size cap, and particle cap) without bloating `PlayroomLoop` or `main.ts`.
 */

import type * as THREE from 'three';
import { AdaptiveQualityController } from '../core/platform/adaptiveQuality.ts';
import { resolveTargetPixelRatio, type PlaySessionMode } from '../core/platform/sessionState.ts';
import type { SceneLightingRig } from '../render/scene/lightingRig.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';

export interface AdaptiveQualityBridgeOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly lightingRig: SceneLightingRig;
  readonly particles: ParticlePool;
  readonly getMode: () => PlaySessionMode;
  readonly isHandheldDevice: boolean;
  readonly hardwareConcurrency?: number | null;
}

export class AdaptiveQualityBridge {
  private readonly controller: AdaptiveQualityController;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly lightingRig: SceneLightingRig;
  private readonly particles: ParticlePool;
  private readonly getMode: () => PlaySessionMode;
  private readonly isHandheldDevice: boolean;

  private lastAppliedTier = -1;
  private lastAppliedDpr = -1;
  private lastModeKind: PlaySessionMode['kind'] | null = null;
  private readonly dprInput = {
    devicePixelRatio: 1,
    isHandheldDevice: false,
    hardwareConcurrency: null as number | null,
  };

  constructor(opts: AdaptiveQualityBridgeOptions) {
    this.renderer = opts.renderer;
    this.lightingRig = opts.lightingRig;
    this.particles = opts.particles;
    this.getMode = opts.getMode;
    this.isHandheldDevice = opts.isHandheldDevice;
    this.dprInput.hardwareConcurrency = opts.hardwareConcurrency ?? null;
    this.controller = new AdaptiveQualityController({
      isHandheldDevice: opts.isHandheldDevice,
    });
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  public requestImmediateShadowUpdate(): void {
    this.controller.requestImmediateShadowUpdate();
    this.renderer.shadowMap.needsUpdate = true;
  }

  public onBeforeRender(frameDeltaMs: number): void {
    const mode = this.getMode();
    const modeChanged = this.lastModeKind !== mode.kind;
    if (modeChanged) {
      this.lastModeKind = mode.kind;
    }

    const effectiveHandheld = this.isHandheldDevice || mode.kind === 'camera_ar' || mode.kind === 'touch_3d';
    const tierChanged = this.controller.recordFrame(frameDeltaMs, mode.kind);
    const profile = this.controller.getProfile();

    if (tierChanged || modeChanged || this.lastAppliedTier !== profile.tier) {
      this.lastAppliedTier = profile.tier;
      this.lightingRig.setMaxShadowMapSize(effectiveHandheld ? profile.handheldShadowCap : 2048);
      this.particles.setMaxActiveParticles(profile.maxParticles);
      this.controller.requestImmediateShadowUpdate();
    }

    // Apply scaled non-XR DPR cleanly (never call setPixelRatio while WebXR is presenting!)
    if (!this.renderer.xr.isPresenting) {
      this.dprInput.devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
      this.dprInput.isHandheldDevice = effectiveHandheld;
      const baseDpr = resolveTargetPixelRatio(this.dprInput);
      const effectiveDpr = this.controller.resolveEffectivePixelRatio(baseDpr);
      if (
        Math.abs(effectiveDpr - this.lastAppliedDpr) > 0.005 ||
        Math.abs(this.renderer.getPixelRatio() - effectiveDpr) > 0.005
      ) {
        this.lastAppliedDpr = effectiveDpr;
        this.renderer.setPixelRatio(effectiveDpr);
      }
    }

    // Preserve immediate shadow redraws when shadow map was disposed/resized or lighting snapped
    if (this.lightingRig.keyLight.shadow.map === null || this.renderer.shadowMap.needsUpdate) {
      this.controller.requestImmediateShadowUpdate();
    }

    // Drive shadow-map cadence (`autoUpdate = false`): halves/thirds shadow pass GPU + CPU cost under load!
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = this.controller.consumeShadowUpdateDue();
  }

  public getTier(): number {
    return this.controller.getTier();
  }
}
