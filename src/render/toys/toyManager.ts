/**
 * Visual-only `ToyManager` facade composing focused Three.js sub-renderers under `src/render/toys/`
 * backed by unified pure-TS `PlayroomToySims`, with zero `RoomPlayArea` coupling, zero per-frame
 * allocations, centralized `dismissGimmick()` teardown, and full GPU `dispose()`.
 */

import * as THREE from 'three';
import type { GimmickId } from '../../core/domain/gimmickTypes.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import { PlayroomToySims } from '../../core/sims/playroomToysSim.ts';
import { createGpuDisposalRegistry, type GltfLoaderInput } from '../scene/gltfLoaders.ts';
import { SharedPrototypeRegistry, type ToyIconKind } from '../scene/sharedPrototypeRegistry.ts';
import { AerialToyRenderer } from './aerialToyRenderer.ts';
import {
  BandInstrumentRenderer,
  type BandInstrumentLivePose,
  type BandInstrumentStageTarget,
} from './bandInstrumentRenderer.ts';
import { BowlingRenderer } from './bowlingRenderer.ts';
import { BrachioToyRenderer } from './brachioToyRenderer.ts';
import { FetchBallRenderer } from './fetchBallRenderer.ts';
import { TreatRenderer } from './treatRenderer.ts';
import { ToyBasketRenderer, type ToyBasketHitKind } from './toyBasketRenderer.ts';
import { TugRopeRenderer } from './tugRopeRenderer.ts';
import { XylophoneAndGiftRenderer } from './xylophoneAndGiftRenderer.ts';

export type { BandInstrumentLivePose, BandInstrumentStageTarget, ToyBasketHitKind, ToyIconKind };

export interface ToyManagerOptions {
  prototypes?: SharedPrototypeRegistry;
  toySims?: PlayroomToySims;
  loadGltf?: GltfLoaderInput;
}

/**
 * Pure visual seam coordinating all interactive toy sub-renderers over shared glTF prototypes
 * (`SharedPrototypeRegistry`) and pure-TS `PlayroomToySims`.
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
  private readonly toyBasket: ToyBasketRenderer;

  constructor(scene: THREE.Scene, opts?: ToyManagerOptions) {
    this.ownsPrototypes = !opts?.prototypes;
    this.prototypes = opts?.prototypes ?? new SharedPrototypeRegistry({ loadGltf: opts?.loadGltf });
    this.toySims = opts?.toySims ?? new PlayroomToySims();
    this.treats = new TreatRenderer(scene, this.toySims.treats);
    this.fetchBall = new FetchBallRenderer(scene, this.toySims.fetchBall);
    this.bowling = new BowlingRenderer(scene, this.toySims.bowling);
    this.band = new BandInstrumentRenderer(scene, { loadGltf: opts?.loadGltf });
    this.aerial = new AerialToyRenderer(scene, this.toySims.aerial);
    this.brachio = new BrachioToyRenderer(scene, this.toySims.flowerRing);
    this.tugRope = new TugRopeRenderer(scene, this.toySims.tugRope);
    this.xyloAndGift = new XylophoneAndGiftRenderer(scene, this.toySims.keepsakes);
    this.toyBasket = new ToyBasketRenderer(scene, this.toySims.basket, { loadGltf: opts?.loadGltf });
  }

  public async load(url = 'assets/models/toys.glb'): Promise<void> {
    if (this.disposed) return;
    const basketLoad = this.toyBasket.load().catch(() => {});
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
    await basketLoad;
  }

  // ---- Centralized Gimmick Teardown Seam (called exclusively by `gimmickAdapter.ts`) ----
  public dismissGimmick(id: GimmickId): void {
    switch (id) {
      case 'treat':
        this.toySims.clearGimmick('treat');
        this.treats.hideAll();
        break;
      case 'fetch_ball':
        this.toySims.clearGimmick('fetch_ball');
        this.fetchBall.hideAll();
        break;
      case 'firefly':
        this.toySims.clearGimmick('firefly');
        this.aerial.hideFirefly();
        break;
      case 'tug_rope':
        this.toySims.clearGimmick('tug_rope');
        this.tugRope.hideAll();
        break;
      case 'thermal':
        this.toySims.clearGimmick('thermal');
        this.aerial.hideThermal();
        break;
      case 'sky_hoops':
        this.toySims.clearGimmick('sky_hoops');
        this.aerial.hideHoops();
        break;
      case 'amber_treasure':
        this.toySims.clearGimmick('amber_treasure');
        this.aerial.hideTreasure();
        break;
      case 'melon_bowling':
        this.toySims.clearGimmick('melon_bowling');
        this.bowling.hideAll();
        break;
      case 'flower_ring':
        this.toySims.clearGimmick('flower_ring');
        this.brachio.hideFlowerRing();
        break;
      case 'xylophone':
        this.toySims.clearGimmick('xylophone');
        this.xyloAndGift.hideXylophone();
        break;
      case 'welcome_gift':
        this.toySims.clearGimmick('welcome_gift');
        this.xyloAndGift.hideWelcomeGift();
        break;
      case 'toy_basket':
        this.toySims.clearGimmick('toy_basket');
        break;
      case 'band_jam':
        this.band.hideTambourine();
        this.band.hideBandInstruments();
        break;
      case 'bubbles':
      case 'snowball':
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

  // ---- Visual-Only Toggles & Effects ----
  public setAccessoryShadowsEnabled(enabled: boolean): void {
    this.band.setAccessoryShadowsEnabled(enabled);
  }

  public setBallHighlight(highlighted: boolean): void {
    this.fetchBall.setBallHighlight(highlighted);
  }

  public setMusicalRainbowBallEnabled(enabled: boolean): void {
    this.fetchBall.setMusicalRainbowBallEnabled(enabled);
  }

  public setFloorTugRopeHighlighted(highlighted: boolean): void {
    this.tugRope.setFloorTugRopeHighlighted(highlighted);
  }

  public spawnStompRipple(x: number, floorY: number, z: number): void {
    this.brachio.spawnStompRipple(x, floorY, z);
  }

  // ---- Mesh-Based Xylophone Hit-Testing & Bar World Position ----
  public hitTestXylophonePoint(worldPoint: THREE.Vector3): number | null {
    return this.xyloAndGift.hitTestXylophonePoint(worldPoint);
  }

  public hitTestXylophoneRay(raycaster: THREE.Raycaster): number | null {
    return this.xyloAndGift.hitTestXylophoneRay(raycaster);
  }

  public getXylophoneBarWorldPosition(barIndex: number, out: THREE.Vector3): THREE.Vector3 {
    return this.xyloAndGift.getXylophoneBarWorldPosition(barIndex, out);
  }

  // ---- Portable Toy Basket & 4 Basket Toys Hit-Testing ----
  public isToyBasketLoaded(): boolean {
    return this.toyBasket.isLoaded();
  }

  public ensureToyBasketLoaded(url = 'assets/models/toy_basket.glb'): Promise<void> {
    return this.toyBasket.load(url);
  }

  public hitTestToyBasketRay(raycaster: THREE.Raycaster): ToyBasketHitKind | null {
    return this.toyBasket.hitTestRay(raycaster);
  }

  public hitTestToyBasketPoint(worldPoint: THREE.Vector3): ToyBasketHitKind | null {
    return this.toyBasket.hitTestPoint(worldPoint);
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

  // ---- Pure Visual Per-Frame Sync & Cascading GPU Disposal ----
  public sync(dt: number, floorY = 0, rexMouth: THREE.Vector3 | null = null, rexYaw = 0): void {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) return;
    this.treats.sync();
    this.fetchBall.sync(dt);
    this.aerial.sync(dt);
    this.bowling.sync(dt);
    this.xyloAndGift.sync();
    this.brachio.sync(dt);
    this.tugRope.sync(dt, floorY, rexMouth, rexYaw);
    this.toyBasket.sync(dt);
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
    this.toyBasket.dispose();

    if (this.ownsPrototypes) {
      this.prototypes.dispose(registry);
    }
  }
}
