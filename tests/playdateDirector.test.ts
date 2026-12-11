import { describe, expect, it } from 'vitest';
import { PetBrain } from '../src/core/petBrain.ts';
import {
  canActivatePlaydate,
  computeCuddleNapOffset,
  computeGroupPoseSlots,
  getActiveCompanionIds,
  getFavoriteTreatForSpecies,
  PlaydateDirector,
} from '../src/core/playdateDirector.ts';
import { createDefaultPlaypen, NEST_RADIUS_UPGRADED } from '../src/core/roomGraph.ts';
import { createInitialRoster } from '../src/core/saveStore.ts';

describe('PlaydateDirector (Multi-Dino Room Party & Chemistry)', () => {
  it('activates Playdate Mode only when 2+ species are hatched and active species is hatched', () => {
    const roster = createInitialRoster('rex_baby');
    roster.displayMode = 'all';
    expect(canActivatePlaydate(roster)).toBe(false);
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby']);

    roster.profiles.rex_baby.hatched = true;
    expect(canActivatePlaydate(roster)).toBe(false);
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby']);

    roster.profiles.trike_baby.hatched = true;
    expect(canActivatePlaydate(roster)).toBe(true);
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby', 'trike_baby']);

    // Selecting unhatched Pterodactyl switches back to just its egg until hatched!
    roster.activeSpeciesId = 'ptero_mini';
    expect(getActiveCompanionIds(roster)).toEqual(['ptero_mini']);

    // Once hatched, all 3 roam together!
    roster.profiles.ptero_mini.hatched = true;
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby', 'ptero_mini', 'trike_baby']);
  });

  it('gently separates overlapping ground dinos and triggers BUDDY_GREET when close', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: 0, z: 0 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.15, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    // Step past initial greet cooldown and verify separation + greeting!
    let greeted = false;
    for (let i = 0; i < 160; i++) {
      const ev = director.step(0.05, members, area);
      if (ev?.type === 'buddy_greet') greeted = true;
    }

    expect(Math.hypot(trike.x - rex.x, trike.z - rex.z)).toBeGreaterThan(0.32);
    expect(greeted).toBe(true);
    expect(
      rex.getSnapshot(area).state === 'BUDDY_GREET' || trike.getSnapshot(area).state === 'BUDDY_GREET',
    ).toBe(true);
  });

  it('arbitrates Fetch Ball cleanly and runs staggered 3-dino Group Chorus dances', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.6, z: 0 }, 0, () => 0.5);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0, z: -0.4 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.7, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    ptero.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    // Ball tossed near Trike -> Trike claims the fetch!
    expect(director.pickBallChaser(members, 0.9, 0.1, 'rex_baby')).toBe('trike_baby');

    // Group Chorus triggers staggered happy_dance across all 3 companions
    const joined = director.triggerGroupChorus(members, 'happy_dance', 'rex_baby');
    expect(joined).toBe(3);
    expect(rex.state).toBe('TRICK');
    expect(rex.getActiveClip()).toBe('happy_dance');

    // Step 0.4s so staggered buddies join the chorus!
    for (let i = 0; i < 10; i++) {
      ptero.update(0.05, area, { x: 0, z: 1.5 });
      trike.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(ptero.state).toBe('TRICK');
    expect(trike.state).toBe('TRICK');

    // Distinct cuddle-pile nap offsets for 3 dinos
    const off0 = computeCuddleNapOffset(0, 3);
    const off1 = computeCuddleNapOffset(1, 3);
    expect(Math.hypot(off1.x - off0.x, off1.z - off0.z)).toBeGreaterThan(0.35);
  });

  it('triggers T-Rex <-> Triceratops Play-Spar Duel and emits buddy_spar_boop safely', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    // Place T-Rex and Triceratops cleanly in Play-Spar range (1.10m apart)
    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.55, z: 0 }, 0, () => 0.3);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.55, z: 0 }, 0, () => 0.3);
    rex.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.3);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    let sparStarted = false;
    let boopEmitted = false;
    for (let i = 0; i < 180; i++) {
      const ev = director.step(0.05, members, area);
      if (ev?.type === 'buddy_spar') {
        sparStarted = true;
        break;
      }
    }
    expect(sparStarted).toBe(true);

    // Run the 3-phase Play-Spar duel through the dash & boop!
    for (let i = 0; i < 60; i++) {
      director.step(0.05, members, area);
      rex.update(0.05, area, { x: 0, z: 1.8 });
      trike.update(0.05, area, { x: 0, z: 1.8 });
      for (const e of [...rex.drainEvents(), ...trike.drainEvents()]) {
        if (e.type === 'buddy_spar_boop') boopEmitted = true;
      }
      if (boopEmitted) break;
    }

    expect(boopEmitted).toBe(true);
    // Mesh-safe separation maintained even at peak boop!
    expect(Math.hypot(trike.x - rex.x, trike.z - rex.z)).toBeGreaterThan(0.42);
  });

  it('triggers Mini Pterodactyl Low Flyby & ground dino shadow chase', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    const roster = createInitialRoster('ptero_mini');
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.rex_baby.hatched = true;

    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: -0.8, z: -0.2 }, 0, () => 0.4);
    const rex = new PetBrain(roster.profiles.rex_baby, { x: 0.2, z: -0.2 }, 0, () => 0.4);
    ptero.state = 'IDLE';
    rex.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.4);
    const members = [
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'rex_baby' as const, brain: rex },
    ];

    let flybyStarted = false;
    for (let i = 0; i < 220; i++) {
      const ev = director.step(0.05, members, area);
      if (ev?.type === 'buddy_flyby') {
        flybyStarted = true;
        break;
      }
    }

    expect(flybyStarted).toBe(true);
    const pteroState = ptero.getSnapshot(area).state;
    expect(pteroState === 'TAKEOFF' || pteroState === 'BUDDY_FLYBY').toBe(true);
    expect(rex.getSnapshot(area).state).toBe('BUDDY_PLAY');
    expect(rex.getSnapshot(area).lookAtWorldPoint).not.toBeNull();
  });

  it('runs Melon Bowling Cheer Squad, Follow-the-Leader Parade, Contagious Yawn & Pepper Sneeze chain', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.7, z: 0 }, 0, () => 0.5);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0.1, z: -0.5 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.7, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    ptero.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    // 1. Melon Bowling Cheer Squad + Strike celebration
    expect(director.notifyMelonBowlingStart(members, 'trike_baby', 0.9, 0.2)).toBe(1);
    expect(rex.state).toBe('BUDDY_CHEER');
    expect(director.notifyMelonStrike(members, 'trike_baby')).toBeGreaterThanOrEqual(1);

    // 2. Follow-the-Leader Parade
    rex.state = 'IDLE';
    ptero.state = 'IDLE';
    trike.state = 'IDLE';
    expect(director.notifyLeaderMove(members, 'rex_baby', 0.8, 0.8, area)).toBe(2);
    expect(trike.getSnapshot(area).state).toBe('BUDDY_PARADE');
    const pteroParadeState = ptero.getSnapshot(area).state;
    expect(pteroParadeState === 'TAKEOFF' || pteroParadeState === 'BUDDY_PARADE').toBe(true);

    // 3. Spicy Pepper Sneeze Chain Reaction
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    expect(director.notifyPepperSneeze(members, 'rex_baby')).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 12; i++) {
      trike.update(0.05, area, { x: 0, z: 1.8 });
    }
    expect(trike.state).toBe('TRICK');
    expect(trike.getActiveClip()).toBe('shy_peek');

    // 4. Contagious Yawn -> Cuddle-Pile Nap (and anti-loop cooldown!)
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    expect(director.notifyContagiousYawn(members, 'rex_baby', true)).toBeGreaterThanOrEqual(1);
    // Non-nap yawn is throttled by yawnChainCooldown so buddies never loop endlessly
    expect(director.notifyContagiousYawn(members, 'trike_baby', false)).toBe(0);
    for (let i = 0; i < 40; i++) {
      trike.update(0.05, area, { x: 0, z: 1.8 });
    }
    const trikeNapState = trike.getSnapshot(area).state;
    expect(trikeNapState === 'TRICK' || trikeNapState === 'WANDER' || trikeNapState === 'SLEEPING').toBe(
      true,
    );
  });

  it('triggers Buddy High-Five, Picnic favorites, and Gather & Group Pose tiered formation', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.35, z: 0 }, 0, () => 0.5);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0.0, z: -0.6 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.35, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    ptero.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    // Favorite Picnic treats per species
    expect(getFavoriteTreatForSpecies('rex_baby')).toBe('berry');
    expect(getFavoriteTreatForSpecies('ptero_mini')).toBe('fish');
    expect(getFavoriteTreatForSpecies('trike_baby')).toBe('fern');
    expect(getFavoriteTreatForSpecies('brachio_baby')).toBe('leaf_branch');

    // Buddy High-Five between nearby ground dinos!
    const hf = director.triggerCopycatTricks(members, 'trick_highfive', 'rex_baby');
    expect(hf.buddyHighFive).toBe(true);
    expect(hf.joined).toBe(3);

    let hfConnected = false;
    for (let i = 0; i < 20; i++) {
      rex.update(0.05, area, { x: 0, z: 1.8 });
      trike.update(0.05, area, { x: 0, z: 1.8 });
      for (const e of [...rex.drainEvents(), ...trike.drainEvents()]) {
        if (e.type === 'buddy_highfive_connect') hfConnected = true;
      }
    }
    expect(hfConnected).toBe(true);

    // Gather & Group Pose tiered semicircle formation!
    const slots = computeGroupPoseSlots(members, 0, 1.5, 0, -1, area);
    expect(slots).toHaveLength(3);
    const pteroSlot = slots.find((s) => s.speciesId === 'ptero_mini')!;
    const rexSlot = slots.find((s) => s.speciesId === 'rex_baby')!;
    const trikeSlot = slots.find((s) => s.speciesId === 'trike_baby')!;
    expect(pteroSlot.y).toBeGreaterThan(area.floorY + 0.5);
    expect(Math.hypot(trikeSlot.x - rexSlot.x, trikeSlot.z - rexSlot.z)).toBeGreaterThan(0.5);

    director.triggerGatherPose(members, 0, 1.5, 0, -1, area, 6.0);
    expect(director.isGatherPoseActive(members)).toBe(true);
    let waveFired = false;
    for (let i = 0; i < 120; i++) {
      rex.update(0.05, area, { x: 0, z: 1.5 });
      ptero.update(0.05, area, { x: 0, z: 1.5 });
      trike.update(0.05, area, { x: 0, z: 1.5 });
      const ev = director.step(0.05, members, area);
      if (ev?.type === 'gather_pose_wave') {
        waveFired = true;
        break;
      }
    }
    expect(director.isGatherPoseReady(members)).toBe(true);
    expect(waveFired).toBe(true);

    // 4-dino Gather & Group Pose places tall brachio_baby cleanly in the center-back slot
    roster.profiles.brachio_baby.hatched = true;
    const brachio = new PetBrain(roster.profiles.brachio_baby, { x: 0.1, z: -0.5 }, 0, () => 0.5);
    brachio.state = 'IDLE';
    const fourMembers = [...members, { speciesId: 'brachio_baby' as const, brain: brachio }];
    const fourSlots = computeGroupPoseSlots(fourMembers, 0, 1.5, 0, -1, area);
    expect(fourSlots).toHaveLength(4);
    const brachioSlot = fourSlots.find((s) => s.speciesId === 'brachio_baby')!;
    const rex4Slot = fourSlots.find((s) => s.speciesId === 'rex_baby')!;
    expect(brachioSlot.z).toBeLessThan(rex4Slot.z);
  });

  it('places Playdate cuddle-pile sleepers cleanly inside center bowl (slot 0) and along a clear outer front arc (slots 1..3)', () => {
    for (const total of [2, 3, 4]) {
      const slots = Array.from({ length: total }, (_, idx) => computeCuddleNapOffset(idx, total));
      // Slot 0 always curls up in the center leaf bed
      expect(slots[0]).toEqual({ x: 0, z: 0 });
      for (let i = 1; i < total; i++) {
        // Outer buddies sit completely clear of the Lv 2–8 nest rim, pond, nook & back vine arch
        expect(Math.hypot(slots[i].x, slots[i].z)).toBeGreaterThan(NEST_RADIUS_UPGRADED + 0.1);
        expect(slots[i].z).toBeGreaterThan(0.3);
        for (let j = i + 1; j < total; j++) {
          expect(Math.hypot(slots[j].x - slots[i].x, slots[j].z - slots[i].z)).toBeGreaterThan(0.48);
        }
      }
    }
  });
});
