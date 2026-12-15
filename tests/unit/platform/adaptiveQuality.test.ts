import { describe, expect, it } from 'vitest';
import {
  clearAdaptiveQualityTier,
  loadAdaptiveQualityTier,
  saveAdaptiveQualityTier,
} from '../../../src/core/persistence/adaptiveQualityStore.ts';
import type { StorageLike } from '../../../src/core/persistence/saveStore.ts';
import { AdaptiveQualityController } from '../../../src/core/platform/adaptiveQuality.ts';
import { resolveWebGlAntialias } from '../../../src/core/platform/sessionState.ts';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('AdaptiveQualityController & Mobile MSAA Policy', () => {
  it('disables 4x MSAA on HiDPI handhelds while keeping Desktop and 1x displays antialiased', () => {
    expect(resolveWebGlAntialias({ devicePixelRatio: 2, isHandheldDevice: true })).toBe(false);
    expect(resolveWebGlAntialias({ devicePixelRatio: 3, isHandheldDevice: true })).toBe(false);
    expect(resolveWebGlAntialias({ devicePixelRatio: 1.5, isHandheldDevice: true })).toBe(true);
    expect(resolveWebGlAntialias({ devicePixelRatio: 2, isHandheldDevice: false })).toBe(true);
  });

  it('steps down smoothly under sustained slow frames and steps back up only after sustained fast frames', () => {
    const ctrl = new AdaptiveQualityController({
      isHandheldDevice: true,
      stepDownHoldSec: 1.0,
      stepUpHoldSec: 2.0,
    });
    expect(ctrl.getTier()).toBe(0);

    // Feed 36 ms frames (~28 FPS) for 1.5s -> should step down to tier 1
    let steppedDown = false;
    for (let i = 0; i < 45; i++) {
      if (ctrl.recordFrame(36, 'touch_3d')) steppedDown = true;
    }
    expect(steppedDown).toBe(true);
    expect(ctrl.getTier()).toBe(1);
    expect(ctrl.getProfile().shadowCadence).toBe(2);
    expect(ctrl.resolveEffectivePixelRatio(1.5)).toBeCloseTo(1.275, 1);

    // Continue slow frames -> reaches tier 2 (512px shadows) then tier 3 (cadence 4)
    for (let i = 0; i < 120; i++) {
      ctrl.recordFrame(38, 'touch_3d');
    }
    expect(ctrl.getTier()).toBe(3);
    expect(ctrl.getProfile().shadowCadence).toBe(4);
    expect(ctrl.getProfile().reducedShadowDetail).toBe(true);
    expect(ctrl.getProfile().handheldShadowCap).toBe(512);
    expect(ctrl.resolveEffectivePixelRatio(1.5)).toBeCloseTo(0.9, 2);

    // Feed fast 16.5 ms frames (~60 FPS) -> should eventually step back up
    for (let i = 0; i < 300; i++) {
      ctrl.recordFrame(16.5, 'touch_3d');
    }
    expect(ctrl.getTier()).toBeLessThan(3);
  });

  it('ignores single-frame outliers (> 250ms tab resume) and honors shadow cadence', () => {
    const ctrl = new AdaptiveQualityController({
      isHandheldDevice: true,
      stepDownHoldSec: 0.5,
    });
    expect(ctrl.recordFrame(16.6, 'touch_3d')).toBe(false);
    expect(ctrl.recordFrame(900, 'touch_3d')).toBe(false);
    expect(ctrl.getTier()).toBe(0);

    // At tier 0 cadence is 1 (every frame)
    expect(ctrl.consumeShadowUpdateDue()).toBe(true);
    expect(ctrl.consumeShadowUpdateDue()).toBe(true);

    // Push to tier 1 (cadence 2: true, false, true)
    for (let i = 0; i < 20; i++) {
      ctrl.recordFrame(35, 'touch_3d');
    }
    expect(ctrl.getTier()).toBe(1);
    expect(ctrl.getProfile().shadowCadence).toBe(2);
    expect(ctrl.consumeShadowUpdateDue()).toBe(true); // forced on tier change
    expect(ctrl.consumeShadowUpdateDue()).toBe(false);
    expect(ctrl.consumeShadowUpdateDue()).toBe(true);

    // Explicit immediate shadow request overrides an active skip tick
    ctrl.requestImmediateShadowUpdate();
    expect(ctrl.consumeShadowUpdateDue()).toBe(true);
    expect(ctrl.consumeShadowUpdateDue()).toBe(false);
  });

  it('keeps Quest 3 capped at maxTier 2 and Desktop crisp unless severely lagging', () => {
    const quest = new AdaptiveQualityController({
      isHandheldDevice: false,
      stepDownHoldSec: 0.5,
    });
    for (let i = 0; i < 300; i++) {
      quest.recordFrame(22, 'xr_quest');
    }
    expect(quest.getTier()).toBe(2);

    const desktop = new AdaptiveQualityController({
      isHandheldDevice: false,
      stepDownHoldSec: 0.5,
    });
    for (let i = 0; i < 120; i++) {
      desktop.recordFrame(20, 'desktop_3d');
    }
    expect(desktop.getTier()).toBe(0);
    expect(desktop.getProfile().reducedShadowDetail).toBe(false);
  });

  it('persists learned adaptive quality tiers safely and rate-limits DPR resize cooldowns', () => {
    const storage = makeMemoryStorage();
    expect(loadAdaptiveQualityTier(null)).toBeNull();
    expect(loadAdaptiveQualityTier(storage)).toBeNull();

    saveAdaptiveQualityTier(storage, 2);
    expect(loadAdaptiveQualityTier(storage)).toBe(2);

    // Rejects corrupted or out-of-range stored values
    storage.setItem('ar_dino_adaptive_tier_v1', JSON.stringify({ version: 1, tier: 9 }));
    expect(loadAdaptiveQualityTier(storage)).toBeNull();
    storage.setItem('ar_dino_adaptive_tier_v1', '{bad-json');
    expect(loadAdaptiveQualityTier(storage)).toBeNull();

    saveAdaptiveQualityTier(storage, 3);
    clearAdaptiveQualityTier(storage);
    expect(loadAdaptiveQualityTier(storage)).toBeNull();

    // Boots straight into persisted initialTier and enforces DPR resize cooldown
    const ctrl = new AdaptiveQualityController({
      isHandheldDevice: true,
      initialTier: 2,
      dprResizeCooldownSec: 2.0,
    });
    expect(ctrl.getTier()).toBe(2);
    expect(ctrl.getProfile().reducedShadowDetail).toBe(true);
    expect(ctrl.canApplyDprChange()).toBe(true);
    ctrl.markDprApplied();
    expect(ctrl.canApplyDprChange()).toBe(false);

    for (let i = 0; i < 30; i++) ctrl.recordFrame(20, 'touch_3d'); // 0.6 s
    expect(ctrl.canApplyDprChange()).toBe(false);
    for (let i = 0; i < 100; i++) ctrl.recordFrame(20, 'touch_3d'); // +2.0 s
    expect(ctrl.canApplyDprChange()).toBe(true);
  });
});
