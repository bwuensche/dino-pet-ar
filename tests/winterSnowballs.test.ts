import { describe, expect, it } from 'vitest';
import {
  getEffectiveEquippedHat,
  isWearableSeasonallyAvailable,
  isWinterSeason,
  parseWinterQueryOverride,
} from '../src/core/seasons.ts';
import {
  createInitialProfileForSpecies,
  cycleUnlockedWearable,
  getVisibleWearables,
  toggleEquipWearable,
} from '../src/core/petState.ts';
import { BASE_SNOWBALL_RADIUS, MAX_SNOWBALL_RADIUS, SnowballSim } from '../src/core/snowballs.ts';
import { createDefaultPlaypen } from '../src/core/roomGraph.ts';
import { PetBrain } from '../src/core/petBrain.ts';

describe('Winter Season Gating & Lv 1 Santa Hat', () => {
  it('activates winter season during Dec–Feb and stays inactive Mar–Nov', () => {
    expect(isWinterSeason(new Date(2026, 11, 1))).toBe(true); // Dec 1
    expect(isWinterSeason(new Date(2026, 11, 25))).toBe(true); // Dec 25
    expect(isWinterSeason(new Date(2027, 0, 15))).toBe(true); // Jan 15
    expect(isWinterSeason(new Date(2027, 1, 28))).toBe(true); // Feb 28
    expect(isWinterSeason(new Date(2027, 2, 1))).toBe(false); // Mar 1
    expect(isWinterSeason(new Date(2027, 6, 15))).toBe(false); // Jul 15
    expect(isWinterSeason(new Date(2026, 10, 30))).toBe(false); // Nov 30
  });

  it('supports URL query overrides (?winter=1 / ?winter=0 / ?season=winter / ?season=summer)', () => {
    const july = new Date(2026, 6, 15);
    const dec = new Date(2026, 11, 9);
    expect(parseWinterQueryOverride('?winter=1')).toBe(true);
    expect(parseWinterQueryOverride('?winter=0')).toBe(false);
    expect(isWinterSeason(july, '?winter=1')).toBe(true);
    expect(isWinterSeason(july, '?season=winter')).toBe(true);
    expect(isWinterSeason(dec, '?winter=0')).toBe(false);
    expect(isWinterSeason(dec, '?season=summer')).toBe(false);
  });

  it('unlocks santa_hat immediately at Lv 1 and hides it non-destructively outside winter', () => {
    const profile = createInitialProfileForSpecies('rex_baby');
    expect(profile.unlockedWearables).toContain('santa_hat');
    expect(isWearableSeasonallyAvailable('santa_hat', true)).toBe(true);
    expect(isWearableSeasonallyAvailable('santa_hat', false)).toBe(false);
    expect(getVisibleWearables(true).some((w) => w.id === 'santa_hat')).toBe(true);
    expect(getVisibleWearables(false).some((w) => w.id === 'santa_hat')).toBe(false);

    // Can equip during winter at Lv 1!
    expect(toggleEquipWearable(profile, 'santa_hat', false)).toBe(false);
    expect(toggleEquipWearable(profile, 'santa_hat', true)).toBe(true);
    expect(profile.equippedHat).toBe('santa_hat');
    expect(getEffectiveEquippedHat(profile.equippedHat, true)).toBe('santa_hat');
    // Outside winter, visually tucked away while preserving saved preference
    expect(getEffectiveEquippedHat(profile.equippedHat, false)).toBeNull();

    // Quick Ring cycle includes santa_hat in winter and omits it outside winter
    profile.equippedHat = null;
    expect(cycleUnlockedWearable(profile, false)).toBeNull();
    expect(cycleUnlockedWearable(profile, true)).toBe('santa_hat');
  });
});

describe('Winter Snowball & Mini AR Snowman Engine', () => {
  it('grows a Triceratops-pushed snowball across the floor and pops in a giant snow burst', () => {
    const sim = new SnowballSim();
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const sbId = sim.rollSnowballOnFloor(-1.2, area.floorY, 0.4, 0, 0, 'player');
    expect(sim.pushSnowballGrowing(sbId, 1, 0, 1.9)).toBe(true);

    let maxRadiusSeen = BASE_SNOWBALL_RADIUS;
    let giantPopped = false;
    for (let step = 0; step < 80; step++) {
      const evs = sim.step(0.04, area, [], { x: 0, y: 1.4, z: 2.0 });
      const active = sim.snowballs.find((s) => s.active);
      if (active) maxRadiusSeen = Math.max(maxRadiusSeen, active.radius);
      if (evs.some((e) => e.type === 'giant_pop')) {
        giantPopped = true;
        break;
      }
    }
    expect(maxRadiusSeen).toBeGreaterThan(BASE_SNOWBALL_RADIUS * 2.1);
    expect(maxRadiusSeen).toBeLessThanOrEqual(MAX_SNOWBALL_RADIUS);
    expect(giantPopped).toBe(true);
  });

  it('triggers T-Rex snout snow puff -> frosty sneeze fling back on direct snowball hit', () => {
    const sim = new SnowballSim();
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const prof = createInitialProfileForSpecies('rex_baby');
    prof.hatched = true;
    const brain = new PetBrain(prof, { x: 0, z: 0 }, area.floorY);
    brain.x = 0;
    brain.y = area.floorY;
    brain.z = 0;
    brain.state = 'IDLE';

    // Throw snowball straight toward T-Rex center
    sim.throwSnowball(0, area.floorY + 0.3, 0.85, 0, 0.4, -2.8);
    let directHit = false;
    for (let step = 0; step < 30; step++) {
      const evs = sim.step(
        0.025,
        area,
        [
          {
            speciesId: 'rex_baby',
            x: brain.x,
            y: brain.y,
            z: brain.z,
            scale: 1,
            isFlying: false,
            hatched: true,
          },
        ],
        { x: 0, y: 1.4, z: 1.8 },
      );
      for (const ev of evs) {
        if (ev.type === 'dino_direct_hit') {
          directHit = true;
          brain.onSnowballDirectHit(ev.snowballId, ev.highAirborne);
        }
      }
      if (directHit) break;
    }

    expect(directHit).toBe(true);
    expect(brain.state).toBe('SNOW_REACT');
    expect(brain.getSnapshot(area).snoutSnowVisible).toBe(true);

    // Step brain past curious tilt -> frosty sneeze with flingBack=true!
    let firedFrostSneeze = false;
    for (let i = 0; i < 40; i++) {
      brain.update(0.05, area, { x: 0, z: 1.8 });
      const bEvs = brain.drainEvents();
      if (bEvs.some((e) => e.type === 'snow_frost_sneeze' && e.flingBack)) {
        firedFrostSneeze = true;
        break;
      }
    }
    expect(firedFrostSneeze).toBe(true);
    expect(brain.getSnapshot(area).snoutSnowVisible).toBe(false);
  });

  it('triggers Triceratops horn-kebab fling back on direct snowball hit', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const prof = createInitialProfileForSpecies('trike_baby');
    prof.hatched = true;
    const brain = new PetBrain(prof, { x: 0, z: 0 }, area.floorY);
    brain.state = 'IDLE';

    brain.onSnowballDirectHit(42, false);
    expect(brain.state).toBe('SNOW_REACT');
    expect(brain.getSnapshot(area).hornSnowVisible).toBe(true);

    let flung = false;
    for (let i = 0; i < 50; i++) {
      brain.update(0.05, area, { x: 0, z: 1.8 });
      if (brain.drainEvents().some((e) => e.type === 'snow_horn_fling')) {
        flung = true;
        break;
      }
    }
    expect(flung).toBe(true);
    expect(brain.getSnapshot(area).hornSnowVisible).toBe(false);
  });

  it('stacks a 3-stage Mini AR Snowman and makes a dino charge & SMASH through it', () => {
    const sim = new SnowballSim();
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    sim.addSnowmanTier(0.4, area.floorY, 0.2, 0, 1.8, area, 1);
    expect(sim.snowman.stage).toBe(1);
    sim.addSnowmanTier(0.45, area.floorY, 0.22, 0, 1.8, area, 1);
    expect(sim.snowman.stage).toBe(2);
    sim.addSnowmanTier(0.38, area.floorY, 0.18, 0, 1.8, area, 1);
    expect(sim.snowman.stage).toBe(3);

    const prof = createInitialProfileForSpecies('rex_baby');
    prof.hatched = true;
    const brain = new PetBrain(prof, { x: -0.6, z: 0.2 }, area.floorY);
    brain.x = -0.6;
    brain.z = 0.2;
    brain.state = 'IDLE';

    let smashed = false;
    let smashReturn = false;
    for (let i = 0; i < 80; i++) {
      brain.setSnowStimuli(null, sim.getSnowmanStimulus(), null);
      brain.update(0.05, area, { x: 0, z: 1.8 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'snowman_smash_impact') {
          smashReturn = sim.smashSnowman('rex_baby');
          smashed = true;
        }
      }
      if (smashed) break;
    }
    expect(smashed).toBe(true);
    expect(smashReturn).toBe(true);
    expect(sim.snowman.smashed).toBe(true);
  });

  it('supports Mini Pterodactyl Snowball Bomber grab, overhead fly, drop & player frost splash', () => {
    const sim = new SnowballSim();
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const sbId = sim.rollSnowballOnFloor(0.1, area.floorY, 0.1, 0, 0, 'player');
    expect(sim.attachToTalons(sbId, 'ptero_mini')).toBe(true);
    sim.syncTalonCarried('ptero_mini', 0, area.floorY + 1.4, 1.5);
    expect(sim.dropFromTalons('ptero_mini', 0, 0)).toBe(true);

    let splashed = false;
    for (let i = 0; i < 60; i++) {
      const evs = sim.step(0.03, area, [], { x: 0, y: area.floorY + 1.1, z: 1.5 });
      if (evs.some((e) => e.type === 'player_splash' && e.fromBomber)) {
        splashed = true;
        break;
      }
    }
    expect(splashed).toBe(true);
  });
});
