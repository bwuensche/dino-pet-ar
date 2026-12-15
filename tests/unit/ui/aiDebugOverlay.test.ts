// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { createBrainFrameInputs, PetBrain } from '../../../src/core/brain/petBrain.ts';
import { PlaydateDirector } from '../../../src/core/gameplay/playdateDirector.ts';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import { mountAiDebugOverlay } from '../../../src/dev/aiDebugOverlay.ts';
import { MIND_ACTIVITY_CATALOG } from '../../../src/core/mind/activityCatalog.ts';
import { createRoomInterestPool, populateRoomInterests } from '../../../src/core/mind/roomInterestCatalog.ts';
import { createMindEnvironmentSnapshot } from '../../../src/core/mind/types.ts';

describe('aiDebugOverlay (?aiDebug=1)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.getElementById('ai-debug-overlay')?.remove();
  });

  it('renders active beat & story traces at 4 Hz and cleans up idempotently on dispose()', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);
    brain.state = 'IDLE';
    const room = createDefaultPlaypen(0, 0, 0);
    const director = new PlaydateDirector();
    const inputs = createBrainFrameInputs();
    inputs.playerPos = { x: 0, z: 1.5 };

    const pool = createRoomInterestPool();
    populateRoomInterests(pool, room, createMindEnvironmentSnapshot(), 0, 0, 0, 1.5, 0, 0, 12);
    const playerInterest = pool.items.slice(0, pool.count).find((item) => item.kind === 'player') ?? null;

    const spec = MIND_ACTIVITY_CATALOG.find((a) => a.id === 'cheeky_player_peek')!;
    expect(brain.startDirectedBeatActivity(spec, playerInterest, room)).toBe(true);
    brain.update(0.05, room, inputs);

    const handle = mountAiDebugOverlay({ activeSlots: [{ speciesId: 'rex_baby', brain }] }, director);
    const el = document.getElementById('ai-debug-overlay');
    expect(el).not.toBeNull();
    expect(el!.textContent).toContain('DinoMind (?aiDebug=1)');
    expect(el!.textContent).toContain('rex_baby: cheeky_player_peek');

    // Update reflects state changes on next 250ms tick
    brain.abortDirectedBeat();
    vi.advanceTimersByTime(260);
    expect(el!.textContent).toContain('rex_baby: IDLE');

    // Idempotent dispose removes DOM and stops timer cleanly
    handle.dispose();
    handle.dispose();
    expect(document.getElementById('ai-debug-overlay')).toBeNull();
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
  });
});
