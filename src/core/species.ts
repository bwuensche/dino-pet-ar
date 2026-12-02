export type SpeciesId = 'rex_baby' | 'ptero_mini';
export type LocomotionMode = 'ground' | 'flying';

export const ALL_SPECIES_IDS: readonly SpeciesId[] = ['rex_baby', 'ptero_mini'] as const;

export interface SpeciesConfig {
  id: SpeciesId;
  displayName: string;
  shortName: string;
  paletteName: string;
  styleBadge: string;
  description: string;
  modelPath: string;
  locomotionMode: LocomotionMode;
  canPerchOnHand: boolean;
  baseHeightMeters: number;
  wingspanMeters: number;
  /** Scale multiplier applied to base rig per bond level (1..5). */
  scaleByBondLevel: Record<1 | 2 | 3 | 4 | 5, number>;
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
    description: 'Playful puppy-sized T-Rex that waddles, plays fetch, and hops onto couches.',
    modelPath: 'assets/models/rex_baby.glb',
    locomotionMode: 'ground',
    canPerchOnHand: false,
    baseHeightMeters: 0.40,
    wingspanMeters: 0.0,
    scaleByBondLevel: {
      1: 0.80, // ~32 cm hatchling
      2: 0.90, // ~36 cm
      3: 1.00, // ~40 cm
      4: 1.075, // ~43 cm
      5: 1.125, // ~45 cm full puppy-sized companion
    },
    walkSpeedMps: 0.42,
    runSpeedMps: 0.85,
    flightSpeedMps: 0.0,
    cruiseMinHeightM: 0.0,
    cruiseMaxHeightM: 0.0,
    turnSpeedRadPerSec: 4.5,
    eggTapsToHatch: 4,
    hatchAnimDurationSec: 1.65,
    happyHopDurationSec: 0.90,
    voicePitchMultiplier: 1.0,
    eggTintHex: 0xffffff,
  },
  ptero_mini: {
    id: 'ptero_mini',
    displayName: 'Photorealistic Mini Pterodactyl',
    shortName: 'Mini Pterodactyl',
    paletteName: 'Weathered Ochre & Slate',
    styleBadge: 'Photorealistic • Flyer & Hand Perch',
    description: 'Lifelike hawk-sized pterosaur that soars around your room and lands right on your outstretched hand.',
    modelPath: 'assets/models/ptero_mini.glb',
    locomotionMode: 'flying',
    canPerchOnHand: true,
    baseHeightMeters: 0.285,
    wingspanMeters: 0.687,
    scaleByBondLevel: {
      1: 0.88, // ~25 cm perched, ~60 cm wingspan (fits neatly on a palm!)
      2: 0.94,
      3: 1.00, // ~28.5 cm perched, ~68.7 cm wingspan
      4: 1.06,
      5: 1.12, // ~32 cm perched, ~77 cm wingspan
    },
    walkSpeedMps: 0.34,
    runSpeedMps: 0.72,
    flightSpeedMps: 1.32,
    cruiseMinHeightM: 0.82,
    cruiseMaxHeightM: 1.68,
    turnSpeedRadPerSec: 4.2,
    eggTapsToHatch: 4,
    hatchAnimDurationSec: 1.60,
    happyHopDurationSec: 0.85,
    voicePitchMultiplier: 1.42,
    eggTintHex: 0xe6cfb2,
  },
};

export function isValidSpeciesId(value: unknown): value is SpeciesId {
  return typeof value === 'string' && value in SPECIES_REGISTRY;
}

export function getSpeciesConfig(id: SpeciesId): SpeciesConfig {
  return SPECIES_REGISTRY[id] ?? SPECIES_REGISTRY.rex_baby;
}
