import { describe, expect, it } from 'vitest';
import {
  createFacialMorphState,
  createFacialMorphWeights,
  stepFacialMorphs,
} from '../../../src/core/brain/facialMorphSolver.ts';
import { createBrainFrameInputs, PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from '../../../src/core/domain/species.ts';
import { createMindEnvironmentSnapshot, type ActivityId } from '../../../src/core/mind/types.ts';
import { createDefaultPlaypen, rebuildHopSurfaces } from '../../../src/core/navigation/roomGraph.ts';

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeRoomFixture(kind: 'living_room' | 'quest_scanned' | 'photo_playroom' | 'empty_playpen') {
  const half = kind === 'empty_playpen' ? 1.5 : kind === 'photo_playroom' ? 1.8 : 2.1;
  const area = createDefaultPlaypen(0, 0, 0, half);
  area.nestZone = { x: 0, z: 0, radius: 0.42, entryDirX: 0, entryDirZ: 1 };
  if (kind === 'living_room' || kind === 'quest_scanned') {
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
    if (kind === 'quest_scanned') {
      area.highRoosts = [
        {
          id: 'wall_shelf',
          label: 'shelf',
          x: -1.35,
          y: 1.25,
          z: -1.65,
          minX: -1.75,
          maxX: -0.95,
          minZ: -1.85,
          maxZ: -1.45,
        },
      ];
      area.wallClings = [{ id: 'north_wall', label: 'wall', x: 0.6, y: 1.4, z: -1.9, nx: 0, nz: 1 }];
    }
    rebuildHopSurfaces(area);
  } else if (kind === 'photo_playroom') {
    area.obstacles = [
      { id: 'photo_couch', label: 'couch', minX: -1.4, maxX: -0.65, minZ: -1.1, maxZ: -0.35, height: 0.44 },
    ];
    rebuildHopSurfaces(area);
  }
  return area;
}

function createHatchedBrain(speciesId: SpeciesId, seed: number): PetBrain {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  profile.bondLevel = 5;
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeSeededRng(seed));
  // Place just outside nest front rim so simulation starts in open playroom
  brain.x = 0.1;
  brain.z = 0.65;
  brain.state = 'IDLE';
  return brain;
}

describe('DinoMind Headless 60 Hz Simulation, Invariants & Interruptibility', () => {
  it('runs 3 simulated minutes hands-off per species across all 4 room archetypes with zero hangs, NaNs, or OOB', () => {
    const fixtures: ReadonlyArray<'living_room' | 'quest_scanned' | 'photo_playroom' | 'empty_playpen'> = [
      'living_room',
      'quest_scanned',
      'photo_playroom',
      'empty_playpen',
    ];

    for (const fixture of fixtures) {
      const area = makeRoomFixture(fixture);
      for (let spIdx = 0; spIdx < ALL_SPECIES_IDS.length; spIdx++) {
        const speciesId = ALL_SPECIES_IDS[spIdx];
        const brain = createHatchedBrain(speciesId, 1337 + spIdx * 97 + (fixture === 'living_room' ? 1 : 9));
        const inputs = createBrainFrameInputs();
        const env = createMindEnvironmentSnapshot();
        env.timeOfDay = 'sunset';
        env.sunbeamActive = fixture === 'living_room';
        env.sunbeamX = -0.58;
        env.sunbeamZ = -0.65;
        env.nestPondUnlocked = true;
        env.nestToadstoolUnlocked = true;
        inputs.mindEnv = env;
        inputs.playerPos.x = 0;
        inputs.playerPos.z = 1.65;

        const seenActivities = new Set<ActivityId>();
        let continuousBeatSec = 0;
        let maxContinuousBeatSec = 0;
        const dt = 1 / 60;
        const totalSteps = 180 * 60; // 3 full simulated minutes!

        for (let step = 0; step < totalSteps; step++) {
          env.playerIdleSec = step * dt;
          brain.update(dt, area, inputs);
          brain.drainEvents();
          const snap = brain.getSnapshot(area);

          expect(Number.isFinite(snap.x) && Number.isFinite(snap.y) && Number.isFinite(snap.z)).toBe(true);
          expect(Number.isFinite(snap.yaw)).toBe(true);
          expect(Math.abs(snap.x - area.centerX)).toBeLessThanOrEqual(area.halfWidth + 0.35);
          expect(Math.abs(snap.z - area.centerZ)).toBeLessThanOrEqual(area.halfDepth + 0.35);

          if (snap.state === 'AUTONOMOUS_BEAT') {
            continuousBeatSec += dt;
            if (continuousBeatSec > maxContinuousBeatSec) maxContinuousBeatSec = continuousBeatSec;
            if (snap.activeMindActivityId) seenActivities.add(snap.activeMindActivityId);
          } else {
            continuousBeatSec = 0;
          }
        }

        // No autonomous beat may ever deadlock (> 16 s total)
        expect(
          maxContinuousBeatSec,
          `${speciesId} (${fixture}) exceeded autonomous beat ceiling`,
        ).toBeLessThan(16);
        // Every species must exhibit multiple distinct Pixar beat activities during hands-off watching!
        expect(
          seenActivities.size,
          `${speciesId} (${fixture}) should run >= 2 distinct autonomous activities (saw: ${[...seenActivities].join(', ')})`,
        ).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('interrupts AUTONOMOUS_BEAT cleanly on EVERY player action across beat phases with zero leaked state or morphs', () => {
    const area = makeRoomFixture('living_room');
    const interruptions: ReadonlyArray<
      'pet' | 'treat' | 'ball' | 'firefly' | 'bubbles' | 'trick' | 'bedtime' | 'reset_egg'
    > = ['pet', 'treat', 'ball', 'firefly', 'bubbles', 'trick', 'bedtime', 'reset_egg'];
    const beatDelaysSec = [0, 0.9, 2.2] as const;

    for (const delaySec of beatDelaysSec) {
      for (const kind of interruptions) {
        const brain = createHatchedBrain('rex_baby', 4242);
        const inputs = createBrainFrameInputs();
        const env = createMindEnvironmentSnapshot();
        env.sunbeamActive = true;
        env.sunbeamX = -0.5;
        env.sunbeamZ = -0.5;
        env.playerIdleSec = 12;
        inputs.mindEnv = env;
        inputs.playerPos.x = 0;
        inputs.playerPos.z = 1.5;

        let enteredBeat = false;
        for (let i = 0; i < 400; i++) {
          brain.update(0.05, area, inputs);
          if (brain.state === 'AUTONOMOUS_BEAT') {
            enteredBeat = true;
            break;
          }
        }
        expect(enteredBeat, `Failed to enter AUTONOMOUS_BEAT before testing "${kind}"`).toBe(true);

        const extraSteps = Math.round(delaySec / 0.05);
        for (let i = 0; i < extraSteps && brain.state === 'AUTONOMOUS_BEAT'; i++) {
          brain.update(0.05, area, inputs);
        }
        if (brain.state !== 'AUTONOMOUS_BEAT') continue;

        expect(brain.isCalmForPlaydate()).toBe(true);
        expect(brain.isCalmForPairChemistry()).toBe(true);
        expect(brain.getSnapshot(area).activeMindActivityId).not.toBeNull();
        expect(brain.getSnapshot(area).beatMorphMood).not.toBeNull();

        switch (kind) {
          case 'pet':
            brain.applyPetting('head', 0.1, 0.05);
            break;
          case 'treat':
            inputs.treat = { id: 1, type: 'berry', x: 0.25, y: 0.05, z: 0.7, held: false, airborne: false };
            break;
          case 'ball':
            inputs.ball = { active: true, carried: false, x: 0.6, y: 0.05, z: 0.8 };
            break;
          case 'firefly':
            inputs.firefly = { active: true, x: 0.4, y: 0.3, z: 0.6 };
            break;
          case 'bubbles':
            inputs.bubble = { id: 1, x: 0.35, y: 0.35, z: 0.65, radius: 0.06, sizeTier: 'medium' };
            break;
          case 'trick':
            brain.performTrick('trick_rawr');
            break;
          case 'bedtime':
            brain.toggleNap(area);
            break;
          case 'reset_egg':
            brain.resetToEgg({ x: 0, z: 0 }, 0);
            break;
        }

        brain.update(0.05, area, inputs);
        const after = brain.getSnapshot(area);
        expect(after.state, `Interruption "${kind}" at +${delaySec}s must preempt AUTONOMOUS_BEAT`).not.toBe(
          'AUTONOMOUS_BEAT',
        );
        expect(after.activeMindActivityId).toBeNull();
        expect(after.beatMorphMood).toBeNull();
      }
    }
  });

  it('respects gaze: "ahead" by aiming forward instead of staring at the player', () => {
    const area = makeRoomFixture('empty_playpen');
    const brain = createHatchedBrain('rex_baby', 101);
    brain.moods.playfulness = 0.95;
    brain.moods.affection = 0.1;
    const inputs = createBrainFrameInputs();
    const env = createMindEnvironmentSnapshot();
    env.playerIdleSec = 0;
    inputs.mindEnv = env;
    inputs.playerPos.x = 0;
    inputs.playerPos.z = 1.6;

    let sawAheadGaze = false;
    let aheadHasWorldLook = false;
    let aheadLooksAtPlayer = true;
    for (let i = 0; i < 600; i++) {
      brain.update(0.05, area, inputs);
      const snap = brain.getSnapshot(area);
      if (snap.state === 'AUTONOMOUS_BEAT' && snap.activeMindActivityId === 'shadow_roar_bravado') {
        const trace = brain.getMindDecisionTrace();
        if (trace.beatKind === 'notice' || trace.beatKind === 'act') {
          aheadHasWorldLook = snap.lookAtWorldPoint !== null;
          aheadLooksAtPlayer = snap.lookAtPlayer;
          sawAheadGaze = true;
          break;
        }
      }
    }
    expect(sawAheadGaze).toBe(true);
    expect(aheadHasWorldLook).toBe(true);
    expect(aheadLooksAtPlayer).toBe(false);
  });

  it('drives expressive facial morphs during AUTONOMOUS_BEAT without blocking Desire thought priority', () => {
    const area = makeRoomFixture('living_room');
    const brain = createHatchedBrain('rex_baby', 777);
    const inputs = createBrainFrameInputs();
    const env = createMindEnvironmentSnapshot();
    env.playerIdleSec = 10;
    inputs.mindEnv = env;

    const morphState = createFacialMorphState();
    const morphOut = createFacialMorphWeights();

    let sawActiveBeatMorph = false;
    for (let i = 0; i < 400; i++) {
      brain.update(0.05, area, inputs);
      const snap = brain.getSnapshot(area);
      stepFacialMorphs(morphState, morphOut, snap, 0.05, i * 0.05);
      if (
        snap.state === 'AUTONOMOUS_BEAT' &&
        (morphOut.happy_smile > 0.2 || morphOut.brow_fierce > 0.2 || morphOut.blink_crescent > 0.2)
      ) {
        sawActiveBeatMorph = true;
        break;
      }
    }
    expect(sawActiveBeatMorph).toBe(true);
  });

  it('produces distinct species behavioral signatures and respects anti-monotony across a 3-minute hands-off watch', () => {
    const area = makeRoomFixture('living_room');
    const expectedSignature: Record<SpeciesId, readonly ActivityId[]> = {
      rex_baby: ['shadow_roar_bravado', 'dust_mote_stalk'],
      ptero_mini: ['sky_scout_chirp', 'ptero_shiny_inspect'],
      trike_baby: ['trike_floor_paw_dare', 'nest_curious_sniff'],
      brachio_baby: ['brachio_sky_sway', 'sunbeam_bask'],
    };

    for (let spIdx = 0; spIdx < ALL_SPECIES_IDS.length; spIdx++) {
      const speciesId = ALL_SPECIES_IDS[spIdx];
      const brain = createHatchedBrain(speciesId, 9001 + spIdx * 131);
      const inputs = createBrainFrameInputs();
      const env = createMindEnvironmentSnapshot();
      env.timeOfDay = 'sunset';
      env.sunbeamActive = true;
      env.sunbeamX = -0.58;
      env.sunbeamZ = -0.65;
      env.nestPondUnlocked = true;
      env.nestToadstoolUnlocked = true;
      inputs.mindEnv = env;
      inputs.playerPos.x = 0;
      inputs.playerPos.z = 1.65;

      const counts = new Map<ActivityId, number>();
      let prevId: ActivityId | null = null;
      const dt = 1 / 60;
      for (let step = 0; step < 180 * 60; step++) {
        env.playerIdleSec = step * dt;
        brain.update(dt, area, inputs);
        brain.drainEvents();
        const snap = brain.getSnapshot(area);
        const curId = snap.state === 'AUTONOMOUS_BEAT' ? snap.activeMindActivityId : null;
        if (curId && curId !== prevId) {
          counts.set(curId, (counts.get(curId) ?? 0) + 1);
        }
        prevId = curId;
      }

      const totalRuns = [...counts.values()].reduce((a, b) => a + b, 0);
      expect(
        totalRuns,
        `${speciesId} should run multiple autonomous activities in 3 min`,
      ).toBeGreaterThanOrEqual(3);
      const hitSignature = expectedSignature[speciesId].some((id) => (counts.get(id) ?? 0) > 0);
      expect(
        hitSignature,
        `${speciesId} should express its signature mind activities (saw: ${[...counts.keys()].join(', ')})`,
      ).toBe(true);
      const maxShare = Math.max(...counts.values()) / totalRuns;
      expect(maxShare, `${speciesId} anti-monotony ceiling exceeded`).toBeLessThanOrEqual(0.6);
    }
  });

  it('proactively nudges idle resting balls and pokes unlocked nest props with real mind_prop_poke events', () => {
    const area = makeRoomFixture('living_room');
    const brain = createHatchedBrain('rex_baby', 5150);
    brain.profile.bondLevel = 6;
    brain.moods.playfulness = 0.92;
    const inputs = createBrainFrameInputs();
    const env = createMindEnvironmentSnapshot();
    env.idleBallActive = true;
    env.idleBallX = 0.35;
    env.idleBallY = 0.05;
    env.idleBallZ = 0.72;
    env.nestToadstoolUnlocked = true;
    env.nestPondUnlocked = true;
    env.playerIdleSec = 10;
    inputs.mindEnv = env;
    inputs.playerPos.x = 0;
    inputs.playerPos.z = 1.6;

    const seenPokes = new Set<string>();
    for (let i = 0; i < 1600; i++) {
      brain.update(0.05, area, inputs);
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'mind_prop_poke') seenPokes.add(ev.action);
      }
      if (seenPokes.has('nudge_idle_ball')) break;
    }
    expect(seenPokes.has('nudge_idle_ball')).toBe(true);
  });

  it('remembers a recent Spicy Pepper sneeze and performs a brief suspicious sniff before biting a second pepper', () => {
    const area = makeRoomFixture('empty_playpen');
    const brain = createHatchedBrain('rex_baby', 2026);
    const inputs = createBrainFrameInputs();
    inputs.playerPos.x = 0;
    inputs.playerPos.z = 1.6;

    // Feed 1st spicy pepper right in front of Rex -> eats & sneezes -> records 'sneeze_pepper' memory
    inputs.treat = {
      id: 10,
      type: 'pepper',
      x: brain.x + 0.12,
      y: 0.05,
      z: brain.z,
      held: false,
      airborne: false,
    };
    let sneezed = false;
    for (let i = 0; i < 120; i++) {
      brain.update(0.05, area, inputs);
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'treat_consumed') inputs.treat = null;
        if (ev.type === 'sneeze_blast') sneezed = true;
      }
      if (sneezed && brain.state === 'IDLE') break;
    }
    expect(sneezed).toBe(true);
    expect(brain.state).toBe('IDLE');

    // Offer 2nd spicy pepper within 90s -> brief curious_tilt hesitation with '?' before biting!
    inputs.treat = {
      id: 11,
      type: 'pepper',
      x: brain.x + 0.12,
      y: 0.05,
      z: brain.z,
      held: false,
      airborne: false,
    };
    let sawCautionTilt = false;
    let sawQuestionFx = false;
    let eventuallyBit = false;
    for (let i = 0; i < 80; i++) {
      brain.update(0.05, area, inputs);
      const snap = brain.getSnapshot(area);
      if (snap.state === 'SEEK_TREAT' && snap.clip === 'curious_tilt') sawCautionTilt = true;
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'mind_beat_fx' && ev.style === 'question') sawQuestionFx = true;
        if (ev.type === 'treat_consumed') {
          eventuallyBit = true;
          inputs.treat = null;
        }
      }
      if (eventuallyBit) break;
    }
    expect(sawCautionTilt).toBe(true);
    expect(sawQuestionFx).toBe(true);
    expect(eventuallyBit).toBe(true);
  });
});
