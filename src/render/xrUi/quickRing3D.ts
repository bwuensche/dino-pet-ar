import * as THREE from 'three';
import { createGpuDisposalRegistry, disposeObject3DTree } from '../scene/gltfLoaders.ts';
import type { SharedPrototypeRegistry, ToyIconKind } from '../scene/sharedPrototypeRegistry.ts';
import { BubbleRenderer } from '../toys/bubbleRenderer.ts';
import { SPECIES_UI_THEME, type QuickRingAction } from '../../core/hud/kidMenu.ts';
import type { SpeciesId } from '../../core/domain/species.ts';

export type { QuickRingAction };

export function friendActionToSpeciesId(action: QuickRingAction): SpeciesId | null {
  if (action === 'friend_rex') return 'rex_baby';
  if (action === 'friend_ptero') return 'ptero_mini';
  if (action === 'friend_trike') return 'trike_baby';
  if (action === 'friend_brachio') return 'brachio_baby';
  return null;
}

interface RingSlot {
  kind: QuickRingAction;
  group: THREE.Group;
  halo: THREE.Mesh;
  icon: THREE.Object3D;
  baseLocalPos: THREE.Vector3;
}

const SLOT_ORDER: QuickRingAction[] = [
  'berry',
  'biscuit',
  'pepper',
  'ball',
  'firefly',
  'trick',
  'wearable',
  'species',
];
const RING_RADIUS = 0.125;
const HIT_CAPTURE_RADIUS = 0.046;

/**
 * Palm-Up 3D Quick Ring for Meta Quest 3 AR (zero reading needed!).
 * Floats ~11cm above the user's upturned palm (or left controller) with 8 glowing
 * miniature 3D icons: Berry, Biscuit (swaps to Silvery Fish for Mini Pterodactyl!),
 * Spicy Pepper, Fetch Ball, Firefly, Tricks Star, Wearables Crown, and Species Switch!
 */
export class QuickRing3D {
  public readonly root = new THREE.Group();
  private readonly slots: RingSlot[] = [];
  private readonly scratchWorld = new THREE.Vector3();
  private readonly berryIcon: THREE.Object3D;
  private readonly picnicIcon: THREE.Group;
  private readonly biscuitIcon: THREE.Object3D;
  private readonly fishIcon: THREE.Object3D;
  private readonly fernIcon: THREE.Object3D;
  private readonly leafBranchIcon: THREE.Object3D;
  private readonly flowerRingIcon: THREE.Object3D;
  private readonly stompDanceIcon: THREE.Object3D;
  private readonly pepperIcon: THREE.Object3D;
  private readonly hoopIcon: THREE.Object3D;
  private readonly ballIcon: THREE.Object3D;
  private readonly tugRopeIcon: THREE.Object3D;
  private readonly amberIcon: THREE.Object3D;
  private readonly melonIcon: THREE.Object3D;
  private readonly snowballIcon: THREE.Object3D;
  private readonly snowballSlot: RingSlot;
  private readonly xylophoneIcon: THREE.Object3D;
  private readonly xylophoneSlot: RingSlot;
  private readonly bonusBallSlot: RingSlot;
  private readonly bonusPepperSlot: RingSlot;
  private readonly bonusTambourineSlot: RingSlot;
  private readonly bonusToyBasketSlot: RingSlot;
  private readonly friendSlots = new Map<SpeciesId, RingSlot>();
  private winterActive = false;
  private xylophoneUnlocked = false;
  private openAmount = 0;
  private isOpenTarget = false;
  private clock = 0;
  private hoveredKind: QuickRingAction | null = null;
  private dwellKind: QuickRingAction | null = null;
  private dwellProgress01 = 0;
  private activeToolKind: QuickRingAction | null = null;
  private desireBeaconKind: QuickRingAction | null = null;
  private unlockBeaconKind: QuickRingAction | null = null;
  private unlockBeaconTimer = 0;
  private readonly instDummy = new THREE.Object3D();
  private readonly instColor = new THREE.Color();
  private readonly bondHubBeadCount = 12;
  private bondHubMesh!: THREE.InstancedMesh;
  private lastBondHubKey = '';
  private readonly prototypes: SharedPrototypeRegistry;
  private ringMat: THREE.MeshBasicMaterial | null = null;
  private speciesOrbitMat: THREE.MeshBasicMaterial | null = null;
  private readonly ownedObjects: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene, prototypes: SharedPrototypeRegistry) {
    this.prototypes = prototypes;
    this.root.name = 'palm_quick_ring_3d';
    this.root.visible = false;

    this.berryIcon = prototypes.cloneToyIcon('berry');
    this.berryIcon.scale.setScalar(0.64);
    // Playdate Picnic Trio icon (Berry + Fish + Fern clustered neatly for Quest 3 Slot 0!)
    this.picnicIcon = new THREE.Group();
    const pBerry = prototypes.cloneToyIcon('berry');
    pBerry.scale.setScalar(0.42);
    pBerry.position.set(-0.011, -0.002, 0.006);
    const pFish = prototypes.cloneToyIcon('fish');
    pFish.scale.setScalar(0.38);
    pFish.position.set(0.011, 0.004, -0.004);
    pFish.rotation.y = 0.6;
    const pFern = prototypes.cloneToyIcon('fern');
    pFern.scale.setScalar(0.38);
    pFern.position.set(0, -0.003, -0.01);
    this.picnicIcon.add(pBerry, pFish, pFern);

    this.biscuitIcon = prototypes.cloneToyIcon('biscuit');
    this.biscuitIcon.scale.setScalar(0.64);
    this.fishIcon = prototypes.cloneToyIcon('fish');
    this.fishIcon.scale.setScalar(0.58);
    this.fernIcon = prototypes.cloneToyIcon('fern');
    this.fernIcon.scale.setScalar(0.56);
    this.leafBranchIcon = prototypes.cloneToyIcon('leaf_branch');
    this.leafBranchIcon.scale.setScalar(0.54);
    this.flowerRingIcon = prototypes.cloneToyIcon('flower_ring');
    this.flowerRingIcon.scale.setScalar(0.32);
    this.tugRopeIcon = prototypes.cloneToyIcon('tug_rope');
    this.tugRopeIcon.scale.setScalar(0.24);
    this.tugRopeIcon.rotation.z = 0.32;
    const stompGroup = new THREE.Group();
    const stompOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.019, 0.0036, 8, 24),
      new THREE.MeshStandardMaterial({
        color: 0x7db3ff,
        emissive: 0x67e8f9,
        emissiveIntensity: 0.48,
        roughness: 0.25,
      }),
    );
    stompOuter.rotation.x = Math.PI * 0.5;
    const stompInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.011, 0.0028, 8, 20),
      new THREE.MeshStandardMaterial({
        color: 0xfde68a,
        emissive: 0xa78bfa,
        emissiveIntensity: 0.5,
        roughness: 0.25,
      }),
    );
    stompInner.rotation.x = Math.PI * 0.5;
    stompInner.position.y = 0.005;
    const stompGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.0065, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfff3b0,
        emissive: 0xf472b6,
        emissiveIntensity: 0.45,
        roughness: 0.2,
      }),
    );
    stompGem.position.y = 0.011;
    stompGroup.add(stompOuter, stompInner, stompGem);
    this.stompDanceIcon = stompGroup;
    this.ownedObjects.push(this.stompDanceIcon);
    this.pepperIcon = prototypes.cloneToyIcon('pepper');
    this.pepperIcon.scale.setScalar(0.64);
    this.hoopIcon = new THREE.Mesh(
      new THREE.TorusGeometry(0.019, 0.004, 8, 24),
      new THREE.MeshStandardMaterial({
        color: 0xe6b450,
        emissive: 0x7ef2e4,
        emissiveIntensity: 0.35,
        roughness: 0.25,
      }),
    );
    this.ownedObjects.push(this.hoopIcon);
    this.ballIcon = prototypes.cloneToyIcon('ball');
    this.ballIcon.scale.setScalar(0.46);
    this.amberIcon = prototypes.cloneToyIcon('amber');
    this.amberIcon.scale.setScalar(0.62);
    this.melonIcon = prototypes.cloneToyIcon('melon');
    this.melonIcon.scale.setScalar(0.36);
    this.snowballIcon = prototypes.cloneToyIcon('snowball');
    this.snowballIcon.scale.setScalar(0.5);
    this.xylophoneIcon = prototypes.cloneToyIcon('xylophone');
    this.xylophoneIcon.scale.setScalar(0.18);

    const ringGeo = new THREE.TorusGeometry(RING_RADIUS, 0.0035, 10, 44);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: SPECIES_UI_THEME.rex_baby.ringHex3D,
      transparent: true,
      opacity: 0.68,
    });
    this.ringMat = ringMat;
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this.ownedObjects.push(ringMesh);
    this.root.add(ringMesh);

    // Diegetic inner Bond progress ring (12 glowing beads in 1 InstancedMesh draw call!)
    const hubGeo = new THREE.SphereGeometry(0.0042, 7, 6);
    const hubMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
    });
    const hubRadius = 0.044;
    this.bondHubMesh = new THREE.InstancedMesh(hubGeo, hubMat, this.bondHubBeadCount);
    for (let i = 0; i < this.bondHubBeadCount; i++) {
      const ang = (i / this.bondHubBeadCount) * Math.PI * 2 - Math.PI * 0.5;
      this.instDummy.position.set(Math.cos(ang) * hubRadius, 0.006, Math.sin(ang) * hubRadius);
      this.instDummy.rotation.set(0, 0, 0);
      this.instDummy.scale.setScalar(0.75);
      this.instDummy.updateMatrix();
      this.bondHubMesh.setMatrixAt(i, this.instDummy.matrix);
      this.bondHubMesh.setColorAt(i, this.instColor.setHex(0x3b5c58));
    }
    this.bondHubMesh.instanceMatrix.needsUpdate = true;
    if (this.bondHubMesh.instanceColor) this.bondHubMesh.instanceColor.needsUpdate = true;
    this.root.add(this.bondHubMesh);

    const haloGeo = new THREE.SphereGeometry(0.028, 12, 10);

    SLOT_ORDER.forEach((kind, idx) => {
      const angle = (idx / SLOT_ORDER.length) * Math.PI * 2 - Math.PI * 0.5;
      const lx = Math.cos(angle) * RING_RADIUS;
      const lz = Math.sin(angle) * RING_RADIUS;

      const slotGroup = new THREE.Group();
      slotGroup.position.set(lx, 0.012, lz);

      const haloColor =
        kind === 'pepper'
          ? 0xff7043
          : kind === 'firefly' || kind === 'trick'
            ? 0xffe478
            : kind === 'wearable'
              ? 0xf4a261
              : kind === 'species'
                ? 0xc99654
                : 0x7be6da;

      const haloMat = new THREE.MeshBasicMaterial({
        color: haloColor,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      slotGroup.add(halo);

      let icon: THREE.Object3D;
      if (kind === 'berry') {
        icon = this.berryIcon;
      } else if (kind === 'picnic') {
        icon = this.picnicIcon;
      } else if (kind === 'biscuit') {
        icon = this.biscuitIcon;
      } else if (kind === 'pepper') {
        icon = this.pepperIcon;
      } else if (kind === 'ball') {
        icon = this.ballIcon;
      } else if (kind === 'trick') {
        // Charming 5-point golden 3D star (far more recognizable for kids than a generic octahedron!)
        const starShape = new THREE.Shape();
        for (let p = 0; p < 10; p++) {
          const r = p % 2 === 0 ? 0.023 : 0.0105;
          const a = (p / 10) * Math.PI * 2 - Math.PI * 0.5;
          const sx = Math.cos(a) * r;
          const sy = Math.sin(a) * r;
          if (p === 0) starShape.moveTo(sx, sy);
          else starShape.lineTo(sx, sy);
        }
        starShape.closePath();
        const starGeo = new THREE.ExtrudeGeometry(starShape, {
          depth: 0.007,
          bevelEnabled: true,
          bevelThickness: 0.0022,
          bevelSize: 0.0018,
          bevelSegments: 2,
        });
        starGeo.center();
        icon = new THREE.Mesh(
          starGeo,
          new THREE.MeshStandardMaterial({
            color: 0xffe054,
            emissive: 0xd99b1e,
            emissiveIntensity: 0.45,
            roughness: 0.22,
          }),
        );
        this.ownedObjects.push(icon);
      } else if (kind === 'species') {
        const switcher = new THREE.Group();
        const eggGeo = new THREE.SphereGeometry(0.0096, 12, 10);
        eggGeo.scale(0.85, 1.2, 0.85);
        const rexEgg = new THREE.Mesh(
          eggGeo,
          new THREE.MeshStandardMaterial({ color: 0x45b7aa, roughness: 0.35 }),
        );
        rexEgg.position.set(-0.01, -0.002, 0.007);
        const pteroEgg = new THREE.Mesh(
          eggGeo,
          new THREE.MeshStandardMaterial({ color: 0xc98b44, roughness: 0.38 }),
        );
        pteroEgg.position.set(0.01, -0.002, 0.007);
        const trikeEgg = new THREE.Mesh(
          eggGeo,
          new THREE.MeshStandardMaterial({ color: 0xd96e46, roughness: 0.36 }),
        );
        trikeEgg.position.set(-0.009, 0.007, -0.008);
        const brachioEgg = new THREE.Mesh(
          eggGeo,
          new THREE.MeshStandardMaterial({ color: 0x68a3f5, roughness: 0.35 }),
        );
        brachioEgg.position.set(0.009, 0.007, -0.008);
        const swapOrbitMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.72,
        });
        this.speciesOrbitMat = swapOrbitMat;
        const swapOrbit = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0018, 6, 24), swapOrbitMat);
        swapOrbit.rotation.x = Math.PI * 0.35;
        switcher.add(rexEgg, pteroEgg, trikeEgg, brachioEgg, swapOrbit);
        icon = switcher;
        this.ownedObjects.push(icon);
      } else if (kind === 'wearable') {
        const crown = prototypes.cloneWearableIcon('golden_crown');
        if (crown) {
          icon = crown;
        } else {
          icon = new THREE.Mesh(
            new THREE.ConeGeometry(0.02, 0.028, 8),
            new THREE.MeshStandardMaterial({ color: 0xf7c948, roughness: 0.3 }),
          );
          this.ownedObjects.push(icon);
        }
        icon.scale.setScalar(0.65);
      } else if (kind === 'hoop') {
        icon = this.hoopIcon;
      } else if (kind === 'stomp_dance') {
        icon = this.stompDanceIcon;
      } else if (kind === 'bubbles') {
        icon = BubbleRenderer.createQuickRingBubbleClusterIcon();
        this.ownedObjects.push(icon);
      } else {
        icon = prototypes.cloneToyIcon(kind as ToyIconKind);
        icon.scale.setScalar(0.64);
      }
      slotGroup.add(icon);

      this.root.add(slotGroup);
      this.slots.push({
        kind,
        group: slotGroup,
        halo,
        icon,
        baseLocalPos: new THREE.Vector3(lx, 0.012, lz),
      });
    });

    // Seasonal Winter Slot: Fluffy Snowball (inserted into the outer ring ONLY during Winter Season!)
    const snowGroup = new THREE.Group();
    snowGroup.visible = false;
    const snowHalo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        color: 0xbfe7ff,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    snowGroup.add(snowHalo, this.snowballIcon);
    this.root.add(snowGroup);
    this.snowballSlot = {
      kind: 'snowball',
      group: snowGroup,
      halo: snowHalo,
      icon: this.snowballIcon,
      baseLocalPos: new THREE.Vector3(0, 0.012, 0),
    };
    this.slots.push(this.snowballSlot);

    // Lv 8 Unlock Slot: Rainbow Floor Mini-Xylophone (inserted into outer ring once Lv 8 is unlocked!)
    const xyloGroup = new THREE.Group();
    xyloGroup.visible = false;
    const xyloHalo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    xyloGroup.add(xyloHalo, this.xylophoneIcon);
    this.root.add(xyloGroup);
    this.xylophoneSlot = {
      kind: 'xylophone',
      group: xyloGroup,
      halo: xyloHalo,
      icon: this.xylophoneIcon,
      baseLocalPos: new THREE.Vector3(0, 0.012, 0),
    };
    this.slots.push(this.xylophoneSlot);

    // Outer Bonus Slot (Left Wing): Fetch Ball / Lv 7 Rainbow Ball for non-Rex species (keeps 8 core clock angles locked!)
    const bonusBallGroup = new THREE.Group();
    bonusBallGroup.visible = false;
    const bonusBallHalo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        color: 0x7be6da,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      }),
    );
    const bonusBallIcon = prototypes.cloneToyIcon('ball');
    bonusBallIcon.scale.setScalar(0.56);
    bonusBallGroup.add(bonusBallHalo, bonusBallIcon);
    this.root.add(bonusBallGroup);
    this.bonusBallSlot = {
      kind: 'ball',
      group: bonusBallGroup,
      halo: bonusBallHalo,
      icon: bonusBallIcon,
      baseLocalPos: new THREE.Vector3(-0.165, 0.064, -0.042),
    };
    this.slots.push(this.bonusBallSlot);

    // Outer Bonus Slot (Right Wing): Spicy Volcano Pepper for Ptero & Brachio (keeps 8 core clock angles locked!)
    const bonusPepperGroup = new THREE.Group();
    bonusPepperGroup.visible = false;
    const bonusPepperHalo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff7043,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      }),
    );
    const bonusPepperIcon = prototypes.cloneToyIcon('pepper');
    bonusPepperIcon.scale.setScalar(0.58);
    bonusPepperGroup.add(bonusPepperHalo, bonusPepperIcon);
    this.root.add(bonusPepperGroup);
    this.bonusPepperSlot = {
      kind: 'pepper',
      group: bonusPepperGroup,
      halo: bonusPepperHalo,
      icon: bonusPepperIcon,
      baseLocalPos: new THREE.Vector3(0.165, 0.064, -0.042),
    };
    this.slots.push(this.bonusPepperSlot);

    // Fixed crown-top Playdate Dino Tambourine slot (visible when Playdate is active!)
    const tambGroup = new THREE.Group();
    tambGroup.visible = false;
    tambGroup.position.set(0, 0.088, -0.118);
    const tambHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 12, 10),
      new THREE.MeshBasicMaterial({
        color: 0xffd84d,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    const tambIcon = prototypes.cloneToyIcon('tambourine');
    tambIcon.scale.setScalar(0.32);
    tambIcon.rotation.x = 0.42;
    tambGroup.add(tambHalo, tambIcon);
    this.root.add(tambGroup);
    this.bonusTambourineSlot = {
      kind: 'tambourine',
      group: tambGroup,
      halo: tambHalo,
      icon: tambIcon,
      baseLocalPos: new THREE.Vector3(0, 0.088, -0.118),
    };
    this.slots.push(this.bonusTambourineSlot);

    // Outer Wing Slot (Bottom-Left): Portable Storybook Toy Basket (keeps all 8 core clock angles locked!)
    const basketGroup = new THREE.Group();
    basketGroup.position.set(-0.158, 0.048, 0.088);
    const basketHalo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({ color: 0xf5c84b, transparent: true, opacity: 0.26, depthWrite: false }),
    );
    const basketIcon = new THREE.Group();
    const bBowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.011, 0.014, 12),
      new THREE.MeshStandardMaterial({ color: 0xc99357, roughness: 0.72 }),
    );
    bBowl.position.y = -0.003;
    const bDuck = new THREE.Mesh(
      new THREE.SphereGeometry(0.007, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd43b, roughness: 0.28 }),
    );
    bDuck.position.set(-0.004, 0.008, 0.002);
    const bBalloon = new THREE.Mesh(
      new THREE.SphereGeometry(0.0075, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xff7896, roughness: 0.2 }),
    );
    bBalloon.scale.set(0.85, 1.15, 0.85);
    bBalloon.position.set(0.006, 0.012, -0.002);
    basketIcon.add(bBowl, bDuck, bBalloon);
    basketGroup.add(basketHalo, basketIcon);
    this.root.add(basketGroup);
    this.bonusToyBasketSlot = {
      kind: 'toy_basket',
      group: basketGroup,
      halo: basketHalo,
      icon: basketIcon,
      baseLocalPos: new THREE.Vector3(-0.158, 0.048, 0.088),
    };
    this.slots.push(this.bonusToyBasketSlot);

    // Fixed front-arc 4-Orb Friend Picker (Quest 3 bare-hand invite/dismiss per hatched species, zero core-slot shift!)
    const friendDefs: ReadonlyArray<{ sid: SpeciesId; kind: QuickRingAction; color: number; x: number }> = [
      { sid: 'rex_baby', kind: 'friend_rex', color: 0x3ac8ba, x: -0.105 },
      { sid: 'ptero_mini', kind: 'friend_ptero', color: 0xe6a84c, x: -0.035 },
      { sid: 'trike_baby', kind: 'friend_trike', color: 0xd96b45, x: 0.035 },
      { sid: 'brachio_baby', kind: 'friend_brachio', color: 0x7aa4f0, x: 0.105 },
    ];
    for (const def of friendDefs) {
      const fGroup = new THREE.Group();
      fGroup.visible = false;
      fGroup.position.set(def.x, 0.045, 0.165);
      const fHalo = new THREE.Mesh(
        new THREE.SphereGeometry(0.021, 10, 8),
        new THREE.MeshBasicMaterial({
          color: def.color,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        }),
      );
      const fIcon = new THREE.Mesh(
        new THREE.SphereGeometry(0.014, 12, 10),
        new THREE.MeshStandardMaterial({
          color: def.color,
          roughness: 0.34,
          emissive: def.color,
          emissiveIntensity: 0.22,
        }),
      );
      fIcon.scale.set(0.86, 1.16, 0.86);
      this.ownedObjects.push(fIcon);
      fGroup.add(fHalo, fIcon);
      this.root.add(fGroup);
      const fSlot: RingSlot = {
        kind: def.kind,
        group: fGroup,
        halo: fHalo,
        icon: fIcon,
        baseLocalPos: new THREE.Vector3(def.x, 0.045, 0.165),
      };
      this.friendSlots.set(def.sid, fSlot);
      this.slots.push(fSlot);
    }

    // Center Hub Slot: Iridescent Floating Soap Bubble Cluster (11.4 cm clear of all outer slots!)
    const bubbleGroup = new THREE.Group();
    bubbleGroup.position.set(0, 0.02, 0);
    const bubbleHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 12, 10),
      new THREE.MeshBasicMaterial({
        color: 0x9bf6ff,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      }),
    );
    const bubbleIcon = BubbleRenderer.createQuickRingBubbleClusterIcon();
    this.ownedObjects.push(bubbleIcon);
    bubbleGroup.add(bubbleHalo, bubbleIcon);
    this.root.add(bubbleGroup);
    this.slots.push({
      kind: 'bubbles',
      group: bubbleGroup,
      halo: bubbleHalo,
      icon: bubbleIcon,
      baseLocalPos: new THREE.Vector3(0, 0.02, 0),
    });

    scene.add(this.root);
  }

  public setWinterMode(active: boolean): void {
    this.winterActive = active;
    this.snowballSlot.group.visible = active;
    this.layoutOuterSlots();
  }

  public setXylophoneUnlocked(unlocked: boolean): void {
    if (this.xylophoneUnlocked === unlocked) return;
    this.xylophoneUnlocked = unlocked;
    this.xylophoneSlot.group.visible = unlocked;
    this.layoutOuterSlots();
  }

  private layoutOuterSlots(): void {
    // Lock the 8 core ring slots permanently to fixed clock angles (preventing child "hold-over" mis-taps
    // when Winter Snowball or Lv 8 Xylophone appears!). Bonus slots occupy a fixed upper outer arc.
    let coreIdx = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.kind === 'bubbles') continue;
      if (slot.kind === 'snowball') {
        slot.baseLocalPos.set(-0.062, 0.068, -0.105);
        slot.group.position.set(-0.062, 0.068, -0.105);
        continue;
      }
      if (slot.kind === 'xylophone') {
        slot.baseLocalPos.set(0.062, 0.068, -0.105);
        slot.group.position.set(0.062, 0.068, -0.105);
        continue;
      }
      if (slot === this.bonusBallSlot) {
        slot.baseLocalPos.set(-0.165, 0.064, -0.042);
        slot.group.position.set(-0.165, 0.064, -0.042);
        continue;
      }
      if (slot === this.bonusPepperSlot) {
        slot.baseLocalPos.set(0.165, 0.064, -0.042);
        slot.group.position.set(0.165, 0.064, -0.042);
        continue;
      }
      if (slot === this.bonusTambourineSlot) {
        slot.baseLocalPos.set(0, 0.088, -0.118);
        slot.group.position.set(0, 0.088, -0.118);
        continue;
      }
      if (slot === this.bonusToyBasketSlot) {
        slot.baseLocalPos.set(-0.158, 0.048, 0.088);
        slot.group.position.set(-0.158, 0.048, 0.088);
        continue;
      }
      if (friendActionToSpeciesId(slot.kind) !== null) {
        slot.group.position.copy(slot.baseLocalPos);
        continue;
      }
      const angle = (coreIdx / SLOT_ORDER.length) * Math.PI * 2 - Math.PI * 0.5;
      const lx = Math.cos(angle) * RING_RADIUS;
      const lz = Math.sin(angle) * RING_RADIUS;
      slot.baseLocalPos.set(lx, 0.012, lz);
      slot.group.position.set(lx, 0.012, lz);
      coreIdx += 1;
    }
  }

  public setPlaydateActive(active: boolean): void {
    this.bonusTambourineSlot.group.visible = active;
    if (this.speciesOrbitMat) {
      this.speciesOrbitMat.color.setHex(active ? 0xffd84d : 0xffffff);
      this.speciesOrbitMat.opacity = active ? 0.96 : 0.72;
    }
    const slot0 = this.slots[0];
    if (slot0) {
      const targetKind: QuickRingAction = active ? 'picnic' : 'berry';
      if (slot0.kind !== targetKind) {
        slot0.group.remove(slot0.icon);
        slot0.kind = targetKind;
        slot0.icon = active ? this.picnicIcon : this.berryIcon;
        slot0.group.add(slot0.icon);
        (slot0.halo.material as THREE.MeshBasicMaterial).color.setHex(active ? 0xffd84d : 0x7be6da);
      }
    }
  }

  /**
   * Syncs the 4-Orb Quest 3 Friend Arc so bare-hand players can poke individual hatched species
   * to invite or dismiss them from the live Playdate room!
   */
  public setPlaydateRosterState(hatchedIds: readonly SpeciesId[], activeIds: readonly SpeciesId[]): void {
    const showArc = hatchedIds.length >= 2;
    for (const [sid, slot] of this.friendSlots.entries()) {
      const isHatched = hatchedIds.includes(sid);
      const isInRoom = activeIds.includes(sid);
      slot.group.visible = showArc && isHatched;
      const haloMat = slot.halo.material as THREE.MeshBasicMaterial;
      haloMat.color.setHex(isInRoom ? 0xffd84d : 0x62d9cb);
      haloMat.opacity = isInRoom ? 0.52 : 0.16;
      slot.icon.scale.set(isInRoom ? 1.0 : 0.72, isInRoom ? 1.32 : 0.96, isInRoom ? 1.0 : 0.72);
    }
  }

  /**
   * Swaps species-tailored Quick Ring slots:
   * - Baby T-Rex: Biscuit / Spicy Pepper / Fetch Ball
   * - Mini Pterodactyl: Silvery Fish / Sky Hoop / Amber Gem
   * - Baby Triceratops: Crunchy Fern / Spicy Pepper / Prehistoric Melon Bowling!
   */
  public setSpeciesMode(speciesId: SpeciesId): void {
    const isPtero = speciesId === 'ptero_mini';
    const isTrike = speciesId === 'trike_baby';
    const isBrachio = speciesId === 'brachio_baby';
    if (this.ringMat) {
      this.ringMat.color.setHex(SPECIES_UI_THEME[speciesId].ringHex3D);
    }
    const swapSlot = (idx: number, kind: QuickRingAction, icon: THREE.Object3D, haloHex: number): void => {
      const slot = this.slots[idx];
      if (!slot || slot.kind === kind) return;
      slot.group.remove(slot.icon);
      slot.kind = kind;
      slot.icon = icon;
      slot.group.add(slot.icon);
      (slot.halo.material as THREE.MeshBasicMaterial).color.setHex(haloHex);
    };

    swapSlot(
      1,
      isPtero ? 'fish' : isTrike ? 'fern' : isBrachio ? 'leaf_branch' : 'biscuit',
      isPtero ? this.fishIcon : isTrike ? this.fernIcon : isBrachio ? this.leafBranchIcon : this.biscuitIcon,
      isPtero ? 0x7fd8ff : isTrike ? 0x76e088 : isBrachio ? 0x5be38a : 0x7be6da,
    );
    swapSlot(
      2,
      isPtero ? 'hoop' : isBrachio ? 'flower_ring' : 'pepper',
      isPtero ? this.hoopIcon : isBrachio ? this.flowerRingIcon : this.pepperIcon,
      isPtero ? 0x8ef5e8 : isBrachio ? 0xff8ec4 : 0xff7043,
    );
    swapSlot(
      3,
      isPtero ? 'amber' : isTrike ? 'melon' : isBrachio ? 'stomp_dance' : 'tug_rope',
      isPtero
        ? this.amberIcon
        : isTrike
          ? this.melonIcon
          : isBrachio
            ? this.stompDanceIcon
            : this.tugRopeIcon,
      isPtero ? 0xffbf47 : isTrike ? 0x8ce076 : isBrachio ? 0x7db3ff : 0xeb654b,
    );
    // Keep Fetch Ball (incl. Lv 7 Rainbow Ball!) and Spicy Pepper reachable on Quest 3 for all 4 species
    // on fixed outer wing slots without shifting any of the 8 core clock angles!
    this.bonusBallSlot.group.visible = true;
    this.bonusPepperSlot.group.visible = isPtero || isBrachio;
  }

  public setBondProgress(bondLevel: number, progress01: number): void {
    const litCount = Math.round(Math.max(0, Math.min(1, progress01)) * this.bondHubBeadCount);
    const key = `${bondLevel}:${litCount}`;
    if (this.lastBondHubKey === key) return;
    this.lastBondHubKey = key;
    const isMax = bondLevel >= 8;
    const isStarlight = bondLevel >= 6;
    const activeHex = isMax ? 0xc084fc : isStarlight ? 0x67e8f9 : bondLevel >= 5 ? 0xffd84d : 0x62d9cb;
    const dimHex = isStarlight ? 0x3b2f5c : 0x26403d;
    const hubRadius = 0.044;
    for (let i = 0; i < this.bondHubBeadCount; i++) {
      const ang = (i / this.bondHubBeadCount) * Math.PI * 2 - Math.PI * 0.5;
      const lit = i < litCount || (isMax && litCount === 0 && i % 2 === 0);
      this.instDummy.position.set(Math.cos(ang) * hubRadius, 0.006, Math.sin(ang) * hubRadius);
      this.instDummy.rotation.set(0, 0, 0);
      this.instDummy.scale.setScalar(lit ? 1.05 : 0.68);
      this.instDummy.updateMatrix();
      this.bondHubMesh.setMatrixAt(i, this.instDummy.matrix);
      this.bondHubMesh.setColorAt(i, this.instColor.setHex(lit ? activeHex : dimHex));
    }
    this.bondHubMesh.instanceMatrix.needsUpdate = true;
    if (this.bondHubMesh.instanceColor) this.bondHubMesh.instanceColor.needsUpdate = true;
  }

  public setTargetPose(open: boolean, palmPos?: THREE.Vector3, lookAtPos?: THREE.Vector3): void {
    this.isOpenTarget = open;
    if (open && palmPos) {
      let rx = palmPos.x;
      let rz = palmPos.z;
      if (lookAtPos) {
        const dx = lookAtPos.x - palmPos.x;
        const dz = lookAtPos.z - palmPos.z;
        const horizDist = Math.hypot(dx, dz);
        // Nudge Quick Ring +5 cm away from the viewer's eyes to ease near-field VAC strain!
        if (horizDist > 0.05) {
          rx -= (dx / horizDist) * 0.05;
          rz -= (dz / horizDist) * 0.05;
        }
        this.root.rotation.set(0.28, Math.atan2(dx, dz), 0);
      }
      this.root.position.set(rx, palmPos.y + 0.11, rz);
    }
  }

  public isVisible(): boolean {
    return this.openAmount > 0.25;
  }

  public hitTestSlotWithDist(worldPoint: THREE.Vector3): { kind: QuickRingAction; dist: number } | null {
    if (!this.isVisible()) return null;
    let best: QuickRingAction | null = null;
    let bestDist = HIT_CAPTURE_RADIUS;

    for (const slot of this.slots) {
      if (!slot.group.visible) continue;
      if (slot.kind === 'snowball' && !this.winterActive) continue;
      if (slot.kind === 'xylophone' && !this.xylophoneUnlocked) continue;
      slot.group.getWorldPosition(this.scratchWorld);
      const d = worldPoint.distanceTo(this.scratchWorld);
      if (d < bestDist) {
        bestDist = d;
        best = slot.kind;
      }
    }
    this.hoveredKind = best;
    return best ? { kind: best, dist: bestDist } : null;
  }

  public hitTestSlot(worldPoint: THREE.Vector3): QuickRingAction | null {
    return this.hitTestSlotWithDist(worldPoint)?.kind ?? null;
  }

  public setTouchDwellProgress(kind: QuickRingAction | null, progress01: number): void {
    this.dwellKind = kind;
    this.dwellProgress01 = Math.max(0, Math.min(1, progress01));
  }

  public setActiveTool(kind: QuickRingAction | null): void {
    this.activeToolKind = kind;
  }

  public setDesireBeacon(kind: QuickRingAction | null): void {
    this.desireBeaconKind = kind;
  }

  public triggerUnlockBeacon(kind: QuickRingAction): void {
    this.unlockBeaconKind = kind;
    this.unlockBeaconTimer = 12.0;
  }

  public update(dt: number): void {
    this.clock += dt;
    if (this.unlockBeaconTimer > 0) {
      this.unlockBeaconTimer = Math.max(0, this.unlockBeaconTimer - dt);
      if (this.unlockBeaconTimer === 0) this.unlockBeaconKind = null;
    }
    const target = this.isOpenTarget ? 1 : 0;
    this.openAmount += (target - this.openAmount) * (1 - Math.exp(-dt * 12));

    if (this.openAmount < 0.02) {
      this.root.visible = false;
      this.hoveredKind = null;
      this.dwellKind = null;
      this.dwellProgress01 = 0;
      return;
    }

    this.root.visible = true;
    this.root.scale.setScalar(this.openAmount);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.group.visible) continue;
      if (slot.kind === 'snowball' && !this.winterActive) continue;
      if (slot.kind === 'xylophone' && !this.xylophoneUnlocked) continue;
      const hovered = slot.kind === this.hoveredKind;
      const dwelling = hovered && slot.kind === this.dwellKind && this.dwellProgress01 > 0.02;
      const isActiveTool = slot.kind === this.activeToolKind;
      const isDesireBeacon = slot.kind === this.desireBeaconKind;
      const isUnlockBeacon = slot.kind === this.unlockBeaconKind && this.unlockBeaconTimer > 0;

      slot.icon.rotation.y = this.clock * (isDesireBeacon || isUnlockBeacon ? 2.4 : 1.6) + i;
      const bobAmp = isDesireBeacon || isUnlockBeacon ? 0.0085 : 0.005;
      slot.group.position.y = slot.baseLocalPos.y + Math.sin(this.clock * 3.4 + i) * bobAmp;

      const beaconPulse = isDesireBeacon || isUnlockBeacon ? 1.12 + Math.sin(this.clock * 4.2) * 0.09 : 1.0;
      const dwellBoost = dwelling ? 0.16 * this.dwellProgress01 : 0;
      const targetScale = hovered ? 1.32 + dwellBoost : isActiveTool ? 1.16 : beaconPulse;
      slot.group.scale.lerp(
        this.scratchWorld.set(targetScale, targetScale, targetScale),
        1 - Math.exp(-dt * 14),
      );
      const mat = slot.halo.material as THREE.MeshBasicMaterial;
      if (dwelling) {
        mat.opacity = 0.52 + 0.44 * this.dwellProgress01;
        slot.halo.scale.setScalar(1.0 + 0.28 * this.dwellProgress01);
      } else if (isDesireBeacon || isUnlockBeacon) {
        mat.opacity = 0.44 + Math.sin(this.clock * 4.2) * 0.24;
        slot.halo.scale.setScalar(1.12 + Math.sin(this.clock * 4.2) * 0.12);
      } else if (hovered) {
        mat.opacity = 0.54;
        slot.halo.scale.setScalar(1.06);
      } else if (isActiveTool) {
        mat.opacity = 0.42;
        slot.halo.scale.setScalar(1.04);
      } else {
        mat.opacity = 0.2;
        slot.halo.scale.setScalar(1.0);
      }
    }
  }

  /** Upgrades Quest 3 Wearables slot from fallback cone to sculpted crown once deferred `wearables.glb` loads. */
  public upgradeWearableIcon(): void {
    const slot = this.slots.find((s) => s.kind === 'wearable');
    if (!slot) return;
    const crown = this.prototypes.cloneWearableIcon('golden_crown');
    if (!crown) return;
    const oldIdx = this.ownedObjects.indexOf(slot.icon);
    if (oldIdx < 0) return; // Already upgraded to real prototype
    this.ownedObjects.splice(oldIdx, 1);
    const reg = createGpuDisposalRegistry();
    this.prototypes.seedOwnedResources(reg);
    disposeObject3DTree(slot.icon, { registry: reg, detachFromParent: true });
    crown.scale.setScalar(0.65);
    slot.group.add(crown);
    slot.icon = crown;
  }

  public dispose(): void {
    const swappableIcons = [
      this.berryIcon,
      this.picnicIcon,
      this.biscuitIcon,
      this.fishIcon,
      this.fernIcon,
      this.leafBranchIcon,
      this.flowerRingIcon,
      this.stompDanceIcon,
      this.pepperIcon,
      this.hoopIcon,
      this.ballIcon,
      this.tugRopeIcon,
      this.amberIcon,
      this.melonIcon,
      this.snowballIcon,
      this.xylophoneIcon,
      ...this.ownedObjects,
    ];
    this.prototypes.releaseDeferredToyIcons([this.root, ...swappableIcons]);
    const registry = createGpuDisposalRegistry();
    this.prototypes.seedOwnedResources(registry);
    disposeObject3DTree(this.root, { registry, detachFromParent: true });

    for (let i = 0; i < swappableIcons.length; i++) {
      disposeObject3DTree(swappableIcons[i], { registry });
    }
    this.ownedObjects.length = 0;

    this.ringMat = null;
    this.speciesOrbitMat = null;
    this.root.clear();
  }
}
