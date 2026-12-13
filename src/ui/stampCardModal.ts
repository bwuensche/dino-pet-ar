import {
  ALL_BOND_PILLARS,
  BOND_MILESTONES,
  BOND_PILLAR_META,
  getHerdFamiliarityLabel,
  getHerdFamiliarityTier,
  getHerdPairKey,
  getPersonalityQuirk,
  getPersonalityQuirkLabel,
  SPECIES_KEEPSAKES,
} from '../core/domain/bondingV3.ts';
import { buildDinoDetailsModel } from '../core/hud/kidMenu.ts';
import { getBondProgress, getPetDisplayName, type PetProfile } from '../core/domain/petState.ts';
import type { PetRosterSave } from '../core/persistence/saveStore.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';

function speciesPortraitBadge(sid: SpeciesId, sizeClass = 'stamp-portrait-sm'): string {
  const cfg = getSpeciesConfig(sid);
  return `<span class="stamp-portrait-orb ${sizeClass} species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" loading="eager" decoding="async" /></span>`;
}

function stopEventPropagation(ev: Event): void {
  ev.stopPropagation();
}

/**
 * Illustrated, zero-literacy-friendly Picture-Book Stamp Card for Tablet/iOS AR & Desktop Preview.
 * Shows 5 Amber + 3 Starlight Heart Gems, Today's 5 Golden Stamp slots, Guided Milestone Invitation,
 * First-Moment Memory Stickers, Nest Keepsakes, Herd Familiarity, and an instant `📊` Dino Details
 * view with player-friendly growth, next-unlock preview, today's guide, and favorite moments!
 */
export class StampCardModal {
  public readonly root: HTMLDivElement;
  private readonly backdrop: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly statsToggleBtn: HTMLButtonElement;
  private isOpen = false;
  private showDetails = false;
  private littleExplorerMode = false;
  private winterSeasonActive = false;
  private lastProfile: PetProfile | null = null;
  private lastRoster: PetRosterSave | null = null;
  private lastTitleHtml = '';
  private lastBodyHtml = '';
  private readonly onWindowKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape' && this.isOpen) {
      this.close();
    }
  };

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'stamp-card-modal hidden';
    this.root.innerHTML = `
      <div class="stamp-card-backdrop"></div>
      <div class="stamp-card-panel" role="dialog" aria-modal="true" aria-label="Dino Bond Stamp Card">
        <div class="stamp-card-header">
          <div class="stamp-card-title" id="stamp-card-title">🦖 Dino</div>
          <div class="stamp-card-header-actions">
            <button type="button" class="stamp-card-icon-btn" id="stamp-card-stats-btn" title="Dino Details" aria-label="Toggle Dino Details" aria-pressed="false">📊</button>
            <button type="button" class="stamp-card-icon-btn stamp-card-close-btn" id="stamp-card-close-btn" aria-label="Close">✖️</button>
          </div>
        </div>
        <div class="stamp-card-body" id="stamp-card-body"></div>
      </div>
    `;

    // Prevent WebXR dom-overlay touch leaks into the 3D room
    this.root.addEventListener('beforexrselect', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
    });
    this.root.addEventListener('pointerdown', stopEventPropagation);
    this.root.addEventListener('pointermove', stopEventPropagation);
    this.root.addEventListener('pointerup', stopEventPropagation);
    this.root.addEventListener('touchstart', stopEventPropagation, { passive: true });

    this.backdrop = this.root.querySelector('.stamp-card-backdrop') as HTMLDivElement;
    this.panel = this.root.querySelector('.stamp-card-panel') as HTMLDivElement;
    this.titleEl = this.root.querySelector('#stamp-card-title') as HTMLDivElement;
    this.bodyEl = this.root.querySelector('#stamp-card-body') as HTMLDivElement;
    this.statsToggleBtn = this.root.querySelector('#stamp-card-stats-btn') as HTMLButtonElement;
    const closeBtn = this.root.querySelector('#stamp-card-close-btn') as HTMLButtonElement;

    this.backdrop.addEventListener('click', () => this.close());
    closeBtn.addEventListener('click', () => this.close());
    window.addEventListener('keydown', this.onWindowKeyDown);
    this.statsToggleBtn.addEventListener('click', () => {
      this.setShowDetails(!this.showDetails);
    });
    this.bodyEl.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest('[data-stamp-back-overview]')) {
        this.setShowDetails(false);
      }
    });

    container.appendChild(this.root);
  }

  private setShowDetails(enabled: boolean): void {
    this.showDetails = enabled && !this.littleExplorerMode;
    this.statsToggleBtn.classList.toggle('active', this.showDetails);
    this.statsToggleBtn.setAttribute('aria-pressed', this.showDetails ? 'true' : 'false');
    this.statsToggleBtn.title = this.showDetails ? 'Back to Stamp Card' : 'Dino Details';
    if (this.lastProfile) {
      this.render(this.lastProfile, this.lastRoster);
      this.panel.scrollTop = 0;
    }
  }

  public setWinterSeason(active: boolean): void {
    this.winterSeasonActive = active;
    if (this.isOpen && this.lastProfile) {
      this.render(this.lastProfile, this.lastRoster);
    }
  }

  public setLittleExplorerMode(enabled: boolean): void {
    this.littleExplorerMode = enabled;
    this.root.classList.toggle('is-little-explorer', enabled);
    this.statsToggleBtn.classList.toggle('hidden', enabled);
    if (enabled && this.showDetails) {
      this.showDetails = false;
      this.statsToggleBtn.classList.remove('active');
      this.statsToggleBtn.setAttribute('aria-pressed', 'false');
      this.statsToggleBtn.title = 'Dino Details';
    }
    if (this.isOpen && this.lastProfile) {
      this.render(this.lastProfile, this.lastRoster);
    }
  }

  public open(profile: PetProfile, roster: PetRosterSave | null = null): void {
    this.isOpen = true;
    this.lastProfile = profile;
    this.lastRoster = roster;
    this.render(profile, roster);
    this.panel.scrollTop = 0;
    this.root.classList.remove('hidden');
  }

  public close(): void {
    this.isOpen = false;
    if (this.showDetails) {
      this.showDetails = false;
      this.statsToggleBtn.classList.remove('active');
      this.statsToggleBtn.setAttribute('aria-pressed', 'false');
      this.statsToggleBtn.title = 'Dino Details';
    }
    this.root.classList.add('hidden');
  }

  public toggle(profile: PetProfile, roster: PetRosterSave | null = null): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open(profile, roster);
    }
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  public refreshIfOpen(profile: PetProfile, roster: PetRosterSave | null = null): void {
    this.lastProfile = profile;
    this.lastRoster = roster;
    if (this.isOpen) {
      this.render(profile, roster);
    }
  }

  private renderDetailsBody(profile: PetProfile): string {
    const details = buildDinoDetailsModel(profile, this.winterSeasonActive);

    const nextStageHtml = details.nextStage
      ? `<div class="stamp-details-card stamp-details-next${details.nextStage.isMilestoneReady ? ' is-ready' : ''}">
           <div class="stamp-details-card-head">
             <span>🎁 Next: Lv ${details.nextStage.level} · ${details.nextStage.title}</span>
             <span class="stamp-details-badge">${details.nextStage.statusBadge}</span>
           </div>
           ${
             details.nextStage.rewards.length > 0
               ? `<div class="stamp-details-pill-row">
                    ${details.nextStage.rewards
                      .map((r) => `<span class="stamp-details-reward-pill">${r.emoji} ${r.label}</span>`)
                      .join('')}
                  </div>`
               : ''
           }
           <div class="stamp-details-perk">✨ ${details.nextStage.perkSummary}</div>
           <div class="stamp-details-tip">💡 ${details.nextStage.tip}</div>
         </div>`
      : details.maxStageKeepsakes
        ? `<div class="stamp-details-card stamp-details-next is-ready">
             <div class="stamp-details-card-head">
               <span>🌟 Forever Legend (Max Stage!)</span>
               <span class="stamp-details-badge">${details.maxStageKeepsakes.collected}/${details.maxStageKeepsakes.total} Keepsakes</span>
             </div>
             <div class="stamp-details-perk">Every friendship milestone adds a new treasure to your Cozy Nest (${details.maxStageKeepsakes.nextPct}% to next keepsake).</div>
           </div>`
        : '';

    const openStampsHtml =
      details.today.openStamps.length > 0
        ? `<div class="stamp-details-open-list">
             ${details.today.openStamps
               .map(
                 (s) => `<div class="stamp-details-open-row">
                   <span class="stamp-details-open-name">${s.emoji} ${s.label}</span>
                   <span class="stamp-details-open-hint">${s.hint}</span>
                 </div>`,
               )
               .join('')}
           </div>`
        : `<div class="stamp-details-all-done">🌟 All 5 Golden Stamps earned today!</div>`;

    const reunionHtml = details.today.hasReunionBonus
      ? `<div class="stamp-details-reunion">✨ Welcome-Back Bonus active — next Golden Stamps shine 2× bright!</div>`
      : '';

    const pillarsHtml = details.personality.pillars
      .map(
        (p) => `<div class="stamp-pillar-bar-row${p.isTop ? ' is-top' : ''}">
          <span class="stamp-pillar-bar-label">${p.emoji} ${p.label}</span>
          <div class="stamp-pillar-bar-track"><div class="stamp-pillar-bar-fill" style="width:${p.barPct}%"></div></div>
          <span class="stamp-pillar-bar-count">${p.count}</span>
        </div>`,
      )
      .join('');

    const highlightsHtml = details.highlights
      .map((h) => `<span class="stamp-details-highlight-pill">${h.emoji} ${h.label}</span>`)
      .join('');

    return `
      <div class="stamp-details-view">
        <div class="stamp-details-topbar">
          <div class="stamp-section-title">📊 Dino Details</div>
          <button type="button" class="stamp-details-back-btn" data-stamp-back-overview="1">← Stamps</button>
        </div>

        <div class="stamp-details-snapshot-grid">
          <div class="stamp-details-stat-tile">
            <div class="stamp-details-stat-label">📏 Size</div>
            <div class="stamp-details-stat-val">${details.sizeLabel}</div>
            <div class="stamp-details-stat-sub">${details.sizeSubLabel}</div>
          </div>
          <div class="stamp-details-stat-tile">
            <div class="stamp-details-stat-label">📅 Together</div>
            <div class="stamp-details-stat-val">${details.daysTogetherLabel}</div>
            <div class="stamp-details-stat-sub">${details.personality.totalMoments} moments</div>
          </div>
          <div class="stamp-details-stat-tile">
            <div class="stamp-details-stat-label">🎪 Tricks</div>
            <div class="stamp-details-stat-val">${details.tricksUnlocked} / ${details.tricksTotal}</div>
            <div class="stamp-details-stat-sub">Learned</div>
          </div>
          <div class="stamp-details-stat-tile">
            <div class="stamp-details-stat-label">👒 Wardrobe</div>
            <div class="stamp-details-stat-val">${details.wearablesUnlocked} / ${details.wearablesTotal}</div>
            <div class="stamp-details-stat-sub">Unlocked</div>
          </div>
        </div>

        ${nextStageHtml}

        <div class="stamp-details-card">
          <div class="stamp-details-card-head">
            <span>🌟 Today's Guide</span>
            <span class="stamp-details-badge">${details.today.stampsEarned}/5 Stamps</span>
          </div>
          ${reunionHtml}
          ${openStampsHtml}
          <div class="stamp-details-mood-row">
            <span>${details.today.playMoodEmoji}</span>
            <span>${details.today.playMoodText}</span>
          </div>
        </div>

        <div class="stamp-details-card">
          <div class="stamp-details-card-head">
            <span>💛 Favorite Activities</span>
          </div>
          <div class="stamp-details-quirk-summary">${details.personality.summaryText}</div>
          <div class="stamp-pillar-bars">${pillarsHtml}</div>
        </div>

        <div class="stamp-details-card">
          <div class="stamp-details-card-head">
            <span>⭐ Signature Moves</span>
          </div>
          <div class="stamp-details-pill-row">${highlightsHtml}</div>
        </div>
      </div>
    `;
  }

  private render(profile: PetProfile, roster: PetRosterSave | null): void {
    const info = getBondProgress(profile);
    const v3 = profile.bondV3;
    const displayName = getPetDisplayName(profile, false);
    const quirk = getPersonalityQuirk(v3);
    const quirkLabel = getPersonalityQuirkLabel(quirk);
    const isLittle = this.littleExplorerMode;

    this.root.dataset.species = profile.speciesId;
    const quirkEmoji = quirkLabel ? quirkLabel.trim().split(/\s+/)[0] : '';
    const nextTitleHtml = isLittle
      ? `
        ${speciesPortraitBadge(profile.speciesId, 'stamp-portrait-lg')}
        ${quirkEmoji ? `<span class="stamp-card-quirk-pill stamp-quirk-icon-only">${quirkEmoji}</span>` : ''}
      `
      : `
        ${speciesPortraitBadge(profile.speciesId, 'stamp-portrait-lg')}
        <span class="stamp-title-name">${displayName}</span>
        ${quirkLabel ? `<span class="stamp-card-quirk-pill">✨ ${quirkLabel}</span>` : ''}
      `;
    if (nextTitleHtml !== this.lastTitleHtml) {
      this.lastTitleHtml = nextTitleHtml;
      this.titleEl.innerHTML = nextTitleHtml;
    }

    // 1. 5 Amber Heart Gems (Lv 1..5) + 3 Starlight Prism Gems (Lv 6..8)!
    const heartGemsHtml = [1, 2, 3, 4, 5, 6, 7, 8]
      .map((lv) => {
        const lit = profile.hatched && lv <= info.level;
        const isPendingNext = info.pendingMilestone && lv === info.level + 1;
        const isStarlight = lv >= 6;
        const icon = lit ? (isStarlight ? '🌟' : '💛') : isPendingNext ? '✨' : isStarlight ? '☆' : '🤍';
        return `<div class="stamp-heart-gem${lit ? ' lit' : ''}${isStarlight ? ' starlight' : ''}${isPendingNext ? ' inviting' : ''}" title="Lv ${lv}">${icon}</div>`;
      })
      .join('');

    const pct = Math.round(info.progress01 * 100);
    const cfg = getSpeciesConfig(profile.speciesId);

    const heroHtml = `
      <div class="stamp-stage-hero">
        <div class="stamp-hearts-row">${heartGemsHtml}</div>
        ${isLittle ? '' : `<div class="stamp-stage-subtitle">Lv ${info.level} · ${info.title} (${cfg.shortName})</div>`}
        <div class="stamp-progress-track"><div class="stamp-progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;

    // When Dino Details view is active, immediately swap the card body below the hero!
    if (this.showDetails && !isLittle) {
      const detailsBodyHtml = `${heroHtml}${this.renderDetailsBody(profile)}`;
      if (detailsBodyHtml !== this.lastBodyHtml) {
        this.lastBodyHtml = detailsBodyHtml;
        this.bodyEl.innerHTML = detailsBodyHtml;
      }
      return;
    }

    // 2. Guided Milestone Invitation Card (when BP is banked & ready for a First Moment!)
    const pendingHtml = info.pendingMilestone
      ? isLittle
        ? `<div class="stamp-milestone-invite stamp-milestone-picture">
             ${speciesPortraitBadge(profile.speciesId, 'stamp-portrait-sm')}
             <span class="stamp-picture-arrow" aria-hidden="true">💭</span>
             <div class="stamp-milestone-invite-icon">${info.pendingMilestone.emoji}</div>
             <span class="stamp-picture-spark" aria-hidden="true">✨</span>
           </div>`
        : `<div class="stamp-milestone-invite">
             <div class="stamp-milestone-invite-icon">${info.pendingMilestone.emoji}</div>
             <div class="stamp-milestone-invite-copy">
               <div class="stamp-milestone-invite-title">First Moment Ready!</div>
               <div class="stamp-milestone-invite-hint">${info.pendingMilestone.hintBySpecies[profile.speciesId]}</div>
             </div>
           </div>`
      : '';

    // 3. Today's 5 Daily Golden Heart Stamps (+ Reunion Spark badge when active!)
    const reunionHtml =
      v3.reunionBank > 0
        ? isLittle
          ? `<div class="stamp-reunion-banner stamp-reunion-picture">✨ 💛 💛 ✨</div>`
          : `<div class="stamp-reunion-banner">✨ Welcome-Back Spark Active! Next Golden Stamps shine 2× bright!</div>`
        : '';

    const stampsHtml = ALL_BOND_PILLARS.map((pillar) => {
      const meta = BOND_PILLAR_META[pillar];
      const earned = v3.stampsToday.includes(pillar);
      return `<div class="stamp-medallion${earned ? ' earned' : ''}${!earned && v3.reunionBank > 0 ? ' reunion-ready' : ''}" title="${meta.label}">
        <span class="stamp-medallion-emoji">${meta.emoji}</span>
        <span class="stamp-medallion-dot">${earned ? '★' : '○'}</span>
      </div>`;
    }).join('');

    // 4. First-Moment Memory Stickers (Lv 1..8) — warm 🎁 mystery ribbon instead of harsh 🔒 lock wall!
    const stickersHtml = BOND_MILESTONES.map((m) => {
      const done = v3.completedMilestones.includes(m.id);
      const isPending = info.pendingMilestone?.id === m.id;
      return `<div class="stamp-sticker${done ? ' done' : ''}${isPending ? ' pending' : ''}" title="${done || isPending ? m.label : 'Next Surprise Memory'}">
        <span class="stamp-sticker-emoji">${done || isPending ? m.emoji : '🎁'}</span>
        ${isLittle ? '' : `<span class="stamp-sticker-label">${done || isPending ? m.label : 'Mystery'}</span>`}
      </div>`;
    }).join('');

    // 5. Collected Nest Keepsakes
    const catalog = SPECIES_KEEPSAKES[profile.speciesId] ?? SPECIES_KEEPSAKES.rex_baby;
    const keepsakesHtml =
      v3.keepsakes.length > 0
        ? `<div class="stamp-section">
             <div class="stamp-section-title">${isLittle ? '🪺 ✨' : `🪺 Nest Keepsakes (${v3.keepsakes.length}/${catalog.length})`}</div>
             <div class="stamp-keepsake-row">
               ${v3.keepsakes
                 .map((id) => {
                   const k = catalog.find((item) => item.id === id);
                   return k
                     ? isLittle
                       ? `<span class="stamp-keepsake-pill stamp-keepsake-icon-only" title="${k.label}">${k.emoji}</span>`
                       : `<span class="stamp-keepsake-pill" title="${k.label}">${k.emoji} ${k.label}</span>`
                     : '';
                 })
                 .join('')}
             </div>
           </div>`
        : '';

    // 6. Multi-Dino Herd Familiarity (when >= 2 species are hatched)
    let herdHtml = '';
    if (roster) {
      const hatched = ALL_SPECIES_IDS.filter((sid) => roster.profiles[sid]?.hatched);
      if (hatched.length >= 2) {
        const pairs: string[] = [];
        for (let i = 0; i < hatched.length; i++) {
          for (let j = i + 1; j < hatched.length; j++) {
            const a = hatched[i];
            const b = hatched[j];
            const count = roster.herdFamiliarity?.[getHerdPairKey(a, b)] ?? 0;
            const tier = getHerdFamiliarityTier(count);
            const tierVisual = isLittle
              ? tier === 'pack_family'
                ? '🌟'
                : tier === 'best_buddies'
                  ? '💛💛'
                  : '💛'
              : getHerdFamiliarityLabel(tier);
            pairs.push(
              `<div class="stamp-herd-chip">${speciesPortraitBadge(a, 'stamp-portrait-xs')}<span class="stamp-herd-plus">+</span>${speciesPortraitBadge(b, 'stamp-portrait-xs')} <span>${tierVisual}</span></div>`,
            );
          }
        }
        herdHtml = `<div class="stamp-section">
          <div class="stamp-section-title">${isLittle ? '🐾 💛' : '🐾 Herd Buddies'}</div>
          <div class="stamp-herd-row">${pairs.join('')}</div>
        </div>`;
      }
    }

    const overviewBodyHtml = `
      ${heroHtml}
      ${pendingHtml}
      ${reunionHtml}
      <div class="stamp-section">
        <div class="stamp-section-title">${isLittle ? '🌟' : `🌟 Today's Cozy Stamps (${v3.stampsToday.length}/5)`}</div>
        <div class="stamp-medallion-row">${stampsHtml}</div>
      </div>
      <div class="stamp-section">
        <div class="stamp-section-title">${isLittle ? '📖 ✨' : '📖 First-Moment Stickers'}</div>
        <div class="stamp-sticker-grid">${stickersHtml}</div>
      </div>
      ${keepsakesHtml}
      ${herdHtml}
    `;
    if (overviewBodyHtml !== this.lastBodyHtml) {
      this.lastBodyHtml = overviewBodyHtml;
      this.bodyEl.innerHTML = overviewBodyHtml;
    }
  }

  public dispose(): void {
    this.close();
    window.removeEventListener('keydown', this.onWindowKeyDown);
    this.root.remove();
  }
}
