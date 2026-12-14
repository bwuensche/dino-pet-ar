import { describe, expect, it, vi } from 'vitest';
import {
  AutoHideHintController,
  computePlaydateSyncKey,
  computeProfileUnlockSyncKey,
  FIXED_TOY_DOCK_SLOTS,
  formatBondBadgeViewModel,
  HINT_AUTO_HIDE_MS,
  isToolValidForSpecies,
  MAX_TOAST_QUEUE_SIZE,
  resolveToastDisplay,
  resolveToolForSpecies,
  ToastQueue,
  ToyDockState,
  TwoTapConfirmMachine,
} from '../../../src/core/hud/hudState.ts';
import {
  formatLittleExplorerActionIcon,
  formatLittleExplorerToast,
  KID_TOOL_META,
  type KidToolId,
} from '../../../src/core/hud/kidMenu.ts';
import { addBondXp, BOND_XP_THRESHOLDS } from '../../../src/core/domain/bondProgression.ts';
import { createInitialProfileForSpecies, type BondLevel } from '../../../src/core/domain/petState.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from '../../../src/core/domain/species.ts';

const ALL_BOND_LEVELS: readonly BondLevel[] = [1, 2, 3, 4, 5, 6, 7, 8];

describe('Pure-TS HUD State Machines (src/core/hud/hudState.ts)', () => {
  describe('ToastQueue & Little Explorer ASCII/digit-free sanitizer', () => {
    it('delivers toasts in FIFO order, deduplicates by message and iconText, and caps backlog at 3', () => {
      const q = new ToastQueue();
      expect(q.active).toBeNull();
      expect(q.pendingCount).toBe(0);

      // First toast becomes immediately active
      const first = q.enqueue('🌟 Level Up!', 2500, { tone: 'celebration', iconText: '🌟 💛' });
      expect(first.shown).toBe(true);
      expect(first.deduplicated).toBe(false);
      expect(q.active?.text).toBe('🌟 Level Up!');
      expect(q.pendingCount).toBe(0);

      // Dedupe against active toast by exact message OR matching iconText
      expect(q.enqueue('🌟 Level Up!', 2500).deduplicated).toBe(true);
      expect(q.enqueue('Different text same icon', 2500, { iconText: '🌟 💛' }).deduplicated).toBe(true);
      expect(q.pendingCount).toBe(0);

      // Enqueue 4 distinct pending toasts -> max 3 queued (oldest pending 'T1' evicted)
      expect(q.enqueue('T1', 2000, { iconText: '🫐' }).shown).toBe(false);
      expect(q.enqueue('T2', 2000, { iconText: '🎾' }).shown).toBe(false);
      expect(q.enqueue('T3', 2000, { iconText: '🫧' }).shown).toBe(false);
      expect(q.pendingCount).toBe(MAX_TOAST_QUEUE_SIZE);

      // Dedupe against queued items (both text & iconText)
      expect(q.enqueue('T2', 2000).deduplicated).toBe(true);
      expect(q.enqueue('T2 alias', 2000, { iconText: '🎾' }).deduplicated).toBe(true);
      expect(q.pendingCount).toBe(MAX_TOAST_QUEUE_SIZE);

      // 4th queued item drops oldest ('T1') and keeps ['T2', 'T3', 'T4']
      q.enqueue('T4', 2000, { iconText: '❄️' });
      expect(q.pendingCount).toBe(MAX_TOAST_QUEUE_SIZE);

      expect(q.advance()?.text).toBe('T2');
      expect(q.advance()?.text).toBe('T3');
      expect(q.advance()?.text).toBe('T4');
      expect(q.advance()).toBeNull();
      expect(q.active).toBeNull();

      // Clear wipes both active and pending
      q.enqueue('Keep1');
      q.enqueue('Keep2');
      q.clear();
      expect(q.active).toBeNull();
      expect(q.pendingCount).toBe(0);
    });

    it('strips ALL ASCII letters, digits, and keycap numerals in Little Explorer mode', () => {
      const samples: Array<{ text: string; iconText?: string }> = [
        { text: '⭐ Bond Level 5 Reached! (+125 BP)', iconText: '🌿 ✨ Lv 5' },
        { text: '🌙 Cozy Nest Nap zZz', iconText: '🌙 🪺 zZz' },
        { text: '1️⃣ 2️⃣ 3️⃣ Countdown!', iconText: '1️⃣ 2️⃣ 3️⃣' },
        { text: 'Plain English Only 12345!' },
        { text: '🎁 Unlock Crown at Lv 4!', iconText: '👑 ✨' },
        { text: '❄️ Snowman Stage 3/3! ☃️ 🥕' },
        { text: '', iconText: 'ABC 999' },
      ];

      for (const s of samples) {
        const sanitized = formatLittleExplorerToast(s.text, s.iconText);
        expect(sanitized.length).toBeGreaterThan(0);
        expect(sanitized, `Sanitized "${sanitized}" must contain zero ASCII letters or digits`).not.toMatch(
          /[A-Za-z0-9]/,
        );
        expect(sanitized).not.toMatch(/[\u20E3]/);

        const resolved = resolveToastDisplay(
          {
            text: s.text,
            durationMs: 2500,
            opts: {
              tone: 'celebration',
              iconText: s.iconText,
              actionLabel: '👑 Try On Lv 3!',
              onAction: () => {},
            },
          },
          true,
        );
        expect(resolved.message).toBe(sanitized);
        expect(resolved.actionLabel).not.toBeNull();
        expect(resolved.actionLabel!).not.toMatch(/[A-Za-z0-9]|\u20E3/);
      }

      // Keycap combos & orphan combining marks in action labels strip identically to toast bodies
      expect(formatLittleExplorerActionIcon('1️⃣ Try Now!')).toBe('✨ ▶');
      expect(formatLittleExplorerActionIcon('2️⃣ 👑 Try On!')).toBe('👑 ▶');
      expect(formatLittleExplorerActionIcon('\uFE0F \u20E3 Go!')).toBe('✨ ▶');

      // Standard mode preserves full readable text and action label
      const standard = resolveToastDisplay(
        {
          text: '👑 Party Hat unlocked!',
          durationMs: 0, // invalid duration falls back to default
          opts: { tone: 'action', iconText: '👑 ✨', actionLabel: '👑 Try On!', onAction: () => {} },
        },
        false,
      );
      expect(standard.message).toBe('👑 Party Hat unlocked!');
      expect(standard.actionLabel).toBe('👑 Try On!');
      expect(standard.tone).toBe('action');
      expect(standard.durationMs).toBe(3000);
    });
  });

  describe('TwoTapConfirmMachine', () => {
    it('arms on first tap, confirms on second tap of same key, and switches arm on different key', () => {
      const states: Array<string | null> = [];
      const machine = new TwoTapConfirmMachine<SpeciesId>({
        timeoutMs: 4000,
        onChange: (s) => states.push(s.armedKey),
      });

      expect(machine.isArmed()).toBe(false);
      expect(machine.tap('rex_baby', 1000)).toBe('armed');
      expect(machine.isArmed('rex_baby', 1500)).toBe(true);
      expect(machine.isArmed('ptero_mini', 1500)).toBe(false);

      // Tapping a different key switches the armed key rather than confirming
      expect(machine.tap('ptero_mini', 2000)).toBe('armed');
      expect(machine.isArmed('rex_baby', 2000)).toBe(false);
      expect(machine.isArmed('ptero_mini', 2000)).toBe(true);

      // Second tap on same key within window confirms and disarms
      expect(machine.tap('ptero_mini', 3500)).toBe('confirmed');
      expect(machine.isArmed()).toBe(false);

      // Subsequent tap re-arms cleanly
      expect(machine.tap('ptero_mini', 3600)).toBe('armed');
      expect(machine.disarm()).toBe(true);
      expect(machine.disarm()).toBe(false);
      expect(states).toEqual(['rex_baby', 'ptero_mini', null, 'ptero_mini', null]);
    });

    it('auto-disarms after timeout via wall clock or injected timer adapter and cleans up on dispose()', () => {
      // Synchronous expiry check
      const syncMachine = new TwoTapConfirmMachine<'reset'>({ timeoutMs: 3000 });
      expect(syncMachine.tap('reset', 1000)).toBe('armed');
      expect(syncMachine.isArmed('reset', 3999)).toBe(true);
      expect(syncMachine.isArmed('reset', 4000)).toBe(false);
      // Tapping after expiry re-arms instead of confirming!
      expect(syncMachine.tap('reset', 4500)).toBe('armed');

      // Timer-driven auto-disarm & dispose cleanup
      let nextId = 1;
      const scheduled = new Map<number, () => void>();
      const cleared: number[] = [];
      const onChange =
        vi.fn<(state: { armedKey: 'clear_room' | null; expiresAtMs: number | null }) => void>();
      const timedMachine = new TwoTapConfirmMachine<'clear_room'>({
        timeoutMs: 4200,
        timer: {
          setTimeout: (fn) => {
            const id = nextId++;
            scheduled.set(id, fn);
            return id;
          },
          clearTimeout: (id) => {
            cleared.push(id);
            scheduled.delete(id);
          },
          nowMs: () => 100,
        },
        onChange,
      });

      expect(timedMachine.tap('clear_room')).toBe('armed');
      expect(scheduled.size).toBe(1);
      // Fire scheduled timeout
      scheduled.get(1)?.();
      expect(timedMachine.isArmed()).toBe(false);
      expect(onChange).toHaveBeenLastCalledWith({ armedKey: null, expiresAtMs: null });

      // Arm again and dispose before timeout fires -> timer cleared, no stale callback
      expect(timedMachine.tap('clear_room')).toBe('armed');
      timedMachine.dispose();
      expect(cleared).toContain(2);
      expect(timedMachine.isArmed()).toBe(false);
    });
  });

  describe('ToyDockState & resolveToolForSpecies', () => {
    it('maintains fixed 5-slot dock invariance across all 4 species × Winter/non-Winter × Bond Lv 1–8', () => {
      for (const sid of ALL_SPECIES_IDS) {
        for (const winter of [false, true]) {
          for (const lv of ALL_BOND_LEVELS) {
            const profile = createInitialProfileForSpecies(sid);
            profile.hatched = true;
            addBondXp(profile, BOND_XP_THRESHOLDS[lv]);

            const dock = new ToyDockState(sid, winter);
            const snap = dock.getSnapshot();
            expect(snap.fixedDockSlots).toEqual(FIXED_TOY_DOCK_SLOTS);
            expect(snap.fixedDockSlots).toHaveLength(5);
            expect(snap.slots.map((s) => s.slot)).toEqual(['hand', 'treats', 'play_toy', 'magic']);
            expect(snap.slots[0].displayTool).toBe('hand');
            expect(snap.slots[0].hasSubTray).toBe(false);
            expect(snap.slots[1].hasSubTray).toBe(true);
            expect(snap.slots[2].hasSubTray).toBe(true);
            expect(snap.slots[3].hasSubTray).toBe(true);
            expect(snap.slots[3].subTrayTools.includes('snowball')).toBe(winter);
            // Every exposed sub-tray tool must be valid for the current species & season
            for (const slot of snap.slots) {
              for (const tool of slot.subTrayTools) {
                expect(isToolValidForSpecies(tool, sid, winter)).toBe(true);
              }
            }
          }
        }
      }
    });

    it('resets every species-exclusive and seasonal tool to hand when switching off its owner', () => {
      const exclusiveByOwner: Array<{ tool: KidToolId; owner: SpeciesId }> = [
        { tool: 'tug_rope', owner: 'rex_baby' },
        { tool: 'fish', owner: 'ptero_mini' },
        { tool: 'amber', owner: 'ptero_mini' },
        { tool: 'fern', owner: 'trike_baby' },
        { tool: 'melon', owner: 'trike_baby' },
        { tool: 'leaf_branch', owner: 'brachio_baby' },
        { tool: 'flower_ring', owner: 'brachio_baby' },
      ];

      for (const { tool, owner } of exclusiveByOwner) {
        expect(resolveToolForSpecies(tool, owner, false)).toBe(tool);
        for (const other of ALL_SPECIES_IDS) {
          if (other === owner) continue;
          expect(resolveToolForSpecies(tool, other, true)).toBe('hand');

          const dock = new ToyDockState(owner, true);
          dock.setActiveTool(tool);
          expect(dock.getActiveTool()).toBe(tool);
          const change = dock.setActiveSpecies(other);
          expect(change.toolChanged).toBe(true);
          expect(change.activeTool).toBe('hand');
        }
      }

      // Snowball is valid in winter for all 4 species and resets to hand when winter ends
      for (const sid of ALL_SPECIES_IDS) {
        const dock = new ToyDockState(sid, true);
        dock.setActiveTool('snowball');
        expect(dock.getActiveTool()).toBe('snowball');
        const offWinter = dock.setWinterMode(false);
        expect(offWinter.toolChanged).toBe(true);
        expect(offWinter.activeTool).toBe('hand');
      }

      // Universal tools persist across species switches
      const universalTools: KidToolId[] = [
        'hand',
        'berry',
        'biscuit',
        'pepper',
        'ball',
        'firefly',
        'bubbles',
      ];
      for (const tool of universalTools) {
        for (const sid of ALL_SPECIES_IDS) {
          expect(resolveToolForSpecies(tool, sid, false)).toBe(tool);
        }
      }

      // Verify exhaustive coverage against KID_TOOL_META
      const allCovered = new Set<KidToolId>([
        ...universalTools,
        ...exclusiveByOwner.map((e) => e.tool),
        'snowball',
      ]);
      expect(allCovered.size).toBe(Object.keys(KID_TOOL_META).length);
    });

    it('handles 1-tap slot activation, tray toggle, and tray tool selection deterministically', () => {
      const dock = new ToyDockState('ptero_mini', false);
      // 1st click on treats activates favorite treat ('fish') AND opens treats tray
      const r1 = dock.clickSlot('treats');
      expect(r1).toEqual({ selectedTool: 'fish', openTray: 'treats', didOpenTray: true });
      expect(dock.getActiveTool()).toBe('fish');

      // 2nd click on treats toggles tray closed without changing tool
      const r2 = dock.clickSlot('treats');
      expect(r2).toEqual({ selectedTool: null, openTray: null, didOpenTray: false });
      expect(dock.getActiveTool()).toBe('fish');

      // Selecting tray tool updates slot face and closes tray
      dock.clickSlot('treats');
      expect(dock.selectTrayTool('pepper')).toBe('pepper');
      expect(dock.getOpenTray()).toBeNull();
      expect(dock.getSnapshot().slots[1].displayTool).toBe('pepper');

      // Clicking hand resets tool and closes open tray
      dock.clickSlot('magic');
      expect(dock.getOpenTray()).toBe('magic');
      const rHand = dock.clickSlot('hand');
      expect(rHand).toEqual({ selectedTool: 'hand', openTray: null, didOpenTray: false });
    });
  });

  describe('Memoized unlock & Playdate diff keys and Bond Badge formatter', () => {
    it('changes computeProfileUnlockSyncKey on every visually meaningful profile/mode mutation', () => {
      const profile = createInitialProfileForSpecies('rex_baby');
      const baseKey = computeProfileUnlockSyncKey({
        profile,
        littleExplorerMode: false,
        winterSeasonActive: false,
      });
      // Identical inputs produce identical key
      expect(
        computeProfileUnlockSyncKey({ profile, littleExplorerMode: false, winterSeasonActive: false }),
      ).toBe(baseKey);

      // Mode toggles
      expect(
        computeProfileUnlockSyncKey({ profile, littleExplorerMode: true, winterSeasonActive: false }),
      ).not.toBe(baseKey);
      expect(
        computeProfileUnlockSyncKey({ profile, littleExplorerMode: false, winterSeasonActive: true }),
      ).not.toBe(baseKey);

      // Hatch & XP / level
      const hatched = structuredClone(profile);
      hatched.hatched = true;
      const hatchedKey = computeProfileUnlockSyncKey({
        profile: hatched,
        littleExplorerMode: false,
        winterSeasonActive: false,
      });
      expect(hatchedKey).not.toBe(baseKey);

      const leveled = structuredClone(hatched);
      addBondXp(leveled, BOND_XP_THRESHOLDS[3]);
      expect(
        computeProfileUnlockSyncKey({
          profile: leveled,
          littleExplorerMode: false,
          winterSeasonActive: false,
        }),
      ).not.toBe(hatchedKey);

      // Equipped wearable change
      const hatted = structuredClone(hatched);
      hatted.equippedHat = 'party_hat';
      expect(
        computeProfileUnlockSyncKey({
          profile: hatted,
          littleExplorerMode: false,
          winterSeasonActive: false,
        }),
      ).not.toBe(hatchedKey);

      // Daily stamp & reunion spark changes
      const stamped = structuredClone(hatched);
      stamped.bondV3 = { ...stamped.bondV3, stampsToday: ['CARE_TOUCH'] };
      expect(
        computeProfileUnlockSyncKey({
          profile: stamped,
          littleExplorerMode: false,
          winterSeasonActive: false,
        }),
      ).not.toBe(hatchedKey);

      const reunion = structuredClone(hatched);
      reunion.bondV3 = { ...reunion.bondV3, reunionBank: 50 };
      expect(
        computeProfileUnlockSyncKey({
          profile: reunion,
          littleExplorerMode: false,
          winterSeasonActive: false,
        }),
      ).not.toBe(hatchedKey);

      // Bond badge formatter respects Little Explorer zero-ASCII rule
      const littleBadge = formatBondBadgeViewModel({ profile: leveled, littleExplorerMode: true });
      expect(littleBadge.label).not.toMatch(/[A-Za-z0-9]/);
      const stdBadge = formatBondBadgeViewModel({ profile: leveled, littleExplorerMode: false });
      expect(stdBadge.label).toContain('Lv');
    });

    it('changes computePlaydateSyncKey on roster, lead, active, or mode changes', () => {
      const k1 = computePlaydateSyncKey({
        active: true,
        hatchedCount: 2,
        activeIds: ['rex_baby', 'ptero_mini'],
        hatchedIds: ['rex_baby', 'ptero_mini'],
        leadId: 'rex_baby',
      });
      expect(
        computePlaydateSyncKey({
          active: true,
          hatchedCount: 2,
          activeIds: ['rex_baby', 'ptero_mini'],
          hatchedIds: ['rex_baby', 'ptero_mini'],
          leadId: 'rex_baby',
        }),
      ).toBe(k1);

      expect(
        computePlaydateSyncKey({
          active: false,
          hatchedCount: 2,
          activeIds: ['rex_baby'],
          hatchedIds: ['rex_baby', 'ptero_mini'],
          leadId: 'rex_baby',
        }),
      ).not.toBe(k1);
      expect(
        computePlaydateSyncKey({
          active: true,
          hatchedCount: 2,
          activeIds: ['rex_baby', 'ptero_mini'],
          hatchedIds: ['rex_baby', 'ptero_mini'],
          leadId: 'ptero_mini',
        }),
      ).not.toBe(k1);
      expect(
        computePlaydateSyncKey({
          active: true,
          hatchedCount: 3,
          activeIds: ['rex_baby', 'ptero_mini'],
          hatchedIds: ['rex_baby', 'ptero_mini', 'trike_baby'],
          leadId: 'rex_baby',
        }),
      ).not.toBe(k1);
    });
  });

  describe('AutoHideHintController', () => {
    it('auto-hides hint messages after a few seconds unless replaced by a new message', () => {
      let nowMs = 0;
      let nextId = 1;
      const timers = new Map<number, { fireAt: number; fn: () => void }>();
      const renders: Array<{ text: string; visible: boolean }> = [];

      const advance = (ms: number) => {
        nowMs += ms;
        for (const [id, entry] of Array.from(timers.entries())) {
          if (entry.fireAt <= nowMs) {
            timers.delete(id);
            entry.fn();
          }
        }
      };

      const ctrl = new AutoHideHintController({
        setTimeout: (fn, ms) => {
          const id = nextId++;
          timers.set(id, { fireAt: nowMs + ms, fn });
          return id;
        },
        clearTimeout: (id) => {
          timers.delete(id);
        },
        onRender: (text, visible) => {
          renders.push({ text, visible });
        },
      });

      // Queued while inactive (Entry Screen): does not display or start auto-hide countdown yet
      ctrl.setHint('Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!');
      expect(ctrl.isVisible()).toBe(false);
      expect(timers.size).toBe(0);

      // Entering playroom activates the queued message and starts the auto-hide timer
      ctrl.setActive(true);
      expect(ctrl.isVisible()).toBe(true);
      expect(renders.at(-1)).toEqual({
        text: 'Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!',
        visible: true,
      });

      // Duplicate re-emission of the same text (e.g. from unrelated mood/XP HUD ticks) is ignored
      advance(HINT_AUTO_HIDE_MS - 500);
      ctrl.setHint('Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!');
      expect(ctrl.isVisible()).toBe(true);

      // Once the countdown completes without a replacement message, the banner fades out
      advance(500);
      expect(ctrl.isVisible()).toBe(false);
      expect(renders.at(-1)?.visible).toBe(false);

      // Further duplicate re-emissions of the same text do NOT pop the faded banner back up
      ctrl.setHint('Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!');
      expect(ctrl.isVisible()).toBe(false);

      // A new replacement message immediately appears and starts a fresh countdown
      ctrl.setHint('Boing! Hopping up onto the furniture!');
      expect(ctrl.isVisible()).toBe(true);
      advance(HINT_AUTO_HIDE_MS - 1000);
      expect(ctrl.isVisible()).toBe(true);

      // Replacing it before expiry resets the timer for the next message
      ctrl.setHint('Perched up high! Click the floor to hop down, or pet & play up here!');
      advance(1500);
      expect(ctrl.isVisible()).toBe(true);
      advance(HINT_AUTO_HIDE_MS - 1500);
      expect(ctrl.isVisible()).toBe(false);

      // Persistent system hints stay visible until replaced by a normal auto-hiding hint
      ctrl.setHint('📱 Rotate back, or tap ✖️ & Start AR to switch orientation', { persist: true });
      expect(ctrl.isVisible()).toBe(true);
      advance(HINT_AUTO_HIDE_MS * 3);
      expect(ctrl.isVisible()).toBe(true);

      ctrl.setHint('🤚 Rub dino to pet • Tap floor to call over!');
      expect(ctrl.isVisible()).toBe(true);
      advance(HINT_AUTO_HIDE_MS);
      expect(ctrl.isVisible()).toBe(false);

      // Returning to menu and re-entering re-shows the current hint with a fresh countdown
      ctrl.setActive(false);
      expect(ctrl.isVisible()).toBe(false);
      ctrl.setActive(true);
      expect(ctrl.isVisible()).toBe(true);
      advance(HINT_AUTO_HIDE_MS);
      expect(ctrl.isVisible()).toBe(false);
    });
  });
});
