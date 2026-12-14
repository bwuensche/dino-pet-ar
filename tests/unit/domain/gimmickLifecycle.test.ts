import { describe, expect, it } from 'vitest';
import {
  ALL_GIMMICK_IDS,
  GIMMICK_CATALOG,
  GimmickCoordinator,
  KID_TOOL_TO_GIMMICK,
  QUICK_RING_TO_GIMMICK,
  type DismissReason,
  type GimmickId,
  type GimmickRuntimeAdapter,
  type GimmickTransitionContext,
  type LifecycleTrigger,
} from '../../../src/core/gameplay/gimmickCoordinator.ts';
import { KID_TOOL_META, type KidToolId } from '../../../src/core/hud/kidMenu.ts';
import { BRAIN_STATE_PRIORITY, PetBrain, type BrainState } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import { ALL_SPECIES_IDS, type SpeciesId } from '../../../src/core/domain/species.ts';
import { BowlingSim } from '../../../src/core/sims/bowlingSim.ts';
import { BubbleSim } from '../../../src/core/sims/bubbleSim.ts';
import { TugRopeSim } from '../../../src/core/sims/tugRopeSim.ts';

function makeHatchedBrain(speciesId: SpeciesId): PetBrain {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  profile.bondLevel = 8;
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.45);
  brain.setNestPosition(0, 0, 0);
  brain.state = 'IDLE';
  brain.x = 0.2;
  brain.y = 0;
  brain.z = 0.2;
  return brain;
}

interface RecordingAdapterState {
  adapter: GimmickRuntimeAdapter;
  teardowns: Array<{ id: GimmickId; reason: DismissReason }>;
  audioCancels: Array<{ id: GimmickId; reason: DismissReason }>;
  heldClears: GimmickId[];
  teardownCounts: Record<GimmickId, number>;
  resetCounts: () => void;
}

function createRecordingAdapter(): RecordingAdapterState {
  const teardowns: Array<{ id: GimmickId; reason: DismissReason }> = [];
  const audioCancels: Array<{ id: GimmickId; reason: DismissReason }> = [];
  const heldClears: GimmickId[] = [];
  const teardownCounts = {} as Record<GimmickId, number>;
  const teardown = {} as Record<GimmickId, (reason: DismissReason) => void>;

  for (const id of ALL_GIMMICK_IDS) {
    teardownCounts[id] = 0;
    teardown[id] = (reason) => {
      teardownCounts[id] += 1;
      teardowns.push({ id, reason });
    };
  }

  return {
    adapter: {
      teardown,
      cancelScopedAudio: (id, reason) => {
        audioCancels.push({ id, reason });
      },
      clearHeldInputIfMatches: (id) => {
        heldClears.push(id);
      },
    },
    teardowns,
    audioCancels,
    heldClears,
    teardownCounts,
    resetCounts: () => {
      teardowns.length = 0;
      audioCancels.length = 0;
      heldClears.length = 0;
      for (const id of ALL_GIMMICK_IDS) teardownCounts[id] = 0;
    },
  };
}

function makeAllSpeciesContext(leadSpeciesId: SpeciesId = 'rex_baby'): {
  brains: Record<SpeciesId, PetBrain>;
  ctx: GimmickTransitionContext;
} {
  const brains: Record<SpeciesId, PetBrain> = {
    rex_baby: makeHatchedBrain('rex_baby'),
    ptero_mini: makeHatchedBrain('ptero_mini'),
    trike_baby: makeHatchedBrain('trike_baby'),
    brachio_baby: makeHatchedBrain('brachio_baby'),
  };
  return {
    brains,
    ctx: {
      activeBrains: ALL_SPECIES_IDS.map((sid) => brains[sid]),
      activeSpeciesIds: [...ALL_SPECIES_IDS],
      leadSpeciesId,
      isPlaydateActive: true,
    },
  };
}

function pickConflictingToolFor(id: GimmickId): KidToolId {
  // Choose a play tool guaranteed to conflict with `id`
  if (id === 'fetch_ball') return 'firefly';
  return 'ball';
}

describe('GimmickCoordinator — Universal Table-Driven Lifecycle Invariants', () => {
  it('keeps ALL_GIMMICK_IDS, GIMMICK_CATALOG, KID_TOOL_TO_GIMMICK, QUICK_RING_TO_GIMMICK & BRAIN_STATE_PRIORITY exhaustive', () => {
    expect(Object.keys(GIMMICK_CATALOG).length).toBe(ALL_GIMMICK_IDS.length);
    expect(new Set(Object.keys(GIMMICK_CATALOG))).toEqual(new Set(ALL_GIMMICK_IDS));

    const mappedTools = (Object.keys(KID_TOOL_META) as KidToolId[]).map((toolId) => {
      expect(toolId in KID_TOOL_TO_GIMMICK).toBe(true);
      return KID_TOOL_TO_GIMMICK[toolId];
    });
    for (const mapped of mappedTools.filter((v): v is GimmickId => v !== null)) {
      expect(GIMMICK_CATALOG[mapped]).toBeDefined();
    }

    for (const mapped of Object.values(QUICK_RING_TO_GIMMICK).filter((v): v is GimmickId => v !== null)) {
      expect(GIMMICK_CATALOG[mapped]).toBeDefined();
    }

    for (const id of ALL_GIMMICK_IDS) {
      const spec = GIMMICK_CATALOG[id];
      for (const st of spec.brainStates) {
        expect(BRAIN_STATE_PRIORITY[st]).toBeDefined();
      }
    }
  });

  const persistentGimmicks = ALL_GIMMICK_IDS.filter(
    (id) => GIMMICK_CATALOG[id].policy.kind !== 'instant_action',
  );

  describe('Invariant 1: Clean dismissal across ALL global transitions with zero post-dismissal events', () => {
    const globalTriggers: readonly LifecycleTrigger[] = [
      'bedtime',
      'species_switch',
      'profile_reset',
      'egg_reset',
      'session_change',
    ];

    for (const id of persistentGimmicks) {
      const spec = GIMMICK_CATALOG[id];

      it(`${id}: cleanly deactivates, resets PetBrain, and stays silent for 6s across all global transitions & conflicting tool switch`, () => {
        const area = createDefaultPlaypen(0, 0, 0);
        const playerPos = { x: 0, z: 1.2 };

        for (const trigger of globalTriggers) {
          const rec = createRecordingAdapter();
          const coord = new GimmickCoordinator(rec.adapter);
          const { brains, ctx } = makeAllSpeciesContext(
            spec.speciesOwner === 'all' ? 'rex_baby' : spec.speciesOwner,
          );
          const ownerBrain = brains[spec.speciesOwner === 'all' ? 'rex_baby' : spec.speciesOwner];

          coord.activate(id, ctx, { phase: 'active' });
          expect(coord.isActiveOrResting(id)).toBe(true);
          expect(coord.canEmitStimulus(id)).toBe(true);

          // Force owner brain into this gimmick's active BrainState (and carry flags where relevant)
          if (spec.brainStates.length > 0) {
            ownerBrain.state = spec.brainStates[0];
          }
          if (id === 'fetch_ball') ownerBrain.carryingBall = true;
          if (id === 'tug_rope') ownerBrain.carryingTugRope = true;
          if (id === 'amber_treasure') ownerBrain.carryingTreasure = true;
          if (id === 'snowball') ownerBrain.carryingSnowballInTalons = true;

          rec.resetCounts();

          coord.transition(trigger, ctx);

          expect(coord.getPhase(id), `${id} phase after ${trigger}`).toBe('inactive');
          expect(coord.canEmitStimulus(id), `${id} stimulus after ${trigger}`).toBe(false);
          expect(rec.teardownCounts[id], `${id} teardown count after ${trigger}`).toBe(1);
          expect(rec.audioCancels.some((a) => a.id === id)).toBe(true);
          expect(rec.heldClears).toContain(id);
          expect(spec.brainStates.includes(ownerBrain.state), `${id} brain stuck after ${trigger}`).toBe(
            false,
          );
          expect(ownerBrain.carryingBall).toBe(false);
          expect(ownerBrain.carryingTugRope).toBe(false);
          expect(ownerBrain.carryingTreasure).toBe(false);
          expect(ownerBrain.carryingSnowballInTalons).toBe(false);

          // Simulate 120 ticks (6.0 s) post-dismissal -> stays inactive with ZERO subsequent teardowns or re-entries!
          rec.resetCounts();
          for (let tick = 0; tick < 120; tick++) {
            coord.step(0.05, ctx);
            expect(coord.getPhase(id)).toBe('inactive');
            expect(coord.canEmitStimulus(id)).toBe(false);
            ownerBrain.update(0.05, area, playerPos);
            expect(spec.brainStates.includes(ownerBrain.state)).toBe(false);
          }
          expect(rec.teardownCounts[id]).toBe(0);
        }
      });
    }

    const toolDismissibleGimmicks = persistentGimmicks.filter((id) => {
      const g = GIMMICK_CATALOG[id].conflictGroup;
      return g !== 'ambient_field' && g !== 'hand_offer';
    });

    for (const id of toolDismissibleGimmicks) {
      const spec = GIMMICK_CATALOG[id];
      it(`${id}: cleanly dismisses when switching to a conflicting play tool`, () => {
        const rec = createRecordingAdapter();
        const coord = new GimmickCoordinator(rec.adapter);
        const { brains, ctx } = makeAllSpeciesContext(
          spec.speciesOwner === 'all' ? 'rex_baby' : spec.speciesOwner,
        );
        const ownerBrain = brains[spec.speciesOwner === 'all' ? 'rex_baby' : spec.speciesOwner];
        coord.activate(id, ctx, { phase: 'active' });
        if (spec.brainStates.length > 0) ownerBrain.state = spec.brainStates[0];
        rec.resetCounts();

        const otherTool = pickConflictingToolFor(id);
        coord.selectTool(otherTool, ctx);
        expect(coord.getPhase(id), `${id} should dismiss when switching to ${otherTool}`).toBe('inactive');
        expect(coord.canEmitStimulus(id)).toBe(false);
        expect(rec.teardownCounts[id]).toBe(1);
        expect(spec.brainStates.includes(ownerBrain.state)).toBe(false);
      });
    }
  });

  describe('Invariant 2: Passive resting states NEVER re-trigger chase loops or audio across 15s', () => {
    const restingGimmicks = ALL_GIMMICK_IDS.filter(
      (id) => GIMMICK_CATALOG[id].policy.kind === 'active_to_passive_rest',
    );

    for (const id of restingGimmicks) {
      const spec = GIMMICK_CATALOG[id];
      const policy = spec.policy as Extract<typeof spec.policy, { kind: 'active_to_passive_rest' }>;

      it(`${id}: enters resting cleanly, blocks stimulus & chases for 300 ticks, and caps autonomous rest triggers`, () => {
        const area = createDefaultPlaypen(0, 0, 0);
        const playerPos = { x: 0, z: 1.2 };
        const rec = createRecordingAdapter();
        const coord = new GimmickCoordinator(rec.adapter);
        const { brains, ctx } = makeAllSpeciesContext(
          spec.speciesOwner === 'all' ? 'rex_baby' : spec.speciesOwner,
        );

        coord.activate(id, ctx, { phase: 'active' });
        expect(coord.canEmitStimulus(id)).toBe(true);

        coord.enterRest(id, { allowAutonomousTrigger: true });
        expect(coord.getPhase(id)).toBe('resting');
        expect(coord.canEmitStimulus(id)).toBe(false);

        // Autonomous Playdate floor trigger fires at most `maxAutonomousRestTriggers` times and NEVER self-rearms
        const maxAuto = policy.maxAutonomousRestTriggers ?? 0;
        let autoSuccesses = 0;
        for (let attempt = 0; attempt < 5; attempt++) {
          if (coord.tryConsumeAutonomousRestTrigger(id)) autoSuccesses += 1;
        }
        expect(autoSuccesses).toBe(maxAuto);

        // Simulate 300 ticks (15.0 s) across all 4 dinos with stimulus gated by `canEmitStimulus(id)`
        for (let tick = 0; tick < 300; tick++) {
          coord.step(0.05, ctx);
          expect(coord.canEmitStimulus(id)).toBe(false);
          for (const sid of ALL_SPECIES_IDS) {
            const b = brains[sid];
            b.update(0.05, area, playerPos);
            expect(spec.brainStates.includes(b.state)).toBe(false);
          }
        }

        // Verify optional restTtlSec auto-expiry vs. persistent resting until switched
        coord.step(0.1, ctx);
        const expectedFinalPhase = policy.restTtlSec !== undefined ? 'inactive' : 'resting';
        const expectedFinalTeardowns = policy.restTtlSec !== undefined ? 1 : 0;
        expect(coord.getPhase(id)).toBe(expectedFinalPhase);
        expect(rec.teardownCounts[id]).toBe(expectedFinalTeardowns);
      });
    }
  });

  describe('Invariant 3: Consumable gimmicks disappear cleanly on their N-th use', () => {
    const consumables = ALL_GIMMICK_IDS.filter((id) => GIMMICK_CATALOG[id].policy.kind === 'consumable');

    for (const id of consumables) {
      const policy = GIMMICK_CATALOG[id].policy as Extract<
        (typeof GIMMICK_CATALOG)[GimmickId]['policy'],
        { kind: 'consumable' }
      >;

      it(`${id}: stays active through ${policy.maxUses - 1} uses and auto-dismisses on use #${policy.maxUses}`, () => {
        const rec = createRecordingAdapter();
        const coord = new GimmickCoordinator(rec.adapter);
        const { ctx } = makeAllSpeciesContext();

        coord.activate(id, ctx, { phase: 'active', uses: policy.maxUses });
        expect(coord.getPhase(id)).toBe('active');

        for (let u = 1; u < policy.maxUses; u++) {
          const done = coord.recordUse(id, ctx);
          expect(done).toBe(false);
          expect(coord.getPhase(id)).toBe('active');
          expect(rec.teardownCounts[id]).toBe(0);
        }

        const doneFinal = coord.recordUse(id, ctx);
        expect(doneFinal).toBe(true);
        expect(coord.getPhase(id)).toBe('inactive');
        expect(coord.canEmitStimulus(id)).toBe(false);
        expect(rec.teardownCounts[id]).toBe(1);

        // Extra recordUse calls after dismissal are safe no-ops
        expect(coord.recordUse(id, ctx)).toBe(false);
        expect(rec.teardownCounts[id]).toBe(1);
      });
    }
  });

  describe('Invariant 4: Time-bounded & idle-TTL gimmicks auto-expire cleanly', () => {
    const timedGimmicks = ALL_GIMMICK_IDS.filter((id) => {
      const p = GIMMICK_CATALOG[id].policy;
      return p.kind === 'time_bounded' || (p.kind === 'persist_until_switched' && p.idleTtlSec !== undefined);
    });

    for (const id of timedGimmicks) {
      it(`${id}: expires cleanly after its configured TTL and stays silent afterward`, () => {
        const rec = createRecordingAdapter();
        const coord = new GimmickCoordinator(rec.adapter);
        const { ctx } = makeAllSpeciesContext();
        const policy = GIMMICK_CATALOG[id].policy;
        const ttl =
          policy.kind === 'time_bounded'
            ? policy.durationSec
            : policy.kind === 'persist_until_switched'
              ? (policy.idleTtlSec ?? 10)
              : 10;

        coord.activate(id, ctx, { phase: 'active' });

        // Advance to half TTL -> still active
        const halfSteps = Math.floor((ttl * 0.5) / 0.1);
        for (let i = 0; i < halfSteps; i++) {
          coord.step(0.1, ctx);
        }
        expect(coord.getPhase(id)).toBe('active');
        expect(rec.teardownCounts[id]).toBe(0);

        // If xylophone, touchActivity() resets the idle clock!
        if (id === 'xylophone') {
          coord.touchActivity('xylophone');
        }

        // Advance past full TTL -> auto-dismissed once!
        const fullSteps = Math.ceil((ttl + 0.5) / 0.1);
        for (let i = 0; i < fullSteps; i++) {
          coord.step(0.1, ctx);
        }
        expect(coord.getPhase(id)).toBe('inactive');
        expect(coord.canEmitStimulus(id)).toBe(false);
        expect(rec.teardownCounts[id]).toBe(1);

        // Further stepping stays inactive and performs zero additional teardowns
        for (let i = 0; i < 40; i++) {
          coord.step(0.05, ctx);
          expect(coord.getPhase(id)).toBe('inactive');
        }
        expect(rec.teardownCounts[id]).toBe(1);
      });
    }
  });

  describe('Invariant 5: Neutral hand tool & mid-chomp eating preservation', () => {
    it('keeps resting ball/tug rope & ambient props when switching to hand, while dismissing firefly & held tug invite', () => {
      const rec = createRecordingAdapter();
      const coord = new GimmickCoordinator(rec.adapter);
      const { ctx } = makeAllSpeciesContext('rex_baby');

      // Resting fetch ball survives switching to neutral 'hand'
      coord.activate('fetch_ball', ctx, { phase: 'active' });
      coord.enterRest('fetch_ball');
      coord.selectTool('hand', ctx);
      expect(coord.getPhase('fetch_ball')).toBe('resting');

      // Active firefly is dismissed on switching to 'hand'
      coord.activate('firefly', ctx);
      coord.selectTool('hand', ctx);
      expect(coord.getPhase('firefly')).toBe('inactive');

      // Held tug rope invite is dismissed on switching to 'hand', while resting tug rope stays visible
      coord.activate('tug_rope', ctx, { phase: 'held' });
      expect(coord.canEmitStimulus('tug_rope')).toBe(true);
      coord.selectTool('hand', ctx);
      expect(coord.getPhase('tug_rope')).toBe('inactive');

      coord.activate('tug_rope', ctx, { phase: 'active' });
      coord.enterRest('tug_rope', { allowAutonomousTrigger: false });
      coord.selectTool('hand', ctx);
      expect(coord.getPhase('tug_rope')).toBe('resting');
      expect(coord.canEmitStimulus('tug_rope')).toBe(false);
    });

    it('preserves an in-progress EATING bite when switching tools', () => {
      const rec = createRecordingAdapter();
      const coord = new GimmickCoordinator(rec.adapter);
      const { brains, ctx } = makeAllSpeciesContext('rex_baby');

      coord.activate('treat', ctx, { phase: 'active', uses: 1 });
      brains.rex_baby.state = 'EATING';
      coord.selectTool('ball', ctx);
      expect(coord.getPhase('treat')).toBe('active');
      expect(brains.rex_baby.state).toBe('EATING');
    });
  });

  describe('Invariant 6: Protected PetBrain states are NEVER hijacked by lower-priority stimuli', () => {
    const protectedStates: readonly BrainState[] = [
      'SLEEPING',
      'EATING',
      'TRICK',
      'BUDDY_BAND_JAM',
      'BUDDY_GATHER_POSE',
      'BUDDY_FLYBY',
      'BUDDY_SPAR',
      'TUG_PULL',
    ];

    it('blocks bubbles, amber, snowballs, snowman, hand perch, firefly, ball, melon & flower ring during protected states', () => {
      for (const state of protectedStates) {
        const rex = makeHatchedBrain('rex_baby');
        const ptero = makeHatchedBrain('ptero_mini');
        const trike = makeHatchedBrain('trike_baby');
        const brachio = makeHatchedBrain('brachio_baby');

        rex.state = state;
        ptero.state = state;
        trike.state = state;
        brachio.state = state;

        // Feed every live stimulus simultaneously
        for (const b of [rex, ptero, trike, brachio]) {
          b.setBubbleStimulus({ id: 1, x: 0.3, y: 0.4, z: 0.3, radius: 0.05, sizeTier: 'medium' });
          b.setBallStimulus({ active: true, carried: false, x: 0.6, y: 0.05, z: 0.4 });
          b.setFireflyStimulus({ active: true, x: 0.4, y: 0.2, z: 0.4 });
          b.setSnowStimuli(
            {
              id: 2,
              owner: 'player',
              mode: 'rolling',
              x: 0.5,
              y: 0.05,
              z: 0.5,
              vx: 0.2,
              vy: 0,
              vz: 0,
              radius: 0.044,
              growing: false,
              carrierSpecies: null,
            },
            { active: true, stage: 3, x: 0.6, y: 0, z: 0.6, readyToSmash: true },
            null,
          );
        }
        ptero.setTreasureStimulus({
          active: true,
          carriedByTalons: false,
          heldByUser: false,
          x: 0.5,
          y: 0.1,
          z: 0.5,
        });
        ptero.setThermalStimulus({ active: true, x: 0.4, z: 0.4, baseY: 0, topY: 2.0, radius: 0.45 });
        ptero.setHoopStimuli([
          { id: 3, x: 0.5, y: 1.1, z: 0.5, nx: 0, ny: 0, nz: 1, radius: 0.24, passed: false },
        ]);
        ptero.setHandPerchOffers(null, {
          side: 'right',
          offered: true,
          x: 0.4,
          y: 1.0,
          z: 0.4,
          facingYaw: 0,
          handSpeed: 0,
          handVelY: 0,
        });
        trike.setMelonStimulus({
          active: true,
          heldByUser: false,
          x: 0.5,
          y: 0.07,
          z: 0.5,
          moving: false,
          targetBlockX: 1.1,
          targetBlockZ: 0.5,
        });
        brachio.setFlowerRingStimulus({ id: 4, active: true, heldByUser: false, x: 0.4, y: 0.4, z: 0.4 });

        expect(rex.state, `rex hijacked out of ${state}`).toBe(state);
        expect(ptero.state, `ptero hijacked out of ${state}`).toBe(state);
        expect(trike.state, `trike hijacked out of ${state}`).toBe(state);
        expect(brachio.state, `brachio hijacked out of ${state}`).toBe(state);
      }
    });
  });

  describe('Invariant 7: Regression guards for audited structural bugs', () => {
    it('prevents Trike Melon Bowling infinite loop once all bowling pins are cleared (targetBlockX === undefined)', () => {
      const area = createDefaultPlaypen(0, 0, 0);
      const trike = makeHatchedBrain('trike_baby');
      const playerPos = { x: 0, z: 1.2 };

      for (let tick = 0; tick < 120; tick++) {
        trike.setMelonStimulus({
          active: true,
          heldByUser: false,
          x: 0.5,
          y: 0.07,
          z: 0.4,
          moving: false,
          targetBlockX: undefined,
          targetBlockZ: undefined,
        });
        trike.update(0.05, area, playerPos);
        expect(trike.state).not.toBe('MELON_CHASE');
        expect(trike.state).not.toBe('MELON_NUDGE');
      }
    });

    it('auto-dismisses Band Jam immediately when Playdate drops from 2 dinos to 1 dino', () => {
      const rec = createRecordingAdapter();
      const coord = new GimmickCoordinator(rec.adapter);
      const rex = makeHatchedBrain('rex_baby');
      const trike = makeHatchedBrain('trike_baby');

      const playdateCtx: GimmickTransitionContext = {
        activeBrains: [rex, trike],
        activeSpeciesIds: ['rex_baby', 'trike_baby'],
        leadSpeciesId: 'rex_baby',
        isPlaydateActive: true,
      };
      coord.activate('band_jam', playdateCtx, { durationSec: 17.5 });
      rex.state = 'BUDDY_BAND_JAM';
      trike.state = 'BUDDY_BAND_JAM';
      expect(coord.getPhase('band_jam')).toBe('active');

      // Dismiss trike -> only 1 dino left!
      coord.transition('playdate_member_removed', {
        activeBrains: [rex, trike],
        activeSpeciesIds: ['rex_baby'],
        leadSpeciesId: 'rex_baby',
        isPlaydateActive: false,
        removedSpeciesId: 'trike_baby',
      });

      expect(coord.getPhase('band_jam')).toBe('inactive');
      expect(rec.teardownCounts.band_jam).toBe(1);
      expect(rex.state).not.toBe('BUDDY_BAND_JAM');
      expect(trike.state).not.toBe('BUDDY_BAND_JAM');
    });

    it('cancels Ptero TAKEOFF target if the destination gimmick is dismissed mid-takeoff', () => {
      const area = createDefaultPlaypen(0, 0, 0);
      const ptero = makeHatchedBrain('ptero_mini');
      const rec = createRecordingAdapter();
      const coord = new GimmickCoordinator(rec.adapter);
      const ctx: GimmickTransitionContext = {
        activeBrains: [ptero],
        activeSpeciesIds: ['ptero_mini'],
        leadSpeciesId: 'ptero_mini',
        isPlaydateActive: false,
      };

      coord.activate('sky_hoops', ctx, { uses: 3 });
      ptero.setHoopStimuli([
        { id: 1, x: 0.4, y: 1.1, z: -0.3, nx: 0, ny: 0, nz: 1, radius: 0.24, passed: false },
      ]);
      expect(ptero.state).toBe('TAKEOFF');

      // Dismiss hoops mid-takeoff!
      coord.dismiss('sky_hoops', 'manual_toggle', ctx);

      // Step through takeoff completion -> Ptero enters FLY_PATROL, NEVER HOOP_RUN!
      for (let tick = 0; tick < 60; tick++) {
        ptero.update(0.05, area, { x: 0, z: 1.2 });
        expect(ptero.state).not.toBe('HOOP_RUN');
      }
    });

    it('keeps dismiss() idempotent (no duplicate teardown or Band Jam double-finale)', () => {
      const rec = createRecordingAdapter();
      const coord = new GimmickCoordinator(rec.adapter);
      const { ctx } = makeAllSpeciesContext();

      coord.activate('band_jam', ctx);
      coord.dismiss('band_jam', 'manual_toggle', ctx);
      coord.dismiss('band_jam', 'manual_toggle', ctx);
      coord.dismiss('band_jam', 'expired', ctx);

      expect(rec.teardownCounts.band_jam).toBe(1);
    });

    it('guarantees TugRopeSim emits zero events once dismissed via GimmickCoordinator', () => {
      const tugSim = new TugRopeSim();
      const rex = makeHatchedBrain('rex_baby');
      const rec = createRecordingAdapter();
      const origTeardown = rec.adapter.teardown.tug_rope;
      const wrappedAdapter: GimmickRuntimeAdapter = {
        ...rec.adapter,
        teardown: {
          ...rec.adapter.teardown,
          tug_rope: (reason) => {
            tugSim.reset();
            origTeardown(reason);
          },
        },
      };
      const coord = new GimmickCoordinator(wrappedAdapter);
      const ctx: GimmickTransitionContext = {
        activeBrains: [rex],
        activeSpeciesIds: ['rex_baby'],
        leadSpeciesId: 'rex_baby',
        isPlaydateActive: false,
      };

      coord.activate('tug_rope', ctx, { phase: 'held' });
      tugSim.startPlayerInvite({ x: 0, y: 0.35, z: 0.4 }, 0);
      tugSim.startPlayerTug({ x: 0, y: 0.28, z: 0 });
      rex.state = 'TUG_PULL';

      // Switch to Ball tool -> Tug Rope resets cleanly & emits zero creaks/bites over 120 ticks
      coord.selectTool('ball', ctx);
      expect(coord.getPhase('tug_rope')).toBe('inactive');
      expect(tugSim.isActive()).toBe(false);
      expect(rex.state).toBe('IDLE');

      for (let i = 0; i < 120; i++) {
        const evs = tugSim.update(0.03, 0, { x: 0, y: 0.28, z: 0 }, null);
        expect(evs.length).toBe(0);
      }
    });

    it('enforces GIMMICK_CATALOG speciesOwner eligibility via canEmitStimulusForSpecies()', () => {
      const rec = createRecordingAdapter();
      const coord = new GimmickCoordinator(rec.adapter);
      const { ctx } = makeAllSpeciesContext('rex_baby');

      for (const id of persistentGimmicks) {
        const spec = GIMMICK_CATALOG[id];
        coord.activate(id, ctx, { phase: 'active' });
        for (const sid of ALL_SPECIES_IDS) {
          const expected = spec.speciesOwner === 'all' || spec.speciesOwner === sid;
          expect(coord.canEmitStimulusForSpecies(id, sid), `${id} stimulus eligibility for ${sid}`).toBe(
            expected,
          );
        }
        coord.dismiss(id, 'manual_toggle', ctx);
        for (const sid of ALL_SPECIES_IDS) {
          expect(coord.canEmitStimulusForSpecies(id, sid)).toBe(false);
        }
      }
    });

    it('auto-rests melon_bowling and auto-dismisses depleted bubbles/band_jam inside step() via adapter probes', () => {
      const area = createDefaultPlaypen(0, 0, 0);
      const bowling = new BowlingSim(() => 0.5);
      const bubbles = new BubbleSim(() => 0.5);
      let bandJamRunning = true;
      let holdingBubbleWand = false;

      const rec = createRecordingAdapter();
      const coord = new GimmickCoordinator({
        ...rec.adapter,
        shouldEnterRest: (id) => (id === 'melon_bowling' ? !bowling.hasStandingPins() : false),
        isSimDepleted: (id) => {
          if (id === 'band_jam') return !bandJamRunning;
          if (id === 'bubbles') return bubbles.getActiveCount() === 0 && !holdingBubbleWand;
          return false;
        },
      });
      const { ctx } = makeAllSpeciesContext('trike_baby');

      // 1. Melon bowling stays active while pins stand, then auto-enters resting when pins clear, then expires after 5s!
      bowling.spawnLane(0, 0, 0, 1, area);
      coord.activate('melon_bowling', ctx, { phase: 'active' });
      coord.step(0.05, ctx);
      expect(coord.getPhase('melon_bowling')).toBe('active');
      expect(coord.canEmitStimulusForSpecies('melon_bowling', 'trike_baby')).toBe(true);

      for (const pin of bowling.pins) pin.knocked = true;
      coord.step(0.05, ctx);
      expect(coord.getPhase('melon_bowling')).toBe('resting');
      expect(coord.canEmitStimulusForSpecies('melon_bowling', 'trike_baby')).toBe(false);

      for (let i = 0; i < 60; i++) coord.step(0.1, ctx);
      expect(coord.getPhase('melon_bowling')).toBe('inactive');
      expect(rec.teardownCounts.melon_bowling).toBe(1);

      // 2. Bubbles stay active while floating or while wand is held, then auto-dismiss when empty & released
      bubbles.spawnBubble(0, 0.5, 0);
      coord.activate('bubbles', ctx, { phase: 'active' });
      coord.step(0.05, ctx);
      expect(coord.getPhase('bubbles')).toBe('active');

      bubbles.clear();
      holdingBubbleWand = true;
      coord.step(0.05, ctx);
      expect(coord.getPhase('bubbles')).toBe('active');

      holdingBubbleWand = false;
      coord.step(0.05, ctx);
      expect(coord.getPhase('bubbles')).toBe('inactive');
      expect(rec.teardownCounts.bubbles).toBe(1);

      // 3. Band Jam stays active while running, then auto-dismisses when Playdate band stops
      coord.activate('band_jam', ctx, { phase: 'active' });
      coord.step(0.05, ctx);
      expect(coord.getPhase('band_jam')).toBe('active');

      bandJamRunning = false;
      coord.step(0.05, ctx);
      expect(coord.getPhase('band_jam')).toBe('inactive');
      expect(rec.teardownCounts.band_jam).toBe(1);
    });
  });
});
