import {
  computePwaInstallUiState,
  shouldTriggerSwUpdateCheck,
  SW_UPDATE_POLL_INTERVAL_MS,
  type NativeInstallOutcome,
  type PwaEnvironmentInput,
  type PwaInstallUiState,
} from '../core/platform/pwaInstall.ts';

export type { NativeInstallOutcome };

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

/**
 * Coordinates Service Worker registration & build-versioned auto-updates (production builds),
 * Chromium `beforeinstallprompt` capture (Android Chrome, Desktop, Meta Quest Browser),
 * standalone-mode detection, and reactive UI state updates.
 */
export class PwaInstallController {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private listeners = new Set<(state: PwaInstallUiState) => void>();
  private cleanups: Array<() => void> = [];
  private state: PwaInstallUiState;
  private previewOverride: string | null = null;
  private swRegistration: ServiceWorkerRegistration | null = null;
  private waitingWorker: ServiceWorker | null = null;
  private updateAvailable = false;
  private updateApplying = false;
  private userRequestedUpdate = false;
  private hasReloadedForUpdate = false;
  private lastUpdateCheckMs = 0;
  private updatePollIntervalId: number | null = null;
  private reloadFallbackTimerId: number | null = null;
  private disposed = false;

  constructor() {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      this.previewOverride = params.get('pwaPreview');
    }
    this.state = this.computeCurrentState();
    this.attachListeners();
    this.registerServiceWorker();
  }

  public getState(): PwaInstallUiState {
    return this.state;
  }

  public subscribe(listener: (state: PwaInstallUiState) => void): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async triggerNativeInstall(): Promise<NativeInstallOutcome> {
    if (this.disposed || !this.deferredPrompt) return 'unavailable';
    const promptEvt = this.deferredPrompt;
    this.deferredPrompt = null;
    try {
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      if (!this.disposed) this.refresh();
      return choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
    } catch {
      if (!this.disposed) this.refresh();
      return 'unavailable';
    }
  }

  /**
   * Activates a waiting Service Worker and reloads cleanly into the newly deployed build.
   * Safe against double-reloads and unexpected mid-session interruptions.
   */
  public applyUpdate(): void {
    if (this.disposed || this.updateApplying) return;
    if (!this.updateAvailable && this.previewOverride !== 'update') return;

    this.updateApplying = true;
    this.userRequestedUpdate = true;
    this.refresh();

    const scheduleReloadFallback = (delayMs: number): void => {
      if (this.reloadFallbackTimerId !== null) {
        window.clearTimeout(this.reloadFallbackTimerId);
      }
      this.reloadFallbackTimerId = window.setTimeout(() => {
        this.reloadFallbackTimerId = null;
        if (!this.disposed && !this.hasReloadedForUpdate) {
          this.hasReloadedForUpdate = true;
          window.location.reload();
        }
      }, delayMs);
    };

    const worker = this.waitingWorker ?? this.swRegistration?.waiting ?? null;
    if (worker) {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- ServiceWorker.postMessage takes (message, transfer?), not targetOrigin
      worker.postMessage({ type: 'SKIP_WAITING' });
      // Fallback in case a browser does not emit controllerchange promptly after skipWaiting
      scheduleReloadFallback(2500);
      return;
    }

    // Preview mode or already-activated update fallback
    scheduleReloadFallback(250);
  }

  /** Triggers a throttled Service Worker update check (bypasses GitHub Pages HTTP cache via updateViaCache: 'none'). */
  public checkForUpdate(force = false): void {
    if (this.disposed || !this.swRegistration) return;
    const now = Date.now();
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (!force && !shouldTriggerSwUpdateCheck(now, this.lastUpdateCheckMs, isOnline)) return;
    this.lastUpdateCheckMs = now;
    void this.swRegistration.update().catch(() => {
      // Ignore transient offline / network errors during background update checks
    });
  }

  /** Idempotently detaches all global listeners, Service Worker observers, polling intervals, and timeouts. */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.updatePollIntervalId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.updatePollIntervalId);
      this.updatePollIntervalId = null;
    }
    if (this.reloadFallbackTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reloadFallbackTimerId);
      this.reloadFallbackTimerId = null;
    }
    for (let i = this.cleanups.length - 1; i >= 0; i--) {
      this.cleanups[i]();
    }
    this.cleanups.length = 0;
    this.listeners.clear();
    this.deferredPrompt = null;
    this.swRegistration = null;
    this.waitingWorker = null;
  }

  private computeCurrentState(): PwaInstallUiState {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return computePwaInstallUiState({ userAgent: '' });
    }

    const displayModeStandalone =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches);
    const appleStandalone = Boolean((navigator as NavigatorWithStandalone).standalone);
    const coarsePointer =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

    const env: PwaEnvironmentInput = {
      userAgent: navigator.userAgent || '',
      platform: navigator.platform || '',
      maxTouchPoints: navigator.maxTouchPoints ?? 0,
      coarsePointer,
      displayModeStandalone,
      appleStandalone,
      isSecureContext: window.isSecureContext,
      hostname: window.location.hostname,
      hasNativePrompt: this.deferredPrompt !== null,
      updateAvailable: this.updateAvailable,
      updateApplying: this.updateApplying,
    };

    // Optional Desktop QA preview flag (?pwaPreview=ios|quest|android|native|update)
    if (this.previewOverride === 'ios') {
      env.userAgent =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
      env.displayModeStandalone = false;
      env.appleStandalone = false;
      env.isSecureContext = true;
      env.hostname = 'example.github.io';
    } else if (this.previewOverride === 'quest') {
      env.userAgent =
        'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/36.0 Chrome/130.0.0.0 VR Safari/537.36';
      env.displayModeStandalone = false;
      env.isSecureContext = true;
      env.hostname = 'example.github.io';
    } else if (this.previewOverride === 'android') {
      env.userAgent =
        'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
      env.displayModeStandalone = false;
      env.isSecureContext = true;
      env.hostname = 'example.github.io';
    } else if (this.previewOverride === 'native') {
      env.displayModeStandalone = false;
      env.hasNativePrompt = true;
      env.isSecureContext = true;
      env.hostname = 'example.github.io';
    } else if (this.previewOverride === 'update') {
      env.updateAvailable = true;
      env.updateApplying = this.updateApplying;
      env.isSecureContext = true;
      env.hostname = 'example.github.io';
    }

    return computePwaInstallUiState(env);
  }

  private refresh(): void {
    if (this.disposed) return;
    this.state = this.computeCurrentState();
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  private attachListeners(): void {
    if (typeof window === 'undefined') return;

    const onBeforeInstallPrompt = (event: Event): void => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.refresh();
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    this.cleanups.push(() => window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt));

    const onAppInstalled = (): void => {
      this.deferredPrompt = null;
      this.refresh();
    };
    window.addEventListener('appinstalled', onAppInstalled);
    this.cleanups.push(() => window.removeEventListener('appinstalled', onAppInstalled));

    if (typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(display-mode: standalone)');
      const onChange = (): void => this.refresh();
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onChange);
        this.cleanups.push(() => mql.removeEventListener('change', onChange));
      }
    }

    // Re-check for fresh GitHub Pages builds whenever a suspended PWA returns to foreground or reconnects
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        this.checkForUpdate();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibilityChange));

    const onOnline = (): void => {
      this.checkForUpdate();
    };
    window.addEventListener('online', onOnline);
    this.cleanups.push(() => window.removeEventListener('online', onOnline));
  }

  private markUpdateReady(worker: ServiceWorker | null): void {
    if (this.disposed) return;
    this.waitingWorker = worker;
    if (!this.updateAvailable) {
      this.updateAvailable = true;
      this.refresh();
    }
  }

  private registerServiceWorker(): void {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;
    if (!window.isSecureContext) return;

    // Register in production builds (GitHub Pages / vite preview) or when explicitly opted in via ?sw=1
    const optInDevSw = new URLSearchParams(window.location.search).get('sw') === '1';
    if (!import.meta.env.PROD && !optInDevSw) return;

    const swContainer = navigator.serviceWorker;
    const onControllerChange = (): void => {
      if (!this.disposed && this.userRequestedUpdate && !this.hasReloadedForUpdate) {
        this.hasReloadedForUpdate = true;
        window.location.reload();
      }
    };
    swContainer.addEventListener('controllerchange', onControllerChange);
    this.cleanups.push(() => swContainer.removeEventListener('controllerchange', onControllerChange));

    const performRegister = (): void => {
      if (this.disposed) return;
      void swContainer
        .register('./sw.js', { scope: './', updateViaCache: 'none' })
        .then((registration) => {
          if (this.disposed) return;
          this.swRegistration = registration;
          this.lastUpdateCheckMs = Date.now();

          if (registration.waiting && swContainer.controller) {
            this.markUpdateReady(registration.waiting);
          }

          const onUpdateFound = (): void => {
            if (this.disposed) return;
            const installing = registration.installing;
            if (!installing) return;
            const onStateChange = (): void => {
              if (this.disposed) return;
              if (installing.state === 'installed' && swContainer.controller) {
                this.markUpdateReady(registration.waiting ?? installing);
              }
            };
            installing.addEventListener('statechange', onStateChange);
            this.cleanups.push(() => installing.removeEventListener('statechange', onStateChange));
          };
          registration.addEventListener('updatefound', onUpdateFound);
          this.cleanups.push(() => registration.removeEventListener('updatefound', onUpdateFound));

          this.updatePollIntervalId = window.setInterval(() => {
            if (!this.disposed && document.visibilityState === 'visible') {
              this.checkForUpdate();
            }
          }, SW_UPDATE_POLL_INTERVAL_MS);
        })
        .catch(() => {
          // Silently ignore SW registration errors (e.g. private browsing or self-signed dev certs)
        });
    };

    if (document.readyState === 'complete') {
      performRegister();
    } else {
      window.addEventListener('load', performRegister, { once: true });
      this.cleanups.push(() => window.removeEventListener('load', performRegister));
    }
  }
}
