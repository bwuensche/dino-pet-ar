import {
  COSTUME_SETS,
  getBondProgress,
  isCostumeSetEquipped,
  isWearableAvailableForSpecies,
  isXylophoneUnlocked,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type CostumeSetId,
  type PetProfile,
  type TrickId,
  type WearableId,
  type WearableSlot,
} from '../core/petState.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/species.ts';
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
  WEARABLE_SLOT_ORDER,
  type DesireActionTarget,
  type DockBeaconTarget,
  type FunDrawerTab,
  type HintDisplayOptions,
  type KidToolId,
  type PortraitMicroBadge,
  type ToyDockSlotId,
} from '../core/kidMenu.ts';

export interface CelebrationToastOptions {
  tone?: 'celebration' | 'info' | 'action';
  /** Short icon/emoji-only badge shown in Little Explorer (3–6) zero-reading mode. */
  iconText?: string;
  /** Optional tappable CTA button right inside the celebration banner (e.g. "👑 Try On!"). */
  actionLabel?: string;
  onAction?: () => void;
}
import {
  getActionIconHtml,
  getCostumeSetIconHtml,
  getToolIconHtml,
  getTrickIconHtml,
  getWearableIconHtml,
  getWearableSlotMeta,
} from './itemIcons.ts';
import type { DesktopTool } from './entryOverlay.ts';

export interface TabletArHudCallbacks {
  onSelectSpecies: (speciesId: SpeciesId) => Promise<void>;
  onTogglePlaydate: () => Promise<boolean>;
  onTogglePlaydateMember?: (speciesId: SpeciesId) => Promise<void>;
  onInviteAllPlaydate?: () => Promise<void>;
  onSoloPlaydate?: () => Promise<void>;
  onTriggerPartyChorus: () => void;
  onTriggerBandJam?: () => void;
  onPicnicScatter: () => void;
  onGatherPose: () => void;
  onSelectTool: (tool: DesktopTool) => void;
  onTriggerTrick: (trickId: TrickId) => void;
  onToggleWearable: (wearableId: WearableId) => void;
  onToggleCostumeSet: (setId: CostumeSetId) => void;
  onClearWearables: () => void;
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
  onToggleCouchHop?: () => void;
  onHighRoost?: () => void;
  onWallCling?: () => void;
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
  onCycleTimeOfDay?: () => void;
  onSnapCameraPlayroom?: () => void;
  onCapturePhoto?: () => void;
  onResetEgg: () => void;
  onExitAr: () => void;
  onOpenStampCard: () => void;
  onUiPop?: (pitchScale?: number) => void;
  onUiOpen?: () => void;
  onUiMystery?: () => void;
}

function shortSpeciesLabel(sid: SpeciesId): string {
  if (sid === 'ptero_mini') return 'Ptero';
  if (sid === 'trike_baby') return 'Trike';
  if (sid === 'brachio_baby') return 'Brachio';
  return 'T-Rex';
}

/**
 * Kid-friendly, zero-scroll, big-icon WebXR `dom-overlay` & Safari Touch HUD
 * for Android Tablets/Phones, iPhone/iPad, and Photo Playroom.
 *
 * Uses a permanent 5-slot Fixed Toy Dock (anti-hold-over spatial permanence) with
 * upward pop-up mini-trays, custom glossy Dino Portrait Medallions, a 3-Tab Picture-Book
 * Fun Drawer (zero dead lock-walls!), and optional Little Explorer (Ages 3–6) mode.
 */
export class TabletArHud {
  /** Pass this element as `domOverlay: { root }` to `requestArSession()`. */
  public readonly overlayRoot: HTMLDivElement;
  /** Attach world touch/pointer gesture listeners to this full-screen transparent layer. */
  public readonly touchStage: HTMLDivElement;

  private readonly hudRoot: HTMLDivElement;
  private readonly hintPill: HTMLDivElement;
  private readonly hintCtrl: AutoHideHintController;
  private readonly scanBanner: HTMLDivElement;
  private readonly scanStatusText: HTMLDivElement;
  private readonly scanDoneBtn: HTMLButtonElement;
  private readonly placeBanner: HTMLDivElement;
  private readonly placePromptSpan: HTMLSpanElement;
  private readonly placeConfirmBtn: HTMLButtonElement;
  private readonly bottomArea: HTMLDivElement;
  private readonly dockWrap: HTMLDivElement;
  private readonly dockToggleBtn: HTMLButtonElement;
  private readonly toolTrayEl: HTMLDivElement;
  private readonly funDrawer: HTMLDivElement;
  private readonly funToggleBtn: HTMLButtonElement;
  private readonly funTabs = new Map<FunDrawerTab, HTMLButtonElement>();
  private readonly funPanels = new Map<FunDrawerTab, HTMLDivElement>();
  private readonly roomTabBtn: HTMLButtonElement;
  private readonly mysteryTrickBtn: HTMLButtonElement;
  private readonly mysteryWearableBtn: HTMLButtonElement;
  private readonly dressupEmptyNote: HTMLDivElement;
  private readonly speciesGroupEl: HTMLDivElement;
  private readonly mobileSpeciesToggleBtn: HTMLButtonElement;
  private readonly mobileSpeciesImg: HTMLImageElement;
  private readonly mobileSpeciesLabel: HTMLSpanElement;
  private mobileSpeciesFanOpen = false;

  private readonly aerialRow: HTMLDivElement;
  private readonly trikeRow: HTMLDivElement;
  private readonly brachioRow: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly timeOfDayBtn: HTMLButtonElement;
  private readonly moveNestBtn: HTMLButtonElement;
  private readonly topPhotoBtn: HTMLButtonElement;
  private readonly eggLureEl: HTMLDivElement;
  private readonly perchBtn: HTMLButtonElement;
  private readonly hoopsBtn: HTMLButtonElement;
  private readonly groomBtn: HTMLButtonElement;
  private readonly frillGroomBtn: HTMLButtonElement;
  private readonly brachioPeekBtn: HTMLButtonElement;
  private readonly brachioGroomBtn: HTMLButtonElement;
  private readonly highRoostBtn: HTMLButtonElement;
  private readonly wallClingBtn: HTMLButtonElement;
  private readonly napBtn: HTMLButtonElement;
  private readonly couchBtn: HTMLButtonElement;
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
  private readonly playdateLabelEl: HTMLSpanElement;
  private readonly friendsTray: HTMLDivElement;
  private readonly friendButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly friendsAllBtn: HTMLButtonElement;
  private readonly friendsSoloBtn: HTMLButtonElement;
  private friendsTrayOpen = false;
  private lastHatchedCount = 0;
  private readonly playdateRow: HTMLDivElement;
  private readonly partyBtn: HTMLButtonElement;
  private readonly bandJamBtn: HTMLButtonElement;
  private readonly picnicBtn: HTMLButtonElement;
  private readonly gatherBtn: HTMLButtonElement;
  private readonly bondBadge: HTMLButtonElement;
  private readonly bondBadgeLabel: HTMLSpanElement;
  private readonly bondBarFill: HTMLDivElement;
  private readonly bondToast: HTMLDivElement;
  private toastTimer: number | null = null;
  private toastQueue: Array<{ text: string; durationMs: number; opts?: CelebrationToastOptions }> = [];
  private toastShowing = false;
  private bondPulseTimer: number | null = null;
  private lastDesireBeacon: DockBeaconTarget | null = null;
  private activeDesireTarget: DesireActionTarget | null = null;
  private lastDesireTargetKey = '';
  private lastProfileHatched = false;
  private lastSyncedProfile: PetProfile | null = null;
  private hasCouchRoom = false;
  private hasHighRoostRoom = false;
  private hasWallClingRoom = false;
  private readonly portraitBadgeEls = new Map<SpeciesId, HTMLSpanElement>();
  private readonly cachedPortraitBadges = new Map<SpeciesId, string>();
  private mobileBadgeEl: HTMLSpanElement | null = null;
  private readonly newTrickIds = new Set<TrickId>();
  private readonly newWearableIds = new Set<WearableId>();
  private newXylophone = false;

  private readonly speciesButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly slotButtons = new Map<ToyDockSlotId, HTMLButtonElement>();
  private readonly trickButtons = new Map<TrickId, HTMLButtonElement>();
  private readonly wearableButtons = new Map<WearableId, HTMLButtonElement>();
  private readonly costumeSetButtons = new Map<CostumeSetId, HTMLButtonElement>();
  private readonly wearableSlotRows = new Map<WearableSlot, HTMLDivElement>();
  private readonly clearWearablesBtn: HTMLButtonElement;
  private readonly dressupSetsSection: HTMLDivElement;
  private readonly callbacks: TabletArHudCallbacks;

  private activeTool: DesktopTool = 'hand';
  private activeSpeciesId: SpeciesId = 'rex_baby';
  private winterSeasonActive = false;
  private littleExplorerMode = false;
  private isSwitchingSpecies = false;
  private drawerOpen = false;
  private activeFunTab: FunDrawerTab = 'play';
  private openTray: 'treats' | 'play_toy' | 'magic' | null = null;
  private dockCollapsed = false;
  private resetConfirmTimer: number | null = null;
  private resetArmed = false;
  private clearRoomConfirmTimer: number | null = null;
  private clearRoomArmed = false;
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
  private lastUnlocksKey = '';
  private lastPlaydateKey = '';
  private showRoomScanControls = true;
  private hasSavedRoom = false;

  constructor(container: HTMLElement, initialSpeciesId: SpeciesId, callbacks: TabletArHudCallbacks) {
    this.activeSpeciesId = initialSpeciesId;
    this.callbacks = callbacks;

    this.overlayRoot = document.createElement('div');
    this.overlayRoot.id = 'xr-dom-overlay';
    this.overlayRoot.className = 'xr-dom-overlay hidden';
    this.overlayRoot.dataset.species = initialSpeciesId;

    // Full-screen transparent touch layer underneath buttons for petting, flick-throws, firefly & floor taps
    this.touchStage = document.createElement('div');
    this.touchStage.className = 'tablet-touch-stage';
    this.overlayRoot.appendChild(this.touchStage);

    this.hudRoot = document.createElement('div');
    this.hudRoot.className = 'tablet-ar-hud';

    const speciesHtml = ALL_SPECIES_IDS.map((sid) => {
      const cfg = getSpeciesConfig(sid);
      const label = shortSpeciesLabel(sid);
      return `<button type="button" class="tab-species-btn${sid === initialSpeciesId ? ' active' : ''}" data-tab-species="${sid}" aria-label="${cfg.shortName}"><span class="portrait-orb-img-wrap species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" /><span class="portrait-micro-badge hidden" data-tab-portrait-badge="${sid}"></span></span><span class="tab-label">${label}</span></button>`;
    }).join('');

    const initCfg = getSpeciesConfig(initialSpeciesId);

    const tricksHtml = TRICK_CATALOG.map(
      (t) =>
        `<button type="button" class="tab-chip-btn" data-tab-trick="${t.id}" aria-label="${t.label}"><span class="tab-chip-emoji">${getTrickIconHtml(t.id)}</span><span class="tab-chip-text">${t.label}</span></button>`,
    ).join('');

    const costumeSetsHtml = COSTUME_SETS.map(
      (s) =>
        `<button type="button" class="tab-chip-btn dressup-set-btn${s.speciesOnly ? ' is-species-signature' : ''}" data-tab-costume-set="${s.id}" aria-label="${s.label}"><span class="tab-chip-emoji">${getCostumeSetIconHtml(s.id)}</span><span class="tab-chip-text">${s.label}</span></button>`,
    ).join('');

    const wearableRowsHtml = WEARABLE_SLOT_ORDER.map((slot) => {
      const slotMeta = getWearableSlotMeta(slot);
      // Spatial permanence order inside every slot row:
      // Col 0 = species-tailored piece(s), Cols 1..N = fixed universal items (ascending Lv), Tail = Winter Santa
      const items = WEARABLE_CATALOG.filter((w) => w.slot === slot);
      const speciesItems = items.filter((w) => Boolean(w.speciesOnly));
      const universalItems = items.filter((w) => !w.speciesOnly && !w.seasonal);
      const seasonalItems = items.filter((w) => Boolean(w.seasonal));
      const ordered = [...speciesItems, ...universalItems, ...seasonalItems];
      const chipsHtml = ordered
        .map(
          (w) =>
            `<button type="button" class="tab-chip-btn${w.speciesOnly ? ' is-species-signature' : ''}" data-tab-wearable="${w.id}" aria-label="${w.label}"><span class="tab-chip-emoji">${getWearableIconHtml(w.id)}</span><span class="tab-chip-text">${w.label}</span></button>`,
        )
        .join('');
      return `
        <div class="tab-drawer-section dressup-slot-section" data-tab-wearable-row="${slot}">
          <div class="tab-drawer-title"><span class="drawer-sec-badge">${slotMeta.icon}</span><span class="drawer-sec-text">${slotMeta.label}</span></div>
          <div class="tab-drawer-grid dressup-slot-grid">${chipsHtml}</div>
        </div>
      `;
    }).join('');

    const pteroCfg = getSpeciesConfig('ptero_mini');
    const trikeCfg = getSpeciesConfig('trike_baby');
    const brachioCfg = getSpeciesConfig('brachio_baby');

    this.hudRoot.innerHTML = `
      <div class="tab-top-bar">
        <div class="tab-top-left">
          <button type="button" class="tab-mobile-species-pill" id="tab-mobile-species-toggle" aria-expanded="false" aria-label="Switch dino">
            <span class="portrait-orb-img-wrap species-ring-${initialSpeciesId}" id="tab-mobile-species-ring">
              <img id="tab-mobile-species-img" src="${initCfg.portraitPath}" alt="${initCfg.shortName}" />
              <span class="portrait-micro-badge hidden" id="tab-mobile-portrait-badge"></span>
            </span>
            <span class="tab-mobile-species-name" id="tab-mobile-species-label">${shortSpeciesLabel(initialSpeciesId)}</span>
            <span class="tab-mobile-caret" aria-hidden="true">▾</span>
          </button>

          <div class="tab-species-group" id="tab-species-group">
            ${speciesHtml}
            <button type="button" class="tab-species-btn tab-playdate-btn" id="tab-playdate-btn" aria-expanded="false" aria-label="Playdate Friends">
              <span class="portrait-orb-emoji">🐾</span>
              <span class="tab-label" id="tab-playdate-label">Friends</span>
            </button>
          </div>

          <button type="button" class="tab-bond-badge" id="tab-bond-badge" aria-label="Open Dino Stamp Card">
            <span class="tab-bond-label" id="tab-bond-label">💛 Lv 1</span>
            <span class="tab-bond-bar"><span class="tab-bond-bar-fill" id="tab-bond-bar-fill"></span></span>
          </button>
        </div>

        <div class="tab-hint-pill hint-faded" id="tab-hint-pill"></div>

        <div class="tab-top-right">
          <button type="button" class="tab-icon-btn hidden" id="tab-time-of-day" title="Room Time of Day: Morning Sun" aria-label="Room Time of Day">☀️</button>
          <button type="button" class="tab-icon-btn hidden" id="tab-top-photo" title="Save Photo" aria-label="Save Photo">📷</button>
          <button type="button" class="tab-icon-btn" id="tab-move-nest" title="Move Nest" aria-label="Move Nest">📍</button>
          <button type="button" class="tab-icon-btn" id="tab-mute" title="Sound" aria-label="Toggle Sound">🔊</button>
          <button type="button" class="tab-icon-btn tab-exit-btn" id="tab-exit" title="Back to Menu" aria-label="Back to Menu">🏠</button>
        </div>
      </div>

      <div class="friends-picker-tray tab-friends-tray hidden" id="tab-friends-tray" role="group" aria-label="Invite Friends to Playdate">
        <div class="friends-picker-orbs">
          ${ALL_SPECIES_IDS.map((sid) => {
            const cfg = getSpeciesConfig(sid);
            return `<button type="button" class="friends-orb-btn" data-tab-friend="${sid}" aria-label="Invite ${cfg.shortName}"><span class="portrait-orb-img-wrap species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" /><span class="friends-orb-badge" data-tab-friend-badge="${sid}">+</span></span><span class="friends-orb-name">${shortSpeciesLabel(sid)}</span></button>`;
          }).join('')}
        </div>
        <div class="friends-picker-pills">
          <button type="button" class="friends-pill-btn" id="tab-friends-all" aria-label="Invite All Hatched Dinos"><span class="friends-pill-icon">🐾</span><span class="friends-pill-text">All</span></button>
          <button type="button" class="friends-pill-btn" id="tab-friends-solo" aria-label="Solo Dino"><span class="friends-pill-icon">1️⃣</span><span class="friends-pill-text">Solo</span></button>
        </div>
      </div>

      <div class="tab-bond-toast hidden" id="tab-bond-toast"></div>

      <div class="egg-tap-lure hidden" id="tab-egg-lure" aria-hidden="true">
        <span class="egg-tap-lure-egg">🥚</span>
        <span class="egg-tap-lure-hand">👆</span>
      </div>

      <div class="tab-scan-banner hidden" id="tab-scan-banner">
        <div class="tab-scan-title" id="tab-scan-title">🔍 Step 2/2: Scan Your Room</div>
        <div class="tab-scan-sub" id="tab-scan-status">Slowly look around couches, tables &amp; walls…</div>
        <button type="button" class="tab-place-btn" id="tab-scan-done">✅ Done Scanning &amp; Save Room</button>
      </div>

      <div class="tab-place-banner hidden" id="tab-place-banner">
        <span id="tab-place-prompt">🎯 Aim at a flat floor spot, then tap the floor or here:</span>
        <button type="button" class="tab-place-btn" id="tab-place-confirm">📍 Place Nest Here</button>
      </div>

      <div class="tab-bottom-area" id="tab-bottom-area">
        <div class="tab-fun-drawer hidden" id="tab-fun-drawer">
          <div class="fun-tab-bar" role="tablist">
            <button type="button" class="fun-tab-btn active" data-tab-fun="play" role="tab" aria-selected="true" aria-label="Play and Tricks"><span class="fun-tab-icon">🎪</span><span class="fun-tab-text">Play</span></button>
            <button type="button" class="fun-tab-btn" data-tab-fun="dressup" role="tab" aria-selected="false" aria-label="Dress-Up"><span class="fun-tab-icon">👑</span><span class="fun-tab-text">Dress-Up</span></button>
            <button type="button" class="fun-tab-btn" data-tab-fun="room" id="tab-fun-room-btn" role="tab" aria-selected="false" aria-label="Room"><span class="fun-tab-icon">🏠</span><span class="fun-tab-text">Room</span></button>
          </div>

          <div class="fun-tab-panel" data-tab-fun-panel="play">
            <div class="tab-drawer-section hidden" id="tab-playdate-row">
              <div class="tab-drawer-title"><span class="drawer-sec-badge">🐾</span><span class="drawer-sec-text">Playdate Party</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-band" aria-label="Dino Band Jam"><span class="tab-chip-emoji">${getActionIconHtml('band_jam')}</span><span class="tab-chip-text">Band Jam</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-picnic" aria-label="Picnic Snacks"><span class="tab-chip-emoji">${getActionIconHtml('picnic')}</span><span class="tab-chip-text">Picnic Snacks</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-gather" aria-label="Gather Pose"><span class="tab-chip-emoji">${getActionIconHtml('gather_pose')}</span><span class="tab-chip-text">Gather Pose</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-party" aria-label="Party Dance"><span class="tab-chip-emoji">${getActionIconHtml('party_dance')}</span><span class="tab-chip-text">Party Dance</span></button>
              </div>
            </div>

            <div class="tab-drawer-section hidden" id="tab-aerial-row">
              <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-ptero_mini"><img src="${pteroCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Sky &amp; Flight</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-perch" aria-label="Perch Close"><span class="tab-chip-emoji">${getActionIconHtml('perch_hand')}</span><span class="tab-chip-text">Perch Close</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-clap" aria-label="Call Back"><span class="tab-chip-emoji">${getActionIconHtml('clap_recall')}</span><span class="tab-chip-text">Call Back</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-thermal" aria-label="Wind Spiral"><span class="tab-chip-emoji">${getActionIconHtml('thermal')}</span><span class="tab-chip-text">Wind Spiral</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-hoops" aria-label="Sky Hoops"><span class="tab-chip-emoji">${getActionIconHtml('hoops')}</span><span class="tab-chip-text">Sky Hoops</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-groom" aria-label="Groom Crest"><span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Groom Crest</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight hidden" id="tab-act-roost" aria-label="High Roost"><span class="tab-chip-emoji">${getActionIconHtml('high_roost')}</span><span class="tab-chip-text">High Roost</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight hidden" id="tab-act-wall-cling" aria-label="Wall Cling"><span class="tab-chip-emoji">${getActionIconHtml('wall_cling')}</span><span class="tab-chip-text">Wall Cling</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-fly" aria-label="Take Off"><span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Take Off</span></button>
              </div>
            </div>

            <div class="tab-drawer-section hidden" id="tab-trike-row">
              <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-trike_baby"><img src="${trikeCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Triceratops Play</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-spar" aria-label="Play-Spar"><span class="tab-chip-emoji">${getActionIconHtml('play_spar')}</span><span class="tab-chip-text">Play-Spar</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-melon" aria-label="Melon Bowl"><span class="tab-chip-emoji">${getActionIconHtml('melon_bowl')}</span><span class="tab-chip-text">Melon Bowl</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-frill" aria-label="Scratch Frill"><span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Scratch Frill</span></button>
              </div>
            </div>

            <div class="tab-drawer-section hidden" id="tab-brachio-row">
              <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-brachio_baby"><img src="${brachioCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Brachiosaurus Play</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-brachio-peek" aria-label="Peek Table"><span class="tab-chip-emoji">${getActionIconHtml('table_peek')}</span><span class="tab-chip-text">Peek Table</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-brachio-hug" aria-label="Neck Hug"><span class="tab-chip-emoji">${getActionIconHtml('neck_hug')}</span><span class="tab-chip-text">Neck Hug</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-brachio-stomp" aria-label="Stomp Dance"><span class="tab-chip-emoji">${getActionIconHtml('stomp_dance')}</span><span class="tab-chip-text">Stomp Dance</span></button>
                <button type="button" class="tab-chip-btn tab-chip-flight" id="tab-act-brachio-groom" aria-label="Rub Neck"><span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Rub Neck</span></button>
              </div>
            </div>

            <div class="tab-drawer-section">
              <div class="tab-drawer-title"><span class="drawer-sec-badge">⭐</span><span class="drawer-sec-text">Tricks &amp; Moves</span></div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn" id="tab-act-hop" aria-label="Happy Hop"><span class="tab-chip-emoji">${getActionIconHtml('happy_hop')}</span><span class="tab-chip-text">Happy Hop</span></button>
                <button type="button" class="tab-chip-btn" id="tab-act-nap" aria-label="Cozy Nap"><span class="tab-chip-emoji">${getActionIconHtml('cozy_nap')}</span><span class="tab-chip-text">Cozy Nap</span></button>
                <button type="button" class="tab-chip-btn hidden" id="tab-act-couch" aria-label="Hop Couch"><span class="tab-chip-emoji">${getActionIconHtml('hop_couch')}</span><span class="tab-chip-text">Hop Couch</span></button>
                <button type="button" class="tab-chip-btn" id="tab-act-hide" aria-label="Table Hide"><span class="tab-chip-emoji">${getActionIconHtml('table_hide')}</span><span class="tab-chip-text">Table Hide</span></button>
                <button type="button" class="tab-chip-btn hidden" id="tab-act-xylo" aria-label="Xylophone"><span class="tab-chip-emoji">${getActionIconHtml('xylophone')}</span><span class="tab-chip-text">Xylophone</span></button>
                ${tricksHtml}
                <button type="button" class="tab-chip-btn mystery-surprise-btn hidden" id="tab-mystery-trick" aria-label="Next Surprise"><span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Surprise!</span></button>
              </div>
            </div>
          </div>

          <div class="fun-tab-panel hidden" data-tab-fun-panel="dressup">
            <div class="tab-drawer-section dressup-sets-section" id="tab-dressup-sets-sec">
              <div class="tab-drawer-title"><span class="drawer-sec-badge">✨</span><span class="drawer-sec-text">Full Outfits</span></div>
              <div class="tab-drawer-grid dressup-sets-grid">
                ${costumeSetsHtml}
                <button type="button" class="tab-chip-btn dressup-clear-btn hidden" id="tab-clear-wearables" aria-label="Take Off All"><span class="tab-chip-emoji">🧼</span><span class="tab-chip-text">Take Off</span></button>
              </div>
            </div>
            ${wearableRowsHtml}
            <div class="dressup-mystery-row">
              <button type="button" class="tab-chip-btn mystery-surprise-btn hidden" id="tab-mystery-wearable" aria-label="Next Outfit"><span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Outfit!</span></button>
            </div>
            <div class="dressup-empty-note hidden" id="tab-dressup-empty">
              <span class="dressup-empty-icons">🤚 🦖 ➡️ 🎁</span>
              <span class="dressup-empty-text">Play &amp; pet your dino to discover cozy hats &amp; scarves! ✨</span>
            </div>
          </div>

          <div class="fun-tab-panel hidden" data-tab-fun-panel="room">
            <div class="tab-drawer-section">
              <div class="tab-drawer-title">🏠 Room &amp; Camera</div>
              <div class="tab-drawer-grid">
                <button type="button" class="tab-chip-btn hidden" id="tab-act-snap-photo"><span>📷</span><span>Save Photo</span></button>
                <button type="button" class="tab-chip-btn hidden" id="tab-act-snap-playroom"><span>📸</span><span>Snap Playroom</span></button>
                <button type="button" class="tab-chip-btn hidden" id="tab-act-photo-room"><span>🖼️</span><span>Edit Room Photo</span></button>
                <button type="button" class="tab-chip-btn hidden" id="tab-act-photo-toggle"><span>🏠</span><span>3D Mock Room</span></button>
                <button type="button" class="tab-chip-btn" id="tab-act-scan"><span>🔍</span><span>Room Scan: Off</span></button>
                <button type="button" class="tab-chip-btn tab-chip-danger hidden" id="tab-act-clear-room"><span>🗑️</span><span>Clear Saved Room</span></button>
                <button type="button" class="tab-chip-btn tab-chip-danger" id="tab-act-reset"><span>🥚</span><span>New Egg</span></button>
              </div>
            </div>
          </div>
        </div>

        <div class="tool-mini-tray hidden" id="tab-tool-tray" role="group" aria-label="Choose toy"></div>

        <div class="tab-dock-row">
          <div class="tab-dock toy-dock-5" id="tab-dock">
            <button type="button" class="tab-tool-btn active" data-tab-slot="hand" aria-label="Pet">
              <span class="tab-tool-emoji">🤚</span>
              <span class="tab-tool-label">Pet</span>
            </button>
            <button type="button" class="tab-tool-btn has-subtray" data-tab-slot="treats" aria-label="Treats">
              <span class="tab-tool-emoji" data-tab-slot-emoji="treats">🦴</span>
              <span class="tab-tool-label" data-tab-slot-label="treats">Biscuit</span>
              <span class="slot-sub-dot" aria-hidden="true">•••</span>
            </button>
            <button type="button" class="tab-tool-btn has-subtray" data-tab-slot="play_toy" aria-label="Play Toy">
              <span class="tab-tool-emoji" data-tab-slot-emoji="play_toy">${getToolIconHtml('ball')}</span>
              <span class="tab-tool-label" data-tab-slot-label="play_toy">Ball</span>
              <span class="slot-sub-dot" aria-hidden="true">••</span>
            </button>
            <button type="button" class="tab-tool-btn has-subtray" data-tab-slot="magic" aria-label="Bubbles and Magic">
              <span class="tab-tool-emoji" data-tab-slot-emoji="magic">🫧</span>
              <span class="tab-tool-label" data-tab-slot-label="magic">Bubbles</span>
              <span class="slot-sub-dot" aria-hidden="true">••</span>
            </button>
            <button type="button" class="tab-tool-btn tab-fun-btn" id="tab-fun-toggle" aria-label="Tricks and Dress-Up">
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
    this.hintCtrl = new AutoHideHintController({
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id),
      onRender: (text, visible) => {
        this.hintPill.textContent = text;
        this.hintPill.classList.toggle('hint-faded', !visible);
      },
    });
    this.scanBanner = this.hudRoot.querySelector('#tab-scan-banner') as HTMLDivElement;
    this.scanStatusText = this.hudRoot.querySelector('#tab-scan-status') as HTMLDivElement;
    this.scanDoneBtn = this.hudRoot.querySelector('#tab-scan-done') as HTMLButtonElement;
    this.placeBanner = this.hudRoot.querySelector('#tab-place-banner') as HTMLDivElement;
    this.placePromptSpan = this.hudRoot.querySelector('#tab-place-prompt') as HTMLSpanElement;
    this.placeConfirmBtn = this.hudRoot.querySelector('#tab-place-confirm') as HTMLButtonElement;
    this.bottomArea = this.hudRoot.querySelector('#tab-bottom-area') as HTMLDivElement;
    this.dockWrap = this.hudRoot.querySelector('#tab-dock') as HTMLDivElement;
    this.dockToggleBtn = this.hudRoot.querySelector('#tab-dock-toggle') as HTMLButtonElement;
    this.toolTrayEl = this.hudRoot.querySelector('#tab-tool-tray') as HTMLDivElement;
    this.mobileBadgeEl = this.hudRoot.querySelector<HTMLSpanElement>('#tab-mobile-portrait-badge');
    for (const sid of ALL_SPECIES_IDS) {
      const bEl = this.hudRoot.querySelector<HTMLSpanElement>(`[data-tab-portrait-badge="${sid}"]`);
      if (bEl) this.portraitBadgeEls.set(sid, bEl);
    }
    this.funDrawer = this.hudRoot.querySelector('#tab-fun-drawer') as HTMLDivElement;
    this.funToggleBtn = this.hudRoot.querySelector('#tab-fun-toggle') as HTMLButtonElement;
    this.roomTabBtn = this.hudRoot.querySelector('#tab-fun-room-btn') as HTMLButtonElement;
    this.mysteryTrickBtn = this.hudRoot.querySelector('#tab-mystery-trick') as HTMLButtonElement;
    this.mysteryWearableBtn = this.hudRoot.querySelector('#tab-mystery-wearable') as HTMLButtonElement;
    this.dressupEmptyNote = this.hudRoot.querySelector('#tab-dressup-empty') as HTMLDivElement;
    this.dressupSetsSection = this.hudRoot.querySelector('#tab-dressup-sets-sec') as HTMLDivElement;
    this.clearWearablesBtn = this.hudRoot.querySelector('#tab-clear-wearables') as HTMLButtonElement;
    for (const row of this.hudRoot.querySelectorAll<HTMLDivElement>('[data-tab-wearable-row]')) {
      this.wearableSlotRows.set(row.dataset.tabWearableRow as WearableSlot, row);
    }
    this.speciesGroupEl = this.hudRoot.querySelector('#tab-species-group') as HTMLDivElement;
    this.mobileSpeciesToggleBtn = this.hudRoot.querySelector(
      '#tab-mobile-species-toggle',
    ) as HTMLButtonElement;
    this.mobileSpeciesImg = this.hudRoot.querySelector('#tab-mobile-species-img') as HTMLImageElement;
    this.mobileSpeciesLabel = this.hudRoot.querySelector('#tab-mobile-species-label') as HTMLSpanElement;

    this.aerialRow = this.hudRoot.querySelector('#tab-aerial-row') as HTMLDivElement;
    this.trikeRow = this.hudRoot.querySelector('#tab-trike-row') as HTMLDivElement;
    this.brachioRow = this.hudRoot.querySelector('#tab-brachio-row') as HTMLDivElement;
    this.muteBtn = this.hudRoot.querySelector('#tab-mute') as HTMLButtonElement;
    this.timeOfDayBtn = this.hudRoot.querySelector('#tab-time-of-day') as HTMLButtonElement;
    this.moveNestBtn = this.hudRoot.querySelector('#tab-move-nest') as HTMLButtonElement;
    this.topPhotoBtn = this.hudRoot.querySelector('#tab-top-photo') as HTMLButtonElement;
    this.eggLureEl = this.hudRoot.querySelector('#tab-egg-lure') as HTMLDivElement;
    this.perchBtn = this.hudRoot.querySelector('#tab-act-perch') as HTMLButtonElement;
    this.hoopsBtn = this.hudRoot.querySelector('#tab-act-hoops') as HTMLButtonElement;
    this.groomBtn = this.hudRoot.querySelector('#tab-act-groom') as HTMLButtonElement;
    this.frillGroomBtn = this.hudRoot.querySelector('#tab-act-frill') as HTMLButtonElement;
    this.brachioPeekBtn = this.hudRoot.querySelector('#tab-act-brachio-peek') as HTMLButtonElement;
    this.brachioGroomBtn = this.hudRoot.querySelector('#tab-act-brachio-groom') as HTMLButtonElement;
    this.highRoostBtn = this.hudRoot.querySelector('#tab-act-roost') as HTMLButtonElement;
    this.wallClingBtn = this.hudRoot.querySelector('#tab-act-wall-cling') as HTMLButtonElement;
    this.napBtn = this.hudRoot.querySelector('#tab-act-nap') as HTMLButtonElement;
    this.couchBtn = this.hudRoot.querySelector('#tab-act-couch') as HTMLButtonElement;
    this.tableHideBtn = this.hudRoot.querySelector('#tab-act-hide') as HTMLButtonElement;
    this.xylophoneBtn = this.hudRoot.querySelector('#tab-act-xylo') as HTMLButtonElement;
    this.playdateBtn = this.hudRoot.querySelector('#tab-playdate-btn') as HTMLButtonElement;
    this.playdateLabelEl = this.hudRoot.querySelector('#tab-playdate-label') as HTMLSpanElement;
    this.friendsTray = this.hudRoot.querySelector('#tab-friends-tray') as HTMLDivElement;
    this.friendsAllBtn = this.hudRoot.querySelector('#tab-friends-all') as HTMLButtonElement;
    this.friendsSoloBtn = this.hudRoot.querySelector('#tab-friends-solo') as HTMLButtonElement;
    this.playdateRow = this.hudRoot.querySelector('#tab-playdate-row') as HTMLDivElement;
    this.partyBtn = this.hudRoot.querySelector('#tab-act-party') as HTMLButtonElement;
    this.bandJamBtn = this.hudRoot.querySelector('#tab-act-band') as HTMLButtonElement;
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
      this.callbacks.onUiOpen?.();
      callbacks.onOpenStampCard();
    });

    this.mobileSpeciesToggleBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.06);
      this.setMobileSpeciesFanOpen(!this.mobileSpeciesFanOpen);
    });

    // Prevent ANY touch on HUD bars/buttons from leaking into WebXR select or touchStage!
    for (const el of this.hudRoot.querySelectorAll<HTMLElement>(
      'button, .tab-top-bar, .tab-scan-banner, .tab-place-banner, .tab-fun-drawer, .tab-dock, .tool-mini-tray',
    )) {
      el.addEventListener('beforexrselect', (ev) => {
        ev.preventDefault();
      });
      el.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
      });
    }

    // Tabs inside Fun Drawer
    for (const btn of this.funDrawer.querySelectorAll<HTMLButtonElement>('[data-tab-fun]')) {
      const tab = btn.dataset.tabFun as FunDrawerTab;
      this.funTabs.set(tab, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.06);
        this.setFunTab(tab);
      });
    }
    for (const panel of this.funDrawer.querySelectorAll<HTMLDivElement>('[data-tab-fun-panel]')) {
      const tab = panel.dataset.tabFunPanel as FunDrawerTab;
      this.funPanels.set(tab, panel);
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
    this.mysteryTrickBtn.addEventListener('click', () => triggerMysteryWiggle(this.mysteryTrickBtn));
    this.mysteryWearableBtn.addEventListener('click', () => triggerMysteryWiggle(this.mysteryWearableBtn));

    // Species switcher
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-species]')) {
      const sid = btn.dataset.tabSpecies as SpeciesId;
      this.speciesButtons.set(sid, btn);
      btn.addEventListener('click', () => {
        this.setMobileSpeciesFanOpen(false);
        if (this.isSwitchingSpecies || sid === this.activeSpeciesId) return;
        this.callbacks.onUiPop?.(1.05);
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

    // Permanent 5-Slot Fixed Bottom Tool Dock
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-slot]')) {
      const slot = btn.dataset.tabSlot as ToyDockSlotId;
      this.slotButtons.set(slot, btn);
      btn.addEventListener('click', () => {
        this.handleSlotClick(slot);
      });
    }

    // Tricks
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-trick]')) {
      const trickId = btn.dataset.tabTrick as TrickId;
      this.trickButtons.set(trickId, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.08);
        callbacks.onTriggerTrick(trickId);
        this.setDrawerOpen(false);
      });
    }

    // Wearables & 1-Tap Full Costume Sets
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-costume-set]')) {
      const setId = btn.dataset.tabCostumeSet as CostumeSetId;
      this.costumeSetButtons.set(setId, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.16);
        callbacks.onToggleCostumeSet(setId);
      });
    }
    this.clearWearablesBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(0.95);
      callbacks.onClearWearables();
    });
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-tab-wearable]')) {
      const wearableId = btn.dataset.tabWearable as WearableId;
      this.wearableButtons.set(wearableId, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.1);
        callbacks.onToggleWearable(wearableId);
      });
    }

    this.funToggleBtn.addEventListener('click', () => {
      this.setOpenTray(null);
      this.setDrawerOpen(!this.drawerOpen);
    });

    this.playdateBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      this.setMobileSpeciesFanOpen(false);
      if (this.lastHatchedCount < 2 || !this.callbacks.onTogglePlaydateMember) {
        this.playdateBtn.disabled = true;
        void callbacks.onTogglePlaydate().finally(() => {
          this.playdateBtn.disabled = false;
        });
        return;
      }
      this.setFriendsTrayOpen(!this.friendsTrayOpen);
    });

    for (const btn of this.friendsTray.querySelectorAll<HTMLButtonElement>('[data-tab-friend]')) {
      const sid = btn.dataset.tabFriend as SpeciesId;
      this.friendButtons.set(sid, btn);
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.08);
        btn.disabled = true;
        void (callbacks.onTogglePlaydateMember?.(sid) ?? Promise.resolve()).finally(() => {
          btn.disabled = false;
        });
      });
    }

    this.friendsAllBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.14);
      this.friendsAllBtn.disabled = true;
      void (callbacks.onInviteAllPlaydate?.() ?? callbacks.onTogglePlaydate()).finally(() => {
        this.friendsAllBtn.disabled = false;
      });
    });

    this.friendsSoloBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(0.95);
      this.friendsSoloBtn.disabled = true;
      void (callbacks.onSoloPlaydate?.() ?? Promise.resolve()).finally(() => {
        this.friendsSoloBtn.disabled = false;
        this.setFriendsTrayOpen(false);
      });
    });

    this.bandJamBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.14);
      callbacks.onTriggerBandJam?.();
      this.setDrawerOpen(false);
    });

    this.partyBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      callbacks.onTriggerPartyChorus();
      this.setDrawerOpen(false);
    });

    this.picnicBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      callbacks.onPicnicScatter();
      this.setDrawerOpen(false);
    });

    this.gatherBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      callbacks.onGatherPose();
      this.setDrawerOpen(false);
    });

    this.dockToggleBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(0.95);
      this.dockCollapsed = !this.dockCollapsed;
      if (this.dockCollapsed) {
        this.setDrawerOpen(false);
        this.setOpenTray(null);
      }
      this.dockWrap.classList.toggle('collapsed', this.dockCollapsed);
      this.dockToggleBtn.classList.toggle('active', this.dockCollapsed);
    });

    this.moveNestBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.0);
      this.setDrawerOpen(false);
      this.setOpenTray(null);
      callbacks.onStartMoveNest();
    });

    this.placeConfirmBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.12);
      callbacks.onConfirmPlaceNest();
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMuted(muted);
      if (!muted) this.callbacks.onUiPop?.(1.1);
    });

    (this.hudRoot.querySelector('#tab-exit') as HTMLButtonElement).addEventListener('click', () => {
      this.callbacks.onUiPop?.(0.95);
      this.setDrawerOpen(false);
      this.setOpenTray(null);
      callbacks.onExitAr();
    });

    this.perchBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.06);
      const active = callbacks.onToggleScreenPerch();
      this.setScreenPerchActive(active);
      this.setDrawerOpen(false);
    });

    const wireDrawerAction = (sel: string, fn: () => void): void => {
      (this.hudRoot.querySelector(sel) as HTMLButtonElement).addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.08);
        fn();
        this.setDrawerOpen(false);
      });
    };
    wireDrawerAction('#tab-act-clap', () => callbacks.onClapRecall());
    wireDrawerAction('#tab-act-thermal', () => callbacks.onSpawnThermal());
    wireDrawerAction('#tab-act-hoops', () => callbacks.onSpawnHoops());
    wireDrawerAction('#tab-act-groom', () => callbacks.onGroomPreen());
    wireDrawerAction('#tab-act-roost', () => callbacks.onHighRoost?.());
    wireDrawerAction('#tab-act-wall-cling', () => callbacks.onWallCling?.());
    wireDrawerAction('#tab-act-fly', () => callbacks.onCommandTakeoff());
    wireDrawerAction('#tab-act-spar', () => callbacks.onPlaySpar());
    wireDrawerAction('#tab-act-melon', () => callbacks.onSpawnMelonBowling());
    wireDrawerAction('#tab-act-frill', () => callbacks.onGroomPreen());
    wireDrawerAction('#tab-act-brachio-peek', () => callbacks.onBrachioTablePeek());
    wireDrawerAction('#tab-act-brachio-hug', () => callbacks.onBrachioNeckHug());
    wireDrawerAction('#tab-act-brachio-stomp', () => callbacks.onBrachioStompDance());
    wireDrawerAction('#tab-act-brachio-groom', () => callbacks.onGroomPreen());
    wireDrawerAction('#tab-act-hop', () => callbacks.onHappyHop());
    wireDrawerAction('#tab-act-nap', () => callbacks.onToggleNap());
    wireDrawerAction('#tab-act-couch', () => callbacks.onToggleCouchHop?.());

    this.topPhotoBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      this.setDrawerOpen(false);
      this.setOpenTray(null);
      callbacks.onCapturePhoto?.();
    });

    this.timeOfDayBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.06);
      callbacks.onCycleTimeOfDay?.();
    });

    this.tableHideBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.06);
      callbacks.onToggleTableHide();
      this.setDrawerOpen(false);
    });
    this.xylophoneBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      callbacks.onToggleXylophone();
      this.setDrawerOpen(false);
    });

    this.scanDoneBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.12);
      callbacks.onFinishRoomScan();
    });

    this.scanBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.0);
      const enabled = callbacks.onToggleRoomScan();
      this.setRoomScanActive(enabled);
    });

    this.editPhotoRoomBtn.addEventListener('click', () => {
      this.callbacks.onUiOpen?.();
      this.setDrawerOpen(false);
      callbacks.onEditPhotoRoom?.();
    });

    this.togglePhotoBgBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.0);
      this.setDrawerOpen(false);
      callbacks.onTogglePhotoBackdrop?.();
    });

    this.snapPlayroomBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      this.setDrawerOpen(false);
      callbacks.onSnapCameraPlayroom?.();
    });

    this.snapPhotoBtn.addEventListener('click', () => {
      this.callbacks.onUiPop?.(1.1);
      this.setDrawerOpen(false);
      callbacks.onCapturePhoto?.();
    });

    // Two-tap safety guard on Clear Saved Room (never 1-tap wipe!)
    this.clearRoomBtn.addEventListener('click', () => {
      if (!this.clearRoomArmed) {
        this.clearRoomArmed = true;
        this.clearRoomBtn.innerHTML = '<span>⚠️</span><span>Tap Again</span>';
        this.clearRoomBtn.classList.add('armed');
        if (this.clearRoomConfirmTimer !== null) window.clearTimeout(this.clearRoomConfirmTimer);
        this.clearRoomConfirmTimer = window.setTimeout(() => {
          this.disarmClearRoom();
        }, 4200);
        return;
      }
      this.disarmClearRoom();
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

    // Dismiss open trays/fans when tapping the 3D stage
    this.touchStage.addEventListener('pointerdown', () => {
      if (this.openTray) this.setOpenTray(null);
      if (this.mobileSpeciesFanOpen) this.setMobileSpeciesFanOpen(false);
    });

    this.setActiveSpecies(initialSpeciesId);
  }

  private setMobileSpeciesFanOpen(open: boolean): void {
    this.mobileSpeciesFanOpen = open;
    this.speciesGroupEl.classList.toggle('mobile-fan-open', open);
    this.mobileSpeciesToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  private setFunTab(tab: FunDrawerTab): void {
    if (this.littleExplorerMode && tab === 'room') {
      tab = 'play';
    }
    this.activeFunTab = tab;
    for (const [id, btn] of this.funTabs.entries()) {
      const active = id === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (const [id, panel] of this.funPanels.entries()) {
      panel.classList.toggle('hidden', id !== tab);
    }
  }

  private setOpenTray(tray: 'treats' | 'play_toy' | 'magic' | null): void {
    this.openTray = tray;
    this.refreshEggTapLure();
    if (!tray) {
      this.toolTrayEl.classList.add('hidden');
      this.toolTrayEl.innerHTML = '';
      return;
    }
    const items: KidToolId[] =
      tray === 'treats'
        ? getTreatToolsForSpecies(this.activeSpeciesId)
        : tray === 'play_toy'
          ? getPlayToysForSpecies(this.activeSpeciesId)
          : getMagicTools(this.winterSeasonActive);
    if (items.length <= 1) {
      this.toolTrayEl.classList.add('hidden');
      this.openTray = null;
      return;
    }
    this.toolTrayEl.innerHTML = '';
    for (const tid of items) {
      const meta = KID_TOOL_META[tid];
      const btn = document.createElement('button');
      btn.type = 'button';
      const isBeacon = this.activeDesireTarget?.trayTool === tid;
      btn.className = `tool-tray-btn${tid === this.activeTool ? ' active' : ''}${isBeacon ? ' is-desire-beacon' : ''}`;
      btn.dataset.trayTool = tid;
      btn.setAttribute('aria-label', meta.label);
      btn.innerHTML = `<span class="tool-tray-emoji">${getToolIconHtml(tid)}</span><span class="tool-tray-label">${meta.shortLabel}</span>`;
      btn.addEventListener('beforexrselect', (ev) => ev.preventDefault());
      btn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.1);
        this.setOpenTray(null);
        this.setActiveTool(tid);
        this.callbacks.onSelectTool(tid);
      });
      this.toolTrayEl.appendChild(btn);
    }
    this.toolTrayEl.classList.remove('hidden');
  }

  private handleSlotClick(slot: ToyDockSlotId): void {
    this.setDrawerOpen(false);
    this.setMobileSpeciesFanOpen(false);
    if (slot === 'hand') {
      this.callbacks.onUiPop?.(0.98);
      this.setOpenTray(null);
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
      this.setOpenTray(null);
      this.setActiveTool(items[0]);
      this.callbacks.onSelectTool(items[0]);
      return;
    }
    if (this.openTray === slot) {
      this.setOpenTray(null);
      return;
    }
    // First tap on a multi-item slot activates its favorite toy immediately AND pops up
    // the big Toy Bubble Tray so even Little Explorers (3–6) discover ALL treats, toys & magic in 1 tap!
    if (activeSlot !== slot) {
      this.setActiveTool(items[0]);
      this.callbacks.onSelectTool(items[0]);
    }
    this.callbacks.onUiOpen?.();
    this.setOpenTray(slot);
  }

  private refreshDockVisuals(): void {
    const activeSlot = getDockSlotForTool(this.activeTool);
    const treats = getTreatToolsForSpecies(this.activeSpeciesId);
    const playToys = getPlayToysForSpecies(this.activeSpeciesId);
    const magics = getMagicTools(this.winterSeasonActive);

    const shownTreat = treats.includes(this.activeTool) ? this.activeTool : treats[0];
    const shownToy = playToys.includes(this.activeTool) ? this.activeTool : playToys[0];
    const shownMagic = magics.includes(this.activeTool) ? this.activeTool : magics[0];

    const syncSlotFace = (slot: 'treats' | 'play_toy' | 'magic', toolId: KidToolId, count: number): void => {
      const btn = this.slotButtons.get(slot);
      if (!btn) return;
      const meta = KID_TOOL_META[toolId];
      const em = btn.querySelector<HTMLElement>(`[data-tab-slot-emoji="${slot}"]`);
      const lb = btn.querySelector(`[data-tab-slot-label="${slot}"]`);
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

    for (const [slotId, btn] of this.slotButtons.entries()) {
      btn.classList.toggle('active', slotId === activeSlot);
    }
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

  private disarmClearRoom(): void {
    this.clearRoomArmed = false;
    this.clearRoomBtn.innerHTML = '<span>🗑️</span><span>Clear Saved Room</span>';
    this.clearRoomBtn.classList.remove('armed');
    if (this.clearRoomConfirmTimer !== null) {
      window.clearTimeout(this.clearRoomConfirmTimer);
      this.clearRoomConfirmTimer = null;
    }
  }

  public setLittleExplorerMode(enabled: boolean): void {
    this.littleExplorerMode = enabled;
    this.overlayRoot.classList.toggle('is-little-explorer', enabled);
    this.roomTabBtn.classList.toggle('hidden', enabled);
    if (enabled && this.activeFunTab === 'room') {
      this.setFunTab('play');
    }
    if (enabled && this.dockCollapsed) {
      this.dockCollapsed = false;
      this.dockWrap.classList.remove('collapsed');
      this.dockToggleBtn.classList.remove('active');
    }
    // Refresh mode-dependent text/icon surfaces immediately
    this.lastUnlocksKey = '';
    if (this.lastSyncedProfile) {
      this.syncProfileUnlocks(this.lastSyncedProfile);
    }
    if (this.lastPlacementActive && this.lastPlacementVariant !== null) {
      const wasLocked = Boolean(this.lastReticleLocked);
      const variant = this.lastPlacementVariant;
      this.lastPlacementActive = null;
      this.setPlacementMode(true, wasLocked, variant);
    }
    if (this.lastScanPhaseActive) {
      this.refreshScanBannerCopy();
    }
    this.refreshEggTapLure();
  }

  private refreshEggTapLure(): void {
    const show =
      this.littleExplorerMode &&
      !this.lastProfileHatched &&
      !this.lastPlacementActive &&
      !this.lastScanPhaseActive &&
      !this.drawerOpen &&
      this.openTray === null;
    this.eggLureEl.classList.toggle('hidden', !show);
  }

  private refreshScanBannerCopy(statusText?: string): void {
    const titleEl = this.hudRoot.querySelector<HTMLDivElement>('#tab-scan-title');
    if (this.littleExplorerMode) {
      if (titleEl) titleEl.textContent = '🔍 ↔️ 🛋️';
      this.scanStatusText.textContent = '';
      this.scanDoneBtn.textContent = '✅';
    } else {
      if (titleEl) titleEl.textContent = '🔍 Step 2/2: Scan Your Room';
      if (statusText !== undefined) {
        this.scanStatusText.textContent = statusText;
      } else if (this.lastScanStatusText) {
        this.scanStatusText.textContent = this.lastScanStatusText;
      }
      this.scanDoneBtn.textContent = '✅ Done Scanning & Save Room';
    }
  }

  public show(visible: boolean): void {
    this.overlayRoot.classList.toggle('hidden', !visible);
    this.hintCtrl.setActive(visible);
    if (!visible) {
      this.setDrawerOpen(false);
      this.setOpenTray(null);
      this.setMobileSpeciesFanOpen(false);
      this.setRoomScanPhase(false);
      this.disarmReset();
      this.disarmClearRoom();
    }
  }

  public setDrawerOpen(open: boolean): void {
    this.drawerOpen = open;
    this.funDrawer.classList.toggle('hidden', !open);
    this.funToggleBtn.classList.toggle('active', open);
    this.refreshEggTapLure();
    if (open) {
      this.callbacks.onUiOpen?.();
    } else {
      this.disarmReset();
      this.disarmClearRoom();
    }
  }

  public setRoomScanPhase(active: boolean, statusText?: string): void {
    if (this.lastScanPhaseActive !== active) {
      this.lastScanPhaseActive = active;
      this.scanBanner.classList.toggle('hidden', !active);
      this.bottomArea.classList.toggle('hidden', active);
      if (active) {
        this.setDrawerOpen(false);
        this.setOpenTray(null);
        this.lastPlacementActive = false;
        this.placeBanner.classList.add('hidden');
      }
      this.refreshScanBannerCopy(statusText);
      this.refreshEggTapLure();
    }
    if (statusText !== undefined && this.lastScanStatusText !== statusText) {
      this.lastScanStatusText = statusText;
      if (!this.littleExplorerMode) {
        this.scanStatusText.textContent = statusText;
      }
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
    this.refreshEggTapLure();

    let nextPrompt = this.littleExplorerMode ? '🎯 🪺 👇' : '🎯 Aim at the floor & tap to place!';
    let nextLabel = this.littleExplorerMode
      ? '📍 ✅'
      : reticleLocked
        ? '📍 Place Nest Here!'
        : '📍 Place In Front';
    if (variant === 'lock_floor_for_scan') {
      nextPrompt = this.littleExplorerMode ? '🎯 🔍 👇' : '🎯 Step 1/2: Aim at the floor & tap!';
      nextLabel = this.littleExplorerMode
        ? '🔍 ✅'
        : reticleLocked
          ? '📍 Lock Floor & Scan!'
          : '📍 Start Scan Here';
    } else if (variant === 'align_saved_room') {
      nextPrompt = this.littleExplorerMode ? '🏠 🪺 👇' : '💾 Line up the room outline & tap!';
      nextLabel = this.littleExplorerMode
        ? '📍 ✅'
        : reticleLocked
          ? '📍 Align & Place!'
          : '📍 Place & Load Room';
    } else if (variant === 'place_photo_nest') {
      nextPrompt = this.littleExplorerMode ? '🪺 👇' : '📍 Tap the floor to move the Nest!';
      nextLabel = this.littleExplorerMode ? '✅' : '✅ Keep Here';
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
    this.overlayRoot.dataset.species = speciesId;
    const cfg = getSpeciesConfig(speciesId);
    const isFlyer = cfg.locomotionMode === 'flying';
    const isTrike = speciesId === 'trike_baby';
    const isBrachio = speciesId === 'brachio_baby';

    for (const [sid, btn] of this.speciesButtons.entries()) {
      btn.classList.toggle('active', sid === speciesId);
    }

    this.mobileSpeciesImg.src = cfg.portraitPath;
    this.mobileSpeciesImg.alt = cfg.shortName;
    this.mobileSpeciesLabel.textContent = shortSpeciesLabel(speciesId);
    const mobileRing = this.hudRoot.querySelector('#tab-mobile-species-ring');
    if (mobileRing) {
      mobileRing.className = `portrait-orb-img-wrap species-ring-${speciesId}`;
    }

    this.aerialRow.classList.toggle('hidden', !isFlyer);
    this.trikeRow.classList.toggle('hidden', !isTrike);
    this.brachioRow.classList.toggle('hidden', !isBrachio);
    this.tableHideBtn.classList.toggle('hidden', isFlyer || isBrachio);
    this.refreshRoomActionButtons();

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

    this.setOpenTray(null);
    this.lastUnlocksKey = '';
    this.refreshDockVisuals();
    if (this.lastSyncedProfile && this.lastSyncedProfile.speciesId === speciesId) {
      this.syncProfileUnlocks(this.lastSyncedProfile);
    }
  }

  public setWinterMode(active: boolean): void {
    this.winterSeasonActive = active;
    this.lastUnlocksKey = '';
    if (!active && this.activeTool === 'snowball') {
      this.setActiveTool('hand');
    }
    this.refreshDockVisuals();
    if (this.lastSyncedProfile) {
      this.syncProfileUnlocks(this.lastSyncedProfile);
    }
  }

  public setActiveTool(tool: DesktopTool): void {
    this.activeTool = tool;
    this.refreshDockVisuals();
  }

  public getActiveTool(): DesktopTool {
    return this.activeTool;
  }

  public setRoomActionAvailability(opts: {
    hasCouch: boolean;
    hasHighRoost: boolean;
    hasWallCling: boolean;
  }): void {
    if (
      this.hasCouchRoom === opts.hasCouch &&
      this.hasHighRoostRoom === opts.hasHighRoost &&
      this.hasWallClingRoom === opts.hasWallCling
    ) {
      return;
    }
    this.hasCouchRoom = opts.hasCouch;
    this.hasHighRoostRoom = opts.hasHighRoost;
    this.hasWallClingRoom = opts.hasWallCling;
    this.refreshRoomActionButtons();
  }

  private refreshRoomActionButtons(): void {
    const isBrachio = this.activeSpeciesId === 'brachio_baby';
    const isFlyer = getSpeciesConfig(this.activeSpeciesId).locomotionMode === 'flying';
    this.couchBtn.classList.toggle('hidden', !this.hasCouchRoom || isBrachio);
    this.highRoostBtn.classList.toggle('hidden', !this.hasHighRoostRoom || !isFlyer);
    this.wallClingBtn.classList.toggle('hidden', !this.hasWallClingRoom || !isFlyer);
  }

  public setScreenPerchActive(active: boolean): void {
    this.perchBtn.classList.toggle('active', active);
    this.perchBtn.innerHTML = active
      ? `<span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Release Perch</span>`
      : `<span class="tab-chip-emoji">${getActionIconHtml('perch_hand')}</span><span class="tab-chip-text">Perch Close</span>`;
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

  public setFriendsTrayOpen(open: boolean): void {
    this.friendsTrayOpen = open && this.lastHatchedCount >= 2;
    this.friendsTray.classList.toggle('hidden', !this.friendsTrayOpen);
    this.playdateBtn.setAttribute('aria-expanded', String(this.friendsTrayOpen));
    if (this.friendsTrayOpen) {
      this.setDrawerOpen(false);
      this.setOpenTray(null);
    }
  }

  public syncPlaydateState(
    active: boolean,
    hatchedCount: number,
    activeIds?: readonly SpeciesId[],
    hatchedIds?: readonly SpeciesId[],
    leadId?: SpeciesId,
  ): void {
    this.lastHatchedCount = hatchedCount;
    const activeList = activeIds ?? [];
    const hatchedList = hatchedIds ?? [];
    const key = `${active ? 1 : 0}:${hatchedCount}:${activeList.join(',')}:${hatchedList.join(',')}:${leadId ?? ''}`;
    if (this.lastPlaydateKey === key) return;
    this.lastPlaydateKey = key;
    this.playdateBtn.classList.toggle('active', active);
    this.playdateBtn.classList.toggle('locked', hatchedCount < 2);
    this.playdateRow.classList.toggle('hidden', !active);
    if (hatchedCount < 2 && this.friendsTrayOpen) {
      this.setFriendsTrayOpen(false);
    }
    const activeCount = activeList.length;
    this.playdateLabelEl.textContent = !active
      ? 'Friends'
      : activeCount >= hatchedCount
        ? 'All'
        : `${activeCount}`;

    for (const [sid, btn] of this.friendButtons.entries()) {
      const isHatched = hatchedList.length === 0 || hatchedList.includes(sid);
      const isIn = activeList.includes(sid);
      const isLead = sid === leadId;
      btn.classList.toggle('is-in-room', isIn);
      btn.classList.toggle('is-lead', isLead);
      btn.classList.toggle('is-unhatched', !isHatched);
      btn.disabled = !isHatched;
      const badge = btn.querySelector(`[data-tab-friend-badge="${sid}"]`);
      if (badge) {
        badge.textContent = !isHatched ? '🥚' : isLead && isIn ? '⭐' : isIn ? '✓' : '+';
      }
    }
    this.friendsAllBtn.classList.toggle('active', active && activeCount >= hatchedCount && hatchedCount >= 2);
    this.friendsSoloBtn.classList.toggle('active', !active);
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
    this.topPhotoBtn.classList.toggle('hidden', !opts.showSavePhoto);
    this.clearRoomBtn.classList.toggle('hidden', !this.hasSavedRoom || !opts.showRoomScan);
  }

  public setHint(text: string, opts?: HintDisplayOptions): void {
    this.hintCtrl.setHint(text, opts);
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

  public showCelebrationToast(text: string, durationMs = 3000, opts?: CelebrationToastOptions): void {
    // Priority FIFO queue (max 3) so Milestone, Level-Up & Nest Bloom never overwrite each other in 0ms!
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

  /**
   * Gently beacons the permanent fixed Toy Dock slot matching an active Dino Desire / Milestone
   * WITHOUT ever moving or reordering buttons (A5 spatial permanence + Mayer visual signaling).
   */
  public setDesireDockBeacon(slot: DockBeaconTarget | null): void {
    if (this.lastDesireBeacon === slot) return;
    this.lastDesireBeacon = slot;
    for (const [id, btn] of this.slotButtons.entries()) {
      btn.classList.toggle('is-desire-beacon', slot === id);
    }
    this.funToggleBtn.classList.toggle('is-desire-beacon', slot === 'fun');
  }

  /**
   * Deep bi-directional Desire breadcrumb: lights up the fixed Dock slot AND carries the calm
   * golden beacon into the open Toy Mini-Tray and Fun Drawer (tab + exact gimmick tile) so
   * pre-readers can follow the glow straight from the dino's Thought Bubble to the exact button!
   */
  public setDesireTarget(target: DesireActionTarget | null): void {
    const key = target
      ? `${target.dockSlot}:${target.trayTool ?? ''}:${target.funTab ?? ''}:${target.funAction ?? ''}`
      : '';
    if (this.lastDesireTargetKey === key) return;
    this.lastDesireTargetKey = key;
    this.activeDesireTarget = target;
    this.setDesireDockBeacon(target?.dockSlot ?? null);

    // Sync any currently open mini-tray buttons
    for (const btn of this.toolTrayEl.querySelectorAll<HTMLButtonElement>('[data-tray-tool]')) {
      btn.classList.toggle(
        'is-desire-beacon',
        Boolean(target?.trayTool && btn.dataset.trayTool === target.trayTool),
      );
    }

    // Sync Fun Drawer tabs + exact action buttons
    const funTab = target?.funTab ?? null;
    const funAct = target?.funAction ?? null;
    this.funTabs.get('play')?.classList.toggle('is-desire-beacon', funTab === 'play');
    this.funTabs.get('dressup')?.classList.toggle('is-desire-beacon', funTab === 'dressup');
    this.tableHideBtn.classList.toggle('is-desire-beacon', funAct === 'table_hide');
    this.brachioPeekBtn.classList.toggle(
      'is-desire-beacon',
      funAct === 'brachio_peek' || (funAct === 'table_hide' && this.activeSpeciesId === 'brachio_baby'),
    );
    this.hoopsBtn.classList.toggle('is-desire-beacon', funAct === 'hoops');
    this.perchBtn.classList.toggle('is-desire-beacon', funAct === 'perch');
    this.napBtn.classList.toggle('is-desire-beacon', funAct === 'nap');
    this.xylophoneBtn.classList.toggle('is-desire-beacon', funAct === 'xylophone');
    this.groomBtn.classList.toggle('is-desire-beacon', funAct === 'groom');
    this.frillGroomBtn.classList.toggle('is-desire-beacon', funAct === 'groom');
    this.brachioGroomBtn.classList.toggle('is-desire-beacon', funAct === 'groom');
    this.partyBtn.classList.toggle('is-desire-beacon', funAct === 'party_dance');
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

  /** Updates the live zero-text mood/activity micro-badge on a Dino Portrait Medallion. */
  public setPortraitMicroBadge(speciesId: SpeciesId, badge: PortraitMicroBadge | null): void {
    const key = badge ? `${badge.emoji}:${badge.tone}` : '';
    if (this.cachedPortraitBadges.get(speciesId) === key) return;
    this.cachedPortraitBadges.set(speciesId, key);

    const applyToEl = (el: HTMLSpanElement | null | undefined) => {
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
    };
    applyToEl(this.portraitBadgeEls.get(speciesId));
    if (speciesId === this.activeSpeciesId) {
      applyToEl(this.mobileBadgeEl);
    }
  }

  /** Lights up pulsing ✨ NEW breadcrumbs on 🎭 Fun -> Tab -> newly unlocked Trick/Wearable/Xylophone! */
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

  public openFunTab(tab: FunDrawerTab): void {
    this.setDrawerOpen(true);
    this.setFunTab(tab);
  }

  private refreshNewUnlockBadges(): void {
    const hasPlayNew = this.newTrickIds.size > 0 || this.newXylophone;
    const hasDressNew = this.newWearableIds.size > 0;
    this.funToggleBtn.classList.toggle('has-new-unlock', hasPlayNew || hasDressNew);
    this.funTabs.get('play')?.classList.toggle('has-new-unlock', hasPlayNew);
    this.funTabs.get('dressup')?.classList.toggle('has-new-unlock', hasDressNew);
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
    const progress = getBondProgress(profile);
    const pct = Math.round(progress.progress01 * 100);
    const stampsCount = profile.bondV3?.stampsToday?.length ?? 0;
    const hasPendingMs = Boolean(progress.pendingMilestone);
    const hasReunionSpark = (profile.bondV3?.reunionBank ?? 0) > 0;
    const key = `${this.littleExplorerMode ? 1 : 0}:${this.winterSeasonActive ? 1 : 0}:${profile.speciesId}:${profile.hatched}:${profile.bondLevel}:${pct}:${progress.keepsakeTier}:${stampsCount}:${hasPendingMs}:${hasReunionSpark}:${profile.equippedHat ?? ''}:${profile.equippedNeck ?? ''}:${profile.equippedFace ?? ''}:${profile.unlockedTricks.join(',')}:${profile.unlockedWearables.join(',')}`;
    if (this.lastUnlocksKey === key) return;
    this.lastUnlocksKey = key;
    this.lastProfileHatched = profile.hatched;
    this.refreshEggTapLure();

    this.bondBadgeLabel.textContent = this.littleExplorerMode
      ? formatLittleExplorerBondBadge({
          hatched: profile.hatched,
          level: profile.bondLevel,
          pendingMilestoneEmoji: progress.pendingMilestone?.emoji ?? null,
          keepsakeTier: progress.keepsakeTier,
          stampsCount,
        })
      : !profile.hatched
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
    this.bondBadge.classList.toggle('reunion-spark-active', profile.hatched && hasReunionSpark);

    // Zero lock-wall frustration: show only unlocked items + 1 animated "Next Surprise!" gift tile!
    const xyloUnlocked = profile.hatched && isXylophoneUnlocked(profile.bondLevel);
    this.xylophoneBtn.classList.toggle('hidden', !xyloUnlocked);

    for (const meta of TRICK_CATALOG) {
      const btn = this.trickButtons.get(meta.id);
      if (!btn) continue;
      const unlocked = profile.hatched && profile.unlockedTricks.includes(meta.id);
      btn.classList.toggle('hidden', !unlocked);
    }

    const nextTrick = getNextMysteryTrick(profile);
    this.mysteryTrickBtn.classList.toggle('hidden', !nextTrick);
    if (nextTrick) {
      this.mysteryTrickBtn.innerHTML =
        nextTrick.remainingLockedCount > 1
          ? `<span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Surprise</span>`
          : `<span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Final Surprise</span>`;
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
    this.clearWearablesBtn.classList.toggle('hidden', !profile.hatched || equippedCount < 2);
    this.dressupSetsSection.classList.toggle('hidden', visibleSetCount === 0);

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
    this.mysteryWearableBtn.classList.toggle('hidden', !nextWearable);
    if (nextWearable) {
      this.mysteryWearableBtn.innerHTML = `<span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Outfit</span>`;
    }
    this.dressupEmptyNote.classList.toggle('hidden', unlockedWearableCount > 0 || !profile.hatched);
  }

  public setTimeOfDayState(visible: boolean, emoji: string, label: string): void {
    this.timeOfDayBtn.classList.toggle('hidden', !visible);
    if (this.timeOfDayBtn.textContent !== emoji) {
      this.timeOfDayBtn.textContent = emoji;
    }
    const title = `Room Time of Day: ${label}`;
    if (this.timeOfDayBtn.title !== title) {
      this.timeOfDayBtn.title = title;
      this.timeOfDayBtn.setAttribute('aria-label', title);
    }
  }
}
