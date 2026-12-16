import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createBrainFrameInputs, PetBrain } from '../../../src/core/brain/petBrain.ts';
import {
  computeFlightPeerSteer,
  computePeerAvoidanceSteer,
  createPeerNavScratch,
  evaluateDinoPairOverlap,
  type BodyContactSignal,
  type PeerDinoBody,
} from '../../../src/core/domain/dinoBody.ts';
import { createInitialProfileForSpecies, getPetScale } from '../../../src/core/domain/petState.ts';
import type { SpeciesId } from '../../../src/core/domain/species.ts';
import {
  DinoContactSolver,
  findClearCompanionSpawnPoint,
} from '../../../src/core/gameplay/dinoContactSolver.ts';
import {
  createDefaultPlaypen,
  isPointOnHopSurface,
  rebuildHopSurfaces,
  setPlayAreaNestZone,
  type RoomPlayArea,
} from '../../../src/core/navigation/roomGraph.ts';
import { applyBodyContactOverlay } from '../../../src/render/dino/contactReactionOverlay.ts';

function makeBrain(
  speciesId: SpeciesId,
  x: number,
  z: number,
  opts?: { bondLevel?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; yaw?: number; y?: number },
): PetBrain {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  if (opts?.bondLevel) profile.bondLevel = opts.bondLevel;
  const brain = new PetBrain(profile, { x, z }, 0, () => 0.5);
  brain.state = 'IDLE';
  brain.x = x;
  brain.z = z;
  if (opts?.y !== undefined) brain.y = opts.y;
  if (opts?.yaw !== undefined) brain.yaw = opts.yaw;
  return brain;
}

function makeBody(
  speciesId: SpeciesId,
  x: number,
  z: number,
  opts?: { y?: number; yaw?: number; scale?: number; isFlying?: boolean; crouchScaleY?: number },
): PeerDinoBody {
  return {
    speciesId,
    x,
    y: opts?.y ?? 0,
    z,
    yaw: opts?.yaw ?? 0,
    scale: opts?.scale ?? 1,
    isFlying: opts?.isFlying ?? false,
    crouchScaleY: opts?.crouchScaleY ?? 1,
    mobility: 1,
  };
}

describe('Anatomical Multi-Zone Dino Collision, Steering & Contact Signals', () => {
  it('detects oriented nose-to-nose, tail-to-tail, and 3D aerial overlaps accurately across Lv 1 and Lv 8', () => {
    // Trike (Lv 8, scale 1.185) facing +Z and Brachio (Lv 8, scale 1.196) facing -Z at 0.55m center distance:
    // Old hardcoded 0.44m minSep thought they were clear, yet their snouts overlap deeply!
    const trikeScale = getPetScale({ ...createInitialProfileForSpecies('trike_baby'), bondLevel: 8 });
    const brachioScale = getPetScale({ ...createInitialProfileForSpecies('brachio_baby'), bondLevel: 8 });

    const trikeFacingPosZ = makeBody('trike_baby', 0, -0.275, { yaw: 0, scale: trikeScale });
    const brachioFacingNegZ = makeBody('brachio_baby', 0, 0.275, { yaw: Math.PI, scale: brachioScale });
    const noseOv = evaluateDinoPairOverlap(trikeFacingPosZ, brachioFacingNegZ);
    expect(noseOv.overlapping).toBe(true);
    expect(noseOv.zoneA).toBe('head');
    expect(noseOv.zoneB).toBe('head');
    expect(noseOv.penetration).toBeGreaterThan(0.1);

    // Side-by-side at 0.55m center distance (both facing +Z) clears cleanly because bodies are narrower laterally!
    const trikeLeft = makeBody('trike_baby', -0.275, 0, { yaw: 0, scale: trikeScale });
    const brachioRight = makeBody('brachio_baby', 0.275, 0, { yaw: 0, scale: brachioScale });
    const sideOv = evaluateDinoPairOverlap(trikeLeft, brachioRight);
    expect(sideOv.overlapping).toBe(false);

    // Flying ptero_mini high above Lv 8 Brachio (y = 0.80m) does NOT overlap,
    // whereas swooping low at y = 0.42m DOES collide with Brachio's tall head (top ~0.57m)!
    const pteroHigh = makeBody('ptero_mini', 0, 0, { y: 0.8, isFlying: true });
    const pteroLow = makeBody('ptero_mini', 0, 0, { y: 0.42, isFlying: true });
    const brachioCenter = makeBody('brachio_baby', 0, 0, { scale: brachioScale });
    expect(evaluateDinoPairOverlap(pteroHigh, brachioCenter).overlapping).toBe(false);
    const lowOv = evaluateDinoPairOverlap(pteroLow, brachioCenter);
    expect(lowOv.overlapping).toBe(true);
    expect(lowOv.preferVertical).toBe(true);
    expect(lowOv.verticalClearanceNeeded).toBeGreaterThan(0.1);
  });

  it('steers walking and flying dinos proactively around peers before hard contact', () => {
    const nav = createPeerNavScratch();
    const rex = makeBody('rex_baby', 0, 0, { yaw: 0, scale: 1 });
    const trikeAhead = makeBody('trike_baby', 0, 0.52, { yaw: Math.PI, scale: 1 });
    nav.peers = [rex, trikeAhead];

    // Rex walking straight toward +Z (directly at Trike) should curve laterally & ease speed
    const groundSteer = computePeerAvoidanceSteer('rex_baby', rex, 1, 1, 0, 1, nav);
    expect(Math.abs(groundSteer.steerX)).toBeGreaterThan(0.2);
    expect(groundSteer.speedScale).toBeLessThanOrEqual(1);

    // Flying Ptero approaching Lv 8 Brachio's head height climbs smoothly upward
    const ptero = makeBody('ptero_mini', 0, -0.32, { y: 0.45, isFlying: true });
    const brachio = makeBody('brachio_baby', 0, 0, { y: 0, scale: 1.196 });
    nav.peers = [ptero, brachio];
    const flightSteer = computeFlightPeerSteer('ptero_mini', ptero, 1, nav);
    expect(flightSteer.pushY).toBeGreaterThan(0.05);
  });

  it('prevents head-on running dinos from ever clipping through each other on every single frame', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const rex = makeBrain('rex_baby', -0.9, 0, { bondLevel: 8, yaw: Math.PI * 0.5 });
    const trike = makeBrain('trike_baby', 0.9, 0, { bondLevel: 8, yaw: -Math.PI * 0.5 });
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];
    const solver = new DinoContactSolver();

    // Command both dinos to cross directly through each other at full speed!
    rex.beckonTo(area, 0.9, 0);
    trike.beckonTo(area, -0.9, 0);
    const rexInputs = createBrainFrameInputs();
    const trikeInputs = createBrainFrameInputs();
    rexInputs.playdateActive = true;
    trikeInputs.playdateActive = true;

    let maxPostSolvePen = 0;
    for (let f = 0; f < 140; f++) {
      const peers = solver.syncPeerBodies(members, area);
      rexInputs.peers = peers;
      trikeInputs.peers = peers;
      rex.update(0.033, area, rexInputs);
      trike.update(0.033, area, trikeInputs);
      solver.resolveAndTrack(members, area);

      const postPeers = solver.syncPeerBodies(members, area);
      const ov = evaluateDinoPairOverlap(postPeers[0], postPeers[1]);
      if (ov.penetration > maxPostSolvePen) maxPostSolvePen = ov.penetration;
    }

    expect(maxPostSolvePen).toBeLessThanOrEqual(0.005);
    // Both dinos actually crossed past each other instead of deadlocking forever!
    expect(rex.x).toBeGreaterThan(0.2);
    expect(trike.x).toBeLessThan(-0.2);
  });

  it('yields 100% of separation to the awake dino when approaching an anchored SLEEPING companion', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const sleeper = makeBrain('trike_baby', 0, 0, { bondLevel: 5, yaw: 0 });
    sleeper.state = 'SLEEPING';
    const walker = makeBrain('rex_baby', 0.08, 0.05, { bondLevel: 5, yaw: Math.PI });
    walker.state = 'WANDER';

    const members = [
      { speciesId: 'trike_baby' as const, brain: sleeper },
      { speciesId: 'rex_baby' as const, brain: walker },
    ];
    const solver = new DinoContactSolver();
    solver.resolveAndTrack(members, area);

    // Sleeping companion stayed undisturbed while the awake walker moved cleanly out!
    expect(Math.hypot(sleeper.x, sleeper.z)).toBeLessThan(0.002);
    const post = solver.syncPeerBodies(members, area);
    expect(evaluateDinoPairOverlap(post[0], post[1]).overlapping).toBe(false);
  });

  it('transfers wall-pinch residual displacement and separates a 4-dino Lv 8 collapsed stack in one tick', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.5);
    // Pin Rex right next to the +X room wall while Trike overlaps it from the inside
    const wallX = area.halfWidth - area.margin - 0.02;
    const pinnedRex = makeBrain('rex_baby', wallX, 0, { bondLevel: 8 });
    const pushingTrike = makeBrain('trike_baby', wallX - 0.1, 0, { bondLevel: 8 });
    const wallMembers = [
      { speciesId: 'rex_baby' as const, brain: pinnedRex },
      { speciesId: 'trike_baby' as const, brain: pushingTrike },
    ];
    const solver = new DinoContactSolver();
    solver.resolveAndTrack(wallMembers, area);
    const wallPost = solver.syncPeerBodies(wallMembers, area);
    expect(evaluateDinoPairOverlap(wallPost[0], wallPost[1]).overlapping).toBe(false);
    expect(pinnedRex.x).toBeLessThanOrEqual(area.halfWidth - area.margin + 0.01);
    expect(pushingTrike.x).toBeLessThan(pinnedRex.x - 0.35);

    // Collapse ALL 4 Lv 8 species onto the exact same point (0, 0) -> single solve separates all 6 pairs!
    const all4 = [
      { speciesId: 'rex_baby' as const, brain: makeBrain('rex_baby', 0, 0, { bondLevel: 8 }) },
      { speciesId: 'trike_baby' as const, brain: makeBrain('trike_baby', 0.01, 0, { bondLevel: 8 }) },
      { speciesId: 'brachio_baby' as const, brain: makeBrain('brachio_baby', 0, 0.01, { bondLevel: 8 }) },
      { speciesId: 'ptero_mini' as const, brain: makeBrain('ptero_mini', -0.01, 0, { bondLevel: 8 }) },
    ];
    const stackSolver = new DinoContactSolver();
    stackSolver.resolveAndTrack(all4, area);
    const postAll4 = stackSolver.syncPeerBodies(all4, area);
    for (let i = 0; i < postAll4.length; i++) {
      for (let j = i + 1; j < postAll4.length; j++) {
        expect(evaluateDinoPairOverlap(postAll4[i], postAll4[j]).penetration).toBeLessThanOrEqual(0.005);
      }
    }
  });

  it('tracks enter -> stay -> exit contact lifecycle, anatomical zones, local direction & unified player touches', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    // Rex facing +Z at (0, 0); Trike facing -Z right in front of Rex's snout -> 'nose_boop'
    const rex = makeBrain('rex_baby', 0, 0, { yaw: 0 });
    const trike = makeBrain('trike_baby', 0, 0.34, { yaw: Math.PI });
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];
    const solver = new DinoContactSolver();

    // Frame 1: fresh 'enter' contact -> nose_boop, head<->head, localDirZ > 0, BrainEvent emitted
    solver.resolveAndTrack(members, area);
    const active1 = solver.getActiveContacts();
    expect(active1).toHaveLength(1);
    expect(active1[0].phase).toBe('enter');
    expect(active1[0].kind).toBe('nose_boop');
    expect(active1[0].zoneA).toBe('head');
    expect(active1[0].zoneB).toBe('head');

    const rexSnap1 = rex.getSnapshot(area);
    expect(rexSnap1.contactReaction).not.toBeNull();
    expect(rexSnap1.contactReaction?.source).toBe('dino');
    expect(rexSnap1.contactReaction?.kind).toBe('nose_boop');
    expect(rexSnap1.contactReaction?.myZone).toBe('head');
    expect(rexSnap1.contactReaction?.localDirZ).toBeGreaterThan(0.8);
    const rexEvents = rex.drainEvents();
    expect(rexEvents.some((e) => e.type === 'dino_contact' && e.kind === 'nose_boop')).toBe(true);

    // Frame 2 (no movement after PGS solve): 12mm slop > 8mm sensor -> cleanly transitions to 'exit' (zero sticky contact!)
    solver.resolveAndTrack(members, area);
    expect(solver.getActiveContacts()).toHaveLength(0);

    // Frame 3: actively push back into sensor range -> fresh 'enter', then push again -> 'stay' (zero duplicate enter event!)
    trike.z = rex.z + 0.36;
    solver.resolveAndTrack(members, area);
    expect(solver.getActiveContacts()[0]?.phase).toBe('enter');
    trike.z = rex.z + 0.36;
    solver.resolveAndTrack(members, area);
    expect(solver.getActiveContacts()[0]?.phase).toBe('stay');
    expect(rex.drainEvents().filter((e) => e.type === 'dino_contact')).toHaveLength(0);

    // Frame 4: move far apart -> 'exit' cleanly
    trike.z = 1.5;
    solver.resolveAndTrack(members, area);
    expect(solver.getActiveContacts()).toHaveLength(0);

    // Verify left vs right localDirX classification when yaw is rotated 90 deg (+X forward, -Z is left!)
    rex.x = 0;
    rex.z = 0;
    rex.yaw = Math.PI * 0.5;
    trike.x = 0;
    trike.z = -0.22; // directly on Rex's LEFT flank!
    trike.yaw = Math.PI * 0.5;
    solver.resolveAndTrack(members, area);
    const leftBrushSnap = rex.getSnapshot(area);
    expect(leftBrushSnap.contactReaction?.kind).toBe('flank_brush');
    expect(leftBrushSnap.contactReaction?.localDirX).toBeGreaterThan(0.7);

    // Unified player touch populates spatial direction, wing_left/wing_right, and emits dino_contact!
    const ptero = makeBrain('ptero_mini', 0, 0, { yaw: 0 });
    ptero.applyPetting('wing', 0.1, 0.05, { x: -0.2, y: 0.2, z: 0 }); // -X is right wing at yaw=0
    const petSnap = ptero.getSnapshot(area);
    expect(petSnap.contactReaction?.source).toBe('player');
    expect(petSnap.contactReaction?.kind).toBe('player_touch');
    expect(petSnap.contactReaction?.myZone).toBe('wing_right');
    expect(petSnap.contactReaction?.localDirX).toBeLessThan(-0.8);
    expect(ptero.drainEvents().some((e) => e.type === 'dino_contact' && e.source === 'player')).toBe(true);
  });

  it('finds non-overlapping companion spawn points around the nest and drives valid bone overlays', () => {
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 2.2);
    setPlayAreaNestZone(area, 0, 0, 5);
    const rex = makeBrain('rex_baby', 0.65, 0.25, { bondLevel: 8 });
    const members = [{ speciesId: 'rex_baby' as const, brain: rex }];

    const trikeScale = getPetScale({ ...createInitialProfileForSpecies('trike_baby'), bondLevel: 8 });
    const pt = findClearCompanionSpawnPoint('trike_baby', trikeScale, members, 0, 0, area, 1, 4);
    const rexBody = makeBody('rex_baby', rex.x, rex.z, { scale: getPetScale(rex.profile) });
    const trikeBody = makeBody('trike_baby', pt.x, pt.z, { scale: trikeScale });
    expect(evaluateDinoPairOverlap(rexBody, trikeBody).overlapping).toBe(false);

    // Procedural contact bone overlay produces finite unit quaternions across all contact kinds
    const head = new THREE.Object3D();
    const neck = new THREE.Object3D();
    const tail1 = new THREE.Object3D();
    const tail2 = new THREE.Object3D();
    const wingL = new THREE.Object3D();
    const wingR = new THREE.Object3D();

    const kinds: BodyContactSignal['kind'][] = [
      'nose_boop',
      'head_nudge',
      'tail_bump',
      'wing_brush',
      'cuddle_press',
      'overhead_swoop',
      'flank_brush',
      'player_touch',
    ];
    for (const kind of kinds) {
      head.quaternion.identity();
      neck.quaternion.identity();
      tail1.quaternion.identity();
      tail2.quaternion.identity();
      wingL.quaternion.identity();
      wingR.quaternion.identity();
      const sig: BodyContactSignal = {
        source: kind === 'player_touch' ? 'player' : 'dino',
        phase: 'enter',
        kind,
        myZone: kind === 'wing_brush' ? 'wing_left' : kind === 'tail_bump' ? 'tail' : 'head',
        otherZone: kind === 'player_touch' ? null : 'torso',
        otherSpeciesId: kind === 'player_touch' ? null : 'trike_baby',
        localDirX: 0.8,
        localDirZ: 0.6,
        worldX: 0,
        worldY: 0.2,
        worldZ: 0,
        intensity: 0.9,
        nonce: 1,
      };
      applyBodyContactOverlay(sig, 'IDLE', head, neck, tail1, tail2, wingL, wingR);
      const anyRotated =
        head.quaternion.angleTo(new THREE.Quaternion()) > 0.01 ||
        tail1.quaternion.angleTo(new THREE.Quaternion()) > 0.01 ||
        wingL.quaternion.angleTo(new THREE.Quaternion()) > 0.01;
      expect(anyRotated, `Expected ${kind} to drive bone overlay`).toBe(true);
      expect(Math.abs(head.quaternion.length() - 1)).toBeLessThan(1e-5);
    }

    // Suppressed cleanly while SLEEPING
    head.quaternion.identity();
    applyBodyContactOverlay(
      {
        source: 'dino',
        phase: 'enter',
        kind: 'flank_brush',
        myZone: 'torso',
        otherZone: 'torso',
        otherSpeciesId: 'trike_baby',
        localDirX: 1,
        localDirZ: 0,
        worldX: 0,
        worldY: 0.2,
        worldZ: 0,
        intensity: 1,
        nonce: 2,
      },
      'SLEEPING',
      head,
      neck,
      tail1,
      tail2,
      wingL,
      wingR,
    );
    expect(head.quaternion.angleTo(new THREE.Quaternion())).toBe(0);
  });

  it('enforces Roost Containment, clamps mid-HOP_UP landings onto destSurf, and resolves hand-landing overlaps', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    area.obstacles.push({
      id: 'mock_couch',
      label: 'couch',
      minX: -0.9,
      maxX: 0.9,
      minZ: -1.6,
      maxZ: -0.9,
      height: 0.44,
    });
    area.highRoosts = [
      {
        id: 'mock_wall_shelf',
        label: 'wall shelf',
        x: 0,
        y: 0.95,
        z: -1.8,
        minX: -0.35,
        maxX: 0.35,
        minZ: -1.95,
        maxZ: -1.65,
      },
    ];
    rebuildHopSurfaces(area);
    const couch = area.hopSurfaces[0];

    // 1. Roost Containment Invariant: roosted Ptero (even mid-TRICK!) is NEVER displaced off its roost!
    const roostedPtero = makeBrain('ptero_mini', 0, -1.8, { y: 0.95 });
    roostedPtero.commandHighRoost(area, 'mock_wall_shelf');
    // Place directly on the roost in HIGH_ROOSTED and also test stationary TRICK on roost
    roostedPtero.x = 0;
    roostedPtero.y = 0.95;
    roostedPtero.z = -1.8;
    roostedPtero.state = 'HIGH_ROOSTED';
    roostedPtero.applyPeerDisplacement(0.4, 0.4, 0, area, true);
    expect(roostedPtero.x).toBe(0);
    expect(roostedPtero.z).toBe(-1.8);

    // 2. Mid-HOP_UP clamping keeps hopEnd strictly ON the destination couch surface (never off in mid-air!)
    const rexHopping = makeBrain('rex_baby', 0, -0.7, { bondLevel: 5 });
    const trikeOnCouch = makeBrain('trike_baby', 0.05, -1.25, { bondLevel: 5, y: couch.surfaceY });
    trikeOnCouch.state = 'IDLE';
    rexHopping.hopToSurface(area, couch.id);
    // Advance until rex enters HOP_UP
    for (let f = 0; f < 40 && rexHopping.state !== 'HOP_UP'; f++) {
      rexHopping.update(0.033, area, { x: 0, z: 1.5 });
    }
    expect(rexHopping.state).toBe('HOP_UP');
    rexHopping.applyPeerDisplacement(0.25, 0.45, 0, area, false);
    // Advance to landing and verify Rex landed ON the couch footprint, not floating off its front edge!
    for (let f = 0; f < 40 && rexHopping.state === 'HOP_UP'; f++) {
      rexHopping.update(0.033, area, { x: 0, z: 1.5 });
    }
    expect(isPointOnHopSurface(couch, rexHopping.x, rexHopping.z, 0.02)).toBe(true);

    // 3. Hand-landing pterodactyl pushes grounded dino out of the way rather than clipping!
    const handPtero = makeBrain('ptero_mini', 0, 0, { y: 0.22 });
    const groundBrachio = makeBrain('brachio_baby', 0.05, 0, { bondLevel: 8 });
    const handInputs = createBrainFrameInputs();
    handInputs.rightHandPerch = {
      side: 'right',
      offered: true,
      x: 0,
      y: 0.25,
      z: 0,
      facingYaw: 0,
      handSpeed: 0,
      handVelY: 0,
    };
    handPtero.state = 'FLY_PATROL';
    handPtero.update(0.033, area, handInputs);
    // Step until APPROACH_HAND_PERCH transitions to LANDING (landToHand = true)
    for (let f = 0; f < 30 && !handPtero.isLandingToHand(); f++) {
      handPtero.update(0.033, area, handInputs);
    }
    expect(handPtero.isLandingToHand()).toBe(true);
    const handSolver = new DinoContactSolver();
    const handMembers = [
      { speciesId: 'ptero_mini' as const, brain: handPtero },
      { speciesId: 'brachio_baby' as const, brain: groundBrachio },
    ];
    handSolver.resolveAndTrack(handMembers, area);
    const handPost = handSolver.syncPeerBodies(handMembers, area);
    expect(evaluateDinoPairOverlap(handPost[0], handPost[1]).overlapping).toBe(false);
    expect(Math.hypot(groundBrachio.x, groundBrachio.z)).toBeGreaterThan(0.25);
  });
});
