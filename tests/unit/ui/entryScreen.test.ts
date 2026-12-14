// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialProfileForSpecies, type PetProfile } from '../../../src/core/domain/petState.ts';
import type { SpeciesId } from '../../../src/core/domain/species.ts';
import {
  createInitialPlayerProfiles,
  type PetRosterSave,
  type PlayerProfilesSave,
} from '../../../src/core/persistence/saveStore.ts';
import type { PwaInstallUiState } from '../../../src/core/platform/pwaInstall.ts';
import type { XrCapabilityReport } from '../../../src/core/platform/sessionState.ts';
import { EntryScreen, type EntryScreenCallbacks } from '../../../src/ui/entryScreen.ts';

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeCallbacks(overrides: Partial<EntryScreenCallbacks> = {}): EntryScreenCallbacks {
  return {
    onEnterAr: vi.fn<EntryScreenCallbacks['onEnterAr']>(async () => {}),
    onEnterArWithRoomScan: vi.fn<EntryScreenCallbacks['onEnterArWithRoomScan']>(async () => {}),
    onEnterCameraAr: vi.fn<EntryScreenCallbacks['onEnterCameraAr']>(async () => {}),
    onOpenPhotoPlayroom: vi.fn<EntryScreenCallbacks['onOpenPhotoPlayroom']>(),
    onLaunchSavedPhotoRoom: vi.fn<NonNullable<EntryScreenCallbacks['onLaunchSavedPhotoRoom']>>(),
    onEnterTouchRoom: vi.fn<EntryScreenCallbacks['onEnterTouchRoom']>(),
    onEnterDesktop: vi.fn<EntryScreenCallbacks['onEnterDesktop']>(),
    onSelectSpecies: vi.fn<EntryScreenCallbacks['onSelectSpecies']>(async () => {}),
    onSelectProfile: vi.fn<EntryScreenCallbacks['onSelectProfile']>(async () => {}),
    onCreateProfile: vi.fn<EntryScreenCallbacks['onCreateProfile']>(async () => {}),
    onUpdateProfile: vi.fn<EntryScreenCallbacks['onUpdateProfile']>(),
    onDeleteProfile: vi.fn<EntryScreenCallbacks['onDeleteProfile']>(async () => true),
    onRenamePet: vi.fn<EntryScreenCallbacks['onRenamePet']>(),
    onTogglePlaydate: vi.fn<EntryScreenCallbacks['onTogglePlaydate']>(async () => true),
    onTogglePlaydateMember: vi.fn<NonNullable<EntryScreenCallbacks['onTogglePlaydateMember']>>(
      async () => {},
    ),
    onInviteAllPlaydate: vi.fn<NonNullable<EntryScreenCallbacks['onInviteAllPlaydate']>>(async () => {}),
    onSoloPlaydate: vi.fn<NonNullable<EntryScreenCallbacks['onSoloPlaydate']>>(async () => {}),
    onShowcaseGreet: vi.fn<EntryScreenCallbacks['onShowcaseGreet']>(),
    onResetEgg: vi.fn<EntryScreenCallbacks['onResetEgg']>(),
    onToggleMute: vi.fn<EntryScreenCallbacks['onToggleMute']>(() => true),
    onTriggerNativeInstall: vi.fn<EntryScreenCallbacks['onTriggerNativeInstall']>(async () => 'accepted'),
    onApplyPwaUpdate: vi.fn<EntryScreenCallbacks['onApplyPwaUpdate']>(),
    onSetMasterVolume: vi.fn<EntryScreenCallbacks['onSetMasterVolume']>(),
    onSetBreakTimerMin: vi.fn<EntryScreenCallbacks['onSetBreakTimerMin']>(),
    onSetLittleExplorerMode: vi.fn<NonNullable<EntryScreenCallbacks['onSetLittleExplorerMode']>>(),
    onSetPreferredPlayMode: vi.fn<NonNullable<EntryScreenCallbacks['onSetPreferredPlayMode']>>(),
    onClearSavedRoomScans: vi.fn<EntryScreenCallbacks['onClearSavedRoomScans']>(),
    onClearAllPhotoRooms: vi.fn<EntryScreenCallbacks['onClearAllPhotoRooms']>(),
    onResetAllDeviceData: vi.fn<EntryScreenCallbacks['onResetAllDeviceData']>(),
    onShowToast: vi.fn<NonNullable<EntryScreenCallbacks['onShowToast']>>(),
    onUiPop: vi.fn<NonNullable<EntryScreenCallbacks['onUiPop']>>(),
    onUiOpen: vi.fn<NonNullable<EntryScreenCallbacks['onUiOpen']>>(),
    ...overrides,
  };
}

function makeRoster(hatched: SpeciesId[] = ['rex_baby', 'ptero_mini']): PetRosterSave {
  const profiles: Record<SpeciesId, PetProfile> = {
    rex_baby: createInitialProfileForSpecies('rex_baby'),
    ptero_mini: createInitialProfileForSpecies('ptero_mini'),
    trike_baby: createInitialProfileForSpecies('trike_baby'),
    brachio_baby: createInitialProfileForSpecies('brachio_baby'),
  };
  for (const sid of hatched) {
    profiles[sid].hatched = true;
  }
  return {
    activeSpeciesId: 'rex_baby',
    displayMode: 'single',
    profiles,
  };
}

function makeDesktopCaps(): XrCapabilityReport {
  return {
    hasWebXr: false,
    arSupported: false,
    cameraArSupported: false,
    isAppleMobile: false,
    isHandheldLikely: false,
    isSecureContext: true,
    reason: 'Desktop Preview',
  };
}

function makeTwoProfiles(): PlayerProfilesSave {
  const base = createInitialPlayerProfiles();
  base.profiles.push({
    id: 'kid_2',
    name: 'Sam',
    avatar: 'star',
    colorHex: '#f59e0b',
    createdAtIso: new Date().toISOString(),
    roster: makeRoster(['rex_baby']),
  });
  return base;
}

function makePwaState(overrides: Partial<PwaInstallUiState> = {}): PwaInstallUiState {
  return {
    platform: 'android',
    defaultTab: 'android',
    isInstalled: false,
    hasNativePrompt: false,
    showInstallButton: true,
    buttonLabel: '📲 Save as App',
    isIosNonSafari: false,
    isSecureContext: true,
    isPrivateLanHost: false,
    updateAvailable: false,
    updateApplying: false,
    ...overrides,
  };
}

describe('EntryScreen & 5 extracted modals behavioral DOM tests', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    container.remove();
    vi.restoreAllMocks();
  });

  it('handles launch CTA, species selection, and Playdate friends tray interactions', async () => {
    const callbacks = makeCallbacks();
    const screen = new EntryScreen(container, 'rex_baby', callbacks);
    screen.setCapabilities(makeDesktopCaps());
    screen.syncRoster(makeRoster(['rex_baby', 'ptero_mini']));
    screen.syncPlaydateState(false, 2, ['rex_baby'], ['rex_baby', 'ptero_mini'], 'rex_baby');

    // Launch Desktop 3D Room
    const heroBtn = container.querySelector('#btn-enter-ar') as HTMLButtonElement;
    expect(heroBtn.disabled).toBe(false);
    heroBtn.click();
    expect(callbacks.onEnterDesktop).toHaveBeenCalledTimes(1);

    // Clicking active species triggers showcase greet; clicking another switches species
    const rexCard = container.querySelector('.species-card[data-species="rex_baby"]') as HTMLButtonElement;
    rexCard.click();
    expect(callbacks.onShowcaseGreet).toHaveBeenCalledTimes(1);

    const pteroCard = container.querySelector(
      '.species-card[data-species="ptero_mini"]',
    ) as HTMLButtonElement;
    pteroCard.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(callbacks.onSelectSpecies).toHaveBeenCalledWith('ptero_mini');
    expect(pteroCard.classList.contains('active')).toBe(true);

    // Opening Entry Playdate Friends tray and inviting Ptero
    const playdateBtn = container.querySelector('#btn-entry-playdate') as HTMLButtonElement;
    expect(playdateBtn.classList.contains('hidden')).toBe(false);
    playdateBtn.click();
    expect(playdateBtn.getAttribute('aria-expanded')).toBe('true');

    const orbs = [...container.querySelectorAll<HTMLButtonElement>('.entry-friends-tray .friends-orb-btn')];
    orbs[1].click();
    expect(callbacks.onTogglePlaydateMember).toHaveBeenCalledWith('ptero_mini');

    screen.dispose();
  });

  it('enforces GrownUpModal 1.8 s parental hold, cancels hold in hideMenu(), and handles 2-tap deletes', () => {
    const callbacks = makeCallbacks();
    const screen = new EntryScreen(container, 'rex_baby', callbacks);
    screen.syncSavedRoom({
      schemaVersion: 1,
      savedAtIso: new Date().toISOString(),
      halfWidth: 2,
      halfDepth: 2,
      obstacles: [],
      highRoosts: [],
      wallClings: [],
      depthCells: [],
    });
    screen.syncSavedPhotoRoom(null, 2);

    const grownUpBtn = container.querySelector('#btn-grownup-corner') as HTMLButtonElement;
    const holdTip = container.querySelector('#grownup-hold-tip') as HTMLSpanElement;
    const modal = container.querySelector('#grownup-modal') as HTMLDivElement;

    // Short press shows hold whisper and keeps modal closed
    grownUpBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(grownUpBtn.classList.contains('is-holding')).toBe(true);
    vi.advanceTimersByTime(500);
    grownUpBtn.dispatchEvent(new Event('pointerup', { bubbles: true }));
    expect(grownUpBtn.classList.contains('is-holding')).toBe(false);
    expect(holdTip.classList.contains('hidden')).toBe(false);
    expect(modal.classList.contains('hidden')).toBe(true);

    // hideMenu() cancels an active 1.8 s hold and strips .is-holding so modal never opens later
    grownUpBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(grownUpBtn.classList.contains('is-holding')).toBe(true);
    screen.hideMenu();
    expect(grownUpBtn.classList.contains('is-holding')).toBe(false);
    vi.advanceTimersByTime(2500);
    expect(modal.classList.contains('hidden')).toBe(true);

    // Full 1.8 s hold opens Grown-Up Corner
    screen.showMenu();
    grownUpBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    vi.advanceTimersByTime(1800);
    expect(modal.classList.contains('hidden')).toBe(false);

    // Volume slider, Break Timer, and Little Explorer toggle
    const volRange = container.querySelector('#grownup-volume-range') as HTMLInputElement;
    volRange.value = '60';
    volRange.dispatchEvent(new Event('input', { bubbles: true }));
    expect(callbacks.onSetMasterVolume).toHaveBeenCalledWith(0.6);

    const timer15 = container.querySelector('[data-break-min="15"]') as HTMLButtonElement;
    timer15.click();
    expect(callbacks.onSetBreakTimerMin).toHaveBeenCalledWith(15);

    const littleBtn = container.querySelector('#btn-age-little') as HTMLButtonElement;
    littleBtn.click();
    expect(callbacks.onSetLittleExplorerMode).toHaveBeenCalledWith(true);

    // 2-tap delete confirmations inside privacy accordion
    const clearScansBtn = container.querySelector('#btn-grownup-clear-scans') as HTMLButtonElement;
    clearScansBtn.click();
    expect(callbacks.onClearSavedRoomScans).not.toHaveBeenCalled();
    expect(clearScansBtn.classList.contains('armed')).toBe(true);
    clearScansBtn.click();
    expect(callbacks.onClearSavedRoomScans).toHaveBeenCalledTimes(1);

    const clearPhotosBtn = container.querySelector('#btn-grownup-clear-photos') as HTMLButtonElement;
    clearPhotosBtn.click();
    expect(callbacks.onClearAllPhotoRooms).not.toHaveBeenCalled();
    clearPhotosBtn.click();
    expect(callbacks.onClearAllPhotoRooms).toHaveBeenCalledTimes(1);

    const resetAllBtn = container.querySelector('#btn-grownup-reset-all') as HTMLButtonElement;
    resetAllBtn.click();
    expect(callbacks.onResetAllDeviceData).not.toHaveBeenCalled();
    resetAllBtn.click();
    expect(callbacks.onResetAllDeviceData).toHaveBeenCalledTimes(1);

    // Escape closes GrownUpModal
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(modal.classList.contains('hidden')).toBe(true);

    screen.dispose();
  });

  it('supports KidProfileModal create, edit, and 2-tap delete flows', async () => {
    const callbacks = makeCallbacks();
    const screen = new EntryScreen(container, 'rex_baby', callbacks);
    const profiles = makeTwoProfiles();
    screen.syncPlayerProfiles(profiles);

    // Open kid switcher tray -> Add Player
    (container.querySelector('#btn-kid-switcher') as HTMLButtonElement).click();
    (container.querySelector('#btn-add-kid-profile') as HTMLButtonElement).click();

    const modal = container.querySelector('#kid-profile-modal') as HTMLDivElement;
    const nameInput = container.querySelector('#kid-name-input') as HTMLInputElement;
    const saveBtn = container.querySelector('#btn-kid-save') as HTMLButtonElement;
    const deleteBtn = container.querySelector('#btn-kid-delete') as HTMLButtonElement;

    expect(modal.classList.contains('hidden')).toBe(false);
    expect(deleteBtn.classList.contains('hidden')).toBe(true);

    nameInput.value = 'Leo';
    (container.querySelector('[data-avatar-opt="rocket"]') as HTMLButtonElement).click();
    saveBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(callbacks.onCreateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Leo', avatar: 'rocket' }),
    );
    expect(modal.classList.contains('hidden')).toBe(true);

    // Edit active player -> Save Changes
    (container.querySelector('#btn-edit-active-kid') as HTMLButtonElement).click();
    expect(modal.classList.contains('hidden')).toBe(false);
    expect(deleteBtn.classList.contains('hidden')).toBe(false);
    nameInput.value = 'Maya';
    saveBtn.click();
    expect(callbacks.onUpdateProfile).toHaveBeenCalledWith(
      profiles.profiles[0].id,
      expect.objectContaining({ name: 'Maya' }),
    );
    expect(modal.classList.contains('hidden')).toBe(true);

    // Edit again -> 2-tap Delete
    (container.querySelector('#btn-edit-active-kid') as HTMLButtonElement).click();
    deleteBtn.click();
    expect(callbacks.onDeleteProfile).not.toHaveBeenCalled();
    expect(deleteBtn.classList.contains('armed')).toBe(true);
    deleteBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(callbacks.onDeleteProfile).toHaveBeenCalledWith(profiles.profiles[0].id);
    expect(modal.classList.contains('hidden')).toBe(true);

    screen.dispose();
  });

  it('supports PetNicknameModal presets, save, and clear-to-default', () => {
    const callbacks = makeCallbacks();
    const screen = new EntryScreen(container, 'rex_baby', callbacks);
    const roster = makeRoster(['rex_baby']);
    roster.profiles.rex_baby.nickname = 'OldName';
    screen.syncRoster(roster);

    (container.querySelector('#btn-spotlight-rename') as HTMLButtonElement).click();
    const modal = container.querySelector('#pet-nickname-modal') as HTMLDivElement;
    const input = container.querySelector('#pet-nick-input') as HTMLInputElement;
    expect(modal.classList.contains('hidden')).toBe(false);
    expect(input.value).toBe('OldName');

    // Click a 1-tap preset chip, then save
    const presetChip = container.querySelector('.nick-preset-chip') as HTMLButtonElement;
    expect(presetChip).not.toBeNull();
    const presetText = presetChip.textContent ?? '';
    presetChip.click();
    expect(input.value).toBe(presetText);

    (container.querySelector('#btn-nick-save') as HTMLButtonElement).click();
    expect(callbacks.onRenamePet).toHaveBeenCalledWith('rex_baby', presetText);
    expect(modal.classList.contains('hidden')).toBe(true);

    // Re-open and click Use Default (clear)
    (container.querySelector('#btn-spotlight-rename') as HTMLButtonElement).click();
    (container.querySelector('#btn-nick-clear') as HTMLButtonElement).click();
    expect(callbacks.onRenamePet).toHaveBeenCalledWith('rex_baby', null);
    expect(modal.classList.contains('hidden')).toBe(true);

    screen.dispose();
  });

  it('supports ResetEggModal 2-tap confirmation and PwaInstallModal tabs + Escape/backdrop dismissal', () => {
    const callbacks = makeCallbacks();
    const screen = new EntryScreen(container, 'rex_baby', callbacks);
    screen.syncRoster(makeRoster(['rex_baby', 'ptero_mini']));
    screen.syncPwaInstallState(makePwaState());

    // Open GrownUpModal via shift+pointerdown, then launch ResetEggModal
    const grownUpBtn = container.querySelector('#btn-grownup-corner') as HTMLButtonElement;
    const shiftDown = new MouseEvent('pointerdown', { bubbles: true, shiftKey: true });
    grownUpBtn.dispatchEvent(shiftDown);
    (container.querySelector('#btn-reset-entry') as HTMLButtonElement).click();

    const resetModal = container.querySelector('#reset-egg-modal') as HTMLDivElement;
    expect(resetModal.classList.contains('hidden')).toBe(false);

    // Unhatched trike row is disabled; hatched rex row requires 2 taps
    const trikeRow = resetModal.querySelector('[data-reset-species="trike_baby"]') as HTMLButtonElement;
    expect(trikeRow.disabled).toBe(true);

    const rexRow = resetModal.querySelector('[data-reset-species="rex_baby"]') as HTMLButtonElement;
    rexRow.click();
    expect(callbacks.onResetEgg).not.toHaveBeenCalled();
    expect(rexRow.classList.contains('armed')).toBe(true);

    rexRow.click();
    expect(callbacks.onResetEgg).toHaveBeenCalledWith('rex_baby');
    expect(resetModal.classList.contains('hidden')).toBe(true);

    // Open PwaInstallModal from GrownUpModal, switch tabs, and close via backdrop + Escape
    grownUpBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, shiftKey: true }));
    (container.querySelector('#btn-install-app') as HTMLButtonElement).click();

    const pwaModal = container.querySelector('#pwa-install-modal') as HTMLDivElement;
    expect(pwaModal.classList.contains('hidden')).toBe(false);

    const iosTab = pwaModal.querySelector('[data-pwa-tab="ios"]') as HTMLButtonElement;
    iosTab.click();
    expect(iosTab.classList.contains('active')).toBe(true);
    expect(pwaModal.querySelectorAll('#pwa-step-list li').length).toBeGreaterThan(0);

    // Backdrop click closes modal
    pwaModal.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(pwaModal.classList.contains('hidden')).toBe(true);

    // Re-open and close via Escape
    grownUpBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, shiftKey: true }));
    (container.querySelector('#btn-install-app') as HTMLButtonElement).click();
    expect(pwaModal.classList.contains('hidden')).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(pwaModal.classList.contains('hidden')).toBe(true);

    screen.dispose();
  });

  it('guards pending async promises after dispose() and removes all DOM nodes cleanly', async () => {
    const speciesDeferred = createDeferred<void>();
    const profileDeferred = createDeferred<void>();
    const createDeferredProfile = createDeferred<void>();

    const callbacks = makeCallbacks({
      onSelectSpecies: vi.fn<EntryScreenCallbacks['onSelectSpecies']>(() => speciesDeferred.promise),
      onSelectProfile: vi.fn<EntryScreenCallbacks['onSelectProfile']>(() => profileDeferred.promise),
      onCreateProfile: vi.fn<EntryScreenCallbacks['onCreateProfile']>(() => createDeferredProfile.promise),
    });
    const screen = new EntryScreen(container, 'rex_baby', callbacks);
    screen.syncPlayerProfiles(makeTwoProfiles());
    screen.syncRoster(makeRoster(['rex_baby']));

    // Trigger pending species switch + pending profile switch + pending profile create
    (container.querySelector('.species-card[data-species="ptero_mini"]') as HTMLButtonElement).click();
    const kidPills = [...container.querySelectorAll<HTMLButtonElement>('.kid-pill')];
    kidPills[1].click();
    (container.querySelector('#btn-add-kid-profile') as HTMLButtonElement).click();
    (container.querySelector('#btn-kid-save') as HTMLButtonElement).click();

    // Dispose before any promise resolves
    screen.dispose();
    screen.dispose(); // idempotent
    expect(container.querySelector('.overlay-backdrop')).toBeNull();

    speciesDeferred.resolve(undefined);
    profileDeferred.resolve(undefined);
    createDeferredProfile.resolve(undefined);
    await Promise.resolve();
    await Promise.resolve();

    expect(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))).not.toThrow();
  });
});
