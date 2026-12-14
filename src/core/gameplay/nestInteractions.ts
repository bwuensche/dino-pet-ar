import { ALL_BOND_PILLARS, type BondPillar } from '../domain/bondingV3.ts';

export type NestHotspotKind =
  | 'cushion'
  | 'ferns'
  | 'blossoms'
  | 'mushroom'
  | 'pond'
  | 'aurora'
  | 'stamp'
  | 'keepsake_nook';

export type NestUpgradeTier = 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const ALL_NEST_UPGRADE_TIERS: readonly NestUpgradeTier[] = [2, 3, 4, 5, 6, 7, 8] as const;

export const TOADSTOOL_COUNT = 6;
export const KEEPSAKE_CHARM_SLOTS = 5;

/** Pentatonic kalimba/marimba frequencies (C5, D5, E5, G5, A5, C6) for the 6 Lv 6 Musical Toadstools. */
export const TOADSTOOL_NOTE_FREQS_HZ: readonly number[] = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0, // A5
  1046.5, // C6
] as const;

/** Maps each Daily Care Pillar to the matching Thought Bubble icon key for zero-text diegetic hints! */
export type NestPillarHintIcon = 'pet' | 'berry' | 'ball' | 'trick' | 'sleep';

export const PILLAR_TO_HINT_ICON: Record<BondPillar, NestPillarHintIcon> = {
  CARE_TOUCH: 'pet',
  FEED: 'berry',
  PLAY: 'ball',
  EXPRESS: 'trick',
  COZY_SOCIAL: 'sleep',
};

export type NestInteractionOutcome =
  | { type: 'tuck_in_call' }
  | { type: 'tuck_in_soothe' }
  | { type: 'wake_up_call' }
  | { type: 'fern_fireflies'; count: number }
  | { type: 'blossom_petals'; triggerSniffSneeze: boolean }
  | { type: 'mushroom_note'; index: number; freqHz: number; melodyDance: boolean }
  | { type: 'pond_wish'; spawnWishingBubble: boolean }
  | { type: 'aurora_chime' }
  | {
      type: 'stamp_tap';
      index: number;
      pillar: BondPillar;
      alreadyEarned: boolean;
      hintIcon: NestPillarHintIcon;
    }
  | { type: 'keepsake_chime'; visibleCharms: number };

export interface NestTapContext {
  hatched: boolean;
  bondLevel: number;
  keepsakeCount: number;
  stampsToday: readonly BondPillar[];
  dinoState: string;
  dinoDistToNestM: number;
  /** Monotonic session time in seconds. */
  nowSec: number;
}

/**
 * Elastic spring overshoot curve (`0 -> 1.16 -> 0.97 -> 1.0`) for sprouting Lv 2–8 Nest Bloom ceremonies
 * and newly revealed Keepsake Nook charms.
 */
export function evaluateBloomScale(progress01: number, staggerDelay = 0): number {
  const denom = Math.max(0.15, 1.0 - staggerDelay);
  const t = Math.max(0, Math.min(1, (progress01 - staggerDelay) / denom));
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Smooth damped elastic spring: rises briskly and overshoots gently by ~15%
  const decay = Math.exp(-5.4 * t);
  const osc = Math.cos(t * Math.PI * 2.35);
  return Math.max(0, 1.0 - decay * osc);
}

/**
 * Pure-TS state machine & animation timers for all 5 interactive Cozy Floor Nest systems:
 * 1. Bedtime Tuck-In & Wake-Up Ritual (`cushion`)
 * 2. Interactive Nest Toy-Box (`ferns`, `blossoms`, `mushroom` 0..5, `pond`, `aurora`)
 * 3. Sprouting Level-Up "Nest Bloom" Ceremony (`tierBloom[2..8]`)
 * 4. Diegetic Stamp Medallions (`stamp` 0..4)
 * 5. Tangible 3D Keepsake Treasure Nook (`keepsake_nook` + `charmBloom[0..4]`)
 */
export class NestInteractionController {
  // Interactive spring/bounce animation timers (seconds remaining, >= 0)
  public cushionFluffTimer = 0;
  public fernRustleTimer = 0;
  public blossomPopTimer = 0;
  public pondSplashTimer = 0;
  public auroraChimeTimer = 0;
  public nookShimmerTimer = 0;
  public readonly mushroomBounceTimers: number[] = Array(TOADSTOOL_COUNT).fill(0);
  public readonly stampBounceTimers: number[] = Array(ALL_BOND_PILLARS.length).fill(0);

  // Sprouting Bloom Ceremony progress (`0 = hidden, 0..1 = sprouting, 1 = fully bloomed`)
  public readonly tierBloom: Record<NestUpgradeTier, number> = {
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
    7: 0,
    8: 0,
  };
  public readonly charmBloom: number[] = Array(KEEPSAKE_CHARM_SLOTS).fill(0);
  public activeBloomTier: NestUpgradeTier | null = null;

  private readonly lastTriggerSec: Record<string, number> = {};
  private lastSleepSootheSec = -999;
  private lastWishingBubbleSec = -999;
  private melodyStreakCount = 0;
  private lastMelodyNoteSec = -999;
  private syncedOnce = false;
  private lastSyncedLevel = 1;
  private lastSyncedCharms = 0;

  /**
   * Syncs unlocked upgrade tiers & keepsake charm visibility.
   * On the first call (or when `immediate = true`, e.g., species switch / boot), unlocked tiers snap to `1`.
   * On subsequent mid-session level-ups, newly unlocked tiers bloom smoothly from `0 -> 1` and return
   * the newly blooming tier so callers can fire the Nest Bloom Ceremony!
   */
  public syncProgression(
    hatched: boolean,
    bondLevel: number,
    keepsakeCount: number,
    immediate = false,
  ): { newlyBloomedTier: NestUpgradeTier | null; newlyBloomedCharm: boolean } {
    const visibleCharms =
      hatched && bondLevel >= 5 ? Math.max(0, Math.min(KEEPSAKE_CHARM_SLOTS, keepsakeCount)) : 0;
    const snap = immediate || !this.syncedOnce;
    let newlyBloomedTier: NestUpgradeTier | null = null;
    let newlyBloomedCharm = false;

    for (const tier of ALL_NEST_UPGRADE_TIERS) {
      const unlocked = hatched && bondLevel >= tier;
      if (!unlocked) {
        this.tierBloom[tier] = 0;
      } else if (snap) {
        this.tierBloom[tier] = 1;
      } else if (tier > this.lastSyncedLevel && this.tierBloom[tier] <= 0.001) {
        // Trigger sprouting Bloom Ceremony!
        this.tierBloom[tier] = 0.001;
        this.activeBloomTier = tier;
        newlyBloomedTier = tier;
      } else if (this.tierBloom[tier] <= 0) {
        this.tierBloom[tier] = 1;
      }
    }

    for (let i = 0; i < KEEPSAKE_CHARM_SLOTS; i++) {
      const unlocked = i < visibleCharms;
      if (!unlocked) {
        this.charmBloom[i] = 0;
      } else if (snap) {
        this.charmBloom[i] = 1;
      } else if (i >= this.lastSyncedCharms && this.charmBloom[i] <= 0.001) {
        this.charmBloom[i] = 0.001;
        newlyBloomedCharm = true;
      } else if (this.charmBloom[i] <= 0) {
        this.charmBloom[i] = 1;
      }
    }

    this.syncedOnce = true;
    this.lastSyncedLevel = hatched ? bondLevel : 1;
    this.lastSyncedCharms = visibleCharms;
    return { newlyBloomedTier, newlyBloomedCharm };
  }

  /** Resets progression sync state (e.g. when switching species or resetting to egg). */
  public resetForSpeciesSwitch(): void {
    this.syncedOnce = false;
    this.activeBloomTier = null;
    this.melodyStreakCount = 0;
    this.lastSleepSootheSec = -999;
  }

  /** Gently rustles Lv 2+ nest ferns when a dino curves closely past the outer nest rim. */
  public nudgeFernRustle(strength = 0.38): void {
    if (this.fernRustleTimer < 0.08) {
      const clamped = Math.min(0.45, Math.max(0.18, Number.isFinite(strength) ? strength : 0.38));
      this.fernRustleTimer = Math.max(this.fernRustleTimer, clamped);
    }
  }

  /** Evaluates a tap/poke on a specific nest hotspot and returns the gameplay outcome (or `null` if locked/on cooldown). */
  public handleHotspotTap(
    kind: NestHotspotKind,
    index: number,
    ctx: NestTapContext,
  ): NestInteractionOutcome | null {
    if (!ctx.hatched) return null;
    const now = ctx.nowSec;

    switch (kind) {
      case 'cushion': {
        if (!this.consumeCooldown('cushion', now, 0.7)) return null;
        this.cushionFluffTimer = 0.85;
        if (ctx.dinoState === 'SLEEPING') {
          // First gentle stroke while napping soothes the dino; a second tap within 5.5s wakes it up!
          if (now - this.lastSleepSootheSec > 5.5) {
            this.lastSleepSootheSec = now;
            return { type: 'tuck_in_soothe' };
          }
          this.lastSleepSootheSec = -999;
          return { type: 'wake_up_call' };
        }
        this.lastSleepSootheSec = -999;
        return { type: 'tuck_in_call' };
      }

      case 'ferns': {
        if (ctx.bondLevel < 2) return null;
        if (!this.consumeCooldown('ferns', now, 1.1)) return null;
        this.fernRustleTimer = 1.1;
        return { type: 'fern_fireflies', count: 3 };
      }

      case 'blossoms': {
        if (ctx.bondLevel < 4) return null;
        if (!this.consumeCooldown('blossoms', now, 0.95)) return null;
        this.blossomPopTimer = 0.95;
        return {
          type: 'blossom_petals',
          triggerSniffSneeze: ctx.dinoDistToNestM <= 0.72 && ctx.dinoState !== 'SLEEPING',
        };
      }

      case 'mushroom': {
        if (ctx.bondLevel < 6) return null;
        const clampedIdx = Math.max(0, Math.min(TOADSTOOL_COUNT - 1, Math.floor(index)));
        if (!this.consumeCooldown(`mushroom_${clampedIdx}`, now, 0.14)) return null;
        this.mushroomBounceTimers[clampedIdx] = 0.65;
        if (now - this.lastMelodyNoteSec <= 3.2) {
          this.melodyStreakCount += 1;
        } else {
          this.melodyStreakCount = 1;
        }
        this.lastMelodyNoteSec = now;
        const melodyDance = this.melodyStreakCount >= 3;
        if (melodyDance) {
          this.melodyStreakCount = 0;
        }
        return {
          type: 'mushroom_note',
          index: clampedIdx,
          freqHz: TOADSTOOL_NOTE_FREQS_HZ[clampedIdx] ?? 523.25,
          melodyDance,
        };
      }

      case 'pond': {
        if (ctx.bondLevel < 7) return null;
        if (!this.consumeCooldown('pond', now, 1.1)) return null;
        this.pondSplashTimer = 1.4;
        const spawnWishingBubble = now - this.lastWishingBubbleSec >= 3.5;
        if (spawnWishingBubble) {
          this.lastWishingBubbleSec = now;
        }
        return { type: 'pond_wish', spawnWishingBubble };
      }

      case 'aurora': {
        if (ctx.bondLevel < 8) return null;
        if (!this.consumeCooldown('aurora', now, 1.3)) return null;
        this.auroraChimeTimer = 1.65;
        return { type: 'aurora_chime' };
      }

      case 'stamp': {
        const clampedIdx = Math.max(0, Math.min(ALL_BOND_PILLARS.length - 1, Math.floor(index)));
        if (!this.consumeCooldown(`stamp_${clampedIdx}`, now, 0.45)) return null;
        this.stampBounceTimers[clampedIdx] = 0.72;
        const pillar = ALL_BOND_PILLARS[clampedIdx];
        return {
          type: 'stamp_tap',
          index: clampedIdx,
          pillar,
          alreadyEarned: ctx.stampsToday.includes(pillar),
          hintIcon: PILLAR_TO_HINT_ICON[pillar],
        };
      }

      case 'keepsake_nook': {
        const visibleCharms =
          ctx.bondLevel >= 5 ? Math.max(0, Math.min(KEEPSAKE_CHARM_SLOTS, ctx.keepsakeCount)) : 0;
        if (visibleCharms <= 0) return null;
        if (!this.consumeCooldown('keepsake_nook', now, 0.75)) return null;
        this.nookShimmerTimer = 1.15;
        return { type: 'keepsake_chime', visibleCharms };
      }
    }
  }

  /** Advances all spring timers and active Bloom Ceremony animations cleanly (`zero allocations`). */
  public update(dt: number): void {
    const step = Math.max(0, Math.min(0.1, dt));
    if (this.cushionFluffTimer > 0) this.cushionFluffTimer = Math.max(0, this.cushionFluffTimer - step);
    if (this.fernRustleTimer > 0) this.fernRustleTimer = Math.max(0, this.fernRustleTimer - step);
    if (this.blossomPopTimer > 0) this.blossomPopTimer = Math.max(0, this.blossomPopTimer - step);
    if (this.pondSplashTimer > 0) this.pondSplashTimer = Math.max(0, this.pondSplashTimer - step);
    if (this.auroraChimeTimer > 0) this.auroraChimeTimer = Math.max(0, this.auroraChimeTimer - step);
    if (this.nookShimmerTimer > 0) this.nookShimmerTimer = Math.max(0, this.nookShimmerTimer - step);

    for (let i = 0; i < this.mushroomBounceTimers.length; i++) {
      if (this.mushroomBounceTimers[i] > 0) {
        this.mushroomBounceTimers[i] = Math.max(0, this.mushroomBounceTimers[i] - step);
      }
    }
    for (let i = 0; i < this.stampBounceTimers.length; i++) {
      if (this.stampBounceTimers[i] > 0) {
        this.stampBounceTimers[i] = Math.max(0, this.stampBounceTimers[i] - step);
      }
    }

    // Advance sprouting Level-Up Nest Bloom over ~1.35 s
    const bloomSpeed = 1 / 1.35;
    let anyBlooming = false;
    for (const tier of ALL_NEST_UPGRADE_TIERS) {
      const v = this.tierBloom[tier];
      if (v > 0 && v < 1) {
        this.tierBloom[tier] = Math.min(1, v + step * bloomSpeed);
        if (this.tierBloom[tier] < 1) anyBlooming = true;
      }
    }
    if (!anyBlooming) {
      this.activeBloomTier = null;
    }

    for (let i = 0; i < this.charmBloom.length; i++) {
      const v = this.charmBloom[i];
      if (v > 0 && v < 1) {
        this.charmBloom[i] = Math.min(1, v + step * (1 / 0.95));
      }
    }
  }

  private consumeCooldown(key: string, nowSec: number, cooldownSec: number): boolean {
    const prev = this.lastTriggerSec[key];
    if (prev !== undefined && nowSec - prev < cooldownSec - 1e-6) {
      return false;
    }
    this.lastTriggerSec[key] = nowSec;
    return true;
  }
}
