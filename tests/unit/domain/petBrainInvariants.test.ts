import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_GIMMICK_IDS, GIMMICK_CATALOG } from '../../../src/core/gameplay/gimmickCoordinator.ts';
import {
  BRAIN_STATE_PRIORITY,
  getTreatEatingSpec,
  ONE_SHOT_STATE_DURATIONS,
  PetBrain,
  SURPRISE_EMOTE_CATALOG,
  type BrainState,
} from '../../../src/core/brain/petBrain.ts';
import { CLEAR_GIMMICK_HANDLERS, STATE_HANDLERS } from '../../../src/core/brain/stateRegistry.ts';
import type { TakeoffNextState } from '../../../src/core/brain/types.ts';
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
 * Extracts all comparable runtime state fields from a PetBrain (excluding the persistent
 * `profile` object and `rng` function reference) for strict full-state identity checks.
 */
function extractRuntimeStateForIdentity(brain: PetBrain) {
  return {
    moods: { ...brain.moods },
    state: brain.state,
    x: brain.x,
    y: brain.y,
    z: brain.z,
    yaw: brain.yaw,
    pitch: brain.pitch,
    roll: brain.roll,
    stateTimer: brain.stateTimer,
    nextActionDelay: brain.nextActionDelay,
    clipNonce: brain.clipNonce,
    pendingEvents: [...brain.pendingEvents],
    hide: {
      ...brain.hide,
      entryOut: { ...brain.hide.entryOut },
      peekPos: { ...brain.hide.peekPos },
      spotPos: { ...brain.hide.spotPos },
      pounceStart: { ...brain.hide.pounceStart },
      pounceEnd: { ...brain.hide.pounceEnd },
    },
    flight: {
      ...brain.flight,
      handOffers: { ...brain.flight.handOffers },
      handOfferLeftScratch: { ...brain.flight.handOfferLeftScratch },
      handOfferRightScratch: { ...brain.flight.handOfferRightScratch },
      clapRecallTarget: { ...brain.flight.clapRecallTarget },
      flyTarget: { ...brain.flight.flyTarget },
      landStart: { ...brain.flight.landStart },
      landEnd: { ...brain.flight.landEnd },
      activeHoops: [...brain.flight.activeHoops],
    },
    gimmick: {
      ...brain.gimmick,
      sparTarget: { ...brain.gimmick.sparTarget },
      tablePeekStandPos: { ...brain.gimmick.tablePeekStandPos },
      tablePeekLookTarget: { ...brain.gimmick.tablePeekLookTarget },
    },
    tug: { ...brain.tug },
    winter: {
      ...brain.winter,
      snowmanSmashTarget: { ...brain.winter.snowmanSmashTarget },
    },
    playdate: {
      ...brain.playdate,
      flybyOver: { ...brain.playdate.flybyOver },
      flybyExit: { ...brain.playdate.flybyExit },
      paradeFlyTarget: { ...brain.playdate.paradeFlyTarget },
      gatherPoseSlot: { ...brain.playdate.gatherPoseSlot },
      bandSlot: { ...brain.playdate.bandSlot },
      skyBoopTarget: { ...brain.playdate.skyBoopTarget },
    },
    core: {
      ...brain.core,
      bubblePopPos: { ...brain.core.bubblePopPos },
    },
    nav: {
      ...brain.nav,
      hopStart: { ...brain.nav.hopStart },
      hopEnd: { ...brain.nav.hopEnd },
      pathQueue: [...brain.nav.pathQueue],
      lookaheadScratch: { ...brain.nav.lookaheadScratch },
      clrScratch: { ...brain.nav.clrScratch },
      airPushScratch: { ...brain.nav.airPushScratch },
    },
    bond: {
      ...brain.bond,
      lastCategoryBoutSec: { ...brain.bond.lastCategoryBoutSec },
      moodThoughtCooldowns: { ...brain.bond.moodThoughtCooldowns },
    },
    lookAtScratch: { ...brain.lookAtScratch },
  };
}

describe('PetBrain Wave 4 Architectural Invariants', () => {
  describe('Invariant 1: resetToEgg() Full-State Identity (Zero Field Leaks)', () => {
    for (const speciesId of ALL_SPECIES_IDS) {
      it(`${speciesId}: mutating every subsystem then calling resetToEgg() matches a fresh unhatched PetBrain bit-for-bit`, () => {
        const area = makeRichTestArea();
        const resetPos = { x: 0.35, z: -0.25 };
        const resetFloorY = 0.05;

        const dirtyProfile = createInitialProfileForSpecies(speciesId);
        dirtyProfile.hatched = true;
        // Start with the same constant RNG so surpriseCooldown after resetToEgg matches exactFreshBrain
        const dirtyBrain = new PetBrain(dirtyProfile, { x: 0, z: 0 }, 0, () => 0.42, 1000);
        const exactFreshBrain = new PetBrain(
          createInitialProfileForSpecies(speciesId),
          resetPos,
          resetFloorY,
          () => 0.42,
          1000,
        );

        // Mutate top-level pose, moods, timers, events
        dirtyBrain.state = 'TUG_PULL';
        dirtyBrain.x = 1.2;
        dirtyBrain.y = 0.9;
        dirtyBrain.z = -0.8;
        dirtyBrain.yaw = 1.75;
        dirtyBrain.pitch = 0.22;
        dirtyBrain.roll = -0.31;
        dirtyBrain.stateTimer = 9.4;
        dirtyBrain.nextActionDelay = 7.7;
        dirtyBrain.clipNonce = 42;
        dirtyBrain.moods.curiosity = 0.99;
        dirtyBrain.moods.playfulness = 0.12;
        dirtyBrain.moods.hunger = 0.88;
        dirtyBrain.moods.sleepiness = 0.95;
        dirtyBrain.moods.affection = 0.91;
        dirtyBrain.pendingEvents.push({ type: 'happy_hop' }, { type: 'tummy_rumble' });
        dirtyBrain.lookAtScratch.x = 1.5;
        dirtyBrain.lookAtScratch.y = 0.8;
        dirtyBrain.lookAtScratch.z = -0.6;

        // Mutate hide bag
        dirtyBrain.hide.activeHideoutId = 'coffee_table';
        dirtyBrain.hide.approachPhase = 'duck_under';
        dirtyBrain.hide.entryOut = { x: 1, z: 2 };
        dirtyBrain.hide.peekPos = { x: 0.5, z: -0.5 };
        dirtyBrain.hide.spotPos = { x: 1.2, z: -0.3 };
        dirtyBrain.hide.duration = 9.1;
        dirtyBrain.hide.peekDuration = 8.2;
        dirtyBrain.hide.cooldown = 19.5;
        dirtyBrain.hide.pounceStart = { x: 0.2, z: 0.4 };
        dirtyBrain.hide.pounceEnd = { x: 0.8, z: 0.9 };
        dirtyBrain.hide.pounceProgress = 0.77;
        dirtyBrain.hide.pounceClearedEdge = true;
        dirtyBrain.hide.crouchBlend = 0.84;
        dirtyBrain.hide.lastOverheadCeilingY = 0.44;
        dirtyBrain.hide.peekClip = 'curious_tilt';
        dirtyBrain.hide.peekSwapped = true;
        dirtyBrain.hide.rustleTimer = 0.1;

        // Mutate flight bag
        dirtyBrain.flight.perchedOnHand = true;
        dirtyBrain.flight.perchedHandSide = 'left';
        dirtyBrain.flight.activeHandPerch = {
          offered: true,
          side: 'left',
          x: 0.3,
          y: 1.1,
          z: 0.4,
          facingYaw: 1.2,
          handSpeed: 0.5,
          handVelY: 0.2,
        };
        dirtyBrain.flight.handOffers.left = dirtyBrain.flight.activeHandPerch;
        dirtyBrain.flight.handOffers.right = dirtyBrain.flight.activeHandPerch;
        dirtyBrain.flight.handOfferLeftScratch.offered = true;
        dirtyBrain.flight.handOfferLeftScratch.x = 0.4;
        dirtyBrain.flight.handOfferLeftScratch.y = 1.2;
        dirtyBrain.flight.handOfferLeftScratch.z = -0.3;
        dirtyBrain.flight.handOfferLeftScratch.facingYaw = 0.9;
        dirtyBrain.flight.handOfferLeftScratch.handSpeed = 0.4;
        dirtyBrain.flight.handOfferLeftScratch.handVelY = 0.1;
        dirtyBrain.flight.handOfferRightScratch.offered = true;
        dirtyBrain.flight.handOfferRightScratch.x = -0.2;
        dirtyBrain.flight.handOfferRightScratch.y = 1.3;
        dirtyBrain.flight.handOfferRightScratch.z = 0.5;
        dirtyBrain.flight.handOfferRightScratch.facingYaw = -0.7;
        dirtyBrain.flight.handOfferRightScratch.handSpeed = 0.6;
        dirtyBrain.flight.handOfferRightScratch.handVelY = -0.2;
        dirtyBrain.flight.targetPerchSide = 'left';
        dirtyBrain.flight.wasHandShuttle = true;
        dirtyBrain.flight.shuttleCooldown = 1.1;
        dirtyBrain.flight.otherHandOfferedOnLand = true;
        dirtyBrain.flight.boomerangPending = true;
        dirtyBrain.flight.activeThermal = { active: true, x: 0, z: 0, baseY: 0, topY: 2, radius: 0.6 };
        dirtyBrain.flight.thermalAngle = 2.4;
        dirtyBrain.flight.thermalBarrelRolled = true;
        dirtyBrain.flight.thermalRollTimer = 0.35;
        dirtyBrain.flight.clapRecallTarget = { x: 1, y: 1.5, z: -1 };
        dirtyBrain.flight.handPerchCooldown = 2.5;
        dirtyBrain.flight.flyTarget = { x: 1, y: 1.8, z: 1 };
        dirtyBrain.flight.flyWaypointsLeft = 4;
        dirtyBrain.flight.flyGlideMode = true;
        dirtyBrain.flight.flyGlideTimer = 1.9;
        dirtyBrain.flight.flapSoundTimer = 0.3;
        dirtyBrain.flight.takeoffNextState = 'HOOP_RUN';
        dirtyBrain.flight.takeoffStartY = 0.6;
        dirtyBrain.flight.landStart = { x: 1, y: 1, z: 1 };
        dirtyBrain.flight.landEnd = { x: 2, y: 0.4, z: 2 };
        dirtyBrain.flight.landDestinationSurfaceId = 'sofa';
        dirtyBrain.flight.landToHand = true;
        dirtyBrain.flight.flyDestinationSurfaceId = 'sofa';
        dirtyBrain.flight.seekingAirTreat = true;
        dirtyBrain.flight.currentRoostId = 'shelf_1';
        dirtyBrain.flight.targetRoost = {
          id: 'shelf_1',
          label: 'shelf',
          x: 0,
          y: 1.4,
          z: -1.8,
          minX: -0.4,
          maxX: 0.4,
          minZ: -1.9,
          maxZ: -1.7,
        };
        dirtyBrain.flight.roostCycleIdx = 3;
        dirtyBrain.flight.activeWallCling = {
          id: 'wall_1',
          label: 'wall',
          x: 0,
          y: 1.5,
          z: -1.9,
          nx: 0,
          nz: 1,
        };
        dirtyBrain.flight.wallClingCycleIdx = 2;
        dirtyBrain.flight.wallClingDuration = 9.9;
        dirtyBrain.flight.activeHoops = [
          { id: 7, x: 0, y: 1.2, z: 0, nx: 0, ny: 0, nz: 1, radius: 0.35, passed: false },
        ];
        dirtyBrain.flight.targetHoopId = 7;
        dirtyBrain.flight.hoopPhase = 'thread';
        dirtyBrain.flight.hoopSideSign = -1;
        dirtyBrain.flight.hoopCombo = 5;
        dirtyBrain.flight.hoopComboTimer = 4.2;
        dirtyBrain.flight.activeTreasure = {
          active: true,
          carriedByTalons: true,
          heldByUser: false,
          x: 0.3,
          y: 0.1,
          z: 0.2,
        };
        dirtyBrain.flight.carryingTreasure = true;
        dirtyBrain.flight.treasureDeliverCooldown = 2.9;
        dirtyBrain.flight.perchChirpTimer = 0.2;

        // Mutate species gimmick bag
        dirtyBrain.gimmick.activeGroomZone = 'frill';
        dirtyBrain.gimmick.sparTarget = { x: 0.5, y: 0.6, z: 0.7 };
        dirtyBrain.gimmick.sparSide = 'left';
        dirtyBrain.gimmick.sparOneShot = true;
        dirtyBrain.gimmick.sparOfferHeld = true;
        dirtyBrain.gimmick.sparCooldown = 2.1;
        dirtyBrain.gimmick.sparPawEventSent = true;
        dirtyBrain.gimmick.sparBoopSent = true;
        dirtyBrain.gimmick.activeMelon = {
          active: true,
          heldByUser: false,
          x: 0.4,
          y: 0.1,
          z: 0.4,
          moving: false,
        };
        dirtyBrain.gimmick.melonNudgeCooldown = 2.3;
        dirtyBrain.gimmick.melonNudgeSent = true;
        dirtyBrain.gimmick.melonPushDirX = -1;
        dirtyBrain.gimmick.melonPushDirZ = 0;
        dirtyBrain.gimmick.tablePeekStandPos = { x: 0.8, z: -0.4 };
        dirtyBrain.gimmick.tablePeekLookTarget = { x: 1.2, y: 0.6, z: -0.4 };
        dirtyBrain.gimmick.tablePeekLabel = 'couch';
        dirtyBrain.gimmick.activeFlowerRing = {
          id: 9,
          active: true,
          heldByUser: false,
          x: 0.2,
          y: 0.2,
          z: 0.2,
        };
        dirtyBrain.gimmick.stackedRingsCount = 3;
        dirtyBrain.gimmick.ringCatchCooldown = 1.5;
        dirtyBrain.gimmick.ringCatchSent = true;
        dirtyBrain.gimmick.ringShakeSent = true;
        dirtyBrain.gimmick.ringCatchId = 9;
        dirtyBrain.gimmick.neckHugDuration = 5.0;
        dirtyBrain.gimmick.neckHugHeartSent = true;
        dirtyBrain.gimmick.stompBeatCount = 3;
        dirtyBrain.gimmick.stompBeatTimer = 0.4;

        // Mutate tug bag
        dirtyBrain.tug.carryingTugRope = true;
        dirtyBrain.tug.activeTugRope = {
          active: true,
          mode: 'tug_player',
          x: 0.1,
          y: 0.2,
          z: 0.3,
          playerEndX: 0.1,
          playerEndY: 0.6,
          playerEndZ: 0.8,
          tension01: 0.8,
          liftFactor01: 0.5,
        };
        dirtyBrain.tug.cooldown = 1.9;
        dirtyBrain.tug.stalkPhase = true;
        dirtyBrain.tug.stalkTimer = 0.25;
        dirtyBrain.tug.skidDustTimer = 0.3;
        dirtyBrain.tug.tumblePlopSent = true;
        dirtyBrain.tug.isBuddyPull = true;
        dirtyBrain.tug.buddyTargetX = 0.6;
        dirtyBrain.tug.buddyTargetZ = -0.6;
        dirtyBrain.tug.buddyDuration = 5.1;

        // Mutate winter bag
        dirtyBrain.winter.carryingSnowballInTalons = true;
        dirtyBrain.winter.activeSnowball = {
          id: 4,
          mode: 'rolling',
          owner: 'player',
          carrierSpecies: null,
          x: 0.2,
          y: 0.1,
          z: 0.3,
          vx: 0.5,
          vy: 0,
          vz: 0.5,
          radius: 0.08,
          growing: false,
        };
        dirtyBrain.winter.activeSnowman = {
          active: true,
          stage: 3,
          readyToSmash: true,
          x: 0.5,
          y: 0,
          z: 0.5,
        };
        dirtyBrain.winter.bomberTarget = { x: 0.1, z: 0.1 };
        dirtyBrain.winter.cooldown = 2.2;
        dirtyBrain.winter.reactKind = 'horn_kebab';
        dirtyBrain.winter.reactPhase = 2;
        dirtyBrain.winter.reactActionSent = true;
        dirtyBrain.winter.rexSnowToggle = true;
        dirtyBrain.winter.snoutSnowVisible = true;
        dirtyBrain.winter.hornSnowVisible = true;
        dirtyBrain.winter.neckSnowVisible = true;
        dirtyBrain.winter.bomberDropTimer = 0.5;
        dirtyBrain.winter.bomberDropped = true;
        dirtyBrain.winter.snowmanSmashPhase = 'celebrate';
        dirtyBrain.winter.snowmanSmashFlying = true;
        dirtyBrain.winter.snowmanSmashTarget = { x: 0.5, y: 0.2, z: 0.5 };
        dirtyBrain.winter.snowmanSmashHitSent = true;

        // Mutate playdate bag
        dirtyBrain.playdate.partnerId = 'trike_baby';
        dirtyBrain.playdate.targetX = 0.9;
        dirtyBrain.playdate.targetZ = -0.7;
        dirtyBrain.playdate.duration = 5.5;
        dirtyBrain.playdate.clip = 'photo_pose';
        dirtyBrain.playdate.chirpSent = true;
        dirtyBrain.playdate.lookTarget = { x: 0.5, y: 0.5, z: 0.5 };
        dirtyBrain.playdate.sparPhase = 2;
        dirtyBrain.playdate.sparBoopSent = true;
        dirtyBrain.playdate.sparMidX = 0.2;
        dirtyBrain.playdate.sparMidZ = 0.3;
        dirtyBrain.playdate.flybyOver = { x: 1, y: 1, z: 1 };
        dirtyBrain.playdate.flybyExit = { x: 2, y: 1.5, z: 2 };
        dirtyBrain.playdate.flybyPassedOver = true;
        dirtyBrain.playdate.flybyTurboActive = true;
        dirtyBrain.playdate.cheerClip = 'happy_dance';
        dirtyBrain.playdate.paradeFlying = true;
        dirtyBrain.playdate.paradeFlyTarget = { x: 0.4, y: 1.2, z: 0.4 };
        dirtyBrain.playdate.gatherPoseSlot = { x: 0.3, y: 0.2, z: 0.3 };
        dirtyBrain.playdate.gatherFaceX = 0.5;
        dirtyBrain.playdate.gatherFaceZ = 0.9;
        dirtyBrain.playdate.gatherArrived = true;
        dirtyBrain.playdate.gatherHoldTimer = 2.4;
        dirtyBrain.playdate.gatherHoldDuration = 9.0;
        dirtyBrain.playdate.gatherFlying = true;
        dirtyBrain.playdate.gatherWaveEmote = 'photo_pose';
        dirtyBrain.playdate.gatherWaveDelay = 0.4;
        dirtyBrain.playdate.gatherWaveActive = true;
        dirtyBrain.playdate.gatherWaveElapsed = 0.8;
        dirtyBrain.playdate.delayedReaction = { kind: 'yawn_nap', timer: 0.7 };
        dirtyBrain.playdate.highFiveBuddyPartnerId = 'rex_baby';
        dirtyBrain.playdate.highFiveBuddyTargetX = 0.4;
        dirtyBrain.playdate.highFiveBuddyTargetZ = 0.5;
        dirtyBrain.playdate.highFiveBuddySent = true;
        dirtyBrain.playdate.chorusPendingTrick = 'happy_dance';
        dirtyBrain.playdate.chorusDelayTimer = 0.6;
        dirtyBrain.playdate.napOffsetX = 0.5;
        dirtyBrain.playdate.napOffsetZ = 0.4;
        dirtyBrain.playdate.passReceiverId = 'brachio_baby';
        dirtyBrain.playdate.passTargetX = 0.7;
        dirtyBrain.playdate.passTargetZ = 0.8;
        dirtyBrain.playdate.passSent = true;
        dirtyBrain.playdate.cuddleArrived = true;
        dirtyBrain.playdate.cuddleLookX = 0.3;
        dirtyBrain.playdate.cuddleLookZ = 0.6;
        dirtyBrain.playdate.bandSlot = { x: 0.2, y: 0.4, z: 0.6 };
        dirtyBrain.playdate.bandFaceX = 0.9;
        dirtyBrain.playdate.bandFaceZ = 0.8;
        dirtyBrain.playdate.bandFlying = true;
        dirtyBrain.playdate.bandArrived = true;
        dirtyBrain.playdate.bandHoldTimer = 3.1;
        dirtyBrain.playdate.bandDuration = 15.0;
        dirtyBrain.playdate.bandRiffClip = 'stomp_dance';
        dirtyBrain.playdate.bandRiffTimer = 0.8;
        dirtyBrain.playdate.bandBeatNonce = 17;
        dirtyBrain.playdate.skyBoopTarget = { x: 0.2, y: 0.7, z: 0.2 };
        dirtyBrain.playdate.skyBoopFlying = true;
        dirtyBrain.playdate.skyBoopConnected = true;
        dirtyBrain.playdate.farewellDuration = 1.9;
        dirtyBrain.playdate.slowPetSec = 2.1;
        dirtyBrain.playdate.slowPetCooldown = 8.0;
        dirtyBrain.playdate.slowPetHumTimer = 0.5;
        dirtyBrain.playdate.fastTickleSec = 0.7;
        dirtyBrain.playdate.fastTickleCooldown = 4.0;

        // Mutate core interaction bag
        dirtyBrain.core.eggTaps = 3;
        dirtyBrain.core.eggInviteTimer = 0.2;
        dirtyBrain.core.petHoldTimer = 1.2;
        dirtyBrain.core.petFeedbackCooldown = 0.5;
        dirtyBrain.core.activeTreat = { type: 'pepper', x: 0.2, y: 0.1, z: 0.2, held: true };
        dirtyBrain.core.treatWasHeld = true;
        dirtyBrain.core.treatHoldGrace = 0.3;
        dirtyBrain.core.waitingForHeldTreat = true;
        dirtyBrain.core.eatingTreatType = 'pepper';
        dirtyBrain.core.eatingTreatId = 4;
        dirtyBrain.core.eatingTreatWasHeld = true;
        dirtyBrain.core.eatingBitesDone = 2;
        dirtyBrain.core.eatingGulpSent = true;
        dirtyBrain.core.slowChewActive = true;
        dirtyBrain.core.fullTummyDeclineTimer = 1.4;
        dirtyBrain.core.menuAnticipationTimer = 0.6;
        dirtyBrain.core.heldToyLookTarget = { x: 0.1, y: 0.5, z: 0.9 };
        dirtyBrain.core.heldTreatBegTimer = 0.8;
        dirtyBrain.core.sneezeInhaled = true;
        dirtyBrain.core.sneezeBlasted = true;
        dirtyBrain.core.activeBall = { active: true, carried: false, x: 0.4, y: 0.1, z: 0.4 };
        dirtyBrain.core.carryingBall = true;
        dirtyBrain.core.ballDropCooldown = 1.1;
        dirtyBrain.core.activeFirefly = { active: true, x: 0.3, y: 0.3, z: 0.3 };
        dirtyBrain.core.pounceStartX = 0.2;
        dirtyBrain.core.pounceStartZ = 0.2;
        dirtyBrain.core.pounceTargetX = 0.5;
        dirtyBrain.core.pounceTargetZ = 0.5;
        dirtyBrain.core.pounceCooldown = 1.2;
        dirtyBrain.core.zzzTimer = 1.4;
        dirtyBrain.core.wantNap = true;
        dirtyBrain.core.activeBubble = {
          id: 12,
          x: 0.2,
          y: 0.5,
          z: 0.2,
          radius: 0.08,
          sizeTier: 'medium',
          spawnedBy: null,
        };
        dirtyBrain.core.bubblePopId = 12;
        dirtyBrain.core.bubblePopPos = { x: 0.2, y: 0.5, z: 0.2 };
        dirtyBrain.core.bubblePopDone = true;
        dirtyBrain.core.bubblePopStartY = 0.15;
        dirtyBrain.core.bubbleChaseFlying = true;
        dirtyBrain.core.bubblePuffSent = true;
        dirtyBrain.core.bubblePopSpawnedBy = 'brachio_baby';
        dirtyBrain.core.bubbleStreakCount = 3;
        dirtyBrain.core.bubbleStreakTimer = 5.0;
        dirtyBrain.core.activeTrick = 'trick_highfive';
        dirtyBrain.core.activeTrickDuration = 2.5;
        dirtyBrain.core.trickClipOverride = 'startle_giggle';
        dirtyBrain.core.trickCycleIdx = 4;
        dirtyBrain.core.highFiveConnectedThisTrick = true;
        dirtyBrain.core.queuedComboTrick = 'trick_rawr';
        dirtyBrain.core.activeSurprise = 'silly_wiggle';
        dirtyBrain.core.activeSurpriseDuration = 2.1;
        dirtyBrain.core.lastSurpriseEmote = 'wave_hello';
        dirtyBrain.core.surpriseCooldown = 1.0;
        dirtyBrain.core.pendingWelcomeGift = true;
        dirtyBrain.core.welcomeGiftKind = 'sky_feather';
        dirtyBrain.core.giftBringFlying = true;
        dirtyBrain.core.activeXylophone = { active: true, x: 0.3, y: 0, z: 0.3, yaw: 0.5 };
        dirtyBrain.core.xylophoneCooldown = 9.0;
        dirtyBrain.core.xyloNotesLeft = 5;
        dirtyBrain.core.xyloNoteTimer = 0.2;
        dirtyBrain.core.xyloMelodyStep = 2;
        dirtyBrain.core.xylophoneNoteNonce = 11;
        dirtyBrain.core.xyloApproachFlying = true;

        // Mutate nav bag
        dirtyBrain.nav.currentSurfaceId = 'sofa';
        dirtyBrain.nav.hopIsNestTransition = true;
        dirtyBrain.nav.pendingHopTarget = {
          surfaceId: 'sofa',
          launchPoint: { x: 0, z: 0 },
          landingPoint: { x: -1, z: -0.2 },
        };
        dirtyBrain.nav.hopStart = { x: 0.1, y: 0.2, z: 0.3 };
        dirtyBrain.nav.hopEnd = { x: 0.4, y: 0.5, z: 0.6 };
        dirtyBrain.nav.hopDuration = 1.2;
        dirtyBrain.nav.hopPeakExtra = 0.5;
        dirtyBrain.nav.hopDestinationSurfaceId = 'sofa';
        dirtyBrain.nav.hopLandingAction = () => {};
        dirtyBrain.nav.elevatedWandersLeft = 3;
        dirtyBrain.nav.pathQueue = [{ x: 0.5, z: 0.5 }];
        dirtyBrain.nav.isRunning = true;
        dirtyBrain.nav.stepAccum = 0.15;
        dirtyBrain.nav.repathTimer = 0.4;
        dirtyBrain.nav.stuckTimer = 0.45;
        dirtyBrain.nav.stuckReplanCount = 2;
        dirtyBrain.nav.stuckAnchorX = 0.8;
        dirtyBrain.nav.stuckAnchorZ = 0.9;
        dirtyBrain.nav.netWindowTimer = 0.6;
        dirtyBrain.nav.netWindowAnchorX = 0.7;
        dirtyBrain.nav.netWindowAnchorZ = 0.7;
        dirtyBrain.nav.blockedPathStreak = 3;
        dirtyBrain.nav.recentStuckSpot = { x: 0.5, z: 0.5, radius: 0.65 };
        dirtyBrain.nav.recentStuckTimer = 3.0;
        dirtyBrain.nav.lookaheadScratch.x = 0.4;
        dirtyBrain.nav.lookaheadScratch.z = 0.4;
        dirtyBrain.nav.lastTrackedState = 'FETCH_CHASE';
        dirtyBrain.nav.lastPathReachable = false;
        dirtyBrain.nav.treatGiveUpCooldown = 2.0;
        dirtyBrain.nav.fireflyGiveUpCooldown = 2.0;
        dirtyBrain.nav.bubbleGiveUpCooldown = 2.0;
        dirtyBrain.nav.ignoredTreatPos = { x: 0.3, z: 0.3 };
        dirtyBrain.nav.ignoredBallPos = { x: 0.4, z: 0.4 };
        dirtyBrain.nav.approachGoalPos = { x: 0.5, z: 0.5 };
        dirtyBrain.nav.clrScratch.clearance = 0.5;
        dirtyBrain.nav.clrScratch.nx = 1;
        dirtyBrain.nav.clrScratch.nz = 0;
        dirtyBrain.nav.airPushScratch.x = 0.2;
        dirtyBrain.nav.airPushScratch.z = -0.3;

        // Mutate bond runtime bag
        dirtyBrain.bond.bondClockSec = 412;
        dirtyBrain.bond.lastCategoryBoutSec.pet = 123;
        dirtyBrain.bond.lastCategoryBoutSec.feed = 234;
        dirtyBrain.bond.petBoutSec = 0.4;
        dirtyBrain.bond.petBoutTravelM = 0.12;
        dirtyBrain.bond.petBoutIdleDecay = 2.5;
        dirtyBrain.bond.triggeredGroomActive = true;
        dirtyBrain.bond.triggeredGroomAwarded = true;
        dirtyBrain.bond.bubbleBurstPopCount = 2;
        dirtyBrain.bond.bubbleBurstResetTimer = 7.0;
        dirtyBrain.bond.restPresenceSec = 3.5;
        dirtyBrain.bond.restAwardedThisNap = true;
        dirtyBrain.bond.activeDesireCategory = 'fetch';
        dirtyBrain.bond.desireCooldownTimer = 150;
        dirtyBrain.bond.desireElapsedSec = 42;
        dirtyBrain.bond.lastMilestonePrompted = 'first_trust_touch';
        dirtyBrain.bond.playdateActiveHint = true;
        dirtyBrain.bond.fetchStreakCount = 3;
        dirtyBrain.bond.fetchStreakTimer = 12;
        dirtyBrain.bond.fireflyStreakCount = 4;
        dirtyBrain.bond.fireflyStreakTimer = 8;
        dirtyBrain.bond.tummyRumbleCooldown = 1;
        dirtyBrain.bond.activeThought = 'play_ball';
        dirtyBrain.bond.thoughtSource = 'desire';
        dirtyBrain.bond.thoughtVisibleTimer = 4.0;
        dirtyBrain.bond.thoughtCooldownTimer = 11.0;
        dirtyBrain.bond.recentThoughtKind = 'pet_heart';
        dirtyBrain.bond.recentThoughtSource = 'mood';
        dirtyBrain.bond.recentThoughtGraceTimer = 2.0;
        dirtyBrain.bond.playThoughtToggle = true;
        dirtyBrain.bond.moodThoughtCooldowns.curious = 10;
        dirtyBrain.bond.moodThoughtCooldowns.playful = 20;
        dirtyBrain.bond.moodThoughtCooldowns.hungry = 30;
        dirtyBrain.bond.moodThoughtCooldowns.sleepy = 40;
        dirtyBrain.bond.moodThoughtCooldowns.affectionate = 50;
        dirtyBrain.bond.lastKnownQuirk = 'cuddlebug';

        // Capture bag object references to prove in-place reset (zero bag re-allocation!)
        const hideRef = dirtyBrain.hide;
        const flightRef = dirtyBrain.flight;
        const gimmickRef = dirtyBrain.gimmick;
        const tugRef = dirtyBrain.tug;
        const winterRef = dirtyBrain.winter;
        const playdateRef = dirtyBrain.playdate;
        const coreRef = dirtyBrain.core;
        const navRef = dirtyBrain.nav;
        const bondRef = dirtyBrain.bond;
        const lookAtScratchRef = dirtyBrain.lookAtScratch;
        const handOfferLeftRef = dirtyBrain.flight.handOfferLeftScratch;
        const handOfferRightRef = dirtyBrain.flight.handOfferRightScratch;

        // Reset back to egg and also align profile to unhatched baseline for snapshot comparison
        Object.assign(dirtyBrain.profile, createInitialProfileForSpecies(speciesId));
        dirtyBrain.resetToEgg(resetPos, resetFloorY);

        // Pre-allocated state bags & scratch vectors are mutated in-place (zero allocation!)
        expect(dirtyBrain.hide).toBe(hideRef);
        expect(dirtyBrain.flight).toBe(flightRef);
        expect(dirtyBrain.gimmick).toBe(gimmickRef);
        expect(dirtyBrain.tug).toBe(tugRef);
        expect(dirtyBrain.winter).toBe(winterRef);
        expect(dirtyBrain.playdate).toBe(playdateRef);
        expect(dirtyBrain.core).toBe(coreRef);
        expect(dirtyBrain.nav).toBe(navRef);
        expect(dirtyBrain.bond).toBe(bondRef);
        expect(dirtyBrain.lookAtScratch).toBe(lookAtScratchRef);
        expect(dirtyBrain.flight.handOfferLeftScratch).toBe(handOfferLeftRef);
        expect(dirtyBrain.flight.handOfferRightScratch).toBe(handOfferRightRef);

        // Own-key completeness: every own key on PetBrain (except profile & rng) is compared
        const dirtyOwnKeyList = Object.keys(dirtyBrain);
        expect(new Set(dirtyOwnKeyList)).toEqual(new Set(Object.keys(exactFreshBrain)));
        const extractedDirty = extractRuntimeStateForIdentity(dirtyBrain);
        const extractedFresh = extractRuntimeStateForIdentity(exactFreshBrain);
        expect(new Set(Object.keys(extractedDirty))).toEqual(
          new Set(dirtyOwnKeyList.filter((k) => k !== 'profile' && k !== 'rng')),
        );

        // Strict full-state identity: EVERY runtime field matches a freshly constructed PetBrain
        expect(extractedDirty).toEqual(extractedFresh);
        // Strict snapshot identity
        expect(dirtyBrain.getSnapshot(area)).toEqual(exactFreshBrain.getSnapshot(area));
      });
    }
  });

  describe('Invariant 2: clearGimmick() Exhaustive Coverage Across Every GimmickId & Owned BrainState', () => {
    it('CLEAR_GIMMICK_HANDLERS covers 100% of ALL_GIMMICK_IDS with zero missing or extra keys', () => {
      const handlerSet = new Set(Object.keys(CLEAR_GIMMICK_HANDLERS));
      const catalogSet = new Set<string>(ALL_GIMMICK_IDS);
      expect(handlerSet).toEqual(catalogSet);
    });

    for (const gimmickId of ALL_GIMMICK_IDS) {
      const spec = GIMMICK_CATALOG[gimmickId];
      it(`${gimmickId}: exits every owned BrainState & pending TAKEOFF cleanly to calm state with finite pose`, () => {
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
            if (gimmickId === 'bubbles' && speciesId === 'ptero_mini') {
              brain.core.bubbleChaseFlying = true;
            }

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
            expect(Number.isFinite(brain.x)).toBe(true);
            expect(Number.isFinite(brain.y)).toBe(true);
            expect(Number.isFinite(brain.z)).toBe(true);
            expect(Number.isFinite(brain.yaw)).toBe(true);
            expect(Number.isFinite(brain.pitch)).toBe(true);
            expect(Number.isFinite(brain.roll)).toBe(true);
          }
        }
      });
    }

    it('ptero_mini exits HAND_PERCHED and airborne gimmick states into FLY_PATROL with flyWaypointsLeft >= 1', () => {
      const area = makeRichTestArea();
      const playerPos = { x: 0, z: 1.5 };

      // HAND_PERCHED must transition into FLY_PATROL (never drop to IDLE) and emit hand_perch_takeoff
      const perchProfile = createInitialProfileForSpecies('ptero_mini');
      perchProfile.hatched = true;
      const perchBrain = new PetBrain(perchProfile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.25));
      perchBrain.drainEvents();
      perchBrain.state = 'HAND_PERCHED';
      perchBrain.perchedOnHand = true;
      perchBrain.perchedHandSide = 'right';
      perchBrain.y = 1.15;
      perchBrain.flight.flyWaypointsLeft = 0;

      perchBrain.clearGimmick('hand_perch');
      expect(perchBrain.state).toBe('FLY_PATROL');
      expect(perchBrain.perchedOnHand).toBe(false);
      expect(perchBrain.flight.flyWaypointsLeft).toBeGreaterThanOrEqual(1);
      expect(perchBrain.drainEvents().some((e) => e.type === 'hand_perch_takeoff')).toBe(true);
      perchBrain.update(0.016, area, playerPos);
      expect(perchBrain.y).toBeGreaterThan(0.5);

      // Airborne gimmick states must stay airborne in FLY_PATROL with flyWaypointsLeft >= 1
      const airborneCases: Array<{
        gimmickId: 'bubbles' | 'sky_hoops' | 'thermal' | 'snowball';
        state: BrainState;
        setup?: (b: PetBrain) => void;
      }> = [
        {
          gimmickId: 'bubbles',
          state: 'BUBBLE_CHASE',
          setup: (b) => {
            b.core.bubbleChaseFlying = true;
          },
        },
        { gimmickId: 'sky_hoops', state: 'HOOP_RUN' },
        { gimmickId: 'thermal', state: 'THERMAL_SOAR' },
        { gimmickId: 'snowball', state: 'SNOW_BOMBER_FLY' },
      ];

      for (const tc of airborneCases) {
        const profile = createInitialProfileForSpecies('ptero_mini');
        profile.hatched = true;
        const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.25));
        brain.state = tc.state;
        brain.y = 1.2;
        brain.flight.flyWaypointsLeft = 0;
        tc.setup?.(brain);

        brain.clearGimmick(tc.gimmickId);
        expect(brain.state, `${tc.gimmickId}:${tc.state} should exit to FLY_PATROL`).toBe('FLY_PATROL');
        expect(brain.flight.flyWaypointsLeft).toBeGreaterThanOrEqual(1);
      }
    });

    it('cancels pending TAKEOFF targets for every flying-compatible gimmick and every owned BrainState', () => {
      const flyingGimmicks = ALL_GIMMICK_IDS.filter(
        (id) =>
          (GIMMICK_CATALOG[id].speciesOwner === 'all' || GIMMICK_CATALOG[id].speciesOwner === 'ptero_mini') &&
          GIMMICK_CATALOG[id].brainStates.length > 0,
      );
      expect(flyingGimmicks.length).toBeGreaterThan(0);
      for (const gimmickId of flyingGimmicks) {
        for (const ownedState of GIMMICK_CATALOG[gimmickId].brainStates) {
          const takeoffTarget = ownedState as TakeoffNextState;
          const profile = createInitialProfileForSpecies('ptero_mini');
          profile.hatched = true;
          const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.25));
          brain.state = 'TAKEOFF';
          brain.flight.takeoffNextState = takeoffTarget;
          brain.clearGimmick(gimmickId);
          expect(brain.flight.takeoffNextState).toBe('FLY_PATROL');
        }
      }
    });
  });

  describe('Invariant 3: Exhaustive STATE_HANDLERS & getActiveClip() Coverage + Pose Sanity', () => {
    it('STATE_HANDLERS covers 100% of BrainState keys in BRAIN_STATE_PRIORITY', () => {
      const prioritySet = new Set(Object.keys(BRAIN_STATE_PRIORITY));
      const handlerSet = new Set(Object.keys(STATE_HANDLERS));
      expect(handlerSet).toEqual(prioritySet);
      expect(handlerSet.size).toBeGreaterThanOrEqual(79);
    });

    it('every BrainState across all 4 species steps 5 frames without throwing and produces valid clips & finite pose', () => {
      const area = makeRichTestArea();
      const playerPos = { x: 0, z: 1.5 };
      const allStates = Object.keys(BRAIN_STATE_PRIORITY) as BrainState[];

      for (const speciesId of ALL_SPECIES_IDS) {
        for (const state of allStates) {
          const profile = createInitialProfileForSpecies(speciesId);
          profile.hatched = state !== 'EGG_IDLE';
          const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.31));
          brain.state = state;
          brain.stateTimer = 0;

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
          // High-five holds the raised paw slightly longer for interactive tapping; others match closely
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

  describe('Invariant 5: Steady-State Zero-GC update(), drainEvents(), getSnapshot() & NaN Safety', () => {
    const steadyStates: readonly BrainState[] = ['IDLE', 'WANDER', 'SLEEPING', 'FLY_PATROL'];

    for (const speciesId of ALL_SPECIES_IDS) {
      it(`${speciesId}: 60 steady-state frames preserve reference identity on all 9 state bags, scratch vectors, drainEvents() & getSnapshot().lookAtWorldPoint`, () => {
        const area = makeRichTestArea();
        const playerPos = { x: 0, z: 1.5 };

        for (const startState of steadyStates) {
          const profile = createInitialProfileForSpecies(speciesId);
          profile.hatched = true;
          const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.33));
          brain.drainEvents();
          brain.state = startState;
          brain.stateTimer = 0;
          if (startState === 'WANDER') {
            brain.nav.pathQueue = [{ x: 0.6, z: 0.4 }];
          } else if (startState === 'FLY_PATROL') {
            brain.y = 1.1;
            brain.flight.flyWaypointsLeft = 3;
            brain.flight.flyTarget.x = 0.5;
            brain.flight.flyTarget.y = 1.2;
            brain.flight.flyTarget.z = -0.3;
          }

          // Capture all 9 state bags + pre-allocated nested scratch/vector object references
          const hideRef = brain.hide;
          const flightRef = brain.flight;
          const gimmickRef = brain.gimmick;
          const tugRef = brain.tug;
          const winterRef = brain.winter;
          const playdateRef = brain.playdate;
          const coreRef = brain.core;
          const navRef = brain.nav;
          const bondRef = brain.bond;
          const lookaheadRef = brain.nav.lookaheadScratch;
          const clrRef = brain.nav.clrScratch;
          const airPushRef = brain.nav.airPushScratch;
          const flyTargetRef = brain.flight.flyTarget;
          const landStartRef = brain.flight.landStart;
          const landEndRef = brain.flight.landEnd;
          const handOffersRef = brain.flight.handOffers;
          const handLeftScratchRef = brain.flight.handOfferLeftScratch;
          const handRightScratchRef = brain.flight.handOfferRightScratch;
          const entryOutRef = brain.hide.entryOut;
          const peekPosRef = brain.hide.peekPos;
          const spotPosRef = brain.hide.spotPos;
          const moodCooldownsRef = brain.bond.moodThoughtCooldowns;
          const lookAtScratchRef = brain.lookAtScratch;

          for (let i = 0; i < 60; i++) {
            brain.update(0.016, area, playerPos);
          }

          expect(brain.hide).toBe(hideRef);
          expect(brain.flight).toBe(flightRef);
          expect(brain.gimmick).toBe(gimmickRef);
          expect(brain.tug).toBe(tugRef);
          expect(brain.winter).toBe(winterRef);
          expect(brain.playdate).toBe(playdateRef);
          expect(brain.core).toBe(coreRef);
          expect(brain.nav).toBe(navRef);
          expect(brain.bond).toBe(bondRef);
          expect(brain.nav.lookaheadScratch).toBe(lookaheadRef);
          expect(brain.nav.clrScratch).toBe(clrRef);
          expect(brain.nav.airPushScratch).toBe(airPushRef);
          expect(brain.flight.flyTarget).toBe(flyTargetRef);
          expect(brain.flight.landStart).toBe(landStartRef);
          expect(brain.flight.landEnd).toBe(landEndRef);
          expect(brain.flight.handOffers).toBe(handOffersRef);
          expect(brain.flight.handOfferLeftScratch).toBe(handLeftScratchRef);
          expect(brain.flight.handOfferRightScratch).toBe(handRightScratchRef);
          expect(brain.hide.entryOut).toBe(entryOutRef);
          expect(brain.hide.peekPos).toBe(peekPosRef);
          expect(brain.hide.spotPos).toBe(spotPosRef);
          expect(brain.bond.moodThoughtCooldowns).toBe(moodCooldownsRef);
          expect(brain.lookAtScratch).toBe(lookAtScratchRef);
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

        // getSnapshot().lookAtWorldPoint reuses brain.lookAtScratch in-place when non-null
        brain.state = 'IDLE';
        brain.setHeldToyLookTarget({ x: 0.4, y: 0.7, z: 0.9 });
        const snap1 = brain.getSnapshot(area);
        expect(snap1.lookAtWorldPoint).toBe(brain.lookAtScratch);
        expect(snap1.lookAtWorldPoint).toEqual({ x: 0.4, y: 0.7, z: 0.9 });
        brain.setHeldToyLookTarget({ x: -0.3, y: 0.5, z: 1.1 });
        const snap2 = brain.getSnapshot(area);
        expect(snap2.lookAtWorldPoint).toBe(brain.lookAtScratch);
        expect(snap2.lookAtWorldPoint).toEqual({ x: -0.3, y: 0.5, z: 1.1 });

        // setHandPerchOffers() reuses handOfferLeftScratch / handOfferRightScratch in-place (zero-GC!)
        brain.setHandPerchOffers(
          { offered: true, x: -0.3, y: 1.0, z: 0.6, facingYaw: 0, handSpeed: 0, handVelY: 0 },
          { offered: true, x: 0.3, y: 1.1, z: 0.6, facingYaw: 0, handSpeed: 0, handVelY: 0 },
        );
        expect(brain.flight.handOffers.left).toBe(brain.flight.handOfferLeftScratch);
        expect(brain.flight.handOffers.right).toBe(brain.flight.handOfferRightScratch);
      });
    }

    it('applyPetting() sanitizes NaN / negative dt and strokeTravelM without poisoning moods or timers', () => {
      const profile = createInitialProfileForSpecies('rex_baby');
      profile.hatched = true;
      const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, makeDeterministicRng(0.33));
      brain.state = 'IDLE';
      brain.applyPetting('head', Number.NaN, Number.NaN);
      brain.applyPetting('head', -1, Number.POSITIVE_INFINITY);
      expect(Number.isFinite(brain.moods.affection)).toBe(true);
      expect(Number.isFinite(brain.moods.sleepiness)).toBe(true);
      expect(Number.isFinite(brain.bond.petBoutSec)).toBe(true);
      expect(Number.isFinite(brain.bond.petBoutTravelM)).toBe(true);
      expect(Number.isFinite(brain.core.petFeedbackCooldown)).toBe(true);
    });
  });
});
