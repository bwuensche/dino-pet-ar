/**
 * Exhaustive Three.js Render Profiles per Dinosaur Species (`src/render/dino/speciesRenderProfiles.ts`).
 *
 * Single authoritative Three.js presentation registry (`Record<SpeciesId, SpeciesRenderProfile>`)
 * holding biological SSS skin parameters, frustum cull radii, tap colliders, upright wearable
 * socket scales/offsets, Thought Bubble base clearances, halo/reveal heights, and high-five paw
 * ring offsets. Adding a new `SpeciesId` fails `tsc` until calibrated here!
 */

import type { PetZone } from '../../core/brain/types.ts';
import { getSpeciesConfig, type SpeciesId } from '../../core/domain/species.ts';

export type TouchZoneBoneKey = 'head' | 'neck' | 'jaw' | 'spine' | 'wings';

export interface SpeciesTouchZoneSpec {
  readonly zone: PetZone;
  readonly bone: TouchZoneBoneKey;
  /** Vertical offset above bone world position (meters at scale 1.0). */
  readonly yOffset: number;
  /** Signed offset along the actor's facing vector `(sin(yaw), cos(yaw))` (meters at scale 1.0). */
  readonly forwardOffset: number;
  /** Direct hand/controller point hit radius (meters at scale 1.0). */
  readonly pointRadius: number;
  /** Desktop/tablet raycast sphere hit radius (meters at scale 1.0). */
  readonly rayRadius: number;
}

/** Shared tactile zones evaluated after species-specific grooming zones (Head -> Chin -> Belly). */
export const COMMON_TOUCH_ZONES: readonly SpeciesTouchZoneSpec[] = [
  { zone: 'head', bone: 'head', yOffset: 0.03, forwardOffset: 0, pointRadius: 0.14, rayRadius: 0.125 },
  { zone: 'chin', bone: 'jaw', yOffset: 0, forwardOffset: 0, pointRadius: 0.1, rayRadius: 0.09 },
  { zone: 'belly', bone: 'spine', yOffset: 0, forwardOffset: 0, pointRadius: 0.14, rayRadius: 0.125 },
];

/**
 * Real-time biological skin PBR lighting profile for any dinosaur species
 * (see `.agents/skills/realistic-dino-skin-lighting/SKILL.md`).
 * Binds micro-scale normal/roughness maps to clearcoat and injects zero-extra-pass
 * dermal SSS terminator wrap + backlit translucent rim scatter (Quest 3 72-90 FPS safe).
 */
export interface BiologicalSkinProfile {
  readonly cacheKeyPrefix: string;
  readonly bodyMaterials: readonly string[];
  readonly eyelidMaterials: readonly string[];
  /** Optional thin translucent wing/frill membrane materials receiving boosted backlit scatter. */
  readonly membraneMaterials?: readonly string[];
  readonly aoMapIntensity: number;
  readonly envMapIntensity: number;
  readonly clearcoatNormalScale: number;
  readonly clearcoatRoughness: number;
  /** Warm subdermal blood/tissue scatter RGB tint [0..1] (linear). */
  readonly sssTint: readonly [number, number, number];
  /** Backlit grazing translucent rim RGB tint [0..1] (linear). */
  readonly rimTint: readonly [number, number, number];
  readonly bodySssStrength: number;
  readonly bodyBackStrength: number;
  readonly bodyRimStrength: number;
  readonly eyelidSssStrength: number;
  readonly eyelidBackStrength: number;
  readonly eyelidRimStrength: number;
  readonly membraneSssTint?: readonly [number, number, number];
  readonly membraneRimTint?: readonly [number, number, number];
  readonly membraneSssStrength?: number;
  readonly membraneBackStrength?: number;
  readonly membraneRimStrength?: number;
}

export interface SpeciesRenderProfile {
  readonly biologicalSkin: BiologicalSkinProfile;
  /** Generous precomputed SkinnedMesh frustum-cull radius (meters). */
  readonly cullRadiusM: number;
  /** Tap/raycast capsule collider scale and Y center offset. */
  readonly hitCollider: {
    readonly scale: readonly [number, number, number];
    readonly yOffset: number;
  };
  /** Upright socket scales for `socket_hat` and `socket_neck`. */
  readonly hatSocketScale: number;
  readonly neckSocketScale: number;
  /** Optional skull-crown seating offset under `socket_hat` (e.g. `trike_baby`). */
  readonly hatSeatOffset?: readonly [number, number, number];
  /** Eye-bridge face slot offset and scale under `head` upright anchor. */
  readonly faceSlot: {
    readonly pos: readonly [number, number, number];
    readonly scale: number;
  };
  /** Vertical clearance base above `headBone` for `ThoughtBubble3D` (meters at scale 1.0). */
  readonly thoughtBubbleBaseY: number;
  /** Base height for mood cheer halo and unlock reveal showcase. */
  readonly cheerHaloBaseY: number;
  readonly unlockRevealBaseY: number;
  /** Grounded contact shadow disc scale multiplier. */
  readonly contactShadowScale: number;
  /** Raised-paw High-Five glowing ring `(y, z)` offset. */
  readonly highFivePawOffset: { readonly y: number; readonly z: number };
  /** Default crossfade duration (seconds) between animation clips. */
  readonly clipFadeSec: number;
  /** Procedural beak/snout-peck pitch amplitude (radians) during `XYLOPHONE_PLAY`. */
  readonly xyloPeckPitchRad: number;
  /** Species-exclusive bone-bound grooming touch zones checked before `COMMON_TOUCH_ZONES`. */
  readonly groomZones: readonly SpeciesTouchZoneSpec[];
}

export const SPECIES_RENDER_PROFILES: Record<SpeciesId, SpeciesRenderProfile> = {
  rex_baby: {
    biologicalSkin: {
      cacheKeyPrefix: 'rex_bio',
      bodyMaterials: ['mat_rex_hero_skin'],
      eyelidMaterials: ['mat_eyelid_teal'],
      aoMapIntensity: 1.15,
      envMapIntensity: 0.9,
      clearcoatNormalScale: 0.85,
      clearcoatRoughness: 0.88,
      sssTint: [0.58, 0.88, 0.66],
      rimTint: [0.84, 0.98, 0.86],
      bodySssStrength: 0.88,
      bodyBackStrength: 0.72,
      bodyRimStrength: 0.24,
      eyelidSssStrength: 0.72,
      eyelidBackStrength: 0.48,
      eyelidRimStrength: 0.18,
    },
    cullRadiusM: 0.85,
    hitCollider: { scale: [1, 1, 1], yOffset: 0.21 },
    hatSocketScale: getSpeciesConfig('rex_baby').crouchGeometry.hatSocketScale,
    neckSocketScale: 1.0,
    faceSlot: { pos: [0, 0.045, 0.068], scale: 1.22 },
    thoughtBubbleBaseY: 0.14,
    cheerHaloBaseY: 0.42,
    unlockRevealBaseY: 0.56,
    contactShadowScale: 1.0,
    highFivePawOffset: { y: 0.25, z: 0.19 },
    clipFadeSec: 0.16,
    xyloPeckPitchRad: 0.42,
    groomZones: [],
  },
  ptero_mini: {
    biologicalSkin: {
      cacheKeyPrefix: 'ptero_bio',
      bodyMaterials: ['mat_ptero_body'],
      eyelidMaterials: ['mat_ptero_dark_scales'],
      membraneMaterials: ['mat_ptero_membrane'],
      aoMapIntensity: 1.15,
      envMapIntensity: 0.86,
      clearcoatNormalScale: 0.82,
      clearcoatRoughness: 0.9,
      sssTint: [0.86, 0.64, 0.38],
      rimTint: [0.94, 0.82, 0.62],
      bodySssStrength: 0.72,
      bodyBackStrength: 0.62,
      bodyRimStrength: 0.2,
      eyelidSssStrength: 0.56,
      eyelidBackStrength: 0.38,
      eyelidRimStrength: 0.14,
      membraneSssTint: [0.96, 0.48, 0.18],
      membraneRimTint: [0.98, 0.68, 0.34],
      membraneSssStrength: 0.34,
      membraneBackStrength: 0.52,
      membraneRimStrength: 0.16,
    },
    cullRadiusM: 1.05,
    hitCollider: { scale: [1.05, 0.92, 1.05], yOffset: 0.19 },
    hatSocketScale: getSpeciesConfig('ptero_mini').crouchGeometry.hatSocketScale,
    neckSocketScale: 0.56,
    faceSlot: { pos: [0, 0.011, 0.036], scale: 0.54 },
    thoughtBubbleBaseY: 0.145,
    cheerHaloBaseY: 0.34,
    unlockRevealBaseY: 0.46,
    contactShadowScale: 0.85,
    highFivePawOffset: { y: 0.25, z: 0.19 },
    clipFadeSec: 0.22,
    xyloPeckPitchRad: 0.42,
    groomZones: [
      {
        zone: 'crest',
        bone: 'head',
        yOffset: 0.075,
        forwardOffset: -0.035,
        pointRadius: 0.11,
        rayRadius: 0.095,
      },
      { zone: 'wing', bone: 'wings', yOffset: 0, forwardOffset: 0, pointRadius: 0.11, rayRadius: 0.105 },
    ],
  },
  trike_baby: {
    biologicalSkin: {
      cacheKeyPrefix: 'trike_bio',
      bodyMaterials: ['mat_trike_body'],
      eyelidMaterials: ['mat_trike_eyelid'],
      aoMapIntensity: 1.18,
      envMapIntensity: 0.86,
      clearcoatNormalScale: 0.9,
      clearcoatRoughness: 0.92,
      sssTint: [0.96, 0.44, 0.22],
      rimTint: [1.0, 0.74, 0.48],
      bodySssStrength: 0.84,
      bodyBackStrength: 0.78,
      bodyRimStrength: 0.22,
      eyelidSssStrength: 0.68,
      eyelidBackStrength: 0.48,
      eyelidRimStrength: 0.16,
    },
    cullRadiusM: 0.85,
    hitCollider: { scale: [1, 1, 1], yOffset: 0.21 },
    hatSocketScale: getSpeciesConfig('trike_baby').crouchGeometry.hatSocketScale,
    neckSocketScale: 1.12,
    hatSeatOffset: [0, -0.0325, 0.014],
    faceSlot: { pos: [0, 0.016, 0.072], scale: 1.42 },
    thoughtBubbleBaseY: 0.175,
    cheerHaloBaseY: 0.42,
    unlockRevealBaseY: 0.56,
    contactShadowScale: 1.06,
    highFivePawOffset: { y: 0.22, z: 0.19 },
    clipFadeSec: 0.16,
    xyloPeckPitchRad: 0.42,
    groomZones: [
      {
        zone: 'frill',
        bone: 'head',
        yOffset: 0.095,
        forwardOffset: -0.025,
        pointRadius: 0.14,
        rayRadius: 0.13,
      },
      {
        zone: 'horns',
        bone: 'head',
        yOffset: 0.068,
        forwardOffset: 0.072,
        pointRadius: 0.105,
        rayRadius: 0.095,
      },
    ],
  },
  brachio_baby: {
    biologicalSkin: {
      cacheKeyPrefix: 'brachio_bio',
      bodyMaterials: ['mat_brachio_body'],
      eyelidMaterials: ['mat_brachio_eyelid'],
      aoMapIntensity: 1.18,
      envMapIntensity: 0.9,
      clearcoatNormalScale: 0.88,
      clearcoatRoughness: 0.85,
      sssTint: [0.9, 0.56, 0.5],
      rimTint: [0.876, 0.838, 0.814],
      bodySssStrength: 0.96,
      bodyBackStrength: 0.76,
      bodyRimStrength: 0.28,
      eyelidSssStrength: 0.78,
      eyelidBackStrength: 0.52,
      eyelidRimStrength: 0.2,
    },
    cullRadiusM: 0.98,
    hitCollider: { scale: [1.18, 1.48, 1.18], yOffset: 0.29 },
    hatSocketScale: getSpeciesConfig('brachio_baby').crouchGeometry.hatSocketScale,
    neckSocketScale: 0.96,
    faceSlot: { pos: [0, 0.022, 0.075], scale: 1.06 },
    thoughtBubbleBaseY: 0.16,
    cheerHaloBaseY: 0.54,
    unlockRevealBaseY: 0.66,
    contactShadowScale: 1.12,
    highFivePawOffset: { y: 0.34, z: 0.24 },
    clipFadeSec: 0.16,
    xyloPeckPitchRad: 0.28,
    groomZones: [
      { zone: 'dome', bone: 'head', yOffset: 0.068, forwardOffset: 0, pointRadius: 0.11, rayRadius: 0.095 },
      {
        zone: 'long_neck',
        bone: 'neck',
        yOffset: 0.08,
        forwardOffset: 0,
        pointRadius: 0.13,
        rayRadius: 0.115,
      },
    ],
  },
};

export const BIOLOGICAL_SKIN_PROFILES: Record<SpeciesId, BiologicalSkinProfile> = {
  rex_baby: SPECIES_RENDER_PROFILES.rex_baby.biologicalSkin,
  ptero_mini: SPECIES_RENDER_PROFILES.ptero_mini.biologicalSkin,
  trike_baby: SPECIES_RENDER_PROFILES.trike_baby.biologicalSkin,
  brachio_baby: SPECIES_RENDER_PROFILES.brachio_baby.biologicalSkin,
};

export function getSpeciesRenderProfile(speciesId: SpeciesId): SpeciesRenderProfile {
  return SPECIES_RENDER_PROFILES[speciesId];
}
