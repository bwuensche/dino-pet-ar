import { getBondProgress } from '../core/domain/bondProgression.ts';
import { getPetDisplayName } from '../core/domain/petState.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { computePlaydateSyncKey } from '../core/hud/hudState.ts';
import {
  resolvePrimaryPlayMode,
  type CelebrationToastOptions,
  type PlayModeChoice,
  type ResolvedPlayMode,
} from '../core/hud/kidMenu.ts';
import type { ShowcaseStageRect } from '../core/hud/showcaseCamera.ts';
import type { SavedPhotoRoom } from '../core/persistence/photoRoomStore.ts';
import { summarizeSavedRoom, type SavedRoomScan } from '../core/persistence/roomScanStore.ts';
import {
  getActivePlayerProfile,
  getProfileAvatarEmoji,
  MAX_PLAYER_PROFILES,
  type PetRosterSave,
  type PlayerProfilesSave,
  type ProfileAvatarId,
} from '../core/persistence/saveStore.ts';
import type { NativeInstallOutcome, PwaInstallUiState } from '../core/platform/pwaInstall.ts';
import type { XrCapabilityReport } from '../core/platform/sessionState.ts';
import { FriendsTrayView } from './friendsTray.ts';
import { GrownUpModal } from './modals/grownUpModal.ts';
import { KidProfileModal } from './modals/kidProfileModal.ts';
import { PetNicknameModal } from './modals/petNicknameModal.ts';
import { PwaInstallModal } from './modals/pwaInstallModal.ts';
import { ResetEggModal } from './modals/resetEggModal.ts';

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

/**
 * Pure Entry Screen composing the 5 self-contained modal modules under `src/ui/modals/`
 * (`PwaInstallModal`, `KidProfileModal`, `PetNicknameModal`, `ResetEggModal`, `GrownUpModal`).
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

  private readonly pwaUpdateBanner: HTMLDivElement;
  private readonly pwaUpdateRefreshBtn: HTMLButtonElement;
  private readonly pwaUpdateDismissBtn: HTMLButtonElement;

  private readonly menuMuteBtn: HTMLButtonElement;
  private readonly questSafetyNote: HTMLDivElement;
  private readonly playdateEntryBtn: HTMLButtonElement;
  private readonly entryFriendsTray: FriendsTrayView;

  private readonly pwaModal: PwaInstallModal;
  private readonly kidModal: KidProfileModal;
  private readonly nickModal: PetNicknameModal;
  private readonly resetModal: ResetEggModal;
  private readonly grownUpModal: GrownUpModal;

  private readonly entrySpeciesCards = new Map<SpeciesId, HTMLButtonElement>();
  private readonly entrySpeciesName = new Map<SpeciesId, HTMLElement>();
  private readonly entrySpeciesStatus = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpFill = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpWrap = new Map<SpeciesId, HTMLSpanElement>();

  private readonly callbacks: EntryScreenCallbacks;
  private readonly resizeObservers: ResizeObserver[] = [];

  private littleExplorerMode = false;
  private preferredPlayMode: PlayModeChoice = 'auto';
  private forceShowScanRoomBtn = false;
  private savedRoomScan: SavedRoomScan | null = null;
  private savedPhotoRoom: SavedPhotoRoom | null = null;
  private savedPhotoRoomCount = 0;
  private kidTrayOpen = false;
  private pwaUpdateDismissed = false;
  private latestProfiles: PlayerProfilesSave | null = null;
  private isSwitchingProfile = false;
  private lastPlaydateHatchedCount = 0;
  private lastPlaydateKey = '';
  private activeSpeciesId: SpeciesId;
  private isSwitchingSpecies = false;
  private latestRoster: PetRosterSave | null = null;
  private lastCapabilities: XrCapabilityReport | null = null;
  private friendlyStatusMessage = '';
  private resolvedPrimaryMode: ResolvedPlayMode = 'desktop';
  private disposed = false;

  constructor(container: HTMLElement, initialSpeciesId: SpeciesId, callbacks: EntryScreenCallbacks) {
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

        <div data-entry-friends-slot></div>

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
    `;
    container.appendChild(this.backdrop);

    // Query Entry Deck DOM references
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
    this.questSafetyNote = this.backdrop.querySelector('#quest-safety-note') as HTMLDivElement;
    this.playdateEntryBtn = this.backdrop.querySelector('#btn-entry-playdate') as HTMLButtonElement;
    this.kidSwitcherBtn = this.backdrop.querySelector('#btn-kid-switcher') as HTMLButtonElement;
    this.kidSwitcherTray = this.backdrop.querySelector('#kid-switcher-tray') as HTMLDivElement;
    this.kidStrip = this.backdrop.querySelector('#kid-profile-strip') as HTMLDivElement;
    this.editActiveKidBtn = this.backdrop.querySelector('#btn-edit-active-kid') as HTMLButtonElement;
    this.pwaUpdateBanner = this.backdrop.querySelector('#pwa-update-banner') as HTMLDivElement;
    this.pwaUpdateRefreshBtn = this.backdrop.querySelector('#btn-pwa-update-refresh') as HTMLButtonElement;
    this.pwaUpdateDismissBtn = this.backdrop.querySelector('#btn-pwa-update-dismiss') as HTMLButtonElement;

    this.entryFriendsTray = new FriendsTrayView(
      {
        extraClass: 'entry-friends-tray',
        ariaLabel: 'Choose Playdate Friends',
        compactNames: false,
      },
      {
        onToggleMember: (sid) => callbacks.onTogglePlaydateMember?.(sid),
        onInviteAll: () => callbacks.onInviteAllPlaydate?.() ?? callbacks.onTogglePlaydate(),
        onSolo: () => callbacks.onSoloPlaydate?.(),
        onUiPop: (pitchScale) => callbacks.onUiPop?.(pitchScale),
        onOpenChange: (open) => {
          this.playdateEntryBtn.setAttribute('aria-expanded', String(open));
        },
      },
    );
    const friendsSlot = this.backdrop.querySelector('[data-entry-friends-slot]');
    friendsSlot?.replaceWith(this.entryFriendsTray.root);

    // Compose the 5 self-contained Entry Screen modals inside this.backdrop
    this.pwaModal = new PwaInstallModal(this.backdrop, {
      onTriggerNativeInstall: () => callbacks.onTriggerNativeInstall(),
      onShowToast: (text, durationMs) => callbacks.onShowToast?.(text, durationMs),
      onUiPop: (pitchScale) => callbacks.onUiPop?.(pitchScale),
    });
    this.kidModal = new KidProfileModal(this.backdrop, {
      onCreateProfile: (input) => callbacks.onCreateProfile(input),
      onUpdateProfile: (id, patch) => callbacks.onUpdateProfile(id, patch),
      onDeleteProfile: (id) => callbacks.onDeleteProfile(id),
      onUiPop: (pitchScale) => callbacks.onUiPop?.(pitchScale),
    });
    this.nickModal = new PetNicknameModal(this.backdrop, {
      onRenamePet: (sid, name) => callbacks.onRenamePet(sid, name),
      onUiPop: (pitchScale) => callbacks.onUiPop?.(pitchScale),
    });
    this.resetModal = new ResetEggModal(this.backdrop, {
      onConfirmResetEgg: (sid, petName) => {
        callbacks.onResetEgg(sid);
        this.statusLine.textContent = `🥚 ${petName} reset to a fresh egg! Ready to hatch.`;
        callbacks.onShowToast?.(`🥚 ${petName} reset to a fresh egg!`, 2800);
      },
    });
    this.grownUpModal = new GrownUpModal(
      {
        container: this.backdrop,
        triggerBtn: this.backdrop.querySelector('#btn-grownup-corner') as HTMLButtonElement,
        holdTipEl: this.backdrop.querySelector('#grownup-hold-tip') as HTMLSpanElement,
      },
      {
        onSetMasterVolume: (v) => callbacks.onSetMasterVolume(v),
        onSetBreakTimerMin: (mins) => callbacks.onSetBreakTimerMin(mins),
        onSetLittleExplorerMode: (enabled) => {
          this.setLittleExplorerMode(enabled);
          this.refreshHeroCtaCopy();
          callbacks.onSetLittleExplorerMode?.(enabled);
        },
        onClearSavedRoomScans: () => callbacks.onClearSavedRoomScans(),
        onClearAllPhotoRooms: () => callbacks.onClearAllPhotoRooms(),
        onResetAllDeviceData: () => callbacks.onResetAllDeviceData(),
        onOpenPhotoPlayroom: () => callbacks.onOpenPhotoPlayroom(),
        onOpenInstallApp: () => this.pwaModal.openOrTriggerInstall(),
        onOpenResetEgg: () => this.resetModal.open(this.latestRoster, this.activeSpeciesId),
        onUiPop: (pitchScale) => callbacks.onUiPop?.(pitchScale),
        onUiOpen: () => callbacks.onUiOpen?.(),
      },
    );

    this.bindEntryListeners();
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
      const activePet = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
      this.nickModal.open(this.activeSpeciesId, activePet?.nickname ?? null);
    });

    this.menuMuteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMuted(muted);
      if (!muted) callbacks.onUiPop?.(1.1);
    });

    this.kidSwitcherBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.06);
      this.kidTrayOpen = !this.kidTrayOpen;
      this.kidSwitcherTray.classList.toggle('hidden', !this.kidTrayOpen);
      this.kidSwitcherBtn.setAttribute('aria-expanded', this.kidTrayOpen ? 'true' : 'false');
    });

    this.editActiveKidBtn.addEventListener('click', () => {
      if (!this.latestProfiles) return;
      this.kidModal.open('edit', getActivePlayerProfile(this.latestProfiles));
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
              if (this.disposed) return;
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
              if (this.disposed) return;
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
          if (this.disposed) return;
          this.statusLine.textContent = `Could not start Room Scan AR: ${err instanceof Error ? err.message : String(err)}`;
          this.arBtn.disabled = false;
          this.scanRoomArBtn.disabled = false;
        }
      })();
    });

    // Entry Playdate Friends Picker
    this.playdateEntryBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.1);
      if (this.lastPlaydateHatchedCount < 2 || !callbacks.onTogglePlaydateMember) {
        this.playdateEntryBtn.disabled = true;
        void callbacks.onTogglePlaydate().finally(() => {
          if (this.disposed) return;
          this.playdateEntryBtn.disabled = false;
        });
        return;
      }
      this.setEntryFriendsTrayOpen(!this.entryFriendsTray.isOpen());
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
    if (this.isSwitchingSpecies || this.disposed) return;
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
      if (this.disposed) return;
      this.setActiveSpecies(sid);
      this.statusLine.textContent =
        this.friendlyStatusMessage || `${getSpeciesConfig(sid).displayName} is ready to play!`;
    } catch (err) {
      if (this.disposed) return;
      this.statusLine.textContent = `Could not switch dino: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      if (!this.disposed) {
        this.isSwitchingSpecies = false;
        for (const btn of this.entrySpeciesCards.values()) btn.disabled = false;
      }
    }
  }

  private setEntryFriendsTrayOpen(open: boolean): void {
    const isOpen = this.entryFriendsTray.setOpen(open);
    this.playdateEntryBtn.setAttribute('aria-expanded', String(isOpen));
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
    this.grownUpModal.setLittleExplorerMode(enabled);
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
    if (typeof prefs.littleExplorerMode === 'boolean') {
      this.setLittleExplorerMode(prefs.littleExplorerMode);
    }
    if (prefs.preferredPlayMode) {
      this.preferredPlayMode = prefs.preferredPlayMode;
    }
    this.grownUpModal.syncPrefs(prefs);
    this.refreshHeroCtaCopy();
  }

  public syncPwaInstallState(state: PwaInstallUiState): void {
    this.grownUpModal.syncPwaInstallButton(state);
    this.pwaModal.syncState(state);

    const showUpdateBanner = state.updateAvailable && !this.pwaUpdateDismissed;
    this.pwaUpdateBanner.classList.toggle('hidden', !showUpdateBanner);
    this.pwaUpdateRefreshBtn.disabled = state.updateApplying;
    this.pwaUpdateRefreshBtn.textContent = state.updateApplying ? '⏳ Updating…' : '🔄 Refresh';
    this.pwaUpdateDismissBtn.classList.toggle('hidden', state.updateApplying);
  }

  public syncPlayerProfiles(state: PlayerProfilesSave): void {
    this.latestProfiles = state;
    this.kidModal.syncProfiles(state);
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
        if (this.isSwitchingProfile || this.disposed) return;
        this.callbacks.onUiPop?.(1.06);
        if (kid.id === active.id) {
          this.kidModal.open('edit', kid);
          return;
        }
        this.isSwitchingProfile = true;
        void this.callbacks.onSelectProfile(kid.id).finally(() => {
          if (this.disposed) return;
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
        this.kidModal.open('create');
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
    this.grownUpModal.setResetEggEnabled(hatchedCount > 0);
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
    this.grownUpModal.syncSavedRoom(Boolean(scan));
    this.refreshScanBtnCopy();
    this.refreshHeroCtaCopy();
  }

  public syncSavedPhotoRoom(room: SavedPhotoRoom | null, totalCount = room ? 1 : 0): void {
    this.savedPhotoRoom = room;
    this.savedPhotoRoomCount = totalCount;
    this.grownUpModal.syncSavedPhotoRoomCount(totalCount);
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
      if (this.disposed) return;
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

    this.entryFriendsTray.sync({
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
    this.grownUpModal.cancelHold(true);
    this.kidTrayOpen = false;
    this.kidSwitcherTray.classList.add('hidden');
    this.kidSwitcherBtn.setAttribute('aria-expanded', 'false');
    this.setEntryFriendsTrayOpen(false);
    this.kidModal.close();
    this.nickModal.close();
    this.pwaModal.close();
    this.resetModal.close();
    this.grownUpModal.close();
    this.backdrop.classList.add('hidden');
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pwaModal.dispose();
    this.kidModal.dispose();
    this.nickModal.dispose();
    this.resetModal.dispose();
    this.grownUpModal.dispose();
    this.entryFriendsTray.dispose();
    for (const ro of this.resizeObservers) ro.disconnect();
    this.resizeObservers.length = 0;
    this.backdrop.remove();
  }
}
