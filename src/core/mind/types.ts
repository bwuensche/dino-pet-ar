/**
 * Pure-TS Leaf Types for the Autonomous Dino Mind (`src/core/mind/types.ts`).
 *
 * Strictly zero imports from `src/core/brain/*` (leaf dependency of `brain/`),
 * zero Three.js / DOM / WebXR imports (Godot 4 OpenXR portable), and zero-GC
 * pre-allocated state structs.
 */

import type { PetPersonalityQuirk } from '../domain/bondingV3.ts';
import type { MoodScores, ThoughtBubbleKind } from '../domain/petState.ts';
import type { SpeciesId } from '../domain/species.ts';

/** Universal & species-safe clip names referenced by declarative `StoryBeatSpec`s. */
export type MindClipName =
  | 'idle'
  | 'walk'
  | 'run'
  | 'happy_hop'
  | 'pet_purr'
  | 'stalk_crouch'
  | 'pounce'
  | 'trick_rawr'
  | 'trick_spin'
  | 'curious_tilt'
  | 'yawn_stretch'
  | 'happy_dance'
  | 'shy_peek'
  | 'wave_hello'
  | 'silly_wiggle'
  | 'playful_bow'
  | 'tail_chase'
  | 'buddy_boop'
  | 'buddy_cheer'
  | 'startle_giggle'
  | 'cuddle_nuzzle'
  | 'spar_paw'
  | 'spar_boop'
  | 'frill_groom'
  | 'neck_stretch'
  | 'table_peek'
  | 'stomp_dance'
  | 'tower_bash';

export type MindMorphMood = 'neutral' | 'curious' | 'happy' | 'cheeky' | 'fierce' | 'cozy' | 'shy';

export type TimeOfDayPhase = 'morning' | 'afternoon' | 'sunset' | 'night';

export type RoomInterestKind =
  | 'sunbeam'
  | 'furniture_edge'
  | 'hideout'
  | 'high_roost'
  | 'wall_cling'
  | 'nest_pond'
  | 'nest_toadstool'
  | 'nest_cushion'
  | 'idle_ball'
  | 'idle_melon'
  | 'room_mirror'
  | 'room_blocks'
  | 'room_mobile'
  | 'room_toy_basket'
  | 'room_record_player'
  | 'room_pouf'
  | 'room_plant'
  | 'room_star_globe'
  | 'player'
  | 'open_floor';

export interface RoomInterest {
  id: string;
  kind: RoomInterestKind;
  x: number;
  y: number;
  z: number;
  approachX: number;
  approachZ: number;
  label: string;
  salience: number;
  surfaceId: string | null;
  hideoutId: string | null;
  roostId: string | null;
}

export const MAX_ROOM_INTERESTS = 32;

export interface RoomInterestPool {
  readonly items: RoomInterest[];
  count: number;
}

/** Wave 2 Pillar #3 player-presence seam shared by `MindEnvironmentSnapshot` and live bridges. */
export interface PlayerPresenceSignal {
  /** Seconds since the player's last direct tap/throw/pet interaction. */
  playerIdleSec: number;
  /** True when the player walked or repositioned recently. */
  playerMovedRecently: boolean;
  /** True when the player camera/gaze is generally aimed toward this dino. */
  playerLookingAtDino: boolean;
}

/**
 * Lightweight, zero-GC snapshot of room ambience, interactive nest/toy affordances,
 * and player presence fed into `PetBrain` each tick.
 */
export interface MindEnvironmentSnapshot extends PlayerPresenceSignal {
  timeOfDay: TimeOfDayPhase;
  sunbeamActive: boolean;
  sunbeamX: number;
  sunbeamY: number;
  sunbeamZ: number;
  nestPondUnlocked: boolean;
  nestToadstoolUnlocked: boolean;
  idleBallActive: boolean;
  idleBallX: number;
  idleBallY: number;
  idleBallZ: number;
  idleMelonActive: boolean;
  idleMelonX: number;
  idleMelonY: number;
  idleMelonZ: number;
  /** True when the Cycles-baked 3D Living Room diorama is active & visible. */
  livingRoomVisible: boolean;
  /** True when the 4-cube wooden block tower is currently stacked and ready to topple! */
  livingRoomBlocksStacked: boolean;
  /** True when the Vintage Record Player is currently spinning a track. */
  livingRoomRecordPlaying: boolean;
  /** True when the Back-Right Starlight Projector Globe is currently casting constellations. */
  livingRoomStarGlobeOn: boolean;
  /** True when the portable Woven Toy Basket is placed (3D Living Room OR AR/Photo Playroom!). */
  toyBasketPlaced: boolean;
  toyBasketX: number;
  toyBasketY: number;
  toyBasketZ: number;
  /** True when a toy from the basket is already popped out in the play area. */
  toyBasketHasActiveToy: boolean;
}

export function createMindEnvironmentSnapshot(): MindEnvironmentSnapshot {
  return {
    timeOfDay: 'afternoon',
    sunbeamActive: false,
    sunbeamX: 0,
    sunbeamY: 0,
    sunbeamZ: 0,
    nestPondUnlocked: false,
    nestToadstoolUnlocked: false,
    idleBallActive: false,
    idleBallX: 0,
    idleBallY: 0,
    idleBallZ: 0,
    idleMelonActive: false,
    idleMelonX: 0,
    idleMelonY: 0,
    idleMelonZ: 0,
    livingRoomVisible: false,
    livingRoomBlocksStacked: false,
    livingRoomRecordPlaying: false,
    livingRoomStarGlobeOn: false,
    toyBasketPlaced: false,
    toyBasketX: 0,
    toyBasketY: 0,
    toyBasketZ: 0,
    toyBasketHasActiveToy: false,
    playerIdleSec: 0,
    playerMovedRecently: false,
    playerLookingAtDino: false,
  };
}

export function resetMindEnvironmentSnapshot(env: MindEnvironmentSnapshot): void {
  env.timeOfDay = 'afternoon';
  env.sunbeamActive = false;
  env.sunbeamX = 0;
  env.sunbeamY = 0;
  env.sunbeamZ = 0;
  env.nestPondUnlocked = false;
  env.nestToadstoolUnlocked = false;
  env.idleBallActive = false;
  env.idleBallX = 0;
  env.idleBallY = 0;
  env.idleBallZ = 0;
  env.idleMelonActive = false;
  env.idleMelonX = 0;
  env.idleMelonY = 0;
  env.idleMelonZ = 0;
  env.livingRoomVisible = false;
  env.livingRoomBlocksStacked = false;
  env.livingRoomRecordPlaying = false;
  env.livingRoomStarGlobeOn = false;
  env.toyBasketPlaced = false;
  env.toyBasketX = 0;
  env.toyBasketY = 0;
  env.toyBasketZ = 0;
  env.toyBasketHasActiveToy = false;
  env.playerIdleSec = 0;
  env.playerMovedRecently = false;
  env.playerLookingAtDino = false;
}

export type MemoryEventKind =
  | 'activity_done'
  | 'sneeze_pepper'
  | 'was_petted'
  | 'played_fetch'
  | 'buddy_prank'
  | 'visited_interest';

export interface MemoryEntry {
  active: boolean;
  kind: MemoryEventKind;
  tag: string;
  ageSec: number;
}

export const SHORT_TERM_MEMORY_CAPACITY = 12;

export interface ShortTermMemory {
  readonly entries: MemoryEntry[];
  writeCursor: number;
}

export type BeatKind = 'notice' | 'approach' | 'act' | 'cheeky_check' | 'payoff';
export type BeatMoveStyle = 'walk' | 'run' | 'sniff' | 'stalk' | 'zoomie';
export type BeatGazeTarget = 'interest' | 'player' | 'ahead' | 'sky';
export type BeatSparkleStyle = 'none' | 'sparkle' | 'heart' | 'music' | 'dust' | 'question';

export type BeatPropAction =
  | 'none'
  | 'nudge_idle_ball'
  | 'nudge_idle_melon'
  | 'poke_toadstool'
  | 'pond_ripple'
  | 'dust_pounce'
  | 'mirror_admire'
  | 'knock_blocks'
  | 'spin_mobile'
  | 'poke_toy_basket'
  | 'pick_basket_toy'
  | 'nudge_record_player'
  | 'squish_pouf'
  | 'sniff_plant';

export interface StoryBeatSpec {
  readonly kind: BeatKind;
  /** Nominal beat duration in seconds (stationary beats finish here; approach beats hard-cap at `maxDurationSec`). */
  readonly durationSec: number;
  /** Hard upper bound in seconds so no beat can ever hang or deadlock. */
  readonly maxDurationSec: number;
  readonly clip: MindClipName;
  readonly clipBySpecies?: Partial<Record<SpeciesId, MindClipName>>;
  readonly morph: MindMorphMood;
  readonly gaze: BeatGazeTarget;
  readonly moveStyle?: BeatMoveStyle;
  readonly stopDistM?: number;
  readonly thoughtBubble?: ThoughtBubbleKind | null;
  readonly chirpEnergy?: number;
  readonly propAction?: BeatPropAction;
  readonly propTriggerFrac?: number;
  readonly sparkle?: BeatSparkleStyle;
}

export type ActivityCategory = 'explore' | 'mischief' | 'cozy' | 'invite' | 'species_signature';

export type ActivityId =
  | 'inspect_furniture_edge'
  | 'sunbeam_bask'
  | 'shadow_roar_bravado'
  | 'cheeky_player_peek'
  | 'nest_curious_sniff'
  | 'sky_scout_chirp'
  | 'dust_mote_stalk'
  | 'ball_nudge_invite'
  | 'melon_nudge_invite'
  | 'toadstool_cheeky_poke'
  | 'pond_reflection_peek'
  | 'trike_floor_paw_dare'
  | 'brachio_sky_sway'
  | 'ptero_shiny_inspect'
  | 'couch_edge_play_bow'
  | 'mirror_self_discovery'
  | 'blocks_cheeky_topple'
  | 'mobile_chime_play'
  | 'basket_bubble_raid'
  | 'basket_toy_pick'
  | 'record_player_boogie'
  | 'pouf_squish_bounce'
  | 'plant_leaf_tickle'
  | 'star_globe_wonder'
  | 'story_contagion_join'
  | 'story_ambush_seeker'
  | 'story_sky_tease_flyer'
  | 'story_sky_tease_ground'
  | 'story_look_scout'
  | 'story_look_buddy'
  | 'story_roar_instigator'
  | 'story_roar_responder'
  | 'story_pet_me_too'
  | 'story_buddy_check_in';

export interface MindScoreInput {
  readonly speciesId: SpeciesId;
  readonly moods: MoodScores;
  readonly bondLevel: number;
  readonly quirk: PetPersonalityQuirk | null;
  /** Live energy rhythm `[0..1]`: high favors mischief/play, low favors cozy/explore. */
  readonly energyRhythm: number;
  readonly timeOfDay: TimeOfDayPhase;
  readonly playerIdleSec: number;
  readonly playerDistM: number;
  readonly isFlying: boolean;
  readonly onElevatedSurface: boolean;
  readonly interest: RoomInterest | null;
  readonly interestDistM: number;
  readonly memory: ShortTermMemory;
}

export interface ActivitySpec {
  readonly id: ActivityId;
  readonly label: string;
  readonly category: ActivityCategory;
  readonly allowedSpecies?: readonly SpeciesId[];
  readonly requiresGround?: boolean;
  readonly livingRoomOnly?: boolean;
  readonly requiredInterest: RoomInterestKind | null;
  readonly minBondLevel?: number;
  readonly energyDelta: number;
  readonly cooldownSec: number;
  readonly beats: readonly StoryBeatSpec[];
  readonly score: (input: MindScoreInput) => number;
}

export interface MindScoreCandidate {
  activityId: ActivityId | null;
  interestLabel: string;
  score: number;
}

export interface MindDecisionTrace {
  chosenId: ActivityId | null;
  chosenLabel: string;
  chosenScore: number;
  reason: string;
  beatIndex: number;
  beatCount: number;
  beatKind: BeatKind | null;
  readonly topCandidates: MindScoreCandidate[];
  candidateCount: number;
}

export interface BeatRunnerState {
  active: boolean;
  activity: ActivitySpec | null;
  beatIndex: number;
  beatElapsedSec: number;
  totalElapsedSec: number;
  propActionFired: boolean;
  targetX: number;
  targetY: number;
  targetZ: number;
  approachX: number;
  approachZ: number;
  interestId: string;
  interestKind: RoomInterestKind;
  interestLabel: string;
}

export interface BeatStepOutput {
  status: 'idle' | 'running' | 'completed' | 'aborted';
  beatChanged: boolean;
  beatKind: BeatKind;
  clip: MindClipName;
  morph: MindMorphMood;
  gaze: BeatGazeTarget;
  needMove: boolean;
  moveStyle: BeatMoveStyle;
  stopDistM: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  approachX: number;
  approachZ: number;
  thoughtBubble: ThoughtBubbleKind | null;
  emitChirpEnergy: number;
  emitPropAction: BeatPropAction;
  emitSparkle: BeatSparkleStyle;
}

export interface ActivityCooldownSlot {
  id: ActivityId;
  remainingSec: number;
}

export interface ContagionSignal {
  readonly kind: RoomInterestKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MindRuntimeState {
  readonly memory: ShortTermMemory;
  readonly interestPool: RoomInterestPool;
  readonly runner: BeatRunnerState;
  readonly stepOut: BeatStepOutput;
  readonly trace: MindDecisionTrace;
  readonly env: MindEnvironmentSnapshot;
  readonly cooldowns: ActivityCooldownSlot[];
  /** Natural calm-to-playful pacing `[0..1]` so watching dinos feels rhythmic, never jittery. */
  energyRhythm: number;
  /** Brief pause between consecutive autonomous mind activities (seconds). */
  deliberationCooldownSec: number;
  /** Cached active beat morph for zero-GC snapshot reads. */
  activeMorph: MindMorphMood | null;
  /** Cached active beat thought bubble (if beat explicitly requests one). */
  activeThought: ThoughtBubbleKind | null;
  /** Cached active beat clip. */
  activeClip: MindClipName;
  /** Cached gaze target kind for lookAt resolution. */
  activeGaze: BeatGazeTarget;
  /** World point of the interest being observed/approached. */
  readonly focusPoint: { x: number; y: number; z: number };
  /** Tracks last player pos for lightweight `playerMovedRecently` / `playerIdleSec` inference. */
  lastPlayerX: number;
  lastPlayerZ: number;
  hasLastPlayerPos: boolean;
  inferredPlayerIdleSec: number;
  /** Short-term comedic memory: brief suspicious sniff pause before biting a 2nd Spicy Pepper! */
  pepperCautionTreatId: number | null;
  pepperCautionTimer: number;
  /** Active contagion ping published when a dino starts a salient notice/act beat (used in Phase 3!). */
  contagionActive: boolean;
  contagionKind: RoomInterestKind;
  contagionLabel: string;
  readonly contagionPos: { x: number; y: number; z: number };
}
