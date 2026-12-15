import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_SPECIES_IDS, type SpeciesId } from '../../../src/core/domain/species.ts';
import { createInitialMoods } from '../../../src/core/domain/petState.ts';
import { createDefaultPlaypen, rebuildHopSurfaces } from '../../../src/core/navigation/roomGraph.ts';
import { MIND_ACTIVITY_CATALOG, resolveBeatClip } from '../../../src/core/mind/activityCatalog.ts';
import {
  abortBeatActivity,
  createBeatRunnerState,
  createBeatStepOutput,
  startBeatActivity,
  stepBeatRunner,
} from '../../../src/core/mind/beatRunner.ts';
import { createMindDecisionTrace, selectBestMindActivity } from '../../../src/core/mind/mindScorer.ts';
import {
  createRoomInterestPool,
  findBestInterestByKind,
  populateRoomInterests,
} from '../../../src/core/mind/roomInterestCatalog.ts';
import {
  countRecentMemory,
  createShortTermMemory,
  getActivityBoredomMultiplier,
  getMostRecentMemoryAge,
  recordMemory,
  stepMemoryAges,
} from '../../../src/core/mind/shortTermMemory.ts';
import { getSpeciesMindProfile, SPECIES_MIND_PROFILES } from '../../../src/core/mind/speciesMindProfiles.ts';
import {
  createMindEnvironmentSnapshot,
  SHORT_TERM_MEMORY_CAPACITY,
  type ActivityCooldownSlot,
} from '../../../src/core/mind/types.ts';

const REPO_ROOT = join(import.meta.dirname, '../../..');

function readGlbClipNames(speciesId: SpeciesId): Set<string> {
  const buf = readFileSync(join(REPO_ROOT, 'public/assets/models', `${speciesId}.glb`));
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    animations?: Array<{ name?: string }>;
  };
  const names = new Set<string>();
  for (const anim of gltf.animations ?? []) {
    if (anim.name) names.add(anim.name);
  }
  return names;
}

function makeRichArea() {
  const area = createDefaultPlaypen(0, 0, 0, 2.2);
  area.obstacles = [
    {
      id: 'coffee_table',
      label: 'table',
      minX: 0.8,
      maxX: 1.55,
      minZ: -0.7,
      maxZ: -0.05,
      height: 0.48,
      openUnderneath: true,
    },
    { id: 'sofa', label: 'couch', minX: -1.65, maxX: -0.8, minZ: -0.95, maxZ: 0.25, height: 0.45 },
  ];
  area.nestZone = { x: 0, z: 0, radius: 0.44, entryDirX: 0, entryDirZ: 1 };
  rebuildHopSurfaces(area);
  return area;
}

describe('DinoMind Declarative Contracts & Leaf Modules', () => {
  it('every ActivitySpec references valid authored .glb clips for every eligible species and bounded durations', () => {
    const clipSets: Record<SpeciesId, Set<string>> = {
      rex_baby: readGlbClipNames('rex_baby'),
      ptero_mini: readGlbClipNames('ptero_mini'),
      trike_baby: readGlbClipNames('trike_baby'),
      brachio_baby: readGlbClipNames('brachio_baby'),
    };
    const seenIds = new Set<string>();

    for (const spec of MIND_ACTIVITY_CATALOG) {
      expect(seenIds.has(spec.id), `Duplicate activity id "${spec.id}"`).toBe(false);
      seenIds.add(spec.id);
      expect(spec.beats.length, `Activity "${spec.id}" must have >= 1 beat`).toBeGreaterThan(0);
      expect(spec.cooldownSec, `Activity "${spec.id}" cooldownSec must be > 0`).toBeGreaterThan(0);
      expect(Math.abs(spec.energyDelta)).toBeLessThanOrEqual(0.5);

      const eligible = spec.allowedSpecies ?? ALL_SPECIES_IDS;
      for (const beat of spec.beats) {
        expect(beat.durationSec).toBeGreaterThan(0.1);
        expect(beat.maxDurationSec).toBeGreaterThanOrEqual(beat.durationSec);
        expect(beat.maxDurationSec).toBeLessThanOrEqual(10.0);
        for (const sp of eligible) {
          const clip = resolveBeatClip(beat, sp);
          expect(
            clipSets[sp].has(clip),
            `Activity "${spec.id}" beat "${beat.kind}" clip "${clip}" missing from ${sp}.glb`,
          ).toBe(true);
        }
      }
    }
  });

  it('defines a valid temperament profile for every registered species', () => {
    for (const sp of ALL_SPECIES_IDS) {
      const profile = SPECIES_MIND_PROFILES[sp];
      expect(profile).toBeDefined();
      expect(getSpeciesMindProfile(sp)).toBe(profile);
      for (const axis of [
        profile.boldness,
        profile.curiosity,
        profile.mischief,
        profile.coziness,
        profile.sociability,
        profile.energyBaseline,
      ]) {
        expect(axis).toBeGreaterThanOrEqual(0);
        expect(axis).toBeLessThanOrEqual(1);
      }
      expect(profile.idlePauseMaxSec).toBeGreaterThan(profile.idlePauseMinSec);
    }
  });

  it('populates finite, walkable RoomInterests across rich and empty rooms', () => {
    const pool = createRoomInterestPool();
    const env = createMindEnvironmentSnapshot();
    env.timeOfDay = 'sunset';
    env.sunbeamActive = true;
    env.sunbeamX = -0.6;
    env.sunbeamZ = -0.7;
    env.nestPondUnlocked = true;
    env.nestToadstoolUnlocked = true;
    env.idleBallActive = true;
    env.idleBallX = 0.55;
    env.idleBallZ = 0.65;

    const area = makeRichArea();
    populateRoomInterests(pool, area, env, 0.2, 0.5, 0, 1.5, 0, 0);

    expect(pool.count).toBeGreaterThanOrEqual(7);
    expect(findBestInterestByKind(pool, 'sunbeam', 0.2, 0.5)).not.toBeNull();
    expect(findBestInterestByKind(pool, 'furniture_edge', 0.2, 0.5)).not.toBeNull();
    expect(findBestInterestByKind(pool, 'nest_pond', 0.2, 0.5)).not.toBeNull();
    expect(findBestInterestByKind(pool, 'nest_toadstool', 0.2, 0.5)).not.toBeNull();
    expect(findBestInterestByKind(pool, 'idle_ball', 0.2, 0.5)).not.toBeNull();
    expect(findBestInterestByKind(pool, 'player', 0.2, 0.5)).not.toBeNull();

    for (let i = 0; i < pool.count; i++) {
      const item = pool.items[i];
      expect(Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isFinite(item.z)).toBe(true);
      expect(Number.isFinite(item.approachX) && Number.isFinite(item.approachZ)).toBe(true);
      expect(item.salience).toBeGreaterThanOrEqual(0);
      expect(item.salience).toBeLessThanOrEqual(1);
    }

    // Night suppresses sunbeam gracefully
    env.timeOfDay = 'night';
    populateRoomInterests(pool, area, env, 0.2, 0.5, 0, 1.5, 0, 0);
    expect(findBestInterestByKind(pool, 'sunbeam', 0.2, 0.5)).toBeNull();
  });

  it('ShortTermMemory ring wraps cleanly, ages entries, and computes boredom decay', () => {
    const mem = createShortTermMemory();
    expect(getActivityBoredomMultiplier(mem, 'shadow_roar_bravado')).toBe(1.0);

    recordMemory(mem, 'activity_done', 'shadow_roar_bravado');
    expect(getActivityBoredomMultiplier(mem, 'shadow_roar_bravado')).toBeCloseTo(0.18, 2);

    stepMemoryAges(mem, 15);
    expect(getActivityBoredomMultiplier(mem, 'shadow_roar_bravado')).toBeCloseTo(0.45, 2);

    stepMemoryAges(mem, 20);
    expect(getActivityBoredomMultiplier(mem, 'shadow_roar_bravado')).toBeCloseTo(0.72, 2);

    // Fill beyond ring capacity to verify wraparound without allocation
    for (let i = 0; i < SHORT_TERM_MEMORY_CAPACITY + 5; i++) {
      recordMemory(mem, 'sneeze_pepper', `p_${i}`);
    }
    expect(countRecentMemory(mem, 'sneeze_pepper', 10)).toBe(SHORT_TERM_MEMORY_CAPACITY);
    expect(getMostRecentMemoryAge(mem, 'sneeze_pepper')).toBe(0);
  });

  it('mindScorer produces sorted explainable traces, respects cooldowns, and reflects species temperament', () => {
    const area = makeRichArea();
    const env = createMindEnvironmentSnapshot();
    env.timeOfDay = 'sunset';
    env.sunbeamActive = true;
    env.sunbeamX = -0.5;
    env.sunbeamZ = -0.6;

    const pool = createRoomInterestPool();
    populateRoomInterests(pool, area, env, 0.2, 0.6, 0, 1.6, 0, 0);

    const mem = createShortTermMemory();
    const trace = createMindDecisionTrace();
    const cooldowns: ActivityCooldownSlot[] = MIND_ACTIVITY_CATALOG.map((a) => ({
      id: a.id,
      remainingSec: 0,
    }));

    const moods = createInitialMoods();
    moods.playfulness = 0.85;
    moods.sleepiness = 0.2;
    const rexPick = selectBestMindActivity(
      {
        speciesId: 'rex_baby',
        moods,
        bondLevel: 3,
        quirk: 'showoff',
        energyRhythm: 0.82,
        timeOfDay: 'afternoon',
        playerIdleSec: 2,
        dinoX: 0.2,
        dinoZ: 0.6,
        playerX: 0,
        playerZ: 1.6,
        isFlying: false,
        onElevatedSurface: false,
        interests: pool,
        memory: mem,
        cooldowns,
        rng: () => 0.5,
      },
      trace,
    );

    expect(rexPick).not.toBeNull();
    expect(rexPick!.activity.id).toBe('shadow_roar_bravado');
    expect(trace.chosenId).toBe('shadow_roar_bravado');
    expect(trace.candidateCount).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < trace.candidateCount; i++) {
      expect(trace.topCandidates[i - 1].score).toBeGreaterThanOrEqual(trace.topCandidates[i].score);
    }

    // Putting shadow_roar_bravado on cooldown forces a different winner
    cooldowns.find((c) => c.id === 'shadow_roar_bravado')!.remainingSec = 20;
    const nextPick = selectBestMindActivity(
      {
        speciesId: 'rex_baby',
        moods,
        bondLevel: 3,
        quirk: 'showoff',
        energyRhythm: 0.82,
        timeOfDay: 'afternoon',
        playerIdleSec: 2,
        dinoX: 0.2,
        dinoZ: 0.6,
        playerX: 0,
        playerZ: 1.6,
        isFlying: false,
        onElevatedSurface: false,
        interests: pool,
        memory: mem,
        cooldowns,
        rng: () => 0.5,
      },
      trace,
    );
    expect(nextPick).not.toBeNull();
    expect(nextPick!.activity.id).not.toBe('shadow_roar_bravado');

    // Brachiosaurus in sunset with cozy rhythm chooses sunbeam_bask
    moods.sleepiness = 0.62;
    moods.playfulness = 0.35;
    const brachioPick = selectBestMindActivity(
      {
        speciesId: 'brachio_baby',
        moods,
        bondLevel: 3,
        quirk: 'cuddlebug',
        energyRhythm: 0.3,
        timeOfDay: 'sunset',
        playerIdleSec: 2,
        dinoX: 0.2,
        dinoZ: 0.6,
        playerX: 0,
        playerZ: 1.6,
        isFlying: false,
        onElevatedSurface: false,
        interests: pool,
        memory: mem,
        cooldowns: MIND_ACTIVITY_CATALOG.map((a) => ({ id: a.id, remainingSec: 0 })),
        rng: () => 0.5,
      },
      trace,
    );
    expect(brachioPick?.activity.id).toBe('sunbeam_bask');
  });

  it('beatRunner progresses through all beats cleanly, aborts on stuck approach, and supports instant abort', () => {
    const spec = MIND_ACTIVITY_CATALOG.find((a) => a.id === 'inspect_furniture_edge')!;
    const runner = createBeatRunnerState();
    const out = createBeatStepOutput();

    const started = startBeatActivity(runner, out, spec, null, 'rex_baby', 0, 0, 0);
    expect(started).toBe(true);
    expect(out.beatKind).toBe('notice');
    expect(out.beatChanged).toBe(true);

    // Step through notice beat into approach beat
    for (let i = 0; i < 15; i++) {
      stepBeatRunner(runner, out, 0.05, 'rex_baby', 'arrived');
      if (out.beatKind === 'approach') break;
    }
    expect(out.beatKind).toBe('approach');
    expect(out.needMove).toBe(true);

    // Stuck approach aborts cleanly instead of hanging
    stepBeatRunner(runner, out, 0.05, 'rex_baby', 'stuck');
    expect(out.status).toBe('aborted');
    expect(runner.active).toBe(false);

    // Full clean completion when arrival succeeds
    startBeatActivity(runner, out, spec, null, 'brachio_baby', 0, 0, 0);
    let completed = false;
    let sawTablePeek = false;
    for (let i = 0; i < 200; i++) {
      stepBeatRunner(runner, out, 0.05, 'brachio_baby', 'arrived');
      if (out.clip === 'table_peek') sawTablePeek = true;
      if (out.status === 'completed') {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
    expect(sawTablePeek).toBe(true);

    // Mid-run instant abort leaves zero residual state
    startBeatActivity(runner, out, spec, null, 'rex_baby', 0, 0, 0);
    abortBeatActivity(runner, out);
    expect(runner.active).toBe(false);
    expect(out.status).toBe('aborted');
  });
});
