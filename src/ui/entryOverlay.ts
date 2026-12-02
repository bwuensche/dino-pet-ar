import type { XrCapabilityReport } from '../xr/xrSession.ts';
import {
  getBondProgress,
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type PetProfile,
  type TrickId,
  type WearableId,
} from '../core/petState.ts';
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
  | 'firefly';

export interface OverlayCallbacks {
  onEnterAr: () => Promise<void>;
  onEnterCameraAr: () => Promise<void>;
  onEnterTouchRoom: () => void;
  onEnterDesktop: () => void;
  onSelectSpecies: (speciesId: SpeciesId) => Promise<void>;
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
  { id: 'fish', key: '7', label: 'Toss Fish' },
  { id: 'amber', key: '8', label: 'Amber Gem' },
  { id: 'fern', key: '9', label: 'Leafy Fern' },
  { id: 'melon', key: '0', label: 'Melon Bowl' },
];

export class EntryOverlay {
  private readonly backdrop: HTMLDivElement;
  private readonly arBtn: HTMLButtonElement;
  private readonly secondaryBtn: HTMLButtonElement;
  private readonly statusLine: HTMLParagraphElement;
  private readonly desktopHud: HTMLDivElement;
  private readonly hintBanner: HTMLDivElement;
  private readonly bondToast: HTMLDivElement;
  private readonly bondBarWrap: HTMLDivElement;
  private readonly bondBarFill: HTMLDivElement;
  private readonly bondBarText: HTMLSpanElement;
  private toastTimer: number | null = null;
  private bondPulseTimer: number | null = null;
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
  private readonly stateReadout: HTMLSpanElement;
  private readonly unlockStrip: HTMLDivElement;
  private readonly entrySpeciesCards = new Map<SpeciesId, HTMLButtonElement>();
  private readonly hudSpeciesButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly toolButtons = new Map<DesktopTool, HTMLButtonElement>();
  private readonly trickButtons = new Map<TrickId, HTMLButtonElement>();
  private readonly wearableButtons = new Map<WearableId, HTMLButtonElement>();
  private activeTool: DesktopTool = 'hand';
  private activeSpeciesId: SpeciesId = 'rex_baby';
  private isSwitchingSpecies = false;

  constructor(container: HTMLElement, initialSpeciesId: SpeciesId, callbacks: OverlayCallbacks) {
    this.activeSpeciesId = initialSpeciesId;

    const speciesCardsHtml = ALL_SPECIES_IDS.map((sid) => {
      const cfg = getSpeciesConfig(sid);
      const swatchClass =
        sid === 'ptero_mini'
          ? 'species-swatch ptero'
          : sid === 'trike_baby'
            ? 'species-swatch trike'
            : 'species-swatch rex';
      return `
        <button class="species-card${sid === initialSpeciesId ? ' active' : ''}" data-species="${sid}" type="button">
          <span class="${swatchClass}"></span>
          <span class="species-card-body">
            <strong>${cfg.shortName}</strong>
            <span class="species-badge">${cfg.styleBadge}</span>
            <span class="species-desc">${cfg.description}</span>
          </span>
        </button>
      `;
    }).join('');

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'overlay-backdrop';
    this.backdrop.innerHTML = `
      <div class="entry-card">
        <div class="entry-badge">Multi-Species • Quest 3, Android &amp; iOS</div>
        <h1>AR Dino Pet</h1>
        <p>Choose your companion to hatch &amp; play in your room!</p>
        <div class="species-picker" id="entry-species-picker">
          ${speciesCardsHtml}
        </div>
        <div class="btn-stack">
          <button class="btn btn-primary" id="btn-enter-ar" disabled>Checking AR…</button>
          <button class="btn btn-secondary" id="btn-enter-desktop">Open Desktop Preview Room</button>
          <button class="btn btn-ghost" id="btn-reset-entry">Reset Active Dino Egg &amp; Save</button>
        </div>
        <p class="status-line" id="xr-status-line"></p>
      </div>
    `;
    container.appendChild(this.backdrop);

    this.arBtn = this.backdrop.querySelector('#btn-enter-ar') as HTMLButtonElement;
    this.secondaryBtn = this.backdrop.querySelector('#btn-enter-desktop') as HTMLButtonElement;
    const resetEntryBtn = this.backdrop.querySelector('#btn-reset-entry') as HTMLButtonElement;
    this.statusLine = this.backdrop.querySelector('#xr-status-line') as HTMLParagraphElement;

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
    this.unlockStrip = this.desktopHud.querySelector('#unlock-strip') as HTMLDivElement;

    const triggerSpeciesSelect = async (sid: SpeciesId): Promise<void> => {
      if (this.isSwitchingSpecies || sid === this.activeSpeciesId) return;
      this.isSwitchingSpecies = true;
      this.setSpeciesButtonsDisabled(true);
      this.statusLine.textContent = `Loading ${getSpeciesConfig(sid).displayName}…`;
      try {
        await callbacks.onSelectSpecies(sid);
        this.setActiveSpecies(sid);
        this.statusLine.textContent = `${getSpeciesConfig(sid).displayName} ready!`;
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
      if (this.secondaryAction === 'touch_room') {
        callbacks.onEnterTouchRoom();
      } else {
        callbacks.onEnterDesktop();
      }
    });

    resetEntryBtn.addEventListener('click', () => {
      callbacks.onResetEgg();
      this.statusLine.textContent = 'Egg reset! Ready for a fresh hatch.';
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
      this.muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
    });

    (this.desktopHud.querySelector('#hud-reset') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onResetEgg();
    });

    (this.desktopHud.querySelector('#hud-menu') as HTMLButtonElement).addEventListener('click', () => {
      callbacks.onShowMenu();
    });

    this.setActiveSpecies(initialSpeciesId);
  }

  private setSpeciesButtonsDisabled(disabled: boolean): void {
    for (const btn of this.entrySpeciesCards.values()) btn.disabled = disabled;
    for (const btn of this.hudSpeciesButtons.values()) btn.disabled = disabled;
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
      };
      tip.textContent = tips[tool];
    }
  }

  public getActiveTool(): DesktopTool {
    return this.activeTool;
  }

  private primaryAction: 'webxr_ar' | 'camera_ar' | 'touch_room' | 'disabled' = 'disabled';
  private secondaryAction: 'desktop' | 'touch_room' = 'desktop';

  public setCapabilities(report: XrCapabilityReport): void {
    if (report.arSupported) {
      this.primaryAction = 'webxr_ar';
      this.arBtn.disabled = false;
      this.arBtn.textContent = report.isHandheldLikely ? '🦖 Start Tablet AR' : 'Enter Living Room AR';
      this.secondaryAction = report.isHandheldLikely ? 'touch_room' : 'desktop';
      this.secondaryBtn.classList.remove('hidden');
      this.secondaryBtn.textContent = report.isHandheldLikely
        ? '🏠 Play in 3D Living Room'
        : 'Open Desktop Preview Room';
    } else if (report.isAppleMobile || report.isHandheldLikely) {
      if (report.cameraArSupported) {
        this.primaryAction = 'camera_ar';
        this.arBtn.disabled = false;
        this.arBtn.textContent = '📷 Start Camera AR';
        this.secondaryAction = 'touch_room';
        this.secondaryBtn.classList.remove('hidden');
        this.secondaryBtn.textContent = '🏠 Play in 3D Living Room';
      } else {
        this.primaryAction = 'touch_room';
        this.arBtn.disabled = false;
        this.arBtn.textContent = '🏠 Play in 3D Living Room';
        this.secondaryAction = 'desktop';
        this.secondaryBtn.classList.add('hidden');
      }
    } else {
      this.primaryAction = 'disabled';
      this.arBtn.disabled = true;
      this.arBtn.textContent = 'AR Unavailable Here (Use Quest 3, Android, or iPhone/iPad)';
      this.secondaryAction = 'desktop';
      this.secondaryBtn.classList.remove('hidden');
      this.secondaryBtn.textContent = 'Open Desktop Preview Room';
    }
    this.statusLine.textContent = report.reason;
  }

  public showMenu(): void {
    this.arBtn.disabled = this.primaryAction === 'disabled';
    this.backdrop.classList.remove('hidden');
    this.desktopHud.classList.add('hidden');
    this.hintBanner.classList.add('hidden');
  }

  public enterDesktopMode(): void {
    this.backdrop.classList.add('hidden');
    this.desktopHud.classList.remove('hidden');
    this.hintBanner.classList.remove('hidden');
  }

  public enterArMode(): void {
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
