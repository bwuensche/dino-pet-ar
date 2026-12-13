import {
  getActionIconHtml,
  getCostumeSetIconHtml,
  getToolIconHtml,
  getTrickIconHtml,
  getWearableIconHtml,
  getWearableSlotMeta,
} from './itemIcons.ts';
import type { XrCapabilityReport } from '../xr/xrSession.ts';
import {
  COSTUME_SETS,
  getBondProgress,
  getPetDisplayName,
  isCostumeSetEquipped,
  isWearableAvailableForSpecies,
  isXylophoneUnlocked,
  MAX_PET_NICKNAME_LENGTH,
  PET_NICKNAME_PRESETS,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type CostumeSetId,
  type PetProfile,
  type TrickId,
  type WearableId,
  type WearableSlot,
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
import { summarizeSavedRoom, type SavedRoomScan } from '../core/roomScanStore.ts';
import type { SavedPhotoRoom } from '../core/photoRoomStore.ts';
import { getPwaInstallGuide, type PwaGuideTab, type PwaInstallUiState } from '../core/pwaInstall.ts';
import type { ShowcaseStageRect } from '../core/showcaseCamera.ts';
import {
  AutoHideHintController,
  formatLittleExplorerActionIcon,
  formatLittleExplorerBondBadge,
  formatLittleExplorerToast,
  getDockSlotForTool,
  getMagicTools,
  getNextMysteryTrick,
  getNextMysteryWearable,
  getPlayToysForSpecies,
  getTreatToolsForSpecies,
  KID_TOOL_META,
  resolvePrimaryPlayMode,
  WEARABLE_SLOT_ORDER,
  type DesireActionTarget,
  type DockBeaconTarget,
  type FunDrawerTab,
  type HintDisplayOptions,
  type KidToolId,
  type PlayModeChoice,
  type PortraitMicroBadge,
  type ResolvedPlayMode,
  type ToyDockSlotId,
} from '../core/kidMenu.ts';
import type { CelebrationToastOptions } from './tabletArHud.ts';
import type { NativeInstallOutcome } from './pwaController.ts';
import type { HandPerchSide } from '../core/petBrain.ts';

export type DesktopTool = KidToolId;

export interface OverlayCallbacks {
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
  onTriggerPartyChorus: () => void;
  onTriggerBandJam?: () => void;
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
  onCycleTimeOfDay?: () => void;
  onToggleNap: () => void;
  onSelectTool: (tool: DesktopTool) => void;
  onTriggerTrick: (trickId: TrickId) => void;
  onToggleWearable: (wearableId: WearableId) => void;
  onToggleCostumeSet: (setId: CostumeSetId) => void;
  onClearWearables: () => void;
  onToggleMute: () => boolean;
  onShowMenu: () => void;
  onOpenStampCard: () => void;
  onTriggerNativeInstall: () => Promise<NativeInstallOutcome>;
  onApplyPwaUpdate: () => void;
  onSetMasterVolume: (volume01: number) => void;
  onSetBreakTimerMin: (minutes: number) => void;
  onSetLittleExplorerMode?: (enabled: boolean) => void;
  onSetPreferredPlayMode?: (mode: PlayModeChoice) => void;
  onClearSavedRoomScans: () => void;
  onClearAllPhotoRooms: () => void;
  onResetAllDeviceData: () => void;
  onUiPop?: (pitchScale?: number) => void;
  onUiOpen?: () => void;
  onUiMystery?: () => void;
}

const GROWNUP_HOLD_MS = 1800;

export class EntryOverlay {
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
  private readonly kidSwitcherBtn: HTMLButtonElement;
  private readonly kidSwitcherTray: HTMLDivElement;
  private readonly kidStrip: HTMLDivElement;
  private readonly editActiveKidBtn: HTMLButtonElement;
  private kidTrayOpen = false;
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
  private readonly grownUpHoldTip: HTMLSpanElement;
  private grownUpHoldTimer: number | null = null;
  private grownUpTipTimer: number | null = null;
  private grownUpHoldTriggered = false;
  private readonly questSafetyNote: HTMLDivElement;
  private readonly grownUpModal: HTMLDivElement;
  private readonly grownUpCard: HTMLDivElement;
  private readonly grownUpBody: HTMLDivElement;
  private readonly grownUpPrivacyAccordion: HTMLDetailsElement;
  private readonly grownUpAutoSaveHint: HTMLSpanElement;
  private grownUpSaveHintTimer: number | null = null;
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
  private grownUpArmedAction: 'scans' | 'photos' | 'all' | null = null;
  private grownUpArmTimer: number | null = null;
  private grownUpVolume01 = 0.85;
  private grownUpBreakTimerMin = 0;
  private littleExplorerMode = false;
  private preferredPlayMode: PlayModeChoice = 'auto';
  private readonly resetModal: HTMLDivElement;
  private readonly resetModalSub: HTMLParagraphElement;
  private readonly resetDinoList: HTMLDivElement;
  private resetRowArmedSpecies: SpeciesId | null = null;
  private resetRowArmTimer: number | null = null;

  // ---- Redesigned Desktop Playroom HUD ----
  private readonly desktopHud: HTMLDivElement;
  private readonly hintBanner: HTMLDivElement;
  private readonly hintCtrl: AutoHideHintController;
  private readonly bondToast: HTMLDivElement;
  private readonly bondBadgeBtn: HTMLButtonElement;
  private readonly bondBadgeLabel: HTMLSpanElement;
  private readonly bondBarFill: HTMLDivElement;
  private readonly stateReadout: HTMLSpanElement;
  private readonly devToggleBtn: HTMLButtonElement;
  private readonly devPopover: HTMLDivElement;
  private readonly desktopFunBtn: HTMLButtonElement;
  private readonly desktopFunDrawer: HTMLDivElement;
  private readonly desktopFunTabs = new Map<FunDrawerTab, HTMLButtonElement>();
  private readonly desktopFunPanels = new Map<FunDrawerTab, HTMLDivElement>();
  private readonly desktopSlotButtons = new Map<ToyDockSlotId, HTMLButtonElement>();
  private readonly desktopTrayEl: HTMLDivElement;
  private desktopOpenTray: 'treats' | 'play_toy' | 'magic' | null = null;
  private desktopFunOpen = false;
  private desktopDevOpen = false;
  private readonly desktopMysteryTrickBtn: HTMLButtonElement;
  private readonly desktopMysteryWearableBtn: HTMLButtonElement;
  private readonly desktopDressupEmptyNote: HTMLDivElement;
  private readonly desktopEggLureEl: HTMLDivElement;
  private readonly hudResetBtn: HTMLButtonElement;
  private hudResetArmed = false;
  private hudResetTimer: number | null = null;

  private toastTimer: number | null = null;
  private toastQueue: Array<{ text: string; durationMs: number; opts?: CelebrationToastOptions }> = [];
  private toastShowing = false;
  private bondPulseTimer: number | null = null;
  private lastDesireBeacon: DockBeaconTarget | null = null;
  private activeDesireTarget: DesireActionTarget | null = null;
  private lastDesireTargetKey = '';
  private lastSyncedProfile: PetProfile | null = null;
  private readonly hudPortraitBadges = new Map<SpeciesId, HTMLSpanElement>();
  private readonly cachedPortraitBadges = new Map<SpeciesId, string>();
  private readonly newTrickIds = new Set<TrickId>();
  private readonly newWearableIds = new Set<WearableId>();
  private newXylophone = false;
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
  private readonly timeOfDayBtn: HTMLButtonElement;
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
  private readonly napHudBtn: HTMLButtonElement;
  private readonly couchBtn: HTMLButtonElement;
  private readonly tableHideBtn: HTMLButtonElement;
  private readonly xylophoneBtn: HTMLButtonElement;
  private readonly playdateEntryBtn: HTMLButtonElement;
  private readonly playdateHudBtn: HTMLButtonElement;
  private readonly entryFriendsTray: HTMLDivElement;
  private readonly entryFriendButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly entryFriendsAllBtn: HTMLButtonElement;
  private readonly entryFriendsSoloBtn: HTMLButtonElement;
  private readonly hudFriendsTray: HTMLDivElement;
  private readonly hudFriendButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly hudFriendsAllBtn: HTMLButtonElement;
  private readonly hudFriendsSoloBtn: HTMLButtonElement;
  private entryFriendsOpen = false;
  private hudFriendsOpen = false;
  private lastPlaydateHatchedCount = 0;
  private readonly playdateDrawerSec: HTMLDivElement;
  private readonly aerialDrawerSec: HTMLDivElement;
  private readonly trikeDrawerSec: HTMLDivElement;
  private readonly brachioDrawerSec: HTMLDivElement;
  private readonly partyHudBtn: HTMLButtonElement;
  private readonly picnicHudBtn: HTMLButtonElement;
  private readonly gatherHudBtn: HTMLButtonElement;
  private readonly snapPhotoHudBtn: HTMLButtonElement;
  private lastPhotoReady = false;
  private readonly entrySpeciesCards = new Map<SpeciesId, HTMLButtonElement>();
  private readonly entrySpeciesName = new Map<SpeciesId, HTMLElement>();
  private readonly entrySpeciesStatus = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpFill = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpWrap = new Map<SpeciesId, HTMLSpanElement>();
  private readonly hudSpeciesButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly trickButtons = new Map<TrickId, HTMLButtonElement>();
  private readonly wearableButtons = new Map<WearableId, HTMLButtonElement>();
  private readonly costumeSetButtons = new Map<CostumeSetId, HTMLButtonElement>();
  private readonly wearableSlotRows = new Map<WearableSlot, HTMLDivElement>();
  private readonly desktopDressupSetsSection: HTMLDivElement;
  private readonly desktopClearWearablesBtn: HTMLButtonElement;
  private activeTool: DesktopTool = 'hand';
  private activeSpeciesId: SpeciesId = 'rex_baby';
  private winterSeasonActive = false;
  private isSwitchingSpecies = false;
  private latestRoster: PetRosterSave | null = null;
  private lastCapabilities: XrCapabilityReport | null = null;
  private friendlyStatusMessage = '';
  private resolvedPrimaryMode: ResolvedPlayMode = 'desktop';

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

        <div class="friends-picker-tray entry-friends-tray hidden" id="entry-friends-tray" role="group" aria-label="Choose Playdate Friends">
          <div class="friends-picker-orbs">
            ${ALL_SPECIES_IDS.map((sid) => {
              const cfg = getSpeciesConfig(sid);
              return `<button type="button" class="friends-orb-btn" data-entry-friend="${sid}" aria-label="Invite ${cfg.shortName}"><span class="portrait-orb-img-wrap species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" /><span class="friends-orb-badge" data-entry-friend-badge="${sid}">+</span></span><span class="friends-orb-name">${cfg.shortName}</span></button>`;
            }).join('')}
          </div>
          <div class="friends-picker-pills">
            <button type="button" class="friends-pill-btn" id="entry-friends-all"><span class="friends-pill-icon">🐾</span><span class="friends-pill-text">All</span></button>
            <button type="button" class="friends-pill-btn" id="entry-friends-solo"><span class="friends-pill-icon">1️⃣</span><span class="friends-pill-text">Solo</span></button>
          </div>
        </div>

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

    this.arBtn = this.backdrop.querySelector('#btn-enter-ar') as HTMLButtonElement;
    this.scanRoomArBtn = this.backdrop.querySelector('#btn-scan-room-ar') as HTMLButtonElement;
    this.heroMainText = this.backdrop.querySelector('#btn-hero-main') as HTMLSpanElement;
    this.heroSubText = this.backdrop.querySelector('#btn-hero-sub') as HTMLSpanElement;
    this.modeSwitcherRow = this.backdrop.querySelector('#entry-mode-pills') as HTMLDivElement;
    this.modeArPill = this.backdrop.querySelector('#mode-pill-ar') as HTMLButtonElement;
    this.modePhotoPill = this.backdrop.querySelector('#mode-pill-photo') as HTMLButtonElement;
    this.modePhotoEditBtn = this.backdrop.querySelector('#mode-pill-photo-edit') as HTMLButtonElement;
    this.modeRoom3dPill = this.backdrop.querySelector('#mode-pill-3d') as HTMLButtonElement;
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

    // ---- Parental Gate (1.8 s press-and-hold) on Grown-Up Corner ----
    const openGrownUpCorner = (): void => {
      this.callbacks.onUiOpen?.();
      this.disarmGrownUpDelete();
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
        this.callbacks.onUiPop?.(0.85);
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
      this.callbacks.onUiPop?.(1.0);
      this.littleExplorerMode = false;
      this.applyLittleExplorerDesktopClasses();
      this.renderGrownUpModalState();
      this.refreshHeroCtaCopy();
      this.flashGrownUpSavedHint();
      this.callbacks.onSetLittleExplorerMode?.(false);
    });
    this.grownUpAgeLittleBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.14);
      this.littleExplorerMode = true;
      this.applyLittleExplorerDesktopClasses();
      this.renderGrownUpModalState();
      this.refreshHeroCtaCopy();
      this.flashGrownUpSavedHint();
      this.callbacks.onSetLittleExplorerMode?.(true);
    });

    for (const btn of this.grownUpModal.querySelectorAll<HTMLButtonElement>('[data-break-min]')) {
      const mins = Number(btn.dataset.breakMin ?? '0');
      this.grownUpTimerButtons.set(mins, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.0);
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
    this.grownUpBody.addEventListener(
      'scroll',
      () => {
        this.updateGrownUpScrollState();
      },
      { passive: true },
    );
    window.addEventListener(
      'resize',
      () => {
        if (!this.grownUpModal.classList.contains('hidden')) {
          this.updateGrownUpScrollState();
        }
      },
      { passive: true },
    );
    this.grownUpPrivacyAccordion.addEventListener('toggle', () => {
      if (!this.grownUpPrivacyAccordion.open) {
        this.disarmGrownUpDelete();
        this.updateGrownUpScrollState();
        return;
      }
      this.callbacks.onUiPop?.(0.94);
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
      this.closeGrownUpModal();
    };
    this.backdrop.querySelector('#btn-grownup-close')?.addEventListener('click', closeGrownUpModal);
    this.backdrop.querySelector('#btn-grownup-done')?.addEventListener('click', closeGrownUpModal);
    this.grownUpModal.addEventListener('click', (e) => {
      if (e.target === this.grownUpModal) closeGrownUpModal();
    });

    this.resetModal = this.backdrop.querySelector('#reset-egg-modal') as HTMLDivElement;
    this.resetModalSub = this.backdrop.querySelector('#reset-modal-sub') as HTMLParagraphElement;
    this.stageHud = this.backdrop.querySelector('.menu-stage-hud') as HTMLDivElement;
    this.resetDinoList = this.backdrop.querySelector('#reset-dino-list') as HTMLDivElement;
    this.menuMuteBtn = this.backdrop.querySelector('#btn-menu-mute') as HTMLButtonElement;
    this.statusLine = this.backdrop.querySelector('#xr-status-line') as HTMLParagraphElement;
    this.spotlightKicker = this.backdrop.querySelector('#spotlight-kicker') as HTMLSpanElement;
    this.spotlightName = this.backdrop.querySelector('#spotlight-name') as HTMLElement;
    this.spotlightRenameBtn = this.backdrop.querySelector('#btn-spotlight-rename') as HTMLButtonElement;
    this.spotlightStats = this.backdrop.querySelector('#spotlight-stats') as HTMLSpanElement;
    this.stageGreetBtn = this.backdrop.querySelector('#btn-stage-greet') as HTMLButtonElement;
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

    this.kidSwitcherBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.06);
      this.kidTrayOpen = !this.kidTrayOpen;
      this.kidSwitcherTray.classList.toggle('hidden', !this.kidTrayOpen);
      this.kidSwitcherBtn.setAttribute('aria-expanded', this.kidTrayOpen ? 'true' : 'false');
    });

    for (const btn of this.pwaModal.querySelectorAll<HTMLButtonElement>('[data-pwa-tab]')) {
      const tab = btn.dataset.pwaTab as PwaGuideTab;
      this.pwaTabButtons.set(tab, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.0);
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

    // ---- Mode Pill Switcher (Live AR / Photo Room / 3D Room) ----
    this.modeArPill.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.04);
      this.preferredPlayMode = 'live_ar';
      this.refreshHeroCtaCopy();
      this.callbacks.onSetPreferredPlayMode?.('live_ar');
    });
    this.modePhotoPill.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.08);
      if (!this.savedPhotoRoom) {
        callbacks.onOpenPhotoPlayroom();
        return;
      }
      this.preferredPlayMode = 'photo_room';
      this.refreshHeroCtaCopy();
      this.callbacks.onSetPreferredPlayMode?.('photo_room');
    });
    this.modePhotoEditBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.0);
      callbacks.onOpenPhotoPlayroom();
    });
    this.modeRoom3dPill.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.0);
      this.preferredPlayMode = 'room_3d';
      this.refreshHeroCtaCopy();
      this.callbacks.onSetPreferredPlayMode?.('room_3d');
    });

    this.hintBanner = document.createElement('div');
    this.hintBanner.className = 'hint-banner hidden hint-faded';
    container.appendChild(this.hintBanner);
    this.hintCtrl = new AutoHideHintController({
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id),
      onRender: (text, visible) => {
        this.hintBanner.textContent = text;
        this.hintBanner.classList.toggle('hint-faded', !visible);
      },
    });

    // =========================================================================
    // Redesigned Cozy Desktop Playroom HUD (Clean Top Bar + 5-Slot Toy Bar + Popovers)
    // =========================================================================
    const hudSpeciesHtml = ALL_SPECIES_IDS.map((sid) => {
      const cfg = getSpeciesConfig(sid);
      return `<button type="button" class="desktop-species-orb${sid === initialSpeciesId ? ' active' : ''}" data-hud-species="${sid}" title="${cfg.displayName}" aria-label="${cfg.displayName}"><span class="portrait-orb-img-wrap species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" /><span class="portrait-micro-badge hidden" data-hud-portrait-badge="${sid}"></span></span><span class="desktop-species-name" data-hud-species-name="${sid}">${cfg.shortName}</span></button>`;
    }).join('');

    const trickHtml = TRICK_CATALOG.map(
      (t) =>
        `<button type="button" class="tab-chip-btn" data-trick="${t.id}" aria-label="${t.label}"><span class="tab-chip-emoji">${getTrickIconHtml(t.id)}</span><span class="tab-chip-text">${t.label}</span></button>`,
    ).join('');
    const costumeSetsHtml = COSTUME_SETS.map(
      (s) =>
        `<button type="button" class="tab-chip-btn dressup-set-btn${s.speciesOnly ? ' is-species-signature' : ''}" data-costume-set="${s.id}" aria-label="${s.label}"><span class="tab-chip-emoji">${getCostumeSetIconHtml(s.id)}</span><span class="tab-chip-text">${s.label}</span></button>`,
    ).join('');

    const wearableRowsHtml = WEARABLE_SLOT_ORDER.map((slot) => {
      const slotMeta = getWearableSlotMeta(slot);
      const items = WEARABLE_CATALOG.filter((w) => w.slot === slot);
      const speciesItems = items.filter((w) => Boolean(w.speciesOnly));
      const universalItems = items.filter((w) => !w.speciesOnly && !w.seasonal);
      const seasonalItems = items.filter((w) => Boolean(w.seasonal));
      const ordered = [...speciesItems, ...universalItems, ...seasonalItems];
      const chipsHtml = ordered
        .map(
          (w) =>
            `<button type="button" class="tab-chip-btn${w.speciesOnly ? ' is-species-signature' : ''}" data-wearable="${w.id}" aria-label="${w.label}"><span class="tab-chip-emoji">${getWearableIconHtml(w.id)}</span><span class="tab-chip-text">${w.label}</span></button>`,
        )
        .join('');
      return `
        <div class="tab-drawer-section dressup-slot-section" data-desk-wearable-row="${slot}">
          <div class="tab-drawer-title"><span class="drawer-sec-badge">${slotMeta.icon}</span><span class="drawer-sec-text">${slotMeta.label}</span></div>
          <div class="tab-drawer-grid dressup-slot-grid">${chipsHtml}</div>
        </div>
      `;
    }).join('');
    const pteroCfg = getSpeciesConfig('ptero_mini');
    const trikeCfg = getSpeciesConfig('trike_baby');
    const brachioCfg = getSpeciesConfig('brachio_baby');

    this.desktopHud = document.createElement('div');
    this.desktopHud.className = 'desktop-hud hidden';
    this.desktopHud.dataset.species = initialSpeciesId;
    this.desktopHud.innerHTML = `
      <div class="desktop-top-bar">
        <div class="desktop-top-left">
          <div class="desktop-species-strip" id="hud-species-bar">
            ${hudSpeciesHtml}
            <button type="button" class="desktop-species-orb desktop-playdate-orb" id="hud-playdate-btn" aria-expanded="false" title="Playdate Friends (V)">
              <span class="portrait-orb-emoji">🐾</span>
              <span class="desktop-species-name" id="hud-playdate-label">Friends</span>
            </button>
          </div>
          <button type="button" class="tab-bond-badge desktop-bond-badge" id="desktop-bond-badge" title="Open Dino Stamp Card">
            <span class="tab-bond-label" id="desktop-bond-label">🥚 Egg</span>
            <span class="tab-bond-bar"><span class="tab-bond-bar-fill" id="desktop-bond-fill"></span></span>
          </button>
        </div>

        <div class="desktop-top-right">
          <button type="button" class="tab-icon-btn" id="hud-time-of-day" title="Room Time of Day (I): Morning Sun" aria-label="Room Time of Day">☀️</button>
          <button type="button" class="tab-icon-btn desktop-photo-btn hidden" id="hud-snap-photo" title="Save Group Photo">📷</button>
          <button type="button" class="tab-icon-btn" id="hud-mute" title="Toggle Sound" aria-label="Toggle Sound">🔊</button>
          <button type="button" class="tab-icon-btn" id="hud-dev-toggle" title="Room Tools & Keyboard Shortcuts" aria-label="Room Tools and Keyboard Shortcuts">🛠️</button>
          <button type="button" class="tab-icon-btn tab-exit-btn" id="hud-menu" title="Back to Menu" aria-label="Back to Menu">🏠</button>
        </div>
      </div>

      <div class="friends-picker-tray hud-friends-tray hidden" id="hud-friends-tray" role="group" aria-label="Choose Playdate Friends">
        <div class="friends-picker-orbs">
          ${ALL_SPECIES_IDS.map((sid) => {
            const cfg = getSpeciesConfig(sid);
            return `<button type="button" class="friends-orb-btn" data-hud-friend="${sid}" aria-label="Invite ${cfg.shortName}"><span class="portrait-orb-img-wrap species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" /><span class="friends-orb-badge" data-hud-friend-badge="${sid}">+</span></span><span class="friends-orb-name">${cfg.shortName}</span></button>`;
          }).join('')}
        </div>
        <div class="friends-picker-pills">
          <button type="button" class="friends-pill-btn" id="hud-friends-all"><span class="friends-pill-icon">🐾</span><span class="friends-pill-text">All</span></button>
          <button type="button" class="friends-pill-btn" id="hud-friends-solo"><span class="friends-pill-icon">1️⃣</span><span class="friends-pill-text">Solo</span></button>
        </div>
      </div>

      <div class="desktop-dev-popover hidden" id="desktop-dev-popover">
        <div class="desktop-dev-title">🛠️ Room &amp; Preview Tools</div>
        <div class="desktop-dev-grid">
          <button type="button" class="tab-chip-btn" id="hud-photo-bg"><span>🖼️</span><span>Room Photo</span></button>
          <button type="button" class="tab-chip-btn" id="hud-mesh"><span>🔍</span><span>Room Mesh: Off</span></button>
          <a class="tab-chip-btn" id="hud-spatial-lab" href="?testground=1" style="text-decoration:none;"><span>🧪</span><span>Spatial Lab</span></a>
          <button type="button" class="tab-chip-btn tab-chip-danger" id="hud-reset"><span>🥚</span><span>Reset Egg</span></button>
        </div>
        <div class="desktop-dev-keys">
          <span><strong>1–6</strong> Pet/Treats/Ball/Firefly</span>
          <span><strong>U</strong> Bubbles · <strong>O</strong> Snow · <strong>Y</strong> Xylo</span>
          <span><strong>V</strong> Playdate · <strong>Z</strong> Band Jam · <strong>K</strong> Picnic · <strong>J</strong> Pose</span>
          <span><strong>I</strong> Day/Night · <strong>X</strong> Hide · <strong>M</strong> Mesh · <strong>Right-drag</strong> Orbit</span>
        </div>
      </div>

      <div class="egg-tap-lure hidden" id="desktop-egg-lure" aria-hidden="true">
        <span class="egg-tap-lure-egg">🥚</span>
        <span class="egg-tap-lure-hand">👆</span>
      </div>

      <div class="desktop-bottom-stage">
        <div class="tab-fun-drawer desktop-fun-drawer hidden" id="desktop-fun-drawer">
          <div class="fun-tab-bar" role="tablist">
            <button type="button" class="fun-tab-btn active" data-desk-fun-tab="play" role="tab" aria-selected="true" aria-label="Play and Tricks"><span class="fun-tab-icon">🎪</span><span class="fun-tab-text">Play &amp; Tricks</span></button>
            <button type="button" class="fun-tab-btn" data-desk-fun-tab="dressup" role="tab" aria-selected="false" aria-label="Dress-Up"><span class="fun-tab-icon">👑</span><span class="fun-tab-text">Dress-Up</span></button>
          </div>

          <div class="fun-tab-panel" data-desk-fun-panel="play">
            <div class="tab-drawer-section hidden" id="desk-playdate-sec">
              <div class="tab-drawer-title"><span class="drawer-sec-badge">🐾</span><span class="drawer-sec-text">Playdate Party</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-band-jam" aria-label="Dino Band Jam"><span class="tab-chip-emoji">${getActionIconHtml('band_jam')}</span><span class="tab-chip-text">Band Jam (Z)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-picnic" aria-label="Picnic"><span class="tab-chip-emoji">${getActionIconHtml('picnic')}</span><span class="tab-chip-text">Picnic (K)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-gather" aria-label="Gather Pose"><span class="tab-chip-emoji">${getActionIconHtml('gather_pose')}</span><span class="tab-chip-text">Gather Pose (J)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-party" aria-label="Party Dance"><span class="tab-chip-emoji">${getActionIconHtml('party_dance')}</span><span class="tab-chip-text">Party Dance</span></button>
              </div>
            </div>

            <div class="tab-drawer-section hidden" id="desk-aerial-sec">
              <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-ptero_mini"><img src="${pteroCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Sky &amp; Flight</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-hand-perch" aria-label="Right Hand Perch"><span class="tab-chip-emoji">${getActionIconHtml('perch_hand')}</span><span class="tab-chip-text">Right Hand (H)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-left-perch" aria-label="Left Hand Perch"><span class="tab-chip-emoji">${getActionIconHtml('perch_hand_left')}</span><span class="tab-chip-text">Left Hand (L)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-clap" aria-label="Clap Recall"><span class="tab-chip-emoji">${getActionIconHtml('clap_recall')}</span><span class="tab-chip-text">Clap Recall (C)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-thermal" aria-label="Thermal Spiral"><span class="tab-chip-emoji">${getActionIconHtml('thermal')}</span><span class="tab-chip-text">Thermal (T)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-hoops" aria-label="Sky Hoops"><span class="tab-chip-emoji">${getActionIconHtml('hoops')}</span><span class="tab-chip-text">Sky Hoops (G)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-roost" aria-label="High Roost"><span class="tab-chip-emoji">${getActionIconHtml('high_roost')}</span><span class="tab-chip-text">High Roost (R)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-wall-cling" aria-label="Wall Cling"><span class="tab-chip-emoji">${getActionIconHtml('wall_cling')}</span><span class="tab-chip-text">Wall Cling (W)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-fly" aria-label="Take Off"><span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Take Off (F)</span></button>
              </div>
            </div>

            <div class="tab-drawer-section hidden" id="desk-trike-sec">
              <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-trike_baby"><img src="${trikeCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Triceratops Play</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-play-spar" aria-label="Play-Spar"><span class="tab-chip-emoji">${getActionIconHtml('play_spar')}</span><span class="tab-chip-text">Play-Spar (B)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-melon-bowl" aria-label="Melon Bowl"><span class="tab-chip-emoji">${getActionIconHtml('melon_bowl')}</span><span class="tab-chip-text">Melon Bowl (N)</span></button>
              </div>
            </div>

            <div class="tab-drawer-section hidden" id="desk-brachio-sec">
              <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-brachio_baby"><img src="${brachioCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Brachiosaurus Play</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-brachio-peek" aria-label="Peek Table"><span class="tab-chip-emoji">${getActionIconHtml('table_peek')}</span><span class="tab-chip-text">Peek Table (E)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-brachio-hug" aria-label="Neck Hug"><span class="tab-chip-emoji">${getActionIconHtml('neck_hug')}</span><span class="tab-chip-text">Neck Hug (Q)</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="hud-brachio-stomp" aria-label="Stomp Dance"><span class="tab-chip-emoji">${getActionIconHtml('stomp_dance')}</span><span class="tab-chip-text">Stomp Dance (S)</span></button>
              </div>
            </div>

            <div class="tab-drawer-section">
              <div class="tab-drawer-title"><span class="drawer-sec-badge">⭐</span><span class="drawer-sec-text">Tricks &amp; Moves</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn" id="hud-hop" aria-label="Happy Hop"><span class="tab-chip-emoji">${getActionIconHtml('happy_hop')}</span><span class="tab-chip-text">Happy Hop</span></button>
                <button type="button" class="tab-chip-btn" id="hud-nap" aria-label="Cozy Nap"><span class="tab-chip-emoji">${getActionIconHtml('cozy_nap')}</span><span class="tab-chip-text">Cozy Nap</span></button>
                <button type="button" class="tab-chip-btn" id="hud-couch" aria-label="Hop Couch"><span class="tab-chip-emoji">${getActionIconHtml('hop_couch')}</span><span class="tab-chip-text">Hop Couch</span></button>
                <button type="button" class="tab-chip-btn" id="hud-table-hide" aria-label="Hide Table"><span class="tab-chip-emoji">${getActionIconHtml('table_hide')}</span><span class="tab-chip-text">Hide Table (X)</span></button>
                <button type="button" class="tab-chip-btn hidden" id="hud-groom" aria-label="Groom"><span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Groom (P)</span></button>
                <button type="button" class="tab-chip-btn hidden" id="hud-xylophone" aria-label="Xylophone"><span class="tab-chip-emoji">${getActionIconHtml('xylophone')}</span><span class="tab-chip-text">Xylophone (Y)</span></button>
                ${trickHtml}
                <button type="button" class="tab-chip-btn mystery-surprise-btn hidden" id="desk-mystery-trick" aria-label="Next Surprise"><span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Surprise!</span></button>
              </div>
            </div>
          </div>

          <div class="fun-tab-panel hidden" data-desk-fun-panel="dressup">
            <div class="tab-drawer-section dressup-sets-section" id="desk-dressup-sets-sec">
              <div class="tab-drawer-title"><span class="drawer-sec-badge">✨</span><span class="drawer-sec-text">Full Outfits</span></div>
              <div class="tab-drawer-grid dressup-sets-grid">
                ${costumeSetsHtml}
                <button type="button" class="tab-chip-btn dressup-clear-btn hidden" id="desk-clear-wearables" aria-label="Take Off All"><span class="tab-chip-emoji">🧼</span><span class="tab-chip-text">Take Off</span></button>
              </div>
            </div>
            ${wearableRowsHtml}
            <div class="dressup-mystery-row">
              <button type="button" class="tab-chip-btn mystery-surprise-btn hidden" id="desk-mystery-wearable" aria-label="Next Outfit"><span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Surprise!</span></button>
            </div>
            <div class="dressup-empty-note hidden" id="desk-dressup-empty">
              <span class="dressup-empty-icons">🤚 🦖 ➡️ 🎁</span>
              <span class="dressup-empty-text">Play &amp; pet your dino to discover cozy hats &amp; scarves! ✨</span>
            </div>
          </div>
        </div>

        <div class="tool-mini-tray hidden" id="desktop-tool-tray" role="group" aria-label="Choose toy"></div>

        <div class="toy-dock-5 desktop-toy-dock" id="desktop-tool-dock">
          <button type="button" class="tab-tool-btn active" data-desk-slot="hand" aria-label="Pet and Call">
            <span class="tab-tool-emoji">🤚</span>
            <span class="tab-tool-label">Pet</span>
          </button>
          <button type="button" class="tab-tool-btn has-subtray" data-desk-slot="treats" aria-label="Treats">
            <span class="tab-tool-emoji" data-slot-emoji="treats">🦴</span>
            <span class="tab-tool-label" data-slot-label="treats">Treats</span>
            <span class="slot-sub-dot" aria-hidden="true">•••</span>
          </button>
          <button type="button" class="tab-tool-btn has-subtray" data-desk-slot="play_toy" aria-label="Play Toy">
            <span class="tab-tool-emoji" data-slot-emoji="play_toy">${getToolIconHtml('ball')}</span>
            <span class="tab-tool-label" data-slot-label="play_toy">Ball</span>
            <span class="slot-sub-dot" aria-hidden="true">••</span>
          </button>
          <button type="button" class="tab-tool-btn has-subtray" data-desk-slot="magic" aria-label="Bubbles and Magic">
            <span class="tab-tool-emoji" data-slot-emoji="magic">🫧</span>
            <span class="tab-tool-label" data-slot-label="magic">Magic</span>
            <span class="slot-sub-dot" aria-hidden="true">••</span>
          </button>
          <button type="button" class="tab-tool-btn tab-fun-btn" id="desktop-fun-toggle" aria-label="Tricks and Dress-Up">
            <span class="tab-tool-emoji">🎭</span>
            <span class="tab-tool-label">Fun</span>
          </button>
        </div>
        <span class="desktop-state-pill" id="dino-state-readout">Egg Ready</span>
      </div>
    `;
    container.appendChild(this.desktopHud);

    this.stateReadout = this.desktopHud.querySelector('#dino-state-readout') as HTMLSpanElement;
    for (const sid of ALL_SPECIES_IDS) {
      const bEl = this.desktopHud.querySelector<HTMLSpanElement>(`[data-hud-portrait-badge="${sid}"]`);
      if (bEl) this.hudPortraitBadges.set(sid, bEl);
    }
    this.bondBadgeBtn = this.desktopHud.querySelector('#desktop-bond-badge') as HTMLButtonElement;
    this.bondBadgeLabel = this.desktopHud.querySelector('#desktop-bond-label') as HTMLSpanElement;
    this.bondBarFill = this.desktopHud.querySelector('#desktop-bond-fill') as HTMLDivElement;
    this.bondBadgeBtn.addEventListener('click', () => {
      this.callbacks.onUiOpen?.();
      callbacks.onOpenStampCard();
    });

    this.bondToast = document.createElement('div');
    this.bondToast.className = 'bond-toast hidden';
    container.appendChild(this.bondToast);

    this.muteBtn = this.desktopHud.querySelector('#hud-mute') as HTMLButtonElement;
    this.timeOfDayBtn = this.desktopHud.querySelector('#hud-time-of-day') as HTMLButtonElement;
    this.devToggleBtn = this.desktopHud.querySelector('#hud-dev-toggle') as HTMLButtonElement;
    this.devPopover = this.desktopHud.querySelector('#desktop-dev-popover') as HTMLDivElement;
    this.debugBtn = this.desktopHud.querySelector('#hud-mesh') as HTMLButtonElement;
    this.photoBgBtn = this.desktopHud.querySelector('#hud-photo-bg') as HTMLButtonElement;
    this.hudResetBtn = this.desktopHud.querySelector('#hud-reset') as HTMLButtonElement;
    this.desktopFunBtn = this.desktopHud.querySelector('#desktop-fun-toggle') as HTMLButtonElement;
    this.desktopFunDrawer = this.desktopHud.querySelector('#desktop-fun-drawer') as HTMLDivElement;
    this.desktopTrayEl = this.desktopHud.querySelector('#desktop-tool-tray') as HTMLDivElement;
    this.desktopMysteryTrickBtn = this.desktopHud.querySelector('#desk-mystery-trick') as HTMLButtonElement;
    this.desktopMysteryWearableBtn = this.desktopHud.querySelector(
      '#desk-mystery-wearable',
    ) as HTMLButtonElement;
    this.desktopDressupEmptyNote = this.desktopHud.querySelector('#desk-dressup-empty') as HTMLDivElement;
    this.desktopDressupSetsSection = this.desktopHud.querySelector(
      '#desk-dressup-sets-sec',
    ) as HTMLDivElement;
    this.desktopClearWearablesBtn = this.desktopHud.querySelector(
      '#desk-clear-wearables',
    ) as HTMLButtonElement;
    for (const row of this.desktopHud.querySelectorAll<HTMLDivElement>('[data-desk-wearable-row]')) {
      this.wearableSlotRows.set(row.dataset.deskWearableRow as WearableSlot, row);
    }
    this.desktopEggLureEl = this.desktopHud.querySelector('#desktop-egg-lure') as HTMLDivElement;

    this.playdateDrawerSec = this.desktopHud.querySelector('#desk-playdate-sec') as HTMLDivElement;
    this.aerialDrawerSec = this.desktopHud.querySelector('#desk-aerial-sec') as HTMLDivElement;
    this.trikeDrawerSec = this.desktopHud.querySelector('#desk-trike-sec') as HTMLDivElement;
    this.brachioDrawerSec = this.desktopHud.querySelector('#desk-brachio-sec') as HTMLDivElement;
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
    this.napHudBtn = this.desktopHud.querySelector('#hud-nap') as HTMLButtonElement;
    this.couchBtn = this.desktopHud.querySelector('#hud-couch') as HTMLButtonElement;
    this.tableHideBtn = this.desktopHud.querySelector('#hud-table-hide') as HTMLButtonElement;
    this.xylophoneBtn = this.desktopHud.querySelector('#hud-xylophone') as HTMLButtonElement;
    this.playdateHudBtn = this.desktopHud.querySelector('#hud-playdate-btn') as HTMLButtonElement;
    this.hudFriendsTray = this.desktopHud.querySelector('#hud-friends-tray') as HTMLDivElement;
    this.hudFriendsAllBtn = this.desktopHud.querySelector('#hud-friends-all') as HTMLButtonElement;
    this.hudFriendsSoloBtn = this.desktopHud.querySelector('#hud-friends-solo') as HTMLButtonElement;
    this.partyHudBtn = this.desktopHud.querySelector('#hud-party') as HTMLButtonElement;
    this.picnicHudBtn = this.desktopHud.querySelector('#hud-picnic') as HTMLButtonElement;
    this.gatherHudBtn = this.desktopHud.querySelector('#hud-gather') as HTMLButtonElement;
    this.snapPhotoHudBtn = this.desktopHud.querySelector('#hud-snap-photo') as HTMLButtonElement;

    for (const btn of this.desktopHud.querySelectorAll<HTMLButtonElement>('[data-desk-slot]')) {
      const slot = btn.dataset.deskSlot as ToyDockSlotId;
      this.desktopSlotButtons.set(slot, btn);
      btn.addEventListener('click', () => {
        this.handleDesktopSlotClick(slot);
      });
    }

    for (const btn of this.desktopFunDrawer.querySelectorAll<HTMLButtonElement>('[data-desk-fun-tab]')) {
      const tab = btn.dataset.deskFunTab as FunDrawerTab;
      this.desktopFunTabs.set(tab, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.06);
        this.setDesktopFunTab(tab);
      });
    }
    for (const panel of this.desktopFunDrawer.querySelectorAll<HTMLDivElement>('[data-desk-fun-panel]')) {
      const tab = panel.dataset.deskFunPanel as FunDrawerTab;
      this.desktopFunPanels.set(tab, panel);
    }

    const triggerMysteryWiggle = (btn: HTMLButtonElement): void => {
      this.callbacks.onUiMystery?.();
      btn.classList.remove('mystery-wiggle');
      void btn.offsetWidth;
      btn.classList.add('mystery-wiggle');
      this.showCelebrationToast('🎁 Play & pet together to discover your next surprise!', 2400, {
        tone: 'info',
        iconText: '🎁 ✨ 💛',
      });
    };
    this.desktopMysteryTrickBtn.addEventListener('click', () =>
      triggerMysteryWiggle(this.desktopMysteryTrickBtn),
    );
    this.desktopMysteryWearableBtn.addEventListener('click', () =>
      triggerMysteryWiggle(this.desktopMysteryWearableBtn),
    );

    this.desktopFunBtn.addEventListener('click', () => {
      this.setDesktopOpenTray(null);
      this.setDesktopDevOpen(false);
      this.setDesktopFunOpen(!this.desktopFunOpen);
    });

    this.devToggleBtn.addEventListener('click', () => {
      this.setDesktopOpenTray(null);
      this.setDesktopFunOpen(false);
      this.setDesktopDevOpen(!this.desktopDevOpen);
    });

    const triggerSpeciesSelect = async (sid: SpeciesId): Promise<void> => {
      if (this.isSwitchingSpecies) return;
      if (sid === this.activeSpeciesId) {
        this.callbacks.onUiPop?.(1.12);
        callbacks.onShowcaseGreet();
        return;
      }
      this.callbacks.onUiPop?.(1.04);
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
      this.callbacks.onUiPop?.(1.15);
      callbacks.onShowcaseGreet();
      this.stageGreetBtn.classList.remove('greet-pop');
      void this.stageGreetBtn.offsetWidth;
      this.stageGreetBtn.classList.add('greet-pop');
    });

    for (const btn of this.desktopHud.querySelectorAll<HTMLButtonElement>('[data-trick]')) {
      const trickId = btn.dataset.trick as TrickId;
      this.trickButtons.set(trickId, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.08);
        callbacks.onTriggerTrick(trickId);
        this.setDesktopFunOpen(false);
      });
    }

    for (const btn of this.desktopHud.querySelectorAll<HTMLButtonElement>('[data-costume-set]')) {
      const setId = btn.dataset.costumeSet as CostumeSetId;
      this.costumeSetButtons.set(setId, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.16);
        callbacks.onToggleCostumeSet(setId);
      });
    }
    this.desktopClearWearablesBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(0.95);
      callbacks.onClearWearables();
    });
    for (const btn of this.desktopHud.querySelectorAll<HTMLButtonElement>('[data-wearable]')) {
      const wearableId = btn.dataset.wearable as WearableId;
      this.wearableButtons.set(wearableId, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.1);
        callbacks.onToggleWearable(wearableId);
      });
    }

    this.arBtn.addEventListener('click', () => {
      this.callbacks.onUiOpen?.();
      void (async () => {
        if (this.resolvedPrimaryMode === 'photo_room') {
          if (this.savedPhotoRoom && callbacks.onLaunchSavedPhotoRoom) {
            callbacks.onLaunchSavedPhotoRoom();
          } else {
            callbacks.onOpenPhotoPlayroom();
          }
          return;
        }
        if (this.resolvedPrimaryMode === 'desktop') {
          callbacks.onEnterDesktop();
          return;
        }
        if (this.resolvedPrimaryMode === 'touch_room') {
          callbacks.onEnterTouchRoom();
          return;
        }
        if (this.resolvedPrimaryMode === 'camera_ar') {
          this.arBtn.disabled = true;
          this.statusLine.textContent = 'Starting Camera AR… (allow camera & motion access)';
          try {
            await callbacks.onEnterCameraAr();
          } catch (err) {
            this.statusLine.textContent = `Camera AR unavailable (${err instanceof Error ? err.message : String(err)}) — switch to Photo Room or 3D Room!`;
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
      this.callbacks.onUiOpen?.();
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

    const closeResetModal = (): void => {
      this.disarmResetModalRow();
      this.resetModal.classList.add('hidden');
    };
    this.backdrop.querySelector('#btn-reset-modal-close')?.addEventListener('click', closeResetModal);
    this.backdrop.querySelector('#btn-reset-cancel')?.addEventListener('click', closeResetModal);
    this.resetModal.addEventListener('click', (ev) => {
      if (ev.target === this.resetModal) closeResetModal();
    });

    this.grownUpPhotoRoomBtn.addEventListener('click', () => {
      closeGrownUpModal();
      callbacks.onOpenPhotoPlayroom();
    });

    this.resetEntryBtn.addEventListener('click', () => {
      closeGrownUpModal();
      this.openResetEggModal();
    });

    this.spotlightRenameBtn.addEventListener('click', () => {
      this.callbacks.onUiOpen?.();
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
        this.callbacks.onUiPop?.(1.06);
        const av = btn.dataset.avatarOpt as ProfileAvatarId;
        this.kidModalAvatar = av;
        this.syncKidModalSelections();
      });
    }
    for (const btn of this.kidColorGrid.querySelectorAll<HTMLButtonElement>('[data-color-opt]')) {
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.06);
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
      if (!muted) this.callbacks.onUiPop?.(1.1);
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
        if (!this.grownUpModal.classList.contains('hidden')) closeGrownUpModal();
        if (this.desktopFunOpen) this.setDesktopFunOpen(false);
        if (this.desktopDevOpen) this.setDesktopDevOpen(false);
        if (this.desktopOpenTray) this.setDesktopOpenTray(null);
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
      closeGrownUpModal();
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

    // ---- Desktop Drawer Action Listeners ----
    const closeFunAfter = (fn: () => void): void => {
      this.callbacks.onUiPop?.(1.06);
      fn();
      this.setDesktopFunOpen(false);
    };
    this.rightPerchBtn.addEventListener('click', () => {
      const offered = callbacks.onToggleHandPerch('right');
      this.setHandPerchOffered('right', offered);
      this.setDesktopFunOpen(false);
    });
    this.leftPerchBtn.addEventListener('click', () => {
      const offered = callbacks.onToggleHandPerch('left');
      this.setHandPerchOffered('left', offered);
      this.setDesktopFunOpen(false);
    });
    this.clapBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onClapRecall()));
    this.thermalBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onSpawnThermal()));
    this.hoopsBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onSpawnHoops()));
    this.groomBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onGroomPreen()));
    this.roostBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onHighRoost()));
    this.wallClingBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onWallCling()));
    this.flyBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onCommandTakeoff()));
    this.sparBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onPlaySpar()));
    this.melonBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onSpawnMelonBowling()));
    this.brachioPeekBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onBrachioTablePeek()));
    this.brachioHugBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onBrachioNeckHug()));
    this.brachioStompBtn.addEventListener('click', () =>
      closeFunAfter(() => callbacks.onBrachioStompDance()),
    );
    this.couchBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onToggleCouchHop()));
    this.tableHideBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onToggleTableHide()));
    this.xylophoneBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onToggleXylophone()));
    this.partyHudBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onTriggerPartyChorus()));
    this.picnicHudBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onPicnicScatter()));
    this.gatherHudBtn.addEventListener('click', () => closeFunAfter(() => callbacks.onGatherPose()));
    this.snapPhotoHudBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      callbacks.onCapturePhoto();
    });
    this.timeOfDayBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.06);
      callbacks.onCycleTimeOfDay?.();
    });
    (this.desktopHud.querySelector('#hud-hop') as HTMLButtonElement).addEventListener('click', () =>
      closeFunAfter(() => callbacks.onHappyHop()),
    );
    (this.desktopHud.querySelector('#hud-nap') as HTMLButtonElement).addEventListener('click', () =>
      closeFunAfter(() => callbacks.onToggleNap()),
    );

    const wireFriendButton = (btn: HTMLButtonElement, sid: SpeciesId): void => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.08);
        btn.disabled = true;
        void (callbacks.onTogglePlaydateMember?.(sid) ?? Promise.resolve()).finally(() => {
          btn.disabled = false;
        });
      });
    };
    for (const btn of this.entryFriendsTray.querySelectorAll<HTMLButtonElement>('[data-entry-friend]')) {
      const sid = btn.dataset.entryFriend as SpeciesId;
      this.entryFriendButtons.set(sid, btn);
      wireFriendButton(btn, sid);
    }
    for (const btn of this.hudFriendsTray.querySelectorAll<HTMLButtonElement>('[data-hud-friend]')) {
      const sid = btn.dataset.hudFriend as SpeciesId;
      this.hudFriendButtons.set(sid, btn);
      wireFriendButton(btn, sid);
    }
    const handleInviteAll = (): void => {
      this.callbacks.onUiPop?.(1.14);
      void (callbacks.onInviteAllPlaydate?.() ?? callbacks.onTogglePlaydate());
    };
    const handleSolo = (): void => {
      this.callbacks.onUiPop?.(0.95);
      void (callbacks.onSoloPlaydate?.() ?? Promise.resolve()).finally(() => {
        this.setFriendsTraysOpen(false);
      });
    };
    this.entryFriendsAllBtn.addEventListener('click', handleInviteAll);
    this.hudFriendsAllBtn.addEventListener('click', handleInviteAll);
    this.entryFriendsSoloBtn.addEventListener('click', handleSolo);
    this.hudFriendsSoloBtn.addEventListener('click', handleSolo);

    this.playdateEntryBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      if (this.lastPlaydateHatchedCount < 2 || !this.callbacks.onTogglePlaydateMember) {
        this.playdateEntryBtn.disabled = true;
        void callbacks.onTogglePlaydate().finally(() => {
          this.playdateEntryBtn.disabled = false;
        });
        return;
      }
      this.entryFriendsOpen = !this.entryFriendsOpen;
      this.entryFriendsTray.classList.toggle('hidden', !this.entryFriendsOpen);
      this.playdateEntryBtn.setAttribute('aria-expanded', String(this.entryFriendsOpen));
    });
    this.playdateHudBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      if (this.lastPlaydateHatchedCount < 2 || !this.callbacks.onTogglePlaydateMember) {
        this.playdateHudBtn.disabled = true;
        void callbacks.onTogglePlaydate().finally(() => {
          this.playdateHudBtn.disabled = false;
        });
        return;
      }
      this.hudFriendsOpen = !this.hudFriendsOpen;
      this.hudFriendsTray.classList.toggle('hidden', !this.hudFriendsOpen);
      this.playdateHudBtn.setAttribute('aria-expanded', String(this.hudFriendsOpen));
      if (this.hudFriendsOpen) {
        this.setDesktopDevOpen(false);
        this.setDesktopFunOpen(false);
      }
    });
    (this.desktopHud.querySelector('#hud-band-jam') as HTMLButtonElement).addEventListener('click', () =>
      closeFunAfter(() => callbacks.onTriggerBandJam?.()),
    );

    this.debugBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.0);
      const enabled = callbacks.onToggleRoomDebug();
      this.setRoomDebugLabel(enabled);
    });

    this.photoBgBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.0);
      const active = callbacks.onTogglePhotoBackdrop();
      this.setPhotoBackdropState(Boolean(this.savedPhotoRoom), active);
      this.setDesktopDevOpen(false);
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMuted(muted);
      if (!muted) this.callbacks.onUiPop?.(1.1);
    });

    // Two-tap guard on Desktop Reset Egg so kids never wipe their buddy on 1 accidental click!
    this.hudResetBtn.addEventListener('click', () => {
      if (!this.hudResetArmed) {
        this.hudResetArmed = true;
        this.hudResetBtn.classList.add('armed');
        this.hudResetBtn.innerHTML = '<span>⚠️</span><span>Tap Again</span>';
        if (this.hudResetTimer !== null) window.clearTimeout(this.hudResetTimer);
        this.hudResetTimer = window.setTimeout(() => this.disarmHudReset(), 4200);
        return;
      }
      this.disarmHudReset();
      this.setDesktopDevOpen(false);
      callbacks.onResetEgg();
    });

    (this.desktopHud.querySelector('#hud-menu') as HTMLButtonElement).addEventListener('click', () => {
      this.callbacks.onUiPop?.(0.95);
      this.setDesktopFunOpen(false);
      this.setDesktopDevOpen(false);
      this.setDesktopOpenTray(null);
      callbacks.onShowMenu();
    });

    this.setActiveSpecies(initialSpeciesId);
  }

  private disarmHudReset(): void {
    this.hudResetArmed = false;
    this.hudResetBtn.classList.remove('armed');
    this.hudResetBtn.innerHTML = '<span>🥚</span><span>Reset Egg</span>';
    if (this.hudResetTimer !== null) {
      window.clearTimeout(this.hudResetTimer);
      this.hudResetTimer = null;
    }
  }

  private disarmResetModalRow(): void {
    this.resetRowArmedSpecies = null;
    if (this.resetRowArmTimer !== null) {
      window.clearTimeout(this.resetRowArmTimer);
      this.resetRowArmTimer = null;
    }
    for (const row of this.resetDinoList.querySelectorAll<HTMLButtonElement>('.reset-dino-row')) {
      row.classList.remove('armed');
      const pill = row.querySelector<HTMLSpanElement>('.reset-dino-pill');
      if (pill && row.classList.contains('is-hatched')) {
        pill.textContent = 'Reset Egg';
      }
    }
  }

  private refreshDesktopEggTapLure(): void {
    const hatched = Boolean(this.lastSyncedProfile?.hatched);
    const show = this.littleExplorerMode && !hatched && !this.desktopFunOpen && this.desktopOpenTray === null;
    this.desktopEggLureEl.classList.toggle('hidden', !show);
  }

  private setDesktopFunOpen(open: boolean): void {
    this.desktopFunOpen = open;
    this.desktopFunDrawer.classList.toggle('hidden', !open);
    this.desktopFunBtn.classList.toggle('active', open);
    this.refreshDesktopEggTapLure();
    if (open) this.callbacks.onUiOpen?.();
  }

  private setDesktopDevOpen(open: boolean): void {
    this.desktopDevOpen = open;
    this.devPopover.classList.toggle('hidden', !open);
    this.devToggleBtn.classList.toggle('active', open);
    if (!open) this.disarmHudReset();
    else this.callbacks.onUiOpen?.();
  }

  private setDesktopFunTab(tab: FunDrawerTab): void {
    for (const [id, btn] of this.desktopFunTabs.entries()) {
      const active = id === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (const [id, panel] of this.desktopFunPanels.entries()) {
      panel.classList.toggle('hidden', id !== tab);
    }
  }

  private setDesktopOpenTray(tray: 'treats' | 'play_toy' | 'magic' | null): void {
    this.desktopOpenTray = tray;
    this.refreshDesktopEggTapLure();
    if (!tray) {
      this.desktopTrayEl.classList.add('hidden');
      this.desktopTrayEl.innerHTML = '';
      return;
    }
    const items: KidToolId[] =
      tray === 'treats'
        ? getTreatToolsForSpecies(this.activeSpeciesId)
        : tray === 'play_toy'
          ? getPlayToysForSpecies(this.activeSpeciesId)
          : getMagicTools(this.winterSeasonActive);
    if (items.length <= 1) {
      this.desktopTrayEl.classList.add('hidden');
      this.desktopOpenTray = null;
      return;
    }
    this.desktopTrayEl.innerHTML = '';
    for (const tid of items) {
      const meta = KID_TOOL_META[tid];
      const btn = document.createElement('button');
      btn.type = 'button';
      const isBeacon = this.activeDesireTarget?.trayTool === tid;
      btn.className = `tool-tray-btn${tid === this.activeTool ? ' active' : ''}${isBeacon ? ' is-desire-beacon' : ''}`;
      btn.dataset.trayTool = tid;
      btn.setAttribute('aria-label', meta.label);
      btn.innerHTML = `<span class="tool-tray-emoji">${getToolIconHtml(tid)}</span><span class="tool-tray-label">${meta.shortLabel}</span>`;
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.1);
        this.setDesktopOpenTray(null);
        this.setActiveTool(tid);
        this.callbacks.onSelectTool(tid);
      });
      this.desktopTrayEl.appendChild(btn);
    }
    this.desktopTrayEl.classList.remove('hidden');
  }

  public closeDesktopPopovers(): void {
    if (this.desktopOpenTray) this.setDesktopOpenTray(null);
    if (this.desktopDevOpen) this.setDesktopDevOpen(false);
  }

  private handleDesktopSlotClick(slot: ToyDockSlotId): void {
    this.setDesktopFunOpen(false);
    this.setDesktopDevOpen(false);
    if (slot === 'hand') {
      this.callbacks.onUiPop?.(0.98);
      this.setDesktopOpenTray(null);
      this.setActiveTool('hand');
      this.callbacks.onSelectTool('hand');
      return;
    }
    const items: KidToolId[] =
      slot === 'treats'
        ? getTreatToolsForSpecies(this.activeSpeciesId)
        : slot === 'play_toy'
          ? getPlayToysForSpecies(this.activeSpeciesId)
          : getMagicTools(this.winterSeasonActive);
    const activeSlot = getDockSlotForTool(this.activeTool);
    if (items.length === 1) {
      this.callbacks.onUiPop?.(1.08);
      this.setDesktopOpenTray(null);
      this.setActiveTool(items[0]);
      this.callbacks.onSelectTool(items[0]);
      return;
    }
    if (this.desktopOpenTray === slot) {
      this.setDesktopOpenTray(null);
      return;
    }
    // First tap on a multi-item slot activates its signature item right away AND opens the mini-tray
    // so kids get instant 1-tap gratification AND easy switching!
    if (activeSlot !== slot) {
      this.setActiveTool(items[0]);
      this.callbacks.onSelectTool(items[0]);
    }
    this.callbacks.onUiOpen?.();
    this.setDesktopOpenTray(slot);
  }

  private refreshDesktopDockVisuals(): void {
    const activeSlot = getDockSlotForTool(this.activeTool);
    const treats = getTreatToolsForSpecies(this.activeSpeciesId);
    const playToys = getPlayToysForSpecies(this.activeSpeciesId);
    const magics = getMagicTools(this.winterSeasonActive);

    const shownTreat = treats.includes(this.activeTool) ? this.activeTool : treats[0];
    const shownToy = playToys.includes(this.activeTool) ? this.activeTool : playToys[0];
    const shownMagic = magics.includes(this.activeTool) ? this.activeTool : magics[0];

    const syncSlotFace = (slot: 'treats' | 'play_toy' | 'magic', toolId: KidToolId, count: number): void => {
      const btn = this.desktopSlotButtons.get(slot);
      if (!btn) return;
      const meta = KID_TOOL_META[toolId];
      const em = btn.querySelector<HTMLElement>(`[data-slot-emoji="${slot}"]`);
      const lb = btn.querySelector(`[data-slot-label="${slot}"]`);
      if (em && em.dataset.iconKey !== toolId) {
        em.dataset.iconKey = toolId;
        em.innerHTML = getToolIconHtml(toolId);
      }
      if (lb && lb.textContent !== meta.shortLabel) lb.textContent = meta.shortLabel;
      btn.classList.toggle('has-subtray', count > 1);
    };
    syncSlotFace('treats', shownTreat, treats.length);
    syncSlotFace('play_toy', shownToy, playToys.length);
    syncSlotFace('magic', shownMagic, magics.length);

    for (const [slotId, btn] of this.desktopSlotButtons.entries()) {
      btn.classList.toggle('active', slotId === activeSlot);
    }
  }

  private openResetEggModal(): void {
    this.disarmResetModalRow();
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
        // Two-tap confirmation on each hatched dino row (never single-tap wipe!)
        row.addEventListener('click', () => {
          if (this.resetRowArmedSpecies !== sid) {
            this.disarmResetModalRow();
            this.resetRowArmedSpecies = sid;
            row.classList.add('armed');
            pill.textContent = '⚠️ Tap Again';
            this.resetRowArmTimer = window.setTimeout(() => {
              this.disarmResetModalRow();
            }, 4200);
            return;
          }
          this.disarmResetModalRow();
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
        ? 'Tap any hatched dino twice to confirm resetting it back to a fresh egg.'
        : 'All dinos are already fresh unhatched eggs! Pick a dino and play to hatch it.';

    this.resetModal.classList.remove('hidden');
  }

  private closeGrownUpModal(): void {
    this.disarmGrownUpDelete();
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
    this.grownUpAgeStandardBtn.classList.toggle('active', !this.littleExplorerMode);
    this.grownUpAgeLittleBtn.classList.toggle('active', this.littleExplorerMode);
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

  public getResolvedPrimaryMode(): ResolvedPlayMode {
    return this.resolvedPrimaryMode;
  }

  public setPreferredPlayMode(mode: PlayModeChoice): void {
    this.preferredPlayMode = mode;
    this.refreshHeroCtaCopy();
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
      this.littleExplorerMode = prefs.littleExplorerMode;
      this.applyLittleExplorerDesktopClasses();
    }
    if (prefs.preferredPlayMode) {
      this.preferredPlayMode = prefs.preferredPlayMode;
    }
    this.renderGrownUpModalState();
    this.refreshHeroCtaCopy();
  }

  private applyLittleExplorerDesktopClasses(): void {
    this.backdrop.classList.toggle('is-little-explorer', this.littleExplorerMode);
    this.desktopHud.classList.toggle('is-little-explorer', this.littleExplorerMode);
    this.hintBanner.classList.toggle('is-little-explorer', this.littleExplorerMode);
    this.bondToast.classList.toggle('is-little-explorer', this.littleExplorerMode);
    if (this.littleExplorerMode && this.desktopDevOpen) {
      this.setDesktopDevOpen(false);
    }
    this.grownUpHoldTip.textContent = this.littleExplorerMode ? '🔒 ⏳' : '🔒 Hold 2s for Grown-Ups';
    if (this.latestRoster) {
      this.syncRoster(this.latestRoster);
    }
    if (this.lastSyncedProfile) {
      this.syncProfileUnlocks(this.lastSyncedProfile);
    }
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

  public setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
    this.menuMuteBtn.textContent = muted ? '🔇' : '🔊';
    this.muteBtn.classList.toggle('is-muted', muted);
    this.menuMuteBtn.classList.toggle('is-muted', muted);
  }

  private setSpeciesButtonsDisabled(disabled: boolean): void {
    for (const btn of this.entrySpeciesCards.values()) btn.disabled = disabled;
    for (const btn of this.hudSpeciesButtons.values()) btn.disabled = disabled;
  }

  private refreshMenuShowcaseCopy(): void {
    const cfg = getSpeciesConfig(this.activeSpeciesId);
    const activeProfile = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
    const petName = getPetDisplayName(activeProfile, false);

    this.backdrop.dataset.species = this.activeSpeciesId;
    this.desktopHud.dataset.species = this.activeSpeciesId;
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

    // Sync compact mode pill switcher visibility & active highlight
    this.modeArPill.classList.toggle('hidden', !canLiveAr);
    const photoWrap = this.backdrop.querySelector('#mode-pill-photo-wrap');
    photoWrap?.classList.toggle('hidden', !canPhotoRoom);
    this.modePhotoEditBtn.classList.toggle('hidden', !canPhotoRoom || !this.savedPhotoRoom);

    const activeChoice: PlayModeChoice =
      this.resolvedPrimaryMode === 'webxr_ar' || this.resolvedPrimaryMode === 'camera_ar'
        ? 'live_ar'
        : this.resolvedPrimaryMode === 'photo_room'
          ? 'photo_room'
          : 'room_3d';
    this.modeArPill.classList.toggle('active', activeChoice === 'live_ar');
    this.modePhotoPill.classList.toggle('active', activeChoice === 'photo_room');
    this.modeRoom3dPill.classList.toggle('active', activeChoice === 'room_3d');

    const visibleModes = (canLiveAr ? 1 : 0) + (canPhotoRoom ? 1 : 0) + 1;
    this.modeSwitcherRow.classList.toggle('hidden', visibleModes <= 1);

    // Show Scan Room button only when WebXR AR is supported AND Live AR is selected (or forced)
    const showScanBtn =
      (Boolean(caps?.arSupported) && activeChoice === 'live_ar') || this.forceShowScanRoomBtn;
    this.scanRoomArBtn.classList.toggle('hidden', !showScanBtn);

    const activeProfile = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
    const petShort = getPetDisplayName(activeProfile, true);
    const isHatched = Boolean(activeProfile?.hatched);
    const verb = isHatched ? `Play with ${petShort}!` : `Hatch ${petShort}!`;

    if (this.littleExplorerMode) {
      const cfg = getSpeciesConfig(this.activeSpeciesId);
      const modeIcon =
        this.resolvedPrimaryMode === 'webxr_ar' || this.resolvedPrimaryMode === 'camera_ar'
          ? '📷'
          : this.resolvedPrimaryMode === 'photo_room'
            ? '🖼️'
            : '🏠';
      const petVisual = isHatched
        ? `<span class="hero-little-orb species-ring-${this.activeSpeciesId}"><img src="${cfg.portraitPath}" alt="" /></span>`
        : `<span class="hero-little-egg" aria-hidden="true">🥚</span>`;
      this.heroMainText.innerHTML = `<span class="hero-little-play" aria-hidden="true">▶</span>${petVisual}<span class="hero-little-mode" aria-hidden="true">${modeIcon}</span>`;
      this.heroSubText.textContent = '';
      return;
    }

    if (this.resolvedPrimaryMode === 'webxr_ar') {
      this.heroMainText.textContent = `✨ ${verb}`;
      this.heroSubText.textContent = this.savedRoomScan
        ? 'Living Room AR • Saved room ready!'
        : 'Living Room AR';
    } else if (this.resolvedPrimaryMode === 'camera_ar') {
      this.heroMainText.textContent = `📷 ${verb}`;
      this.heroSubText.textContent = 'Live Camera AR';
    } else if (this.resolvedPrimaryMode === 'photo_room') {
      this.heroMainText.textContent = `🖼️ ${verb}`;
      this.heroSubText.textContent = this.savedPhotoRoom
        ? `${this.savedPhotoRoom.name} • Hands-Free Flat Mode`
        : 'Snap or pick a room photo to play hands-free!';
    } else {
      this.heroMainText.textContent = `▶ ${verb}`;
      this.heroSubText.textContent = '3D Living Room';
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
      const hudNameEl = this.desktopHud.querySelector<HTMLElement>(`[data-hud-species-name="${sid}"]`);
      if (!profile || !statusEl) continue;

      const label = getPetDisplayName(profile, true);
      if (nameEl) nameEl.textContent = label;
      if (hudNameEl) hudNameEl.textContent = label;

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

    this.aerialDrawerSec.classList.toggle('hidden', !isFlyer);
    this.trikeDrawerSec.classList.toggle('hidden', !isTrike);
    this.brachioDrawerSec.classList.toggle('hidden', !isBrachio);
    this.groomBtn.classList.toggle('hidden', !isFlyer && !isTrike && !isBrachio);
    this.groomBtn.innerHTML = isTrike
      ? `<span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Scratch Frill (P)</span>`
      : isBrachio
        ? `<span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Rub Neck (P)</span>`
        : `<span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Groom Crest (P)</span>`;
    this.couchBtn.classList.toggle('hidden', isBrachio);
    this.couchBtn.innerHTML = isFlyer
      ? `<span class="tab-chip-emoji">${getActionIconHtml('hop_couch')}</span><span class="tab-chip-text">Perch Couch</span>`
      : `<span class="tab-chip-emoji">${getActionIconHtml('hop_couch')}</span><span class="tab-chip-text">Hop Couch</span>`;
    this.tableHideBtn.classList.toggle('hidden', isFlyer || isBrachio);

    if (!isFlyer && (this.activeTool === 'fish' || this.activeTool === 'amber')) {
      this.setActiveTool('hand');
    }
    if (!isTrike && (this.activeTool === 'fern' || this.activeTool === 'melon')) {
      this.setActiveTool('hand');
    }
    if (!isBrachio && (this.activeTool === 'leaf_branch' || this.activeTool === 'flower_ring')) {
      this.setActiveTool('hand');
    }
    if (speciesId !== 'rex_baby' && this.activeTool === 'tug_rope') {
      this.setActiveTool('hand');
    }
    if (!this.winterSeasonActive && this.activeTool === 'snowball') {
      this.setActiveTool('hand');
    }

    this.setDesktopOpenTray(null);
    this.refreshDesktopDockVisuals();
    this.refreshMenuShowcaseCopy();
    if (this.lastSyncedProfile && this.lastSyncedProfile.speciesId === speciesId) {
      this.syncProfileUnlocks(this.lastSyncedProfile);
    }
  }

  public setWinterMode(active: boolean): void {
    this.winterSeasonActive = active;
    if (!active && this.activeTool === 'snowball') {
      this.setActiveTool('hand');
    }
    this.refreshDesktopDockVisuals();
    if (this.lastSyncedProfile) {
      this.syncProfileUnlocks(this.lastSyncedProfile);
    }
  }

  public setHandPerchOffered(side: HandPerchSide, offered: boolean): void {
    if (side === 'right') {
      this.rightPerchBtn.classList.toggle('active', offered);
      this.rightPerchBtn.innerHTML = offered
        ? `<span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Lower Right (H)</span>`
        : `<span class="tab-chip-emoji">${getActionIconHtml('perch_hand')}</span><span class="tab-chip-text">Right Hand (H)</span>`;
    } else {
      this.leftPerchBtn.classList.toggle('active', offered);
      this.leftPerchBtn.innerHTML = offered
        ? `<span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Lower Left (L)</span>`
        : `<span class="tab-chip-emoji">${getActionIconHtml('perch_hand_left')}</span><span class="tab-chip-text">Left Hand (L)</span>`;
    }
  }

  public setActiveTool(tool: DesktopTool): void {
    this.activeTool = tool;
    this.refreshDesktopDockVisuals();
  }

  public getActiveTool(): DesktopTool {
    return this.activeTool;
  }

  public setScanRoomPreviewEnabled(enabled: boolean): void {
    this.forceShowScanRoomBtn = enabled;
    this.refreshScanBtnCopy();
    this.refreshHeroCtaCopy();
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
    this.refreshHeroCtaCopy();
  }

  public setPhotoBackdropState(hasSavedPhoto: boolean, active: boolean): void {
    this.photoBgBtn.classList.toggle('active', hasSavedPhoto && active);
    if (!hasSavedPhoto) {
      this.photoBgBtn.innerHTML = '<span>🖼️</span><span>Room Photo</span>';
    } else {
      this.photoBgBtn.innerHTML = active
        ? '<span>🖼️</span><span>Photo BG: On</span>'
        : '<span>🖼️</span><span>Photo BG: Off</span>';
    }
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
    this.setDesktopFunOpen(false);
    this.setDesktopDevOpen(false);
    this.setDesktopOpenTray(null);
    this.backdrop.classList.remove('hidden');
    this.desktopHud.classList.add('hidden');
    this.hintBanner.classList.add('hidden');
    this.hintCtrl.setActive(false);
    this.refreshMenuShowcaseCopy();
  }

  public enterDesktopMode(): void {
    this.disarmDeleteKid();
    this.disarmResetModalRow();
    this.kidTrayOpen = false;
    this.kidSwitcherTray.classList.add('hidden');
    this.kidSwitcherBtn.setAttribute('aria-expanded', 'false');
    this.kidModal.classList.add('hidden');
    this.nickModal.classList.add('hidden');
    this.pwaModal.classList.add('hidden');
    this.resetModal.classList.add('hidden');
    this.closeGrownUpModal();
    this.backdrop.classList.add('hidden');
    this.desktopHud.classList.remove('hidden');
    this.hintBanner.classList.remove('hidden');
    this.hintCtrl.setActive(true);
  }

  public enterArMode(): void {
    this.disarmDeleteKid();
    this.disarmResetModalRow();
    this.kidTrayOpen = false;
    this.kidSwitcherTray.classList.add('hidden');
    this.kidSwitcherBtn.setAttribute('aria-expanded', 'false');
    this.kidModal.classList.add('hidden');
    this.nickModal.classList.add('hidden');
    this.pwaModal.classList.add('hidden');
    this.resetModal.classList.add('hidden');
    this.closeGrownUpModal();
    this.backdrop.classList.add('hidden');
    this.desktopHud.classList.add('hidden');
    this.hintBanner.classList.add('hidden');
    this.hintCtrl.setActive(false);
  }

  public setHint(text: string, opts?: HintDisplayOptions): void {
    this.hintCtrl.setHint(text, opts);
  }

  public setStateReadout(text: string): void {
    this.stateReadout.textContent = text;
  }

  public setRoomDebugLabel(enabled: boolean): void {
    this.debugBtn.classList.toggle('active', enabled);
    this.debugBtn.innerHTML = enabled
      ? '<span>🔍</span><span>Room Mesh: On</span>'
      : '<span>🔍</span><span>Room Mesh: Off</span>';
  }

  public setFriendsTraysOpen(open: boolean): void {
    this.entryFriendsOpen = open && this.lastPlaydateHatchedCount >= 2;
    this.hudFriendsOpen = open && this.lastPlaydateHatchedCount >= 2;
    this.entryFriendsTray.classList.toggle('hidden', !this.entryFriendsOpen);
    this.hudFriendsTray.classList.toggle('hidden', !this.hudFriendsOpen);
    this.playdateEntryBtn.setAttribute('aria-expanded', String(this.entryFriendsOpen));
    this.playdateHudBtn.setAttribute('aria-expanded', String(this.hudFriendsOpen));
  }

  public syncPlaydateState(
    active: boolean,
    hatchedCount: number,
    activeIds?: readonly SpeciesId[],
    hatchedIds?: readonly SpeciesId[],
    leadId?: SpeciesId,
  ): void {
    this.lastPlaydateHatchedCount = hatchedCount;
    const canPlaydate = hatchedCount >= 2;
    const totalSpecies = ALL_SPECIES_IDS.length;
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

    this.playdateHudBtn.classList.toggle('active', active);
    this.playdateHudBtn.classList.toggle('locked', !canPlaydate);
    const hudLabel = this.desktopHud.querySelector('#hud-playdate-label');
    if (hudLabel) {
      hudLabel.textContent = !canPlaydate
        ? `${hatchedCount}/${totalSpecies}`
        : !active
          ? 'Friends'
          : activeCount >= hatchedCount
            ? 'All'
            : `${activeCount}`;
    }

    if (!canPlaydate) {
      this.setFriendsTraysOpen(false);
    }

    const syncButtons = (
      map: Map<SpeciesId, HTMLButtonElement>,
      attr: string,
      allBtn: HTMLButtonElement,
      soloBtn: HTMLButtonElement,
    ): void => {
      for (const [sid, btn] of map.entries()) {
        const isHatched = hatchedList.length === 0 || hatchedList.includes(sid);
        const isIn = activeList.includes(sid);
        const isLead = sid === leadId;
        btn.classList.toggle('is-in-room', isIn);
        btn.classList.toggle('is-lead', isLead);
        btn.classList.toggle('is-unhatched', !isHatched);
        btn.disabled = !isHatched;
        const badge = btn.querySelector(`[${attr}="${sid}"]`);
        if (badge) {
          badge.textContent = !isHatched ? '🥚' : isLead && isIn ? '⭐' : isIn ? '✓' : '+';
        }
      }
      allBtn.classList.toggle('active', active && activeCount >= hatchedCount && canPlaydate);
      soloBtn.classList.toggle('active', !active);
    };
    syncButtons(
      this.entryFriendButtons,
      'data-entry-friend-badge',
      this.entryFriendsAllBtn,
      this.entryFriendsSoloBtn,
    );
    syncButtons(
      this.hudFriendButtons,
      'data-hud-friend-badge',
      this.hudFriendsAllBtn,
      this.hudFriendsSoloBtn,
    );

    this.playdateDrawerSec.classList.toggle('hidden', !active);
    if (!active) this.setGatherPhotoReady(false);
  }

  public setGatherPhotoReady(ready: boolean): void {
    if (this.lastPhotoReady === ready) return;
    this.lastPhotoReady = ready;
    this.snapPhotoHudBtn.classList.toggle('hidden', !ready);
  }

  public pulseBondBar(): void {
    this.bondBadgeBtn.classList.remove('bond-pulse');
    void this.bondBadgeBtn.offsetWidth;
    this.bondBadgeBtn.classList.add('bond-pulse');
    if (this.bondPulseTimer !== null) window.clearTimeout(this.bondPulseTimer);
    this.bondPulseTimer = window.setTimeout(() => {
      this.bondBadgeBtn.classList.remove('bond-pulse');
      this.bondPulseTimer = null;
    }, 580);
  }

  public showCelebrationToast(text: string, durationMs = 3000, opts?: CelebrationToastOptions): void {
    if (this.toastQueue.some((item) => item.text === text)) return;
    if (this.toastQueue.length >= 3) {
      this.toastQueue.shift();
    }
    this.toastQueue.push({ text, durationMs, opts });
    if (!this.toastShowing) {
      this.flushNextToast();
    }
  }

  private flushNextToast(): void {
    const next = this.toastQueue.shift();
    if (!next) {
      this.toastShowing = false;
      this.bondToast.classList.add('hidden');
      this.bondToast.classList.remove('tone-celebration', 'tone-action', 'tone-info');
      return;
    }
    this.toastShowing = true;
    const tone = next.opts?.tone ?? 'info';
    this.bondToast.classList.remove('tone-celebration', 'tone-action', 'tone-info', 'hidden');
    this.bondToast.classList.add(`tone-${tone}`);
    this.bondToast.innerHTML = '';

    const msgSpan = document.createElement('span');
    msgSpan.className = 'toast-msg';
    if (this.littleExplorerMode) {
      msgSpan.textContent = formatLittleExplorerToast(next.text, next.opts?.iconText);
    } else {
      msgSpan.textContent = next.text;
    }
    this.bondToast.appendChild(msgSpan);

    if (next.opts?.actionLabel && next.opts.onAction) {
      const actBtn = document.createElement('button');
      actBtn.type = 'button';
      actBtn.className = 'toast-action-btn';
      actBtn.textContent = this.littleExplorerMode
        ? formatLittleExplorerActionIcon(next.opts.actionLabel)
        : next.opts.actionLabel;
      const fn = next.opts.onAction;
      actBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (this.toastTimer !== null) {
          window.clearTimeout(this.toastTimer);
          this.toastTimer = null;
        }
        this.toastQueue = [];
        this.toastShowing = false;
        this.bondToast.classList.add('hidden');
        fn();
      });
      this.bondToast.appendChild(actBtn);
    }

    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastTimer = null;
      this.flushNextToast();
    }, next.durationMs);
  }

  public setDesireDockBeacon(slot: DockBeaconTarget | null): void {
    if (this.lastDesireBeacon === slot) return;
    this.lastDesireBeacon = slot;
    for (const [id, btn] of this.desktopSlotButtons.entries()) {
      btn.classList.toggle('is-desire-beacon', slot === id);
    }
    this.desktopFunBtn.classList.toggle('is-desire-beacon', slot === 'fun');
  }

  /** Deep bi-directional Desire breadcrumb across Desktop Dock, open Mini-Tray & Fun Drawer. */
  public setDesireTarget(target: DesireActionTarget | null): void {
    const key = target
      ? `${target.dockSlot}:${target.trayTool ?? ''}:${target.funTab ?? ''}:${target.funAction ?? ''}`
      : '';
    if (this.lastDesireTargetKey === key) return;
    this.lastDesireTargetKey = key;
    this.activeDesireTarget = target;
    this.setDesireDockBeacon(target?.dockSlot ?? null);

    for (const btn of this.desktopTrayEl.querySelectorAll<HTMLButtonElement>('[data-tray-tool]')) {
      btn.classList.toggle(
        'is-desire-beacon',
        Boolean(target?.trayTool && btn.dataset.trayTool === target.trayTool),
      );
    }

    const funTab = target?.funTab ?? null;
    const funAct = target?.funAction ?? null;
    this.desktopFunTabs.get('play')?.classList.toggle('is-desire-beacon', funTab === 'play');
    this.desktopFunTabs.get('dressup')?.classList.toggle('is-desire-beacon', funTab === 'dressup');
    this.tableHideBtn.classList.toggle('is-desire-beacon', funAct === 'table_hide');
    this.brachioPeekBtn.classList.toggle(
      'is-desire-beacon',
      funAct === 'brachio_peek' || (funAct === 'table_hide' && this.activeSpeciesId === 'brachio_baby'),
    );
    this.hoopsBtn.classList.toggle('is-desire-beacon', funAct === 'hoops');
    this.rightPerchBtn.classList.toggle('is-desire-beacon', funAct === 'perch');
    this.napHudBtn.classList.toggle('is-desire-beacon', funAct === 'nap');
    this.xylophoneBtn.classList.toggle('is-desire-beacon', funAct === 'xylophone');
    this.groomBtn.classList.toggle('is-desire-beacon', funAct === 'groom');
    this.partyHudBtn.classList.toggle('is-desire-beacon', funAct === 'party_dance');
    for (const [trickId, btn] of this.trickButtons.entries()) {
      btn.classList.toggle(
        'is-desire-beacon',
        funAct === 'trick_any' || (funAct === 'trick_serenade' && trickId === 'trick_serenade'),
      );
    }
    for (const btn of this.costumeSetButtons.values()) {
      btn.classList.toggle('is-desire-beacon', funAct === 'dressup_any');
    }
    for (const btn of this.wearableButtons.values()) {
      btn.classList.toggle('is-desire-beacon', funAct === 'dressup_any');
    }
  }

  public setPortraitMicroBadge(speciesId: SpeciesId, badge: PortraitMicroBadge | null): void {
    const key = badge ? `${badge.emoji}:${badge.tone}` : '';
    if (this.cachedPortraitBadges.get(speciesId) === key) return;
    this.cachedPortraitBadges.set(speciesId, key);
    const el = this.hudPortraitBadges.get(speciesId);
    if (!el) return;
    if (!badge) {
      el.classList.add('hidden');
      el.textContent = '';
      el.dataset.tone = '';
    } else {
      el.classList.remove('hidden');
      el.textContent = badge.emoji;
      el.dataset.tone = badge.tone;
    }
  }

  public markNewUnlocks(opts: { tricks?: TrickId[]; wearables?: WearableId[]; xylophone?: boolean }): void {
    if (opts.tricks) {
      for (const id of opts.tricks) this.newTrickIds.add(id);
    }
    if (opts.wearables) {
      for (const id of opts.wearables) this.newWearableIds.add(id);
    }
    if (opts.xylophone) {
      this.newXylophone = true;
    }
    this.refreshNewUnlockBadges();
  }

  public clearNewUnlockItem(kind: 'trick' | 'wearable' | 'xylophone', id?: string): void {
    if (kind === 'trick' && id) this.newTrickIds.delete(id as TrickId);
    if (kind === 'wearable' && id) this.newWearableIds.delete(id as WearableId);
    if (kind === 'xylophone') this.newXylophone = false;
    this.refreshNewUnlockBadges();
  }

  public openDesktopFunTab(tab: FunDrawerTab): void {
    this.desktopFunOpen = true;
    this.desktopFunDrawer.classList.remove('hidden');
    this.desktopFunBtn.classList.add('active');
    for (const [t, btn] of this.desktopFunTabs.entries()) {
      const on = t === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const [t, panel] of this.desktopFunPanels.entries()) {
      panel.classList.toggle('hidden', t !== tab);
    }
  }

  private refreshNewUnlockBadges(): void {
    const hasPlayNew = this.newTrickIds.size > 0 || this.newXylophone;
    const hasDressNew = this.newWearableIds.size > 0;
    this.desktopFunBtn.classList.toggle('has-new-unlock', hasPlayNew || hasDressNew);
    this.desktopFunTabs.get('play')?.classList.toggle('has-new-unlock', hasPlayNew);
    this.desktopFunTabs.get('dressup')?.classList.toggle('has-new-unlock', hasDressNew);
    this.xylophoneBtn.classList.toggle('has-new-unlock', this.newXylophone);
    for (const [id, btn] of this.trickButtons.entries()) {
      btn.classList.toggle('has-new-unlock', this.newTrickIds.has(id));
    }
    for (const [id, btn] of this.wearableButtons.entries()) {
      btn.classList.toggle('has-new-unlock', this.newWearableIds.has(id));
    }
  }

  public syncProfileUnlocks(profile: PetProfile): void {
    this.lastSyncedProfile = profile;
    const p = getBondProgress(profile);
    const pct = Math.round(p.progress01 * 100);
    const stampsCount = profile.bondV3?.stampsToday?.length ?? 0;
    const hasPendingMs = Boolean(p.pendingMilestone);
    const hasReunionSpark = (profile.bondV3?.reunionBank ?? 0) > 0;

    this.refreshDesktopEggTapLure();

    this.bondBadgeLabel.textContent = this.littleExplorerMode
      ? formatLittleExplorerBondBadge({
          hatched: profile.hatched,
          level: p.level,
          pendingMilestoneEmoji: p.pendingMilestone?.emoji ?? null,
          keepsakeTier: p.keepsakeTier,
          stampsCount,
        })
      : !profile.hatched
        ? '🥚 Egg'
        : hasPendingMs
          ? `✨ Lv ${p.level} • ${p.pendingMilestone!.emoji}`
          : p.isMaxLevel && p.keepsakeTier > 0
            ? `🌟 Lv ${p.level} • ✦${p.keepsakeTier}`
            : stampsCount > 0
              ? `${p.level >= 6 ? '🌟' : '💛'} Lv ${p.level} • ✨`
              : `${p.level >= 6 ? '🌟' : '💛'} Lv ${p.level}`;
    this.bondBarFill.style.width = `${profile.hatched ? pct : 0}%`;
    this.bondBadgeBtn.classList.toggle('is-max', profile.hatched && p.isMaxLevel);
    this.bondBadgeBtn.classList.toggle('milestone-ready', profile.hatched && hasPendingMs);
    this.bondBadgeBtn.classList.toggle('reunion-spark-active', profile.hatched && hasReunionSpark);

    // Hide locked tricks/wearables behind a single charming "Next Surprise!" tile (zero lock-wall frustration!)
    const xyloUnlocked = profile.hatched && isXylophoneUnlocked(profile.bondLevel);
    this.xylophoneBtn.classList.toggle('hidden', !xyloUnlocked);

    for (const meta of TRICK_CATALOG) {
      const btn = this.trickButtons.get(meta.id);
      if (!btn) continue;
      const unlocked = profile.hatched && profile.unlockedTricks.includes(meta.id);
      btn.classList.toggle('hidden', !unlocked);
    }

    const nextTrick = getNextMysteryTrick(profile);
    this.desktopMysteryTrickBtn.classList.toggle('hidden', !nextTrick);
    if (nextTrick) {
      this.desktopMysteryTrickBtn.innerHTML =
        nextTrick.remainingLockedCount > 1
          ? `<span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Surprise (Lv ${nextTrick.unlockLevel})</span>`
          : `<span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Final Surprise (Lv ${nextTrick.unlockLevel})</span>`;
    }

    // 1-Tap Full Costume Sets (fixed Col 0 = Species Signature Set, Col 1 = Winter Santa Set, Col 2 = Off)
    let visibleSetCount = 0;
    for (const set of COSTUME_SETS) {
      const btn = this.costumeSetButtons.get(set.id);
      if (!btn) continue;
      const matchesSpecies = !set.speciesOnly || set.speciesOnly === profile.speciesId;
      const matchesSeason = set.seasonal !== 'winter' || this.winterSeasonActive;
      const unlocked =
        profile.hatched &&
        matchesSpecies &&
        matchesSeason &&
        profile.unlockedWearables.includes(set.hat) &&
        profile.unlockedWearables.includes(set.neck) &&
        profile.unlockedWearables.includes(set.face);
      btn.classList.toggle('hidden', !unlocked);
      if (!unlocked) continue;
      visibleSetCount += 1;
      btn.classList.toggle('equipped', isCostumeSetEquipped(profile, set, this.winterSeasonActive));
    }
    const equippedCount =
      (profile.equippedHat ? 1 : 0) + (profile.equippedNeck ? 1 : 0) + (profile.equippedFace ? 1 : 0);
    this.desktopClearWearablesBtn.classList.toggle('hidden', !profile.hatched || equippedCount < 2);
    this.desktopDressupSetsSection.classList.toggle('hidden', visibleSetCount === 0);

    // 3 Fixed Body-Part Rows (`hat`, `neck`, `face`) with Spatial Permanence ordering
    let unlockedWearableCount = 0;
    const slotCounts: Record<WearableSlot, number> = { hat: 0, neck: 0, face: 0 };
    for (const meta of WEARABLE_CATALOG) {
      const btn = this.wearableButtons.get(meta.id);
      if (!btn) continue;
      const available = isWearableAvailableForSpecies(meta, profile.speciesId, this.winterSeasonActive);
      const unlocked = available && profile.hatched && profile.unlockedWearables.includes(meta.id);
      btn.classList.toggle('hidden', !unlocked);
      if (!unlocked) continue;
      unlockedWearableCount += 1;
      slotCounts[meta.slot] += 1;
      const equipped =
        profile.equippedHat === meta.id ||
        profile.equippedNeck === meta.id ||
        profile.equippedFace === meta.id;
      btn.classList.toggle('equipped', equipped);
    }
    for (const slot of WEARABLE_SLOT_ORDER) {
      this.wearableSlotRows.get(slot)?.classList.toggle('hidden', slotCounts[slot] === 0);
    }

    const nextWearable = getNextMysteryWearable(profile, this.winterSeasonActive);
    this.desktopMysteryWearableBtn.classList.toggle('hidden', !nextWearable);
    if (nextWearable) {
      this.desktopMysteryWearableBtn.innerHTML = `<span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Outfit (Lv ${nextWearable.unlockLevel})</span>`;
    }
    this.desktopDressupEmptyNote.classList.toggle('hidden', unlockedWearableCount > 0 || !profile.hatched);
  }

  public setTimeOfDayState(visible: boolean, emoji: string, label: string): void {
    this.timeOfDayBtn.classList.toggle('hidden', !visible);
    if (this.timeOfDayBtn.textContent !== emoji) {
      this.timeOfDayBtn.textContent = emoji;
    }
    const title = `Room Time of Day (I): ${label}`;
    if (this.timeOfDayBtn.title !== title) {
      this.timeOfDayBtn.title = title;
      this.timeOfDayBtn.setAttribute('aria-label', title);
    }
  }
}
