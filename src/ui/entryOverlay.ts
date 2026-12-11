import type { XrCapabilityReport } from '../xr/xrSession.ts';
import {
  getBondProgress,
  getPetDisplayName,
  isXylophoneUnlocked,
  MAX_PET_NICKNAME_LENGTH,
  PET_NICKNAME_PRESETS,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type PetProfile,
  type TrickId,
  type WearableId,
} from '../core/petState.ts';
import {
  getActivePlayerProfile,
  getProfileAvatarEmoji,
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYER_PROFILES,
  PROFILE_AVATARS,
  PROFILE_COLORS,
  type PetRosterSave,
  type PlayerProfile,
  type PlayerProfilesSave,
  type ProfileAvatarId,
} from '../core/saveStore.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/species.ts';
import { isWearableSeasonallyAvailable } from '../core/seasons.ts';
import { summarizeSavedRoom, type SavedRoomScan } from '../core/roomScanStore.ts';
import { summarizePhotoRoom, type SavedPhotoRoom } from '../core/photoRoomStore.ts';
import { getPwaInstallGuide, type PwaGuideTab, type PwaInstallUiState } from '../core/pwaInstall.ts';
import type { ShowcaseStageRect } from '../core/showcaseCamera.ts';
import type { NativeInstallOutcome } from './pwaController.ts';

import type { HandPerchSide } from '../core/petBrain.ts';

export type DesktopTool =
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

export interface OverlayCallbacks {
  onEnterAr: () => Promise<void>;
  onEnterArWithRoomScan: () => Promise<void>;
  onEnterCameraAr: () => Promise<void>;
  onOpenPhotoPlayroom: () => void;
  onEnterTouchRoom: () => void;
  onEnterDesktop: () => void;
  onSelectSpecies: (speciesId: SpeciesId) => Promise<void>;
  onSelectProfile: (profileId: string) => Promise<void>;
  onCreateProfile: (input: { name: string; avatar: ProfileAvatarId; colorHex: string }) => Promise<void>;
  onUpdateProfile: (
    profileId: string,
    patch: { name: string; avatar: ProfileAvatarId; colorHex: string },
  ) => void;
  onDeleteProfile: (profileId: string) => Promise<boolean>;
  onRenamePet: (speciesId: SpeciesId, nickname: string | null) => void;
  onTogglePlaydate: () => Promise<boolean>;
  onTriggerPartyChorus: () => void;
  onPicnicScatter: () => void;
  onGatherPose: () => void;
  onCapturePhoto: () => void;
  onShowcaseGreet: () => void;
  onResetEgg: (speciesId?: SpeciesId) => void;
  onHappyHop: () => void;
  onToggleCouchHop: () => void;
  onToggleTableHide: () => void;
  onToggleXylophone: () => void;
  onToggleHandPerch: (side: HandPerchSide) => boolean;
  onClapRecall: () => void;
  onSpawnThermal: () => void;
  onSpawnHoops: () => void;
  onGroomPreen: () => void;
  onHighRoost: () => void;
  onWallCling: () => void;
  onCommandTakeoff: () => void;
  onPlaySpar: () => void;
  onSpawnMelonBowling: () => void;
  onBrachioTablePeek: () => void;
  onBrachioNeckHug: () => void;
  onBrachioStompDance: () => void;
  onToggleRoomDebug: () => boolean;
  onTogglePhotoBackdrop: () => boolean;
  onToggleNap: () => void;
  onSelectTool: (tool: DesktopTool) => void;
  onTriggerTrick: (trickId: TrickId) => void;
  onToggleWearable: (wearableId: WearableId) => void;
  onToggleMute: () => boolean;
  onShowMenu: () => void;
  onOpenStampCard: () => void;
  onTriggerNativeInstall: () => Promise<NativeInstallOutcome>;
  onApplyPwaUpdate: () => void;
  onSetMasterVolume: (volume01: number) => void;
  onSetBreakTimerMin: (minutes: number) => void;
  onClearSavedRoomScans: () => void;
  onClearAllPhotoRooms: () => void;
  onResetAllDeviceData: () => void;
}

const TOOL_BUTTONS: Array<{ id: DesktopTool; key: string; label: string }> = [
  { id: 'hand', key: '1', label: 'Pet / Call' },
  { id: 'berry', key: '2', label: 'Berry' },
  { id: 'biscuit', key: '3', label: 'Biscuit' },
  { id: 'pepper', key: '4', label: 'Spicy Pepper' },
  { id: 'ball', key: '5', label: 'Fetch Ball' },
  { id: 'firefly', key: '6', label: 'Firefly' },
  { id: 'bubbles', key: 'U', label: '🫧 Bubbles' },
  { id: 'snowball', key: 'O', label: '❄️ Snowball' },
  { id: 'fish', key: '7', label: 'Toss Fish' },
  { id: 'amber', key: '8', label: 'Amber Gem' },
  { id: 'fern', key: '9', label: 'Leafy Fern' },
  { id: 'melon', key: '0', label: 'Melon Bowl' },
  { id: 'leaf_branch', key: 'A', label: '🌿 Leaf Branch' },
  { id: 'flower_ring', key: 'D', label: '🌸 Ring Toss' },
];

export class EntryOverlay {
  private readonly backdrop: HTMLDivElement;
  private readonly stageHud: HTMLDivElement;
  private readonly arBtn: HTMLButtonElement;
  private readonly scanRoomArBtn: HTMLButtonElement;
  private readonly photoRoomBtn: HTMLButtonElement;
  private readonly heroMainText: HTMLSpanElement;
  private readonly heroSubText: HTMLSpanElement;
  private readonly secondaryBtn: HTMLButtonElement;
  private forceShowScanRoomBtn = false;
  private savedRoomScan: SavedRoomScan | null = null;
  private savedPhotoRoom: SavedPhotoRoom | null = null;
  private savedPhotoRoomCount = 0;
  private readonly statusLine: HTMLParagraphElement;
  private readonly spotlightKicker: HTMLSpanElement;
  private readonly spotlightName: HTMLElement;
  private readonly spotlightRenameBtn: HTMLButtonElement;
  private readonly spotlightStats: HTMLSpanElement;
  private readonly stageGreetBtn: HTMLButtonElement;
  private readonly powersLabel: HTMLDivElement;
  private readonly powersGrid: HTMLDivElement;
  private readonly kidStrip: HTMLDivElement;
  private readonly editActiveKidBtn: HTMLButtonElement;
  private readonly renameEntryBtn: HTMLButtonElement;
  private readonly kidModal: HTMLDivElement;
  private readonly kidModalTitle: HTMLElement;
  private readonly kidNameInput: HTMLInputElement;
  private readonly kidAvatarGrid: HTMLDivElement;
  private readonly kidColorGrid: HTMLDivElement;
  private readonly kidSaveBtn: HTMLButtonElement;
  private readonly kidDeleteBtn: HTMLButtonElement;
  private readonly nickModal: HTMLDivElement;
  private readonly nickModalTitle: HTMLElement;
  private readonly nickModalPortrait: HTMLImageElement;
  private readonly nickInput: HTMLInputElement;
  private readonly nickPresetsWrap: HTMLDivElement;
  private readonly nickSaveBtn: HTMLButtonElement;
  private readonly nickClearBtn: HTMLButtonElement;
  private readonly installAppBtn: HTMLButtonElement;
  private readonly pwaUpdateBanner: HTMLDivElement;
  private readonly pwaUpdateRefreshBtn: HTMLButtonElement;
  private readonly pwaUpdateDismissBtn: HTMLButtonElement;
  private pwaUpdateDismissed = false;
  private readonly pwaModal: HTMLDivElement;
  private readonly pwaBadge: HTMLSpanElement;
  private readonly pwaTitle: HTMLElement;
  private readonly pwaSubtitle: HTMLParagraphElement;
  private readonly pwaStepsList: HTMLOListElement;
  private readonly pwaTipBox: HTMLDivElement;
  private readonly pwaNativeBtn: HTMLButtonElement;
  private readonly pwaTabButtons = new Map<PwaGuideTab, HTMLButtonElement>();
  private latestPwaState: PwaInstallUiState | null = null;
  private activePwaTab: PwaGuideTab = 'android';
  private readonly menuMuteBtn: HTMLButtonElement;
  private readonly resetEntryBtn: HTMLButtonElement;
  private readonly grownUpBtn: HTMLButtonElement;
  private readonly questSafetyNote: HTMLDivElement;
  private readonly grownUpModal: HTMLDivElement;
  private readonly grownUpVolRange: HTMLInputElement;
  private readonly grownUpVolLabel: HTMLSpanElement;
  private readonly grownUpTimerButtons = new Map<number, HTMLButtonElement>();
  private readonly grownUpClearScansBtn: HTMLButtonElement;
  private readonly grownUpClearPhotosBtn: HTMLButtonElement;
  private readonly grownUpResetAllBtn: HTMLButtonElement;
  private readonly grownUpStatus: HTMLParagraphElement;
  private grownUpArmedAction: 'scans' | 'photos' | 'all' | null = null;
  private grownUpArmTimer: number | null = null;
  private grownUpVolume01 = 0.85;
  private grownUpBreakTimerMin = 0;
  private readonly resetModal: HTMLDivElement;
  private readonly resetModalSub: HTMLParagraphElement;
  private readonly resetDinoList: HTMLDivElement;
  private readonly desktopHud: HTMLDivElement;
  private readonly hintBanner: HTMLDivElement;
  private readonly bondToast: HTMLDivElement;
  private readonly bondBarWrap: HTMLDivElement;
  private readonly bondBarFill: HTMLDivElement;
  private readonly bondBarText: HTMLSpanElement;
  private toastTimer: number | null = null;
  private bondPulseTimer: number | null = null;
  private deleteKidArmTimer: number | null = null;
  private deleteKidArmed = false;
  private kidModalMode: 'create' | 'edit' = 'create';
  private kidModalTargetId: string | null = null;
  private kidModalAvatar: ProfileAvatarId = 'dino';
  private kidModalColor: string = PROFILE_COLORS[0];
  private latestProfiles: PlayerProfilesSave | null = null;
  private isSwitchingProfile = false;
  private readonly callbacks: OverlayCallbacks;
  private readonly muteBtn: HTMLButtonElement;
  private readonly debugBtn: HTMLButtonElement;
  private readonly photoBgBtn: HTMLButtonElement;
  private readonly rightPerchBtn: HTMLButtonElement;
  private readonly leftPerchBtn: HTMLButtonElement;
  private readonly clapBtn: HTMLButtonElement;
  private readonly thermalBtn: HTMLButtonElement;
  private readonly hoopsBtn: HTMLButtonElement;
  private readonly groomBtn: HTMLButtonElement;
  private readonly roostBtn: HTMLButtonElement;
  private readonly wallClingBtn: HTMLButtonElement;
  private readonly flyBtn: HTMLButtonElement;
  private readonly sparBtn: HTMLButtonElement;
  private readonly melonBtn: HTMLButtonElement;
  private readonly brachioPeekBtn: HTMLButtonElement;
  private readonly brachioHugBtn: HTMLButtonElement;
  private readonly brachioStompBtn: HTMLButtonElement;
  private readonly couchBtn: HTMLButtonElement;
  private readonly tableHideBtn: HTMLButtonElement;
  private readonly xylophoneBtn: HTMLButtonElement;
  private readonly playdateEntryBtn: HTMLButtonElement;
  private readonly playdateHudBtn: HTMLButtonElement;
  private readonly partyHudBtn: HTMLButtonElement;
  private readonly picnicHudBtn: HTMLButtonElement;
  private readonly gatherHudBtn: HTMLButtonElement;
  private readonly snapPhotoHudBtn: HTMLButtonElement;
  private lastPhotoReady = false;
  private readonly stateReadout: HTMLSpanElement;
  private readonly unlockStrip: HTMLDivElement;
  private readonly entrySpeciesCards = new Map<SpeciesId, HTMLButtonElement>();
  private readonly entrySpeciesName = new Map<SpeciesId, HTMLElement>();
  private readonly entrySpeciesStatus = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpFill = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpWrap = new Map<SpeciesId, HTMLSpanElement>();
  private readonly hudSpeciesButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly toolButtons = new Map<DesktopTool, HTMLButtonElement>();
  private readonly trickButtons = new Map<TrickId, HTMLButtonElement>();
  private readonly wearableButtons = new Map<WearableId, HTMLButtonElement>();
  private activeTool: DesktopTool = 'hand';
  private activeSpeciesId: SpeciesId = 'rex_baby';
  private winterSeasonActive = false;
  private isSwitchingSpecies = false;
  private latestRoster: PetRosterSave | null = null;
  private lastCapabilities: XrCapabilityReport | null = null;
  private friendlyStatusMessage = '';

  constructor(container: HTMLElement, initialSpeciesId: SpeciesId, callbacks: OverlayCallbacks) {
    this.activeSpeciesId = initialSpeciesId;
    this.callbacks = callbacks;

    const speciesCardsHtml = ALL_SPECIES_IDS.map((sid) => {
      const cfg = getSpeciesConfig(sid);
      return `
        <button class="species-card${sid === initialSpeciesId ? ' active' : ''}" data-species="${sid}" type="button">
          <span class="species-portrait-wrap species-portrait-${sid}">
            <img class="species-portrait" src="${cfg.portraitPath}" alt="${cfg.displayName}" loading="eager" decoding="async" />
          </span>
          <span class="species-card-body">
            <span class="species-card-top">
              <strong data-species-name="${sid}">${cfg.shortName}</strong>
              <span class="species-status-pill" data-species-status="${sid}">🥚 Ready to Hatch</span>
            </span>
            <span class="species-tagline">${cfg.tagline}</span>
            <span class="species-mini-xp hidden" data-species-xp-wrap="${sid}">
              <span class="species-mini-xp-fill" data-species-xp-fill="${sid}"></span>
            </span>
          </span>
        </button>
      `;
    }).join('');

    const avatarButtonsHtml = PROFILE_AVATARS.map(
      (a) =>
        `<button type="button" class="kid-avatar-opt" data-avatar-opt="${a.id}" aria-label="${a.label}" title="${a.label}">${a.emoji}</button>`,
    ).join('');

    const colorSwatchesHtml = PROFILE_COLORS.map(
      (hex) =>
        `<button type="button" class="kid-color-opt" data-color-opt="${hex}" style="--swatch:${hex}" aria-label="Color ${hex}"></button>`,
    ).join('');

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'overlay-backdrop';
    this.backdrop.dataset.species = initialSpeciesId;
    this.backdrop.innerHTML = `
      <div class="menu-stage-hud">
        <div class="stage-top-brand">
          <div class="brand-mark">
            <span class="brand-egg" aria-hidden="true">🦖</span>
            <div class="brand-text">
              <span class="brand-title">AR Dino Pet</span>
              <span class="brand-sub">Living Room Mixed Reality Companions</span>
            </div>
          </div>
        </div>

        <div class="stage-bottom-spotlight">
          <div class="spotlight-card" id="stage-spotlight-card">
            <div class="spotlight-meta">
              <span class="spotlight-kicker" id="spotlight-kicker"></span>
              <div class="spotlight-name-row">
                <strong class="spotlight-name" id="spotlight-name"></strong>
                <button class="spotlight-rename-btn" id="btn-spotlight-rename" type="button" title="Name this dino" aria-label="Name this dino">✏️</button>
              </div>
              <span class="spotlight-stats" id="spotlight-stats"></span>
            </div>
            <button class="stage-greet-btn" id="btn-stage-greet" type="button">
              <span class="greet-icon" aria-hidden="true">👋</span>
              <span>Say Hi!</span>
            </button>
          </div>
          <div class="stage-orbit-tip">✨ Drag anywhere to spin • Tap your dino to wave!</div>
        </div>
      </div>

      <aside class="launch-deck" aria-label="Choose player profile, dinosaur, and play">
        <div class="deck-header">
          <div class="deck-mobile-brand">
            <span class="brand-title-sm">🦖 AR Dino Pet</span>
          </div>
          <div class="kid-bar">
            <div class="kid-bar-top">
              <span class="kid-bar-label">Who's Playing?</span>
              <button class="kid-edit-link" id="btn-edit-active-kid" type="button">✏️ Edit Player</button>
            </div>
            <div class="kid-profile-strip" id="kid-profile-strip"></div>
          </div>
          <h1>Pick Your Dino</h1>
          <p class="deck-lead">Hatch, pet, feed &amp; play right in your living room.</p>
        </div>

        <div class="species-picker" id="entry-species-picker">
          ${speciesCardsHtml}
        </div>

        <button class="playdate-entry-btn" id="btn-entry-playdate" type="button">
          <span class="playdate-emoji" aria-hidden="true">🐾</span>
          <span class="playdate-text" id="entry-playdate-text">Playdate Mode: Off (Hatch 2+ eggs)</span>
        </button>

        <div class="powers-panel" id="species-powers-panel">
          <div class="powers-label" id="species-powers-label">Signature Play</div>
          <div class="powers-grid" id="species-powers-grid"></div>
        </div>

        <div class="btn-stack">
          <button class="btn btn-hero" id="btn-enter-ar" type="button" disabled>
            <span class="btn-hero-main" id="btn-hero-main">Checking AR…</span>
            <span class="btn-hero-sub" id="btn-hero-sub">Detecting your device…</span>
          </button>
          <button class="btn btn-scan-ar hidden" id="btn-scan-room-ar" type="button">
            🔍 Scan Room &amp; Play AR
          </button>
          <button class="btn btn-photo-room" id="btn-photo-playroom" type="button">
            🖼️ Photo Playroom • Lay Tablet Flat!
          </button>
          <button class="btn btn-secondary hidden" id="btn-enter-desktop" type="button">
            🏠 Play in 3D Living Room
          </button>
        </div>

        <div class="quest-safety-note hidden" id="quest-safety-note">
          <strong>🥽 Grown-Ups:</strong> Meta Quest is for ages 10+ (parent-managed, proper IPD fit). For younger kids, open this link on a tablet for hands-free 🖼️ Photo Playroom! Clear 2×2 m floor + overhead fans/lights &amp; take 15-min precautionary breaks.
        </div>

        <div class="deck-footer">
          <div class="pwa-update-banner hidden" id="pwa-update-banner" role="status" aria-live="polite">
            <span class="pwa-update-text">✨ New update ready!</span>
            <div class="pwa-update-actions">
              <button type="button" class="pwa-update-btn" id="btn-pwa-update-refresh">🔄 Refresh</button>
              <button type="button" class="pwa-update-dismiss" id="btn-pwa-update-dismiss" aria-label="Dismiss update notice" title="Later">✕</button>
            </div>
          </div>
          <p class="status-line" id="xr-status-line"></p>
          <div class="deck-utils">
            <button class="util-btn util-install" id="btn-install-app" type="button">📲 Save as App</button>
            <button class="util-btn" id="btn-menu-rename" type="button">✏️ Name Dino</button>
            <button class="util-btn" id="btn-menu-mute" type="button">🔊 Sound: On</button>
            <button class="util-btn" id="btn-grownup-corner" type="button">⚙️ Grown-Ups</button>
            <button class="util-btn util-danger" id="btn-reset-entry" type="button">🥚 Reset Egg</button>
          </div>
        </div>
      </aside>

      <div class="entry-modal-backdrop hidden" id="pwa-install-modal" role="dialog" aria-modal="true" aria-labelledby="pwa-modal-title">
        <div class="entry-modal-card pwa-modal-card">
          <div class="entry-modal-head">
            <div class="pwa-modal-head-left">
              <img class="pwa-modal-icon" src="./assets/icons/icon-192.png" alt="AR Dino Pet App Icon" />
              <div class="pwa-modal-head-text">
                <span class="pwa-modal-badge" id="pwa-modal-badge">📱 Save as Web App</span>
                <h2 id="pwa-modal-title">Save AR Dino Pet</h2>
              </div>
            </div>
            <button type="button" class="modal-close-btn" id="btn-pwa-modal-close" aria-label="Close">✖️</button>
          </div>

          <div class="pwa-tab-strip" role="tablist" aria-label="Choose device">
            <button type="button" class="pwa-tab-btn" data-pwa-tab="android" role="tab">📱 Android</button>
            <button type="button" class="pwa-tab-btn" data-pwa-tab="ios" role="tab">🍎 iOS / iPad</button>
            <button type="button" class="pwa-tab-btn" data-pwa-tab="meta_quest" role="tab">🥽 Quest</button>
            <button type="button" class="pwa-tab-btn" data-pwa-tab="desktop" role="tab">💻 Desktop</button>
          </div>

          <p class="pwa-modal-sub" id="pwa-modal-sub"></p>

          <ol class="pwa-step-list" id="pwa-step-list"></ol>

          <div class="pwa-tip-box hidden" id="pwa-tip-box"></div>

          <div class="entry-modal-actions">
            <button type="button" class="modal-btn modal-btn-primary hidden" id="btn-pwa-native-install">📲 Install Now</button>
            <div class="entry-modal-actions-right">
              <button type="button" class="modal-btn modal-btn-ghost" id="btn-pwa-done">Got It!</button>
            </div>
          </div>
        </div>
      </div>

      <div class="entry-modal-backdrop hidden" id="kid-profile-modal" role="dialog" aria-modal="true" aria-labelledby="kid-modal-title">
        <div class="entry-modal-card">
          <div class="entry-modal-head">
            <h2 id="kid-modal-title">Add Player</h2>
            <button type="button" class="modal-close-btn" id="btn-kid-modal-close" aria-label="Close">✖️</button>
          </div>
          <label class="modal-field-label" for="kid-name-input">Player's Name <span class="modal-optional">(optional)</span></label>
          <input type="text" class="modal-text-input" id="kid-name-input" maxlength="${MAX_PLAYER_NAME_LENGTH}" placeholder="e.g. Dino Pal or Explorer 1" autocomplete="off" />

          <div class="modal-field-label">Pick an Icon</div>
          <div class="kid-avatar-grid" id="kid-avatar-grid">${avatarButtonsHtml}</div>

          <div class="modal-field-label">Pick a Color</div>
          <div class="kid-color-grid" id="kid-color-grid">${colorSwatchesHtml}</div>

          <div class="entry-modal-actions">
            <button type="button" class="modal-btn modal-btn-danger hidden" id="btn-kid-delete">🗑️ Delete</button>
            <div class="entry-modal-actions-right">
              <button type="button" class="modal-btn modal-btn-ghost" id="btn-kid-cancel">Cancel</button>
              <button type="button" class="modal-btn modal-btn-primary" id="btn-kid-save">Save Player</button>
            </div>
          </div>
        </div>
      </div>

      <div class="entry-modal-backdrop hidden" id="pet-nickname-modal" role="dialog" aria-modal="true" aria-labelledby="nick-modal-title">
        <div class="entry-modal-card">
          <div class="entry-modal-head">
            <div class="nick-modal-head-left">
              <img class="nick-modal-portrait" id="nick-modal-portrait" src="" alt="" />
              <h2 id="nick-modal-title">Name Your Dino</h2>
            </div>
            <button type="button" class="modal-close-btn" id="btn-nick-modal-close" aria-label="Close">✖️</button>
          </div>
          <label class="modal-field-label" for="pet-nick-input">Nickname <span class="modal-optional">(optional)</span></label>
          <input type="text" class="modal-text-input" id="pet-nick-input" maxlength="${MAX_PET_NICKNAME_LENGTH}" placeholder="e.g. Chompy, Sky, Bumpy…" autocomplete="off" />

          <div class="modal-field-label">Quick 1-Tap Ideas</div>
          <div class="nick-presets-wrap" id="nick-presets-wrap"></div>

          <div class="entry-modal-actions">
            <button type="button" class="modal-btn modal-btn-ghost" id="btn-nick-clear">Use Default</button>
            <div class="entry-modal-actions-right">
              <button type="button" class="modal-btn modal-btn-ghost" id="btn-nick-cancel">Cancel</button>
              <button type="button" class="modal-btn modal-btn-primary" id="btn-nick-save">Save Name</button>
            </div>
          </div>
        </div>
      </div>

      <div class="entry-modal-backdrop hidden" id="reset-egg-modal" role="dialog" aria-modal="true" aria-labelledby="reset-modal-title">
        <div class="entry-modal-card reset-modal-card">
          <div class="entry-modal-head">
            <h2 id="reset-modal-title">🥚 Reset Dino to Egg</h2>
            <button type="button" class="modal-close-btn" id="btn-reset-modal-close" aria-label="Close">✖️</button>
          </div>
          <p class="reset-modal-sub" id="reset-modal-sub">Tap a hatched dino below to reset it back to a fresh unhatched egg. Its Bond Level &amp; progress will start over.</p>
          <div class="reset-dino-list" id="reset-dino-list"></div>
          <div class="entry-modal-actions">
            <div class="entry-modal-actions-right">
              <button type="button" class="modal-btn modal-btn-ghost" id="btn-reset-cancel">Cancel</button>
            </div>
          </div>
        </div>
      </div>

      <div class="entry-modal-backdrop hidden" id="grownup-modal" role="dialog" aria-modal="true" aria-labelledby="grownup-modal-title">
        <div class="entry-modal-card grownup-modal-card">
          <div class="entry-modal-head">
            <h2 id="grownup-modal-title">⚙️ Grown-Up Corner</h2>
            <button type="button" class="modal-close-btn" id="btn-grownup-close" aria-label="Close">✖️</button>
          </div>

          <div class="grownup-section">
            <div class="grownup-row-head">
              <label class="modal-field-label" for="grownup-volume-range">🔊 Volume</label>
              <span class="grownup-val-pill" id="grownup-volume-label">85%</span>
            </div>
            <input type="range" class="grownup-range" id="grownup-volume-range" min="10" max="100" step="5" value="85" />
            <p class="grownup-note">Includes a built-in soft limiter to protect young ears on speakers &amp; headphones.</p>
          </div>

          <div class="grownup-section">
            <div class="modal-field-label">🌙 Precautionary Cozy Break Timer</div>
            <div class="grownup-timer-strip" id="grownup-timer-strip">
              <button type="button" class="grownup-timer-btn active" data-break-min="0">Off</button>
              <button type="button" class="grownup-timer-btn" data-break-min="10">10 min</button>
              <button type="button" class="grownup-timer-btn" data-break-min="15">15 min</button>
              <button type="button" class="grownup-timer-btn" data-break-min="20">20 min</button>
              <button type="button" class="grownup-timer-btn" data-break-min="30">30 min</button>
            </div>
            <p class="grownup-note">When time is up, dinos gently yawn and curl up for a cozy nest nap. For first Quest sessions, try a 5 → 10 → 20 min ramp with 15-min breaks.</p>
          </div>

          <div class="grownup-section">
            <div class="modal-field-label">🔒 On-Device Privacy &amp; Saved Data</div>
            <p class="grownup-note">Zero accounts, zero ads, zero analytics, zero cloud uploads. Saves, room scans, and room photos stay strictly inside this browser's local storage.</p>
            <div class="grownup-delete-stack">
              <button type="button" class="modal-btn modal-btn-ghost grownup-del-btn" id="btn-grownup-clear-scans">🗑️ Clear Saved Room Scans</button>
              <button type="button" class="modal-btn modal-btn-ghost grownup-del-btn" id="btn-grownup-clear-photos">🗑️ Clear All Saved Room Photos</button>
              <button type="button" class="modal-btn modal-btn-danger grownup-del-btn" id="btn-grownup-reset-all">⚠️ Reset All Data on This Device</button>
            </div>
            <p class="grownup-status hidden" id="grownup-status" role="status"></p>
          </div>

          <div class="entry-modal-actions">
            <div class="entry-modal-actions-right">
              <button type="button" class="modal-btn modal-btn-primary" id="btn-grownup-done">Done</button>
            </div>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.backdrop);

    this.arBtn = this.backdrop.querySelector('#btn-enter-ar') as HTMLButtonElement;
    this.scanRoomArBtn = this.backdrop.querySelector('#btn-scan-room-ar') as HTMLButtonElement;
    this.photoRoomBtn = this.backdrop.querySelector('#btn-photo-playroom') as HTMLButtonElement;
    this.heroMainText = this.backdrop.querySelector('#btn-hero-main') as HTMLSpanElement;
    this.heroSubText = this.backdrop.querySelector('#btn-hero-sub') as HTMLSpanElement;
    this.secondaryBtn = this.backdrop.querySelector('#btn-enter-desktop') as HTMLButtonElement;
    this.resetEntryBtn = this.backdrop.querySelector('#btn-reset-entry') as HTMLButtonElement;
    this.grownUpBtn = this.backdrop.querySelector('#btn-grownup-corner') as HTMLButtonElement;
    this.questSafetyNote = this.backdrop.querySelector('#quest-safety-note') as HTMLDivElement;
    this.grownUpModal = this.backdrop.querySelector('#grownup-modal') as HTMLDivElement;
    this.grownUpVolRange = this.backdrop.querySelector('#grownup-volume-range') as HTMLInputElement;
    this.grownUpVolLabel = this.backdrop.querySelector('#grownup-volume-label') as HTMLSpanElement;
    this.grownUpClearScansBtn = this.backdrop.querySelector('#btn-grownup-clear-scans') as HTMLButtonElement;
    this.grownUpClearPhotosBtn = this.backdrop.querySelector(
      '#btn-grownup-clear-photos',
    ) as HTMLButtonElement;
    this.grownUpResetAllBtn = this.backdrop.querySelector('#btn-grownup-reset-all') as HTMLButtonElement;
    this.grownUpStatus = this.backdrop.querySelector('#grownup-status') as HTMLParagraphElement;
    for (const btn of this.grownUpModal.querySelectorAll<HTMLButtonElement>('[data-break-min]')) {
      const mins = Number(btn.dataset.breakMin ?? '0');
      this.grownUpTimerButtons.set(mins, btn);
      btn.addEventListener('click', () => {
        this.grownUpBreakTimerMin = mins;
        this.renderGrownUpModalState();
        callbacks.onSetBreakTimerMin(mins);
      });
    }
    this.grownUpVolRange.addEventListener('input', () => {
      const pct = Math.max(10, Math.min(100, Number(this.grownUpVolRange.value) || 85));
      this.grownUpVolume01 = pct / 100;
      this.grownUpVolLabel.textContent = `${pct}%`;
      callbacks.onSetMasterVolume(this.grownUpVolume01);
    });
    const armOrRunGrownUpDelete = (
      kind: 'scans' | 'photos' | 'all',
      btn: HTMLButtonElement,
      confirmText: string,
      doneText: string,
      action: () => void,
    ): void => {
      if (this.grownUpArmedAction === kind) {
        this.disarmGrownUpDelete();
        action();
        this.grownUpStatus.textContent = doneText;
        this.grownUpStatus.classList.remove('hidden');
        this.renderGrownUpModalState();
        return;
      }
      this.disarmGrownUpDelete();
      this.grownUpArmedAction = kind;
      btn.classList.add('armed');
      btn.textContent = confirmText;
      this.grownUpArmTimer = window.setTimeout(() => {
        this.disarmGrownUpDelete();
      }, 4200);
    };
    this.grownUpClearScansBtn.addEventListener('click', () => {
      armOrRunGrownUpDelete(
        'scans',
        this.grownUpClearScansBtn,
        '⚠️ Tap again to clear saved room scans',
        '✅ Saved room scans deleted from this device.',
        () => callbacks.onClearSavedRoomScans(),
      );
    });
    this.grownUpClearPhotosBtn.addEventListener('click', () => {
      armOrRunGrownUpDelete(
        'photos',
        this.grownUpClearPhotosBtn,
        '⚠️ Tap again to delete all room photos',
        '✅ All saved room photos deleted from this device.',
        () => callbacks.onClearAllPhotoRooms(),
      );
    });
    this.grownUpResetAllBtn.addEventListener('click', () => {
      armOrRunGrownUpDelete(
        'all',
        this.grownUpResetAllBtn,
        '⚠️ Tap again to wipe ALL local data',
        '✅ All local saves, scans, and photos cleared.',
        () => callbacks.onResetAllDeviceData(),
      );
    });
    const closeGrownUpModal = (): void => {
      this.disarmGrownUpDelete();
      this.grownUpModal.classList.add('hidden');
    };
    this.grownUpBtn.addEventListener('click', () => {
      this.disarmGrownUpDelete();
      this.grownUpStatus.classList.add('hidden');
      this.renderGrownUpModalState();
      this.grownUpModal.classList.remove('hidden');
    });
    this.backdrop.querySelector('#btn-grownup-close')?.addEventListener('click', closeGrownUpModal);
    this.backdrop.querySelector('#btn-grownup-done')?.addEventListener('click', closeGrownUpModal);
    this.grownUpModal.addEventListener('click', (e) => {
      if (e.target === this.grownUpModal) closeGrownUpModal();
    });
    this.resetModal = this.backdrop.querySelector('#reset-egg-modal') as HTMLDivElement;
    this.resetModalSub = this.backdrop.querySelector('#reset-modal-sub') as HTMLParagraphElement;
    this.stageHud = this.backdrop.querySelector('.menu-stage-hud') as HTMLDivElement;
    this.resetDinoList = this.backdrop.querySelector('#reset-dino-list') as HTMLDivElement;
    this.renameEntryBtn = this.backdrop.querySelector('#btn-menu-rename') as HTMLButtonElement;
    this.menuMuteBtn = this.backdrop.querySelector('#btn-menu-mute') as HTMLButtonElement;
    this.statusLine = this.backdrop.querySelector('#xr-status-line') as HTMLParagraphElement;
    this.spotlightKicker = this.backdrop.querySelector('#spotlight-kicker') as HTMLSpanElement;
    this.spotlightName = this.backdrop.querySelector('#spotlight-name') as HTMLElement;
    this.spotlightRenameBtn = this.backdrop.querySelector('#btn-spotlight-rename') as HTMLButtonElement;
    this.spotlightStats = this.backdrop.querySelector('#spotlight-stats') as HTMLSpanElement;
    this.stageGreetBtn = this.backdrop.querySelector('#btn-stage-greet') as HTMLButtonElement;
    this.powersLabel = this.backdrop.querySelector('#species-powers-label') as HTMLDivElement;
    this.powersGrid = this.backdrop.querySelector('#species-powers-grid') as HTMLDivElement;
    this.playdateEntryBtn = this.backdrop.querySelector('#btn-entry-playdate') as HTMLButtonElement;
    this.kidStrip = this.backdrop.querySelector('#kid-profile-strip') as HTMLDivElement;
    this.editActiveKidBtn = this.backdrop.querySelector('#btn-edit-active-kid') as HTMLButtonElement;
    this.kidModal = this.backdrop.querySelector('#kid-profile-modal') as HTMLDivElement;
    this.kidModalTitle = this.backdrop.querySelector('#kid-modal-title') as HTMLElement;
    this.kidNameInput = this.backdrop.querySelector('#kid-name-input') as HTMLInputElement;
    this.kidAvatarGrid = this.backdrop.querySelector('#kid-avatar-grid') as HTMLDivElement;
    this.kidColorGrid = this.backdrop.querySelector('#kid-color-grid') as HTMLDivElement;
    this.kidSaveBtn = this.backdrop.querySelector('#btn-kid-save') as HTMLButtonElement;
    this.kidDeleteBtn = this.backdrop.querySelector('#btn-kid-delete') as HTMLButtonElement;
    this.nickModal = this.backdrop.querySelector('#pet-nickname-modal') as HTMLDivElement;
    this.nickModalTitle = this.backdrop.querySelector('#nick-modal-title') as HTMLElement;
    this.nickModalPortrait = this.backdrop.querySelector('#nick-modal-portrait') as HTMLImageElement;
    this.nickInput = this.backdrop.querySelector('#pet-nick-input') as HTMLInputElement;
    this.nickPresetsWrap = this.backdrop.querySelector('#nick-presets-wrap') as HTMLDivElement;
    this.nickSaveBtn = this.backdrop.querySelector('#btn-nick-save') as HTMLButtonElement;
    this.nickClearBtn = this.backdrop.querySelector('#btn-nick-clear') as HTMLButtonElement;
    this.installAppBtn = this.backdrop.querySelector('#btn-install-app') as HTMLButtonElement;
    this.pwaUpdateBanner = this.backdrop.querySelector('#pwa-update-banner') as HTMLDivElement;
    this.pwaUpdateRefreshBtn = this.backdrop.querySelector('#btn-pwa-update-refresh') as HTMLButtonElement;
    this.pwaUpdateDismissBtn = this.backdrop.querySelector('#btn-pwa-update-dismiss') as HTMLButtonElement;
    this.pwaModal = this.backdrop.querySelector('#pwa-install-modal') as HTMLDivElement;
    this.pwaBadge = this.backdrop.querySelector('#pwa-modal-badge') as HTMLSpanElement;
    this.pwaTitle = this.backdrop.querySelector('#pwa-modal-title') as HTMLElement;
    this.pwaSubtitle = this.backdrop.querySelector('#pwa-modal-sub') as HTMLParagraphElement;
    this.pwaStepsList = this.backdrop.querySelector('#pwa-step-list') as HTMLOListElement;
    this.pwaTipBox = this.backdrop.querySelector('#pwa-tip-box') as HTMLDivElement;
    this.pwaNativeBtn = this.backdrop.querySelector('#btn-pwa-native-install') as HTMLButtonElement;

    for (const btn of this.pwaModal.querySelectorAll<HTMLButtonElement>('[data-pwa-tab]')) {
      const tab = btn.dataset.pwaTab as PwaGuideTab;
      this.pwaTabButtons.set(tab, btn);
      btn.addEventListener('click', () => {
        this.renderPwaGuideTab(tab);
      });
    }

    for (const sid of ALL_SPECIES_IDS) {
      const nameEl = this.backdrop.querySelector<HTMLElement>(`[data-species-name="${sid}"]`);
      if (nameEl) this.entrySpeciesName.set(sid, nameEl);
      const statusEl = this.backdrop.querySelector<HTMLSpanElement>(`[data-species-status="${sid}"]`);
      if (statusEl) this.entrySpeciesStatus.set(sid, statusEl);
      const xpWrap = this.backdrop.querySelector<HTMLSpanElement>(`[data-species-xp-wrap="${sid}"]`);
      if (xpWrap) this.entrySpeciesXpWrap.set(sid, xpWrap);
      const xpFill = this.backdrop.querySelector<HTMLSpanElement>(`[data-species-xp-fill="${sid}"]`);
      if (xpFill) this.entrySpeciesXpFill.set(sid, xpFill);
    }

    this.hintBanner = document.createElement('div');
    this.hintBanner.className = 'hint-banner hidden';
    container.appendChild(this.hintBanner);

    const toolHtml = TOOL_BUTTONS.map(
      (t) =>
        `<button class="tool-btn${t.id === 'hand' ? ' active' : ''}" data-tool="${t.id}"><span class="tool-key">${t.key}</span>${t.label}</button>`,
    ).join('');

    const hudSpeciesHtml = ALL_SPECIES_IDS.map((sid) => {
      const cfg = getSpeciesConfig(sid);
      return `<button class="species-pill${sid === initialSpeciesId ? ' active' : ''}" data-hud-species="${sid}">${cfg.shortName}</button>`;
    }).join('');

    const trickHtml = TRICK_CATALOG.map(
      (t) => `<button class="chip-btn" data-trick="${t.id}">${t.label}</button>`,
    ).join('');
    const wearableHtml = WEARABLE_CATALOG.map(
      (w) => `<button class="chip-btn" data-wearable="${w.id}">${w.label}</button>`,
    ).join('');

    this.desktopHud = document.createElement('div');
    this.desktopHud.className = 'desktop-hud hidden';
    this.desktopHud.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-species-bar" id="hud-species-bar">
          <span class="hud-species-label">Active Dino:</span>
          ${hudSpeciesHtml}
          <button class="species-pill playdate-pill" id="hud-playdate-btn" type="button">🐾 Playdate (V)</button>
        </div>
        <div class="unlock-strip hidden" id="unlock-strip">
          ${trickHtml}
          <span class="strip-sep"></span>
          ${wearableHtml}
        </div>
        <div class="tool-dock" id="desktop-tool-dock">${toolHtml}</div>
      </div>
      <div class="hud-bottom-row">
        <div class="hud-pill">
          <strong id="dino-state-readout">Egg Ready</strong>
          <div class="desktop-bond-row hidden" id="desktop-bond-row" role="button" tabindex="0" title="Click to open Stamp Card">
            <div class="desktop-bond-bar"><div class="desktop-bond-fill" id="desktop-bond-fill"></div></div>
            <span class="desktop-bond-text" id="desktop-bond-text">0 / 160 BP</span>
          </div>
          <span class="hud-sub" id="tool-tip">Drag gently over dino head/belly to pet &amp; tickle • Click floor to call • Right-drag to orbit</span>
        </div>
        <div class="hud-actions">
          <button class="hud-btn hud-btn-flight hidden" id="hud-hand-perch">Right Hand (H)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-left-perch">Left Hand (L)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-clap">Clap Recall (C)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-thermal">Thermal (T)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-hoops">Sky Hoops (G)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-groom">Groom Crest (P)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-roost">High Roost (R)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-wall-cling">Wall Cling (W)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-fly">Fly (F)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-play-spar">Play-Spar (B)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-melon-bowl">Melon Bowl (N)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-brachio-peek">👀 Peek Table (E)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-brachio-hug">🤗 Neck Hug (Q)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-brachio-stomp">🥁 Stomp Dance (S)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-party">🎉 Party Dance</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-picnic">🧺 Picnic (K)</button>
          <button class="hud-btn hud-btn-flight hidden" id="hud-gather">📸 Gather Pose (J)</button>
          <button class="hud-btn hud-btn-photo hidden" id="hud-snap-photo">📷 Save Photo</button>
          <button class="hud-btn" id="hud-stamp-card">📖 Stamps</button>
          <button class="hud-btn" id="hud-couch">Hop Couch</button>
          <button class="hud-btn" id="hud-table-hide">🙈 Hide Table (X)</button>
          <button class="hud-btn" id="hud-xylophone">🎹 Xylophone (Y)</button>
          <button class="hud-btn" id="hud-hop">Hop</button>
          <button class="hud-btn" id="hud-nap">Nap</button>
          <button class="hud-btn" id="hud-mesh">Room Mesh: Off</button>
          <button class="hud-btn" id="hud-photo-bg">🖼️ Room Photo</button>
          <a class="hud-btn" id="hud-spatial-lab" href="?testground=1" style="text-decoration:none;display:inline-flex;align-items:center;">🧪 Spatial Lab</a>
          <button class="hud-btn" id="hud-mute">Sound: On</button>
          <button class="hud-btn" id="hud-reset">Reset Egg</button>
          <button class="hud-btn" id="hud-menu">Menu</button>
        </div>
      </div>
    `;
    container.appendChild(this.desktopHud);

    this.stateReadout = this.desktopHud.querySelector('#dino-state-readout') as HTMLSpanElement;
    this.bondBarWrap = this.desktopHud.querySelector('#desktop-bond-row') as HTMLDivElement;
    this.bondBarFill = this.desktopHud.querySelector('#desktop-bond-fill') as HTMLDivElement;
    this.bondBarText = this.desktopHud.querySelector('#desktop-bond-text') as HTMLSpanElement;
    this.bondBarWrap.addEventListener('click', () => {
      callbacks.onOpenStampCard();
    });
    const stampCardBtn = this.desktopHud.querySelector<HTMLButtonElement>('#hud-stamp-card');
    stampCardBtn?.addEventListener('click', () => {
      callbacks.onOpenStampCard();
    });

    this.bondToast = document.createElement('div');
    this.bondToast.className = 'bond-toast hidden';
    container.appendChild(this.bondToast);
    this.muteBtn = this.desktopHud.querySelector('#hud-mute') as HTMLButtonElement;
    this.debugBtn = this.desktopHud.querySelector('#hud-mesh') as HTMLButtonElement;
    this.photoBgBtn = this.desktopHud.querySelector('#hud-photo-bg') as HTMLButtonElement;
    this.rightPerchBtn = this.desktopHud.querySelector('#hud-hand-perch') as HTMLButtonElement;
    this.leftPerchBtn = this.desktopHud.querySelector('#hud-left-perch') as HTMLButtonElement;
    this.clapBtn = this.desktopHud.querySelector('#hud-clap') as HTMLButtonElement;
    this.thermalBtn = this.desktopHud.querySelector('#hud-thermal') as HTMLButtonElement;
    this.hoopsBtn = this.desktopHud.querySelector('#hud-hoops') as HTMLButtonElement;
    this.groomBtn = this.desktopHud.querySelector('#hud-groom') as HTMLButtonElement;
    this.roostBtn = this.desktopHud.querySelector('#hud-roost') as HTMLButtonElement;
    this.wallClingBtn = this.desktopHud.querySelector('#hud-wall-cling') as HTMLButtonElement;
    this.flyBtn = this.desktopHud.querySelector('#hud-fly') as HTMLButtonElement;
    this.sparBtn = this.desktopHud.querySelector('#hud-play-spar') as HTMLButtonElement;
    this.melonBtn = this.desktopHud.querySelector('#hud-melon-bowl') as HTMLButtonElement;
    this.brachioPeekBtn = this.desktopHud.querySelector('#hud-brachio-peek') as HTMLButtonElement;
    this.brachioHugBtn = this.desktopHud.querySelector('#hud-brachio-hug') as HTMLButtonElement;
    this.brachioStompBtn = this.desktopHud.querySelector('#hud-brachio-stomp') as HTMLButtonElement;
    this.couchBtn = this.desktopHud.querySelector('#hud-couch') as HTMLButtonElement;
    this.tableHideBtn = this.desktopHud.querySelector('#hud-table-hide') as HTMLButtonElement;
    this.xylophoneBtn = this.desktopHud.querySelector('#hud-xylophone') as HTMLButtonElement;
    this.playdateHudBtn = this.desktopHud.querySelector('#hud-playdate-btn') as HTMLButtonElement;
    this.partyHudBtn = this.desktopHud.querySelector('#hud-party') as HTMLButtonElement;
    this.picnicHudBtn = this.desktopHud.querySelector('#hud-picnic') as HTMLButtonElement;
    this.gatherHudBtn = this.desktopHud.querySelector('#hud-gather') as HTMLButtonElement;
    this.snapPhotoHudBtn = this.desktopHud.querySelector('#hud-snap-photo') as HTMLButtonElement;
    this.unlockStrip = this.desktopHud.querySelector('#unlock-strip') as HTMLDivElement;

    const triggerSpeciesSelect = async (sid: SpeciesId): Promise<void> => {
      if (this.isSwitchingSpecies) return;
      if (sid === this.activeSpeciesId) {
        callbacks.onShowcaseGreet();
        return;
      }
      this.isSwitchingSpecies = true;
      this.setSpeciesButtonsDisabled(true);
      this.statusLine.textContent = `Bringing out ${getSpeciesConfig(sid).displayName}…`;
      try {
        await callbacks.onSelectSpecies(sid);
        this.setActiveSpecies(sid);
        this.statusLine.textContent =
          this.friendlyStatusMessage || `${getSpeciesConfig(sid).displayName} is ready to play!`;
      } catch (err) {
        this.statusLine.textContent = `Could not switch dino: ${err instanceof Error ? err.message : String(err)}`;
      } finally {
        this.isSwitchingSpecies = false;
        this.setSpeciesButtonsDisabled(false);
      }
    };

    for (const btn of this.backdrop.querySelectorAll<HTMLButtonElement>('[data-species]')) {
      const sid = btn.dataset.species as SpeciesId;
      this.entrySpeciesCards.set(sid, btn);
      btn.addEventListener('click', () => {
        void triggerSpeciesSelect(sid);
      });
    }

    for (const btn of this.desktopHud.querySelectorAll<HTMLButtonElement>('[data-hud-species]')) {
      const sid = btn.dataset.hudSpecies as SpeciesId;
      this.hudSpeciesButtons.set(sid, btn);
      btn.addEventListener('click', () => {
        void triggerSpeciesSelect(sid);
      });
    }

    this.stageGreetBtn.addEventListener('click', () => {
      callbacks.onShowcaseGreet();
      this.stageGreetBtn.classList.remove('greet-pop');
      void this.stageGreetBtn.offsetWidth;
      this.stageGreetBtn.classList.add('greet-pop');
    });

    for (const btn of this.desktopHud.querySelectorAll<HTMLButtonElement>('.tool-btn')) {
      const tool = btn.dataset.tool as DesktopTool;
      this.toolButtons.set(tool, btn);
      btn.addEventListener('click', () => {
        this.setActiveTool(tool);
        callbacks.onSelectTool(tool);
      });
    }

    for (const btn of this.desktopHud.querySelectorAll<HTMLButtonElement>('[data-trick]')) {
      const trickId = btn.dataset.trick as TrickId;
      this.trickButtons.set(trickId, btn);
      btn.addEventListener('click', () => callbacks.onTriggerTrick(trickId));
    }

    for (const btn of this.desktopHud.querySelectorAll<HTMLButtonElement>('[data-wearable]')) {
      const wearableId = btn.dataset.wearable as WearableId;
      this.wearableButtons.set(wearableId, btn);
      btn.addEventListener('click', () => callbacks.onToggleWearable(wearableId));
    }

    this.arBtn.addEventListener('click', () => {
      void (async () => {
        if (this.primaryAction === 'desktop') {
          callbacks.onEnterDesktop();
          return;
        }
        if (this.primaryAction === 'touch_room') {
          callbacks.onEnterTouchRoom();
          return;
        }
        if (this.primaryAction === 'camera_ar') {
          this.arBtn.disabled = true;
          this.statusLine.textContent = 'Starting Camera AR… (allow camera & motion access)';
          try {
            await callbacks.onEnterCameraAr();
          } catch (err) {
            this.statusLine.textContent = `Camera AR unavailable (${err instanceof Error ? err.message : String(err)}) — tap Play in 3D Living Room!`;
            this.arBtn.disabled = false;
          }
          return;
        }
        this.arBtn.disabled = true;
        this.statusLine.textContent = 'Starting Living Room AR…';
        try {
          await callbacks.onEnterAr();
        } catch (err) {
          this.statusLine.textContent = `Could not start AR: ${err instanceof Error ? err.message : String(err)}`;
          this.arBtn.disabled = false;
        }
      })();
    });

    this.scanRoomArBtn.addEventListener('click', () => {
      void (async () => {
        this.arBtn.disabled = true;
        this.scanRoomArBtn.disabled = true;
        this.statusLine.textContent = 'Starting Room Scan AR…';
        try {
          await callbacks.onEnterArWithRoomScan();
        } catch (err) {
          this.statusLine.textContent = `Could not start Room Scan AR: ${err instanceof Error ? err.message : String(err)}`;
          this.arBtn.disabled = false;
          this.scanRoomArBtn.disabled = false;
        }
      })();
    });

    this.photoRoomBtn.addEventListener('click', () => {
      callbacks.onOpenPhotoPlayroom();
    });

    this.secondaryBtn.addEventListener('click', () => {
      if (this.secondaryAction === 'touch_room') {
        callbacks.onEnterTouchRoom();
      } else {
        callbacks.onEnterDesktop();
      }
    });

    const closeResetModal = (): void => {
      this.resetModal.classList.add('hidden');
    };
    this.backdrop.querySelector('#btn-reset-modal-close')?.addEventListener('click', closeResetModal);
    this.backdrop.querySelector('#btn-reset-cancel')?.addEventListener('click', closeResetModal);
    this.resetModal.addEventListener('click', (ev) => {
      if (ev.target === this.resetModal) closeResetModal();
    });

    this.resetEntryBtn.addEventListener('click', () => {
      this.openResetEggModal();
    });

    this.spotlightRenameBtn.addEventListener('click', () => {
      this.openNicknameModal();
    });

    this.renameEntryBtn.addEventListener('click', () => {
      this.openNicknameModal();
    });

    this.editActiveKidBtn.addEventListener('click', () => {
      if (!this.latestProfiles) return;
      const active = getActivePlayerProfile(this.latestProfiles);
      this.openKidModal('edit', active);
    });

    // ---- Kid Profile Modal Listeners ----
    for (const btn of this.kidAvatarGrid.querySelectorAll<HTMLButtonElement>('[data-avatar-opt]')) {
      btn.addEventListener('click', () => {
        const av = btn.dataset.avatarOpt as ProfileAvatarId;
        this.kidModalAvatar = av;
        this.syncKidModalSelections();
      });
    }
    for (const btn of this.kidColorGrid.querySelectorAll<HTMLButtonElement>('[data-color-opt]')) {
      btn.addEventListener('click', () => {
        const col = btn.dataset.colorOpt;
        if (col) {
          this.kidModalColor = col;
          this.syncKidModalSelections();
        }
      });
    }
    const closeKidModal = (): void => {
      this.disarmDeleteKid();
      this.kidModal.classList.add('hidden');
    };
    this.backdrop.querySelector('#btn-kid-modal-close')?.addEventListener('click', closeKidModal);
    this.backdrop.querySelector('#btn-kid-cancel')?.addEventListener('click', closeKidModal);
    this.kidModal.addEventListener('click', (ev) => {
      if (ev.target === this.kidModal) closeKidModal();
    });
    this.kidNameInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.kidSaveBtn.click();
      } else if (ev.key === 'Escape') {
        closeKidModal();
      }
    });
    this.kidSaveBtn.addEventListener('click', () => {
      const name = this.kidNameInput.value;
      const avatar = this.kidModalAvatar;
      const colorHex = this.kidModalColor;
      if (this.kidModalMode === 'create') {
        this.kidSaveBtn.disabled = true;
        void callbacks.onCreateProfile({ name, avatar, colorHex }).finally(() => {
          this.kidSaveBtn.disabled = false;
          closeKidModal();
        });
      } else if (this.kidModalTargetId) {
        callbacks.onUpdateProfile(this.kidModalTargetId, { name, avatar, colorHex });
        closeKidModal();
      }
    });
    this.kidDeleteBtn.addEventListener('click', () => {
      if (!this.kidModalTargetId || !this.latestProfiles || this.latestProfiles.profiles.length <= 1) return;
      const target = this.latestProfiles.profiles.find((p) => p.id === this.kidModalTargetId);
      const label = target?.name ?? 'this player';
      if (!this.deleteKidArmed) {
        this.deleteKidArmed = true;
        this.kidDeleteBtn.classList.add('armed');
        this.kidDeleteBtn.textContent = `⚠️ Delete ${label}'s dinos?`;
        if (this.deleteKidArmTimer !== null) window.clearTimeout(this.deleteKidArmTimer);
        this.deleteKidArmTimer = window.setTimeout(() => this.disarmDeleteKid(), 3600);
        return;
      }
      const idToDelete = this.kidModalTargetId;
      this.disarmDeleteKid();
      this.kidDeleteBtn.disabled = true;
      void callbacks.onDeleteProfile(idToDelete).finally(() => {
        this.kidDeleteBtn.disabled = false;
        closeKidModal();
      });
    });

    // ---- Pet Nickname Modal Listeners ----
    const closeNickModal = (): void => {
      this.nickModal.classList.add('hidden');
    };
    this.backdrop.querySelector('#btn-nick-modal-close')?.addEventListener('click', closeNickModal);
    this.backdrop.querySelector('#btn-nick-cancel')?.addEventListener('click', closeNickModal);
    this.nickModal.addEventListener('click', (ev) => {
      if (ev.target === this.nickModal) closeNickModal();
    });
    this.nickInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.nickSaveBtn.click();
      } else if (ev.key === 'Escape') {
        closeNickModal();
      }
    });
    this.nickSaveBtn.addEventListener('click', () => {
      const val = this.nickInput.value.trim();
      callbacks.onRenamePet(this.activeSpeciesId, val || null);
      closeNickModal();
    });
    this.nickClearBtn.addEventListener('click', () => {
      callbacks.onRenamePet(this.activeSpeciesId, null);
      closeNickModal();
    });

    this.menuMuteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMuted(muted);
    });

    // ---- PWA "Save as Web App" Button & Install Guide Modal ----
    const closePwaModal = (): void => {
      this.pwaModal.classList.add('hidden');
    };
    this.backdrop.querySelector('#btn-pwa-modal-close')?.addEventListener('click', closePwaModal);
    this.backdrop.querySelector('#btn-pwa-done')?.addEventListener('click', closePwaModal);
    this.pwaModal.addEventListener('click', (ev) => {
      if (ev.target === this.pwaModal) closePwaModal();
    });
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (!this.pwaModal.classList.contains('hidden')) closePwaModal();
        if (!this.resetModal.classList.contains('hidden')) closeResetModal();
      }
    });

    const runNativeInstall = async (): Promise<void> => {
      const outcome = await callbacks.onTriggerNativeInstall();
      if (outcome === 'accepted') {
        closePwaModal();
        this.showCelebrationToast('📲 AR Dino Pet saved to your device!', 3400);
      } else if (outcome === 'unavailable') {
        this.openPwaModal();
      }
    };

    this.installAppBtn.addEventListener('click', () => {
      if (this.latestPwaState?.hasNativePrompt) {
        void runNativeInstall();
      } else {
        this.openPwaModal();
      }
    });

    this.pwaNativeBtn.addEventListener('click', () => {
      void runNativeInstall();
    });

    this.pwaUpdateRefreshBtn.addEventListener('click', () => {
      callbacks.onApplyPwaUpdate();
    });

    this.pwaUpdateDismissBtn.addEventListener('click', () => {
      this.pwaUpdateDismissed = true;
      this.pwaUpdateBanner.classList.add('hidden');
    });

    this.rightPerchBtn.addEventListener('click', () => {
      const offered = callbacks.onToggleHandPerch('right');
      this.setHandPerchOffered('right', offered);
    });

    this.leftPerchBtn.addEventListener('click', () => {
      const offered = callbacks.onToggleHandPerch('left');
      this.setHandPerchOffered('left', offered);
    });

    this.clapBtn.addEventListener('click', () => {
      callbacks.onClapRecall();
    });

    this.thermalBtn.addEventListener('click', () => {
      callbacks.onSpawnThermal();
    });

    this.hoopsBtn.addEventListener('click', () => {
      callbacks.onSpawnHoops();
    });

    this.groomBtn.addEventListener('click', () => {
      callbacks.onGroomPreen();
    });

    this.roostBtn.addEventListener('click', () => {
      callbacks.onHighRoost();
    });

    this.wallClingBtn.addEventListener('click', () => {
      callbacks.onWallCling();
    });

    this.flyBtn.addEventListener('click', () => {
      callbacks.onCommandTakeoff();
    });

    this.sparBtn.addEventListener('click', () => {
      callbacks.onPlaySpar();
    });

    this.melonBtn.addEventListener('click', () => {
      callbacks.onSpawnMelonBowling();
    });

    this.brachioPeekBtn.addEventListener('click', () => {
      callbacks.onBrachioTablePeek();
    });

    this.brachioHugBtn.addEventListener('click', () => {
      callbacks.onBrachioNeckHug();
    });

    this.brachioStompBtn.addEventListener('click', () => {
      callbacks.onBrachioStompDance();
    });

    this.couchBtn.addEventListener('click', () => {
      callbacks.onToggleCouchHop();
    });

    this.tableHideBtn.addEventListener('click', () => {
      callbacks.onToggleTableHide();
    });
    this.xylophoneBtn.addEventListener('click', () => {
      callbacks.onToggleXylophone();
    });

    const handlePlaydateToggle = (): void => {
      this.playdateEntryBtn.disabled = true;
      this.playdateHudBtn.disabled = true;
      void callbacks.onTogglePlaydate().finally(() => {
        this.playdateEntryBtn.disabled = false;
        this.playdateHudBtn.disabled = false;
      });
    };
    this.playdateEntryBtn.addEventListener('click', handlePlaydateToggle);
    this.playdateHudBtn.addEventListener('click', handlePlaydateToggle);
    this.partyHudBtn.addEventListener('click', () => {
      callbacks.onTriggerPartyChorus();
    });
    this.picnicHudBtn.addEventListener('click', () => {
      callbacks.onPicnicScatter();
    });
    this.gatherHudBtn.addEventListener('click', () => {
      callbacks.onGatherPose();
    });
    this.snapPhotoHudBtn.addEventListener('click', () => {
      callbacks.onCapturePhoto();
    });

    (this.desktopHud.querySelector('#hud-hop') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onHappyHop();
    });

    (this.desktopHud.querySelector('#hud-nap') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onToggleNap();
    });

    this.debugBtn.addEventListener('click', () => {
      const enabled = callbacks.onToggleRoomDebug();
      this.setRoomDebugLabel(enabled);
    });

    this.photoBgBtn.addEventListener('click', () => {
      const active = callbacks.onTogglePhotoBackdrop();
      this.setPhotoBackdropState(Boolean(this.savedPhotoRoom), active);
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMuted(muted);
    });

    (this.desktopHud.querySelector('#hud-reset') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onResetEgg();
    });

    (this.desktopHud.querySelector('#hud-menu') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onShowMenu();
    });

    this.setActiveSpecies(initialSpeciesId);
  }

  private openResetEggModal(): void {
    this.resetDinoList.innerHTML = '';
    let hatchedCount = 0;

    for (const sid of ALL_SPECIES_IDS) {
      const cfg = getSpeciesConfig(sid);
      const profile = this.latestRoster?.profiles[sid] ?? null;
      const isHatched = Boolean(profile?.hatched);
      if (isHatched) hatchedCount += 1;

      const petName = getPetDisplayName(profile, true);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `reset-dino-row${isHatched ? ' is-hatched' : ' is-egg'}${sid === this.activeSpeciesId ? ' is-current' : ''}`;
      row.dataset.resetSpecies = sid;
      row.disabled = !isHatched;

      const portrait = document.createElement('img');
      portrait.className = 'reset-dino-portrait';
      portrait.src = cfg.portraitPath;
      portrait.alt = petName;

      const meta = document.createElement('span');
      meta.className = 'reset-dino-meta';

      const nameEl = document.createElement('strong');
      nameEl.className = 'reset-dino-name';
      nameEl.textContent = petName;

      const subEl = document.createElement('span');
      subEl.className = 'reset-dino-status';
      if (isHatched && profile) {
        const prog = getBondProgress(profile);
        subEl.textContent = prog.isMaxLevel
          ? `★ Lv ${prog.level} ${prog.title} (Max)`
          : `★ Lv ${prog.level} ${prog.title}`;
      } else {
        subEl.textContent = '🥚 Already an unhatched egg';
      }
      meta.append(nameEl, subEl);

      const pill = document.createElement('span');
      pill.className = `reset-dino-pill${isHatched ? ' is-danger' : ''}`;
      pill.textContent = isHatched ? 'Reset Egg' : 'Egg';

      row.append(portrait, meta, pill);

      if (isHatched) {
        row.addEventListener('click', () => {
          this.resetModal.classList.add('hidden');
          this.callbacks.onResetEgg(sid);
          this.statusLine.textContent = `🥚 ${petName} reset to a fresh egg! Ready to hatch.`;
          this.showCelebrationToast(`🥚 ${petName} reset to a fresh egg!`, 2800);
        });
      }

      this.resetDinoList.appendChild(row);
    }

    this.resetModalSub.textContent =
      hatchedCount > 0
        ? 'Tap a hatched dino below to reset it back to a fresh unhatched egg. Its Bond Level & progress will start over.'
        : 'All dinos are already fresh unhatched eggs! Pick a dino and play to hatch it.';

    this.resetModal.classList.remove('hidden');
  }

  private disarmGrownUpDelete(): void {
    this.grownUpArmedAction = null;
    if (this.grownUpArmTimer !== null) {
      window.clearTimeout(this.grownUpArmTimer);
      this.grownUpArmTimer = null;
    }
    this.grownUpClearScansBtn.classList.remove('armed');
    this.grownUpClearPhotosBtn.classList.remove('armed');
    this.grownUpResetAllBtn.classList.remove('armed');
    this.grownUpClearScansBtn.textContent = '🗑️ Clear Saved Room Scans';
    this.grownUpClearPhotosBtn.textContent =
      this.savedPhotoRoomCount > 0
        ? `🗑️ Clear All Saved Room Photos (${this.savedPhotoRoomCount})`
        : '🗑️ Clear All Saved Room Photos';
    this.grownUpResetAllBtn.textContent = '⚠️ Reset All Data on This Device';
  }

  private renderGrownUpModalState(): void {
    const pct = Math.round(Math.max(0.1, Math.min(1, this.grownUpVolume01)) * 100);
    this.grownUpVolRange.value = String(pct);
    this.grownUpVolLabel.textContent = `${pct}%`;
    for (const [mins, btn] of this.grownUpTimerButtons.entries()) {
      btn.classList.toggle('active', mins === this.grownUpBreakTimerMin);
    }
    this.grownUpClearScansBtn.disabled = !this.savedRoomScan;
    this.grownUpClearPhotosBtn.disabled = this.savedPhotoRoomCount === 0;
    if (this.grownUpArmedAction === null) {
      this.grownUpClearPhotosBtn.textContent =
        this.savedPhotoRoomCount > 0
          ? `🗑️ Clear All Saved Room Photos (${this.savedPhotoRoomCount})`
          : '🗑️ Clear All Saved Room Photos';
    }
  }

  public syncGrownUpPrefs(prefs: { volume01: number; breakTimerMin: number }): void {
    this.grownUpVolume01 = prefs.volume01;
    this.grownUpBreakTimerMin = prefs.breakTimerMin;
    this.renderGrownUpModalState();
  }

  private disarmDeleteKid(): void {
    this.deleteKidArmed = false;
    if (this.deleteKidArmTimer !== null) {
      window.clearTimeout(this.deleteKidArmTimer);
      this.deleteKidArmTimer = null;
    }
    this.kidDeleteBtn.classList.remove('armed');
    this.kidDeleteBtn.textContent = '🗑️ Delete';
  }

  private syncKidModalSelections(): void {
    for (const btn of this.kidAvatarGrid.querySelectorAll<HTMLButtonElement>('[data-avatar-opt]')) {
      btn.classList.toggle('active', btn.dataset.avatarOpt === this.kidModalAvatar);
    }
    for (const btn of this.kidColorGrid.querySelectorAll<HTMLButtonElement>('[data-color-opt]')) {
      btn.classList.toggle('active', btn.dataset.colorOpt === this.kidModalColor);
    }
  }

  private openKidModal(mode: 'create' | 'edit', target?: PlayerProfile): void {
    this.disarmDeleteKid();
    this.kidModalMode = mode;
    if (mode === 'edit' && target) {
      this.kidModalTargetId = target.id;
      this.kidModalTitle.textContent = `Edit ${target.name}`;
      this.kidNameInput.value = target.name;
      this.kidModalAvatar = target.avatar;
      this.kidModalColor = target.colorHex;
      this.kidSaveBtn.textContent = 'Save Changes';
      const canDelete = (this.latestProfiles?.profiles.length ?? 1) > 1;
      this.kidDeleteBtn.classList.toggle('hidden', !canDelete);
    } else {
      const nextIdx = this.latestProfiles?.profiles.length ?? 1;
      this.kidModalTargetId = null;
      this.kidModalTitle.textContent = 'Add Player';
      this.kidNameInput.value = '';
      this.kidNameInput.placeholder = `e.g. Mia or Leo (default: Player ${nextIdx + 1})`;
      this.kidModalAvatar = PROFILE_AVATARS[nextIdx % PROFILE_AVATARS.length]?.id ?? 'rainbow';
      this.kidModalColor = PROFILE_COLORS[nextIdx % PROFILE_COLORS.length] ?? PROFILE_COLORS[0];
      this.kidSaveBtn.textContent = 'Add Player';
      this.kidDeleteBtn.classList.add('hidden');
    }
    this.syncKidModalSelections();
    this.kidModal.classList.remove('hidden');
  }

  private openNicknameModal(): void {
    const cfg = getSpeciesConfig(this.activeSpeciesId);
    const activePet = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
    const currentNick = activePet?.nickname ?? '';
    this.nickModalTitle.textContent = `Name ${cfg.shortName}`;
    this.nickModalPortrait.src = cfg.portraitPath;
    this.nickModalPortrait.alt = cfg.shortName;
    this.nickInput.value = currentNick;
    this.nickClearBtn.classList.toggle('hidden', !currentNick);

    const presets = PET_NICKNAME_PRESETS[this.activeSpeciesId];
    this.nickPresetsWrap.innerHTML = '';
    for (const preset of presets) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `nick-preset-chip${currentNick === preset ? ' active' : ''}`;
      chip.textContent = preset;
      chip.addEventListener('click', () => {
        this.nickInput.value = preset;
        for (const c of this.nickPresetsWrap.querySelectorAll('.nick-preset-chip')) {
          c.classList.toggle('active', c === chip);
        }
      });
      this.nickPresetsWrap.appendChild(chip);
    }
    this.nickModal.classList.remove('hidden');
  }

  public syncPwaInstallState(state: PwaInstallUiState): void {
    this.latestPwaState = state;
    this.installAppBtn.classList.toggle('hidden', !state.showInstallButton);
    this.installAppBtn.classList.toggle('is-native-ready', state.hasNativePrompt);
    this.installAppBtn.textContent = state.buttonLabel;
    this.pwaNativeBtn.classList.toggle('hidden', !state.hasNativePrompt);
    this.pwaNativeBtn.textContent =
      state.platform === 'meta_quest' ? '📲 Install to Quest' : '📲 Install Now';

    const showUpdateBanner = state.updateAvailable && !this.pwaUpdateDismissed;
    this.pwaUpdateBanner.classList.toggle('hidden', !showUpdateBanner);
    this.pwaUpdateRefreshBtn.disabled = state.updateApplying;
    this.pwaUpdateRefreshBtn.textContent = state.updateApplying ? '⏳ Updating…' : '🔄 Refresh';
    this.pwaUpdateDismissBtn.classList.toggle('hidden', state.updateApplying);

    if (!this.pwaModal.classList.contains('hidden')) {
      this.renderPwaGuideTab(this.activePwaTab);
    }
  }

  private openPwaModal(tab?: PwaGuideTab): void {
    const initialTab = tab ?? this.latestPwaState?.defaultTab ?? 'android';
    this.renderPwaGuideTab(initialTab);
    this.pwaModal.classList.remove('hidden');
  }

  private renderPwaGuideTab(tab: PwaGuideTab): void {
    this.activePwaTab = tab;
    for (const [id, btn] of this.pwaTabButtons.entries()) {
      const active = id === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }

    const pwa = this.latestPwaState;
    const guide = getPwaInstallGuide(tab, {
      isIosNonSafari: pwa?.isIosNonSafari ?? false,
      isSecureContext: pwa?.isSecureContext ?? true,
      isPrivateLanHost: pwa?.isPrivateLanHost ?? false,
      hasNativePrompt: Boolean(pwa?.hasNativePrompt && pwa.defaultTab === tab),
    });

    this.pwaBadge.textContent = guide.badge;
    this.pwaTitle.textContent = guide.title;
    this.pwaSubtitle.textContent = guide.subtitle;

    this.pwaStepsList.innerHTML = '';
    guide.steps.forEach((step, idx) => {
      const li = document.createElement('li');
      li.className = 'pwa-step-item';

      const num = document.createElement('span');
      num.className = 'pwa-step-num';
      num.setAttribute('aria-hidden', 'true');
      num.textContent = `${idx + 1}`;

      const body = document.createElement('div');
      body.className = 'pwa-step-body';

      const heading = document.createElement('strong');
      heading.className = 'pwa-step-title';
      heading.textContent = `${step.icon} ${step.title}`;

      const detail = document.createElement('span');
      detail.className = 'pwa-step-detail';
      detail.textContent = step.detail;

      body.append(heading, detail);
      li.append(num, body);
      this.pwaStepsList.appendChild(li);
    });

    if (guide.tip) {
      this.pwaTipBox.textContent = guide.tip;
      this.pwaTipBox.classList.remove('hidden');
    } else {
      this.pwaTipBox.classList.add('hidden');
    }

    this.pwaNativeBtn.classList.toggle('hidden', !(pwa?.hasNativePrompt && pwa.defaultTab === tab));
  }

  public syncPlayerProfiles(state: PlayerProfilesSave): void {
    this.latestProfiles = state;
    const active = getActivePlayerProfile(state);
    this.kidStrip.innerHTML = '';

    for (const kid of state.profiles) {
      const isCurrent = kid.id === active.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `kid-pill${isCurrent ? ' active' : ''}`;
      btn.style.setProperty('--kid-color', kid.colorHex);
      btn.disabled = this.isSwitchingProfile;
      btn.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');

      const avSpan = document.createElement('span');
      avSpan.className = 'kid-pill-avatar';
      avSpan.setAttribute('aria-hidden', 'true');
      avSpan.textContent = getProfileAvatarEmoji(kid.avatar);

      const nameSpan = document.createElement('span');
      nameSpan.className = 'kid-pill-name';
      nameSpan.textContent = kid.name;

      btn.append(avSpan, nameSpan);
      btn.addEventListener('click', () => {
        if (this.isSwitchingProfile) return;
        if (kid.id === active.id) {
          this.openKidModal('edit', kid);
          return;
        }
        this.isSwitchingProfile = true;
        void this.callbacks.onSelectProfile(kid.id).finally(() => {
          this.isSwitchingProfile = false;
          if (this.latestProfiles) this.syncPlayerProfiles(this.latestProfiles);
        });
      });
      this.kidStrip.appendChild(btn);
    }

    if (state.profiles.length < MAX_PLAYER_PROFILES) {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'kid-pill kid-pill-add';
      addBtn.id = 'btn-add-kid-profile';
      addBtn.disabled = this.isSwitchingProfile;
      addBtn.textContent = '+ Add Player';
      addBtn.addEventListener('click', () => {
        this.openKidModal('create');
      });
      this.kidStrip.appendChild(addBtn);
    }
  }

  public setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
    this.menuMuteBtn.textContent = muted ? '🔇 Sound: Off' : '🔊 Sound: On';
  }

  private setSpeciesButtonsDisabled(disabled: boolean): void {
    for (const btn of this.entrySpeciesCards.values()) btn.disabled = disabled;
    for (const btn of this.hudSpeciesButtons.values()) btn.disabled = disabled;
  }

  private refreshMenuShowcaseCopy(): void {
    const cfg = getSpeciesConfig(this.activeSpeciesId);
    const activeProfile = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
    const petName = getPetDisplayName(activeProfile, false);
    const shortPetName = getPetDisplayName(activeProfile, true);

    this.backdrop.dataset.species = this.activeSpeciesId;
    this.spotlightKicker.textContent = activeProfile?.nickname
      ? `${cfg.shortName} • ${cfg.styleBadge}`
      : cfg.styleBadge;
    this.spotlightName.textContent = petName;

    if (activeProfile && activeProfile.hatched) {
      const prog = getBondProgress(activeProfile);
      const visitNote = activeProfile.visitDays > 1 ? ` • Day ${activeProfile.visitDays}` : '';
      this.spotlightStats.textContent = `★ Lv ${prog.level} ${prog.title} • ${cfg.sizeLabel}${visitNote}`;
    } else {
      this.spotlightStats.textContent = `🥚 Ready to Hatch • ${cfg.sizeLabel}`;
    }

    this.powersLabel.textContent = `${shortPetName} Signature Play`;
    this.powersGrid.innerHTML = cfg.highlights
      .map(
        (h) =>
          `<span class="power-chip"><span class="power-emoji" aria-hidden="true">${h.emoji}</span>${h.label}</span>`,
      )
      .join('');

    this.renameEntryBtn.textContent = activeProfile?.nickname
      ? `✏️ ${activeProfile.nickname}`
      : '✏️ Name Dino';

    this.refreshHeroCtaCopy();
  }

  private refreshHeroCtaCopy(): void {
    const activeProfile = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
    const petShort = getPetDisplayName(activeProfile, true);
    const isHatched = Boolean(activeProfile?.hatched);
    const bondTag =
      isHatched && activeProfile
        ? `Continue with Lv ${activeProfile.bondLevel} ${petShort}`
        : `Tap to hatch ${petShort} in your room`;

    if (this.primaryAction === 'webxr_ar') {
      const isTablet = Boolean(this.lastCapabilities?.isHandheldLikely);
      this.heroMainText.textContent = isTablet ? '✨ Start Room AR' : '✨ Enter Living Room AR';
      this.heroSubText.textContent = this.savedRoomScan ? `${bondTag} • Saved room ready!` : bondTag;
    } else if (this.primaryAction === 'camera_ar') {
      this.heroMainText.textContent = '📷 Start Camera AR';
      this.heroSubText.textContent = bondTag;
    } else if (this.primaryAction === 'touch_room') {
      this.heroMainText.textContent = `▶ Play with ${petShort}`;
      this.heroSubText.textContent = isHatched
        ? `Continue with Lv ${activeProfile?.bondLevel ?? 1} companion in 3D Room`
        : 'Hatch & play in the interactive 3D Living Room';
    } else if (this.primaryAction === 'desktop') {
      this.heroMainText.textContent = `▶ Play with ${petShort}`;
      this.heroSubText.textContent = isHatched
        ? `Continue Lv ${activeProfile?.bondLevel ?? 1} adventure in 3D Living Room`
        : 'Hatch & explore the interactive 3D Living Room';
    }
  }

  public syncRoster(roster: PetRosterSave): void {
    this.latestRoster = roster;
    let hatchedCount = 0;
    for (const sid of ALL_SPECIES_IDS) {
      const profile = roster.profiles[sid];
      const nameEl = this.entrySpeciesName.get(sid);
      const statusEl = this.entrySpeciesStatus.get(sid);
      const xpWrap = this.entrySpeciesXpWrap.get(sid);
      const xpFill = this.entrySpeciesXpFill.get(sid);
      const hudBtn = this.hudSpeciesButtons.get(sid);
      if (!profile || !statusEl) continue;

      const label = getPetDisplayName(profile, true);
      if (nameEl) nameEl.textContent = label;
      if (hudBtn) hudBtn.textContent = label;

      if (profile.hatched) {
        hatchedCount += 1;
        const prog = getBondProgress(profile);
        statusEl.textContent = prog.isMaxLevel ? `★ Lv ${prog.level} Max` : `★ Lv ${prog.level}`;
        statusEl.classList.add('is-hatched');
        if (xpWrap && xpFill) {
          xpWrap.classList.remove('hidden');
          xpFill.style.width = `${Math.round(Math.max(0.08, prog.progress01) * 100)}%`;
        }
      } else {
        statusEl.textContent = '🥚 Hatch';
        statusEl.classList.remove('is-hatched');
        if (xpWrap) xpWrap.classList.add('hidden');
      }
    }
    this.resetEntryBtn.disabled = hatchedCount === 0;
    this.resetEntryBtn.title =
      hatchedCount > 0 ? 'Reset a hatched dino back to an unhatched egg' : 'All dinos are already eggs';
    this.refreshMenuShowcaseCopy();
  }

  public setActiveSpecies(speciesId: SpeciesId): void {
    this.activeSpeciesId = speciesId;
    const cfg = getSpeciesConfig(speciesId);
    for (const [sid, btn] of this.entrySpeciesCards.entries()) {
      btn.classList.toggle('active', sid === speciesId);
    }
    for (const [sid, btn] of this.hudSpeciesButtons.entries()) {
      btn.classList.toggle('active', sid === speciesId);
    }
    const isFlyer = cfg.locomotionMode === 'flying';
    const isTrike = speciesId === 'trike_baby';
    const isBrachio = speciesId === 'brachio_baby';
    this.rightPerchBtn.classList.toggle('hidden', !cfg.canPerchOnHand);
    this.leftPerchBtn.classList.toggle('hidden', !cfg.canPerchOnHand);
    this.clapBtn.classList.toggle('hidden', !isFlyer);
    this.thermalBtn.classList.toggle('hidden', !isFlyer);
    this.hoopsBtn.classList.toggle('hidden', !isFlyer);
    this.groomBtn.classList.toggle('hidden', !isFlyer && !isTrike && !isBrachio);
    this.groomBtn.textContent = isTrike
      ? 'Scratch Frill (P)'
      : isBrachio
        ? 'Rub Neck (P)'
        : 'Groom Crest (P)';
    this.roostBtn.classList.toggle('hidden', !isFlyer);
    this.wallClingBtn.classList.toggle('hidden', !isFlyer);
    this.flyBtn.classList.toggle('hidden', !isFlyer);
    this.sparBtn.classList.toggle('hidden', !isTrike);
    this.melonBtn.classList.toggle('hidden', !isTrike);
    this.brachioPeekBtn.classList.toggle('hidden', !isBrachio);
    this.brachioHugBtn.classList.toggle('hidden', !isBrachio);
    this.brachioStompBtn.classList.toggle('hidden', !isBrachio);
    this.couchBtn.classList.toggle('hidden', isBrachio);
    this.couchBtn.textContent = isFlyer ? 'Perch Couch' : 'Hop Couch';
    this.tableHideBtn.classList.toggle('hidden', isFlyer || isBrachio);

    const fishBtn = this.toolButtons.get('fish');
    if (fishBtn) fishBtn.classList.toggle('hidden', !isFlyer);
    const amberBtn = this.toolButtons.get('amber');
    if (amberBtn) amberBtn.classList.toggle('hidden', !isFlyer);
    const fernBtn = this.toolButtons.get('fern');
    if (fernBtn) fernBtn.classList.toggle('hidden', !isTrike);
    const melonBtn = this.toolButtons.get('melon');
    if (melonBtn) melonBtn.classList.toggle('hidden', !isTrike);
    const leavesBtn = this.toolButtons.get('leaf_branch');
    if (leavesBtn) leavesBtn.classList.toggle('hidden', !isBrachio);
    const ringBtn = this.toolButtons.get('flower_ring');
    if (ringBtn) ringBtn.classList.toggle('hidden', !isBrachio);
    const snowBtn = this.toolButtons.get('snowball');
    if (snowBtn) snowBtn.classList.toggle('hidden', !this.winterSeasonActive);
    if (!isFlyer && (this.activeTool === 'fish' || this.activeTool === 'amber')) {
      this.setActiveTool('hand');
    }
    if (!isTrike && (this.activeTool === 'fern' || this.activeTool === 'melon')) {
      this.setActiveTool('hand');
    }
    if (!isBrachio && (this.activeTool === 'leaf_branch' || this.activeTool === 'flower_ring')) {
      this.setActiveTool('hand');
    }
    if (!this.winterSeasonActive && this.activeTool === 'snowball') {
      this.setActiveTool('hand');
    }

    this.refreshMenuShowcaseCopy();
  }

  public setWinterMode(active: boolean): void {
    this.winterSeasonActive = active;
    const snowBtn = this.toolButtons.get('snowball');
    if (snowBtn) snowBtn.classList.toggle('hidden', !active);
    if (!active && this.activeTool === 'snowball') {
      this.setActiveTool('hand');
    }
    for (const meta of WEARABLE_CATALOG) {
      const btn = this.wearableButtons.get(meta.id);
      if (!btn) continue;
      btn.classList.toggle('hidden', !isWearableSeasonallyAvailable(meta.id, active));
    }
  }

  public setHandPerchOffered(side: HandPerchSide, offered: boolean): void {
    if (side === 'right') {
      this.rightPerchBtn.classList.toggle('active', offered);
      this.rightPerchBtn.textContent = offered ? 'Lower Right (H)' : 'Right Hand (H)';
    } else {
      this.leftPerchBtn.classList.toggle('active', offered);
      this.leftPerchBtn.textContent = offered ? 'Lower Left (L)' : 'Left Hand (L)';
    }
  }

  public setActiveTool(tool: DesktopTool): void {
    this.activeTool = tool;
    for (const [id, btn] of this.toolButtons.entries()) {
      btn.classList.toggle('active', id === tool);
    }
    const tip = this.desktopHud.querySelector('#tool-tip');
    if (tip) {
      const isFlyer = getSpeciesConfig(this.activeSpeciesId).locomotionMode === 'flying';
      const isTrike = this.activeSpeciesId === 'trike_baby';
      const isBrachio = this.activeSpeciesId === 'brachio_baby';
      const tips: Record<DesktopTool, string> = {
        hand: isFlyer
          ? 'H/L = Hand Shuttle • C = Clap • T = Thermal • G = Hoops • R = High Roost • W = Wall Cling • P = Groom • 7 = Fish • 8 = Amber'
          : isTrike
            ? 'Drag over frill or horns to scratch! • B = Play-Spar Boop • N = Melon Bowling • P = Scratch Frill • 9 = Fern • 0 = Melon'
            : isBrachio
              ? 'Drag along long neck or forehead dome to rub! • A = Leaf Branch • D = Flower Ring Toss • E = Peek Table • Q = Neck Hug • S = Stomp Dance • P = Rub Neck'
              : 'Drag over dino head to pet or belly to tickle • Click floor to call • Right-drag to orbit',
        berry: 'Click anywhere on the floor to toss a sweet Prehistoric Berry!',
        biscuit: 'Click anywhere on the floor to toss a crunchy Dino-Biscuit!',
        pepper: 'Click anywhere on the floor to toss a Spicy Volcano Pepper (watch out for the sneeze!)',
        fish: 'Click anywhere in the room to toss a shimmering Fish high into the air for a mid-air swoop catch!',
        amber:
          'Click anywhere in the room to toss a glinting Amber Gem — watch it swoop with talons and gift it back!',
        fern: 'Click anywhere on the floor to toss a Crunchy Leafy Fern — Baby Triceratops favorite!',
        melon: 'Click anywhere on the floor to roll a Prehistoric Melon & spawn 3 Soft Bowling Blocks!',
        leaf_branch:
          'Click anywhere in the room to hover/toss a lush Treetop Leaf-Branch — watch Baby Brachio stretch high to nibble it!',
        flower_ring:
          'Click to toss a glowing pastel Flower Ring — watch Baby Brachio catch & stack up to 3 rings right around its long neck!',
        ball: 'Click anywhere in the room to throw the room-bouncing Fetch Ball!',
        firefly: 'Move your mouse across the floor to guide the glowing Firefly — watch your dino chase it!',
        bubbles:
          'Click or drag anywhere to blow floating rainbow Soap Bubbles! Click bubbles to pop them or watch your dinos jump & swoop!',
        snowball:
          'Click a dino for a playful snow boop (snout puff / horn kebab / mid-air shred!), click the floor to roll snowballs, or toss 3 in one spot to build & SMASH a Mini Snowman!',
      };
      tip.textContent = tips[tool];
    }
  }

  public getActiveTool(): DesktopTool {
    return this.activeTool;
  }

  private primaryAction: 'webxr_ar' | 'camera_ar' | 'touch_room' | 'desktop' = 'desktop';
  private secondaryAction: 'desktop' | 'touch_room' = 'desktop';

  public setScanRoomPreviewEnabled(enabled: boolean): void {
    this.forceShowScanRoomBtn = enabled;
    const showScan = Boolean(this.lastCapabilities?.arSupported) || enabled;
    this.scanRoomArBtn.classList.toggle('hidden', !showScan);
    this.refreshScanBtnCopy();
  }

  private refreshScanBtnCopy(): void {
    if (this.savedRoomScan) {
      const s = summarizeSavedRoom(this.savedRoomScan);
      this.scanRoomArBtn.textContent = `🔍 Re-Scan Room (Saved • ${s.obstacleCount} obs)`;
      return;
    }
    const isQuest = Boolean(this.lastCapabilities?.arSupported && !this.lastCapabilities?.isHandheldLikely);
    this.scanRoomArBtn.textContent = isQuest ? '🔍 Scan / Check Room & Play AR' : '🔍 Scan Room & Play AR';
  }

  public syncSavedRoom(scan: SavedRoomScan | null): void {
    this.savedRoomScan = scan;
    this.refreshScanBtnCopy();
    this.refreshHeroCtaCopy();
  }

  public syncSavedPhotoRoom(room: SavedPhotoRoom | null, totalCount = room ? 1 : 0): void {
    this.savedPhotoRoom = room;
    this.savedPhotoRoomCount = totalCount;
    this.refreshPhotoRoomBtnCopy();
    if (!room) {
      this.setPhotoBackdropState(false, false);
    }
  }

  public setPhotoBackdropState(hasSavedPhoto: boolean, active: boolean): void {
    this.photoBgBtn.classList.toggle('active', hasSavedPhoto && active);
    if (!hasSavedPhoto) {
      this.photoBgBtn.textContent = '🖼️ Room Photo';
    } else {
      this.photoBgBtn.textContent = active ? '🖼️ Photo BG: On' : '🖼️ Photo BG: Off';
    }
  }

  private refreshPhotoRoomBtnCopy(): void {
    if (this.savedPhotoRoom) {
      const s = summarizePhotoRoom(this.savedPhotoRoom);
      const countSuffix =
        this.savedPhotoRoomCount > 1
          ? ` • ${this.savedPhotoRoomCount} rooms`
          : s.zoneCount > 0
            ? ` • ${s.zoneCount} spots`
            : '';
      this.photoRoomBtn.textContent = `🖼️ Photo Playroom (${this.savedPhotoRoom.name}${countSuffix})`;
      return;
    }
    this.photoRoomBtn.textContent = '📸 Photo Playroom • Snap or Pick from Gallery!';
  }

  public setCapabilities(report: XrCapabilityReport): void {
    this.lastCapabilities = report;
    this.arBtn.disabled = false;
    this.scanRoomArBtn.disabled = false;
    const showScanBtn = report.arSupported || this.forceShowScanRoomBtn;
    this.scanRoomArBtn.classList.toggle('hidden', !showScanBtn);
    // Show Photo Playroom on Tablets, Phones, and Desktop (hide only on Meta Quest 3 headset!)
    const isQuestHeadset = report.arSupported && !report.isHandheldLikely;
    this.photoRoomBtn.classList.toggle('hidden', isQuestHeadset);
    this.questSafetyNote.classList.toggle('hidden', !isQuestHeadset);
    this.refreshScanBtnCopy();
    this.refreshPhotoRoomBtnCopy();

    if (report.arSupported) {
      this.primaryAction = 'webxr_ar';
      this.secondaryAction = report.isHandheldLikely ? 'touch_room' : 'desktop';
      this.secondaryBtn.classList.remove('hidden');
      this.secondaryBtn.textContent = report.isHandheldLikely
        ? '🏠 Play in 3D Living Room'
        : '🏠 Open 3D Preview Room';
      this.friendlyStatusMessage = report.isHandheldLikely
        ? 'Point at your floor to place your cozy dino nest!'
        : 'Bare-hand tracking & real-room furniture hopping ready!';
      this.statusLine.textContent = this.friendlyStatusMessage;
    } else if (report.isAppleMobile || report.isHandheldLikely) {
      if (report.cameraArSupported) {
        this.primaryAction = 'camera_ar';
        this.secondaryAction = 'touch_room';
        this.secondaryBtn.classList.remove('hidden');
        this.secondaryBtn.textContent = '🏠 Play in 3D Living Room';
        this.friendlyStatusMessage = 'Rear Camera AR + interactive 3D Living Room ready!';
        this.statusLine.textContent = this.friendlyStatusMessage;
      } else {
        this.primaryAction = 'touch_room';
        this.secondaryAction = 'desktop';
        this.secondaryBtn.classList.add('hidden');
        this.friendlyStatusMessage = 'Open over HTTPS on iPhone/iPad for Camera AR!';
        this.statusLine.textContent = this.friendlyStatusMessage;
      }
    } else {
      // Desktop / Mac / PC: make the playable 3D Living Room the vibrant primary Hero CTA!
      this.primaryAction = 'desktop';
      this.secondaryAction = 'desktop';
      this.secondaryBtn.classList.add('hidden');
      this.friendlyStatusMessage = '🥽 Also supports real-room AR on Quest 3, Android & iPhone/iPad!';
      this.statusLine.textContent = this.friendlyStatusMessage;
    }

    this.refreshHeroCtaCopy();
  }

  public getShowcaseStageRect(): ShowcaseStageRect | null {
    const r = this.stageHud.getBoundingClientRect();
    if (!Number.isFinite(r.width) || !Number.isFinite(r.height) || r.width < 40 || r.height < 40) {
      return null;
    }
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
    };
  }

  public observeShowcaseStageResize(onChange: () => void): () => void {
    if (typeof ResizeObserver === 'undefined') return () => {};
    let lastW = -1;
    let lastH = -1;
    let lastTop = -1;
    let lastLeft = -1;
    const ro = new ResizeObserver(() => {
      const r = this.stageHud.getBoundingClientRect();
      if (
        Math.abs(r.width - lastW) < 2 &&
        Math.abs(r.height - lastH) < 2 &&
        Math.abs(r.top - lastTop) < 2 &&
        Math.abs(r.left - lastLeft) < 2
      ) {
        return;
      }
      lastW = r.width;
      lastH = r.height;
      lastTop = r.top;
      lastLeft = r.left;
      onChange();
    });
    ro.observe(this.stageHud);
    return () => ro.disconnect();
  }

  public showMenu(): void {
    this.arBtn.disabled = false;
    this.scanRoomArBtn.disabled = false;
    this.backdrop.classList.remove('hidden');
    this.desktopHud.classList.add('hidden');
    this.hintBanner.classList.add('hidden');
    this.refreshMenuShowcaseCopy();
  }

  public enterDesktopMode(): void {
    this.disarmDeleteKid();
    this.kidModal.classList.add('hidden');
    this.nickModal.classList.add('hidden');
    this.pwaModal.classList.add('hidden');
    this.resetModal.classList.add('hidden');
    this.backdrop.classList.add('hidden');
    this.desktopHud.classList.remove('hidden');
    this.hintBanner.classList.remove('hidden');
  }

  public enterArMode(): void {
    this.disarmDeleteKid();
    this.kidModal.classList.add('hidden');
    this.nickModal.classList.add('hidden');
    this.pwaModal.classList.add('hidden');
    this.resetModal.classList.add('hidden');
    this.backdrop.classList.add('hidden');
    this.desktopHud.classList.add('hidden');
    this.hintBanner.classList.add('hidden');
  }

  public setHint(text: string): void {
    this.hintBanner.textContent = text;
  }

  public setStateReadout(text: string): void {
    this.stateReadout.textContent = text;
  }

  public setRoomDebugLabel(enabled: boolean): void {
    this.debugBtn.textContent = enabled ? 'Room Mesh: On' : 'Room Mesh: Off';
  }

  public syncPlaydateState(active: boolean, hatchedCount: number): void {
    const canPlaydate = hatchedCount >= 2;
    this.playdateEntryBtn.classList.toggle('active', active);
    this.playdateEntryBtn.classList.toggle('locked', !canPlaydate);
    const entryText = this.playdateEntryBtn.querySelector('#entry-playdate-text');
    if (entryText) {
      entryText.textContent = !canPlaydate
        ? `Playdate Mode (${hatchedCount}/3 hatched — hatch 2+ eggs!)`
        : active
          ? `Playdate Mode: ON (${hatchedCount} dinos together!)`
          : `Playdate Mode: Off (${hatchedCount} dinos ready!)`;
    }
    this.playdateHudBtn.classList.toggle('active', active);
    this.playdateHudBtn.textContent = active
      ? `🐾 Playdate: On (${hatchedCount})`
      : canPlaydate
        ? '🐾 Playdate (V)'
        : `🐾 Playdate (${hatchedCount}/3)`;
    this.partyHudBtn.classList.toggle('hidden', !active);
    this.picnicHudBtn.classList.toggle('hidden', !active);
    this.gatherHudBtn.classList.toggle('hidden', !active);
    if (!active) this.setGatherPhotoReady(false);
  }

  public setGatherPhotoReady(ready: boolean): void {
    if (this.lastPhotoReady === ready) return;
    this.lastPhotoReady = ready;
    this.snapPhotoHudBtn.classList.toggle('hidden', !ready);
  }

  public pulseBondBar(): void {
    this.bondBarWrap.classList.remove('bond-pulse');
    void this.bondBarWrap.offsetWidth;
    this.bondBarWrap.classList.add('bond-pulse');
    if (this.bondPulseTimer !== null) window.clearTimeout(this.bondPulseTimer);
    this.bondPulseTimer = window.setTimeout(() => {
      this.bondBarWrap.classList.remove('bond-pulse');
      this.bondPulseTimer = null;
    }, 580);
  }

  public showCelebrationToast(text: string, durationMs = 3000): void {
    this.bondToast.textContent = text;
    this.bondToast.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.bondToast.classList.add('hidden');
      this.toastTimer = null;
    }, durationMs);
  }

  public syncProfileUnlocks(profile: PetProfile): void {
    this.unlockStrip.classList.toggle('hidden', !profile.hatched);
    this.bondBarWrap.classList.toggle('hidden', !profile.hatched);

    if (profile.hatched) {
      const p = getBondProgress(profile);
      const stampsCount = profile.bondV3?.stampsToday?.length ?? 0;
      this.bondBarFill.style.width = `${Math.round(p.progress01 * 100)}%`;
      this.bondBarFill.classList.toggle('is-max', p.isMaxLevel);
      this.bondBarText.textContent = p.pendingMilestone
        ? `Lv ${p.level} • ✨ ${p.pendingMilestone.emoji} ${p.pendingMilestone.label}! (★${stampsCount}/5)`
        : p.isMaxLevel
          ? p.keepsakeTier > 0
            ? `Lv ${p.level} ${p.title} • ✦${p.keepsakeTier} • ★${stampsCount}/5`
            : `Lv ${p.level} ${p.title} • ★${stampsCount}/5 (${p.xpInLevel}/${p.xpForNextLevel})`
          : `Lv ${p.level} ${p.title} • ★${stampsCount}/5 • ${p.xp}/${p.nextLevelThreshold} BP`;
    }

    const xyloUnlocked = profile.hatched && isXylophoneUnlocked(profile.bondLevel);
    this.xylophoneBtn.disabled = !xyloUnlocked;
    this.xylophoneBtn.textContent = xyloUnlocked ? '🎹 Xylophone (Y)' : '🎹 Xylophone (Lv 8)';

    for (const meta of TRICK_CATALOG) {
      const btn = this.trickButtons.get(meta.id);
      if (!btn) continue;
      const unlocked = profile.unlockedTricks.includes(meta.id);
      btn.disabled = !unlocked;
      btn.textContent = unlocked ? meta.label : `${meta.label} (Lv ${meta.unlockLevel})`;
    }

    for (const meta of WEARABLE_CATALOG) {
      const btn = this.wearableButtons.get(meta.id);
      if (!btn) continue;
      const available = isWearableSeasonallyAvailable(meta.id, this.winterSeasonActive);
      btn.classList.toggle('hidden', !available);
      if (!available) continue;
      const unlocked = profile.unlockedWearables.includes(meta.id);
      const equipped =
        profile.equippedHat === meta.id ||
        profile.equippedNeck === meta.id ||
        profile.equippedFace === meta.id;
      btn.disabled = !unlocked;
      btn.classList.toggle('equipped', equipped);
      btn.textContent = unlocked ? meta.label : `${meta.label} (Lv ${meta.unlockLevel})`;
    }
  }
}
