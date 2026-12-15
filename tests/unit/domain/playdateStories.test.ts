import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBrainFrameInputs, PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from '../../../src/core/domain/species.ts';
import { PlaydateDirector, type PlaydateMember } from '../../../src/core/gameplay/playdateDirector.ts';
import {
  matchesStoryRole,
  PLAYDATE_STORY_ACTIVITIES,
  PlaydateStoryDirector,
  type PlaydateStoryId,
} from '../../../src/core/gameplay/playdateStories.ts';
import { resolveBeatClip } from '../../../src/core/mind/activityCatalog.ts';
import { createMindEnvironmentSnapshot } from '../../../src/core/mind/types.ts';
import { createDefaultPlaypen, rebuildHopSurfaces } from '../../../src/core/navigation/roomGraph.ts';

const REPO_ROOT = join(import.meta.dirname, '../../..');

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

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

function makeLivingRoomWithHideout() {
  const area = createDefaultPlaypen(0, 0, 0, 2.2);
  area.nestZone = { x: 0, z: 0, radius: 0.42, entryDirX: 0, entryDirZ: 1 };
  area.obstacles = [
    {
      id: 'coffee_table',
      label: 'table',
      minX: 0.82,
      maxX: 1.56,
      minZ: -0.68,
      maxZ: -0.05,
      height: 0.48,
      openUnderneath: true,
    },
    { id: 'sofa', label: 'couch', minX: -1.65, maxX: -0.82, minZ: -0.95, maxZ: 0.25, height: 0.45 },
  ];
  rebuildHopSurfaces(area);
  return area;
}

function makeHerd(speciesList: readonly SpeciesId[], seedBase: number): PlaydateMember[] {
  const offsets: ReadonlyArray<{ x: number; z: number }> = [
    { x: -0.5, z: 0.65 },
    { x: 0.45, z: 0.65 },
    { x: -0.2, z: 1.1 },
    { x: 0.55, z: 1.1 },
  ];
  return speciesList.map((speciesId, idx) => {
    const profile = createInitialProfileForSpecies(speciesId);
    profile.hatched = true;
    profile.bondLevel = 6;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeSeededRng(seedBase + idx * 71));
    brain.x = offsets[idx % offsets.length].x;
    brain.z = offsets[idx % offsets.length].z;
    brain.state = 'IDLE';
    return { speciesId, brain };
  });
}

describe('Playdate Cartoon Stories & Curiosity Contagion (Phase 3)', () => {
  it('every Playdate story ActivitySpec uses valid authored .glb clips for all 4 species and bounded durations', () => {
    const clipSets: Record<SpeciesId, Set<string>> = {
      rex_baby: readGlbClipNames('rex_baby'),
      ptero_mini: readGlbClipNames('ptero_mini'),
      trike_baby: readGlbClipNames('trike_baby'),
      brachio_baby: readGlbClipNames('brachio_baby'),
    };
    for (const spec of PLAYDATE_STORY_ACTIVITIES) {
      expect(spec.beats.length).toBeGreaterThan(0);
      for (const beat of spec.beats) {
        expect(beat.durationSec).toBeGreaterThan(0.1);
        expect(beat.maxDurationSec).toBeGreaterThanOrEqual(beat.durationSec);
        expect(beat.maxDurationSec).toBeLessThanOrEqual(8.0);
        for (const sp of ALL_SPECIES_IDS) {
          const clip = resolveBeatClip(beat, sp);
          expect(
            clipSets[sp].has(clip),
            `Story spec "${spec.id}" clip "${clip}" missing from ${sp}.glb`,
          ).toBe(true);
        }
      }
    }
  });

  it('casts roles purely by species capabilities & temperament traits (future-species extensible)', () => {
    expect(matchesStoryRole('ptero_mini', 'can_fly')).toBe(true);
    expect(matchesStoryRole('ptero_mini', 'grounded')).toBe(false);
    expect(matchesStoryRole('rex_baby', 'bold')).toBe(true);
    expect(matchesStoryRole('rex_baby', 'mischievous')).toBe(true);
    expect(matchesStoryRole('trike_baby', 'grounded')).toBe(true);
    expect(matchesStoryRole('brachio_baby', 'long_neck')).toBe(true);
    expect(matchesStoryRole('brachio_baby', 'gentle')).toBe(true);
    expect(matchesStoryRole('brachio_baby', 'curious')).toBe(true);
  });

  it('never re-broadcasts solo contagion from directed story beats (no feedback loops)', () => {
    const area = makeLivingRoomWithHideout();
    const members = makeHerd(['rex_baby', 'brachio_baby'], 313);
    const stories = new PlaydateStoryDirector(makeSeededRng(21));
    const checkIn = stories.tryStartEmpathyCheckIn(members, 'rex_baby', area);
    expect(checkIn?.storyId).toBe('buddy_check_in');
    for (let i = 0; i < 60; i++) {
      members[1].brain.update(0.05, area, { x: 0, z: 1.5 });
      expect(members[1].brain.getActiveContagionSignal()).toBeNull();
    }
  });

  it('triggers Empathy Check-In and Hey Pet Me Too vignettes cleanly without clipping', () => {
    const area = makeLivingRoomWithHideout();
    const members = makeHerd(['rex_baby', 'brachio_baby', 'trike_baby'], 303);
    const stories = new PlaydateStoryDirector(makeSeededRng(17));

    const checkIn = stories.tryStartEmpathyCheckIn(members, 'rex_baby', area);
    expect(checkIn?.storyId).toBe('buddy_check_in');
    expect(checkIn?.a).toBe('brachio_baby'); // gentle buddy preferred!
    expect(members[1].brain.state).toBe('AUTONOMOUS_BEAT');
    expect(members[1].brain.getActiveMindActivityId()).toBe('story_buddy_check_in');

    // Release & test Pet Me Too vignette
    stories.releaseAllCast(members);
    expect(members[1].brain.state).toBe('IDLE');

    const petMe = stories.tryStartPetMeToo(members, 'brachio_baby', 0, 1.55, area);
    expect(petMe?.storyId).toBe('pet_me_too');
    expect(petMe?.a).toBe('rex_baby');
    expect(members[0].brain.state).toBe('AUTONOMOUS_BEAT');
    expect(members[0].brain.getActiveMindActivityId()).toBe('story_pet_me_too');
  });

  it('triggers emergent Curiosity Contagion when one buddy starts a salient solo AUTONOMOUS_BEAT', () => {
    const area = makeLivingRoomWithHideout();
    const members = makeHerd(['rex_baby', 'trike_baby'], 505);
    const stories = new PlaydateStoryDirector(makeSeededRng(55));
    const inputs = createBrainFrameInputs();
    const env = createMindEnvironmentSnapshot();
    env.sunbeamActive = true;
    env.sunbeamX = -0.58;
    env.sunbeamZ = -0.65;
    env.playerIdleSec = 10;
    inputs.mindEnv = env;
    inputs.playdateActive = true;

    let sawContagion = false;
    for (let i = 0; i < 1200; i++) {
      for (const m of members) {
        m.brain.update(0.05, area, inputs);
        m.brain.drainEvents();
      }
      const ev = stories.step(0.05, members, area);
      if (ev?.kind === 'contagion_started') {
        sawContagion = true;
        break;
      }
    }
    expect(sawContagion).toBe(true);
  });

  it('immediately releases all other cast members when the player interrupts ANY actor mid-story (zero orphans)', () => {
    const area = makeLivingRoomWithHideout();
    const interruptions: ReadonlyArray<'pet' | 'treat' | 'ball' | 'bedtime'> = [
      'pet',
      'treat',
      'ball',
      'bedtime',
    ];

    for (const interruptKind of interruptions) {
      const members = makeHerd(ALL_SPECIES_IDS, 808);
      const stories = new PlaydateStoryDirector(makeSeededRng(99));
      const inputs = createBrainFrameInputs();
      inputs.playdateActive = true;

      // Advance until a 2+ cast story launches (tiny_roar_oops, look_what_i_found, or peekaboo_ambush)
      let startedMultiCast = false;
      for (let i = 0; i < 500; i++) {
        for (const m of members) m.brain.update(0.05, area, inputs);
        stories.step(0.05, members, area);
        if (stories.getTrace().castCount >= 2) {
          startedMultiCast = true;
          break;
        }
      }
      expect(startedMultiCast, `Should launch a multi-cast story before testing "${interruptKind}"`).toBe(
        true,
      );

      const targetSpecies = stories.getTrace().castSpecies1 ?? stories.getTrace().castSpecies0!;
      const targetActor = members.find((m) => m.speciesId === targetSpecies)!;

      // Player interrupts a story actor mid-beat!
      const actorInputs = createBrainFrameInputs();
      actorInputs.playdateActive = true;
      switch (interruptKind) {
        case 'pet':
          targetActor.brain.applyPetting('head', 0.1, 0.05);
          break;
        case 'treat':
          actorInputs.treat = {
            id: 99,
            type: 'berry',
            x: targetActor.brain.x + 0.1,
            y: 0.05,
            z: targetActor.brain.z,
            held: false,
            airborne: false,
          };
          break;
        case 'ball':
          actorInputs.ball = { active: true, carried: false, x: 0.5, y: 0.05, z: 0.8 };
          break;
        case 'bedtime':
          targetActor.brain.toggleNap(area);
          break;
      }

      for (const m of members) {
        m.brain.update(0.05, area, m.speciesId === targetSpecies ? actorInputs : inputs);
      }
      stories.step(0.05, members, area);

      expect(stories.isStoryActive(), `Story must release cleanly after "${interruptKind}"`).toBe(false);
      // Verify NO remaining buddy is left stranded in a directed story activity
      for (const m of members) {
        const actId = m.brain.getActiveMindActivityId();
        expect(
          actId?.startsWith('story_') ?? false,
          `${m.speciesId} must not remain orphaned in ${actId} after "${interruptKind}"`,
        ).toBe(false);
      }
    }
  });

  it('runs 2-, 3-, and 4-dino Playdate 60 Hz simulations with zero hangs, NaNs, or OOB and diverse cartoon stories', () => {
    const area = makeLivingRoomWithHideout();
    const herdConfigs: ReadonlyArray<readonly SpeciesId[]> = [
      ['rex_baby', 'trike_baby'],
      ['rex_baby', 'ptero_mini', 'brachio_baby'],
      ALL_SPECIES_IDS,
    ];

    for (let hIdx = 0; hIdx < herdConfigs.length; hIdx++) {
      const members = makeHerd(herdConfigs[hIdx], 1234 + hIdx * 101);
      const director = new PlaydateDirector(makeSeededRng(4321 + hIdx * 37));
      const inputs = createBrainFrameInputs();
      const env = createMindEnvironmentSnapshot();
      env.timeOfDay = 'sunset';
      env.sunbeamActive = true;
      env.sunbeamX = -0.58;
      env.sunbeamZ = -0.65;
      env.nestPondUnlocked = true;
      env.nestToadstoolUnlocked = true;
      inputs.mindEnv = env;
      inputs.playdateActive = true;
      inputs.playerPos.x = 0;
      inputs.playerPos.z = 1.65;

      const seenStories = new Set<PlaydateStoryId>();
      const dt = 1 / 60;
      const totalSec = hIdx === 2 ? 180 : 90;
      for (let step = 0; step < totalSec * 60; step++) {
        env.playerIdleSec = step * dt;
        const pdEv = director.step(dt, members, area);
        if (pdEv?.storyId) seenStories.add(pdEv.storyId);

        for (const m of members) {
          m.brain.update(dt, area, inputs);
          m.brain.drainEvents();
          const snap = m.brain.getSnapshot(area);
          expect(Number.isFinite(snap.x) && Number.isFinite(snap.y) && Number.isFinite(snap.z)).toBe(true);
          expect(Math.abs(snap.x - area.centerX)).toBeLessThanOrEqual(area.halfWidth + 0.45);
          expect(Math.abs(snap.z - area.centerZ)).toBeLessThanOrEqual(area.halfDepth + 0.45);
        }
      }

      expect(
        seenStories.size,
        `Herd[${herdConfigs[hIdx].join(',')}] expected >= 1 story/contagion (saw: ${[...seenStories].join(', ')})`,
      ).toBeGreaterThanOrEqual(hIdx === 2 ? 2 : 1);
    }
  });

  it('keeps buddy_check_in comforter intact through PlaydateDirector.notifyPepperSneeze without self-aborting', () => {
    const area = makeLivingRoomWithHideout();
    const members = makeHerd(['rex_baby', 'brachio_baby', 'trike_baby'], 31337);
    const director = new PlaydateDirector(makeSeededRng(7331));
    const inputs = createBrainFrameInputs();
    inputs.playdateActive = true;
    inputs.playerPos.z = 1.6;

    // Trigger sneeze via live PlaydateDirector path — comforter starts buddy_check_in while third buddy startles
    director.notifyPepperSneeze(members, 'rex_baby', area);
    const comforter = members.find((m) => m.brain.getActiveMindActivityId() === 'story_buddy_check_in');
    expect(comforter).toBeDefined();

    // Advance 0.5 s past the 0.14–0.28 s pepper_startle delay window: comforter MUST NOT be aborted into TRICK
    for (let i = 0; i < 30; i++) {
      director.step(1 / 60, members, area);
      for (const m of members) m.brain.update(1 / 60, area, inputs);
    }
    expect(comforter!.brain.state).toBe('AUTONOMOUS_BEAT');
    expect(comforter!.brain.getActiveMindActivityId()).toBe('story_buddy_check_in');
    expect(comforter!.brain.getMindDecisionTrace().candidateCount).toBe(0);
  });

  it('selects a grounded hider for peekaboo_ambush even when flying ptero_mini is listed first', () => {
    const area = makeLivingRoomWithHideout();
    const members = makeHerd(['ptero_mini', 'rex_baby', 'trike_baby'], 8181);
    const stories = new PlaydateStoryDirector(() => 0);

    // rng === 0 deterministically selects candidate[0] === 'peekaboo_ambush' once cooldown expires
    const ev = stories.step(14.0, members, area);
    expect(ev).not.toBeNull();
    expect(ev?.storyId).toBe('peekaboo_ambush');
    expect(ev?.a).toBe('rex_baby');
  });
});
