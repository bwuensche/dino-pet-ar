import { getBondProgress } from '../domain/bondProgression.ts';
import type { PetProfile } from '../domain/petState.ts';
import type { SpeciesId } from '../domain/species.ts';
import {
  formatLittleExplorerActionIcon,
  formatLittleExplorerBondBadge,
  formatLittleExplorerToast,
  getDockSlotForTool,
  getMagicTools,
  getPlayToysForSpecies,
  getTreatToolsForSpecies,
  KID_TOOL_META,
  type CelebrationToastOptions,
  type KidToolId,
  type ToyDockSlotId,
} from './kidMenu.ts';

// ============================================================================
// 1. FIFO Celebration Toast Queue + Little Explorer ASCII/Digit-Free Sanitizer
// ============================================================================

export const MAX_TOAST_QUEUE_SIZE = 3;
export const DEFAULT_TOAST_DURATION_MS = 3000;

export interface QueuedToast {
  readonly text: string;
  readonly durationMs: number;
  readonly opts?: CelebrationToastOptions;
}

export interface ResolvedToastDisplay {
  readonly message: string;
  readonly tone: 'celebration' | 'info' | 'action';
  readonly actionLabel: string | null;
  readonly hasAction: boolean;
  readonly durationMs: number;
}

export interface ToastEnqueueResult {
  readonly shown: boolean;
  readonly deduplicated: boolean;
  readonly active: QueuedToast | null;
}

export function resolveToastDisplay(toast: QueuedToast, littleExplorerMode: boolean): ResolvedToastDisplay {
  const tone = toast.opts?.tone ?? 'info';
  const message = littleExplorerMode
    ? formatLittleExplorerToast(toast.text, toast.opts?.iconText)
    : toast.text;
  const hasAction = Boolean(toast.opts?.actionLabel && toast.opts?.onAction);
  const actionLabel =
    hasAction && toast.opts?.actionLabel
      ? littleExplorerMode
        ? formatLittleExplorerActionIcon(toast.opts.actionLabel)
        : toast.opts.actionLabel
      : null;
  const durationMs =
    Number.isFinite(toast.durationMs) && toast.durationMs > 0 ? toast.durationMs : DEFAULT_TOAST_DURATION_MS;
  return { message, tone, actionLabel, hasAction, durationMs };
}

function isDuplicateToast(existing: QueuedToast, incoming: QueuedToast): boolean {
  if (existing.text === incoming.text) return true;
  const existingIcon = existing.opts?.iconText?.trim();
  const incomingIcon = incoming.opts?.iconText?.trim();
  if (existingIcon && incomingIcon && existingIcon === incomingIcon) {
    return true;
  }
  return false;
}

/**
 * Pure-TS FIFO celebration toast queue with message/icon deduplication and bounded backlog
 * (max `maxQueued` queued items behind the active toast so bursts never drown out newer events).
 */
export class ToastQueue {
  private readonly maxQueued: number;
  private activeToast: QueuedToast | null = null;
  private readonly pending: QueuedToast[] = [];

  constructor(maxQueued = MAX_TOAST_QUEUE_SIZE) {
    this.maxQueued = Math.max(1, Math.floor(maxQueued));
  }

  public get active(): QueuedToast | null {
    return this.activeToast;
  }

  public get pendingCount(): number {
    return this.pending.length;
  }

  public enqueue(
    text: string,
    durationMs = DEFAULT_TOAST_DURATION_MS,
    opts?: CelebrationToastOptions,
  ): ToastEnqueueResult {
    const safeDuration =
      Number.isFinite(durationMs) && durationMs > 0 ? durationMs : DEFAULT_TOAST_DURATION_MS;
    const item: QueuedToast = { text, durationMs: safeDuration, opts };

    if (this.activeToast && isDuplicateToast(this.activeToast, item)) {
      return { shown: false, deduplicated: true, active: this.activeToast };
    }
    for (let i = 0; i < this.pending.length; i++) {
      if (isDuplicateToast(this.pending[i], item)) {
        return { shown: false, deduplicated: true, active: this.activeToast };
      }
    }

    if (!this.activeToast) {
      this.activeToast = item;
      return { shown: true, deduplicated: false, active: this.activeToast };
    }

    if (this.pending.length >= this.maxQueued) {
      this.pending.shift();
    }
    this.pending.push(item);
    return { shown: false, deduplicated: false, active: this.activeToast };
  }

  public advance(): QueuedToast | null {
    this.activeToast = this.pending.shift() ?? null;
    return this.activeToast;
  }

  public clear(): void {
    this.activeToast = null;
    this.pending.length = 0;
  }
}

// ============================================================================
// 2. Reusable Timed Two-Tap Confirmation State Machine
// ============================================================================

export const DEFAULT_TWO_TAP_TIMEOUT_MS = 4200;

export interface TwoTapConfirmState<K extends string = string> {
  readonly armedKey: K | null;
  readonly expiresAtMs: number | null;
}

export interface TwoTapTimerAdapter {
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  nowMs?: () => number;
}

export type TwoTapTapOutcome = 'armed' | 'confirmed';

/**
 * Reusable timed two-tap confirmation guard replacing scattered ad-hoc timers across
 * Entry Screen (delete player, reset dino row, Grown-Up wipes) and Playroom HUD
 * (Reset/New Egg, Clear Saved Room).
 */
export class TwoTapConfirmMachine<K extends string = 'default'> {
  private readonly timeoutMs: number;
  private readonly timer: TwoTapTimerAdapter | null;
  private readonly onChange: ((state: TwoTapConfirmState<K>) => void) | null;
  private armedKey: K | null = null;
  private expiresAtMs: number | null = null;
  private timerId: number | null = null;

  constructor(opts?: {
    timeoutMs?: number;
    timer?: TwoTapTimerAdapter;
    onChange?: (state: TwoTapConfirmState<K>) => void;
  }) {
    const rawTimeout = opts?.timeoutMs ?? DEFAULT_TWO_TAP_TIMEOUT_MS;
    this.timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : DEFAULT_TWO_TAP_TIMEOUT_MS;
    this.timer = opts?.timer ?? null;
    this.onChange = opts?.onChange ?? null;
  }

  private resolveNow(nowMs?: number): number {
    if (nowMs !== undefined && Number.isFinite(nowMs)) return nowMs;
    if (this.timer?.nowMs) return this.timer.nowMs();
    return Date.now();
  }

  private expireIfElapsed(nowMs: number): void {
    if (this.armedKey !== null && this.expiresAtMs !== null && nowMs >= this.expiresAtMs) {
      this.disarm();
    }
  }

  private cancelTimer(): void {
    if (this.timerId !== null && this.timer) {
      this.timer.clearTimeout(this.timerId);
    }
    this.timerId = null;
  }

  public getState(nowMs?: number): TwoTapConfirmState<K> {
    this.expireIfElapsed(this.resolveNow(nowMs));
    return { armedKey: this.armedKey, expiresAtMs: this.expiresAtMs };
  }

  public isArmed(key?: K, nowMs?: number): boolean {
    this.expireIfElapsed(this.resolveNow(nowMs));
    if (key === undefined) return this.armedKey !== null;
    return this.armedKey === key;
  }

  public tap(key: K, nowMs?: number): TwoTapTapOutcome {
    const now = this.resolveNow(nowMs);
    this.expireIfElapsed(now);

    if (this.armedKey === key) {
      this.disarm();
      return 'confirmed';
    }

    this.cancelTimer();
    this.armedKey = key;
    this.expiresAtMs = now + this.timeoutMs;
    if (this.timer) {
      this.timerId = this.timer.setTimeout(() => {
        this.timerId = null;
        if (this.armedKey !== null) {
          this.armedKey = null;
          this.expiresAtMs = null;
          this.onChange?.({ armedKey: null, expiresAtMs: null });
        }
      }, this.timeoutMs);
    }
    this.onChange?.({ armedKey: this.armedKey, expiresAtMs: this.expiresAtMs });
    return 'armed';
  }

  public disarm(): boolean {
    const wasArmed = this.armedKey !== null || this.timerId !== null;
    this.cancelTimer();
    this.armedKey = null;
    this.expiresAtMs = null;
    if (wasArmed) {
      this.onChange?.({ armedKey: null, expiresAtMs: null });
    }
    return wasArmed;
  }

  public dispose(): void {
    this.cancelTimer();
    this.armedKey = null;
    this.expiresAtMs = null;
  }
}

// ============================================================================
// 3. 5-Slot Fixed Toy Dock & Sub-Tray State + Species Tool Invalidation
// ============================================================================

export const FIXED_TOY_DOCK_SLOTS = ['hand', 'treats', 'play_toy', 'magic', 'fun'] as const;
export type FixedToyDockSlot = (typeof FIXED_TOY_DOCK_SLOTS)[number];
export type SubTraySlotId = 'treats' | 'play_toy' | 'magic';

/**
 * Exhaustive validity check for every `KidToolId` against the active species and winter season,
 * derived directly from the single `KID_TOOL_META` catalog in `kidMenu.ts`.
 */
export function isToolValidForSpecies(
  tool: KidToolId,
  speciesId: SpeciesId,
  winterSeasonActive: boolean,
): boolean {
  const meta = KID_TOOL_META[tool];
  if (meta.speciesOnly !== undefined && meta.speciesOnly !== speciesId) return false;
  if (meta.seasonal === 'winter' && !winterSeasonActive) return false;
  return true;
}

/**
 * Resolves a candidate tool against the active species and season, resetting any
 * species-exclusive or out-of-season tool cleanly back to `'hand'`.
 */
export function resolveToolForSpecies(
  tool: KidToolId,
  speciesId: SpeciesId,
  winterSeasonActive: boolean,
): KidToolId {
  return isToolValidForSpecies(tool, speciesId, winterSeasonActive) ? tool : 'hand';
}

export interface ToyDockSlotDescriptor {
  readonly slot: ToyDockSlotId;
  readonly displayTool: KidToolId;
  readonly subTrayTools: readonly KidToolId[];
  readonly hasSubTray: boolean;
  readonly isActive: boolean;
}

export interface ToyDockSnapshot {
  readonly activeTool: KidToolId;
  readonly activeSlot: ToyDockSlotId;
  readonly openTray: SubTraySlotId | null;
  readonly openTrayTools: readonly KidToolId[];
  readonly slots: readonly [
    ToyDockSlotDescriptor,
    ToyDockSlotDescriptor,
    ToyDockSlotDescriptor,
    ToyDockSlotDescriptor,
  ];
  readonly fixedDockSlots: readonly FixedToyDockSlot[];
}

export interface ToyDockSlotClickResult {
  readonly selectedTool: KidToolId | null;
  readonly openTray: SubTraySlotId | null;
  readonly didOpenTray: boolean;
}

export class ToyDockState {
  private speciesId: SpeciesId;
  private winterActive: boolean;
  private activeTool: KidToolId = 'hand';
  private openTray: SubTraySlotId | null = null;

  constructor(initialSpeciesId: SpeciesId, winterSeasonActive = false) {
    this.speciesId = initialSpeciesId;
    this.winterActive = winterSeasonActive;
  }

  public getSpeciesId(): SpeciesId {
    return this.speciesId;
  }

  public isWinterActive(): boolean {
    return this.winterActive;
  }

  public getActiveTool(): KidToolId {
    return this.activeTool;
  }

  public getOpenTray(): SubTraySlotId | null {
    return this.openTray;
  }

  public getSubTrayTools(slot: SubTraySlotId): KidToolId[] {
    switch (slot) {
      case 'treats':
        return getTreatToolsForSpecies(this.speciesId);
      case 'play_toy':
        return getPlayToysForSpecies(this.speciesId);
      case 'magic':
        return getMagicTools(this.winterActive);
    }
  }

  public setActiveSpecies(speciesId: SpeciesId): { toolChanged: boolean; activeTool: KidToolId } {
    this.speciesId = speciesId;
    this.openTray = null;
    const nextTool = resolveToolForSpecies(this.activeTool, this.speciesId, this.winterActive);
    const toolChanged = nextTool !== this.activeTool;
    this.activeTool = nextTool;
    return { toolChanged, activeTool: this.activeTool };
  }

  public setWinterMode(active: boolean): { toolChanged: boolean; activeTool: KidToolId } {
    this.winterActive = active;
    const nextTool = resolveToolForSpecies(this.activeTool, this.speciesId, this.winterActive);
    const toolChanged = nextTool !== this.activeTool;
    this.activeTool = nextTool;
    if (this.openTray !== null && this.getSubTrayTools(this.openTray).length <= 1) {
      this.openTray = null;
    }
    return { toolChanged, activeTool: this.activeTool };
  }

  public setActiveTool(tool: KidToolId): KidToolId {
    this.activeTool = resolveToolForSpecies(tool, this.speciesId, this.winterActive);
    return this.activeTool;
  }

  public setOpenTray(tray: SubTraySlotId | null): SubTraySlotId | null {
    if (!tray) {
      this.openTray = null;
      return null;
    }
    const items = this.getSubTrayTools(tray);
    this.openTray = items.length > 1 ? tray : null;
    return this.openTray;
  }

  public clickSlot(slot: ToyDockSlotId): ToyDockSlotClickResult {
    if (slot === 'hand') {
      this.openTray = null;
      this.activeTool = 'hand';
      return { selectedTool: 'hand', openTray: null, didOpenTray: false };
    }

    const items = this.getSubTrayTools(slot);
    if (items.length <= 1) {
      const onlyTool = items[0] ?? 'hand';
      this.openTray = null;
      this.activeTool = onlyTool;
      return { selectedTool: onlyTool, openTray: null, didOpenTray: false };
    }

    if (this.openTray === slot) {
      this.openTray = null;
      return { selectedTool: null, openTray: null, didOpenTray: false };
    }

    const currentSlot = getDockSlotForTool(this.activeTool);
    let selectedTool: KidToolId | null = null;
    if (currentSlot !== slot) {
      this.activeTool = items[0];
      selectedTool = items[0];
    }
    this.openTray = slot;
    return { selectedTool, openTray: slot, didOpenTray: true };
  }

  public selectTrayTool(tool: KidToolId): KidToolId {
    this.openTray = null;
    this.activeTool = resolveToolForSpecies(tool, this.speciesId, this.winterActive);
    return this.activeTool;
  }

  public getSnapshot(): ToyDockSnapshot {
    const activeSlot = getDockSlotForTool(this.activeTool);
    const treats = getTreatToolsForSpecies(this.speciesId);
    const playToys = getPlayToysForSpecies(this.speciesId);
    const magics = getMagicTools(this.winterActive);

    const shownTreat = treats.includes(this.activeTool) ? this.activeTool : treats[0];
    const shownToy = playToys.includes(this.activeTool) ? this.activeTool : playToys[0];
    const shownMagic = magics.includes(this.activeTool) ? this.activeTool : magics[0];

    const openTrayTools = this.openTray ? this.getSubTrayTools(this.openTray) : [];

    return {
      activeTool: this.activeTool,
      activeSlot,
      openTray: this.openTray,
      openTrayTools,
      slots: [
        {
          slot: 'hand',
          displayTool: 'hand',
          subTrayTools: ['hand'],
          hasSubTray: false,
          isActive: activeSlot === 'hand',
        },
        {
          slot: 'treats',
          displayTool: shownTreat,
          subTrayTools: treats,
          hasSubTray: treats.length > 1,
          isActive: activeSlot === 'treats',
        },
        {
          slot: 'play_toy',
          displayTool: shownToy,
          subTrayTools: playToys,
          hasSubTray: playToys.length > 1,
          isActive: activeSlot === 'play_toy',
        },
        {
          slot: 'magic',
          displayTool: shownMagic,
          subTrayTools: magics,
          hasSubTray: magics.length > 1,
          isActive: activeSlot === 'magic',
        },
      ],
      fixedDockSlots: FIXED_TOY_DOCK_SLOTS,
    };
  }
}

// ============================================================================
// 4. Memoized Unlock & Playdate Diff Keys + Shared Bond Badge Formatter
// ============================================================================

export function computeProfileUnlockSyncKey(params: {
  profile: PetProfile;
  littleExplorerMode: boolean;
  winterSeasonActive: boolean;
}): string {
  const { profile, littleExplorerMode, winterSeasonActive } = params;
  const progress = getBondProgress(profile);
  const pct = Math.round(progress.progress01 * 100);
  const stampsCount = profile.bondV3?.stampsToday?.length ?? 0;
  const pendingEmoji = progress.pendingMilestone?.emoji ?? '';
  const hasReunionSpark = (profile.bondV3?.reunionBank ?? 0) > 0;
  return [
    littleExplorerMode ? '1' : '0',
    winterSeasonActive ? '1' : '0',
    profile.speciesId,
    profile.hatched ? '1' : '0',
    String(profile.bondLevel),
    String(pct),
    String(progress.keepsakeTier),
    String(stampsCount),
    pendingEmoji,
    hasReunionSpark ? '1' : '0',
    profile.equippedHat ?? '',
    profile.equippedNeck ?? '',
    profile.equippedFace ?? '',
    profile.unlockedTricks.join(','),
    profile.unlockedWearables.join(','),
  ].join('|');
}

export function computePlaydateSyncKey(params: {
  active: boolean;
  hatchedCount: number;
  activeIds?: readonly SpeciesId[];
  hatchedIds?: readonly SpeciesId[];
  leadId?: SpeciesId;
  littleExplorerMode?: boolean;
}): string {
  return [
    params.active ? '1' : '0',
    String(params.hatchedCount),
    (params.activeIds ?? []).join(','),
    (params.hatchedIds ?? []).join(','),
    params.leadId ?? '',
    params.littleExplorerMode ? '1' : '0',
  ].join('|');
}

export interface BondBadgeViewModel {
  readonly label: string;
  readonly progressPct: number;
  readonly isMax: boolean;
  readonly milestoneReady: boolean;
  readonly reunionSparkActive: boolean;
}

export function formatBondBadgeViewModel(params: {
  profile: PetProfile;
  littleExplorerMode: boolean;
}): BondBadgeViewModel {
  const { profile, littleExplorerMode } = params;
  const progress = getBondProgress(profile);
  const pct = Math.round(progress.progress01 * 100);
  const stampsCount = profile.bondV3?.stampsToday?.length ?? 0;
  const hasPendingMs = Boolean(progress.pendingMilestone);
  const hasReunionSpark = (profile.bondV3?.reunionBank ?? 0) > 0;

  const label = littleExplorerMode
    ? formatLittleExplorerBondBadge({
        hatched: profile.hatched,
        level: progress.level,
        pendingMilestoneEmoji: progress.pendingMilestone?.emoji ?? null,
        keepsakeTier: progress.keepsakeTier,
        stampsCount,
      })
    : !profile.hatched
      ? '🥚 Egg'
      : hasPendingMs
        ? `✨ Lv ${progress.level} • ${progress.pendingMilestone!.emoji}`
        : progress.isMaxLevel && progress.keepsakeTier > 0
          ? `🌟 Lv ${progress.level} • ✦${progress.keepsakeTier}`
          : stampsCount > 0
            ? `${progress.level >= 6 ? '🌟' : '💛'} Lv ${progress.level} • ✨`
            : `${progress.level >= 6 ? '🌟' : '💛'} Lv ${progress.level}`;

  return {
    label,
    progressPct: profile.hatched ? pct : 0,
    isMax: profile.hatched && progress.isMaxLevel,
    milestoneReady: profile.hatched && hasPendingMs,
    reunionSparkActive: profile.hatched && hasReunionSpark,
  };
}

// ============================================================================
// 5. Auto-Hide Hint Banner Controller
// ============================================================================

/** Default time (ms) a hint banner remains visible before fading out if not replaced by a new message. */
export const HINT_AUTO_HIDE_MS = 4500;

export interface HintDisplayOptions {
  /** Keep the hint visible without auto-hiding (e.g. orientation warnings or live debug telemetry). */
  persist?: boolean;
  /** Override auto-hide duration in milliseconds (defaults to `HINT_AUTO_HIDE_MS`). */
  durationMs?: number;
}

export interface HintTimerAdapter {
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  onRender: (text: string, visible: boolean) => void;
}

/**
 * Pure-TS auto-hide controller shared by Desktop `.hint-banner` and Tablet/iOS `.tab-hint-pill`.
 * Any hint message that is not replaced by a different message fades out after `HINT_AUTO_HIDE_MS`,
 * while duplicate re-emissions of the same text (from unrelated HUD ticks) never re-trigger it.
 */
export class AutoHideHintController {
  private readonly adapter: HintTimerAdapter;
  private active = false;
  private text = '';
  private persist = false;
  private durationMs = HINT_AUTO_HIDE_MS;
  private visible = false;
  private timerId: number | null = null;

  constructor(adapter: HintTimerAdapter) {
    this.adapter = adapter;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getCurrentText(): string {
    return this.text;
  }

  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.cancelTimer();
    if (!active) {
      this.visible = false;
      this.adapter.onRender(this.text, false);
      return;
    }
    if (this.text.trim().length === 0) {
      this.visible = false;
      this.adapter.onRender('', false);
      return;
    }
    this.visible = true;
    this.adapter.onRender(this.text, true);
    if (!this.persist) {
      this.scheduleHide(this.durationMs);
    }
  }

  public setHint(text: string, opts?: HintDisplayOptions): void {
    const persist = Boolean(opts?.persist);
    const durationMs = opts?.durationMs ?? HINT_AUTO_HIDE_MS;
    if (this.text === text && this.persist === persist) {
      return;
    }

    this.text = text;
    this.persist = persist;
    this.durationMs = durationMs;
    this.cancelTimer();

    if (text.trim().length === 0) {
      this.visible = false;
      this.adapter.onRender('', false);
      return;
    }

    if (!this.active) {
      this.visible = false;
      this.adapter.onRender(text, false);
      return;
    }

    this.visible = true;
    this.adapter.onRender(text, true);
    if (!persist) {
      this.scheduleHide(durationMs);
    }
  }

  public dispose(): void {
    this.cancelTimer();
  }

  private scheduleHide(ms: number): void {
    this.cancelTimer();
    this.timerId = this.adapter.setTimeout(() => {
      this.timerId = null;
      this.visible = false;
      this.adapter.onRender(this.text, false);
    }, ms);
  }

  private cancelTimer(): void {
    if (this.timerId !== null) {
      this.adapter.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }
}
