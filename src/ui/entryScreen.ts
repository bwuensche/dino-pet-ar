import { computePlaydateSyncKey, TwoTapConfirmMachine } from '../core/hud/hudState.ts';
import {
  resolvePrimaryPlayMode,
  type CelebrationToastOptions,
  type PlayModeChoice,
  type ResolvedPlayMode,
} from '../core/hud/kidMenu.ts';
import {
  getBondProgress,
  getPetDisplayName,
  MAX_PET_NICKNAME_LENGTH,
  PET_NICKNAME_PRESETS,
} from '../core/domain/petState.ts';
import type { SavedPhotoRoom } from '../core/persistence/photoRoomStore.ts';
import { getPwaInstallGuide, type PwaGuideTab, type PwaInstallUiState } from '../core/platform/pwaInstall.ts';
import { summarizeSavedRoom, type SavedRoomScan } from '../core/persistence/roomScanStore.ts';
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
} from '../core/persistence/saveStore.ts';
import type { XrCapabilityReport } from '../core/platform/sessionState.ts';
import type { ShowcaseStageRect } from '../core/hud/showcaseCamera.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { buildFriendsTrayHtml, syncFriendsTrayButtons } from './friendsTray.ts';
import type { NativeInstallOutcome } from './pwaController.ts';

const RESOLVED_MODE_TO_CHOICE: Record<ResolvedPlayMode, PlayModeChoice> = {
  webxr_ar: 'live_ar',
  camera_ar: 'live_ar',
  photo_room: 'photo_room',
  touch_room: 'room_3d',
  desktop: 'room_3d',
};

const RESOLVED_MODE_ICON: Record<ResolvedPlayMode, string> = {
  webxr_ar: '📷',
  camera_ar: '📷',
  photo_room: '🖼️',
  touch_room: '🏠',
  desktop: '🏠',
};

export interface EntryScreenCallbacks {
  onEnterAr: () => Promise<void>;
  onEnterArWithRoomScan: () => Promise<void>;
  onEnterCameraAr: () => Promise<void>;
  onOpenPhotoPlayroom: () => void;
  onLaunchSavedPhotoRoom?: () => void;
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
  onTogglePlaydateMember?: (speciesId: SpeciesId) => Promise<void>;
  onInviteAllPlaydate?: () => Promise<void>;
  onSoloPlaydate?: () => Promise<void>;
  onShowcaseGreet: () => void;
  onResetEgg: (speciesId?: SpeciesId) => void;
  onToggleMute: () => boolean;
  onTriggerNativeInstall: () => Promise<NativeInstallOutcome>;
  onApplyPwaUpdate: () => void;
  onSetMasterVolume: (volume01: number) => void;
  onSetBreakTimerMin: (minutes: number) => void;
  onSetLittleExplorerMode?: (enabled: boolean) => void;
  onSetPreferredPlayMode?: (mode: PlayModeChoice) => void;
  onClearSavedRoomScans: () => void;
  onClearAllPhotoRooms: () => void;
  onResetAllDeviceData: () => void;
  onShowToast?: (text: string, durationMs?: number, opts?: CelebrationToastOptions) => void;
  onUiPop?: (pitchScale?: number) => void;
  onUiOpen?: () => void;
}

type GrownUpDeleteKey = 'scans' | 'photos' | 'all';

const GROWNUP_HOLD_MS = 1800;

/**
 * Pure Entry Screen & 5 Modals (Kid Profiles, Pet Nicknames, Reset Dino to Egg,
 * Grown-Up Corner with 1.8 s parental hold, and PWA Install Guide).
 * Zero Playroom HUD code — gameplay HUD lives in `src/ui/playroomHud.ts`.
 */
export class EntryScreen {
  private readonly backdrop: HTMLDivElement;
  private readonly stageHud: HTMLDivElement;
  private readonly arBtn: HTMLButtonElement;
  private readonly scanRoomArBtn: HTMLButtonElement;
  private readonly heroMainText: HTMLSpanElement;
  private readonly heroSubText: HTMLSpanElement;
  private readonly modeSwitcherRow: HTMLDivElement;
  private readonly modeArPill: HTMLButtonElement;
  private readonly modePhotoPill: HTMLButtonElement;
  private readonly modePhotoEditBtn: HTMLButtonElement;
  private readonly modeRoom3dPill: HTMLButtonElement;
  private readonly statusLine: HTMLParagraphElement;
  private readonly spotlightKicker: HTMLSpanElement;
  private readonly spotlightName: HTMLElement;
  private readonly spotlightRenameBtn: HTMLButtonElement;
  private readonly spotlightStats: HTMLSpanElement;
  private readonly stageGreetBtn: HTMLButtonElement;

  private readonly kidSwitcherBtn: HTMLButtonElement;
  private readonly kidSwitcherTray: HTMLDivElement;
  private readonly kidStrip: HTMLDivElement;
  private readonly editActiveKidBtn: HTMLButtonElement;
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
  private readonly pwaModal: HTMLDivElement;
  private readonly pwaBadge: HTMLSpanElement;
  private readonly pwaTitle: HTMLElement;
  private readonly pwaSubtitle: HTMLParagraphElement;
  private readonly pwaStepsList: HTMLOListElement;
  private readonly pwaTipBox: HTMLDivElement;
  private readonly pwaNativeBtn: HTMLButtonElement;
  private readonly pwaTabButtons = new Map<PwaGuideTab, HTMLButtonElement>();

  private readonly menuMuteBtn: HTMLButtonElement;
  private readonly resetEntryBtn: HTMLButtonElement;
  private readonly grownUpBtn: HTMLButtonElement;
  private readonly grownUpHoldTip: HTMLSpanElement;
  private readonly questSafetyNote: HTMLDivElement;
  private readonly grownUpModal: HTMLDivElement;
  private readonly grownUpCard: HTMLDivElement;
  private readonly grownUpBody: HTMLDivElement;
  private readonly grownUpPrivacyAccordion: HTMLDetailsElement;
  private readonly grownUpAutoSaveHint: HTMLSpanElement;
  private readonly grownUpVolRange: HTMLInputElement;
  private readonly grownUpVolLabel: HTMLSpanElement;
  private readonly grownUpAgeStandardBtn: HTMLButtonElement;
  private readonly grownUpAgeLittleBtn: HTMLButtonElement;
  private readonly grownUpTimerButtons = new Map<number, HTMLButtonElement>();
  private readonly grownUpClearScansBtn: HTMLButtonElement;
  private readonly grownUpClearPhotosBtn: HTMLButtonElement;
  private readonly grownUpResetAllBtn: HTMLButtonElement;
  private readonly grownUpPhotoRoomBtn: HTMLButtonElement;
  private readonly grownUpStatus: HTMLParagraphElement;

  private readonly resetModal: HTMLDivElement;
  private readonly resetModalSub: HTMLParagraphElement;
  private readonly resetDinoList: HTMLDivElement;

  private readonly playdateEntryBtn: HTMLButtonElement;
  private readonly entryFriendsTray: HTMLDivElement;
  private readonly entryFriendButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly entryFriendsAllBtn: HTMLButtonElement;
  private readonly entryFriendsSoloBtn: HTMLButtonElement;

  private readonly entrySpeciesCards = new Map<SpeciesId, HTMLButtonElement>();
  private readonly entrySpeciesName = new Map<SpeciesId, HTMLElement>();
  private readonly entrySpeciesStatus = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpFill = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpWrap = new Map<SpeciesId, HTMLSpanElement>();

  private readonly callbacks: EntryScreenCallbacks;
  private readonly deleteKidConfirm: TwoTapConfirmMachine<'delete_kid'>;
  private readonly resetRowConfirm: TwoTapConfirmMachine<SpeciesId>;
  private readonly grownUpDeleteConfirm: TwoTapConfirmMachine<GrownUpDeleteKey>;

  private grownUpHoldTimer: number | null = null;
  private grownUpTipTimer: number | null = null;
  private grownUpSaveHintTimer: number | null = null;
  private grownUpHoldTriggered = false;
  private grownUpVolume01 = 0.85;
  private grownUpBreakTimerMin = 0;
  private littleExplorerMode = false;
  private preferredPlayMode: PlayModeChoice = 'auto';

  private forceShowScanRoomBtn = false;
  private savedRoomScan: SavedRoomScan | null = null;
  private savedPhotoRoom: SavedPhotoRoom | null = null;
  private savedPhotoRoomCount = 0;
  private kidTrayOpen = false;
  private pwaUpdateDismissed = false;
  private latestPwaState: PwaInstallUiState | null = null;
  private activePwaTab: PwaGuideTab = 'android';
  private kidModalMode: 'create' | 'edit' = 'create';
  private kidModalTargetId: string | null = null;
  private kidModalAvatar: ProfileAvatarId = 'dino';
  private kidModalColor: string = PROFILE_COLORS[0];
  private latestProfiles: PlayerProfilesSave | null = null;
  private isSwitchingProfile = false;
  private entryFriendsOpen = false;
  private lastPlaydateHatchedCount = 0;
  private lastPlaydateKey = '';
  private activeSpeciesId: SpeciesId;
  private isSwitchingSpecies = false;
  private latestRoster: PetRosterSave | null = null;
  private lastCapabilities: XrCapabilityReport | null = null;
  private friendlyStatusMessage = '';
  private resolvedPrimaryMode: ResolvedPlayMode = 'desktop';

  private readonly resizeObservers: ResizeObserver[] = [];
  private readonly handleWindowResize: () => void;
  private readonly handleWindowKeydown: (ev: KeyboardEvent) => void;

  constructor(container: HTMLElement, initialSpeciesId: SpeciesId, callbacks: EntryScreenCallbacks) {
    this.activeSpeciesId = initialSpeciesId;
    this.callbacks = callbacks;

    const timerAdapter = {
      setTimeout: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
      clearTimeout: (id: number) => window.clearTimeout(id),
    };
    this.deleteKidConfirm = new TwoTapConfirmMachine<'delete_kid'>({
      timeoutMs: 3600,
      timer: timerAdapter,
      onChange: (state) => this.renderDeleteKidConfirmVisual(state.armedKey === 'delete_kid'),
    });
    this.resetRowConfirm = new TwoTapConfirmMachine<SpeciesId>({
      timeoutMs: 4200,
      timer: timerAdapter,
      onChange: (state) => this.renderResetRowConfirmVisual(state.armedKey),
    });
    this.grownUpDeleteConfirm = new TwoTapConfirmMachine<GrownUpDeleteKey>({
      timeoutMs: 4200,
      timer: timerAdapter,
      onChange: (state) => this.renderGrownUpDeleteConfirmVisual(state.armedKey),
    });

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
              <span class="species-status-pill" data-species-status="${sid}">🥚 Hatch</span>
            </span>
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
              <span class="brand-sub">Cozy Living Room Companions</span>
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
            <button class="stage-greet-btn" id="btn-stage-greet" type="button" aria-label="Say Hi">
              <span class="greet-icon" aria-hidden="true">👋</span>
              <span class="greet-label">Say Hi!</span>
            </button>
          </div>
          <div class="stage-orbit-tip">✨ Drag to spin • Tap dino to say hi!</div>
        </div>
      </div>

      <aside class="launch-deck" aria-label="Choose dinosaur and play">
        <div class="deck-top-bar">
          <div class="kid-switcher-wrap">
            <button class="kid-switcher-pill" id="btn-kid-switcher" type="button" aria-expanded="false" aria-label="Switch player">
              <span class="kid-switcher-avatar" id="kid-switcher-avatar">🦖</span>
              <span class="kid-switcher-name" id="kid-switcher-name">Player 1</span>
              <span class="kid-switcher-caret" aria-hidden="true">▾</span>
            </button>
          </div>
          <div class="deck-top-actions">
            <button class="deck-circle-btn" id="btn-menu-mute" type="button" title="Toggle Sound" aria-label="Toggle Sound">🔊</button>
            <div class="grownup-hold-wrap">
              <button class="deck-circle-btn grownup-hold-btn" id="btn-grownup-corner" type="button" title="Hold 2s for Grown-Up Corner" aria-label="Hold 2 seconds for Grown-Up Corner">
                <svg class="grownup-hold-ring" viewBox="0 0 48 48" aria-hidden="true">
                  <circle class="grownup-hold-track" cx="24" cy="24" r="21"></circle>
                  <circle class="grownup-hold-fill" cx="24" cy="24" r="21"></circle>
                </svg>
                <span class="grownup-gear-icon" aria-hidden="true">⚙️</span>
              </button>
              <span class="grownup-hold-tip hidden" id="grownup-hold-tip" role="status">🔒 Hold 2s for Grown-Ups</span>
            </div>
          </div>
        </div>

        <div class="kid-switcher-tray hidden" id="kid-switcher-tray">
          <div class="kid-bar-top">
            <span class="kid-bar-label">Who's Playing?</span>
            <button class="kid-edit-link" id="btn-edit-active-kid" type="button">✏️ Edit Player</button>
          </div>
          <div class="kid-profile-strip" id="kid-profile-strip"></div>
        </div>

        <div class="deck-heading-row">
          <h1>Pick Your Dino</h1>
          <button class="playdate-entry-btn hidden" id="btn-entry-playdate" type="button" aria-expanded="false">
            <span class="playdate-emoji" aria-hidden="true">🐾</span>
            <span class="playdate-text" id="entry-playdate-text">Friends</span>
          </button>
        </div>

        ${buildFriendsTrayHtml({
          extraClass: 'entry-friends-tray',
          ariaLabel: 'Choose Playdate Friends',
          rootAttr: 'id="entry-friends-tray"',
          friendAttr: 'data-entry-friend',
          badgeAttr: 'data-entry-friend-badge',
          allBtnAttr: 'id="entry-friends-all"',
          soloBtnAttr: 'id="entry-friends-solo"',
          compactNames: false,
        })}

        <div class="species-picker" id="entry-species-picker">
          ${speciesCardsHtml}
        </div>

        <div class="btn-stack">
          <button class="btn btn-hero toy-press-btn" id="btn-enter-ar" type="button" disabled>
            <span class="btn-hero-main" id="btn-hero-main">Checking AR…</span>
            <span class="btn-hero-sub" id="btn-hero-sub">Getting your playroom ready…</span>
          </button>

          <div class="mode-switcher-row" id="entry-mode-pills" role="group" aria-label="Choose play mode">
            <button type="button" class="mode-pill-btn hidden" id="mode-pill-ar" data-mode-choice="live_ar" aria-label="Room AR">
              <span class="mode-pill-icon" aria-hidden="true">📷</span><span class="mode-pill-text">Room AR</span>
            </button>
            <div class="mode-pill-photo-wrap" id="mode-pill-photo-wrap">
              <button type="button" class="mode-pill-btn" id="mode-pill-photo" data-mode-choice="photo_room" aria-label="Photo Playroom">
                <span class="mode-pill-icon" aria-hidden="true">🖼️</span><span class="mode-pill-text" id="mode-pill-photo-label">Photo</span>
              </button>
              <button type="button" class="mode-pill-edit-btn hidden" id="mode-pill-photo-edit" title="Edit or snap room photo" aria-label="Edit or snap room photo">✏️</button>
            </div>
            <button type="button" class="mode-pill-btn" id="mode-pill-3d" data-mode-choice="room_3d" aria-label="3D Room">
              <span class="mode-pill-icon" aria-hidden="true">🏠</span><span class="mode-pill-text">3D Room</span>
            </button>
          </div>

          <button class="btn btn-scan-ar hidden" id="btn-scan-room-ar" type="button">
            🔍 Scan Room &amp; Play AR
          </button>
        </div>

        <div class="quest-safety-note hidden" id="quest-safety-note">
          <strong>🥽 Grown-Ups:</strong> Meta Quest is for ages 10+ (parent-managed, proper IPD fit). For younger kids, open this link on a tablet for hands-free 🖼️ Photo Room! Clear 2×2 m floor + overhead space &amp; take 15-min precautionary breaks.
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
          <p class="reset-modal-sub" id="reset-modal-sub">Tap a hatched dino twice to confirm resetting it back to a fresh egg.</p>
          <div class="reset-dino-list" id="reset-dino-list"></div>
          <div class="entry-modal-actions">
            <div class="entry-modal-actions-right">
              <button type="button" class="modal-btn modal-btn-ghost" id="btn-reset-cancel">Cancel</button>
            </div>
          </div>
        </div>
      </div>

      <div class="entry-modal-backdrop hidden" id="grownup-modal" role="dialog" aria-modal="true" aria-labelledby="grownup-modal-title">
        <div class="entry-modal-card grownup-modal-card" id="grownup-modal-card">
          <div class="entry-modal-head grownup-modal-head">
            <h2 id="grownup-modal-title">⚙️ Grown-Up Corner</h2>
            <button type="button" class="modal-close-btn" id="btn-grownup-close" aria-label="Close">✖️</button>
          </div>

          <div class="grownup-body-wrap">
            <div class="grownup-body" id="grownup-body">
              <div class="grownup-section">
                <div class="modal-field-label">🧒 Kid Play Style</div>
                <div class="grownup-age-grid">
                  <button type="button" class="grownup-age-btn active" id="btn-age-standard">
                    <strong>🦖 Dino Trainer (7+)</strong>
                    <span>Full toys, tricks &amp; room tools</span>
                  </button>
                  <button type="button" class="grownup-age-btn" id="btn-age-little">
                    <strong>🧒 Little Explorer (3–6)</strong>
                    <span>All toys &amp; gimmicks • 100% picture-only (zero reading)</span>
                  </button>
                </div>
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
                <div class="modal-field-label">📲 App, Room Photo &amp; Egg Management</div>
                <div class="grownup-tools-row">
                  <button type="button" class="modal-btn modal-btn-ghost grownup-tool-btn" id="btn-grownup-photo-room">🖼️ Setup Room Photo</button>
                  <button type="button" class="modal-btn modal-btn-ghost grownup-tool-btn" id="btn-install-app">📲 Save as App</button>
                  <button type="button" class="modal-btn modal-btn-ghost grownup-tool-btn" id="btn-reset-entry">🥚 Reset Dino to Egg</button>
                </div>
              </div>

              <details class="grownup-section grownup-accordion" id="grownup-privacy-accordion">
                <summary class="grownup-accordion-summary">
                  <span class="grownup-accordion-copy">
                    <span class="modal-field-label">🔒 On-Device Privacy &amp; Saved Data</span>
                    <span class="grownup-accordion-sub">100% local · Clear scans, photos, or reset device</span>
                  </span>
                  <span class="grownup-accordion-chevron" aria-hidden="true">▾</span>
                </summary>
                <div class="grownup-accordion-body">
                  <p class="grownup-note">Zero accounts, zero ads, zero analytics, zero cloud uploads. Saves, room scans, and room photos stay strictly inside this browser's local storage.</p>
                  <div class="grownup-delete-stack">
                    <button type="button" class="modal-btn modal-btn-ghost grownup-del-btn" id="btn-grownup-clear-scans">🗑️ Clear Saved Room Scans</button>
                    <button type="button" class="modal-btn modal-btn-ghost grownup-del-btn" id="btn-grownup-clear-photos">🗑️ Clear All Saved Room Photos</button>
                    <button type="button" class="modal-btn modal-btn-danger grownup-del-btn" id="btn-grownup-reset-all">⚠️ Reset All Data on This Device</button>
                  </div>
                  <p class="grownup-status hidden" id="grownup-status" role="status"></p>
                </div>
              </details>
            </div>
            <div class="grownup-scroll-fade" aria-hidden="true"></div>
          </div>

          <div class="entry-modal-actions grownup-modal-footer">
            <span class="grownup-autosave-hint" id="grownup-autosave-hint" role="status" aria-live="polite">✓ Changes save automatically</span>
            <button type="button" class="modal-btn modal-btn-primary grownup-done-btn" id="btn-grownup-done">Done</button>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.backdrop);

    // Query DOM references
    this.stageHud = this.backdrop.querySelector('.menu-stage-hud') as HTMLDivElement;
    this.arBtn = this.backdrop.querySelector('#btn-enter-ar') as HTMLButtonElement;
    this.scanRoomArBtn = this.backdrop.querySelector('#btn-scan-room-ar') as HTMLButtonElement;
    this.heroMainText = this.backdrop.querySelector('#btn-hero-main') as HTMLSpanElement;
    this.heroSubText = this.backdrop.querySelector('#btn-hero-sub') as HTMLSpanElement;
    this.modeSwitcherRow = this.backdrop.querySelector('#entry-mode-pills') as HTMLDivElement;
    this.modeArPill = this.backdrop.querySelector('#mode-pill-ar') as HTMLButtonElement;
    this.modePhotoPill = this.backdrop.querySelector('#mode-pill-photo') as HTMLButtonElement;
    this.modePhotoEditBtn = this.backdrop.querySelector('#mode-pill-photo-edit') as HTMLButtonElement;
    this.modeRoom3dPill = this.backdrop.querySelector('#mode-pill-3d') as HTMLButtonElement;
    this.statusLine = this.backdrop.querySelector('#xr-status-line') as HTMLParagraphElement;
    this.spotlightKicker = this.backdrop.querySelector('#spotlight-kicker') as HTMLSpanElement;
    this.spotlightName = this.backdrop.querySelector('#spotlight-name') as HTMLElement;
    this.spotlightRenameBtn = this.backdrop.querySelector('#btn-spotlight-rename') as HTMLButtonElement;
    this.spotlightStats = this.backdrop.querySelector('#spotlight-stats') as HTMLSpanElement;
    this.stageGreetBtn = this.backdrop.querySelector('#btn-stage-greet') as HTMLButtonElement;

    this.menuMuteBtn = this.backdrop.querySelector('#btn-menu-mute') as HTMLButtonElement;
    this.resetEntryBtn = this.backdrop.querySelector('#btn-reset-entry') as HTMLButtonElement;
    this.grownUpBtn = this.backdrop.querySelector('#btn-grownup-corner') as HTMLButtonElement;
    this.grownUpHoldTip = this.backdrop.querySelector('#grownup-hold-tip') as HTMLSpanElement;
    this.questSafetyNote = this.backdrop.querySelector('#quest-safety-note') as HTMLDivElement;
    this.grownUpModal = this.backdrop.querySelector('#grownup-modal') as HTMLDivElement;
    this.grownUpCard = this.backdrop.querySelector('#grownup-modal-card') as HTMLDivElement;
    this.grownUpBody = this.backdrop.querySelector('#grownup-body') as HTMLDivElement;
    this.grownUpPrivacyAccordion = this.backdrop.querySelector(
      '#grownup-privacy-accordion',
    ) as HTMLDetailsElement;
    this.grownUpAutoSaveHint = this.backdrop.querySelector('#grownup-autosave-hint') as HTMLSpanElement;
    this.grownUpVolRange = this.backdrop.querySelector('#grownup-volume-range') as HTMLInputElement;
    this.grownUpVolLabel = this.backdrop.querySelector('#grownup-volume-label') as HTMLSpanElement;
    this.grownUpAgeStandardBtn = this.backdrop.querySelector('#btn-age-standard') as HTMLButtonElement;
    this.grownUpAgeLittleBtn = this.backdrop.querySelector('#btn-age-little') as HTMLButtonElement;
    this.grownUpClearScansBtn = this.backdrop.querySelector('#btn-grownup-clear-scans') as HTMLButtonElement;
    this.grownUpClearPhotosBtn = this.backdrop.querySelector(
      '#btn-grownup-clear-photos',
    ) as HTMLButtonElement;
    this.grownUpResetAllBtn = this.backdrop.querySelector('#btn-grownup-reset-all') as HTMLButtonElement;
    this.grownUpPhotoRoomBtn = this.backdrop.querySelector('#btn-grownup-photo-room') as HTMLButtonElement;
    this.grownUpStatus = this.backdrop.querySelector('#grownup-status') as HTMLParagraphElement;

    this.resetModal = this.backdrop.querySelector('#reset-egg-modal') as HTMLDivElement;
    this.resetModalSub = this.backdrop.querySelector('#reset-modal-sub') as HTMLParagraphElement;
    this.resetDinoList = this.backdrop.querySelector('#reset-dino-list') as HTMLDivElement;

    this.playdateEntryBtn = this.backdrop.querySelector('#btn-entry-playdate') as HTMLButtonElement;
    this.entryFriendsTray = this.backdrop.querySelector('#entry-friends-tray') as HTMLDivElement;
    this.entryFriendsAllBtn = this.backdrop.querySelector('#entry-friends-all') as HTMLButtonElement;
    this.entryFriendsSoloBtn = this.backdrop.querySelector('#entry-friends-solo') as HTMLButtonElement;

    this.kidSwitcherBtn = this.backdrop.querySelector('#btn-kid-switcher') as HTMLButtonElement;
    this.kidSwitcherTray = this.backdrop.querySelector('#kid-switcher-tray') as HTMLDivElement;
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

    this.handleWindowResize = (): void => {
      if (!this.grownUpModal.classList.contains('hidden')) {
        this.updateGrownUpScrollState();
      }
    };
    this.handleWindowKeydown = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape') return;
      if (!this.pwaModal.classList.contains('hidden')) this.pwaModal.classList.add('hidden');
      if (!this.resetModal.classList.contains('hidden')) this.closeResetModal();
      if (!this.grownUpModal.classList.contains('hidden')) this.closeGrownUpModal();
      if (!this.kidModal.classList.contains('hidden')) this.closeKidModal();
      if (!this.nickModal.classList.contains('hidden')) this.nickModal.classList.add('hidden');
    };
    window.addEventListener('resize', this.handleWindowResize, { passive: true });
    window.addEventListener('keydown', this.handleWindowKeydown);

    this.bindEntryListeners();
    this.bindGrownUpModalListeners();
    this.bindKidAndNicknameModalListeners();
    this.bindPwaAndResetModalListeners();
    this.setActiveSpecies(initialSpeciesId);
  }

  private bindEntryListeners(): void {
    const { callbacks } = this;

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

    for (const btn of this.backdrop.querySelectorAll<HTMLButtonElement>('[data-species]')) {
      const sid = btn.dataset.species as SpeciesId;
      this.entrySpeciesCards.set(sid, btn);
      btn.addEventListener('click', () => {
        void this.triggerSpeciesSelect(sid);
      });
    }

    this.stageGreetBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.15);
      callbacks.onShowcaseGreet();
      this.stageGreetBtn.classList.remove('greet-pop');
      void this.stageGreetBtn.offsetWidth;
      this.stageGreetBtn.classList.add('greet-pop');
    });

    this.spotlightRenameBtn.addEventListener('click', () => {
      callbacks.onUiOpen?.();
      this.openNicknameModal();
    });

    this.menuMuteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMuted(muted);
      if (!muted) callbacks.onUiPop?.(1.1);
    });

    // Mode Pill Switcher (Live AR / Photo Room / 3D Room)
    this.modeArPill.addEventListener('click', () => {
      callbacks.onUiPop?.(1.04);
      this.preferredPlayMode = 'live_ar';
      this.refreshHeroCtaCopy();
      callbacks.onSetPreferredPlayMode?.('live_ar');
    });
    this.modePhotoPill.addEventListener('click', () => {
      callbacks.onUiPop?.(1.08);
      if (!this.savedPhotoRoom) {
        callbacks.onOpenPhotoPlayroom();
        return;
      }
      this.preferredPlayMode = 'photo_room';
      this.refreshHeroCtaCopy();
      callbacks.onSetPreferredPlayMode?.('photo_room');
    });
    this.modePhotoEditBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.0);
      callbacks.onOpenPhotoPlayroom();
    });
    this.modeRoom3dPill.addEventListener('click', () => {
      callbacks.onUiPop?.(1.0);
      this.preferredPlayMode = 'room_3d';
      this.refreshHeroCtaCopy();
      callbacks.onSetPreferredPlayMode?.('room_3d');
    });

    // Hero Launch CTA
    this.arBtn.addEventListener('click', () => {
      callbacks.onUiOpen?.();
      void (async () => {
        switch (this.resolvedPrimaryMode) {
          case 'photo_room':
            if (this.savedPhotoRoom && callbacks.onLaunchSavedPhotoRoom) {
              callbacks.onLaunchSavedPhotoRoom();
            } else {
              callbacks.onOpenPhotoPlayroom();
            }
            return;
          case 'desktop':
            callbacks.onEnterDesktop();
            return;
          case 'touch_room':
            callbacks.onEnterTouchRoom();
            return;
          case 'camera_ar':
            this.arBtn.disabled = true;
            this.statusLine.textContent = 'Starting Camera AR… (allow camera & motion access)';
            try {
              await callbacks.onEnterCameraAr();
            } catch (err) {
              this.statusLine.textContent = `Camera AR unavailable (${err instanceof Error ? err.message : String(err)}) — switch to Photo Room or 3D Room!`;
              this.arBtn.disabled = false;
            }
            return;
          case 'webxr_ar':
            this.arBtn.disabled = true;
            this.statusLine.textContent = 'Starting Living Room AR…';
            try {
              await callbacks.onEnterAr();
            } catch (err) {
              this.statusLine.textContent = `Could not start AR: ${err instanceof Error ? err.message : String(err)}`;
              this.arBtn.disabled = false;
            }
            return;
        }
      })();
    });

    this.scanRoomArBtn.addEventListener('click', () => {
      callbacks.onUiOpen?.();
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

    // Entry Playdate Friends Picker
    for (const btn of this.entryFriendsTray.querySelectorAll<HTMLButtonElement>('[data-entry-friend]')) {
      const sid = btn.dataset.entryFriend as SpeciesId;
      this.entryFriendButtons.set(sid, btn);
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.08);
        btn.disabled = true;
        void (callbacks.onTogglePlaydateMember?.(sid) ?? Promise.resolve()).finally(() => {
          btn.disabled = false;
        });
      });
    }
    this.entryFriendsAllBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.14);
      void (callbacks.onInviteAllPlaydate?.() ?? callbacks.onTogglePlaydate());
    });
    this.entryFriendsSoloBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(0.95);
      void (callbacks.onSoloPlaydate?.() ?? Promise.resolve()).finally(() => {
        this.setEntryFriendsTrayOpen(false);
      });
    });
    this.playdateEntryBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.1);
      if (this.lastPlaydateHatchedCount < 2 || !callbacks.onTogglePlaydateMember) {
        this.playdateEntryBtn.disabled = true;
        void callbacks.onTogglePlaydate().finally(() => {
          this.playdateEntryBtn.disabled = false;
        });
        return;
      }
      this.setEntryFriendsTrayOpen(!this.entryFriendsOpen);
    });
  }

  private bindGrownUpModalListeners(): void {
    const { callbacks } = this;

    const openGrownUpCorner = (): void => {
      callbacks.onUiOpen?.();
      this.grownUpDeleteConfirm.disarm();
      this.resetGrownUpSavedHint();
      this.grownUpPrivacyAccordion.open = false;
      this.grownUpStatus.classList.add('hidden');
      this.renderGrownUpModalState();
      this.grownUpModal.classList.remove('hidden');
      this.grownUpBody.scrollTop = 0;
      this.updateGrownUpScrollState();
      window.requestAnimationFrame(() => this.updateGrownUpScrollState());
    };
    const showHoldWhisper = (): void => {
      this.grownUpHoldTip.classList.remove('hidden');
      if (this.grownUpTipTimer !== null) window.clearTimeout(this.grownUpTipTimer);
      this.grownUpTipTimer = window.setTimeout(() => {
        this.grownUpHoldTip.classList.add('hidden');
        this.grownUpTipTimer = null;
      }, 2400);
    };
    const cancelGrownUpHold = (): void => {
      this.grownUpBtn.classList.remove('is-holding');
      if (this.grownUpHoldTimer !== null) {
        window.clearTimeout(this.grownUpHoldTimer);
        this.grownUpHoldTimer = null;
      }
    };
    const startGrownUpHold = (): void => {
      this.grownUpHoldTriggered = false;
      this.grownUpBtn.classList.remove('is-holding');
      void this.grownUpBtn.offsetWidth;
      this.grownUpBtn.classList.add('is-holding');
      if (this.grownUpHoldTimer !== null) window.clearTimeout(this.grownUpHoldTimer);
      this.grownUpHoldTimer = window.setTimeout(() => {
        this.grownUpHoldTimer = null;
        this.grownUpHoldTriggered = true;
        this.grownUpBtn.classList.remove('is-holding');
        this.grownUpHoldTip.classList.add('hidden');
        openGrownUpCorner();
      }, GROWNUP_HOLD_MS);
    };

    this.grownUpBtn.addEventListener('pointerdown', (ev) => {
      if (ev.shiftKey) {
        ev.preventDefault();
        this.grownUpHoldTriggered = true;
        openGrownUpCorner();
        return;
      }
      startGrownUpHold();
    });
    this.grownUpBtn.addEventListener('pointerup', () => {
      if (!this.grownUpHoldTriggered && this.grownUpHoldTimer !== null) {
        cancelGrownUpHold();
        callbacks.onUiPop?.(0.85);
        showHoldWhisper();
      } else {
        cancelGrownUpHold();
      }
    });
    this.grownUpBtn.addEventListener('pointerleave', cancelGrownUpHold);
    this.grownUpBtn.addEventListener('pointercancel', cancelGrownUpHold);
    this.grownUpBtn.addEventListener('keydown', (ev) => {
      if ((ev.key === 'Enter' || ev.key === ' ') && !ev.repeat) {
        ev.preventDefault();
        startGrownUpHold();
      }
    });
    this.grownUpBtn.addEventListener('keyup', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        if (!this.grownUpHoldTriggered && this.grownUpHoldTimer !== null) {
          cancelGrownUpHold();
          showHoldWhisper();
        } else {
          cancelGrownUpHold();
        }
      }
    });

    this.grownUpAgeStandardBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.0);
      this.setLittleExplorerMode(false);
      this.renderGrownUpModalState();
      this.refreshHeroCtaCopy();
      this.flashGrownUpSavedHint();
      callbacks.onSetLittleExplorerMode?.(false);
    });
    this.grownUpAgeLittleBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.14);
      this.setLittleExplorerMode(true);
      this.renderGrownUpModalState();
      this.refreshHeroCtaCopy();
      this.flashGrownUpSavedHint();
      callbacks.onSetLittleExplorerMode?.(true);
    });

    for (const btn of this.grownUpModal.querySelectorAll<HTMLButtonElement>('[data-break-min]')) {
      const mins = Number(btn.dataset.breakMin ?? '0');
      this.grownUpTimerButtons.set(mins, btn);
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.0);
        this.grownUpBreakTimerMin = mins;
        this.renderGrownUpModalState();
        this.flashGrownUpSavedHint();
        callbacks.onSetBreakTimerMin(mins);
      });
    }
    this.grownUpVolRange.addEventListener('input', () => {
      const pct = Math.max(10, Math.min(100, Number(this.grownUpVolRange.value) || 85));
      this.grownUpVolume01 = pct / 100;
      this.grownUpVolLabel.textContent = `${pct}%`;
      this.flashGrownUpSavedHint();
      callbacks.onSetMasterVolume(this.grownUpVolume01);
    });
    this.grownUpBody.addEventListener('scroll', () => this.updateGrownUpScrollState(), { passive: true });
    this.grownUpPrivacyAccordion.addEventListener('toggle', () => {
      if (!this.grownUpPrivacyAccordion.open) {
        this.grownUpDeleteConfirm.disarm();
        this.updateGrownUpScrollState();
        return;
      }
      callbacks.onUiPop?.(0.94);
      window.requestAnimationFrame(() => {
        const reducedMotion =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.grownUpPrivacyAccordion.scrollIntoView({
          block: 'nearest',
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
        this.updateGrownUpScrollState();
      });
    });

    const handleGrownUpDeleteTap = (kind: GrownUpDeleteKey, doneText: string, action: () => void): void => {
      if (this.grownUpDeleteConfirm.tap(kind) === 'armed') return;
      action();
      this.grownUpStatus.textContent = doneText;
      this.grownUpStatus.classList.remove('hidden');
      this.renderGrownUpModalState();
    };
    this.grownUpClearScansBtn.addEventListener('click', () => {
      handleGrownUpDeleteTap('scans', '✅ Saved room scans deleted from this device.', () =>
        callbacks.onClearSavedRoomScans(),
      );
    });
    this.grownUpClearPhotosBtn.addEventListener('click', () => {
      handleGrownUpDeleteTap('photos', '✅ All saved room photos deleted from this device.', () =>
        callbacks.onClearAllPhotoRooms(),
      );
    });
    this.grownUpResetAllBtn.addEventListener('click', () => {
      handleGrownUpDeleteTap('all', '✅ All local saves, scans, and photos cleared.', () =>
        callbacks.onResetAllDeviceData(),
      );
    });

    this.grownUpPhotoRoomBtn.addEventListener('click', () => {
      this.closeGrownUpModal();
      callbacks.onOpenPhotoPlayroom();
    });
    this.resetEntryBtn.addEventListener('click', () => {
      this.closeGrownUpModal();
      this.openResetEggModal();
    });

    this.backdrop
      .querySelector('#btn-grownup-close')
      ?.addEventListener('click', () => this.closeGrownUpModal());
    this.backdrop
      .querySelector('#btn-grownup-done')
      ?.addEventListener('click', () => this.closeGrownUpModal());
    this.grownUpModal.addEventListener('click', (e) => {
      if (e.target === this.grownUpModal) this.closeGrownUpModal();
    });
  }

  private bindKidAndNicknameModalListeners(): void {
    const { callbacks } = this;

    this.kidSwitcherBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.06);
      this.kidTrayOpen = !this.kidTrayOpen;
      this.kidSwitcherTray.classList.toggle('hidden', !this.kidTrayOpen);
      this.kidSwitcherBtn.setAttribute('aria-expanded', this.kidTrayOpen ? 'true' : 'false');
    });

    this.editActiveKidBtn.addEventListener('click', () => {
      if (!this.latestProfiles) return;
      this.openKidModal('edit', getActivePlayerProfile(this.latestProfiles));
    });

    for (const btn of this.kidAvatarGrid.querySelectorAll<HTMLButtonElement>('[data-avatar-opt]')) {
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.06);
        this.kidModalAvatar = btn.dataset.avatarOpt as ProfileAvatarId;
        this.syncKidModalSelections();
      });
    }
    for (const btn of this.kidColorGrid.querySelectorAll<HTMLButtonElement>('[data-color-opt]')) {
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.06);
        const col = btn.dataset.colorOpt;
        if (col) {
          this.kidModalColor = col;
          this.syncKidModalSelections();
        }
      });
    }
    this.backdrop
      .querySelector('#btn-kid-modal-close')
      ?.addEventListener('click', () => this.closeKidModal());
    this.backdrop.querySelector('#btn-kid-cancel')?.addEventListener('click', () => this.closeKidModal());
    this.kidModal.addEventListener('click', (ev) => {
      if (ev.target === this.kidModal) this.closeKidModal();
    });
    this.kidNameInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.kidSaveBtn.click();
      } else if (ev.key === 'Escape') {
        this.closeKidModal();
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
          this.closeKidModal();
        });
      } else if (this.kidModalTargetId) {
        callbacks.onUpdateProfile(this.kidModalTargetId, { name, avatar, colorHex });
        this.closeKidModal();
      }
    });
    this.kidDeleteBtn.addEventListener('click', () => {
      if (!this.kidModalTargetId || !this.latestProfiles || this.latestProfiles.profiles.length <= 1) return;
      if (this.deleteKidConfirm.tap('delete_kid') === 'armed') return;
      const idToDelete = this.kidModalTargetId;
      this.kidDeleteBtn.disabled = true;
      void callbacks.onDeleteProfile(idToDelete).finally(() => {
        this.kidDeleteBtn.disabled = false;
        this.closeKidModal();
      });
    });

    // Pet Nickname Modal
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
  }

  private bindPwaAndResetModalListeners(): void {
    const { callbacks } = this;

    this.backdrop
      .querySelector('#btn-reset-modal-close')
      ?.addEventListener('click', () => this.closeResetModal());
    this.backdrop.querySelector('#btn-reset-cancel')?.addEventListener('click', () => this.closeResetModal());
    this.resetModal.addEventListener('click', (ev) => {
      if (ev.target === this.resetModal) this.closeResetModal();
    });

    for (const btn of this.pwaModal.querySelectorAll<HTMLButtonElement>('[data-pwa-tab]')) {
      const tab = btn.dataset.pwaTab as PwaGuideTab;
      this.pwaTabButtons.set(tab, btn);
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.0);
        this.renderPwaGuideTab(tab);
      });
    }
    const closePwaModal = (): void => {
      this.pwaModal.classList.add('hidden');
    };
    this.backdrop.querySelector('#btn-pwa-modal-close')?.addEventListener('click', closePwaModal);
    this.backdrop.querySelector('#btn-pwa-done')?.addEventListener('click', closePwaModal);
    this.pwaModal.addEventListener('click', (ev) => {
      if (ev.target === this.pwaModal) closePwaModal();
    });

    const runNativeInstall = async (): Promise<void> => {
      const outcome = await callbacks.onTriggerNativeInstall();
      if (outcome === 'accepted') {
        closePwaModal();
        callbacks.onShowToast?.('📲 AR Dino Pet saved to your device!', 3400);
      } else if (outcome === 'unavailable') {
        this.openPwaModal();
      }
    };
    this.installAppBtn.addEventListener('click', () => {
      this.closeGrownUpModal();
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
  }

  private async triggerSpeciesSelect(sid: SpeciesId): Promise<void> {
    if (this.isSwitchingSpecies) return;
    if (sid === this.activeSpeciesId) {
      this.callbacks.onUiPop?.(1.12);
      this.callbacks.onShowcaseGreet();
      return;
    }
    this.callbacks.onUiPop?.(1.04);
    this.isSwitchingSpecies = true;
    for (const btn of this.entrySpeciesCards.values()) btn.disabled = true;
    this.statusLine.textContent = `Bringing out ${getSpeciesConfig(sid).displayName}…`;
    try {
      await this.callbacks.onSelectSpecies(sid);
      this.setActiveSpecies(sid);
      this.statusLine.textContent =
        this.friendlyStatusMessage || `${getSpeciesConfig(sid).displayName} is ready to play!`;
    } catch (err) {
      this.statusLine.textContent = `Could not switch dino: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.isSwitchingSpecies = false;
      for (const btn of this.entrySpeciesCards.values()) btn.disabled = false;
    }
  }

  private renderDeleteKidConfirmVisual(armed: boolean): void {
    this.kidDeleteBtn.classList.toggle('armed', armed);
    if (!armed) {
      this.kidDeleteBtn.textContent = '🗑️ Delete';
      return;
    }
    const target = this.latestProfiles?.profiles.find((p) => p.id === this.kidModalTargetId);
    const label = target?.name ?? 'this player';
    this.kidDeleteBtn.textContent = `⚠️ Delete ${label}'s dinos?`;
  }

  private renderResetRowConfirmVisual(armedSpecies: SpeciesId | null): void {
    for (const row of this.resetDinoList.querySelectorAll<HTMLButtonElement>('.reset-dino-row')) {
      const sid = row.dataset.resetSpecies as SpeciesId | undefined;
      const isArmed = Boolean(armedSpecies && sid === armedSpecies);
      row.classList.toggle('armed', isArmed);
      const pill = row.querySelector<HTMLSpanElement>('.reset-dino-pill');
      if (pill && row.classList.contains('is-hatched')) {
        pill.textContent = isArmed ? '⚠️ Tap Again' : 'Reset Egg';
      }
    }
  }

  private renderGrownUpDeleteConfirmVisual(armedKind: GrownUpDeleteKey | null): void {
    this.grownUpClearScansBtn.classList.toggle('armed', armedKind === 'scans');
    this.grownUpClearPhotosBtn.classList.toggle('armed', armedKind === 'photos');
    this.grownUpResetAllBtn.classList.toggle('armed', armedKind === 'all');

    this.grownUpClearScansBtn.textContent =
      armedKind === 'scans' ? '⚠️ Tap again to clear saved room scans' : '🗑️ Clear Saved Room Scans';
    this.grownUpClearPhotosBtn.textContent =
      armedKind === 'photos'
        ? '⚠️ Tap again to delete all room photos'
        : this.savedPhotoRoomCount > 0
          ? `🗑️ Clear All Saved Room Photos (${this.savedPhotoRoomCount})`
          : '🗑️ Clear All Saved Room Photos';
    this.grownUpResetAllBtn.textContent =
      armedKind === 'all' ? '⚠️ Tap again to wipe ALL local data' : '⚠️ Reset All Data on This Device';
  }

  private closeKidModal(): void {
    this.deleteKidConfirm.disarm();
    this.kidModal.classList.add('hidden');
  }

  private closeResetModal(): void {
    this.resetRowConfirm.disarm();
    this.resetModal.classList.add('hidden');
  }

  private closeGrownUpModal(): void {
    this.grownUpDeleteConfirm.disarm();
    this.resetGrownUpSavedHint();
    this.grownUpPrivacyAccordion.open = false;
    this.grownUpModal.classList.add('hidden');
  }

  private updateGrownUpScrollState(): void {
    const el = this.grownUpBody;
    const hasAbove = el.scrollTop > 4;
    const hasBelow = el.scrollHeight - el.scrollTop - el.clientHeight > 6;
    this.grownUpCard.classList.toggle('has-more-above', hasAbove);
    this.grownUpCard.classList.toggle('has-more-below', hasBelow);
  }

  private resetGrownUpSavedHint(): void {
    if (this.grownUpSaveHintTimer !== null) {
      window.clearTimeout(this.grownUpSaveHintTimer);
      this.grownUpSaveHintTimer = null;
    }
    this.grownUpAutoSaveHint.textContent = '✓ Changes save automatically';
    this.grownUpAutoSaveHint.classList.remove('is-saved');
  }

  private flashGrownUpSavedHint(label = '✓ Saved!'): void {
    if (this.grownUpSaveHintTimer !== null) {
      window.clearTimeout(this.grownUpSaveHintTimer);
    }
    this.grownUpAutoSaveHint.textContent = label;
    this.grownUpAutoSaveHint.classList.add('is-saved');
    this.grownUpSaveHintTimer = window.setTimeout(() => {
      this.grownUpSaveHintTimer = null;
      this.grownUpAutoSaveHint.textContent = '✓ Changes save automatically';
      this.grownUpAutoSaveHint.classList.remove('is-saved');
    }, 1600);
  }

  private renderGrownUpModalState(): void {
    const pct = Math.round(Math.max(0.1, Math.min(1, this.grownUpVolume01)) * 100);
    this.grownUpVolRange.value = String(pct);
    this.grownUpVolLabel.textContent = `${pct}%`;
    this.grownUpAgeStandardBtn.classList.toggle('active', !this.littleExplorerMode);
    this.grownUpAgeLittleBtn.classList.toggle('active', this.littleExplorerMode);
    for (const [mins, btn] of this.grownUpTimerButtons.entries()) {
      btn.classList.toggle('active', mins === this.grownUpBreakTimerMin);
    }
    this.grownUpClearScansBtn.disabled = !this.savedRoomScan;
    this.grownUpClearPhotosBtn.disabled = this.savedPhotoRoomCount === 0;
    if (!this.grownUpDeleteConfirm.isArmed()) {
      this.grownUpClearPhotosBtn.textContent =
        this.savedPhotoRoomCount > 0
          ? `🗑️ Clear All Saved Room Photos (${this.savedPhotoRoomCount})`
          : '🗑️ Clear All Saved Room Photos';
    }
  }

  private openResetEggModal(): void {
    this.resetRowConfirm.disarm();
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
          if (this.resetRowConfirm.tap(sid) === 'armed') return;
          this.resetModal.classList.add('hidden');
          this.callbacks.onResetEgg(sid);
          this.statusLine.textContent = `🥚 ${petName} reset to a fresh egg! Ready to hatch.`;
          this.callbacks.onShowToast?.(`🥚 ${petName} reset to a fresh egg!`, 2800);
        });
      }
      this.resetDinoList.appendChild(row);
    }

    this.resetModalSub.textContent =
      hatchedCount > 0
        ? 'Tap any hatched dino twice to confirm resetting it back to a fresh egg.'
        : 'All dinos are already fresh unhatched eggs! Pick a dino and play to hatch it.';
    this.resetModal.classList.remove('hidden');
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
    this.deleteKidConfirm.disarm();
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
      this.kidNameInput.placeholder = `e.g. Dino Pal (default: Player ${nextIdx + 1})`;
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
        this.callbacks.onUiPop?.(1.08);
        this.nickInput.value = preset;
        for (const c of this.nickPresetsWrap.querySelectorAll('.nick-preset-chip')) {
          c.classList.toggle('active', c === chip);
        }
      });
      this.nickPresetsWrap.appendChild(chip);
    }
    this.nickModal.classList.remove('hidden');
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

  private setEntryFriendsTrayOpen(open: boolean): void {
    this.entryFriendsOpen = open && this.lastPlaydateHatchedCount >= 2;
    this.entryFriendsTray.classList.toggle('hidden', !this.entryFriendsOpen);
    this.playdateEntryBtn.setAttribute('aria-expanded', String(this.entryFriendsOpen));
  }

  private refreshMenuShowcaseCopy(): void {
    const cfg = getSpeciesConfig(this.activeSpeciesId);
    const activeProfile = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
    const petName = getPetDisplayName(activeProfile, false);

    this.backdrop.dataset.species = this.activeSpeciesId;
    this.spotlightKicker.textContent = activeProfile?.nickname
      ? `${cfg.shortName} • ${cfg.styleBadge}`
      : cfg.styleBadge;
    this.spotlightName.textContent = petName;

    if (activeProfile && activeProfile.hatched) {
      const prog = getBondProgress(activeProfile);
      const visitNote = activeProfile.visitDays > 1 ? ` • Day ${activeProfile.visitDays}` : '';
      this.spotlightStats.textContent = `💛 Lv ${prog.level} ${prog.title}${visitNote}`;
    } else {
      this.spotlightStats.textContent = `🥚 Ready to Hatch • ${cfg.tagline}`;
    }

    this.refreshHeroCtaCopy();
  }

  private refreshHeroCtaCopy(): void {
    const caps = this.lastCapabilities;
    const isQuestHeadset = Boolean(caps?.arSupported && !caps?.isHandheldLikely);
    const canLiveAr = Boolean(caps?.arSupported || caps?.cameraArSupported);
    const canPhotoRoom = !isQuestHeadset;

    this.resolvedPrimaryMode = resolvePrimaryPlayMode(
      this.preferredPlayMode,
      {
        arSupported: Boolean(caps?.arSupported),
        cameraArSupported: Boolean(caps?.cameraArSupported),
        isAppleMobile: Boolean(caps?.isAppleMobile),
        isHandheldLikely: Boolean(caps?.isHandheldLikely),
        isQuestHeadset,
      },
      Boolean(this.savedPhotoRoom),
      this.littleExplorerMode,
    );

    this.modeArPill.classList.toggle('hidden', !canLiveAr);
    const photoWrap = this.backdrop.querySelector('#mode-pill-photo-wrap');
    photoWrap?.classList.toggle('hidden', !canPhotoRoom);
    this.modePhotoEditBtn.classList.toggle('hidden', !canPhotoRoom || !this.savedPhotoRoom);

    const activeChoice: PlayModeChoice = RESOLVED_MODE_TO_CHOICE[this.resolvedPrimaryMode];
    this.modeArPill.classList.toggle('active', activeChoice === 'live_ar');
    this.modePhotoPill.classList.toggle('active', activeChoice === 'photo_room');
    this.modeRoom3dPill.classList.toggle('active', activeChoice === 'room_3d');

    const visibleModes = (canLiveAr ? 1 : 0) + (canPhotoRoom ? 1 : 0) + 1;
    this.modeSwitcherRow.classList.toggle('hidden', visibleModes <= 1);

    const showScanBtn =
      (Boolean(caps?.arSupported) && activeChoice === 'live_ar') || this.forceShowScanRoomBtn;
    this.scanRoomArBtn.classList.toggle('hidden', !showScanBtn);

    const activeProfile = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
    const petShort = getPetDisplayName(activeProfile, true);
    const isHatched = Boolean(activeProfile?.hatched);
    const verb = isHatched ? `Play with ${petShort}!` : `Hatch ${petShort}!`;

    if (this.littleExplorerMode) {
      const cfg = getSpeciesConfig(this.activeSpeciesId);
      const modeIcon = RESOLVED_MODE_ICON[this.resolvedPrimaryMode];
      const petVisual = isHatched
        ? `<span class="hero-little-orb species-ring-${this.activeSpeciesId}"><img src="${cfg.portraitPath}" alt="" /></span>`
        : `<span class="hero-little-egg" aria-hidden="true">🥚</span>`;
      this.heroMainText.innerHTML = `<span class="hero-little-play" aria-hidden="true">▶</span>${petVisual}<span class="hero-little-mode" aria-hidden="true">${modeIcon}</span>`;
      this.heroSubText.textContent = '';
      return;
    }

    switch (this.resolvedPrimaryMode) {
      case 'webxr_ar':
        this.heroMainText.textContent = `✨ ${verb}`;
        this.heroSubText.textContent = this.savedRoomScan
          ? 'Living Room AR • Saved room ready!'
          : 'Living Room AR';
        break;
      case 'camera_ar':
        this.heroMainText.textContent = `📷 ${verb}`;
        this.heroSubText.textContent = 'Live Camera AR';
        break;
      case 'photo_room':
        this.heroMainText.textContent = `🖼️ ${verb}`;
        this.heroSubText.textContent = this.savedPhotoRoom
          ? `${this.savedPhotoRoom.name} • Hands-Free Flat Mode`
          : 'Snap or pick a room photo to play hands-free!';
        break;
      case 'touch_room':
      case 'desktop':
        this.heroMainText.textContent = `▶ ${verb}`;
        this.heroSubText.textContent = '3D Living Room';
        break;
    }
  }

  private refreshScanBtnCopy(): void {
    if (this.savedRoomScan) {
      const s = summarizeSavedRoom(this.savedRoomScan);
      this.scanRoomArBtn.textContent = `🔍 Re-Scan Room (${s.obstacleCount} spots)`;
      return;
    }
    const isQuest = Boolean(this.lastCapabilities?.arSupported && !this.lastCapabilities?.isHandheldLikely);
    this.scanRoomArBtn.textContent = isQuest ? '🔍 Check Room Mesh & Play AR' : '🔍 Scan Room & Play AR';
  }

  private refreshPhotoRoomBtnCopy(): void {
    const labelEl = this.backdrop.querySelector('#mode-pill-photo-label');
    if (!labelEl) return;
    if (this.savedPhotoRoom) {
      labelEl.textContent = this.savedPhotoRoomCount > 1 ? `Photo (${this.savedPhotoRoomCount})` : 'Photo';
    } else {
      labelEl.textContent = 'Photo Room';
    }
  }

  // ============================================================================
  // Public API
  // ============================================================================

  public getResolvedPrimaryMode(): ResolvedPlayMode {
    return this.resolvedPrimaryMode;
  }

  public setPreferredPlayMode(mode: PlayModeChoice): void {
    this.preferredPlayMode = mode;
    this.refreshHeroCtaCopy();
  }

  public setLittleExplorerMode(enabled: boolean): void {
    this.littleExplorerMode = enabled;
    this.backdrop.classList.toggle('is-little-explorer', enabled);
    this.grownUpHoldTip.textContent = enabled ? '🔒 ⏳' : '🔒 Hold 2s for Grown-Ups';
    if (this.latestRoster) {
      this.syncRoster(this.latestRoster);
    }
  }

  public syncGrownUpPrefs(prefs: {
    volume01: number;
    breakTimerMin: number;
    littleExplorerMode?: boolean;
    preferredPlayMode?: PlayModeChoice;
  }): void {
    this.grownUpVolume01 = prefs.volume01;
    this.grownUpBreakTimerMin = prefs.breakTimerMin;
    if (typeof prefs.littleExplorerMode === 'boolean') {
      this.setLittleExplorerMode(prefs.littleExplorerMode);
    }
    if (prefs.preferredPlayMode) {
      this.preferredPlayMode = prefs.preferredPlayMode;
    }
    this.renderGrownUpModalState();
    this.refreshHeroCtaCopy();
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

  public syncPlayerProfiles(state: PlayerProfilesSave): void {
    this.latestProfiles = state;
    const active = getActivePlayerProfile(state);

    const swAvatar = this.backdrop.querySelector('#kid-switcher-avatar');
    const swName = this.backdrop.querySelector('#kid-switcher-name');
    if (swAvatar) swAvatar.textContent = getProfileAvatarEmoji(active.avatar);
    if (swName) swName.textContent = active.name;
    this.kidSwitcherBtn.style.setProperty('--kid-color', active.colorHex);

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
        this.callbacks.onUiPop?.(1.06);
        if (kid.id === active.id) {
          this.openKidModal('edit', kid);
          return;
        }
        this.isSwitchingProfile = true;
        void this.callbacks.onSelectProfile(kid.id).finally(() => {
          this.isSwitchingProfile = false;
          this.kidTrayOpen = false;
          this.kidSwitcherTray.classList.add('hidden');
          this.kidSwitcherBtn.setAttribute('aria-expanded', 'false');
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
      addBtn.setAttribute('aria-label', 'Add Player');
      addBtn.innerHTML = '<span class="kid-add-plus">➕</span><span class="kid-add-label">Add Player</span>';
      addBtn.addEventListener('click', () => {
        this.callbacks.onUiOpen?.();
        this.openKidModal('create');
      });
      this.kidStrip.appendChild(addBtn);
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
      if (!profile || !statusEl) continue;

      const label = getPetDisplayName(profile, true);
      if (nameEl) nameEl.textContent = label;

      if (profile.hatched) {
        hatchedCount += 1;
        const prog = getBondProgress(profile);
        const icon = prog.level >= 6 ? '🌟' : '💛';
        statusEl.textContent = this.littleExplorerMode ? icon : `${icon} Lv ${prog.level}`;
        statusEl.classList.add('is-hatched');
        if (xpWrap && xpFill) {
          xpWrap.classList.remove('hidden');
          xpFill.style.width = `${Math.round(Math.max(0.1, prog.progress01) * 100)}%`;
        }
      } else {
        statusEl.textContent = this.littleExplorerMode ? '🥚' : '🥚 Hatch';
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
    for (const [sid, btn] of this.entrySpeciesCards.entries()) {
      btn.classList.toggle('active', sid === speciesId);
    }
    this.refreshMenuShowcaseCopy();
  }

  public setMuted(muted: boolean): void {
    this.menuMuteBtn.textContent = muted ? '🔇' : '🔊';
    this.menuMuteBtn.classList.toggle('is-muted', muted);
  }

  public setScanRoomPreviewEnabled(enabled: boolean): void {
    this.forceShowScanRoomBtn = enabled;
    this.refreshScanBtnCopy();
    this.refreshHeroCtaCopy();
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
    this.refreshHeroCtaCopy();
  }

  public setCapabilities(report: XrCapabilityReport): void {
    this.lastCapabilities = report;
    this.arBtn.disabled = false;
    this.scanRoomArBtn.disabled = false;
    const isQuestHeadset = report.arSupported && !report.isHandheldLikely;
    this.questSafetyNote.classList.toggle('hidden', !isQuestHeadset);
    this.refreshScanBtnCopy();
    this.refreshPhotoRoomBtnCopy();

    if (report.arSupported) {
      this.friendlyStatusMessage = report.isHandheldLikely
        ? 'Room AR, Photo Room & 3D Room ready!'
        : 'Bare-hand tracking & real-room hopping ready!';
    } else if (report.isAppleMobile || report.isHandheldLikely) {
      this.friendlyStatusMessage = report.cameraArSupported
        ? 'Photo Room, Camera AR & 3D Room ready!'
        : 'Photo Room & 3D Living Room ready!';
    } else {
      this.friendlyStatusMessage = '🥽 Also plays in real-room AR on Quest 3, Android & iPhone/iPad!';
    }
    this.statusLine.textContent = this.friendlyStatusMessage;
    this.refreshHeroCtaCopy();
  }

  public getShowcaseStageRect(): ShowcaseStageRect | null {
    const r = this.stageHud.getBoundingClientRect();
    if (!Number.isFinite(r.width) || !Number.isFinite(r.height) || r.width < 40 || r.height < 40) {
      return null;
    }
    return { left: r.left, top: r.top, width: r.width, height: r.height };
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
    this.resizeObservers.push(ro);
    return () => {
      ro.disconnect();
      const idx = this.resizeObservers.indexOf(ro);
      if (idx >= 0) this.resizeObservers.splice(idx, 1);
    };
  }

  public syncPlaydateState(
    active: boolean,
    hatchedCount: number,
    activeIds?: readonly SpeciesId[],
    hatchedIds?: readonly SpeciesId[],
    leadId?: SpeciesId,
  ): void {
    this.lastPlaydateHatchedCount = hatchedCount;
    const key = computePlaydateSyncKey({ active, hatchedCount, activeIds, hatchedIds, leadId });
    if (this.lastPlaydateKey === key) return;
    this.lastPlaydateKey = key;

    const canPlaydate = hatchedCount >= 2;
    const activeList = activeIds ?? [];
    const hatchedList = hatchedIds ?? [];
    const activeCount = activeList.length;

    // Only show Playdate toggle on Entry Screen once 2+ dinos are hatched (zero locked teaser clutter!)
    this.playdateEntryBtn.classList.toggle('hidden', !canPlaydate);
    this.playdateEntryBtn.classList.toggle('active', active);
    const entryText = this.playdateEntryBtn.querySelector('#entry-playdate-text');
    if (entryText) {
      entryText.textContent = !active
        ? `Friends (${hatchedCount})`
        : activeCount >= hatchedCount
          ? `All (${activeCount})`
          : `${activeCount} Playing`;
    }

    if (!canPlaydate) {
      this.setEntryFriendsTrayOpen(false);
    }

    syncFriendsTrayButtons({
      friendButtons: this.entryFriendButtons,
      badgeAttr: 'data-entry-friend-badge',
      allBtn: this.entryFriendsAllBtn,
      soloBtn: this.entryFriendsSoloBtn,
      active,
      hatchedCount,
      activeIds: activeList,
      hatchedIds: hatchedList,
      leadId,
    });
  }

  public showMenu(): void {
    this.arBtn.disabled = false;
    this.scanRoomArBtn.disabled = false;
    this.backdrop.classList.remove('hidden');
    this.refreshMenuShowcaseCopy();
  }

  public hideMenu(): void {
    this.deleteKidConfirm.disarm();
    this.resetRowConfirm.disarm();
    this.kidTrayOpen = false;
    this.kidSwitcherTray.classList.add('hidden');
    this.kidSwitcherBtn.setAttribute('aria-expanded', 'false');
    this.setEntryFriendsTrayOpen(false);
    this.kidModal.classList.add('hidden');
    this.nickModal.classList.add('hidden');
    this.pwaModal.classList.add('hidden');
    this.resetModal.classList.add('hidden');
    this.closeGrownUpModal();
    this.backdrop.classList.add('hidden');
  }

  public dispose(): void {
    this.deleteKidConfirm.dispose();
    this.resetRowConfirm.dispose();
    this.grownUpDeleteConfirm.dispose();
    if (this.grownUpHoldTimer !== null) {
      window.clearTimeout(this.grownUpHoldTimer);
      this.grownUpHoldTimer = null;
    }
    if (this.grownUpTipTimer !== null) {
      window.clearTimeout(this.grownUpTipTimer);
      this.grownUpTipTimer = null;
    }
    if (this.grownUpSaveHintTimer !== null) {
      window.clearTimeout(this.grownUpSaveHintTimer);
      this.grownUpSaveHintTimer = null;
    }
    for (const ro of this.resizeObservers) ro.disconnect();
    this.resizeObservers.length = 0;
    window.removeEventListener('resize', this.handleWindowResize);
    window.removeEventListener('keydown', this.handleWindowKeydown);
    this.backdrop.remove();
  }
}
