import type { TwoTapTimerAdapter } from '../../core/hud/hudState.ts';

export interface XrDomOverlayGuardOptions {
  /** Also call `stopPropagation()` on `beforexrselect` (used by full-screen modals inside WebXR dom-overlay). */
  readonly stopPropagationOnXrSelect?: boolean;
  /** Also stop `pointermove` propagation through the guarded root. */
  readonly stopPointerMove?: boolean;
  /** Also stop `pointerup` propagation through the guarded root. */
  readonly stopPointerUp?: boolean;
  /** Also attach passive `touchstart` stopPropagation on the guarded root. */
  readonly stopTouchStart?: boolean;
}

export interface ModalShellOptions {
  /** Backdrop element whose direct clicks (`ev.target === backdrop`) dismiss the modal. */
  readonly backdrop: HTMLElement;
  /** Close/cancel/done buttons that immediately call `onClose()` when clicked. */
  readonly closeButtons?: ReadonlyArray<HTMLElement | null>;
  /** Returns whether the modal is currently open (gates backdrop & Escape dismissal). */
  readonly isOpen: () => boolean;
  /** Invoked to dismiss the modal. */
  readonly onClose: () => void;
  /** Whether pressing `Escape` closes the modal while open (defaults to `true`). */
  readonly closeOnEscape?: boolean;
  /** Optional root element to protect with `attachXrDomOverlayGuard()`. */
  readonly xrOverlayGuardRoot?: HTMLElement;
  /** Options forwarded to `attachXrDomOverlayGuard()` when `xrOverlayGuardRoot` is provided. */
  readonly xrOverlayGuardOptions?: XrDomOverlayGuardOptions;
}

export interface ModalShellHandle {
  /** Registers an additional teardown callback to run during `dispose()`. */
  readonly addCleanup: (cleanup: () => void) => void;
  /** Idempotently detaches all shell & registered listeners. */
  readonly dispose: () => void;
}

/**
 * Shared browser timer adapter for pure-TS `TwoTapConfirmMachine` and `AutoHideHintController`.
 */
export function createWindowTimerAdapter(): TwoTapTimerAdapter {
  return {
    setTimeout: (fn: () => void, ms: number): number => window.setTimeout(fn, ms),
    clearTimeout: (id: number): void => window.clearTimeout(id),
  };
}

function preventXrSelect(ev: Event): void {
  ev.preventDefault();
}

function preventAndStopXrSelect(ev: Event): void {
  ev.preventDefault();
  ev.stopPropagation();
}

function stopEventPropagation(ev: Event): void {
  ev.stopPropagation();
}

/**
 * Prevents taps on WebXR `dom-overlay` / handheld HUD controls from leaking `beforexrselect`
 * or `pointerdown` events into the underlying 3D playroom stage.
 * Returns an idempotent cleanup callback that removes every attached listener.
 */
export function attachXrDomOverlayGuard(el: HTMLElement, options: XrDomOverlayGuardOptions = {}): () => void {
  const onBeforeXrSelect = options.stopPropagationOnXrSelect ? preventAndStopXrSelect : preventXrSelect;

  el.addEventListener('beforexrselect', onBeforeXrSelect);
  el.addEventListener('pointerdown', stopEventPropagation);
  if (options.stopPointerMove) {
    el.addEventListener('pointermove', stopEventPropagation);
  }
  if (options.stopPointerUp) {
    el.addEventListener('pointerup', stopEventPropagation);
  }
  if (options.stopTouchStart) {
    el.addEventListener('touchstart', stopEventPropagation, { passive: true });
  }

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    el.removeEventListener('beforexrselect', onBeforeXrSelect);
    el.removeEventListener('pointerdown', stopEventPropagation);
    if (options.stopPointerMove) {
      el.removeEventListener('pointermove', stopEventPropagation);
    }
    if (options.stopPointerUp) {
      el.removeEventListener('pointerup', stopEventPropagation);
    }
    if (options.stopTouchStart) {
      el.removeEventListener('touchstart', stopEventPropagation);
    }
  };
}

/**
 * Shared DOM modal shell wiring backdrop click dismissal, Escape key dismissal,
 * close-button bindings, optional WebXR `dom-overlay` touch isolation, and
 * centralized listener cleanup for `dispose()`.
 */
export function bindModalShell(options: ModalShellOptions): ModalShellHandle {
  const cleanups: Array<() => void> = [];
  let disposed = false;

  const onBackdropClick = (ev: MouseEvent): void => {
    if (ev.target === options.backdrop && options.isOpen()) {
      options.onClose();
    }
  };
  options.backdrop.addEventListener('click', onBackdropClick);
  cleanups.push(() => options.backdrop.removeEventListener('click', onBackdropClick));

  if (options.closeButtons) {
    for (const btn of options.closeButtons) {
      if (!btn) continue;
      const onCloseClick = (): void => {
        options.onClose();
      };
      btn.addEventListener('click', onCloseClick);
      cleanups.push(() => btn.removeEventListener('click', onCloseClick));
    }
  }

  if (options.closeOnEscape !== false && typeof window !== 'undefined') {
    const onWindowKeydown = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape' && options.isOpen()) {
        options.onClose();
      }
    };
    window.addEventListener('keydown', onWindowKeydown);
    cleanups.push(() => window.removeEventListener('keydown', onWindowKeydown));
  }

  if (options.xrOverlayGuardRoot) {
    cleanups.push(attachXrDomOverlayGuard(options.xrOverlayGuardRoot, options.xrOverlayGuardOptions));
  }

  return {
    addCleanup(cleanup: () => void): void {
      if (disposed) {
        cleanup();
        return;
      }
      cleanups.push(cleanup);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (let i = cleanups.length - 1; i >= 0; i--) {
        cleanups[i]();
      }
      cleanups.length = 0;
    },
  };
}
