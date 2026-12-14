import { describe, expect, it } from 'vitest';
import {
  computeRopeTension01,
  sampleTugRopeCurve,
  TUG_CURVE_SEGMENTS,
  TUG_ROPE_FLOOR_RADIUS,
  TugRopeSim,
} from '../../../src/core/sims/tugRopeSim.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import {
  getDesireActionTarget,
  getPlayToysForSpecies,
  getPortraitMicroBadge,
} from '../../../src/core/hud/kidMenu.ts';
import { PlaydateDirector, type PlaydateMember } from '../../../src/core/gameplay/playdateDirector.ts';

function makeHatchedBrain(speciesId: 'rex_baby' | 'trike_baby' | 'brachio_baby' | 'ptero_mini') {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
  brain.setNestPosition(0, 0, 0);
  brain.state = 'IDLE';
  brain.x = 0;
  brain.y = 0;
  brain.z = 0;
  return brain;
}

describe('Baby T-Rex Dino Tug-of-War Rope', () => {
  it('simulates invite -> bite -> tension build -> player pop win cleanly', () => {
    const sim = new TugRopeSim();
    sim.startPlayerInvite({ x: 0, y: 0.35, z: 0.4 }, 0);
    expect(sim.mode).toBe('held_invite');

    sim.startPlayerTug({ x: 0, y: 0.28, z: 0 });
    expect(sim.mode).toBe('tug_player');

    // Pull steadily away from Rex until pop-win triggers!
    let popped = false;
    let sawCreak = false;
    for (let i = 0; i < 120; i++) {
      sim.setPlayerAnchor({ x: Math.sin(i * 0.25) * 0.12, y: 0.32, z: 0.52 }, 0);
      const events = sim.update(0.03, 0, { x: 0, y: 0.28, z: 0 }, null);
      for (const ev of events) {
        if (ev.type === 'tug_creak') sawCreak = true;
        if (ev.type === 'tug_player_pop_win') popped = true;
      }
      if (popped) break;
    }

    expect(sawCreak).toBe(true);
    expect(popped).toBe(true);
    // After popping free, the rope stays ready in the player's hand for Round 2!
    expect(sim.mode).toBe('held_invite');
  });

  it('triggers hilarious Rex rump-tumble win when player lets go mid-tug', () => {
    const sim = new TugRopeSim();
    sim.startPlayerInvite({ x: 0, y: 0.32, z: 0.45 }, 0);
    sim.startPlayerTug({ x: 0, y: 0.28, z: 0 });

    // Tug long enough (>= 0.52s) with meaningful tension
    for (let i = 0; i < 25; i++) {
      sim.setPlayerAnchor({ x: 0, y: 0.32, z: 0.44 }, 0);
      sim.update(0.03, 0, { x: 0, y: 0.28, z: 0 }, null);
    }

    const res = sim.releasePlayerHold(0, 0);
    expect(res).toBe('rex_tumble_win');
    expect(sim.mode).toBe('carried_rex');
  });

  it('clamps sagging catenary rope points safely above floorY + radius and straightens under tension', () => {
    const slackOut = new Float32Array((TUG_CURVE_SEGMENTS + 1) * 3);
    const tautOut = new Float32Array((TUG_CURVE_SEGMENTS + 1) * 3);
    const floorY = 0.1;

    sampleTugRopeCurve({ x: 0, y: 0.14, z: 0 }, { x: 0, y: 0.14, z: 0.24 }, 0, floorY, 0, 0, slackOut);
    sampleTugRopeCurve({ x: 0, y: 0.28, z: 0 }, { x: 0, y: 0.28, z: 0.52 }, 0.95, floorY, 0, 0, tautOut);

    const midIdx = Math.floor(TUG_CURVE_SEGMENTS / 2) * 3 + 1;
    for (let i = 1; i < TUG_CURVE_SEGMENTS; i++) {
      expect(slackOut[i * 3 + 1]).toBeGreaterThanOrEqual(floorY + TUG_ROPE_FLOOR_RADIUS - 1e-5);
    }
    expect(tautOut[midIdx]).toBeGreaterThan(0.27);
    expect(computeRopeTension01(0.2)).toBe(0);
    expect(computeRopeTension01(0.56)).toBe(1);
  });

  it('drives PetBrain through TUG_APPROACH -> TUG_PULL -> TUG_TUMBLE -> TUG_RETURN with Bonding v3 reward', () => {
    const area = createDefaultPlaypen(0, 0, 0);
    const rex = makeHatchedBrain('rex_baby');
    const playerPos = { x: 0, z: 1.0 };

    rex.setTugRopeStimulus({
      active: true,
      mode: 'held_invite',
      x: 0,
      y: 0.28,
      z: 0.35,
      playerEndX: 0,
      playerEndY: 0.32,
      playerEndZ: 0.52,
      tension01: 0.1,
      liftFactor01: 0,
    });
    expect(rex.state).toBe('TUG_APPROACH');

    // Advance past 0.34s stalk telegraph -> bite -> TUG_PULL!
    let bit = false;
    for (let i = 0; i < 30; i++) {
      rex.update(0.03, area, playerPos);
      const evs = rex.drainEvents();
      if (evs.some((e) => e.type === 'tug_bite')) bit = true;
      if (rex.state === 'TUG_PULL') break;
    }
    expect(bit).toBe(true);
    expect(rex.state).toBe('TUG_PULL');

    // Pull hard -> floor skid dust + fierce clip!
    rex.setTugRopeStimulus({
      active: true,
      mode: 'tug_player',
      x: rex.x,
      y: 0.28,
      z: rex.z,
      playerEndX: 0,
      playerEndY: 0.34,
      playerEndZ: 0.72,
      tension01: 0.85,
      liftFactor01: 0.4,
    });
    const pullSnap = rex.getSnapshot(area);
    expect(pullSnap.clip).toBe('tug_pull');
    expect(pullSnap.tugTension01).toBeGreaterThan(0.7);
    expect(pullSnap.tugLift01).toBeCloseTo(0.4, 2);

    let sawDust = false;
    for (let i = 0; i < 20; i++) {
      rex.update(0.03, area, playerPos);
      const evs = rex.drainEvents();
      if (evs.some((e) => e.type === 'tug_skid_dust')) sawDust = true;
    }
    expect(sawDust).toBe(true);

    // Player releases mid-tug -> TUG_TUMBLE (2.00s) -> butt-plop event -> TUG_RETURN -> drop!
    const bpBefore = rex.profile.bondXp;
    rex.notifyTugRexTumbleWin();
    expect(rex.state).toBe('TUG_TUMBLE');
    expect(rex.getSnapshot(area).clip).toBe('tug_tumble');
    expect(rex.profile.bondXp).toBeGreaterThan(bpBefore);

    let sawPlop = false;
    for (let i = 0; i < 80; i++) {
      rex.update(0.03, area, playerPos);
      const evs = rex.drainEvents();
      if (evs.some((e) => e.type === 'tug_tumble_plop')) sawPlop = true;
      if (rex.state === 'TUG_RETURN') break;
    }
    expect(sawPlop).toBe(true);
    expect(rex.state).toBe('TUG_RETURN');
    expect(rex.carryingTugRope).toBe(true);
  });

  it('wires KidMenu slot 2, Desire targeting, Portrait badge, and Playdate Dino-vs-Dino tug', () => {
    expect(getPlayToysForSpecies('rex_baby')).toEqual(['tug_rope', 'ball']);
    expect(getDesireActionTarget('play_tug_rope', 'desire', { speciesId: 'rex_baby' })).toEqual({
      dockSlot: 'play_toy',
      trayTool: 'tug_rope',
    });
    expect(
      getPortraitMicroBadge({
        hatched: true,
        state: 'TUG_PULL',
        mood: 'playful',
        thoughtBubble: null,
        thoughtBubbleSource: null,
      }),
    ).toEqual({ emoji: '🪢', tone: 'love' });

    const director = new PlaydateDirector(() => 0.4);
    const rex = makeHatchedBrain('rex_baby');
    const trike = makeHatchedBrain('trike_baby');
    rex.x = -0.28;
    rex.z = 0;
    trike.x = 0.28;
    trike.z = 0;
    const members: PlaydateMember[] = [
      { speciesId: 'rex_baby', brain: rex },
      { speciesId: 'trike_baby', brain: trike },
    ];
    const buddy = director.tryStartBuddyTug(members, 0, 0);
    expect(buddy).toBe('trike_baby');
    expect(rex.state).toBe('TUG_PULL');
    expect(trike.state).toBe('TUG_PULL');
  });

  it('never loops picking up a resting floor rope and silences immediately on dismiss/tool switch', () => {
    const area = createDefaultPlaypen(0, 0, 0);
    const rex = makeHatchedBrain('rex_baby');
    const sim = new TugRopeSim();
    const playerPos = { x: 0, z: 1.0 };

    // A passive resting floor rope must NOT re-trigger TUG_APPROACH or bite/drop audio loops!
    rex.setTugRopeStimulus({
      active: true,
      mode: 'floor_rest',
      x: 0.2,
      y: 0.02,
      z: 0.2,
      playerEndX: 0.2,
      playerEndY: 0.02,
      playerEndZ: 0.2,
      tension01: 0,
      liftFactor01: 0,
    });
    expect(rex.state).toBe('IDLE');

    // Stopping cleanly mid-tug (e.g. switching tools away from tug_rope) must exit TUG_PULL & emit zero creaks!
    sim.startPlayerInvite({ x: 0, y: 0.32, z: 0.45 }, 0);
    sim.startPlayerTug({ x: 0, y: 0.28, z: 0 });
    rex.setTugRopeStimulus({
      active: true,
      mode: 'held_invite',
      x: 0,
      y: 0.28,
      z: 0.3,
      playerEndX: 0,
      playerEndY: 0.32,
      playerEndZ: 0.45,
      tension01: 0.6,
      liftFactor01: 0,
    });
    for (let i = 0; i < 20; i++) {
      rex.update(0.03, area, playerPos);
    }
    sim.reset();
    rex.stopTugCleanly();
    expect(rex.state).toBe('IDLE');
    expect(rex.carryingTugRope).toBe(false);
    expect(sim.update(0.05, 0, { x: 0, y: 0.28, z: 0 }, null)).toEqual([]);
  });

  it('tracks buddyEligible, zero-GC getStimulus() null on floor_rest, and floor ray hit-testing directly in TugRopeSim', () => {
    const sim = new TugRopeSim();
    expect(sim.getStimulus()).toBeNull();
    expect(sim.isBuddyEligible()).toBe(false);

    // Held invite emits zero-GC stimulus and is not buddy-eligible
    sim.startPlayerInvite({ x: 0, y: 0.35, z: 0.4 }, 0);
    const s1 = sim.getStimulus();
    const s2 = sim.getStimulus();
    expect(s1).not.toBeNull();
    expect(s1).toBe(s2);
    expect(s1?.mode).toBe('held_invite');
    expect(sim.isBuddyEligible()).toBe(false);

    // Player releasing invite cleanly onto floor enables buddyEligible once, silences getStimulus(), and allows ray re-grab
    expect(sim.releasePlayerHold(0, 0)).toBe('dropped');
    expect(sim.mode).toBe('floor_rest');
    expect(sim.isBuddyEligible()).toBe(true);
    expect(sim.getStimulus()).toBeNull();
    expect(sim.hitTestFloorRay(0, 0.06, 1.0, 0, 0, -1, 0.2)).toBe(true);
    expect(sim.hitTestFloorRay(0, 0.06, 1.0, 0, 0, 1, 0.2)).toBe(false);

    // Rex-dropped floor rope (allowPlaydateBuddyTug = false) is NOT buddy-eligible
    sim.placeOnFloor({ x: 0.2, y: 0, z: -0.3 }, 0, 0, false);
    expect(sim.isBuddyEligible()).toBe(false);
    expect(sim.getStimulus()).toBeNull();
  });
});
