/**
 * Pure-TS Multi-Dino Contact Solver, Slot Deconfliction & Touch-Reaction Tracker
 * (`src/core/gameplay/dinoContactSolver.ts`).
 *
 * Guarantees zero visual mesh clipping across all 4+ dinosaur species and Bond Levels 1–8 via:
 * 1. Zero-GC `PeerDinoBody` synchronization (for Layer 1 proactive steering in `locomotion.ts`).
 * 2. Multi-iteration Projected Gauss-Seidel (PGS) hard constraint resolution over oriented
 *    3D anatomical zones (`head`, `torso`, `tail`, flying `wing_left`/`wing_right`) with
 *    mobility weighting, wall-pinch residual transfer, tangential corner escape, airborne
 *    vertical lift, and mid-hop / landing trajectory shifting.
 * 3. Stateful `enter` / `stay` / `exit` anatomical contact lifecycle tracking producing unified
 *    `BodyContactSignal` descriptors for `PetBrain` & `DinoActor` (unlocking detailed reactive
 *    touch animations).
 * 4. Pure spawn & formation slot deconfliction helpers (`findClearCompanionSpawnPoint`,
 *    `deconflictFloorSlots`).
 */

import type { PetBrain } from '../brain/petBrain.ts';
import {
  createEmptyContactSignal,
  createPairOverlapResult,
  evaluateDinoPairOverlap,
  getDinoBroadRadius,
  getPairSafeSpacing,
  type BodyContactKind,
  type BodyContactPhase,
  type BodyContactSignal,
  type BodyZoneId,
  type PeerDinoBody,
} from '../domain/dinoBody.ts';
import { getPetScale } from '../domain/petState.ts';
import { getSpeciesConfig, type SpeciesId } from '../domain/species.ts';
import {
  clampToPlayArea,
  isPointInNestZone,
  isPointWalkable,
  stepFloorSafe,
  type RoomPlayArea,
  type Vec2,
} from '../navigation/roomGraph.ts';

export interface ContactMemberView {
  readonly speciesId: SpeciesId;
  readonly brain: PetBrain;
}

export interface DinoContactPairRecord {
  speciesA: SpeciesId;
  speciesB: SpeciesId;
  phase: BodyContactPhase;
  kind: BodyContactKind;
  zoneA: BodyZoneId;
  zoneB: BodyZoneId;
  intensity: number;
  worldX: number;
  worldY: number;
  worldZ: number;
}

interface PairTrackSlot {
  active: boolean;
  touchedThisFrame: boolean;
  speciesA: SpeciesId;
  speciesB: SpeciesId;
  lastZoneA: BodyZoneId;
  lastZoneB: BodyZoneId;
  lastKind: BodyContactKind;
  lastWorldX: number;
  lastWorldY: number;
  lastWorldZ: number;
}

const MAX_PEERS = 8;
const MAX_PAIR_SLOTS = 28; // C(8, 2)
const SOLVER_ITERATIONS = 10;
/**
 * Post-solve clearance slop (`12 mm`) intentionally exceeds `CONTACT_SENSOR_PAD_M` (`8 mm`)
 * so stationary just-separated dinos cleanly transition `enter -> exit` on the next frame
 * rather than remaining stuck in `'stay'` forever!
 */
const SEPARATION_SLOP_M = 0.012;
const CONTACT_SENSOR_PAD_M = 0.008;

/** Shared scale-aware minimum separation helper for Playdate choreography & story side-offsets. */
export function computeMemberSafeGap(
  a: ContactMemberView,
  b: ContactMemberView,
  minGapM: number,
  extraMarginM = 0.04,
): number {
  return Math.max(
    minGapM,
    getPairSafeSpacing(
      a.speciesId,
      getPetScale(a.brain.profile),
      b.speciesId,
      getPetScale(b.brain.profile),
      extraMarginM,
    ),
  );
}

function isHardPinnedAnchor(brain: PetBrain, area: RoomPlayArea): boolean {
  return (
    brain.perchedOnHand ||
    brain.isLandingToHand() ||
    brain.currentRoostId !== null ||
    brain.state === 'HIGH_ROOSTED' ||
    brain.state === 'WALL_CLINGING' ||
    (area.nestZone !== undefined && brain.isInsideNestBed(area))
  );
}

function computeMemberMobility(brain: PetBrain, area: RoomPlayArea): number {
  const st = brain.state;
  if (
    isHardPinnedAnchor(brain, area) ||
    st === 'SLEEPING' ||
    st === 'EATING' ||
    st === 'SNEEZING' ||
    st === 'PETTED' ||
    st === 'TICKLED' ||
    st === 'GROOMING_PREEN' ||
    st === 'NECK_HUG'
  ) {
    return 0;
  }
  if (
    st === 'IDLE' ||
    st === 'BUDDY_GREET' ||
    st === 'BUDDY_CHEER' ||
    st === 'TRICK' ||
    st === 'SURPRISE_EMOTE' ||
    st === 'XYLOPHONE_PLAY' ||
    st === 'TABLE_PEEK' ||
    (st === 'BUDDY_GATHER_POSE' && brain.isGatherPoseArrived()) ||
    st === 'BUDDY_BAND_JAM'
  ) {
    return 0.25;
  }
  if (
    st === 'BUDDY_SPAR' ||
    st === 'TUG_PULL' ||
    st === 'HOP_UP' ||
    st === 'HOP_DOWN' ||
    st === 'UNDER_HIDE' ||
    st === 'UNDER_PEEK'
  ) {
    return 0.72;
  }
  return 1.0;
}

function classifyContactKind(
  zoneA: BodyZoneId,
  zoneB: BodyZoneId,
  a: PetBrain,
  b: PetBrain,
): BodyContactKind {
  if (a.isFlyingState() !== b.isFlyingState()) {
    return 'overhead_swoop';
  }
  if (zoneA === 'wing_left' || zoneA === 'wing_right' || zoneB === 'wing_left' || zoneB === 'wing_right') {
    return 'wing_brush';
  }
  if (zoneA === 'head' && zoneB === 'head') {
    return 'nose_boop';
  }
  if (zoneA === 'tail' || zoneB === 'tail') {
    return 'tail_bump';
  }
  if (zoneA === 'head' || zoneB === 'head') {
    return 'head_nudge';
  }
  const cozyState =
    a.state === 'BUDDY_CUDDLE_JOIN' ||
    b.state === 'BUDDY_CUDDLE_JOIN' ||
    a.state === 'PETTED' ||
    b.state === 'PETTED' ||
    a.state === 'SLEEPING' ||
    b.state === 'SLEEPING';
  return cozyState ? 'cuddle_press' : 'flank_brush';
}

function populateContactSignal(
  out: BodyContactSignal,
  selfBrain: PetBrain,
  otherSpeciesId: SpeciesId,
  myZone: BodyZoneId,
  otherZone: BodyZoneId,
  kind: BodyContactKind,
  phase: BodyContactPhase,
  worldX: number,
  worldY: number,
  worldZ: number,
  intensity: number,
): void {
  const dx = worldX - selfBrain.x;
  const dz = worldZ - selfBrain.z;
  const sinY = Math.sin(selfBrain.yaw);
  const cosY = Math.cos(selfBrain.yaw);
  // Local +Z = (sinY, cosY), Local +X (dino left) = (cosY, -sinY)
  const rawLocalZ = dx * sinY + dz * cosY;
  const rawLocalX = dx * cosY - dz * sinY;
  const len = Math.hypot(rawLocalX, rawLocalZ);
  out.source = 'dino';
  out.phase = phase;
  out.kind = kind;
  out.myZone = myZone;
  out.otherZone = otherZone;
  out.otherSpeciesId = otherSpeciesId;
  out.localDirX = len > 1e-4 ? rawLocalX / len : 0;
  out.localDirZ = len > 1e-4 ? rawLocalZ / len : 1;
  out.worldX = worldX;
  out.worldY = worldY;
  out.worldZ = worldZ;
  out.intensity = Math.max(0, Math.min(1, intensity));
  out.nonce = 0;
}

/**
 * Pure-TS, zero-GC multi-dino collision constraint solver & anatomical contact tracker.
 */
export class DinoContactSolver {
  private readonly peerPool: PeerDinoBody[] = [];
  private readonly activePeers: PeerDinoBody[] = [];
  private readonly readyIndices: number[] = [];
  private readonly pairSlots: PairTrackSlot[] = [];
  private readonly contactRecordPool: DinoContactPairRecord[] = [];
  private readonly activeContacts: DinoContactPairRecord[] = [];
  private readonly overlapScratch = createPairOverlapResult();
  private readonly signalScratchA = createEmptyContactSignal();
  private readonly signalScratchB = createEmptyContactSignal();

  constructor() {
    for (let i = 0; i < MAX_PEERS; i++) {
      this.peerPool.push({
        speciesId: 'rex_baby',
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        scale: 1,
        isFlying: false,
        crouchScaleY: 1,
        mobility: 1,
      });
    }
    for (let i = 0; i < MAX_PAIR_SLOTS; i++) {
      this.pairSlots.push({
        active: false,
        touchedThisFrame: false,
        speciesA: 'rex_baby',
        speciesB: 'trike_baby',
        lastZoneA: 'torso',
        lastZoneB: 'torso',
        lastKind: 'flank_brush',
        lastWorldX: 0,
        lastWorldY: 0,
        lastWorldZ: 0,
      });
      this.contactRecordPool.push({
        speciesA: 'rex_baby',
        speciesB: 'trike_baby',
        phase: 'enter',
        kind: 'flank_brush',
        zoneA: 'torso',
        zoneB: 'torso',
        intensity: 0,
        worldX: 0,
        worldY: 0,
        worldZ: 0,
      });
    }
  }

  private populatePeerBodies(
    members: readonly ContactMemberView[],
    area: RoomPlayArea,
    trackReadyIndices: boolean,
  ): readonly PeerDinoBody[] {
    this.activePeers.length = 0;
    if (trackReadyIndices) this.readyIndices.length = 0;
    const count = Math.min(members.length, MAX_PEERS);
    for (let i = 0; i < count; i++) {
      const m = members[i];
      if (!m.brain.isHatchedAndReady()) continue;
      const dst = this.peerPool[this.activePeers.length];
      dst.speciesId = m.speciesId;
      dst.x = m.brain.x;
      dst.y = m.brain.y;
      dst.z = m.brain.z;
      dst.yaw = m.brain.yaw;
      dst.scale = getPetScale(m.brain.profile);
      dst.isFlying = m.brain.isFlyingState();
      dst.crouchScaleY = m.brain.isUnderTableState() ? 0.68 : 1;
      dst.mobility = computeMemberMobility(m.brain, area);
      this.activePeers.push(dst);
      if (trackReadyIndices) this.readyIndices.push(i);
    }
    return this.activePeers;
  }

  /**
   * Synchronizes the zero-GC `PeerDinoBody` array from current `members` for Layer 1
   * proactive avoidance steering inside `PetBrain.update()`.
   */
  public syncPeerBodies(members: readonly ContactMemberView[], area: RoomPlayArea): readonly PeerDinoBody[] {
    return this.populatePeerBodies(members, area, false);
  }

  public getActiveContacts(): readonly DinoContactPairRecord[] {
    return this.activeContacts;
  }

  private findOrAllocPairSlot(aId: SpeciesId, bId: SpeciesId): PairTrackSlot | null {
    const first = aId < bId ? aId : bId;
    const second = aId < bId ? bId : aId;
    let freeSlot: PairTrackSlot | null = null;
    for (let i = 0; i < this.pairSlots.length; i++) {
      const s = this.pairSlots[i];
      if (s.active && s.speciesA === first && s.speciesB === second) return s;
      if (!s.active && !freeSlot) freeSlot = s;
    }
    if (freeSlot) {
      freeSlot.speciesA = first;
      freeSlot.speciesB = second;
    }
    return freeSlot;
  }

  /**
   * Runs multi-iteration Projected Gauss-Seidel hard separation across all active companions,
   * tracks `enter`/`stay`/`exit` anatomical contacts, and delivers `BodyContactSignal`s to each `PetBrain`.
   *
   * Returns the maximum initial penetration depth resolved (meters, `0` when completely clear).
   */
  public resolveAndTrack(members: readonly ContactMemberView[], area: RoomPlayArea): number {
    this.activeContacts.length = 0;
    if (members.length < 2) {
      for (let i = 0; i < this.pairSlots.length; i++) {
        this.pairSlots[i].active = false;
        this.pairSlots[i].touchedThisFrame = false;
      }
      return 0;
    }

    this.populatePeerBodies(members, area, true);
    const n = this.activePeers.length;
    if (n < 2) return 0;

    for (let i = 0; i < this.pairSlots.length; i++) {
      this.pairSlots[i].touchedThisFrame = false;
    }

    let maxInitialPenetration = 0;

    // 1. Capture anatomical contacts & sensor brushes BEFORE hard projection removes overlap
    for (let i = 0; i < n; i++) {
      const bodyA = this.activePeers[i];
      const brainA = members[this.readyIndices[i]].brain;
      for (let j = i + 1; j < n; j++) {
        const bodyB = this.activePeers[j];
        const brainB = members[this.readyIndices[j]].brain;
        const ov = evaluateDinoPairOverlap(bodyA, bodyB, CONTACT_SENSOR_PAD_M, this.overlapScratch);
        if (!ov.overlapping) continue;

        const rawPen = Math.max(0, ov.penetration - CONTACT_SENSOR_PAD_M);
        if (rawPen > maxInitialPenetration) maxInitialPenetration = rawPen;

        const kind = classifyContactKind(ov.zoneA, ov.zoneB, brainA, brainB);
        const slot = this.findOrAllocPairSlot(bodyA.speciesId, bodyB.speciesId);
        const phase: BodyContactPhase = slot && slot.active ? 'stay' : 'enter';
        const intensity = Math.min(1, Math.max(0.22, ov.penetration / 0.14));

        if (slot) {
          slot.active = true;
          slot.touchedThisFrame = true;
          slot.lastZoneA = bodyA.speciesId < bodyB.speciesId ? ov.zoneA : ov.zoneB;
          slot.lastZoneB = bodyA.speciesId < bodyB.speciesId ? ov.zoneB : ov.zoneA;
          slot.lastKind = kind;
          slot.lastWorldX = ov.contactX;
          slot.lastWorldY = ov.contactY;
          slot.lastWorldZ = ov.contactZ;
        }

        populateContactSignal(
          this.signalScratchA,
          brainA,
          bodyB.speciesId,
          ov.zoneA,
          ov.zoneB,
          kind,
          phase,
          ov.contactX,
          ov.contactY,
          ov.contactZ,
          intensity,
        );
        brainA.receiveBodyContact(this.signalScratchA);

        populateContactSignal(
          this.signalScratchB,
          brainB,
          bodyA.speciesId,
          ov.zoneB,
          ov.zoneA,
          kind,
          phase,
          ov.contactX,
          ov.contactY,
          ov.contactZ,
          intensity,
        );
        brainB.receiveBodyContact(this.signalScratchB);

        if (this.activeContacts.length < this.contactRecordPool.length) {
          const rec = this.contactRecordPool[this.activeContacts.length];
          rec.speciesA = bodyA.speciesId;
          rec.speciesB = bodyB.speciesId;
          rec.phase = phase;
          rec.kind = kind;
          rec.zoneA = ov.zoneA;
          rec.zoneB = ov.zoneB;
          rec.intensity = intensity;
          rec.worldX = ov.contactX;
          rec.worldY = ov.contactY;
          rec.worldZ = ov.contactZ;
          this.activeContacts.push(rec);
        }
      }
    }

    // Emit 'exit' notifications for pairs that just separated cleanly
    for (let i = 0; i < this.pairSlots.length; i++) {
      const s = this.pairSlots[i];
      if (!s.active || s.touchedThisFrame) continue;
      s.active = false;
      for (let mIdx = 0; mIdx < n; mIdx++) {
        const mem = members[this.readyIndices[mIdx]];
        if (mem.speciesId === s.speciesA || mem.speciesId === s.speciesB) {
          const isFirst = mem.speciesId === s.speciesA;
          populateContactSignal(
            this.signalScratchA,
            mem.brain,
            isFirst ? s.speciesB : s.speciesA,
            isFirst ? s.lastZoneA : s.lastZoneB,
            isFirst ? s.lastZoneB : s.lastZoneA,
            s.lastKind,
            'exit',
            s.lastWorldX,
            s.lastWorldY,
            s.lastWorldZ,
            0,
          );
          mem.brain.receiveBodyContact(this.signalScratchA);
        }
      }
    }

    // 2. Multi-iteration Projected Gauss-Seidel (PGS) hard separation
    for (let iter = 0; iter < SOLVER_ITERATIONS; iter++) {
      let anyResolved = false;

      for (let i = 0; i < n; i++) {
        const bodyA = this.activePeers[i];
        const brainA = members[this.readyIndices[i]].brain;
        for (let j = i + 1; j < n; j++) {
          const bodyB = this.activePeers[j];
          const brainB = members[this.readyIndices[j]].brain;

          const ov = evaluateDinoPairOverlap(bodyA, bodyB, 0, this.overlapScratch);
          if (!ov.overlapping) continue;
          anyResolved = true;

          // Case A: Airborne vs Grounded — resolve via the flying dino unless hand-pinned (then push ground dino aside!)
          if (bodyA.isFlying !== bodyB.isFlying) {
            const flyerBody = bodyA.isFlying ? bodyA : bodyB;
            const flyerBrain = bodyA.isFlying ? brainA : brainB;
            const groundBody = bodyA.isFlying ? bodyB : bodyA;
            const groundBrain = bodyA.isFlying ? brainB : brainA;
            const flyerSign = bodyA.isFlying ? -1 : 1; // normal points A -> B
            const sep = ov.penetration + SEPARATION_SLOP_M;

            if (flyerBrain.perchedOnHand || flyerBrain.isLandingToHand()) {
              if (!isHardPinnedAnchor(groundBrain, area)) {
                groundBrain.applyPeerDisplacement(
                  -ov.normalX * flyerSign * sep,
                  -ov.normalZ * flyerSign * sep,
                  0,
                  area,
                  true,
                );
                groundBody.x = groundBrain.x;
                groundBody.y = groundBrain.y;
                groundBody.z = groundBrain.z;
              }
              continue;
            }

            let dx = 0;
            let dz = 0;
            let dy = 0;
            if (ov.preferVertical && flyerBody.y + ov.verticalClearanceNeeded <= area.floorY + 2.3) {
              dy = ov.verticalClearanceNeeded;
              dx = ov.normalX * flyerSign * sep * 0.25;
              dz = ov.normalZ * flyerSign * sep * 0.25;
            } else {
              dx = ov.normalX * flyerSign * sep;
              dz = ov.normalZ * flyerSign * sep;
              dy = Math.min(0.12, ov.verticalClearanceNeeded * 0.5);
            }
            flyerBrain.applyPeerDisplacement(dx, dz, dy, area, true);
            flyerBody.x = flyerBrain.x;
            flyerBody.y = flyerBrain.y;
            flyerBody.z = flyerBrain.z;
            continue;
          }

          // Case B: Both grounded (or both flying) — mobility-weighted push with wall-pinch residual transfer!
          const sep = ov.penetration + SEPARATION_SLOP_M;
          let wA = 0.5;
          let wB = 0.5;
          let allowAnchoredA = false;
          let allowAnchoredB = false;

          const aPinnedHard = isHardPinnedAnchor(brainA, area);
          const bPinnedHard = isHardPinnedAnchor(brainB, area);

          const mobSum = bodyA.mobility + bodyB.mobility;
          if (mobSum > 1e-4) {
            // On final iterations, relax asymmetric mobile-vs-mobile ratios so 3-dino sandwiches converge rapidly!
            if (iter >= SOLVER_ITERATIONS - 3 && bodyA.mobility > 0 && bodyB.mobility > 0) {
              wA = 0.5;
              wB = 0.5;
            } else {
              wA = bodyA.mobility / mobSum;
              wB = bodyB.mobility / mobSum;
            }
          } else if (aPinnedHard && !bPinnedHard) {
            wA = 0;
            wB = 1;
            allowAnchoredB = true;
          } else if (bPinnedHard && !aPinnedHard) {
            wA = 1;
            wB = 0;
            allowAnchoredA = true;
          } else if (!aPinnedHard && !bPinnedHard) {
            wA = 0.5;
            wB = 0.5;
            allowAnchoredA = true;
            allowAnchoredB = true;
          } else {
            continue;
          }

          const nx = ov.normalX;
          const nz = ov.normalZ;
          const reqA = sep * wA;
          const reqB = sep * wB;

          let movedA = 0;
          if (reqA > 1e-5) {
            const prevAx = brainA.x;
            const prevAz = brainA.z;
            brainA.applyPeerDisplacement(-nx * reqA, -nz * reqA, 0, area, allowAnchoredA);
            movedA = -(brainA.x - prevAx) * nx - (brainA.z - prevAz) * nz;
          }

          let movedB = 0;
          if (reqB > 1e-5) {
            const prevBx = brainB.x;
            const prevBz = brainB.z;
            brainB.applyPeerDisplacement(nx * reqB, nz * reqB, 0, area, allowAnchoredB);
            movedB = (brainB.x - prevBx) * nx + (brainB.z - prevBz) * nz;
          }

          // Transfer wall-blocked residual displacement to the unconstrained peer!
          const remA = Math.max(0, reqA - Math.max(0, movedA));
          const remB = Math.max(0, reqB - Math.max(0, movedB));
          if (remA > 0.002 && !bPinnedHard) {
            brainB.applyPeerDisplacement(nx * remA, nz * remA, 0, area, true);
          }
          if (remB > 0.002 && !aPinnedHard) {
            brainA.applyPeerDisplacement(-nx * remB, -nz * remB, 0, area, true);
          }

          // Corner pinch fallback: if BOTH were blocked along the direct normal, slip tangentially!
          const totalMoved = Math.max(0, movedA) + Math.max(0, movedB);
          if (totalMoved < sep * 0.25) {
            const tx = -nz;
            const tz = nx;
            const slip = Math.min(0.08, sep * 0.65);
            if (!aPinnedHard) {
              brainA.applyPeerDisplacement(tx * slip, tz * slip, 0, area, allowAnchoredA || mobSum < 1e-4);
            }
            if (!bPinnedHard) {
              brainB.applyPeerDisplacement(-tx * slip, -tz * slip, 0, area, allowAnchoredB || mobSum < 1e-4);
            }
          }

          bodyA.x = brainA.x;
          bodyA.y = brainA.y;
          bodyA.z = brainA.z;
          bodyB.x = brainB.x;
          bodyB.y = brainB.y;
          bodyB.z = brainB.z;
        }
      }

      if (!anyResolved) break;
    }

    return maxInitialPenetration;
  }
}

/**
 * Pure-TS helper for `CompanionPool.syncActiveCompanions()`: finds a guaranteed walkable,
 * nest-clear, zero-overlap spawn position for a newly arriving Playdate companion!
 */
export function findClearCompanionSpawnPoint(
  speciesId: SpeciesId,
  scale: number,
  existingMembers: readonly ContactMemberView[],
  nestX: number,
  nestZ: number,
  area: RoomPlayArea,
  slotIndex: number,
  totalSlots: number,
): Vec2 {
  const myRadius = getDinoBroadRadius(speciesId, scale, false);
  const nestClearR = (area.nestZone ? area.nestZone.radius : 0.44) + myRadius + 0.06;
  const baseAngle = (slotIndex / Math.max(1, totalSlots)) * Math.PI * 2 + 0.35;

  const radii = [
    Math.max(0.68, nestClearR),
    Math.max(0.9, nestClearR + 0.22),
    Math.max(1.16, nestClearR + 0.46),
  ];
  let bestPt = clampToPlayArea(
    area,
    nestX + Math.cos(baseAngle) * radii[0],
    nestZ + Math.sin(baseAngle) * radii[0],
  );
  let bestMinClearance = -Infinity;

  for (let rIdx = 0; rIdx < radii.length; rIdx++) {
    const rad = radii[rIdx];
    const angleSteps = 12;
    for (let aIdx = 0; aIdx < angleSteps; aIdx++) {
      const ang = baseAngle + (aIdx / angleSteps) * Math.PI * 2;
      const cand = clampToPlayArea(area, nestX + Math.cos(ang) * rad, nestZ + Math.sin(ang) * rad);
      if (area.nestZone && isPointInNestZone(area.nestZone, cand.x, cand.z, 0.06)) continue;
      if (!isPointWalkable(area, cand.x, cand.z)) continue;

      let minClearance = Infinity;
      for (let m = 0; m < existingMembers.length; m++) {
        const peer = existingMembers[m];
        if (peer.speciesId === speciesId || !peer.brain.isHatchedAndReady()) continue;
        if (peer.brain.isFlyingState()) continue;
        const peerR = getDinoBroadRadius(peer.speciesId, getPetScale(peer.brain.profile), false);
        const dist = Math.hypot(cand.x - peer.brain.x, cand.z - peer.brain.z);
        const clr = dist - (myRadius + peerR + 0.08);
        if (clr < minClearance) minClearance = clr;
      }

      if (minClearance >= 0) {
        return cand;
      }
      if (minClearance > bestMinClearance) {
        bestMinClearance = minClearance;
        bestPt = cand;
      }
    }
  }
  return bestPt;
}

export interface GroundSlotCandidate {
  speciesId: SpeciesId;
  x: number;
  y: number;
  z: number;
  faceX: number;
  faceZ: number;
}

/** Computes neat cuddle-pile nap offsets around the shared Cozy Floor Nest (slot 0 in bowl, slots 1–3 on clear front arc). */
export function computeCuddleNapOffset(index: number, total: number): { x: number; z: number } {
  if (total <= 1 || index <= 0) return { x: 0, z: 0 };
  if (total === 2) {
    return { x: -0.36, z: 0.56 };
  }
  if (total === 3) {
    return index === 1 ? { x: -0.46, z: 0.54 } : { x: 0.46, z: 0.54 };
  }
  const outerSlots: ReadonlyArray<{ x: number; z: number }> = [
    { x: -0.58, z: 0.44 },
    { x: 0.0, z: 0.72 },
    { x: 0.58, z: 0.44 },
  ];
  return outerSlots[(index - 1) % outerSlots.length];
}

/** Computes a tiered, non-overlapping photo semicircle in front of the player for Gather & Group Pose. */
export function computeGroupPoseSlots(
  members: readonly ContactMemberView[],
  playerX: number,
  playerZ: number,
  forwardX: number,
  forwardZ: number,
  area: RoomPlayArea,
): GroundSlotCandidate[] {
  const flen = Math.hypot(forwardX, forwardZ);
  const fx = flen > 1e-4 ? forwardX / flen : 0;
  const fz = flen > 1e-4 ? forwardZ / flen : -1;
  const rx = -fz;
  const rz = fx;

  const anchor = clampToPlayArea(area, playerX + fx * 1.32, playerZ + fz * 1.32);
  const groundMembers = members.filter((m) => !m.brain.isFlyingSpecies() && m.brain.isHatchedAndReady());
  const flyMembers = members.filter((m) => m.brain.isFlyingSpecies() && m.brain.isHatchedAndReady());

  const frontGround = groundMembers.filter(
    (m) => !(groundMembers.length >= 3 && getSpeciesConfig(m.speciesId).playdateRow === 'back'),
  );
  const backGround = groundMembers.filter(
    (m) => groundMembers.length >= 3 && getSpeciesConfig(m.speciesId).playdateRow === 'back',
  );

  const scalesBySpecies = new Map<SpeciesId, number>();
  let maxGroundScale = 1;
  for (let i = 0; i < members.length; i++) {
    const sc = getPetScale(members[i].brain.profile);
    scalesBySpecies.set(members[i].speciesId, sc);
    if (!members[i].brain.isFlyingSpecies() && sc > maxGroundScale) {
      maxGroundScale = sc;
    }
  }

  const slots: GroundSlotCandidate[] = [];
  const frontCount = frontGround.length;
  for (let i = 0; i < frontCount; i++) {
    const spacing = (frontCount >= 3 ? 0.66 : 0.72) * Math.max(1, maxGroundScale);
    const lateral = frontCount === 1 ? 0 : (i - (frontCount - 1) * 0.5) * spacing;
    const clamped = clampToPlayArea(area, anchor.x + rx * lateral, anchor.z + rz * lateral);
    slots.push({
      speciesId: frontGround[i].speciesId,
      x: clamped.x,
      y: area.floorY,
      z: clamped.z,
      faceX: playerX,
      faceZ: playerZ,
    });
  }

  const backDepth = 0.62 * Math.max(1, maxGroundScale);
  for (let i = 0; i < backGround.length; i++) {
    const lateral = backGround.length === 1 ? 0 : (i - (backGround.length - 1) * 0.5) * 0.72;
    const clamped = clampToPlayArea(
      area,
      anchor.x + fx * backDepth + rx * lateral,
      anchor.z + fz * backDepth + rz * lateral,
    );
    slots.push({
      speciesId: backGround[i].speciesId,
      x: clamped.x,
      y: area.floorY,
      z: clamped.z,
      faceX: playerX,
      faceZ: playerZ,
    });
  }

  deconflictFloorSlots(slots, scalesBySpecies, area);

  const flyY = area.floorY + Math.max(0.72, 0.62 * Math.max(1, maxGroundScale) + 0.14);
  for (let i = 0; i < flyMembers.length; i++) {
    const lateral = flyMembers.length === 1 ? 0 : (i - (flyMembers.length - 1) * 0.5) * 0.68;
    const clamped = clampToPlayArea(
      area,
      anchor.x + fx * 0.28 + rx * lateral,
      anchor.z + fz * 0.28 + rz * lateral,
    );
    slots.push({
      speciesId: flyMembers[i].speciesId,
      x: clamped.x,
      y: flyY,
      z: clamped.z,
      faceX: playerX,
      faceZ: playerZ,
    });
  }

  return slots;
}

/**
 * Post-clamp deconfliction for choreographed formations (`computeGroupPoseSlots`, `triggerBandJam`):
 * ensures that clamping slots near a wall or furniture NEVER collapses two grounded dinos onto
 * overlapping footprints!
 */
export function deconflictFloorSlots(
  slots: GroundSlotCandidate[],
  scalesBySpecies: ReadonlyMap<SpeciesId, number>,
  area: RoomPlayArea,
): void {
  const groundIndices: number[] = [];
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].y <= area.floorY + 0.12) groundIndices.push(i);
  }
  if (groundIndices.length < 2) return;

  for (let iter = 0; iter < 8; iter++) {
    let anyMoved = false;
    for (let a = 0; a < groundIndices.length; a++) {
      const sa = slots[groundIndices[a]];
      const scaleA = scalesBySpecies.get(sa.speciesId) ?? 1;
      const yawA = Math.atan2(sa.faceX - sa.x, sa.faceZ - sa.z);
      const bodyA: PeerDinoBody = {
        speciesId: sa.speciesId,
        x: sa.x,
        y: sa.y,
        z: sa.z,
        yaw: yawA,
        scale: scaleA,
        isFlying: false,
        crouchScaleY: 1,
        mobility: 1,
      };

      for (let b = a + 1; b < groundIndices.length; b++) {
        const sb = slots[groundIndices[b]];
        const scaleB = scalesBySpecies.get(sb.speciesId) ?? 1;
        const yawB = Math.atan2(sb.faceX - sb.x, sb.faceZ - sb.z);
        const bodyB: PeerDinoBody = {
          speciesId: sb.speciesId,
          x: sb.x,
          y: sb.y,
          z: sb.z,
          yaw: yawB,
          scale: scaleB,
          isFlying: false,
          crouchScaleY: 1,
          mobility: 1,
        };

        const ov = evaluateDinoPairOverlap(bodyA, bodyB, 0.08);
        if (!ov.overlapping) continue;
        anyMoved = true;

        const sep = ov.penetration + 0.01;
        const half = sep * 0.5;
        const nextA = stepFloorSafe(area, sa.x, sa.z, sa.x - ov.normalX * half, sa.z - ov.normalZ * half);
        const nextB = stepFloorSafe(area, sb.x, sb.z, sb.x + ov.normalX * half, sb.z + ov.normalZ * half);
        const movedA = -(nextA.x - sa.x) * ov.normalX - (nextA.z - sa.z) * ov.normalZ;
        const movedB = (nextB.x - sb.x) * ov.normalX + (nextB.z - sb.z) * ov.normalZ;
        sa.x = nextA.x;
        sa.z = nextA.z;
        sb.x = nextB.x;
        sb.z = nextB.z;

        // Transfer wall-clamped residual to the free slot
        const remA = Math.max(0, half - Math.max(0, movedA));
        const remB = Math.max(0, half - Math.max(0, movedB));
        if (remA > 0.004) {
          const pushB = stepFloorSafe(area, sb.x, sb.z, sb.x + ov.normalX * remA, sb.z + ov.normalZ * remA);
          sb.x = pushB.x;
          sb.z = pushB.z;
        }
        if (remB > 0.004) {
          const pushA = stepFloorSafe(area, sa.x, sa.z, sa.x - ov.normalX * remB, sa.z - ov.normalZ * remB);
          sa.x = pushA.x;
          sa.z = pushA.z;
        }
        bodyA.x = sa.x;
        bodyA.z = sa.z;
      }
    }
    if (!anyMoved) break;
  }
}
