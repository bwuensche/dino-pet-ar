import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_GIMMICK_IDS, GIMMICK_CATALOG } from '../../../src/core/gameplay/gimmickCoordinator.ts';
import {
  BRAIN_STATE_MORPH_PROFILE,
  BRAIN_STATE_PRIORITY,
  createBrainFrameInputs,
  getTreatEatingSpec,
  ONE_SHOT_STATE_DURATIONS,
  PetBrain,
  resetBrainFrameInputs,
  STATE_SPECS,
  SURPRISE_EMOTE_CATALOG,
  type BrainState,
} from '../../../src/core/brain/petBrain.ts';
import { CLEAR_GIMMICK_HANDLERS } from '../../../src/core/brain/stateRegistry.ts';
import { createInitialProfileForSpecies, TRICK_CATALOG } from '../../../src/core/domain/petState.ts';
import { createDefaultPlaypen, rebuildHopSurfaces } from '../../../src/core/navigation/roomGraph.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../../../src/core/domain/species.ts';

const REPO_ROOT = join(import.meta.dirname, '../../..');

function makeDeterministicRng(seed = 0.37): () => number {
  let state = seed;
  return () => {
    state = (state * 9301 + 0.49297) % 1;
    return state;
  };
}

function makeRichTestArea() {
  const area = createDefaultPlaypen(0, 0, 0, 2.0);
  area.obstacles = [
    { id: 'coffee_table', label: 'table', minX: 0.9, maxX: 1.65, minZ: -0.7, maxZ: -0.05, height: 0.48 },
    { id: 'sofa', label: 'couch', minX: -1.7, maxX: -0.85, minZ: -0.9, maxZ: 0.2, height: 0.45 },
  ];
  rebuildHopSurfaces(area);
  return area;
}

function readGlbClipDurations(speciesId: SpeciesId): Record<string, number> {
  const buf = readFileSync(join(REPO_ROOT, 'public/assets/models', `${speciesId}.glb`));
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    animations?: Array<{ name?: string; samplers?: Array<{ input: number }> }>;
    accessors?: Array<{ max?: number[] }>;
  };
  const out: Record<string, number> = {};
  for (const anim of gltf.animations ?? []) {
    if (!anim.name) continue;
    let maxT = 0;
    for (const sampler of anim.samplers ?? []) {
      const acc = gltf.accessors?.[sampler.input];
      if (acc?.max && acc.max[0] > maxT) {
        maxT = acc.max[0];
      }
    }
    out[anim.name] = maxT;
  }
  return out;
}

/**
 * Drives a hatched PetBrain through real cross-subsystem interactions via public methods &
 * `BrainFrameInputs` so timers, cooldowns, moods, streaks, and species-specific state bags are dirty.
 */
function dirtyBrainThroughPublicApi(
  brain: PetBrain,
  speciesId: SpeciesId,
  area: ReturnType<typeof makeRichTestArea>,
): void {
  const inputs = createBrainFrameInputs();
  inputs.playerPos.x = 0;
  inputs.playerPos.z = 1.4;
  inputs.playdateActive = true;

  // Settle out of initial HAPPY_HOP and dirty moods, petting, trick, hideout, toys, winter, and playdate
  for (let i = 0; i < 30; i++) brain.update(0.05, area, inputs);
  brain.applyPetting('head', 0.25, 0.04);
  brain.update(0.05, area, inputs);
  brain.performTrick('trick_rawr');
  brain.update(0.05, area, inputs);
  brain.hideUnderTable(area, { x: 0, z: 1.4 });
  brain.update(0.05, area, inputs);
  brain.clearGimmick('table_hide');

  inputs.heldToyLookTarget = { x: 0.4, y: 0.7, z: 0.6 };
  inputs.ball = { active: true, carried: false, x: 0.5, y: 0.06, z: 0.3 };
  brain.update(0.05, area, inputs);
  brain.clearGimmick('fetch_ball');
  inputs.ball = null;

  inputs.winterActive = true;
  inputs.snowball = {
    id: 1,
    owner: 'player',
    mode: 'rolling',
    x: 0.3,
    y: 0.05,
    z: 0.2,
    vx: 0.2,
    vy: 0,
    vz: 0,
    radius: 0.044,
    growing: false,
    carrierSpecies: null,
  };
  brain.update(0.05, area, inputs);
  brain.onSnowballDirectHit(1, false);
  brain.update(0.05, area, inputs);

  if (speciesId === 'ptero_mini') {
    brain.commandTakeoff(area);
    for (let i = 0; i < 20; i++) brain.update(0.05, area, inputs);
    inputs.rightHandPerch = {
      side: 'right',
      offered: true,
      x: 0.2,
      y: 1.0,
      z: 0.5,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    };
    brain.update(0.05, area, inputs);
  } else if (speciesId === 'trike_baby') {
    brain.triggerPlaySpar(0.3, 0.3, 0.4, 'right');
    brain.update(0.05, area, inputs);
  } else if (speciesId === 'brachio_baby') {
    inputs.flowerRing = { id: 9, active: true, heldByUser: false, x: 0.1, y: 0.4, z: 0.1 };
    for (let i = 0; i < 12; i++) brain.update(0.05, area, inputs);
    brain.triggerStompDance();
    brain.update(0.05, area, inputs);
  } else {
    inputs.tugRope = {
      active: true,
      mode: 'held_invite',
      x: 0,
      y: 0.25,
      z: 0.3,
      playerEndX: 0,
      playerEndY: 0.3,
      playerEndZ: 0.5,
      tension01: 0.5,
      liftFactor01: 0.2,
    };
    brain.update(0.05, area, inputs);
  }

  brain.startBuddyGreet('rex_baby', 0.4, 0.3, 1.88, false);
  brain.update(0.05, area, inputs);
  brain.triggerMenuAnticipation('ball');
}

describe('PetBrain Architectural & Behavioral Invariants', () => {
  describe('Invariant 1: Behavioral resetToEgg() Equivalence Through Public API', () => {
    for (const speciesId of ALL_SPECIES_IDS) {
      it(`${speciesId}: resetToEgg() after heavy gameplay matches a freshly constructed unhatched PetBrain in snapshot & subsequent behavior`, () => {
        const area = makeRichTestArea();
        const resetPos = { x: 0.35, z: -0.25 };
        const resetFloorY = 0.05;

        const dirtyProfile = createInitialProfileForSpecies(speciesId);
        dirtyProfile.hatched = true;
        const dirtyBrain = new PetBrain(dirtyProfile, { x: 0, z: 0 }, 0, () => 0.42, 1000);
        dirtyBrainThroughPublicApi(dirtyBrain, speciesId, area);

        const freshBrain = new PetBrain(
          createInitialProfileForSpecies(speciesId),
          resetPos,
          resetFloorY,
          () => 0.42,
          1000,
        );

        // Align persistent profile to fresh unhatched baseline and reset runtime state
        Object.assign(dirtyBrain.profile, createInitialProfileForSpecies(speciesId));
        dirtyBrain.resetToEgg(resetPos, resetFloorY);

        // 1. Observable BrainSnapshot, clip, moods, and pending events match identically
        expect(dirtyBrain.getSnapshot(area)).toEqual(freshBrain.getSnapshot(area));
        expect(dirtyBrain.getActiveClip()).toBe(freshBrain.getActiveClip());
        expect(dirtyBrain.moods).toEqual(freshBrain.moods);
        expect(dirtyBrain.drainEvents()).toEqual(freshBrain.drainEvents());

        // 2. Identical trajectory across egg-idle invites -> hatching -> settling -> roaming
        const tapsNeeded = getSpeciesConfig(speciesId).eggTapsToHatch;
        const playerPos = { x: 0, z: 1.4 };

        // Step 80 frames before tapping to verify identical egg wiggle invite timing
        for (let i = 0; i < 80; i++) {
          dirtyBrain.update(0.05, area, playerPos);
          freshBrain.update(0.05, area, playerPos);
          expect(dirtyBrain.drainEvents()).toEqual(freshBrain.drainEvents());
        }
        expect(dirtyBrain.getSnapshot(area)).toEqual(freshBrain.getSnapshot(area));

        // Tap egg to hatch both identically
        for (let t = 0; t < tapsNeeded; t++) {
          expect(dirtyBrain.tapEgg()).toBe(freshBrain.tapEgg());
          expect(dirtyBrain.drainEvents()).toEqual(freshBrain.drainEvents());
        }

        // Advance through hatch pop, happy hop, and calm idle/wander
        for (let i = 0; i < 90; i++) {
          dirtyBrain.update(0.05, area, playerPos);
          freshBrain.update(0.05, area, playerPos);
          expect(dirtyBrain.drainEvents()).toEqual(freshBrain.drainEvents());
        }
        expect(dirtyBrain.getSnapshot(area)).toEqual(freshBrain.getSnapshot(area));
      });
    }

    it('resetToEgg() from every reachable BrainState resets cleanly to identical EGG_IDLE snapshot', () => {
      const area = makeRichTestArea();
      const resetPos = { x: -0.2, z: 0.3 };
      const allStates = Object.keys(STATE_SPECS) as BrainState[];
      const freshRef = new PetBrain(
        createInitialProfileForSpecies('rex_baby'),
        resetPos,
        0,
        () => 0.42,
        1000,
      );
      const baselineSnap = { ...freshRef.getSnapshot(area) };

      for (const state of allStates) {
        const profile = createInitialProfileForSpecies('rex_baby');
        profile.hatched = true;
        const brain = new PetBrain(profile, { x: 0.8, z: -0.6 }, 0.4, () => 0.42, 1000);
        brain.state = state;
        brain.carryingBall = true;
        brain.carryingTreasure = true;
        brain.carryingTugRope = true;
        brain.carryingSnowballInTalons = true;
        brain.perchedOnHand = true;
        brain.perchedHandSide = 'left';
        brain.currentSurfaceId = 'sofa';
        brain.activeHideoutId = 'coffee_table';
        brain.update(0.016, area, { x: 0, z: 1.4 });

        Object.assign(brain.profile, createInitialProfileForSpecies('rex_baby'));
        brain.resetToEgg(resetPos, 0);
        expect(brain.getSnapshot(area), `residual leak after resetToEgg from ${state}`).toEqual(baselineSnap);
      }
    });
  });

  describe('Invariant 2: clearGimmick() Exhaustive Coverage Across Every GimmickId & Owned BrainState', () => {
    it('CLEAR_GIMMICK_HANDLERS covers 100% of ALL_GIMMICK_IDS with zero missing or extra keys', () => {
      const handlerSet = new Set(Object.keys(CLEAR_GIMMICK_HANDLERS));
      const catalogSet = new Set<string>(ALL_GIMMICK_IDS);
      expect(handlerSet).toEqual(catalogSet);
    });

    for (const gimmickId of ALL_GIMMICK_IDS) {
      const spec = GIMMICK_CATALOG[gimmickId];
      it(`${gimmickId}: exits every owned BrainState cleanly to calm state with finite pose`, () => {
        const area = makeRichTestArea();
        const playerPos = { x: 0, z: 1.5 };
        const testSpecies: SpeciesId[] =
          spec.speciesOwner === 'all' ? ['rex_baby', 'ptero_mini'] : [spec.speciesOwner];

        for (const speciesId of testSpecies) {
          for (const ownedState of spec.brainStates) {
            const profile = createInitialProfileForSpecies(speciesId);
            profile.hatched = true;
            const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.25));
            brain.state = ownedState;
            brain.carryingBall = gimmickId === 'fetch_ball';
            brain.carryingTugRope = gimmickId === 'tug_rope';
            brain.carryingTreasure = gimmickId === 'amber_treasure';
            brain.carryingSnowballInTalons = gimmickId === 'snowball';
            brain.perchedOnHand = gimmickId === 'hand_perch';

            brain.clearGimmick(gimmickId);

            expect(
              spec.brainStates.includes(brain.state),
              `${gimmickId} on ${speciesId} remained in ${brain.state}`,
            ).toBe(false);
            expect(BRAIN_STATE_PRIORITY[brain.state]).toBe('calm');
            expect(brain.carryingBall).toBe(false);
            expect(brain.carryingTugRope).toBe(false);
            expect(brain.carryingTreasure).toBe(false);
            expect(brain.carryingSnowballInTalons).toBe(false);

            brain.update(0.016, area, playerPos);
            const snap = brain.getSnapshot(area);
            expect(Number.isFinite(snap.x)).toBe(true);
            expect(Number.isFinite(snap.y)).toBe(true);
            expect(Number.isFinite(snap.z)).toBe(true);
            expect(Number.isFinite(snap.yaw)).toBe(true);
            expect(Number.isFinite(snap.pitch)).toBe(true);
            expect(Number.isFinite(snap.roll)).toBe(true);
          }
        }
      });
    }

    it('ptero_mini exits HAND_PERCHED and airborne gimmick states into FLY_PATROL and stays airborne', () => {
      const area = makeRichTestArea();
      const playerPos = { x: 0, z: 1.5 };

      // 1. HAND_PERCHED must transition into FLY_PATROL and emit hand_perch_takeoff
      const perchProfile = createInitialProfileForSpecies('ptero_mini');
      perchProfile.hatched = true;
      const perchBrain = new PetBrain(perchProfile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.25));
      perchBrain.drainEvents();
      perchBrain.state = 'HAND_PERCHED';
      perchBrain.perchedOnHand = true;
      perchBrain.perchedHandSide = 'right';
      perchBrain.y = 1.15;

      perchBrain.clearGimmick('hand_perch');
      expect(perchBrain.state).toBe('FLY_PATROL');
      expect(perchBrain.perchedOnHand).toBe(false);
      expect(perchBrain.drainEvents().some((e) => e.type === 'hand_perch_takeoff')).toBe(true);
      perchBrain.update(0.016, area, playerPos);
      expect(perchBrain.y).toBeGreaterThan(0.5);

      // 2. Airborne gimmicks driven through BrainFrameInputs stay airborne in FLY_PATROL on clearGimmick()
      const airborneTriggers: Array<{
        gimmickId: 'bubbles' | 'sky_hoops' | 'thermal' | 'snowball';
        expectedState: BrainState;
        configure: (inputs: ReturnType<typeof createBrainFrameInputs>) => void;
      }> = [
        {
          gimmickId: 'bubbles',
          expectedState: 'BUBBLE_CHASE',
          configure: (inp) => {
            inp.bubble = { id: 1, x: 0.4, y: 1.2, z: 0.3, radius: 0.05, sizeTier: 'medium' };
          },
        },
        {
          gimmickId: 'sky_hoops',
          expectedState: 'HOOP_RUN',
          configure: (inp) => {
            inp.hoops = [
              { id: 1, x: 0.4, y: 1.2, z: -0.3, nx: 0, ny: 0, nz: 1, radius: 0.24, passed: false },
            ];
          },
        },
        {
          gimmickId: 'thermal',
          expectedState: 'THERMAL_SOAR',
          configure: (inp) => {
            inp.thermal = { active: true, x: 0.3, z: 0.3, baseY: 0, topY: 2.0, radius: 0.45 };
          },
        },
        {
          gimmickId: 'snowball',
          expectedState: 'SNOW_BOMBER_SWOOP',
          configure: (inp) => {
            inp.winterActive = true;
            inp.snowball = {
              id: 2,
              owner: 'player',
              mode: 'rolling',
              x: 0.4,
              y: 0.05,
              z: 0.3,
              vx: 0,
              vy: 0,
              vz: 0,
              radius: 0.044,
              growing: false,
              carrierSpecies: null,
            };
          },
        },
      ];

      for (const tc of airborneTriggers) {
        const profile = createInitialProfileForSpecies('ptero_mini');
        profile.hatched = true;
        const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.25));
        brain.state = 'FLY_PATROL';
        brain.y = 1.2;

        const inputs = createBrainFrameInputs();
        tc.configure(inputs);
        brain.update(0.016, area, inputs);
        expect(brain.state, `${tc.gimmickId} should enter ${tc.expectedState}`).toBe(tc.expectedState);

        brain.clearGimmick(tc.gimmickId);
        expect(brain.state, `${tc.gimmickId} should exit to FLY_PATROL`).toBe('FLY_PATROL');
        brain.update(0.016, area, playerPos);
        expect(brain.y).toBeGreaterThan(0.5);
      }
    });

    it('cancels pending TAKEOFF targets when a flying-compatible gimmick is cleared mid-takeoff', () => {
      const area = makeRichTestArea();
      const playerPos = { x: 0, z: 1.4 };

      const takeoffTriggers: Array<{
        gimmickId: 'bubbles' | 'sky_hoops' | 'thermal' | 'amber_treasure' | 'hand_perch' | 'snowball';
        configure: (inputs: ReturnType<typeof createBrainFrameInputs>) => void;
      }> = [
        {
          gimmickId: 'bubbles',
          configure: (inp) => {
            inp.bubble = { id: 1, x: 0.4, y: 1.2, z: 0.3, radius: 0.05, sizeTier: 'medium' };
          },
        },
        {
          gimmickId: 'sky_hoops',
          configure: (inp) => {
            inp.hoops = [
              { id: 1, x: 0.4, y: 1.2, z: -0.3, nx: 0, ny: 0, nz: 1, radius: 0.24, passed: false },
            ];
          },
        },
        {
          gimmickId: 'thermal',
          configure: (inp) => {
            inp.thermal = { active: true, x: 0.3, z: 0.3, baseY: 0, topY: 2.0, radius: 0.45 };
          },
        },
        {
          gimmickId: 'amber_treasure',
          configure: (inp) => {
            inp.treasure = {
              active: true,
              carriedByTalons: false,
              heldByUser: false,
              x: 0.5,
              y: 0.1,
              z: 0.3,
            };
          },
        },
        {
          gimmickId: 'hand_perch',
          configure: (inp) => {
            inp.rightHandPerch = {
              side: 'right',
              offered: true,
              x: 0.3,
              y: 1.1,
              z: 0.4,
              facingYaw: 0,
              handSpeed: 0,
              handVelY: 0,
            };
          },
        },
        {
          gimmickId: 'snowball',
          configure: (inp) => {
            inp.winterActive = true;
            inp.snowball = {
              id: 5,
              owner: 'player',
              mode: 'rolling',
              x: 0.5,
              y: 0.05,
              z: 0.4,
              vx: 0,
              vy: 0,
              vz: 0,
              radius: 0.044,
              growing: false,
              carrierSpecies: null,
            };
          },
        },
      ];

      for (const tc of takeoffTriggers) {
        const profile = createInitialProfileForSpecies('ptero_mini');
        profile.hatched = true;
        const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.25));
        brain.state = 'IDLE';

        const inputs = createBrainFrameInputs();
        tc.configure(inputs);
        brain.update(0.016, area, inputs);
        expect(brain.state, `${tc.gimmickId} should start TAKEOFF`).toBe('TAKEOFF');

        brain.clearGimmick(tc.gimmickId);
        const owned = GIMMICK_CATALOG[tc.gimmickId].brainStates;
        for (let i = 0; i < 30; i++) {
          brain.update(0.05, area, playerPos);
          expect(
            owned.includes(brain.state),
            `${tc.gimmickId} entered ${brain.state} after clearGimmick`,
          ).toBe(false);
        }
      }
    });
  });

  describe('Invariant 3: Exhaustive STATE_SPECS & getActiveClip() Coverage + Pose Sanity', () => {
    it('STATE_SPECS is the single source of truth for BRAIN_STATE_PRIORITY & BRAIN_STATE_MORPH_PROFILE across all 79+ states', () => {
      const specKeys = new Set(Object.keys(STATE_SPECS));
      const priorityKeys = new Set(Object.keys(BRAIN_STATE_PRIORITY));
      const morphKeys = new Set(Object.keys(BRAIN_STATE_MORPH_PROFILE));
      expect(specKeys).toEqual(priorityKeys);
      expect(specKeys).toEqual(morphKeys);
      expect(specKeys.size).toBeGreaterThanOrEqual(79);

      for (const state of specKeys as Set<BrainState>) {
        expect(BRAIN_STATE_PRIORITY[state]).toBe(STATE_SPECS[state].tier);
        expect(BRAIN_STATE_MORPH_PROFILE[state]).toBe(STATE_SPECS[state].morphProfile);
      }
    });

    it('every BrainState across all 4 species steps 5 frames without throwing and produces valid clips & finite pose', () => {
      const area = makeRichTestArea();
      const playerPos = { x: 0, z: 1.5 };
      const allStates = Object.keys(STATE_SPECS) as BrainState[];

      for (const speciesId of ALL_SPECIES_IDS) {
        for (const state of allStates) {
          const profile = createInitialProfileForSpecies(speciesId);
          profile.hatched = state !== 'EGG_IDLE';
          const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.31));
          brain.state = state;

          const clip = brain.getActiveClip();
          expect(typeof clip).toBe('string');
          expect(clip.length).toBeGreaterThan(0);

          for (let i = 0; i < 5; i++) {
            brain.update(0.016, area, playerPos);
          }
          const snap = brain.getSnapshot(area);
          expect(Number.isFinite(snap.x), `${speciesId}:${state} x`).toBe(true);
          expect(Number.isFinite(snap.y), `${speciesId}:${state} y`).toBe(true);
          expect(Number.isFinite(snap.z), `${speciesId}:${state} z`).toBe(true);
          expect(Number.isFinite(snap.yaw), `${speciesId}:${state} yaw`).toBe(true);
          expect(Number.isFinite(snap.pitch), `${speciesId}:${state} pitch`).toBe(true);
          expect(Number.isFinite(snap.roll), `${speciesId}:${state} roll`).toBe(true);
        }
      }
    });
  });

  describe('Invariant 4: One-Shot State Duration ↔ Authored .glb Clip Duration Parity', () => {
    for (const speciesId of ALL_SPECIES_IDS) {
      it(`${speciesId}: PetBrain one-shot durations stay aligned with authored ${speciesId}.glb NLA clip durations`, () => {
        const glbDurs = readGlbClipDurations(speciesId);
        const cfg = getSpeciesConfig(speciesId);

        // Hatch & Happy Hop species configs
        expect(Math.abs(cfg.hatchAnimDurationSec - glbDurs.hatch_pop)).toBeLessThanOrEqual(0.25);
        expect(Math.abs(cfg.happyHopDurationSec - glbDurs.happy_hop)).toBeLessThanOrEqual(0.25);

        // Surprise Emotes (all 4 authored across all 4 species)
        for (const emote of SURPRISE_EMOTE_CATALOG) {
          expect(glbDurs[emote.id], `${speciesId} missing surprise clip ${emote.id}`).toBeDefined();
          expect(
            Math.abs(emote.durationSec - glbDurs[emote.id]),
            `${speciesId} surprise ${emote.id} duration drift`,
          ).toBeLessThanOrEqual(0.12);
        }

        // Non-serenade one-shot Tricks in TRICK_CATALOG
        for (const trick of TRICK_CATALOG) {
          if (trick.id === 'trick_serenade') continue;
          const clipDur = glbDurs[trick.id];
          expect(clipDur, `${speciesId} missing trick clip ${trick.id}`).toBeDefined();
          const tolerance = trick.id === 'trick_highfive' ? 0.55 : 0.25;
          expect(
            Math.abs(trick.durationSec - clipDur),
            `${speciesId} trick ${trick.id} (${trick.durationSec}s) vs .glb (${clipDur}s)`,
          ).toBeLessThanOrEqual(tolerance);
        }

        // Standard 3-bite eating & sneeze durations
        expect(
          Math.abs(getTreatEatingSpec('berry').totalDurationSec - glbDurs.eat_chomp),
        ).toBeLessThanOrEqual(0.1);
        expect(Math.abs(ONE_SHOT_STATE_DURATIONS.SNEEZING - glbDurs.sneeze_puff)).toBeLessThanOrEqual(0.12);
      });
    }

    it('species-exclusive one-shots (takeoff, land, tug_tumble) match authored .glb clip durations', () => {
      const pteroDurs = readGlbClipDurations('ptero_mini');
      expect(Math.abs(ONE_SHOT_STATE_DURATIONS.TAKEOFF - pteroDurs.takeoff)).toBeLessThanOrEqual(0.08);
      expect(Math.abs(ONE_SHOT_STATE_DURATIONS.LANDING - pteroDurs.land)).toBeLessThanOrEqual(0.08);

      const rexDurs = readGlbClipDurations('rex_baby');
      expect(Math.abs(ONE_SHOT_STATE_DURATIONS.TUG_TUMBLE - rexDurs.tug_tumble)).toBeLessThanOrEqual(0.08);
    });
  });

  describe('Invariant 5: BrainFrameInputs Priority Consistency, Zero-GC Snapshot/Inputs Stability & NaN Safety', () => {
    it('routes all per-frame stimuli through BrainFrameInputs with consistent canEnterStimulus() priority & HAPPY_HOP parity', () => {
      const area = makeRichTestArea();

      // 1. All 4 previously bypassing stimuli (flowerRing, sparOffer, tugRope, snowball) respect light_social & protected_care!
      const checkProtected = (
        speciesId: SpeciesId,
        setup: (inp: ReturnType<typeof createBrainFrameInputs>) => void,
      ) => {
        const profile = createInitialProfileForSpecies(speciesId);
        profile.hatched = true;
        const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.4));
        const inputs = createBrainFrameInputs();
        setup(inputs);

        for (const guarded of ['SLEEPING', 'EATING', 'TRICK', 'BUDDY_BAND_JAM', 'BUDDY_SPAR'] as const) {
          brain.state = guarded;
          brain.update(0.016, area, inputs);
          expect(brain.state, `${speciesId} hijacked out of ${guarded}`).toBe(guarded);
        }

        // light_social IS interruptible by player play_toy / player_direct stimuli
        brain.state = 'BUDDY_CHEER';
        brain.update(0.016, area, inputs);
        expect(brain.state, `${speciesId} should respond to player toy from light_social`).not.toBe(
          'BUDDY_CHEER',
        );
      };

      checkProtected('brachio_baby', (inp) => {
        inp.flowerRing = { id: 1, active: true, heldByUser: false, x: 0.4, y: 0.4, z: 0.3 };
      });
      checkProtected('trike_baby', (inp) => {
        inp.sparOffer = { offered: true, side: 'right', x: 0.5, y: 0.35, z: 0.4 };
      });
      checkProtected('rex_baby', (inp) => {
        inp.tugRope = {
          active: true,
          mode: 'held_invite',
          x: 0.3,
          y: 0.25,
          z: 0.3,
          playerEndX: 0.3,
          playerEndY: 0.3,
          playerEndZ: 0.5,
          tension01: 0.1,
          liftFactor01: 0,
        };
      });
      checkProtected('rex_baby', (inp) => {
        inp.winterActive = true;
        inp.snowball = {
          id: 3,
          owner: 'player',
          mode: 'rolling',
          x: 0.5,
          y: 0.05,
          z: 0.4,
          vx: 0.1,
          vy: 0,
          vz: 0,
          radius: 0.044,
          growing: false,
          carrierSpecies: null,
        };
      });

      // 2. HAPPY_HOP (tier === 'calm') responds consistently to treat & ball via BrainFrameInputs,
      // while post-drop ballDropCooldown (1.2 s > every species' happyHopDurationSec) prevents FETCH_RETURN <-> HAPPY_HOP loops.
      const treatProfile = createInitialProfileForSpecies('rex_baby');
      treatProfile.hatched = true;
      const treatBrain = new PetBrain(treatProfile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.4));
      expect(treatBrain.state).toBe('HAPPY_HOP');
      expect(BRAIN_STATE_PRIORITY.HAPPY_HOP).toBe('calm');
      const treatInputs = createBrainFrameInputs();
      treatInputs.treat = { type: 'berry', x: 0.5, y: 0.05, z: 0.4, held: false };
      treatInputs.bubble = { id: 2, x: 0.3, y: 0.4, z: 0.3, radius: 0.05, sizeTier: 'medium' };
      treatBrain.update(0.016, area, treatInputs);
      // Treat wins over simultaneously present bubble in deterministic priority order!
      expect(treatBrain.state).toBe('SEEK_TREAT');

      const ballProfile = createInitialProfileForSpecies('rex_baby');
      ballProfile.hatched = true;
      const ballBrain = new PetBrain(ballProfile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.4));
      expect(ballBrain.state).toBe('HAPPY_HOP');
      const ballInputs = createBrainFrameInputs();
      ballInputs.playerPos.x = 0;
      ballInputs.playerPos.z = 0.65;
      ballInputs.ball = { active: true, x: 0.6, y: 0.05, z: 0.5, carried: false };
      ballBrain.update(0.016, area, ballInputs);
      expect(ballBrain.state).toBe('FETCH_CHASE');
      // Pick up ball -> return -> playful drop-bow -> dropBallHere() enters HAPPY_HOP with ballDropCooldown
      ballInputs.ball = { active: true, x: ballBrain.x, y: 0.05, z: ballBrain.z, carried: false };
      ballBrain.update(0.016, area, ballInputs);
      expect(ballBrain.state).toBe('FETCH_RETURN');
      ballInputs.ball = { active: true, x: ballBrain.x, y: 0.05, z: ballBrain.z, carried: true };
      ballBrain.update(0.016, area, ballInputs);
      expect(ballBrain.getActiveClip()).toBe('playful_bow');
      for (let i = 0; i < 24 && ballBrain.state === 'FETCH_RETURN'; i++) {
        ballBrain.update(0.016, area, ballInputs);
      }
      expect(ballBrain.state).toBe('HAPPY_HOP');
      expect(ballBrain.isBallDropCoolingDown()).toBe(true);
      // Even if a stale uncarried ball stimulus arrives during HAPPY_HOP, ballDropCooldown blocks re-chase
      ballInputs.ball = { active: true, x: ballBrain.x, y: 0.05, z: ballBrain.z, carried: false };
      ballBrain.update(0.016, area, ballInputs);
      expect(ballBrain.state).toBe('HAPPY_HOP');
      for (const speciesId of ALL_SPECIES_IDS) {
        expect(getSpeciesConfig(speciesId).happyHopDurationSec).toBeLessThan(1.2);
      }
    });

    for (const speciesId of ALL_SPECIES_IDS) {
      it(`${speciesId}: steady-state update() preserves BrainSnapshot, lookAtWorldPoint, drainEvents() & BrainFrameInputs reference identity`, () => {
        const area = makeRichTestArea();
        const inputs = createBrainFrameInputs();
        const playerPosRef = inputs.playerPos;
        const steadyStates: readonly BrainState[] = ['IDLE', 'WANDER', 'SLEEPING', 'FLY_PATROL'];

        for (const startState of steadyStates) {
          const profile = createInitialProfileForSpecies(speciesId);
          profile.hatched = true;
          const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.33));
          brain.drainEvents();
          brain.state = startState;
          if (startState === 'FLY_PATROL') {
            brain.y = 1.1;
          }

          resetBrainFrameInputs(inputs);
          expect(inputs.playerPos).toBe(playerPosRef);
          const snapRef = brain.getSnapshot(area);

          for (let i = 0; i < 60; i++) {
            brain.update(0.016, area, inputs);
            expect(brain.getSnapshot(area)).toBe(snapRef);
          }
        }

        // Shared EMPTY_EVENTS singleton when pendingEvents is empty
        const profile = createInitialProfileForSpecies(speciesId);
        profile.hatched = true;
        const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.33));
        brain.drainEvents();
        const emptyA = brain.drainEvents();
        const emptyB = brain.drainEvents();
        expect(emptyA).toBe(emptyB);
        expect(emptyA.length).toBe(0);

        // getSnapshot().lookAtWorldPoint reuses one pre-allocated point in-place when non-null
        brain.state = 'IDLE';
        resetBrainFrameInputs(inputs);
        inputs.heldToyLookTarget = { x: 0.4, y: 0.7, z: 0.9 };
        brain.update(0.016, area, inputs);
        const snap1 = brain.getSnapshot(area);
        const lookAtRef = snap1.lookAtWorldPoint;
        expect(lookAtRef).toEqual({ x: 0.4, y: 0.7, z: 0.9 });

        inputs.heldToyLookTarget = { x: -0.3, y: 0.5, z: 1.1 };
        brain.update(0.016, area, inputs);
        const snap2 = brain.getSnapshot(area);
        expect(snap2).toBe(snap1);
        expect(snap2.lookAtWorldPoint).toBe(lookAtRef);
        expect(snap2.lookAtWorldPoint).toEqual({ x: -0.3, y: 0.5, z: 1.1 });
      });
    }

    it('sanitizes NaN / Infinity inputs in update() and applyPetting() without poisoning moods, boutProgress01, or pose', () => {
      const area = makeRichTestArea();
      const profile = createInitialProfileForSpecies('rex_baby');
      profile.hatched = true;
      const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.33));
      brain.state = 'IDLE';

      brain.applyPetting('head', Number.NaN, Number.NaN);
      brain.applyPetting('head', -1, Number.POSITIVE_INFINITY);
      brain.update(Number.NaN, area, { x: Number.NaN, z: Number.POSITIVE_INFINITY });

      const snap = brain.getSnapshot(area);
      expect(Number.isFinite(brain.moods.affection)).toBe(true);
      expect(Number.isFinite(brain.moods.sleepiness)).toBe(true);
      expect(Number.isFinite(snap.boutProgress01)).toBe(true);
      expect(Number.isFinite(snap.x)).toBe(true);
      expect(Number.isFinite(snap.y)).toBe(true);
      expect(Number.isFinite(snap.z)).toBe(true);
      expect(Number.isFinite(snap.yaw)).toBe(true);
    });
  });
});
