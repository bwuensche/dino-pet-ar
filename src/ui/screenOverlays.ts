/**
 * Lightweight DOM-Only Full-Screen Visual Feedback Overlays (`src/ui/screenOverlays.ts`).
 *
 * Owns transient screen-edge feedback elements that belong in the DOM UI layer rather than
 * `src/app/` orchestrators:
 *  - Camera shutter flash (`photo-flash-overlay`) on Group Photo capture
 *  - Winter snowball frost edge splash (`frost-splash-overlay`) on 2D/Handheld viewports
 */

const FROST_SPLASH_FLAKES = [
  { left: '6%', top: '8%', delay: '0s' },
  { left: '86%', top: '11%', delay: '0.06s' },
  { left: '14%', top: '80%', delay: '0.09s' },
  { left: '82%', top: '78%', delay: '0.04s' },
  { left: '48%', top: '6%', delay: '0.12s' },
  { left: '5%', top: '46%', delay: '0.08s' },
  { left: '90%', top: '48%', delay: '0.1s' },
] as const;

const FROST_SPLASH_MARKUP = FROST_SPLASH_FLAKES.map(
  (f) =>
    `<span class="frost-splash-flake" style="left:${f.left};top:${f.top};animation-delay:${f.delay}">❄️</span>`,
).join('');

export class ScreenOverlays {
  private photoFlashEl: HTMLDivElement | null = null;
  private photoFlashTimer: ReturnType<typeof setTimeout> | null = null;

  private frostSplashEl: HTMLDivElement | null = null;
  private frostSplashTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly container: HTMLElement) {
    if (typeof document !== 'undefined' && typeof container?.appendChild === 'function') {
      const flashEl = document.createElement('div');
      flashEl.className = 'photo-flash-overlay';
      container.appendChild(flashEl);
      this.photoFlashEl = flashEl;

      const frostEl = document.createElement('div');
      frostEl.className = 'frost-splash-overlay';
      frostEl.setAttribute('aria-hidden', 'true');
      container.appendChild(frostEl);
      this.frostSplashEl = frostEl;
    }
  }

  /** Briefly flashes the viewport like a storybook camera shutter. */
  public triggerPhotoFlash(): void {
    const el = this.photoFlashEl;
    if (!el) return;
    el.classList.add('flash');
    void el.offsetWidth;
    if (this.photoFlashTimer !== null) {
      globalThis.clearTimeout(this.photoFlashTimer);
    }
    this.photoFlashTimer = globalThis.setTimeout(() => {
      el.classList.remove('flash');
      this.photoFlashTimer = null;
    }, 60);
  }

  /** Displays transient frost-crystal edge sparkles on 2D desktop or handheld WebXR overlay. */
  public triggerFrostEdgeSplash(targetParent?: HTMLElement): void {
    const el = this.frostSplashEl;
    if (!el) return;
    const parent = targetParent ?? this.container;
    if (el.parentElement !== parent && typeof parent?.appendChild === 'function') {
      parent.appendChild(el);
    }
    el.innerHTML = FROST_SPLASH_MARKUP;
    el.classList.add('active');
    if (this.frostSplashTimer !== null) {
      globalThis.clearTimeout(this.frostSplashTimer);
    }
    this.frostSplashTimer = globalThis.setTimeout(() => {
      el.classList.remove('active');
      this.frostSplashTimer = null;
    }, 1500);
  }

  public dispose(): void {
    if (this.photoFlashTimer !== null) {
      globalThis.clearTimeout(this.photoFlashTimer);
      this.photoFlashTimer = null;
    }
    if (this.frostSplashTimer !== null) {
      globalThis.clearTimeout(this.frostSplashTimer);
      this.frostSplashTimer = null;
    }
    this.photoFlashEl?.remove();
    this.photoFlashEl = null;
    this.frostSplashEl?.remove();
    this.frostSplashEl = null;
  }
}
