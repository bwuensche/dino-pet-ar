import {
  isXylophoneUnlocked,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type PetMood,
  type PetProfile,
  type ThoughtBubbleKind,
  type ThoughtBubbleSource,
  type TrickId,
  type WearableId,
} from './petState.ts';
import { isWearableSeasonallyAvailable } from './seasons.ts';
import type { SpeciesId } from './species.ts';

export type PlayModeChoice = 'auto' | 'live_ar' | 'photo_room' | 'room_3d';
export type ResolvedPlayMode = 'webxr_ar' | 'camera_ar' | 'photo_room' | 'touch_room' | 'desktop';
export type FunDrawerTab = 'play' | 'dressup' | 'room';
export type ToyDockSlotId = 'hand' | 'treats' | 'play_toy' | 'magic';

export type KidToolId =
  | 'hand'
  | 'berry'
  | 'biscuit'
  | 'pepper'
  | 'fish'
  | 'amber'
  | 'fern'
  | 'melon'
  | 'leaf_branch'
  | 'flower_ring'
  | 'ball'
  | 'firefly'
  | 'bubbles'
  | 'snowball';

export interface SpeciesUiTheme {
  accentHex: string;
  accentDarkHex: string;
  ringHex3D: number;
  label: string;
}

export const SPECIES_UI_THEME: Record<SpeciesId, SpeciesUiTheme> = {
  rex_baby: {
    accentHex: '#2ea89c',
    accentDarkHex: '#126167',
    ringHex3D: 0x62d9cb,
    label: 'T-Rex',
  },
  ptero_mini: {
    accentHex: '#cf8839',
    accentDarkHex: '#7c4610',
    ringHex3D: 0xe6a85c,
    label: 'Ptero',
  },
  trike_baby: {
    accentHex: '#d9643c',
    accentDarkHex: '#8f3518',
    ringHex3D: 0xe8835b,
    label: 'Trike',
  },
  brachio_baby: {
    accentHex: '#5b97eb',
    accentDarkHex: '#23509e',
    ringHex3D: 0x7db3ff,
    label: 'Brachio',
  },
};

export interface KidToolMeta {
  id: KidToolId;
  emoji: string;
  label: string;
  shortLabel: string;
}

export const KID_TOOL_META: Record<KidToolId, KidToolMeta> = {
  hand: { id: 'hand', emoji: '🤚', label: 'Pet & Call', shortLabel: 'Pet' },
  berry: { id: 'berry', emoji: '🫐', label: 'Sweet Berry', shortLabel: 'Berry' },
  biscuit: { id: 'biscuit', emoji: '🦴', label: 'Dino Biscuit', shortLabel: 'Biscuit' },
  pepper: { id: 'pepper', emoji: '🌶️', label: 'Spicy Pepper', shortLabel: 'Spicy' },
  fish: { id: 'fish', emoji: '🐟', label: 'Toss Fish', shortLabel: 'Fish' },
  amber: { id: 'amber', emoji: '💎', label: 'Amber Gem', shortLabel: 'Amber' },
  fern: { id: 'fern', emoji: '🌿', label: 'Leafy Fern', shortLabel: 'Fern' },
  melon: { id: 'melon', emoji: '🍈', label: 'Melon Bowl', shortLabel: 'Melon' },
  leaf_branch: { id: 'leaf_branch', emoji: '🌿', label: 'Leaf Branch', shortLabel: 'Leaves' },
  flower_ring: { id: 'flower_ring', emoji: '⭕', label: 'Flower Ring', shortLabel: 'Rings' },
  ball: { id: 'ball', emoji: '🎾', label: 'Fetch Ball', shortLabel: 'Ball' },
  firefly: { id: 'firefly', emoji: '✨', label: 'Firefly', shortLabel: 'Firefly' },
  bubbles: { id: 'bubbles', emoji: '🫧', label: 'Bubbles', shortLabel: 'Bubbles' },
  snowball: { id: 'snowball', emoji: '❄️', label: 'Snowball', shortLabel: 'Snow' },
};

/**
 * Returns the ordered treats for the fixed Slot 1 ("Treats") mini-tray,
 * placing the active species' signature favorite treat FIRST so young kids
 * discover it immediately without scrolling!
 */
export function getTreatToolsForSpecies(speciesId: SpeciesId): KidToolId[] {
  if (speciesId === 'ptero_mini') return ['fish', 'berry', 'pepper'];
  if (speciesId === 'trike_baby') return ['fern', 'berry', 'pepper'];
  if (speciesId === 'brachio_baby') return ['leaf_branch', 'berry', 'pepper'];
  return ['biscuit', 'berry', 'pepper'];
}

/**
 * Returns the ordered play toys for the fixed Slot 2 ("Play Toy") mini-tray,
 * highlighting each species' signature toy first alongside the universal Fetch Ball.
 */
export function getPlayToysForSpecies(speciesId: SpeciesId): KidToolId[] {
  if (speciesId === 'ptero_mini') return ['amber', 'ball'];
  if (speciesId === 'trike_baby') return ['melon', 'ball'];
  if (speciesId === 'brachio_baby') return ['flower_ring', 'ball'];
  return ['ball'];
}

/**
 * Returns the ordered magical / seasonal toys for the fixed Slot 3 ("Magic") mini-tray.
 */
export function getMagicTools(winterSeasonActive: boolean): KidToolId[] {
  return winterSeasonActive ? ['bubbles', 'firefly', 'snowball'] : ['bubbles', 'firefly'];
}

/**
 * Maps any active tool back to its permanent fixed slot index so core buttons never shift
 * (anti-hold-over permanence per kids XR research A5).
 */
export function getDockSlotForTool(tool: KidToolId): ToyDockSlotId {
  if (tool === 'hand') return 'hand';
  if (
    tool === 'berry' ||
    tool === 'biscuit' ||
    tool === 'pepper' ||
    tool === 'fish' ||
    tool === 'fern' ||
    tool === 'leaf_branch'
  ) {
    return 'treats';
  }
  if (tool === 'ball' || tool === 'amber' || tool === 'melon' || tool === 'flower_ring') {
    return 'play_toy';
  }
  return 'magic';
}

export type DockBeaconTarget = ToyDockSlotId | 'fun';

/**
 * Maps an active dino Desire or Milestone Thought Bubble onto its permanent fixed
 * Toy Dock slot so the button can softly glow/beacon WITHOUT ever moving or reordering
 * (respecting A5 spatial permanence + Mayer visual signaling).
 */
export function getDesireDockSlot(
  bubble: ThoughtBubbleKind | null,
  source: ThoughtBubbleSource | null,
): DockBeaconTarget | null {
  if (!bubble) return null;
  if (source !== 'desire' && source !== 'milestone' && source !== 'stamp_hint') {
    return null;
  }
  switch (bubble) {
    case 'food_berry':
    case 'food_fish':
    case 'food_fern':
    case 'food_leaves':
      return 'treats';
    case 'play_ball':
    case 'play_melon':
    case 'play_ring':
      return 'play_toy';
    case 'play_bubbles':
    case 'play_firefly':
    case 'play_snowball':
      return 'magic';
    case 'pet_heart':
    case 'groom_brush':
      return 'hand';
    case 'trick_star':
    case 'music_note':
    case 'wearable_hat':
    case 'play_hide_seek':
    case 'play_sky_hoops':
    case 'play_hand_perch':
    case 'sleep_moon':
    case 'buddy_party':
      return 'fun';
    default:
      return null;
  }
}

export interface PortraitMicroBadge {
  emoji: string;
  tone: 'desire' | 'sleep' | 'hide' | 'gift' | 'full' | 'love' | 'hungry' | 'confused';
}

export function getThoughtBubbleEmoji(kind: ThoughtBubbleKind): string {
  switch (kind) {
    case 'food_berry':
      return '🫐';
    case 'food_fish':
      return '🐟';
    case 'food_fern':
    case 'food_leaves':
      return '🌿';
    case 'play_ball':
      return '⚽';
    case 'play_bubbles':
      return '🫧';
    case 'play_melon':
      return '🍈';
    case 'play_ring':
      return '🌸';
    case 'play_firefly':
      return '✨';
    case 'play_hide_seek':
      return '🙈';
    case 'play_sky_hoops':
      return '⭕';
    case 'play_hand_perch':
      return '🤚';
    case 'play_snowball':
      return '❄️';
    case 'pet_heart':
      return '❤️';
    case 'groom_brush':
      return '✨';
    case 'sleep_moon':
      return '🌙';
    case 'trick_star':
      return '⭐';
    case 'music_note':
      return '🎵';
    case 'wearable_hat':
      return '🎩';
    case 'full_tummy':
      return '😋';
    case 'confused_blocked':
      return '❓';
    case 'buddy_hi':
    case 'buddy_spar':
    case 'buddy_party':
      return '🐾';
    case 'curious_sparkle':
    default:
      return '✨';
  }
}

/**
 * Computes a tiny zero-text micro-badge for a Dino Portrait Medallion so kids can read
 * their dino's live mood/craving at a glance even when it's behind furniture or across the room.
 */
export function getPortraitMicroBadge(params: {
  hatched: boolean;
  state: string;
  mood: PetMood;
  thoughtBubble: ThoughtBubbleKind | null;
  thoughtBubbleSource: ThoughtBubbleSource | null;
  tummyFullness01?: number;
}): PortraitMicroBadge | null {
  if (!params.hatched) return null;
  if (params.state === 'SLEEPING') return { emoji: '💤', tone: 'sleep' };
  if (params.state === 'GIFT_BRING') return { emoji: '🎁', tone: 'gift' };
  if (params.state === 'UNDER_HIDE' || params.state === 'UNDER_PEEK') {
    return { emoji: '🙈', tone: 'hide' };
  }
  if (params.state === 'TABLE_PEEK') return { emoji: '👀', tone: 'hide' };
  if (params.thoughtBubbleSource === 'confused' || params.thoughtBubble === 'confused_blocked') {
    return { emoji: '❓', tone: 'confused' };
  }
  if (params.thoughtBubbleSource === 'full_tummy' || params.thoughtBubble === 'full_tummy') {
    return { emoji: '😋', tone: 'full' };
  }
  if (
    params.thoughtBubble &&
    (params.thoughtBubbleSource === 'desire' || params.thoughtBubbleSource === 'milestone')
  ) {
    return { emoji: getThoughtBubbleEmoji(params.thoughtBubble), tone: 'desire' };
  }
  if (params.mood === 'hungry') return { emoji: '🫐', tone: 'hungry' };
  if (params.mood === 'sleepy') return { emoji: '🌙', tone: 'sleep' };
  if (params.mood === 'affectionate') return { emoji: '❤️', tone: 'love' };
  if ((params.tummyFullness01 ?? 0) >= 0.99) return { emoji: '😋', tone: 'full' };
  return null;
}

export interface NextMysteryUnlock {
  kind: 'trick' | 'wearable' | 'xylophone';
  id: TrickId | WearableId | 'xylophone';
  unlockLevel: number;
  remainingLockedCount: number;
}

/**
 * Replaces frustrating "walls of 12+ disabled locked chips" with a single
 * joyful "Next Surprise!" teaser for the closest upcoming unlock.
 */
export function getNextMysteryTrick(profile: PetProfile): NextMysteryUnlock | null {
  if (!profile.hatched) return null;
  let best: (typeof TRICK_CATALOG)[number] | null = null;
  let lockedCount = 0;
  for (const t of TRICK_CATALOG) {
    if (profile.unlockedTricks.includes(t.id)) continue;
    lockedCount += 1;
    if (!best || t.unlockLevel < best.unlockLevel) {
      best = t;
    }
  }
  const xyloLocked = !isXylophoneUnlocked(profile.bondLevel);
  const totalLocked = lockedCount + (xyloLocked ? 1 : 0);
  if (totalLocked === 0) return null;
  if (best && (!xyloLocked || best.unlockLevel <= 8)) {
    return {
      kind: 'trick',
      id: best.id,
      unlockLevel: best.unlockLevel,
      remainingLockedCount: totalLocked,
    };
  }
  return {
    kind: 'xylophone',
    id: 'xylophone',
    unlockLevel: 8,
    remainingLockedCount: totalLocked,
  };
}

export function getNextMysteryWearable(
  profile: PetProfile,
  winterSeasonActive: boolean,
): NextMysteryUnlock | null {
  if (!profile.hatched) return null;
  let best: (typeof WEARABLE_CATALOG)[number] | null = null;
  let lockedCount = 0;
  for (const w of WEARABLE_CATALOG) {
    if (!isWearableSeasonallyAvailable(w.id, winterSeasonActive)) continue;
    if (profile.unlockedWearables.includes(w.id)) continue;
    lockedCount += 1;
    if (!best || w.unlockLevel < best.unlockLevel) {
      best = w;
    }
  }
  if (!best) return null;
  return {
    kind: 'wearable',
    id: best.id,
    unlockLevel: best.unlockLevel,
    remainingLockedCount: lockedCount,
  };
}

export interface PlayModeCapabilities {
  arSupported: boolean;
  cameraArSupported: boolean;
  isAppleMobile: boolean;
  isHandheldLikely: boolean;
  isQuestHeadset: boolean;
}

/**
 * Resolves the single primary Hero CTA launch mode on the Entry Screen,
 * honoring a returning player's remembered mode whenever supported on this device.
 */
export function resolvePrimaryPlayMode(
  preferred: PlayModeChoice,
  caps: PlayModeCapabilities,
  hasSavedPhotoRoom: boolean,
  littleExplorerMode = false,
): ResolvedPlayMode {
  const canLiveAr = caps.arSupported || caps.cameraArSupported;
  const liveArMode: ResolvedPlayMode = caps.arSupported ? 'webxr_ar' : 'camera_ar';
  const room3dMode: ResolvedPlayMode = caps.isAppleMobile || caps.isHandheldLikely ? 'touch_room' : 'desktop';
  const canPhotoRoom = !caps.isQuestHeadset;

  if (preferred === 'live_ar' && canLiveAr) {
    return liveArMode;
  }
  if (preferred === 'photo_room' && canPhotoRoom) {
    return 'photo_room';
  }
  if (preferred === 'room_3d') {
    return room3dMode;
  }

  // Automatic smart default:
  // - Little Explorer (ages 3–6) on tablets/phones defaults to hands-free Photo Room (if saved) or 3D Room!
  if (littleExplorerMode && !caps.isQuestHeadset && (caps.isHandheldLikely || caps.isAppleMobile)) {
    return hasSavedPhotoRoom ? 'photo_room' : room3dMode;
  }
  if (caps.arSupported) return 'webxr_ar';
  if (caps.isAppleMobile || caps.isHandheldLikely) {
    if (hasSavedPhotoRoom) return 'photo_room';
    return caps.cameraArSupported ? 'camera_ar' : 'touch_room';
  }
  return 'desktop';
}
