import { TwoTapConfirmMachine } from '../../core/hud/hudState.ts';
import {
  MAX_PLAYER_NAME_LENGTH,
  PROFILE_AVATARS,
  PROFILE_COLORS,
  type PlayerProfile,
  type PlayerProfilesSave,
  type ProfileAvatarId,
} from '../../core/persistence/saveStore.ts';
import { bindModalShell, createWindowTimerAdapter, type ModalShellHandle } from './modalShell.ts';

export interface KidProfileModalCallbacks {
  readonly onCreateProfile: (input: {
    name: string;
    avatar: ProfileAvatarId;
    colorHex: string;
  }) => Promise<void>;
  readonly onUpdateProfile: (
    profileId: string,
    patch: { name: string; avatar: ProfileAvatarId; colorHex: string },
  ) => void;
  readonly onDeleteProfile: (profileId: string) => Promise<boolean>;
  readonly onUiPop?: (pitchScale?: number) => void;
}

/**
 * Kid Player Profile Create / Edit / 2-Tap Delete modal embedded in `EntryScreen`.
 */
export class KidProfileModal {
  public readonly root: HTMLDivElement;

  private readonly titleEl: HTMLElement;
  private readonly nameInput: HTMLInputElement;
  private readonly avatarGrid: HTMLDivElement;
  private readonly colorGrid: HTMLDivElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly deleteBtn: HTMLButtonElement;
  private readonly callbacks: KidProfileModalCallbacks;
  private readonly deleteKidConfirm: TwoTapConfirmMachine<'delete_kid'>;
  private readonly shell: ModalShellHandle;

  private mode: 'create' | 'edit' = 'create';
  private targetId: string | null = null;
  private avatar: ProfileAvatarId = 'dino';
  private colorHex: string = PROFILE_COLORS[0];
  private latestProfiles: PlayerProfilesSave | null = null;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: KidProfileModalCallbacks) {
    this.callbacks = callbacks;

    this.deleteKidConfirm = new TwoTapConfirmMachine<'delete_kid'>({
      timeoutMs: 3600,
      timer: createWindowTimerAdapter(),
      onChange: (state) => this.renderDeleteConfirmVisual(state.armedKey === 'delete_kid'),
    });

    const avatarButtonsHtml = PROFILE_AVATARS.map(
      (a) =>
        `<button type="button" class="kid-avatar-opt" data-avatar-opt="${a.id}" aria-label="${a.label}" title="${a.label}">${a.emoji}</button>`,
    ).join('');

    const colorSwatchesHtml = PROFILE_COLORS.map(
      (hex) =>
        `<button type="button" class="kid-color-opt" data-color-opt="${hex}" style="--swatch:${hex}" aria-label="Color ${hex}"></button>`,
    ).join('');

    this.root = document.createElement('div');
    this.root.className = 'entry-modal-backdrop hidden';
    this.root.id = 'kid-profile-modal';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'kid-modal-title');
    this.root.innerHTML = `
      <div class="entry-modal-card">
        <div class="entry-modal-head">
          <h2 id="kid-modal-title">Add Player</h2>
          <button type="button" class="modal-close-btn" id="btn-kid-modal-close" aria-label="Close">✖️</button>
        </div>
        <label class="modal-field-label" for="kid-name-input">Player's Name <span class="modal-optional">(optional)</span></label>
        <input type="text" class="modal-text-input" id="kid-name-input" maxlength="${MAX_PLAYER_NAME_LENGTH}" placeholder="e.g. Dino Pal or Explorer 1" autocomplete="off" />

        <div class="modal-field-label">Pick an Icon</div>
        <div class="kid-avatar-grid" id="kid-avatar-grid">${avatarButtonsHtml}</div>

        <div class="modal-field-label">Pick a Color</div>
        <div class="kid-color-grid" id="kid-color-grid">${colorSwatchesHtml}</div>

        <div class="entry-modal-actions">
          <button type="button" class="modal-btn modal-btn-danger hidden" id="btn-kid-delete">🗑️ Delete</button>
          <div class="entry-modal-actions-right">
            <button type="button" class="modal-btn modal-btn-ghost" id="btn-kid-cancel">Cancel</button>
            <button type="button" class="modal-btn modal-btn-primary" id="btn-kid-save">Save Player</button>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.titleEl = this.root.querySelector('#kid-modal-title') as HTMLElement;
    this.nameInput = this.root.querySelector('#kid-name-input') as HTMLInputElement;
    this.avatarGrid = this.root.querySelector('#kid-avatar-grid') as HTMLDivElement;
    this.colorGrid = this.root.querySelector('#kid-color-grid') as HTMLDivElement;
    this.saveBtn = this.root.querySelector('#btn-kid-save') as HTMLButtonElement;
    this.deleteBtn = this.root.querySelector('#btn-kid-delete') as HTMLButtonElement;

    this.shell = bindModalShell({
      backdrop: this.root,
      closeButtons: [
        this.root.querySelector<HTMLButtonElement>('#btn-kid-modal-close'),
        this.root.querySelector<HTMLButtonElement>('#btn-kid-cancel'),
      ],
      isOpen: () => this.isOpen(),
      onClose: () => this.close(),
    });

    for (const btn of this.avatarGrid.querySelectorAll<HTMLButtonElement>('[data-avatar-opt]')) {
      const onAvatarClick = (): void => {
        this.callbacks.onUiPop?.(1.06);
        this.avatar = btn.dataset.avatarOpt as ProfileAvatarId;
        this.syncSelections();
      };
      btn.addEventListener('click', onAvatarClick);
      this.shell.addCleanup(() => btn.removeEventListener('click', onAvatarClick));
    }

    for (const btn of this.colorGrid.querySelectorAll<HTMLButtonElement>('[data-color-opt]')) {
      const onColorClick = (): void => {
        this.callbacks.onUiPop?.(1.06);
        const col = btn.dataset.colorOpt;
        if (col) {
          this.colorHex = col;
          this.syncSelections();
        }
      };
      btn.addEventListener('click', onColorClick);
      this.shell.addCleanup(() => btn.removeEventListener('click', onColorClick));
    }

    const onInputKeydown = (ev: KeyboardEvent): void => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.saveBtn.click();
      }
    };
    this.nameInput.addEventListener('keydown', onInputKeydown);
    this.shell.addCleanup(() => this.nameInput.removeEventListener('keydown', onInputKeydown));

    const onSaveClick = (): void => {
      const name = this.nameInput.value;
      const avatar = this.avatar;
      const colorHex = this.colorHex;
      if (this.mode === 'create') {
        this.saveBtn.disabled = true;
        void this.callbacks.onCreateProfile({ name, avatar, colorHex }).finally(() => {
          if (this.disposed) return;
          this.saveBtn.disabled = false;
          this.close();
        });
      } else if (this.targetId) {
        this.callbacks.onUpdateProfile(this.targetId, { name, avatar, colorHex });
        this.close();
      }
    };
    this.saveBtn.addEventListener('click', onSaveClick);
    this.shell.addCleanup(() => this.saveBtn.removeEventListener('click', onSaveClick));

    const onDeleteClick = (): void => {
      if (!this.targetId || !this.latestProfiles || this.latestProfiles.profiles.length <= 1) return;
      if (this.deleteKidConfirm.tap('delete_kid') === 'armed') return;
      const idToDelete = this.targetId;
      this.deleteBtn.disabled = true;
      void this.callbacks.onDeleteProfile(idToDelete).finally(() => {
        if (this.disposed) return;
        this.deleteBtn.disabled = false;
        this.close();
      });
    };
    this.deleteBtn.addEventListener('click', onDeleteClick);
    this.shell.addCleanup(() => this.deleteBtn.removeEventListener('click', onDeleteClick));
  }

  public isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public syncProfiles(state: PlayerProfilesSave): void {
    this.latestProfiles = state;
  }

  public open(mode: 'create' | 'edit', target?: PlayerProfile): void {
    this.deleteKidConfirm.disarm();
    this.mode = mode;
    if (mode === 'edit' && target) {
      this.targetId = target.id;
      this.titleEl.textContent = `Edit ${target.name}`;
      this.nameInput.value = target.name;
      this.avatar = target.avatar;
      this.colorHex = target.colorHex;
      this.saveBtn.textContent = 'Save Changes';
      const canDelete = (this.latestProfiles?.profiles.length ?? 1) > 1;
      this.deleteBtn.classList.toggle('hidden', !canDelete);
    } else {
      const nextIdx = this.latestProfiles?.profiles.length ?? 1;
      this.targetId = null;
      this.titleEl.textContent = 'Add Player';
      this.nameInput.value = '';
      this.nameInput.placeholder = `e.g. Dino Pal (default: Player ${nextIdx + 1})`;
      this.avatar = PROFILE_AVATARS[nextIdx % PROFILE_AVATARS.length]?.id ?? 'rainbow';
      this.colorHex = PROFILE_COLORS[nextIdx % PROFILE_COLORS.length] ?? PROFILE_COLORS[0];
      this.saveBtn.textContent = 'Add Player';
      this.deleteBtn.classList.add('hidden');
    }
    this.syncSelections();
    this.root.classList.remove('hidden');
  }

  public close(): void {
    this.deleteKidConfirm.disarm();
    this.root.classList.add('hidden');
  }

  private syncSelections(): void {
    for (const btn of this.avatarGrid.querySelectorAll<HTMLButtonElement>('[data-avatar-opt]')) {
      btn.classList.toggle('active', btn.dataset.avatarOpt === this.avatar);
    }
    for (const btn of this.colorGrid.querySelectorAll<HTMLButtonElement>('[data-color-opt]')) {
      btn.classList.toggle('active', btn.dataset.colorOpt === this.colorHex);
    }
  }

  private renderDeleteConfirmVisual(armed: boolean): void {
    this.deleteBtn.classList.toggle('armed', armed);
    if (!armed) {
      this.deleteBtn.textContent = '🗑️ Delete';
      return;
    }
    const target = this.latestProfiles?.profiles.find((p) => p.id === this.targetId);
    const label = target?.name ?? 'this player';
    this.deleteBtn.textContent = `⚠️ Delete ${label}'s dinos?`;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.deleteKidConfirm.dispose();
    this.close();
    this.shell.dispose();
    this.root.remove();
  }
}
