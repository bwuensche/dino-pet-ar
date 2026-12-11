import {
  getBondProgress,
  isXylophoneUnlocked,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type PetProfile,
  type TrickId,
  type WearableId,
} from '../core/petState.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/species.ts';
import { isWearableSeasonallyAvailable } from '../core/seasons.ts';
import type { DesktopTool } from './entryOverlay.ts';

export interface TabletArHudCallbacks {
  onSelectSpecies: (speciesId: SpeciesId) => Promise<void>;
  onTogglePlaydate: () => Promise<boolean>;
  onTriggerPartyChorus: () => void;
  onPicnicScatter: () => void;
  onGatherPose: () => void;
  onSelectTool: (tool: DesktopTool) => void;
  onTriggerTrick: (trickId: TrickId) => void;
  onToggleWearable: (wearableId: WearableId) => void;
  onToggleScreenPerch: () => boolean;
  onClapRecall: () => void;
  onSpawnThermal: () => void;
  onSpawnHoops: () => void;
  onGroomPreen: () => void;
  onCommandTakeoff: () => void;
  onPlaySpar: () => void;
  onSpawnMelonBowling: () => void;
  onBrachioTablePeek: () => void;
  onBrachioNeckHug: () => void;
  onBrachioStompDance: () => void;
  onToggleNap: () => void;
  onHappyHop: () => void;
  onToggleTableHide: () => void;
  onToggleXylophone: () => void;
  onStartMoveNest: () => void;
  onConfirmPlaceNest: () => void;
  onFinishRoomScan: () => void;
  onToggleMute: () => boolean;
  onToggleRoomScan: () => boolean;
  onClearSavedRoom: () => void;
  onEditPhotoRoom?: () => void;
  onTogglePhotoBackdrop?: () => boolean;
  onSnapCameraPlayroom?: () => void;
  onCapturePhoto?: () => void;
  onResetEgg: () => void;
  onExitAr: () => void;
  onOpenStampCard: () => void;
}

interface ToolDef {
  id: DesktopTool;
  emoji: string;
  label: string;
  flyerOnly?: boolean;
  trikeOnly?: boolean;
  brachioOnly?: boolean;
  winterOnly?: boolean;
}

const TABLET_TOOLS: ToolDef[] = [
  { id: 'hand', emoji: '🤚', label: 'Pet' },
  { id: 'berry', emoji: '🫐', label: 'Berry' },
  { id: 'biscuit', emoji: '🦴', label: 'Biscuit' },
  { id: 'pepper', emoji: '🌶️', label: 'Spicy' },
  { id: 'ball', emoji: '⚾', label: 'Ball' },
  { id: 'firefly', emoji: '✨', label: 'Firefly' },
  { id: 'bubbles', emoji: '🫧', label: 'Bubbles' },
  { id: 'snowball', emoji: '❄️', label: 'Snow', winterOnly: true },
  { id: 'fish', emoji: '🐟', label: 'Fish', flyerOnly: true },
  { id: 'amber', emoji: '💎', label: 'Amber', flyerOnly: true },
  { id: 'fern', emoji: '🌿', label: 'Fern', trikeOnly: true },
  { id: 'melon', emoji: '🍈', label: 'Melon', trikeOnly: true },
  { id: 'leaf_branch', emoji: '🌿', label: 'Leaves', brachioOnly: true },
  { id: 'flower_ring', emoji: '🌸', label: 'Ring', brachioOnly: true },
];

const TRICK_EMOJI: Record<TrickId, string> = {
  trick_rawr: '🦁',
  trick_spin: '🌀',
  trick_highfive: '🙌',
  curious_tilt: '🤔',
  yawn_stretch: '🥱',
  happy_dance: '💃',
  shy_peek: '🙈',
  trick_serenade: '🎵',
};

const WEARABLE_EMOJI: Record<WearableId, string> = {
  santa_hat: '🎅',
  cozy_scarf: '🧣',
  explorer_hat: '🤠',
  bow_tie: '🎀',
  golden_crown: '👑',
  star_shades: '🕶️',
  superhero_cape: '🦸',
  wizard_hat: '🧙',
  aviator_goggles: '🥽',
};

/**
 * Kid-friendly, big-icon WebXR `dom-overlay` HUD for Android Tablet Handheld AR.
 *
 * Mounts a dedicated `#xr-dom-overlay` container that holds:
 * 1. `.tablet-touch-stage`: transparent full-screen touch surface catching world taps,
 *    finger petting drags, firefly glides, and upward flick throws.
 * 2. `.tablet-ar-hud`: floating top bar + collapsible bottom icon dock + Fun Drawer.
 *
 * Every UI button cancels `beforexrselect` and stops pointer propagation so tapping
 * controls never triggers 3D world interactions underneath.
 */
export class TabletArHud {
  /** Pass this element as `domOverlay: { root }` to `requestArSession()`. */
  public readonly overlayRoot: HTMLDivElement;
  /** Attach world touch/pointer gesture listeners to this full-screen transparent layer. */
  public readonly touchStage: HTMLDivElement;

  private readonly hudRoot: HTMLDivElement;
  private readonly hintPill: HTMLDivElement;
  private readonly scanBanner: HTMLDivElement;
  private readonly scanStatusText: HTMLDivElement;
  private readonly scanDoneBtn: HTMLButtonElement;
  private readonly placeBanner: HTMLDivElement;
  private readonly placePromptSpan: HTMLSpanElement;
  private readonly placeConfirmBtn: HTMLButtonElement;
  private readonly bottomArea: HTMLDivElement;
  private readonly dockWrap: HTMLDivElement;
  private readonly dockToggleBtn: HTMLButtonElement;
  private readonly funDrawer: HTMLDivElement;
  private readonly funToggleBtn: HTMLButtonElement;
  private readonly aerialRow: HTMLDivElement;
  private readonly trikeRow: HTMLDivElement;
  private readonly brachioRow: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly moveNestBtn: HTMLButtonElement;
  private readonly perchBtn: HTMLButtonElement;
  private readonly tableHideBtn: HTMLButtonElement;
  private readonly xylophoneBtn: HTMLButtonElement;
  private readonly scanBtn: HTMLButtonElement;
  private readonly clearRoomBtn: HTMLButtonElement;
  private readonly editPhotoRoomBtn: HTMLButtonElement;
  private readonly togglePhotoBgBtn: HTMLButtonElement;
  private readonly snapPlayroomBtn: HTMLButtonElement;
  private readonly snapPhotoBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly playdateBtn: HTMLButtonElement;
  private readonly playdateRow: HTMLDivElement;
  private readonly partyBtn: HTMLButtonElement;
  private readonly picnicBtn: HTMLButtonElement;
  private readonly gatherBtn: HTMLButtonElement;
  private readonly bondBadge: HTMLButtonElement;
  private readonly bondBadgeLabel: HTMLSpanElement;
  private readonly bondBarFill: HTMLDivElement;
  private readonly bondToast: HTMLDivElement;
  private toastTimer: number | null = null;
  private bondPulseTimer: number | null = null;

  private readonly speciesButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly toolButtons = new Map<DesktopTool, HTMLButtonElement>();
  private readonly trickButtons = new Map<TrickId, HTMLButtonElement>();
  private readonly wearableButtons = new Map<WearableId, HTMLButtonElement>();

  private activeTool: DesktopTool = 'hand';
  private activeSpeciesId: SpeciesId = 'rex_baby';
  private winterSeasonActive = false;
  private isSwitchingSpecies = false;
  private drawerOpen = false;
  private dockCollapsed = false;
  private resetConfirmTimer: number | null = null;
  private resetArmed = false;
  private lastPlacementActive: boolean | null = null;
  private lastReticleLocked: boolean | null = null;
  private lastPlacementVariant:
    | 'place'
    | 'lock_floor_for_scan'
    | 'align_saved_room'
    | 'place_photo_nest'
    | null = null;
  private lastScanPhaseActive: boolean | null = null;
  private lastScanStatusText = '';
  private lastHintText = '';
  private lastUnlocksKey = '';
  private lastPlaydateKey = '';
  private showRoomScanControls = true;
  private hasSavedRoom = false;

  constructor(container: HTMLElement, initialSpeciesId: SpeciesId, callbacks: TabletArHudCallbacks) {
    this.activeSpeciesId = initialSpeciesId;

    this.overlayRoot = document.createElement('div');
    this.overlayRoot.id = 'xr-dom-overlay';
    this.overlayRoot.className = 'xr-dom-overlay hidden';

    // Full-screen transparent touch layer underneath buttons for petting, flick-throws, firefly & floor taps
    this.touchStage = document.createElement('div');
    this.touchStage.className = 'tablet-touch-stage';
    this.overlayRoot.appendChild(this.touchStage);

    this.hudRoot = document.createElement('div');
    this.hudRoot.className = 'tablet-ar-hud';

    const speciesHtml = ALL_SPECIES_IDS.map((sid) => {
      const cfg = getSpeciesConfig(sid);
      const emoji =
        sid === 'ptero_mini' ? '🦅' : sid === 'trike_baby' ? '🦕' : sid === 'brachio_baby' ? '🦒' : '🦖';
      const label =
        sid === 'ptero_mini'
          ? 'Ptero'
          : sid === 'trike_baby'
            ? 'Trike'
            : sid === 'brachio_baby'
              ? 'Brachio'
              : 'T-Rex';
      return `<button type="button" class="tab-species-btn${sid === initialSpeciesId ? ' active' : ''}" data-tab-species="${sid}" aria-label="${cfg.shortName}"><span class="tab-emoji">${emoji}</span><span class="tab-label">${label}</span></button>`;
    }).join('');

    const toolsHtml = TABLET_TOOLS.map(
      (t) =>
        `<button type="button" class="tab-tool-btn${t.id === 'hand' ? ' active' : ''}${t.flyerOnly || t.trikeOnly || t.brachioOnly || t.winterOnly ? ' hidden' : ''}" data-tab-tool="${t.id}" aria-label="${t.label}"><span class="tab-tool-emoji">${t.emoji}</span><span class="tab-tool-label">${t.label}</span></button>`,
    ).join('');

    const tricksHtml = TRICK_CATALOG.map(
      (t) =>
        `<button type="button" class="tab-chip-btn" data-tab-trick="${t.id}"><span class="tab-chip-emoji">${TRICK_EMOJI[t.id]}</span><span>${t.label}</span></button>`,
    ).join('');

    const wearablesHtml = WEARABLE_CATALOG.map(
      (w) =>
        `<button type="button" class="tab-chip-btn" data-tab-wearable="${w.id}"><span class="tab-chip-emoji">${WEARABLE_EMOJI[w.id]}</span><span>${w.label}</span></button>`,
    ).join('');

    this.hudRoot.innerHTML = `
      <div class="tab-top-bar">
        <div class="tab-top-left">
          <div class="tab-species-group">
            ${speciesHtml}
            <button type="button" class="tab-species-btn tab-playdate-btn" id="tab-playdate-btn" aria-label="Playdate Mode">
              <span class="tab-emoji">🐾</span>
              <span class="tab-label">All</span>
            </button>
          </div>
          <button type="button" class="tab-bond-badge" id="tab-bond-badge" aria-label="Open Dino Stamp Card">
            <span class="tab-bond-label" id="tab-bond-label">💛 Lv 1</span>
            <span class="tab-bond-bar"><span class="tab-bond-bar-fill" id="tab-bond-bar-fill"></span></span>
          </button>
        </div>
        <div class="tab-hint-pill" id="tab-hint-pill">🎯 Point at floor &amp; tap to place egg!</div>
        <div class="tab-top-right">
          <button type="button" class="tab-icon-btn" id="tab-move-nest" title="Move Nest" aria-label="Move Nest">📍</button>
          <button type="button" class="tab-icon-btn" id="tab-mute" title="Sound" aria-label="Toggle Sound">🔊</button>
          <button type="button" class="tab-icon-btn tab-exit-btn" id="tab-exit" title="Exit AR" aria-label="Exit AR">✖️</button>
        </div>
      </div>

      <div class="tab-bond-toast hidden" id="tab-bond-toast"></div>

      <div class="tab-scan-banner hidden" id="tab-scan-banner">
        <div class="tab-scan-title">🔍 Step 2/2: Scan Your Room</div>
        <div class="tab-scan-sub" id="tab-scan-status">Slowly pan around couches, tables &amp; walls…</div>
        <button type="button" class="tab-place-btn" id="tab-scan-done">✅ Done Scanning &amp; Save Room</button>
      </div>

      <div class="tab-place-banner hidden" id="tab-place-banner">
        <span id="tab-place-prompt">🎯 Aim at a flat floor spot, then tap the floor or here:</span>
        <button type="button" class="tab-place-btn" id="tab-place-confirm">📍 Place Nest Here</button>
      </div>

      <div class="tab-bottom-area" id="tab-bottom-area">
        <div class="tab-fun-drawer hidden" id="tab-fun-drawer">
          <div class="tab-drawer-section hidden" id="tab-playdate-row">
            <div class="tab-drawer-title">🐾 Playdate Party</div>
            <div class="tab-drawer-grid">
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-picnic"><span>🧺</span><span>Picnic Snacks</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-gather"><span>📸</span><span>Gather Pose</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-party"><span>🎉</span><span>Party Dance</span></button>
            </div>
          </div>

          <div class="tab-drawer-section hidden" id="tab-aerial-row">
            <div class="tab-drawer-title">🦅 Sky &amp; Flight</div>
            <div class="tab-drawer-grid">
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-perch"><span>🖐️</span><span>Perch Close</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-clap"><span>👏</span><span>Call Back</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-thermal"><span>🌪️</span><span>Wind Spiral</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-hoops"><span>⭕</span><span>Sky Hoops</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-groom"><span>🪶</span><span>Groom Crest</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-fly"><span>🪽</span><span>Take Off</span></button>
            </div>
          </div>

          <div class="tab-drawer-section hidden" id="tab-trike-row">
            <div class="tab-drawer-title">🦕 Triceratops Play</div>
            <div class="tab-drawer-grid">
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-spar"><span>🛡️</span><span>Play-Spar</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-melon"><span>🎳</span><span>Melon Bowl</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-frill"><span>✨</span><span>Scratch Frill</span></button>
            </div>
          </div>

          <div class="tab-drawer-section hidden" id="tab-brachio-row">
            <div class="tab-drawer-title">🦒 Brachiosaurus Play</div>
            <div class="tab-drawer-grid">
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-brachio-peek"><span>👀</span><span>Peek Table</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-brachio-hug"><span>🤗</span><span>Neck Hug</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-brachio-stomp"><span>🥁</span><span>Stomp Dance</span></button>
              <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-brachio-groom"><span>✨</span><span>Rub Neck</span></button>
            </div>
          </div>

          <div class="tab-drawer-section">
            <div class="tab-drawer-title">🎭 Tricks &amp; Play</div>
            <div class="tab-drawer-grid">
              <button type="button" class="tab-chip-btn" id="tab-act-hop"><span>🦘</span><span>Happy Hop</span></button>
              <button type="button" class="tab-chip-btn" id="tab-act-nap"><span>😴</span><span>Cozy Nap</span></button>
              <button type="button" class="tab-chip-btn" id="tab-act-hide"><span>🙈</span><span>Table Hide</span></button>
              <button type="button" class="tab-chip-btn" id="tab-act-xylo"><span>🎹</span><span>Xylophone</span></button>
              ${tricksHtml}
            </div>
          </div>

          <div class="tab-drawer-section">
            <div class="tab-drawer-title">👑 Dress-Up &amp; Room</div>
            <div class="tab-drawer-grid">
              ${wearablesHtml}
              <button type="button" class="tab-chip-btn" id="tab-act-scan"><span>🔍</span><span>Room Scan: Off</span></button>
              <button type="button" class="tab-chip-btn hidden" id="tab-act-photo-room"><span>🖼️</span><span>Edit Room Photo</span></button>
              <button type="button" class="tab-chip-btn hidden" id="tab-act-photo-toggle"><span>🏠</span><span>3D Mock Room</span></button>
              <button type="button" class="tab-chip-btn hidden" id="tab-act-snap-playroom"><span>📸</span><span>Snap Playroom</span></button>
              <button type="button" class="tab-chip-btn hidden" id="tab-act-snap-photo"><span>📷</span><span>Save Photo</span></button>
              <button type="button" class="tab-chip-btn hidden" id="tab-act-clear-room"><span>🗑️</span><span>Clear Saved Room</span></button>
              <button type="button" class="tab-chip-btn tab-chip-danger" id="tab-act-reset"><span>🥚</span><span>New Egg</span></button>
            </div>
          </div>
        </div>

        <div class="tab-dock-row">
          <div class="tab-dock" id="tab-dock">
            ${toolsHtml}
            <button type="button" class="tab-tool-btn tab-fun-btn" id="tab-fun-toggle" aria-label="Tricks and Hats">
              <span class="tab-tool-emoji">🎭</span>
              <span class="tab-tool-label">Fun</span>
            </button>
          </div>
          <button type="button" class="tab-collapse-btn" id="tab-dock-toggle" title="Show/Hide Toys" aria-label="Toggle Dock">🐾</button>
        </div>
      </div>
    `;

    this.overlayRoot.appendChild(this.hudRoot);
    container.appendChild(this.overlayRoot);

    this.hintPill = this.hudRoot.querySelector('#tab-hint-pill') as HTMLDivElement;
    this.scanBanner = this.hudRoot.querySelector('#tab-scan-banner') as HTMLDivElement;
    this.scanStatusText = this.hudRoot.querySelector('#tab-scan-status') as HTMLDivElement;
    this.scanDoneBtn = this.hudRoot.querySelector('#tab-scan-done') as HTMLButtonElement;
    this.placeBanner = this.hudRoot.querySelector('#tab-place-banner') as HTMLDivElement;
    this.placePromptSpan = this.hudRoot.querySelector('#tab-place-prompt') as HTMLSpanElement;
    this.placeConfirmBtn = this.hudRoot.querySelector('#tab-place-confirm') as HTMLButtonElement;
    this.bottomArea = this.hudRoot.querySelector('#tab-bottom-area') as HTMLDivElement;
    this.dockWrap = this.hudRoot.querySelector('#tab-dock') as HTMLDivElement;
    this.dockToggleBtn = this.hudRoot.querySelector('#tab-dock-toggle') as HTMLButtonElement;
    this.funDrawer = this.hudRoot.querySelector('#tab-fun-drawer') as HTMLDivElement;
    this.funToggleBtn = this.hudRoot.querySelector('#tab-fun-toggle') as HTMLButtonElement;
    this.aerialRow = this.hudRoot.querySelector('#tab-aerial-row') as HTMLDivElement;
    this.trikeRow = this.hudRoot.querySelector('#tab-trike-row') as HTMLDivElement;
    this.brachioRow = this.hudRoot.querySelector('#tab-brachio-row') as HTMLDivElement;
    this.muteBtn = this.hudRoot.querySelector('#tab-mute') as HTMLButtonElement;
    this.moveNestBtn = this.hudRoot.querySelector('#tab-move-nest') as HTMLButtonElement;
    this.perchBtn = this.hudRoot.querySelector('#tab-act-perch') as HTMLButtonElement;
    this.tableHideBtn = this.hudRoot.querySelector('#tab-act-hide') as HTMLButtonElement;
    this.xylophoneBtn = this.hudRoot.querySelector('#tab-act-xylo') as HTMLButtonElement;
    this.playdateBtn = this.hudRoot.querySelector('#tab-playdate-btn') as HTMLButtonElement;
    this.playdateRow = this.hudRoot.querySelector('#tab-playdate-row') as HTMLDivElement;
    this.partyBtn = this.hudRoot.querySelector('#tab-act-party') as HTMLButtonElement;
    this.picnicBtn = this.hudRoot.querySelector('#tab-act-picnic') as HTMLButtonElement;
    this.gatherBtn = this.hudRoot.querySelector('#tab-act-gather') as HTMLButtonElement;
    this.scanBtn = this.hudRoot.querySelector('#tab-act-scan') as HTMLButtonElement;
    this.editPhotoRoomBtn = this.hudRoot.querySelector('#tab-act-photo-room') as HTMLButtonElement;
    this.togglePhotoBgBtn = this.hudRoot.querySelector('#tab-act-photo-toggle') as HTMLButtonElement;
    this.snapPlayroomBtn = this.hudRoot.querySelector('#tab-act-snap-playroom') as HTMLButtonElement;
    this.snapPhotoBtn = this.hudRoot.querySelector('#tab-act-snap-photo') as HTMLButtonElement;
    this.clearRoomBtn = this.hudRoot.querySelector('#tab-act-clear-room') as HTMLButtonElement;
    this.resetBtn = this.hudRoot.querySelector('#tab-act-reset') as HTMLButtonElement;
    this.bondBadge = this.hudRoot.querySelector('#tab-bond-badge') as HTMLButtonElement;
    this.bondBadgeLabel = this.hudRoot.querySelector('#tab-bond-label') as HTMLSpanElement;
    this.bondBarFill = this.hudRoot.querySelector('#tab-bond-bar-fill') as HTMLDivElement;
    this.bondToast = this.hudRoot.querySelector('#tab-bond-toast') as HTMLDivElement;
    this.bondBadge.addEventListener('click', () => {
      callbacks.onOpenStampCard();
    });

    // Prevent ANY touch on HUD bars/buttons from leaking into WebXR select or touchStage!
    for (const el of this.hudRoot.querySelectorAll<HTMLElement>(
      'button, .tab-top-bar, .tab-scan-banner, .tab-place-banner, .tab-fun-drawer, .tab-dock',
    )) {
      el.addEventListener('beforexrselect', (ev) => {
        ev.preventDefault();
      });
      el.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
      });
    }

    // Species switcher
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-species]')) {
      const sid = btn.dataset.tabSpecies as SpeciesId;
      this.speciesButtons.set(sid, btn);
      btn.addEventListener('click', () => {
        if (this.isSwitchingSpecies || sid === this.activeSpeciesId) return;
        this.isSwitchingSpecies = true;
        for (const b of this.speciesButtons.values()) b.disabled = true;
        this.setHint(`✨ Loading ${getSpeciesConfig(sid).shortName}…`);
        void callbacks
          .onSelectSpecies(sid)
          .then(() => {
            this.setActiveSpecies(sid);
          })
          .finally(() => {
            this.isSwitchingSpecies = false;
            for (const b of this.speciesButtons.values()) b.disabled = false;
          });
      });
    }

    // Bottom tool dock
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-tool]')) {
      const tool = btn.dataset.tabTool as DesktopTool;
      this.toolButtons.set(tool, btn);
      btn.addEventListener('click', () => {
        this.setDrawerOpen(false);
        this.setActiveTool(tool);
        callbacks.onSelectTool(tool);
      });
    }

    // Tricks
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-trick]')) {
      const trickId = btn.dataset.tabTrick as TrickId;
      this.trickButtons.set(trickId, btn);
      btn.addEventListener('click', () => {
        callbacks.onTriggerTrick(trickId);
        this.setDrawerOpen(false);
      });
    }

    // Wearables
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-wearable]')) {
      const wearableId = btn.dataset.tabWearable as WearableId;
      this.wearableButtons.set(wearableId, btn);
      btn.addEventListener('click', () => {
        callbacks.onToggleWearable(wearableId);
      });
    }

    this.funToggleBtn.addEventListener('click', () => {
      this.setDrawerOpen(!this.drawerOpen);
    });

    this.playdateBtn.addEventListener('click', () => {
      this.playdateBtn.disabled = true;
      void callbacks.onTogglePlaydate().finally(() => {
        this.playdateBtn.disabled = false;
      });
    });

    this.partyBtn.addEventListener('click', () => {
      callbacks.onTriggerPartyChorus();
      this.setDrawerOpen(false);
    });

    this.picnicBtn.addEventListener('click', () => {
      callbacks.onPicnicScatter();
      this.setDrawerOpen(false);
    });

    this.gatherBtn.addEventListener('click', () => {
      callbacks.onGatherPose();
      this.setDrawerOpen(false);
    });

    this.dockToggleBtn.addEventListener('click', () => {
      this.dockCollapsed = !this.dockCollapsed;
      if (this.dockCollapsed) this.setDrawerOpen(false);
      this.dockWrap.classList.toggle('collapsed', this.dockCollapsed);
      this.dockToggleBtn.classList.toggle('active', this.dockCollapsed);
    });

    this.moveNestBtn.addEventListener('click', () => {
      this.setDrawerOpen(false);
      callbacks.onStartMoveNest();
    });

    this.placeConfirmBtn.addEventListener('click', () => {
      callbacks.onConfirmPlaceNest();
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMuted(muted);
    });

    (this.hudRoot.querySelector('#tab-exit') as HTMLButtonElement).addEventListener('click', () => {
      this.setDrawerOpen(false);
      callbacks.onExitAr();
    });

    this.perchBtn.addEventListener('click', () => {
      const active = callbacks.onToggleScreenPerch();
      this.setScreenPerchActive(active);
      this.setDrawerOpen(false);
    });

    (this.hudRoot.querySelector('#tab-act-clap') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onClapRecall();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-thermal') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onSpawnThermal();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-hoops') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onSpawnHoops();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-groom') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onGroomPreen();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-fly') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onCommandTakeoff();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-spar') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onPlaySpar();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-melon') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onSpawnMelonBowling();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-frill') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onGroomPreen();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-brachio-peek') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        callbacks.onBrachioTablePeek();
        this.setDrawerOpen(false);
      },
    );
    (this.hudRoot.querySelector('#tab-act-brachio-hug') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        callbacks.onBrachioNeckHug();
        this.setDrawerOpen(false);
      },
    );
    (this.hudRoot.querySelector('#tab-act-brachio-stomp') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        callbacks.onBrachioStompDance();
        this.setDrawerOpen(false);
      },
    );
    (this.hudRoot.querySelector('#tab-act-brachio-groom') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        callbacks.onGroomPreen();
        this.setDrawerOpen(false);
      },
    );
    (this.hudRoot.querySelector('#tab-act-hop') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onHappyHop();
      this.setDrawerOpen(false);
    });
    (this.hudRoot.querySelector('#tab-act-nap') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onToggleNap();
      this.setDrawerOpen(false);
    });
    this.tableHideBtn.addEventListener('click', () => {
      callbacks.onToggleTableHide();
      this.setDrawerOpen(false);
    });
    this.xylophoneBtn.addEventListener('click', () => {
      callbacks.onToggleXylophone();
      this.setDrawerOpen(false);
    });

    this.scanDoneBtn.addEventListener('click', () => {
      callbacks.onFinishRoomScan();
    });

    this.scanBtn.addEventListener('click', () => {
      const enabled = callbacks.onToggleRoomScan();
      this.setRoomScanActive(enabled);
    });

    this.editPhotoRoomBtn.addEventListener('click', () => {
      this.setDrawerOpen(false);
      callbacks.onEditPhotoRoom?.();
    });

    this.togglePhotoBgBtn.addEventListener('click', () => {
      this.setDrawerOpen(false);
      callbacks.onTogglePhotoBackdrop?.();
    });

    this.snapPlayroomBtn.addEventListener('click', () => {
      this.setDrawerOpen(false);
      callbacks.onSnapCameraPlayroom?.();
    });

    this.snapPhotoBtn.addEventListener('click', () => {
      this.setDrawerOpen(false);
      callbacks.onCapturePhoto?.();
    });

    this.clearRoomBtn.addEventListener('click', () => {
      callbacks.onClearSavedRoom();
      this.setHasSavedRoom(false);
      this.setDrawerOpen(false);
    });

    // Two-tap guard on New Egg so young kids don't accidentally wipe their hatched buddy!
    this.resetBtn.addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.resetBtn.innerHTML = '<span>⚠️</span><span>Confirm Reset</span>';
        this.resetBtn.classList.add('armed');
        if (this.resetConfirmTimer !== null) window.clearTimeout(this.resetConfirmTimer);
        this.resetConfirmTimer = window.setTimeout(() => {
          this.disarmReset();
        }, 4500);
        return;
      }
      this.disarmReset();
      this.setDrawerOpen(false);
      callbacks.onResetEgg();
    });

    this.setActiveSpecies(initialSpeciesId);
  }

  private disarmReset(): void {
    this.resetArmed = false;
    this.resetBtn.innerHTML = '<span>🥚</span><span>New Egg</span>';
    this.resetBtn.classList.remove('armed');
    if (this.resetConfirmTimer !== null) {
      window.clearTimeout(this.resetConfirmTimer);
      this.resetConfirmTimer = null;
    }
  }

  public show(visible: boolean): void {
    this.overlayRoot.classList.toggle('hidden', !visible);
    if (!visible) {
      this.setDrawerOpen(false);
      this.setRoomScanPhase(false);
      this.disarmReset();
    }
  }

  public setDrawerOpen(open: boolean): void {
    this.drawerOpen = open;
    this.funDrawer.classList.toggle('hidden', !open);
    this.funToggleBtn.classList.toggle('active', open);
    if (!open) this.disarmReset();
  }

  public setRoomScanPhase(active: boolean, statusText?: string): void {
    if (this.lastScanPhaseActive !== active) {
      this.lastScanPhaseActive = active;
      this.scanBanner.classList.toggle('hidden', !active);
      this.bottomArea.classList.toggle('hidden', active);
      if (active) {
        this.setDrawerOpen(false);
        this.lastPlacementActive = false;
        this.placeBanner.classList.add('hidden');
      }
    }
    if (statusText !== undefined && this.lastScanStatusText !== statusText) {
      this.lastScanStatusText = statusText;
      this.scanStatusText.textContent = statusText;
    }
  }

  public setPlacementMode(
    active: boolean,
    reticleLocked: boolean,
    variant: 'place' | 'lock_floor_for_scan' | 'align_saved_room' | 'place_photo_nest' = 'place',
  ): void {
    if (
      this.lastPlacementActive === active &&
      this.lastReticleLocked === reticleLocked &&
      this.lastPlacementVariant === variant
    ) {
      return;
    }
    this.lastPlacementActive = active;
    this.lastReticleLocked = reticleLocked;
    this.lastPlacementVariant = variant;
    this.placeBanner.classList.toggle('hidden', !active);
    this.moveNestBtn.classList.toggle('active', active);
    if (!this.lastScanPhaseActive) {
      this.bottomArea.classList.toggle('hidden', active && variant === 'lock_floor_for_scan');
    }

    let nextPrompt = '🎯 Aim at a flat floor spot, then tap the floor or here:';
    let nextLabel = reticleLocked ? '📍 Place Nest Here!' : '📍 Place In Front';
    if (variant === 'lock_floor_for_scan') {
      nextPrompt = '🎯 Step 1/2: Aim at the floor & tap to lock exact floor height!';
      nextLabel = reticleLocked ? '📍 Lock Floor & Start Scan!' : '📍 Start Scan Here';
    } else if (variant === 'align_saved_room') {
      nextPrompt = '💾 Line up the glowing room outline with your furniture, then tap:';
      nextLabel = reticleLocked ? '📍 Align & Place Nest!' : '📍 Place & Load Room';
    } else if (variant === 'place_photo_nest') {
      nextPrompt = '📍 Tap any spot on your room floor to move the Cozy Nest!';
      nextLabel = '✅ Keep Here';
    }
    if (this.placePromptSpan.textContent !== nextPrompt) {
      this.placePromptSpan.textContent = nextPrompt;
    }
    if (this.placeConfirmBtn.textContent !== nextLabel) {
      this.placeConfirmBtn.textContent = nextLabel;
    }
  }

  public setActiveSpecies(speciesId: SpeciesId): void {
    this.activeSpeciesId = speciesId;
    const cfg = getSpeciesConfig(speciesId);
    const isFlyer = cfg.locomotionMode === 'flying';
    const isTrike = speciesId === 'trike_baby';
    const isBrachio = speciesId === 'brachio_baby';

    for (const [sid, btn] of this.speciesButtons.entries()) {
      btn.classList.toggle('active', sid === speciesId);
    }

    this.aerialRow.classList.toggle('hidden', !isFlyer);
    this.trikeRow.classList.toggle('hidden', !isTrike);
    this.brachioRow.classList.toggle('hidden', !isBrachio);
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
  }

  public setWinterMode(active: boolean): void {
    this.winterSeasonActive = active;
    this.lastUnlocksKey = '';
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

  public setActiveTool(tool: DesktopTool): void {
    this.activeTool = tool;
    for (const [id, btn] of this.toolButtons.entries()) {
      btn.classList.toggle('active', id === tool);
    }
  }

  public getActiveTool(): DesktopTool {
    return this.activeTool;
  }

  public setScreenPerchActive(active: boolean): void {
    this.perchBtn.classList.toggle('active', active);
    this.perchBtn.innerHTML = active
      ? '<span>🪽</span><span>Release Perch</span>'
      : '<span>🖐️</span><span>Perch Close</span>';
  }

  public setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
  }

  public setRoomScanActive(enabled: boolean): void {
    this.scanBtn.classList.toggle('active', enabled);
    this.scanBtn.innerHTML = enabled
      ? '<span>🔍</span><span>Room Scan: On</span>'
      : '<span>🔍</span><span>Room Scan: Off</span>';
  }

  public syncPlaydateState(active: boolean, hatchedCount: number): void {
    const key = `${active ? 1 : 0}:${hatchedCount}`;
    if (this.lastPlaydateKey === key) return;
    this.lastPlaydateKey = key;
    this.playdateBtn.classList.toggle('active', active);
    this.playdateBtn.classList.toggle('locked', hatchedCount < 2);
    this.playdateRow.classList.toggle('hidden', !active);
  }

  public setHasSavedRoom(saved: boolean): void {
    this.hasSavedRoom = saved;
    this.clearRoomBtn.classList.toggle('hidden', !saved || !this.showRoomScanControls);
  }

  /**
   * Adapts top-bar / Fun Drawer controls cleanly across Android WebXR AR,
   * iPhone/iPad Camera AR, and Touch 3D Living Room modes.
   */
  public setModeConfig(opts: {
    showMoveNest: boolean;
    showRoomScan: boolean;
    showEditPhotoRoom?: boolean;
    showTogglePhotoBg?: boolean;
    photoBgActive?: boolean;
    showSnapPlayroom?: boolean;
    showSavePhoto?: boolean;
  }): void {
    this.showRoomScanControls = opts.showRoomScan;
    this.moveNestBtn.classList.toggle('hidden', !opts.showMoveNest);
    this.scanBtn.classList.toggle('hidden', !opts.showRoomScan);
    this.editPhotoRoomBtn.classList.toggle('hidden', !opts.showEditPhotoRoom);
    this.togglePhotoBgBtn.classList.toggle('hidden', !opts.showTogglePhotoBg);
    this.snapPlayroomBtn.classList.toggle('hidden', !opts.showSnapPlayroom);
    if (opts.showTogglePhotoBg) {
      this.togglePhotoBgBtn.classList.toggle('active', Boolean(opts.photoBgActive));
      this.togglePhotoBgBtn.innerHTML = opts.photoBgActive
        ? '<span>🏠</span><span>3D Mock Room</span>'
        : '<span>🖼️</span><span>Room Photo</span>';
    }
    this.snapPhotoBtn.classList.toggle('hidden', !opts.showSavePhoto);
    this.clearRoomBtn.classList.toggle('hidden', !this.hasSavedRoom || !opts.showRoomScan);
  }

  public setHint(text: string): void {
    if (this.lastHintText === text) return;
    this.lastHintText = text;
    this.hintPill.textContent = text;
  }

  public pulseBondBar(): void {
    this.bondBadge.classList.remove('bond-pulse');
    void this.bondBadge.offsetWidth;
    this.bondBadge.classList.add('bond-pulse');
    if (this.bondPulseTimer !== null) window.clearTimeout(this.bondPulseTimer);
    this.bondPulseTimer = window.setTimeout(() => {
      this.bondBadge.classList.remove('bond-pulse');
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
    const progress = getBondProgress(profile);
    const pct = Math.round(progress.progress01 * 100);
    const stampsCount = profile.bondV3?.stampsToday?.length ?? 0;
    const hasPendingMs = Boolean(progress.pendingMilestone);
    const key = `${profile.hatched}:${profile.bondLevel}:${pct}:${progress.keepsakeTier}:${stampsCount}:${hasPendingMs}:${profile.equippedHat ?? ''}:${profile.equippedNeck ?? ''}:${profile.equippedFace ?? ''}:${profile.unlockedTricks.join(',')}:${profile.unlockedWearables.join(',')}`;
    if (this.lastUnlocksKey === key) return;
    this.lastUnlocksKey = key;
    // Avoid showing a live "★2/5" unfinished-quota fraction on the child play badge;
    // show a warm non-numerical sparkle glow while keeping the 5 illustrated medallions in the Stamp Card & Nest.
    this.bondBadgeLabel.textContent = !profile.hatched
      ? '🥚 Egg'
      : hasPendingMs
        ? `✨ Lv ${profile.bondLevel} • ${progress.pendingMilestone!.emoji}`
        : progress.isMaxLevel && progress.keepsakeTier > 0
          ? `🌟 Lv ${profile.bondLevel} • ✦${progress.keepsakeTier}`
          : stampsCount > 0
            ? `${profile.bondLevel >= 6 ? '🌟' : '💛'} Lv ${profile.bondLevel} • ✨`
            : `${profile.bondLevel >= 6 ? '🌟' : '💛'} Lv ${profile.bondLevel}`;
    this.bondBarFill.style.width = `${profile.hatched ? pct : 0}%`;
    this.bondBadge.classList.toggle('is-max', profile.hatched && progress.isMaxLevel);
    this.bondBadge.classList.toggle('milestone-ready', profile.hatched && hasPendingMs);

    const xyloUnlocked = profile.hatched && isXylophoneUnlocked(profile.bondLevel);
    const xyloNearUnlock = profile.bondLevel >= 7;
    this.xylophoneBtn.disabled = !xyloUnlocked;
    this.xylophoneBtn.innerHTML = xyloUnlocked
      ? '<span class="tab-chip-emoji">🎹</span><span>Xylophone</span>'
      : xyloNearUnlock
        ? '<span class="tab-chip-emoji">🎁</span><span>Soon · Lv 8</span>'
        : '<span class="tab-chip-emoji">✨</span><span>Surprise</span>';

    for (const meta of TRICK_CATALOG) {
      const btn = this.trickButtons.get(meta.id);
      if (!btn) continue;
      const unlocked = profile.hatched && profile.unlockedTricks.includes(meta.id);
      const nearUnlock = meta.unlockLevel <= profile.bondLevel + 1;
      btn.disabled = !unlocked;
      btn.innerHTML = unlocked
        ? `<span class="tab-chip-emoji">${TRICK_EMOJI[meta.id]}</span><span>${meta.label}</span>`
        : nearUnlock
          ? `<span class="tab-chip-emoji">🎁</span><span>Lv ${meta.unlockLevel}</span>`
          : `<span class="tab-chip-emoji">✨</span><span>Surprise</span>`;
    }

    for (const meta of WEARABLE_CATALOG) {
      const btn = this.wearableButtons.get(meta.id);
      if (!btn) continue;
      const available = isWearableSeasonallyAvailable(meta.id, this.winterSeasonActive);
      btn.classList.toggle('hidden', !available);
      if (!available) continue;
      const unlocked = profile.hatched && profile.unlockedWearables.includes(meta.id);
      const nearUnlock = meta.unlockLevel <= profile.bondLevel + 1;
      const equipped =
        profile.equippedHat === meta.id ||
        profile.equippedNeck === meta.id ||
        profile.equippedFace === meta.id;
      btn.disabled = !unlocked;
      btn.classList.toggle('equipped', equipped);
      btn.innerHTML = unlocked
        ? `<span class="tab-chip-emoji">${WEARABLE_EMOJI[meta.id]}</span><span>${meta.label}</span>`
        : nearUnlock
          ? `<span class="tab-chip-emoji">🎁</span><span>Lv ${meta.unlockLevel}</span>`
          : `<span class="tab-chip-emoji">✨</span><span>Surprise</span>`;
    }
  }
}
