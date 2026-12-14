import { TwoTapConfirmMachine } from '../../core/hud/hudState.ts';
import type { PwaInstallUiState } from '../../core/platform/pwaInstall.ts';
import { bindModalShell, createWindowTimerAdapter, type ModalShellHandle } from './modalShell.ts';

type GrownUpDeleteKey = 'scans' | 'photos' | 'all';

const GROWNUP_HOLD_MS = 1800;

export interface GrownUpModalElements {
  readonly container: HTMLElement;
  readonly triggerBtn: HTMLButtonElement;
  readonly holdTipEl: HTMLSpanElement;
}

export interface GrownUpModalCallbacks {
  readonly onSetMasterVolume: (volume01: number) => void;
  readonly onSetBreakTimerMin: (minutes: number) => void;
  readonly onSetLittleExplorerMode?: (enabled: boolean) => void;
  readonly onClearSavedRoomScans: () => void;
  readonly onClearAllPhotoRooms: () => void;
  readonly onResetAllDeviceData: () => void;
  readonly onOpenPhotoPlayroom: () => void;
  readonly onOpenInstallApp: () => void;
  readonly onOpenResetEgg: () => void;
  readonly onUiPop?: (pitchScale?: number) => void;
  readonly onUiOpen?: () => void;
}

/**
 * Grown-Up Corner modal owning the 1.8 s parental hold gate, scroll-shadow tracking,
 * volume/break-timer/kid-play-style controls, privacy accordion, and 2-tap local data wipes.
 */
export class GrownUpModal {
  public readonly root: HTMLDivElement;

  private readonly triggerBtn: HTMLButtonElement;
  private readonly holdTipEl: HTMLSpanElement;
  private readonly cardEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly privacyAccordion: HTMLDetailsElement;
  private readonly autoSaveHint: HTMLSpanElement;
  private readonly volRange: HTMLInputElement;
  private readonly volLabel: HTMLSpanElement;
  private readonly ageStandardBtn: HTMLButtonElement;
  private readonly ageLittleBtn: HTMLButtonElement;
  private readonly timerButtons = new Map<number, HTMLButtonElement>();
  private readonly clearScansBtn: HTMLButtonElement;
  private readonly clearPhotosBtn: HTMLButtonElement;
  private readonly resetAllBtn: HTMLButtonElement;
  private readonly photoRoomBtn: HTMLButtonElement;
  private readonly installAppBtn: HTMLButtonElement;
  private readonly resetEntryBtn: HTMLButtonElement;
  private readonly statusEl: HTMLParagraphElement;

  private readonly callbacks: GrownUpModalCallbacks;
  private readonly grownUpDeleteConfirm: TwoTapConfirmMachine<GrownUpDeleteKey>;
  private readonly shell: ModalShellHandle;

  private holdTimer: number | null = null;
  private tipTimer: number | null = null;
  private saveHintTimer: number | null = null;
  private scrollRafId: number | null = null;
  private holdTriggered = false;
  private volume01 = 0.85;
  private breakTimerMin = 0;
  private littleExplorerMode = false;
  private hasSavedRoomScan = false;
  private savedPhotoRoomCount = 0;
  private disposed = false;

  constructor(elements: GrownUpModalElements, callbacks: GrownUpModalCallbacks) {
    this.triggerBtn = elements.triggerBtn;
    this.holdTipEl = elements.holdTipEl;
    this.callbacks = callbacks;

    this.grownUpDeleteConfirm = new TwoTapConfirmMachine<GrownUpDeleteKey>({
      timeoutMs: 4200,
      timer: createWindowTimerAdapter(),
      onChange: (state) => this.renderDeleteConfirmVisual(state.armedKey),
    });

    this.root = document.createElement('div');
    this.root.className = 'entry-modal-backdrop hidden';
    this.root.id = 'grownup-modal';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'grownup-modal-title');
    this.root.innerHTML = `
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
    `;
    elements.container.appendChild(this.root);

    this.cardEl = this.root.querySelector('#grownup-modal-card') as HTMLDivElement;
    this.bodyEl = this.root.querySelector('#grownup-body') as HTMLDivElement;
    this.privacyAccordion = this.root.querySelector('#grownup-privacy-accordion') as HTMLDetailsElement;
    this.autoSaveHint = this.root.querySelector('#grownup-autosave-hint') as HTMLSpanElement;
    this.volRange = this.root.querySelector('#grownup-volume-range') as HTMLInputElement;
    this.volLabel = this.root.querySelector('#grownup-volume-label') as HTMLSpanElement;
    this.ageStandardBtn = this.root.querySelector('#btn-age-standard') as HTMLButtonElement;
    this.ageLittleBtn = this.root.querySelector('#btn-age-little') as HTMLButtonElement;
    this.clearScansBtn = this.root.querySelector('#btn-grownup-clear-scans') as HTMLButtonElement;
    this.clearPhotosBtn = this.root.querySelector('#btn-grownup-clear-photos') as HTMLButtonElement;
    this.resetAllBtn = this.root.querySelector('#btn-grownup-reset-all') as HTMLButtonElement;
    this.photoRoomBtn = this.root.querySelector('#btn-grownup-photo-room') as HTMLButtonElement;
    this.installAppBtn = this.root.querySelector('#btn-install-app') as HTMLButtonElement;
    this.resetEntryBtn = this.root.querySelector('#btn-reset-entry') as HTMLButtonElement;
    this.statusEl = this.root.querySelector('#grownup-status') as HTMLParagraphElement;

    this.shell = bindModalShell({
      backdrop: this.root,
      closeButtons: [
        this.root.querySelector<HTMLButtonElement>('#btn-grownup-close'),
        this.root.querySelector<HTMLButtonElement>('#btn-grownup-done'),
      ],
      isOpen: () => this.isOpen(),
      onClose: () => this.close(),
    });

    this.bindTriggerHoldGate();
    this.bindModalControls();
  }

  private bindTriggerHoldGate(): void {
    const showHoldWhisper = (): void => {
      this.holdTipEl.classList.remove('hidden');
      if (this.tipTimer !== null) window.clearTimeout(this.tipTimer);
      this.tipTimer = window.setTimeout(() => {
        this.tipTimer = null;
        if (this.disposed) return;
        this.holdTipEl.classList.add('hidden');
      }, 2400);
    };

    const startHold = (): void => {
      this.holdTriggered = false;
      this.triggerBtn.classList.remove('is-holding');
      void this.triggerBtn.offsetWidth;
      this.triggerBtn.classList.add('is-holding');
      if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
      this.holdTimer = window.setTimeout(() => {
        this.holdTimer = null;
        if (this.disposed) return;
        this.holdTriggered = true;
        this.triggerBtn.classList.remove('is-holding');
        this.holdTipEl.classList.add('hidden');
        this.open();
      }, GROWNUP_HOLD_MS);
    };

    const onPointerDown = (ev: PointerEvent): void => {
      if (ev.shiftKey) {
        ev.preventDefault();
        this.holdTriggered = true;
        this.open();
        return;
      }
      startHold();
    };
    const onPointerUp = (): void => {
      if (!this.holdTriggered && this.holdTimer !== null) {
        this.cancelHold(false);
        this.callbacks.onUiPop?.(0.85);
        showHoldWhisper();
      } else {
        this.cancelHold(false);
      }
    };
    const onPointerCancel = (): void => this.cancelHold(false);
    const onKeyDown = (ev: KeyboardEvent): void => {
      if ((ev.key === 'Enter' || ev.key === ' ') && !ev.repeat) {
        ev.preventDefault();
        startHold();
      }
    };
    const onKeyUp = (ev: KeyboardEvent): void => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        if (!this.holdTriggered && this.holdTimer !== null) {
          this.cancelHold(false);
          showHoldWhisper();
        } else {
          this.cancelHold(false);
        }
      }
    };

    this.triggerBtn.addEventListener('pointerdown', onPointerDown);
    this.triggerBtn.addEventListener('pointerup', onPointerUp);
    this.triggerBtn.addEventListener('pointerleave', onPointerCancel);
    this.triggerBtn.addEventListener('pointercancel', onPointerCancel);
    this.triggerBtn.addEventListener('keydown', onKeyDown);
    this.triggerBtn.addEventListener('keyup', onKeyUp);

    this.shell.addCleanup(() => {
      this.triggerBtn.removeEventListener('pointerdown', onPointerDown);
      this.triggerBtn.removeEventListener('pointerup', onPointerUp);
      this.triggerBtn.removeEventListener('pointerleave', onPointerCancel);
      this.triggerBtn.removeEventListener('pointercancel', onPointerCancel);
      this.triggerBtn.removeEventListener('keydown', onKeyDown);
      this.triggerBtn.removeEventListener('keyup', onKeyUp);
    });
  }

  private bindModalControls(): void {
    const { callbacks } = this;

    const onWindowResize = (): void => {
      if (this.isOpen()) {
        this.updateScrollState();
      }
    };
    window.addEventListener('resize', onWindowResize, { passive: true });
    this.shell.addCleanup(() => window.removeEventListener('resize', onWindowResize));

    const onAgeStandard = (): void => {
      callbacks.onUiPop?.(1.0);
      this.setLittleExplorerMode(false);
      this.renderState();
      this.flashSavedHint();
      callbacks.onSetLittleExplorerMode?.(false);
    };
    const onAgeLittle = (): void => {
      callbacks.onUiPop?.(1.14);
      this.setLittleExplorerMode(true);
      this.renderState();
      this.flashSavedHint();
      callbacks.onSetLittleExplorerMode?.(true);
    };
    this.ageStandardBtn.addEventListener('click', onAgeStandard);
    this.ageLittleBtn.addEventListener('click', onAgeLittle);
    this.shell.addCleanup(() => {
      this.ageStandardBtn.removeEventListener('click', onAgeStandard);
      this.ageLittleBtn.removeEventListener('click', onAgeLittle);
    });

    for (const btn of this.root.querySelectorAll<HTMLButtonElement>('[data-break-min]')) {
      const mins = Number(btn.dataset.breakMin ?? '0');
      this.timerButtons.set(mins, btn);
      const onTimerClick = (): void => {
        callbacks.onUiPop?.(1.0);
        this.breakTimerMin = mins;
        this.renderState();
        this.flashSavedHint();
        callbacks.onSetBreakTimerMin(mins);
      };
      btn.addEventListener('click', onTimerClick);
      this.shell.addCleanup(() => btn.removeEventListener('click', onTimerClick));
    }

    const onVolInput = (): void => {
      const pct = Math.max(10, Math.min(100, Number(this.volRange.value) || 85));
      this.volume01 = pct / 100;
      this.volLabel.textContent = `${pct}%`;
      this.flashSavedHint();
      callbacks.onSetMasterVolume(this.volume01);
    };
    this.volRange.addEventListener('input', onVolInput);
    this.shell.addCleanup(() => this.volRange.removeEventListener('input', onVolInput));

    const onBodyScroll = (): void => this.updateScrollState();
    this.bodyEl.addEventListener('scroll', onBodyScroll, { passive: true });
    this.shell.addCleanup(() => this.bodyEl.removeEventListener('scroll', onBodyScroll));

    const onAccordionToggle = (): void => {
      if (!this.privacyAccordion.open) {
        this.grownUpDeleteConfirm.disarm();
        this.updateScrollState();
        return;
      }
      callbacks.onUiPop?.(0.94);
      this.scheduleScrollRefresh(true);
    };
    this.privacyAccordion.addEventListener('toggle', onAccordionToggle);
    this.shell.addCleanup(() => this.privacyAccordion.removeEventListener('toggle', onAccordionToggle));

    const handleDeleteTap = (kind: GrownUpDeleteKey, doneText: string, action: () => void): void => {
      if (this.grownUpDeleteConfirm.tap(kind) === 'armed') return;
      action();
      this.statusEl.textContent = doneText;
      this.statusEl.classList.remove('hidden');
      this.renderState();
    };
    const onClearScans = (): void =>
      handleDeleteTap('scans', '✅ Saved room scans deleted from this device.', () =>
        callbacks.onClearSavedRoomScans(),
      );
    const onClearPhotos = (): void =>
      handleDeleteTap('photos', '✅ All saved room photos deleted from this device.', () =>
        callbacks.onClearAllPhotoRooms(),
      );
    const onResetAll = (): void =>
      handleDeleteTap('all', '✅ All local saves, scans, and photos cleared.', () =>
        callbacks.onResetAllDeviceData(),
      );
    this.clearScansBtn.addEventListener('click', onClearScans);
    this.clearPhotosBtn.addEventListener('click', onClearPhotos);
    this.resetAllBtn.addEventListener('click', onResetAll);
    this.shell.addCleanup(() => {
      this.clearScansBtn.removeEventListener('click', onClearScans);
      this.clearPhotosBtn.removeEventListener('click', onClearPhotos);
      this.resetAllBtn.removeEventListener('click', onResetAll);
    });

    const onPhotoRoom = (): void => {
      this.close();
      callbacks.onOpenPhotoPlayroom();
    };
    const onInstallApp = (): void => {
      this.close();
      callbacks.onOpenInstallApp();
    };
    const onResetEntry = (): void => {
      this.close();
      callbacks.onOpenResetEgg();
    };
    this.photoRoomBtn.addEventListener('click', onPhotoRoom);
    this.installAppBtn.addEventListener('click', onInstallApp);
    this.resetEntryBtn.addEventListener('click', onResetEntry);
    this.shell.addCleanup(() => {
      this.photoRoomBtn.removeEventListener('click', onPhotoRoom);
      this.installAppBtn.removeEventListener('click', onInstallApp);
      this.resetEntryBtn.removeEventListener('click', onResetEntry);
    });
  }

  public isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public open(): void {
    this.callbacks.onUiOpen?.();
    this.grownUpDeleteConfirm.disarm();
    this.resetSavedHint();
    this.privacyAccordion.open = false;
    this.statusEl.classList.add('hidden');
    this.renderState();
    this.root.classList.remove('hidden');
    this.bodyEl.scrollTop = 0;
    this.updateScrollState();
    this.scheduleScrollRefresh(false);
  }

  public close(): void {
    this.cancelScrollRefresh();
    this.grownUpDeleteConfirm.disarm();
    this.resetSavedHint();
    this.privacyAccordion.open = false;
    this.root.classList.add('hidden');
  }

  /** Cancels any active 1.8 s parental hold timer and strips `.is-holding` (called on `hideMenu()` and `dispose()`). */
  public cancelHold(hideTip = true): void {
    this.triggerBtn.classList.remove('is-holding');
    if (this.holdTimer !== null) {
      window.clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    if (hideTip) {
      if (this.tipTimer !== null) {
        window.clearTimeout(this.tipTimer);
        this.tipTimer = null;
      }
      this.holdTipEl.classList.add('hidden');
    }
  }

  public setLittleExplorerMode(enabled: boolean): void {
    this.littleExplorerMode = enabled;
    this.holdTipEl.textContent = enabled ? '🔒 ⏳' : '🔒 Hold 2s for Grown-Ups';
  }

  public syncPrefs(prefs: { volume01: number; breakTimerMin: number; littleExplorerMode?: boolean }): void {
    this.volume01 = prefs.volume01;
    this.breakTimerMin = prefs.breakTimerMin;
    if (typeof prefs.littleExplorerMode === 'boolean') {
      this.setLittleExplorerMode(prefs.littleExplorerMode);
    }
    this.renderState();
  }

  public syncPwaInstallButton(state: PwaInstallUiState): void {
    this.installAppBtn.classList.toggle('hidden', !state.showInstallButton);
    this.installAppBtn.classList.toggle('is-native-ready', state.hasNativePrompt);
    this.installAppBtn.textContent = state.buttonLabel;
  }

  public setResetEggEnabled(enabled: boolean): void {
    this.resetEntryBtn.disabled = !enabled;
    this.resetEntryBtn.title = enabled
      ? 'Reset a hatched dino back to an unhatched egg'
      : 'All dinos are already eggs';
  }

  public syncSavedRoom(hasSavedRoom: boolean): void {
    this.hasSavedRoomScan = hasSavedRoom;
    this.clearScansBtn.disabled = !hasSavedRoom;
  }

  public syncSavedPhotoRoomCount(count: number): void {
    this.savedPhotoRoomCount = count;
    this.clearPhotosBtn.disabled = count === 0;
    if (!this.grownUpDeleteConfirm.isArmed()) {
      this.clearPhotosBtn.textContent =
        count > 0 ? `🗑️ Clear All Saved Room Photos (${count})` : '🗑️ Clear All Saved Room Photos';
    }
  }

  private scheduleScrollRefresh(scrollAccordionIntoView: boolean): void {
    this.cancelScrollRefresh();
    this.scrollRafId = window.requestAnimationFrame(() => {
      this.scrollRafId = null;
      if (this.disposed) return;
      if (scrollAccordionIntoView) {
        const reducedMotion =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.privacyAccordion.scrollIntoView({
          block: 'nearest',
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      }
      this.updateScrollState();
    });
  }

  private cancelScrollRefresh(): void {
    if (this.scrollRafId !== null) {
      window.cancelAnimationFrame(this.scrollRafId);
      this.scrollRafId = null;
    }
  }

  private updateScrollState(): void {
    const el = this.bodyEl;
    const hasAbove = el.scrollTop > 4;
    const hasBelow = el.scrollHeight - el.scrollTop - el.clientHeight > 6;
    this.cardEl.classList.toggle('has-more-above', hasAbove);
    this.cardEl.classList.toggle('has-more-below', hasBelow);
  }

  private resetSavedHint(): void {
    if (this.saveHintTimer !== null) {
      window.clearTimeout(this.saveHintTimer);
      this.saveHintTimer = null;
    }
    this.autoSaveHint.textContent = '✓ Changes save automatically';
    this.autoSaveHint.classList.remove('is-saved');
  }

  private flashSavedHint(label = '✓ Saved!'): void {
    if (this.saveHintTimer !== null) {
      window.clearTimeout(this.saveHintTimer);
    }
    this.autoSaveHint.textContent = label;
    this.autoSaveHint.classList.add('is-saved');
    this.saveHintTimer = window.setTimeout(() => {
      this.saveHintTimer = null;
      if (this.disposed) return;
      this.autoSaveHint.textContent = '✓ Changes save automatically';
      this.autoSaveHint.classList.remove('is-saved');
    }, 1600);
  }

  private renderDeleteConfirmVisual(armedKind: GrownUpDeleteKey | null): void {
    this.clearScansBtn.classList.toggle('armed', armedKind === 'scans');
    this.clearPhotosBtn.classList.toggle('armed', armedKind === 'photos');
    this.resetAllBtn.classList.toggle('armed', armedKind === 'all');

    this.clearScansBtn.textContent =
      armedKind === 'scans' ? '⚠️ Tap again to clear saved room scans' : '🗑️ Clear Saved Room Scans';
    this.clearPhotosBtn.textContent =
      armedKind === 'photos'
        ? '⚠️ Tap again to delete all room photos'
        : this.savedPhotoRoomCount > 0
          ? `🗑️ Clear All Saved Room Photos (${this.savedPhotoRoomCount})`
          : '🗑️ Clear All Saved Room Photos';
    this.resetAllBtn.textContent =
      armedKind === 'all' ? '⚠️ Tap again to wipe ALL local data' : '⚠️ Reset All Data on This Device';
  }

  private renderState(): void {
    const pct = Math.round(Math.max(0.1, Math.min(1, this.volume01)) * 100);
    this.volRange.value = String(pct);
    this.volLabel.textContent = `${pct}%`;
    this.ageStandardBtn.classList.toggle('active', !this.littleExplorerMode);
    this.ageLittleBtn.classList.toggle('active', this.littleExplorerMode);
    for (const [mins, btn] of this.timerButtons.entries()) {
      btn.classList.toggle('active', mins === this.breakTimerMin);
    }
    this.clearScansBtn.disabled = !this.hasSavedRoomScan;
    this.clearPhotosBtn.disabled = this.savedPhotoRoomCount === 0;
    if (!this.grownUpDeleteConfirm.isArmed()) {
      this.clearPhotosBtn.textContent =
        this.savedPhotoRoomCount > 0
          ? `🗑️ Clear All Saved Room Photos (${this.savedPhotoRoomCount})`
          : '🗑️ Clear All Saved Room Photos';
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelHold(true);
    this.cancelScrollRefresh();
    this.grownUpDeleteConfirm.dispose();
    this.close();
    this.shell.dispose();
    this.root.remove();
  }
}
