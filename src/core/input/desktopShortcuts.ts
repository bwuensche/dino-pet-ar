/**
 * Declarative Desktop Preview Keyboard Shortcut Registry (`src/core/input/desktopShortcuts.ts`).
 *
 * Single source of truth consumed by BOTH `src/app/inputDirector.ts`'s `keydown` handler AND
 * `tests/assetAndGuardrails.test.ts`'s `docs/CONTROLS.md` freshness check — zero brittle
 * source-code regex slicing!
 */

import type { KidToolId } from '../hud/kidMenu.ts';

export type DesktopShortcutAction =
  | { readonly kind: 'toggle_hand_perch'; readonly side: 'left' | 'right' }
  | { readonly kind: 'clap_recall' }
  | { readonly kind: 'spawn_thermal' }
  | { readonly kind: 'spawn_hoops' }
  | { readonly kind: 'groom' }
  | { readonly kind: 'tug_or_high_roost' }
  | { readonly kind: 'wall_cling' }
  | { readonly kind: 'takeoff' }
  | { readonly kind: 'play_spar' }
  | { readonly kind: 'melon_bowling' }
  | {
      readonly kind: 'select_species_tool';
      readonly tool: KidToolId;
      readonly requires: 'brachio' | 'flyer' | 'trike' | 'winter' | 'any';
    }
  | { readonly kind: 'brachio_table_peek' }
  | { readonly kind: 'brachio_neck_hug' }
  | { readonly kind: 'brachio_stomp_dance' }
  | { readonly kind: 'toggle_playdate' }
  | { readonly kind: 'band_jam_or_beat' }
  | { readonly kind: 'picnic_scatter' }
  | { readonly kind: 'gather_pose' }
  | { readonly kind: 'hide_under_table' }
  | { readonly kind: 'toggle_xylophone' }
  | { readonly kind: 'toggle_room_mesh' }
  | { readonly kind: 'cycle_time_of_day' };

export interface DesktopShortcutSpec {
  /** Uppercase single-character key (e.g. `'H'`, `'1'`, `'0'`). */
  readonly key: string;
  readonly action: DesktopShortcutAction;
}

export const DESKTOP_SHORTCUTS: readonly DesktopShortcutSpec[] = [
  { key: 'H', action: { kind: 'toggle_hand_perch', side: 'right' } },
  { key: 'L', action: { kind: 'toggle_hand_perch', side: 'left' } },
  { key: 'C', action: { kind: 'clap_recall' } },
  { key: 'T', action: { kind: 'spawn_thermal' } },
  { key: 'G', action: { kind: 'spawn_hoops' } },
  { key: 'P', action: { kind: 'groom' } },
  { key: 'R', action: { kind: 'tug_or_high_roost' } },
  { key: 'W', action: { kind: 'wall_cling' } },
  { key: 'F', action: { kind: 'takeoff' } },
  { key: 'B', action: { kind: 'play_spar' } },
  { key: 'N', action: { kind: 'melon_bowling' } },
  { key: 'A', action: { kind: 'select_species_tool', tool: 'leaf_branch', requires: 'brachio' } },
  { key: 'D', action: { kind: 'select_species_tool', tool: 'flower_ring', requires: 'brachio' } },
  { key: 'E', action: { kind: 'brachio_table_peek' } },
  { key: 'Q', action: { kind: 'brachio_neck_hug' } },
  { key: 'S', action: { kind: 'brachio_stomp_dance' } },
  { key: 'U', action: { kind: 'select_species_tool', tool: 'bubbles', requires: 'any' } },
  { key: 'O', action: { kind: 'select_species_tool', tool: 'snowball', requires: 'winter' } },
  { key: 'V', action: { kind: 'toggle_playdate' } },
  { key: 'Z', action: { kind: 'band_jam_or_beat' } },
  { key: 'K', action: { kind: 'picnic_scatter' } },
  { key: 'J', action: { kind: 'gather_pose' } },
  { key: 'X', action: { kind: 'hide_under_table' } },
  { key: 'Y', action: { kind: 'toggle_xylophone' } },
  { key: 'M', action: { kind: 'toggle_room_mesh' } },
  { key: 'I', action: { kind: 'cycle_time_of_day' } },
  { key: '1', action: { kind: 'select_species_tool', tool: 'hand', requires: 'any' } },
  { key: '2', action: { kind: 'select_species_tool', tool: 'berry', requires: 'any' } },
  { key: '3', action: { kind: 'select_species_tool', tool: 'biscuit', requires: 'any' } },
  { key: '4', action: { kind: 'select_species_tool', tool: 'pepper', requires: 'any' } },
  { key: '5', action: { kind: 'select_species_tool', tool: 'ball', requires: 'any' } },
  { key: '6', action: { kind: 'select_species_tool', tool: 'firefly', requires: 'any' } },
  { key: '7', action: { kind: 'select_species_tool', tool: 'fish', requires: 'flyer' } },
  { key: '8', action: { kind: 'select_species_tool', tool: 'amber', requires: 'flyer' } },
  { key: '9', action: { kind: 'select_species_tool', tool: 'fern', requires: 'trike' } },
  { key: '0', action: { kind: 'select_species_tool', tool: 'melon', requires: 'trike' } },
] as const;

const SHORTCUT_BY_UPPER_KEY = new Map<string, DesktopShortcutAction>(
  DESKTOP_SHORTCUTS.map((s) => [s.key.toUpperCase(), s.action]),
);

export function resolveDesktopShortcut(rawKey: string): DesktopShortcutAction | null {
  if (rawKey.length !== 1) return null;
  return SHORTCUT_BY_UPPER_KEY.get(rawKey.toUpperCase()) ?? null;
}
