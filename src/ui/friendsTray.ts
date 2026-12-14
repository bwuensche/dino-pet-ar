import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';

export interface FriendsTrayOptions {
  /** Extra layout class applied alongside `friends-picker-tray` (e.g. `tab-friends-tray`, `hud-friends-tray`, `entry-friends-tray`). */
  readonly extraClass: string;
  /** Accessible group label for the picker tray. */
  readonly ariaLabel: string;
  /** Whether orb labels use `compactShortName` (Playroom HUD) or `shortName` (Entry Screen). */
  readonly compactNames: boolean;
  /** When true, cancels `beforexrselect` and stops `pointerdown` propagation for WebXR `dom-overlay`. */
  readonly webXrOverlayGuard?: boolean;
}

export interface FriendsTrayCallbacks {
  readonly onToggleMember: (speciesId: SpeciesId) => Promise<void> | void;
  readonly onInviteAll: () => Promise<unknown> | void;
  readonly onSolo: () => Promise<void> | void;
  readonly onUiPop?: (pitchScale?: number) => void;
  readonly onOpenChange?: (open: boolean) => void;
}

export interface FriendsTrayState {
  readonly active: boolean;
  readonly hatchedCount: number;
  readonly activeIds: readonly SpeciesId[];
  readonly hatchedIds: readonly SpeciesId[];
  readonly leadId?: SpeciesId;
}

function preventXrSelect(ev: Event): void {
  ev.preventDefault();
}

function stopPointerDownPropagation(ev: Event): void {
  ev.stopPropagation();
}

/**
 * Self-contained Choose-Your-Herd Playdate Friends Picker Tray component shared by
 * both `PlayroomHud` (Desktop & Handheld) and `EntryScreen`.
 */
export class FriendsTrayView {
  public readonly root: HTMLDivElement;

  private readonly friendButtons = new Map<SpeciesId, HTMLButtonElement>();
  private readonly friendBadges = new Map<SpeciesId, HTMLSpanElement>();
  private readonly allBtn: HTMLButtonElement;
  private readonly soloBtn: HTMLButtonElement;
  private readonly callbacks: FriendsTrayCallbacks;
  private readonly cleanups: Array<() => void> = [];

  private open = false;
  private hatchedCount = 0;
  private hatchedIds: readonly SpeciesId[] = [];
  private disposed = false;

  constructor(opts: FriendsTrayOptions, callbacks: FriendsTrayCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = `friends-picker-tray ${opts.extraClass} hidden`;
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', opts.ariaLabel);

    const orbsWrap = document.createElement('div');
    orbsWrap.className = 'friends-picker-orbs';

    for (const sid of ALL_SPECIES_IDS) {
      const cfg = getSpeciesConfig(sid);
      const label = opts.compactNames ? cfg.compactShortName : cfg.shortName;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'friends-orb-btn';
      btn.setAttribute('aria-label', `Invite ${cfg.shortName}`);

      const imgWrap = document.createElement('span');
      imgWrap.className = `portrait-orb-img-wrap species-ring-${sid}`;

      const img = document.createElement('img');
      img.src = cfg.portraitPath;
      img.alt = cfg.shortName;

      const badge = document.createElement('span');
      badge.className = 'friends-orb-badge';
      badge.textContent = '+';

      imgWrap.append(img, badge);

      const nameEl = document.createElement('span');
      nameEl.className = 'friends-orb-name';
      nameEl.textContent = label;

      btn.append(imgWrap, nameEl);
      orbsWrap.appendChild(btn);

      this.friendButtons.set(sid, btn);
      this.friendBadges.set(sid, badge);

      const onFriendClick = (): void => {
        this.callbacks.onUiPop?.(1.08);
        btn.disabled = true;
        void Promise.resolve(this.callbacks.onToggleMember(sid)).finally(() => {
          if (this.disposed) return;
          const isHatched = this.hatchedIds.length === 0 || this.hatchedIds.includes(sid);
          btn.disabled = !isHatched;
        });
      };
      btn.addEventListener('click', onFriendClick);
      this.cleanups.push(() => btn.removeEventListener('click', onFriendClick));
    }

    const pillsWrap = document.createElement('div');
    pillsWrap.className = 'friends-picker-pills';

    this.allBtn = document.createElement('button');
    this.allBtn.type = 'button';
    this.allBtn.className = 'friends-pill-btn';
    this.allBtn.setAttribute('aria-label', 'Invite All Hatched Dinos');
    this.allBtn.innerHTML =
      '<span class="friends-pill-icon">🐾</span><span class="friends-pill-text">All</span>';

    const onAllClick = (): void => {
      this.callbacks.onUiPop?.(1.14);
      this.allBtn.disabled = true;
      void Promise.resolve(this.callbacks.onInviteAll()).finally(() => {
        if (!this.disposed) this.allBtn.disabled = false;
      });
    };
    this.allBtn.addEventListener('click', onAllClick);
    this.cleanups.push(() => this.allBtn.removeEventListener('click', onAllClick));

    this.soloBtn = document.createElement('button');
    this.soloBtn.type = 'button';
    this.soloBtn.className = 'friends-pill-btn';
    this.soloBtn.setAttribute('aria-label', 'Solo Dino');
    this.soloBtn.innerHTML =
      '<span class="friends-pill-icon">1️⃣</span><span class="friends-pill-text">Solo</span>';

    const onSoloClick = (): void => {
      this.callbacks.onUiPop?.(0.95);
      this.soloBtn.disabled = true;
      void Promise.resolve(this.callbacks.onSolo()).finally(() => {
        if (this.disposed) return;
        this.soloBtn.disabled = false;
        this.setOpen(false);
      });
    };
    this.soloBtn.addEventListener('click', onSoloClick);
    this.cleanups.push(() => this.soloBtn.removeEventListener('click', onSoloClick));

    pillsWrap.append(this.allBtn, this.soloBtn);
    this.root.append(orbsWrap, pillsWrap);

    if (opts.webXrOverlayGuard) {
      this.installOverlayGuards();
    }
  }

  private installOverlayGuards(): void {
    const guarded: HTMLElement[] = [this.root, this.allBtn, this.soloBtn, ...this.friendButtons.values()];
    for (const el of guarded) {
      el.addEventListener('beforexrselect', preventXrSelect);
      el.addEventListener('pointerdown', stopPointerDownPropagation);
      this.cleanups.push(() => {
        el.removeEventListener('beforexrselect', preventXrSelect);
        el.removeEventListener('pointerdown', stopPointerDownPropagation);
      });
    }
  }

  public isOpen(): boolean {
    return this.open;
  }

  public setOpen(open: boolean): boolean {
    const next = open && this.hatchedCount >= 2;
    const changed = this.open !== next;
    this.open = next;
    this.root.classList.toggle('hidden', !this.open);
    if (changed) {
      this.callbacks.onOpenChange?.(this.open);
    }
    return this.open;
  }

  public sync(state: FriendsTrayState): void {
    const { active, hatchedCount, activeIds, hatchedIds, leadId } = state;
    this.hatchedCount = hatchedCount;
    this.hatchedIds = hatchedIds;

    const canPlaydate = hatchedCount >= 2;
    const activeCount = activeIds.length;

    if (!canPlaydate && this.open) {
      this.setOpen(false);
    }

    for (const [sid, btn] of this.friendButtons.entries()) {
      const isHatched = hatchedIds.length === 0 || hatchedIds.includes(sid);
      const isIn = activeIds.includes(sid);
      const isLead = sid === leadId;
      btn.classList.toggle('is-in-room', isIn);
      btn.classList.toggle('is-lead', isLead);
      btn.classList.toggle('is-unhatched', !isHatched);
      btn.disabled = !isHatched;
      const badge = this.friendBadges.get(sid);
      if (badge) {
        badge.textContent = !isHatched ? '🥚' : isLead && isIn ? '⭐' : isIn ? '✓' : '+';
      }
    }
    this.allBtn.classList.toggle('active', active && activeCount >= hatchedCount && canPlaydate);
    this.soloBtn.classList.toggle('active', !active);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.root.remove();
  }
}
