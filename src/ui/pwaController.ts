import {
  computePwaInstallUiState,
  shouldTriggerSwUpdateCheck,
  SW_UPDATE_POLL_INTERVAL_MS,
  type PwaEnvironmentInput,
  type PwaInstallUiState,
} from '../core/platform/pwaInstall.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

export type NativeInstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

/**
 * Coordinates Service Worker registration & build-versioned auto-updates (production builds),
 * Chromium `beforeinstallprompt` capture (Android Chrome, Desktop, Meta Quest Browser),
 * standalone-mode detection, and reactive UI state updates.
 */
export class PwaInstallController {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private listeners = new Set<(state: PwaInstallUiState) => void>();
  private state: PwaInstallUiState;
  private previewOverride: string | null = null;
  private swRegistration: ServiceWorkerRegistration | null = null;
  private waitingWorker: ServiceWorker | null = null;
  private updateAvailable = false;
  private updateApplying = false;
  private userRequestedUpdate = false;
  private hasReloadedForUpdate = false;
  private lastUpdateCheckMs = 0;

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
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async triggerNativeInstall(): Promise<NativeInstallOutcome> {
    if (!this.deferredPrompt) return 'unavailable';
    const promptEvt = this.deferredPrompt;
    this.deferredPrompt = null;
    try {
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      this.refresh();
      return choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
    } catch {
      this.refresh();
      return 'unavailable';
    }
  }

  /**
   * Activates a waiting Service Worker and reloads cleanly into the newly deployed build.
   * Safe against double-reloads and unexpected mid-session interruptions.
   */
  public applyUpdate(): void {
    if (this.updateApplying) return;
    if (!this.updateAvailable && this.previewOverride !== 'update') return;

    this.updateApplying = true;
    this.userRequestedUpdate = true;
    this.refresh();

    const worker = this.waitingWorker ?? this.swRegistration?.waiting ?? null;
    if (worker) {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- ServiceWorker.postMessage takes (message, transfer?), not targetOrigin
      worker.postMessage({ type: 'SKIP_WAITING' });
      // Fallback in case a browser does not emit controllerchange promptly after skipWaiting
      window.setTimeout(() => {
        if (!this.hasReloadedForUpdate) {
          this.hasReloadedForUpdate = true;
          window.location.reload();
        }
      }, 2500);
      return;
    }

    // Preview mode or already-activated update fallback
    window.setTimeout(() => {
      if (!this.hasReloadedForUpdate) {
        this.hasReloadedForUpdate = true;
        window.location.reload();
      }
    }, 250);
  }

  /** Triggers a throttled Service Worker update check (bypasses GitHub Pages HTTP cache via updateViaCache: 'none'). */
  public checkForUpdate(force = false): void {
    if (!this.swRegistration) return;
    const now = Date.now();
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (!force && !shouldTriggerSwUpdateCheck(now, this.lastUpdateCheckMs, isOnline)) return;
    this.lastUpdateCheckMs = now;
    void this.swRegistration.update().catch(() => {
      // Ignore transient offline / network errors during background update checks
    });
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
    this.state = this.computeCurrentState();
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  private attachListeners(): void {
    if (typeof window === 'undefined') return;

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.refresh();
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.refresh();
    });

    if (typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(display-mode: standalone)');
      const onChange = () => this.refresh();
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onChange);
      }
    }

    // Re-check for fresh GitHub Pages builds whenever a suspended PWA returns to foreground or reconnects
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.checkForUpdate();
      }
    });
    window.addEventListener('online', () => {
      this.checkForUpdate();
    });
  }

  private markUpdateReady(worker: ServiceWorker | null): void {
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

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (this.userRequestedUpdate && !this.hasReloadedForUpdate) {
        this.hasReloadedForUpdate = true;
        window.location.reload();
      }
    });

    const performRegister = (): void => {
      void navigator.serviceWorker
        .register('./sw.js', { scope: './', updateViaCache: 'none' })
        .then((registration) => {
          this.swRegistration = registration;
          this.lastUpdateCheckMs = Date.now();

          if (registration.waiting && navigator.serviceWorker.controller) {
            this.markUpdateReady(registration.waiting);
          }

          registration.addEventListener('updatefound', () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                this.markUpdateReady(registration.waiting ?? installing);
              }
            });
          });

          window.setInterval(() => {
            if (document.visibilityState === 'visible') {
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
    }
  }
}
