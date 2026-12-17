import {
  AutoHideHintController,
  computePlaydateSyncKey,
  computeProfileUnlockSyncKey,
  formatBondBadgeViewModel,
  resolveToastDisplay,
  ToastQueue,
  ToyDockState,
  TwoTapConfirmMachine,
  type HintDisplayOptions,
  type SubTraySlotId,
} from '../core/hud/hudState.ts';
import {
  getNextMysteryTrick,
  getNextMysteryWearable,
  KID_TOOL_META,
  WEARABLE_SLOT_ORDER,
  type CelebrationToastOptions,
  type DesireActionTarget,
  type DesktopTool,
  type DockBeaconTarget,
  type FunActionBeaconId,
  type FunDrawerTab,
  type KidToolId,
  type PortraitMicroBadge,
  type ToyDockSlotId,
} from '../core/hud/kidMenu.ts';
import type { HandPerchSide } from '../core/brain/petBrain.ts';
import { isXylophoneUnlocked } from '../core/domain/bondProgression.ts';
import { getPetDisplayName, TRICK_CATALOG, type PetProfile, type TrickId } from '../core/domain/petState.ts';
import {
  COSTUME_SETS,
  getEffectiveOutfit,
  isCostumeSetEquipped,
  isWearableAvailableForSpecies,
  WEARABLE_CATALOG,
  type CostumeSetId,
  type WearableId,
  type WearableSlot,
} from '../core/domain/wearables.ts';
import type { PetRosterSave } from '../core/persistence/saveStore.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { FriendsTrayView } from './friendsTray.ts';
import { getActionIconHtml, getToolIconHtml } from './itemIcons.ts';
import { attachXrDomOverlayGuard, createWindowTimerAdapter } from './modals/modalShell.ts';
import {
  buildDesktopMarkup,
  buildHandheldMarkup,
  shortSpeciesLabel,
  type PlayroomHudLayout,
} from './playroomHudMarkup.ts';

export type { PlayroomHudLayout };

export type PlacementBannerVariant =
  | 'place'
  | 'lock_floor_for_scan'
  | 'align_saved_room'
  | 'place_photo_nest';

export interface PlayroomHudModeConfig {
  showMoveNest: boolean;
  showRoomScan: boolean;
  showEditPhotoRoom?: boolean;
  showTogglePhotoBg?: boolean;
  photoBgActive?: boolean;
  showSnapPlayroom?: boolean;
  showSavePhoto?: boolean;
}

export interface PlayroomHudCallbacks {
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
  onToggleHandPerch?: (side: HandPerchSide) => boolean;
  onToggleScreenPerch?: () => boolean;
  onClapRecall: () => void;
  onSpawnThermal: () => void;
  onSpawnHoops: () => void;
  onGroomPreen: () => void;
  onHighRoost?: () => void;
  onWallCling?: () => void;
  onCommandTakeoff: () => void;
  onPlaySpar: () => void;
  onSpawnMelonBowling: () => void;
  onBrachioTablePeek: () => void;
  onBrachioNeckHug: () => void;
  onBrachioStompDance: () => void;
  onToggleNap: () => void;
  onHappyHop: () => void;
  onToggleCouchHop?: () => void;
  onToggleTableHide: () => void;
  onToggleXylophone: () => void;
  onTriggerToyBasket?: () => void;
  onToggleMute: () => boolean;
  onToggleRoomDebug?: () => boolean;
  onTogglePhotoBackdrop?: () => boolean;
  onCycleTimeOfDay?: () => void;
  onCapturePhoto?: () => void;
  onResetEgg: () => void;
  onExit: () => void;
  onOpenStampCard: () => void;
  onShowcaseGreet?: () => void;
  // Handheld AR & Photo Playroom callbacks
  onStartMoveNest?: () => void;
  onConfirmPlaceNest?: () => void;
  onFinishRoomScan?: () => void;
  onClearSavedRoom?: () => void;
  onEditPhotoRoom?: () => void;
  onSnapCameraPlayroom?: () => void;
  // UI feedback cues
  onUiPop?: (pitchScale?: number) => void;
  onUiOpen?: () => void;
  onUiMystery?: () => void;
}

interface HudSurfacePeerSync {
  readonly syncActiveSpecies: (speciesId: SpeciesId) => void;
  readonly syncActiveTool: (tool: DesktopTool) => void;
  readonly syncMuted: (muted: boolean) => void;
  readonly syncRoomDebug: (enabled: boolean) => void;
}

/**
 * Internal single-layout DOM surface (`'desktop'` or `'handheld'` WebXR `dom-overlay`)
 * managed exclusively by the unified `PlayroomHud` seam below.
 */
class PlayroomHudSurface {
  public readonly layout: PlayroomHudLayout;
  public readonly overlayRoot: HTMLDivElement;
  public readonly touchStage: HTMLDivElement;

  private readonly callbacks: PlayroomHudCallbacks;
  private readonly peerSync: HudSurfacePeerSync;
  private readonly hudRoot: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;
  private readonly hintCtrl: AutoHideHintController;
  private readonly bondToast: HTMLDivElement;
  private readonly toastQueue = new ToastQueue();
  private toastTimer: number | null = null;
  private bondPulseTimer: number | null = null;

  private readonly dockState: ToyDockState;
  private readonly resetConfirm: TwoTapConfirmMachine<'reset'>;
  private readonly clearRoomConfirm: TwoTapConfirmMachine<'clear_room'>;

  private readonly dockWrap: HTMLDivElement;
  private readonly toolTrayEl: HTMLDivElement;
  private readonly funDrawer: HTMLDivElement;
  private readonly funToggleBtn: HTMLButtonElement;
  private readonly funTabs = new Map<FunDrawerTab, HTMLButtonElement>();
  private readonly funPanels = new Map<FunDrawerTab, HTMLDivElement>();
  private readonly slotButtons = new Map<ToyDockSlotId, HTMLButtonElement>();
  private readonly speciesButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly speciesNameEls = new Map<SpeciesId, HTMLElement>();
  private readonly speciesDisplayNames = new Map<SpeciesId, string>();
  private readonly portraitBadgeEls = new Map<SpeciesId, HTMLSpanElement>();
  private readonly cachedPortraitBadges = new Map<SpeciesId, { emoji: string; tone: string }>();
  private readonly trickButtons = new Map<TrickId, HTMLButtonElement>();
  private readonly wearableButtons = new Map<WearableId, HTMLButtonElement>();
  private readonly costumeSetButtons = new Map<CostumeSetId, HTMLButtonElement>();
  private readonly wearableSlotRows = new Map<WearableSlot, HTMLDivElement>();

  private readonly bondBadgeBtn: HTMLButtonElement;
  private readonly bondBadgeLabel: HTMLSpanElement;
  private readonly bondBarFill: HTMLDivElement;
  private readonly playdateBtn: HTMLButtonElement;
  private readonly playdateLabelEl: HTMLSpanElement;
  private readonly friendsTray: FriendsTrayView;
  private readonly playdateSec: HTMLDivElement;
  private readonly aerialSec: HTMLDivElement;
  private readonly trikeSec: HTMLDivElement;
  private readonly brachioSec: HTMLDivElement;
  private readonly mysteryTrickBtn: HTMLButtonElement;
  private readonly mysteryWearableBtn: HTMLButtonElement;
  private readonly dressupEmptyNote: HTMLDivElement;
  private readonly dressupSetsSection: HTMLDivElement;
  private readonly clearWearablesBtn: HTMLButtonElement;
  private readonly eggLureEl: HTMLDivElement;

  private readonly muteBtn: HTMLButtonElement;
  private readonly timeOfDayBtn: HTMLButtonElement;
  private readonly topPhotoBtn: HTMLButtonElement;
  private readonly partyBtn: HTMLButtonElement;
  private readonly hoopsBtn: HTMLButtonElement;
  private readonly pteroGroomBtn: HTMLButtonElement;
  private readonly trikeGroomBtn: HTMLButtonElement;
  private readonly brachioGroomBtn: HTMLButtonElement;
  private readonly brachioPeekBtn: HTMLButtonElement;
  private readonly highRoostBtn: HTMLButtonElement;
  private readonly wallClingBtn: HTMLButtonElement;
  private readonly napBtn: HTMLButtonElement;
  private readonly couchBtn: HTMLButtonElement;
  private readonly tableHideBtn: HTMLButtonElement;
  private readonly xylophoneBtn: HTMLButtonElement;
  private readonly toyBasketBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  // Desktop-only optional controls
  private readonly stateReadout: HTMLSpanElement | null = null;
  private readonly devToggleBtn: HTMLButtonElement | null = null;
  private readonly devPopover: HTMLDivElement | null = null;
  private readonly debugBtn: HTMLButtonElement | null = null;
  private readonly photoBgBtn: HTMLButtonElement | null = null;
  private readonly rightPerchBtn: HTMLButtonElement | null = null;
  private readonly leftPerchBtn: HTMLButtonElement | null = null;

  // Handheld-only optional controls
  private readonly screenPerchBtn: HTMLButtonElement | null = null;
  private readonly roomTabBtn: HTMLButtonElement | null = null;
  private readonly bottomArea: HTMLDivElement | null = null;
  private readonly dockToggleBtn: HTMLButtonElement | null = null;
  private readonly moveNestBtn: HTMLButtonElement | null = null;
  private readonly scanBanner: HTMLDivElement | null = null;
  private readonly scanTitleEl: HTMLDivElement | null = null;
  private readonly scanStatusText: HTMLDivElement | null = null;
  private readonly scanDoneBtn: HTMLButtonElement | null = null;
  private readonly placeBanner: HTMLDivElement | null = null;
  private readonly placePromptSpan: HTMLSpanElement | null = null;
  private readonly placeConfirmBtn: HTMLButtonElement | null = null;
  private readonly scanBtn: HTMLButtonElement | null = null;
  private readonly clearRoomBtn: HTMLButtonElement | null = null;
  private readonly editPhotoRoomBtn: HTMLButtonElement | null = null;
  private readonly togglePhotoBgBtn: HTMLButtonElement | null = null;
  private readonly snapPlayroomBtn: HTMLButtonElement | null = null;
  private readonly snapPhotoBtn: HTMLButtonElement | null = null;
  private readonly speciesGroupEl: HTMLDivElement | null = null;
  private readonly mobileSpeciesToggleBtn: HTMLButtonElement | null = null;
  private readonly mobileSpeciesImg: HTMLImageElement | null = null;
  private readonly mobileSpeciesLabel: HTMLSpanElement | null = null;
  private readonly mobileSpeciesRing: HTMLSpanElement | null = null;
  private readonly mobileBadgeEl: HTMLSpanElement | null = null;

  private readonly newTrickIds = new Set<TrickId>();
  private readonly newWearableIds = new Set<WearableId>();
  private newXylophone = false;

  private littleExplorerMode = false;
  private isSwitchingSpecies = false;
  private drawerOpen = false;
  private devPopoverOpen = false;
  private activeFunTab: FunDrawerTab = 'play';
  private dockCollapsed = false;
  private mobileSpeciesFanOpen = false;
  private lastHatchedCount = 0;
  private lastProfileHatched = false;
  private lastSyncedProfile: PetProfile | null = null;
  private lastDesireBeacon: DockBeaconTarget | null = null;
  private activeDesireTarget: DesireActionTarget | null = null;
  private cachedDesireDockSlot: DockBeaconTarget | null = null;
  private cachedDesireTrayTool: KidToolId | null = null;
  private cachedDesireFunTab: 'play' | 'dressup' | null = null;
  private cachedDesireFunAction: FunActionBeaconId | null = null;
  private lastUnlocksKey = '';
  private lastPlaydateKey = '';
  private lastPhotoReady = false;
  private hasSavedPhotoBackdrop = false;
  private hasSavedRoom = false;
  private showRoomScanControls = true;
  private hasCouchRoom: boolean;
  private hasHighRoostRoom: boolean;
  private hasWallClingRoom: boolean;

  private lastPlacementActive: boolean | null = null;
  private lastReticleLocked: boolean | null = null;
  private lastPlacementVariant: PlacementBannerVariant | null = null;
  private lastScanPhaseActive: boolean | null = null;
  private lastScanStatusText = '';

  private readonly handleWindowKeydown: ((ev: KeyboardEvent) => void) | null = null;
  private readonly cleanups: Array<() => void> = [];
  private disposed = false;

  constructor(
    container: HTMLElement,
    initialSpeciesId: SpeciesId,
    layout: PlayroomHudLayout,
    callbacks: PlayroomHudCallbacks,
    peerSync: HudSurfacePeerSync,
  ) {
    this.layout = layout;
    this.callbacks = callbacks;
    this.peerSync = peerSync;
    this.dockState = new ToyDockState(initialSpeciesId, false);
    this.hasCouchRoom = layout === 'desktop';
    this.hasHighRoostRoom = layout === 'desktop';
    this.hasWallClingRoom = layout === 'desktop';

    const timerAdapter = createWindowTimerAdapter();
    this.resetConfirm = new TwoTapConfirmMachine<'reset'>({
      timeoutMs: layout === 'handheld' ? 4500 : 4200,
      timer: timerAdapter,
      onChange: (state) => this.renderResetConfirmVisual(state.armedKey === 'reset'),
    });
    this.clearRoomConfirm = new TwoTapConfirmMachine<'clear_room'>({
      timeoutMs: 4200,
      timer: timerAdapter,
      onChange: (state) => this.renderClearRoomConfirmVisual(state.armedKey === 'clear_room'),
    });

    this.touchStage = document.createElement('div');
    this.touchStage.className = 'tablet-touch-stage';

    if (layout === 'handheld') {
      this.overlayRoot = document.createElement('div');
      this.overlayRoot.id = 'xr-dom-overlay';
      this.overlayRoot.className = 'xr-dom-overlay hidden';
      this.overlayRoot.dataset.species = initialSpeciesId;
      this.overlayRoot.appendChild(this.touchStage);

      this.hudRoot = document.createElement('div');
      this.hudRoot.className = 'tablet-ar-hud';
      this.hudRoot.innerHTML = buildHandheldMarkup(initialSpeciesId);
      this.overlayRoot.appendChild(this.hudRoot);
      container.appendChild(this.overlayRoot);

      this.hintEl = this.hudRoot.querySelector('#tab-hint-pill') as HTMLDivElement;
      this.bondToast = this.hudRoot.querySelector('#tab-bond-toast') as HTMLDivElement;

      this.screenPerchBtn = this.hudRoot.querySelector('[data-hud-action="screen_perch"]');
      this.roomTabBtn = this.hudRoot.querySelector('[data-hud-el="room-tab-btn"]');
      this.bottomArea = this.hudRoot.querySelector('#tab-bottom-area');
      this.dockToggleBtn = this.hudRoot.querySelector('#tab-dock-toggle');
      this.moveNestBtn = this.hudRoot.querySelector('#tab-move-nest');
      this.scanBanner = this.hudRoot.querySelector('#tab-scan-banner');
      this.scanTitleEl = this.hudRoot.querySelector('#tab-scan-title');
      this.scanStatusText = this.hudRoot.querySelector('#tab-scan-status');
      this.scanDoneBtn = this.hudRoot.querySelector('#tab-scan-done');
      this.placeBanner = this.hudRoot.querySelector('#tab-place-banner');
      this.placePromptSpan = this.hudRoot.querySelector('#tab-place-prompt');
      this.placeConfirmBtn = this.hudRoot.querySelector('#tab-place-confirm');
      this.scanBtn = this.hudRoot.querySelector('[data-hud-el="room-scan"]');
      this.clearRoomBtn = this.hudRoot.querySelector('[data-hud-el="clear-room"]');
      this.editPhotoRoomBtn = this.hudRoot.querySelector('[data-hud-el="edit-photo-room"]');
      this.togglePhotoBgBtn = this.hudRoot.querySelector('[data-hud-el="toggle-photo-bg"]');
      this.snapPlayroomBtn = this.hudRoot.querySelector('[data-hud-el="snap-playroom"]');
      this.snapPhotoBtn = this.hudRoot.querySelector('[data-hud-el="snap-photo"]');
      this.speciesGroupEl = this.hudRoot.querySelector('#tab-species-group');
      this.mobileSpeciesToggleBtn = this.hudRoot.querySelector('#tab-mobile-species-toggle');
      this.mobileSpeciesImg = this.hudRoot.querySelector('#tab-mobile-species-img');
      this.mobileSpeciesLabel = this.hudRoot.querySelector('#tab-mobile-species-label');
      this.mobileSpeciesRing = this.hudRoot.querySelector('#tab-mobile-species-ring');
      this.mobileBadgeEl = this.hudRoot.querySelector('#tab-mobile-portrait-badge');
    } else {
      this.hintEl = document.createElement('div');
      this.hintEl.className = 'hint-banner hidden hint-faded';
      container.appendChild(this.hintEl);

      this.overlayRoot = document.createElement('div');
      this.overlayRoot.className = 'desktop-hud hidden';
      this.overlayRoot.dataset.species = initialSpeciesId;
      this.overlayRoot.innerHTML = buildDesktopMarkup(initialSpeciesId);
      container.appendChild(this.overlayRoot);
      this.hudRoot = this.overlayRoot;

      this.bondToast = document.createElement('div');
      this.bondToast.className = 'bond-toast hidden';
      container.appendChild(this.bondToast);

      this.stateReadout = this.hudRoot.querySelector('#dino-state-readout');
      this.devToggleBtn = this.hudRoot.querySelector('#hud-dev-toggle');
      this.devPopover = this.hudRoot.querySelector('#desktop-dev-popover');
      this.debugBtn = this.hudRoot.querySelector('#hud-mesh');
      this.photoBgBtn = this.hudRoot.querySelector('#hud-photo-bg');
      this.rightPerchBtn = this.hudRoot.querySelector('[data-hud-action="perch_right"]');
      this.leftPerchBtn = this.hudRoot.querySelector('[data-hud-action="perch_left"]');
    }

    this.hintCtrl = new AutoHideHintController({
      ...timerAdapter,
      onRender: (text, visible) => {
        if (this.disposed) return;
        this.hintEl.textContent = text;
        this.hintEl.classList.toggle('hint-faded', !visible);
      },
    });

    // Shared DOM element bindings
    this.dockWrap = this.hudRoot.querySelector('[data-hud-el="dock"]') as HTMLDivElement;
    this.toolTrayEl = this.hudRoot.querySelector('[data-hud-el="tool-tray"]') as HTMLDivElement;
    this.funDrawer = this.hudRoot.querySelector('[data-hud-el="fun-drawer"]') as HTMLDivElement;
    this.funToggleBtn = this.hudRoot.querySelector('[data-hud-el="fun-toggle"]') as HTMLButtonElement;
    this.bondBadgeBtn = this.hudRoot.querySelector('[data-hud-el="bond-badge"]') as HTMLButtonElement;
    this.bondBadgeLabel = this.hudRoot.querySelector('[data-hud-el="bond-label"]') as HTMLSpanElement;
    this.bondBarFill = this.hudRoot.querySelector('[data-hud-el="bond-fill"]') as HTMLDivElement;
    this.playdateBtn = this.hudRoot.querySelector('[data-hud-el="playdate-btn"]') as HTMLButtonElement;
    this.playdateLabelEl = this.hudRoot.querySelector('[data-hud-el="playdate-label"]') as HTMLSpanElement;
    this.playdateSec = this.hudRoot.querySelector('[data-hud-el="playdate-sec"]') as HTMLDivElement;
    this.aerialSec = this.hudRoot.querySelector('[data-hud-el="aerial-sec"]') as HTMLDivElement;
    this.trikeSec = this.hudRoot.querySelector('[data-hud-el="trike-sec"]') as HTMLDivElement;
    this.brachioSec = this.hudRoot.querySelector('[data-hud-el="brachio-sec"]') as HTMLDivElement;
    this.mysteryTrickBtn = this.hudRoot.querySelector('[data-hud-el="mystery-trick"]') as HTMLButtonElement;
    this.mysteryWearableBtn = this.hudRoot.querySelector(
      '[data-hud-el="mystery-wearable"]',
    ) as HTMLButtonElement;
    this.dressupEmptyNote = this.hudRoot.querySelector('[data-hud-el="dressup-empty"]') as HTMLDivElement;
    this.dressupSetsSection = this.hudRoot.querySelector(
      '[data-hud-el="dressup-sets-sec"]',
    ) as HTMLDivElement;
    this.clearWearablesBtn = this.hudRoot.querySelector(
      '[data-hud-el="clear-wearables"]',
    ) as HTMLButtonElement;
    this.eggLureEl = this.hudRoot.querySelector('[data-hud-el="egg-lure"]') as HTMLDivElement;

    this.friendsTray = new FriendsTrayView(
      {
        extraClass: layout === 'handheld' ? 'tab-friends-tray' : 'hud-friends-tray',
        ariaLabel: layout === 'handheld' ? 'Invite Friends to Playdate' : 'Choose Playdate Friends',
        compactNames: true,
        webXrOverlayGuard: layout === 'handheld',
      },
      {
        onToggleMember: (sid) => callbacks.onTogglePlaydateMember?.(sid),
        onInviteAll: () => callbacks.onInviteAllPlaydate?.() ?? callbacks.onTogglePlaydate(),
        onSolo: () => callbacks.onSoloPlaydate?.(),
        onUiPop: (pitchScale) => callbacks.onUiPop?.(pitchScale),
        onOpenChange: (open) => {
          this.playdateBtn.setAttribute('aria-expanded', String(open));
          if (open) {
            this.setDrawerOpen(false);
            this.setDevPopoverOpen(false);
            this.setOpenTray(null);
          }
        },
      },
    );
    const friendsSlot = this.hudRoot.querySelector('[data-hud-friends-slot]');
    friendsSlot?.replaceWith(this.friendsTray.root);

    this.muteBtn = this.hudRoot.querySelector('[data-hud-el="mute"]') as HTMLButtonElement;
    this.timeOfDayBtn = this.hudRoot.querySelector('[data-hud-el="time-of-day"]') as HTMLButtonElement;
    this.topPhotoBtn = this.hudRoot.querySelector('[data-hud-el="top-photo"]') as HTMLButtonElement;
    this.partyBtn = this.hudRoot.querySelector('[data-hud-action="party"]') as HTMLButtonElement;
    this.hoopsBtn = this.hudRoot.querySelector('[data-hud-action="hoops"]') as HTMLButtonElement;
    this.pteroGroomBtn = this.hudRoot.querySelector('[data-hud-action="groom_ptero"]') as HTMLButtonElement;
    this.trikeGroomBtn = this.hudRoot.querySelector('[data-hud-action="groom_trike"]') as HTMLButtonElement;
    this.brachioGroomBtn = this.hudRoot.querySelector(
      '[data-hud-action="groom_brachio"]',
    ) as HTMLButtonElement;
    this.brachioPeekBtn = this.hudRoot.querySelector('[data-hud-action="brachio_peek"]') as HTMLButtonElement;
    this.highRoostBtn = this.hudRoot.querySelector('[data-hud-action="high_roost"]') as HTMLButtonElement;
    this.wallClingBtn = this.hudRoot.querySelector('[data-hud-action="wall_cling"]') as HTMLButtonElement;
    this.napBtn = this.hudRoot.querySelector('[data-hud-action="nap"]') as HTMLButtonElement;
    this.couchBtn = this.hudRoot.querySelector('[data-hud-action="couch"]') as HTMLButtonElement;
    this.tableHideBtn = this.hudRoot.querySelector('[data-hud-action="table_hide"]') as HTMLButtonElement;
    this.xylophoneBtn = this.hudRoot.querySelector('[data-hud-action="xylophone"]') as HTMLButtonElement;
    this.toyBasketBtn = this.hudRoot.querySelector('[data-hud-action="toy_basket"]') as HTMLButtonElement;
    this.resetBtn = this.hudRoot.querySelector('[data-hud-el="reset-egg"]') as HTMLButtonElement;

    for (const row of this.hudRoot.querySelectorAll<HTMLDivElement>('[data-hud-wearable-row]')) {
      this.wearableSlotRows.set(row.dataset.hudWearableRow as WearableSlot, row);
    }
    for (const sid of ALL_SPECIES_IDS) {
      this.cachedPortraitBadges.set(sid, { emoji: '', tone: '' });
      const badgeEl = this.hudRoot.querySelector<HTMLSpanElement>(`[data-hud-portrait-badge="${sid}"]`);
      if (badgeEl) this.portraitBadgeEls.set(sid, badgeEl);
      const nameEl = this.hudRoot.querySelector<HTMLElement>(`[data-hud-species-name="${sid}"]`);
      if (nameEl) this.speciesNameEls.set(sid, nameEl);
    }

    if (layout === 'handheld') {
      this.installWebXrDomOverlayGuards();
    } else {
      this.handleWindowKeydown = (ev: KeyboardEvent): void => {
        if (ev.key !== 'Escape') return;
        if (this.drawerOpen) this.setDrawerOpen(false);
        if (this.devPopoverOpen) this.setDevPopoverOpen(false);
        if (this.dockState.getOpenTray() !== null) this.setOpenTray(null);
        if (this.friendsTray.isOpen()) this.setFriendsTrayOpen(false);
      };
      window.addEventListener('keydown', this.handleWindowKeydown);
    }

    this.bindSharedListeners();
    this.bindLayoutSpecificListeners();
    this.setActiveSpecies(initialSpeciesId);
  }

  private installWebXrDomOverlayGuards(): void {
    // Prevent ANY touch on handheld HUD bars/buttons from leaking into WebXR select or touchStage!
    for (const el of this.hudRoot.querySelectorAll<HTMLElement>(
      'button, .tab-top-bar, .tab-scan-banner, .tab-place-banner, .tab-fun-drawer, .tab-dock, .tool-mini-tray',
    )) {
      this.cleanups.push(attachXrDomOverlayGuard(el));
    }
  }

  private bindSharedListeners(): void {
    const { callbacks } = this;

    this.bondBadgeBtn.addEventListener('click', () => {
      callbacks.onUiOpen?.();
      callbacks.onOpenStampCard();
    });

    for (const btn of this.funDrawer.querySelectorAll<HTMLButtonElement>('[data-hud-fun-tab]')) {
      const tab = btn.dataset.hudFunTab as FunDrawerTab;
      this.funTabs.set(tab, btn);
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.06);
        this.setFunTab(tab);
      });
    }
    for (const panel of this.funDrawer.querySelectorAll<HTMLDivElement>('[data-hud-fun-panel]')) {
      const tab = panel.dataset.hudFunPanel as FunDrawerTab;
      this.funPanels.set(tab, panel);
    }

    const triggerMysteryWiggle = (btn: HTMLButtonElement): void => {
      callbacks.onUiMystery?.();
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
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-hud-species]')) {
      const sid = btn.dataset.hudSpecies as SpeciesId;
      this.speciesButtons.set(sid, btn);
      btn.addEventListener('click', () => {
        this.setMobileSpeciesFanOpen(false);
        if (this.isSwitchingSpecies) return;
        if (sid === this.dockState.getSpeciesId()) {
          if (this.layout === 'desktop' && callbacks.onShowcaseGreet) {
            callbacks.onUiPop?.(1.12);
            callbacks.onShowcaseGreet();
          }
          return;
        }
        callbacks.onUiPop?.(1.05);
        this.isSwitchingSpecies = true;
        for (const b of this.speciesButtons.values()) b.disabled = true;
        if (this.layout === 'handheld') {
          this.setHint(`✨ Loading ${getSpeciesConfig(sid).shortName}…`);
        }
        void callbacks
          .onSelectSpecies(sid)
          .then(() => {
            if (this.disposed) return;
            this.peerSync.syncActiveSpecies(sid);
          })
          .catch((err: unknown) => {
            if (this.disposed) return;
            console.warn('[PlayroomHud] Species switch failed:', err);
            if (this.layout === 'handheld') {
              this.setHint(`Couldn't load ${getSpeciesConfig(sid).shortName} — please try again!`);
            }
          })
          .finally(() => {
            if (this.disposed) return;
            this.isSwitchingSpecies = false;
            for (const b of this.speciesButtons.values()) b.disabled = false;
          });
      });
    }

    // Permanent 5-Slot Fixed Bottom Tool Dock (4 tool slots + Fun button)
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-hud-slot]')) {
      const slot = btn.dataset.hudSlot as ToyDockSlotId;
      this.slotButtons.set(slot, btn);
      btn.addEventListener('click', () => this.handleSlotClick(slot));
    }

    this.funToggleBtn.addEventListener('click', () => {
      this.setOpenTray(null);
      this.setDevPopoverOpen(false);
      this.setFriendsTrayOpen(false);
      this.setDrawerOpen(!this.drawerOpen);
    });

    // Tricks, Costumes, Wearables
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-hud-trick]')) {
      const trickId = btn.dataset.hudTrick as TrickId;
      this.trickButtons.set(trickId, btn);
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.08);
        callbacks.onTriggerTrick(trickId);
        this.setDrawerOpen(false);
      });
    }
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-hud-costume-set]')) {
      const setId = btn.dataset.hudCostumeSet as CostumeSetId;
      this.costumeSetButtons.set(setId, btn);
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.16);
        callbacks.onToggleCostumeSet(setId);
      });
    }
    this.clearWearablesBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(0.95);
      callbacks.onClearWearables();
    });
    for (const btn of this.hudRoot.querySelectorAll<HTMLButtonElement>('[data-hud-wearable]')) {
      const wearableId = btn.dataset.hudWearable as WearableId;
      this.wearableButtons.set(wearableId, btn);
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(1.1);
        callbacks.onToggleWearable(wearableId);
      });
    }

    // Playdate Friends Tray toggle
    this.playdateBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.1);
      this.setMobileSpeciesFanOpen(false);
      if (this.lastHatchedCount < 2 || !callbacks.onTogglePlaydateMember) {
        this.playdateBtn.disabled = true;
        void callbacks.onTogglePlaydate().finally(() => {
          if (this.disposed) return;
          this.playdateBtn.disabled = false;
        });
        return;
      }
      this.setFriendsTrayOpen(!this.friendsTray.isOpen());
    });

    // Shared Fun Drawer action tiles
    const wireDrawerAction = (action: string, fn: () => void, pitch = 1.08): void => {
      const btn = this.hudRoot.querySelector<HTMLButtonElement>(`[data-hud-action="${action}"]`);
      if (!btn) return;
      btn.addEventListener('click', () => {
        callbacks.onUiPop?.(pitch);
        fn();
        this.setDrawerOpen(false);
      });
    };
    wireDrawerAction('band_jam', () => callbacks.onTriggerBandJam?.(), 1.14);
    wireDrawerAction('picnic', () => callbacks.onPicnicScatter(), 1.1);
    wireDrawerAction('gather', () => callbacks.onGatherPose(), 1.1);
    wireDrawerAction('party', () => callbacks.onTriggerPartyChorus(), 1.1);
    wireDrawerAction('clap', () => callbacks.onClapRecall());
    wireDrawerAction('thermal', () => callbacks.onSpawnThermal());
    wireDrawerAction('hoops', () => callbacks.onSpawnHoops());
    wireDrawerAction('groom_ptero', () => callbacks.onGroomPreen());
    wireDrawerAction('high_roost', () => callbacks.onHighRoost?.());
    wireDrawerAction('wall_cling', () => callbacks.onWallCling?.());
    wireDrawerAction('takeoff', () => callbacks.onCommandTakeoff());
    wireDrawerAction('spar', () => callbacks.onPlaySpar());
    wireDrawerAction('melon', () => callbacks.onSpawnMelonBowling());
    wireDrawerAction('groom_trike', () => callbacks.onGroomPreen());
    wireDrawerAction('brachio_peek', () => callbacks.onBrachioTablePeek());
    wireDrawerAction('brachio_hug', () => callbacks.onBrachioNeckHug());
    wireDrawerAction('brachio_stomp', () => callbacks.onBrachioStompDance());
    wireDrawerAction('groom_brachio', () => callbacks.onGroomPreen());
    wireDrawerAction('hop', () => callbacks.onHappyHop());
    wireDrawerAction('nap', () => callbacks.onToggleNap());
    wireDrawerAction('couch', () => callbacks.onToggleCouchHop?.());
    wireDrawerAction('table_hide', () => callbacks.onToggleTableHide(), 1.06);
    wireDrawerAction('toy_basket', () => callbacks.onTriggerToyBasket?.(), 1.08);
    wireDrawerAction('xylophone', () => callbacks.onToggleXylophone(), 1.1);

    // Top bar shared buttons
    this.muteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.peerSync.syncMuted(muted);
      if (!muted) callbacks.onUiPop?.(1.1);
    });
    this.timeOfDayBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.06);
      callbacks.onCycleTimeOfDay?.();
    });
    this.topPhotoBtn.addEventListener('click', () => {
      callbacks.onUiPop?.(1.1);
      this.setDrawerOpen(false);
      this.setOpenTray(null);
      callbacks.onCapturePhoto?.();
    });
    (this.hudRoot.querySelector('[data-hud-el="exit"]') as HTMLButtonElement).addEventListener(
      'click',
      () => {
        callbacks.onUiPop?.(0.95);
        this.setDrawerOpen(false);
        this.setDevPopoverOpen(false);
        this.setOpenTray(null);
        this.setFriendsTrayOpen(false);
        callbacks.onExit();
      },
    );

    // Two-tap guard on New / Reset Egg (powered by pure-TS TwoTapConfirmMachine!)
    this.resetBtn.addEventListener('click', () => {
      if (this.resetConfirm.tap('reset') === 'armed') return;
      this.setDrawerOpen(false);
      this.setDevPopoverOpen(false);
      callbacks.onResetEgg();
    });
  }

  private bindLayoutSpecificListeners(): void {
    const { callbacks } = this;

    if (this.layout === 'desktop') {
      this.rightPerchBtn?.addEventListener('click', () => {
        const offered = callbacks.onToggleHandPerch?.('right') ?? false;
        this.setHandPerchOffered('right', offered);
        this.setDrawerOpen(false);
      });
      this.leftPerchBtn?.addEventListener('click', () => {
        const offered = callbacks.onToggleHandPerch?.('left') ?? false;
        this.setHandPerchOffered('left', offered);
        this.setDrawerOpen(false);
      });
      this.devToggleBtn?.addEventListener('click', () => {
        this.setOpenTray(null);
        this.setDrawerOpen(false);
        this.setFriendsTrayOpen(false);
        this.setDevPopoverOpen(!this.devPopoverOpen);
      });
      this.debugBtn?.addEventListener('click', () => {
        callbacks.onUiPop?.(1.0);
        const enabled = callbacks.onToggleRoomDebug?.() ?? false;
        this.peerSync.syncRoomDebug(enabled);
      });
      this.photoBgBtn?.addEventListener('click', () => {
        callbacks.onUiPop?.(1.0);
        const active = callbacks.onTogglePhotoBackdrop?.() ?? false;
        this.setPhotoBackdropState(this.hasSavedPhotoBackdrop || active, active);
        this.setDevPopoverOpen(false);
      });
      return;
    }

    // Handheld-specific listeners
    this.mobileSpeciesToggleBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.06);
      this.setMobileSpeciesFanOpen(!this.mobileSpeciesFanOpen);
    });
    this.screenPerchBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.06);
      const active = callbacks.onToggleScreenPerch?.() ?? false;
      this.setScreenPerchActive(active);
      this.setDrawerOpen(false);
    });
    this.dockToggleBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(0.95);
      this.dockCollapsed = !this.dockCollapsed;
      if (this.dockCollapsed) {
        this.setDrawerOpen(false);
        this.setOpenTray(null);
      }
      this.dockWrap.classList.toggle('collapsed', this.dockCollapsed);
      this.dockToggleBtn?.classList.toggle('active', this.dockCollapsed);
    });
    this.moveNestBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.0);
      this.setDrawerOpen(false);
      this.setOpenTray(null);
      callbacks.onStartMoveNest?.();
    });
    this.placeConfirmBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.12);
      callbacks.onConfirmPlaceNest?.();
    });
    this.scanDoneBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.12);
      callbacks.onFinishRoomScan?.();
    });
    this.scanBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.0);
      const enabled = callbacks.onToggleRoomDebug?.() ?? false;
      this.peerSync.syncRoomDebug(enabled);
    });
    this.editPhotoRoomBtn?.addEventListener('click', () => {
      callbacks.onUiOpen?.();
      this.setDrawerOpen(false);
      callbacks.onEditPhotoRoom?.();
    });
    this.togglePhotoBgBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.0);
      this.setDrawerOpen(false);
      callbacks.onTogglePhotoBackdrop?.();
    });
    this.snapPlayroomBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.1);
      this.setDrawerOpen(false);
      callbacks.onSnapCameraPlayroom?.();
    });
    this.snapPhotoBtn?.addEventListener('click', () => {
      callbacks.onUiPop?.(1.1);
      this.setDrawerOpen(false);
      callbacks.onCapturePhoto?.();
    });
    this.clearRoomBtn?.addEventListener('click', () => {
      if (this.clearRoomConfirm.tap('clear_room') === 'armed') return;
      callbacks.onClearSavedRoom?.();
      this.setHasSavedRoom(false);
      this.setDrawerOpen(false);
    });
    this.touchStage.addEventListener('pointerdown', () => {
      if (this.dockState.getOpenTray() !== null) this.setOpenTray(null);
      if (this.mobileSpeciesFanOpen) this.setMobileSpeciesFanOpen(false);
      if (this.friendsTray.isOpen()) this.setFriendsTrayOpen(false);
    });
  }

  private renderResetConfirmVisual(armed: boolean): void {
    this.resetBtn.classList.toggle('armed', armed);
    if (armed) {
      this.resetBtn.innerHTML = '<span>⚠️</span><span>Confirm Reset</span>';
    } else {
      this.resetBtn.innerHTML =
        this.layout === 'handheld'
          ? '<span>🥚</span><span>New Egg</span>'
          : '<span>🥚</span><span>Reset Egg</span>';
    }
  }

  private renderClearRoomConfirmVisual(armed: boolean): void {
    if (!this.clearRoomBtn) return;
    this.clearRoomBtn.classList.toggle('armed', armed);
    this.clearRoomBtn.innerHTML = armed
      ? '<span>⚠️</span><span>Tap Again</span>'
      : '<span>🗑️</span><span>Clear Saved Room</span>';
  }

  private setMobileSpeciesFanOpen(open: boolean): void {
    if (!this.speciesGroupEl || !this.mobileSpeciesToggleBtn) return;
    this.mobileSpeciesFanOpen = open;
    this.speciesGroupEl.classList.toggle('mobile-fan-open', open);
    this.mobileSpeciesToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  private setDevPopoverOpen(open: boolean): void {
    if (!this.devPopover || !this.devToggleBtn) return;
    this.devPopoverOpen = open;
    this.devPopover.classList.toggle('hidden', !open);
    this.devToggleBtn.classList.toggle('active', open);
    if (!open) this.resetConfirm.disarm();
    else this.callbacks.onUiOpen?.();
  }

  private setFunTab(tab: FunDrawerTab): void {
    if (tab === 'room' && (this.layout === 'desktop' || this.littleExplorerMode)) {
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

  private setOpenTray(tray: SubTraySlotId | null): void {
    const resolved = this.dockState.setOpenTray(tray);
    this.refreshEggTapLure();
    if (!resolved) {
      this.toolTrayEl.classList.add('hidden');
      this.toolTrayEl.innerHTML = '';
      return;
    }
    const items = this.dockState.getSubTrayTools(resolved);
    const activeTool = this.dockState.getActiveTool();
    this.toolTrayEl.innerHTML = '';
    for (const tid of items) {
      const meta = KID_TOOL_META[tid];
      const btn = document.createElement('button');
      btn.type = 'button';
      const isBeacon = this.activeDesireTarget?.trayTool === tid;
      btn.className = `tool-tray-btn${tid === activeTool ? ' active' : ''}${isBeacon ? ' is-desire-beacon' : ''}`;
      btn.dataset.trayTool = tid;
      btn.setAttribute('aria-label', meta.label);
      btn.innerHTML = `<span class="tool-tray-emoji">${getToolIconHtml(tid)}</span><span class="tool-tray-label">${meta.shortLabel}</span>`;
      if (this.layout === 'handheld') {
        attachXrDomOverlayGuard(btn);
      }
      btn.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.1);
        const chosen = this.dockState.selectTrayTool(tid);
        this.setOpenTray(null);
        this.peerSync.syncActiveTool(chosen);
        this.callbacks.onSelectTool(chosen);
      });
      this.toolTrayEl.appendChild(btn);
    }
    this.toolTrayEl.classList.remove('hidden');
  }

  private handleSlotClick(slot: ToyDockSlotId): void {
    this.setDrawerOpen(false);
    this.setDevPopoverOpen(false);
    this.setMobileSpeciesFanOpen(false);
    this.setFriendsTrayOpen(false);

    const outcome = this.dockState.clickSlot(slot);
    if (outcome.selectedTool !== null) {
      if (!outcome.didOpenTray) {
        this.callbacks.onUiPop?.(slot === 'hand' ? 0.98 : 1.08);
      }
      this.peerSync.syncActiveTool(outcome.selectedTool);
      this.callbacks.onSelectTool(outcome.selectedTool);
    }
    if (outcome.didOpenTray) {
      this.callbacks.onUiOpen?.();
    }
    this.setOpenTray(outcome.openTray);
  }

  private refreshDockVisuals(): void {
    const snap = this.dockState.getSnapshot();
    for (const desc of snap.slots) {
      const btn = this.slotButtons.get(desc.slot);
      if (!btn) continue;
      btn.classList.toggle('active', desc.isActive);
      if (desc.slot === 'hand') continue;

      const meta = KID_TOOL_META[desc.displayTool];
      const em = btn.querySelector<HTMLElement>(`[data-hud-slot-emoji="${desc.slot}"]`);
      const lb = btn.querySelector(`[data-hud-slot-label="${desc.slot}"]`);
      if (em && em.dataset.iconKey !== desc.displayTool) {
        em.dataset.iconKey = desc.displayTool;
        em.innerHTML = getToolIconHtml(desc.displayTool);
      }
      if (lb && lb.textContent !== meta.shortLabel) {
        lb.textContent = meta.shortLabel;
      }
      btn.classList.toggle('has-subtray', desc.hasSubTray);
    }
  }

  private refreshEggTapLure(): void {
    const show =
      this.littleExplorerMode &&
      !this.lastProfileHatched &&
      !this.lastPlacementActive &&
      !this.lastScanPhaseActive &&
      !this.drawerOpen &&
      this.dockState.getOpenTray() === null;
    this.eggLureEl.classList.toggle('hidden', !show);
  }

  private refreshScanBannerCopy(statusText?: string): void {
    if (!this.scanStatusText || !this.scanDoneBtn) return;
    if (this.littleExplorerMode) {
      if (this.scanTitleEl) this.scanTitleEl.textContent = '🔍 ↔️ 🛋️';
      this.scanStatusText.textContent = '';
      this.scanDoneBtn.textContent = '✅';
    } else {
      if (this.scanTitleEl) this.scanTitleEl.textContent = '🔍 Step 2/2: Scan Your Room';
      if (statusText !== undefined) {
        this.scanStatusText.textContent = statusText;
      } else if (this.lastScanStatusText) {
        this.scanStatusText.textContent = this.lastScanStatusText;
      }
      this.scanDoneBtn.textContent = '✅ Done Scanning & Save Room';
    }
  }

  private refreshRoomActionButtons(): void {
    const sid = this.dockState.getSpeciesId();
    const isBrachio = sid === 'brachio_baby';
    const isFlyer = getSpeciesConfig(sid).locomotionMode === 'flying';
    this.couchBtn.classList.toggle('hidden', !this.hasCouchRoom || isBrachio);
    this.couchBtn.innerHTML = isFlyer
      ? `<span class="tab-chip-emoji">${getActionIconHtml('hop_couch')}</span><span class="tab-chip-text">Perch Couch</span>`
      : `<span class="tab-chip-emoji">${getActionIconHtml('hop_couch')}</span><span class="tab-chip-text">Hop Couch</span>`;
    this.highRoostBtn.classList.toggle('hidden', !this.hasHighRoostRoom || !isFlyer);
    this.wallClingBtn.classList.toggle('hidden', !this.hasWallClingRoom || !isFlyer);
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

  public show(visible: boolean): void {
    this.overlayRoot.classList.toggle('hidden', !visible);
    if (this.layout === 'desktop') {
      this.hintEl.classList.toggle('hidden', !visible);
    }
    this.hintCtrl.setActive(visible);
    if (!visible) {
      this.setDrawerOpen(false);
      this.setDevPopoverOpen(false);
      this.setOpenTray(null);
      this.setFriendsTrayOpen(false);
      this.setMobileSpeciesFanOpen(false);
      this.setRoomScanPhase(false);
      this.resetConfirm.disarm();
      this.clearRoomConfirm.disarm();
    }
  }

  public closePopovers(): void {
    if (this.dockState.getOpenTray() !== null) this.setOpenTray(null);
    if (this.devPopoverOpen) this.setDevPopoverOpen(false);
    if (this.friendsTray.isOpen()) this.setFriendsTrayOpen(false);
  }

  public setDrawerOpen(open: boolean): void {
    this.drawerOpen = open;
    this.funDrawer.classList.toggle('hidden', !open);
    this.funToggleBtn.classList.toggle('active', open);
    this.refreshEggTapLure();
    if (open) {
      this.callbacks.onUiOpen?.();
    } else {
      this.resetConfirm.disarm();
      this.clearRoomConfirm.disarm();
    }
  }

  public openFunTab(tab: FunDrawerTab): void {
    this.setOpenTray(null);
    this.setDevPopoverOpen(false);
    this.setFriendsTrayOpen(false);
    this.setDrawerOpen(true);
    this.setFunTab(tab);
  }

  public setLittleExplorerMode(enabled: boolean): void {
    this.littleExplorerMode = enabled;
    this.overlayRoot.classList.toggle('is-little-explorer', enabled);
    if (this.layout === 'desktop') {
      this.hintEl.classList.toggle('is-little-explorer', enabled);
      this.bondToast.classList.toggle('is-little-explorer', enabled);
      if (enabled && this.devPopoverOpen) {
        this.setDevPopoverOpen(false);
      }
    } else {
      this.roomTabBtn?.classList.toggle('hidden', enabled);
      if (enabled && this.activeFunTab === 'room') {
        this.setFunTab('play');
      }
      if (enabled && this.dockCollapsed) {
        this.dockCollapsed = false;
        this.dockWrap.classList.remove('collapsed');
        this.dockToggleBtn?.classList.remove('active');
      }
    }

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
    if (this.toastQueue.active) {
      this.renderActiveToast();
    }
    this.refreshEggTapLure();
  }

  public setActiveSpecies(speciesId: SpeciesId): void {
    this.dockState.setActiveSpecies(speciesId);
    this.overlayRoot.dataset.species = speciesId;
    const cfg = getSpeciesConfig(speciesId);
    const isFlyer = cfg.locomotionMode === 'flying';
    const isTrike = speciesId === 'trike_baby';
    const isBrachio = speciesId === 'brachio_baby';

    for (const [sid, btn] of this.speciesButtons.entries()) {
      btn.classList.toggle('active', sid === speciesId);
    }
    if (this.mobileSpeciesImg && this.mobileSpeciesLabel) {
      this.mobileSpeciesImg.src = cfg.portraitPath;
      this.mobileSpeciesImg.alt = cfg.shortName;
      this.mobileSpeciesLabel.textContent =
        this.speciesDisplayNames.get(speciesId) ?? shortSpeciesLabel(speciesId);
    }
    if (this.mobileSpeciesRing) {
      this.mobileSpeciesRing.className = `portrait-orb-img-wrap species-ring-${speciesId}`;
    }
    const cachedBadge = this.cachedPortraitBadges.get(speciesId);
    this.applyPortraitBadgeToEl(this.mobileBadgeEl, cachedBadge?.emoji ?? '', cachedBadge?.tone ?? '');

    this.aerialSec.classList.toggle('hidden', !isFlyer);
    this.trikeSec.classList.toggle('hidden', !isTrike);
    this.brachioSec.classList.toggle('hidden', !isBrachio);
    this.tableHideBtn.classList.toggle('hidden', isFlyer || isBrachio);
    this.refreshRoomActionButtons();

    this.setOpenTray(null);
    this.lastUnlocksKey = '';
    this.refreshDockVisuals();
    if (this.lastSyncedProfile && this.lastSyncedProfile.speciesId === speciesId) {
      this.syncProfileUnlocks(this.lastSyncedProfile);
    }
  }

  public syncRosterNames(roster: PetRosterSave): void {
    const activeSpecies = this.dockState.getSpeciesId();
    for (const sid of ALL_SPECIES_IDS) {
      const profile = roster.profiles[sid];
      if (!profile) continue;
      const displayName =
        this.layout === 'desktop'
          ? getPetDisplayName(profile, true)
          : profile.nickname
            ? getPetDisplayName(profile, true)
            : shortSpeciesLabel(sid);
      this.speciesDisplayNames.set(sid, displayName);
      const nameEl = this.speciesNameEls.get(sid);
      if (nameEl) nameEl.textContent = displayName;
      if (sid === activeSpecies && this.mobileSpeciesLabel) {
        this.mobileSpeciesLabel.textContent = displayName;
      }
    }
  }

  public setWinterMode(active: boolean): void {
    this.dockState.setWinterMode(active);
    this.lastUnlocksKey = '';
    this.refreshDockVisuals();
    if (this.lastSyncedProfile) {
      this.syncProfileUnlocks(this.lastSyncedProfile);
    }
  }

  public setActiveTool(tool: DesktopTool): void {
    this.dockState.setActiveTool(tool);
    this.refreshDockVisuals();
  }

  public getActiveTool(): DesktopTool {
    return this.dockState.getActiveTool();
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

  public setHandPerchOffered(side: HandPerchSide, offered: boolean): void {
    switch (side) {
      case 'right':
        if (this.rightPerchBtn) {
          this.rightPerchBtn.classList.toggle('active', offered);
          this.rightPerchBtn.innerHTML = offered
            ? `<span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Lower Right (H)</span>`
            : `<span class="tab-chip-emoji">${getActionIconHtml('perch_hand')}</span><span class="tab-chip-text">Right Hand (H)</span>`;
        }
        break;
      case 'left':
        if (this.leftPerchBtn) {
          this.leftPerchBtn.classList.toggle('active', offered);
          this.leftPerchBtn.innerHTML = offered
            ? `<span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Lower Left (L)</span>`
            : `<span class="tab-chip-emoji">${getActionIconHtml('perch_hand_left')}</span><span class="tab-chip-text">Left Hand (L)</span>`;
        }
        break;
    }
  }

  public setScreenPerchActive(active: boolean): void {
    if (!this.screenPerchBtn) return;
    this.screenPerchBtn.classList.toggle('active', active);
    this.screenPerchBtn.innerHTML = active
      ? `<span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Release Perch</span>`
      : `<span class="tab-chip-emoji">${getActionIconHtml('perch_hand')}</span><span class="tab-chip-text">Perch Close</span>`;
  }

  public setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
    this.muteBtn.classList.toggle('is-muted', muted);
  }

  public setStateReadout(text: string): void {
    if (this.stateReadout && this.stateReadout.textContent !== text) {
      this.stateReadout.textContent = text;
    }
  }

  public setRoomDebugLabel(enabled: boolean): void {
    if (this.debugBtn) {
      this.debugBtn.classList.toggle('active', enabled);
      this.debugBtn.innerHTML = enabled
        ? '<span>🔍</span><span>Room Mesh: On</span>'
        : '<span>🔍</span><span>Room Mesh: Off</span>';
    }
  }

  public setRoomScanActive(enabled: boolean): void {
    if (!this.scanBtn) return;
    this.scanBtn.classList.toggle('active', enabled);
    this.scanBtn.innerHTML = enabled
      ? '<span>🔍</span><span>Room Scan: On</span>'
      : '<span>🔍</span><span>Room Scan: Off</span>';
  }

  public setPhotoBackdropState(hasSavedPhoto: boolean, active: boolean): void {
    this.hasSavedPhotoBackdrop = hasSavedPhoto;
    if (!this.photoBgBtn) return;
    this.photoBgBtn.classList.toggle('active', hasSavedPhoto && active);
    if (!hasSavedPhoto) {
      this.photoBgBtn.innerHTML = '<span>🖼️</span><span>Room Photo</span>';
    } else {
      this.photoBgBtn.innerHTML = active
        ? '<span>🖼️</span><span>Photo BG: On</span>'
        : '<span>🖼️</span><span>Photo BG: Off</span>';
    }
  }

  public setGatherPhotoReady(ready: boolean): void {
    if (this.layout !== 'desktop') return;
    if (this.lastPhotoReady === ready) return;
    this.lastPhotoReady = ready;
    this.topPhotoBtn.classList.toggle('hidden', !ready);
  }

  public setHasSavedRoom(saved: boolean): void {
    this.hasSavedRoom = saved;
    this.clearRoomBtn?.classList.toggle('hidden', !saved || !this.showRoomScanControls);
  }

  public setModeConfig(opts: PlayroomHudModeConfig): void {
    if (this.layout !== 'handheld') return;
    this.showRoomScanControls = opts.showRoomScan;
    this.moveNestBtn?.classList.toggle('hidden', !opts.showMoveNest);
    this.scanBtn?.classList.toggle('hidden', !opts.showRoomScan);
    this.editPhotoRoomBtn?.classList.toggle('hidden', !opts.showEditPhotoRoom);
    this.togglePhotoBgBtn?.classList.toggle('hidden', !opts.showTogglePhotoBg);
    this.snapPlayroomBtn?.classList.toggle('hidden', !opts.showSnapPlayroom);
    if (opts.showTogglePhotoBg && this.togglePhotoBgBtn) {
      this.togglePhotoBgBtn.classList.toggle('active', Boolean(opts.photoBgActive));
      this.togglePhotoBgBtn.innerHTML = opts.photoBgActive
        ? '<span>🏠</span><span>3D Mock Room</span>'
        : '<span>🖼️</span><span>Room Photo</span>';
    }
    this.snapPhotoBtn?.classList.toggle('hidden', !opts.showSavePhoto);
    this.topPhotoBtn.classList.toggle('hidden', !opts.showSavePhoto);
    this.clearRoomBtn?.classList.toggle('hidden', !this.hasSavedRoom || !opts.showRoomScan);
  }

  public setRoomScanPhase(active: boolean, statusText?: string): void {
    if (!this.scanBanner || !this.scanStatusText || !this.bottomArea) return;
    if (this.lastScanPhaseActive !== active) {
      this.lastScanPhaseActive = active;
      this.scanBanner.classList.toggle('hidden', !active);
      this.bottomArea.classList.toggle('hidden', active);
      if (active) {
        this.setDrawerOpen(false);
        this.setOpenTray(null);
        this.lastPlacementActive = false;
        this.placeBanner?.classList.add('hidden');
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
    variant: PlacementBannerVariant = 'place',
  ): void {
    if (!this.placeBanner || !this.placePromptSpan || !this.placeConfirmBtn) return;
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
    this.moveNestBtn?.classList.toggle('active', active);
    if (!this.lastScanPhaseActive && this.bottomArea) {
      this.bottomArea.classList.toggle('hidden', active && variant === 'lock_floor_for_scan');
    }
    this.refreshEggTapLure();

    let nextPrompt = this.littleExplorerMode ? '🎯 🪺 👇' : '🎯 Aim at the floor & tap to place!';
    let nextLabel = this.littleExplorerMode
      ? '📍 ✅'
      : reticleLocked
        ? '📍 Place Nest Here!'
        : '📍 Place In Front';
    switch (variant) {
      case 'place':
        break;
      case 'lock_floor_for_scan':
        nextPrompt = this.littleExplorerMode ? '🎯 🔍 👇' : '🎯 Step 1/2: Aim at the floor & tap!';
        nextLabel = this.littleExplorerMode
          ? '🔍 ✅'
          : reticleLocked
            ? '📍 Lock Floor & Scan!'
            : '📍 Start Scan Here';
        break;
      case 'align_saved_room':
        nextPrompt = this.littleExplorerMode ? '🏠 🪺 👇' : '💾 Line up the room outline & tap!';
        nextLabel = this.littleExplorerMode
          ? '📍 ✅'
          : reticleLocked
            ? '📍 Align & Place!'
            : '📍 Place & Load Room';
        break;
      case 'place_photo_nest':
        nextPrompt = this.littleExplorerMode ? '🪺 👇' : '📍 Tap the floor to move the Nest!';
        nextLabel = this.littleExplorerMode ? '✅' : '✅ Keep Here';
        break;
    }
    if (this.placePromptSpan.textContent !== nextPrompt) {
      this.placePromptSpan.textContent = nextPrompt;
    }
    if (this.placeConfirmBtn.textContent !== nextLabel) {
      this.placeConfirmBtn.textContent = nextLabel;
    }
  }

  public setFriendsTrayOpen(open: boolean): void {
    const isOpen = this.friendsTray.setOpen(open);
    this.playdateBtn.setAttribute('aria-expanded', String(isOpen));
  }

  public syncPlaydateState(
    active: boolean,
    hatchedCount: number,
    activeIds?: readonly SpeciesId[],
    hatchedIds?: readonly SpeciesId[],
    leadId?: SpeciesId,
  ): void {
    this.lastHatchedCount = hatchedCount;
    const key = computePlaydateSyncKey({ active, hatchedCount, activeIds, hatchedIds, leadId });
    if (this.lastPlaydateKey === key) return;
    this.lastPlaydateKey = key;

    const canPlaydate = hatchedCount >= 2;
    const activeList = activeIds ?? [];
    const hatchedList = hatchedIds ?? [];
    const activeCount = activeList.length;

    this.playdateBtn.classList.toggle('active', active);
    this.playdateBtn.classList.toggle('locked', !canPlaydate);
    this.playdateSec.classList.toggle('hidden', !active);
    if (!active) {
      this.setGatherPhotoReady(false);
    }

    this.playdateLabelEl.textContent =
      !canPlaydate && this.layout === 'desktop'
        ? `${hatchedCount}/${ALL_SPECIES_IDS.length}`
        : !active
          ? 'Friends'
          : activeCount >= hatchedCount
            ? 'All'
            : `${activeCount}`;

    this.friendsTray.sync({
      active,
      hatchedCount,
      activeIds: activeList,
      hatchedIds: hatchedList,
      leadId,
    });
  }

  public setHint(text: string, opts?: HintDisplayOptions): void {
    this.hintCtrl.setHint(text, opts);
  }

  public pulseBondBar(): void {
    this.bondBadgeBtn.classList.remove('bond-pulse');
    void this.bondBadgeBtn.offsetWidth;
    this.bondBadgeBtn.classList.add('bond-pulse');
    if (this.bondPulseTimer !== null) window.clearTimeout(this.bondPulseTimer);
    this.bondPulseTimer = window.setTimeout(() => {
      this.bondPulseTimer = null;
      if (this.disposed) return;
      this.bondBadgeBtn.classList.remove('bond-pulse');
    }, 580);
  }

  public showCelebrationToast(text: string, durationMs = 3000, opts?: CelebrationToastOptions): void {
    if (this.disposed) return;
    const res = this.toastQueue.enqueue(text, durationMs, opts);
    if (res.shown) {
      this.renderActiveToast();
    }
  }

  private renderActiveToast(): void {
    const active = this.toastQueue.active;
    if (!active) {
      this.bondToast.classList.add('hidden');
      this.bondToast.classList.remove('tone-celebration', 'tone-action', 'tone-info');
      return;
    }
    const display = resolveToastDisplay(active, this.littleExplorerMode);
    this.bondToast.classList.remove('tone-celebration', 'tone-action', 'tone-info', 'hidden');
    this.bondToast.classList.add(`tone-${display.tone}`);
    this.bondToast.innerHTML = '';

    const msgSpan = document.createElement('span');
    msgSpan.className = 'toast-msg';
    msgSpan.textContent = display.message;
    this.bondToast.appendChild(msgSpan);

    if (display.hasAction && display.actionLabel && active.opts?.onAction) {
      const actBtn = document.createElement('button');
      actBtn.type = 'button';
      actBtn.className = 'toast-action-btn';
      actBtn.textContent = display.actionLabel;
      const fn = active.opts.onAction;
      if (this.layout === 'handheld') {
        attachXrDomOverlayGuard(actBtn);
      }
      actBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (this.toastTimer !== null) {
          window.clearTimeout(this.toastTimer);
          this.toastTimer = null;
        }
        this.toastQueue.clear();
        this.bondToast.classList.add('hidden');
        fn();
      });
      this.bondToast.appendChild(actBtn);
    }

    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastTimer = null;
      if (this.disposed) return;
      this.toastQueue.advance();
      this.renderActiveToast();
    }, display.durationMs);
  }

  public setDesireDockBeacon(slot: DockBeaconTarget | null): void {
    if (this.lastDesireBeacon === slot) return;
    this.lastDesireBeacon = slot;
    for (const [id, btn] of this.slotButtons.entries()) {
      btn.classList.toggle('is-desire-beacon', slot === id);
    }
    this.funToggleBtn.classList.toggle('is-desire-beacon', slot === 'fun');
  }

  public setDesireTarget(target: DesireActionTarget | null): void {
    const nextDockSlot = target?.dockSlot ?? null;
    const nextTrayTool = target?.trayTool ?? null;
    const nextFunTab = target?.funTab ?? null;
    const nextFunAction = target?.funAction ?? null;
    if (
      this.cachedDesireDockSlot === nextDockSlot &&
      this.cachedDesireTrayTool === nextTrayTool &&
      this.cachedDesireFunTab === nextFunTab &&
      this.cachedDesireFunAction === nextFunAction
    ) {
      return;
    }
    this.cachedDesireDockSlot = nextDockSlot;
    this.cachedDesireTrayTool = nextTrayTool;
    this.cachedDesireFunTab = nextFunTab;
    this.cachedDesireFunAction = nextFunAction;
    this.activeDesireTarget = target;
    this.setDesireDockBeacon(nextDockSlot);

    for (const btn of this.toolTrayEl.querySelectorAll<HTMLButtonElement>('[data-tray-tool]')) {
      btn.classList.toggle(
        'is-desire-beacon',
        Boolean(target?.trayTool && btn.dataset.trayTool === target.trayTool),
      );
    }

    const funTab = target?.funTab ?? null;
    const funAct = target?.funAction ?? null;
    const activeSpecies = this.dockState.getSpeciesId();
    this.funTabs.get('play')?.classList.toggle('is-desire-beacon', funTab === 'play');
    this.funTabs.get('dressup')?.classList.toggle('is-desire-beacon', funTab === 'dressup');
    this.tableHideBtn.classList.toggle('is-desire-beacon', funAct === 'table_hide');
    this.brachioPeekBtn.classList.toggle(
      'is-desire-beacon',
      funAct === 'brachio_peek' || (funAct === 'table_hide' && activeSpecies === 'brachio_baby'),
    );
    this.hoopsBtn.classList.toggle('is-desire-beacon', funAct === 'hoops');
    this.screenPerchBtn?.classList.toggle('is-desire-beacon', funAct === 'perch');
    this.rightPerchBtn?.classList.toggle('is-desire-beacon', funAct === 'perch');
    this.napBtn.classList.toggle('is-desire-beacon', funAct === 'nap');
    this.xylophoneBtn.classList.toggle('is-desire-beacon', funAct === 'xylophone');
    this.toyBasketBtn.classList.toggle('is-desire-beacon', funAct === 'toy_basket');
    this.pteroGroomBtn.classList.toggle('is-desire-beacon', funAct === 'groom');
    this.trikeGroomBtn.classList.toggle('is-desire-beacon', funAct === 'groom');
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

  private applyPortraitBadgeToEl(el: HTMLSpanElement | null | undefined, emoji: string, tone: string): void {
    if (!el) return;
    if (!emoji) {
      el.classList.add('hidden');
      el.textContent = '';
      el.dataset.tone = '';
    } else {
      el.classList.remove('hidden');
      el.textContent = emoji;
      el.dataset.tone = tone;
    }
  }

  public setPortraitMicroBadge(speciesId: SpeciesId, badge: PortraitMicroBadge | null): void {
    const nextEmoji = badge ? badge.emoji : '';
    const nextTone = badge ? badge.tone : '';
    let slot = this.cachedPortraitBadges.get(speciesId);
    if (!slot) {
      slot = { emoji: '', tone: '' };
      this.cachedPortraitBadges.set(speciesId, slot);
    }
    if (slot.emoji === nextEmoji && slot.tone === nextTone) return;
    slot.emoji = nextEmoji;
    slot.tone = nextTone;

    this.applyPortraitBadgeToEl(this.portraitBadgeEls.get(speciesId), nextEmoji, nextTone);
    if (speciesId === this.dockState.getSpeciesId()) {
      this.applyPortraitBadgeToEl(this.mobileBadgeEl, nextEmoji, nextTone);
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
    switch (kind) {
      case 'trick':
        if (id) this.newTrickIds.delete(id as TrickId);
        break;
      case 'wearable':
        if (id) this.newWearableIds.delete(id as WearableId);
        break;
      case 'xylophone':
        this.newXylophone = false;
        break;
    }
    this.refreshNewUnlockBadges();
  }

  public syncProfileUnlocks(profile: PetProfile): void {
    this.lastSyncedProfile = profile;
    const winterActive = this.dockState.isWinterActive();
    const key = computeProfileUnlockSyncKey({
      profile,
      littleExplorerMode: this.littleExplorerMode,
      winterSeasonActive: winterActive,
    });
    if (this.lastUnlocksKey === key) return;
    this.lastUnlocksKey = key;
    this.lastProfileHatched = profile.hatched;
    this.refreshEggTapLure();

    const badgeVm = formatBondBadgeViewModel({
      profile,
      littleExplorerMode: this.littleExplorerMode,
    });
    this.bondBadgeLabel.textContent = badgeVm.label;
    this.bondBarFill.style.width = `${badgeVm.progressPct}%`;
    this.bondBadgeBtn.classList.toggle('is-max', badgeVm.isMax);
    this.bondBadgeBtn.classList.toggle('milestone-ready', badgeVm.milestoneReady);
    this.bondBadgeBtn.classList.toggle('reunion-spark-active', badgeVm.reunionSparkActive);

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
      const label = nextTrick.remainingLockedCount > 1 ? 'Next Surprise' : 'Final Surprise';
      this.mysteryTrickBtn.title = `${label} (Lv ${nextTrick.unlockLevel})`;
      this.mysteryTrickBtn.innerHTML = `<span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">${label}</span>`;
    }

    // 1-Tap Full Costume Sets
    let visibleSetCount = 0;
    for (const set of COSTUME_SETS) {
      const btn = this.costumeSetButtons.get(set.id);
      if (!btn) continue;
      const matchesSpecies = !set.speciesOnly || set.speciesOnly === profile.speciesId;
      const matchesSeason = set.seasonal !== 'winter' || winterActive;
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
      btn.classList.toggle('equipped', isCostumeSetEquipped(profile, set, winterActive));
    }
    const effectiveOutfit = getEffectiveOutfit(profile, winterActive);
    const equippedCount =
      (effectiveOutfit.hat ? 1 : 0) + (effectiveOutfit.neck ? 1 : 0) + (effectiveOutfit.face ? 1 : 0);
    this.clearWearablesBtn.classList.toggle('hidden', !profile.hatched || equippedCount < 2);
    this.dressupSetsSection.classList.toggle('hidden', visibleSetCount === 0);

    // 3 Fixed Body-Part Rows (`hat`, `neck`, `face`) with Spatial Permanence ordering
    let unlockedWearableCount = 0;
    const slotCounts: Record<WearableSlot, number> = { hat: 0, neck: 0, face: 0 };
    for (const meta of WEARABLE_CATALOG) {
      const btn = this.wearableButtons.get(meta.id);
      if (!btn) continue;
      const available = isWearableAvailableForSpecies(meta, profile.speciesId, winterActive);
      const unlocked = available && profile.hatched && profile.unlockedWearables.includes(meta.id);
      btn.classList.toggle('hidden', !unlocked);
      if (!unlocked) continue;
      unlockedWearableCount += 1;
      slotCounts[meta.slot] += 1;
      const equipped =
        effectiveOutfit.hat === meta.id ||
        effectiveOutfit.neck === meta.id ||
        effectiveOutfit.face === meta.id;
      btn.classList.toggle('equipped', equipped);
    }
    for (const slot of WEARABLE_SLOT_ORDER) {
      this.wearableSlotRows.get(slot)?.classList.toggle('hidden', slotCounts[slot] === 0);
    }

    const nextWearable = getNextMysteryWearable(profile, winterActive);
    this.mysteryWearableBtn.classList.toggle('hidden', !nextWearable);
    if (nextWearable) {
      this.mysteryWearableBtn.title = `Next Outfit (Lv ${nextWearable.unlockLevel})`;
      this.mysteryWearableBtn.innerHTML = `<span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Outfit</span>`;
    }
    this.dressupEmptyNote.classList.toggle('hidden', unlockedWearableCount > 0 || !profile.hatched);
  }

  public setTimeOfDayState(visible: boolean, emoji: string, label: string): void {
    this.timeOfDayBtn.classList.toggle('hidden', !visible);
    if (this.timeOfDayBtn.textContent !== emoji) {
      this.timeOfDayBtn.textContent = emoji;
    }
    const title = this.layout === 'desktop' ? `Room Time of Day (I): ${label}` : `Room Time of Day: ${label}`;
    if (this.timeOfDayBtn.title !== title) {
      this.timeOfDayBtn.title = title;
      this.timeOfDayBtn.setAttribute('aria-label', title);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.friendsTray.dispose();
    this.hintCtrl.dispose();
    this.resetConfirm.dispose();
    this.clearRoomConfirm.dispose();
    this.toastQueue.clear();
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.bondPulseTimer !== null) {
      window.clearTimeout(this.bondPulseTimer);
      this.bondPulseTimer = null;
    }
    if (this.handleWindowKeydown) {
      window.removeEventListener('keydown', this.handleWindowKeydown);
    }
    for (let i = this.cleanups.length - 1; i >= 0; i--) {
      this.cleanups[i]();
    }
    this.cleanups.length = 0;
    this.overlayRoot.remove();
    if (this.layout === 'desktop') {
      this.hintEl.remove();
      this.bondToast.remove();
    }
  }
}

/**
 * Single Playroom HUD seam managing both the Desktop DOM root and the Handheld
 * WebXR `dom-overlay` / iOS Camera AR / Photo Playroom / Touch 3D DOM root internally.
 *
 * Callers hold and talk to ONE `PlayroomHud` instance — eliminating desktop-vs-handheld
 * broadcast drift across `src/main.ts` and every `src/app/*.ts` orchestrator.
 */
export class PlayroomHud {
  private readonly desktop: PlayroomHudSurface;
  private readonly handheld: PlayroomHudSurface;
  private activeLayout: PlayroomHudLayout = 'desktop';
  private visible = false;

  constructor(container: HTMLElement, initialSpeciesId: SpeciesId, callbacks: PlayroomHudCallbacks) {
    const peerSync: HudSurfacePeerSync = {
      syncActiveSpecies: (speciesId) => this.setActiveSpecies(speciesId),
      syncActiveTool: (tool) => this.setActiveTool(tool),
      syncMuted: (muted) => this.setMuted(muted),
      syncRoomDebug: (enabled) => this.setRoomDebugActive(enabled),
    };
    this.desktop = new PlayroomHudSurface(container, initialSpeciesId, 'desktop', callbacks, peerSync);
    this.handheld = new PlayroomHudSurface(container, initialSpeciesId, 'handheld', callbacks, peerSync);
  }

  private getActiveSurface(): PlayroomHudSurface {
    return this.activeLayout === 'handheld' ? this.handheld : this.desktop;
  }

  public getActiveLayout(): PlayroomHudLayout {
    return this.activeLayout;
  }

  /**
   * Switches which HUD layout (`'desktop'` vs `'handheld'`) is active.
   * When visible, immediately shows the active layout and hides the inactive one.
   */
  public setActiveLayout(layout: PlayroomHudLayout): void {
    this.activeLayout = layout;
    if (this.visible) {
      this.desktop.show(layout === 'desktop');
      this.handheld.show(layout === 'handheld');
    }
  }

  /** Shows or hides the HUD, optionally switching active layout atomically. */
  public show(visible: boolean, layout?: PlayroomHudLayout): void {
    if (layout !== undefined) {
      this.activeLayout = layout;
    }
    this.visible = visible;
    if (!visible) {
      this.desktop.show(false);
      this.handheld.show(false);
      return;
    }
    this.desktop.show(this.activeLayout === 'desktop');
    this.handheld.show(this.activeLayout === 'handheld');
  }

  /** WebXR `domOverlay: { root }` container for handheld Android AR, Camera AR, Photo Playroom & Touch 3D. */
  public getHandheldOverlayRoot(): HTMLDivElement {
    return this.handheld.overlayRoot;
  }

  /** Full-screen transparent touch layer underneath handheld controls for petting, flick-throws & floor taps. */
  public getTouchStage(): HTMLDivElement {
    return this.handheld.touchStage;
  }

  // ---- Shared State (Always Synchronized Across Both Desktop & Handheld Surfaces) ----

  public setHint(text: string, opts?: HintDisplayOptions): void {
    this.desktop.setHint(text, opts);
    this.handheld.setHint(text, opts);
  }

  public clearNewUnlockItem(kind: 'trick' | 'wearable' | 'xylophone', id?: string): void {
    this.desktop.clearNewUnlockItem(kind, id);
    this.handheld.clearNewUnlockItem(kind, id);
  }

  public markNewUnlocks(opts: { tricks?: TrickId[]; wearables?: WearableId[]; xylophone?: boolean }): void {
    this.desktop.markNewUnlocks(opts);
    this.handheld.markNewUnlocks(opts);
  }

  public syncRosterNames(roster: PetRosterSave): void {
    this.desktop.syncRosterNames(roster);
    this.handheld.syncRosterNames(roster);
  }

  public setWinterMode(active: boolean): void {
    this.desktop.setWinterMode(active);
    this.handheld.setWinterMode(active);
  }

  public setLittleExplorerMode(enabled: boolean): void {
    this.desktop.setLittleExplorerMode(enabled);
    this.handheld.setLittleExplorerMode(enabled);
  }

  public syncPlaydateState(
    active: boolean,
    hatchedCount: number,
    activeIds?: readonly SpeciesId[],
    hatchedIds?: readonly SpeciesId[],
    leadId?: SpeciesId,
  ): void {
    this.desktop.syncPlaydateState(active, hatchedCount, activeIds, hatchedIds, leadId);
    this.handheld.syncPlaydateState(active, hatchedCount, activeIds, hatchedIds, leadId);
  }

  public setActiveSpecies(speciesId: SpeciesId): void {
    this.desktop.setActiveSpecies(speciesId);
    this.handheld.setActiveSpecies(speciesId);
  }

  public setActiveTool(tool: DesktopTool): void {
    this.desktop.setActiveTool(tool);
    this.handheld.setActiveTool(tool);
  }

  public getActiveTool(): DesktopTool {
    return this.getActiveSurface().getActiveTool();
  }

  public setMuted(muted: boolean): void {
    this.desktop.setMuted(muted);
    this.handheld.setMuted(muted);
  }

  public syncProfileUnlocks(profile: PetProfile): void {
    this.desktop.syncProfileUnlocks(profile);
    this.handheld.syncProfileUnlocks(profile);
  }

  public setDesireDockBeacon(slot: DockBeaconTarget | null): void {
    this.desktop.setDesireDockBeacon(slot);
    this.handheld.setDesireDockBeacon(slot);
  }

  public setDesireTarget(target: DesireActionTarget | null): void {
    this.desktop.setDesireTarget(target);
    this.handheld.setDesireTarget(target);
  }

  public setPortraitMicroBadge(speciesId: SpeciesId, badge: PortraitMicroBadge | null): void {
    this.desktop.setPortraitMicroBadge(speciesId, badge);
    this.handheld.setPortraitMicroBadge(speciesId, badge);
  }

  public setRoomActionAvailability(opts: {
    hasCouch: boolean;
    hasHighRoost: boolean;
    hasWallCling: boolean;
  }): void {
    this.desktop.setRoomActionAvailability(opts);
    this.handheld.setRoomActionAvailability(opts);
  }

  private lastTodVisible: boolean | null = null;
  private lastTodEmoji = '';
  private lastTodLabel = '';

  public setTimeOfDayState(visible: boolean, emoji: string, label: string): void {
    if (this.lastTodVisible === visible && this.lastTodEmoji === emoji && this.lastTodLabel === label) {
      return;
    }
    this.lastTodVisible = visible;
    this.lastTodEmoji = emoji;
    this.lastTodLabel = label;
    this.desktop.setTimeOfDayState(visible, emoji, label);
    this.handheld.setTimeOfDayState(visible, emoji, label);
  }

  public setRoomDebugActive(enabled: boolean): void {
    this.desktop.setRoomDebugLabel(enabled);
    this.handheld.setRoomScanActive(enabled);
  }

  public closePopovers(): void {
    this.desktop.closePopovers();
    this.handheld.closePopovers();
  }

  public setDrawerOpen(open: boolean): void {
    if (open) {
      this.getActiveSurface().setDrawerOpen(true);
    } else {
      this.desktop.setDrawerOpen(false);
      this.handheld.setDrawerOpen(false);
    }
  }

  public setFriendsTrayOpen(open: boolean): void {
    if (open) {
      this.getActiveSurface().setFriendsTrayOpen(true);
    } else {
      this.desktop.setFriendsTrayOpen(false);
      this.handheld.setFriendsTrayOpen(false);
    }
  }

  public openFunTab(tab: FunDrawerTab): void {
    this.getActiveSurface().openFunTab(tab);
  }

  public pulseBondBar(): void {
    this.getActiveSurface().pulseBondBar();
  }

  public showCelebrationToast(text: string, durationMs = 3000, opts?: CelebrationToastOptions): void {
    // Route live handheld toasts inside WebXR `dom-overlay`; desktop + Entry Screen toasts render via desktop container toast.
    if (this.visible && this.activeLayout === 'handheld') {
      this.handheld.showCelebrationToast(text, durationMs, opts);
    } else {
      this.desktop.showCelebrationToast(text, durationMs, opts);
    }
  }

  // ---- Desktop-Specific Visuals ----

  public setStateReadout(text: string): void {
    this.desktop.setStateReadout(text);
  }

  public setHandPerchOffered(side: HandPerchSide, offered: boolean): void {
    this.desktop.setHandPerchOffered(side, offered);
  }

  public setPhotoBackdropState(hasSavedPhoto: boolean, active: boolean): void {
    this.desktop.setPhotoBackdropState(hasSavedPhoto, active);
  }

  public setGatherPhotoReady(ready: boolean): void {
    this.desktop.setGatherPhotoReady(ready);
  }

  // ---- Handheld-Specific Visuals ----

  public setScreenPerchActive(active: boolean): void {
    this.handheld.setScreenPerchActive(active);
  }

  public setHasSavedRoom(saved: boolean): void {
    this.handheld.setHasSavedRoom(saved);
  }

  public setModeConfig(opts: PlayroomHudModeConfig): void {
    this.handheld.setModeConfig(opts);
  }

  public setRoomScanPhase(active: boolean, statusText?: string): void {
    this.handheld.setRoomScanPhase(active, statusText);
  }

  public setPlacementMode(
    active: boolean,
    reticleLocked: boolean,
    variant: PlacementBannerVariant = 'place',
  ): void {
    this.handheld.setPlacementMode(active, reticleLocked, variant);
  }

  public dispose(): void {
    this.desktop.dispose();
    this.handheld.dispose();
  }
}
