import { MAX_PET_NICKNAME_LENGTH, PET_NICKNAME_PRESETS } from '../../core/domain/petState.ts';
import { getSpeciesConfig, type SpeciesId } from '../../core/domain/species.ts';
import { bindModalShell, type ModalShellHandle } from './modalShell.ts';

export interface PetNicknameModalCallbacks {
  readonly onRenamePet: (speciesId: SpeciesId, nickname: string | null) => void;
  readonly onUiPop?: (pitchScale?: number) => void;
}

/**
 * Dino Nickname modal with species-specific 1-tap preset chips, save, and reset-to-default.
 */
export class PetNicknameModal {
  public readonly root: HTMLDivElement;

  private readonly titleEl: HTMLElement;
  private readonly portraitImg: HTMLImageElement;
  private readonly inputEl: HTMLInputElement;
  private readonly presetsWrap: HTMLDivElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly clearBtn: HTMLButtonElement;
  private readonly callbacks: PetNicknameModalCallbacks;
  private readonly shell: ModalShellHandle;

  private targetSpeciesId: SpeciesId = 'rex_baby';
  private disposed = false;

  constructor(container: HTMLElement, callbacks: PetNicknameModalCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'entry-modal-backdrop hidden';
    this.root.id = 'pet-nickname-modal';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'nick-modal-title');
    this.root.innerHTML = `
      <div class="entry-modal-card">
        <div class="entry-modal-head">
          <div class="nick-modal-head-left">
            <img class="nick-modal-portrait" id="nick-modal-portrait" src="" alt="" />
            <h2 id="nick-modal-title">Name Your Dino</h2>
          </div>
          <button type="button" class="modal-close-btn" id="btn-nick-modal-close" aria-label="Close">✖️</button>
        </div>
        <label class="modal-field-label" for="pet-nick-input">Nickname <span class="modal-optional">(optional)</span></label>
        <input type="text" class="modal-text-input" id="pet-nick-input" maxlength="${MAX_PET_NICKNAME_LENGTH}" placeholder="e.g. Chompy, Sky, Bumpy…" autocomplete="off" />

        <div class="modal-field-label">Quick 1-Tap Ideas</div>
        <div class="nick-presets-wrap" id="nick-presets-wrap"></div>

        <div class="entry-modal-actions">
          <button type="button" class="modal-btn modal-btn-ghost" id="btn-nick-clear">Use Default</button>
          <div class="entry-modal-actions-right">
            <button type="button" class="modal-btn modal-btn-ghost" id="btn-nick-cancel">Cancel</button>
            <button type="button" class="modal-btn modal-btn-primary" id="btn-nick-save">Save Name</button>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.titleEl = this.root.querySelector('#nick-modal-title') as HTMLElement;
    this.portraitImg = this.root.querySelector('#nick-modal-portrait') as HTMLImageElement;
    this.inputEl = this.root.querySelector('#pet-nick-input') as HTMLInputElement;
    this.presetsWrap = this.root.querySelector('#nick-presets-wrap') as HTMLDivElement;
    this.saveBtn = this.root.querySelector('#btn-nick-save') as HTMLButtonElement;
    this.clearBtn = this.root.querySelector('#btn-nick-clear') as HTMLButtonElement;

    this.shell = bindModalShell({
      backdrop: this.root,
      closeButtons: [
        this.root.querySelector<HTMLButtonElement>('#btn-nick-modal-close'),
        this.root.querySelector<HTMLButtonElement>('#btn-nick-cancel'),
      ],
      isOpen: () => this.isOpen(),
      onClose: () => this.close(),
    });

    const onInputKeydown = (ev: KeyboardEvent): void => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.saveBtn.click();
      }
    };
    this.inputEl.addEventListener('keydown', onInputKeydown);
    this.shell.addCleanup(() => this.inputEl.removeEventListener('keydown', onInputKeydown));

    const onSaveClick = (): void => {
      const val = this.inputEl.value.trim();
      this.callbacks.onRenamePet(this.targetSpeciesId, val || null);
      this.close();
    };
    this.saveBtn.addEventListener('click', onSaveClick);
    this.shell.addCleanup(() => this.saveBtn.removeEventListener('click', onSaveClick));

    const onClearClick = (): void => {
      this.callbacks.onRenamePet(this.targetSpeciesId, null);
      this.close();
    };
    this.clearBtn.addEventListener('click', onClearClick);
    this.shell.addCleanup(() => this.clearBtn.removeEventListener('click', onClearClick));
  }

  public isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public open(speciesId: SpeciesId, currentNickname: string | null): void {
    this.targetSpeciesId = speciesId;
    const cfg = getSpeciesConfig(speciesId);
    const currentNick = currentNickname ?? '';

    this.titleEl.textContent = `Name ${cfg.shortName}`;
    this.portraitImg.src = cfg.portraitPath;
    this.portraitImg.alt = cfg.shortName;
    this.inputEl.value = currentNick;
    this.clearBtn.classList.toggle('hidden', !currentNick);

    const presets = PET_NICKNAME_PRESETS[speciesId];
    this.presetsWrap.innerHTML = '';
    for (const preset of presets) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `nick-preset-chip${currentNick === preset ? ' active' : ''}`;
      chip.textContent = preset;
      chip.addEventListener('click', () => {
        this.callbacks.onUiPop?.(1.08);
        this.inputEl.value = preset;
        for (const c of this.presetsWrap.querySelectorAll('.nick-preset-chip')) {
          c.classList.toggle('active', c === chip);
        }
      });
      this.presetsWrap.appendChild(chip);
    }
    this.root.classList.remove('hidden');
  }

  public close(): void {
    this.root.classList.add('hidden');
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.close();
    this.shell.dispose();
    this.root.remove();
  }
}
