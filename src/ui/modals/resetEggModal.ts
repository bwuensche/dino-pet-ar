import { getBondProgress } from '../../core/domain/bondProgression.ts';
import { getPetDisplayName } from '../../core/domain/petState.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../../core/domain/species.ts';
import { TwoTapConfirmMachine } from '../../core/hud/hudState.ts';
import type { PetRosterSave } from '../../core/persistence/saveStore.ts';
import { bindModalShell, createWindowTimerAdapter, type ModalShellHandle } from './modalShell.ts';

export interface ResetEggModalCallbacks {
  readonly onConfirmResetEgg: (speciesId: SpeciesId, petName: string) => void;
}

/**
 * Explicit Reset Dino to Egg modal with per-species 2-tap safety confirmation.
 */
export class ResetEggModal {
  public readonly root: HTMLDivElement;

  private readonly subEl: HTMLParagraphElement;
  private readonly listEl: HTMLDivElement;
  private readonly callbacks: ResetEggModalCallbacks;
  private readonly resetRowConfirm: TwoTapConfirmMachine<SpeciesId>;
  private readonly shell: ModalShellHandle;

  private disposed = false;

  constructor(container: HTMLElement, callbacks: ResetEggModalCallbacks) {
    this.callbacks = callbacks;

    this.resetRowConfirm = new TwoTapConfirmMachine<SpeciesId>({
      timeoutMs: 4200,
      timer: createWindowTimerAdapter(),
      onChange: (state) => this.renderConfirmVisual(state.armedKey),
    });

    this.root = document.createElement('div');
    this.root.className = 'entry-modal-backdrop hidden';
    this.root.id = 'reset-egg-modal';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'reset-modal-title');
    this.root.innerHTML = `
      <div class="entry-modal-card reset-modal-card">
        <div class="entry-modal-head">
          <h2 id="reset-modal-title">🥚 Reset Dino to Egg</h2>
          <button type="button" class="modal-close-btn" id="btn-reset-modal-close" aria-label="Close">✖️</button>
        </div>
        <p class="reset-modal-sub" id="reset-modal-sub">Tap a hatched dino twice to confirm resetting it back to a fresh egg.</p>
        <div class="reset-dino-list" id="reset-dino-list"></div>
        <div class="entry-modal-actions">
          <div class="entry-modal-actions-right">
            <button type="button" class="modal-btn modal-btn-ghost" id="btn-reset-cancel">Cancel</button>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.subEl = this.root.querySelector('#reset-modal-sub') as HTMLParagraphElement;
    this.listEl = this.root.querySelector('#reset-dino-list') as HTMLDivElement;

    this.shell = bindModalShell({
      backdrop: this.root,
      closeButtons: [
        this.root.querySelector<HTMLButtonElement>('#btn-reset-modal-close'),
        this.root.querySelector<HTMLButtonElement>('#btn-reset-cancel'),
      ],
      isOpen: () => this.isOpen(),
      onClose: () => this.close(),
    });
  }

  public isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public open(roster: PetRosterSave | null, activeSpeciesId: SpeciesId): void {
    this.resetRowConfirm.disarm();
    this.listEl.innerHTML = '';
    let hatchedCount = 0;

    for (const sid of ALL_SPECIES_IDS) {
      const cfg = getSpeciesConfig(sid);
      const profile = roster?.profiles[sid] ?? null;
      const isHatched = Boolean(profile?.hatched);
      if (isHatched) hatchedCount += 1;

      const petName = getPetDisplayName(profile, true);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `reset-dino-row${isHatched ? ' is-hatched' : ' is-egg'}${sid === activeSpeciesId ? ' is-current' : ''}`;
      row.dataset.resetSpecies = sid;
      row.disabled = !isHatched;

      const portrait = document.createElement('img');
      portrait.className = 'reset-dino-portrait';
      portrait.src = cfg.portraitPath;
      portrait.alt = petName;

      const meta = document.createElement('span');
      meta.className = 'reset-dino-meta';

      const nameEl = document.createElement('strong');
      nameEl.className = 'reset-dino-name';
      nameEl.textContent = petName;

      const subEl = document.createElement('span');
      subEl.className = 'reset-dino-status';
      if (isHatched && profile) {
        const prog = getBondProgress(profile);
        subEl.textContent = prog.isMaxLevel
          ? `★ Lv ${prog.level} ${prog.title} (Max)`
          : `★ Lv ${prog.level} ${prog.title}`;
      } else {
        subEl.textContent = '🥚 Already an unhatched egg';
      }
      meta.append(nameEl, subEl);

      const pill = document.createElement('span');
      pill.className = `reset-dino-pill${isHatched ? ' is-danger' : ''}`;
      pill.textContent = isHatched ? 'Reset Egg' : 'Egg';

      row.append(portrait, meta, pill);

      if (isHatched) {
        row.addEventListener('click', () => {
          if (this.resetRowConfirm.tap(sid) === 'armed') return;
          this.close();
          this.callbacks.onConfirmResetEgg(sid, petName);
        });
      }
      this.listEl.appendChild(row);
    }

    this.subEl.textContent =
      hatchedCount > 0
        ? 'Tap any hatched dino twice to confirm resetting it back to a fresh egg.'
        : 'All dinos are already fresh unhatched eggs! Pick a dino and play to hatch it.';
    this.root.classList.remove('hidden');
  }

  public close(): void {
    this.resetRowConfirm.disarm();
    this.root.classList.add('hidden');
  }

  private renderConfirmVisual(armedSpecies: SpeciesId | null): void {
    for (const row of this.listEl.querySelectorAll<HTMLButtonElement>('.reset-dino-row')) {
      const sid = row.dataset.resetSpecies as SpeciesId | undefined;
      const isArmed = Boolean(armedSpecies && sid === armedSpecies);
      row.classList.toggle('armed', isArmed);
      const pill = row.querySelector<HTMLSpanElement>('.reset-dino-pill');
      if (pill && row.classList.contains('is-hatched')) {
        pill.textContent = isArmed ? '⚠️ Tap Again' : 'Reset Egg';
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resetRowConfirm.dispose();
    this.close();
    this.shell.dispose();
    this.root.remove();
  }
}
