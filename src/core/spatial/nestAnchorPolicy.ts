/**
 * Pure-TypeScript WebXR Nest Anchor stabilization & placement-lifecycle rules.
 *
 * Kept 100% free of Three.js and WebXR DOM globals so it stays unit-testable
 * under Vitest and directly portable to Godot 4 OpenXR.
 */

export interface NestPose3 {
  x: number;
  y: number;
  z: number;
}

export interface NestAnchorResolveOptions {
  /** Reject sudden single-frame horizontal SLAM glitches larger than this (meters). */
  maxHorizontalJumpM?: number;
  /** Reject sudden single-frame vertical SLAM glitches larger than this (meters). */
  maxVerticalJumpM?: number;
  /** Ignore tiny sub-millimeter sensor jitter smaller than this (meters). */
  minDeltaM?: number;
}

export interface NestAnchorResolveResult {
  accepted: boolean;
  changed: boolean;
  x: number;
  y: number;
  z: number;
}

export function isFiniteNestPose(p: NestPose3): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
}

/**
 * Computes the zero-snap offset `(requestedPos - firstTrackedAnchorPos)` so attaching
 * a WebXR `XRAnchor` (e.g. from a floor hit-test result a few centimeters away) never
 * visibly snaps the nest when the anchor resolves on its first frame.
 */
export function computeNestAnchorOffset(requestedPos: NestPose3, firstAnchorPos: NestPose3): NestPose3 {
  if (!isFiniteNestPose(requestedPos) || !isFiniteNestPose(firstAnchorPos)) {
    return { x: 0, y: 0, z: 0 };
  }
  return {
    x: requestedPos.x - firstAnchorPos.x,
    y: requestedPos.y - firstAnchorPos.y,
    z: requestedPos.z - firstAnchorPos.z,
  };
}

/**
 * Validates and resolves an updated WebXR `XRAnchor` pose in `local-floor` space:
 * - Preserves `anchorOffset` so attachment is seamless (0 mm jump).
 * - Rejects NaN/Infinity and wild single-frame tracking glitches so the nest never teleports.
 * - Filters tiny sub-2mm sensor jitter so static visuals stay crisp.
 */
export function resolveNestAnchorPose(
  currentPos: NestPose3,
  rawAnchorPos: NestPose3,
  anchorOffset: NestPose3,
  options?: NestAnchorResolveOptions,
): NestAnchorResolveResult {
  if (!isFiniteNestPose(rawAnchorPos) || !isFiniteNestPose(anchorOffset)) {
    return {
      accepted: false,
      changed: false,
      x: currentPos.x,
      y: currentPos.y,
      z: currentPos.z,
    };
  }

  const nextX = rawAnchorPos.x + anchorOffset.x;
  const nextY = rawAnchorPos.y + anchorOffset.y;
  const nextZ = rawAnchorPos.z + anchorOffset.z;
  if (!Number.isFinite(nextX) || !Number.isFinite(nextY) || !Number.isFinite(nextZ)) {
    return {
      accepted: false,
      changed: false,
      x: currentPos.x,
      y: currentPos.y,
      z: currentPos.z,
    };
  }

  const maxHoriz = options?.maxHorizontalJumpM ?? 0.75;
  const maxVert = options?.maxVerticalJumpM ?? 0.45;
  const minDelta = options?.minDeltaM ?? 0.002;

  const dx = nextX - currentPos.x;
  const dy = nextY - currentPos.y;
  const dz = nextZ - currentPos.z;
  const horizDist = Math.hypot(dx, dz);
  const vertDist = Math.abs(dy);

  if (horizDist > maxHoriz || vertDist > maxVert) {
    return {
      accepted: false,
      changed: false,
      x: currentPos.x,
      y: currentPos.y,
      z: currentPos.z,
    };
  }

  if (horizDist < minDelta && vertDist < minDelta) {
    return {
      accepted: true,
      changed: false,
      x: currentPos.x,
      y: currentPos.y,
      z: currentPos.z,
    };
  }

  return {
    accepted: true,
    changed: true,
    x: nextX,
    y: nextY,
    z: nextZ,
  };
}

export interface NestVisibilityInput {
  hidingForRoomScan: boolean;
  arNestPlaced: boolean;
  tabletPlacingNest: boolean;
  isArActive: boolean;
  isCameraArActive: boolean;
  questAwaitingInitialPlacement?: boolean;
}

/**
 * Prevents an unplaced nest from floating/drifting at a dummy startup origin at the beginning
 * of an AR session before the user (or Quest 3 startup lock) actually sets its position.
 * Once `arNestPlaced` is true, explicit re-placement (`Move Nest`) keeps the existing nest visible
 * until the player confirms the new spot.
 */
export function shouldHideNestBeforeInitialPlacement(input: NestVisibilityInput): boolean {
  if (input.hidingForRoomScan) return true;
  if (input.questAwaitingInitialPlacement) return true;
  if (!input.arNestPlaced && input.tabletPlacingNest && (input.isArActive || input.isCameraArActive)) {
    return true;
  }
  return false;
}

export interface QuestInitialFloorSnapInput {
  isArActive: boolean;
  isHandheldAr: boolean;
  arNestPlaced: boolean;
  questFloorSnapped: boolean;
  hasQuestNativeFloor: boolean;
  currentNestY: number;
  playAreaFloorY: number;
}

/**
 * Allows at most ONE vertical floor-plane snap right after Quest 3 Space Setup finishes
 * reporting the verified room floor, preventing continuous `floorY` noise from bouncing
 * the placed nest up and down during play.
 */
export function shouldSnapQuestInitialFloor(input: QuestInitialFloorSnapInput): boolean {
  if (!input.isArActive || input.isHandheldAr) return false;
  if (!input.arNestPlaced || input.questFloorSnapped) return false;
  if (!input.hasQuestNativeFloor) return false;
  if (!Number.isFinite(input.playAreaFloorY) || !Number.isFinite(input.currentNestY)) return false;
  return Math.abs(input.playAreaFloorY - input.currentNestY) > 0.005;
}

/**
 * Computes a clean, deterministic one-time starting floor spot directly in front of the
 * Quest 3 viewer so the nest never starts behind the player or at an arbitrary Guardian origin.
 */
export function resolveQuestAutoNestPosition(
  headPos: NestPose3,
  forwardDir: NestPose3,
  floorY: number,
  distanceM = 1.15,
): NestPose3 {
  const safeFloorY = Number.isFinite(floorY) ? floorY : 0;
  const hx = Number.isFinite(headPos.x) ? headPos.x : 0;
  const hz = Number.isFinite(headPos.z) ? headPos.z : 0;
  const hLen = Math.hypot(
    Number.isFinite(forwardDir.x) ? forwardDir.x : 0,
    Number.isFinite(forwardDir.z) ? forwardDir.z : 0,
  );
  const fx = hLen > 0.05 ? forwardDir.x / hLen : 0;
  const fz = hLen > 0.05 ? forwardDir.z / hLen : -1;
  return {
    x: hx + fx * distanceM,
    y: safeFloorY,
    z: hz + fz * distanceM,
  };
}
