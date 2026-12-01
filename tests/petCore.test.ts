import { describe, expect, it } from 'vitest';
import {
  addBondXp,
  createInitialProfile,
  cycleUnlockedWearable,
  getPetScale,
  toggleEquipWearable,
} from '../src/core/petState.ts';
import {
  buildBlockedGridFromPoints,
  clampToPlayArea,
  createDefaultPlaypen,
  findFloorPath,
  isPointWalkable,
  rebuildHopSurfaces,
  sampleWanderPoint,
} from '../src/core/roomGraph.ts';
import { PetBrain } from '../src/core/petBrain.ts';
import { clearPetProfile, loadPetProfile, savePetProfile, type StorageLike } from '../src/core/saveStore.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

function makeHatchedIdleBrain() {
  const profile = createInitialProfile();
  profile.hatched = true;
  const area = createDefaultPlaypen(0, 0, 0, 2.0);
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);
  for (let i = 0; i < 25; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
  brain.drainEvents();
  return { brain, area };
}

describe('AR Dino Pet pure-TS core (M1 + M2)', () => {
  it('hatches after 4 taps and transitions smoothly to IDLE', () => {
    const profile = createInitialProfile();
    const area = createDefaultPlaypen(0, 0, 0, 1.8);
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);

    expect(brain.state).toBe('EGG_IDLE');
    expect(brain.tapEgg()).toBe(false);
    expect(brain.tapEgg()).toBe(false);
    expect(brain.tapEgg()).toBe(false);
    expect(brain.tapEgg()).toBe(true);

    expect(brain.state).toBe('EGG_HATCHING');
    expect(brain.profile.hatched).toBe(true);
    expect(brain.getActiveClip()).toBe('hatch_pop');

    const events = brain.drainEvents();
    expect(events.some((e) => e.type === 'egg_hatch')).toBe(true);

    for (let i = 0; i < 40; i++) {
      brain.update(0.05, area, { x: 0, z: 1.2 });
    }
    expect(brain.state).toBe('IDLE');
  });

  it('scales up smoothly with bond levels and unlocks tricks & wearables', () => {
    const profile = createInitialProfile();
    expect(getPetScale(profile)).toBeCloseTo(0.8);

    const res2 = addBondXp(profile, 110);
    expect(res2.leveledUp).toBe(true);
    expect(res2.newLevel).toBe(2);
    expect(profile.unlockedTricks).toContain('trick_rawr');
    expect(profile.unlockedWearables).toContain('cozy_scarf');
    expect(getPetScale(profile)).toBeCloseTo(0.9);

    addBondXp(profile, 900);
    expect(profile.bondLevel).toBe(5);
    expect(getPetScale(profile)).toBeCloseTo(1.125);
    expect(profile.unlockedWearables).toContain('golden_crown');
  });

  it('clamps walkable waypoints around furniture obstacles', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    area.obstacles.push({
      id: 'couch',
      minX: -1.0,
      maxX: 1.0,
      minZ: -1.9,
      maxZ: -1.1,
      height: 0.45,
    });

    expect(isPointWalkable(area, 0, -1.5)).toBe(false);
    const clamped = clampToPlayArea(area, 0, -1.5);
    expect(isPointWalkable(area, clamped.x, clamped.z)).toBe(true);

    for (let i = 0; i < 15; i++) {
      const pt = sampleWanderPoint(area, 0, 0);
      expect(isPointWalkable(area, pt.x, pt.z)).toBe(true);
    }
  });

  it('responds to beckonTo by running to target and doing a happy hop', () => {
    const { brain, area } = makeHatchedIdleBrain();
    brain.beckonTo(area, 1.3, 0.0);
    expect(brain.state).toBe('APPROACH_PLAYER');
    expect(brain.getActiveClip()).toBe('run');

    for (let i = 0; i < 120; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.state === 'HAPPY_HOP') break;
    }
    expect(brain.state).toBe('HAPPY_HOP');
    expect(Math.hypot(brain.x - 1.3, brain.z)).toBeLessThan(0.2);
  });

  it('reacts to head petting with pet_purr and belly tickling with tickle_squirm', () => {
    const { brain, area } = makeHatchedIdleBrain();

    brain.applyPetting('head', 0.05);
    expect(brain.state).toBe('PETTED');
    expect(brain.getActiveClip()).toBe('pet_purr');
    expect(brain.drainEvents().some((e) => e.type === 'pet_purr')).toBe(true);

    brain.applyPetting('belly', 0.05);
    expect(brain.state).toBe('TICKLED');
    expect(brain.getActiveClip()).toBe('tickle_squirm');
    expect(brain.drainEvents().some((e) => e.type === 'tickle_giggle')).toBe(true);

    // Stops squirming after hold timer expires
    for (let i = 0; i < 20; i++) brain.update(0.05, area, { x: 0, z: 1.4 });
    expect(brain.state).toBe('IDLE');
  });

  it('chases a Spicy Volcano Pepper, chomps it, and triggers sneeze_puff + sneeze_blast', () => {
    const { brain, area } = makeHatchedIdleBrain();
    brain.setTreatStimulus({ type: 'pepper', x: 0.6, y: 0.05, z: 0.2, held: false });
    expect(brain.state).toBe('SEEK_TREAT');

    let consumed = false;
    let sneezed = false;
    for (let i = 0; i < 120; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'treat_consumed' && ev.treat === 'pepper') consumed = true;
        if (ev.type === 'sneeze_blast') sneezed = true;
      }
      if (sneezed) break;
    }
    expect(consumed).toBe(true);
    expect(sneezed).toBe(true);
    expect(brain.getActiveClip()).toBe('sneeze_puff');
  });

  it('chases a thrown fetch ball, carries it back, and drops it near the player', () => {
    const { brain, area } = makeHatchedIdleBrain();
    brain.setBallStimulus({ active: true, carried: false, x: -0.9, y: 0.05, z: -0.4 });
    expect(brain.state).toBe('FETCH_CHASE');

    let pickedUp = false;
    let dropped = false;
    for (let i = 0; i < 180; i++) {
      brain.update(0.05, area, { x: 0, z: 1.4 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'ball_pickup') {
          pickedUp = true;
          brain.setBallStimulus({ active: true, carried: true, x: brain.x, y: 0.2, z: brain.z });
        }
        if (ev.type === 'ball_drop') {
          dropped = true;
          brain.setBallStimulus(null);
        }
      }
      if (dropped) break;
    }
    expect(pickedUp).toBe(true);
    expect(dropped).toBe(true);
    expect(brain.state).toBe('HAPPY_HOP');

    // Regression guard: dropped ball resting nearby must NOT immediately re-trigger FETCH_CHASE or farm XP
    const xpAfterDrop = brain.profile.bondXp;
    for (let i = 0; i < 10; i++) {
      brain.setBallStimulus({ active: true, carried: false, x: brain.x, y: 0.05, z: brain.z });
      brain.update(0.05, area, { x: 0, z: 1.4 });
    }
    expect(brain.profile.bondXp).toBe(xpAfterDrop);
    expect(brain.state).toBe('HAPPY_HOP');
  });

  it('stalks a floating firefly with butt-wiggle crouch and pounces on it', () => {
    const { brain, area } = makeHatchedIdleBrain();
    brain.setFireflyStimulus({ active: true, x: 0.35, y: 0.14, z: 0.25 });
    expect(brain.state).toBe('FIREFLY_STALK');
    expect(brain.getActiveClip()).toBe('stalk_crouch');

    let pounced = false;
    for (let i = 0; i < 50; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.drainEvents().some((e) => e.type === 'firefly_pounce')) {
        pounced = true;
        break;
      }
    }
    expect(pounced).toBe(true);
    expect(brain.state).toBe('FIREFLY_POUNCE');
    expect(brain.getActiveClip()).toBe('pounce');
  });

  it('routes cleanly around a central furniture obstacle using 2D Grid A*', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    area.obstacles.push({
      id: 'coffee_table',
      label: 'table',
      minX: -0.45,
      maxX: 0.45,
      minZ: -0.35,
      maxZ: 0.35,
      height: 0.45,
    });

    const path = findFloorPath(area, 0, 1.2, 0, -1.2);
    expect(path.length).toBeGreaterThan(1);
    for (const wp of path) {
      expect(isPointWalkable(area, wp.x, wp.z)).toBe(true);
    }
    const end = path[path.length - 1];
    expect(Math.hypot(end.x - 0, end.z - -1.2)).toBeLessThan(0.2);
  });

  it('hops up onto a sofa HopSurface along a parabolic arc and hops back down to chase a floor ball', () => {
    const { brain, area } = makeHatchedIdleBrain();
    area.obstacles.push({
      id: 'mock_sofa',
      label: 'couch',
      minX: -1.0,
      maxX: 1.0,
      minZ: -1.9,
      maxZ: -1.2,
      height: 0.44,
    });
    rebuildHopSurfaces(area);
    expect(area.hopSurfaces.length).toBe(1);

    const started = brain.hopToSurface(area, 'mock_sofa', { x: 0, z: -1.55 });
    expect(started).toBe(true);
    expect(brain.state).toBe('HOP_APPROACH');

    let sawJumpUp = false;
    let peakY = 0;
    for (let i = 0; i < 160; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.state === 'HOP_UP') {
        sawJumpUp = true;
        peakY = Math.max(peakY, brain.y);
      }
      if (brain.currentSurfaceId === 'mock_sofa') break;
    }

    expect(sawJumpUp).toBe(true);
    expect(peakY).toBeGreaterThan(0.5); // Parabolic arc clears sofa top (0.44m)!
    expect(brain.currentSurfaceId).toBe('mock_sofa');
    expect(brain.y).toBeCloseTo(0.44, 2);

    // Toss a fetch ball on the floor -> dino hops cleanly back down to chase it!
    brain.setBallStimulus({ active: true, carried: false, x: 0.6, y: 0.05, z: 0.6 });
    let sawJumpDown = false;
    for (let i = 0; i < 140; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.state === 'HOP_DOWN') sawJumpDown = true;
      if (sawJumpDown && brain.currentSurfaceId === null) break;
    }
    expect(sawJumpDown).toBe(true);
    expect(brain.currentSurfaceId).toBeNull();
    expect(brain.y).toBeCloseTo(0, 2);
  });

  it('gates tricks and wearables by Bond Level, supports independent hat/neck slots, and performs tricks', () => {
    const { brain, area } = makeHatchedIdleBrain();

    // Locked at Bond Level 1
    expect(brain.performTrick('trick_rawr')).toBe(false);
    expect(toggleEquipWearable(brain.profile, 'cozy_scarf')).toBe(false);

    // Level up to Bond Level 5 -> unlocks all 3 tricks and all 4 wearables
    addBondXp(brain.profile, 900);
    expect(brain.profile.bondLevel).toBe(5);
    expect(brain.performTrick('trick_rawr')).toBe(true);
    expect(brain.state).toBe('TRICK');
    expect(brain.getActiveClip()).toBe('trick_rawr');
    expect(brain.drainEvents().some((e) => e.type === 'trick_start' && e.trick === 'trick_rawr')).toBe(true);

    // Finishes trick cleanly back to IDLE
    for (let i = 0; i < 35; i++) brain.update(0.05, area, { x: 0, z: 1.4 });
    expect(brain.state).toBe('IDLE');

    // Hat and neck wearables equip independently
    expect(toggleEquipWearable(brain.profile, 'explorer_hat')).toBe(true);
    expect(toggleEquipWearable(brain.profile, 'cozy_scarf')).toBe(true);
    expect(brain.profile.equippedHat).toBe('explorer_hat');
    expect(brain.profile.equippedNeck).toBe('cozy_scarf');

    // Toggling same hat removes it while keeping scarf on
    expect(toggleEquipWearable(brain.profile, 'explorer_hat')).toBe(true);
    expect(brain.profile.equippedHat).toBeNull();
    expect(brain.profile.equippedNeck).toBe('cozy_scarf');

    // Quick-ring cycle helper advances cleanly
    expect(cycleUnlockedWearable(brain.profile)).toBe('explorer_hat');
    expect(brain.profile.equippedHat).toBe('explorer_hat');
  });

  it('greets returning players joyfully and triggers cozy autonomous nap when sleepy', () => {
    const profile = createInitialProfile(new Date(Date.now() - 60 * 60 * 1000).toISOString());
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0);
    const events = brain.drainEvents();
    expect(events.some((e) => e.type === 'welcome_back')).toBe(true);

    // Finish greeting hop
    for (let i = 0; i < 25; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    expect(brain.state).toBe('IDLE');

    // High sleepiness gently triggers cozy autonomous nap at nest (never punishing!)
    brain.moods.sleepiness = 0.92;
    for (let i = 0; i < 40; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    expect(brain.state).toBe('SLEEPING');
    expect(brain.getActiveClip()).toBe('sleep_loop');
  });

  it('supports new expressive animations (curious_tilt, yawn_stretch, shy_peek, happy_dance) and bumps clipNonce', () => {
    const { brain, area } = makeHatchedIdleBrain();

    // Baseline expressive animations are available immediately at Bond Lv 1
    const n0 = brain.getSnapshot(area).clipNonce;
    expect(brain.performTrick('curious_tilt')).toBe(true);
    expect(brain.getActiveClip()).toBe('curious_tilt');
    const n1 = brain.getSnapshot(area).clipNonce;
    expect(n1).toBeGreaterThan(n0);

    // Triggering same clip again bumps clipNonce so one-shot animations replay cleanly
    expect(brain.performTrick('curious_tilt')).toBe(true);
    expect(brain.getSnapshot(area).clipNonce).toBeGreaterThan(n1);

    expect(brain.performTrick('shy_peek')).toBe(true);
    expect(brain.getActiveClip()).toBe('shy_peek');

    expect(brain.performTrick('yawn_stretch')).toBe(true);
    expect(brain.getActiveClip()).toBe('yawn_stretch');

    // Happy Dance unlocks at Bond Lv 2
    addBondXp(brain.profile, 110);
    expect(brain.performTrick('happy_dance')).toBe(true);
    expect(brain.getActiveClip()).toBe('happy_dance');
  });

  it('waits politely looking up at a held biscuit at chest height and only eats when lowered to mouth', () => {
    const { brain, area } = makeHatchedIdleBrain();

    // User grabs a biscuit from the Quick Ring at chest height (y = 1.05m) right next to the dino!
    brain.setTreatStimulus({ type: 'biscuit', x: 0.18, y: 1.05, z: 0.15, held: true });
    expect(brain.state).toBe('SEEK_TREAT');

    // Run for 1.5 seconds while held high: dino must NOT eat it telekinetically and must wait politely in 'idle'
    for (let i = 0; i < 30; i++) {
      brain.setTreatStimulus({ type: 'biscuit', x: 0.18, y: 1.05, z: 0.15, held: true });
      brain.update(0.05, area, { x: 0, z: 1.4 });
    }
    expect(brain.state).toBe('SEEK_TREAT');
    expect(brain.getActiveClip()).toBe('idle');
    const snapHigh = brain.getSnapshot(area);
    expect(snapHigh.lookAtWorldPoint?.y).toBeCloseTo(1.05, 2);
    expect(brain.drainEvents().some((e) => e.type === 'treat_consumed')).toBe(false);

    // User now lowers hand right to the dino's mouth (y = 0.22m): dino eats it happily out of hand!
    brain.setTreatStimulus({ type: 'biscuit', x: 0.18, y: 0.22, z: 0.15, held: true });
    brain.update(0.05, area, { x: 0, z: 1.4 });
    expect(brain.state).toBe('EATING');
    expect(brain.drainEvents().some((e) => e.type === 'treat_consumed' && e.treat === 'biscuit')).toBe(true);
  });

  it('avoids Quest 3 global-mesh BlockedGrid obstacles, never crosses full walls, and replans mid-walk', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);

    // 1. Simulate a Quest 3 `global mesh` chair/ottoman barrier in the center of the room
    const pts: number[] = [];
    for (let x = -0.6; x <= 0.6; x += 0.08) {
      pts.push(x, 0.0);
    }
    area.blockedGrid = buildBlockedGridFromPoints(area, pts, 0.12, 0.20);
    expect(area.blockedGrid).not.toBeNull();
    expect(isPointWalkable(area, 0, 0)).toBe(false);

    const detour = findFloorPath(area, 0, 1.1, 0, -1.1);
    expect(detour.length).toBeGreaterThan(1);
    for (const wp of detour) {
      expect(isPointWalkable(area, wp.x, wp.z)).toBe(true);
    }

    // 2. Full room-width wall: unreachable goal must stop cleanly in front of wall (NEVER walk through!)
    const fullWall: number[] = [];
    for (let x = -2.0; x <= 2.0; x += 0.08) {
      fullWall.push(x, 0.0);
    }
    const walledArea = createDefaultPlaypen(0, 0, 0, 2.0);
    walledArea.blockedGrid = buildBlockedGridFromPoints(walledArea, fullWall, 0.12, 0.20);
    const blockedPath = findFloorPath(walledArea, 0, 1.0, 0, -1.0);
    for (const wp of blockedPath) {
      expect(wp.z).toBeGreaterThan(0.05);
      expect(isPointWalkable(walledArea, wp.x, wp.z)).toBe(true);
    }

    // 3. Dynamic mid-walk obstacle discovery: dino starts walking straight, then chair appears in its path!
    const dynArea = createDefaultPlaypen(0, 0, 0, 2.0);
    const profile = createInitialProfile();
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 1.0 }, 0, () => 0.5);
    for (let i = 0; i < 25; i++) brain.update(0.05, dynArea, { x: 0, z: 1.5 });
    brain.beckonTo(dynArea, 0, -1.0);

    // After a few steps, Quest room mesh reveals a center table/chair right ahead at z = 0
    for (let i = 0; i < 5; i++) brain.update(0.05, dynArea, { x: 0, z: 1.5 });
    dynArea.blockedGrid = buildBlockedGridFromPoints(dynArea, pts, 0.12, 0.20);

    for (let i = 0; i < 160; i++) {
      brain.update(0.05, dynArea, { x: 0, z: 1.5 });
      expect(isPointWalkable(dynArea, brain.x, brain.z)).toBe(true);
      if (brain.state === 'HAPPY_HOP') break;
    }
    expect(brain.z).toBeLessThan(-0.7);
  });

  it('persists and resets pet profile cleanly via SaveStore', () => {
    const storage = createMemoryStorage();
    const initial = loadPetProfile(storage);
    expect(initial.hatched).toBe(false);

    initial.hatched = true;
    addBondXp(initial, 120);
    savePetProfile(storage, initial);

    const reloaded = loadPetProfile(storage);
    expect(reloaded.hatched).toBe(true);
    expect(reloaded.bondLevel).toBe(2);

    clearPetProfile(storage);
    expect(loadPetProfile(storage).hatched).toBe(false);
  });
});
