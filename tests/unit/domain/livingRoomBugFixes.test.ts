import { describe, expect, it } from 'vitest';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { isPointOnHighRoost, type RoomPlayArea } from '../../../src/core/navigation/roomGraph.ts';
import { buildDesktopMockPlayArea } from '../../../src/xr/spatial/mockRoomBuilder.ts';

function makeHatchedBrain(
  speciesId: 'rex_baby' | 'ptero_mini' | 'trike_baby' | 'brachio_baby',
  x = 0,
  z = 0.65,
  rngVal = 0.5,
): PetBrain {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => rngVal);
  brain.x = x;
  brain.y = 0;
  brain.z = z;
  brain.state = 'IDLE';
  return brain;
}

function stepFrames(
  brain: PetBrain,
  area: RoomPlayArea,
  frames: number,
  dt = 1 / 30,
  playerPos = { x: 0, z: 1.35 },
): void {
  for (let i = 0; i < frames; i++) {
    brain.update(dt, area, playerPos);
  }
}

describe('3D Living Room bug regressions (Ptero roosting, A1 solid table, B1 furniture toy capture)', () => {
  it('keeps HIGH_ROOSTED ptero_mini pinned on mock_wall_shelf and mock_sofa_back without mid-air floor extrication', () => {
    const area = buildDesktopMockPlayArea(1, true);
    for (const roost of area.highRoosts) {
      const ptero = makeHatchedBrain('ptero_mini', 0, 0.5);
      expect(ptero.commandHighRoost(area, roost.id)).toBe(true);

      // Step until Ptero finishes takeoff -> fly -> land on the high roost
      let reachedRoost = false;
      for (let i = 0; i < 240; i++) {
        ptero.update(1 / 30, area, { x: 0, z: 1.4 });
        if (ptero.state === 'HIGH_ROOSTED') {
          reachedRoost = true;
          break;
        }
      }
      expect(reachedRoost).toBe(true);
      expect(ptero.currentRoostId).toBe(roost.id);

      // Hold for 120 frames (~4s): floor self-extrication must NEVER push Ptero forward into mid-air!
      let stayedOnRoost = true;
      let maxRoostYErr = 0;
      for (let i = 0; i < 120; i++) {
        ptero.update(1 / 30, area, { x: 0, z: 1.4 });
        if (ptero.state === 'HIGH_ROOSTED') {
          if (!isPointOnHighRoost(roost, ptero.x, ptero.z, 0.14)) stayedOnRoost = false;
          maxRoostYErr = Math.max(maxRoostYErr, Math.abs(ptero.y - roost.y));
        }
      }
      expect(stayedOnRoost).toBe(true);
      expect(maxRoostYErr).toBeLessThan(0.02);
    }
  });

  it('returns roosted ptero_mini to HIGH_ROOSTED after petting/tricks and launches into flight if displaced off roost', () => {
    const area = buildDesktopMockPlayArea(1, true);
    const shelf = area.highRoosts.find((r) => r.id === 'mock_wall_shelf')!;
    const ptero = makeHatchedBrain('ptero_mini', 0, 0.5);
    ptero.commandHighRoost(area, shelf.id);
    for (let i = 0; i < 240 && ptero.state !== 'HIGH_ROOSTED'; i++) {
      ptero.update(1 / 30, area, { x: 0, z: 1.4 });
    }
    expect(ptero.state).toBe('HIGH_ROOSTED');

    // 1. Petting while perched on the high shelf must return to HIGH_ROOSTED (not IDLE/WANDER in mid-air!)
    ptero.applyPetting('head', 0.25, 0.12);
    expect(ptero.state).toBe('PETTED');
    for (let i = 0; i < 60 && ptero.state === 'PETTED'; i++) {
      ptero.update(1 / 30, area, { x: 0, z: 1.4 });
    }
    expect(ptero.state).toBe('HIGH_ROOSTED');
    expect(ptero.currentRoostId).toBe(shelf.id);
    expect(isPointOnHighRoost(shelf, ptero.x, ptero.z, 0.14)).toBe(true);

    // 2. Performing a trick while roosted must also return cleanly to HIGH_ROOSTED
    ptero.performTrick('curious_tilt', false);
    expect(ptero.state).toBe('TRICK');
    for (let i = 0; i < 120 && ptero.state === 'TRICK'; i++) {
      ptero.update(1 / 30, area, { x: 0, z: 1.4 });
    }
    expect(ptero.state).toBe('HIGH_ROOSTED');
    expect(ptero.currentRoostId).toBe(shelf.id);

    // 3. Autonomous mind beats & Playdate buddy greet must NOT yank roosted Ptero into floor walking
    expect(ptero.startBuddyGreet('rex_baby', 0.2, 0.4)).toBe(false);
    expect(ptero.state).toBe('HIGH_ROOSTED');

    // 4. Structural invariant: if Ptero somehow gets displaced off the roost footprint into mid-air,
    //    PetBrain immediately clears currentRoostId and transitions into flight instead of standing in air!
    ptero.x = 0.0;
    ptero.z = -0.5; // well off shelf (shelf minZ=-2.14, maxZ=-1.90), still at y = 1.50
    ptero.update(1 / 30, area, { x: 0, z: 1.4 });
    expect(ptero.currentRoostId).toBeNull();
    expect(ptero.isFlyingState()).toBe(true);
  });

  it('flies roosted ptero_mini smoothly down to eat a floor treat instead of running in mid-air', () => {
    const area = buildDesktopMockPlayArea(1, true);
    const shelf = area.highRoosts.find((r) => r.id === 'mock_wall_shelf')!;
    const ptero = makeHatchedBrain('ptero_mini', 0, 0.5);
    ptero.commandHighRoost(area, shelf.id);
    for (let i = 0; i < 240 && ptero.state !== 'HIGH_ROOSTED'; i++) {
      ptero.update(1 / 30, area, { x: 0, z: 1.4 });
    }
    expect(ptero.state).toBe('HIGH_ROOSTED');

    const treat = { id: 1, type: 'berry' as const, x: 0.2, y: 0.036, z: 0.55, held: false };
    ptero.setTreatStimulus(treat);
    let ate = false;
    for (let i = 0; i < 260; i++) {
      ptero.update(1 / 30, area, { x: 0, z: 1.4 });
      if (ptero.state === 'EATING') {
        ate = true;
        break;
      }
    }
    expect(ate).toBe(true);
    expect(ptero.currentRoostId).toBeNull();
    expect(ptero.y).toBeLessThan(0.25);
  });

  it('A1: produces zero phantom crouch when walking beside solid mock_table, and cleanly exits UNDER_HIDE for treats/nap', () => {
    const area = buildDesktopMockPlayArea(1, true);

    // 1. Walking right beside mock_table (x = 0.78, facing +x toward mock_table at minX = 1.06) must NOT crouch!
    for (const species of ['rex_baby', 'trike_baby', 'brachio_baby'] as const) {
      const dino = makeHatchedBrain(species, 0.78, -0.45);
      dino.yaw = Math.PI / 2; // facing directly into mock_table
      stepFrames(dino, area, 12);
      expect(dino.getSnapshot(area).underTableCrouch).toBe(0);
    }

    // 2. Intentional hide under mock_table -> throwing a treat on open floor triggers HIDE_POUNCE_OUT and eats the treat!
    const rex = makeHatchedBrain('rex_baby', 0.4, 0.1);
    expect(rex.hideUnderTable(area, { x: 0, z: 1.4 })).toBe(true);
    for (let i = 0; i < 180 && rex.state !== 'UNDER_HIDE' && rex.state !== 'UNDER_PEEK'; i++) {
      rex.update(1 / 30, area, { x: 0, z: 1.4 });
    }
    expect(rex.state === 'UNDER_HIDE' || rex.state === 'UNDER_PEEK').toBe(true);

    const floorTreat = { id: 42, type: 'berry' as const, x: -0.2, y: 0.036, z: 0.5, held: false };
    rex.setTreatStimulus(floorTreat);
    expect(rex.state).toBe('HIDE_POUNCE_OUT');

    let ate = false;
    for (let i = 0; i < 220; i++) {
      rex.update(1 / 30, area, { x: 0, z: 1.4 });
      if (rex.state === 'EATING') {
        ate = true;
        break;
      }
    }
    expect(ate).toBe(true);

    // 3. Toggling bedtime during UNDER_HIDE / UNDER_PEEK also triggers HIDE_POUNCE_OUT and cleanly reaches SLEEPING!
    const sleepy = makeHatchedBrain('trike_baby', 0.4, 0.1);
    expect(sleepy.hideUnderTable(area, { x: 0, z: 1.4 })).toBe(true);
    for (let i = 0; i < 180 && sleepy.state !== 'UNDER_HIDE' && sleepy.state !== 'UNDER_PEEK'; i++) {
      sleepy.update(1 / 30, area, { x: 0, z: 1.4 });
    }
    expect(sleepy.state === 'UNDER_HIDE' || sleepy.state === 'UNDER_PEEK').toBe(true);
    sleepy.toggleNap(area);
    expect(sleepy.state).toBe('HIDE_POUNCE_OUT');
    let sleeping = false;
    for (let i = 0; i < 260; i++) {
      sleepy.update(1 / 30, area, { x: 0, z: 1.4 });
      if (sleepy.state === 'SLEEPING') {
        sleeping = true;
        break;
      }
    }
    expect(sleeping).toBe(true);
  });

  it('B1: rex_baby and trike_baby hop onto mock_table to capture a Fetch Ball and eat a Treat resting on top', () => {
    const area = buildDesktopMockPlayArea(1, true);
    const tableCenter = { x: 1.44, y: 0.48 + 0.053, z: -0.45 };

    for (const species of ['rex_baby', 'trike_baby'] as const) {
      // 1. Fetch ball on top of mock_table
      const dino = makeHatchedBrain(species, 0.2, 0.35);
      dino.setBallStimulus({
        active: true,
        x: tableCenter.x,
        y: tableCenter.y,
        z: tableCenter.z,
        carried: false,
      });

      let pickedUp = false;
      let hoppedOntoTable = false;
      for (let i = 0; i < 320; i++) {
        dino.update(1 / 30, area, { x: 0, z: 1.4 });
        if (dino.currentSurfaceId === 'mock_table') hoppedOntoTable = true;
        if (dino.carryingBall) {
          pickedUp = true;
          break;
        }
      }
      expect(hoppedOntoTable).toBe(true);
      expect(pickedUp).toBe(true);

      // 2. Treat on top of mock_table
      const eater = makeHatchedBrain(species, 0.2, 0.35);
      eater.setTreatStimulus({
        id: 7,
        type: 'berry',
        x: 1.44,
        y: 0.48 + 0.036,
        z: -0.45,
        held: false,
      });
      let ateOnTable = false;
      for (let i = 0; i < 320; i++) {
        eater.update(1 / 30, area, { x: 0, z: 1.4 });
        if (eater.state === 'EATING') {
          ateOnTable = true;
          break;
        }
      }
      expect(ateOnTable).toBe(true);
      expect(eater.currentSurfaceId).toBe('mock_table');
    }
  });

  it('B1: brachio_baby reaches across mock_table from the floor to capture a Fetch Ball and eat a Treat on top', () => {
    const area = buildDesktopMockPlayArea(1, true);

    // 1. Fetch ball on top of mock_table
    const brachioBall = makeHatchedBrain('brachio_baby', 0.2, 0.35);
    brachioBall.setBallStimulus({ active: true, x: 1.44, y: 0.48 + 0.053, z: -0.45, carried: false });
    let pickedUp = false;
    let sawUnreachable = false;
    for (let i = 0; i < 300; i++) {
      brachioBall.update(1 / 30, area, { x: 0, z: 1.4 });
      for (const ev of brachioBall.drainEvents()) {
        if (ev.type === 'target_unreachable') sawUnreachable = true;
      }
      if (brachioBall.carryingBall) {
        pickedUp = true;
        break;
      }
    }
    expect(pickedUp).toBe(true);
    expect(sawUnreachable).toBe(false);
    expect(brachioBall.currentSurfaceId).toBeNull();

    // 2. Treat on top of mock_table
    const brachioTreat = makeHatchedBrain('brachio_baby', 0.2, 0.35);
    brachioTreat.setTreatStimulus({
      id: 9,
      type: 'leaf_branch',
      x: 1.44,
      y: 0.48 + 0.036,
      z: -0.45,
      held: false,
    });
    let ate = false;
    for (let i = 0; i < 300; i++) {
      brachioTreat.update(1 / 30, area, { x: 0, z: 1.4 });
      if (brachioTreat.state === 'EATING') {
        ate = true;
        break;
      }
    }
    expect(ate).toBe(true);
    expect(brachioTreat.currentSurfaceId).toBeNull();
  });

  it('B1: handles Snowballs resting on mock_table via hop-up (rex/trike) and long-neck reach (brachio)', () => {
    const area = buildDesktopMockPlayArea(1, true);
    const tableSnowball = {
      id: 99,
      x: 1.44,
      y: 0.48 + 0.055,
      z: -0.45,
      vx: 0,
      vy: 0,
      vz: 0,
      radius: 0.055,
      mode: 'rolling' as const,
      growing: false,
      owner: 'player' as const,
      carrierSpecies: null,
    };

    const rex = makeHatchedBrain('rex_baby', 0.2, 0.35);
    rex.setSnowStimuli(tableSnowball, null);
    let rexInteracted = false;
    for (let i = 0; i < 320; i++) {
      rex.update(1 / 30, area, { x: 0, z: 1.4 });
      if (rex.state === 'SNOW_REACT' || rex.state === 'HAPPY_HOP') {
        rexInteracted = true;
        break;
      }
    }
    expect(rexInteracted).toBe(true);
    expect(rex.currentSurfaceId).toBe('mock_table');

    const brachio = makeHatchedBrain('brachio_baby', 0.2, 0.35);
    brachio.setSnowStimuli(tableSnowball, null);
    let brachioInteracted = false;
    for (let i = 0; i < 300; i++) {
      brachio.update(1 / 30, area, { x: 0, z: 1.4 });
      if (brachio.state === 'SNOW_REACT') {
        brachioInteracted = true;
        break;
      }
    }
    expect(brachioInteracted).toBe(true);
    expect(brachio.currentSurfaceId).toBeNull();
  });
});
