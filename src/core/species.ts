export type SpeciesId = 'rex_baby';

export interface SpeciesConfig {
  id: SpeciesId;
  displayName: string;
  paletteName: string;
  modelPath: string;
  baseHeightMeters: number;
  /** Scale multiplier applied to base 0.40m rig per bond level (1..5). */
  scaleByBondLevel: Record<1 | 2 | 3 | 4 | 5, number>;
  walkSpeedMps: number;
  runSpeedMps: number;
  turnSpeedRadPerSec: number;
  eggTapsToHatch: number;
  hatchAnimDurationSec: number;
  happyHopDurationSec: number;
}

export const SPECIES_REGISTRY: Record<SpeciesId, SpeciesConfig> = {
  rex_baby: {
    id: 'rex_baby',
    displayName: 'Lagoon Teal Baby T-Rex',
    paletteName: 'Lagoon Teal',
    modelPath: '/assets/models/rex_baby.glb',
    baseHeightMeters: 0.40,
    scaleByBondLevel: {
      1: 0.80, // ~32 cm hatchling
      2: 0.90, // ~36 cm
      3: 1.00, // ~40 cm
      4: 1.075, // ~43 cm
      5: 1.125, // ~45 cm full puppy-sized companion
    },
    walkSpeedMps: 0.42,
    runSpeedMps: 0.85,
    turnSpeedRadPerSec: 4.5,
    eggTapsToHatch: 4,
    hatchAnimDurationSec: 1.65,
    happyHopDurationSec: 0.90,
  },
};

export function getSpeciesConfig(id: SpeciesId): SpeciesConfig {
  return SPECIES_REGISTRY[id];
}
