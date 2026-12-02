import type { XrCapabilityReport } from '../xr/xrSession.ts';
import {
  getBondProgress,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type PetProfile,
  type TrickId,
  type WearableId,
} from '../core/petState.ts';
import type { PetRosterSave } from '../core/saveStore.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/species.ts';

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
  | 'ball'
  | 'firefly'
  | 'bubbles';

export interface OverlayCallbacks {
  onEnterAr: () => Promise<void>;
  onEnterCameraAr: () => Promise<void>;
  onEnterTouchRoom: () => void;
  onEnterDesktop: () => void;
  onSelectSpecies: (speciesId: SpeciesId) => Promise<void>;
  onTogglePlaydate: () => Promise<boolean>;
  onTriggerPartyChorus: () => void;
  onShowcaseGreet: () => void;
  onResetEgg: () => void;
  onHappyHop: () => void;
  onToggleCouchHop: () => void;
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
  onToggleRoomDebug: () => boolean;
  onToggleNap: () => void;
  onSelectTool: (tool: DesktopTool) => void;
  onTriggerTrick: (trickId: TrickId) => void;
  onToggleWearable: (wearableId: WearableId) => void;
  onToggleMute: () => boolean;
  onShowMenu: () => void;
}

const TOOL_BUTTONS: Array<{ id: DesktopTool; key: string; label: string }> = [
  { id: 'hand', key: '1', label: 'Pet / Call' },
  { id: 'berry', key: '2', label: 'Berry' },
  { id: 'biscuit', key: '3', label: 'Biscuit' },
  { id: 'pepper', key: '4', label: 'Spicy Pepper' },
  { id: 'ball', key: '5', label: 'Fetch Ball' },
  { id: 'firefly', key: '6', label: 'Firefly' },
  { id: 'bubbles', key: 'U', label: '🫧 Bubbles' },
  { id: 'fish', key: '7', label: 'Toss Fish' },
  { id: 'amber', key: '8', label: 'Amber Gem' },
  { id: 'fern', key: '9', label: 'Leafy Fern' },
  { id: 'melon', key: '0', label: 'Melon Bowl' },
];

export class EntryOverlay {
  private readonly backdrop: HTMLDivElement;
  private readonly arBtn: HTMLButtonElement;
  private readonly heroMainText: HTMLSpanElement;
  private readonly heroSubText: HTMLSpanElement;
  private readonly secondaryBtn: HTMLButtonElement;
  private readonly statusLine: HTMLParagraphElement;
  private readonly devicePill: HTMLDivElement;
  private readonly devicePillSm: HTMLSpanElement;
  private readonly spotlightKicker: HTMLSpanElement;
  private readonly spotlightName: HTMLElement;
  private readonly spotlightStats: HTMLSpanElement;
  private readonly stageGreetBtn: HTMLButtonElement;
  private readonly powersLabel: HTMLDivElement;
  private readonly powersGrid: HTMLDivElement;
  private readonly menuMuteBtn: HTMLButtonElement;
  private readonly resetEntryBtn: HTMLButtonElement;
  private readonly desktopHud: HTMLDivElement;
  private readonly hintBanner: HTMLDivElement;
  private readonly bondToast: HTMLDivElement;
  private readonly bondBarWrap: HTMLDivElement;
  private readonly bondBarFill: HTMLDivElement;
  private readonly bondBarText: HTMLSpanElement;
  private toastTimer: number | null = null;
  private bondPulseTimer: number | null = null;
  private resetArmTimer: number | null = null;
  private resetArmed = false;
  private readonly muteBtn: HTMLButtonElement;
  private readonly debugBtn: HTMLButtonElement;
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
  private readonly couchBtn: HTMLButtonElement;
  private readonly playdateEntryBtn: HTMLButtonElement;
  private readonly playdateHudBtn: HTMLButtonElement;
  private readonly partyHudBtn: HTMLButtonElement;
  private readonly stateReadout: HTMLSpanElement;
  private readonly unlockStrip: HTMLDivElement;
  private readonly entrySpeciesCards = new Map<SpeciesId, HTMLButtonElement>();
  private readonly entrySpeciesStatus = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpFill = new Map<SpeciesId, HTMLSpanElement>();
  private readonly entrySpeciesXpWrap = new Map<SpeciesId, HTMLSpanElement>();
  private readonly hudSpeciesButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly toolButtons = new Map<DesktopTool, HTMLButtonElement>();
  private readonly trickButtons = new Map<TrickId, HTMLButtonElement>();
  private readonly wearableButtons = new Map<WearableId, HTMLButtonElement>();
  private activeTool: DesktopTool = 'hand';
  private activeSpeciesId: SpeciesId = 'rex_baby';
  private isSwitchingSpecies = false;
  private latestRoster: PetRosterSave | null = null;
  private lastCapabilities: XrCapabilityReport | null = null;
  private friendlyStatusMessage = '';

  constructor(container: HTMLElement, initialSpeciesId: SpeciesId, callbacks: OverlayCallbacks) {
    this.activeSpeciesId = initialSpeciesId;

    const speciesCardsHtml = ALL_SPECIES_IDS.map((sid) => {
      const cfg = getSpeciesConfig(sid);
      return `
        <button class="species-card${sid === initialSpeciesId ? ' active' : ''}" data-species="${sid}" type="button">
          <span class="species-portrait-wrap species-portrait-${sid}">
            <img class="species-portrait" src="${cfg.portraitPath}" alt="${cfg.displayName}" loading="eager" decoding="async" />
          </span>
          <span class="species-card-body">
            <span class="species-card-top">
              <strong>${cfg.shortName}</strong>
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
          <div class="device-pill" id="menu-device-pill">Checking AR…</div>
        </div>

        <div class="stage-bottom-spotlight">
          <div class="spotlight-card" id="stage-spotlight-card">
            <div class="spotlight-meta">
              <span class="spotlight-kicker" id="spotlight-kicker"></span>
              <strong class="spotlight-name" id="spotlight-name"></strong>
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

      <aside class="launch-deck" aria-label="Choose dinosaur and play">
        <div class="deck-header">
          <div class="deck-mobile-brand">
            <span class="brand-title-sm">🦖 AR Dino Pet</span>
            <span class="device-pill-sm" id="menu-device-pill-sm">Checking AR…</span>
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
          <button class="btn btn-secondary hidden" id="btn-enter-desktop" type="button">
            🏠 Play in 3D Living Room
          </button>
        </div>

        <div class="deck-footer">
          <p class="status-line" id="xr-status-line"></p>
          <div class="deck-utils">
            <button class="util-btn" id="btn-menu-mute" type="button">🔊 Sound: On</button>
            <button class="util-btn util-danger" id="btn-reset-entry" type="button">🥚 Reset Egg</button>
          </div>
        </div>
      </aside>
    `;
    container.appendChild(this.backdrop);

    this.arBtn = this.backdrop.querySelector('#btn-enter-ar') as HTMLButtonElement;
    this.heroMainText = this.backdrop.querySelector('#btn-hero-main') as HTMLSpanElement;
    this.heroSubText = this.backdrop.querySelector('#btn-hero-sub') as HTMLSpanElement;
    this.secondaryBtn = this.backdrop.querySelector('#btn-enter-desktop') as HTMLButtonElement;
    this.resetEntryBtn = this.backdrop.querySelector('#btn-reset-entry') as HTMLButtonElement;
    this.menuMuteBtn = this.backdrop.querySelector('#btn-menu-mute') as HTMLButtonElement;
    this.statusLine = this.backdrop.querySelector('#xr-status-line') as HTMLParagraphElement;
    this.devicePill = this.backdrop.querySelector('#menu-device-pill') as HTMLDivElement;
    this.devicePillSm = this.backdrop.querySelector('#menu-device-pill-sm') as HTMLSpanElement;
    this.spotlightKicker = this.backdrop.querySelector('#spotlight-kicker') as HTMLSpanElement;
    this.spotlightName = this.backdrop.querySelector('#spotlight-name') as HTMLElement;
    this.spotlightStats = this.backdrop.querySelector('#spotlight-stats') as HTMLSpanElement;
    this.stageGreetBtn = this.backdrop.querySelector('#btn-stage-greet') as HTMLButtonElement;
    this.powersLabel = this.backdrop.querySelector('#species-powers-label') as HTMLDivElement;
    this.powersGrid = this.backdrop.querySelector('#species-powers-grid') as HTMLDivElement;
    this.playdateEntryBtn = this.backdrop.querySelector('#btn-entry-playdate') as HTMLButtonElement;

    for (const sid of ALL_SPECIES_IDS) {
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
          <div class="desktop-bond-row hidden" id="desktop-bond-row">
            <div class="desktop-bond-bar"><div class="desktop-bond-fill" id="desktop-bond-fill"></div></div>
            <span class="desktop-bond-text" id="desktop-bond-text">0 / 140 XP</span>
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
          <button class="hud-btn hud-btn-flight hidden" id="hud-party">🎉 Party Dance</button>
          <button class="hud-btn" id="hud-couch">Hop Couch</button>
          <button class="hud-btn" id="hud-hop">Hop</button>
          <button class="hud-btn" id="hud-nap">Nap</button>
          <button class="hud-btn" id="hud-mesh">Room Mesh: Off</button>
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

    this.bondToast = document.createElement('div');
    this.bondToast.className = 'bond-toast hidden';
    container.appendChild(this.bondToast);
    this.muteBtn = this.desktopHud.querySelector('#hud-mute') as HTMLButtonElement;
    this.debugBtn = this.desktopHud.querySelector('#hud-mesh') as HTMLButtonElement;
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
    this.couchBtn = this.desktopHud.querySelector('#hud-couch') as HTMLButtonElement;
    this.playdateHudBtn = this.desktopHud.querySelector('#hud-playdate-btn') as HTMLButtonElement;
    this.partyHudBtn = this.desktopHud.querySelector('#hud-party') as HTMLButtonElement;
    this.unlockStrip = this.desktopHud.querySelector('#unlock-strip') as HTMLDivElement;

    const triggerSpeciesSelect = async (sid: SpeciesId): Promise<void> => {
      this.disarmReset();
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
      this.disarmReset();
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

    this.secondaryBtn.addEventListener('click', () => {
      this.disarmReset();
      if (this.secondaryAction === 'touch_room') {
        callbacks.onEnterTouchRoom();
      } else {
        callbacks.onEnterDesktop();
      }
    });

    this.resetEntryBtn.addEventListener('click', () => {
      const cfg = getSpeciesConfig(this.activeSpeciesId);
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.resetEntryBtn.classList.add('armed');
        this.resetEntryBtn.textContent = `⚠️ Tap again to reset ${cfg.shortName}?`;
        if (this.resetArmTimer !== null) window.clearTimeout(this.resetArmTimer);
        this.resetArmTimer = window.setTimeout(() => this.disarmReset(), 3600);
        return;
      }
      this.disarmReset();
      callbacks.onResetEgg();
      this.statusLine.textContent = `${cfg.shortName} egg reset! Ready for a fresh hatch.`;
    });

    this.menuMuteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMuted(muted);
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

    this.couchBtn.addEventListener('click', () => {
      callbacks.onToggleCouchHop();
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

  private disarmReset(): void {
    this.resetArmed = false;
    if (this.resetArmTimer !== null) {
      window.clearTimeout(this.resetArmTimer);
      this.resetArmTimer = null;
    }
    this.resetEntryBtn.classList.remove('armed');
    this.resetEntryBtn.textContent = '🥚 Reset Egg';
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

    this.backdrop.dataset.species = this.activeSpeciesId;
    this.spotlightKicker.textContent = cfg.styleBadge;
    this.spotlightName.textContent = cfg.displayName;

    if (activeProfile && activeProfile.hatched) {
      const prog = getBondProgress(activeProfile);
      const visitNote = activeProfile.visitDays > 1 ? ` • Day ${activeProfile.visitDays}` : '';
      this.spotlightStats.textContent = `★ Lv ${prog.level} ${prog.title} • ${cfg.sizeLabel}${visitNote}`;
    } else {
      this.spotlightStats.textContent = `🥚 Ready to Hatch • ${cfg.sizeLabel}`;
    }

    this.powersLabel.textContent = `${cfg.shortName} Signature Play`;
    this.powersGrid.innerHTML = cfg.highlights
      .map(
        (h) =>
          `<span class="power-chip"><span class="power-emoji" aria-hidden="true">${h.emoji}</span>${h.label}</span>`,
      )
      .join('');

    this.refreshHeroCtaCopy();
  }

  private refreshHeroCtaCopy(): void {
    const cfg = getSpeciesConfig(this.activeSpeciesId);
    const activeProfile = this.latestRoster?.profiles[this.activeSpeciesId] ?? null;
    const isHatched = Boolean(activeProfile?.hatched);
    const bondTag =
      isHatched && activeProfile
        ? `Continue with Lv ${activeProfile.bondLevel} ${cfg.shortName}`
        : `Tap to hatch ${cfg.shortName} in your room`;

    if (this.primaryAction === 'webxr_ar') {
      const isTablet = Boolean(this.lastCapabilities?.isHandheldLikely);
      this.heroMainText.textContent = isTablet ? '✨ Start Room AR' : '✨ Enter Living Room AR';
      this.heroSubText.textContent = bondTag;
    } else if (this.primaryAction === 'camera_ar') {
      this.heroMainText.textContent = '📷 Start Camera AR';
      this.heroSubText.textContent = bondTag;
    } else if (this.primaryAction === 'touch_room') {
      this.heroMainText.textContent = `▶ Play with ${cfg.shortName}`;
      this.heroSubText.textContent = isHatched
        ? `Continue with Lv ${activeProfile?.bondLevel ?? 1} companion in 3D Room`
        : 'Hatch & play in the interactive 3D Living Room';
    } else if (this.primaryAction === 'desktop') {
      this.heroMainText.textContent = `▶ Play with ${cfg.shortName}`;
      this.heroSubText.textContent = isHatched
        ? `Continue Lv ${activeProfile?.bondLevel ?? 1} adventure in 3D Living Room`
        : 'Hatch & explore the interactive 3D Living Room';
    }
  }

  public syncRoster(roster: PetRosterSave): void {
    this.latestRoster = roster;
    for (const sid of ALL_SPECIES_IDS) {
      const profile = roster.profiles[sid];
      const statusEl = this.entrySpeciesStatus.get(sid);
      const xpWrap = this.entrySpeciesXpWrap.get(sid);
      const xpFill = this.entrySpeciesXpFill.get(sid);
      if (!profile || !statusEl) continue;

      if (profile.hatched) {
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
    this.rightPerchBtn.classList.toggle('hidden', !cfg.canPerchOnHand);
    this.leftPerchBtn.classList.toggle('hidden', !cfg.canPerchOnHand);
    this.clapBtn.classList.toggle('hidden', !isFlyer);
    this.thermalBtn.classList.toggle('hidden', !isFlyer);
    this.hoopsBtn.classList.toggle('hidden', !isFlyer);
    this.groomBtn.classList.toggle('hidden', !isFlyer && !isTrike);
    this.groomBtn.textContent = isTrike ? 'Scratch Frill (P)' : 'Groom Crest (P)';
    this.roostBtn.classList.toggle('hidden', !isFlyer);
    this.wallClingBtn.classList.toggle('hidden', !isFlyer);
    this.flyBtn.classList.toggle('hidden', !isFlyer);
    this.sparBtn.classList.toggle('hidden', !isTrike);
    this.melonBtn.classList.toggle('hidden', !isTrike);
    this.couchBtn.textContent = isFlyer ? 'Perch Couch' : 'Hop Couch';

    const fishBtn = this.toolButtons.get('fish');
    if (fishBtn) fishBtn.classList.toggle('hidden', !isFlyer);
    const amberBtn = this.toolButtons.get('amber');
    if (amberBtn) amberBtn.classList.toggle('hidden', !isFlyer);
    const fernBtn = this.toolButtons.get('fern');
    if (fernBtn) fernBtn.classList.toggle('hidden', !isTrike);
    const melonBtn = this.toolButtons.get('melon');
    if (melonBtn) melonBtn.classList.toggle('hidden', !isTrike);
    if (!isFlyer && (this.activeTool === 'fish' || this.activeTool === 'amber')) {
      this.setActiveTool('hand');
    }
    if (!isTrike && (this.activeTool === 'fern' || this.activeTool === 'melon')) {
      this.setActiveTool('hand');
    }

    this.refreshMenuShowcaseCopy();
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
      const tips: Record<DesktopTool, string> = {
        hand: isFlyer
          ? 'H/L = Hand Shuttle • C = Clap • T = Thermal • G = Hoops • R = High Roost • W = Wall Cling • P = Groom • 7 = Fish • 8 = Amber'
          : isTrike
            ? 'Drag over frill or horns to scratch! • B = Play-Spar Boop • N = Melon Bowling • P = Scratch Frill • 9 = Fern • 0 = Melon'
            : 'Drag over dino head to pet or belly to tickle • Click floor to call • Right-drag to orbit',
        berry: 'Click anywhere on the floor to toss a sweet Prehistoric Berry!',
        biscuit: 'Click anywhere on the floor to toss a crunchy Dino-Biscuit!',
        pepper: 'Click anywhere on the floor to toss a Spicy Volcano Pepper (watch out for the sneeze!)',
        fish: 'Click anywhere in the room to toss a shimmering Fish high into the air for a mid-air swoop catch!',
        amber:
          'Click anywhere in the room to toss a glinting Amber Gem — watch it swoop with talons and gift it back!',
        fern: 'Click anywhere on the floor to toss a Crunchy Leafy Fern — Baby Triceratops favorite!',
        melon: 'Click anywhere on the floor to roll a Prehistoric Melon & spawn 3 Soft Bowling Blocks!',
        ball: 'Click anywhere in the room to throw the room-bouncing Fetch Ball!',
        firefly: 'Move your mouse across the floor to guide the glowing Firefly — watch your dino chase it!',
        bubbles:
          'Click or drag anywhere to blow floating rainbow Soap Bubbles! Click bubbles to pop them or watch your dinos jump & swoop!',
      };
      tip.textContent = tips[tool];
    }
  }

  public getActiveTool(): DesktopTool {
    return this.activeTool;
  }

  private primaryAction: 'webxr_ar' | 'camera_ar' | 'touch_room' | 'desktop' = 'desktop';
  private secondaryAction: 'desktop' | 'touch_room' = 'desktop';

  public setCapabilities(report: XrCapabilityReport): void {
    this.lastCapabilities = report;
    this.arBtn.disabled = false;

    if (report.arSupported) {
      this.primaryAction = 'webxr_ar';
      this.secondaryAction = report.isHandheldLikely ? 'touch_room' : 'desktop';
      this.secondaryBtn.classList.remove('hidden');
      this.secondaryBtn.textContent = report.isHandheldLikely
        ? '🏠 Play in 3D Living Room'
        : '🏠 Open 3D Preview Room';
      const badge = report.isHandheldLikely ? '📱 Tablet AR Ready' : '🥽 Quest 3 Mixed Reality Ready';
      this.devicePill.textContent = badge;
      this.devicePillSm.textContent = badge;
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
        this.devicePill.textContent = '📷 Camera AR Ready';
        this.devicePillSm.textContent = '📷 Camera AR Ready';
        this.friendlyStatusMessage = 'Rear Camera AR + interactive 3D Living Room ready!';
        this.statusLine.textContent = this.friendlyStatusMessage;
      } else {
        this.primaryAction = 'touch_room';
        this.secondaryAction = 'desktop';
        this.secondaryBtn.classList.add('hidden');
        this.devicePill.textContent = '📱 Touch 3D Room Ready';
        this.devicePillSm.textContent = '📱 Touch 3D Room';
        this.friendlyStatusMessage = 'Open over HTTPS on iPhone/iPad for Camera AR!';
        this.statusLine.textContent = this.friendlyStatusMessage;
      }
    } else {
      // Desktop / Mac / PC: make the playable 3D Living Room the vibrant primary Hero CTA!
      this.primaryAction = 'desktop';
      this.secondaryAction = 'desktop';
      this.secondaryBtn.classList.add('hidden');
      this.devicePill.textContent = '🖥️ 3D Living Room Ready';
      this.devicePillSm.textContent = '🖥️ 3D Living Room';
      this.friendlyStatusMessage = '🥽 Also supports real-room AR on Quest 3, Android & iPhone/iPad!';
      this.statusLine.textContent = this.friendlyStatusMessage;
    }

    this.refreshHeroCtaCopy();
  }

  public showMenu(): void {
    this.disarmReset();
    this.arBtn.disabled = false;
    this.backdrop.classList.remove('hidden');
    this.desktopHud.classList.add('hidden');
    this.hintBanner.classList.add('hidden');
    this.refreshMenuShowcaseCopy();
  }

  public enterDesktopMode(): void {
    this.disarmReset();
    this.backdrop.classList.add('hidden');
    this.desktopHud.classList.remove('hidden');
    this.hintBanner.classList.remove('hidden');
  }

  public enterArMode(): void {
    this.disarmReset();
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
      this.bondBarFill.style.width = `${Math.round(p.progress01 * 100)}%`;
      this.bondBarFill.classList.toggle('is-max', p.isMaxLevel);
      this.bondBarText.textContent = p.isMaxLevel
        ? p.keepsakeTier > 0
          ? `Lv 5 ${p.title} • Keepsake ✦${p.keepsakeTier} (${p.xpInLevel}/${p.xpForNextLevel} XP)`
          : `Lv 5 ${p.title} • Next Keepsake (${p.xpInLevel}/${p.xpForNextLevel} XP)`
        : `Lv ${p.level} ${p.title} • ${p.xp} / ${p.nextLevelThreshold} XP`;
    }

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
      const unlocked = profile.unlockedWearables.includes(meta.id);
      const equipped = profile.equippedHat === meta.id || profile.equippedNeck === meta.id;
      btn.disabled = !unlocked;
      btn.classList.toggle('equipped', equipped);
      btn.textContent = unlocked ? meta.label : `${meta.label} (Lv ${meta.unlockLevel})`;
    }
  }
}
