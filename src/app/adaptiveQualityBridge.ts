/**
 * Runtime Three.js / WebXR bridge for `AdaptiveQualityController` (`src/app/adaptiveQualityBridge.ts`).
 *
 * Applies pure-TS adaptive quality tiers (dynamic non-XR DPR scaling, shadow-map update cadence,
 * handheld shadow-map size cap, and particle cap) without bloating `PlayroomLoop` or `main.ts`.
 */

import type * as THREE from 'three';
import type { PetProfile } from '../core/domain/petState.ts';
import {
  loadAdaptiveQualityTier,
  saveAdaptiveQualityTier,
} from '../core/persistence/adaptiveQualityStore.ts';
import type { StorageLike } from '../core/persistence/saveStore.ts';
import {
  ADAPTIVE_QUALITY_PROFILES,
  AdaptiveQualityController,
  type AdaptiveQualityTier,
} from '../core/platform/adaptiveQuality.ts';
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
  readonly storage?: StorageLike | null;
  readonly onReducedShadowDetailChange?: (reduced: boolean) => void;
  readonly onReducedAmbientFxChange?: (reduced: boolean) => void;
}

export class AdaptiveQualityBridge {
  private readonly controller: AdaptiveQualityController;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly lightingRig: SceneLightingRig;
  private readonly particles: ParticlePool;
  private readonly getMode: () => PlaySessionMode;
  private readonly isHandheldDevice: boolean;
  private readonly storage: StorageLike | null;
  private readonly onReducedShadowDetailChange: ((reduced: boolean) => void) | null;
  private readonly onReducedAmbientFxChange: ((reduced: boolean) => void) | null;

  private lastAppliedTier = -1;
  private lastAppliedDpr = -1;
  private lastReducedShadowDetail: boolean | null = null;
  private lastReducedAmbientFx: boolean | null = null;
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
    this.storage = opts.storage ?? null;
    this.onReducedShadowDetailChange = opts.onReducedShadowDetailChange ?? null;
    this.onReducedAmbientFxChange = opts.onReducedAmbientFxChange ?? null;
    this.dprInput.hardwareConcurrency = opts.hardwareConcurrency ?? null;
    const savedTier = opts.isHandheldDevice ? loadAdaptiveQualityTier(this.storage) : null;
    this.controller = new AdaptiveQualityController({
      isHandheldDevice: opts.isHandheldDevice,
      initialTier: savedTier ?? 0,
    });
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  public requestImmediateShadowUpdate(): void {
    this.controller.requestImmediateShadowUpdate();
    this.renderer.shadowMap.needsUpdate = true;
  }

  public isReducedShadowDetail(): boolean {
    return this.controller.getProfile().reducedShadowDetail;
  }

  public syncInitial(): void {
    const profile = this.controller.getProfile();
    this.lastReducedShadowDetail = profile.reducedShadowDetail;
    this.onReducedShadowDetailChange?.(profile.reducedShadowDetail);
    const reducedAmbient = profile.tier >= 2;
    this.lastReducedAmbientFx = reducedAmbient;
    this.onReducedAmbientFxChange?.(reducedAmbient);
  }

  public syncPixelRatioNow(forceHandheld = false): void {
    if (this.renderer.xr.isPresenting) return;
    this.dprInput.devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
    this.dprInput.isHandheldDevice = this.isHandheldDevice || forceHandheld;
    const baseDpr = resolveTargetPixelRatio(this.dprInput);
    const effectiveDpr = this.controller.resolveEffectivePixelRatio(baseDpr);
    if (
      Math.abs(effectiveDpr - this.lastAppliedDpr) > 0.005 ||
      Math.abs(this.renderer.getPixelRatio() - effectiveDpr) > 0.005
    ) {
      this.lastAppliedDpr = effectiveDpr;
      this.renderer.setPixelRatio(effectiveDpr);
      this.controller.markDprApplied();
    }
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

    if (tierChanged && this.isHandheldDevice) {
      saveAdaptiveQualityTier(this.storage, profile.tier);
    }

    if (tierChanged || modeChanged || this.lastAppliedTier !== profile.tier) {
      this.lastAppliedTier = profile.tier;
      this.lightingRig.setMaxShadowMapSize(effectiveHandheld ? profile.handheldShadowCap : 2048);
      this.particles.setMaxActiveParticles(profile.maxParticles);
      if (this.lastReducedShadowDetail !== profile.reducedShadowDetail) {
        this.lastReducedShadowDetail = profile.reducedShadowDetail;
        this.onReducedShadowDetailChange?.(profile.reducedShadowDetail);
      }
      const reducedAmbient = profile.tier >= 2;
      if (this.lastReducedAmbientFx !== reducedAmbient) {
        this.lastReducedAmbientFx = reducedAmbient;
        this.onReducedAmbientFxChange?.(reducedAmbient);
      }
      this.controller.requestImmediateShadowUpdate();
    }

    // Apply scaled non-XR DPR cleanly (never call setPixelRatio while WebXR is presenting,
    // and honor cooldown to prevent mid-action WebGL backbuffer reallocation hitches!)
    if (!this.renderer.xr.isPresenting) {
      this.dprInput.devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
      this.dprInput.isHandheldDevice = effectiveHandheld;
      const baseDpr = resolveTargetPixelRatio(this.dprInput);
      const effectiveDpr = this.controller.resolveEffectivePixelRatio(baseDpr);
      const needsDprUpdate =
        Math.abs(effectiveDpr - this.lastAppliedDpr) > 0.005 ||
        Math.abs(this.renderer.getPixelRatio() - effectiveDpr) > 0.005;
      if (needsDprUpdate && (this.lastAppliedDpr < 0 || modeChanged || this.controller.canApplyDprChange())) {
        this.lastAppliedDpr = effectiveDpr;
        this.renderer.setPixelRatio(effectiveDpr);
        this.controller.markDprApplied();
      }
    }

    // Preserve immediate shadow redraws when shadow map was disposed/resized or lighting snapped
    if (this.lightingRig.keyLight.shadow.map === null || this.renderer.shadowMap.needsUpdate) {
      this.controller.requestImmediateShadowUpdate();
    }

    // Drive shadow-map cadence (`autoUpdate = false`): halves/quarters shadow pass GPU + CPU cost under load!
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = this.controller.consumeShadowUpdateDue();
  }

  public getTier(): number {
    return this.controller.getTier();
  }
}

/** Computes boot DPR and shadow cap using a handheld's persisted adaptive tier (avoids frame-1 resizes). */
export function resolveBootDisplayCaps(
  devicePixelRatio: number,
  isHandheldDevice: boolean,
  hardwareConcurrency: number | null,
  savedTier: AdaptiveQualityTier,
): { pixelRatio: number; maxShadowMapSize: number; reducedShadowDetail: boolean; reducedAmbientFx: boolean } {
  const baseDpr = resolveTargetPixelRatio({ devicePixelRatio, isHandheldDevice, hardwareConcurrency });
  const prof = isHandheldDevice ? ADAPTIVE_QUALITY_PROFILES[savedTier] : ADAPTIVE_QUALITY_PROFILES[0];
  const minDpr = Math.min(baseDpr, 0.75);
  return {
    pixelRatio: Math.round(Math.max(minDpr, Math.min(baseDpr, baseDpr * prof.dprScale)) * 100) / 100,
    maxShadowMapSize: isHandheldDevice ? prof.handheldShadowCap : 2048,
    reducedShadowDetail: isHandheldDevice && prof.reducedShadowDetail,
    reducedAmbientFx: isHandheldDevice && savedTier >= 2,
  };
}

export interface DeferredPlayroomAssetsOptions {
  readonly toys: { load: () => Promise<void> };
  readonly prototypes: { loadWearables: () => Promise<void> };
  readonly snowballRenderer: { mountPrototypes: () => void };
  readonly quickRing: { upgradeWearableIcon: () => void };
  readonly eggNest: { ensureUpgradesLoaded: () => Promise<void> };
  readonly getCompanionSlots: () => IterableIterator<{
    brain: { profile: PetProfile };
    actor: {
      upgradeWinterSnowPrototypes: () => void;
      applyWearables: (h: string | null, n: string | null, f: string | null) => void;
    };
  }>;
  readonly getEffectiveOutfit: (
    profile: PetProfile,
    winter: boolean,
  ) => { hat: string | null; neck: string | null; face: string | null };
  readonly needsWearablesAtBoot: boolean;
  readonly deferNestUpgrades: boolean;
  readonly winterSeasonActive: boolean;
}

/** Preloads deferred toys.glb, unadorned wearables.glb, and Lv 1 nest upgrades post-first-frame. */
export function preloadDeferredPlayroomAssets(opts: DeferredPlayroomAssetsOptions): Promise<unknown> {
  return Promise.all([
    opts.toys
      .load()
      .then(() => {
        opts.snowballRenderer.mountPrototypes();
        for (const slot of opts.getCompanionSlots()) slot.actor.upgradeWinterSnowPrototypes();
      })
      .catch(() => {}),
    (opts.needsWearablesAtBoot
      ? Promise.resolve()
      : opts.prototypes.loadWearables().then(() => {
          opts.quickRing.upgradeWearableIcon();
          for (const slot of opts.getCompanionSlots()) {
            const o = opts.getEffectiveOutfit(slot.brain.profile, opts.winterSeasonActive);
            slot.actor.applyWearables(o.hat, o.neck, o.face);
          }
        })
    ).catch(() => {}),
    (opts.deferNestUpgrades ? opts.eggNest.ensureUpgradesLoaded() : Promise.resolve()).catch(() => {}),
  ]);
}
