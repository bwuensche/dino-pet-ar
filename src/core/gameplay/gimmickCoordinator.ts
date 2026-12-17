/**
 * Pure-TypeScript, zero-GC Gimmick Lifecycle & Stimulus Coordinator.
 *
 * Deep module owning ALL gimmick lifecycle policies, conflict dismissals, passive-rest
 * gating, consumable use counts, TTL auto-expiry, Playdate ownership invariants, and
 * synchronized PetBrain teardown across Meta Quest 3, Android/iOS AR, Photo Playroom,
 * and Desktop Preview.
 *
 * ZERO Three.js / DOM / WebXR imports (Godot 4 OpenXR portable & Vitest testable).
 */

import { GIMMICK_OWNED_BRAIN_STATES } from '../brain/stateRegistry.ts';
import type { BrainState } from '../brain/types.ts';
import { ALL_GIMMICK_IDS, type BrainStimulusPriority, type GimmickId } from '../domain/gimmickTypes.ts';
import type { KidToolId, QuickRingAction } from '../hud/kidMenu.ts';
import type { SpeciesId } from '../domain/species.ts';

export { ALL_GIMMICK_IDS, type BrainStimulusPriority, type GimmickId };

export type GimmickPhase = 'inactive' | 'held' | 'active' | 'resting';

export type ConflictGroup =
  | 'ground_play_prop'
  | 'aerial_course'
  | 'group_choreography'
  | 'hand_offer'
  | 'ambient_field'
  | 'consumable_prop'
  | 'solo_emote';

export type LifecyclePolicy =
  | {
      readonly kind: 'persist_until_switched';
      /** Optional idle expiry in seconds (e.g. Floor Mini-Xylophone: 45 s). */
      readonly idleTtlSec?: number;
    }
  | {
      readonly kind: 'consumable';
      /** Default maximum uses before automatic teardown (can be overridden per activation, e.g. Picnic = 4). */
      readonly maxUses: number;
      /** Optional safety auto-expiry in seconds if left unconsumed. */
      readonly ttlSec?: number;
    }
  | {
      readonly kind: 'active_to_passive_rest';
      /** True when holding the prop in-hand already invites the dino (e.g. Tug Rope dangle). */
      readonly stimulateWhileHeld?: boolean;
      /** Max autonomous Playdate triggers allowed per explicit player drop (0 for Ball/Amber, 1 for Tug Rope). */
      readonly maxAutonomousRestTriggers?: number;
      /** Optional auto-fade timer once resting on the floor (e.g. Melon Bowling 5 s, Amber 15 s). */
      readonly restTtlSec?: number;
    }
  | {
      readonly kind: 'time_bounded';
      /** Default active duration in seconds before automatic teardown. */
      readonly durationSec: number;
    }
  | {
      readonly kind: 'instant_action';
    };

export type LifecycleTrigger =
  | 'tool_switch'
  | 'species_switch'
  | 'playdate_focus_switch'
  | 'playdate_member_removed'
  | 'playdate_solo_exit'
  | 'bedtime'
  | 'profile_reset'
  | 'egg_reset'
  | 'session_change';

export type DismissReason =
  | LifecycleTrigger
  | 'conflict'
  | 'consumed'
  | 'expired'
  | 'manual_toggle'
  | 'owner_departed';

export interface GimmickSpec {
  readonly id: GimmickId;
  readonly policy: LifecyclePolicy;
  readonly conflictGroup: ConflictGroup;
  /** Conflict groups automatically dismissed whenever this gimmick activates or is selected. */
  readonly dismissesGroups: readonly ConflictGroup[];
  /** Species that owns this gimmick, or `'all'` for shared gimmicks. */
  readonly speciesOwner: SpeciesId | 'all';
  /** Requires >= 2 active dinos in Playdate Mode (auto-dismissed if Playdate drops to 1 dino!). */
  readonly requiresPlaydate?: boolean;
  /**
   * True if selecting the neutral `'hand'` (Pet & Call) tool keeps this prop visible/active
   * (e.g. resting Fetch Ball, Floor Xylophone, Bubbles, Treats, delivered Amber).
   * Continuous pointer/invite tools (`firefly`, active `tug_rope` invite) set this to `false`.
   */
  readonly surviveNeutralHandTool?: boolean;
  /**
   * For `active_to_passive_rest` gimmicks: true if switching to `'hand'` keeps the prop ONLY when
   * resting/carried/active, or specifically allows `'resting'` while dismissing active pointer invites.
   */
  readonly surviveNeutralHandOnlyWhileResting?: boolean;
  /** True if an in-progress `EATING` bite should finish gracefully instead of aborting on `'hand'` switch. */
  readonly protectActiveEatOnHandSwitch?: boolean;
  /** Exhaustive list of `PetBrain` states owned by this gimmick (single source of truth for teardown!). */
  readonly brainStates: readonly BrainState[];
  /** Stimulus priority tier used by `PetBrain.canEnterStimulus()`. */
  readonly brainPriority: BrainStimulusPriority;
}

/**
 * Single authoritative registry of every interactive gimmick in AR Dino Pet.
 * Exhaustively typed as `Record<GimmickId, GimmickSpec>`.
 */
export const GIMMICK_CATALOG: Record<GimmickId, GimmickSpec> = {
  treat: {
    id: 'treat',
    policy: { kind: 'consumable', maxUses: 1, ttlSec: 28 },
    conflictGroup: 'consumable_prop',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    protectActiveEatOnHandSwitch: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.treat,
    brainPriority: 'treat',
  },
  fetch_ball: {
    id: 'fetch_ball',
    policy: {
      kind: 'active_to_passive_rest',
      stimulateWhileHeld: false,
      maxAutonomousRestTriggers: 0,
    },
    conflictGroup: 'ground_play_prop',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography', 'consumable_prop'],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.fetch_ball,
    brainPriority: 'play_toy',
  },
  firefly: {
    id: 'firefly',
    policy: { kind: 'persist_until_switched' },
    conflictGroup: 'ground_play_prop',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography', 'consumable_prop'],
    speciesOwner: 'all',
    surviveNeutralHandTool: false,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.firefly,
    brainPriority: 'play_toy',
  },
  bubbles: {
    id: 'bubbles',
    policy: { kind: 'time_bounded', durationSec: 13.0 },
    conflictGroup: 'ambient_field',
    dismissesGroups: ['group_choreography'],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.bubbles,
    brainPriority: 'ambient',
  },
  tug_rope: {
    id: 'tug_rope',
    policy: {
      kind: 'active_to_passive_rest',
      stimulateWhileHeld: true,
      maxAutonomousRestTriggers: 1,
    },
    conflictGroup: 'ground_play_prop',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography', 'consumable_prop'],
    speciesOwner: 'rex_baby',
    surviveNeutralHandTool: false,
    surviveNeutralHandOnlyWhileResting: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.tug_rope,
    brainPriority: 'play_toy',
  },
  thermal: {
    id: 'thermal',
    policy: { kind: 'time_bounded', durationSec: 10.5 },
    conflictGroup: 'aerial_course',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'ptero_mini',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.thermal,
    brainPriority: 'play_toy',
  },
  sky_hoops: {
    id: 'sky_hoops',
    policy: { kind: 'consumable', maxUses: 3, ttlSec: 36 },
    conflictGroup: 'aerial_course',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'ptero_mini',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.sky_hoops,
    brainPriority: 'play_toy',
  },
  amber_treasure: {
    id: 'amber_treasure',
    policy: {
      kind: 'active_to_passive_rest',
      stimulateWhileHeld: false,
      maxAutonomousRestTriggers: 0,
      restTtlSec: 15.0,
    },
    conflictGroup: 'aerial_course',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography'],
    speciesOwner: 'ptero_mini',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.amber_treasure,
    brainPriority: 'play_toy',
  },
  hand_perch: {
    id: 'hand_perch',
    policy: { kind: 'persist_until_switched' },
    conflictGroup: 'hand_offer',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'ptero_mini',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.hand_perch,
    brainPriority: 'player_direct',
  },
  melon_bowling: {
    id: 'melon_bowling',
    policy: {
      kind: 'active_to_passive_rest',
      stimulateWhileHeld: false,
      maxAutonomousRestTriggers: 0,
      restTtlSec: 5.0,
    },
    conflictGroup: 'ground_play_prop',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography', 'consumable_prop'],
    speciesOwner: 'trike_baby',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.melon_bowling,
    brainPriority: 'play_toy',
  },
  flower_ring: {
    id: 'flower_ring',
    policy: { kind: 'consumable', maxUses: 1, ttlSec: 11.0 },
    conflictGroup: 'consumable_prop',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography'],
    speciesOwner: 'brachio_baby',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.flower_ring,
    brainPriority: 'play_toy',
  },
  snowball: {
    id: 'snowball',
    policy: { kind: 'consumable', maxUses: 4, ttlSec: 32.0 },
    conflictGroup: 'ambient_field',
    dismissesGroups: ['group_choreography'],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.snowball,
    brainPriority: 'play_toy',
  },
  xylophone: {
    id: 'xylophone',
    policy: { kind: 'persist_until_switched', idleTtlSec: 45.0 },
    conflictGroup: 'ground_play_prop',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography'],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.xylophone,
    brainPriority: 'ambient',
  },
  welcome_gift: {
    id: 'welcome_gift',
    policy: { kind: 'consumable', maxUses: 1, ttlSec: 18.0 },
    conflictGroup: 'consumable_prop',
    dismissesGroups: [],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.welcome_gift,
    brainPriority: 'player_direct',
  },
  toy_basket: {
    id: 'toy_basket',
    policy: {
      kind: 'active_to_passive_rest',
      stimulateWhileHeld: false,
      maxAutonomousRestTriggers: 1,
      restTtlSec: 14.0,
    },
    conflictGroup: 'ground_play_prop',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography', 'consumable_prop'],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.toy_basket,
    brainPriority: 'play_toy',
  },
  band_jam: {
    id: 'band_jam',
    policy: { kind: 'time_bounded', durationSec: 17.5 },
    conflictGroup: 'group_choreography',
    dismissesGroups: [
      'ground_play_prop',
      'aerial_course',
      'group_choreography',
      'hand_offer',
      'consumable_prop',
    ],
    speciesOwner: 'all',
    requiresPlaydate: true,
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.band_jam,
    brainPriority: 'group_event',
  },
  play_spar: {
    id: 'play_spar',
    policy: { kind: 'instant_action' },
    conflictGroup: 'hand_offer',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'trike_baby',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.play_spar,
    brainPriority: 'player_direct',
  },
  table_hide: {
    id: 'table_hide',
    policy: { kind: 'instant_action' },
    conflictGroup: 'solo_emote',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.table_hide,
    brainPriority: 'player_direct',
  },
  table_peek: {
    id: 'table_peek',
    policy: { kind: 'instant_action' },
    conflictGroup: 'solo_emote',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'brachio_baby',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.table_peek,
    brainPriority: 'player_direct',
  },
  neck_hug: {
    id: 'neck_hug',
    policy: { kind: 'instant_action' },
    conflictGroup: 'solo_emote',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'brachio_baby',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.neck_hug,
    brainPriority: 'player_direct',
  },
  stomp_dance: {
    id: 'stomp_dance',
    policy: { kind: 'instant_action' },
    conflictGroup: 'solo_emote',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'brachio_baby',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.stomp_dance,
    brainPriority: 'player_direct',
  },
  clap_recall: {
    id: 'clap_recall',
    policy: { kind: 'instant_action' },
    conflictGroup: 'solo_emote',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'ptero_mini',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.clap_recall,
    brainPriority: 'player_direct',
  },
  gather_pose: {
    id: 'gather_pose',
    policy: { kind: 'instant_action' },
    conflictGroup: 'group_choreography',
    dismissesGroups: ['ground_play_prop', 'aerial_course', 'group_choreography', 'hand_offer'],
    speciesOwner: 'all',
    requiresPlaydate: true,
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.gather_pose,
    brainPriority: 'group_event',
  },
  party_chorus: {
    id: 'party_chorus',
    policy: { kind: 'instant_action' },
    conflictGroup: 'group_choreography',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'all',
    requiresPlaydate: true,
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.party_chorus,
    brainPriority: 'group_event',
  },
  trick: {
    id: 'trick',
    policy: { kind: 'instant_action' },
    conflictGroup: 'solo_emote',
    dismissesGroups: ['ground_play_prop', 'group_choreography'],
    speciesOwner: 'all',
    surviveNeutralHandTool: true,
    brainStates: GIMMICK_OWNED_BRAIN_STATES.trick,
    brainPriority: 'player_direct',
  },
};

/**
 * Exhaustive compile-time map from every `KidToolId` to its `GimmickId` (`null` for neutral `'hand'`).
 * Adding a new `KidToolId` without registering it here fails `tsc --noEmit`!
 */
export const KID_TOOL_TO_GIMMICK: Record<KidToolId, GimmickId | null> = {
  hand: null,
  berry: 'treat',
  biscuit: 'treat',
  pepper: 'treat',
  fish: 'treat',
  fern: 'treat',
  leaf_branch: 'treat',
  ball: 'fetch_ball',
  tug_rope: 'tug_rope',
  amber: 'amber_treasure',
  melon: 'melon_bowling',
  flower_ring: 'flower_ring',
  firefly: 'firefly',
  bubbles: 'bubbles',
  snowball: 'snowball',
};

/**
 * Exhaustive compile-time map from every Meta Quest 3 `QuickRingAction` to its `GimmickId`
 * (`null` for non-gimmick meta actions like wearables, species switch, and friend roster orbs).
 */
export const QUICK_RING_TO_GIMMICK: Record<QuickRingAction, GimmickId | null> = {
  berry: 'treat',
  picnic: 'treat',
  biscuit: 'treat',
  pepper: 'treat',
  fish: 'treat',
  fern: 'treat',
  leaf_branch: 'treat',
  flower_ring: 'flower_ring',
  tug_rope: 'tug_rope',
  stomp_dance: 'stomp_dance',
  melon: 'melon_bowling',
  hoop: 'sky_hoops',
  amber: 'amber_treasure',
  ball: 'fetch_ball',
  firefly: 'firefly',
  bubbles: 'bubbles',
  snowball: 'snowball',
  xylophone: 'xylophone',
  toy_basket: 'toy_basket',
  tambourine: 'band_jam',
  trick: 'trick',
  wearable: null,
  species: null,
  friend_rex: null,
  friend_ptero: null,
  friend_trike: null,
  friend_brachio: null,
};

/** Structural contract satisfied by `PetBrain` (keeps runtime imports strictly one-way!). */
export interface GimmickBrainTarget {
  readonly profile: { readonly speciesId: SpeciesId };
  readonly state: BrainState;
  clearGimmick(id: GimmickId): void;
}

/**
 * Seam interface between pure-TS `GimmickCoordinator` and the runtime engine
 * (Three.js + Web Audio + Input in production, recording fake in Vitest, or Godot 4 OpenXR).
 *
 * `teardown` is typed as `Record<GimmickId, ...>` so adding ANY new `GimmickId` without wiring
 * its teardown handler is an immediate TypeScript compile error!
 */
export interface GimmickRuntimeAdapter {
  readonly teardown: Record<GimmickId, (reason: DismissReason) => void>;
  readonly clearHeldInputIfMatches?: (id: GimmickId) => void;
  /**
   * Optional live probe returning `true` when an active `active_to_passive_rest` gimmick
   * has no remaining playable targets and should auto-enter passive rest (e.g. 0 standing bowling pins).
   */
  readonly shouldEnterRest?: (id: GimmickId) => boolean;
  /**
   * Optional live probe returning `true` when an active/resting gimmick's live simulation
   * has naturally depleted/ended and should auto-dismiss as `'expired'`
   * (e.g. 0 floating bubbles when wand is not held, or Band Jam finished).
   */
  readonly isSimDepleted?: (id: GimmickId) => boolean;
}

export interface GimmickTransitionContext {
  readonly activeBrains: readonly GimmickBrainTarget[];
  readonly activeSpeciesIds: readonly SpeciesId[];
  readonly leadSpeciesId: SpeciesId;
  readonly isPlaydateActive: boolean;
  /** Species that just left the room during `playdate_member_removed`. */
  readonly removedSpeciesId?: SpeciesId;
}

interface GimmickSlotRuntime {
  phase: GimmickPhase;
  elapsedSec: number;
  ttlSec: number;
  remainingUses: number;
  autonomousRestTriggersRemaining: number;
}

/**
 * Deep module owning ALL gimmick lifecycle transitions, conflict dismissals,
 * passive-rest gating, live sim auto-rest/emptiness detection, consumable counters,
 * TTL expiry, species-owner stimulus gating, and PetBrain teardown.
 *
 * Pre-allocates all slot state for zero-GC 72–90 FPS execution.
 */
export class GimmickCoordinator {
  private readonly adapter: GimmickRuntimeAdapter;
  private readonly slots: Record<GimmickId, GimmickSlotRuntime>;
  private activeToolId: KidToolId = 'hand';

  constructor(adapter: GimmickRuntimeAdapter) {
    this.adapter = adapter;
    const initSlots = {} as Record<GimmickId, GimmickSlotRuntime>;
    for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
      const id = ALL_GIMMICK_IDS[i];
      initSlots[id] = {
        phase: 'inactive',
        elapsedSec: 0,
        ttlSec: 0,
        remainingUses: 0,
        autonomousRestTriggersRemaining: 0,
      };
    }
    this.slots = initSlots;
  }

  public getActiveTool(): KidToolId {
    return this.activeToolId;
  }

  public getPhase(id: GimmickId): GimmickPhase {
    return this.slots[id].phase;
  }

  public isActiveOrResting(id: GimmickId): boolean {
    return this.slots[id].phase !== 'inactive';
  }

  /**
   * Single authoritative gate checked before pushing stimuli to `PetBrain` or firing
   * active-chase audio/VFX. Returns `false` whenever `inactive` OR `resting`!
   */
  public canEmitStimulus(id: GimmickId): boolean {
    const slot = this.slots[id];
    if (slot.phase === 'inactive' || slot.phase === 'resting') return false;
    if (slot.phase === 'active') return true;
    // `phase === 'held'`: only stimulate if the gimmick's policy explicitly invites while held
    const spec = GIMMICK_CATALOG[id];
    if (id === 'treat') return true;
    if (spec.policy.kind === 'active_to_passive_rest') {
      return Boolean(spec.policy.stimulateWhileHeld);
    }
    return false;
  }

  /**
   * Authoritative per-species stimulus gate combining gimmick lifecycle phase
   * (`canEmitStimulus`) with `GIMMICK_CATALOG[id].speciesOwner` eligibility.
   */
  public canEmitStimulusForSpecies(id: GimmickId, speciesId: SpeciesId): boolean {
    if (!this.canEmitStimulus(id)) return false;
    const owner = GIMMICK_CATALOG[id].speciesOwner;
    return owner === 'all' || owner === speciesId;
  }

  /**
   * Unified tool-selection entry point shared by Desktop `selectDesktopTool`,
   * Tablet/iOS `onSelectTool`, and Quest 3 Quick Ring selection.
   */
  public selectTool(toolId: KidToolId, ctx: GimmickTransitionContext): void {
    this.activeToolId = toolId;
    const targetGimmick = KID_TOOL_TO_GIMMICK[toolId];

    if (targetGimmick === null) {
      // Neutral `'hand'` (Pet & Call): keep resting/ambient props that survive hand selection,
      // but dismiss continuous-pointer / active invite tools (e.g. firefly, held tug_rope invite).
      for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
        const id = ALL_GIMMICK_IDS[i];
        const slot = this.slots[id];
        if (slot.phase === 'inactive') continue;
        const spec = GIMMICK_CATALOG[id];
        if (spec.surviveNeutralHandTool) continue;
        if (spec.surviveNeutralHandOnlyWhileResting && slot.phase === 'resting') continue;
        this.dismiss(id, 'tool_switch', ctx);
      }
      return;
    }

    // Switching to an explicit play/treat/magic tool: dismiss every OTHER non-compatible gimmick!
    const targetSpec = GIMMICK_CATALOG[targetGimmick];
    for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
      const id = ALL_GIMMICK_IDS[i];
      if (id === targetGimmick) continue;
      const slot = this.slots[id];
      if (slot.phase === 'inactive') continue;
      const spec = GIMMICK_CATALOG[id];
      if (
        !spec.surviveNeutralHandTool ||
        targetSpec.dismissesGroups.includes(spec.conflictGroup) ||
        spec.conflictGroup === targetSpec.conflictGroup
      ) {
        if (spec.protectActiveEatOnHandSwitch && this.anyBrainEating(ctx.activeBrains)) {
          continue;
        }
        this.dismiss(id, 'tool_switch', ctx);
      }
    }
  }

  /**
   * Activates (or re-arms) a gimmick, automatically dismissing all conflicting gimmicks
   * according to `GIMMICK_CATALOG[id].dismissesGroups`.
   */
  public activate(
    id: GimmickId,
    ctx: GimmickTransitionContext,
    opts?: { phase?: 'held' | 'active'; uses?: number; durationSec?: number },
  ): void {
    const spec = GIMMICK_CATALOG[id];

    // Enforce Playdate & species ownership invariants before activating
    if (spec.requiresPlaydate && !ctx.isPlaydateActive) {
      return;
    }
    if (spec.speciesOwner !== 'all' && !ctx.activeSpeciesIds.includes(spec.speciesOwner)) {
      return;
    }

    // Dismiss every conflicting gimmick first so PetBrain & toys start from a clean slate
    for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
      const otherId = ALL_GIMMICK_IDS[i];
      if (otherId === id) continue;
      if (this.slots[otherId].phase === 'inactive') continue;
      const otherSpec = GIMMICK_CATALOG[otherId];
      if (spec.dismissesGroups.includes(otherSpec.conflictGroup)) {
        this.dismiss(otherId, 'conflict', ctx);
      }
    }

    const slot = this.slots[id];
    const policy = spec.policy;
    if (policy.kind === 'instant_action') {
      // Instant actions dismiss conflicts without remaining latched as a persistent prop.
      slot.phase = 'inactive';
      slot.elapsedSec = 0;
      slot.ttlSec = 0;
      slot.remainingUses = 0;
      slot.autonomousRestTriggersRemaining = 0;
      return;
    }

    slot.phase = opts?.phase ?? 'active';
    slot.elapsedSec = 0;
    slot.autonomousRestTriggersRemaining = 0;

    if (policy.kind === 'consumable') {
      slot.remainingUses = Math.max(1, opts?.uses ?? policy.maxUses);
      slot.ttlSec = opts?.durationSec ?? policy.ttlSec ?? 0;
    } else if (policy.kind === 'time_bounded') {
      slot.remainingUses = 0;
      slot.ttlSec = opts?.durationSec ?? policy.durationSec;
    } else if (policy.kind === 'persist_until_switched') {
      slot.remainingUses = 0;
      slot.ttlSec = opts?.durationSec ?? policy.idleTtlSec ?? 0;
    } else {
      // active_to_passive_rest
      slot.remainingUses = 0;
      slot.ttlSec = 0;
    }
  }

  /** Resets the idle timer on a `persist_until_switched` gimmick (e.g. tapping a Xylophone bar). */
  public touchActivity(id: GimmickId): void {
    const slot = this.slots[id];
    if (slot.phase === 'inactive') return;
    slot.elapsedSec = 0;
  }

  /**
   * Transitions an `active_to_passive_rest` gimmick into `'resting'`:
   * visible and player-grabbable, with `canEmitStimulus(id) === false` so dinos NEVER loop!
   */
  public enterRest(id: GimmickId, opts?: { allowAutonomousTrigger?: boolean }): void {
    const slot = this.slots[id];
    if (slot.phase === 'inactive') return;
    const spec = GIMMICK_CATALOG[id];
    slot.phase = 'resting';
    slot.elapsedSec = 0;
    if (spec.policy.kind === 'active_to_passive_rest') {
      slot.ttlSec = spec.policy.restTtlSec ?? 0;
      const maxAuto = spec.policy.maxAutonomousRestTriggers ?? 0;
      slot.autonomousRestTriggersRemaining = opts?.allowAutonomousTrigger && maxAuto > 0 ? maxAuto : 0;
    } else {
      slot.ttlSec = 0;
      slot.autonomousRestTriggersRemaining = 0;
    }
  }

  /**
   * Consumes one autonomous Playdate floor trigger (e.g. Rex + Buddy tug once after player drop).
   * Guaranteed to return `true` at most `maxAutonomousRestTriggers` times and never self-rearms!
   */
  public tryConsumeAutonomousRestTrigger(id: GimmickId): boolean {
    const slot = this.slots[id];
    if (slot.phase !== 'resting' || slot.autonomousRestTriggersRemaining <= 0) {
      return false;
    }
    slot.autonomousRestTriggersRemaining -= 1;
    return true;
  }

  /**
   * Records `count` completed uses on a `consumable` gimmick.
   * Automatically dismisses & tears down when remaining uses reach 0.
   * Returns `true` if the gimmick was fully consumed and dismissed.
   */
  public recordUse(id: GimmickId, ctx: GimmickTransitionContext, count = 1): boolean {
    const slot = this.slots[id];
    if (slot.phase === 'inactive') return false;
    const spec = GIMMICK_CATALOG[id];
    if (spec.policy.kind !== 'consumable') return false;
    slot.remainingUses = Math.max(0, slot.remainingUses - Math.max(1, count));
    if (slot.remainingUses <= 0) {
      this.dismiss(id, 'consumed', ctx);
      return true;
    }
    return false;
  }

  /**
   * Single central lifecycle transition hook replacing all 14 scattered cleanup blocks in `main.ts`.
   */
  public transition(trigger: LifecycleTrigger, ctx: GimmickTransitionContext): void {
    if (
      trigger === 'bedtime' ||
      trigger === 'profile_reset' ||
      trigger === 'egg_reset' ||
      trigger === 'session_change'
    ) {
      this.activeToolId = 'hand';
      for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
        this.dismiss(ALL_GIMMICK_IDS[i], trigger, ctx);
      }
      return;
    }

    if (trigger === 'species_switch') {
      // Single-mode species switch (or switching to an unhatched egg): full clean slate!
      this.activeToolId = 'hand';
      for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
        this.dismiss(ALL_GIMMICK_IDS[i], trigger, ctx);
      }
      return;
    }

    if (trigger === 'playdate_focus_switch') {
      // Switching Lead Dino while staying in Playdate: dismiss continuous pointer tools & non-lead species props
      if (this.activeToolId !== 'bubbles') {
        this.activeToolId = 'hand';
      }
      for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
        const id = ALL_GIMMICK_IDS[i];
        const slot = this.slots[id];
        if (slot.phase === 'inactive') continue;
        const spec = GIMMICK_CATALOG[id];
        if (!spec.surviveNeutralHandTool) {
          this.dismiss(id, trigger, ctx);
        } else if (spec.speciesOwner !== 'all' && spec.speciesOwner !== ctx.leadSpeciesId) {
          this.dismiss(id, trigger, ctx);
        }
      }
      return;
    }

    if (trigger === 'playdate_member_removed' || trigger === 'playdate_solo_exit') {
      for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
        const id = ALL_GIMMICK_IDS[i];
        const slot = this.slots[id];
        if (slot.phase === 'inactive') continue;
        const spec = GIMMICK_CATALOG[id];
        // Dismiss any Playdate-only gimmick (e.g. Band Jam!) immediately when dropping below 2 dinos
        if (spec.requiresPlaydate && !ctx.isPlaydateActive) {
          this.dismiss(id, trigger, ctx);
          continue;
        }
        // Dismiss any species-exclusive gimmick whose owner just left the room
        if (
          spec.speciesOwner !== 'all' &&
          (spec.speciesOwner === ctx.removedSpeciesId || !ctx.activeSpeciesIds.includes(spec.speciesOwner))
        ) {
          this.dismiss(id, 'owner_departed', ctx);
        }
      }
    }
  }

  /**
   * Idempotent teardown for a single gimmick:
   * - Clears slot phase/timers
   * - Invokes `adapter.teardown[id]` + `adapter.clearHeldInputIfMatches`
   * - Clears matching `PetBrain` stimuli & states across EVERY active companion!
   */
  public dismiss(id: GimmickId, reason: DismissReason, ctx: GimmickTransitionContext): void {
    const slot = this.slots[id];
    const wasActive = slot.phase !== 'inactive';
    const anyBrainInGimmick = this.anyBrainInGimmickStates(id, ctx.activeBrains);

    slot.phase = 'inactive';
    slot.elapsedSec = 0;
    slot.ttlSec = 0;
    slot.remainingUses = 0;
    slot.autonomousRestTriggersRemaining = 0;

    // Always clear brain states on hard global resets even if slot was already inactive
    const isHardGlobalReset =
      reason === 'bedtime' ||
      reason === 'profile_reset' ||
      reason === 'egg_reset' ||
      reason === 'session_change' ||
      reason === 'species_switch';

    if (!wasActive && !anyBrainInGimmick && !isHardGlobalReset) {
      return;
    }

    if (wasActive || isHardGlobalReset) {
      this.adapter.clearHeldInputIfMatches?.(id);
      this.adapter.teardown[id](reason);
    }

    for (let i = 0; i < ctx.activeBrains.length; i++) {
      ctx.activeBrains[i].clearGimmick(id);
    }
  }

  /**
   * Zero-GC per-frame tick: checks live sim auto-rest & emptiness probes, advances
   * TTLs/rest timers, and enforces Playdate/owner invariants.
   */
  public step(dt: number, ctx: GimmickTransitionContext): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.1, dt) : 0;

    for (let i = 0; i < ALL_GIMMICK_IDS.length; i++) {
      const id = ALL_GIMMICK_IDS[i];
      const slot = this.slots[id];
      if (slot.phase === 'inactive') continue;

      const spec = GIMMICK_CATALOG[id];

      // Continuous safety guard: auto-dismiss Playdate-only gimmicks if room dropped to <= 1 dino
      if (spec.requiresPlaydate && !ctx.isPlaydateActive) {
        this.dismiss(id, 'playdate_solo_exit', ctx);
        continue;
      }
      // Continuous safety guard: auto-dismiss species-owned gimmick if owner is no longer active
      if (spec.speciesOwner !== 'all' && !ctx.activeSpeciesIds.includes(spec.speciesOwner)) {
        this.dismiss(id, 'owner_departed', ctx);
        continue;
      }

      // Live sim auto-rest transition (e.g. Melon Bowling once 0 pins remain standing)
      if (
        slot.phase === 'active' &&
        spec.policy.kind === 'active_to_passive_rest' &&
        this.adapter.shouldEnterRest?.(id)
      ) {
        this.enterRest(id);
      }

      // Live sim emptiness/completion dismissal (e.g. 0 bubbles & wand not held, or Band Jam finished)
      if (this.adapter.isSimDepleted?.(id)) {
        this.dismiss(id, 'expired', ctx);
        continue;
      }

      // Advance active / idle / resting TTLs (never expire a prop currently held in player's hand!)
      if (slot.phase !== 'held' && slot.ttlSec > 0 && safeDt > 0) {
        slot.elapsedSec += safeDt;
        if (slot.elapsedSec >= slot.ttlSec) {
          this.dismiss(id, 'expired', ctx);
        }
      }
    }
  }

  private anyBrainInGimmickStates(id: GimmickId, brains: readonly GimmickBrainTarget[]): boolean {
    const states = GIMMICK_CATALOG[id].brainStates;
    if (states.length === 0) return false;
    for (let i = 0; i < brains.length; i++) {
      if (states.includes(brains[i].state)) return true;
    }
    return false;
  }

  private anyBrainEating(brains: readonly GimmickBrainTarget[]): boolean {
    for (let i = 0; i < brains.length; i++) {
      if (brains[i].state === 'EATING') return true;
    }
    return false;
  }
}
