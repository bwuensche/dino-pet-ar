/**
 * Pure-TS versioned persistence for the device's learned Adaptive Quality tier
 * (`src/core/persistence/adaptiveQualityStore.ts`).
 *
 * Allows handheld phones and tablets to boot directly into their proven smooth DPR & shadow
 * quality tier on return visits, eliminating mid-gameplay WebGL backbuffer reallocation hitches.
 * Zero DOM / Three.js imports (injects `StorageLike`, Godot 4 portable & Vitest testable).
 */

import type { AdaptiveQualityTier } from '../platform/adaptiveQuality.ts';
import type { StorageLike } from './saveStore.ts';

export const ADAPTIVE_QUALITY_STORAGE_KEY = 'ar_dino_adaptive_tier_v1';

const SCHEMA_VERSION = 1;

function isValidTier(value: unknown): value is AdaptiveQualityTier {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export function loadAdaptiveQualityTier(storage: StorageLike | null): AdaptiveQualityTier | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ADAPTIVE_QUALITY_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as Record<string, unknown>).version === SCHEMA_VERSION &&
      isValidTier((parsed as Record<string, unknown>).tier)
    ) {
      return (parsed as { tier: AdaptiveQualityTier }).tier;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAdaptiveQualityTier(storage: StorageLike | null, tier: AdaptiveQualityTier): void {
  if (!storage || !isValidTier(tier)) return;
  try {
    storage.setItem(ADAPTIVE_QUALITY_STORAGE_KEY, JSON.stringify({ version: SCHEMA_VERSION, tier }));
  } catch {
    // Ignore storage quota / private-browsing exceptions
  }
}

export function clearAdaptiveQualityTier(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(ADAPTIVE_QUALITY_STORAGE_KEY);
  } catch {
    // Ignore storage exceptions
  }
}
