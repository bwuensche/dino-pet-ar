export type SpeciesId = 'rex_baby' | 'ptero_mini' | 'trike_baby' | 'brachio_baby';
export type LocomotionMode = 'ground' | 'flying';

export const ALL_SPECIES_IDS: readonly SpeciesId[] = [
  'rex_baby',
  'ptero_mini',
  'trike_baby',
  'brachio_baby',
] as const;

export interface SpeciesHighlight {
  emoji: string;
  label: string;
}

export interface SpeciesConfig {
  id: SpeciesId;
  displayName: string;
  shortName: string;
  paletteName: string;
  styleBadge: string;
  tagline: string;
  description: string;
  sizeLabel: string;
  accentHex: string;
  portraitPath: string;
  highlights: readonly SpeciesHighlight[];
  modelPath: string;
  locomotionMode: LocomotionMode;
  canPerchOnHand: boolean;
  baseHeightMeters: number;
  wingspanMeters: number;
  /** Scale multiplier applied to base rig per bond level (1..8). */
  scaleByBondLevel: Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, number>;
  walkSpeedMps: number;
  runSpeedMps: number;
  flightSpeedMps: number;
  cruiseMinHeightM: number;
  cruiseMaxHeightM: number;
  turnSpeedRadPerSec: number;
  eggTapsToHatch: number;
  hatchAnimDurationSec: number;
  happyHopDurationSec: number;
  voicePitchMultiplier: number;
  eggTintHex: number;
}

export const SPECIES_REGISTRY: Record<SpeciesId, SpeciesConfig> = {
  rex_baby: {
    id: 'rex_baby',
    displayName: 'Lagoon Teal Baby T-Rex',
    shortName: 'Baby T-Rex',
    paletteName: 'Lagoon Teal',
    styleBadge: 'Stylized Pixar • Ground Runner',
    tagline: 'Bouncy puppy-sized hunter with huge curiosity',
    description: 'Playful puppy-sized T-Rex that plays tug-of-war, fetches balls, and hops onto couches.',
    sizeLabel: '32–45 cm tall',
    accentHex: '#35a99c',
    portraitPath: './assets/portraits/rex_baby.png',
    highlights: [
      { emoji: '🪢', label: 'Tug-of-War' },
      { emoji: '🎾', label: 'Room Fetch' },
      { emoji: '🛋️', label: 'Couch Hop' },
      { emoji: '🌶️', label: 'Spicy Sneeze' },
    ],
    modelPath: 'assets/models/rex_baby.glb',
    locomotionMode: 'ground',
    canPerchOnHand: false,
    baseHeightMeters: 0.4,
    wingspanMeters: 0.0,
    scaleByBondLevel: {
      1: 0.8, // ~32 cm hatchling
      2: 0.9, // ~36 cm
      3: 1.0, // ~40 cm
      4: 1.075, // ~43 cm
      5: 1.125, // ~45 cm puppy-sized companion
      6: 1.145, // ~45.8 cm Starlight Buddy
      7: 1.165, // ~46.6 cm Harmony Pal
      8: 1.185, // ~47.4 cm Forever Legend (still fits under tables!)
    },
    walkSpeedMps: 0.42,
    runSpeedMps: 0.85,
    flightSpeedMps: 0.0,
    cruiseMinHeightM: 0.0,
    cruiseMaxHeightM: 0.0,
    turnSpeedRadPerSec: 4.5,
    eggTapsToHatch: 4,
    hatchAnimDurationSec: 1.65,
    happyHopDurationSec: 0.9,
    voicePitchMultiplier: 1.0,
    eggTintHex: 0xffffff,
  },
  ptero_mini: {
    id: 'ptero_mini',
    displayName: 'Photorealistic Mini Pterodactyl',
    shortName: 'Mini Pterodactyl',
    paletteName: 'Weathered Ochre & Slate',
    styleBadge: 'Photorealistic • Flyer & Hand Perch',
    tagline: 'Hawk-sized sky flyer that lands right on your palm',
    description:
      'Lifelike hawk-sized pterosaur that soars around your room and lands right on your outstretched hand.',
    sizeLabel: '60–77 cm wingspan',
    accentHex: '#c9853b',
    portraitPath: './assets/portraits/ptero_mini.png',
    highlights: [
      { emoji: '🦅', label: 'Room Flight' },
      { emoji: '✋', label: 'Hand Perch' },
      { emoji: '🐟', label: 'Mid-Air Fish' },
      { emoji: '🌀', label: 'Sky Thermals' },
    ],
    modelPath: 'assets/models/ptero_mini.glb',
    locomotionMode: 'flying',
    canPerchOnHand: true,
    baseHeightMeters: 0.285,
    wingspanMeters: 0.687,
    scaleByBondLevel: {
      1: 0.88, // ~25 cm perched, ~60 cm wingspan (fits neatly on a palm!)
      2: 0.94,
      3: 1.0, // ~28.5 cm perched, ~68.7 cm wingspan
      4: 1.06,
      5: 1.12, // ~32 cm perched, ~77 cm wingspan
      6: 1.135, // ~78 cm wingspan (stays palm-friendly!)
      7: 1.15,
      8: 1.16, // ~79.7 cm wingspan max
    },
    walkSpeedMps: 0.34,
    runSpeedMps: 0.72,
    flightSpeedMps: 1.32,
    cruiseMinHeightM: 0.82,
    cruiseMaxHeightM: 1.68,
    turnSpeedRadPerSec: 4.2,
    eggTapsToHatch: 4,
    hatchAnimDurationSec: 1.6,
    happyHopDurationSec: 0.85,
    voicePitchMultiplier: 1.42,
    eggTintHex: 0xe6cfb2,
  },
  trike_baby: {
    id: 'trike_baby',
    displayName: 'Sunset Terracotta Baby Triceratops',
    shortName: 'Baby Triceratops',
    paletteName: 'Sunset Terracotta',
    styleBadge: 'Cozy Semi-Realistic • Play-Spar & Bowling',
    tagline: 'Sturdy gentle calf that play-spars & bowls melons',
    description:
      'Sturdy baby Triceratops that play-spars your palm, bowls melons into blocks, and loves frill scratches.',
    sizeLabel: '28–39 cm tall',
    accentHex: '#d4633c',
    portraitPath: './assets/portraits/trike_baby.png',
    highlights: [
      { emoji: '🛡️', label: 'Palm Play-Spar' },
      { emoji: '🎳', label: 'Melon Bowling' },
      { emoji: '🌿', label: 'Leafy Fern' },
      { emoji: '💛', label: 'Frill Scratches' },
    ],
    modelPath: 'assets/models/trike_baby.glb',
    locomotionMode: 'ground',
    canPerchOnHand: false,
    baseHeightMeters: 0.34,
    wingspanMeters: 0.0,
    scaleByBondLevel: {
      1: 0.82, // ~28 cm tall hatchling calf
      2: 0.91, // ~31 cm
      3: 1.0, // ~34 cm
      4: 1.07, // ~36.5 cm
      5: 1.14, // ~39 cm sturdy living-room companion
      6: 1.155,
      7: 1.17,
      8: 1.185, // ~40.3 cm Forever Legend (still fits under tables!)
    },
    walkSpeedMps: 0.38,
    runSpeedMps: 0.8,
    flightSpeedMps: 0.0,
    cruiseMinHeightM: 0.0,
    cruiseMaxHeightM: 0.0,
    turnSpeedRadPerSec: 4.2,
    eggTapsToHatch: 4,
    hatchAnimDurationSec: 1.65,
    happyHopDurationSec: 0.92,
    voicePitchMultiplier: 0.86,
    eggTintHex: 0xf0c2a0,
  },
  brachio_baby: {
    id: 'brachio_baby',
    displayName: 'Sky Periwinkle Baby Brachiosaurus',
    shortName: 'Baby Brachio',
    paletteName: 'Sky Periwinkle',
    styleBadge: 'Stylized Pixar • Gentle Long-Neck',
    tagline: 'Tall gentle long-neck that peeks over tables & catches flower rings',
    description:
      'Sweet sky-periwinkle baby Brachiosaurus that stretches high for treetop leaves, peeks over tables, catches flower rings on its neck, and loves cozy hugs.',
    sizeLabel: '38–55 cm tall',
    accentHex: '#5b97eb',
    portraitPath: './assets/portraits/brachio_baby.png',
    highlights: [
      { emoji: '🌿', label: 'Treetop Leaves' },
      { emoji: '⭕', label: 'Neck Ring-Toss' },
      { emoji: '👀', label: 'Table Peek' },
      { emoji: '🤗', label: 'Neck Hugs' },
    ],
    modelPath: 'assets/models/brachio_baby.glb',
    locomotionMode: 'ground',
    canPerchOnHand: false,
    baseHeightMeters: 0.46,
    wingspanMeters: 0.0,
    scaleByBondLevel: {
      1: 0.826, // ~38 cm hatchling
      2: 0.913, // ~42 cm
      3: 1.0, // ~46 cm
      4: 1.065, // ~49 cm
      5: 1.13, // ~52 cm gentle companion
      6: 1.152, // ~53 cm Starlight Buddy
      7: 1.174, // ~54 cm Harmony Pal
      8: 1.196, // ~55 cm Forever Legend
    },
    walkSpeedMps: 0.34,
    runSpeedMps: 0.74,
    flightSpeedMps: 0.0,
    cruiseMinHeightM: 0.0,
    cruiseMaxHeightM: 0.0,
    turnSpeedRadPerSec: 3.8,
    eggTapsToHatch: 4,
    hatchAnimDurationSec: 1.65,
    happyHopDurationSec: 0.96,
    voicePitchMultiplier: 0.74,
    eggTintHex: 0xcfe2ff,
  },
};

export function isValidSpeciesId(value: unknown): value is SpeciesId {
  return typeof value === 'string' && value in SPECIES_REGISTRY;
}

export function getSpeciesConfig(id: SpeciesId): SpeciesConfig {
  return SPECIES_REGISTRY[id] ?? SPECIES_REGISTRY.rex_baby;
}
