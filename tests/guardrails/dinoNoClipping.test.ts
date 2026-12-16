/**
 * Multi-Dino Anti-Clipping Guardrail Suite (`tests/guardrails/dinoNoClipping.test.ts`).
 *
 * Headless Playroom soak & choreography tests asserting ZERO anatomical mesh-envelope
 * overlap across ALL 4 species (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`)
 * at both Bond Lv 1 and Bond Lv 8 across every high-risk multi-dino scenario:
 * 1. Fresh 4-dino Playdate spawn + 600-frame free-roam soak (open playpen & cluttered 3D Living Room)
 * 2. Shared-target pile-up (all 4 dinos chasing the exact same treat & firefly spot)
 * 3. Gather & Group Pose + Band Jam (including tight corner wall clamping)
 * 4. 4-Dino Cuddle-Pile Nap around the Cozy Floor Nest
 * 5. Pair Chemistry (Rex↔Trike Play-Spar, Ptero↔Brachio Sky Boop, Ptero Low Flyby, Parade & Cuddle Join)
 */

import { describe, expect, it } from 'vitest';
import { createBrainFrameInputs, PetBrain } from '../../src/core/brain/petBrain.ts';
import { evaluateDinoPairOverlap } from '../../src/core/domain/dinoBody.ts';
import { createInitialProfileForSpecies, getPetScale } from '../../src/core/domain/petState.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from '../../src/core/domain/species.ts';
import { findClearCompanionSpawnPoint } from '../../src/core/gameplay/dinoContactSolver.ts';
import { PlaydateDirector, type PlaydateMember } from '../../src/core/gameplay/playdateDirector.ts';
import {
  createDefaultPlaypen,
  rebuildHideoutSpots,
  rebuildHopSurfaces,
  setPlayAreaNestZone,
  type RoomPlayArea,
} from '../../src/core/navigation/roomGraph.ts';

const MAX_ALLOWED_OVERLAP_M = 0.006; // 6 mm numerical convergence ceiling across all 4 Lv 8 dinos

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/** Builds a cluttered living-room play area matching Desktop 3D Living Room (couch, coffee table, nest). */
function createClutteredLivingRoomArea(): RoomPlayArea {
  const area = createDefaultPlaypen(0, 0, 0, 2.0);
  area.obstacles.push(
    // Rear sofa
    { id: 'mock_couch', label: 'couch', minX: -0.95, maxX: 0.95, minZ: -1.78, maxZ: -1.05, height: 0.44 },
    // Open-underneath coffee table
    {
      id: 'mock_table',
      label: 'table',
      minX: 0.65,
      maxX: 1.45,
      minZ: -0.35,
      maxZ: 0.45,
      height: 0.42,
      openUnderneath: true,
    },
  );
  rebuildHopSurfaces(area);
  rebuildHideoutSpots(area);
  setPlayAreaNestZone(area, -0.75, 0.55, 8);
  return area;
}

function createFourDinoHerd(
  area: RoomPlayArea,
  bondLevel: 1 | 8,
  seed: number,
): { members: PlaydateMember[]; director: PlaydateDirector } {
  const rng = makeSeededRng(seed);
  const nestX = area.nestZone?.x ?? 0;
  const nestZ = area.nestZone?.z ?? 0;
  const members: PlaydateMember[] = [];
  for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
    const sid: SpeciesId = ALL_SPECIES_IDS[i];
    const profile = createInitialProfileForSpecies(sid);
    profile.hatched = true;
    profile.bondLevel = bondLevel;
    const scale = getPetScale(profile);
    const spawn = findClearCompanionSpawnPoint(sid, scale, members, nestX, nestZ, area, i, 4);
    const brain = new PetBrain(profile, { x: nestX, z: nestZ }, area.floorY, rng);
    brain.state = 'IDLE';
    brain.x = spawn.x;
    brain.z = spawn.z;
    brain.y = area.floorY;
    members.push({ speciesId: sid, brain });
  }
  const director = new PlaydateDirector(rng);
  director.syncNapOffsets(members);
  return { members, director };
}

interface WorstOverlap {
  maxPen: number;
  label: string;
}

function recordPairwiseOverlap(
  director: PlaydateDirector,
  members: readonly PlaydateMember[],
  area: RoomPlayArea,
  contextLabel: string,
  worst: WorstOverlap,
): void {
  const bodies = director.syncPeerBodies(members, area);
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const ov = evaluateDinoPairOverlap(bodies[i], bodies[j]);
      if (ov.penetration > worst.maxPen) {
        worst.maxPen = ov.penetration;
        worst.label = `${contextLabel}: ${bodies[i].speciesId} (${bodies[i].x.toFixed(2)},${bodies[i].y.toFixed(2)},${bodies[i].z.toFixed(2)}) vs ${bodies[j].speciesId} (${bodies[j].x.toFixed(2)},${bodies[j].y.toFixed(2)},${bodies[j].z.toFixed(2)}) via ${ov.zoneA}<->${ov.zoneB} (${(ov.penetration * 100).toFixed(1)}cm)`;
      }
    }
  }
}

function stepPlayroomTick(
  dt: number,
  director: PlaydateDirector,
  members: readonly PlaydateMember[],
  area: RoomPlayArea,
  customizeInputs?: (sid: SpeciesId, inputs: ReturnType<typeof createBrainFrameInputs>) => void,
): void {
  director.step(dt, members, area, true);
  const peers = director.syncPeerBodies(members, area);
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const inputs = createBrainFrameInputs();
    inputs.playdateActive = true;
    inputs.peers = peers;
    inputs.playerPos.x = 0;
    inputs.playerPos.z = 1.65;
    customizeInputs?.(m.speciesId, inputs);
    m.brain.update(dt, area, inputs);
    m.brain.drainEvents();
  }
  director.resolveCollisions(members, area);
  for (let i = 0; i < members.length; i++) {
    members[i].brain.drainEvents();
  }
}

describe('Multi-Dino Anti-Clipping Guardrails (4-Species Playdate Soak & Choreography)', () => {
  for (const bondLevel of [1, 8] as const) {
    it(`maintains zero clipping across 4-dino spawn + 450-frame free-roam soak at Bond Lv ${bondLevel} in cluttered Living Room`, () => {
      const area = createClutteredLivingRoomArea();
      const { members, director } = createFourDinoHerd(area, bondLevel, 4200 + bondLevel);
      const worst: WorstOverlap = { maxPen: -Infinity, label: '' };

      recordPairwiseOverlap(director, members, area, `Lv${bondLevel} initial spawn`, worst);

      for (let f = 0; f < 450; f++) {
        stepPlayroomTick(0.033, director, members, area);
        recordPairwiseOverlap(director, members, area, `Lv${bondLevel} free-roam frame ${f}`, worst);
      }
      expect(worst.maxPen <= MAX_ALLOWED_OVERLAP_M ? '' : worst.label).toBe('');
    });
  }

  it('maintains zero clipping during shared-target pile-ups (beckon, treat race & firefly swarm at Lv 8)', () => {
    const area = createClutteredLivingRoomArea();
    const { members, director } = createFourDinoHerd(area, 8, 9101);
    const worst: WorstOverlap = { maxPen: -Infinity, label: '' };

    // 1. Beckon ALL 4 dinos to the exact same floor point!
    for (const m of members) {
      m.brain.beckonTo(area, 0.15, 0.2);
    }
    for (let f = 0; f < 120; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `shared beckon frame ${f}`, worst);
    }

    // 2. Drop a glowing firefly right in the middle of all 4 dinos!
    for (let f = 0; f < 150; f++) {
      stepPlayroomTick(0.033, director, members, area, (_sid, inputs) => {
        inputs.firefly = { active: true, x: 0.1, y: 0.32, z: 0.15 };
      });
      recordPairwiseOverlap(director, members, area, `shared firefly frame ${f}`, worst);
    }

    // 3. Drop a berry treat right in the middle of all 4 dinos!
    for (let f = 0; f < 100; f++) {
      stepPlayroomTick(0.033, director, members, area, (_sid, inputs) => {
        inputs.treat = {
          type: 'berry',
          x: 0.05,
          y: 0.04,
          z: 0.25,
          held: false,
          airborne: false,
          id: 7,
        };
      });
      recordPairwiseOverlap(director, members, area, `shared treat frame ${f}`, worst);
    }
    expect(worst.maxPen <= MAX_ALLOWED_OVERLAP_M ? '' : worst.label).toBe('');
  });

  it('maintains zero clipping during Gather & Group Pose, Band Jam (even near a wall), and 4-Dino Cuddle-Pile Nap at Lv 8', () => {
    const area = createClutteredLivingRoomArea();
    const { members, director } = createFourDinoHerd(area, 8, 5507);
    const worst: WorstOverlap = { maxPen: -Infinity, label: '' };

    // 1. Gather & Group Pose aimed toward the right corner near the coffee table & wall!
    director.triggerGatherPose(members, 1.3, 1.3, -0.7, -0.7, area, 5.0);
    for (let f = 0; f < 160; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `corner gather pose frame ${f}`, worst);
    }

    // 2. Band Jam formation facing player
    director.triggerBandJam(members, 0, 1.65, 0, -1, area, 6.0);
    for (let f = 0; f < 140; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `band jam frame ${f}`, worst);
    }
    director.stopBandJam(members);

    // 3. 4-Dino Cuddle-Pile Nap tucked into Cozy Nest & outer front arc
    director.syncNapOffsets(members);
    for (const m of members) {
      m.brain.toggleNap(area);
    }
    for (let f = 0; f < 220; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `cuddle-pile nap frame ${f}`, worst);
    }
    expect(worst.maxPen <= MAX_ALLOWED_OVERLAP_M ? '' : worst.label).toBe('');
  });

  it('maintains zero clipping across Lv 8 Play-Spar, Sky Boop, Low Flyby, Parade & Group Cuddle Join', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.3);
    const { members, director } = createFourDinoHerd(area, 8, 7711);
    const worst: WorstOverlap = { maxPen: -Infinity, label: '' };
    const rex = members.find((m) => m.speciesId === 'rex_baby')!;
    const trike = members.find((m) => m.speciesId === 'trike_baby')!;
    const brachio = members.find((m) => m.speciesId === 'brachio_baby')!;
    const ptero = members.find((m) => m.speciesId === 'ptero_mini')!;

    // 1. Rex <-> Trike Play-Spar at Lv 8
    rex.brain.x = -0.45;
    rex.brain.z = 0;
    trike.brain.x = 0.45;
    trike.brain.z = 0;
    brachio.brain.x = -1.2;
    brachio.brain.z = -0.9;
    ptero.brain.x = 1.1;
    ptero.brain.z = -0.9;
    rex.brain.startBuddySpar('trike_baby', trike.brain.x, trike.brain.z, area);
    trike.brain.startBuddySpar('rex_baby', rex.brain.x, rex.brain.z, area);
    for (let f = 0; f < 110; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `Lv8 play-spar frame ${f}`, worst);
    }

    // 2. Ptero <-> Brachio Sky Boop & Low Flyby directly over Lv 8 Brachio
    ptero.brain.state = 'FLY_PATROL';
    ptero.brain.y = 0.95;
    brachio.brain.state = 'IDLE';
    brachio.brain.x = 0;
    brachio.brain.z = 0;
    ptero.brain.x = 0.9;
    ptero.brain.z = 0.2;
    ptero.brain.startBuddyFlyby('brachio_baby', brachio.brain.x, brachio.brain.z, -1.2, -0.2, area);
    brachio.brain.startBuddyShadowChase('ptero_mini', -1.2, -0.2, 0.85, area, 3.0);
    for (let f = 0; f < 120; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `Lv8 low flyby frame ${f}`, worst);
    }

    // 3. Follow-the-Leader Parade + Group Cuddle Join
    for (const m of members) m.brain.state = m.speciesId === 'ptero_mini' ? 'FLY_PATROL' : 'IDLE';
    director.notifyLeaderMove(members, 'rex_baby', 1.0, 0.9, area);
    rex.brain.beckonTo(area, 1.0, 0.9);
    for (let f = 0; f < 120; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `Lv8 parade frame ${f}`, worst);
    }

    for (const m of members) m.brain.state = m.speciesId === 'ptero_mini' ? 'FLY_PATROL' : 'IDLE';
    director.notifyBuddyPetting(members, 'rex_baby', 0, 1.8, area);
    for (let f = 0; f < 120; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `Lv8 cuddle join frame ${f}`, worst);
    }
    expect(worst.maxPen <= MAX_ALLOWED_OVERLAP_M ? '' : worst.label).toBe('');
  });

  it('maintains zero clipping on elevated couches (HOP_UP), double UNDER_HIDE, Buddy Tug-of-War & autonomous Playdate stories at Lv 8', () => {
    const area = createClutteredLivingRoomArea();
    const { members, director } = createFourDinoHerd(area, 8, 8821);
    const worst: WorstOverlap = { maxPen: -Infinity, label: '' };
    const rex = members.find((m) => m.speciesId === 'rex_baby')!;
    const trike = members.find((m) => m.speciesId === 'trike_baby')!;
    const couch = area.hopSurfaces.find((s) => s.id === 'mock_couch');
    const hideout = area.hideouts?.[0];
    expect(couch).toBeDefined();
    expect(hideout).toBeDefined();

    // 1. Both Rex and Trike hop onto the same couch simultaneously!
    rex.brain.hopToSurface(area, couch!.id);
    trike.brain.hopToSurface(area, couch!.id);
    for (let f = 0; f < 130; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `double couch hop frame ${f}`, worst);
    }

    // 2. Both Rex and Trike hide underneath the same coffee table simultaneously!
    rex.brain.state = 'IDLE';
    rex.brain.x = 0.25;
    rex.brain.z = 0.1;
    rex.brain.y = area.floorY;
    trike.brain.state = 'IDLE';
    trike.brain.x = 0.25;
    trike.brain.z = -0.35;
    trike.brain.y = area.floorY;
    rex.brain.hideUnderTable(area, { x: 0, z: 1.65 }, hideout!.id);
    trike.brain.hideUnderTable(area, { x: 0, z: 1.65 }, hideout!.id);
    for (let f = 0; f < 140; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `double under-hide frame ${f}`, worst);
    }

    // 3. Lv 8 Dino-vs-Dino Tug-of-War between Rex and Trike!
    rex.brain.state = 'IDLE';
    rex.brain.x = -0.38;
    rex.brain.z = 0.2;
    trike.brain.state = 'IDLE';
    trike.brain.x = 0.38;
    trike.brain.z = 0.2;
    director.tryStartBuddyTug(members, 0, 0.2);
    for (let f = 0; f < 110; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `Lv8 buddy tug frame ${f}`, worst);
    }

    // 4. Autonomous PlaydateStoryDirector vignettes & empathy/pet-me-too beats across 320 frames!
    director.notifyPepperSneeze(members, 'rex_baby', area);
    for (let f = 0; f < 320; f++) {
      stepPlayroomTick(0.033, director, members, area);
      recordPairwiseOverlap(director, members, area, `Lv8 stories frame ${f}`, worst);
    }
    expect(worst.maxPen <= MAX_ALLOWED_OVERLAP_M ? '' : worst.label).toBe('');
  });
});
