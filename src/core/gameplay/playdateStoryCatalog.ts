/**
 * Declarative Playdate Cartoon Story Activity Specs & Role Matcher
 * (`src/core/gameplay/playdateStoryCatalog.ts`).
 *
 * Pure data-driven multi-beat role scripts used by `PlaydateStoryDirector` and verified
 * automatically against authored `.glb` clips for every registered species.
 */

import { getSpeciesConfig, type SpeciesId } from '../domain/species.ts';
import { getSpeciesMindProfile } from '../mind/speciesMindProfiles.ts';
import type { ActivitySpec } from '../mind/types.ts';

export type PlaydateStoryId =
  | 'peekaboo_ambush'
  | 'sky_tease'
  | 'look_what_i_found'
  | 'tiny_roar_oops'
  | 'pet_me_too'
  | 'buddy_check_in'
  | 'curiosity_contagion';

export type StoryRoleTrait =
  | 'can_fly'
  | 'grounded'
  | 'long_neck'
  | 'bold'
  | 'mischievous'
  | 'gentle'
  | 'curious';

/**
 * Capability- and temperament-based role matcher (extensible to any future 5th+ species!).
 */
export function matchesStoryRole(speciesId: SpeciesId, trait: StoryRoleTrait): boolean {
  const cfg = getSpeciesConfig(speciesId);
  const profile = getSpeciesMindProfile(speciesId);
  switch (trait) {
    case 'can_fly':
      return cfg.locomotionMode === 'flying';
    case 'grounded':
      return cfg.locomotionMode === 'ground';
    case 'long_neck':
      return cfg.playdateRow === 'back';
    case 'bold':
      return profile.boldness >= 0.72;
    case 'mischievous':
      return profile.mischief >= 0.62;
    case 'gentle':
      return profile.coziness >= 0.75 || profile.sociability >= 0.85;
    case 'curious':
      return profile.curiosity >= 0.7;
  }
}

const ZERO_SCORE = () => 0;

export const STORY_CONTAGION_JOIN_SPEC: ActivitySpec = {
  id: 'story_contagion_join',
  label: 'Curiosity Contagion Join',
  category: 'explore',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.08,
  cooldownSec: 18,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.55,
      maxDurationSec: 0.8,
      clip: 'curious_tilt',
      morph: 'curious',
      gaze: 'interest',
      chirpEnergy: 0.62,
    },
    {
      kind: 'approach',
      durationSec: 3.4,
      maxDurationSec: 5.0,
      clip: 'walk',
      morph: 'curious',
      gaze: 'interest',
      moveStyle: 'sniff',
      stopDistM: 0.34,
    },
    {
      kind: 'act',
      durationSec: 1.3,
      maxDurationSec: 1.55,
      clip: 'curious_tilt',
      clipBySpecies: { brachio_baby: 'table_peek' },
      morph: 'curious',
      gaze: 'interest',
      sparkle: 'sparkle',
    },
    {
      kind: 'cheeky_check',
      durationSec: 1.05,
      maxDurationSec: 1.3,
      clip: 'happy_hop',
      morph: 'happy',
      gaze: 'player',
      chirpEnergy: 0.74,
    },
  ],
};

export const STORY_AMBUSH_SEEKER_SPEC: ActivitySpec = {
  id: 'story_ambush_seeker',
  label: 'Peek-a-Boo Ambush Seeker',
  category: 'mischief',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.14,
  cooldownSec: 26,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'approach',
      durationSec: 3.2,
      maxDurationSec: 4.8,
      clip: 'walk',
      morph: 'curious',
      gaze: 'interest',
      moveStyle: 'sniff',
      stopDistM: 0.36,
    },
    {
      kind: 'act',
      durationSec: 1.35,
      maxDurationSec: 1.6,
      clip: 'curious_tilt',
      morph: 'curious',
      gaze: 'interest',
      sparkle: 'question',
      chirpEnergy: 0.54,
    },
    {
      kind: 'act',
      durationSec: 1.3,
      maxDurationSec: 1.55,
      clip: 'startle_giggle',
      morph: 'cheeky',
      gaze: 'interest',
      chirpEnergy: 0.9,
      sparkle: 'sparkle',
    },
    {
      kind: 'payoff',
      durationSec: 0.95,
      maxDurationSec: 1.2,
      clip: 'happy_hop',
      morph: 'happy',
      gaze: 'player',
      chirpEnergy: 0.84,
    },
  ],
};

export const STORY_SKY_TEASE_FLYER_SPEC: ActivitySpec = {
  id: 'story_sky_tease_flyer',
  label: 'Cheeky Sky Tease Flyer',
  category: 'mischief',
  requiresGround: false,
  requiredInterest: null,
  energyDelta: -0.14,
  cooldownSec: 24,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.6,
      maxDurationSec: 0.85,
      clip: 'curious_tilt',
      morph: 'cheeky',
      gaze: 'interest',
      chirpEnergy: 0.78,
    },
    {
      kind: 'act',
      durationSec: 1.15,
      maxDurationSec: 1.4,
      clip: 'silly_wiggle',
      morph: 'cheeky',
      gaze: 'interest',
      sparkle: 'sparkle',
    },
    {
      kind: 'payoff',
      durationSec: 1.25,
      maxDurationSec: 1.5,
      clip: 'buddy_boop',
      morph: 'happy',
      gaze: 'interest',
      chirpEnergy: 0.84,
      sparkle: 'heart',
    },
  ],
};

export const STORY_SKY_TEASE_GROUND_SPEC: ActivitySpec = {
  id: 'story_sky_tease_ground',
  label: 'Cheeky Sky Tease Bounce',
  category: 'mischief',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.14,
  cooldownSec: 24,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.65,
      maxDurationSec: 0.9,
      clip: 'curious_tilt',
      morph: 'curious',
      gaze: 'interest',
      chirpEnergy: 0.72,
    },
    {
      kind: 'act',
      durationSec: 1.1,
      maxDurationSec: 1.35,
      clip: 'happy_hop',
      morph: 'cheeky',
      gaze: 'interest',
      sparkle: 'sparkle',
    },
    {
      kind: 'cheeky_check',
      durationSec: 1.35,
      maxDurationSec: 1.6,
      clip: 'silly_wiggle',
      morph: 'happy',
      gaze: 'player',
      chirpEnergy: 0.86,
      sparkle: 'heart',
    },
  ],
};

export const STORY_LOOK_SCOUT_SPEC: ActivitySpec = {
  id: 'story_look_scout',
  label: 'Look What I Found Scout',
  category: 'explore',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.1,
  cooldownSec: 24,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.6,
      maxDurationSec: 0.85,
      clip: 'curious_tilt',
      morph: 'curious',
      gaze: 'interest',
      chirpEnergy: 0.76,
      sparkle: 'sparkle',
    },
    {
      kind: 'act',
      durationSec: 1.5,
      maxDurationSec: 1.8,
      clip: 'buddy_cheer',
      morph: 'happy',
      gaze: 'interest',
      chirpEnergy: 0.84,
    },
    {
      kind: 'cheeky_check',
      durationSec: 1.1,
      maxDurationSec: 1.35,
      clip: 'happy_hop',
      morph: 'happy',
      gaze: 'player',
      sparkle: 'heart',
    },
  ],
};

export const STORY_LOOK_BUDDY_SPEC: ActivitySpec = {
  id: 'story_look_buddy',
  label: 'Look What I Found Buddy',
  category: 'explore',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.08,
  cooldownSec: 22,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.5,
      maxDurationSec: 0.75,
      clip: 'curious_tilt',
      morph: 'curious',
      gaze: 'interest',
      chirpEnergy: 0.58,
    },
    {
      kind: 'approach',
      durationSec: 3.0,
      maxDurationSec: 4.5,
      clip: 'walk',
      morph: 'curious',
      gaze: 'interest',
      moveStyle: 'sniff',
      stopDistM: 0.34,
    },
    {
      kind: 'act',
      durationSec: 1.1,
      maxDurationSec: 1.35,
      clip: 'buddy_cheer',
      morph: 'happy',
      gaze: 'player',
      sparkle: 'sparkle',
      chirpEnergy: 0.8,
    },
  ],
};

export const STORY_ROAR_INSTIGATOR_SPEC: ActivitySpec = {
  id: 'story_roar_instigator',
  label: 'Tiny Roar Oops Instigator',
  category: 'mischief',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.15,
  cooldownSec: 26,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.65,
      maxDurationSec: 0.9,
      clip: 'stalk_crouch',
      morph: 'fierce',
      gaze: 'interest',
      sparkle: 'dust',
    },
    {
      kind: 'act',
      durationSec: 1.25,
      maxDurationSec: 1.5,
      clip: 'trick_rawr',
      morph: 'fierce',
      gaze: 'interest',
      chirpEnergy: 0.94,
    },
    {
      kind: 'cheeky_check',
      durationSec: 1.2,
      maxDurationSec: 1.45,
      clip: 'shy_peek',
      morph: 'shy',
      gaze: 'interest',
    },
    {
      kind: 'payoff',
      durationSec: 1.15,
      maxDurationSec: 1.4,
      clip: 'startle_giggle',
      morph: 'cheeky',
      gaze: 'player',
      chirpEnergy: 0.82,
      sparkle: 'heart',
    },
  ],
};

export const STORY_ROAR_RESPONDER_SPEC: ActivitySpec = {
  id: 'story_roar_responder',
  label: 'Tiny Roar Oops Responder',
  category: 'mischief',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.1,
  cooldownSec: 24,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.95,
      maxDurationSec: 1.2,
      clip: 'curious_tilt',
      morph: 'curious',
      gaze: 'interest',
    },
    {
      kind: 'act',
      durationSec: 1.25,
      maxDurationSec: 1.5,
      clip: 'buddy_boop',
      clipBySpecies: { trike_baby: 'spar_paw' },
      morph: 'cheeky',
      gaze: 'interest',
      chirpEnergy: 0.78,
      sparkle: 'sparkle',
    },
    {
      kind: 'payoff',
      durationSec: 1.1,
      maxDurationSec: 1.35,
      clip: 'happy_hop',
      morph: 'happy',
      gaze: 'player',
      sparkle: 'heart',
    },
  ],
};

export const STORY_PET_ME_TOO_SPEC: ActivitySpec = {
  id: 'story_pet_me_too',
  label: 'Hey Pet Me Too',
  category: 'invite',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.1,
  cooldownSec: 22,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.5,
      maxDurationSec: 0.75,
      clip: 'curious_tilt',
      morph: 'curious',
      gaze: 'interest',
      chirpEnergy: 0.72,
    },
    {
      kind: 'approach',
      durationSec: 3.2,
      maxDurationSec: 4.8,
      clip: 'walk',
      morph: 'happy',
      gaze: 'interest',
      moveStyle: 'walk',
      stopDistM: 0.34,
    },
    {
      kind: 'cheeky_check',
      durationSec: 1.55,
      maxDurationSec: 1.8,
      clip: 'playful_bow',
      clipBySpecies: { brachio_baby: 'silly_wiggle' },
      morph: 'cheeky',
      gaze: 'player',
      thoughtBubble: 'pet_heart',
      sparkle: 'heart',
      chirpEnergy: 0.84,
    },
  ],
};

export const STORY_BUDDY_CHECK_IN_SPEC: ActivitySpec = {
  id: 'story_buddy_check_in',
  label: 'Gentle Buddy Check-In',
  category: 'cozy',
  requiresGround: true,
  requiredInterest: null,
  energyDelta: -0.08,
  cooldownSec: 22,
  score: ZERO_SCORE,
  beats: [
    {
      kind: 'notice',
      durationSec: 0.5,
      maxDurationSec: 0.75,
      clip: 'curious_tilt',
      morph: 'curious',
      gaze: 'interest',
      chirpEnergy: 0.62,
    },
    {
      kind: 'approach',
      durationSec: 3.2,
      maxDurationSec: 4.8,
      clip: 'walk',
      morph: 'cozy',
      gaze: 'interest',
      moveStyle: 'walk',
      stopDistM: 0.36,
    },
    {
      kind: 'act',
      durationSec: 1.45,
      maxDurationSec: 1.7,
      clip: 'cuddle_nuzzle',
      morph: 'cozy',
      gaze: 'interest',
      sparkle: 'heart',
      chirpEnergy: 0.66,
    },
  ],
};

/** Exported for automated `.glb` clip-contract verification across all species! */
export const PLAYDATE_STORY_ACTIVITIES: readonly ActivitySpec[] = [
  STORY_CONTAGION_JOIN_SPEC,
  STORY_AMBUSH_SEEKER_SPEC,
  STORY_SKY_TEASE_FLYER_SPEC,
  STORY_SKY_TEASE_GROUND_SPEC,
  STORY_LOOK_SCOUT_SPEC,
  STORY_LOOK_BUDDY_SPEC,
  STORY_ROAR_INSTIGATOR_SPEC,
  STORY_ROAR_RESPONDER_SPEC,
  STORY_PET_ME_TOO_SPEC,
  STORY_BUDDY_CHECK_IN_SPEC,
] as const;
