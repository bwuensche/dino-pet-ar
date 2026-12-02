import { describe, expect, it } from 'vitest';
import { PetBrain } from '../src/core/petBrain.ts';
import {
  canActivatePlaydate,
  computeCuddleNapOffset,
  getActiveCompanionIds,
  PlaydateDirector,
} from '../src/core/playdateDirector.ts';
import { createDefaultPlaypen } from '../src/core/roomGraph.ts';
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
});
