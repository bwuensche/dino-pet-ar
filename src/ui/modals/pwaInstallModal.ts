import {
  getPwaInstallGuide,
  type NativeInstallOutcome,
  type PwaGuideTab,
  type PwaInstallUiState,
} from '../../core/platform/pwaInstall.ts';
import { bindModalShell, type ModalShellHandle } from './modalShell.ts';

export interface PwaInstallModalCallbacks {
  readonly onTriggerNativeInstall: () => Promise<NativeInstallOutcome>;
  readonly onShowToast?: (text: string, durationMs?: number) => void;
  readonly onUiPop?: (pitchScale?: number) => void;
}

/**
 * Cross-device "Save as Web App" (PWA) Install Guide modal for Android, iOS/iPad,
 * Meta Quest Browser, and Desktop browsers.
 */
export class PwaInstallModal {
  public readonly root: HTMLDivElement;

  private readonly badgeEl: HTMLSpanElement;
  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly stepsList: HTMLOListElement;
  private readonly tipBox: HTMLDivElement;
  private readonly nativeBtn: HTMLButtonElement;
  private readonly tabButtons = new Map<PwaGuideTab, HTMLButtonElement>();
  private readonly callbacks: PwaInstallModalCallbacks;
  private readonly shell: ModalShellHandle;

  private latestState: PwaInstallUiState | null = null;
  private activeTab: PwaGuideTab = 'android';
  private disposed = false;

  constructor(container: HTMLElement, callbacks: PwaInstallModalCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'entry-modal-backdrop hidden';
    this.root.id = 'pwa-install-modal';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'pwa-modal-title');
    this.root.innerHTML = `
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
    `;
    container.appendChild(this.root);

    this.badgeEl = this.root.querySelector('#pwa-modal-badge') as HTMLSpanElement;
    this.titleEl = this.root.querySelector('#pwa-modal-title') as HTMLElement;
    this.subtitleEl = this.root.querySelector('#pwa-modal-sub') as HTMLParagraphElement;
    this.stepsList = this.root.querySelector('#pwa-step-list') as HTMLOListElement;
    this.tipBox = this.root.querySelector('#pwa-tip-box') as HTMLDivElement;
    this.nativeBtn = this.root.querySelector('#btn-pwa-native-install') as HTMLButtonElement;

    this.shell = bindModalShell({
      backdrop: this.root,
      closeButtons: [
        this.root.querySelector<HTMLButtonElement>('#btn-pwa-modal-close'),
        this.root.querySelector<HTMLButtonElement>('#btn-pwa-done'),
      ],
      isOpen: () => this.isOpen(),
      onClose: () => this.close(),
    });

    for (const btn of this.root.querySelectorAll<HTMLButtonElement>('[data-pwa-tab]')) {
      const tab = btn.dataset.pwaTab as PwaGuideTab;
      this.tabButtons.set(tab, btn);
      const onTabClick = (): void => {
        this.callbacks.onUiPop?.(1.0);
        this.renderGuideTab(tab);
      };
      btn.addEventListener('click', onTabClick);
      this.shell.addCleanup(() => btn.removeEventListener('click', onTabClick));
    }

    const onNativeClick = (): void => {
      void this.runNativeInstall();
    };
    this.nativeBtn.addEventListener('click', onNativeClick);
    this.shell.addCleanup(() => this.nativeBtn.removeEventListener('click', onNativeClick));
  }

  public isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public open(tab?: PwaGuideTab): void {
    const initialTab = tab ?? this.latestState?.defaultTab ?? 'android';
    this.renderGuideTab(initialTab);
    this.root.classList.remove('hidden');
  }

  public close(): void {
    this.root.classList.add('hidden');
  }

  public openOrTriggerInstall(): void {
    if (this.latestState?.hasNativePrompt) {
      void this.runNativeInstall();
    } else {
      this.open();
    }
  }

  public syncState(state: PwaInstallUiState): void {
    this.latestState = state;
    this.nativeBtn.classList.toggle('hidden', !state.hasNativePrompt);
    this.nativeBtn.textContent = state.platform === 'meta_quest' ? '📲 Install to Quest' : '📲 Install Now';
    if (this.isOpen()) {
      this.renderGuideTab(this.activeTab);
    }
  }

  private async runNativeInstall(): Promise<void> {
    const outcome = await this.callbacks.onTriggerNativeInstall();
    if (this.disposed) return;
    if (outcome === 'accepted') {
      this.close();
      this.callbacks.onShowToast?.('📲 AR Dino Pet saved to your device!', 3400);
    } else if (outcome === 'unavailable') {
      this.open();
    }
  }

  private renderGuideTab(tab: PwaGuideTab): void {
    this.activeTab = tab;
    for (const [id, btn] of this.tabButtons.entries()) {
      const active = id === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }

    const pwa = this.latestState;
    const guide = getPwaInstallGuide(tab, {
      isIosNonSafari: pwa?.isIosNonSafari ?? false,
      isSecureContext: pwa?.isSecureContext ?? true,
      isPrivateLanHost: pwa?.isPrivateLanHost ?? false,
      hasNativePrompt: Boolean(pwa?.hasNativePrompt && pwa.defaultTab === tab),
    });

    this.badgeEl.textContent = guide.badge;
    this.titleEl.textContent = guide.title;
    this.subtitleEl.textContent = guide.subtitle;

    this.stepsList.innerHTML = '';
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
      this.stepsList.appendChild(li);
    });

    if (guide.tip) {
      this.tipBox.textContent = guide.tip;
      this.tipBox.classList.remove('hidden');
    } else {
      this.tipBox.classList.add('hidden');
    }
    this.nativeBtn.classList.toggle('hidden', !(pwa?.hasNativePrompt && pwa.defaultTab === tab));
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.close();
    this.shell.dispose();
    this.root.remove();
  }
}
