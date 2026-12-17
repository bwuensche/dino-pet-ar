/**
 * Declarative 3D Living Room Pixar-Beat Activities (`src/core/mind/livingRoomActivities.ts`).
 *
 * Strictly pure TypeScript (zero Three.js / DOM). Activated seamlessly whenever the Cycles-baked
 * 3D Living Room diorama is visible (`env.livingRoomVisible === true`) so real-world AR & Photo
 * Playroom stay completely uncluttered while the 3D Living Room comes alive as an interactive toybox!
 */

import { getSpeciesMindProfile } from './speciesMindProfiles.ts';
import type { ActivitySpec } from './types.ts';

export const LIVING_ROOM_ACTIVITY_SPECS: readonly ActivitySpec[] = [
  // 1. Storybook Floor Mirror — species-unique reflection comedy!
  {
    id: 'mirror_self_discovery',
    label: 'Mirror Self-Discovery',
    category: 'mischief',
    requiresGround: true,
    requiredInterest: 'room_mirror',
    energyDelta: -0.06,
    cooldownSec: 26,
    beats: [
      {
        kind: 'approach',
        durationSec: 5.5,
        maxDurationSec: 9.5,
        clip: 'walk',
        morph: 'curious',
        gaze: 'interest',
        moveStyle: 'walk',
        stopDistM: 0.18,
      },
      {
        kind: 'notice',
        durationSec: 0.95,
        maxDurationSec: 1.2,
        clip: 'curious_tilt',
        morph: 'curious',
        gaze: 'interest',
        chirpEnergy: 0.62,
        thoughtBubble: 'curious_sparkle',
      },
      {
        kind: 'act',
        durationSec: 1.5,
        maxDurationSec: 1.8,
        clip: 'trick_rawr',
        clipBySpecies: {
          trike_baby: 'spar_paw',
          ptero_mini: 'wave_hello',
          brachio_baby: 'shy_peek',
        },
        morph: 'cheeky',
        gaze: 'interest',
        propAction: 'mirror_admire',
        propTriggerFrac: 0.35,
        chirpEnergy: 0.82,
        sparkle: 'sparkle',
      },
      {
        kind: 'cheeky_check',
        durationSec: 1.1,
        maxDurationSec: 1.35,
        clip: 'startle_giggle',
        clipBySpecies: {
          ptero_mini: 'silly_wiggle',
          brachio_baby: 'silly_wiggle',
        },
        morph: 'happy',
        gaze: 'player',
      },
      {
        kind: 'payoff',
        durationSec: 1.2,
        maxDurationSec: 1.45,
        clip: 'happy_dance',
        clipBySpecies: {
          ptero_mini: 'happy_hop',
        },
        morph: 'happy',
        gaze: 'player',
        sparkle: 'heart',
      },
    ],
    score: (input) => {
      const p = getSpeciesMindProfile(input.speciesId);
      const vanityBoost = input.speciesId === 'rex_baby' || input.speciesId === 'ptero_mini' ? 0.14 : 0.08;
      return 0.64 + p.curiosity * 0.18 + p.boldness * 0.2 + vanityBoost;
    },
  },

  // 2. Knock-Down Wooden Block Tower — classic cheeky Pixar mischief!
  {
    id: 'blocks_cheeky_topple',
    label: 'Cheeky Block Topple',
    category: 'mischief',
    requiresGround: true,
    requiredInterest: 'room_blocks',
    energyDelta: -0.1,
    cooldownSec: 28,
    beats: [
      {
        kind: 'notice',
        durationSec: 0.42,
        maxDurationSec: 0.62,
        clip: 'curious_tilt',
        morph: 'cheeky',
        gaze: 'interest',
        chirpEnergy: 0.65,
      },
      {
        kind: 'approach',
        durationSec: 5.5,
        maxDurationSec: 9.5,
        clip: 'walk',
        morph: 'cheeky',
        gaze: 'interest',
        moveStyle: 'walk',
        stopDistM: 0.11,
      },
      {
        kind: 'cheeky_check',
        durationSec: 0.62,
        maxDurationSec: 0.85,
        clip: 'curious_tilt',
        morph: 'cheeky',
        gaze: 'player',
        chirpEnergy: 0.62,
      },
      {
        kind: 'act',
        durationSec: 1.86,
        maxDurationSec: 2.05,
        clip: 'tower_bash',
        morph: 'cheeky',
        gaze: 'interest',
        propAction: 'knock_blocks',
        propTriggerFrac: 0.49,
        chirpEnergy: 0.92,
        sparkle: 'dust',
      },
      {
        kind: 'payoff',
        durationSec: 1.2,
        maxDurationSec: 1.45,
        clip: 'startle_giggle',
        morph: 'happy',
        gaze: 'player',
        sparkle: 'sparkle',
      },
    ],
    score: (input) => {
      const p = getSpeciesMindProfile(input.speciesId);
      const mischief = input.speciesId === 'rex_baby' || input.speciesId === 'trike_baby' ? 0.16 : 0.08;
      return 0.68 + p.mischief * 0.24 + input.moods.playfulness * 0.16 + mischief;
    },
  },

  // 3. Hanging Starlight Wind-Chime Mobile — vertical spotlight for Brachio & Ptero (+ sky-wonder for Rex/Trike)!
  {
    id: 'mobile_chime_play',
    label: 'Wind-Chime Mobile Play',
    category: 'species_signature',
    requiresGround: true,
    requiredInterest: 'room_mobile',
    energyDelta: -0.06,
    cooldownSec: 26,
    beats: [
      {
        kind: 'notice',
        durationSec: 0.55,
        maxDurationSec: 0.8,
        clip: 'curious_tilt',
        morph: 'curious',
        gaze: 'interest',
        thoughtBubble: 'music_note',
      },
      {
        kind: 'approach',
        durationSec: 5.5,
        maxDurationSec: 9.5,
        clip: 'walk',
        morph: 'curious',
        gaze: 'interest',
        moveStyle: 'walk',
        stopDistM: 0.26,
      },
      {
        kind: 'act',
        durationSec: 1.45,
        maxDurationSec: 1.75,
        clip: 'happy_hop',
        clipBySpecies: {
          brachio_baby: 'neck_stretch',
          ptero_mini: 'wave_hello',
        },
        morph: 'happy',
        gaze: 'interest',
        propAction: 'spin_mobile',
        propTriggerFrac: 0.42,
        chirpEnergy: 0.78,
        sparkle: 'music',
      },
      {
        kind: 'payoff',
        durationSec: 1.2,
        maxDurationSec: 1.45,
        clip: 'happy_dance',
        clipBySpecies: {
          brachio_baby: 'stomp_dance',
          ptero_mini: 'silly_wiggle',
        },
        morph: 'happy',
        gaze: 'sky',
        sparkle: 'sparkle',
      },
    ],
    score: (input) => {
      const p = getSpeciesMindProfile(input.speciesId);
      const heightBonus =
        input.speciesId === 'brachio_baby' || input.speciesId === 'ptero_mini' ? 0.22 : 0.04;
      return 0.64 + p.curiosity * 0.2 + heightBonus;
    },
  },

  // 4. Woven Toy Basket Bubble Raid — cheeky boop pops 3 REAL playable soap bubbles!
  {
    id: 'basket_bubble_raid',
    label: 'Toy Basket Bubble Raid',
    category: 'invite',
    requiresGround: true,
    livingRoomOnly: true,
    requiredInterest: 'room_toy_basket',
    energyDelta: -0.09,
    cooldownSec: 34,
    beats: [
      {
        kind: 'notice',
        durationSec: 0.55,
        maxDurationSec: 0.78,
        clip: 'curious_tilt',
        morph: 'cheeky',
        gaze: 'interest',
        thoughtBubble: 'play_bubbles',
        chirpEnergy: 0.68,
      },
      {
        kind: 'approach',
        durationSec: 5.5,
        maxDurationSec: 9.5,
        clip: 'walk',
        morph: 'cheeky',
        gaze: 'interest',
        moveStyle: 'walk',
        stopDistM: 0.3,
      },
      {
        kind: 'act',
        durationSec: 1.15,
        maxDurationSec: 1.45,
        clip: 'buddy_boop',
        clipBySpecies: {
          trike_baby: 'spar_boop',
        },
        morph: 'cheeky',
        gaze: 'interest',
        propAction: 'poke_toy_basket',
        propTriggerFrac: 0.42,
        chirpEnergy: 0.85,
      },
      {
        kind: 'payoff',
        durationSec: 1.05,
        maxDurationSec: 1.3,
        clip: 'startle_giggle',
        morph: 'happy',
        gaze: 'player',
        sparkle: 'sparkle',
      },
    ],
    score: (input) => {
      const p = getSpeciesMindProfile(input.speciesId);
      return 0.52 + p.mischief * 0.2 + p.sociability * 0.18 + input.moods.playfulness * 0.14;
    },
  },

  // 5. Vintage Record Player Cheeky DJ & Boogie — starts a cozy track or grooves along!
  {
    id: 'record_player_boogie',
    label: 'Record Player Boogie',
    category: 'invite',
    requiresGround: true,
    requiredInterest: 'room_record_player',
    energyDelta: -0.07,
    cooldownSec: 38,
    beats: [
      {
        kind: 'notice',
        durationSec: 0.55,
        maxDurationSec: 0.8,
        clip: 'curious_tilt',
        morph: 'happy',
        gaze: 'interest',
        thoughtBubble: 'music_note',
      },
      {
        kind: 'approach',
        durationSec: 5.5,
        maxDurationSec: 9.5,
        clip: 'walk',
        morph: 'happy',
        gaze: 'interest',
        moveStyle: 'walk',
        stopDistM: 0.36,
      },
      {
        kind: 'act',
        durationSec: 1.25,
        maxDurationSec: 1.55,
        clip: 'buddy_boop',
        clipBySpecies: {
          brachio_baby: 'stomp_dance',
          trike_baby: 'spar_boop',
        },
        morph: 'cheeky',
        gaze: 'interest',
        propAction: 'nudge_record_player',
        propTriggerFrac: 0.4,
        chirpEnergy: 0.76,
        sparkle: 'music',
      },
      {
        kind: 'payoff',
        durationSec: 1.45,
        maxDurationSec: 1.75,
        clip: 'happy_dance',
        clipBySpecies: {
          brachio_baby: 'stomp_dance',
          ptero_mini: 'silly_wiggle',
        },
        morph: 'happy',
        gaze: 'player',
        sparkle: 'music',
      },
    ],
    score: (input) => {
      const p = getSpeciesMindProfile(input.speciesId);
      return 0.48 + p.boldness * 0.18 + p.sociability * 0.18 + input.moods.playfulness * 0.14;
    },
  },

  // 6. Knitted Floor Pouf Squish Bounce
  {
    id: 'pouf_squish_bounce',
    label: 'Floor Pouf Squish',
    category: 'cozy',
    requiresGround: true,
    requiredInterest: 'room_pouf',
    energyDelta: 0.04,
    cooldownSec: 28,
    beats: [
      {
        kind: 'notice',
        durationSec: 0.5,
        maxDurationSec: 0.72,
        clip: 'curious_tilt',
        morph: 'curious',
        gaze: 'interest',
      },
      {
        kind: 'approach',
        durationSec: 5.5,
        maxDurationSec: 9.5,
        clip: 'walk',
        morph: 'happy',
        gaze: 'interest',
        moveStyle: 'walk',
        stopDistM: 0.3,
      },
      {
        kind: 'act',
        durationSec: 1.15,
        maxDurationSec: 1.45,
        clip: 'buddy_boop',
        clipBySpecies: {
          trike_baby: 'spar_boop',
        },
        morph: 'happy',
        gaze: 'interest',
        propAction: 'squish_pouf',
        propTriggerFrac: 0.42,
        sparkle: 'heart',
      },
      {
        kind: 'cheeky_check',
        durationSec: 1.1,
        maxDurationSec: 1.35,
        clip: 'silly_wiggle',
        morph: 'happy',
        gaze: 'player',
        chirpEnergy: 0.7,
      },
    ],
    score: (input) => {
      const p = getSpeciesMindProfile(input.speciesId);
      return 0.46 + p.coziness * 0.22 + input.moods.affection * 0.14;
    },
  },

  // 7. Potted Monstera Leaf Tickle
  {
    id: 'plant_leaf_tickle',
    label: 'Monstera Leaf Tickle',
    category: 'explore',
    requiresGround: true,
    requiredInterest: 'room_plant',
    energyDelta: -0.03,
    cooldownSec: 30,
    beats: [
      {
        kind: 'notice',
        durationSec: 0.55,
        maxDurationSec: 0.78,
        clip: 'curious_tilt',
        morph: 'curious',
        gaze: 'interest',
      },
      {
        kind: 'approach',
        durationSec: 5.5,
        maxDurationSec: 9.5,
        clip: 'walk',
        morph: 'curious',
        gaze: 'interest',
        moveStyle: 'walk',
        stopDistM: 0.34,
      },
      {
        kind: 'act',
        durationSec: 1.1,
        maxDurationSec: 1.35,
        clip: 'curious_tilt',
        clipBySpecies: {
          brachio_baby: 'neck_stretch',
        },
        morph: 'curious',
        gaze: 'interest',
        propAction: 'sniff_plant',
        propTriggerFrac: 0.38,
      },
      {
        kind: 'payoff',
        durationSec: 1.15,
        maxDurationSec: 1.4,
        clip: 'startle_giggle',
        morph: 'happy',
        gaze: 'player',
        chirpEnergy: 0.74,
        sparkle: 'sparkle',
      },
    ],
    score: (input) => {
      const p = getSpeciesMindProfile(input.speciesId);
      const herbivoreBonus =
        input.speciesId === 'trike_baby' || input.speciesId === 'brachio_baby' ? 0.14 : 0.04;
      return 0.46 + p.curiosity * 0.22 + herbivoreBonus;
    },
  },

  // 8. Starlight Projector Globe Constellation Wonder (when constellations are glowing!)
  {
    id: 'star_globe_wonder',
    label: 'Starlight Constellation Wonder',
    category: 'cozy',
    requiresGround: true,
    requiredInterest: 'room_star_globe',
    energyDelta: 0.08,
    cooldownSec: 32,
    beats: [
      {
        kind: 'notice',
        durationSec: 0.65,
        maxDurationSec: 0.9,
        clip: 'curious_tilt',
        morph: 'curious',
        gaze: 'sky',
        thoughtBubble: 'curious_sparkle',
      },
      {
        kind: 'approach',
        durationSec: 5.5,
        maxDurationSec: 9.5,
        clip: 'walk',
        morph: 'cozy',
        gaze: 'interest',
        moveStyle: 'walk',
        stopDistM: 0.4,
      },
      {
        kind: 'act',
        durationSec: 1.65,
        maxDurationSec: 2.0,
        clip: 'happy_dance',
        clipBySpecies: {
          brachio_baby: 'neck_stretch',
          ptero_mini: 'wave_hello',
        },
        morph: 'cozy',
        gaze: 'sky',
        chirpEnergy: 0.6,
        sparkle: 'sparkle',
      },
    ],
    score: (input) => {
      const p = getSpeciesMindProfile(input.speciesId);
      const nightBonus = input.timeOfDay === 'night' || input.timeOfDay === 'sunset' ? 0.2 : 0.06;
      return 0.52 + p.coziness * 0.2 + nightBonus;
    },
  },
];
