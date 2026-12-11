import type { WearableId } from './petState.ts';

export type SeasonalTag = 'winter';

/**
 * Pure TypeScript seasonal helper (zero DOM/window access so `src/core/` stays portable!).
 *
 * Winter season runs December 1 through February 28/29 (local calendar months 11, 0, 1).
 * Supports URL query overrides (`?winter=1` / `?winter=0` or `?season=winter` / `?season=off`)
 * so winter gimmicks & wearables stay 100% testable year-round in Desktop Preview and QA!
 */
export function parseWinterQueryOverride(querySearch?: string | null): boolean | null {
  if (!querySearch) return null;
  const raw = querySearch.startsWith('?') ? querySearch.slice(1) : querySearch;
  if (!raw) return null;

  for (const part of raw.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = (eq >= 0 ? part.slice(0, eq) : part).trim().toLowerCase();
    const val = (eq >= 0 ? part.slice(eq + 1) : '').trim().toLowerCase();

    if (key === 'winter') {
      if (val === '1' || val === 'true' || val === 'yes' || val === 'on' || val === '') return true;
      if (val === '0' || val === 'false' || val === 'no' || val === 'off') return false;
    } else if (key === 'season') {
      if (val === 'winter' || val === 'christmas' || val === 'xmas') return true;
      if (
        val === 'off' ||
        val === 'none' ||
        val === 'summer' ||
        val === 'spring' ||
        val === 'autumn' ||
        val === 'fall'
      ) {
        return false;
      }
    }
  }
  return null;
}

/**
 * Returns `true` when Winter Season is active (Dec 1 – Feb 28/29 in local time,
 * or explicitly overridden via `?winter=1` / `?winter=0`).
 */
export function isWinterSeason(now: Date = new Date(), querySearch?: string | null): boolean {
  const override = parseWinterQueryOverride(querySearch);
  if (override !== null) return override;
  const month = now.getMonth(); // 0 = Jan, 1 = Feb, ..., 11 = Dec
  return month === 11 || month === 0 || month === 1;
}

export function isSantaWearable(wearableId: string | null | undefined): boolean {
  return wearableId === 'santa_hat' || wearableId === 'santa_cloak' || wearableId === 'santa_beard';
}

export function isWearableSeasonallyAvailable(wearableId: WearableId, winterActive: boolean): boolean {
  if (isSantaWearable(wearableId)) return winterActive;
  return true;
}

/**
 * Non-destructively hides seasonal wearables (Santa Hat, Santa Cloak, Santa Beard)
 * outside their active season while preserving the player's saved outfit preferences until next winter!
 */
export function getEffectiveEquippedWearable(
  equipped: string | null | undefined,
  winterActive: boolean,
): string | null {
  if (!equipped) return null;
  if (isSantaWearable(equipped) && !winterActive) return null;
  return equipped;
}

/**
 * Backward-compatible alias for `getEffectiveEquippedWearable()` for hat slots.
 */
export function getEffectiveEquippedHat(equippedHat: string | null, winterActive: boolean): string | null {
  return getEffectiveEquippedWearable(equippedHat, winterActive);
}
