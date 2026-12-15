/**
 * Zero-GC Fixed-Ring Short-Term Memory (`src/core/mind/shortTermMemory.ts`).
 *
 * Powers Wave 1 anti-repetition ("boredom decay") and immediate comedic callbacks
 * (e.g., cautious sniff after a recent Spicy Pepper sneeze), while establishing the
 * clean seam for Wave 2 Pillar #6 long-term memory & habits.
 */

import {
  SHORT_TERM_MEMORY_CAPACITY,
  type ActivityId,
  type MemoryEntry,
  type MemoryEventKind,
  type ShortTermMemory,
} from './types.ts';

export function createShortTermMemory(): ShortTermMemory {
  const entries: MemoryEntry[] = [];
  for (let i = 0; i < SHORT_TERM_MEMORY_CAPACITY; i++) {
    entries.push({ active: false, kind: 'activity_done', tag: '', ageSec: 0 });
  }
  return { entries, writeCursor: 0 };
}

export function resetShortTermMemory(mem: ShortTermMemory): void {
  for (let i = 0; i < mem.entries.length; i++) {
    const e = mem.entries[i];
    e.active = false;
    e.kind = 'activity_done';
    e.tag = '';
    e.ageSec = 0;
  }
  mem.writeCursor = 0;
}

export function recordMemory(mem: ShortTermMemory, kind: MemoryEventKind, tag: string): void {
  const slot = mem.entries[mem.writeCursor];
  slot.active = true;
  slot.kind = kind;
  slot.tag = tag;
  slot.ageSec = 0;
  mem.writeCursor = (mem.writeCursor + 1) % mem.entries.length;
}

export function stepMemoryAges(mem: ShortTermMemory, dt: number): void {
  if (!(dt > 0)) return;
  for (let i = 0; i < mem.entries.length; i++) {
    const e = mem.entries[i];
    if (!e.active) continue;
    e.ageSec += dt;
    if (e.ageSec > 600) {
      e.active = false;
    }
  }
}

export function countRecentMemory(
  mem: ShortTermMemory,
  kind: MemoryEventKind,
  withinSec: number,
  tag?: string,
): number {
  let count = 0;
  for (let i = 0; i < mem.entries.length; i++) {
    const e = mem.entries[i];
    if (!e.active || e.kind !== kind || e.ageSec > withinSec) continue;
    if (tag !== undefined && e.tag !== tag) continue;
    count += 1;
  }
  return count;
}

/**
 * Returns seconds since the most recent matching memory entry, or `Infinity` if none exists.
 */
export function getMostRecentMemoryAge(mem: ShortTermMemory, kind: MemoryEventKind, tag?: string): number {
  let best = Infinity;
  for (let i = 0; i < mem.entries.length; i++) {
    const e = mem.entries[i];
    if (!e.active || e.kind !== kind) continue;
    if (tag !== undefined && e.tag !== tag) continue;
    if (e.ageSec < best) best = e.ageSec;
  }
  return best;
}

/**
 * Smooth boredom multiplier `[0.18..1.0]` for recently performed activities so a dino
 * never gets stuck repeating the exact same autonomous gag back-to-back.
 */
export function getActivityBoredomMultiplier(mem: ShortTermMemory, activityId: ActivityId): number {
  const recentAge = getMostRecentMemoryAge(mem, 'activity_done', activityId);
  if (!Number.isFinite(recentAge)) return 1.0;
  if (recentAge < 12) return 0.18;
  if (recentAge < 28) return 0.45;
  if (recentAge < 55) return 0.72;
  const repeatCount = countRecentMemory(mem, 'activity_done', 140, activityId);
  if (repeatCount >= 2) return 0.62;
  return 0.92;
}
