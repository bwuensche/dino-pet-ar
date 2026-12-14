// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScreenOverlays } from '../../../src/ui/screenOverlays.ts';

describe('ScreenOverlays behavioral DOM tests', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    container.remove();
  });

  it('triggers photo shutter flash and removes .flash after 60 ms (with timer replacement)', () => {
    const overlays = new ScreenOverlays(container);
    const flashEl = container.querySelector('.photo-flash-overlay') as HTMLDivElement;
    expect(flashEl).not.toBeNull();
    expect(flashEl.classList.contains('flash')).toBe(false);

    overlays.triggerPhotoFlash();
    expect(flashEl.classList.contains('flash')).toBe(true);

    // Re-trigger at 40 ms extends expiry by another 60 ms
    vi.advanceTimersByTime(40);
    overlays.triggerPhotoFlash();
    vi.advanceTimersByTime(40);
    expect(flashEl.classList.contains('flash')).toBe(true);

    vi.advanceTimersByTime(25);
    expect(flashEl.classList.contains('flash')).toBe(false);

    overlays.dispose();
  });

  it('renders winter frost splash into optional targetParent and clears after 1500 ms', () => {
    const overlays = new ScreenOverlays(container);
    const altParent = document.createElement('div');
    document.body.appendChild(altParent);

    const frostEl = container.querySelector('.frost-splash-overlay') as HTMLDivElement;
    expect(frostEl).not.toBeNull();

    overlays.triggerFrostEdgeSplash(altParent);
    expect(frostEl.parentElement).toBe(altParent);
    expect(frostEl.classList.contains('active')).toBe(true);
    expect(frostEl.querySelectorAll('.frost-splash-flake').length).toBeGreaterThanOrEqual(7);

    // Re-trigger at 1000 ms replaces timer so it stays active past original 1500 ms
    vi.advanceTimersByTime(1000);
    overlays.triggerFrostEdgeSplash();
    expect(frostEl.parentElement).toBe(container);

    vi.advanceTimersByTime(1000);
    expect(frostEl.classList.contains('active')).toBe(true);

    vi.advanceTimersByTime(550);
    expect(frostEl.classList.contains('active')).toBe(false);

    overlays.dispose();
    altParent.remove();
  });

  it('clears pending timers and removes overlay elements on dispose()', () => {
    const overlays = new ScreenOverlays(container);
    overlays.triggerPhotoFlash();
    overlays.triggerFrostEdgeSplash();

    overlays.dispose();
    expect(container.querySelector('.photo-flash-overlay')).toBeNull();
    expect(container.querySelector('.frost-splash-overlay')).toBeNull();

    // Advancing timers after dispose must not throw
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow();
    // Calling trigger after dispose is a safe no-op
    expect(() => {
      overlays.triggerPhotoFlash();
      overlays.triggerFrostEdgeSplash();
    }).not.toThrow();
  });
});
