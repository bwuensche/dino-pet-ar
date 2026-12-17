import { clampLightDirection, type EstimatedRoomLighting } from '../spatial/lightEstimation.ts';
import {
  BLOCK_TOWER_HALF_WIDTH,
  BLOCK_TOWER_HEIGHT,
  BLOCK_TOWER_RESTACK_CLEAR_RADIUS,
  BLOCK_TOWER_WORLD_X,
  BLOCK_TOWER_WORLD_Z,
  createBlockTowerHitResult,
  createBlockTowerSlots,
  isBlockTowerSpotClearOfDino,
  launchBlockTowerSlots,
  nudgeTumbledBlocksFromDino,
  resetStackedBlocks,
  snapshotBlocksForRestack,
  stepTumbledBlocksPhysics,
  testDinoStackedBlockTowerHit,
  testSphereStackedBlockTowerHit,
  type BlockScatterPose,
  type BlockTowerHitResult,
  type BlockTowerState,
} from './blockTowerPhysics.ts';
import type { SpeciesId } from '../domain/species.ts';

export {
  BLOCK_TOWER_HALF_WIDTH,
  BLOCK_TOWER_HEIGHT,
  BLOCK_TOWER_RESTACK_CLEAR_RADIUS,
  BLOCK_TOWER_WORLD_X,
  BLOCK_TOWER_WORLD_Z,
  createBlockTowerHitResult,
  isBlockTowerSpotClearOfDino,
  testDinoStackedBlockTowerHit,
  testSphereStackedBlockTowerHit,
  type BlockScatterPose,
  type BlockTowerHitResult,
  type BlockTowerState,
};

/**
 * Pure TypeScript 3D Living Room Time-of-Day & Interactive Easter Eggs Controller.
 * Zero Three.js or DOM imports so it stays 100% Vitest-testable and Godot-portable.
 */

export type RoomTimeOfDay = 'morning' | 'golden' | 'cozy_night';

export const ROOM_TIME_OF_DAY_ORDER: readonly RoomTimeOfDay[] = ['morning', 'golden', 'cozy_night'] as const;

/**
 * Fixed world-space bounds & orthographic shadow frustum for the 3D Living Room diorama (`living_room.glb`).
 * Covers all 8 corners of `[-2.38, +2.38] × [0.00, 2.45] × [-2.38, +2.38]` across every Time-of-Day sun
 * angle so moving dinos never shift/resize the shadow map or clip frustum edges across the static walls.
 */
export const LIVING_ROOM_SHADOW_BOUNDS = {
  minX: -2.38,
  maxX: 2.38,
  minY: 0.0,
  maxY: 2.45,
  minZ: -2.38,
  maxZ: 2.38,
  centerX: 0.0,
  centerY: 1.2,
  centerZ: 0.0,
  halfExtent: 3.35,
} as const;

export interface RoomTimeOfDayMeta {
  id: RoomTimeOfDay;
  emoji: string;
  label: string;
  toastText: string;
  toastIconText: string;
}

export const ROOM_TIME_OF_DAY_META: Record<RoomTimeOfDay, RoomTimeOfDayMeta> = {
  morning: {
    id: 'morning',
    emoji: '☀️',
    label: 'Morning Sun',
    toastText: '☀️ Sunny Morning in the living room!',
    toastIconText: '☀️ 🏠',
  },
  golden: {
    id: 'golden',
    emoji: '🌅',
    label: 'Golden Hour',
    toastText: '🌅 Warm Golden Hour sunset glow!',
    toastIconText: '🌅 🏠',
  },
  cozy_night: {
    id: 'cozy_night',
    emoji: '🌙',
    label: 'Cozy Night',
    toastText: '🌙 Starry Cozy Night — tap the lamp or nest!',
    toastIconText: '🌙 ✨ 🏠',
  },
};

export interface LivingRoomAtmosphere {
  timeOfDay: RoomTimeOfDay;
  lighting: EstimatedRoomLighting;
  /** Backdrop color outside the cutaway diorama shell (0xRRGGBB). */
  bgColorHex: number;
  /** PMREM room reflection strength multiplier. */
  envIntensity: number;
  /** Window sky zenith color (0xRRGGBB). */
  skyTopHex: number;
  /** Window sky horizon glow color (0xRRGGBB). */
  skyHorizonHex: number;
  /** Window distant meadow/hills silhouette tint (0xRRGGBB). */
  skyHillsHex: number;
  /** Sun or crescent moon disc color (0xRRGGBB). */
  celestialHex: number;
  /** Vertical normalized height [0..1] of the sun/moon in the window pane. */
  celestialElevation: number;
  /** 0 = sun, 1 = crescent moon & twinkling stars. */
  nightFactor: number;
  /** Volumetric window sunbeam/moonbeam intensity [0..1]. */
  sunbeamOpacity: number;
  /** Volumetric sunbeam tint (0xRRGGBB). */
  sunbeamHex: number;
  /** Warm floor-lamp & fairy-light glow factor [0..1]. */
  lampGlow: number;
  /** Fairy string-light twinkle intensity [0..1]. */
  fairyGlow: number;
  /** Floating sunlit dust-mote visibility [0..1]. */
  dustOpacity: number;
  /** Warmth of the floor lamp point light (intensity in Three.js units). */
  lampPointIntensity: number;
}

export type LivingRoomHotspotKind =
  | 'lamp'
  | 'window'
  | 'plant'
  | 'cushion'
  | 'portrait_frame'
  | 'toy_basket'
  | 'wall_clock'
  | 'record_player'
  | 'star_globe'
  | 'window_bench'
  | 'corkboard'
  | 'floor_pouf'
  | 'floor_mirror'
  | 'block_tower'
  | 'wind_mobile';

export type RecordTrackId = 'off' | 'sunny_bossa' | 'dino_ragtime' | 'cozy_lullaby';

export const RECORD_TRACK_ORDER: readonly RecordTrackId[] = [
  'off',
  'sunny_bossa',
  'dino_ragtime',
  'cozy_lullaby',
] as const;

export interface RecordTrackMeta {
  id: RecordTrackId;
  emoji: string;
  label: string;
  bpm: number;
  vibe: 'off' | 'dance' | 'lullaby';
  toastText: string;
  toastIconText: string;
}

export const RECORD_TRACK_META: Record<RecordTrackId, RecordTrackMeta> = {
  off: {
    id: 'off',
    emoji: '🔇',
    label: 'Off',
    bpm: 0,
    vibe: 'off',
    toastText: '🎵 Record player paused',
    toastIconText: '🎵 ⏸️',
  },
  sunny_bossa: {
    id: 'sunny_bossa',
    emoji: '🎵',
    label: 'Sunny Marimba',
    bpm: 108,
    vibe: 'dance',
    toastText: '🎵 Spinning "Sunny Marimba" — dance time!',
    toastIconText: '🎵 💃 ✨',
  },
  dino_ragtime: {
    id: 'dino_ragtime',
    emoji: '🎶',
    label: 'Dino Ragtime',
    bpm: 124,
    vibe: 'dance',
    toastText: '🎶 Spinning "Dino Ragtime" — stomp & boogie!',
    toastIconText: '🎶 🦖 💃',
  },
  cozy_lullaby: {
    id: 'cozy_lullaby',
    emoji: '🌙',
    label: 'Starlight Lullaby',
    bpm: 78,
    vibe: 'lullaby',
    toastText: '🌙 Spinning "Starlight Lullaby" — cozy snooze vibes!',
    toastIconText: '🎵 🌙 💤',
  },
};

export interface RecordBeatNote {
  readonly instrument: 'marimba' | 'kalimba' | 'celesta' | 'harp';
  readonly freqHz: number;
  readonly duration: number;
  readonly gain: number;
}

const EMPTY_NOTES: readonly RecordBeatNote[] = [];

// Cozy 16-step eighth-note storybook patterns (C major / G pentatonic, zero GC pre-allocated!)
const SUNNY_BOSSA_STEPS: readonly (readonly RecordBeatNote[])[] = [
  [
    { instrument: 'marimba', freqHz: 523.25, duration: 0.24, gain: 0.068 },
    { instrument: 'harp', freqHz: 261.63, duration: 0.36, gain: 0.052 },
  ],
  EMPTY_NOTES,
  [{ instrument: 'marimba', freqHz: 659.25, duration: 0.22, gain: 0.06 }],
  [{ instrument: 'kalimba', freqHz: 783.99, duration: 0.2, gain: 0.048 }],
  [
    { instrument: 'marimba', freqHz: 587.33, duration: 0.24, gain: 0.064 },
    { instrument: 'harp', freqHz: 293.66, duration: 0.34, gain: 0.048 },
  ],
  EMPTY_NOTES,
  [{ instrument: 'marimba', freqHz: 659.25, duration: 0.22, gain: 0.058 }],
  [{ instrument: 'celesta', freqHz: 1046.5, duration: 0.26, gain: 0.034 }],
  [
    { instrument: 'marimba', freqHz: 698.46, duration: 0.24, gain: 0.065 },
    { instrument: 'harp', freqHz: 349.23, duration: 0.36, gain: 0.052 },
  ],
  EMPTY_NOTES,
  [{ instrument: 'marimba', freqHz: 880.0, duration: 0.22, gain: 0.06 }],
  [{ instrument: 'kalimba', freqHz: 783.99, duration: 0.22, gain: 0.048 }],
  [
    { instrument: 'marimba', freqHz: 783.99, duration: 0.26, gain: 0.064 },
    { instrument: 'harp', freqHz: 392.0, duration: 0.36, gain: 0.05 },
  ],
  EMPTY_NOTES,
  [{ instrument: 'marimba', freqHz: 659.25, duration: 0.22, gain: 0.058 }],
  [{ instrument: 'celesta', freqHz: 1174.66, duration: 0.28, gain: 0.032 }],
];

const DINO_RAGTIME_STEPS: readonly (readonly RecordBeatNote[])[] = [
  [
    { instrument: 'marimba', freqHz: 523.25, duration: 0.18, gain: 0.072 },
    { instrument: 'harp', freqHz: 261.63, duration: 0.24, gain: 0.056 },
  ],
  [{ instrument: 'marimba', freqHz: 659.25, duration: 0.16, gain: 0.052 }],
  [{ instrument: 'marimba', freqHz: 783.99, duration: 0.18, gain: 0.066 }],
  [{ instrument: 'celesta', freqHz: 1046.5, duration: 0.2, gain: 0.038 }],
  [
    { instrument: 'marimba', freqHz: 880.0, duration: 0.18, gain: 0.068 },
    { instrument: 'harp', freqHz: 349.23, duration: 0.26, gain: 0.054 },
  ],
  [{ instrument: 'marimba', freqHz: 783.99, duration: 0.16, gain: 0.054 }],
  [{ instrument: 'marimba', freqHz: 659.25, duration: 0.18, gain: 0.062 }],
  EMPTY_NOTES,
  [
    { instrument: 'marimba', freqHz: 587.33, duration: 0.18, gain: 0.068 },
    { instrument: 'harp', freqHz: 293.66, duration: 0.26, gain: 0.054 },
  ],
  [{ instrument: 'marimba', freqHz: 659.25, duration: 0.16, gain: 0.052 }],
  [{ instrument: 'marimba', freqHz: 783.99, duration: 0.18, gain: 0.064 }],
  [{ instrument: 'kalimba', freqHz: 1174.66, duration: 0.2, gain: 0.044 }],
  [
    { instrument: 'marimba', freqHz: 783.99, duration: 0.2, gain: 0.07 },
    { instrument: 'harp', freqHz: 392.0, duration: 0.28, gain: 0.056 },
  ],
  [{ instrument: 'celesta', freqHz: 987.77, duration: 0.18, gain: 0.038 }],
  [{ instrument: 'marimba', freqHz: 1046.5, duration: 0.24, gain: 0.068 }],
  EMPTY_NOTES,
];

const COZY_LULLABY_STEPS: readonly (readonly RecordBeatNote[])[] = [
  [
    { instrument: 'kalimba', freqHz: 523.25, duration: 0.52, gain: 0.058 },
    { instrument: 'harp', freqHz: 261.63, duration: 0.65, gain: 0.042 },
  ],
  EMPTY_NOTES,
  [{ instrument: 'celesta', freqHz: 659.25, duration: 0.48, gain: 0.036 }],
  EMPTY_NOTES,
  [{ instrument: 'kalimba', freqHz: 783.99, duration: 0.52, gain: 0.054 }],
  EMPTY_NOTES,
  [{ instrument: 'celesta', freqHz: 659.25, duration: 0.46, gain: 0.034 }],
  EMPTY_NOTES,
  [
    { instrument: 'kalimba', freqHz: 698.46, duration: 0.52, gain: 0.056 },
    { instrument: 'harp', freqHz: 349.23, duration: 0.65, gain: 0.042 },
  ],
  EMPTY_NOTES,
  [{ instrument: 'celesta', freqHz: 587.33, duration: 0.48, gain: 0.036 }],
  EMPTY_NOTES,
  [
    { instrument: 'kalimba', freqHz: 523.25, duration: 0.56, gain: 0.054 },
    { instrument: 'harp', freqHz: 392.0, duration: 0.65, gain: 0.04 },
  ],
  EMPTY_NOTES,
  [{ instrument: 'celesta', freqHz: 1046.5, duration: 0.58, gain: 0.03 }],
  EMPTY_NOTES,
];

const WINTER_BELL_ACCENT: RecordBeatNote = {
  instrument: 'celesta',
  freqHz: 1567.98,
  duration: 0.34,
  gain: 0.028,
};

export function getNextRecordTrack(current: RecordTrackId): RecordTrackId {
  const idx = RECORD_TRACK_ORDER.indexOf(current);
  return RECORD_TRACK_ORDER[(idx + 1) % RECORD_TRACK_ORDER.length];
}

export function getRecordStepNotes(
  track: RecordTrackId,
  stepIndex: number,
  winter: boolean,
): readonly RecordBeatNote[] {
  if (track === 'off') return EMPTY_NOTES;
  const idx = ((stepIndex % 16) + 16) % 16;
  const base =
    track === 'sunny_bossa'
      ? SUNNY_BOSSA_STEPS[idx]
      : track === 'dino_ragtime'
        ? DINO_RAGTIME_STEPS[idx]
        : COZY_LULLABY_STEPS[idx];
  if (winter && (idx === 0 || idx === 8)) {
    return [...base, WINTER_BELL_ACCENT];
  }
  return base;
}

export interface LivingRoomTapContext {
  nowSec: number;
  winter: boolean;
  /** When true, tapping a stacked block tower wobbles it & invites a dino to bash it instead of instant collapse. */
  inviteDinoToTopple?: boolean;
}

export type LivingRoomInteractionOutcome =
  | { type: 'lamp_toggled'; lampOn: boolean; suggestCozySleep: boolean }
  | { type: 'window_breeze'; winter: boolean }
  | { type: 'plant_rustle' }
  | { type: 'cushion_squish'; side: 'left' | 'right' }
  | { type: 'portrait_sparkle'; side: 'left' | 'right' }
  | { type: 'basket_rustle' }
  | { type: 'clock_cycle_time'; nextTimeOfDay: RoomTimeOfDay }
  | {
      type: 'record_player_cycled';
      track: RecordTrackId;
      playing: boolean;
      vibe: 'off' | 'dance' | 'lullaby';
    }
  | { type: 'star_globe_toggled'; projectorOn: boolean }
  | { type: 'window_bench_hop' }
  | { type: 'corkboard_chime' }
  | { type: 'floor_pouf_squish' }
  | { type: 'mirror_shimmer' }
  | { type: 'blocks_wobble_invite' }
  | { type: 'blocks_knocked' }
  | { type: 'blocks_restacked' }
  | { type: 'mobile_spun' };

/**
 * Resolves the initial 3D Living Room Time-of-Day, honoring `?timeOfDay=morning|golden|cozy_night`
 * (or short aliases `sunset` / `night`) for deterministic QA & previews, defaulting to `'morning'`.
 */
export function resolveInitialTimeOfDay(search = ''): RoomTimeOfDay {
  if (search) {
    const cleaned = search.startsWith('?') ? search.slice(1) : search;
    for (const pair of cleaned.split('&')) {
      const [rawK, rawV = ''] = pair.split('=');
      if (rawK === 'timeOfDay' || rawK === 'tod') {
        const v = decodeURIComponent(rawV).trim().toLowerCase();
        if (v === 'morning' || v === 'day' || v === 'sun') return 'morning';
        if (v === 'golden' || v === 'sunset' || v === 'evening') return 'golden';
        if (v === 'cozy_night' || v === 'night' || v === 'moon') return 'cozy_night';
      }
    }
  }
  return 'morning';
}

export function getNextTimeOfDay(current: RoomTimeOfDay): RoomTimeOfDay {
  const idx = ROOM_TIME_OF_DAY_ORDER.indexOf(current);
  return ROOM_TIME_OF_DAY_ORDER[(idx + 1) % ROOM_TIME_OF_DAY_ORDER.length];
}

/**
 * Computes physically harmonized directional shadows, skylight, sunbeams, and cozy lamp warmth
 * for the 3D Living Room across Morning, Golden Hour, and Cozy Night (with Winter adjustments).
 */
export function getLivingRoomAtmosphere(
  timeOfDay: RoomTimeOfDay,
  lampOn: boolean,
  winter: boolean,
): LivingRoomAtmosphere {
  if (timeOfDay === 'golden') {
    const dir = clampLightDirection(-0.82, 0.56, 0.24);
    const lampBoost = lampOn ? 1.0 : 0.0;
    return {
      timeOfDay,
      lighting: {
        source: 'default_mock_room',
        dirX: dir.x,
        dirY: dir.y,
        dirZ: dir.z,
        keyHex: 0xffc88a,
        keyIntensity: 1.72 + lampBoost * 0.08,
        hemiSkyHex: 0xffe0c4,
        hemiGroundHex: 0x7b5d4e,
        hemiIntensity: 0.78 + lampBoost * 0.08,
        exposure: 1.06,
        warmth: 0.68,
        shadowStrength: 0.42,
        shadowSoftness: 2.8,
        shadowTintHex: 0x261a2e,
        directness: 0.74,
      },
      bgColorHex: 0xd9c2b2,
      envIntensity: 0.44,
      skyTopHex: 0x7b8ec4,
      skyHorizonHex: 0xffb372,
      skyHillsHex: winter ? 0x9aa4be : 0x5c7560,
      celestialHex: 0xffdf96,
      celestialElevation: 0.34,
      nightFactor: 0.0,
      sunbeamOpacity: 0.13,
      sunbeamHex: 0xffc670,
      lampGlow: lampOn ? 0.82 : 0.0,
      fairyGlow: lampOn ? (winter ? 0.9 : 0.68) : winter ? 0.35 : 0.12,
      dustOpacity: 0.54,
      lampPointIntensity: lampOn ? 1.55 : 0.0,
    };
  }

  if (timeOfDay === 'cozy_night') {
    const dir = clampLightDirection(-0.68, 0.66, 0.34);
    return {
      timeOfDay,
      lighting: {
        source: 'default_mock_room',
        dirX: dir.x,
        dirY: dir.y,
        dirZ: dir.z,
        keyHex: lampOn ? 0xc4d4ff : 0x99b8f8,
        keyIntensity: lampOn ? 0.68 : 0.52,
        hemiSkyHex: lampOn ? 0x5c6ea4 : 0x3b4e82,
        hemiGroundHex: lampOn ? 0x6b4b32 : 0x262e46,
        hemiIntensity: lampOn ? 0.58 : 0.44,
        exposure: lampOn ? 1.0 : 0.93,
        warmth: lampOn ? 0.25 : -0.58,
        shadowStrength: 0.3,
        shadowSoftness: 3.6,
        shadowTintHex: 0x0b1024,
        directness: 0.44,
      },
      bgColorHex: 0x161d32,
      envIntensity: lampOn ? 0.24 : 0.18,
      skyTopHex: 0x0d152e,
      skyHorizonHex: 0x273c6a,
      skyHillsHex: winter ? 0x3f506e : 0x192738,
      celestialHex: 0xfff6d6,
      celestialElevation: 0.72,
      nightFactor: 1.0,
      sunbeamOpacity: 0.065,
      sunbeamHex: 0xa8caff,
      lampGlow: lampOn ? 1.0 : 0.0,
      fairyGlow: lampOn ? 1.0 : winter ? 0.55 : 0.35,
      dustOpacity: lampOn ? 0.36 : 0.2,
      lampPointIntensity: lampOn ? 2.85 : 0.0,
    };
  }

  // Default: 'morning' — bright, airy Pixar storybook sunlight pouring through the left window!
  const dir = clampLightDirection(-0.72, 0.63, 0.29);
  return {
    timeOfDay: 'morning',
    lighting: {
      source: 'default_mock_room',
      dirX: dir.x,
      dirY: dir.y,
      dirZ: dir.z,
      keyHex: winter ? 0xf6f6ff : 0xfff4df,
      keyIntensity: 1.85,
      hemiSkyHex: winter ? 0xf0f6ff : 0xfffaf0,
      hemiGroundHex: 0x8d8274,
      hemiIntensity: 0.88,
      exposure: 1.08,
      warmth: winter ? -0.04 : 0.16,
      shadowStrength: 0.42,
      shadowSoftness: 2.3,
      shadowTintHex: 0x161c2a,
      directness: 0.68,
    },
    bgColorHex: winter ? 0xd2e1eb : 0xdbe8e6,
    envIntensity: 0.5,
    skyTopHex: winter ? 0x7cb2dc : 0x6cb8eb,
    skyHorizonHex: winter ? 0xe4f0f8 : 0xeaf6fb,
    skyHillsHex: winter ? 0xc8d9e8 : 0x7eb078,
    celestialHex: 0xfff9dd,
    celestialElevation: 0.68,
    nightFactor: 0.0,
    sunbeamOpacity: winter ? 0.08 : 0.1,
    sunbeamHex: winter ? 0xedf6ff : 0xfff2c8,
    lampGlow: lampOn ? 0.22 : 0.0,
    fairyGlow: winter ? 0.48 : 0.0,
    dustOpacity: 0.42,
    lampPointIntensity: lampOn ? 0.35 : 0.0,
  };
}

/**
 * Zero-GC pure-TS state machine for 3D Living Room Time-of-Day & tactile Easter Egg animations.
 */
export class LivingRoomController {
  public timeOfDay: RoomTimeOfDay;
  public lampOn = true;
  public recordTrack: RecordTrackId = 'off';
  public starProjectorOn = false;

  // Interactive spring animation timers (seconds remaining, >= 0)
  public lampClickTimer = 0;
  public breezeTimer = 0;
  public plantRustleTimer = 0;
  public pillowBounceTimerL = 0;
  public pillowBounceTimerR = 0;
  public frameSparkleTimerL = 0;
  public frameSparkleTimerR = 0;
  public basketWiggleTimer = 0;
  public clockChimeTimer = 0;
  public clockBirdieTimer = 0;
  public recordTapTimer = 0;
  public starGlobeTapTimer = 0;
  public windowBenchBounceTimer = 0;
  public corkboardWiggleTimer = 0;
  public floorPoufSquishTimer = 0;
  public mirrorShimmerTimer = 0;
  public mobileTiltTimer = 0;

  // Smooth visual blend scalars & continuous mechanical angles
  public lampGlow01 = 0.22;
  public nightFactor01 = 0;
  public recordDiscAngle = 0;
  public recordArm01 = 0;
  public starProjectorGlow01 = 0;
  public starGlobeAngle = 0;
  public mobileSpinAngle = 0;
  public mobileSpinVel = 0;
  public mobileTiltPhase = 0;

  // Knock-down wooden block tower pure-TS multi-bounce physics state (4 pre-allocated slots, zero GC)
  public blockTowerState: BlockTowerState = 'stacked';
  public blockTowerTimer = 0;
  public blockWobbleTimer = 0;
  public blockKickSoundCooldown = 0;
  public readonly blockScatter: readonly BlockScatterPose[] = createBlockTowerSlots();
  private autoRecordToggle = 0;

  // Record player acoustic beat scheduler
  private recordStepAccumSec = 0;
  private recordStepIndex = 0;
  private recordNoteVisualTimer = 0;

  private readonly lastTriggerSec: Record<string, number> = {};

  constructor(initialTimeOfDay: RoomTimeOfDay = 'morning') {
    this.timeOfDay = initialTimeOfDay;
    this.nightFactor01 = initialTimeOfDay === 'cozy_night' ? 1 : 0;
    this.lampGlow01 = initialTimeOfDay === 'cozy_night' ? 1 : initialTimeOfDay === 'golden' ? 0.78 : 0.22;
  }

  public setTimeOfDay(next: RoomTimeOfDay): void {
    this.timeOfDay = next;
    // Automatically welcome Cozy Night & Golden Hour with the warm corner lamp turned on!
    if (next === 'cozy_night' || next === 'golden') {
      this.lampOn = true;
    }
    this.clockChimeTimer = Math.max(this.clockChimeTimer, 0.7);
  }

  public cycleTimeOfDay(): RoomTimeOfDay {
    const next = getNextTimeOfDay(this.timeOfDay);
    this.setTimeOfDay(next);
    return next;
  }

  /** Called automatically when a dino hops onto the sofa or Brachio does a Stomp Dance! */
  public triggerSympatheticPillowBounce(): void {
    this.pillowBounceTimerL = Math.max(this.pillowBounceTimerL, 0.72);
    this.pillowBounceTimerR = Math.max(this.pillowBounceTimerR, 0.65);
  }

  public triggerBasketWiggle(): void {
    this.basketWiggleTimer = Math.max(this.basketWiggleTimer, 0.85);
  }

  public triggerPoufSquish(): void {
    this.floorPoufSquishTimer = Math.max(this.floorPoufSquishTimer, 0.8);
  }

  public triggerPlantRustle(): void {
    this.plantRustleTimer = Math.max(this.plantRustleTimer, 1.15);
  }

  public triggerMirrorShimmer(): void {
    this.mirrorShimmerTimer = Math.max(this.mirrorShimmerTimer, 1.65);
  }

  public spinWindMobile(impulse = 3.2): void {
    this.mobileSpinVel = Math.min(5.2, Math.max(this.mobileSpinVel + impulse, impulse));
    this.mobileTiltTimer = Math.max(this.mobileTiltTimer, 2.8);
  }

  public triggerBlockTowerWobble(durationSec = 1.25): void {
    if (this.blockTowerState !== 'stacked') return;
    this.blockWobbleTimer = Math.max(this.blockWobbleTimer, durationSec);
  }

  public knockDownBlocks(impulseDirX = 0.55, impulseDirZ = 0.35): boolean {
    const canFinishRestackKnock = this.blockTowerState === 'restacking' && this.blockTowerTimer >= 0.42;
    if (this.blockTowerState !== 'stacked' && !canFinishRestackKnock) return false;
    this.blockTowerState = 'tumbled';
    this.blockTowerTimer = 0;
    this.blockWobbleTimer = 0;
    launchBlockTowerSlots(this.blockScatter, impulseDirX, impulseDirZ);
    return true;
  }

  public restackBlocks(): boolean {
    if (this.blockTowerState !== 'tumbled') return false;
    snapshotBlocksForRestack(this.blockScatter);
    this.blockTowerState = 'restacking';
    this.blockTowerTimer = 0;
    this.blockWobbleTimer = 0;
    return true;
  }

  /**
   * Gently kicks settled tumbled blocks out of a walking dino's path.
   * Returns `true` when at least one block was kicked AND the wood-clack audio cooldown is ready.
   */
  public nudgeTumbledBlocks(
    speciesId: SpeciesId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
    isFlying: boolean,
    floorY: number,
  ): boolean {
    if (this.blockTowerState !== 'tumbled') return false;
    const nudged = nudgeTumbledBlocksFromDino(
      this.blockScatter,
      speciesId,
      x,
      y,
      z,
      yaw,
      scale,
      isFlying,
      floorY,
    );
    if (!nudged) return false;
    if (this.blockKickSoundCooldown <= 0) {
      this.blockKickSoundCooldown = 0.28;
      return true;
    }
    return false;
  }

  /** Starts a cozy record track autonomously when the turntable is idle (never overrides an active track). */
  public startAutonomousRecordTrack(preferLullaby: boolean): RecordTrackId | null {
    if (this.recordTrack !== 'off') return null;
    const next: RecordTrackId = preferLullaby
      ? 'cozy_lullaby'
      : this.autoRecordToggle++ % 2 === 0
        ? 'sunny_bossa'
        : 'dino_ragtime';
    this.recordTrack = next;
    this.recordTapTimer = 0.65;
    this.recordStepAccumSec = 0.99;
    this.recordStepIndex = 0;
    this.recordNoteVisualTimer = 0.25;
    return next;
  }

  /** Pauses the corner record player cleanly (e.g., when starting Band Jam or leaving the 3D Living Room). */
  public stopRecordPlayer(): void {
    this.recordTrack = 'off';
    this.recordStepAccumSec = 0;
    this.recordStepIndex = 0;
  }

  /** Advances the record player 8th-note step clock; returns notes to play on step tick (or null). */
  public advanceRecordPlayerStep(dt: number, winter: boolean): readonly RecordBeatNote[] | null {
    if (this.recordTrack === 'off') return null;
    const meta = RECORD_TRACK_META[this.recordTrack];
    if (meta.bpm <= 0) return null;
    const safeDt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0.016;
    const stepDurSec = 30 / meta.bpm; // eighth-note duration
    this.recordStepAccumSec += safeDt;
    if (this.recordStepAccumSec < stepDurSec) return null;
    this.recordStepAccumSec -= stepDurSec;
    if (this.recordStepAccumSec > stepDurSec) this.recordStepAccumSec = 0;
    const notes = getRecordStepNotes(this.recordTrack, this.recordStepIndex, winter);
    this.recordStepIndex = (this.recordStepIndex + 1) % 16;
    return notes.length > 0 ? notes : null;
  }

  /** Returns true on periodic musical note particle pulses (~1.15 s) while the record player is spinning. */
  public consumeRecordNoteParticlePulse(dt: number): boolean {
    if (this.recordTrack === 'off') {
      this.recordNoteVisualTimer = 0;
      return false;
    }
    const safeDt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0.016;
    this.recordNoteVisualTimer -= safeDt;
    if (this.recordNoteVisualTimer <= 0) {
      this.recordNoteVisualTimer = this.recordTrack === 'cozy_lullaby' ? 1.55 : 1.05;
      return true;
    }
    return false;
  }

  public handleHotspotTap(
    kind: LivingRoomHotspotKind,
    variant: 'left' | 'right' = 'left',
    ctx: LivingRoomTapContext,
  ): LivingRoomInteractionOutcome | null {
    const now = ctx.nowSec;
    switch (kind) {
      case 'lamp': {
        if (!this.consumeCooldown('lamp', now, 0.38)) return null;
        this.lampOn = !this.lampOn;
        this.lampClickTimer = 0.65;
        return {
          type: 'lamp_toggled',
          lampOn: this.lampOn,
          suggestCozySleep: !this.lampOn && this.timeOfDay === 'cozy_night',
        };
      }
      case 'window': {
        if (!this.consumeCooldown('window', now, 0.75)) return null;
        this.breezeTimer = 2.4;
        return { type: 'window_breeze', winter: ctx.winter };
      }
      case 'plant': {
        if (!this.consumeCooldown('plant', now, 0.55)) return null;
        this.plantRustleTimer = 1.15;
        return { type: 'plant_rustle' };
      }
      case 'cushion': {
        const key = `cushion_${variant}`;
        if (!this.consumeCooldown(key, now, 0.45)) return null;
        if (variant === 'left') {
          this.pillowBounceTimerL = 0.8;
        } else {
          this.pillowBounceTimerR = 0.8;
        }
        return { type: 'cushion_squish', side: variant };
      }
      case 'portrait_frame': {
        const key = `frame_${variant}`;
        if (!this.consumeCooldown(key, now, 0.55)) return null;
        if (variant === 'left') {
          this.frameSparkleTimerL = 0.95;
        } else {
          this.frameSparkleTimerR = 0.95;
        }
        return { type: 'portrait_sparkle', side: variant };
      }
      case 'toy_basket': {
        if (!this.consumeCooldown('toy_basket', now, 0.55)) return null;
        this.basketWiggleTimer = 0.85;
        return { type: 'basket_rustle' };
      }
      case 'wall_clock': {
        if (!this.consumeCooldown('wall_clock', now, 0.55)) return null;
        const nextTimeOfDay = this.cycleTimeOfDay();
        this.clockChimeTimer = 0.95;
        this.clockBirdieTimer = 2.35;
        return { type: 'clock_cycle_time', nextTimeOfDay };
      }
      case 'record_player': {
        if (!this.consumeCooldown('record_player', now, 0.42)) return null;
        this.recordTrack = getNextRecordTrack(this.recordTrack);
        this.recordTapTimer = 0.65;
        this.recordStepAccumSec = 0.99; // trigger opening chord promptly after needle drop!
        this.recordStepIndex = 0;
        this.recordNoteVisualTimer = 0.25;
        const meta = RECORD_TRACK_META[this.recordTrack];
        return {
          type: 'record_player_cycled',
          track: this.recordTrack,
          playing: this.recordTrack !== 'off',
          vibe: meta.vibe,
        };
      }
      case 'star_globe': {
        if (!this.consumeCooldown('star_globe', now, 0.45)) return null;
        this.starProjectorOn = !this.starProjectorOn;
        this.starGlobeTapTimer = 1.05;
        return { type: 'star_globe_toggled', projectorOn: this.starProjectorOn };
      }
      case 'window_bench': {
        if (!this.consumeCooldown('window_bench', now, 0.55)) return null;
        this.windowBenchBounceTimer = 0.75;
        return { type: 'window_bench_hop' };
      }
      case 'corkboard': {
        if (!this.consumeCooldown('corkboard', now, 0.5)) return null;
        this.corkboardWiggleTimer = 0.85;
        return { type: 'corkboard_chime' };
      }
      case 'floor_pouf': {
        if (!this.consumeCooldown('floor_pouf', now, 0.45)) return null;
        this.floorPoufSquishTimer = 0.8;
        return { type: 'floor_pouf_squish' };
      }
      case 'floor_mirror': {
        if (!this.consumeCooldown('floor_mirror', now, 0.55)) return null;
        this.triggerMirrorShimmer();
        return { type: 'mirror_shimmer' };
      }
      case 'block_tower': {
        if (!this.consumeCooldown('block_tower', now, 0.45)) return null;
        if (this.blockTowerState === 'stacked') {
          if (ctx.inviteDinoToTopple) {
            this.triggerBlockTowerWobble(1.3);
            return { type: 'blocks_wobble_invite' };
          }
          this.knockDownBlocks(0.65, 0.35);
          return { type: 'blocks_knocked' };
        }
        if (this.blockTowerState === 'tumbled') {
          this.restackBlocks();
          return { type: 'blocks_restacked' };
        }
        return null;
      }
      case 'wind_mobile': {
        if (!this.consumeCooldown('wind_mobile', now, 0.45)) return null;
        this.spinWindMobile(3.4);
        return { type: 'mobile_spun' };
      }
    }
    return null;
  }

  public step(dt: number, winter: boolean, blockTowerClearForRestack = true): void {
    const safeDt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0.016;
    if (this.lampClickTimer > 0) this.lampClickTimer = Math.max(0, this.lampClickTimer - safeDt);
    if (this.breezeTimer > 0) this.breezeTimer = Math.max(0, this.breezeTimer - safeDt);
    if (this.plantRustleTimer > 0) this.plantRustleTimer = Math.max(0, this.plantRustleTimer - safeDt);
    if (this.pillowBounceTimerL > 0) this.pillowBounceTimerL = Math.max(0, this.pillowBounceTimerL - safeDt);
    if (this.pillowBounceTimerR > 0) this.pillowBounceTimerR = Math.max(0, this.pillowBounceTimerR - safeDt);
    if (this.frameSparkleTimerL > 0) this.frameSparkleTimerL = Math.max(0, this.frameSparkleTimerL - safeDt);
    if (this.frameSparkleTimerR > 0) this.frameSparkleTimerR = Math.max(0, this.frameSparkleTimerR - safeDt);
    if (this.basketWiggleTimer > 0) this.basketWiggleTimer = Math.max(0, this.basketWiggleTimer - safeDt);
    if (this.clockChimeTimer > 0) this.clockChimeTimer = Math.max(0, this.clockChimeTimer - safeDt);
    if (this.clockBirdieTimer > 0) this.clockBirdieTimer = Math.max(0, this.clockBirdieTimer - safeDt);
    if (this.recordTapTimer > 0) this.recordTapTimer = Math.max(0, this.recordTapTimer - safeDt);
    if (this.starGlobeTapTimer > 0) this.starGlobeTapTimer = Math.max(0, this.starGlobeTapTimer - safeDt);
    if (this.windowBenchBounceTimer > 0)
      this.windowBenchBounceTimer = Math.max(0, this.windowBenchBounceTimer - safeDt);
    if (this.corkboardWiggleTimer > 0)
      this.corkboardWiggleTimer = Math.max(0, this.corkboardWiggleTimer - safeDt);
    if (this.floorPoufSquishTimer > 0)
      this.floorPoufSquishTimer = Math.max(0, this.floorPoufSquishTimer - safeDt);
    if (this.mirrorShimmerTimer > 0) this.mirrorShimmerTimer = Math.max(0, this.mirrorShimmerTimer - safeDt);
    if (this.mobileTiltTimer > 0) this.mobileTiltTimer = Math.max(0, this.mobileTiltTimer - safeDt);
    // Wrap modulo 40*PI (exact shared period for sin(phase) and cos(phase * 0.85) -> zero wrap snap!)
    this.mobileTiltPhase = (this.mobileTiltPhase + safeDt * 4.2) % (Math.PI * 40);
    if (this.mobileSpinVel > 0.005) {
      this.mobileSpinAngle = (this.mobileSpinAngle + safeDt * this.mobileSpinVel) % (Math.PI * 2);
      this.mobileSpinVel *= Math.exp(-safeDt * 0.72);
    } else {
      // Gentle ambient room draft drift
      this.mobileSpinAngle = (this.mobileSpinAngle + safeDt * 0.16) % (Math.PI * 2);
      this.mobileSpinVel = 0;
    }

    if (this.blockWobbleTimer > 0) this.blockWobbleTimer = Math.max(0, this.blockWobbleTimer - safeDt);
    if (this.blockKickSoundCooldown > 0)
      this.blockKickSoundCooldown = Math.max(0, this.blockKickSoundCooldown - safeDt);
    if (this.blockTowerState === 'tumbled') {
      this.blockTowerTimer += safeDt;
      stepTumbledBlocksPhysics(this.blockScatter, safeDt);
      if (this.blockTowerTimer >= 26.0) {
        if (blockTowerClearForRestack) {
          this.restackBlocks();
        } else {
          // Hold neatly at 26 s until any dino standing on the tower spot walks clear!
          this.blockTowerTimer = 26.0;
        }
      }
    } else if (this.blockTowerState === 'restacking') {
      this.blockTowerTimer += safeDt;
      if (this.blockTowerTimer >= 0.95) {
        this.blockTowerState = 'stacked';
        this.blockTowerTimer = 0;
        resetStackedBlocks(this.blockScatter);
      }
    }

    const targetAtmo = getLivingRoomAtmosphere(this.timeOfDay, this.lampOn, winter);
    const blend = 1 - Math.exp(-safeDt * 4.5);
    this.lampGlow01 += (targetAtmo.lampGlow - this.lampGlow01) * blend;
    this.nightFactor01 += (targetAtmo.nightFactor - this.nightFactor01) * blend;

    const recordTarget = this.recordTrack !== 'off' ? 1 : 0;
    this.recordArm01 += (recordTarget - this.recordArm01) * (1 - Math.exp(-safeDt * 6.5));
    if (this.recordArm01 > 0.02) {
      // Smooth 33⅓ RPM (~3.5 rad/s) vinyl spin!
      const speed = this.recordTrack === 'cozy_lullaby' ? 2.4 : 3.5;
      this.recordDiscAngle = (this.recordDiscAngle + safeDt * speed * this.recordArm01) % (Math.PI * 2);
    }

    const starTarget = this.starProjectorOn ? 1 : 0;
    this.starProjectorGlow01 += (starTarget - this.starProjectorGlow01) * (1 - Math.exp(-safeDt * 3.8));
    const globeSpinSpeed =
      (this.starProjectorOn ? 0.55 : 0.0) + (this.starGlobeTapTimer > 0 ? this.starGlobeTapTimer * 2.8 : 0.0);
    if (globeSpinSpeed > 0.001) {
      this.starGlobeAngle = (this.starGlobeAngle + safeDt * globeSpinSpeed) % (Math.PI * 2);
    }
  }

  private consumeCooldown(key: string, nowSec: number, cooldownSec: number): boolean {
    const prev = this.lastTriggerSec[key] ?? -999;
    if (nowSec - prev < cooldownSec) return false;
    this.lastTriggerSec[key] = nowSec;
    return true;
  }
}
