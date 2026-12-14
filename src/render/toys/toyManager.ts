/**
 * Public `ToyManager` facade composing focused Three.js sub-renderers under `src/render/toys/`
 * backed by unified pure-TS `PlayroomToySims` (`TreatPoolSim`, `BowlingSim`, `TugRopeSim`)
 * with zero per-frame allocations, centralized `dismissGimmick()` teardown, and full GPU `dispose()`.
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
} from '../../core/brain/petBrain.ts';
import type { GimmickId } from '../../core/domain/gimmickTypes.ts';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import { PlayroomToySims } from '../../core/sims/playroomToysSim.ts';
import type { TugRopeEvent, TugRopeMode } from '../../core/sims/tugRopeSim.ts';
import { createGpuDisposalRegistry, type GltfLoaderInput } from '../scene/gltfLoaders.ts';
import { SharedPrototypeRegistry, type ToyIconKind } from '../scene/sharedPrototypeRegistry.ts';
import { AerialToyRenderer, type AerialToyCallbacks } from './aerialToyRenderer.ts';
import {
  BandInstrumentRenderer,
  type BandInstrumentLivePose,
  type BandInstrumentStageTarget,
} from './bandInstrumentRenderer.ts';
import { BowlingRenderer } from './bowlingRenderer.ts';
import { BrachioToyRenderer } from './brachioToyRenderer.ts';
import { FetchBallRenderer } from './fetchBallRenderer.ts';
import { TreatRenderer } from './treatRenderer.ts';
import { TugRopeRenderer } from './tugRopeRenderer.ts';
import { XylophoneAndGiftRenderer } from './xylophoneAndGiftRenderer.ts';

export type { BandInstrumentLivePose, BandInstrumentStageTarget, ToyIconKind };

export interface ToyManagerOptions {
  prototypes?: SharedPrototypeRegistry;
  toySims?: PlayroomToySims;
  loadGltf?: GltfLoaderInput;
}

/**
 * Coordinates all interactive toy sub-renderers using shared prototypes from `SharedPrototypeRegistry`
 * and pure-TS `PlayroomToySims` with zero per-frame allocations and full cascading GPU disposal.
 */
export class ToyManager {
  private readonly prototypes: SharedPrototypeRegistry;
  private readonly ownsPrototypes: boolean;
  private readonly toySims: PlayroomToySims;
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

  constructor(scene: THREE.Scene, opts?: ToyManagerOptions) {
    this.ownsPrototypes = !opts?.prototypes;
    this.prototypes = opts?.prototypes ?? new SharedPrototypeRegistry({ loadGltf: opts?.loadGltf });
    this.toySims = opts?.toySims ?? new PlayroomToySims();
    this.treats = new TreatRenderer(scene, this.toySims.treats);
    this.fetchBall = new FetchBallRenderer(scene);
    this.bowling = new BowlingRenderer(scene, this.toySims.bowling);
    this.band = new BandInstrumentRenderer(scene, { loadGltf: opts?.loadGltf });
    this.aerial = new AerialToyRenderer(scene);
    this.brachio = new BrachioToyRenderer(scene);
    this.tugRope = new TugRopeRenderer(scene, this.toySims.tugRope);
    this.xyloAndGift = new XylophoneAndGiftRenderer(scene);

    this.aerialCallbacks = {
      onFireflyTrail: (pos) => this.onFireflyTrail?.(pos),
      onThermalMote: (pos) => this.onThermalMote?.(pos),
      onAmberGlint: (pos) => this.onAmberGlint?.(pos),
    };
  }

  public async load(url = 'assets/models/toys.glb'): Promise<void> {
    if (this.disposed) return;
    await this.prototypes.loadToys(url);
    if (this.disposed) return;

    const iconProtos = this.prototypes.getToyIconPrototypes();
    const propProtos = this.prototypes.getPropPrototypes();

    this.treats.mountPrototypes(iconProtos, propProtos);
    this.fetchBall.mountPrototype(this.prototypes.getToyIconPrototype('ball'));
    this.bowling.mountPrototypes(
      this.prototypes.getToyIconPrototype('melon'),
      this.prototypes.getPropPrototype('toy_bowling_pin'),
    );
    this.band.mountTambourinePrototype(this.prototypes.getToyIconPrototype('tambourine'));
    this.aerial.mountPrototypes(
      this.prototypes.getToyIconPrototype('firefly'),
      this.prototypes.getToyIconPrototype('amber'),
    );
    this.brachio.mountPrototype(this.prototypes.getToyIconPrototype('flower_ring'));
    this.tugRope.mountPrototypes(
      this.prototypes.getToyIconPrototype('tug_rope'),
      this.prototypes.getPropPrototype('toy_tug_knot'),
    );
    this.xyloAndGift.mountPrototypes(this.prototypes.getToyIconPrototype('xylophone'), propProtos);
  }

  // ---- Centralized Gimmick Teardown Seam (called exclusively by `gimmickAdapter.ts`) ----
  public dismissGimmick(id: GimmickId): void {
    switch (id) {
      case 'treat':
        this.treats.consumeTreat();
        break;
      case 'fetch_ball':
        this.fetchBall.hideBall();
        break;
      case 'firefly':
        this.aerial.setFireflyActive(false);
        break;
      case 'bubbles':
        this.toySims.bubbles.clear();
        break;
      case 'tug_rope':
        this.tugRope.hideTugRope();
        break;
      case 'thermal':
        this.aerial.clearThermal();
        break;
      case 'sky_hoops':
        this.aerial.clearHoops();
        break;
      case 'amber_treasure':
        this.aerial.hideTreasure();
        break;
      case 'melon_bowling':
        this.bowling.clearMelonBowling();
        break;
      case 'flower_ring':
        this.brachio.clearFlowerRing();
        break;
      case 'snowball':
        this.toySims.snowball.clearAll();
        break;
      case 'xylophone':
        this.xyloAndGift.clearXylophone();
        break;
      case 'welcome_gift':
        this.xyloAndGift.clearWelcomeGift();
        break;
      case 'band_jam':
        this.band.hideTambourine();
        this.band.hideBandInstruments();
        break;
      case 'hand_perch':
      case 'play_spar':
      case 'table_hide':
      case 'table_peek':
      case 'neck_hug':
      case 'stomp_dance':
      case 'clap_recall':
      case 'gather_pose':
      case 'party_chorus':
      case 'trick':
        break;
    }
  }

  // ---- Treats (Zero-GC 4-Slot Pool: Single Treats + Playdate Picnic Snack Scatter!) ----
  public holdTreat(type: TreatType, worldPos: THREE.Vector3, dt = 0): void {
    this.treats.holdTreat(type, worldPos, dt);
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

  public getTreatStimulusForSpecies(speciesId: SpeciesId): TreatStimulus | null {
    return this.treats.getTreatStimulusForSpecies(speciesId);
  }

  // ---- Bare-Hand Swirling Thermal Updraft Column ----
  public spawnThermal(x: number, z: number, floorY: number): void {
    this.aerial.spawnThermal(x, z, floorY);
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

  public getBallStimulus(): BallStimulus | null {
    return this.fetchBall.getBallStimulus();
  }

  public setMusicalRainbowBallEnabled(enabled: boolean): void {
    this.fetchBall.setMusicalRainbowBallEnabled(enabled);
  }

  // ---- Playdate 2.0 Dino Tambourine & 4-Piece Band Orchestra ----
  public spawnTambourine(pos: THREE.Vector3, yaw = 0, held = false): void {
    this.band.spawnTambourine(pos, yaw, held);
  }

  public setTambourinePose(pos: THREE.Vector3, yaw: number): void {
    this.band.setTambourinePose(pos, yaw);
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

  public getMelonStimulus(): MelonStimulus | null {
    return this.bowling.getMelonStimulus();
  }

  // ---- Lv 8 Interactive Floor Mini-Xylophone ----
  public placeXylophone(worldPos: THREE.Vector3, faceYaw: number, area: RoomPlayArea): void {
    this.xyloAndGift.placeXylophone(worldPos, faceYaw, area);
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

    const registry = createGpuDisposalRegistry();
    if (!this.ownsPrototypes) {
      // Preserve shared `toys.glb` prototypes owned by the external `SharedPrototypeRegistry`!
      this.prototypes.seedOwnedResources(registry);
    }
    this.treats.dispose(registry);
    this.fetchBall.dispose(registry);
    this.bowling.dispose(registry);
    this.band.dispose(registry);
    this.aerial.dispose(registry);
    this.brachio.dispose(registry);
    this.tugRope.dispose(registry);
    this.xyloAndGift.dispose(registry);

    if (this.ownsPrototypes) {
      this.prototypes.dispose(registry);
    }

    this.onBallBounce = undefined;
    this.onFireflyTrail = undefined;
    this.onFishTrail = undefined;
    this.onThermalMote = undefined;
    this.onAmberGlint = undefined;
    this.onMelonBlockStrike = undefined;
    this.onXylophoneNote = undefined;
  }
}
