import { describe, expect, it } from 'vitest';
import {
  addBondXp,
  BOND_XP_THRESHOLDS,
  getBondProgress,
  KEEPSAKE_STEP_XP,
} from '../../../src/core/domain/bondProgression.ts';
import {
  createInitialProfile,
  createInitialProfileForSpecies,
  getPetScale,
  getThoughtBubbleForStampPillar,
  scoreMoodWithUrgency,
  SPECIES_THOUGHT_BUBBLES,
} from '../../../src/core/domain/petState.ts';
import {
  cycleUnlockedWearable,
  toggleEquipWearable,
  type WearableId,
} from '../../../src/core/domain/wearables.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig } from '../../../src/core/domain/species.ts';
import {
  buildBlockedGridFromMask,
  clampToPlayArea,
  createDefaultPlaypen,
  findFloorPath,
  getOverheadClearanceY,
  isPointWalkable,
  rebuildHopSurfaces,
  sampleWanderPoint,
} from '../../../src/core/navigation/roomGraph.ts';
import {
  computeUnderFurnitureCrouch,
  getTreatEatingSpec,
  PetBrain,
  SLOW_CHEW_ANIM_SCALE,
  SURPRISE_EMOTE_CATALOG,
  SURPRISE_EMOTE_TIMING,
  type DinoClipName,
} from '../../../src/core/brain/petBrain.ts';
import {
  clearPlayerProfiles,
  createInitialPlayerProfiles,
  getActivePlayerProfile,
  loadPlayerProfiles,
  SAVE_STORAGE_KEY,
  savePlayerProfiles,
  type StorageLike,
} from '../../../src/core/persistence/saveStore.ts';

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

function buildBarrierGrid(area: ReturnType<typeof createDefaultPlaypen>, pointsXZ: number[]) {
  const cellSize = 0.12;
  const originX = area.centerX - area.halfWidth;
  const originZ = area.centerZ - area.halfDepth;
  const cols = Math.ceil((area.halfWidth * 2) / cellSize);
  const rows = Math.ceil((area.halfDepth * 2) / cellSize);
  const mask = new Uint8Array(cols * rows);
  for (let i = 0; i + 1 < pointsXZ.length; i += 2) {
    const c = Math.floor((pointsXZ[i] - originX) / cellSize);
    const r = Math.floor((pointsXZ[i + 1] - originZ) / cellSize);
    if (c >= 0 && c < cols && r >= 0 && r < rows) mask[r * cols + c] = 1;
  }
  return buildBlockedGridFromMask(originX, originZ, cols, rows, cellSize, mask, 0.2);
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

    const res2 = addBondXp(profile, BOND_XP_THRESHOLDS[2]);
    expect(res2.leveledUp).toBe(true);
    expect(res2.newLevel).toBe(2);
    expect(profile.unlockedTricks).toContain('trick_rawr');
    expect(profile.unlockedWearables).toContain('cozy_scarf');
    expect(getPetScale(profile)).toBeCloseTo(0.9);

    addBondXp(profile, BOND_XP_THRESHOLDS[5]);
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

    // Level up to Bond Level 5 -> unlocks all tricks and all 4 wearables
    addBondXp(brain.profile, BOND_XP_THRESHOLDS[5]);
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
    addBondXp(brain.profile, BOND_XP_THRESHOLDS[2]);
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
    area.blockedGrid = buildBarrierGrid(area, pts);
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
    walledArea.blockedGrid = buildBarrierGrid(walledArea, fullWall);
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
    dynArea.blockedGrid = buildBarrierGrid(dynArea, pts);

    for (let i = 0; i < 160; i++) {
      brain.update(0.05, dynArea, { x: 0, z: 1.5 });
      expect(isPointWalkable(dynArea, brain.x, brain.z)).toBe(true);
      if (brain.state === 'HAPPY_HOP') break;
    }
    expect(brain.z).toBeLessThan(-0.7);
  });

  it('persists and resets pet profile cleanly via SaveStore', () => {
    const storage = createMemoryStorage();
    const state = loadPlayerProfiles(storage);
    const active = getActivePlayerProfile(state);
    const initial = active.roster.profiles[active.roster.activeSpeciesId];
    expect(initial.hatched).toBe(false);

    initial.hatched = true;
    addBondXp(initial, BOND_XP_THRESHOLDS[2] + 10);
    savePlayerProfiles(storage, state);

    const reloadedActive = getActivePlayerProfile(loadPlayerProfiles(storage));
    const reloaded = reloadedActive.roster.profiles[reloadedActive.roster.activeSpeciesId];
    expect(reloaded.hatched).toBe(true);
    expect(reloaded.bondLevel).toBe(2);

    clearPlayerProfiles(storage);
    const resetActive = getActivePlayerProfile(loadPlayerProfiles(storage));
    expect(resetActive.roster.profiles[resetActive.roster.activeSpeciesId].hatched).toBe(false);

    // Unified thought bubble table & urgent mood tie-break scoring
    for (const sid of ALL_SPECIES_IDS) {
      expect(getThoughtBubbleForStampPillar('FEED', sid)).toBe(SPECIES_THOUGHT_BUBBLES[sid].feed);
      expect(getThoughtBubbleForStampPillar('PLAY', sid)).toBe(SPECIES_THOUGHT_BUBBLES[sid].stampPlay);
    }
    expect(
      scoreMoodWithUrgency(
        { curiosity: 0.72, playfulness: 0.65, hunger: 0.7, sleepiness: 0.15, affection: 0.55 },
        'hungry',
      ),
    ).toBeCloseTo(0.78, 5);
    expect(
      scoreMoodWithUrgency(
        { curiosity: 0.72, playfulness: 0.65, hunger: 0.25, sleepiness: 0.7, affection: 0.55 },
        'sleepy',
      ),
    ).toBeCloseTo(0.79, 5);
  });

  it('migrates legacy v1 saves and preserves independent per-species profiles in the roster', () => {
    const storage = createMemoryStorage();
    const legacyRex = createInitialProfile();
    legacyRex.hatched = true;
    addBondXp(legacyRex, BOND_XP_THRESHOLDS[2] + 10);
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, profile: legacyRex }));

    const migratedState = loadPlayerProfiles(storage);
    const migrated = getActivePlayerProfile(migratedState).roster;
    expect(migrated.activeSpeciesId).toBe('rex_baby');
    expect(migrated.profiles.rex_baby.hatched).toBe(true);
    expect(migrated.profiles.rex_baby.bondLevel).toBe(2);
    expect(migrated.profiles.ptero_mini.hatched).toBe(false);
    expect(migrated.profiles.ptero_mini.speciesId).toBe('ptero_mini');

    // Switch active species to ptero_mini and hatch it without affecting rex_baby!
    migrated.activeSpeciesId = 'ptero_mini';
    migrated.profiles.ptero_mini.hatched = true;
    addBondXp(migrated.profiles.ptero_mini, BOND_XP_THRESHOLDS[3] + 20);
    savePlayerProfiles(storage, migratedState);

    const reloaded = getActivePlayerProfile(loadPlayerProfiles(storage)).roster;
    expect(reloaded.activeSpeciesId).toBe('ptero_mini');
    expect(reloaded.profiles.ptero_mini.bondLevel).toBe(3);
    expect(reloaded.profiles.rex_baby.bondLevel).toBe(2);
    expect(getSpeciesConfig('ptero_mini').locomotionMode).toBe('flying');
    expect(getSpeciesConfig('ptero_mini').canPerchOnHand).toBe(true);
    expect(getPetScale(reloaded.profiles.ptero_mini)).toBeCloseTo(1.0);
  });

  it('lets the Mini Pterodactyl take off into 3D room flight, land on an offered hand, accept petting while perched, and launch on flick', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();
    expect(brain.state).toBe('IDLE');

    // 1. Command takeoff into 3D flight
    expect(brain.commandTakeoff(area)).toBe(true);
    expect(brain.state).toBe('TAKEOFF');
    expect(brain.getActiveClip()).toBe('takeoff');

    let sawFlying = false;
    let sawWingFlap = false;
    for (let i = 0; i < 40; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.state === 'FLY_PATROL') sawFlying = true;
      if (brain.drainEvents().some((e) => e.type === 'wing_flap')) sawWingFlap = true;
    }
    expect(sawFlying).toBe(true);
    expect(sawWingFlap).toBe(true);
    expect(brain.y).toBeGreaterThan(0.5);

    // 2. Offer an open steady hand at (0.2, 1.05, 0.6): pterodactyl swoops in and perches on the hand!
    const offerHand = (x: number, y: number, z: number, velY = 0, speed = 0) => {
      brain.setHandPerchStimulus({
        offered: true,
        x,
        y,
        z,
        facingYaw: 0,
        handSpeed: speed,
        handVelY: velY,
      });
    };

    let landedOnHand = false;
    for (let i = 0; i < 120; i++) {
      offerHand(0.2, 1.05, 0.6);
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.drainEvents().some((e) => e.type === 'hand_perch_land')) landedOnHand = true;
      if (brain.state === 'HAND_PERCHED') break;
    }
    expect(landedOnHand).toBe(true);
    expect(brain.state).toBe('HAND_PERCHED');
    expect(brain.perchedOnHand).toBe(true);
    expect(brain.getActiveClip()).toBe('hand_perch');
    expect(brain.y).toBeCloseTo(1.05, 2);

    // 3. Moving hand gently carries the perched pterodactyl along, and petting returns to HAND_PERCHED!
    brain.applyPetting('head', 0.05);
    expect(brain.state).toBe('PETTED');
    for (let i = 0; i < 20; i++) {
      offerHand(0.32, 1.12, 0.65);
      brain.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(brain.state).toBe('HAND_PERCHED');
    expect(brain.x).toBeCloseTo(0.32, 1);
    expect(brain.y).toBeCloseTo(1.12, 1);

    // 4. Upward falconry launch flick triggers takeoff right off the hand!
    offerHand(0.32, 1.24, 0.65, 1.1, 1.3);
    brain.update(0.05, area, { x: 0, z: 1.5 });
    expect(brain.perchedOnHand).toBe(false);
    expect(brain.state).toBe('TAKEOFF');
    expect(brain.drainEvents().some((e) => e.type === 'hand_perch_takeoff')).toBe(true);
  });

  it('performs predictive 3D mid-air fish catch with Mini Pterodactyl and banks into a celebratory glide', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const brain = new PetBrain(profile, { x: -0.6, z: -0.4 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    const startXp = brain.profile.bondXp;
    // Simulate a shimmering fish arcing through the air with floaty gravity (-4.0 m/s²)
    let fx = 0.2;
    let fy = 0.85;
    let fz = 0.5;
    let fvx = -0.25;
    let fvy = 2.4;
    let fvz = -0.35;

    let sawIntercept = false;
    let sawLungeSnap = false;
    let caughtMidAir = false;
    let consumedFish = false;

    for (let i = 0; i < 80; i++) {
      const dt = 0.04;
      fvy += -4.0 * dt;
      fx += fvx * dt;
      fy = Math.max(0.05, fy + fvy * dt);
      fz += fvz * dt;
      const airborne = fy > 0.12;
      brain.setTreatStimulus({
        type: 'fish',
        x: fx,
        y: fy,
        z: fz,
        held: false,
        airborne,
        vx: fvx,
        vy: fvy,
        vz: fvz,
      });
      if (brain.state === 'AIR_FISH_INTERCEPT') {
        sawIntercept = true;
        if (brain.getActiveClip() === 'fish_lunge_snap') sawLungeSnap = true;
      }
      brain.update(dt, area, { x: 0, z: 1.5 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'air_fish_catch') caughtMidAir = true;
        if (ev.type === 'treat_consumed' && ev.treat === 'fish') consumedFish = true;
      }
      if (caughtMidAir) break;
    }

    expect(sawIntercept).toBe(true);
    expect(sawLungeSnap).toBe(true);
    expect(caughtMidAir).toBe(true);
    expect(consumedFish).toBe(true);
    // Immediately enters celebratory mid-air fish gulp & victory pull-out (`fish_gulp_soar`)!
    expect(brain.state).toBe('AIR_FISH_CELEBRATE');
    expect(brain.getActiveClip()).toBe('fish_gulp_soar');
    expect(brain.profile.bondXp).toBeGreaterThan(startXp);

    // Advance through AIR_FISH_CELEBRATE -> emits `fish_gulp_toss` and settles cleanly into `FLY_PATROL` (`fly_glide`)!
    brain.setTreatStimulus(null);
    let sawGulpToss = false;
    for (let i = 0; i < 45; i++) {
      brain.update(0.04, area, { x: 0, z: 1.5 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'fish_gulp_toss') sawGulpToss = true;
      }
      if (brain.state === 'FLY_PATROL') break;
    }
    expect(sawGulpToss).toBe(true);
    expect(brain.state).toBe('FLY_PATROL');
    expect(brain.getActiveClip()).toBe('fly_glide');
  });

  it('adapts ptero_mini fish-catch maneuvers situationally: falcon dive stoop + barrel roll from high altitude vs spring takeoff from ground', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);

    // 1. High-altitude dive stoop: ptero cruising high above a lower tossed fish -> enters `fish_dive_stoop`, emits dive whoosh, catches, and executes victory barrel roll!
    const highProfile = createInitialProfileForSpecies('ptero_mini');
    highProfile.hatched = true;
    const diveBrain = new PetBrain(highProfile, { x: -0.9, z: -0.8 }, 0, () => 0.5);
    for (let i = 0; i < 20; i++) diveBrain.update(0.05, area, { x: 0, z: 1.5 });
    diveBrain.commandTakeoff(area);
    for (let i = 0; i < 20; i++) diveBrain.update(0.05, area, { x: 0, z: 1.5 });
    diveBrain.x = -0.9;
    diveBrain.y = 1.55;
    diveBrain.z = -0.8;
    diveBrain.drainEvents();

    let sawDiveStoopClip = false;
    let sawDiveWhoosh = false;
    let catchStyle: string | undefined;
    let sawVictoryRoll = false;
    let fx = 0.2;
    let fy = 0.45;
    let fz = 0.25;
    let fvy = 1.5;
    for (let i = 0; i < 120; i++) {
      const dt = 0.03;
      if (!catchStyle) {
        fvy += -4.0 * dt;
        fy = Math.max(0.05, fy + fvy * dt);
        diveBrain.setTreatStimulus({
          type: 'fish',
          x: fx,
          y: fy,
          z: fz,
          held: false,
          airborne: fy > 0.12,
          vx: 0,
          vy: fvy,
          vz: -0.35,
        });
        fz += -0.35 * dt;
      } else {
        diveBrain.setTreatStimulus(null);
      }
      diveBrain.update(dt, area, { x: 0, z: 1.5 });
      if (diveBrain.getActiveClip() === 'fish_dive_stoop') sawDiveStoopClip = true;
      for (const ev of diveBrain.drainEvents()) {
        if (ev.type === 'fish_dive_whoosh') sawDiveWhoosh = true;
        if (ev.type === 'air_fish_catch') catchStyle = ev.style;
        if (ev.type === 'thermal_barrel_roll') sawVictoryRoll = true;
      }
      if (sawVictoryRoll) break;
    }
    expect(sawDiveStoopClip).toBe(true);
    expect(sawDiveWhoosh).toBe(true);
    expect(catchStyle).toBe('dive_stoop');
    expect(sawVictoryRoll).toBe(true);

    // 2. Ground spring-leap: ptero resting on floor launches with `takeoff` surge before banking into `fish_lunge_snap`!
    const groundProfile = createInitialProfileForSpecies('ptero_mini');
    groundProfile.hatched = true;
    const leapBrain = new PetBrain(groundProfile, { x: 0, z: 0 }, 0, () => 0.5);
    leapBrain.y = 0;
    leapBrain.drainEvents();
    leapBrain.setTreatStimulus({
      type: 'fish',
      x: 0.3,
      y: 0.72,
      z: -0.4,
      held: false,
      airborne: true,
      vx: 0,
      vy: 0.8,
      vz: -0.2,
    });
    expect(leapBrain.state).toBe('AIR_FISH_INTERCEPT');
    expect(leapBrain.getActiveClip()).toBe('takeoff');
    expect(leapBrain.getSnapshot(area).fishCatchAnimScale).toBeGreaterThan(1.2);
  });

  it('soars upward in a Thermal Updraft with locked glide wings and executes a celebratory 360° barrel roll', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const brain = new PetBrain(profile, { x: 0.3, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    const thermal = { active: true, x: 0, z: 0, baseY: 0.1, topY: 1.95, radius: 0.56 };
    brain.setThermalStimulus(thermal);

    let sawSoar = false;
    let sawGlideClip = false;
    let sawBarrelRoll = false;
    let maxY = 0;

    for (let i = 0; i < 140; i++) {
      brain.setThermalStimulus(thermal);
      brain.update(0.05, area, { x: 0, z: 1.5 });
      maxY = Math.max(maxY, brain.y);
      if (brain.state === 'THERMAL_SOAR') {
        sawSoar = true;
        if (brain.getActiveClip() === 'fly_glide') sawGlideClip = true;
      }
      if (brain.drainEvents().some((e) => e.type === 'thermal_barrel_roll')) {
        sawBarrelRoll = true;
      }
    }

    expect(sawSoar).toBe(true);
    expect(sawGlideClip).toBe(true);
    expect(maxY).toBeGreaterThan(1.65);
    expect(sawBarrelRoll).toBe(true);

    // Thermal dissipates -> smoothly transitions back to cruise flight
    brain.setThermalStimulus(null);
    brain.update(0.05, area, { x: 0, z: 1.5 });
    expect(brain.state).toBe('FLY_PATROL');
  });

  it('answers Falconry Clap Recall with a shriek and supports Left<->Right Two-Hand Shuttling without ping-pong', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const brain = new PetBrain(profile, { x: -1.1, z: -1.2 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    // 1. Clap recall emits shriek and launches urgent swoop toward player
    expect(brain.triggerClapRecall(area, { x: 0, z: 1.4 }, 1.5)).toBe(true);
    expect(brain.drainEvents().some((e) => e.type === 'clap_recall_shriek')).toBe(true);

    let sawClapRecall = false;
    for (let i = 0; i < 35; i++) {
      brain.update(0.05, area, { x: 0, z: 1.4 });
      if (brain.state === 'CLAP_RECALL') sawClapRecall = true;
    }
    expect(sawClapRecall).toBe(true);

    // 2. Offer Right Hand -> swoops straight out of CLAP_RECALL and perches on Right Hand!
    const rightOffer = {
      side: 'right' as const,
      offered: true,
      x: 0.38,
      y: 0.92,
      z: 0.5,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    };
    const leftOffer = {
      side: 'left' as const,
      offered: true,
      x: -0.42,
      y: 0.92,
      z: 0.5,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    };

    for (let i = 0; i < 120; i++) {
      brain.setHandPerchOffers(null, rightOffer);
      brain.update(0.05, area, { x: 0, z: 1.4 });
      if (brain.state === 'HAND_PERCHED') break;
    }
    expect(brain.state).toBe('HAND_PERCHED');
    expect(brain.perchedHandSide).toBe('right');
    brain.drainEvents();

    // Let shuttle cooldown settle on Right Hand
    for (let i = 0; i < 20; i++) {
      brain.setHandPerchOffers(null, rightOffer);
      brain.update(0.05, area, { x: 0, z: 1.4 });
    }

    // 3. Hold out Left Hand 0.80m away -> Mini Pterodactyl shuttles across and lands on Left Hand!
    let sawShuttleLand = false;
    for (let i = 0; i < 120; i++) {
      brain.setHandPerchOffers(leftOffer, rightOffer);
      brain.update(0.05, area, { x: 0, z: 1.4 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'hand_shuttle_land' && ev.side === 'left') sawShuttleLand = true;
      }
      if (sawShuttleLand) break;
    }
    expect(sawShuttleLand).toBe(true);
    expect(brain.state).toBe('HAND_PERCHED');
    expect(brain.perchedHandSide).toBe('left');

    // 4. Keeping both hands up after landing must NOT ping-pong back to Right Hand until Right Hand is lowered & re-offered!
    for (let i = 0; i < 30; i++) {
      brain.setHandPerchOffers(leftOffer, rightOffer);
      brain.update(0.05, area, { x: 0, z: 1.4 });
    }
    expect(brain.state).toBe('HAND_PERCHED');
    expect(brain.perchedHandSide).toBe('left');
  });

  it('threads through a 3-ring floating Sky Hoop course in chained combos', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const brain = new PetBrain(profile, { x: 0, z: 0.4 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    const hoops = [
      { id: 1, x: -0.75, y: 1.1, z: -0.25, nx: 0.5, ny: 0, nz: 0.866, radius: 0.34, passed: false },
      { id: 2, x: 0.0, y: 1.32, z: -0.65, nx: 0, ny: 0, nz: 1, radius: 0.34, passed: false },
      { id: 3, x: 0.75, y: 1.1, z: -0.25, nx: -0.5, ny: 0, nz: 0.866, radius: 0.34, passed: false },
    ];

    const passedIds: number[] = [];
    let maxCombo = 0;
    let sawStoopThread = false;
    let sawBarrelRoll = false;

    for (let i = 0; i < 240; i++) {
      brain.setHoopStimuli(hoops);
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.state === 'HOOP_RUN' && brain.getActiveClip() === 'fish_dive_stoop') sawStoopThread = true;
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'hoop_pass') {
          passedIds.push(ev.hoopId);
          maxCombo = Math.max(maxCombo, ev.combo);
          const h = hoops.find((x) => x.id === ev.hoopId);
          if (h) h.passed = true;
        }
        if (ev.type === 'thermal_barrel_roll') sawBarrelRoll = true;
      }
      if (passedIds.length === 3) break;
    }

    expect(passedIds).toEqual([1, 2, 3]);
    expect(maxCombo).toBe(3);
    expect(sawStoopThread).toBe(true);
    expect(sawBarrelRoll).toBe(true);
    expect(brain.state).toBe('FLY_PATROL');
  });

  it('swoops down to snatch a glinting Amber Gem in its talons and delivers it right to an offered palm', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    let amber = { active: true, carriedByTalons: false, heldByUser: false, x: 0.85, y: 0.05, z: -0.65 };
    const rightOffer = {
      side: 'right' as const,
      offered: true,
      x: 0.35,
      y: 0.95,
      z: 0.48,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    };

    let pickedUp = false;
    let deliveredToHand = false;

    for (let i = 0; i < 180; i++) {
      brain.setTreasureStimulus(amber);
      if (pickedUp) {
        brain.setHandPerchOffers(null, rightOffer);
      }
      brain.update(0.05, area, { x: 0, z: 1.5 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'treasure_pickup') {
          pickedUp = true;
          amber = { ...amber, carriedByTalons: true, x: brain.x, y: brain.y, z: brain.z };
        }
        if (ev.type === 'treasure_deliver') {
          deliveredToHand = ev.toHand;
          amber = { ...amber, active: false, carriedByTalons: false };
        }
      }
      if (deliveredToHand) break;
    }

    expect(pickedUp).toBe(true);
    expect(deliveredToHand).toBe(true);
    expect(brain.carryingTreasure).toBe(false);
    expect(brain.state).toBe('APPROACH_HAND_PERCH');
  });

  it('enters Wing-Stretch & Crest-Display Grooming while perched on hand and returns cleanly to HAND_PERCHED', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    const rightOffer = {
      side: 'right' as const,
      offered: true,
      x: 0.35,
      y: 0.95,
      z: 0.48,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    };
    for (let i = 0; i < 120; i++) {
      brain.setHandPerchOffers(null, rightOffer);
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.state === 'HAND_PERCHED') break;
    }
    expect(brain.state).toBe('HAND_PERCHED');
    brain.drainEvents();

    // Stroke behind cranial crest while perched on hand!
    brain.applyPetting('crest', 0.05);
    expect(brain.state).toBe('GROOMING_PREEN');
    expect(brain.perchedOnHand).toBe(true);
    expect(brain.getSnapshot(area).groomZone).toBe('crest');
    expect(brain.drainEvents().some((e) => e.type === 'groom_preen' && e.zone === 'crest')).toBe(true);

    // Stroke wing shoulder -> switches groomZone to 'wing' while remaining perched!
    brain.applyPetting('wing', 0.05);
    expect(brain.getSnapshot(area).groomZone).toBe('wing');

    // Releases cleanly back to HAND_PERCHED once petting stops!
    for (let i = 0; i < 25; i++) {
      brain.setHandPerchOffers(null, rightOffer);
      brain.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(brain.state).toBe('HAND_PERCHED');
    expect(brain.perchedOnHand).toBe(true);
    expect(brain.getSnapshot(area).groomZone).toBeNull();
  });

  it('roosts on high-altitude shelves (> 0.72m) and clings to vertical walls/windows with wing-wrist claws', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 1.95);
    area.highRoosts.push({
      id: 'wall_shelf',
      label: 'wall shelf',
      x: 0.0,
      y: 1.5,
      z: -2.01,
      minX: -0.64,
      maxX: 0.64,
      minZ: -2.14,
      maxZ: -1.9,
    });
    area.wallClings.push({
      id: 'window_frame',
      label: 'window frame',
      x: -2.12,
      y: 1.46,
      z: -0.35,
      nx: 1,
      nz: 0,
    });

    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    // 1. Command high-altitude roosting on the 1.50m wall shelf!
    expect(brain.commandHighRoost(area, 'wall_shelf')).toBe(true);
    let landedOnRoost = false;
    for (let i = 0; i < 160; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.drainEvents().some((e) => e.type === 'high_roost_land' && e.label === 'wall shelf')) {
        landedOnRoost = true;
      }
      if (brain.state === 'HIGH_ROOSTED') break;
    }
    expect(landedOnRoost).toBe(true);
    expect(brain.state).toBe('HIGH_ROOSTED');
    expect(brain.y).toBeCloseTo(1.5, 2);
    expect(brain.getSnapshot(area).roostLabel).toBe('wall shelf');
    expect(brain.getSnapshot(area).lookAtPlayer).toBe(true);

    // 2. Command Wing-Claw Wall Clinging on the vertical window frame!
    expect(brain.commandWallCling(area)).toBe(true);
    let grabbedWall = false;
    for (let i = 0; i < 180; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.drainEvents().some((e) => e.type === 'wall_cling_grab' && e.label === 'window frame')) {
        grabbedWall = true;
      }
      if (brain.state === 'WALL_CLINGING') break;
    }
    expect(grabbedWall).toBe(true);
    expect(brain.state).toBe('WALL_CLINGING');
    const clingSnap = brain.getSnapshot(area);
    expect(clingSnap.isWallClinging).toBe(true);
    expect(clingSnap.wallNormalX).toBe(1);
    expect(clingSnap.roostLabel).toBe('window frame');
    expect(clingSnap.lookAtPlayer).toBe(true);
    expect(brain.x).toBeCloseTo(-2.03, 1);

    // 3. After clinging briefly, pushes off gracefully back into FLY_PATROL!
    let releasedWall = false;
    for (let i = 0; i < 180; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.drainEvents().some((e) => e.type === 'wall_cling_release')) {
        releasedWall = true;
        break;
      }
    }
    expect(releasedWall).toBe(true);
    expect(brain.state).toBe('FLY_PATROL');
  });

  it('never becomes invisible (NaN / out-of-bounds pose) even if XR hand/room stimuli briefly deliver NaN or Infinity', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 1.95);
    const brain = new PetBrain(profile, { x: 0, z: -1.15 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    // 1. Land on hand, then feed a corrupted NaN XR hand pose (simulating transient Quest tracking glitch)
    const goodHand = {
      side: 'right' as const,
      offered: true,
      x: 0.2,
      y: 1.0,
      z: 0.4,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    };
    for (let i = 0; i < 120; i++) {
      brain.setHandPerchOffers(null, goodHand);
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.state === 'HAND_PERCHED') break;
    }
    expect(brain.state).toBe('HAND_PERCHED');

    brain.setHandPerchOffers(null, {
      ...goodHand,
      x: Number.NaN,
      y: Number.POSITIVE_INFINITY,
      z: Number.NaN,
    });
    brain.update(0.05, area, { x: 0, z: 1.5 });

    // 2. Also feed a corrupted NaN area (simulating empty Quest 3 XRMesh boundingBox: +Inf + -Inf = NaN)
    const badArea = { ...area, centerX: Number.NaN, halfWidth: Number.NaN, floorY: Number.POSITIVE_INFINITY };
    brain.update(0.05, badArea, { x: 0, z: 1.5 });

    // 3. Recover cleanly on normal frames — snapshot must remain 100% finite and inside the room!
    brain.setHandPerchOffers(null, null);
    brain.update(0.05, area, { x: 0, z: 1.5 });
    const snap = brain.getSnapshot(area);
    expect(Number.isFinite(snap.x)).toBe(true);
    expect(Number.isFinite(snap.y)).toBe(true);
    expect(Number.isFinite(snap.z)).toBe(true);
    expect(Number.isFinite(snap.yaw)).toBe(true);
    expect(Number.isFinite(snap.pitch)).toBe(true);
    expect(Number.isFinite(snap.roll)).toBe(true);
    expect(Math.hypot(snap.x - area.centerX, snap.z - area.centerZ)).toBeLessThan(4.0);
  });

  it('never downgrades existing saves when XP thresholds increase and lifts XP to the saved level floor', () => {
    const storage = createMemoryStorage();
    // Simulate an older save from the previous XP curve (Lv 4 at 520 XP, Lv 5 at 860 XP)
    const oldSave = {
      schemaVersion: 2,
      roster: {
        activeSpeciesId: 'rex_baby',
        displayMode: 'single',
        profiles: {
          rex_baby: {
            ...createInitialProfileForSpecies('rex_baby'),
            hatched: true,
            bondLevel: 4,
            bondXp: 520,
          },
          ptero_mini: {
            ...createInitialProfileForSpecies('ptero_mini'),
            hatched: true,
            bondLevel: 5,
            bondXp: 860,
          },
        },
      },
    };
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(oldSave));

    const loaded = getActivePlayerProfile(loadPlayerProfiles(storage)).roster;
    expect(loaded.profiles.rex_baby.bondLevel).toBe(4);
    expect(loaded.profiles.rex_baby.bondXp).toBe(BOND_XP_THRESHOLDS[4]);
    expect(loaded.profiles.rex_baby.unlockedTricks).toContain('trick_highfive');
    expect(loaded.profiles.rex_baby.unlockedWearables).toContain('bow_tie');

    expect(loaded.profiles.ptero_mini.bondLevel).toBe(5);
    expect(loaded.profiles.ptero_mini.bondXp).toBe(BOND_XP_THRESHOLDS[5]);
    expect(loaded.profiles.ptero_mini.unlockedWearables).toContain('golden_crown');
  });

  it('cycles Quest 3 Quick Ring wearables through signature costume, universal items, combos, and clear without getting stuck', () => {
    const profile = createInitialProfile();
    addBondXp(profile, BOND_XP_THRESHOLDS[5]);
    expect(profile.bondLevel).toBe(5);

    const seenOutfits = new Set<string>();
    let sawSignatureCostume = false;
    let sawGoldenCrown = false;
    let sawCombo = false;
    let sawCleared = false;

    for (let i = 0; i < 24; i++) {
      cycleUnlockedWearable(profile);
      const key = `${profile.equippedHat ?? 'none'}+${profile.equippedNeck ?? 'none'}+${profile.equippedFace ?? 'none'}`;
      seenOutfits.add(key);
      if (
        profile.equippedHat === 'rescue_helmet' &&
        profile.equippedNeck === 'rescue_collar' &&
        profile.equippedFace === 'rescue_visor'
      ) {
        sawSignatureCostume = true;
      }
      if (profile.equippedHat === 'golden_crown') sawGoldenCrown = true;
      if (profile.equippedHat && profile.equippedNeck) sawCombo = true;
      if (!profile.equippedHat && !profile.equippedNeck && !profile.equippedFace) {
        sawCleared = true;
        break;
      }
    }

    expect(sawSignatureCostume).toBe(true);
    expect(sawGoldenCrown).toBe(true);
    expect(sawCombo).toBe(true);
    expect(sawCleared).toBe(true);
    expect(seenOutfits.size).toBeGreaterThanOrEqual(7); // signature set + santa set + 4 universals + combo + clear
  });

  it('awards Bonding v3 Golden Heart Stamps, defeats rapid trick/pet spam with zero-floor satiation & bout gating', () => {
    const { brain, area } = makeHatchedIdleBrain();

    // 1st trick earns EXPRESS Daily Golden Stamp (+25) + fresh Action BP (+17.5) = +42.5 BP!
    expect(brain.performTrick('curious_tilt')).toBe(true);
    const ev1 = brain.drainEvents().find((e) => e.type === 'bond_xp_gained');
    expect(ev1?.type === 'bond_xp_gained' && ev1.earnedStamp).toBe(true);
    const firstXp = ev1?.type === 'bond_xp_gained' ? ev1.amount : 0;
    expect(firstXp).toBe(42.5);

    // Immediate rapid trick spam within the 8s bout cooldown is silently ignored (0 BP!)
    expect(brain.performTrick('curious_tilt')).toBe(true);
    expect(brain.drainEvents().some((e) => e.type === 'bond_xp_gained')).toBe(false);

    // After cooldown elapses, repeated tricks taper cleanly (2nd -> +8.4, 3rd -> +1.7, 4th -> Happy Satiated 0 BP!)
    for (let s = 0; s < 200; s++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();
    expect(brain.performTrick('curious_tilt')).toBe(true);
    const ev2 = brain.drainEvents().find((e) => e.type === 'bond_xp_gained');
    const secondXp = ev2?.type === 'bond_xp_gained' ? ev2.amount : 0;
    expect(secondXp).toBeGreaterThan(0);
    expect(secondXp).toBeLessThan(firstXp);

    // Brief 0.05s petting tick gives purr feedback immediately without awarding instant tick-spam XP;
    // completing a genuine >= 1.65s petting bout awards the CARE_TOUCH Golden Stamp + Action BP!
    brain.applyPetting('head', 0.05);
    expect(brain.drainEvents().some((e) => e.type === 'bond_xp_gained')).toBe(false);
    for (let i = 0; i < 36; i++) brain.applyPetting('head', 0.05, 0.01);
    const evPet = brain.drainEvents().find((e) => e.type === 'bond_xp_gained');
    expect(evPet?.type === 'bond_xp_gained' && evPet.earnedStamp).toBe(true);
    expect(evPet?.type === 'bond_xp_gained' && evPet.pillar).toBe('CARE_TOUCH');
  });

  it('supports Bond Lv 4 Interactive High-Five, Bond Lv 5 Spin->Rawr combo, Keepsake tiers, and Daily Visit bonus', () => {
    const profile = createInitialProfile();
    profile.hatched = true;
    profile.visitDays = 1;
    profile.lastVisitDay = '2026-12-01';
    addBondXp(profile, BOND_XP_THRESHOLDS[5]);

    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    // Construct on a new calendar day -> fires non-punishing daily_visit_bonus!
    const nextDayMs = new Date(2026, 11, 2, 12, 0, 0).getTime();
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5, nextDayMs);
    const initEvents = brain.drainEvents();
    expect(initEvents.some((e) => e.type === 'daily_visit_bonus' && e.visitDays === 2)).toBe(true);
    for (let i = 0; i < 25; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    // 1. Bond Lv 4+ Interactive 3D High-Five!
    expect(brain.performTrick('trick_highfive')).toBe(true);
    expect(brain.isAwaitingHighFive()).toBe(true);
    const xpBefore = brain.profile.bondXp;
    expect(brain.tryCompleteHighFive()).toBe(true);
    expect(brain.tryCompleteHighFive()).toBe(false); // Only connects once per trick
    expect(brain.profile.bondXp).toBeGreaterThan(xpBefore);
    expect(brain.drainEvents().some((e) => e.type === 'high_five_connect')).toBe(true);
    for (let i = 0; i < 30; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    // 2. Bond Lv 5 Spin -> Tiny Rawr combo celebration!
    expect(brain.performTrick('trick_spin')).toBe(true);
    let chainedRawr = false;
    for (let i = 0; i < 40; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
      if (brain.drainEvents().some((e) => e.type === 'trick_start' && e.trick === 'trick_rawr')) {
        chainedRawr = true;
        break;
      }
    }
    expect(chainedRawr).toBe(true);

    // 3. Post-Lv-5 Cozy Keepsake tier progress
    const resKs = addBondXp(brain.profile, KEEPSAKE_STEP_XP);
    expect(resKs.keepsakeTierUp).toBe(1);
    expect(getBondProgress(brain.profile).keepsakeTier).toBe(1);
  });

  it('supports Sunset Terracotta Baby Triceratops (trike_baby) Play-Spar, Melon Bowling, Frill Grooming & Crunchy Fern', () => {
    const trikeCfg = getSpeciesConfig('trike_baby');
    expect(trikeCfg.locomotionMode).toBe('ground');
    expect(trikeCfg.scaleByBondLevel[1]).toBe(0.82);
    expect(trikeCfg.scaleByBondLevel[5]).toBe(1.14);

    // Independent roster save/load round-trip preserves trike_baby
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };
    const state = createInitialPlayerProfiles();
    const roster = getActivePlayerProfile(state).roster;
    roster.activeSpeciesId = 'trike_baby';
    roster.profiles.trike_baby.hatched = true;
    addBondXp(roster.profiles.trike_baby, 160);
    savePlayerProfiles(storage, state);
    const loaded = getActivePlayerProfile(loadPlayerProfiles(storage)).roster;
    expect(loaded.activeSpeciesId).toBe('trike_baby');
    expect(loaded.profiles.trike_baby.hatched).toBe(true);
    expect(loaded.profiles.trike_baby.bondLevel).toBe(2);

    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const brain = new PetBrain(loaded.profiles.trike_baby, { x: 0, z: 0 }, 0, () => 0.5);
    expect(brain.isTriceratops()).toBe(true);
    brain.drainEvents();

    // 1. Palm Play-Spar Boop: SPAR_PREP -> SPAR_CHARGE -> SPAR_BOOP!
    expect(brain.triggerPlaySpar(0, 0.25, 0.85, 'right')).toBe(true);
    expect(brain.state).toBe('SPAR_PREP');
    expect(brain.getActiveClip()).toBe('spar_paw');
    let sawPawScrape = false;
    let sawBoopHit = false;
    for (let i = 0; i < 80; i++) {
      brain.update(0.05, area, { x: 0, z: 1.4 });
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'spar_paw_scrape') sawPawScrape = true;
        if (ev.type === 'spar_boop_hit') sawBoopHit = true;
      }
      if (sawBoopHit && brain.state === 'IDLE') break;
    }
    expect(sawPawScrape).toBe(true);
    expect(sawBoopHit).toBe(true);

    // Let the 12s aerial_melon bout cooldown pass naturally before starting Melon Bowling!
    for (let i = 0; i < 260; i++) brain.update(0.05, area, { x: 0, z: 1.4 });
    brain.drainEvents();

    // 2. Prehistoric Melon Bowling: lines up behind melon, nudges toward blocks & celebrates Strike!
    brain.setMelonStimulus({
      active: true,
      heldByUser: false,
      x: 0.45,
      y: 0.062,
      z: 0.2,
      moving: false,
      targetBlockX: 1.25,
      targetBlockZ: 0.2,
    });
    expect(brain.state).toBe('MELON_CHASE');
    let nudgeDirX = 0;
    for (let i = 0; i < 90; i++) {
      brain.update(0.05, area, { x: 0, z: 1.4 });
      const nudgeEv = brain.drainEvents().find((e) => e.type === 'melon_nudge');
      if (nudgeEv && nudgeEv.type === 'melon_nudge') {
        nudgeDirX = nudgeEv.dirX;
        break;
      }
    }
    expect(nudgeDirX).toBeGreaterThan(0.7);
    const xpBeforeStrike = brain.profile.bondXp;
    brain.notifyMelonStrike(3, 1.25, 0.08, 0.2);
    expect(brain.profile.bondXp).toBeGreaterThan(xpBeforeStrike);
    expect(brain.drainEvents().some((e) => e.type === 'melon_strike' && e.pinsKnocked === 3)).toBe(true);
    brain.setMelonStimulus(null);
    for (let i = 0; i < 30; i++) brain.update(0.05, area, { x: 0, z: 1.4 });
    brain.drainEvents();

    // 3. Frill & Horn-Base Scratching: enters GROOMING_PREEN with `frill_groom` clip!
    brain.applyPetting('frill', 0.08);
    expect(brain.state).toBe('GROOMING_PREEN');
    expect(brain.getActiveClip()).toBe('frill_groom');
    expect(brain.drainEvents().some((e) => e.type === 'groom_preen' && e.zone === 'frill')).toBe(true);

    // 4. Crunchy Leafy Fern favorite treat: extra hunger relief & +16 base XP!
    brain.moods.hunger = 0.85;
    brain.setTreatStimulus({ type: 'fern', x: brain.x, y: 0.05, z: brain.z + 0.15, held: false });
    let ateFern = false;
    for (let i = 0; i < 20; i++) {
      brain.update(0.05, area, { x: 0, z: 1.4 });
      if (brain.drainEvents().some((e) => e.type === 'treat_consumed' && e.treat === 'fern')) {
        ateFern = true;
        break;
      }
    }
    expect(ateFern).toBe(true);
    expect(brain.moods.hunger).toBeLessThan(0.5);
  });

  it('extracts under-table HideoutSpots (ignoring solid couches) and runs full Hide -> Peek -> Peek-a-Boo Pounce lifecycle', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.95);
    area.obstacles = [
      { id: 'mock_sofa', label: 'couch', minX: -0.92, maxX: 0.92, minZ: -1.96, maxZ: -1.24, height: 0.43 },
      { id: 'mock_table', label: 'table', minX: 1.06, maxX: 1.82, minZ: -0.78, maxZ: -0.12, height: 0.48 },
    ];
    rebuildHopSurfaces(area);

    // Only the open-underside table qualifies as a HideoutSpot (solid couch stays hop-on only!)
    expect(area.hideouts?.length).toBe(1);
    expect(area.hideouts![0].id).toBe('mock_table');
    expect(area.hideouts![0].entryPoints.length).toBeGreaterThanOrEqual(2);

    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.35);
    const playerPos = { x: 0, z: 1.4 };
    for (let i = 0; i < 22; i++) brain.update(0.05, area, playerPos);
    brain.drainEvents();

    const xpBefore = brain.profile.bondXp;
    expect(brain.hideUnderTable(area, playerPos)).toBe(true);
    expect(brain.state).toBe('HIDE_APPROACH');

    let duckedIn = false;
    let reachedHide = false;
    let peekedOut = false;
    let maxCrouch = 0;

    for (let i = 0; i < 240; i++) {
      brain.update(0.05, area, playerPos);
      const evs = brain.drainEvents();
      if (evs.some((e) => e.type === 'hide_duck_in')) duckedIn = true;
      if (evs.some((e) => e.type === 'hide_peek_out')) peekedOut = true;
      const snap = brain.getSnapshot(area);
      maxCrouch = Math.max(maxCrouch, snap.underTableCrouch);
      if (brain.state === 'UNDER_HIDE') reachedHide = true;
      if (brain.state === 'UNDER_PEEK') break;
    }

    expect(duckedIn).toBe(true);
    expect(reachedHide).toBe(true);
    expect(peekedOut).toBe(true);
    expect(brain.state).toBe('UNDER_PEEK');
    expect(maxCrouch).toBeGreaterThan(0.75);
    const peekSnap = brain.getSnapshot(area);
    expect(peekSnap.isUnderTable).toBe(true);
    expect(peekSnap.lookAtPlayer).toBe(true);

    // Tapping/calling while peeking triggers a joyful Peek-a-Boo pounce out onto walkable floor!
    brain.celebrateHop();
    expect(brain.state).toBe('HIDE_POUNCE_OUT');

    let pouncedOut = false;
    for (let i = 0; i < 30; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.drainEvents().some((e) => e.type === 'hide_peekaboo_pounce')) {
        pouncedOut = true;
        break;
      }
    }
    expect(pouncedOut).toBe(true);
    expect(brain.state).toBe('HAPPY_HOP');
    expect(brain.activeHideoutId).toBeNull();
    expect(isPointWalkable(area, brain.x, brain.z)).toBe(true);
    expect(brain.profile.bondXp).toBeGreaterThanOrEqual(xpBefore + 15);
  });

  it('resetToEgg cleanly clears active under-table hideout state and returns to EGG_IDLE', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.95);
    area.obstacles = [
      { id: 'mock_table', label: 'table', minX: 1.06, maxX: 1.82, minZ: -0.78, maxZ: -0.12, height: 0.48 },
    ];
    rebuildHopSurfaces(area);

    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.35);
    const playerPos = { x: 0, z: 1.4 };
    for (let i = 0; i < 22; i++) brain.update(0.05, area, playerPos);
    expect(brain.hideUnderTable(area, playerPos)).toBe(true);
    for (let i = 0; i < 160; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.state === 'UNDER_HIDE') break;
    }
    expect(brain.activeHideoutId).toBe('mock_table');

    brain.resetToEgg({ x: 0.25, z: -0.15 }, 0);
    const snap = brain.getSnapshot(area);
    expect(brain.profile.hatched).toBe(false);
    expect(brain.state).toBe('EGG_IDLE');
    expect(brain.activeHideoutId).toBeNull();
    expect(snap.isUnderTable).toBe(false);
    expect(snap.underTableCrouch).toBe(0);
    expect(snap.eggTapProgress).toBe(0);
    expect(brain.x).toBeCloseTo(0.25, 4);
    expect(brain.z).toBeCloseTo(-0.15, 4);
  });

  it('dynamically fits every species, bond level (1–8), hat, and clip strictly beneath low tables with zero pop-through', () => {
    const hats: Array<WearableId | null> = [null, 'golden_crown', 'explorer_hat', 'santa_hat', 'wizard_hat'];
    const clips: DinoClipName[] = ['stalk_crouch', 'shy_peek', 'curious_tilt', 'walk', 'run', 'pounce'];
    const ceilings = [0.3, 0.36, 0.43, 0.7];

    for (const speciesId of ALL_SPECIES_IDS) {
      const cfg = getSpeciesConfig(speciesId);
      const bareH =
        speciesId === 'rex_baby'
          ? 0.415
          : speciesId === 'trike_baby'
            ? 0.342
            : speciesId === 'brachio_baby'
              ? 0.465
              : 0.296;
      const hatBaseY =
        speciesId === 'rex_baby'
          ? 0.376
          : speciesId === 'trike_baby'
            ? 0.262
            : speciesId === 'brachio_baby'
              ? 0.454
              : 0.242;
      const hatSocketScale =
        speciesId === 'rex_baby'
          ? 1.0
          : speciesId === 'trike_baby'
            ? 0.86
            : speciesId === 'brachio_baby'
              ? 0.88
              : 0.56;

      for (const lv of [1, 3, 5, 8] as const) {
        const scale = cfg.scaleByBondLevel[lv];
        for (const hat of hats) {
          const hatExtra =
            hat === 'wizard_hat'
              ? 0.132
              : hat === 'santa_hat'
                ? 0.106
                : hat === 'explorer_hat'
                  ? 0.062
                  : hat === 'golden_crown'
                    ? 0.054
                    : 0;
          const bodyAndHat = Math.max(bareH, hatBaseY + hatExtra * hatSocketScale);

          for (const clip of clips) {
            const animHeadroom =
              clip === 'shy_peek'
                ? 0.056
                : clip === 'pounce'
                  ? 0.065
                  : clip === 'stalk_crouch'
                    ? speciesId === 'trike_baby'
                      ? 0.042
                      : 0.026
                    : clip === 'run'
                      ? 0.04
                      : 0.022;
            const naturalPeak = (bodyAndHat + animHeadroom) * scale;

            for (const ceilingY of ceilings) {
              const fit = computeUnderFurnitureCrouch(speciesId, clip, scale, 1.0, ceilingY, 0, hat, true);
              // Peak visual height after crouch compression MUST stay strictly below the tabletop underside!
              expect(naturalPeak * fit.scaleY).toBeLessThanOrEqual(ceilingY - 0.008);
              expect(fit.suppressVerticalBounce).toBe(true);
              expect(fit.maxLookUpPitchRad).toBeLessThanOrEqual(0.15);
            }
          }
        }
      }
    }

    // Casually walking beneath a tall 0.75m dining table (ceiling 0.70m) does NOT compress unnecessarily!
    const tallWalkFit = computeUnderFurnitureCrouch('rex_baby', 'walk', 1.0, 1.0, 0.7, 0, null, false);
    expect(tallWalkFit.scaleY).toBe(1);
    expect(tallWalkFit.scaleXZ).toBe(1);
  });

  it('crouches automatically when walking under openUnderneath tables, suppresses bubble leaps, and never jumps through tabletops during HIDE_POUNCE_OUT', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    area.obstacles = [
      // Solid furniture (must NEVER generate a HideoutSpot!)
      { id: 'solid_bed', label: 'bed', minX: -1.8, maxX: -0.8, minZ: -1.6, maxZ: -0.6, height: 0.56 },
      {
        id: 'solid_cabinet',
        label: 'cabinet',
        minX: -1.8,
        maxX: -1.0,
        minZ: 0.4,
        maxZ: 1.2,
        height: 0.68,
        openUnderneath: false,
      },
      {
        id: 'solid_table',
        label: 'table',
        minX: -0.5,
        maxX: 0.3,
        minZ: -1.6,
        maxZ: -0.9,
        height: 0.62,
        openUnderneath: false,
      },
      // Verified open-underneath low coffee table
      {
        id: 'open_coffee_table',
        label: 'table',
        minX: 0.8,
        maxX: 1.6,
        minZ: -0.4,
        maxZ: 0.4,
        height: 0.42,
        openUnderneath: true,
      },
    ];
    rebuildHopSurfaces(area);

    // ONLY the verified openUnderneath table becomes a HideoutSpot (solid bed/cabinet/table rejected!)
    expect(area.hideouts?.map((h) => h.id)).toEqual(['open_coffee_table']);

    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    profile.bondLevel = 8;
    const brain = new PetBrain(profile, { x: 1.2, z: 0.0 }, 0, () => 0.35);
    const playerPos = { x: 0, z: 1.4 };

    // 1. Standing/walking casually underneath openUnderneath table activates underTableCrouch + overheadCeilingY!
    for (let i = 0; i < 12; i++) brain.update(0.05, area, playerPos);
    const underWalkSnap = brain.getSnapshot(area);
    expect(underWalkSnap.overheadCeilingY).not.toBeNull();
    expect(underWalkSnap.overheadCeilingY!).toBeLessThanOrEqual(0.38);
    expect(underWalkSnap.underTableCrouch).toBeGreaterThan(0.85);

    // 2. Popping a bubble while beneath the open table keeps Y grounded (zero upward leap through tabletop!)
    brain.setBubbleStimulus({ id: 1, x: 1.2, y: 0.34, z: 0.0, radius: 0.05, sizeTier: 'medium' });
    for (let i = 0; i < 18; i++) {
      brain.update(0.05, area, playerPos);
      expect(brain.y).toBeCloseTo(area.floorY, 5);
    }
    brain.setBubbleStimulus(null);

    // 3. Full HIDE -> PEEK -> HIDE_POUNCE_OUT stays strictly on floor & crouched while still under tabletop!
    brain.x = 0.0;
    brain.z = 0.0;
    brain.update(0.05, area, playerPos);
    expect(brain.hideUnderTable(area, playerPos, 'open_coffee_table')).toBe(true);
    for (let i = 0; i < 200; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.getSnapshot(area).state === 'UNDER_HIDE') break;
    }
    expect(brain.getSnapshot(area).state).toBe('UNDER_HIDE');
    expect(brain.triggerPeekabooPounceOut(area)).toBe(true);
    expect(brain.getSnapshot(area).state).toBe('HIDE_POUNCE_OUT');

    let checkedUnderDuringPounce = false;
    let maxYUnderDuringPounce = area.floorY;
    let minCrouchUnderDuringPounce = 1;
    for (let i = 0; i < 25; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.getSnapshot(area).state !== 'HIDE_POUNCE_OUT') break;
      const underNow = getOverheadClearanceY(area, brain.x, brain.z, 0.04) !== null;
      if (underNow) {
        checkedUnderDuringPounce = true;
        maxYUnderDuringPounce = Math.max(maxYUnderDuringPounce, brain.y);
        minCrouchUnderDuringPounce = Math.min(
          minCrouchUnderDuringPounce,
          brain.getSnapshot(area).underTableCrouch,
        );
      }
    }
    expect(checkedUnderDuringPounce).toBe(true);
    expect(maxYUnderDuringPounce).toBeCloseTo(area.floorY, 5);
    expect(minCrouchUnderDuringPounce).toBeGreaterThan(0.85);
    expect(brain.getSnapshot(area).state).toBe('HAPPY_HOP');
  });

  it('plays rare spontaneous surprise animations (wave, wiggle, bow, tail-chase) with generous cooldowns and perched safety', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;
    // Deterministic rng returning 0.15 so organic roll (< 0.42) passes as soon as cooldown expires
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.15);
    const playerPos = { x: 0, z: 1.4 };

    // 1. Respects initial grace window (>= 24s) so surprises never spam right after hatching
    expect(brain.getSurpriseCooldownRemaining()).toBeGreaterThanOrEqual(SURPRISE_EMOTE_TIMING.initialMinSec);
    let earlySurprises = 0;
    for (let i = 0; i < 360; i++) {
      // 18 seconds simulated (< 24s initialMinSec)
      brain.update(0.05, area, playerPos);
      if (brain.drainEvents().some((e) => e.type === 'surprise_emote')) {
        earlySurprises += 1;
      }
    }
    expect(earlySurprises).toBe(0);

    // 2. Once the initial grace elapses, a calm dino organically performs a surprise and sets a long 48-90s cooldown!
    let firstSurprise: string | null = null;
    for (let i = 0; i < 500; i++) {
      brain.update(0.05, area, playerPos);
      const ev = brain.drainEvents().find((e) => e.type === 'surprise_emote');
      if (ev && ev.type === 'surprise_emote') {
        firstSurprise = ev.emote;
        break;
      }
    }
    expect(firstSurprise).not.toBeNull();
    expect(brain.state).toBe('SURPRISE_EMOTE');
    const snap = brain.getSnapshot(area);
    expect(snap.activeSurprise).toBe(firstSurprise);
    expect(snap.clip).toBe(firstSurprise);
    expect(brain.getSurpriseCooldownRemaining()).toBeGreaterThanOrEqual(SURPRISE_EMOTE_TIMING.cooldownMinSec);

    // Finishes cleanly back to IDLE after duration
    for (let i = 0; i < 45; i++) brain.update(0.05, area, playerPos);
    expect(brain.state).toBe('IDLE');
    expect(brain.getSnapshot(area).activeSurprise).toBeNull();

    // Does NOT fire a second surprise within the next 40 seconds!
    let tooSoon = false;
    for (let i = 0; i < 800; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.drainEvents().some((e) => e.type === 'surprise_emote')) {
        tooSoon = true;
        break;
      }
    }
    expect(tooSoon).toBe(false);

    // 3. Anti-repeat & explicit trigger check across all 4 catalog emotes
    expect(SURPRISE_EMOTE_CATALOG.map((m) => m.id)).toEqual([
      'wave_hello',
      'silly_wiggle',
      'playful_bow',
      'tail_chase',
    ]);
    expect(brain.triggerSurpriseEmote('wave_hello')).toBe(true);
    brain.drainEvents();
    // Next random pick avoids repeating wave_hello back-to-back
    expect(brain.triggerSurpriseEmote()).toBe(true);
    expect(brain.getSnapshot(area).activeSurprise).not.toBe('wave_hello');

    // 4. Perched Pterodactyl never runs tail_chase (uses perched-safe wave/wiggle/bow subset)
    const pteroProf = createInitialProfileForSpecies('ptero_mini');
    pteroProf.hatched = true;
    const pteroBrain = new PetBrain(pteroProf, { x: 0, z: 0 }, 0, () => 0.9);
    for (let i = 0; i < 25; i++) pteroBrain.update(0.05, area, playerPos);
    pteroBrain.perchedOnHand = true;
    pteroBrain.state = 'HAND_PERCHED';
    expect(pteroBrain.triggerSurpriseEmote('tail_chase')).toBe(true);
    expect(pteroBrain.getSnapshot(area).activeSurprise).not.toBe('tail_chase');
  });

  it('supports Sky Periwinkle Baby Brachiosaurus (brachio_baby) gimmicks, tall leaf-branch feeding, ring-toss stacking, stomp dance & shared comedy', () => {
    const cfg = getSpeciesConfig('brachio_baby');
    expect(cfg.locomotionMode).toBe('ground');
    expect(cfg.baseHeightMeters).toBeCloseTo(0.46, 2);
    expect(cfg.voicePitchMultiplier).toBeCloseTo(0.74, 2);

    // 1. Save/load round-trip preserves brachio_baby cleanly
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
    };
    const state = createInitialPlayerProfiles();
    const roster = getActivePlayerProfile(state).roster;
    roster.activeSpeciesId = 'brachio_baby';
    roster.profiles.brachio_baby.hatched = true;
    addBondXp(roster.profiles.brachio_baby, 160);
    savePlayerProfiles(storage, state);
    const loaded = getActivePlayerProfile(loadPlayerProfiles(storage)).roster;
    expect(loaded.activeSpeciesId).toBe('brachio_baby');
    expect(loaded.profiles.brachio_baby.hatched).toBe(true);
    expect(loaded.profiles.brachio_baby.bondLevel).toBe(2);

    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const playerPos = { x: 0, z: 1.4 };
    const brain = new PetBrain(loaded.profiles.brachio_baby, { x: 0, z: 0 }, 0, () => 0.5);
    expect(brain.isBrachiosaurus()).toBe(true);

    // 2. High-reach Treetop Leaf-Branch feeding (reaches high up + plays neck_stretch!)
    brain.setTreatStimulus({ type: 'leaf_branch', x: 0.05, y: 0.72, z: 0.1, held: false });
    let consumedLeaf = false;
    for (let i = 0; i < 40; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.drainEvents().some((e) => e.type === 'treat_consumed' && e.treat === 'leaf_branch')) {
        consumedLeaf = true;
        break;
      }
    }
    expect(consumedLeaf).toBe(true);
    expect(brain.getSnapshot(area).clip).toBe('neck_stretch');
    for (let i = 0; i < 50; i++) brain.update(0.05, area, playerPos);
    brain.drainEvents();

    // 3. Grounded Gentle Giant: hideUnderTable redirects to Over-Table Peek (never hides underneath!)
    expect(brain.hideUnderTable(area, playerPos)).toBe(true);
    expect(brain.state === 'TABLE_PEEK_APPROACH' || brain.state === 'TABLE_PEEK').toBe(true);
    let peeked = false;
    for (let i = 0; i < 120; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.drainEvents().some((e) => e.type === 'brachio_table_peek')) {
        peeked = true;
        break;
      }
    }
    expect(peeked).toBe(true);
    expect(brain.getSnapshot(area).clip).toBe('table_peek');

    // 4. Long-Neck Flower Ring-Toss catches & stacks up to 3 rings -> celebratory shake!
    const caughtCounts: number[] = [];
    let shookRingStack = false;
    for (let ringIdx = 1; ringIdx <= 3; ringIdx++) {
      brain.state = 'IDLE';
      brain.setFlowerRingStimulus({ id: ringIdx, active: true, heldByUser: false, x: 0.1, y: 0.1, z: 0.1 });
      for (let i = 0; i < 65; i++) {
        brain.update(0.05, area, playerPos);
        const evs = brain.drainEvents();
        if (evs.some((e) => e.type === 'brachio_ring_catch')) {
          caughtCounts.push(brain.getSnapshot(area).stackedRingsCount);
        }
        if (ringIdx === 3 && evs.some((e) => e.type === 'brachio_ring_shake')) {
          shookRingStack = true;
          break;
        }
      }
      brain.setFlowerRingStimulus(null);
      for (let i = 0; i < 30; i++) brain.update(0.05, area, playerPos);
      brain.drainEvents();
    }
    expect(caughtCounts.slice(0, 2)).toEqual([1, 2]);
    expect(shookRingStack).toBe(true);
    expect(brain.getSnapshot(area).stackedRingsCount).toBe(0);

    // 5. Cozy Long-Neck Hug + Gentle-Giant Stomp Dance + dome/long_neck grooming
    expect(brain.triggerNeckHug()).toBe(true);
    expect(brain.getSnapshot(area).clip).toBe('neck_hug');
    expect(brain.drainEvents().some((e) => e.type === 'brachio_neck_hug')).toBe(true);

    expect(brain.triggerStompDance()).toBe(true);
    expect(brain.getSnapshot(area).clip).toBe('stomp_dance');
    let stompBeats = 0;
    for (let i = 0; i < 45; i++) {
      brain.update(0.05, area, playerPos);
      stompBeats += brain.drainEvents().filter((e) => e.type === 'brachio_stomp_beat').length;
    }
    expect(stompBeats).toBeGreaterThanOrEqual(3);

    expect(brain.triggerGroomPreen('dome')).toBe(true);
    expect(brain.getSnapshot(area).groomZone).toBe('dome');
    expect(brain.getSnapshot(area).clip).toBe('neck_hug');

    // 6. Winter Snowball direct hit -> Frosty Neck Snow-Ring -> snow_neck_shake shower!
    brain.state = 'IDLE';
    brain.onSnowballDirectHit(99, false);
    expect(brain.getSnapshot(area).neckSnowVisible).toBe(true);
    let shookSnow = false;
    for (let i = 0; i < 40; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.drainEvents().some((e) => e.type === 'snow_neck_shake')) {
        shookSnow = true;
        break;
      }
    }
    expect(shookSnow).toBe(true);
    expect(brain.getSnapshot(area).neckSnowVisible).toBe(false);
  });

  it('emits synced 3-bite + gulp phased eating events for berry/biscuit/fern/leaf_branch, 2 bites for fish, 1 tip-bite for pepper, and stretches on Treat #3 slow-chew', () => {
    // 1. Spec check across all 6 treat types
    for (const threeBite of ['berry', 'biscuit', 'fern', 'leaf_branch'] as const) {
      const spec = getTreatEatingSpec(threeBite);
      expect(spec.totalBites).toBe(3);
      expect(spec.biteTimesSec).toHaveLength(3);
      expect(spec.gulpTimeSec).toBeGreaterThan(spec.biteTimesSec[2]);
    }
    expect(getTreatEatingSpec('fish').totalBites).toBe(2);
    expect(getTreatEatingSpec('pepper').totalBites).toBe(1);
    expect(getTreatEatingSpec('pepper').gulpTimeSec).toBeNull();

    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const playerPos = { x: 0, z: 1.4 };

    // 2. Full 3-bite Berry sequence on Baby T-Rex
    const profile = createInitialProfile();
    profile.hatched = true;
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);
    brain.state = 'IDLE';
    brain.setTreatStimulus({ id: 77, type: 'berry', x: 0.04, y: 0.05, z: 0.04, held: false });
    brain.update(0.05, area, playerPos);
    expect(brain.state).toBe('EATING');
    const startSnap = brain.getSnapshot(area);
    expect(startSnap.eatingTreatType).toBe('berry');
    expect(startSnap.eatingTreatId).toBe(77);
    expect(startSnap.eatingBiteStage).toBe(0);
    expect(startSnap.eatingGulping).toBe(false);
    expect(brain.drainEvents().some((e) => e.type === 'treat_consumed' && e.treatId === 77)).toBe(true);

    brain.setTreatStimulus(null);
    const bites: Array<{ idx: number; final: boolean }> = [];
    let gulped = false;
    let finished = false;
    let sawGulpingSnap = false;
    for (let i = 0; i < 45; i++) {
      brain.update(0.05, area, playerPos);
      const snap = brain.getSnapshot(area);
      if (snap.eatingGulping) sawGulpingSnap = true;
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'treat_bite') bites.push({ idx: ev.biteIndex, final: ev.isFinalBite });
        if (ev.type === 'treat_gulp') gulped = true;
        if (ev.type === 'treat_eat_finished') finished = true;
      }
      if (finished) break;
    }
    expect(bites).toEqual([
      { idx: 1, final: false },
      { idx: 2, final: false },
      { idx: 3, final: true },
    ]);
    expect(gulped).toBe(true);
    expect(sawGulpingSnap).toBe(true);
    expect(finished).toBe(true);
    expect(brain.state).toBe('HAPPY_HOP');

    // 3. 2-bite ground Fish sequence
    brain.state = 'IDLE';
    brain.setTreatStimulus({ id: 88, type: 'fish', x: 0.04, y: 0.05, z: 0.04, held: false });
    brain.update(0.05, area, playerPos);
    brain.drainEvents();
    brain.setTreatStimulus(null);
    const fishBites: number[] = [];
    let fishGulped = false;
    for (let i = 0; i < 35; i++) {
      brain.update(0.05, area, playerPos);
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'treat_bite') fishBites.push(ev.biteIndex);
        if (ev.type === 'treat_gulp') fishGulped = true;
      }
      if (brain.getSnapshot(area).state !== 'EATING') break;
    }
    expect(fishBites).toEqual([1, 2]);
    expect(fishGulped).toBe(true);

    // 4. 1-bite Spicy Pepper -> SNEEZING (zero gulp!)
    brain.state = 'IDLE';
    brain.setTreatStimulus({ id: 99, type: 'pepper', x: 0.04, y: 0.05, z: 0.04, held: false });
    brain.update(0.05, area, playerPos);
    brain.drainEvents();
    brain.setTreatStimulus(null);
    const pepperBites: number[] = [];
    let pepperGulped = false;
    for (let i = 0; i < 20; i++) {
      brain.update(0.05, area, playerPos);
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'treat_bite') pepperBites.push(ev.biteIndex);
        if (ev.type === 'treat_gulp') pepperGulped = true;
      }
      if (brain.getSnapshot(area).state !== 'EATING') break;
    }
    expect(pepperBites).toEqual([1]);
    expect(pepperGulped).toBe(false);
    expect(brain.getSnapshot(area).state).toBe('SNEEZING');

    // 5. Treat #3 slow-chew stretches eating duration cleanly by 1 / SLOW_CHEW_ANIM_SCALE
    const slowProfile = createInitialProfile();
    slowProfile.hatched = true;
    slowProfile.bondV3.charges.feed = 1.25; // Triggers Treat #3 slowChewCue!
    const slowBrain = new PetBrain(slowProfile, { x: 0, z: 0 }, 0, () => 0.5);
    slowBrain.state = 'IDLE';
    slowBrain.setTreatStimulus({ id: 101, type: 'biscuit', x: 0.04, y: 0.05, z: 0.04, held: false });
    slowBrain.update(0.05, area, playerPos);
    expect(slowBrain.getSnapshot(area).isSlowChewing).toBe(true);
    slowBrain.drainEvents();
    slowBrain.setTreatStimulus(null);
    // At normal finish time (2.05s), slow-chew must still be savoring!
    for (let i = 0; i < 40; i++) slowBrain.update(0.05, area, playerPos);
    expect(slowBrain.getSnapshot(area).state).toBe('EATING');
    // By scaled duration (~2.88s + buffer), it finishes cleanly with all 3 slow bites + gulp!
    let slowTicks = 40;
    while (slowBrain.getSnapshot(area).state === 'EATING' && slowTicks < 80) {
      slowBrain.update(0.05, area, playerPos);
      slowTicks++;
    }
    expect(slowBrain.getSnapshot(area).state).toBe('HAPPY_HOP');
    expect(slowTicks * 0.05).toBeGreaterThanOrEqual(
      getTreatEatingSpec('biscuit').totalDurationSec / SLOW_CHEW_ANIM_SCALE - 0.1,
    );
  });

  it('fulfills golden pet_heart & groom_brush Desires across mixed pet/groom zones, awards CARE_TOUCH Cozy Stamp, and rewards triggerGroomPreen', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const playerPos = { x: 0, z: 1.4 };

    // 1. Baby Brachiosaurus with a golden 'pet' (pet_heart) Desire:
    //    Rubbing across dome -> long_neck -> head -> belly accumulates ONE unified bout,
    //    earns the CARE_TOUCH Daily Cozy Stamp (+25 BP), awards the +15 BP Desire bonus, and pops the golden bubble!
    const brachioProfile = createInitialProfileForSpecies('brachio_baby');
    brachioProfile.hatched = true;
    // Stamp FEED, PLAY, EXPRESS so only CARE_TOUCH & COZY_SOCIAL remain; RNG picks CARE_TOUCH -> 'pet'!
    brachioProfile.bondV3.stampsToday = ['FEED', 'PLAY', 'EXPRESS'];
    const brachio = new PetBrain(brachioProfile, { x: 0, z: 0 }, 0, () => 0.01);
    brachio.state = 'IDLE';

    // Advance until the first golden Desire bubble spawns (22s cooldown)
    for (let i = 0; i < 650; i++) {
      brachio.update(0.05, area, playerPos);
      if (brachio.getSnapshot(area).activeDesireCategory !== null) break;
    }
    const snapBefore = brachio.getSnapshot(area);
    expect(snapBefore.activeDesireCategory).toBe('pet');
    expect(snapBefore.thoughtBubble).toBe('pet_heart');
    expect(snapBefore.thoughtBubbleIsGolden).toBe(true);
    brachio.drainEvents();

    // Rub alternating across dome / long_neck (groom zones) & head / belly (pet zones) for 1.4s total!
    const mixedZones = ['dome', 'long_neck', 'head', 'dome', 'belly', 'long_neck'] as const;
    const events: ReturnType<PetBrain['drainEvents']> = [];
    for (let i = 0; i < 28; i++) {
      const z = mixedZones[i % mixedZones.length];
      brachio.applyPetting(z, 0.05, 0.008);
      brachio.update(0.05, area, playerPos);
      events.push(...brachio.drainEvents());
    }

    const bondEv = events.find((e) => e.type === 'bond_xp_gained');
    expect(bondEv).toBeDefined();
    expect(bondEv?.type === 'bond_xp_gained' && bondEv.earnedStamp).toBe(true);
    expect(bondEv?.type === 'bond_xp_gained' && bondEv.pillar).toBe('CARE_TOUCH');
    expect(bondEv?.type === 'bond_xp_gained' && bondEv.fulfilledDesire).toBe(true);
    expect(brachio.profile.bondV3.stampsToday).toContain('CARE_TOUCH');
    expect(brachio.profile.bondV3.desiresRewardedToday).toBe(1);
    expect(events.some((e) => e.type === 'thought_fulfilled')).toBe(true);
    expect(brachio.getSnapshot(area).activeDesireCategory).toBeNull();
    expect(brachio.getSnapshot(area).thoughtBubbleIsGolden).toBe(false);

    // 2. One-click triggerGroomPreen() (Fun drawer / keyboard) completes and awards CARE_TOUCH Cozy Stamp!
    const trikeProfile = createInitialProfileForSpecies('trike_baby');
    trikeProfile.hatched = true;
    const trike = new PetBrain(trikeProfile, { x: 0, z: 0 }, 0, () => 0.5);
    trike.state = 'IDLE';
    trike.drainEvents();
    expect(trike.triggerGroomPreen('frill')).toBe(true);
    const trikeEvents: ReturnType<PetBrain['drainEvents']> = [];
    for (let i = 0; i < 40; i++) {
      trike.update(0.05, area, playerPos);
      trikeEvents.push(...trike.drainEvents());
    }
    const trikeBond = trikeEvents.find((e) => e.type === 'bond_xp_gained');
    expect(trikeBond?.type === 'bond_xp_gained' && trikeBond.pillar).toBe('CARE_TOUCH');
    expect(trikeBond?.type === 'bond_xp_gained' && trikeBond.earnedStamp).toBe(true);
    expect(trike.profile.bondV3.stampsToday).toContain('CARE_TOUCH');

    // 3. Reverse cross-zone fulfillment: golden 'groom' (groom_brush) Desire fulfilled by petting head/belly!
    const pteroProfile = createInitialProfileForSpecies('ptero_mini');
    pteroProfile.hatched = true;
    pteroProfile.bondV3.stampsToday = ['FEED', 'PLAY', 'EXPRESS', 'COZY_SOCIAL'];
    // Unstamped candidates for ptero_mini are ['pet', 'groom']; rng() = 0.75 selects index 1 -> 'groom'!
    const ptero = new PetBrain(pteroProfile, { x: 0, z: 0 }, 0, () => 0.75);
    ptero.state = 'IDLE';
    for (let i = 0; i < 650; i++) {
      ptero.update(0.05, area, playerPos);
      if (ptero.getSnapshot(area).activeDesireCategory !== null) break;
    }
    expect(ptero.getSnapshot(area).activeDesireCategory).toBe('groom');
    expect(ptero.getSnapshot(area).thoughtBubble).toBe('groom_brush');
    expect(ptero.getSnapshot(area).thoughtBubbleIsGolden).toBe(true);
    ptero.drainEvents();

    const pteroEvents: ReturnType<PetBrain['drainEvents']> = [];
    for (let i = 0; i < 28; i++) {
      ptero.applyPetting('head', 0.05, 0.008);
      ptero.update(0.05, area, playerPos);
      pteroEvents.push(...ptero.drainEvents());
    }
    const pteroBond = pteroEvents.find((e) => e.type === 'bond_xp_gained');
    expect(pteroBond?.type === 'bond_xp_gained' && pteroBond.fulfilledDesire).toBe(true);
    expect(pteroBond?.type === 'bond_xp_gained' && pteroBond.earnedStamp).toBe(true);
    expect(ptero.profile.bondV3.stampsToday).toContain('CARE_TOUCH');
    expect(ptero.getSnapshot(area).activeDesireCategory).toBeNull();

    // 4. Two deliberate quick pats (registerQuickPat) earn CARE_TOUCH without allowing a single-click exploit
    const patProfile = createInitialProfileForSpecies('rex_baby');
    patProfile.hatched = true;
    const patBrain = new PetBrain(patProfile, { x: 0, z: 0 }, 0, () => 0.5);
    patBrain.state = 'IDLE';
    patBrain.drainEvents();
    expect(patBrain.registerQuickPat('head')).toBe(false);
    expect(patBrain.profile.bondV3.stampsToday).not.toContain('CARE_TOUCH');
    expect(patBrain.registerQuickPat('head')).toBe(true);
    expect(patBrain.profile.bondV3.stampsToday).toContain('CARE_TOUCH');

    // 5. Gently stroking a sleeping dino awards CARE_TOUCH without waking it!
    const sleepProfile = createInitialProfileForSpecies('brachio_baby');
    sleepProfile.hatched = true;
    const sleepBrain = new PetBrain(sleepProfile, { x: 0, z: 0 }, 0, () => 0.5);
    sleepBrain.state = 'SLEEPING';
    sleepBrain.drainEvents();
    for (let i = 0; i < 16; i++) {
      sleepBrain.applyPetting('head', 0.05, 0.01);
      sleepBrain.update(0.05, area, playerPos);
    }
    expect(sleepBrain.state).toBe('SLEEPING');
    expect(sleepBrain.profile.bondV3.stampsToday).toContain('CARE_TOUCH');
  });

  it('clears white pet_heart mood bubble when petting after full session (even when satiated or on cooldown) and does not immediately re-pop pet_heart', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const playerPos = { x: 0, z: 1.4 };

    // 1. Satiated white pet_heart mood bubble (trike_baby Lv 2, all 5 stamps earned, charges spent):
    //    Petting must emit thought_fulfilled and keep pet_heart cleared (no frame-1 snap-back or 14s loop!).
    const profile = createInitialProfileForSpecies('trike_baby');
    profile.hatched = true;
    profile.bondLevel = 2;
    profile.bondXp = 220;
    profile.bondV3.stampsToday = ['CARE_TOUCH', 'FEED', 'PLAY', 'EXPRESS', 'COZY_SOCIAL'];
    profile.bondV3.desiresRewardedToday = 4;
    profile.bondV3.charges.pet = 0;
    profile.bondV3.charges.groom = 0;

    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.5);
    brain.state = 'IDLE';
    brain.moods.affection = 0.92;
    brain.moods.hunger = 0.25;
    brain.moods.sleepiness = 0.2;
    brain.moods.playfulness = 0.55;
    brain.moods.curiosity = 0.45;

    for (let i = 0; i < 200; i++) {
      brain.update(0.05, area, playerPos);
      if (brain.getSnapshot(area).thoughtBubble === 'pet_heart') break;
    }
    const beforeSnap = brain.getSnapshot(area);
    expect(beforeSnap.thoughtBubble).toBe('pet_heart');
    expect(beforeSnap.thoughtBubbleIsGolden).toBe(false);
    brain.drainEvents();

    const petEvents: ReturnType<PetBrain['drainEvents']> = [];
    for (let i = 0; i < 20; i++) {
      brain.applyPetting(i % 2 === 0 ? 'frill' : 'head', 0.05, 0.01);
      brain.update(0.05, area, playerPos);
      petEvents.push(...brain.drainEvents());
    }

    expect(petEvents.some((e) => e.type === 'thought_fulfilled')).toBe(true);
    // Warm affectionate facial mood stays intact while ambient pet_heart bubble stays satisfied!
    expect(brain.moods.affection).toBeGreaterThanOrEqual(0.9);

    let reappearedPetHeartAtSec: number | null = null;
    for (let i = 0; i < 1200; i++) {
      // Observe 60 seconds after petting
      brain.update(0.05, area, playerPos);
      if (brain.getSnapshot(area).thoughtBubble === 'pet_heart') {
        reappearedPetHeartAtSec = (i + 1) * 0.05;
        break;
      }
    }
    expect(reappearedPetHeartAtSec).toBeNull();

    // 2. Quick-patting twice while satiated also clears a white stamp_hint pet_heart and returns true!
    expect(brain.showStampHintBubble('CARE_TOUCH')).toBe('pet_heart');
    brain.drainEvents();
    expect(brain.registerQuickPat('head')).toBe(false);
    expect(brain.registerQuickPat('head')).toBe(true);
    const quickEvents = brain.drainEvents();
    expect(quickEvents.some((e) => e.type === 'thought_fulfilled')).toBe(true);

    // 3. Even if the player petted <6s earlier (strictly inside pet's 6s minCooldownSec), a freshly
    //    spawned golden pet_heart Desire is STILL fulfilled immediately without being dropped by onCooldown!
    const desireProfile = createInitialProfileForSpecies('trike_baby');
    desireProfile.hatched = true;
    desireProfile.bondV3.stampsToday = ['CARE_TOUCH', 'FEED', 'PLAY', 'EXPRESS', 'COZY_SOCIAL'];
    desireProfile.bondV3.desiresRewardedToday = 4; // Hold desire spawn until after initial 26s warmup
    const desireBrain = new PetBrain(desireProfile, { x: 0, z: 0 }, 0, () => 0.01);
    desireBrain.state = 'IDLE';
    desireBrain.moods.curiosity = 0.3;
    desireBrain.moods.playfulness = 0.3;
    desireBrain.moods.affection = 0.3;
    desireBrain.moods.hunger = 0.2;
    desireBrain.moods.sleepiness = 0.2;
    for (let i = 0; i < 520; i++) desireBrain.update(0.05, area, playerPos); // 26s: desireCooldownTimer === 0
    // Regular pet bout sets lastCategoryBoutSec.pet right now
    for (let i = 0; i < 16; i++) {
      desireBrain.applyPetting('head', 0.05, 0.01);
      desireBrain.update(0.05, area, playerPos);
    }
    // Enable Desire spawning and wait <= 4.5s (strictly inside pet's 6s minCooldownSec!)
    desireBrain.profile.bondV3.desiresRewardedToday = 0;
    desireBrain.profile.bondV3.stampsToday = ['FEED', 'PLAY', 'EXPRESS', 'COZY_SOCIAL'];
    let waitedSec = 0;
    for (let i = 0; i < 90; i++) {
      desireBrain.update(0.05, area, playerPos);
      waitedSec += 0.05;
      if (desireBrain.getSnapshot(area).activeDesireCategory !== null) break;
    }
    expect(waitedSec).toBeLessThan(5.0);
    expect(desireBrain.getSnapshot(area).activeDesireCategory).toBe('pet');
    // Re-mark CARE_TOUCH as already stamped so ONLY the active Desire (not an unearned stamp) bypasses cooldown
    desireBrain.profile.bondV3.stampsToday = ['CARE_TOUCH', 'FEED', 'PLAY', 'EXPRESS', 'COZY_SOCIAL'];
    desireBrain.drainEvents();
    const dEvents: ReturnType<PetBrain['drainEvents']> = [];
    for (let i = 0; i < 16; i++) {
      desireBrain.applyPetting('head', 0.05, 0.01);
      desireBrain.update(0.05, area, playerPos);
      dEvents.push(...desireBrain.drainEvents());
    }
    expect(dEvents.some((e) => e.type === 'thought_fulfilled')).toBe(true);
    expect(desireBrain.getSnapshot(area).activeDesireCategory).toBeNull();
  });

  it('performs Pterodactyl Phase 1 aerial stunts: osprey talon_snatch on treasure, hand-perch flare, and flyby buzz', () => {
    const profile = createInitialProfileForSpecies('ptero_mini');
    profile.hatched = true;
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.commandTakeoff(area);
    for (let i = 0; i < 20; i++) brain.update(0.05, area, { x: 0, z: 1.5 });
    brain.drainEvents();

    // 1. High-altitude treasure stoop -> osprey talon_snatch
    brain.y = 1.45;
    brain.setTreasureStimulus({
      active: true,
      carriedByTalons: false,
      heldByUser: false,
      x: 0.9,
      y: 0.12,
      z: -0.5,
    });
    expect(brain.state).toBe('TREASURE_SWOOP');
    let sawStoop = false;
    let sawTalonSnatch = false;
    let sawWhoosh = false;
    let pickedUp = false;
    for (let i = 0; i < 120; i++) {
      brain.update(0.03, area, { x: 0, z: 1.5 });
      const clip = brain.getActiveClip();
      if (brain.state === 'TREASURE_SWOOP' && clip === 'fish_dive_stoop') sawStoop = true;
      if (brain.state === 'TREASURE_SWOOP' && clip === 'talon_snatch') sawTalonSnatch = true;
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'fish_dive_whoosh') sawWhoosh = true;
        if (ev.type === 'treasure_pickup') pickedUp = true;
      }
      if (pickedUp) break;
    }
    expect(sawStoop).toBe(true);
    expect(sawTalonSnatch).toBe(true);
    expect(sawWhoosh).toBe(true);
    expect(pickedUp).toBe(true);

    // 2. Approach hand perch: falcon stoop from above -> air-brake flare ('land') right before touchdown
    brain.setTreasureStimulus(null);
    brain.x = -0.8;
    brain.y = 1.45;
    brain.z = -0.6;
    brain.setHandPerchOffers(null, {
      side: 'right',
      offered: true,
      x: 0.1,
      y: 0.85,
      z: 0.5,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    });
    expect(brain.state).toBe('APPROACH_HAND_PERCH');
    let sawHandStoop = false;
    let sawHandFlare = false;
    for (let i = 0; i < 120 && brain.state === 'APPROACH_HAND_PERCH'; i++) {
      brain.update(0.03, area, { x: 0, z: 1.5 });
      const clip = brain.getActiveClip();
      if (clip === 'fish_dive_stoop') sawHandStoop = true;
      if (clip === 'land') sawHandFlare = true;
    }
    expect(sawHandStoop).toBe(true);
    expect(sawHandFlare).toBe(true);
    for (let i = 0; i < 40 && brain.state === 'LANDING'; i++) {
      brain.update(0.03, area, { x: 0, z: 1.5 });
    }
    expect(brain.state).toBe('HAND_PERCHED');

    // 3. Playdate BUDDY_FLYBY buzz uses swept-wing fish_dive_stoop + whoosh
    brain.setHandPerchOffers(null, null);
    for (let i = 0; i < 40 && brain.state !== 'FLY_PATROL'; i++) {
      brain.update(0.05, area, { x: 0, z: 1.5 });
    }
    brain.drainEvents();
    brain.x = -0.9;
    brain.y = 1.1;
    brain.z = -0.6;
    brain.startBuddyFlyby('rex_baby', 0.2, 0.0, 0.9, 0.4, area);
    expect(brain.state).toBe('BUDDY_FLYBY');
    expect(brain.getActiveClip()).toBe('fish_dive_stoop');
    brain.update(0.03, area, { x: 0, z: 1.5 });
    expect(brain.drainEvents().some((e) => e.type === 'fish_dive_whoosh')).toBe(true);
  });

  it('performs Phase 2 situation-aware Fetch (skid-brake, ptero aerial snatch, proud return, drop-bow) & Firefly (butt-wiggle, nose-stare, whiff giggle)', () => {
    // 1. Ground Fetch: wall-bounce heel-skid brake + proud parade_march return + playful_bow delivery
    const { brain, area } = makeHatchedIdleBrain();
    brain.setBallStimulus({ active: true, carried: false, x: 0, y: 0.05, z: -1.1 });
    for (let i = 0; i < 12; i++) brain.update(0.04, area, { x: 0, z: 1.4 });
    brain.drainEvents();
    // Simulate ball ricocheting sharply behind the sprinting Rex
    brain.setBallStimulus({ active: true, carried: false, x: brain.x, y: 0.05, z: brain.z + 1.0 });
    brain.update(0.04, area, { x: 0, z: 1.4 });
    expect(brain.getSnapshot(area).playFlourish).toBe('skid_brake');
    expect(brain.drainEvents().some((e) => e.type === 'fetch_skid_brake')).toBe(true);

    // Let Rex finish fetch & verify parade_march + playful_bow
    let sawParade = false;
    let sawDropBow = false;
    for (let i = 0; i < 200; i++) {
      brain.update(0.05, area, { x: 0, z: 1.4 });
      if (brain.state === 'FETCH_RETURN') {
        if (brain.getActiveClip() === 'parade_march') sawParade = true;
        if (brain.getActiveClip() === 'playful_bow') sawDropBow = true;
      }
      for (const ev of brain.drainEvents()) {
        if (ev.type === 'ball_pickup') {
          brain.setBallStimulus({ active: true, carried: true, x: brain.x, y: 0.2, z: brain.z });
        }
        if (ev.type === 'ball_drop') brain.setBallStimulus(null);
      }
      if (brain.state === 'HAPPY_HOP') break;
    }
    expect(sawParade).toBe(true);
    expect(sawDropBow).toBe(true);

    // 2. Pterodactyl Aerial Fetch snatches bouncing mid-air ball with fish_lunge_snap!
    const pProfile = createInitialProfileForSpecies('ptero_mini');
    pProfile.hatched = true;
    const pBrain = new PetBrain(pProfile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) pBrain.update(0.05, area, { x: 0, z: 1.4 });
    pBrain.setBallStimulus({ active: true, carried: false, x: 0.5, y: 0.55, z: -0.4 });
    let sawAerialLunge = false;
    for (let i = 0; i < 80 && pBrain.state === 'FETCH_CHASE'; i++) {
      pBrain.update(0.03, area, { x: 0, z: 1.4 });
      if (pBrain.getActiveClip() === 'fish_lunge_snap') sawAerialLunge = true;
    }
    expect(sawAerialLunge).toBe(true);
    expect(pBrain.state).toBe('FETCH_RETURN');

    // 3. Firefly Chaser: nose-stare comedy + butt-wiggle wind-up + near-miss whiff giggle!
    const { brain: fBrain } = makeHatchedIdleBrain();
    // Hover firefly right on snout -> nose_stare + curious_tilt
    fBrain.setFireflyStimulus({ active: true, x: fBrain.x, y: fBrain.y + 0.2, z: fBrain.z + 0.14 });
    fBrain.update(0.05, area, { x: 0, z: 1.4 });
    expect(fBrain.getActiveClip()).toBe('curious_tilt');
    expect(fBrain.getSnapshot(area).playFlourish).toBe('nose_stare');

    // Move to strike zone -> butt_wiggle -> pounce -> zip firefly high away -> whiff giggle!
    fBrain.setFireflyStimulus({ active: true, x: fBrain.x, y: fBrain.y + 0.18, z: fBrain.z + 0.42 });
    let sawButtWiggle = false;
    let sawWhiff = false;
    for (let i = 0; i < 60; i++) {
      fBrain.update(0.04, area, { x: 0, z: 1.4 });
      if (fBrain.getSnapshot(area).playFlourish === 'butt_wiggle') sawButtWiggle = true;
      if (fBrain.state === 'FIREFLY_POUNCE') {
        // Player playfully zips firefly upward out of reach mid-pounce!
        fBrain.setFireflyStimulus({ active: true, x: fBrain.x, y: fBrain.y + 0.95, z: fBrain.z + 0.85 });
      }
      for (const ev of fBrain.drainEvents()) {
        if (ev.type === 'firefly_whiff_giggle') sawWhiff = true;
      }
      if (sawWhiff) break;
    }
    expect(sawButtWiggle).toBe(true);
    expect(sawWhiff).toBe(true);
    expect(fBrain.getActiveClip()).toBe('tug_tumble');
  });

  it('performs Living Personality Pack behaviors: giant-bubble surprise, Brachio cheek-puff inhale, Ptero bubble snap, bowling aim & strike/stubborn-pin comedy, hop coil, and sniff/zoomie wanders', () => {
    // 1. Giant-bubble surprise giggle on Rex + Brachio cheek-puff inhale + Ptero mid-air fish_lunge_snap
    const { brain: rex, area } = makeHatchedIdleBrain();
    rex.setBubbleStimulus({
      id: 41,
      x: rex.x + 0.16,
      y: 0.34,
      z: rex.z + 0.14,
      radius: 0.075,
      sizeTier: 'giant',
    });
    let sawGiantSurpriseClip = false;
    let sawGiantSurpriseFlourish = false;
    for (let i = 0; i < 30; i++) {
      rex.update(0.05, area, { x: 0, z: 1.4 });
      const snap = rex.getSnapshot(area);
      if (snap.state === 'BUBBLE_POP' && snap.clip === 'startle_giggle') sawGiantSurpriseClip = true;
      if (snap.playFlourish === 'bubble_surprise') sawGiantSurpriseFlourish = true;
    }
    expect(sawGiantSurpriseClip).toBe(true);
    expect(sawGiantSurpriseFlourish).toBe(true);

    const bProfile = createInitialProfileForSpecies('brachio_baby');
    bProfile.hatched = true;
    const brachio = new PetBrain(bProfile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 25; i++) brachio.update(0.05, area, { x: 0, z: 1.4 });
    brachio.setBubbleStimulus({
      id: 42,
      x: brachio.x + 0.14,
      y: 0.52,
      z: brachio.z + 0.14,
      radius: 0.054,
      sizeTier: 'medium',
    });
    let sawPuffInhale = false;
    for (let i = 0; i < 30; i++) {
      brachio.update(0.05, area, { x: 0, z: 1.4 });
      if (brachio.getSnapshot(area).playFlourish === 'bubble_puff_inhale') sawPuffInhale = true;
    }
    expect(sawPuffInhale).toBe(true);

    const pProfile = createInitialProfileForSpecies('ptero_mini');
    pProfile.hatched = true;
    const ptero = new PetBrain(pProfile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 22; i++) ptero.update(0.05, area, { x: 0, z: 1.4 });
    ptero.commandTakeoff(area);
    for (let i = 0; i < 20; i++) ptero.update(0.05, area, { x: 0, z: 1.4 });
    ptero.setBubbleStimulus({
      id: 43,
      x: ptero.x + 0.35,
      y: ptero.y + 0.05,
      z: ptero.z + 0.1,
      radius: 0.06,
      sizeTier: 'medium',
    });
    let sawPteroBubbleSnap = false;
    for (let i = 0; i < 40 && ptero.state === 'BUBBLE_CHASE'; i++) {
      ptero.update(0.03, area, { x: 0, z: 1.4 });
      if (ptero.getActiveClip() === 'fish_lunge_snap') sawPteroBubbleSnap = true;
    }
    expect(sawPteroBubbleSnap).toBe(true);

    // 2. Trike Melon Bowling: aim scrape -> spar_boop -> bowl_watch + 3-pin Strike spin vs 2-pin stubborn-pin tilt
    const tProfile = createInitialProfileForSpecies('trike_baby');
    tProfile.hatched = true;
    const trike = new PetBrain(tProfile, { x: 0, z: 0 }, 0, () => 0.4);
    for (let i = 0; i < 25; i++) trike.update(0.05, area, { x: 0, z: 1.4 });
    trike.setMelonStimulus({
      active: true,
      heldByUser: false,
      x: 0.32,
      y: 0.062,
      z: 0.0,
      moving: false,
      targetBlockX: 1.15,
      targetBlockZ: 0.0,
    });
    let sawAimPaw = false;
    let sawBowlWatch = false;
    for (let i = 0; i < 70; i++) {
      trike.update(0.04, area, { x: 0, z: 1.4 });
      const snap = trike.getSnapshot(area);
      if (snap.state === 'MELON_NUDGE' && snap.clip === 'spar_paw') sawAimPaw = true;
      if (snap.playFlourish === 'bowl_watch') sawBowlWatch = true;
      if (sawBowlWatch) break;
    }
    expect(sawAimPaw).toBe(true);
    expect(sawBowlWatch).toBe(true);
    // 3-pin full strike right during bowl_watch -> showstopper trick_spin celebration!
    trike.notifyMelonStrike(3, 1.15, 0.08, 0);
    expect(trike.state).toBe('TRICK');
    expect(trike.getActiveClip()).toBe('trick_spin');
    // Finish celebration -> test 2-pin stubborn-pin puzzled curious_tilt!
    trike.setMelonStimulus(null);
    for (let i = 0; i < 40; i++) trike.update(0.05, area, { x: 0, z: 1.4 });
    trike.notifyMelonStrike(2, 1.15, 0.08, 0);
    expect(trike.state).toBe('TRICK');
    expect(trike.getActiveClip()).toBe('curious_tilt');

    // 3. Couch/Table Hop Launch Anticipation Coil (stalk_crouch + hop_coil flourish before HOP_UP)
    const hopArea = createDefaultPlaypen(0, 0, 0, 2.2);
    hopArea.obstacles.push({
      id: 'mock_sofa',
      label: 'couch',
      minX: -1.0,
      maxX: 1.0,
      minZ: -1.9,
      maxZ: -1.2,
      height: 0.44,
    });
    rebuildHopSurfaces(hopArea);
    const { brain: hopper } = makeHatchedIdleBrain();
    expect(hopper.hopToSurface(hopArea, 'mock_sofa', { x: 0, z: -1.55 })).toBe(true);
    let sawHopCoil = false;
    let sawHopUp = false;
    for (let i = 0; i < 160; i++) {
      hopper.update(0.04, hopArea, { x: 0, z: 1.5 });
      const snap = hopper.getSnapshot(hopArea);
      if (snap.state === 'HOP_APPROACH' && snap.playFlourish === 'hop_coil' && snap.clip === 'stalk_crouch') {
        sawHopCoil = true;
      }
      if (snap.state === 'HOP_UP') {
        sawHopUp = true;
        break;
      }
    }
    expect(sawHopCoil).toBe(true);
    expect(sawHopUp).toBe(true);

    // 4. Living Wander Personality: curious/hungry floor wander triggers sniff_explore flourish
    const sniffProfile = createInitialProfileForSpecies('rex_baby');
    sniffProfile.hatched = true;
    const sniffer = new PetBrain(sniffProfile, { x: 0, z: 0 }, 0, () => 0.95);
    for (let i = 0; i < 25; i++) sniffer.update(0.05, area, { x: 0, z: 2.8 });
    sniffer.moods.curiosity = 0.85;
    sniffer.moods.playfulness = 0.2;
    sniffer.moods.sleepiness = 0.1;
    let sawSniffWander = false;
    for (let i = 0; i < 120; i++) {
      sniffer.update(0.05, area, { x: 0, z: 2.8 });
      if (sniffer.getSnapshot(area).playFlourish === 'sniff_explore') {
        sawSniffWander = true;
        break;
      }
    }
    expect(sawSniffWander).toBe(true);
  });
});
