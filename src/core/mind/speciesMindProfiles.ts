/**
 * Data-Driven Species Temperament Profiles (`src/core/mind/speciesMindProfiles.ts`).
 *
 * Gives each dinosaur species an unmistakable autonomous mind when you sit back and watch,
 * while making adding a 5th+ species a single additive config entry (zero switch sprawl).
 */

import type { SpeciesId } from '../domain/species.ts';
import type { ActivityCategory, ActivityId } from './types.ts';

export interface SpeciesMindProfile {
  readonly speciesId: SpeciesId;
  readonly archetype: string;
  /** Core temperament axes in `[0..1]` used by activity scorers & Playdate casting. */
  readonly boldness: number;
  readonly curiosity: number;
  readonly mischief: number;
  readonly coziness: number;
  readonly sociability: number;
  /** Target resting energy level for natural rhythm recovery. */
  readonly energyBaseline: number;
  /** Preferred pause window between autonomous beats (seconds). */
  readonly idlePauseMinSec: number;
  readonly idlePauseMaxSec: number;
  /** Category utility multipliers so each species naturally gravitates to its soul. */
  readonly categoryWeights: Readonly<Record<ActivityCategory, number>>;
  /** Optional per-activity boost/dampening overrides. */
  readonly activityWeights: Readonly<Partial<Record<ActivityId, number>>>;
}

const DEFAULT_FALLBACK_PROFILE: SpeciesMindProfile = {
  speciesId: 'rex_baby',
  archetype: 'Curious Explorer',
  boldness: 0.6,
  curiosity: 0.7,
  mischief: 0.55,
  coziness: 0.55,
  sociability: 0.65,
  energyBaseline: 0.58,
  idlePauseMinSec: 1.8,
  idlePauseMaxSec: 3.4,
  categoryWeights: {
    explore: 1.0,
    mischief: 1.0,
    cozy: 1.0,
    invite: 1.0,
    species_signature: 1.15,
  },
  activityWeights: {},
};

export const SPECIES_MIND_PROFILES: Readonly<Record<SpeciesId, SpeciesMindProfile>> = {
  rex_baby: {
    speciesId: 'rex_baby',
    archetype: 'Goofy-Fierce Puppy',
    boldness: 0.92,
    curiosity: 0.72,
    mischief: 0.88,
    coziness: 0.42,
    sociability: 0.82,
    energyBaseline: 0.72,
    idlePauseMinSec: 1.4,
    idlePauseMaxSec: 2.8,
    categoryWeights: {
      explore: 0.96,
      mischief: 1.28,
      cozy: 0.74,
      invite: 1.22,
      species_signature: 1.32,
    },
    activityWeights: {
      shadow_roar_bravado: 1.25,
      dust_mote_stalk: 1.2,
      ball_nudge_invite: 1.35,
      blocks_cheeky_topple: 1.38,
      mirror_self_discovery: 1.28,
      basket_bubble_raid: 1.24,
      sunbeam_bask: 0.72,
    },
  },
  ptero_mini: {
    speciesId: 'ptero_mini',
    archetype: 'Cheeky Sky Magpie',
    boldness: 0.68,
    curiosity: 0.94,
    mischief: 0.9,
    coziness: 0.44,
    sociability: 0.66,
    energyBaseline: 0.68,
    idlePauseMinSec: 1.5,
    idlePauseMaxSec: 3.0,
    categoryWeights: {
      explore: 1.26,
      mischief: 1.24,
      cozy: 0.72,
      invite: 1.05,
      species_signature: 1.35,
    },
    activityWeights: {
      sky_scout_chirp: 1.16,
      ptero_shiny_inspect: 1.24,
      toadstool_cheeky_poke: 1.22,
      mobile_chime_play: 1.38,
      mirror_self_discovery: 1.28,
      basket_bubble_raid: 1.22,
      shadow_roar_bravado: 0.45,
    },
  },
  trike_baby: {
    speciesId: 'trike_baby',
    archetype: 'Sturdy Cozy Calf',
    boldness: 0.76,
    curiosity: 0.66,
    mischief: 0.64,
    coziness: 0.82,
    sociability: 0.78,
    energyBaseline: 0.56,
    idlePauseMinSec: 1.8,
    idlePauseMaxSec: 3.4,
    categoryWeights: {
      explore: 1.04,
      mischief: 0.94,
      cozy: 1.22,
      invite: 1.15,
      species_signature: 1.32,
    },
    activityWeights: {
      trike_floor_paw_dare: 1.28,
      melon_nudge_invite: 1.35,
      nest_curious_sniff: 1.22,
      blocks_cheeky_topple: 1.36,
      pouf_squish_bounce: 1.22,
      plant_leaf_tickle: 1.2,
      sunbeam_bask: 1.14,
    },
  },
  brachio_baby: {
    speciesId: 'brachio_baby',
    archetype: 'Dreamy Gentle Giant',
    boldness: 0.42,
    curiosity: 0.88,
    mischief: 0.48,
    coziness: 0.92,
    sociability: 0.9,
    energyBaseline: 0.46,
    idlePauseMinSec: 2.0,
    idlePauseMaxSec: 3.8,
    categoryWeights: {
      explore: 1.2,
      mischief: 0.72,
      cozy: 1.34,
      invite: 1.08,
      species_signature: 1.34,
    },
    activityWeights: {
      brachio_sky_sway: 1.24,
      sunbeam_bask: 1.22,
      pond_reflection_peek: 1.24,
      mobile_chime_play: 1.44,
      mirror_self_discovery: 1.22,
      star_globe_wonder: 1.26,
      shadow_roar_bravado: 0.3,
    },
  },
};

export function getSpeciesMindProfile(speciesId: SpeciesId): SpeciesMindProfile {
  return SPECIES_MIND_PROFILES[speciesId] ?? DEFAULT_FALLBACK_PROFILE;
}
