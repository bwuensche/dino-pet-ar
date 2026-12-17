/**
 * Pure-TS foundational leaf union types shared across `core/` domains (`src/core/domain/gimmickTypes.ts`).
 *
 * Kept strictly import-free so `species.ts`, `sims/`, `brain/`, and `gimmickCoordinator.ts`
 * form a strictly acyclic DAG (zero circular imports, 100% Godot 4 OpenXR portable).
 */

/** Canonical registry ID for every interactive gimmick/toy in AR Dino Pet. */
export type GimmickId =
  | 'treat'
  | 'fetch_ball'
  | 'firefly'
  | 'bubbles'
  | 'tug_rope'
  | 'thermal'
  | 'sky_hoops'
  | 'amber_treasure'
  | 'hand_perch'
  | 'melon_bowling'
  | 'flower_ring'
  | 'snowball'
  | 'xylophone'
  | 'welcome_gift'
  | 'toy_basket'
  | 'band_jam'
  // Event-bounded / instant actions that still own conflict dismissal + PetBrain states:
  | 'play_spar'
  | 'table_hide'
  | 'table_peek'
  | 'neck_hug'
  | 'stomp_dance'
  | 'clap_recall'
  | 'gather_pose'
  | 'party_chorus'
  | 'trick';

export const ALL_GIMMICK_IDS: readonly GimmickId[] = [
  'treat',
  'fetch_ball',
  'firefly',
  'bubbles',
  'tug_rope',
  'thermal',
  'sky_hoops',
  'amber_treasure',
  'hand_perch',
  'melon_bowling',
  'flower_ring',
  'snowball',
  'xylophone',
  'welcome_gift',
  'toy_basket',
  'band_jam',
  'play_spar',
  'table_hide',
  'table_peek',
  'neck_hug',
  'stomp_dance',
  'clap_recall',
  'gather_pose',
  'party_chorus',
  'trick',
] as const;

export type BrainStimulusPriority =
  | 'ambient'
  | 'play_toy'
  | 'treat'
  | 'player_direct'
  | 'group_event'
  | 'bedtime';

export type TreatType = 'berry' | 'biscuit' | 'pepper' | 'fish' | 'fern' | 'leaf_branch';
