import type { XrCapabilityReport } from '../xr/xrSession.ts';
import {
  TRICK_CATALOG,
  WEARABLE_CATALOG,
  type PetProfile,
  type TrickId,
  type WearableId,
} from '../core/petState.ts';

export type DesktopTool = 'hand' | 'berry' | 'biscuit' | 'pepper' | 'ball' | 'firefly';

export interface OverlayCallbacks {
  onEnterAr: () => Promise<void>;
  onEnterDesktop: () => void;
  onResetEgg: () => void;
  onHappyHop: () => void;
  onToggleCouchHop: () => void;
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
];

export class EntryOverlay {
  private readonly backdrop: HTMLDivElement;
  private readonly arBtn: HTMLButtonElement;
  private readonly statusLine: HTMLParagraphElement;
  private readonly desktopHud: HTMLDivElement;
  private readonly hintBanner: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly debugBtn: HTMLButtonElement;
  private readonly stateReadout: HTMLSpanElement;
  private readonly unlockStrip: HTMLDivElement;
  private readonly toolButtons = new Map<DesktopTool, HTMLButtonElement>();
  private readonly trickButtons = new Map<TrickId, HTMLButtonElement>();
  private readonly wearableButtons = new Map<WearableId, HTMLButtonElement>();
  private activeTool: DesktopTool = 'hand';

  constructor(container: HTMLElement, callbacks: OverlayCallbacks) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'overlay-backdrop';
    this.backdrop.innerHTML = `
      <div class="entry-card">
        <div class="entry-badge">Milestone 5 • Pixar Hero Sculpt • Meta Quest 3 AR</div>
        <h1>AR Dino Pet</h1>
        <p>Hatch your Lagoon Teal Baby T-Rex, play with bare hands, hop onto furniture, and build your bond to unlock adorable tricks &amp; hats!</p>
        <div class="btn-stack">
          <button class="btn btn-primary" id="btn-enter-ar" disabled>Checking Quest 3 AR…</button>
          <button class="btn btn-secondary" id="btn-enter-desktop">Open Desktop Preview Room</button>
          <button class="btn btn-ghost" id="btn-reset-entry">Reset Egg &amp; Save Data</button>
        </div>
        <p class="status-line" id="xr-status-line"></p>
      </div>
    `;
    container.appendChild(this.backdrop);

    this.arBtn = this.backdrop.querySelector('#btn-enter-ar') as HTMLButtonElement;
    const desktopBtn = this.backdrop.querySelector('#btn-enter-desktop') as HTMLButtonElement;
    const resetEntryBtn = this.backdrop.querySelector('#btn-reset-entry') as HTMLButtonElement;
    this.statusLine = this.backdrop.querySelector('#xr-status-line') as HTMLParagraphElement;

    this.hintBanner = document.createElement('div');
    this.hintBanner.className = 'hint-banner hidden';
    container.appendChild(this.hintBanner);

    const toolHtml = TOOL_BUTTONS.map(
      (t) =>
        `<button class="tool-btn${t.id === 'hand' ? ' active' : ''}" data-tool="${t.id}"><span class="tool-key">${t.key}</span>${t.label}</button>`,
    ).join('');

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
          <span class="hud-sub" id="tool-tip">Drag gently over dino head/belly to pet &amp; tickle • Click floor to call • Right-drag to orbit</span>
        </div>
        <div class="hud-actions">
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
    this.muteBtn = this.desktopHud.querySelector('#hud-mute') as HTMLButtonElement;
    this.debugBtn = this.desktopHud.querySelector('#hud-mesh') as HTMLButtonElement;
    this.unlockStrip = this.desktopHud.querySelector('#unlock-strip') as HTMLDivElement;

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

    this.arBtn.addEventListener('click', async () => {
      this.arBtn.disabled = true;
      this.statusLine.textContent = 'Starting Quest 3 Color Passthrough AR…';
      try {
        await callbacks.onEnterAr();
      } catch (err) {
        this.statusLine.textContent = `Could not start AR: ${err instanceof Error ? err.message : String(err)}`;
        this.arBtn.disabled = false;
      }
    });

    desktopBtn.addEventListener('click', () => {
      callbacks.onEnterDesktop();
    });

    resetEntryBtn.addEventListener('click', () => {
      callbacks.onResetEgg();
      this.statusLine.textContent = 'Egg reset! Ready for a fresh hatch.';
    });

    (this.desktopHud.querySelector('#hud-couch') as HTMLButtonElement).addEventListener('click', () => {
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
  }

  public setActiveTool(tool: DesktopTool): void {
    this.activeTool = tool;
    for (const [id, btn] of this.toolButtons.entries()) {
      btn.classList.toggle('active', id === tool);
    }
    const tip = this.desktopHud.querySelector('#tool-tip');
    if (tip) {
      const tips: Record<DesktopTool, string> = {
        hand: 'Drag over dino head to pet or belly to tickle • Click floor to call • Right-drag to orbit',
        berry: 'Click anywhere on the floor to toss a sweet Prehistoric Berry!',
        biscuit: 'Click anywhere on the floor to toss a crunchy Dino-Biscuit!',
        pepper: 'Click anywhere on the floor to toss a Spicy Volcano Pepper (watch out for the sneeze!)',
        ball: 'Click anywhere in the room to throw the room-bouncing Fetch Ball!',
        firefly: 'Move your mouse across the floor to guide the glowing Firefly — watch the dino stalk & pounce!',
      };
      tip.textContent = tips[tool];
    }
  }

  public getActiveTool(): DesktopTool {
    return this.activeTool;
  }

  public setCapabilities(report: XrCapabilityReport): void {
    this.arBtn.disabled = !report.arSupported;
    this.arBtn.textContent = report.arSupported ? 'Enter Living Room AR' : 'AR Unavailable Here (Use Quest 3)';
    this.statusLine.textContent = report.reason;
  }

  public showMenu(): void {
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

  public syncProfileUnlocks(profile: PetProfile): void {
    this.unlockStrip.classList.toggle('hidden', !profile.hatched);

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
