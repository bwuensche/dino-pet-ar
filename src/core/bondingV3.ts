import type { SpeciesId } from './species.ts';

export type BondPillar = 'CARE_TOUCH' | 'FEED' | 'PLAY' | 'EXPRESS' | 'COZY_SOCIAL';

export type BondV3Category =
  | 'pet'
  | 'groom'
  | 'feed'
  | 'fetch'
  | 'bubbles'
  | 'fireflies'
  | 'aerial_melon'
  | 'hide_seek'
  | 'trick'
  | 'wearable'
  | 'rest'
  | 'playdate';

export type BondLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const MAX_BOND_LEVEL: BondLevel = 8;

export type BondMilestoneId =
  | 'first_hello'
  | 'first_play_or_feed'
  | 'first_trust_touch'
  | 'first_signature_triumph'
  | 'first_cozy_huddle'
  | 'first_musical_heartbeat'
  | 'first_melody_maker'
  | 'first_golden_rhythm';

export type PetPersonalityQuirk = 'cuddlebug' | 'spark_chaser' | 'foodie' | 'showoff' | 'pack_pal';

export type HerdFamiliarityTier = 'curious_playmates' | 'best_buddies' | 'pack_family';

export interface BondCategoryConfig {
  id: BondV3Category;
  pillar: BondPillar;
  baseBp: number;
  maxCharges: number;
  rechargeSec: number;
  minCooldownSec: number;
}

export interface BondPillarMeta {
  id: BondPillar;
  emoji: string;
  label: string;
}

export interface BondMilestoneMeta {
  id: BondMilestoneId;
  level: BondLevel;
  emoji: string;
  label: string;
  hintBySpecies: Record<SpeciesId, string>;
}

export interface KeepsakeMeta {
  id: string;
  emoji: string;
  label: string;
  colorHex: number;
}

export const ALL_BOND_PILLARS: readonly BondPillar[] = [
  'CARE_TOUCH',
  'FEED',
  'PLAY',
  'EXPRESS',
  'COZY_SOCIAL',
] as const;

export const BOND_PILLAR_META: Record<BondPillar, BondPillarMeta> = {
  CARE_TOUCH: { id: 'CARE_TOUCH', emoji: '🤚', label: 'Care & Cuddle' },
  FEED: { id: 'FEED', emoji: '🫐', label: 'Yummy Snack' },
  PLAY: { id: 'PLAY', emoji: '🎾', label: 'Playtime' },
  EXPRESS: { id: 'EXPRESS', emoji: '⭐', label: 'Tricks & Style' },
  COZY_SOCIAL: { id: 'COZY_SOCIAL', emoji: '🌙', label: 'Cozy & Friends' },
};

export const ALL_BOND_V3_CATEGORIES: readonly BondV3Category[] = [
  'pet',
  'groom',
  'feed',
  'fetch',
  'bubbles',
  'fireflies',
  'aerial_melon',
  'hide_seek',
  'trick',
  'wearable',
  'rest',
  'playdate',
] as const;

export const BOND_V3_CATEGORY_CONFIG: Record<BondV3Category, BondCategoryConfig> = {
  pet: {
    id: 'pet',
    pillar: 'CARE_TOUCH',
    baseBp: 12,
    maxCharges: 3,
    rechargeSec: 360,
    minCooldownSec: 6,
  },
  groom: {
    id: 'groom',
    pillar: 'CARE_TOUCH',
    baseBp: 14,
    maxCharges: 2,
    rechargeSec: 480,
    minCooldownSec: 10,
  },
  feed: {
    id: 'feed',
    pillar: 'FEED',
    baseBp: 14,
    maxCharges: 3,
    rechargeSec: 420,
    minCooldownSec: 8,
  },
  fetch: {
    id: 'fetch',
    pillar: 'PLAY',
    baseBp: 16,
    maxCharges: 3,
    rechargeSec: 360,
    minCooldownSec: 10,
  },
  bubbles: {
    id: 'bubbles',
    pillar: 'PLAY',
    baseBp: 14,
    maxCharges: 3,
    rechargeSec: 360,
    minCooldownSec: 8,
  },
  fireflies: {
    id: 'fireflies',
    pillar: 'PLAY',
    baseBp: 15,
    maxCharges: 3,
    rechargeSec: 360,
    minCooldownSec: 10,
  },
  aerial_melon: {
    id: 'aerial_melon',
    pillar: 'PLAY',
    baseBp: 18,
    maxCharges: 3,
    rechargeSec: 360,
    minCooldownSec: 12,
  },
  hide_seek: {
    id: 'hide_seek',
    pillar: 'PLAY',
    baseBp: 18,
    maxCharges: 2,
    rechargeSec: 420,
    minCooldownSec: 15,
  },
  trick: {
    id: 'trick',
    pillar: 'EXPRESS',
    baseBp: 14,
    maxCharges: 3,
    rechargeSec: 360,
    minCooldownSec: 8,
  },
  wearable: {
    id: 'wearable',
    pillar: 'EXPRESS',
    baseBp: 12,
    maxCharges: 1,
    rechargeSec: 900,
    minCooldownSec: 15,
  },
  rest: {
    id: 'rest',
    pillar: 'COZY_SOCIAL',
    baseBp: 16,
    maxCharges: 2,
    rechargeSec: 480,
    minCooldownSec: 20,
  },
  playdate: {
    id: 'playdate',
    pillar: 'COZY_SOCIAL',
    baseBp: 20,
    maxCharges: 2,
    rechargeSec: 480,
    minCooldownSec: 20,
  },
};

export const BOND_V3_CONSTANTS = {
  stampBp: 25,
  reunionBankPerMissedDay: 25,
  reunionBankMax: 125,
  desireBp: 15,
  desireMaxPerDay: 4,
  desireMinIntervalSec: 180,
  desireMaxIntervalSec: 240,
  softPoolMaxPerDay: 140,
  rollingWindowSize: 6,
  playDigestFeedCharge: 0.3,
  restRefreshPlayCharge: 0.25,
  maxOfflineRefillSec: 86_400,
  keepsakeStepBp: 250,
} as const;

export const BOND_MILESTONES: readonly BondMilestoneMeta[] = [
  {
    id: 'first_hello',
    level: 1,
    emoji: '🥚',
    label: 'Hatch & First Hello',
    hintBySpecies: {
      rex_baby: 'Hatch your Baby T-Rex!',
      ptero_mini: 'Hatch your Mini Pterodactyl!',
      trike_baby: 'Hatch your Baby Triceratops!',
      brachio_baby: 'Hatch your Baby Brachiosaurus!',
    },
  },
  {
    id: 'first_play_or_feed',
    level: 2,
    emoji: '🫐',
    label: 'First Snack or Game',
    hintBySpecies: {
      rex_baby: 'Share a snack or toss a toy together!',
      ptero_mini: 'Toss a fish/berry or play with bubbles!',
      trike_baby: 'Share a crunchy fern or roll a melon!',
      brachio_baby: 'Share a Treetop Leaf-Branch or toss a Flower Ring!',
    },
  },
  {
    id: 'first_trust_touch',
    level: 3,
    emoji: '💛',
    label: 'First Trusting Touch',
    hintBySpecies: {
      rex_baby: 'Give a cozy belly tickle or gentle head rub!',
      ptero_mini: 'Invite a hand/screen perch or groom its crest!',
      trike_baby: 'Scratch its frill/horns or do a palm Play-Spar!',
      brachio_baby: 'Give a Cozy Neck Hug or rub its smooth head dome!',
    },
  },
  {
    id: 'first_signature_triumph',
    level: 4,
    emoji: '🌟',
    label: 'Signature Triumph',
    hintBySpecies: {
      rex_baby: 'Play Tug-of-War Rope, Hide-and-Seek, or Fetch together!',
      ptero_mini: 'Fly through a Sky Hoop, Thermal, or catch a Fish!',
      trike_baby: 'Knock down Melon Bowling pins or Play-Spar!',
      brachio_baby: 'Catch Flower Rings, Peek Over a Table, or Stomp Dance!',
    },
  },
  {
    id: 'first_cozy_huddle',
    level: 5,
    emoji: '🌙',
    label: 'Cozy Nap or Playdate',
    hintBySpecies: {
      rex_baby: 'Share a Cozy Nap or a Multi-Dino Playdate!',
      ptero_mini: 'Share a Cozy Nap or a Multi-Dino Playdate!',
      trike_baby: 'Share a Cozy Nap or a Multi-Dino Playdate!',
      brachio_baby: 'Share a Cozy Nap or a Multi-Dino Playdate!',
    },
  },
  {
    id: 'first_musical_heartbeat',
    level: 6,
    emoji: '🎵',
    label: 'Musical Heartbeat',
    hintBySpecies: {
      rex_baby: 'Share a silly Trick, a yummy Snack, and cozy playtime!',
      ptero_mini: 'Share a silly Trick, a yummy Fish, and cozy playtime!',
      trike_baby: 'Share a silly Trick, a crunchy Fern, and cozy playtime!',
      brachio_baby: 'Share a silly Trick, a treetop Leaf, and cozy playtime!',
    },
  },
  {
    id: 'first_melody_maker',
    level: 7,
    emoji: '🎶',
    label: 'Melody Maker',
    hintBySpecies: {
      rex_baby: 'Perform a Dino Sing-Along or share a Playdate!',
      ptero_mini: 'Perform a Dino Sing-Along or share a Playdate!',
      trike_baby: 'Perform a Dino Sing-Along or share a Playdate!',
      brachio_baby: 'Perform a Dino Sing-Along or share a Playdate!',
    },
  },
  {
    id: 'first_golden_rhythm',
    level: 8,
    emoji: '🌌',
    label: 'Golden Rhythm',
    hintBySpecies: {
      rex_baby: 'Play Musical Rainbow Fetch or jam a cozy rhythm together!',
      ptero_mini: 'Play Musical Rainbow Fetch or soar in a cozy rhythm together!',
      trike_baby: 'Play Musical Rainbow Fetch or bowl & jam together!',
      brachio_baby: 'Play Musical Rainbow Fetch or stomp-dance together!',
    },
  },
] as const;

export const SPECIES_KEEPSAKES: Record<SpeciesId, readonly KeepsakeMeta[]> = {
  rex_baby: [
    { id: 'rex_amber_pebble', emoji: '🟠', label: 'Shiny Amber Pebble', colorHex: 0xf59e0b },
    { id: 'rex_painted_shell', emoji: '🐚', label: 'Painted Eggshell', colorHex: 0x62d9cb },
    { id: 'rex_pinecone', emoji: '🌲', label: 'Cozy Moss Pinecone', colorHex: 0x45b85a },
    { id: 'rex_tooth_charm', emoji: '🦷', label: 'Baby Fang Charm', colorHex: 0xfef3c7 },
    { id: 'rex_berry_jar', emoji: '🫐', label: 'Sweet Berry Jar', colorHex: 0x818cf8 },
    { id: 'rex_sun_pebble', emoji: '☀️', label: 'Sun-Warmed River Stone', colorHex: 0xfbbf24 },
    { id: 'rex_fern_press', emoji: '🌿', label: 'Pressed Fern Leaf', colorHex: 0x34d399 },
    { id: 'rex_bubble_pearl', emoji: '🫧', label: 'Rainbow Bubble Pearl', colorHex: 0x7dd3fc },
    { id: 'rex_firefly_lantern', emoji: '✨', label: 'Firefly Glow Lantern', colorHex: 0xfde047 },
    { id: 'rex_cuddle_blanket', emoji: '🧶', label: 'Soft Nest Yarn', colorHex: 0xfb7185 },
    { id: 'rex_star_fossil', emoji: '⭐', label: 'Starry Spiral Fossil', colorHex: 0xfcd34d },
    { id: 'rex_golden_acorn', emoji: '🌰', label: 'Golden Prehistoric Acorn', colorHex: 0xd97706 },
    // Starlight Harmony & Forever Legend Keepsakes (#13..#24 — covering Lv 7, Lv 8 & beyond!)
    { id: 'rex_rainbow_marimba', emoji: '🎹', label: 'Mini Rainbow Bar', colorHex: 0x38bdf8 },
    { id: 'rex_moonlit_moss', emoji: '🌙', label: 'Moonlit Lagoon Moss', colorHex: 0x2dd4bf },
    { id: 'rex_comet_scale', emoji: '☄️', label: 'Shimmering Comet Scale', colorHex: 0xc084fc },
    { id: 'rex_singalong_bell', emoji: '🎵', label: 'Sing-Along Chime', colorHex: 0xf472b6 },
    { id: 'rex_aurora_quartz', emoji: '💎', label: 'Aurora Lagoon Quartz', colorHex: 0x67e8f9 },
    { id: 'rex_hideout_lantern', emoji: '🏮', label: 'Under-Table Glow Charm', colorHex: 0xfbbf24 },
    { id: 'rex_sunbeam_feather', emoji: '🪶', label: 'Sunbeam Tuft Charm', colorHex: 0xfde047 },
    { id: 'rex_wish_pebble', emoji: '🫧', label: 'Wishing Pond Pebble', colorHex: 0x5eead4 },
    { id: 'rex_playdate_ribbon', emoji: '🎀', label: 'Herd Friendship Ribbon', colorHex: 0xfb7185 },
    { id: 'rex_crystal_crown', emoji: '👑', label: 'Starlight Mini Tiara', colorHex: 0xfcd34d },
    { id: 'rex_nebula_egg', emoji: '🥚', label: 'Starlight Egg Charm', colorHex: 0xa78bfa },
    { id: 'rex_forever_star', emoji: '🌌', label: 'Forever Legend Star', colorHex: 0xc4b5fd },
  ],
  ptero_mini: [
    { id: 'ptero_starry_feather', emoji: '🪶', label: 'Starry Crest Plume', colorHex: 0xfbbf24 },
    { id: 'ptero_amber_gem', emoji: '💎', label: 'Faceted Sky Amber', colorHex: 0xf59e0b },
    { id: 'ptero_silver_scale', emoji: '🐟', label: 'Iridescent Fish Scale', colorHex: 0x38bdf8 },
    { id: 'ptero_cloud_quartz', emoji: '☁️', label: 'Cloud-Tipped Quartz', colorHex: 0xe0f2fe },
    { id: 'ptero_wind_chime', emoji: '🎐', label: 'Thermal Wind Chime', colorHex: 0x67e8f9 },
    { id: 'ptero_hoop_ring', emoji: '⭕', label: 'Mini Sky Hoop Ring', colorHex: 0xfde047 },
    { id: 'ptero_sea_glass', emoji: '🩵', label: 'Lagoon Sea Glass', colorHex: 0x2dd4bf },
    { id: 'ptero_sun_crystal', emoji: '🌟', label: 'High-Roost Sun Shard', colorHex: 0xfcd34d },
    { id: 'ptero_moon_shell', emoji: '🌙', label: 'Crescent Cliff Shell', colorHex: 0xc4b5fd },
    { id: 'ptero_nest_ribbon', emoji: '🎀', label: 'Breeze Silk Ribbon', colorHex: 0xf472b6 },
    { id: 'ptero_compass_stone', emoji: '🧭', label: 'Falconer Lodestone', colorHex: 0xa78bfa },
    { id: 'ptero_aurora_prism', emoji: '🌈', label: 'Aurora Wing Prism', colorHex: 0x93c5fd },
    // Starlight Harmony & Forever Legend Keepsakes (#13..#24)
    { id: 'ptero_sky_ocarina', emoji: '🎵', label: 'Cloudsong Whistle', colorHex: 0x67e8f9 },
    { id: 'ptero_thermal_pinwheel', emoji: '🌀', label: 'Golden Thermal Swirl', colorHex: 0xfbbf24 },
    { id: 'ptero_starlight_quill', emoji: '✨', label: 'Starlight Wing Quill', colorHex: 0xc084fc },
    { id: 'ptero_horizon_opal', emoji: '💎', label: 'Sunrise Cliff Opal', colorHex: 0xf9a8d4 },
    { id: 'ptero_perch_bell', emoji: '🔔', label: 'Falconry Silver Bell', colorHex: 0xe0f2fe },
    { id: 'ptero_rainbow_drop', emoji: '💧', label: 'Rainbow Dewdrop', colorHex: 0x5eead4 },
    { id: 'ptero_comet_ring', emoji: '☄️', label: 'Comet Hoop Medallion', colorHex: 0xfde047 },
    { id: 'ptero_goggle_charm', emoji: '🥽', label: 'Sky-Ace Brass Charm', colorHex: 0xf59e0b },
    { id: 'ptero_wish_feather', emoji: '🪶', label: 'Wishing Pond Plume', colorHex: 0x93c5fd },
    { id: 'ptero_moonbeam_shard', emoji: '🌙', label: 'Moonbeam Roost Gem', colorHex: 0xa78bfa },
    { id: 'ptero_zephyr_knot', emoji: '🎀', label: 'Zephyr Friendship Knot', colorHex: 0x38bdf8 },
    { id: 'ptero_forever_constellation', emoji: '🌌', label: 'Sky Legend Star', colorHex: 0xc4b5fd },
  ],
  trike_baby: [
    { id: 'trike_striped_seed', emoji: '🍈', label: 'Lucky Melon Seed', colorHex: 0x4ade80 },
    { id: 'trike_terracotta_bead', emoji: '🏺', label: 'Sunset Clay Bead', colorHex: 0xea580c },
    { id: 'trike_emerald_frond', emoji: '🌿', label: 'Golden-Tipped Fern', colorHex: 0x22c55e },
    { id: 'trike_bowling_pin', emoji: '🎳', label: 'Mini Wooden Block', colorHex: 0xd97706 },
    { id: 'trike_clover_bloom', emoji: '🌼', label: 'Meadow Buttercup', colorHex: 0xfacc15 },
    { id: 'trike_frill_pebble', emoji: '🪨', label: 'Scalloped Canyon Stone', colorHex: 0xfb923c },
    { id: 'trike_berry_bell', emoji: '🔔', label: 'Boop Brass Bell', colorHex: 0xfbbf24 },
    { id: 'trike_moss_cushion', emoji: '🟢', label: 'Velvet Moss Pillow', colorHex: 0x34d399 },
    { id: 'trike_amber_drop', emoji: '🍯', label: 'Honey Resin Drop', colorHex: 0xf59e0b },
    { id: 'trike_rainbow_quartz', emoji: '🔮', label: 'Playdate Rose Quartz', colorHex: 0xf472b6 },
    { id: 'trike_sun_medallion', emoji: '☀️', label: 'Desert Sun Medallion', colorHex: 0xfde047 },
    { id: 'trike_heart_fossil', emoji: '💛', label: 'Heart-Shaped Ammonite', colorHex: 0xfcd34d },
    // Starlight Harmony & Forever Legend Keepsakes (#13..#24)
    { id: 'trike_canyon_chime', emoji: '🎵', label: 'Canyon Clay Chime', colorHex: 0xfb923c },
    { id: 'trike_star_melon', emoji: '🌟', label: 'Starry Melon Charm', colorHex: 0x4ade80 },
    { id: 'trike_aurora_horn', emoji: '💎', label: 'Sunlit Horn Quartz', colorHex: 0xc084fc },
    { id: 'trike_spar_wreath', emoji: '🌿', label: 'Play-Spar Leaf Wreath', colorHex: 0x22c55e },
    { id: 'trike_rainbow_pin', emoji: '🎳', label: 'Rainbow Strike Block', colorHex: 0x38bdf8 },
    { id: 'trike_sunset_lantern', emoji: '🏮', label: 'Terracotta Glow Lantern', colorHex: 0xea580c },
    { id: 'trike_wish_clover', emoji: '🍀', label: 'Four-Leaf Fern Charm', colorHex: 0x34d399 },
    { id: 'trike_comet_pebble', emoji: '☄️', label: 'Mesa Shooting Stone', colorHex: 0xfbbf24 },
    { id: 'trike_moon_frill', emoji: '🌙', label: 'Crescent Frill Bead', colorHex: 0xc4b5fd },
    { id: 'trike_cape_clasp', emoji: '🦸', label: 'Hero Calf Emblem', colorHex: 0xf43f5e },
    { id: 'trike_harmony_bell', emoji: '🎶', label: 'Herd Harmony Bell', colorHex: 0x67e8f9 },
    { id: 'trike_forever_star', emoji: '🌌', label: 'Canyon Legend Star', colorHex: 0xc4b5fd },
  ],
  brachio_baby: [
    { id: 'brachio_starfruit_seed', emoji: '⭐', label: 'Starfruit Seed', colorHex: 0xfacc15 },
    { id: 'brachio_periwinkle_pebble', emoji: '🩵', label: 'Periwinkle Pebble', colorHex: 0x60a5fa },
    { id: 'brachio_flower_ring', emoji: '🌸', label: 'Woven Flower Ring', colorHex: 0xf472b6 },
    { id: 'brachio_cloud_leaf', emoji: '🌿', label: 'Cloud-Top Leaf', colorHex: 0x4ade80 },
    { id: 'brachio_lavender_dew', emoji: '💧', label: 'Lavender Dewdrop', colorHex: 0xa78bfa },
    { id: 'brachio_stomp_charm', emoji: '🥁', label: 'Gentle Stomp Charm', colorHex: 0x818cf8 },
    { id: 'brachio_buttercream_shell', emoji: '🐚', label: 'Buttercream Shell', colorHex: 0xfef08a },
    { id: 'brachio_canopy_acorn', emoji: '🌰', label: 'Canopy Acorn', colorHex: 0xd97706 },
    { id: 'brachio_bubble_gem', emoji: '🫧', label: 'Rainbow Bubble Gem', colorHex: 0x7dd3fc },
    { id: 'brachio_hum_bell', emoji: '🔔', label: 'Starlight Hum Bell', colorHex: 0xfbbf24 },
    { id: 'brachio_bluebell_ribbon', emoji: '🎀', label: 'Bluebell Ribbon', colorHex: 0x93c5fd },
    { id: 'brachio_sky_ammonite', emoji: '🌌', label: 'Sky-Giant Ammonite', colorHex: 0xc4b5fd },
    // Starlight Harmony & Forever Legend Keepsakes (#13..#24)
    { id: 'brachio_treetop_flute', emoji: '🎵', label: 'Canopy Breeze Flute', colorHex: 0x67e8f9 },
    { id: 'brachio_triple_ring', emoji: '🌺', label: 'Triple-Ring Garland', colorHex: 0xf472b6 },
    { id: 'brachio_cloud_prism', emoji: '💎', label: 'Periwinkle Sky Prism', colorHex: 0x60a5fa },
    { id: 'brachio_ripple_stone', emoji: '✨', label: 'Starlight Ripple Stone', colorHex: 0xc084fc },
    { id: 'brachio_peek_lantern', emoji: '🏮', label: 'Tabletop Peek Lantern', colorHex: 0xfde047 },
    { id: 'brachio_lavender_crown', emoji: '👑', label: 'Gentle Giant Garland', colorHex: 0xa78bfa },
    { id: 'brachio_moon_blossom', emoji: '🌙', label: 'Moonlight Cloud Blossom', colorHex: 0xe0f2fe },
    { id: 'brachio_rainbow_bar', emoji: '🎹', label: 'Meadow Melody Bar', colorHex: 0x5eead4 },
    { id: 'brachio_comet_leaf', emoji: '☄️', label: 'Starfall Canopy Leaf', colorHex: 0xfbbf24 },
    { id: 'brachio_hug_ribbon', emoji: '💛', label: 'Long-Neck Hug Ribbon', colorHex: 0xfef08a },
    { id: 'brachio_aurora_dew', emoji: '🌈', label: 'Aurora Dew Crystal', colorHex: 0x93c5fd },
    { id: 'brachio_forever_star', emoji: '🌌', label: 'Gentle Legend Star', colorHex: 0xc4b5fd },
  ],
};

export interface BondV3State {
  /** Local YYYY-MM-DD of current daily counters. */
  currentDayKey: string;
  /** High-water local day index (immune to DST & backward clock shifts). */
  maxSeenDayIndex: number;
  /** Pillars that earned their Daily Golden Heart Stamp (+25 BP) today. */
  stampsToday: BondPillar[];
  /** Accumulated Welcome-Back Reunion Spark bank (0..125 BP). */
  reunionBank: number;
  /** Extended-Play Soft Pool earned today (0..140 BP). */
  softPoolToday: number;
  /** Number of Expressive Desire Bubbles rewarded today (0..4). */
  desiresRewardedToday: number;
  /** Rolling W=6 ring buffer of recent rewarded action categories. */
  recentCategories: BondV3Category[];
  /** Per-category continuous satiation charges (0..C_max). */
  charges: Record<BondV3Category, number>;
  /** Wall-clock timestamp (ms) when charges were last updated/saved (for offline refill). */
  lastSavedWallMs: number;
  /** Completed First-Moment memory milestones. */
  completedMilestones: BondMilestoneId[];
  /** Cumulative pillar counts for emergent cozy personality quirk flavor. */
  pillarTotals: Record<BondPillar, number>;
  /** Collected post-Lv-5 / milestone keepsake IDs. */
  keepsakes: string[];
}

export type SatiationReason = 'bucket_empty' | 'variety_repeat' | 'daily_pool_full';

export interface BondBoutResult {
  /** Total Bond Points awarded across all 4 channels (0 when satiated/on-cooldown). */
  totalBp: number;
  stampBp: number;
  reunionBp: number;
  desireBp: number;
  actionBp: number;
  pillar: BondPillar;
  category: BondV3Category;
  earnedStamp: boolean;
  usedReunionSpark: boolean;
  fulfilledDesire: boolean;
  /** True when the bout hit 0 BP because satiation/variety/pool was full (still joyful!). */
  satiated: boolean;
  /** Explains *why* satiated so the dino can give a clear diegetic tell (variety nudge vs cozy full). */
  satiationReason: SatiationReason | null;
  /** True when silently ignored by the per-category min bout cooldown. */
  onCooldown: boolean;
  /** True on Treat #3 (last feed charge before tummy is full) for blissful slow-chew cue. */
  slowChewCue: boolean;
  /** True when trying to feed while tummy is already full (charge < 1.0) for full-tummy decline! */
  tummyFullCue: boolean;
  /** Remaining charge in this category's bucket after evaluation. */
  remainingCharge: number;
}

/**
 * DST-safe local calendar day index (integer days since 1970-01-01 in local calendar space).
 * Never affected by 23-hour spring-forward or 25-hour fall-back transitions!
 */
export function getLocalDayIndex(now = new Date()): number {
  const utcDayMs = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.floor(utcDayMs / 86_400_000);
}

export function formatLocalDayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createFullCharges(): Record<BondV3Category, number> {
  return {
    pet: BOND_V3_CATEGORY_CONFIG.pet.maxCharges,
    groom: BOND_V3_CATEGORY_CONFIG.groom.maxCharges,
    feed: BOND_V3_CATEGORY_CONFIG.feed.maxCharges,
    fetch: BOND_V3_CATEGORY_CONFIG.fetch.maxCharges,
    bubbles: BOND_V3_CATEGORY_CONFIG.bubbles.maxCharges,
    fireflies: BOND_V3_CATEGORY_CONFIG.fireflies.maxCharges,
    aerial_melon: BOND_V3_CATEGORY_CONFIG.aerial_melon.maxCharges,
    hide_seek: BOND_V3_CATEGORY_CONFIG.hide_seek.maxCharges,
    trick: BOND_V3_CATEGORY_CONFIG.trick.maxCharges,
    wearable: BOND_V3_CATEGORY_CONFIG.wearable.maxCharges,
    rest: BOND_V3_CATEGORY_CONFIG.rest.maxCharges,
    playdate: BOND_V3_CATEGORY_CONFIG.playdate.maxCharges,
  };
}

export function createEmptyPillarTotals(): Record<BondPillar, number> {
  return {
    CARE_TOUCH: 0,
    FEED: 0,
    PLAY: 0,
    EXPRESS: 0,
    COZY_SOCIAL: 0,
  };
}

export function createInitialBondV3State(now = new Date(), hatched = false): BondV3State {
  const dayKey = formatLocalDayKey(now);
  const dayIndex = getLocalDayIndex(now);
  return {
    currentDayKey: dayKey,
    maxSeenDayIndex: dayIndex,
    stampsToday: [],
    reunionBank: 0,
    softPoolToday: 0,
    desiresRewardedToday: 0,
    recentCategories: [],
    charges: createFullCharges(),
    lastSavedWallMs: now.getTime(),
    completedMilestones: hatched ? ['first_hello'] : [],
    pillarTotals: createEmptyPillarTotals(),
    keepsakes: [],
  };
}

/**
 * Normalizes / migrates a persisted or partial BondV3State safely (never crashes on missing/old fields).
 */
export function normalizeBondV3State(
  raw: Partial<BondV3State> | null | undefined,
  savedLevel: BondLevel,
  hatched: boolean,
  speciesId: SpeciesId,
  keepsakeCountFromXp: number,
  now = new Date(),
): BondV3State {
  const base = createInitialBondV3State(now, hatched);
  if (!raw || typeof raw !== 'object') {
    // Retroactively grant milestones for already-reached levels on v2 -> v3 migration!
    base.completedMilestones = getMilestonesUpToLevel(savedLevel, hatched);
    syncKeepsakesCount(base, speciesId, keepsakeCountFromXp);
    return base;
  }

  const dayKey =
    typeof raw.currentDayKey === 'string' && raw.currentDayKey.length >= 8
      ? raw.currentDayKey
      : base.currentDayKey;
  const maxSeenDayIndex =
    typeof raw.maxSeenDayIndex === 'number' && Number.isFinite(raw.maxSeenDayIndex)
      ? Math.floor(raw.maxSeenDayIndex)
      : base.maxSeenDayIndex;

  const stampsToday = Array.isArray(raw.stampsToday)
    ? raw.stampsToday.filter((p): p is BondPillar => ALL_BOND_PILLARS.includes(p))
    : [];

  const recentCategories = Array.isArray(raw.recentCategories)
    ? raw.recentCategories
        .filter((c): c is BondV3Category => ALL_BOND_V3_CATEGORIES.includes(c))
        .slice(-BOND_V3_CONSTANTS.rollingWindowSize)
    : [];

  const charges = createFullCharges();
  if (raw.charges && typeof raw.charges === 'object') {
    for (const cat of ALL_BOND_V3_CATEGORIES) {
      const val = (raw.charges as Record<string, unknown>)[cat];
      if (typeof val === 'number' && Number.isFinite(val)) {
        charges[cat] = Math.max(0, Math.min(BOND_V3_CATEGORY_CONFIG[cat].maxCharges, val));
      }
    }
  }

  const pillarTotals = createEmptyPillarTotals();
  if (raw.pillarTotals && typeof raw.pillarTotals === 'object') {
    for (const p of ALL_BOND_PILLARS) {
      const val = (raw.pillarTotals as Record<string, unknown>)[p];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        pillarTotals[p] = Math.floor(val);
      }
    }
  }

  const validMilestoneIds = new Set<string>(BOND_MILESTONES.map((m) => m.id));
  const completedMilestones: BondMilestoneId[] = Array.isArray(raw.completedMilestones)
    ? Array.from(
        new Set(raw.completedMilestones.filter((m): m is BondMilestoneId => validMilestoneIds.has(m))),
      )
    : [];
  for (const m of getMilestonesUpToLevel(savedLevel, hatched)) {
    if (!completedMilestones.includes(m)) completedMilestones.push(m);
  }

  const keepsakes: string[] = Array.isArray(raw.keepsakes)
    ? raw.keepsakes.filter((k): k is string => typeof k === 'string' && k.length > 0)
    : [];

  const normalized: BondV3State = {
    currentDayKey: dayKey,
    maxSeenDayIndex,
    stampsToday: Array.from(new Set(stampsToday)),
    reunionBank:
      typeof raw.reunionBank === 'number' && Number.isFinite(raw.reunionBank)
        ? Math.max(0, Math.min(BOND_V3_CONSTANTS.reunionBankMax, Math.round(raw.reunionBank)))
        : 0,
    softPoolToday:
      typeof raw.softPoolToday === 'number' && Number.isFinite(raw.softPoolToday)
        ? Math.max(0, Math.min(BOND_V3_CONSTANTS.softPoolMaxPerDay, raw.softPoolToday))
        : 0,
    desiresRewardedToday:
      typeof raw.desiresRewardedToday === 'number' && Number.isFinite(raw.desiresRewardedToday)
        ? Math.max(0, Math.min(BOND_V3_CONSTANTS.desireMaxPerDay, Math.floor(raw.desiresRewardedToday)))
        : 0,
    recentCategories,
    charges,
    lastSavedWallMs:
      typeof raw.lastSavedWallMs === 'number' && Number.isFinite(raw.lastSavedWallMs)
        ? raw.lastSavedWallMs
        : now.getTime(),
    completedMilestones,
    pillarTotals,
    keepsakes,
  };

  syncKeepsakesCount(normalized, speciesId, keepsakeCountFromXp);
  return normalized;
}

export function getMilestonesUpToLevel(level: BondLevel, hatched: boolean): BondMilestoneId[] {
  if (!hatched) return [];
  const out: BondMilestoneId[] = [];
  for (const m of BOND_MILESTONES) {
    if (m.level <= level) out.push(m.id);
  }
  return out;
}

export function getMilestoneForLevel(level: BondLevel): BondMilestoneMeta {
  return BOND_MILESTONES.find((m) => m.level === level) ?? BOND_MILESTONES[0];
}

export function syncKeepsakesCount(
  state: BondV3State,
  speciesId: SpeciesId,
  targetCount: number,
): KeepsakeMeta | null {
  const catalog = SPECIES_KEEPSAKES[speciesId] ?? SPECIES_KEEPSAKES.rex_baby;
  let newest: KeepsakeMeta | null = null;
  const clampedTarget = Math.max(0, Math.min(catalog.length, targetCount));
  while (state.keepsakes.length < clampedTarget) {
    const next = catalog[state.keepsakes.length];
    if (!next) break;
    if (!state.keepsakes.includes(next.id)) {
      state.keepsakes.push(next.id);
      newest = next;
    } else {
      break;
    }
  }
  return newest;
}

/**
 * Lazy offline charge refill + calendar day rollover (DST-safe, backward-clock-safe).
 * Call on boot, on tab visibility resume, and before evaluating any bout.
 */
export function syncBondV3CalendarAndOfflineRefill(
  state: BondV3State,
  now = new Date(),
  hatched = true,
): { isNewDay: boolean; daysAway: number; reunionAdded: number } {
  const nowWallMs = now.getTime();
  // Offline lazy satiation refill clamped to [0, 86400] s so backward clock shifts never produce negatives!
  const offlineSec = Math.max(
    0,
    Math.min(BOND_V3_CONSTANTS.maxOfflineRefillSec, (nowWallMs - state.lastSavedWallMs) / 1000),
  );
  if (offlineSec > 0) {
    refillCharges(state, offlineSec);
  }
  state.lastSavedWallMs = nowWallMs;

  if (!hatched) {
    state.currentDayKey = formatLocalDayKey(now);
    state.maxSeenDayIndex = Math.max(state.maxSeenDayIndex, getLocalDayIndex(now));
    return { isNewDay: false, daysAway: 0, reunionAdded: 0 };
  }

  const todayIndex = getLocalDayIndex(now);
  const todayKey = formatLocalDayKey(now);

  // High-water guard: only roll over if local calendar day moved strictly forward!
  if (todayIndex > state.maxSeenDayIndex) {
    const daysAway = todayIndex - state.maxSeenDayIndex;
    let reunionAdded = 0;
    if (daysAway >= 2) {
      const prevBank = state.reunionBank;
      state.reunionBank = Math.min(
        BOND_V3_CONSTANTS.reunionBankMax,
        state.reunionBank + (daysAway - 1) * BOND_V3_CONSTANTS.reunionBankPerMissedDay,
      );
      reunionAdded = state.reunionBank - prevBank;
    }
    state.maxSeenDayIndex = todayIndex;
    state.currentDayKey = todayKey;
    state.stampsToday = [];
    state.softPoolToday = 0;
    state.desiresRewardedToday = 0;
    state.recentCategories = [];
    // Fresh morning refills all appetites cleanly!
    state.charges = createFullCharges();
    return { isNewDay: true, daysAway, reunionAdded };
  }

  return { isNewDay: false, daysAway: 0, reunionAdded: 0 };
}

/** Monotonic in-session satiation charge refill (call with frame dt or elapsed monotonic seconds). */
export function refillCharges(state: BondV3State, elapsedSec: number): void {
  if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) return;
  for (const cat of ALL_BOND_V3_CATEGORIES) {
    const cfg = BOND_V3_CATEGORY_CONFIG[cat];
    state.charges[cat] = Math.min(cfg.maxCharges, state.charges[cat] + elapsedSec / cfg.rechargeSec);
  }
}

/** Per-category satiation step multiplier M_sat(c) with strict 0.0 floor. */
export function getSatiationMultiplier(category: BondV3Category, charge: number): number {
  if (charge < 1.0 - 1e-6) return 0.0;
  const cfg = BOND_V3_CATEGORY_CONFIG[category];
  const usedPrior = Math.max(0, Math.ceil(cfg.maxCharges - charge - 1e-6));
  const steps = [1.0, 0.6, 0.3, 0.0];
  return steps[Math.min(usedPrior, steps.length - 1)];
}

/** Rolling W=6 variety multiplier M_var(c, W_6) that kills A/B and A/B/C ping-pong! */
export function getVarietyMultiplier(
  category: BondV3Category,
  recentCategories: readonly BondV3Category[],
): number {
  let count = 0;
  for (let i = 0; i < recentCategories.length; i++) {
    if (recentCategories[i] === category) count += 1;
  }
  if (count === 0) return 1.25;
  if (count === 1) return 1.0;
  if (count === 2) return 0.4;
  return 0.0;
}

/** Soft Daily Extended-Play Pool taper M_pool(P_today) with 140 BP ceiling. */
export function getSoftPoolMultiplier(softPoolToday: number): number {
  if (softPoolToday >= BOND_V3_CONSTANTS.softPoolMaxPerDay - 1e-6) return 0.0;
  if (softPoolToday >= 110) return 0.25;
  if (softPoolToday >= 65) return 0.5;
  return 1.0;
}

/**
 * Evaluates a completed, input-hygiene-verified care bout across all 4 Bonding v3 channels.
 *
 * @param state Mutable per-species BondV3State
 * @param category Completed activity category
 * @param opts.monotonicNowSec Monotonic session clock in seconds (from performance.now() / 1000 or PetBrain clock)
 * @param opts.lastCategoryBoutSec Map/record of last bout monotonic timestamps (in-session only)
 * @param opts.matchesActiveDesire True if this bout fulfills the currently active Expressive Desire Bubble
 * @param opts.now Optional Date for lazy local calendar-day check
 */
export function evaluateBondBout(
  state: BondV3State,
  category: BondV3Category,
  opts: {
    monotonicNowSec: number;
    lastCategoryBoutSec?: Partial<Record<BondV3Category, number>>;
    matchesActiveDesire?: boolean;
    now?: Date;
    skipCalendarSync?: boolean;
  },
): BondBoutResult {
  if (!opts.skipCalendarSync && opts.now) {
    syncBondV3CalendarAndOfflineRefill(state, opts.now, true);
  }

  const cfg = BOND_V3_CATEGORY_CONFIG[category];
  const pillar = cfg.pillar;

  // Silent per-category min bout cooldown (defeats rapid click/tick spam).
  // Never block an unearned Daily Golden Stamp (max 1/day/pillar) or an active Expressive Desire
  // (max 4/day, 180-240s apart) when a player immediately responds after a recent bout!
  const canEarnStamp = !state.stampsToday.includes(pillar);
  const canFulfillDesire =
    Boolean(opts.matchesActiveDesire) && state.desiresRewardedToday < BOND_V3_CONSTANTS.desireMaxPerDay;
  if (opts.lastCategoryBoutSec && !canEarnStamp && !canFulfillDesire) {
    const prevSec = opts.lastCategoryBoutSec[category];
    if (prevSec !== undefined && opts.monotonicNowSec - prevSec < cfg.minCooldownSec - 1e-6) {
      const chargeNow = state.charges[category];
      return {
        totalBp: 0,
        stampBp: 0,
        reunionBp: 0,
        desireBp: 0,
        actionBp: 0,
        pillar,
        category,
        earnedStamp: false,
        usedReunionSpark: false,
        fulfilledDesire: false,
        satiated: chargeNow < 1.0,
        satiationReason: chargeNow < 1.0 ? 'bucket_empty' : null,
        onCooldown: true,
        slowChewCue: false,
        tummyFullCue: category === 'feed' && chargeNow < 1.0,
        remainingCharge: chargeNow,
      };
    }
  }

  const chargeBefore = state.charges[category];
  const tummyFullCue = category === 'feed' && chargeBefore < 1.0 - 1e-6;
  const slowChewCue = category === 'feed' && chargeBefore >= 1.0 - 1e-6 && chargeBefore < 2.0 - 1e-6;

  // Channel 1 — Daily Golden Heart Stamp (+25 BP unconditional for first valid bout in each pillar today)
  let stampBp = 0;
  let reunionBp = 0;
  let earnedStamp = false;
  let usedReunionSpark = false;
  if (!state.stampsToday.includes(pillar)) {
    state.stampsToday.push(pillar);
    stampBp = BOND_V3_CONSTANTS.stampBp;
    earnedStamp = true;

    // Channel 2 — Welcome-Back Reunion Spark (doubles Golden Stamp up to +50 BP while bank > 0!)
    if (state.reunionBank > 0) {
      reunionBp = Math.min(BOND_V3_CONSTANTS.stampBp, state.reunionBank);
      state.reunionBank = Math.max(0, state.reunionBank - reunionBp);
      usedReunionSpark = reunionBp > 0;
    }
  }

  // Channel 3 — Expressive Desire Bubble (+15 BP flat, max 4/day)
  let desireBp = 0;
  let fulfilledDesire = false;
  if (opts.matchesActiveDesire && state.desiresRewardedToday < BOND_V3_CONSTANTS.desireMaxPerDay) {
    desireBp = BOND_V3_CONSTANTS.desireBp;
    state.desiresRewardedToday += 1;
    fulfilledDesire = true;
  }

  // Channel 4 — Satiated Extended-Play Pool (140 BP/day soft cap)
  const mSat = getSatiationMultiplier(category, chargeBefore);
  const mVar = getVarietyMultiplier(category, state.recentCategories);
  const mPool = getSoftPoolMultiplier(state.softPoolToday);

  let actionBp = 0;
  if (mSat > 0 && mVar > 0 && mPool > 0) {
    const raw = cfg.baseBp * mSat * mVar * mPool;
    const remainingPool = Math.max(0, BOND_V3_CONSTANTS.softPoolMaxPerDay - state.softPoolToday);
    actionBp = Math.min(remainingPool, Math.round(raw * 10) / 10);
    state.softPoolToday = Math.min(
      BOND_V3_CONSTANTS.softPoolMaxPerDay,
      Math.round((state.softPoolToday + actionBp) * 10) / 10,
    );
  }

  // Spend 1 satiation charge when the bout had charge available and produced reward
  const totalBp = Math.round((stampBp + reunionBp + desireBp + actionBp) * 10) / 10;
  if (chargeBefore >= 1.0 - 1e-6 && (actionBp > 0 || earnedStamp || fulfilledDesire)) {
    state.charges[category] = Math.max(0, chargeBefore - 1.0);
  }

  // Update rolling W=6 window only on rewarded bouts
  if (totalBp > 0) {
    state.recentCategories.push(category);
    if (state.recentCategories.length > BOND_V3_CONSTANTS.rollingWindowSize) {
      state.recentCategories.shift();
    }
    state.pillarTotals[pillar] = (state.pillarTotals[pillar] ?? 0) + 1;
    if (opts.lastCategoryBoutSec) {
      opts.lastCategoryBoutSec[category] = opts.monotonicNowSec;
    }

    // Cross-category Pokémon-Amie physiology synergies!
    if (pillar === 'PLAY') {
      state.charges.feed = Math.min(
        BOND_V3_CATEGORY_CONFIG.feed.maxCharges,
        state.charges.feed + BOND_V3_CONSTANTS.playDigestFeedCharge,
      );
    } else if (category === 'rest') {
      for (const playCat of ['fetch', 'bubbles', 'fireflies', 'aerial_melon', 'hide_seek'] as const) {
        state.charges[playCat] = Math.min(
          BOND_V3_CATEGORY_CONFIG[playCat].maxCharges,
          state.charges[playCat] + BOND_V3_CONSTANTS.restRefreshPlayCharge,
        );
      }
    }
  }

  const satiated = totalBp <= 0;
  const satiationReason: SatiationReason | null = !satiated
    ? null
    : mPool <= 0
      ? 'daily_pool_full'
      : mVar <= 0
        ? 'variety_repeat'
        : 'bucket_empty';

  return {
    totalBp,
    stampBp,
    reunionBp,
    desireBp,
    actionBp,
    pillar,
    category,
    earnedStamp,
    usedReunionSpark,
    fulfilledDesire,
    satiated,
    satiationReason,
    onCooldown: false,
    slowChewCue,
    tummyFullCue,
    remainingCharge: state.charges[category],
  };
}

/**
 * Picks a friendly alternative category when a child hits the rolling variety repeat limit,
 * letting the dino show a zero-text thought bubble suggesting a fresh game or treat!
 */
export function pickSuggestedVarietyCategory(
  state: BondV3State,
  speciesId: SpeciesId,
  excludeCategory: BondV3Category,
  hasHideout = false,
): BondV3Category {
  const pool: BondV3Category[] =
    speciesId === 'ptero_mini'
      ? ['feed', 'bubbles', 'pet', 'aerial_melon', 'groom', 'trick', 'fetch']
      : speciesId === 'trike_baby'
        ? ['aerial_melon', 'feed', 'bubbles', 'pet', 'groom', 'fetch', 'trick']
        : speciesId === 'brachio_baby'
          ? ['aerial_melon', 'feed', 'bubbles', 'pet', 'groom', 'trick', 'fetch']
          : ['aerial_melon', 'fetch', 'feed', 'bubbles', 'pet', 'fireflies', 'trick'];
  if (hasHideout && speciesId !== 'ptero_mini') {
    pool.push('hide_seek');
  }
  const excludeCareTouch = excludeCategory === 'pet' || excludeCategory === 'groom';
  const isExcluded = (c: BondV3Category): boolean =>
    c === excludeCategory || (excludeCareTouch && (c === 'pet' || c === 'groom'));
  const filtered = pool.filter(
    (c) =>
      !isExcluded(c) && state.charges[c] >= 1.0 - 1e-6 && getVarietyMultiplier(c, state.recentCategories) > 0,
  );
  if (filtered.length > 0) {
    const unstamped = filtered.find((c) => !state.stampsToday.includes(BOND_V3_CATEGORY_CONFIG[c].pillar));
    return unstamped ?? filtered[0];
  }
  return pool.find((c) => !isExcluded(c)) ?? 'bubbles';
}

/**
 * Picks a fresh, species-appropriate category for an Expressive Desire Bubble,
 * strongly preferring categories with >= 1.0 satiation charge and unstamped pillars,
 * and omitting room-dependent categories (like hide_seek) when no hideout table exists.
 */
export function pickDesireCategory(
  state: BondV3State,
  speciesId: SpeciesId,
  rng: () => number,
  playdateActive = false,
  opts?: { hasHideout?: boolean },
): BondV3Category {
  const allowHideSeek = opts?.hasHideout ?? true;
  const speciesPool: BondV3Category[] =
    speciesId === 'ptero_mini'
      ? ['feed', 'pet', 'groom', 'bubbles', 'aerial_melon', 'fetch', 'trick', 'rest']
      : speciesId === 'trike_baby'
        ? ['feed', 'pet', 'groom', 'aerial_melon', 'bubbles', 'fetch', 'hide_seek', 'trick', 'rest']
        : speciesId === 'brachio_baby'
          ? ['feed', 'pet', 'groom', 'aerial_melon', 'bubbles', 'hide_seek', 'trick', 'rest']
          : ['feed', 'pet', 'aerial_melon', 'fetch', 'bubbles', 'fireflies', 'hide_seek', 'trick', 'rest'];

  const roomPool = allowHideSeek ? speciesPool : speciesPool.filter((c) => c !== 'hide_seek');

  if (playdateActive) {
    roomPool.push('playdate');
  }

  // Filter to categories that still have >= 1.0 satiation charge
  const ready = roomPool.filter((c) => state.charges[c] >= 1.0 - 1e-6);
  const candidates = ready.length > 0 ? ready : roomPool;

  // Prefer unstamped pillars first to gently guide kids toward variety!
  const unstamped = candidates.filter((c) => !state.stampsToday.includes(BOND_V3_CATEGORY_CONFIG[c].pillar));
  const finalPool = unstamped.length > 0 ? unstamped : candidates;
  const idx = Math.floor(rng() * finalPool.length) % finalPool.length;
  return finalPool[idx];
}

/** Maps a Bonding v3 category into the dino's dominant emergent cozy personality quirk. */
export function getPersonalityQuirk(state: BondV3State): PetPersonalityQuirk | null {
  let bestPillar: BondPillar | null = null;
  let bestCount = 0;
  let total = 0;
  for (const p of ALL_BOND_PILLARS) {
    const n = state.pillarTotals[p] ?? 0;
    total += n;
    if (n > bestCount) {
      bestCount = n;
      bestPillar = p;
    }
  }
  // Surface an emergent quirk once the player has shared at least 6 meaningful bouts
  if (total < 6 || !bestPillar) return null;
  switch (bestPillar) {
    case 'CARE_TOUCH':
      return 'cuddlebug';
    case 'FEED':
      return 'foodie';
    case 'PLAY':
      return 'spark_chaser';
    case 'EXPRESS':
      return 'showoff';
    case 'COZY_SOCIAL':
      return 'pack_pal';
    default:
      return null;
  }
}

export function getPersonalityQuirkLabel(quirk: PetPersonalityQuirk | null): string {
  switch (quirk) {
    case 'cuddlebug':
      return 'Cuddlebug';
    case 'spark_chaser':
      return 'Spark-Chaser';
    case 'foodie':
      return 'Snack-Lover';
    case 'showoff':
      return 'Little Showoff';
    case 'pack_pal':
      return 'Pack Pal';
    default:
      return '';
  }
}

/**
 * Progressive proxemic orbit distance (meters) from Lv 1 (shy hatchling) -> Lv 8 (forever legend).
 * Directly informs how closely the dinosaur orbits and greets the player!
 */
export function getProxemicOrbitRadius(level: BondLevel): number {
  switch (level) {
    case 1:
      return 1.38;
    case 2:
      return 1.05;
    case 3:
      return 0.72;
    case 4:
      return 0.52;
    case 5:
      return 0.38;
    case 6:
      return 0.36;
    case 7:
      return 0.34;
    case 8:
    default:
      return 0.32;
  }
}

/** Canonical pair key for Pairwise Herd Familiarity between two species. */
export function getHerdPairKey(a: SpeciesId, b: SpeciesId): string {
  return a < b ? `${a}+${b}` : `${b}+${a}`;
}

export function getHerdFamiliarityTier(sharedMoments: number): HerdFamiliarityTier {
  if (sharedMoments >= 7) return 'pack_family';
  if (sharedMoments >= 3) return 'best_buddies';
  return 'curious_playmates';
}

export function getHerdFamiliarityLabel(tier: HerdFamiliarityTier): string {
  switch (tier) {
    case 'pack_family':
      return 'Pack Family';
    case 'best_buddies':
      return 'Best Buddies';
    case 'curious_playmates':
    default:
      return 'Curious Playmates';
  }
}

/** Maps legacy PetBrain categories cleanly onto Bonding v3's 12 calibrated categories. */
export function mapLegacyBondCategory(raw: string): BondV3Category {
  switch (raw) {
    case 'pet':
      return 'pet';
    case 'groom':
      return 'groom';
    case 'feed':
      return 'feed';
    case 'fetch':
      return 'fetch';
    case 'bubbles':
      return 'bubbles';
    case 'firefly':
    case 'fireflies':
      return 'fireflies';
    case 'flight':
    case 'falconry':
    case 'spar':
    case 'bowling':
    case 'snowball':
    case 'tug_rope':
    case 'explore':
    case 'aerial_melon':
      return 'aerial_melon';
    case 'hide_seek':
      return 'hide_seek';
    case 'trick':
    case 'serenade':
    case 'xylophone':
      return 'trick';
    case 'gift':
      return 'pet';
    case 'wearable':
      return 'wearable';
    case 'rest':
      return 'rest';
    case 'playdate':
      return 'playdate';
    default:
      return 'trick';
  }
}
