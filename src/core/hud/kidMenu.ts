import {
  ALL_BOND_PILLARS,
  BOND_PILLAR_META,
  getMilestoneForLevel,
  getPersonalityQuirk,
  getPersonalityQuirkLabel,
  getSoftPoolMultiplier,
  SPECIES_KEEPSAKES,
  type BondLevel,
  type BondPillar,
} from '../domain/bondingV3.ts';
import {
  getBondProgress,
  getLevelUnlockDetails,
  isWearableAvailableForSpecies,
  isXylophoneUnlocked,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type PetMood,
  type PetProfile,
  type ThoughtBubbleKind,
  type ThoughtBubbleSource,
  type TrickId,
  type WearableId,
  type WearableMeta,
  type WearableSlot,
} from '../domain/petState.ts';
import type { PlayModeChoice } from '../platform/sessionState.ts';
import { getSpeciesConfig, type SpeciesHighlight, type SpeciesId } from '../domain/species.ts';

export type { PlayModeChoice };
export type ResolvedPlayMode = 'webxr_ar' | 'camera_ar' | 'photo_room' | 'touch_room' | 'desktop';
export type ShowcaseBackdropMode = 'camera' | 'photo' | 'living_room';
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
  | 'tug_rope'
  | 'ball'
  | 'firefly'
  | 'bubbles'
  | 'snowball';

export type DesktopTool = KidToolId;

export interface CelebrationToastOptions {
  tone?: 'celebration' | 'info' | 'action';
  /** Short icon/emoji-only badge shown in Little Explorer (3–6) zero-reading mode. */
  iconText?: string;
  /** Optional tappable CTA button right inside the celebration banner (e.g. "👑 Try On!"). */
  actionLabel?: string;
  onAction?: () => void;
}

/** Pure-TS union of all Meta Quest 3 QuickRing3D slot actions (re-exported by `src/render/xrUi/quickRing3D.ts`). */
export type QuickRingAction =
  | 'berry'
  | 'picnic'
  | 'biscuit'
  | 'pepper'
  | 'fish'
  | 'fern'
  | 'leaf_branch'
  | 'flower_ring'
  | 'tug_rope'
  | 'stomp_dance'
  | 'melon'
  | 'hoop'
  | 'amber'
  | 'ball'
  | 'firefly'
  | 'bubbles'
  | 'snowball'
  | 'xylophone'
  | 'tambourine'
  | 'friend_rex'
  | 'friend_ptero'
  | 'friend_trike'
  | 'friend_brachio'
  | 'trick'
  | 'wearable'
  | 'species';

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
  tug_rope: { id: 'tug_rope', emoji: '🪢', label: 'Tug Rope', shortLabel: 'Tug Rope' },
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
  return ['tug_rope', 'ball'];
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
  if (
    tool === 'ball' ||
    tool === 'amber' ||
    tool === 'melon' ||
    tool === 'flower_ring' ||
    tool === 'tug_rope'
  ) {
    return 'play_toy';
  }
  return 'magic';
}

export type DockBeaconTarget = ToyDockSlotId | 'fun';

export type FunActionBeaconId =
  | 'table_hide'
  | 'brachio_peek'
  | 'hoops'
  | 'perch'
  | 'nap'
  | 'xylophone'
  | 'trick_serenade'
  | 'groom'
  | 'party_dance'
  | 'trick_any'
  | 'dressup_any';

export interface DesireActionTarget {
  dockSlot: DockBeaconTarget;
  /** Exact toy inside the open Toy Mini-Tray (for 'treats' | 'play_toy' | 'magic'). */
  trayTool?: KidToolId;
  /** Target tab inside the Fun Drawer (for dockSlot === 'fun', or secondary tab shortcut). */
  funTab?: 'play' | 'dressup';
  /** Exact button or category to beacon inside the open Fun Drawer. */
  funAction?: FunActionBeaconId;
}

/**
 * Maps an active dino Desire, Milestone, or Stamp Hint Thought Bubble onto BOTH its
 * permanent fixed Toy Dock slot AND the exact Toy Mini-Tray item or Fun Drawer tab/action
 * so pre-readers can follow a calm golden visual breadcrumb straight to the exact button
 * WITHOUT ever moving or reordering fixed slots (A5 spatial permanence + Mayer signaling).
 */
export function getDesireActionTarget(
  bubble: ThoughtBubbleKind | null,
  source: ThoughtBubbleSource | null,
  opts?: { speciesId?: SpeciesId; bondLevel?: number },
): DesireActionTarget | null {
  if (!bubble) return null;
  if (source !== 'desire' && source !== 'milestone' && source !== 'stamp_hint') {
    return null;
  }
  switch (bubble) {
    case 'food_berry':
      return { dockSlot: 'treats', trayTool: 'berry' };
    case 'food_fish':
      return { dockSlot: 'treats', trayTool: 'fish' };
    case 'food_fern':
      return { dockSlot: 'treats', trayTool: 'fern' };
    case 'food_leaves':
      return { dockSlot: 'treats', trayTool: 'leaf_branch' };
    case 'play_ball':
      return { dockSlot: 'play_toy', trayTool: 'ball' };
    case 'play_melon':
      return { dockSlot: 'play_toy', trayTool: 'melon' };
    case 'play_ring':
      return { dockSlot: 'play_toy', trayTool: 'flower_ring' };
    case 'play_tug_rope':
      return { dockSlot: 'play_toy', trayTool: 'tug_rope' };
    case 'play_bubbles':
      return { dockSlot: 'magic', trayTool: 'bubbles' };
    case 'play_firefly':
      return { dockSlot: 'magic', trayTool: 'firefly' };
    case 'play_snowball':
      return { dockSlot: 'magic', trayTool: 'snowball' };
    case 'pet_heart':
      return { dockSlot: 'hand' };
    case 'groom_brush':
      return { dockSlot: 'hand', funTab: 'play', funAction: 'groom' };
    case 'trick_star':
      return { dockSlot: 'fun', funTab: 'play', funAction: 'trick_any' };
    case 'music_note': {
      // Xylophone unlocks at Bond Lv 8; for Lv 6–7 milestones beacon Sing-Along (`trick_serenade`),
      // and for Lv < 6 beacon unlocked Tricks so pre-readers never get steered to a hidden button!
      const lv = opts?.bondLevel;
      if (lv !== undefined && lv < 6) {
        return { dockSlot: 'fun', funTab: 'play', funAction: 'trick_any' };
      }
      if (lv !== undefined && lv < 8) {
        return { dockSlot: 'fun', funTab: 'play', funAction: 'trick_serenade' };
      }
      return { dockSlot: 'fun', funTab: 'play', funAction: 'xylophone' };
    }
    case 'wearable_hat':
      return { dockSlot: 'fun', funTab: 'dressup', funAction: 'dressup_any' };
    case 'play_hide_seek':
      return {
        dockSlot: 'fun',
        funTab: 'play',
        funAction: opts?.speciesId === 'brachio_baby' ? 'brachio_peek' : 'table_hide',
      };
    case 'play_sky_hoops':
      return { dockSlot: 'fun', funTab: 'play', funAction: 'hoops' };
    case 'play_hand_perch':
      return { dockSlot: 'fun', funTab: 'play', funAction: 'perch' };
    case 'sleep_moon':
      return { dockSlot: 'fun', funTab: 'play', funAction: 'nap' };
    case 'buddy_party':
    case 'buddy_band':
      return { dockSlot: 'fun', funTab: 'play', funAction: 'party_dance' };
    case 'buddy_pass':
      return { dockSlot: 'play_toy', trayTool: 'ball' };
    case 'buddy_hi':
    case 'buddy_spar':
    case 'confused_blocked':
    case 'curious_sparkle':
    case 'full_tummy':
      return null;
  }
}

/**
 * Maps an active dino Desire or Milestone Thought Bubble onto its permanent fixed
 * Toy Dock slot so the button can softly glow/beacon WITHOUT ever moving or reordering
 * (respecting A5 spatial permanence + Mayer visual signaling).
 */
export function getDesireDockSlot(
  bubble: ThoughtBubbleKind | null,
  source: ThoughtBubbleSource | null,
): DockBeaconTarget | null {
  return getDesireActionTarget(bubble, source)?.dockSlot ?? null;
}

/** Strips keycap digit/symbol combos (e.g. `1️⃣` contains ASCII `1`) before ASCII stripping. */
const KEYCAP_COMBO_RE = /[0-9#*]\uFE0F?\u20E3/g;
const ASCII_TEXT_AND_PUNCT_RE = /[A-Za-z0-9[\](){}<>.,!?;:'"’“”`~@#$%^&*_=+\\|/\-–—•·×]+/g;
const ORPHAN_COMBINING_RE = /(?:^|\s)[\uFE0F\u20E3]+(?=\s|$)/g;

/**
 * Strips all keycap digit/symbol combos, ASCII letters/digits/punctuation, and orphan
 * combining marks so Little Explorer (Ages 3–6) copy contains only pure pictographs/symbols.
 */
export function stripTextToIcons(raw: string): string {
  return raw
    .replace(KEYCAP_COMBO_RE, ' ')
    .replace(ASCII_TEXT_AND_PUNCT_RE, ' ')
    .replace(ORPHAN_COMBINING_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Guarantees a Little Explorer (Ages 3–6) celebration toast contains ZERO English words,
 * letters, or digits — returning a crisp picture story (explicit `iconText` preferred,
 * or sanitized pictograph fallback).
 */
export function formatLittleExplorerToast(text: string, iconText?: string): string {
  if (iconText) {
    const cleanExplicit = stripTextToIcons(iconText);
    if (cleanExplicit.length > 0) return cleanExplicit;
  }
  const extracted = stripTextToIcons(text);
  if (extracted.length === 0) return '✨';
  const tokens = extracted.split(' ').filter((t) => t.length > 0);
  const limited = tokens.slice(0, 3);
  return limited.length === 1 ? `${limited[0]} ✨` : limited.join(' ');
}

/**
 * Formats an optional unlock-toast CTA button (e.g. "👑 Try On!" / "🎪 Try It!")
 * into a pure picture button for Little Explorer (Ages 3–6) with zero words.
 */
export function formatLittleExplorerActionIcon(actionLabel: string): string {
  const clean = stripTextToIcons(actionLabel);
  if (clean.length === 0) return '✨ ▶';
  const first = clean.split(' ')[0];
  return `${first} ▶`;
}

/**
 * Formats the top-bar Bond / Stamp Book badge in Little Explorer (Ages 3–6) mode
 * with zero English text ("Egg", "Lv") or numbers — using pure heart/star/milestone icons.
 */
export function formatLittleExplorerBondBadge(params: {
  hatched: boolean;
  level: number;
  pendingMilestoneEmoji?: string | null;
  keepsakeTier?: number;
  stampsCount?: number;
}): string {
  if (!params.hatched) return '🥚';
  if (params.pendingMilestoneEmoji) return `✨ ${params.pendingMilestoneEmoji}`;
  const gem = params.level >= 6 ? '🌟' : '💛';
  if ((params.keepsakeTier ?? 0) > 0 || (params.stampsCount ?? 0) > 0) {
    return `${gem} ✨`;
  }
  return gem;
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
    case 'play_tug_rope':
      return '🪢';
    case 'play_firefly':
      return '🪲';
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
      return '🪮';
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
    case 'buddy_band':
      return '🥁';
    case 'buddy_pass':
      return '⚽';
    case 'curious_sparkle':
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
  if (params.state === 'TUG_PULL' || params.state === 'TUG_TUMBLE' || params.state === 'TUG_RETURN') {
    return { emoji: '🪢', tone: 'love' };
  }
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

export const WEARABLE_SLOT_ORDER: readonly WearableSlot[] = ['hat', 'neck', 'face'] as const;

/**
 * Research-backed Spatial Permanence ordering for the 3-row Dress-Up wardrobe (`hat`, `neck`, `face`):
 *  - Column 0 (fixed): Active dino's tailored species-exclusive piece (`speciesOnly === speciesId`)
 *  - Columns 1..N (fixed forever): Universal shared wearables in ascending Bond unlock order
 *  - Tail column (Winter only): Seasonal Winter Santa piece — appending at the end guarantees
 *    toggling Winter ON/OFF or switching species NEVER shifts universal wearable coordinates (A5 F14)!
 */
export function getOrderedWearablesBySlot(
  speciesId: SpeciesId,
  winterSeasonActive: boolean,
): Record<WearableSlot, WearableMeta[]> {
  const result: Record<WearableSlot, WearableMeta[]> = { hat: [], neck: [], face: [] };
  for (const slot of WEARABLE_SLOT_ORDER) {
    const speciesPieces: WearableMeta[] = [];
    const universalPieces: WearableMeta[] = [];
    const seasonalPieces: WearableMeta[] = [];
    for (const meta of WEARABLE_CATALOG) {
      if (meta.slot !== slot) continue;
      if (!isWearableAvailableForSpecies(meta, speciesId, winterSeasonActive)) continue;
      if (meta.speciesOnly === speciesId) {
        speciesPieces.push(meta);
      } else if (meta.seasonal) {
        seasonalPieces.push(meta);
      } else {
        universalPieces.push(meta);
      }
    }
    universalPieces.sort((a, b) => a.unlockLevel - b.unlockLevel);
    result[slot] = [...speciesPieces, ...universalPieces, ...seasonalPieces];
  }
  return result;
}

export function getNextMysteryWearable(
  profile: PetProfile,
  winterSeasonActive: boolean,
): NextMysteryUnlock | null {
  if (!profile.hatched) return null;
  let best: (typeof WEARABLE_CATALOG)[number] | null = null;
  let lockedCount = 0;
  for (const w of WEARABLE_CATALOG) {
    if (!isWearableAvailableForSpecies(w, profile.speciesId, winterSeasonActive)) continue;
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

/**
 * Resolves which background should appear behind the 3D Entry Screen showcase dino
 * so clicking Room AR, Photo, or 3D Room immediately previews the matching world!
 */
export function resolveShowcaseBackdropMode(
  resolvedPrimaryMode: ResolvedPlayMode,
  hasSavedPhotoRoom: boolean,
  canPreviewCamera: boolean,
): ShowcaseBackdropMode {
  if (resolvedPrimaryMode === 'photo_room') {
    return hasSavedPhotoRoom ? 'photo' : 'living_room';
  }
  if (resolvedPrimaryMode === 'webxr_ar' || resolvedPrimaryMode === 'camera_ar') {
    return canPreviewCamera ? 'camera' : 'living_room';
  }
  return 'living_room';
}

/** Default time (ms) a hint banner remains visible before fading out if not replaced by a new message. */
export const HINT_AUTO_HIDE_MS = 4500;

export interface HintDisplayOptions {
  /** Keep the hint visible without auto-hiding (e.g. orientation warnings or live debug telemetry). */
  persist?: boolean;
  /** Override auto-hide duration in milliseconds (defaults to `HINT_AUTO_HIDE_MS`). */
  durationMs?: number;
}

export interface HintTimerAdapter {
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  onRender: (text: string, visible: boolean) => void;
}

/**
 * Pure-TS auto-hide controller shared by Desktop `.hint-banner` and Tablet/iOS `.tab-hint-pill`.
 * Any hint message that is not replaced by a different message fades out after `HINT_AUTO_HIDE_MS`,
 * while duplicate re-emissions of the same text (from unrelated HUD ticks) never re-trigger it.
 */
export class AutoHideHintController {
  private readonly adapter: HintTimerAdapter;
  private active = false;
  private text = '';
  private persist = false;
  private durationMs = HINT_AUTO_HIDE_MS;
  private visible = false;
  private timerId: number | null = null;

  constructor(adapter: HintTimerAdapter) {
    this.adapter = adapter;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getCurrentText(): string {
    return this.text;
  }

  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.cancelTimer();
    if (!active) {
      this.visible = false;
      this.adapter.onRender(this.text, false);
      return;
    }
    if (this.text.trim().length === 0) {
      this.visible = false;
      this.adapter.onRender('', false);
      return;
    }
    this.visible = true;
    this.adapter.onRender(this.text, true);
    if (!this.persist) {
      this.scheduleHide(this.durationMs);
    }
  }

  public setHint(text: string, opts?: HintDisplayOptions): void {
    const persist = Boolean(opts?.persist);
    const durationMs = opts?.durationMs ?? HINT_AUTO_HIDE_MS;
    if (this.text === text && this.persist === persist) {
      return;
    }

    this.text = text;
    this.persist = persist;
    this.durationMs = durationMs;
    this.cancelTimer();

    if (text.trim().length === 0) {
      this.visible = false;
      this.adapter.onRender('', false);
      return;
    }

    if (!this.active) {
      this.visible = false;
      this.adapter.onRender(text, false);
      return;
    }

    this.visible = true;
    this.adapter.onRender(text, true);
    if (!persist) {
      this.scheduleHide(durationMs);
    }
  }

  public dispose(): void {
    this.cancelTimer();
  }

  private scheduleHide(ms: number): void {
    this.cancelTimer();
    this.timerId = this.adapter.setTimeout(() => {
      this.timerId = null;
      this.visible = false;
      this.adapter.onRender(this.text, false);
    }, ms);
  }

  private cancelTimer(): void {
    if (this.timerId !== null) {
      this.adapter.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }
}

export interface DinoDetailsRewardItem {
  emoji: string;
  label: string;
}

export interface DinoDetailsNextStage {
  level: BondLevel;
  title: string;
  statusBadge: string;
  isMilestoneReady: boolean;
  rewards: DinoDetailsRewardItem[];
  perkSummary: string;
  tip: string;
}

export interface DinoDetailsOpenStamp {
  pillar: BondPillar;
  emoji: string;
  label: string;
  hint: string;
}

export interface DinoDetailsPillarStat {
  pillar: BondPillar;
  emoji: string;
  label: string;
  count: number;
  barPct: number;
  isTop: boolean;
}

export interface DinoDetailsModel {
  sizeLabel: string;
  sizeSubLabel: string;
  daysTogetherLabel: string;
  tricksUnlocked: number;
  tricksTotal: number;
  wearablesUnlocked: number;
  wearablesTotal: number;
  nextStage: DinoDetailsNextStage | null;
  maxStageKeepsakes: {
    collected: number;
    total: number;
    nextPct: number;
  } | null;
  today: {
    stampsEarned: number;
    openStamps: DinoDetailsOpenStamp[];
    hasReunionBonus: boolean;
    playMoodEmoji: string;
    playMoodText: string;
  };
  personality: {
    quirkLabel: string | null;
    summaryText: string;
    totalMoments: number;
    pillars: DinoDetailsPillarStat[];
  };
  highlights: readonly SpeciesHighlight[];
}

function getOpenStampHint(pillar: BondPillar, speciesId: SpeciesId): string {
  switch (pillar) {
    case 'CARE_TOUCH':
      if (speciesId === 'trike_baby') return 'Pet or scratch its frill';
      if (speciesId === 'ptero_mini') return 'Pet or groom its crest';
      if (speciesId === 'brachio_baby') return 'Pet or give a neck hug';
      return 'Pet or tickle its belly';
    case 'FEED':
      if (speciesId === 'trike_baby') return 'Feed a fern or berry';
      if (speciesId === 'ptero_mini') return 'Toss a fish or berry';
      if (speciesId === 'brachio_baby') return 'Share treetop leaves';
      return 'Share a biscuit or berry';
    case 'PLAY':
      if (speciesId === 'trike_baby') return 'Bowl a melon or toss ball';
      if (speciesId === 'ptero_mini') return 'Fly hoops or pop bubbles';
      if (speciesId === 'brachio_baby') return 'Toss flower rings or ball';
      return 'Play fetch or pop bubbles';
    case 'EXPRESS':
      return 'Try a trick or new outfit';
    case 'COZY_SOCIAL':
      return 'Take a cozy nap or Playdate';
  }
}

/**
 * Pure-TS player-facing Dino Details view model for the Stamp Card's Details toggle (`📊`).
 * Translates Bonding v3 progression, growth, unlocks, daily rhythm, and personality
 * into clear, kid- & parent-friendly insights with zero internal jargon.
 */
export function buildDinoDetailsModel(profile: PetProfile, winterActive = false): DinoDetailsModel {
  const cfg = getSpeciesConfig(profile.speciesId);
  const info = getBondProgress(profile);
  const v3 = profile.bondV3;

  // 1. Current real-world AR size & collection snapshot
  const scaleNow = cfg.scaleByBondLevel[info.level];
  const scaleMax = cfg.scaleByBondLevel[8];
  const isFlyer = cfg.wingspanMeters > 0;
  const nowCm = Math.round((isFlyer ? cfg.wingspanMeters : cfg.baseHeightMeters) * scaleNow * 100);
  const maxCm = Math.round((isFlyer ? cfg.wingspanMeters : cfg.baseHeightMeters) * scaleMax * 100);
  const sizeLabel = isFlyer ? `${nowCm} cm span` : `${nowCm} cm tall`;
  const sizeSubLabel = info.isMaxLevel ? 'Full grown!' : `Grows to ${maxCm} cm`;

  const days = profile.hatched ? Math.max(1, profile.visitDays) : 0;
  const daysTogetherLabel = days === 0 ? 'Egg' : days === 1 ? '1 day' : `${days} days`;

  const tricksTotal = TRICK_CATALOG.length;
  const tricksUnlocked = TRICK_CATALOG.filter((t) => profile.unlockedTricks.includes(t.id)).length;

  const activeWearables = WEARABLE_CATALOG.filter((w) =>
    isWearableAvailableForSpecies(w, profile.speciesId, winterActive),
  );
  const wearablesTotal = activeWearables.length;
  const wearablesUnlocked = activeWearables.filter((w) => profile.unlockedWearables.includes(w.id)).length;

  // 2. Coming Up Next (next Heart Stage preview) or Forever Legend Keepsake progress
  let nextStage: DinoDetailsNextStage | null = null;
  let maxStageKeepsakes: DinoDetailsModel['maxStageKeepsakes'] = null;
  if (!info.isMaxLevel) {
    const nextLevel = (info.level + 1) as BondLevel;
    const unlocks = getLevelUnlockDetails(nextLevel);
    const milestone = getMilestoneForLevel(nextLevel);
    const pct = Math.round(info.progress01 * 100);
    const rewards: DinoDetailsRewardItem[] = [
      ...unlocks.tricks.map((t) => ({ emoji: '🎪', label: t.label })),
      ...unlocks.wearables.map((w) => ({ emoji: '👒', label: w.label })),
    ];
    nextStage = {
      level: nextLevel,
      title: unlocks.title,
      statusBadge: info.pendingMilestone ? 'First Moment ready!' : `${pct}% there`,
      isMilestoneReady: Boolean(info.pendingMilestone),
      rewards,
      perkSummary: unlocks.bonusLabel,
      tip: milestone.hintBySpecies[profile.speciesId],
    };
  } else {
    const catalog = SPECIES_KEEPSAKES[profile.speciesId] ?? SPECIES_KEEPSAKES.rex_baby;
    maxStageKeepsakes = {
      collected: v3.keepsakes.length,
      total: catalog.length,
      nextPct: Math.round(info.progress01 * 100),
    };
  }

  // 3. Today's Guide (actionable open stamps + plain-English cozy play mood)
  const openStamps: DinoDetailsOpenStamp[] = ALL_BOND_PILLARS.filter(
    (pillar) => !v3.stampsToday.includes(pillar),
  ).map((pillar) => {
    const meta = BOND_PILLAR_META[pillar];
    return {
      pillar,
      emoji: meta.emoji,
      label: meta.label,
      hint: getOpenStampHint(pillar, profile.speciesId),
    };
  });

  const poolMul = getSoftPoolMultiplier(v3.softPoolToday);
  let playMoodEmoji = '💛';
  let playMoodText = 'Fresh & eager — every new game boosts friendship fast!';
  if (poolMul <= 0) {
    playMoodEmoji = '🌙';
    playMoodText = 'Cozy-full for today — still loves playing, and fresh stamps return tomorrow!';
  } else if (poolMul <= 0.25) {
    playMoodEmoji = '😌';
    playMoodText = 'Getting cozy — try an open Golden Stamp or a new activity!';
  } else if (poolMul <= 0.5) {
    playMoodEmoji = '😊';
    playMoodText = 'Happy & warming up — mix up snacks, games & tricks for extra hearts!';
  }

  // 4. Personality & Favorite Moments breakdown
  const quirk = getPersonalityQuirk(v3);
  const quirkLabel = getPersonalityQuirkLabel(quirk) || null;
  let totalMoments = 0;
  let maxCount = 0;
  let topPillar: BondPillar | null = null;
  for (const pillar of ALL_BOND_PILLARS) {
    const c = Math.max(0, Math.round(v3.pillarTotals[pillar] ?? 0));
    totalMoments += c;
    if (c > maxCount) {
      maxCount = c;
      topPillar = pillar;
    }
  }
  const pillars: DinoDetailsPillarStat[] = ALL_BOND_PILLARS.map((pillar) => {
    const meta = BOND_PILLAR_META[pillar];
    const count = Math.max(0, Math.round(v3.pillarTotals[pillar] ?? 0));
    return {
      pillar,
      emoji: meta.emoji,
      label: meta.label,
      count,
      barPct: maxCount > 0 ? Math.round((count / maxCount) * 100) : 0,
      isTop: maxCount > 0 && pillar === topPillar,
    };
  });

  const summaryText =
    quirkLabel && topPillar
      ? `${quirkLabel} — loves ${BOND_PILLAR_META[topPillar].label} most!`
      : 'Share a few more moments together to discover your dino’s personality!';

  return {
    sizeLabel,
    sizeSubLabel,
    daysTogetherLabel,
    tricksUnlocked,
    tricksTotal,
    wearablesUnlocked,
    wearablesTotal,
    nextStage,
    maxStageKeepsakes,
    today: {
      stampsEarned: v3.stampsToday.length,
      openStamps,
      hasReunionBonus: v3.reunionBank > 0,
      playMoodEmoji,
      playMoodText,
    },
    personality: {
      quirkLabel,
      summaryText,
      totalMoments,
      pillars,
    },
    highlights: cfg.highlights,
  };
}
