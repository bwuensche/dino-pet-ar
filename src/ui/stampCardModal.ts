import {
  ALL_BOND_PILLARS,
  ALL_BOND_V3_CATEGORIES,
  BOND_MILESTONES,
  BOND_PILLAR_META,
  BOND_V3_CATEGORY_CONFIG,
  BOND_V3_CONSTANTS,
  getHerdFamiliarityLabel,
  getHerdFamiliarityTier,
  getHerdPairKey,
  getPersonalityQuirk,
  getPersonalityQuirkLabel,
  SPECIES_KEEPSAKES,
} from '../core/bondingV3.ts';
import { getBondProgress, getPetDisplayName, type PetProfile } from '../core/petState.ts';
import type { PetRosterSave } from '../core/saveStore.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/species.ts';

function speciesPortraitBadge(sid: SpeciesId, sizeClass = 'stamp-portrait-sm'): string {
  const cfg = getSpeciesConfig(sid);
  return `<span class="stamp-portrait-orb ${sizeClass} species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" loading="eager" decoding="async" /></span>`;
}

function stopEventPropagation(ev: Event): void {
  ev.stopPropagation();
}

/**
 * Illustrated, zero-literacy-friendly Picture-Book Stamp Card for Tablet/iOS AR & Desktop Preview.
 * Shows 5 Amber Heart Gems, Today's 5 Golden Stamp slots, Guided Milestone Invitation,
 * First-Moment Memory Stickers, Nest Keepsakes, Herd Familiarity, and an optional discreet
 * numeric stats toggle for adults!
 */
export class StampCardModal {
  public readonly root: HTMLDivElement;
  private readonly backdrop: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly statsToggleBtn: HTMLButtonElement;
  private isOpen = false;
  private showAdultStats = false;
  private littleExplorerMode = false;
  private lastProfile: PetProfile | null = null;
  private lastRoster: PetRosterSave | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'stamp-card-modal hidden';
    this.root.innerHTML = `
      <div class="stamp-card-backdrop"></div>
      <div class="stamp-card-panel" role="dialog" aria-modal="true" aria-label="Dino Bond Stamp Card">
        <div class="stamp-card-header">
          <div class="stamp-card-title" id="stamp-card-title">🦖 Dino</div>
          <div class="stamp-card-header-actions">
            <button type="button" class="stamp-card-icon-btn" id="stamp-card-stats-btn" title="Details" aria-label="Show numeric details">📊</button>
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
    this.titleEl = this.root.querySelector('#stamp-card-title') as HTMLDivElement;
    this.bodyEl = this.root.querySelector('#stamp-card-body') as HTMLDivElement;
    this.statsToggleBtn = this.root.querySelector('#stamp-card-stats-btn') as HTMLButtonElement;
    const closeBtn = this.root.querySelector('#stamp-card-close-btn') as HTMLButtonElement;

    this.backdrop.addEventListener('click', () => this.close());
    closeBtn.addEventListener('click', () => this.close());
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && this.isOpen) {
        this.close();
      }
    });
    this.statsToggleBtn.addEventListener('click', () => {
      this.showAdultStats = !this.showAdultStats;
      this.statsToggleBtn.classList.toggle('active', this.showAdultStats);
      if (this.lastProfile) {
        this.render(this.lastProfile, this.lastRoster);
      }
    });

    container.appendChild(this.root);
  }

  public setLittleExplorerMode(enabled: boolean): void {
    this.littleExplorerMode = enabled;
    this.root.classList.toggle('is-little-explorer', enabled);
    this.statsToggleBtn.classList.toggle('hidden', enabled);
    if (enabled && this.showAdultStats) {
      this.showAdultStats = false;
      this.statsToggleBtn.classList.remove('active');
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
    this.root.classList.remove('hidden');
  }

  public close(): void {
    this.isOpen = false;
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

  private render(profile: PetProfile, roster: PetRosterSave | null): void {
    const info = getBondProgress(profile);
    const v3 = profile.bondV3;
    const displayName = getPetDisplayName(profile, false);
    const quirk = getPersonalityQuirk(v3);
    const quirkLabel = getPersonalityQuirkLabel(quirk);
    const isLittle = this.littleExplorerMode;

    this.root.dataset.species = profile.speciesId;
    if (isLittle) {
      const quirkEmoji = quirkLabel ? quirkLabel.trim().split(/\s+/)[0] : '';
      this.titleEl.innerHTML = `
        ${speciesPortraitBadge(profile.speciesId, 'stamp-portrait-lg')}
        ${quirkEmoji ? `<span class="stamp-card-quirk-pill stamp-quirk-icon-only">${quirkEmoji}</span>` : ''}
      `;
    } else {
      this.titleEl.innerHTML = `
        ${speciesPortraitBadge(profile.speciesId, 'stamp-portrait-lg')}
        <span class="stamp-title-name">${displayName}</span>
        ${quirkLabel ? `<span class="stamp-card-quirk-pill">✨ ${quirkLabel}</span>` : ''}
      `;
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

    // 7. Optional Discreet Adult Numeric Diagnostics (hidden in Little Explorer mode)
    let adultStatsHtml = '';
    if (this.showAdultStats && !isLittle) {
      const chargeDots = ALL_BOND_V3_CATEGORIES.map((cat) => {
        const cfg = BOND_V3_CATEGORY_CONFIG[cat];
        const ch = v3.charges[cat] ?? cfg.maxCharges;
        return `<span class="stamp-stat-chip">${cat}: ${ch.toFixed(1)}/${cfg.maxCharges}</span>`;
      }).join('');
      adultStatsHtml = `
        <div class="stamp-adult-stats">
          <div class="stamp-adult-row">
            <span>Bond Points: <strong>${Math.round(profile.bondXp)} BP</strong>${info.nextLevelThreshold ? ` / ${info.nextLevelThreshold}` : ' (Max)'}</span>
            <span>Visit Days: <strong>${profile.visitDays}</strong></span>
          </div>
          <div class="stamp-adult-row">
            <span>Daily Stamps: <strong>${v3.stampsToday.length}/5</strong></span>
            <span>Desires: <strong>${v3.desiresRewardedToday}/${BOND_V3_CONSTANTS.desireMaxPerDay}</strong></span>
            <span>Play Pool: <strong>${Math.round(v3.softPoolToday)}/${BOND_V3_CONSTANTS.softPoolMaxPerDay}</strong></span>
            <span>Reunion Bank: <strong>+${v3.reunionBank}</strong></span>
          </div>
          <div class="stamp-adult-charges">${chargeDots}</div>
        </div>
      `;
    }

    const cfg = getSpeciesConfig(profile.speciesId);
    this.bodyEl.innerHTML = `
      <div class="stamp-stage-hero">
        <div class="stamp-hearts-row">${heartGemsHtml}</div>
        ${isLittle ? '' : `<div class="stamp-stage-subtitle">Lv ${info.level} · ${info.title} (${cfg.shortName})</div>`}
        <div class="stamp-progress-track"><div class="stamp-progress-fill" style="width:${pct}%"></div></div>
      </div>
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
      ${adultStatsHtml}
    `;
  }
}
