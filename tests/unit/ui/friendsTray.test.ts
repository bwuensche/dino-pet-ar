// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FriendsTrayView, type FriendsTrayCallbacks } from '../../../src/ui/friendsTray.ts';

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('FriendsTrayView behavioral DOM tests', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it('syncs hatched/lead/active badges and auto-closes when fewer than 2 dinos are hatched', () => {
    const onOpenChange = vi.fn<(open: boolean) => void>();
    const tray = new FriendsTrayView(
      { extraClass: 'hud-friends-tray', ariaLabel: 'Friends', compactNames: true },
      {
        onToggleMember: vi.fn<FriendsTrayCallbacks['onToggleMember']>(),
        onInviteAll: vi.fn<FriendsTrayCallbacks['onInviteAll']>(),
        onSolo: vi.fn<FriendsTrayCallbacks['onSolo']>(),
        onOpenChange,
      },
    );
    container.appendChild(tray.root);

    // With only 1 hatched dino, setOpen(true) refuses to open
    tray.sync({
      active: false,
      hatchedCount: 1,
      activeIds: ['rex_baby'],
      hatchedIds: ['rex_baby'],
      leadId: 'rex_baby',
    });
    expect(tray.setOpen(true)).toBe(false);
    expect(tray.root.classList.contains('hidden')).toBe(true);

    // With 3 hatched dinos and 2 active, badges reflect ⭐ lead, ✓ in-room, + available, 🥚 unhatched
    tray.sync({
      active: true,
      hatchedCount: 3,
      activeIds: ['rex_baby', 'ptero_mini'],
      hatchedIds: ['rex_baby', 'ptero_mini', 'trike_baby'],
      leadId: 'rex_baby',
    });
    expect(tray.setOpen(true)).toBe(true);
    expect(tray.root.classList.contains('hidden')).toBe(false);
    expect(onOpenChange).toHaveBeenCalledWith(true);

    const buttons = [...tray.root.querySelectorAll<HTMLButtonElement>('.friends-orb-btn')];
    expect(buttons).toHaveLength(4);
    expect(buttons[0].querySelector('.friends-orb-badge')?.textContent).toBe('⭐');
    expect(buttons[1].querySelector('.friends-orb-badge')?.textContent).toBe('✓');
    expect(buttons[2].querySelector('.friends-orb-badge')?.textContent).toBe('+');
    expect(buttons[3].querySelector('.friends-orb-badge')?.textContent).toBe('🥚');
    expect(buttons[3].disabled).toBe(true);

    // Dropping below 2 hatched dinos auto-closes the tray
    tray.sync({
      active: false,
      hatchedCount: 1,
      activeIds: ['rex_baby'],
      hatchedIds: ['rex_baby'],
      leadId: 'rex_baby',
    });
    expect(tray.isOpen()).toBe(false);
    expect(tray.root.classList.contains('hidden')).toBe(true);

    tray.dispose();
  });

  it('invokes toggle, invite-all, and solo callbacks and re-enables buttons after async completion', async () => {
    const callbacks: FriendsTrayCallbacks = {
      onToggleMember: vi.fn<FriendsTrayCallbacks['onToggleMember']>(async () => {}),
      onInviteAll: vi.fn<FriendsTrayCallbacks['onInviteAll']>(async () => {}),
      onSolo: vi.fn<FriendsTrayCallbacks['onSolo']>(async () => {}),
      onUiPop: vi.fn<NonNullable<FriendsTrayCallbacks['onUiPop']>>(),
    };
    const tray = new FriendsTrayView(
      { extraClass: 'entry-friends-tray', ariaLabel: 'Choose Friends', compactNames: false },
      callbacks,
    );
    container.appendChild(tray.root);
    tray.sync({
      active: false,
      hatchedCount: 2,
      activeIds: ['rex_baby'],
      hatchedIds: ['rex_baby', 'ptero_mini'],
      leadId: 'rex_baby',
    });
    tray.setOpen(true);

    const orbs = [...tray.root.querySelectorAll<HTMLButtonElement>('.friends-orb-btn')];
    orbs[1].click();
    expect(callbacks.onToggleMember).toHaveBeenCalledWith('ptero_mini');
    await Promise.resolve();
    await Promise.resolve();
    expect(orbs[1].disabled).toBe(false);

    const [allBtn, soloBtn] = [...tray.root.querySelectorAll<HTMLButtonElement>('.friends-pill-btn')];
    allBtn.click();
    expect(callbacks.onInviteAll).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(allBtn.disabled).toBe(false);

    soloBtn.click();
    expect(callbacks.onSolo).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(soloBtn.disabled).toBe(false);
    expect(tray.isOpen()).toBe(false);

    tray.dispose();
  });

  it('applies WebXR dom-overlay guard and safely ignores pending .finally() after dispose()', async () => {
    const toggleDeferred = createDeferred<void>();
    const allDeferred = createDeferred<void>();
    const soloDeferred = createDeferred<void>();
    const onOpenChange = vi.fn<(open: boolean) => void>();

    const tray = new FriendsTrayView(
      {
        extraClass: 'tab-friends-tray',
        ariaLabel: 'Invite Friends',
        compactNames: true,
        webXrOverlayGuard: true,
      },
      {
        onToggleMember: () => toggleDeferred.promise,
        onInviteAll: () => allDeferred.promise,
        onSolo: () => soloDeferred.promise,
        onOpenChange,
      },
    );
    container.appendChild(tray.root);
    tray.sync({
      active: true,
      hatchedCount: 2,
      activeIds: ['rex_baby', 'ptero_mini'],
      hatchedIds: ['rex_baby', 'ptero_mini'],
      leadId: 'rex_baby',
    });
    tray.setOpen(true);

    const parentPointerDown = vi.fn<() => void>();
    container.addEventListener('pointerdown', parentPointerDown);

    const firstOrb = tray.root.querySelector('.friends-orb-btn') as HTMLButtonElement;
    const xrEvt = new Event('beforexrselect', { bubbles: true, cancelable: true });
    firstOrb.dispatchEvent(xrEvt);
    expect(xrEvt.defaultPrevented).toBe(true);

    firstOrb.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(parentPointerDown).not.toHaveBeenCalled();

    // Start async operations, then dispose before they resolve
    const [allBtn, soloBtn] = [...tray.root.querySelectorAll<HTMLButtonElement>('.friends-pill-btn')];
    firstOrb.click();
    allBtn.click();
    soloBtn.click();
    onOpenChange.mockClear();

    tray.dispose();
    tray.dispose(); // idempotent
    expect(container.contains(tray.root)).toBe(false);

    toggleDeferred.resolve(undefined);
    allDeferred.resolve(undefined);
    soloDeferred.resolve(undefined);
    await Promise.resolve();
    await Promise.resolve();

    // Disposed tray must not mutate button states or emit onOpenChange
    expect(firstOrb.disabled).toBe(true);
    expect(allBtn.disabled).toBe(true);
    expect(soloBtn.disabled).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
