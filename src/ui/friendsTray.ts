import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';

export interface FriendsTrayMarkupOptions {
  /** Extra layout class applied alongside `friends-picker-tray` (e.g. `tab-friends-tray`, `hud-friends-tray`, `entry-friends-tray`). */
  readonly extraClass: string;
  /** Accessible group label for the picker tray. */
  readonly ariaLabel: string;
  /** HTML attribute used on the tray root (e.g. `id="entry-friends-tray"` or `data-hud-el="friends-tray"`). */
  readonly rootAttr: string;
  /** Attribute name for each friend orb button (e.g. `data-hud-friend` or `data-entry-friend`). */
  readonly friendAttr: string;
  /** Attribute name for each friend orb status badge (e.g. `data-hud-friend-badge` or `data-entry-friend-badge`). */
  readonly badgeAttr: string;
  /** Attribute fragment for the "All" button (e.g. `data-hud-el="friends-all"` or `id="entry-friends-all"`). */
  readonly allBtnAttr: string;
  /** Attribute fragment for the "Solo" button (e.g. `data-hud-el="friends-solo"` or `id="entry-friends-solo"`). */
  readonly soloBtnAttr: string;
  /** Whether orb labels use `compactShortName` (Playroom HUD) or `shortName` (Entry Screen). */
  readonly compactNames: boolean;
}

export interface SyncFriendsTrayOptions {
  readonly friendButtons: ReadonlyMap<SpeciesId, HTMLButtonElement>;
  readonly badgeAttr: string;
  readonly allBtn: HTMLButtonElement;
  readonly soloBtn: HTMLButtonElement;
  readonly active: boolean;
  readonly hatchedCount: number;
  readonly activeIds: readonly SpeciesId[];
  readonly hatchedIds: readonly SpeciesId[];
  readonly leadId?: SpeciesId;
}

/**
 * Shared DOM markup builder for the Choose-Your-Herd Playdate Friends Picker Tray
 * reused by both `PlayroomHud` (Desktop & Handheld) and `EntryScreen`.
 */
export function buildFriendsTrayHtml(opts: FriendsTrayMarkupOptions): string {
  const orbsHtml = ALL_SPECIES_IDS.map((sid) => {
    const cfg = getSpeciesConfig(sid);
    const label = opts.compactNames ? cfg.compactShortName : cfg.shortName;
    return `<button type="button" class="friends-orb-btn" ${opts.friendAttr}="${sid}" aria-label="Invite ${cfg.shortName}"><span class="portrait-orb-img-wrap species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" /><span class="friends-orb-badge" ${opts.badgeAttr}="${sid}">+</span></span><span class="friends-orb-name">${label}</span></button>`;
  }).join('');

  return `
    <div class="friends-picker-tray ${opts.extraClass} hidden" ${opts.rootAttr} role="group" aria-label="${opts.ariaLabel}">
      <div class="friends-picker-orbs">${orbsHtml}</div>
      <div class="friends-picker-pills">
        <button type="button" class="friends-pill-btn" ${opts.allBtnAttr} aria-label="Invite All Hatched Dinos"><span class="friends-pill-icon">🐾</span><span class="friends-pill-text">All</span></button>
        <button type="button" class="friends-pill-btn" ${opts.soloBtnAttr} aria-label="Solo Dino"><span class="friends-pill-icon">1️⃣</span><span class="friends-pill-text">Solo</span></button>
      </div>
    </div>
  `;
}

/**
 * Shared DOM state synchronizer for the Choose-Your-Herd Playdate Friends Picker Tray.
 */
export function syncFriendsTrayButtons(opts: SyncFriendsTrayOptions): void {
  const { friendButtons, badgeAttr, allBtn, soloBtn, active, hatchedCount, activeIds, hatchedIds, leadId } =
    opts;
  const canPlaydate = hatchedCount >= 2;
  const activeCount = activeIds.length;

  for (const [sid, btn] of friendButtons.entries()) {
    const isHatched = hatchedIds.length === 0 || hatchedIds.includes(sid);
    const isIn = activeIds.includes(sid);
    const isLead = sid === leadId;
    btn.classList.toggle('is-in-room', isIn);
    btn.classList.toggle('is-lead', isLead);
    btn.classList.toggle('is-unhatched', !isHatched);
    btn.disabled = !isHatched;
    const badge = btn.querySelector(`[${badgeAttr}="${sid}"]`);
    if (badge) {
      badge.textContent = !isHatched ? '🥚' : isLead && isIn ? '⭐' : isIn ? '✓' : '+';
    }
  }
  allBtn.classList.toggle('active', active && activeCount >= hatchedCount && canPlaydate);
  soloBtn.classList.toggle('active', !active);
}
