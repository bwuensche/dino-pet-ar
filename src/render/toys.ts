import * as THREE from 'three';
import { createConfiguredGltfLoader } from './gltfLoaders.ts';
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
  WelcomeGiftKind,
  XylophoneStimulus,
} from '../core/petBrain.ts';
import { clampToPlayArea, type RoomPlayArea } from '../core/roomGraph.ts';
import { resolveToyRoomCollision, type ToyBounceResult } from '../core/toyPhysics.ts';
import type { SpeciesId } from '../core/species.ts';
import { getFavoriteTreatForSpecies } from '../core/playdateDirector.ts';

function enableCastShadow(rootObj: THREE.Object3D, receive = false): void {
  rootObj.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = receive;
    }
  });
}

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
  | 'flower_ring';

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
};

const MAX_INDOOR_THROW_SPEED = 4.4;
const GRAVITY = -7.8;
const FISH_GRAVITY = -4.0; // Floaty cinematic hangtime so Mini Pterodactyl can intercept mid-air!
const THERMAL_DURATION_SEC = 8.5;
const THERMAL_RING_COUNT = 5;
const MAX_SKY_HOOPS = 3;
const SKY_HOOP_RADIUS = 0.34;
const MAX_BOWLING_BLOCKS = 3;
const MAX_ACTIVE_TREATS = 4;
const MELON_RADIUS = 0.062;

interface TreatSlot {
  id: number;
  active: boolean;
  held: boolean;
  airborne: boolean;
  type: TreatType;
  preferredSpeciesId: SpeciesId | null;
  preferredTimer: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fishTrailTimer: number;
  group: THREE.Group;
  meshes: Map<TreatType, THREE.Object3D>;
}

interface BowlingBlockSlot {
  active: boolean;
  knocked: boolean;
  fadeTimer: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  mesh: THREE.Object3D;
  materials: THREE.MeshStandardMaterial[];
}

interface SkyHoopSlot {
  id: number;
  active: boolean;
  passed: boolean;
  passFade: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
}

/**
 * Loads public/assets/models/toys.glb and simulates active treats, room-bouncing fetch ball,
 * and floating prehistoric firefly with zero per-frame allocations.
 */
export class ToyManager {
  private readonly scene: THREE.Scene;
  private readonly prototypes = new Map<ToyIconKind, THREE.Object3D>();
  private readonly extraPrototypes = new Map<string, THREE.Object3D>();

  // Active treats pool (zero-GC 3-slot pool: slot 0 backs single treats, slots 0..2 power Playdate Picnic Scatter!)
  private readonly treatSlots: TreatSlot[] = [];
  private nextTreatId = 1;

  // Active rising Thermal Updraft column (for Mini Pterodactyl thermal soaring!)
  private thermalGroup = new THREE.Group();
  private thermalRings: THREE.Mesh[] = [];
  private thermalActive = false;
  private thermalTimer = 0;
  private thermalClock = 0;
  private thermalMoteTimer = 0;
  private thermalX = 0;
  private thermalZ = 0;
  private thermalBaseY = 0;
  private thermalTopY = 2.0;
  private readonly thermalRadius = 0.56;
  private readonly scratchThermalPos = new THREE.Vector3();

  // Active fetch ball instance (+ Lv 7 Musical Rainbow Fetch Ball mode!)
  private ballMesh: THREE.Object3D | null = null;
  private ballCoreMat: THREE.MeshStandardMaterial | null = null;
  private ballStripeMat: THREE.MeshStandardMaterial | null = null;
  private readonly ballOrigCoreColor = new THREE.Color(0x3ac2b5);
  private readonly ballOrigCoreEmissive = new THREE.Color(0x2d9b90);
  private readonly ballOrigStripeColor = new THREE.Color(0xffe169);
  private readonly ballOrigStripeEmissive = new THREE.Color(0xffd23f);
  private ballRainbowMode = false;
  private ballRainbowHue = 0;
  private ballBounceNoteIdx = 0;
  private readonly scratchRainbowColor = new THREE.Color();
  private ballBaseScale = new THREE.Vector3(1, 1, 1);
  private ballActive = false;
  private ballFetchable = false;
  private ballCarried = false;
  private ballHeldByUser = false;
  private ballHighlighted = false;
  private ballPos = new THREE.Vector3();
  private ballVel = new THREE.Vector3();
  private readonly ballRadius = 0.048;
  private readonly scratchRayDiff = new THREE.Vector3();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchBounce: ToyBounceResult = {
    bounced: false,
    impactSpeed: 0,
    onSurfaceTop: false,
  };

  // Active floating firefly instance (with independent sculpted fluttering wings!)
  private fireflyMesh: THREE.Object3D | null = null;
  private fireflyWingL: THREE.Object3D | null = null;
  private fireflyWingR: THREE.Object3D | null = null;
  private fireflyLight: THREE.PointLight;
  private fireflyActive = false;
  private fireflyPos = new THREE.Vector3();
  private fireflyTarget = new THREE.Vector3();
  private fireflyClock = 0;
  private trailTimer = 0;

  // #3 Floating Sky Hoops pool (zero GC!)
  private readonly skyHoops: SkyHoopSlot[] = [];
  private nextHoopId = 1;
  private hoopClock = 0;
  private readonly hoopStimBuf: HoopStimulus[] = [];

  // #6 Glinting Prehistoric Amber Treasure Stone (talon-fetch!)
  private amberMesh: THREE.Object3D | null = null;
  private amberLight: THREE.PointLight;
  private amberActive = false;
  private amberFetchable = false;
  private amberCarriedByTalons = false;
  private amberHeldByUser = false;
  private amberPos = new THREE.Vector3();
  private amberVel = new THREE.Vector3();
  private amberGlintTimer = 0;

  // Baby Triceratops Prehistoric Melon Bowling + 3 Soft Prehistoric Blocks (zero GC!)
  private melonMesh: THREE.Object3D | null = null;
  private melonActive = false;
  private melonHeldByUser = false;
  private melonPos = new THREE.Vector3();
  private melonVel = new THREE.Vector3();
  private melonIdleTimer = 0;
  private readonly bowlingBlocks: BowlingBlockSlot[] = [];
  private bowlingPendingKnocked = 0;
  private bowlingStrikeBatchTimer = 0;
  private readonly scratchBlockHitPos = new THREE.Vector3();

  // Lv 8 Floor Mini-Xylophone (zero GC, 6 interactive pentatonic rainbow bars!)
  private xyloRoot: THREE.Object3D | null = null;
  private readonly xyloBars: THREE.Mesh[] = [];
  private readonly xyloBarMats: THREE.MeshStandardMaterial[] = [];
  private readonly xyloBarBaseY: number[] = [0, 0, 0, 0, 0, 0];
  private readonly xyloBarGlowTimers: number[] = [0, 0, 0, 0, 0, 0];
  private readonly xyloBarCooldowns: number[] = [0, 0, 0, 0, 0, 0];
  private xyloActive = false;
  private readonly xyloPos = new THREE.Vector3();
  private xyloYaw = 0;
  private xyloIdleTimer = 0;
  private readonly scratchXyloWorld = new THREE.Vector3();
  private readonly scratchXyloHits: THREE.Intersection[] = [];

  // Lv 7+ Welcome-Home Gift Bringer glowing floor/mouth keepsake gift!
  private readonly welcomeGiftGroup = new THREE.Group();
  private welcomeGiftFallbackCore: THREE.Mesh | null = null;
  private readonly welcomeGiftMeshes = new Map<WelcomeGiftKind, THREE.Object3D>();
  private readonly welcomeGiftMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.72,
    roughness: 0.2,
    metalness: 0.25,
  });
  private readonly welcomeGiftHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffe882,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  private welcomeGiftState: 'hidden' | 'carried' | 'floor' = 'hidden';
  private welcomeGiftFloorTimer = 0;
  private welcomeGiftClock = 0;
  private readonly welcomeGiftPos = new THREE.Vector3();
  private welcomeGiftCarrierIsFlying = false;

  // Baby Brachiosaurus Long-Neck Flower Ring-Toss prop & Stomp Dance expanding floor ripples (zero-GC!)
  private flowerRingMesh: THREE.Object3D | null = null;
  private flowerRingActive = false;
  private flowerRingHeld = false;
  private flowerRingId = 0;
  private nextFlowerRingId = 1;
  private readonly flowerRingPos = new THREE.Vector3();
  private readonly flowerRingVel = new THREE.Vector3();
  private flowerRingAge = 0;
  private readonly stompRipples: Array<{
    active: boolean;
    timer: number;
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  }> = [];

  // Callbacks
  public onBallBounce?: (intensity: number, rainbowNoteIdx?: number, pos?: THREE.Vector3) => void;
  public onFireflyTrail?: (pos: THREE.Vector3) => void;
  public onFishTrail?: (pos: THREE.Vector3) => void;
  public onThermalMote?: (pos: THREE.Vector3) => void;
  public onAmberGlint?: (pos: THREE.Vector3) => void;
  public onMelonBlockStrike?: (pinsKnocked: number, pos: THREE.Vector3) => void;
  public onXylophoneNote?: (barIndex: number, pos: THREE.Vector3) => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    for (let i = 0; i < MAX_ACTIVE_TREATS; i++) {
      const group = new THREE.Group();
      group.name = `treat_slot_${i}`;
      group.visible = false;
      this.scene.add(group);
      this.treatSlots.push({
        id: 0,
        active: false,
        held: false,
        airborne: false,
        type: 'berry',
        preferredSpeciesId: null,
        preferredTimer: 0,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        fishTrailTimer: 0,
        group,
        meshes: new Map<TreatType, THREE.Object3D>(),
      });
    }

    this.fireflyLight = new THREE.PointLight(0xffe478, 0.9, 1.4, 2);
    this.fireflyLight.visible = false;
    this.scene.add(this.fireflyLight);

    this.amberLight = new THREE.PointLight(0xffbf47, 0.85, 1.2, 2);
    this.amberLight.visible = false;
    this.scene.add(this.amberLight);

    // Build zero-GC pool of 3 glowing Floating Sky Hoops
    const hoopOuterGeo = new THREE.TorusGeometry(SKY_HOOP_RADIUS, 0.017, 10, 40);
    const hoopInnerGeo = new THREE.TorusGeometry(SKY_HOOP_RADIUS - 0.032, 0.007, 8, 36);
    for (let i = 0; i < MAX_SKY_HOOPS; i++) {
      const group = new THREE.Group();
      group.name = `sky_hoop_${i}`;
      group.visible = false;
      const outerMat = new THREE.MeshStandardMaterial({
        color: 0xe6b450,
        emissive: 0xc28a24,
        emissiveIntensity: 0.42,
        roughness: 0.32,
        metalness: 0.35,
        transparent: true,
        opacity: 0.94,
      });
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0x7ef2e4,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      });
      const outerRing = new THREE.Mesh(hoopOuterGeo, outerMat);
      const innerRing = new THREE.Mesh(hoopInnerGeo, innerMat);
      group.add(outerRing, innerRing);
      this.scene.add(group);
      this.skyHoops.push({
        id: 0,
        active: false,
        passed: false,
        passFade: 0,
        x: 0,
        y: 1.2,
        z: 0,
        nx: 0,
        ny: 0,
        nz: 1,
        group,
        outerRing,
        innerRing,
      });
    }

    // Build zero-GC swirling translucent Thermal Updraft wind rings
    this.thermalGroup.name = 'thermal_updraft_column';
    this.thermalGroup.visible = false;
    const ringGeo = new THREE.TorusGeometry(this.thermalRadius, 0.011, 8, 40);
    ringGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < THERMAL_RING_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x8ef5e8 : 0xffe49e,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, mat);
      this.thermalRings.push(ring);
      this.thermalGroup.add(ring);
    }
    this.scene.add(this.thermalGroup);

    // Build zero-GC pool of 3 Soft Prehistoric Wooden/Stone Bowling Blocks for Baby Triceratops!
    // Replaced with Cycles-baked sculpted `toy_bowling_pin` once `toys.glb` finishes loading.
    const blockGeo = new THREE.CylinderGeometry(0.036, 0.044, 0.145, 10);
    const blockColors = [0xe8b96a, 0xd97a54, 0x89c47f];
    for (let i = 0; i < MAX_BOWLING_BLOCKS; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: blockColors[i % blockColors.length],
        roughness: 0.56,
        metalness: 0.04,
        transparent: false,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(blockGeo, mat);
      mesh.name = `bowling_block_${i}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      this.scene.add(mesh);
      this.bowlingBlocks.push({
        active: false,
        knocked: false,
        fadeTimer: 0,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        mesh,
        materials: [mat],
      });
    }

    // Build zero-GC Welcome-Home Gift Bringer sparkling crystal/blossom prop
    // Replaced with species-specific sculpted KTX2 gifts once `toys.glb` loads.
    this.welcomeGiftGroup.name = 'welcome_home_gift';
    this.welcomeGiftGroup.visible = false;
    const giftCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), this.welcomeGiftMat);
    giftCore.castShadow = true;
    this.welcomeGiftFallbackCore = giftCore;
    const giftRing = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.004, 8, 24), this.welcomeGiftHaloMat);
    giftRing.rotation.x = Math.PI * 0.5;
    this.welcomeGiftGroup.add(giftCore, giftRing);
    this.scene.add(this.welcomeGiftGroup);

    // Zero-GC pool of 4 expanding pastel starlight stomp-dance floor ripples!
    const stompGeo = new THREE.RingGeometry(0.08, 0.13, 32);
    stompGeo.rotateX(-Math.PI * 0.5);
    const rippleColors = [0x7db3ff, 0xa78bfa, 0xfde047, 0xf472b6];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: rippleColors[i % rippleColors.length],
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(stompGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.stompRipples.push({ active: false, timer: 0, mesh, mat });
    }
  }

  public async load(url = 'assets/models/toys.glb'): Promise<void> {
    const loader = createConfiguredGltfLoader();
    const gltf = await loader.loadAsync(url);

    for (const [kind, nodeName] of Object.entries(NODE_BY_KIND) as Array<[ToyIconKind, string]>) {
      const found = gltf.scene.getObjectByName(nodeName);
      if (found) {
        this.prototypes.set(kind, found);
      }
    }

    const extraNodeNames = [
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
    ];
    for (const extraName of extraNodeNames) {
      const found = gltf.scene.getObjectByName(extraName);
      if (found) {
        this.extraPrototypes.set(extraName, found);
      }
    }

    for (let s = 0; s < this.treatSlots.length; s++) {
      const slot = this.treatSlots[s];
      for (const t of ['berry', 'biscuit', 'pepper', 'fish', 'fern', 'leaf_branch'] as TreatType[]) {
        const proto = this.prototypes.get(t);
        if (proto) {
          const clone = proto.clone(true);
          enableCastShadow(clone);
          clone.visible = false;
          slot.meshes.set(t, clone);
          slot.group.add(clone);
        } else if (t === 'leaf_branch') {
          const fallbackBranch = new THREE.Mesh(
            new THREE.ConeGeometry(0.036, 0.1, 8),
            new THREE.MeshStandardMaterial({ color: 0x3fc76b, roughness: 0.44 }),
          );
          fallbackBranch.castShadow = true;
          fallbackBranch.visible = false;
          slot.meshes.set('leaf_branch', fallbackBranch);
          slot.group.add(fallbackBranch);
        } else if (t === 'fish') {
          const fallbackFish = new THREE.Mesh(
            new THREE.SphereGeometry(0.036, 12, 8),
            new THREE.MeshStandardMaterial({ color: 0xa6d8ee, metalness: 0.7, roughness: 0.2 }),
          );
          fallbackFish.scale.set(0.55, 0.72, 1.55);
          fallbackFish.castShadow = true;
          fallbackFish.visible = false;
          slot.meshes.set('fish', fallbackFish);
          slot.group.add(fallbackFish);
        } else if (t === 'fern') {
          const fallbackFern = new THREE.Mesh(
            new THREE.ConeGeometry(0.032, 0.085, 8),
            new THREE.MeshStandardMaterial({ color: 0x45b85a, roughness: 0.45 }),
          );
          fallbackFern.castShadow = true;
          fallbackFern.visible = false;
          slot.meshes.set('fern', fallbackFern);
          slot.group.add(fallbackFern);
        }
      }
    }

    const ballProto = this.prototypes.get('ball');
    if (ballProto) {
      this.ballMesh = ballProto.clone(true);
      this.ballBaseScale.copy(this.ballMesh.scale);
      this.ballMesh.visible = false;
      this.ballCoreMat = null;
      this.ballStripeMat = null;
      this.ballMesh.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = true;
        obj.receiveShadow = false;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const cloned = mats.map((m) => (m instanceof THREE.MeshStandardMaterial ? m.clone() : m));
        obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
        for (const m of cloned) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue;
          if (!this.ballCoreMat || m.name.includes('teal')) {
            if (m.name.includes('gold') || m.name.includes('stripe')) {
              this.ballStripeMat = m;
              this.ballOrigStripeColor.copy(m.color);
              this.ballOrigStripeEmissive.copy(m.emissive);
            } else {
              this.ballCoreMat = m;
              this.ballOrigCoreColor.copy(m.color);
              this.ballOrigCoreEmissive.copy(m.emissive);
            }
          } else if (!this.ballStripeMat) {
            this.ballStripeMat = m;
            this.ballOrigStripeColor.copy(m.color);
            this.ballOrigStripeEmissive.copy(m.emissive);
          }
        }
      });
      this.scene.add(this.ballMesh);
    }

    const xyloProto = this.prototypes.get('xylophone');
    if (xyloProto) {
      this.xyloRoot = xyloProto.clone(true);
      this.xyloRoot.visible = false;
      this.xyloBars.length = 0;
      this.xyloBarMats.length = 0;
      for (let i = 0; i < 6; i++) {
        const barObj = this.xyloRoot.getObjectByName(`xylo_bar_${i}`);
        if (barObj instanceof THREE.Mesh) {
          if (barObj.material instanceof THREE.MeshStandardMaterial) {
            barObj.material = barObj.material.clone();
            this.xyloBarMats.push(barObj.material);
          } else if (Array.isArray(barObj.material)) {
            const clonedArr = barObj.material.map((m) =>
              m instanceof THREE.MeshStandardMaterial ? m.clone() : m,
            );
            barObj.material = clonedArr;
            const firstStd = clonedArr.find(
              (m): m is THREE.MeshStandardMaterial => m instanceof THREE.MeshStandardMaterial,
            );
            if (firstStd) this.xyloBarMats.push(firstStd);
          }
          barObj.userData.xyloBarIndex = i;
          this.xyloBars.push(barObj);
          this.xyloBarBaseY[i] = barObj.position.y;
        }
      }
      enableCastShadow(this.xyloRoot, true);
      this.scene.add(this.xyloRoot);
    }

    const flyProto = this.prototypes.get('firefly');
    if (flyProto) {
      this.fireflyMesh = flyProto.clone(true);
      this.fireflyWingL = this.fireflyMesh.getObjectByName('firefly_wing_L') ?? null;
      this.fireflyWingR = this.fireflyMesh.getObjectByName('firefly_wing_R') ?? null;
      this.fireflyMesh.visible = false;
      this.scene.add(this.fireflyMesh);
    }

    const ringProto = this.prototypes.get('flower_ring');
    if (ringProto) {
      this.flowerRingMesh = ringProto.clone(true);
    } else {
      this.flowerRingMesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.072, 0.012, 10, 28),
        new THREE.MeshStandardMaterial({
          color: 0xff8ec4,
          emissive: 0xff66ae,
          emissiveIntensity: 0.35,
          roughness: 0.32,
        }),
      );
      this.flowerRingMesh.rotation.x = Math.PI * 0.5;
    }
    enableCastShadow(this.flowerRingMesh);
    this.flowerRingMesh.visible = false;
    this.scene.add(this.flowerRingMesh);

    const amberProto = this.prototypes.get('amber');
    if (amberProto) {
      this.amberMesh = amberProto.clone(true);
    } else {
      this.amberMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.032, 0),
        new THREE.MeshStandardMaterial({
          color: 0xf5a623,
          emissive: 0xe88b14,
          emissiveIntensity: 0.6,
          roughness: 0.14,
          metalness: 0.25,
        }),
      );
    }
    enableCastShadow(this.amberMesh);
    this.amberMesh.visible = false;
    this.scene.add(this.amberMesh);

    const melonProto = this.prototypes.get('melon');
    if (melonProto) {
      this.melonMesh = melonProto.clone(true);
    } else {
      this.melonMesh = new THREE.Mesh(
        new THREE.SphereGeometry(MELON_RADIUS, 16, 12),
        new THREE.MeshStandardMaterial({ color: 0x388e4a, roughness: 0.36 }),
      );
    }
    enableCastShadow(this.melonMesh);
    this.melonMesh.visible = false;
    this.scene.add(this.melonMesh);

    // Upgrade bowling blocks from fallback cylinders to sculpted Cycles-baked `toy_bowling_pin`!
    const pinProto = this.extraPrototypes.get('toy_bowling_pin');
    if (pinProto) {
      for (let i = 0; i < this.bowlingBlocks.length; i++) {
        const slot = this.bowlingBlocks[i];
        this.scene.remove(slot.mesh);
        const pin = pinProto.clone(true);
        pin.name = `bowling_block_${i}`;
        pin.visible = false;
        const mats: THREE.MeshStandardMaterial[] = [];
        pin.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.castShadow = true;
          obj.receiveShadow = true;
          if (obj.material instanceof THREE.MeshStandardMaterial) {
            const clonedMat = obj.material.clone();
            clonedMat.transparent = false;
            clonedMat.opacity = 1;
            obj.material = clonedMat;
            mats.push(clonedMat);
          } else if (Array.isArray(obj.material)) {
            const arr = obj.material.map((m) => {
              if (m instanceof THREE.MeshStandardMaterial) {
                const cm = m.clone();
                cm.transparent = false;
                cm.opacity = 1;
                mats.push(cm);
                return cm;
              }
              return m;
            });
            obj.material = arr;
          }
        });
        this.scene.add(pin);
        slot.mesh = pin;
        slot.materials = mats;
      }
    }

    // Upgrade Lv 7+ Welcome-Home Gift Bringer to 4 species-specific sculpted KTX2 keepsakes!
    const giftNodes: Array<[WelcomeGiftKind, string]> = [
      ['star_pebble', 'gift_star_pebble'],
      ['meadow_blossom', 'gift_meadow_blossom'],
      ['sky_feather', 'gift_sky_feather'],
      ['cloud_blossom', 'gift_cloud_blossom'],
    ];
    for (const [giftKind, nodeName] of giftNodes) {
      const proto = this.extraPrototypes.get(nodeName);
      if (!proto) continue;
      const clone = proto.clone(true);
      clone.name = `welcome_gift_${giftKind}`;
      enableCastShadow(clone, false);
      clone.visible = false;
      this.welcomeGiftGroup.add(clone);
      this.welcomeGiftMeshes.set(giftKind, clone);
    }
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

  // ---- Treats (Zero-GC 3-Slot Pool: Single Treats + Playdate Picnic Snack Scatter!) ----
  private clearExtraTreatSlots(): void {
    for (let i = 1; i < this.treatSlots.length; i++) {
      const s = this.treatSlots[i];
      s.active = false;
      s.held = false;
      s.airborne = false;
      s.preferredSpeciesId = null;
      s.preferredTimer = 0;
      s.group.visible = false;
    }
  }

  public holdTreat(type: TreatType, worldPos: THREE.Vector3, dt = 0): void {
    this.clearExtraTreatSlots();
    const slot = this.treatSlots[0];
    const wasActiveAndSame = slot.active && slot.type === type;
    if (!wasActiveAndSame) slot.id = this.nextTreatId++;
    slot.type = type;
    slot.active = true;
    slot.held = true;
    slot.airborne = false;
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    if (wasActiveAndSame && dt > 0 && slot.pos.distanceTo(worldPos) > 0.025) {
      slot.pos.lerp(worldPos, 1 - Math.exp(-dt * 24));
    } else {
      slot.pos.copy(worldPos);
    }
    slot.vel.set(0, 0, 0);
    this.syncTreatSlotVisibility(slot);
  }

  public isTreatGrabbable(): boolean {
    const slot = this.treatSlots[0];
    return slot.active && !slot.held;
  }

  public getActiveTreatType(): TreatType {
    return this.treatSlots[0].type;
  }

  public getTreatPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.treatSlots[0].pos);
  }

  public hitTestTreatPoint(worldPoint: THREE.Vector3, radius = 0.18): boolean {
    const slot = this.treatSlots[0];
    return slot.active && !slot.held && worldPoint.distanceTo(slot.pos) <= radius;
  }

  public tossTreat(type: TreatType, origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.clearExtraTreatSlots();
    const slot = this.treatSlots[0];
    slot.id = this.nextTreatId++;
    slot.type = type;
    slot.active = true;
    slot.held = false;
    slot.airborne = true;
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    slot.pos.copy(origin);
    slot.vel.copy(velocity);
    // Give tossed fish an extra graceful upward loft if barely moving so mid-air catches feel effortless!
    if (type === 'fish' && slot.vel.y < 1.55) {
      slot.vel.y = Math.max(1.85, slot.vel.y + 1.1);
    }
    if (slot.vel.length() > MAX_INDOOR_THROW_SPEED) {
      slot.vel.setLength(MAX_INDOOR_THROW_SPEED);
    }
    this.syncTreatSlotVisibility(slot);
  }

  /** Launches a shimmering fish in a high, floaty ~1.35s arc across the room for Mini Pterodactyl mid-air catch! */
  public launchFishArc(origin: THREE.Vector3, target: THREE.Vector3): void {
    this.clearExtraTreatSlots();
    const slot = this.treatSlots[0];
    const flightTime = 1.35;
    const vx = Math.max(-2.2, Math.min(2.2, (target.x - origin.x) / flightTime));
    const vz = Math.max(-2.2, Math.min(2.2, (target.z - origin.z) / flightTime));
    const vy = Math.max(
      2.35,
      (target.y - origin.y - 0.5 * FISH_GRAVITY * flightTime * flightTime) / flightTime,
    );
    slot.id = this.nextTreatId++;
    slot.type = 'fish';
    slot.active = true;
    slot.held = false;
    slot.airborne = true;
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    slot.pos.copy(origin);
    slot.vel.set(vx, Math.min(3.4, vy), vz);
    this.syncTreatSlotVisibility(slot);
  }

  public spawnTreatOnFloor(type: TreatType, targetX: number, floorY: number, targetZ: number): void {
    this.clearExtraTreatSlots();
    const slot = this.treatSlots[0];
    slot.id = this.nextTreatId++;
    slot.type = type;
    slot.active = true;
    slot.held = false;
    slot.airborne = type === 'fish';
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    slot.pos.set(targetX, floorY + (type === 'fish' ? 0.95 : 0.42), targetZ);
    slot.vel.set((Math.random() - 0.5) * 0.35, type === 'fish' ? 2.15 : 0.85, (Math.random() - 0.5) * 0.35);
    this.syncTreatSlotVisibility(slot);
  }

  /**
   * Playdate Mode Picnic Snack Scatter: fans out one favorite treat per hatched species at once!
   * - `rex_baby` -> Prehistoric Berry (left ground arc)
   * - `ptero_mini` -> Silvery Fish (high floaty mid-air arc!)
   * - `trike_baby` -> Crunchy Leafy Fern (right ground arc)
   */
  public spawnPicnicScatter(
    origin: THREE.Vector3,
    forwardXZ: THREE.Vector3,
    speciesIds: readonly SpeciesId[],
    area: RoomPlayArea,
  ): number {
    const flen = Math.hypot(forwardXZ.x, forwardXZ.z);
    const fx = flen > 1e-4 ? forwardXZ.x / flen : 0;
    const fz = flen > 1e-4 ? forwardXZ.z / flen : -1;
    const rx = -fz;
    const rz = fx;

    const count = Math.min(this.treatSlots.length, speciesIds.length);
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      if (i >= count) {
        slot.active = false;
        slot.held = false;
        slot.airborne = false;
        slot.preferredSpeciesId = null;
        slot.preferredTimer = 0;
        slot.group.visible = false;
        continue;
      }
      const sid = speciesIds[i];
      const treatType = getFavoriteTreatForSpecies(sid);
      const fan = count === 1 ? 0 : (i - (count - 1) * 0.5) * 0.56;
      const landing = clampToPlayArea(area, origin.x + fx * 1.15 + rx * fan, origin.z + fz * 1.15 + rz * fan);
      slot.id = this.nextTreatId++;
      slot.type = treatType;
      slot.active = true;
      slot.held = false;
      slot.airborne = true;
      slot.preferredSpeciesId = sid;
      slot.preferredTimer = 4.6;
      slot.fishTrailTimer = 0;
      slot.pos.set(origin.x, Math.max(area.floorY + 0.55, origin.y), origin.z);

      if (treatType === 'fish') {
        const flightTime = 1.38;
        const vx = Math.max(-2.1, Math.min(2.1, (landing.x - slot.pos.x) / flightTime));
        const vz = Math.max(-2.1, Math.min(2.1, (landing.z - slot.pos.z) / flightTime));
        const targetPeakY = area.floorY + 1.18;
        const vy = Math.max(
          2.35,
          (targetPeakY - slot.pos.y - 0.5 * FISH_GRAVITY * flightTime * flightTime) / flightTime,
        );
        slot.vel.set(vx, Math.min(3.35, vy), vz);
      } else {
        const flightTime = 0.68;
        const vx = Math.max(-2.4, Math.min(2.4, (landing.x - slot.pos.x) / flightTime));
        const vz = Math.max(-2.4, Math.min(2.4, (landing.z - slot.pos.z) / flightTime));
        const vy = Math.max(
          1.35,
          (area.floorY + 0.04 - slot.pos.y - 0.5 * GRAVITY * flightTime * flightTime) / flightTime,
        );
        slot.vel.set(vx, Math.min(2.8, vy), vz);
      }
      this.syncTreatSlotVisibility(slot);
    }
    return count;
  }

  public consumeTreat(treatId?: number): void {
    if (treatId !== undefined) {
      for (let i = 0; i < this.treatSlots.length; i++) {
        const slot = this.treatSlots[i];
        if (slot.active && slot.id === treatId) {
          slot.active = false;
          slot.held = false;
          slot.airborne = false;
          slot.preferredSpeciesId = null;
          slot.preferredTimer = 0;
          slot.group.visible = false;
          return;
        }
      }
      return;
    }
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      slot.active = false;
      slot.held = false;
      slot.airborne = false;
      slot.preferredSpeciesId = null;
      slot.preferredTimer = 0;
      slot.group.visible = false;
    }
  }

  public getActiveTreatCount(): number {
    let n = 0;
    for (let i = 0; i < this.treatSlots.length; i++) {
      if (this.treatSlots[i].active) n++;
    }
    return n;
  }

  private syncTreatSlotVisibility(slot: TreatSlot): void {
    slot.group.visible = slot.active;
    for (const [t, mesh] of slot.meshes.entries()) {
      mesh.visible = t === slot.type;
    }
    slot.group.position.copy(slot.pos);
  }

  private buildTreatStimulus(slot: TreatSlot): TreatStimulus {
    return {
      id: slot.id,
      type: slot.type,
      x: slot.pos.x,
      y: slot.pos.y,
      z: slot.pos.z,
      held: slot.held,
      airborne: slot.airborne,
      vx: slot.vel.x,
      vy: slot.vel.y,
      vz: slot.vel.z,
    };
  }

  public getTreatStimulus(): TreatStimulus | null {
    for (let i = 0; i < this.treatSlots.length; i++) {
      if (this.treatSlots[i].active) {
        return this.buildTreatStimulus(this.treatSlots[i]);
      }
    }
    return null;
  }

  /**
   * Playdate-aware treat selector: routes each dino to its own favorite Picnic treat first,
   * falling back to any unreserved (single or expired-reservation) active treat!
   */
  public getTreatStimulusForSpecies(speciesId: SpeciesId): TreatStimulus | null {
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      if (slot.active && slot.preferredSpeciesId === speciesId) {
        return this.buildTreatStimulus(slot);
      }
    }
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      if (slot.active && (slot.preferredSpeciesId === null || slot.preferredTimer <= 0)) {
        return this.buildTreatStimulus(slot);
      }
    }
    return null;
  }

  // ---- Bare-Hand Swirling Thermal Updraft Column ----
  public spawnThermal(x: number, z: number, floorY: number): void {
    this.thermalActive = true;
    this.thermalTimer = THERMAL_DURATION_SEC;
    this.thermalClock = 0;
    this.thermalMoteTimer = 0;
    this.thermalX = x;
    this.thermalZ = z;
    this.thermalBaseY = floorY + 0.08;
    this.thermalTopY = floorY + 2.02;
    this.thermalGroup.position.set(x, floorY, z);
    this.thermalGroup.visible = true;
  }

  public clearThermal(): void {
    this.thermalActive = false;
    this.thermalTimer = 0;
    this.thermalGroup.visible = false;
  }

  public isThermalActive(): boolean {
    return this.thermalActive;
  }

  public getThermalStimulus(): ThermalStimulus | null {
    if (!this.thermalActive) return null;
    return {
      active: true,
      x: this.thermalX,
      z: this.thermalZ,
      baseY: this.thermalBaseY,
      topY: this.thermalTopY,
      radius: this.thermalRadius,
    };
  }

  // ---- #3 Floating Sky Hoops (Hand-Placed or 3-Ring Room Course!) ----
  public spawnHoop(x: number, y: number, z: number, facingYaw: number): number {
    // Pick an inactive slot, or recycle the oldest passed/active slot
    let slot =
      this.skyHoops.find((s) => !s.active) ?? this.skyHoops.find((s) => s.passed) ?? this.skyHoops[0];
    slot.id = this.nextHoopId++;
    slot.active = true;
    slot.passed = false;
    slot.passFade = 0;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.nx = Math.sin(facingYaw);
    slot.ny = 0;
    slot.nz = Math.cos(facingYaw);
    slot.group.position.set(x, y, z);
    slot.group.rotation.set(0, facingYaw, 0);
    slot.group.scale.setScalar(1);
    slot.group.visible = true;
    (slot.outerRing.material as THREE.MeshStandardMaterial).color.setHex(0xe6b450);
    (slot.outerRing.material as THREE.MeshStandardMaterial).opacity = 0.94;
    (slot.innerRing.material as THREE.MeshBasicMaterial).opacity = 0.52;
    return slot.id;
  }

  /** Spawns a scenic 3-hoop aerial course across the living room for chained flight combos! */
  public spawnHoopCourse(floorY: number): void {
    this.clearHoops();
    this.spawnHoop(-0.92, floorY + 1.12, -0.3, 0.52);
    this.spawnHoop(0.02, floorY + 1.38, -0.78, 0.04);
    this.spawnHoop(0.92, floorY + 1.1, -0.22, -0.58);
  }

  public markHoopPassed(id: number): void {
    const slot = this.skyHoops.find((s) => s.active && s.id === id);
    if (!slot || slot.passed) return;
    slot.passed = true;
    slot.passFade = 0;
    (slot.outerRing.material as THREE.MeshStandardMaterial).color.setHex(0x8ef5e8);
  }

  public clearHoops(): void {
    for (const s of this.skyHoops) {
      s.active = false;
      s.passed = false;
      s.passFade = 0;
      s.group.visible = false;
    }
  }

  public hasActiveHoops(): boolean {
    return this.skyHoops.some((s) => s.active && !s.passed);
  }

  public getHoopStimuli(): HoopStimulus[] {
    this.hoopStimBuf.length = 0;
    for (const s of this.skyHoops) {
      if (!s.active) continue;
      this.hoopStimBuf.push({
        id: s.id,
        x: s.x,
        y: s.y,
        z: s.z,
        nx: s.nx,
        ny: s.ny,
        nz: s.nz,
        radius: SKY_HOOP_RADIUS,
        passed: s.passed,
      });
    }
    return this.hoopStimBuf;
  }

  // ---- #6 Glinting Prehistoric Amber Treasure Stone (Talon Fetch!) ----
  public holdTreasure(worldPos: THREE.Vector3, dt = 0): void {
    const wasActive = this.amberActive;
    this.amberActive = true;
    this.amberFetchable = false;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = true;
    if (wasActive && dt > 0 && this.amberPos.distanceTo(worldPos) > 0.025) {
      this.amberPos.lerp(worldPos, 1 - Math.exp(-dt * 24));
    } else {
      this.amberPos.copy(worldPos);
    }
    this.amberVel.set(0, 0, 0);
    if (this.amberMesh) {
      this.amberMesh.visible = true;
      this.amberMesh.position.copy(this.amberPos);
    }
    this.amberLight.visible = true;
    this.amberLight.position.copy(this.amberPos);
  }

  public throwTreasure(origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.amberActive = true;
    this.amberFetchable = true;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    this.amberPos.copy(origin);
    this.amberVel.copy(velocity);
    if (this.amberVel.length() > MAX_INDOOR_THROW_SPEED) {
      this.amberVel.setLength(MAX_INDOOR_THROW_SPEED);
    }
    if (this.amberMesh) {
      this.amberMesh.visible = true;
      this.amberMesh.position.copy(this.amberPos);
    }
    this.amberLight.visible = true;
    this.amberLight.position.copy(this.amberPos);
  }

  public spawnTreasureInRoom(x: number, floorY: number, z: number): void {
    this.amberActive = true;
    this.amberFetchable = true;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    this.amberPos.set(x, floorY + 0.55, z);
    this.amberVel.set((Math.random() - 0.5) * 0.4, 0.95, (Math.random() - 0.5) * 0.4);
    if (this.amberMesh) {
      this.amberMesh.visible = true;
      this.amberMesh.position.copy(this.amberPos);
    }
    this.amberLight.visible = true;
    this.amberLight.position.copy(this.amberPos);
  }

  public setTreasureCarriedByTalons(carried: boolean): void {
    this.amberCarriedByTalons = carried;
    if (carried) {
      this.amberHeldByUser = false;
      this.amberVel.set(0, 0, 0);
    }
  }

  public deliverTreasureAt(x: number, y: number, z: number, toHand: boolean): void {
    this.amberCarriedByTalons = false;
    this.amberFetchable = false; // Delivered gift rests gleaming in your palm or nest until thrown again!
    this.amberActive = true;
    this.amberPos.set(x, y, z);
    this.amberVel.set(0, toHand ? 0.15 : 0.32, 0);
    if (this.amberMesh) {
      this.amberMesh.visible = true;
      this.amberMesh.position.copy(this.amberPos);
    }
    this.amberLight.visible = true;
  }

  public hideTreasure(): void {
    this.amberActive = false;
    this.amberFetchable = false;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    if (this.amberMesh) this.amberMesh.visible = false;
    this.amberLight.visible = false;
  }

  public isTreasureGrabbable(): boolean {
    return this.amberActive && !this.amberCarriedByTalons && !this.amberHeldByUser;
  }

  public hitTestTreasurePoint(worldPoint: THREE.Vector3, radius = 0.2): boolean {
    return this.isTreasureGrabbable() && worldPoint.distanceTo(this.amberPos) <= radius;
  }

  public getTreasurePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.amberPos);
  }

  public getTreasureStimulus(): TreasureStimulus | null {
    if (!this.amberActive || this.amberHeldByUser || (!this.amberFetchable && !this.amberCarriedByTalons)) {
      return null;
    }
    return {
      active: this.amberActive,
      carriedByTalons: this.amberCarriedByTalons,
      heldByUser: this.amberHeldByUser,
      x: this.amberPos.x,
      y: this.amberPos.y,
      z: this.amberPos.z,
    };
  }

  // ---- Room-Bouncing Fetch Ball ----
  public holdBall(worldPos: THREE.Vector3, dt = 0): void {
    const wasActive = this.ballActive;
    this.ballActive = true;
    this.ballFetchable = false;
    this.ballCarried = false;
    this.ballHeldByUser = true;
    this.ballHighlighted = false;
    // Smooth magnetic zip-in when grabbed from the floor!
    if (wasActive && dt > 0 && this.ballPos.distanceTo(worldPos) > 0.025) {
      this.ballPos.lerp(worldPos, 1 - Math.exp(-dt * 24));
    } else {
      this.ballPos.copy(worldPos);
    }
    this.ballVel.set(0, 0, 0);
    if (this.ballMesh) {
      this.ballMesh.visible = true;
      this.ballMesh.position.copy(this.ballPos);
    }
  }

  public isBallGrabbable(): boolean {
    return this.ballActive && !this.ballCarried && !this.ballHeldByUser;
  }

  public getBallPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.ballPos);
  }

  public hitTestBallPoint(worldPoint: THREE.Vector3, radius = 0.22): boolean {
    return this.isBallGrabbable() && worldPoint.distanceTo(this.ballPos) <= radius;
  }

  public hitTestBallRay(ray: THREE.Ray, radius = 0.18): boolean {
    if (!this.isBallGrabbable()) return false;
    this.scratchRayDiff.subVectors(this.ballPos, ray.origin);
    if (this.scratchRayDiff.dot(ray.direction) <= 0) return false;
    return ray.distanceToPoint(this.ballPos) <= radius;
  }

  public setBallHighlight(highlighted: boolean): void {
    this.ballHighlighted = highlighted && this.isBallGrabbable();
  }

  public throwBall(origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.ballActive = true;
    this.ballFetchable = true;
    this.ballCarried = false;
    this.ballHeldByUser = false;
    this.ballPos.copy(origin);
    this.ballVel.copy(velocity);
    if (this.ballVel.length() > MAX_INDOOR_THROW_SPEED) {
      this.ballVel.setLength(MAX_INDOOR_THROW_SPEED);
    }
    if (this.ballMesh) {
      this.ballMesh.visible = true;
      this.ballMesh.position.copy(this.ballPos);
    }
  }

  public setBallCarriedByDino(carried: boolean): void {
    this.ballCarried = carried;
    if (carried) {
      this.ballHeldByUser = false;
      this.ballVel.set(0, 0, 0);
    }
  }

  public dropBallAt(x: number, floorY: number, z: number): void {
    this.ballCarried = false;
    this.ballFetchable = false; // Ball rests visibly at player's feet until thrown again!
    this.ballActive = true;
    this.ballPos.set(x, floorY + 0.14, z);
    this.ballVel.set((Math.random() - 0.5) * 0.25, 0.4, (Math.random() - 0.5) * 0.25);
  }

  public hideBall(): void {
    this.ballActive = false;
    this.ballFetchable = false;
    this.ballCarried = false;
    this.ballHeldByUser = false;
    if (this.ballMesh) this.ballMesh.visible = false;
  }

  public getBallStimulus(): BallStimulus | null {
    if (!this.ballActive || this.ballHeldByUser || (!this.ballFetchable && !this.ballCarried)) return null;
    return {
      active: this.ballActive,
      carried: this.ballCarried,
      x: this.ballPos.x,
      y: this.ballPos.y,
      z: this.ballPos.z,
    };
  }

  public isBallActive(): boolean {
    return this.ballActive;
  }

  // ---- Floating Prehistoric Firefly ----
  public setFireflyActive(active: boolean, initialPos?: THREE.Vector3): void {
    this.fireflyActive = active;
    if (this.fireflyMesh) this.fireflyMesh.visible = active;
    this.fireflyLight.visible = active;
    if (active && initialPos) {
      this.fireflyPos.copy(initialPos);
      this.fireflyTarget.copy(initialPos);
    }
  }

  public setFireflyTarget(worldPos: THREE.Vector3): void {
    if (!this.fireflyActive) return;
    this.fireflyTarget.copy(worldPos);
  }

  public nudgeFireflyPlayfully(area: RoomPlayArea): void {
    if (!this.fireflyActive) return;
    // Zip cheerfully a short distance away when pounced on!
    const angle = Math.random() * Math.PI * 2;
    const nx = Math.max(
      area.centerX - area.halfWidth + 0.35,
      Math.min(area.centerX + area.halfWidth - 0.35, this.fireflyTarget.x + Math.cos(angle) * 0.7),
    );
    const nz = Math.max(
      area.centerZ - area.halfDepth + 0.35,
      Math.min(area.centerZ + area.halfDepth - 0.35, this.fireflyTarget.z + Math.sin(angle) * 0.7),
    );
    this.fireflyTarget.set(nx, area.floorY + 0.16, nz);
  }

  public isFireflyActive(): boolean {
    return this.fireflyActive;
  }

  public getFireflyStimulus(): FireflyStimulus | null {
    if (!this.fireflyActive) return null;
    return {
      active: true,
      x: this.fireflyPos.x,
      y: this.fireflyPos.y,
      z: this.fireflyPos.z,
    };
  }

  public getFireflyPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.fireflyPos);
  }

  // ---- Baby Triceratops Prehistoric Melon Bowling & Soft Blocks ----
  public holdMelon(worldPos: THREE.Vector3): void {
    this.melonActive = true;
    this.melonHeldByUser = true;
    this.melonIdleTimer = 0;
    this.melonPos.copy(worldPos);
    this.melonVel.set(0, 0, 0);
    if (this.melonMesh) {
      this.melonMesh.visible = true;
      this.melonMesh.position.copy(worldPos);
    }
  }

  public throwMelon(origin: THREE.Vector3, velocity: THREE.Vector3, area: RoomPlayArea): void {
    this.melonActive = true;
    this.melonHeldByUser = false;
    this.melonIdleTimer = 0;
    this.melonPos.copy(origin);
    this.melonVel.copy(velocity);
    const speed = this.melonVel.length();
    if (speed > 3.6) {
      this.melonVel.multiplyScalar(3.6 / speed);
    }
    if (this.melonMesh) {
      this.melonMesh.visible = true;
      this.melonMesh.position.copy(origin);
    }
    // If no standing bowling blocks exist, set up a fresh triangle ~0.95m along the throw direction!
    const hasStanding = this.bowlingBlocks.some((b) => b.active && !b.knocked);
    if (!hasStanding) {
      const hLen = Math.hypot(this.melonVel.x, this.melonVel.z);
      const dx = hLen > 0.1 ? this.melonVel.x / hLen : 0;
      const dz = hLen > 0.1 ? this.melonVel.z / hLen : -1;
      const pinCenter = clampToPlayArea(area, origin.x + dx * 1.15, origin.z + dz * 1.15);
      this.spawnBowlingBlocksAt(pinCenter.x, pinCenter.z, dx, dz, area.floorY);
    }
  }

  public spawnMelonBowlingLane(dinoPos: THREE.Vector3, forwardDir: THREE.Vector3, area: RoomPlayArea): void {
    const fLen = Math.hypot(forwardDir.x, forwardDir.z);
    const dx = fLen > 0.05 ? forwardDir.x / fLen : 0;
    const dz = fLen > 0.05 ? forwardDir.z / fLen : 1;

    const melonPt = clampToPlayArea(area, dinoPos.x + dx * 0.52, dinoPos.z + dz * 0.52);
    const pinsPt = clampToPlayArea(area, melonPt.x + dx * 0.92, melonPt.z + dz * 0.92);

    this.melonActive = true;
    this.melonHeldByUser = false;
    this.melonIdleTimer = 0;
    this.melonPos.set(melonPt.x, area.floorY + MELON_RADIUS, melonPt.z);
    this.melonVel.set(0, 0, 0);
    if (this.melonMesh) {
      this.melonMesh.visible = true;
      this.melonMesh.position.copy(this.melonPos);
      this.melonMesh.rotation.set(0, 0, 0);
    }
    this.spawnBowlingBlocksAt(pinsPt.x, pinsPt.z, dx, dz, area.floorY);
  }

  private spawnBowlingBlocksAt(cx: number, cz: number, dirX: number, dirZ: number, floorY: number): void {
    const rightX = -dirZ;
    const rightZ = dirX;
    // Neat 3-block bowling triangle (1 front pin + 2 back pins)
    const offsets: Array<[number, number]> = [
      [0, -0.09],
      [-0.105, 0.09],
      [0.105, 0.09],
    ];
    this.bowlingPendingKnocked = 0;
    this.bowlingStrikeBatchTimer = 0;
    for (let i = 0; i < this.bowlingBlocks.length; i++) {
      const slot = this.bowlingBlocks[i];
      const [ox, oz] = offsets[i];
      slot.active = true;
      slot.knocked = false;
      slot.fadeTimer = 0;
      slot.pos.set(cx + rightX * ox + dirX * oz, floorY + 0.0745, cz + rightZ * ox + dirZ * oz);
      slot.vel.set(0, 0, 0);
      slot.rotVel.set(0, 0, 0);
      slot.mesh.position.copy(slot.pos);
      slot.mesh.rotation.set(0, i * 0.4, 0);
      slot.mesh.scale.setScalar(1);
      for (let m = 0; m < slot.materials.length; m++) {
        slot.materials[m].transparent = false;
        slot.materials[m].opacity = 1;
      }
      slot.mesh.visible = true;
    }
  }

  public nudgeMelon(dirX: number, dirZ: number): void {
    if (!this.melonActive || this.melonHeldByUser) return;
    const len = Math.hypot(dirX, dirZ);
    const nx = len > 1e-4 ? dirX / len : 0;
    const nz = len > 1e-4 ? dirZ / len : 1;
    this.melonVel.set(nx * 2.15, 0.28, nz * 2.15);
    this.melonIdleTimer = 0;
  }

  public clearMelonBowling(): void {
    this.melonActive = false;
    this.melonHeldByUser = false;
    this.melonVel.set(0, 0, 0);
    if (this.melonMesh) this.melonMesh.visible = false;
    this.bowlingPendingKnocked = 0;
    this.bowlingStrikeBatchTimer = 0;
    for (const slot of this.bowlingBlocks) {
      slot.active = false;
      slot.knocked = false;
      slot.mesh.visible = false;
    }
  }

  public isMelonActive(): boolean {
    return this.melonActive;
  }

  // ---- Lv 7 Musical Rainbow Fetch Ball ----
  public setMusicalRainbowBallEnabled(enabled: boolean): void {
    if (this.ballRainbowMode === enabled) return;
    this.ballRainbowMode = enabled;
    if (!enabled) {
      if (this.ballCoreMat) {
        this.ballCoreMat.color.copy(this.ballOrigCoreColor);
        this.ballCoreMat.emissive.copy(this.ballOrigCoreEmissive);
        this.ballCoreMat.emissiveIntensity = 0.25;
      }
      if (this.ballStripeMat) {
        this.ballStripeMat.color.copy(this.ballOrigStripeColor);
        this.ballStripeMat.emissive.copy(this.ballOrigStripeEmissive);
        this.ballStripeMat.emissiveIntensity = 0.65;
      }
    }
  }

  public isMusicalRainbowBallEnabled(): boolean {
    return this.ballRainbowMode;
  }

  // ---- Lv 8 Interactive Floor Mini-Xylophone ----
  public placeXylophone(worldPos: THREE.Vector3, faceYaw: number, area: RoomPlayArea): void {
    const clamped = clampToPlayArea(area, worldPos.x, worldPos.z);
    this.xyloActive = true;
    this.xyloIdleTimer = 0;
    this.xyloPos.set(clamped.x, area.floorY + 0.002, clamped.z);
    this.xyloYaw = faceYaw;
    if (this.xyloRoot) {
      this.xyloRoot.visible = true;
      this.xyloRoot.position.copy(this.xyloPos);
      this.xyloRoot.rotation.set(0, faceYaw, 0);
    }
  }

  public clearXylophone(): void {
    this.xyloActive = false;
    this.xyloIdleTimer = 0;
    if (this.xyloRoot) {
      this.xyloRoot.visible = false;
    }
  }

  public isXylophoneActive(): boolean {
    return this.xyloActive;
  }

  public getXylophoneStimulus(): XylophoneStimulus | null {
    if (!this.xyloActive) return null;
    return {
      active: true,
      x: this.xyloPos.x,
      y: this.xyloPos.y,
      z: this.xyloPos.z,
      yaw: this.xyloYaw,
    };
  }

  public strikeXylophoneBar(barIndex: number): boolean {
    if (!this.xyloActive) return false;
    const idx = Math.max(0, Math.min(5, Math.floor(barIndex)));
    if (this.xyloBarCooldowns[idx] > 0) return false;
    this.xyloBarCooldowns[idx] = 0.14;
    this.xyloBarGlowTimers[idx] = 0.42;
    this.xyloIdleTimer = 0;
    const bar = this.xyloBars[idx];
    if (bar) {
      bar.getWorldPosition(this.scratchXyloWorld);
      this.scratchXyloWorld.y += 0.04;
    } else {
      this.scratchXyloWorld.copy(this.xyloPos);
      this.scratchXyloWorld.y += 0.06;
    }
    this.onXylophoneNote?.(idx, this.scratchXyloWorld);
    return true;
  }

  public hitTestXylophonePoint(worldPoint: THREE.Vector3): number | null {
    if (!this.xyloActive || this.xyloBars.length === 0) return null;
    let bestIdx = -1;
    let bestDist = 0.075;
    for (let i = 0; i < this.xyloBars.length; i++) {
      this.xyloBars[i].getWorldPosition(this.scratchXyloWorld);
      const d = worldPoint.distanceTo(this.scratchXyloWorld);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx >= 0 ? bestIdx : null;
  }

  public hitTestXylophoneRay(raycaster: THREE.Raycaster): number | null {
    if (!this.xyloActive || this.xyloBars.length === 0) return null;
    this.scratchXyloHits.length = 0;
    raycaster.intersectObjects(this.xyloBars, false, this.scratchXyloHits);
    if (this.scratchXyloHits.length === 0) return null;
    const idx = this.scratchXyloHits[0].object.userData?.xyloBarIndex;
    return typeof idx === 'number' ? idx : 0;
  }

  // ---- Lv 7+ Welcome-Home Gift Bringer Visual ----
  public showWelcomeGiftCarried(kind: WelcomeGiftKind, isFlying: boolean): void {
    this.welcomeGiftState = 'carried';
    this.welcomeGiftCarrierIsFlying = isFlying;
    this.welcomeGiftFloorTimer = 0;
    const colorHex =
      kind === 'meadow_blossom'
        ? 0xf472b6
        : kind === 'sky_feather'
          ? 0x67e8f9
          : kind === 'cloud_blossom'
            ? 0x7db3ff
            : 0xfde047;
    const emitHex =
      kind === 'meadow_blossom'
        ? 0xdb2777
        : kind === 'sky_feather'
          ? 0x06b6d4
          : kind === 'cloud_blossom'
            ? 0x4c82eb
            : 0xf59e0b;
    this.welcomeGiftMat.color.setHex(colorHex);
    this.welcomeGiftMat.emissive.setHex(emitHex);
    this.welcomeGiftHaloMat.color.setHex(colorHex);
    const hasSculptedGift = this.welcomeGiftMeshes.has(kind);
    if (this.welcomeGiftFallbackCore) {
      this.welcomeGiftFallbackCore.visible = !hasSculptedGift;
    }
    for (const [k, obj] of this.welcomeGiftMeshes) {
      obj.visible = k === kind;
    }
    this.welcomeGiftGroup.scale.setScalar(1);
    this.welcomeGiftGroup.visible = true;
  }

  public dropWelcomeGiftAt(x: number, y: number, z: number): void {
    this.welcomeGiftState = 'floor';
    this.welcomeGiftFloorTimer = 14.0;
    this.welcomeGiftPos.set(x, y + 0.04, z);
    this.welcomeGiftGroup.position.copy(this.welcomeGiftPos);
    this.welcomeGiftGroup.visible = true;
  }

  public isWelcomeGiftOnFloor(): boolean {
    return this.welcomeGiftState === 'floor';
  }

  public tryCollectWelcomeGiftPoint(worldPoint: THREE.Vector3, outPos?: THREE.Vector3): boolean {
    if (this.welcomeGiftState !== 'floor') return false;
    if (worldPoint.distanceTo(this.welcomeGiftPos) > 0.24) return false;
    if (outPos) outPos.copy(this.welcomeGiftPos);
    this.welcomeGiftState = 'hidden';
    this.welcomeGiftGroup.visible = false;
    return true;
  }

  // ---- Baby Brachiosaurus Long-Neck Flower Ring-Toss & Stomp Dance Ripples ----
  public holdFlowerRing(pos: THREE.Vector3): void {
    this.flowerRingId = this.nextFlowerRingId++;
    this.flowerRingActive = true;
    this.flowerRingHeld = true;
    this.flowerRingAge = 0;
    this.flowerRingPos.copy(pos);
    this.flowerRingVel.set(0, 0, 0);
    if (this.flowerRingMesh) {
      this.flowerRingMesh.visible = true;
      this.flowerRingMesh.position.copy(pos);
    }
  }

  public releaseFlowerRing(pos: THREE.Vector3, velocity: THREE.Vector3): void {
    this.flowerRingId = this.nextFlowerRingId++;
    this.flowerRingActive = true;
    this.flowerRingHeld = false;
    this.flowerRingAge = 0;
    this.flowerRingPos.copy(pos);
    this.flowerRingVel.copy(velocity);
    if (this.flowerRingVel.length() > MAX_INDOOR_THROW_SPEED) {
      this.flowerRingVel.setLength(MAX_INDOOR_THROW_SPEED);
    }
    if (this.flowerRingMesh) {
      this.flowerRingMesh.visible = true;
      this.flowerRingMesh.position.copy(pos);
    }
  }

  public tossFlowerRingToward(
    origin: THREE.Vector3,
    targetX: number,
    targetY: number,
    targetZ: number,
  ): void {
    const flightTime = 0.72;
    const vx = Math.max(-2.6, Math.min(2.6, (targetX - origin.x) / flightTime));
    const vz = Math.max(-2.6, Math.min(2.6, (targetZ - origin.z) / flightTime));
    const vy = Math.max(
      1.6,
      Math.min(3.4, (targetY - origin.y - 0.5 * FISH_GRAVITY * flightTime * flightTime) / flightTime),
    );
    this.releaseFlowerRing(origin, new THREE.Vector3(vx, vy, vz));
  }

  public clearFlowerRing(): void {
    this.flowerRingActive = false;
    this.flowerRingHeld = false;
    if (this.flowerRingMesh) this.flowerRingMesh.visible = false;
  }

  public getFlowerRingStimulus(): FlowerRingStimulus | null {
    if (!this.flowerRingActive) return null;
    return {
      id: this.flowerRingId,
      active: true,
      heldByUser: this.flowerRingHeld,
      x: this.flowerRingPos.x,
      y: this.flowerRingPos.y,
      z: this.flowerRingPos.z,
    };
  }

  public spawnStompRipple(x: number, floorY: number, z: number): void {
    const slot = this.stompRipples.find((r) => !r.active) ?? this.stompRipples[0];
    slot.active = true;
    slot.timer = 0.88;
    slot.mesh.position.set(x, floorY + 0.012, z);
    slot.mesh.scale.setScalar(0.6);
    slot.mat.opacity = 0.82;
    slot.mesh.visible = true;
  }

  public tryCollectWelcomeGiftRay(raycaster: THREE.Raycaster, outPos?: THREE.Vector3): boolean {
    if (this.welcomeGiftState !== 'floor') return false;
    this.scratchRayDiff.copy(this.welcomeGiftPos).sub(raycaster.ray.origin);
    const along = this.scratchRayDiff.dot(raycaster.ray.direction);
    if (along <= 0) return false;
    const distSq = this.scratchRayDiff.lengthSq() - along * along;
    if (distSq > 0.16 * 0.16) return false;
    if (outPos) outPos.copy(this.welcomeGiftPos);
    this.welcomeGiftState = 'hidden';
    this.welcomeGiftGroup.visible = false;
    return true;
  }

  public getMelonStimulus(): MelonStimulus | null {
    if (!this.melonActive) return null;
    let sumX = 0;
    let sumZ = 0;
    let standing = 0;
    for (const slot of this.bowlingBlocks) {
      if (slot.active && !slot.knocked) {
        sumX += slot.pos.x;
        sumZ += slot.pos.z;
        standing += 1;
      }
    }
    const speed = Math.hypot(this.melonVel.x, this.melonVel.z);
    return {
      active: true,
      heldByUser: this.melonHeldByUser,
      x: this.melonPos.x,
      y: this.melonPos.y,
      z: this.melonPos.z,
      moving: speed > 0.22,
      targetBlockX: standing > 0 ? sumX / standing : undefined,
      targetBlockZ: standing > 0 ? sumZ / standing : undefined,
    };
  }

  public update(
    dt: number,
    area: RoomPlayArea,
    dinoMouthWorld: THREE.Vector3,
    dinoTalonWorld?: THREE.Vector3,
  ): void {
    // 1. Update Treat pool physics (up to 3 simultaneous Picnic Scatter treats, floaty-arc gravity for fish!)
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      if (!slot.active) continue;
      if (slot.preferredTimer > 0) {
        slot.preferredTimer = Math.max(0, slot.preferredTimer - dt);
      }
      if (!slot.held) {
        const g = slot.type === 'fish' ? FISH_GRAVITY : GRAVITY;
        slot.vel.y += g * dt;
        slot.pos.addScaledVector(slot.vel, dt);
        const minY = area.floorY + 0.036;
        if (slot.pos.y < minY) {
          slot.pos.y = minY;
          if (Math.abs(slot.vel.y) > 0.35) {
            slot.vel.y = -slot.vel.y * 0.42;
            slot.vel.x *= 0.72;
            slot.vel.z *= 0.72;
          } else {
            slot.vel.set(0, 0, 0);
            slot.airborne = false;
          }
        }
        if (slot.pos.y <= minY + 0.04 && Math.abs(slot.vel.y) <= 0.25) {
          slot.airborne = false;
        }
        this.bounceAgainstRoomWalls(slot.pos, slot.vel, area, 0.036, 0.5, false, dt);

        if (slot.type === 'fish' && slot.airborne) {
          slot.fishTrailTimer += dt;
          if (slot.fishTrailTimer >= 0.065) {
            slot.fishTrailTimer = 0;
            this.onFishTrail?.(slot.pos);
          }
        }
      }
      slot.group.position.copy(slot.pos);
      if (slot.type === 'fish' && slot.airborne) {
        slot.group.rotation.y += dt * 4.5;
        slot.group.rotation.x += dt * 3.8;
      } else {
        slot.group.rotation.x *= Math.exp(-dt * 10);
        slot.group.rotation.y += dt * 1.8;
      }
    }

    // 2. Update Fetch Ball physics (or lock to socket_mouth while carried!)
    if (this.ballActive && this.ballMesh) {
      if (this.ballCarried) {
        this.ballPos.copy(dinoMouthWorld);
        this.ballMesh.position.copy(this.ballPos);
      } else if (!this.ballHeldByUser) {
        this.ballVel.y += GRAVITY * dt;
        this.ballPos.addScaledVector(this.ballVel, dt);

        // Floor bounce
        const minY = area.floorY + this.ballRadius;
        if (this.ballPos.y < minY) {
          this.ballPos.y = minY;
          const impact = Math.abs(this.ballVel.y);
          if (impact > 0.45) {
            this.ballVel.y = impact * 0.68;
            this.ballVel.x *= 0.88;
            this.ballVel.z *= 0.88;
            this.emitBallBounce(Math.min(1, impact / 3.5));
          } else {
            this.ballVel.y = 0;
            const rollDrag = Math.exp(-dt * 2.2);
            this.ballVel.x *= rollDrag;
            this.ballVel.z *= rollDrag;
            if (Math.hypot(this.ballVel.x, this.ballVel.z) < 0.035) {
              this.ballVel.x = 0;
              this.ballVel.z = 0;
            }
          }
        }

        // Wall & obstacle bounce!
        this.bounceAgainstRoomWalls(this.ballPos, this.ballVel, area, this.ballRadius, 0.76, true, dt);

        // Visual spin proportional to horizontal velocity
        this.ballMesh.rotation.x += this.ballVel.z * dt * 14;
        this.ballMesh.rotation.z -= this.ballVel.x * dt * 14;
        this.ballMesh.position.copy(this.ballPos);
      }

      // Subtle inviting scale pop when user's hand or ray targets the floor ball!
      const targetMul = this.ballHighlighted ? 1.15 : 1.0;
      this.scratchScale.copy(this.ballBaseScale).multiplyScalar(targetMul);
      this.ballMesh.scale.lerp(this.scratchScale, 1 - Math.exp(-dt * 14));

      // Lv 7 Musical Rainbow Fetch Ball shimmering color cycle!
      if (this.ballRainbowMode && this.ballCoreMat) {
        this.ballRainbowHue = (this.ballRainbowHue + dt * 0.24) % 1.0;
        this.scratchRainbowColor.setHSL(this.ballRainbowHue, 0.86, 0.56);
        this.ballCoreMat.color.copy(this.scratchRainbowColor);
        this.ballCoreMat.emissive.copy(this.scratchRainbowColor);
        this.ballCoreMat.emissiveIntensity = 0.48;
        if (this.ballStripeMat) {
          this.scratchRainbowColor.setHSL((this.ballRainbowHue + 0.5) % 1.0, 0.92, 0.66);
          this.ballStripeMat.color.copy(this.scratchRainbowColor);
          this.ballStripeMat.emissive.copy(this.scratchRainbowColor);
          this.ballStripeMat.emissiveIntensity = 0.85;
        }
      }
    }

    // 3. Update Floating Firefly
    if (this.fireflyActive && this.fireflyMesh) {
      this.fireflyClock += dt;
      const follow = 1 - Math.exp(-dt * 6.5);
      this.fireflyPos.lerp(this.fireflyTarget, follow);
      const bobY = Math.sin(this.fireflyClock * 5.2) * 0.022;
      const swayX = Math.cos(this.fireflyClock * 3.8) * 0.016;
      this.fireflyMesh.position.set(this.fireflyPos.x + swayX, this.fireflyPos.y + bobY, this.fireflyPos.z);
      this.fireflyMesh.rotation.y += dt * 2.4;
      // Keep rhythmic roll strictly <= 1.2 Hz (well below 3–60 Hz photosensitive hazard band)
      this.fireflyMesh.rotation.z = Math.sin(this.fireflyClock * 6.2) * 0.1;
      // Independent sculpted fairy-wing flutter (calm <= 1.35 Hz oscillation!)
      if (this.fireflyWingL && this.fireflyWingR) {
        const wingAngle = Math.sin(this.fireflyClock * 8.4) * 0.42;
        this.fireflyWingL.rotation.z = wingAngle;
        this.fireflyWingR.rotation.z = -wingAngle;
      }
      this.fireflyLight.position.copy(this.fireflyMesh.position);

      this.trailTimer += dt;
      if (this.trailTimer >= 0.09) {
        this.trailTimer = 0;
        this.onFireflyTrail?.(this.fireflyMesh.position);
      }
    }

    // 4. Update Swirling Thermal Updraft Column
    if (this.thermalActive) {
      this.thermalTimer -= dt;
      this.thermalClock += dt;
      if (this.thermalTimer <= 0) {
        this.clearThermal();
      } else {
        const lifeFade = Math.min(1, this.thermalTimer / 1.1) * Math.min(1, this.thermalClock / 0.35);
        const spanH = Math.max(0.6, this.thermalTopY - this.thermalBaseY);
        for (let i = 0; i < this.thermalRings.length; i++) {
          const ring = this.thermalRings[i];
          const phase = (this.thermalClock * 0.55 + i / this.thermalRings.length) % 1;
          ring.position.y = 0.08 + phase * spanH;
          const radialPulse = 0.72 + phase * 0.42 + Math.sin(this.thermalClock * 3.4 + i) * 0.05;
          ring.scale.set(radialPulse, 1, radialPulse);
          ring.rotation.y = this.thermalClock * 2.4 + i * 1.1;
          ring.rotation.z = Math.sin(this.thermalClock * 2.1 + i) * 0.08;
          const edgeFade = Math.sin(phase * Math.PI);
          (ring.material as THREE.MeshBasicMaterial).opacity = 0.38 * edgeFade * lifeFade;
        }
        this.thermalMoteTimer += dt;
        if (this.thermalMoteTimer >= 0.14) {
          this.thermalMoteTimer = 0;
          const ang = this.thermalClock * 3.2;
          const r = this.thermalRadius * (0.45 + Math.random() * 0.55);
          this.scratchThermalPos.set(
            this.thermalX + Math.cos(ang) * r,
            this.thermalBaseY + Math.random() * (spanH * 0.75),
            this.thermalZ + Math.sin(ang) * r,
          );
          this.onThermalMote?.(this.scratchThermalPos);
        }
      }
    }

    // 5. Update Floating Sky Hoops (gentle hover bob + pass-burst shrink fade)
    this.hoopClock += dt;
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      if (!s.active) continue;
      if (s.passed) {
        s.passFade += dt;
        const t = Math.min(1, s.passFade / 0.55);
        const popScale = 1 + Math.sin(t * Math.PI) * 0.24 - t * 0.95;
        s.group.scale.setScalar(Math.max(0.01, popScale));
        (s.outerRing.material as THREE.MeshStandardMaterial).opacity = Math.max(0, (1 - t) * 0.95);
        (s.innerRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.7);
        if (t >= 1) {
          s.active = false;
          s.group.visible = false;
        }
      } else {
        s.group.position.y = s.y + Math.sin(this.hoopClock * 2.4 + i * 1.3) * 0.024;
        s.innerRing.rotation.z = this.hoopClock * 2.2 + i;
      }
    }

    // 6. Update Glinting Amber Treasure Stone (talon-carried or bouncing in the room!)
    if (this.amberActive && this.amberMesh) {
      if (this.amberCarriedByTalons && dinoTalonWorld) {
        this.amberPos.copy(dinoTalonWorld);
        this.amberMesh.position.copy(this.amberPos);
        this.amberMesh.rotation.y += dt * 3.8;
      } else if (!this.amberHeldByUser) {
        this.amberVel.y += GRAVITY * dt;
        this.amberPos.addScaledVector(this.amberVel, dt);
        const minY = area.floorY + 0.036;
        if (this.amberPos.y < minY) {
          this.amberPos.y = minY;
          const impact = Math.abs(this.amberVel.y);
          if (impact > 0.35) {
            this.amberVel.y = impact * 0.45;
            this.amberVel.x *= 0.72;
            this.amberVel.z *= 0.72;
          } else {
            this.amberVel.set(0, 0, 0);
          }
        }
        this.bounceAgainstRoomWalls(this.amberPos, this.amberVel, area, 0.038, 0.55, false, dt);
        this.amberMesh.position.copy(this.amberPos);
        this.amberMesh.rotation.y += dt * 2.1;
      }
      this.amberLight.position.copy(this.amberPos);
      this.amberGlintTimer += dt;
      if (this.amberGlintTimer >= 0.42) {
        this.amberGlintTimer = 0;
        this.onAmberGlint?.(this.amberPos);
      }
    }

    // 7. Update Baby Triceratops Prehistoric Bowling Melon & Soft Blocks!
    if (this.melonActive && this.melonMesh && !this.melonHeldByUser) {
      this.melonVel.y += GRAVITY * dt;
      this.melonPos.addScaledVector(this.melonVel, dt);
      const minY = area.floorY + MELON_RADIUS;
      if (this.melonPos.y < minY) {
        this.melonPos.y = minY;
        const impact = Math.abs(this.melonVel.y);
        if (impact > 0.35) {
          this.melonVel.y = impact * 0.35;
          this.onBallBounce?.(Math.min(0.8, impact / 3.5));
        } else {
          this.melonVel.y = 0;
        }
        // Cozy floor rolling friction
        const rollDrag = Math.exp(-dt * 1.45);
        this.melonVel.x *= rollDrag;
        this.melonVel.z *= rollDrag;
        if (Math.hypot(this.melonVel.x, this.melonVel.z) < 0.04) {
          this.melonVel.x = 0;
          this.melonVel.z = 0;
        }
      }
      this.bounceAgainstRoomWalls(this.melonPos, this.melonVel, area, MELON_RADIUS, 0.58, true, dt);
      this.melonMesh.position.copy(this.melonPos);
      // Roll visibly around horizontal axes perpendicular to velocity!
      this.melonMesh.rotation.x += (this.melonVel.z * dt) / MELON_RADIUS;
      this.melonMesh.rotation.z -= (this.melonVel.x * dt) / MELON_RADIUS;

      // Collide rolling melon with standing Soft Bowling Blocks
      const melonSpeed = Math.hypot(this.melonVel.x, this.melonVel.z);
      if (melonSpeed > 0.18) {
        for (const block of this.bowlingBlocks) {
          if (!block.active || block.knocked) continue;
          const dx = block.pos.x - this.melonPos.x;
          const dz = block.pos.z - this.melonPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < MELON_RADIUS + 0.068) {
            block.knocked = true;
            block.fadeTimer = 0;
            const invD = 1 / Math.max(0.02, dist);
            const pushSpeed = Math.max(1.1, melonSpeed * 0.95);
            block.vel.set(
              (dx * invD + this.melonVel.x * 0.25) * pushSpeed,
              0.95 + Math.random() * 0.45,
              (dz * invD + this.melonVel.z * 0.25) * pushSpeed,
            );
            block.rotVel.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9);
            this.bowlingPendingKnocked += 1;
            this.bowlingStrikeBatchTimer = 0.22;
            this.scratchBlockHitPos.copy(block.pos);
          }
        }
      }

      // Gently auto-despawn resting melon if all blocks were cleared for > 5s
      const anyStanding = this.bowlingBlocks.some((b) => b.active && !b.knocked);
      if (!anyStanding && melonSpeed < 0.06) {
        this.melonIdleTimer += dt;
        if (this.melonIdleTimer > 5.0) {
          this.clearMelonBowling();
        }
      } else {
        this.melonIdleTimer = 0;
      }
    }

    if (this.bowlingStrikeBatchTimer > 0) {
      this.bowlingStrikeBatchTimer -= dt;
      if (this.bowlingStrikeBatchTimer <= 0 && this.bowlingPendingKnocked > 0) {
        const count = this.bowlingPendingKnocked;
        this.bowlingPendingKnocked = 0;
        this.onMelonBlockStrike?.(count, this.scratchBlockHitPos);
      }
    }

    for (const block of this.bowlingBlocks) {
      if (!block.active || !block.knocked) continue;
      block.fadeTimer += dt;
      block.vel.y += GRAVITY * dt;
      block.pos.addScaledVector(block.vel, dt);
      const minBlockY = area.floorY + 0.04;
      if (block.pos.y < minBlockY) {
        block.pos.y = minBlockY;
        block.vel.y = Math.abs(block.vel.y) > 0.35 ? Math.abs(block.vel.y) * 0.35 : 0;
        block.vel.x *= Math.exp(-dt * 4.0);
        block.vel.z *= Math.exp(-dt * 4.0);
        block.rotVel.multiplyScalar(Math.exp(-dt * 4.5));
      }
      block.mesh.position.copy(block.pos);
      block.mesh.rotation.x += block.rotVel.x * dt;
      block.mesh.rotation.y += block.rotVel.y * dt;
      block.mesh.rotation.z += block.rotVel.z * dt;
      if (block.fadeTimer > 2.6) {
        const fade = Math.max(0, 1 - (block.fadeTimer - 2.6) / 0.8);
        for (let m = 0; m < block.materials.length; m++) {
          block.materials[m].transparent = true;
          block.materials[m].opacity = fade;
        }
        if (fade <= 0.01) {
          block.active = false;
          block.mesh.visible = false;
        }
      }
    }

    // 8. Update Lv 8 Interactive Floor Mini-Xylophone bar bounce & glow
    if (this.xyloActive && this.xyloRoot) {
      this.xyloIdleTimer += dt;
      for (let i = 0; i < this.xyloBars.length; i++) {
        if (this.xyloBarCooldowns[i] > 0) {
          this.xyloBarCooldowns[i] = Math.max(0, this.xyloBarCooldowns[i] - dt);
        }
        const bar = this.xyloBars[i];
        const mat = this.xyloBarMats[i];
        if (this.xyloBarGlowTimers[i] > 0) {
          this.xyloBarGlowTimers[i] = Math.max(0, this.xyloBarGlowTimers[i] - dt);
          const u = this.xyloBarGlowTimers[i] / 0.42;
          const bounce = Math.sin(u * Math.PI * 2) * 0.008 * u;
          bar.position.y = this.xyloBarBaseY[i] + bounce;
          bar.scale.setScalar(1 + Math.sin(u * Math.PI) * 0.12);
          if (mat) mat.emissiveIntensity = 0.16 + u * 1.15;
        } else {
          bar.position.y = this.xyloBarBaseY[i];
          bar.scale.setScalar(1);
          if (mat) mat.emissiveIntensity = 0.16;
        }
      }
      if (this.xyloIdleTimer > 45) {
        this.clearXylophone();
      }
    }

    // 9. Update Lv 7+ Welcome-Home Gift Bringer visual
    if (this.welcomeGiftState !== 'hidden') {
      this.welcomeGiftClock += dt;
      if (this.welcomeGiftState === 'carried') {
        const anchor = this.welcomeGiftCarrierIsFlying && dinoTalonWorld ? dinoTalonWorld : dinoMouthWorld;
        this.welcomeGiftPos.copy(anchor);
        this.welcomeGiftGroup.position.copy(this.welcomeGiftPos);
        this.welcomeGiftGroup.rotation.y = this.welcomeGiftClock * 3.2;
      } else {
        this.welcomeGiftFloorTimer -= dt;
        this.welcomeGiftGroup.position.set(
          this.welcomeGiftPos.x,
          this.welcomeGiftPos.y + Math.sin(this.welcomeGiftClock * 3.4) * 0.014,
          this.welcomeGiftPos.z,
        );
        this.welcomeGiftGroup.rotation.y = this.welcomeGiftClock * 2.2;
        if (this.welcomeGiftFloorTimer <= 1.2) {
          const s = Math.max(0.01, this.welcomeGiftFloorTimer / 1.2);
          this.welcomeGiftGroup.scale.setScalar(s);
        }
        if (this.welcomeGiftFloorTimer <= 0) {
          this.welcomeGiftState = 'hidden';
          this.welcomeGiftGroup.visible = false;
        }
      }
    }

    // 10. Update Baby Brachiosaurus Flower Ring-Toss flight & spin
    if (this.flowerRingActive && this.flowerRingMesh) {
      if (!this.flowerRingHeld) {
        this.flowerRingAge += dt;
        this.flowerRingVel.y += FISH_GRAVITY * dt;
        this.flowerRingPos.addScaledVector(this.flowerRingVel, dt);
        const floorStopY = area.floorY + 0.025;
        if (this.flowerRingPos.y <= floorStopY) {
          this.flowerRingPos.y = floorStopY;
          this.flowerRingVel.y = Math.abs(this.flowerRingVel.y) * 0.28;
          this.flowerRingVel.x *= 0.68;
          this.flowerRingVel.z *= 0.68;
          if (Math.abs(this.flowerRingVel.y) < 0.14) this.flowerRingVel.y = 0;
        }
        this.bounceAgainstRoomWalls(this.flowerRingPos, this.flowerRingVel, area, 0.075, 0.55, false, dt);
        this.flowerRingMesh.rotation.y += dt * 4.2;
        if (this.flowerRingAge > 11.0) {
          this.clearFlowerRing();
        }
      }
      this.flowerRingMesh.position.copy(this.flowerRingPos);
    }

    // 11. Update Baby Brachiosaurus Stomp Dance pastel starlight floor ripples
    for (let i = 0; i < this.stompRipples.length; i++) {
      const r = this.stompRipples[i];
      if (!r.active) continue;
      r.timer -= dt;
      if (r.timer <= 0) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const u = 1 - r.timer / 0.88;
      r.mesh.scale.setScalar(0.6 + u * 5.2);
      r.mat.opacity = (1 - u) * 0.78;
    }
  }

  private emitBallBounce(intensity: number): void {
    if (this.ballRainbowMode) {
      const note = this.ballBounceNoteIdx++;
      this.ballRainbowHue = (this.ballRainbowHue + 0.14) % 1.0;
      this.onBallBounce?.(intensity, note, this.ballPos);
    } else {
      this.onBallBounce?.(intensity, undefined, this.ballPos);
    }
  }

  private bounceAgainstRoomWalls(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    area: RoomPlayArea,
    radius: number,
    restitution: number,
    emitSound: boolean,
    dt: number,
  ): void {
    const res = resolveToyRoomCollision(pos, vel, area, radius, restitution, dt, this.scratchBounce);
    if (res.bounced && emitSound && res.impactSpeed > 0.4) {
      this.emitBallBounce(Math.min(1, res.impactSpeed / 3.5));
    }
  }
}
