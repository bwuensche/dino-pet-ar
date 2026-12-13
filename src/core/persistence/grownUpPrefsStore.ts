/**
 * Pure-TS Grown-Up Preferences persistence & Cozy Break Timer (`src/core/persistence/grownUpPrefsStore.ts`).
 *
 * Zero DOM / Three.js imports (injects `StorageLike`, Godot 4 OpenXR portable & Vitest testable).
 */

import type { PlayModeChoice } from '../platform/sessionState.ts';
import type { StorageLike } from './saveStore.ts';

export const GROWNUP_PREFS_KEY = 'ar_dino_pet_grownup_prefs_v1';

export const ALLOWED_BREAK_TIMER_MINS = [0, 10, 15, 20, 30] as const;

export interface GrownUpPrefs {
  volume01: number;
  breakTimerMin: number;
  littleExplorerMode: boolean;
  preferredPlayMode: PlayModeChoice;
}

export const DEFAULT_GROWNUP_PREFS: Readonly<GrownUpPrefs> = {
  volume01: 0.85,
  breakTimerMin: 0,
  littleExplorerMode: false,
  preferredPlayMode: 'auto',
};

export function loadGrownUpPrefs(storage: StorageLike | null): GrownUpPrefs {
  try {
    const raw = storage?.getItem(GROWNUP_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        volume01?: unknown;
        breakTimerMin?: unknown;
        littleExplorerMode?: unknown;
        preferredPlayMode?: unknown;
      };
      const volume01 =
        typeof parsed.volume01 === 'number' && Number.isFinite(parsed.volume01)
          ? Math.max(0.1, Math.min(1, parsed.volume01))
          : DEFAULT_GROWNUP_PREFS.volume01;
      const breakTimerMin =
        typeof parsed.breakTimerMin === 'number' &&
        (ALLOWED_BREAK_TIMER_MINS as readonly number[]).includes(parsed.breakTimerMin)
          ? parsed.breakTimerMin
          : DEFAULT_GROWNUP_PREFS.breakTimerMin;
      const littleExplorerMode = parsed.littleExplorerMode === true;
      const preferredPlayMode: PlayModeChoice =
        parsed.preferredPlayMode === 'live_ar' ||
        parsed.preferredPlayMode === 'photo_room' ||
        parsed.preferredPlayMode === 'room_3d'
          ? parsed.preferredPlayMode
          : 'auto';
      return { volume01, breakTimerMin, littleExplorerMode, preferredPlayMode };
    }
  } catch {
    // Ignore malformed prefs JSON gracefully
  }
  return { ...DEFAULT_GROWNUP_PREFS };
}

export function persistGrownUpPrefs(storage: StorageLike | null, prefs: GrownUpPrefs): void {
  try {
    storage?.setItem(GROWNUP_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private-browsing quota errors gracefully
  }
}

export function clearGrownUpPrefs(storage: StorageLike | null): void {
  try {
    storage?.removeItem(GROWNUP_PREFS_KEY);
  } catch {
    // Ignore private-browsing storage errors gracefully
  }
}

/**
 * Zero-GC precautionary Cozy Break Timer: counts elapsed active play seconds and fires
 * once per session when the parent-configured threshold is reached.
 */
export class CozyBreakTimer {
  private elapsedSec = 0;
  private prompted = false;

  public reset(): void {
    this.elapsedSec = 0;
    this.prompted = false;
  }

  public getElapsedSec(): number {
    return this.elapsedSec;
  }

  public hasPrompted(): boolean {
    return this.prompted;
  }

  /**
   * Advances timer by `dt` seconds. Returns `true` on the exact frame the break reminder triggers.
   */
  public step(dt: number, inActivePlaySession: boolean, breakTimerMin: number): boolean {
    if (!inActivePlaySession) {
      this.elapsedSec = 0;
      this.prompted = false;
      return false;
    }
    if (breakTimerMin <= 0 || this.prompted) {
      return false;
    }
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.elapsedSec += safeDt;
    if (this.elapsedSec >= breakTimerMin * 60) {
      this.prompted = true;
      return true;
    }
    return false;
  }
}
