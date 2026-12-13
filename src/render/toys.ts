/**
 * Public `ToyManager` facade composing 8 focused Three.js sub-renderers under `src/render/toys/`
 * and pure-TS simulations (`TreatPoolSim`, `BowlingSim`, `TugRopeSim`) with zero per-frame
 * allocations and full cascading GPU `dispose()`.
 */

import * as THREE from 'three';
import type {
  BallStimulus,
  FireflyStimulus,
  FlowerRingStimulus,
  HoopStimulus,
  MelonStimulus,
  ThermalStimulus,
  TreasureStimulus,
  TreatStimulus,
  TreatType,
  TugRopeStimulus,
  WelcomeGiftKind,
  XylophoneStimulus,
} from '../core/brain/petBrain.ts';
import type { RoomPlayArea } from '../core/navigation/roomGraph.ts';
import type { SpeciesId } from '../core/domain/species.ts';
import type { TugRopeEvent, TugRopeMode } from '../core/sims/tugRopeSim.ts';
import { createConfiguredGltfLoader } from './gltfLoaders.ts';
import { createToyGpuDisposalRegistry, disposeObject3DTree } from './toyShaders.ts';
import { AerialToyRenderer, type AerialToyCallbacks } from './toys/aerialToyRenderer.ts';
import {
  BandInstrumentRenderer,
  type BandInstrumentLivePose,
  type BandInstrumentStageTarget,
} from './toys/bandInstrumentRenderer.ts';
import { BowlingRenderer } from './toys/bowlingRenderer.ts';
import { BrachioToyRenderer } from './toys/brachioToyRenderer.ts';
import { FetchBallRenderer } from './toys/fetchBallRenderer.ts';
import { TreatRenderer } from './toys/treatRenderer.ts';
import { TugRopeRenderer } from './toys/tugRopeRenderer.ts';
import { XylophoneAndGiftRenderer } from './toys/xylophoneAndGiftRenderer.ts';

export type { BandInstrumentLivePose, BandInstrumentStageTarget };

export type ToyIconKind =
  | 'berry'
  | 'biscuit'
  | 'pepper'
  | 'fish'
  | 'amber'
  | 'fern'
  | 'melon'
  | 'ball'
  | 'firefly'
  | 'snowball'
  | 'xylophone'
  | 'leaf_branch'
  | 'flower_ring'
  | 'tambourine'
  | 'tug_rope';

const NODE_BY_KIND: Record<ToyIconKind, string> = {
  berry: 'toy_berry',
  biscuit: 'toy_biscuit',
  pepper: 'toy_pepper',
  fish: 'toy_fish',
  amber: 'toy_amber',
  fern: 'toy_fern',
  melon: 'toy_melon',
  ball: 'toy_ball',
  firefly: 'toy_firefly',
  snowball: 'toy_snowball',
  xylophone: 'toy_xylophone',
  leaf_branch: 'toy_leaf_branch',
  flower_ring: 'toy_flower_ring',
  tambourine: 'toy_tambourine',
  tug_rope: 'toy_tug_rope',
};

const EXTRA_PROTOTYPE_NODES: readonly string[] = [
  'toy_bowling_pin',
  'gift_star_pebble',
  'gift_meadow_blossom',
  'gift_sky_feather',
  'gift_cloud_blossom',
  'snowman_stage_1',
  'snowman_stage_2',
  'snowman_stage_3',
  'prop_snout_snow',
  'prop_neck_snow_ring',
  'toy_snowball',
  'toy_flower_ring',
  'toy_berry_bite_1',
  'toy_berry_bite_2',
  'toy_biscuit_bite_1',
  'toy_biscuit_bite_2',
  'toy_pepper_bite_1',
  'toy_fish_bite_1',
  'toy_fern_bite_1',
  'toy_fern_bite_2',
  'toy_leaf_branch_bite_1',
  'toy_leaf_branch_bite_2',
  'toy_tug_knot',
];

/**
 * Loads `public/assets/models/toys.glb` and coordinates all interactive toy sub-renderers
 * with zero per-frame allocations and full cascading GPU disposal.
 */
export class ToyManager {
  private readonly prototypes = new Map<ToyIconKind, THREE.Object3D>();
  private readonly extraPrototypes = new Map<string, THREE.Object3D>();
  private disposed = false;

  // Cohesive internal sub-renderers
  private readonly treats: TreatRenderer;
  private readonly fetchBall: FetchBallRenderer;
  private readonly bowling: BowlingRenderer;
  private readonly band: BandInstrumentRenderer;
  private readonly aerial: AerialToyRenderer;
  private readonly brachio: BrachioToyRenderer;
  private readonly tugRope: TugRopeRenderer;
  private readonly xyloAndGift: XylophoneAndGiftRenderer;

  // Pre-allocated zero-GC callback relay for AerialToyRenderer
  private readonly aerialCallbacks: AerialToyCallbacks;

  // Public callbacks
  public onBallBounce?: (intensity: number, rainbowNoteIdx?: number, pos?: THREE.Vector3) => void;
  public onFireflyTrail?: (pos: THREE.Vector3) => void;
  public onFishTrail?: (pos: THREE.Vector3) => void;
  public onThermalMote?: (pos: THREE.Vector3) => void;
  public onAmberGlint?: (pos: THREE.Vector3) => void;
  public onMelonBlockStrike?: (pinsKnocked: number, pos: THREE.Vector3) => void;
  public onXylophoneNote?: (barIndex: number, pos: THREE.Vector3) => void;

  constructor(scene: THREE.Scene) {
    this.treats = new TreatRenderer(scene);
    this.fetchBall = new FetchBallRenderer(scene);
    this.bowling = new BowlingRenderer(scene);
    this.band = new BandInstrumentRenderer(scene);
    this.aerial = new AerialToyRenderer(scene);
    this.brachio = new BrachioToyRenderer(scene);
    this.tugRope = new TugRopeRenderer(scene);
    this.xyloAndGift = new XylophoneAndGiftRenderer(scene);

    this.aerialCallbacks = {
      onFireflyTrail: (pos) => this.onFireflyTrail?.(pos),
      onThermalMote: (pos) => this.onThermalMote?.(pos),
      onAmberGlint: (pos) => this.onAmberGlint?.(pos),
    };
  }

  public async load(url = 'assets/models/toys.glb'): Promise<void> {
    const loader = createConfiguredGltfLoader();
    const gltf = await loader.loadAsync(url);
    if (this.disposed) {
      const reg = createToyGpuDisposalRegistry();
      disposeObject3DTree(gltf.scene, reg, false);
      return;
    }

    for (const [kind, nodeName] of Object.entries(NODE_BY_KIND) as Array<[ToyIconKind, string]>) {
      const found = gltf.scene.getObjectByName(nodeName);
      if (found) {
        this.prototypes.set(kind, found);
      }
    }

    for (let i = 0; i < EXTRA_PROTOTYPE_NODES.length; i++) {
      const extraName = EXTRA_PROTOTYPE_NODES[i];
      const found = gltf.scene.getObjectByName(extraName);
      if (found) {
        this.extraPrototypes.set(extraName, found);
      }
    }

    this.treats.mountPrototypes(this.prototypes, this.extraPrototypes);
    this.fetchBall.mountPrototype(this.prototypes.get('ball'));
    this.bowling.mountPrototypes(this.prototypes.get('melon'), this.extraPrototypes.get('toy_bowling_pin'));
    this.band.mountTambourinePrototype(this.prototypes.get('tambourine'));
    this.aerial.mountPrototypes(this.prototypes.get('firefly'), this.prototypes.get('amber'));
    this.brachio.mountPrototype(this.prototypes.get('flower_ring'));
    this.tugRope.mountPrototypes(this.prototypes.get('tug_rope'), this.extraPrototypes.get('toy_tug_knot'));
    this.xyloAndGift.mountPrototypes(this.prototypes.get('xylophone'), this.extraPrototypes);
  }

  public cloneExtraProp(nodeName: string): THREE.Object3D | null {
    const proto = this.extraPrototypes.get(nodeName);
    return proto ? proto.clone(true) : null;
  }

  public getMountedPropPrototypes(): Map<string, THREE.Object3D> {
    return this.extraPrototypes;
  }

  public cloneIcon(kind: ToyIconKind): THREE.Object3D {
    const proto = this.prototypes.get(kind);
    if (proto) {
      return proto.clone(true);
    }
    return new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x45b7aa }),
    );
  }

  // ---- Treats (Zero-GC 4-Slot Pool: Single Treats + Playdate Picnic Snack Scatter!) ----
  public holdTreat(type: TreatType, worldPos: THREE.Vector3, dt = 0): void {
    this.treats.holdTreat(type, worldPos, dt);
  }

  public isTreatGrabbable(): boolean {
    return this.treats.isTreatGrabbable();
  }

  public getActiveTreatType(): TreatType {
    return this.treats.getActiveTreatType();
  }

  public getTreatPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.treats.getTreatPosition(out);
  }

  public hitTestTreatPoint(worldPoint: THREE.Vector3, radius = 0.18): boolean {
    return this.treats.hitTestTreatPoint(worldPoint, radius);
  }

  public tossTreat(type: TreatType, origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.treats.tossTreat(type, origin, velocity);
  }

  public launchFishArc(origin: THREE.Vector3, target: THREE.Vector3): void {
    this.treats.launchFishArc(origin, target);
  }

  public spawnTreatOnFloor(type: TreatType, targetX: number, floorY: number, targetZ: number): void {
    this.treats.spawnTreatOnFloor(type, targetX, floorY, targetZ);
  }

  public spawnPicnicScatter(
    origin: THREE.Vector3,
    forwardXZ: THREE.Vector3,
    speciesIds: readonly SpeciesId[],
    area: RoomPlayArea,
  ): number {
    return this.treats.spawnPicnicScatter(origin, forwardXZ, speciesIds, area);
  }

  public claimTreatForEating(treatId: number | undefined, speciesId: SpeciesId, keepHeld = false): boolean {
    return this.treats.claimTreatForEating(treatId, speciesId, keepHeld);
  }

  public advanceTreatBite(treatId: number | undefined, biteStage: number, attachToMouth: boolean): boolean {
    return this.treats.advanceTreatBite(treatId, biteStage, attachToMouth);
  }

  public startMidAirFishSwallow(treatId: number | undefined, speciesId: SpeciesId): boolean {
    return this.treats.startMidAirFishSwallow(treatId, speciesId);
  }

  public syncEatenTreatMouthAnchor(
    speciesId: SpeciesId,
    mouthPos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    dt: number,
  ): void {
    this.treats.syncEatenTreatMouthAnchor(speciesId, mouthPos, forwardDir, dt);
  }

  public finishEatenTreatsBy(speciesId: SpeciesId, includeMidAirSwallow = false): void {
    this.treats.finishEatenTreatsBy(speciesId, includeMidAirSwallow);
  }

  public consumeTreat(treatId?: number): void {
    this.treats.consumeTreat(treatId);
  }

  public getActiveTreatCount(): number {
    return this.treats.getActiveTreatCount();
  }

  public getTreatStimulus(): TreatStimulus | null {
    return this.treats.getTreatStimulus();
  }

  public getTreatStimulusForSpecies(speciesId: SpeciesId): TreatStimulus | null {
    return this.treats.getTreatStimulusForSpecies(speciesId);
  }

  // ---- Bare-Hand Swirling Thermal Updraft Column ----
  public spawnThermal(x: number, z: number, floorY: number): void {
    this.aerial.spawnThermal(x, z, floorY);
  }

  public clearThermal(): void {
    this.aerial.clearThermal();
  }

  public isThermalActive(): boolean {
    return this.aerial.isThermalActive();
  }

  public getThermalStimulus(): ThermalStimulus | null {
    return this.aerial.getThermalStimulus();
  }

  // ---- Floating Sky Hoops ----
  public spawnHoop(x: number, y: number, z: number, facingYaw: number): number {
    return this.aerial.spawnHoop(x, y, z, facingYaw);
  }

  public spawnHoopCourse(floorY: number): void {
    this.aerial.spawnHoopCourse(floorY);
  }

  public markHoopPassed(id: number): void {
    this.aerial.markHoopPassed(id);
  }

  public clearHoops(): void {
    this.aerial.clearHoops();
  }

  public hasActiveHoops(): boolean {
    return this.aerial.hasActiveHoops();
  }

  public getHoopStimuli(): HoopStimulus[] {
    return this.aerial.getHoopStimuli();
  }

  // ---- Glinting Prehistoric Amber Treasure Stone ----
  public holdTreasure(worldPos: THREE.Vector3, dt = 0): void {
    this.aerial.holdTreasure(worldPos, dt);
  }

  public throwTreasure(origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.aerial.throwTreasure(origin, velocity);
  }

  public spawnTreasureInRoom(x: number, floorY: number, z: number): void {
    this.aerial.spawnTreasureInRoom(x, floorY, z);
  }

  public setTreasureCarriedByTalons(carried: boolean): void {
    this.aerial.setTreasureCarriedByTalons(carried);
  }

  public deliverTreasureAt(x: number, y: number, z: number, toHand: boolean): void {
    this.aerial.deliverTreasureAt(x, y, z, toHand);
  }

  public hideTreasure(): void {
    this.aerial.hideTreasure();
  }

  public isTreasureGrabbable(): boolean {
    return this.aerial.isTreasureGrabbable();
  }

  public hitTestTreasurePoint(worldPoint: THREE.Vector3, radius = 0.2): boolean {
    return this.aerial.hitTestTreasurePoint(worldPoint, radius);
  }

  public getTreasurePosition(out: THREE.Vector3): THREE.Vector3 {
    return this.aerial.getTreasurePosition(out);
  }

  public getTreasureStimulus(): TreasureStimulus | null {
    return this.aerial.getTreasureStimulus();
  }

  // ---- Room-Bouncing Fetch Ball & Lv 7 Musical Rainbow Fetch Ball ----
  public holdBall(worldPos: THREE.Vector3, dt = 0): void {
    this.fetchBall.holdBall(worldPos, dt);
  }

  public launchBuddyPassBall(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toZ: number,
    passStyle: 'bat' | 'nudge' | 'arc' | 'aerial',
  ): void {
    this.fetchBall.launchBuddyPassBall(fromX, fromY, fromZ, toX, toZ, passStyle);
  }

  public isBallGrabbable(): boolean {
    return this.fetchBall.isBallGrabbable();
  }

  public getBallPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.fetchBall.getBallPosition(out);
  }

  public hitTestBallPoint(worldPoint: THREE.Vector3, radius = 0.22): boolean {
    return this.fetchBall.hitTestBallPoint(worldPoint, radius);
  }

  public hitTestBallRay(ray: THREE.Ray, radius = 0.18): boolean {
    return this.fetchBall.hitTestBallRay(ray, radius);
  }

  public setBallHighlight(highlighted: boolean): void {
    this.fetchBall.setBallHighlight(highlighted);
  }

  public throwBall(origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.fetchBall.throwBall(origin, velocity);
  }

  public setBallCarriedByDino(carried: boolean): void {
    this.fetchBall.setBallCarriedByDino(carried);
  }

  public dropBallAt(x: number, floorY: number, z: number): void {
    this.fetchBall.dropBallAt(x, floorY, z);
  }

  public hideBall(): void {
    this.fetchBall.hideBall();
  }

  public getBallStimulus(): BallStimulus | null {
    return this.fetchBall.getBallStimulus();
  }

  public isBallActive(): boolean {
    return this.fetchBall.isBallActive();
  }

  public setMusicalRainbowBallEnabled(enabled: boolean): void {
    this.fetchBall.setMusicalRainbowBallEnabled(enabled);
  }

  public isMusicalRainbowBallEnabled(): boolean {
    return this.fetchBall.isMusicalRainbowBallEnabled();
  }

  // ---- Playdate 2.0 Dino Tambourine & 4-Piece Band Orchestra ----
  public spawnTambourine(pos: THREE.Vector3, yaw = 0, held = false): void {
    this.band.spawnTambourine(pos, yaw, held);
  }

  public setTambourinePose(pos: THREE.Vector3, yaw: number): void {
    this.band.setTambourinePose(pos, yaw);
  }

  public hideTambourine(): void {
    this.band.hideTambourine();
  }

  public isTambourineActive(): boolean {
    return this.band.isTambourineActive();
  }

  public getTambourinePosition(out: THREE.Vector3): THREE.Vector3 {
    return this.band.getTambourinePosition(out);
  }

  public hitTestTambourine(ray: THREE.Ray): boolean {
    return this.band.hitTestTambourine(ray);
  }

  public triggerTambourineBeat(accent = false): void {
    this.band.triggerTambourineBeat(accent);
  }

  public ensureBandInstrumentsLoaded(url = 'assets/models/band_instruments.glb'): Promise<void> {
    return this.band.ensureBandInstrumentsLoaded(url);
  }

  public spawnBandInstruments(targets: readonly BandInstrumentStageTarget[], floorY: number): void {
    this.band.spawnBandInstruments(targets, floorY);
  }

  public hideBandInstrumentForSpecies(speciesId: SpeciesId): void {
    this.band.hideBandInstrumentForSpecies(speciesId);
  }

  public hideBandInstruments(): void {
    this.band.hideBandInstruments();
  }

  public hasActiveBandInstruments(): boolean {
    return this.band.hasActiveBandInstruments();
  }

  public pulseBandInstrument(speciesId: SpeciesId | null, accent = false): void {
    this.band.pulseBandInstrument(speciesId, accent);
  }

  public getBandInstrumentPosition(speciesId: SpeciesId, out: THREE.Vector3): boolean {
    return this.band.getBandInstrumentPosition(speciesId, out);
  }

  public hitTestBandInstrument(ray: THREE.Ray): SpeciesId | null {
    return this.band.hitTestBandInstrument(ray);
  }

  public syncBandInstruments(dt: number, poses: readonly BandInstrumentLivePose[], floorY: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.band.syncBandInstruments(dt, poses, floorY);
  }

  // ---- Floating Prehistoric Firefly ----
  public setFireflyActive(active: boolean, initialPos?: THREE.Vector3): void {
    this.aerial.setFireflyActive(active, initialPos);
  }

  public setFireflyTarget(worldPos: THREE.Vector3): void {
    this.aerial.setFireflyTarget(worldPos);
  }

  public nudgeFireflyPlayfully(area: RoomPlayArea): void {
    this.aerial.nudgeFireflyPlayfully(area);
  }

  public isFireflyActive(): boolean {
    return this.aerial.isFireflyActive();
  }

  public getFireflyStimulus(): FireflyStimulus | null {
    return this.aerial.getFireflyStimulus();
  }

  public getFireflyPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.aerial.getFireflyPosition(out);
  }

  // ---- Baby Triceratops Prehistoric Melon Bowling ----
  public holdMelon(worldPos: THREE.Vector3): void {
    this.bowling.holdMelon(worldPos);
  }

  public throwMelon(origin: THREE.Vector3, velocity: THREE.Vector3, area: RoomPlayArea): void {
    this.bowling.throwMelon(origin, velocity, area);
  }

  public spawnMelonBowlingLane(dinoPos: THREE.Vector3, forwardDir: THREE.Vector3, area: RoomPlayArea): void {
    this.bowling.spawnMelonBowlingLane(dinoPos, forwardDir, area);
  }

  public nudgeMelon(dirX: number, dirZ: number): void {
    this.bowling.nudgeMelon(dirX, dirZ);
  }

  public clearMelonBowling(): void {
    this.bowling.clearMelonBowling();
  }

  public isMelonActive(): boolean {
    return this.bowling.isMelonActive();
  }

  public hasStandingBowlingBlocks(): boolean {
    return this.bowling.hasStandingBowlingBlocks();
  }

  public getMelonStimulus(): MelonStimulus | null {
    return this.bowling.getMelonStimulus();
  }

  // ---- Lv 8 Interactive Floor Mini-Xylophone ----
  public placeXylophone(worldPos: THREE.Vector3, faceYaw: number, area: RoomPlayArea): void {
    this.xyloAndGift.placeXylophone(worldPos, faceYaw, area);
  }

  public clearXylophone(): void {
    this.xyloAndGift.clearXylophone();
  }

  public isXylophoneActive(): boolean {
    return this.xyloAndGift.isXylophoneActive();
  }

  public getXylophoneStimulus(): XylophoneStimulus | null {
    return this.xyloAndGift.getXylophoneStimulus();
  }

  public strikeXylophoneBar(barIndex: number): boolean {
    return this.xyloAndGift.strikeXylophoneBar(barIndex, this.onXylophoneNote);
  }

  public hitTestXylophonePoint(worldPoint: THREE.Vector3): number | null {
    return this.xyloAndGift.hitTestXylophonePoint(worldPoint);
  }

  public hitTestXylophoneRay(raycaster: THREE.Raycaster): number | null {
    return this.xyloAndGift.hitTestXylophoneRay(raycaster);
  }

  // ---- Lv 7+ Welcome-Home Gift Bringer Visual ----
  public showWelcomeGiftCarried(kind: WelcomeGiftKind, isFlying: boolean): void {
    this.xyloAndGift.showWelcomeGiftCarried(kind, isFlying);
  }

  public dropWelcomeGiftAt(x: number, y: number, z: number): void {
    this.xyloAndGift.dropWelcomeGiftAt(x, y, z);
  }

  public isWelcomeGiftOnFloor(): boolean {
    return this.xyloAndGift.isWelcomeGiftOnFloor();
  }

  public clearWelcomeGift(): void {
    this.xyloAndGift.clearWelcomeGift();
  }

  public tryCollectWelcomeGiftPoint(worldPoint: THREE.Vector3, outPos?: THREE.Vector3): boolean {
    return this.xyloAndGift.tryCollectWelcomeGiftPoint(worldPoint, outPos);
  }

  public tryCollectWelcomeGiftRay(raycaster: THREE.Raycaster, outPos?: THREE.Vector3): boolean {
    return this.xyloAndGift.tryCollectWelcomeGiftRay(raycaster, outPos);
  }

  // ---- Baby Brachiosaurus Long-Neck Flower Ring-Toss & Stomp Dance Ripples ----
  public holdFlowerRing(pos: THREE.Vector3): void {
    this.brachio.holdFlowerRing(pos);
  }

  public releaseFlowerRing(pos: THREE.Vector3, velocity: THREE.Vector3): void {
    this.brachio.releaseFlowerRing(pos, velocity);
  }

  public tossFlowerRingToward(
    origin: THREE.Vector3,
    targetX: number,
    targetY: number,
    targetZ: number,
  ): void {
    this.brachio.tossFlowerRingToward(origin, targetX, targetY, targetZ);
  }

  public clearFlowerRing(): void {
    this.brachio.clearFlowerRing();
  }

  public getFlowerRingStimulus(): FlowerRingStimulus | null {
    return this.brachio.getFlowerRingStimulus();
  }

  public spawnStompRipple(x: number, floorY: number, z: number): void {
    this.brachio.spawnStompRipple(x, floorY, z);
  }

  // ---- Baby T-Rex Dino Tug-of-War Rope ----
  public startTugInvite(worldPos: THREE.Vector3, floorY: number): void {
    this.tugRope.startTugInvite(worldPos, floorY);
  }

  public updateTugPlayerAnchor(worldPos: THREE.Vector3, floorY: number): void {
    this.tugRope.updateTugPlayerAnchor(worldPos, floorY);
  }

  public placeTugOnFloor(
    worldPos: THREE.Vector3,
    floorY: number,
    yaw = 0,
    allowPlaydateBuddyTug = false,
  ): void {
    this.tugRope.placeTugOnFloor(worldPos, floorY, yaw, allowPlaydateBuddyTug);
  }

  public startTugPlayerPull(rexMouth: THREE.Vector3): void {
    this.tugRope.startTugPlayerPull(rexMouth);
  }

  public startTugBuddyPull(
    rexMouth: THREE.Vector3,
    buddyMouth: THREE.Vector3,
    buddySpecies: SpeciesId,
    durationSec = 4.0,
  ): void {
    this.tugRope.startTugBuddyPull(rexMouth, buddyMouth, buddySpecies, durationSec);
  }

  public startTugRexCarry(rexMouth: THREE.Vector3): void {
    this.tugRope.startTugRexCarry(rexMouth);
  }

  public releaseTugPlayer(floorY: number, dropYaw = 0): 'rex_tumble_win' | 'dropped' | 'none' {
    return this.tugRope.releaseTugPlayer(floorY, dropYaw);
  }

  public hideTugRope(): void {
    this.tugRope.hideTugRope();
  }

  public isTugBuddyEligible(): boolean {
    return this.tugRope.isTugBuddyEligible();
  }

  public getTugFloorPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.tugRope.getTugFloorPosition(out);
  }

  public getTugRopeMode(): TugRopeMode {
    return this.tugRope.getTugRopeMode();
  }

  public isTugRopeActive(): boolean {
    return this.tugRope.isTugRopeActive();
  }

  public getTugTension01(): number {
    return this.tugRope.getTugTension01();
  }

  public getTugPullMeter01(): number {
    return this.tugRope.getTugPullMeter01();
  }

  public getTugBuddySpecies(): SpeciesId | null {
    return this.tugRope.getTugBuddySpecies();
  }

  public setFloorTugRopeHighlighted(highlighted: boolean): void {
    this.tugRope.setFloorTugRopeHighlighted(highlighted);
  }

  public hitTestFloorTugRope(ray: THREE.Ray, radius = 0.2): boolean {
    return this.tugRope.hitTestFloorTugRope(ray, radius);
  }

  public getTugRopeStimulus(): TugRopeStimulus | null {
    return this.tugRope.getTugRopeStimulus();
  }

  public updateTugRope(
    dt: number,
    floorY: number,
    rexMouth: THREE.Vector3 | null,
    rexYaw: number,
    buddyMouth: THREE.Vector3 | null,
  ): TugRopeEvent[] {
    if (this.disposed) return this.tugRope.updateTugRope(0, floorY, rexMouth, rexYaw, buddyMouth);
    return this.tugRope.updateTugRope(dt, floorY, rexMouth, rexYaw, buddyMouth);
  }

  // ---- Per-Frame Update & Cascading GPU Disposal ----
  public update(
    dt: number,
    area: RoomPlayArea,
    dinoMouthWorld: THREE.Vector3,
    dinoTalonWorld?: THREE.Vector3,
  ): void {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) return;
    this.treats.update(dt, area, this.onFishTrail);
    this.fetchBall.update(dt, area, dinoMouthWorld, this.onBallBounce);
    this.aerial.update(dt, area, dinoTalonWorld, this.aerialCallbacks);
    this.bowling.update(dt, area, this.onBallBounce, this.onMelonBlockStrike);
    this.xyloAndGift.update(dt, dinoMouthWorld, dinoTalonWorld);
    this.brachio.update(dt, area);
    this.band.update(dt);
  }

  /**
   * Cascades GPU disposal to every sub-renderer (geometries, materials, textures, `InstancedMesh`
   * buffers, PointLights, scene graph nodes) and loaded glTF prototypes. Idempotent.
   */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    const registry = createToyGpuDisposalRegistry();
    this.treats.dispose(registry);
    this.fetchBall.dispose(registry);
    this.bowling.dispose(registry);
    this.band.dispose(registry);
    this.aerial.dispose(registry);
    this.brachio.dispose(registry);
    this.tugRope.dispose(registry);
    this.xyloAndGift.dispose(registry);

    for (const proto of this.prototypes.values()) {
      disposeObject3DTree(proto, registry, false);
    }
    this.prototypes.clear();

    for (const proto of this.extraPrototypes.values()) {
      disposeObject3DTree(proto, registry, false);
    }
    this.extraPrototypes.clear();

    this.onBallBounce = undefined;
    this.onFireflyTrail = undefined;
    this.onFishTrail = undefined;
    this.onThermalMote = undefined;
    this.onAmberGlint = undefined;
    this.onMelonBlockStrike = undefined;
    this.onXylophoneNote = undefined;
  }
}
