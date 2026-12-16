/**
 * Pure-TS Anatomical Dino Body Colliders, Peer Avoidance & Unified Touch/Contact Signals
 * (`src/core/domain/dinoBody.ts`).
 *
 * Single source of truth for each species' oriented 3D multi-zone body envelope
 * (`head`, `torso`, `tail`, and airborne `wing_left`/`wing_right`), calibrated directly
 * against `public/assets/models/<species>.glb` and enforced by CI (`assetContracts.test.ts`).
 *
 * Also defines the unified `BodyContactSignal` contract shared across dino-to-dino bumps,
 * player touches, and future bone-level reactive animation systems (zero Three.js imports;
 * 100% Godot 4 portable & zero-GC).
 */

import type { SpeciesId } from './species.ts';

export type BodyZoneId = 'head' | 'neck' | 'torso' | 'tail' | 'wing_left' | 'wing_right';

export interface BodyZoneSpec {
  readonly id: BodyZoneId;
  /** Local X offset at scale 1.0 (meters, +X is dino's left). */
  readonly localX: number;
  /** Local Z offset at scale 1.0 (meters, +Z is forward snout). */
  readonly localZ: number;
  /** Horizontal bounding pill radius at scale 1.0 (meters, incl. small animation skin margin). */
  readonly radius: number;
  /** Bottom Y at scale 1.0 (meters above dino root). */
  readonly minY: number;
  /** Top Y at scale 1.0 (meters above dino root). */
  readonly maxY: number;
  /** Active only while airborne/flying (e.g. spread pterosaur wings). */
  readonly flyingOnly?: boolean;
}

export interface SpeciesBodyCollider {
  /** Conservative enclosing horizontal radius from origin at scale 1.0 while grounded (broadphase). */
  readonly groundedBroadRadius: number;
  /** Conservative enclosing horizontal radius from origin at scale 1.0 while flying (broadphase). */
  readonly flyingBroadRadius: number;
  /** Full upright height at scale 1.0 (meters). */
  readonly height: number;
  /** Forward snout/horn reach (+Z) at scale 1.0 (meters). */
  readonly frontReach: number;
  /** Rear tail reach (-Z magnitude) at scale 1.0 (meters). */
  readonly rearReach: number;
  /** Half lateral width (±X) at scale 1.0 while grounded (meters). */
  readonly halfWidth: number;
  /** Anatomical 3D vertical-pill zones used for exact collision & contact-zone classification. */
  readonly zones: readonly BodyZoneSpec[];
}

export type BodyContactSource = 'dino' | 'player' | 'toy' | 'environment';
export type BodyContactPhase = 'enter' | 'stay' | 'exit';
export type BodyContactKind =
  | 'nose_boop'
  | 'head_nudge'
  | 'flank_brush'
  | 'tail_bump'
  | 'wing_brush'
  | 'cuddle_press'
  | 'overhead_swoop'
  | 'player_touch';

export interface DinoContactEventPayload {
  type: 'dino_contact';
  source: BodyContactSource;
  kind: BodyContactKind;
  myZone: BodyZoneId;
  otherZone: BodyZoneId | null;
  otherSpeciesId: SpeciesId | null;
  intensity: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Rich, zero-GC anatomical contact descriptor delivered to `PetBrain` & `DinoActor`.
 * Designed to scale cleanly from subtle contact reactions today to full bone-level
 * procedural touch animations and IK later.
 */
export interface BodyContactSignal {
  source: BodyContactSource;
  phase: BodyContactPhase;
  kind: BodyContactKind;
  /** Anatomical zone on THIS dino that experienced contact. */
  myZone: BodyZoneId;
  /** Anatomical zone on the contacting dino (`null` for player/toy/environment). */
  otherZone: BodyZoneId | null;
  /** Contacting companion species (`null` for non-dino sources). */
  otherSpeciesId: SpeciesId | null;
  /** Unit direction toward contact point in THIS dino's local frame (+X left, +Z forward). */
  localDirX: number;
  localDirZ: number;
  /** World-space contact point (for lookAt glances, particles, or future IK). */
  worldX: number;
  worldY: number;
  worldZ: number;
  /** Normalized contact strength `[0..1]`. */
  intensity: number;
  /** Monotonic trigger nonce incremented on fresh `'enter'` contacts. */
  nonce: number;
}

/** Lightweight zero-GC descriptor of an active companion's physical body pose. */
export interface PeerDinoBody {
  speciesId: SpeciesId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  isFlying: boolean;
  /** Vertical scale multiplier `[0.45..1.0]` when crouching beneath furniture. */
  crouchScaleY: number;
  /** Solver mobility weight: `0` = anchored (sleeping/eating/perched), `1` = freely moving. */
  mobility: number;
}

/** Pre-allocated scratch result for `evaluateDinoPairOverlap()`. */
export interface PairOverlapResult {
  overlapping: boolean;
  /** Penetration depth in meters (> 0 = overlapping; <= 0 = separated; negative = clearance). */
  penetration: number;
  /** Unit separation normal pointing from A toward B on XZ (or 3D when vertical). */
  normalX: number;
  normalY: number;
  normalZ: number;
  zoneA: BodyZoneId;
  zoneB: BodyZoneId;
  contactX: number;
  contactY: number;
  contactZ: number;
  /** True when one dino is airborne and vertical clearance is cleaner than lateral push. */
  preferVertical: boolean;
  /** Required upward lift (meters) for the airborne dino to clear the lower dino's top. */
  verticalClearanceNeeded: number;
}

export interface PeerSteerPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface PeerSteerOut {
  steerX: number;
  steerZ: number;
  speedScale: number;
}

export interface FlightPeerSteerOut {
  pushX: number;
  pushY: number;
  pushZ: number;
}

export interface PeerNavScratch {
  peers: readonly PeerDinoBody[];
  readonly steer: PeerSteerOut;
  readonly flight: FlightPeerSteerOut;
}

export interface ContactRuntimeScratch {
  readonly signal: BodyContactSignal;
  timer: number;
  cooldown: number;
  /** Highest contact priority already accepted on the current tick (prevents weak brushes overwriting strong hits). */
  framePriority: number;
}

const EMPTY_PEER_LIST: readonly PeerDinoBody[] = [];

export function createPeerNavScratch(): PeerNavScratch {
  return {
    peers: EMPTY_PEER_LIST,
    steer: { steerX: 0, steerZ: 0, speedScale: 1 },
    flight: { pushX: 0, pushY: 0, pushZ: 0 },
  };
}

export function resetPeerNavScratch(s: PeerNavScratch): void {
  s.peers = EMPTY_PEER_LIST;
}

export function createContactRuntimeScratch(): ContactRuntimeScratch {
  return { signal: createEmptyContactSignal(), timer: 0, cooldown: 0, framePriority: 0 };
}

export function resetContactRuntimeScratch(s: ContactRuntimeScratch): void {
  s.timer = 0;
  s.cooldown = 0;
  s.framePriority = 0;
  s.signal.intensity = 0;
  s.signal.phase = 'exit';
}

/**
 * Compile-time exhaustive anatomical colliders for every registered dinosaur species.
 * Calibrated directly to `public/assets/models/<species>.glb` rest-pose geometry + skin margin,
 * verified automatically by `tests/guardrails/assetContracts.test.ts`!
 */
export const SPECIES_BODY_COLLIDERS: Record<SpeciesId, SpeciesBodyCollider> = {
  rex_baby: {
    groundedBroadRadius: 0.25,
    flyingBroadRadius: 0.25,
    height: 0.425,
    frontReach: 0.19,
    rearReach: 0.25,
    halfWidth: 0.195,
    zones: [
      { id: 'head', localX: 0, localZ: 0.065, radius: 0.125, minY: 0.16, maxY: 0.425 },
      { id: 'torso', localX: 0, localZ: -0.015, radius: 0.195, minY: 0.0, maxY: 0.3 },
      { id: 'tail', localX: 0, localZ: -0.145, radius: 0.105, minY: 0.06, maxY: 0.24 },
    ],
  },
  ptero_mini: {
    groundedBroadRadius: 0.223,
    flyingBroadRadius: 0.37,
    height: 0.305,
    frontReach: 0.223,
    rearReach: 0.16,
    halfWidth: 0.185,
    zones: [
      { id: 'head', localX: 0, localZ: 0.118, radius: 0.105, minY: 0.12, maxY: 0.305 },
      { id: 'torso', localX: 0, localZ: 0.005, radius: 0.185, minY: 0.0, maxY: 0.295 },
      { id: 'tail', localX: 0, localZ: -0.08, radius: 0.08, minY: 0.04, maxY: 0.17 },
      {
        id: 'wing_left',
        localX: 0.205,
        localZ: 0.005,
        radius: 0.165,
        minY: 0.04,
        maxY: 0.295,
        flyingOnly: true,
      },
      {
        id: 'wing_right',
        localX: -0.205,
        localZ: 0.005,
        radius: 0.165,
        minY: 0.04,
        maxY: 0.295,
        flyingOnly: true,
      },
    ],
  },
  trike_baby: {
    groundedBroadRadius: 0.33,
    flyingBroadRadius: 0.33,
    height: 0.352,
    frontReach: 0.33,
    rearReach: 0.33,
    halfWidth: 0.215,
    zones: [
      { id: 'head', localX: 0, localZ: 0.165, radius: 0.165, minY: 0.08, maxY: 0.352 },
      { id: 'torso', localX: 0, localZ: -0.01, radius: 0.215, minY: 0.0, maxY: 0.28 },
      { id: 'tail', localX: 0, localZ: -0.205, radius: 0.125, minY: 0.05, maxY: 0.23 },
    ],
  },
  brachio_baby: {
    groundedBroadRadius: 0.315,
    flyingBroadRadius: 0.315,
    height: 0.478,
    frontReach: 0.25,
    rearReach: 0.315,
    halfWidth: 0.205,
    zones: [
      { id: 'head', localX: 0, localZ: 0.13, radius: 0.12, minY: 0.2, maxY: 0.478 },
      { id: 'torso', localX: 0, localZ: 0.0, radius: 0.205, minY: 0.0, maxY: 0.28 },
      { id: 'tail', localX: 0, localZ: -0.195, radius: 0.12, minY: 0.06, maxY: 0.22 },
    ],
  },
};

export function getSpeciesBodyCollider(speciesId: SpeciesId): SpeciesBodyCollider {
  return SPECIES_BODY_COLLIDERS[speciesId];
}

export function getDinoBroadRadius(speciesId: SpeciesId, scale: number, isFlying: boolean): number {
  const c = SPECIES_BODY_COLLIDERS[speciesId];
  return (isFlying ? c.flyingBroadRadius : c.groundedBroadRadius) * scale;
}

export function getDinoScaledHeight(speciesId: SpeciesId, scale: number, crouchScaleY = 1): number {
  return SPECIES_BODY_COLLIDERS[speciesId].height * scale * Math.max(0.45, Math.min(1, crouchScaleY));
}

/**
 * Returns a conservative center-to-center spacing (meters) guaranteeing zero overlap
 * between two grounded dinos regardless of relative yaw orientation.
 */
export function getPairSafeSpacing(
  speciesA: SpeciesId,
  scaleA: number,
  speciesB: SpeciesId,
  scaleB: number,
  extraMarginM = 0.06,
): number {
  const a = SPECIES_BODY_COLLIDERS[speciesA];
  const b = SPECIES_BODY_COLLIDERS[speciesB];
  return a.groundedBroadRadius * scaleA + b.groundedBroadRadius * scaleB + extraMarginM;
}

/** Returns nose-to-nose safe center-to-center spacing when two dinos face each other directly. */
export function getPairNoseToNoseSpacing(
  speciesA: SpeciesId,
  scaleA: number,
  speciesB: SpeciesId,
  scaleB: number,
  extraMarginM = 0.04,
): number {
  const a = SPECIES_BODY_COLLIDERS[speciesA];
  const b = SPECIES_BODY_COLLIDERS[speciesB];
  return a.frontReach * scaleA + b.frontReach * scaleB + extraMarginM;
}

export function createEmptyContactSignal(): BodyContactSignal {
  return {
    source: 'dino',
    phase: 'exit',
    kind: 'flank_brush',
    myZone: 'torso',
    otherZone: null,
    otherSpeciesId: null,
    localDirX: 0,
    localDirZ: 1,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    intensity: 0,
    nonce: 0,
  };
}

export function copyContactSignal(dst: BodyContactSignal, src: Readonly<BodyContactSignal>): void {
  dst.source = src.source;
  dst.phase = src.phase;
  dst.kind = src.kind;
  dst.myZone = src.myZone;
  dst.otherZone = src.otherZone;
  dst.otherSpeciesId = src.otherSpeciesId;
  dst.localDirX = src.localDirX;
  dst.localDirZ = src.localDirZ;
  dst.worldX = src.worldX;
  dst.worldY = src.worldY;
  dst.worldZ = src.worldZ;
  dst.intensity = src.intensity;
  dst.nonce = src.nonce;
}

export function createPairOverlapResult(): PairOverlapResult {
  return {
    overlapping: false,
    penetration: -Infinity,
    normalX: 1,
    normalY: 0,
    normalZ: 0,
    zoneA: 'torso',
    zoneB: 'torso',
    contactX: 0,
    contactY: 0,
    contactZ: 0,
    preferVertical: false,
    verticalClearanceNeeded: 0,
  };
}

/**
 * Exact zero-GC multi-zone 3D vertical-pill overlap evaluation between two oriented dinos.
 *
 * Local convention matches Three.js `DinoActor`:
 * - local `+Z` (snout) -> world `(sin(yaw), cos(yaw))`
 * - local `+X` (dino left) -> world `(cos(yaw), -sin(yaw))`
 *
 * When `padM > 0`, inflates each zone's horizontal radius by `padM * 0.5` (total pair inflation `padM`)
 * to support personal-space steering and soft touch-sensor detection.
 */
export function evaluateDinoPairOverlap(
  a: Readonly<PeerDinoBody>,
  b: Readonly<PeerDinoBody>,
  padM = 0,
  out: PairOverlapResult = createPairOverlapResult(),
): PairOverlapResult {
  const colA = SPECIES_BODY_COLLIDERS[a.speciesId];
  const colB = SPECIES_BODY_COLLIDERS[b.speciesId];
  const scaleA = a.scale > 0.1 ? a.scale : 1;
  const scaleB = b.scale > 0.1 ? b.scale : 1;
  const crouchA = Math.max(0.45, Math.min(1, a.crouchScaleY));
  const crouchB = Math.max(0.45, Math.min(1, b.crouchScaleY));

  out.overlapping = false;
  out.penetration = -Infinity;
  out.preferVertical = false;
  out.verticalClearanceNeeded = 0;

  // Fast 3D broadphase rejection (zero trig when far apart)
  const topA = a.y + colA.height * scaleA * crouchA;
  const topB = b.y + colB.height * scaleB * crouchB;
  const vertPad = padM * 0.5;
  if (a.y - vertPad > topB || b.y - vertPad > topA) {
    return out;
  }
  const broadR =
    (a.isFlying ? colA.flyingBroadRadius : colA.groundedBroadRadius) * scaleA +
    (b.isFlying ? colB.flyingBroadRadius : colB.groundedBroadRadius) * scaleB +
    padM;
  const cdx = b.x - a.x;
  const cdz = b.z - a.z;
  const cDistSq = cdx * cdx + cdz * cdz;
  if (cDistSq >= broadR * broadR) {
    return out;
  }

  const sinA = Math.sin(a.yaw);
  const cosA = Math.cos(a.yaw);
  const sinB = Math.sin(b.yaw);
  const cosB = Math.cos(b.yaw);
  const halfPad = padM * 0.5;

  let bestPen = -Infinity;
  let bestNx = 1;
  let bestNz = 0;
  let bestZoneA: BodyZoneId = 'torso';
  let bestZoneB: BodyZoneId = 'torso';
  let bestCx = (a.x + b.x) * 0.5;
  let bestCy = (a.y + b.y) * 0.5;
  let bestCz = (a.z + b.z) * 0.5;
  let bestVertOverlap = 0;
  let maxLiftNeeded = 0;

  const zonesA = colA.zones;
  const zonesB = colB.zones;
  for (let i = 0; i < zonesA.length; i++) {
    const za = zonesA[i];
    if (za.flyingOnly && !a.isFlying) continue;
    const minYa = a.y + za.minY * scaleA * crouchA;
    const maxYa = a.y + za.maxY * scaleA * crouchA;
    const wxa = a.x + (za.localX * cosA + za.localZ * sinA) * scaleA;
    const wza = a.z + (-za.localX * sinA + za.localZ * cosA) * scaleA;
    const ra = za.radius * scaleA + halfPad;

    for (let j = 0; j < zonesB.length; j++) {
      const zb = zonesB[j];
      if (zb.flyingOnly && !b.isFlying) continue;
      const minYb = b.y + zb.minY * scaleB * crouchB;
      const maxYb = b.y + zb.maxY * scaleB * crouchB;
      const vertOverlap = Math.min(maxYa, maxYb) - Math.max(minYa, minYb);
      if (vertOverlap + vertPad <= 0) continue;

      const wxb = b.x + (zb.localX * cosB + zb.localZ * sinB) * scaleB;
      const wzb = b.z + (-zb.localX * sinB + zb.localZ * cosB) * scaleB;
      const rb = zb.radius * scaleB + halfPad;

      const dx = wxb - wxa;
      const dz = wzb - wza;
      const dist = Math.hypot(dx, dz);
      const sumR = ra + rb;
      const pen = sumR - dist;

      // Track the maximum vertical lift needed across ALL overlapping zone pairs so lifting once clears the whole body!
      if (pen > 0 && a.isFlying !== b.isFlying) {
        const lift = a.isFlying ? Math.max(0, maxYb - minYa) : Math.max(0, maxYa - minYb);
        if (lift > maxLiftNeeded) maxLiftNeeded = lift;
      }

      if (pen > bestPen) {
        bestPen = pen;
        bestZoneA = za.id;
        bestZoneB = zb.id;
        if (dist > 1e-4) {
          bestNx = dx / dist;
          bestNz = dz / dist;
        } else {
          // Deterministic tie-breaker when zone centers coincide
          const cDist = Math.hypot(cdx, cdz);
          if (cDist > 1e-4) {
            bestNx = cdx / cDist;
            bestNz = cdz / cDist;
          } else {
            const hash = a.speciesId < b.speciesId ? 1 : -1;
            bestNx = hash;
            bestNz = 0;
          }
        }
        const t = ra / Math.max(1e-4, sumR);
        bestCx = wxa + dx * t;
        bestCz = wza + dz * t;
        bestCy = (Math.max(minYa, minYb) + Math.min(maxYa, maxYb)) * 0.5;
        bestVertOverlap = Math.max(0, vertOverlap);
      }
    }
  }

  out.penetration = bestPen;
  out.overlapping = bestPen > 0;
  out.normalX = bestNx;
  out.normalY = 0;
  out.normalZ = bestNz;
  out.zoneA = bestZoneA;
  out.zoneB = bestZoneB;
  out.contactX = bestCx;
  out.contactY = bestCy;
  out.contactZ = bestCz;
  if (a.isFlying !== b.isFlying && bestPen > 0) {
    // When a flyer clips the upper edge of a ground dino (e.g. Brachio's head), climbing over is natural!
    out.verticalClearanceNeeded = maxLiftNeeded + 0.03;
    out.preferVertical = maxLiftNeeded <= bestPen + 0.16 || bestVertOverlap <= 0.18;
  }
  return out;
}

const STEER_SELF_SCRATCH: PeerDinoBody = {
  speciesId: 'rex_baby',
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  scale: 1,
  isFlying: false,
  crouchScaleY: 1,
  mobility: 1,
};
const STEER_OVERLAP_SCRATCH = createPairOverlapResult();

/**
 * Zero-GC proactive local peer avoidance for grounded locomotion (`moveToward()`).
 * Smoothly curves around nearby companions using right-hand tie-breaking so dinos
 * gracefully arc past each other instead of walking nose-first into collision!
 */
export function computePeerAvoidanceSteer(
  selfSpecies: SpeciesId,
  pose: Readonly<PeerSteerPose>,
  scale: number,
  crouchScaleY: number,
  steerX: number,
  steerZ: number,
  nav: PeerNavScratch,
): PeerSteerOut {
  const { peers, steer: out } = nav;
  out.steerX = steerX;
  out.steerZ = steerZ;
  out.speedScale = 1;
  if (peers.length <= 1) return out;

  STEER_SELF_SCRATCH.speciesId = selfSpecies;
  STEER_SELF_SCRATCH.x = pose.x;
  STEER_SELF_SCRATCH.y = pose.y;
  STEER_SELF_SCRATCH.z = pose.z;
  STEER_SELF_SCRATCH.yaw = pose.yaw;
  STEER_SELF_SCRATCH.scale = scale;
  STEER_SELF_SCRATCH.isFlying = false;
  STEER_SELF_SCRATCH.crouchScaleY = crouchScaleY;

  const personalPad = 0.18;
  let accX = steerX;
  let accZ = steerZ;
  let minSpeedScale = 1;

  for (let i = 0; i < peers.length; i++) {
    const peer = peers[i];
    if (peer.speciesId === selfSpecies) continue;
    const ov = evaluateDinoPairOverlap(STEER_SELF_SCRATCH, peer, personalPad, STEER_OVERLAP_SCRATCH);
    if (!ov.overlapping) continue;

    // ov.normal points A -> B (toward peer). Away vector is (-nx, -nz).
    const awayX = -ov.normalX;
    const awayZ = -ov.normalZ;
    const towardDot = steerX * ov.normalX + steerZ * ov.normalZ;
    if (towardDot <= -0.15) continue; // Already moving away from peer

    const urgency = Math.min(1, ov.penetration / personalPad);
    // Pick passing tangent side: prefer side aligned with desired goal, break head-on ties right-hand!
    const rightTanX = -ov.normalZ;
    const rightTanZ = ov.normalX;
    const tanDot = steerX * rightTanX + steerZ * rightTanZ;
    const sideSign = Math.abs(tanDot) > 0.12 ? (tanDot >= 0 ? 1 : -1) : 1;
    const tanX = rightTanX * sideSign;
    const tanZ = rightTanZ * sideSign;

    const tangentWeight = urgency * (0.45 + Math.max(0, towardDot) * 0.75);
    const awayWeight = urgency * urgency * 0.85;
    accX += tanX * tangentWeight + awayX * awayWeight;
    accZ += tanZ * tangentWeight + awayZ * awayWeight;

    if (towardDot > 0.55 && urgency > 0.5) {
      const slow = Math.max(0.45, 1 - (urgency - 0.5) * 0.85);
      if (slow < minSpeedScale) minSpeedScale = slow;
    }
  }

  const len = Math.hypot(accX, accZ);
  if (len > 1e-4) {
    out.steerX = accX / len;
    out.steerZ = accZ / len;
  }
  out.speedScale = minSpeedScale;
  return out;
}

/**
 * Zero-GC proactive 3D avoidance for flying dinos (`flyToward3D()`), smoothly climbing over
 * or banking around grounded companions (especially tall Brachiosaurus!).
 */
export function computeFlightPeerSteer(
  selfSpecies: SpeciesId,
  pose: Readonly<PeerSteerPose>,
  scale: number,
  nav: PeerNavScratch,
): FlightPeerSteerOut {
  const { peers, flight: out } = nav;
  out.pushX = 0;
  out.pushY = 0;
  out.pushZ = 0;
  if (peers.length <= 1) return out;

  STEER_SELF_SCRATCH.speciesId = selfSpecies;
  STEER_SELF_SCRATCH.x = pose.x;
  STEER_SELF_SCRATCH.y = pose.y;
  STEER_SELF_SCRATCH.z = pose.z;
  STEER_SELF_SCRATCH.yaw = pose.yaw;
  STEER_SELF_SCRATCH.scale = scale;
  STEER_SELF_SCRATCH.isFlying = true;
  STEER_SELF_SCRATCH.crouchScaleY = 1;

  const airPad = 0.22;
  for (let i = 0; i < peers.length; i++) {
    const peer = peers[i];
    if (peer.speciesId === selfSpecies) continue;
    const ov = evaluateDinoPairOverlap(STEER_SELF_SCRATCH, peer, airPad, STEER_OVERLAP_SCRATCH);
    if (!ov.overlapping) continue;
    const urgency = Math.min(1, ov.penetration / airPad);
    // Climb smoothly over grounded buddies while banking slightly outward
    if (!peer.isFlying) {
      out.pushY += urgency * 0.55;
      out.pushX += -ov.normalX * urgency * 0.35;
      out.pushZ += -ov.normalZ * urgency * 0.35;
    } else {
      out.pushX += -ov.normalX * urgency * 0.55;
      out.pushZ += -ov.normalZ * urgency * 0.55;
    }
  }
  return out;
}
