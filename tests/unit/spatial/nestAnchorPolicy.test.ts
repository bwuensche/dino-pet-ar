import { describe, expect, it } from 'vitest';
import {
  computeNestAnchorOffset,
  resolveNestAnchorPose,
  resolveQuestAutoNestPosition,
  shouldHideNestBeforeInitialPlacement,
  shouldSnapQuestInitialFloor,
} from '../../../src/core/spatial/nestAnchorPolicy.ts';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfile } from '../../../src/core/domain/petState.ts';

describe('Nest anchor stabilization & static placement rules', () => {
  it('computes a zero-snap offset when attaching to an adjacent hit-test anchor', () => {
    const requested = { x: 0.42, y: -0.02, z: -1.18 };
    const firstAnchor = { x: 0.45, y: -0.03, z: -1.16 };
    const offset = computeNestAnchorOffset(requested, firstAnchor);

    // On the initial anchor frame, raw + offset equals the exact requested spot (0 mm jump!)
    expect(firstAnchor.x + offset.x).toBeCloseTo(requested.x, 6);
    expect(firstAnchor.y + offset.y).toBeCloseTo(requested.y, 6);
    expect(firstAnchor.z + offset.z).toBeCloseTo(requested.z, 6);

    // When SLAM later drifts local-floor by (+0.08, +0.015, -0.05), the nest tracks smoothly
    const driftedAnchor = {
      x: firstAnchor.x + 0.08,
      y: firstAnchor.y + 0.015,
      z: firstAnchor.z - 0.05,
    };
    const resolved = resolveNestAnchorPose(requested, driftedAnchor, offset);
    expect(resolved.accepted).toBe(true);
    expect(resolved.changed).toBe(true);
    expect(resolved.x).toBeCloseTo(requested.x + 0.08, 6);
    expect(resolved.y).toBeCloseTo(requested.y + 0.015, 6);
    expect(resolved.z).toBeCloseTo(requested.z - 0.05, 6);
  });

  it('ignores sub-2mm sensor jitter and rejects NaN or wild single-frame tracking glitches', () => {
    const cur = { x: 1.0, y: 0.0, z: -1.2 };
    const zeroOff = { x: 0, y: 0, z: 0 };

    // 1 mm jitter -> accepted, unchanged
    const tiny = resolveNestAnchorPose(cur, { x: 1.0008, y: 0.0005, z: -1.2006 }, zeroOff);
    expect(tiny.accepted).toBe(true);
    expect(tiny.changed).toBe(false);
    expect(tiny.x).toBe(cur.x);

    // Wild 2.1 m horizontal SLAM spike -> rejected, keeps static pose
    const spikeH = resolveNestAnchorPose(cur, { x: 3.1, y: 0.0, z: -1.2 }, zeroOff);
    expect(spikeH.accepted).toBe(false);
    expect(spikeH.changed).toBe(false);
    expect(spikeH.x).toBe(cur.x);

    // Wild 0.8 m vertical spike -> rejected
    const spikeV = resolveNestAnchorPose(cur, { x: 1.0, y: 0.8, z: -1.2 }, zeroOff);
    expect(spikeV.accepted).toBe(false);
    expect(spikeV.changed).toBe(false);
    expect(spikeV.y).toBe(cur.y);

    // Non-finite pose -> rejected
    const bad = resolveNestAnchorPose(cur, { x: Number.NaN, y: 0, z: -1.2 }, zeroOff);
    expect(bad.accepted).toBe(false);
    expect(bad.x).toBe(cur.x);
  });

  it('hides the unplaced nest at AR startup until placed, while keeping an already-placed nest visible during Move Nest', () => {
    // Handheld AR startup before first placement -> hidden so dummy origin never drifts in view
    expect(
      shouldHideNestBeforeInitialPlacement({
        hidingForRoomScan: false,
        arNestPlaced: false,
        tabletPlacingNest: true,
        isArActive: true,
        isCameraArActive: false,
      }),
    ).toBe(true);

    // iOS Camera AR startup before first placement -> hidden
    expect(
      shouldHideNestBeforeInitialPlacement({
        hidingForRoomScan: false,
        arNestPlaced: false,
        tabletPlacingNest: true,
        isArActive: false,
        isCameraArActive: true,
      }),
    ).toBe(true);

    // Once placed, toggling explicit "Move Nest" keeps the current nest visible until confirmed
    expect(
      shouldHideNestBeforeInitialPlacement({
        hidingForRoomScan: false,
        arNestPlaced: true,
        tabletPlacingNest: true,
        isArActive: true,
        isCameraArActive: false,
      }),
    ).toBe(false);

    // Quest 3 frame-0 before one-time initial auto-placement -> hidden
    expect(
      shouldHideNestBeforeInitialPlacement({
        hidingForRoomScan: false,
        arNestPlaced: false,
        tabletPlacingNest: false,
        isArActive: true,
        isCameraArActive: false,
        questAwaitingInitialPlacement: true,
      }),
    ).toBe(true);

    // Room scan always hides nest & dinos
    expect(
      shouldHideNestBeforeInitialPlacement({
        hidingForRoomScan: true,
        arNestPlaced: true,
        tabletPlacingNest: false,
        isArActive: true,
        isCameraArActive: false,
      }),
    ).toBe(true);
  });

  it('allows at most ONE initial Quest 3 native floor snap and never snaps repeatedly', () => {
    expect(
      shouldSnapQuestInitialFloor({
        isArActive: true,
        isHandheldAr: false,
        arNestPlaced: true,
        questFloorSnapped: false,
        hasQuestNativeFloor: true,
        currentNestY: 0,
        playAreaFloorY: -0.06,
      }),
    ).toBe(true);

    // After questFloorSnapped = true, subsequent floorY noise never moves the nest vertically
    expect(
      shouldSnapQuestInitialFloor({
        isArActive: true,
        isHandheldAr: false,
        arNestPlaced: true,
        questFloorSnapped: true,
        hasQuestNativeFloor: true,
        currentNestY: -0.06,
        playAreaFloorY: -0.09,
      }),
    ).toBe(false);

    // Never runs on handheld Android AR
    expect(
      shouldSnapQuestInitialFloor({
        isArActive: true,
        isHandheldAr: true,
        arNestPlaced: true,
        questFloorSnapped: false,
        hasQuestNativeFloor: true,
        currentNestY: 0,
        playAreaFloorY: -0.06,
      }),
    ).toBe(false);
  });

  it('computes a clean initial Quest 3 nest position directly in front of the viewer', () => {
    const pos = resolveQuestAutoNestPosition(
      { x: 0.5, y: 1.55, z: 0.2 },
      { x: 1, y: -0.35, z: 0 },
      -0.04,
      1.15,
    );
    expect(pos.x).toBeCloseTo(1.65, 5);
    expect(pos.y).toBeCloseTo(-0.04, 5);
    expect(pos.z).toBeCloseTo(0.2, 5);

    // Looking straight down gracefully falls back to -Z
    const straightDown = resolveQuestAutoNestPosition({ x: 0, y: 1.5, z: 0 }, { x: 0, y: -1, z: 0 }, 0, 1.15);
    expect(straightDown.x).toBeCloseTo(0, 5);
    expect(straightDown.z).toBeCloseTo(-1.15, 5);
  });

  it('PetBrain.updateNestAnchor updates home nest coords without teleporting a roaming dino, while keeping EGG_IDLE seated', () => {
    const hatchedProfile = createInitialProfile('rex_baby');
    hatchedProfile.hatched = true;
    const hatchedBrain = new PetBrain(hatchedProfile, { x: 0, z: 0 }, 0);
    hatchedBrain.x = 1.4;
    hatchedBrain.y = 0;
    hatchedBrain.z = -0.8;

    hatchedBrain.updateNestAnchor(0.06, 0.01, -0.04);
    expect(hatchedBrain.x).toBeCloseTo(1.4, 5);
    expect(hatchedBrain.z).toBeCloseTo(-0.8, 5);

    const eggProfile = createInitialProfile('trike_baby');
    eggProfile.hatched = false;
    const eggBrain = new PetBrain(eggProfile, { x: 0, z: 0 }, 0);
    eggBrain.updateNestAnchor(0.06, 0.01, -0.04);
    expect(eggBrain.x).toBeCloseTo(0.06, 5);
    expect(eggBrain.y).toBeCloseTo(0.01, 5);
    expect(eggBrain.z).toBeCloseTo(-0.04, 5);
  });
});
