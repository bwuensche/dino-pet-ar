import * as THREE from 'three';
import {
  disposeObject3DTree,
  resolveGltfLoader,
  upgradeToIridescentPhysical,
  type GltfLoaderAdapter,
  type GltfLoaderInput,
} from './gltfLoaders.ts';
import { ALL_BOND_PILLARS, BOND_PILLAR_META, type BondPillar } from '../../core/domain/bondingV3.ts';
import {
  evaluateBloomScale,
  TOADSTOOL_COUNT,
  type NestHotspotKind,
  type NestInteractionController,
} from '../../core/gameplay/nestInteractions.ts';

export interface EggNestActorOptions {
  loadGltf?: GltfLoaderInput;
}

export interface EggNestHotspotHit {
  kind: NestHotspotKind;
  index: number;
}

interface StaticInstanceSpec {
  pos: THREE.Vector3;
  rot: THREE.Euler;
  scale: number;
  stagger: number;
}

interface ToadstoolSpec {
  pos: THREE.Vector3;
  rotY: number;
  scale: number;
  isTeal: boolean;
  subIndex: number; // 0..2 within teal or violet InstancedMesh
  stagger: number;
}

interface HotspotColliderEntry {
  mesh: THREE.Mesh;
  kind: NestHotspotKind;
  index: number;
  localPos: THREE.Vector3;
  radius: number;
  minLevel: number;
  requiresKeepsake?: boolean;
}

const WISHING_POND_LOCAL_POS = new THREE.Vector3(0.255, 0.002, 0.165);
const KEEPSAKE_NOOK_LOCAL_POS = new THREE.Vector3(-0.24, 0.016, 0.115);

/**
 * Renders the Pixar/Ghibli Storybook Realism Speckled Prehistoric Egg & Evolving Cozy Floor Nest
 * (`public/assets/models/egg_and_nest.glb` + `public/assets/models/nest_upgrades.glb`).
 *
 * All Lv 2–8 upgrades, Heart Geodes, Starlight Prisms, Carved Stamp Tablets, and Keepsake Nook charms
 * use Cycles-baked KTX2 PBR meshes + instancing (`<= ~28` draw calls at Lv 8, zero `transmission` shaders)
 * with interactive spring/squish physics, caustic Wishing Pond water, gossamer Aurora Silk ribbon,
 * Winter frost dusting, and animated Level-Up "Nest Bloom" sprouting ceremonies!
 */
export class EggNestActor {
  public readonly root = new THREE.Group();
  public readonly eggTapTarget: THREE.Mesh;

  private nestMossRing: THREE.Object3D | null = null;
  private nestBaseMaterials: THREE.MeshStandardMaterial[] = [];
  private eggTop: THREE.Object3D | null = null;
  private eggBottom: THREE.Object3D | null = null;
  private eggCracks: THREE.Object3D | null = null;
  private eggGroup = new THREE.Group();
  private crackMaterial: THREE.MeshStandardMaterial | null = null;
  private shellMaterials: THREE.MeshStandardMaterial[] = [];

  private wobbleTime = 0;
  private wobbleStrength = 0;
  private idleClock = 0;
  private hatched = false;
  private currentBondLevel = 1;
  private topPopProgress = 0;
  private poppingTop = false;
  private bottomTuckProgress = 0;
  private tuckingBottom = false;
  private winterMode = false;

  // Zero-GC scratch objects for per-frame instancing, raycasting & hand-poke checks
  private readonly instDummy = new THREE.Object3D();
  private readonly instColor = new THREE.Color();
  private readonly scratchLocalPos = new THREE.Vector3();
  private readonly scratchHotspotHit: EggNestHotspotHit = { kind: 'cushion', index: 0 };
  private readonly scratchRayHits: THREE.Intersection[] = [];

  // Diegetic Bond Progress Arc
  private readonly bondArcGroup = new THREE.Group();
  private bondArcMesh!: THREE.InstancedMesh;
  private readonly bondArcBeadCount = 16;

  // Sculpted Heart Geodes (5) & Starlight Prisms (3)
  private readonly heartStonesGroup = new THREE.Group();
  private heartUnlitInst: THREE.InstancedMesh | null = null;
  private heartAmberInst: THREE.InstancedMesh | null = null;
  private prismUnlitInst: THREE.InstancedMesh | null = null;
  private prismLitInst: THREE.InstancedMesh | null = null;
  private readonly heartGeodeSpecs: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: number }> = [];
  private readonly starPrismSpecs: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: number }> = [];

  // 5 Carved Stone Daily Stamp Medallion Tablets (with glowing gold pictorial inlay!)
  private readonly stampArchGroup = new THREE.Group();
  private readonly stampGroups: THREE.Group[] = [];
  private readonly stampIconMats: THREE.MeshStandardMaterial[] = [];
  private readonly stampTabletMats: THREE.MeshStandardMaterial[] = [];
  private readonly stampLitStates: boolean[] = [false, false, false, false, false];
  private readonly stampPulseTimers: number[] = [0, 0, 0, 0, 0];

  // Sculpted Lv 2–8 Sanctuary Upgrade Groups & InstancedMeshes
  private readonly lv2FernGroup = new THREE.Group();
  private fernFrondInst: THREE.InstancedMesh | null = null;
  private fiddleheadInst: THREE.InstancedMesh | null = null;
  private readonly fernSpecs: StaticInstanceSpec[] = [];
  private readonly fiddleSpecs: StaticInstanceSpec[] = [];

  private readonly lv3PebbleGroup = new THREE.Group();
  private pebbleInst: THREE.InstancedMesh | null = null;
  private ammoniteMesh: THREE.Object3D | null = null;
  private readonly pebbleSpecs: StaticInstanceSpec[] = [];

  private readonly lv4FlowerGroup = new THREE.Group();
  private coralBlossomInst: THREE.InstancedMesh | null = null;
  private butterBlossomInst: THREE.InstancedMesh | null = null;
  private readonly coralSpecs: StaticInstanceSpec[] = [];
  private readonly butterSpecs: StaticInstanceSpec[] = [];

  private readonly lv5CrystalGroup = new THREE.Group();
  private amberClusterInst: THREE.InstancedMesh | null = null;
  private readonly amberSpecs: StaticInstanceSpec[] = [];

  private readonly lv6MushroomGroup = new THREE.Group();
  private mushTealInst: THREE.InstancedMesh | null = null;
  private mushVioletInst: THREE.InstancedMesh | null = null;
  private readonly toadstoolSpecs: ToadstoolSpec[] = [];

  private readonly lv7PondGroup = new THREE.Group();
  private pondLilyPad: THREE.Object3D | null = null;
  private pondWaterShader: THREE.ShaderMaterial | null = null;

  private readonly lv8AuroraGroup = new THREE.Group();
  private vineArchObj: THREE.Object3D | null = null;
  private readonly hangingLanterns: Array<{ obj: THREE.Object3D; phase: number }> = [];
  private auroraRibbonShader: THREE.ShaderMaterial | null = null;
  private lv8AuroraMotesMesh!: THREE.InstancedMesh;
  private readonly lv8AuroraMoteCount = 9;

  // Tangible 3D Keepsake Treasure Nook (front-left alcove + 5 sculpted charms!)
  private readonly keepsakeNookGroup = new THREE.Group();
  private readonly keepsakeCharmSlots: THREE.Object3D[] = [];
  private readonly keepsakeCharmBasePos: THREE.Vector3[] = [];
  private readonly keepsakeOrbsGroup = new THREE.Group();
  private keepsakeOrbsMesh!: THREE.InstancedMesh;
  private readonly maxKeepsakeOrbs = 5;
  private activeKeepsakeCount = 0;

  // Interactive invisible raycast / Quest 3 hand-poke hotspot colliders
  private readonly hotspotColliders: HotspotColliderEntry[] = [];
  private readonly hotspotLookup = new Map<THREE.Object3D, { kind: NestHotspotKind; index: number }>();
  private readonly activeHotspotCache: THREE.Mesh[] = [];

  private hasReunionGlow = false;
  private hasLastBondVisuals = false;
  private lastBondHatched = false;
  private lastBondLevel = -1;
  private lastBondFilledCount = -1;
  private lastBondKeepsakes = -1;
  private lastBondStampMask = -1;
  private lastBondReunion = false;
  private lastBondUpgradesBuilt = false;
  private readonly loader: GltfLoaderAdapter;
  private upgradesBuilt = false;
  private disposed = false;

  constructor(scene: THREE.Scene, opts?: EggNestActorOptions) {
    this.loader = resolveGltfLoader(opts?.loadGltf);
    this.root.name = 'egg_and_nest_root';
    this.root.add(this.eggGroup);

    // Invisible generous tap collider around the unhatched egg for effortless hand/click tapping
    const hitGeo = new THREE.SphereGeometry(0.16, 12, 10);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.eggTapTarget = new THREE.Mesh(hitGeo, hitMat);
    this.eggTapTarget.position.set(0, 0.13, 0);
    this.eggTapTarget.name = 'egg_tap_collider';
    this.root.add(this.eggTapTarget);

    this.initLayoutSpecs();
    this.buildAlwaysReadyVisuals();
    this.buildInteractiveHotspotColliders();
    scene.add(this.root);
  }

  private initLayoutSpecs(): void {
    // Lv 2 Ferns & Fiddleheads framing back-left & back-right (-Z is back!)
    this.fernSpecs.push(
      {
        pos: new THREE.Vector3(-0.245, 0.032, -0.135),
        rot: new THREE.Euler(0.18, 2.32, 0.1),
        scale: 1.15,
        stagger: 0.0,
      },
      {
        pos: new THREE.Vector3(-0.275, 0.024, -0.045),
        rot: new THREE.Euler(0.22, 2.74, 0.08),
        scale: 0.96,
        stagger: 0.12,
      },
      {
        pos: new THREE.Vector3(0.245, 0.032, -0.135),
        rot: new THREE.Euler(0.18, -2.32, -0.1),
        scale: 1.15,
        stagger: 0.08,
      },
      {
        pos: new THREE.Vector3(0.275, 0.024, -0.045),
        rot: new THREE.Euler(0.22, -2.74, -0.08),
        scale: 0.96,
        stagger: 0.2,
      },
    );
    this.fiddleSpecs.push(
      {
        pos: new THREE.Vector3(-0.265, 0.022, 0.025),
        rot: new THREE.Euler(0.08, 2.55, 0),
        scale: 1.04,
        stagger: 0.24,
      },
      {
        pos: new THREE.Vector3(0.255, 0.024, -0.005),
        rot: new THREE.Euler(0.08, -2.48, 0),
        scale: 0.95,
        stagger: 0.3,
      },
    );

    // Lv 3 River Pebbles & Spiral Ammonite nestled inside rim
    this.pebbleSpecs.push(
      {
        pos: new THREE.Vector3(-0.145, 0.015, 0.02),
        rot: new THREE.Euler(0, 0.3, 0),
        scale: 1.1,
        stagger: 0.0,
      },
      {
        pos: new THREE.Vector3(-0.115, 0.015, 0.09),
        rot: new THREE.Euler(0, 1.4, 0),
        scale: 0.88,
        stagger: 0.08,
      },
      {
        pos: new THREE.Vector3(-0.045, 0.015, 0.148),
        rot: new THREE.Euler(0, 2.1, 0),
        scale: 0.96,
        stagger: 0.14,
      },
      {
        pos: new THREE.Vector3(0.068, 0.015, 0.145),
        rot: new THREE.Euler(0, 0.7, 0),
        scale: 1.02,
        stagger: 0.2,
      },
      {
        pos: new THREE.Vector3(0.148, 0.015, 0.045),
        rot: new THREE.Euler(0, 1.9, 0),
        scale: 0.9,
        stagger: 0.26,
      },
      {
        pos: new THREE.Vector3(0.125, 0.015, -0.085),
        rot: new THREE.Euler(0, 2.8, 0),
        scale: 0.94,
        stagger: 0.32,
      },
    );

    // Lv 4 Coral & Buttercup Blossoms
    this.coralSpecs.push(
      {
        pos: new THREE.Vector3(-0.195, 0.064, -0.14),
        rot: new THREE.Euler(0.22, 0.3, -0.15),
        scale: 1.12,
        stagger: 0.0,
      },
      {
        pos: new THREE.Vector3(-0.16, 0.07, -0.18),
        rot: new THREE.Euler(0.25, 1.1, -0.08),
        scale: 0.92,
        stagger: 0.14,
      },
      {
        pos: new THREE.Vector3(-0.225, 0.056, 0.025),
        rot: new THREE.Euler(0.18, 2.4, -0.2),
        scale: 0.9,
        stagger: 0.26,
      },
    );
    this.butterSpecs.push(
      {
        pos: new THREE.Vector3(0.205, 0.064, -0.125),
        rot: new THREE.Euler(0.2, 0.8, 0.16),
        scale: 1.1,
        stagger: 0.08,
      },
      {
        pos: new THREE.Vector3(0.238, 0.058, -0.08),
        rot: new THREE.Euler(0.18, 2.0, 0.22),
        scale: 0.92,
        stagger: 0.18,
      },
      {
        pos: new THREE.Vector3(0.155, 0.068, -0.178),
        rot: new THREE.Euler(0.24, 1.4, 0.1),
        scale: 0.88,
        stagger: 0.28,
      },
    );

    // Lv 5 Honey-Amber Crystal Clusters
    this.amberSpecs.push(
      {
        pos: new THREE.Vector3(-0.215, 0.048, -0.052),
        rot: new THREE.Euler(0.06, 0.4, -0.1),
        scale: 1.12,
        stagger: 0.0,
      },
      {
        pos: new THREE.Vector3(0.228, 0.046, 0.005),
        rot: new THREE.Euler(0.06, 2.1, 0.1),
        scale: 1.05,
        stagger: 0.16,
      },
      {
        pos: new THREE.Vector3(-0.122, 0.048, -0.128),
        rot: new THREE.Euler(0.08, 1.2, -0.04),
        scale: 0.88,
        stagger: 0.3,
      },
    );

    // Lv 6 Six Musical Bioluminescent Toadstools arranged playably along the right rim!
    const rawMush: Array<[number, number, number, number, boolean]> = [
      [0.165, 0.044, -0.072, 0.96, true], // Note 0: C5 (Teal)
      [0.195, 0.044, -0.015, 0.84, false], // Note 1: D5 (Violet)
      [0.19, 0.044, 0.048, 0.94, true], // Note 2: E5 (Teal)
      [0.158, 0.044, 0.102, 0.8, false], // Note 3: G5 (Violet)
      [0.29, 0.022, 0.022, 1.08, true], // Note 4: A5 (Teal outer)
      [0.312, 0.018, 0.076, 0.88, false], // Note 5: C6 (Violet outer)
    ];
    let tealIdx = 0;
    let violetIdx = 0;
    for (let i = 0; i < rawMush.length; i++) {
      const [x, y, z, scale, isTeal] = rawMush[i];
      this.toadstoolSpecs.push({
        pos: new THREE.Vector3(x, y, z),
        rotY: i * 1.05,
        scale,
        isTeal,
        subIndex: isTeal ? tealIdx++ : violetIdx++,
        stagger: i * 0.065,
      });
    }

    // 5 Carved Heart Geode Stones along front mossy rim (+Z)
    for (let i = 0; i < 5; i++) {
      const t = (i - 2) / 2; // -1..+1
      const ang = Math.PI * 0.5 - t * 0.62;
      this.heartGeodeSpecs.push({
        pos: new THREE.Vector3(Math.cos(ang) * 0.228, 0.052, Math.sin(ang) * 0.228),
        rot: new THREE.Euler(0.46, -t * 0.56, 0),
        scale: 0.94,
      });
    }

    // 3 Faceted Starlight Prisms nestled between front rim & pond/nook (+Z)
    const prismAngles = [Math.PI * 0.5 + 0.84, Math.PI * 0.5 - 0.82, Math.PI * 0.5 - 1.02];
    for (let i = 0; i < prismAngles.length; i++) {
      const a = prismAngles[i];
      this.starPrismSpecs.push({
        pos: new THREE.Vector3(Math.cos(a) * 0.246, 0.036, Math.sin(a) * 0.246),
        rot: new THREE.Euler(0.18, -a + Math.PI * 0.5, 0),
        scale: i === 2 ? 0.86 : 0.96,
      });
    }

    // 5 Keepsake Charm local resting spots inside the front-left mossy Treasure Nook!
    this.keepsakeCharmBasePos.push(
      new THREE.Vector3(-0.024, 0.011, 0.006), // #1 Spiral Ammonite
      new THREE.Vector3(0.002, 0.011, -0.004), // #2 Painted Eggshell
      new THREE.Vector3(-0.012, 0.011, 0.022), // #3 Golden Acorn
      new THREE.Vector3(0.022, 0.011, 0.014), // #4 Mini Firefly Lantern
      new THREE.Vector3(0.034, 0.011, -0.004), // #5 Starry Quartz
    );
  }

  private buildAlwaysReadyVisuals(): void {
    const dummy = this.instDummy;
    const color = this.instColor;

    // 1. Diegetic 16-bead glowing progress arc tucked cleanly along outer floor perimeter (1 draw call!)
    const beadGeo = new THREE.SphereGeometry(0.0075, 8, 6);
    const beadMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
    });
    const arcRadius = 0.285;
    this.bondArcMesh = new THREE.InstancedMesh(beadGeo, beadMat, this.bondArcBeadCount);
    for (let i = 0; i < this.bondArcBeadCount; i++) {
      const ang = (i / this.bondArcBeadCount) * Math.PI * 2 - Math.PI * 0.5;
      dummy.position.set(Math.cos(ang) * arcRadius, 0.009, Math.sin(ang) * arcRadius);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.85, 0.42, 0.85);
      dummy.updateMatrix();
      this.bondArcMesh.setMatrixAt(i, dummy.matrix);
      this.bondArcMesh.setColorAt(i, color.setHex(0x3b5c58));
    }
    this.bondArcMesh.instanceMatrix.needsUpdate = true;
    if (this.bondArcMesh.instanceColor) this.bondArcMesh.instanceColor.needsUpdate = true;
    this.bondArcGroup.add(this.bondArcMesh);
    this.bondArcGroup.visible = false;
    this.root.add(this.bondArcGroup);

    // 2. Lv 7 Wishing Pond Custom Zero-Transmission Caustic Shimmer Water Surface
    this.lv7PondGroup.position.copy(WISHING_POND_LOCAL_POS);
    const pondWaterGeo = new THREE.CircleGeometry(0.094, 28);
    pondWaterGeo.rotateX(-Math.PI * 0.5);
    this.pondWaterShader = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSplash: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uSplash;
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          // Gentle shimmering caustic web (zero texture reads, ultra-fast on Quest 3!)
          float w1 = sin(vUv.x * 9.5 + uTime * 1.4 + sin(vUv.y * 7.5 - uTime * 1.1));
          float w2 = cos(vUv.y * 10.5 - uTime * 1.2 + cos(vUv.x * 8.2 + uTime * 0.9));
          float caustic = pow(max(0.0, (w1 * w2) * 0.5 + 0.5), 3.2);
          // Ambient gentle concentric ripples + bright interactive tap splash wave!
          float ambWave = sin(r * 16.0 - uTime * 2.6) * 0.5 + 0.5;
          float splashPhase = 1.0 - uSplash;
          float splashRing = uSplash > 0.01
            ? exp(-pow((r - splashPhase * 0.95) * 11.0, 2.0)) * uSplash
            : 0.0;
          vec3 deepAqua = vec3(0.08, 0.56, 0.58);
          vec3 brightAqua = vec3(0.42, 0.92, 0.88);
          vec3 foam = vec3(0.92, 0.99, 1.0);
          vec3 col = mix(deepAqua, brightAqua, 0.35 + 0.45 * caustic + 0.16 * ambWave * (1.0 - r));
          col = mix(col, foam, clamp(splashRing * 0.95 + smoothstep(0.78, 0.98, r) * 0.35, 0.0, 1.0));
          float alpha = mix(0.76, 0.92, clamp(caustic * 0.5 + splashRing, 0.0, 1.0)) * smoothstep(1.0, 0.90, r);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const pondWaterMesh = new THREE.Mesh(pondWaterGeo, this.pondWaterShader);
    pondWaterMesh.position.y = 0.0145;
    pondWaterMesh.scale.set(1.04, 1.0, 0.94);
    this.lv7PondGroup.add(pondWaterMesh);
    this.lv7PondGroup.visible = false;
    this.root.add(this.lv7PondGroup);

    // 3. Lv 8 Starlight Gossamer Aurora Silk Ribbon + 9 Instanced Celestial Motes (zero transmission!)
    const ribbonGeo = new THREE.PlaneGeometry(0.32, 0.075, 24, 4);
    this.auroraRibbonShader = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uBoost: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float wave = sin(uv.x * 7.2 - uTime * 1.9) * 0.018;
          float arch = sin(uv.x * 3.14159) * 0.048;
          p.y += arch + wave * (1.0 - abs(uv.y - 0.5) * 1.4);
          p.z += cos(uv.x * 5.4 + uTime * 1.3) * 0.022;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uBoost;
        varying vec2 vUv;
        void main() {
          float edgeX = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
          float edgeY = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
          float shimmer = 0.65 + 0.35 * sin(vUv.x * 11.0 - uTime * 2.4 + vUv.y * 4.0);
          vec3 cyan = vec3(0.42, 0.92, 0.98);
          vec3 violet = vec3(0.72, 0.52, 0.98);
          vec3 gold = vec3(1.0, 0.88, 0.48);
          vec3 col = mix(cyan, violet, 0.5 + 0.5 * sin(vUv.x * 4.0 + uTime * 0.8));
          col = mix(col, gold, 0.25 * shimmer + 0.28 * uBoost);
          float alpha = edgeX * edgeY * (0.48 + 0.32 * uBoost) * shimmer;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, this.auroraRibbonShader);
    ribbonMesh.position.set(0.0, 0.285, -0.14);
    this.lv8AuroraGroup.add(ribbonMesh);

    const auroraMoteGeo = new THREE.OctahedronGeometry(0.0085, 0);
    const auroraMoteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    const auroraPalette = [0xfde047, 0x67e8f9, 0xc084fc, 0x5eead4, 0xf9a8d4];
    this.lv8AuroraMotesMesh = new THREE.InstancedMesh(auroraMoteGeo, auroraMoteMat, this.lv8AuroraMoteCount);
    this.lv8AuroraMotesMesh.frustumCulled = false;
    for (let i = 0; i < this.lv8AuroraMoteCount; i++) {
      this.lv8AuroraMotesMesh.setColorAt(i, color.setHex(auroraPalette[i % auroraPalette.length]));
    }
    if (this.lv8AuroraMotesMesh.instanceColor) this.lv8AuroraMotesMesh.instanceColor.needsUpdate = true;
    this.lv8AuroraGroup.add(this.lv8AuroraMotesMesh);
    this.lv8AuroraGroup.visible = false;
    this.root.add(this.lv8AuroraGroup);

    // 4. Post-Lv-5 Orbiting Golden Firefly Motes (1 InstancedMesh!)
    const orbGeo = new THREE.SphereGeometry(0.0072, 7, 6);
    const orbMat = new THREE.MeshBasicMaterial({
      color: 0xffe882,
      transparent: true,
      opacity: 0.88,
    });
    this.keepsakeOrbsMesh = new THREE.InstancedMesh(orbGeo, orbMat, this.maxKeepsakeOrbs);
    this.keepsakeOrbsMesh.frustumCulled = false;
    this.keepsakeOrbsMesh.count = 0;
    this.keepsakeOrbsMesh.visible = false;
    this.keepsakeOrbsGroup.add(this.keepsakeOrbsMesh);
    this.root.add(this.keepsakeOrbsGroup);

    // 5. Mount upgrade tier groups (populated when nest_upgrades.glb finishes loading!)
    this.lv2FernGroup.visible = false;
    this.lv3PebbleGroup.visible = false;
    this.lv4FlowerGroup.visible = false;
    this.lv5CrystalGroup.visible = false;
    this.lv6MushroomGroup.visible = false;
    this.heartStonesGroup.visible = false;
    this.stampArchGroup.visible = false;
    this.keepsakeNookGroup.position.copy(KEEPSAKE_NOOK_LOCAL_POS);
    this.keepsakeNookGroup.rotation.y = 0.68;
    this.keepsakeNookGroup.visible = false;

    this.root.add(
      this.lv2FernGroup,
      this.lv3PebbleGroup,
      this.lv4FlowerGroup,
      this.lv5CrystalGroup,
      this.lv6MushroomGroup,
      this.heartStonesGroup,
      this.stampArchGroup,
      this.keepsakeNookGroup,
    );
  }

  private buildInteractiveHotspotColliders(): void {
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const addCollider = (
      kind: NestHotspotKind,
      index: number,
      localPos: THREE.Vector3,
      radius: number,
      minLevel: number,
      requiresKeepsake = false,
    ): void => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), hitMat);
      mesh.position.copy(localPos);
      mesh.name = `nest_hotspot_${kind}_${index}`;
      mesh.visible = false;
      this.root.add(mesh);
      this.hotspotLookup.set(mesh, { kind, index });
      this.hotspotColliders.push({ mesh, kind, index, localPos, radius, minLevel, requiresKeepsake });
    };

    // 1. Center Cozy Cushion (Bedtime Tuck-In & Wake-Up Ritual — always unlocked when hatched!)
    addCollider('cushion', 0, new THREE.Vector3(0, 0.065, 0), 0.135, 1);

    // 2. Lv 2 Ferns (left & right frond clusters)
    addCollider('ferns', 0, new THREE.Vector3(-0.26, 0.09, -0.09), 0.095, 2);
    addCollider('ferns', 1, new THREE.Vector3(0.26, 0.09, -0.09), 0.095, 2);

    // 3. Lv 4 Blossoms (left & right clusters)
    addCollider('blossoms', 0, new THREE.Vector3(-0.185, 0.085, -0.155), 0.072, 4);
    addCollider('blossoms', 1, new THREE.Vector3(0.205, 0.085, -0.125), 0.072, 4);

    // 4. Lv 6 Six Musical Toadstool Drums (each individually tappable!)
    for (let i = 0; i < this.toadstoolSpecs.length; i++) {
      const sp = this.toadstoolSpecs[i];
      addCollider('mushroom', i, new THREE.Vector3(sp.pos.x, sp.pos.y + 0.042, sp.pos.z), 0.044, 6);
    }

    // 5. Lv 7 Carved Stone Wishing Pond
    addCollider(
      'pond',
      0,
      new THREE.Vector3(WISHING_POND_LOCAL_POS.x, 0.045, WISHING_POND_LOCAL_POS.z),
      0.115,
      7,
    );

    // 6. Lv 8 Starlight Vine Arch & Lanterns
    addCollider('aurora', 0, new THREE.Vector3(0, 0.275, -0.14), 0.14, 8);

    // 7. 5 Carved Daily Stamp Medallion Tablets (zero-text diegetic hints!)
    for (let i = 0; i < ALL_BOND_PILLARS.length; i++) {
      const t = (i - 2) / 2;
      const ang = -Math.PI * 0.5 + t * 0.62;
      addCollider(
        'stamp',
        i,
        new THREE.Vector3(Math.cos(ang) * 0.218, 0.072 + (1 - t * t) * 0.012, Math.sin(ang) * 0.218),
        0.042,
        1,
      );
    }

    // 8. Tangible 3D Keepsake Treasure Nook (Lv 5+ & >= 1 keepsake!)
    addCollider(
      'keepsake_nook',
      0,
      new THREE.Vector3(KEEPSAKE_NOOK_LOCAL_POS.x, 0.048, KEEPSAKE_NOOK_LOCAL_POS.z),
      0.088,
      5,
      true,
    );
  }

  private extractPrototypeMesh(scene: THREE.Group, nodeName: string): THREE.Mesh | null {
    const obj = scene.getObjectByName(nodeName);
    if (!obj) return null;
    if (obj instanceof THREE.Mesh) return obj;
    let found: THREE.Mesh | null = null;
    obj.traverse((child) => {
      if (!found && child instanceof THREE.Mesh) found = child;
    });
    return found;
  }

  private createStampIconTexture(emoji: string): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, 128, 128);
    // Carved recessed stone-gold emblem disc
    const grad = ctx.createRadialGradient(64, 54, 8, 64, 64, 56);
    grad.addColorStop(0, '#fff7dc');
    grad.addColorStop(0.75, '#ead8ae');
    grad.addColorStop(1, '#b89a5a');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(64, 64, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#c8a24b';
    ctx.stroke();
    ctx.font = '58px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 64, 68);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private buildUpgradesFromGlb(upgradeScene: THREE.Group): void {
    if (this.upgradesBuilt) return;
    this.upgradesBuilt = true;
    const dummy = this.instDummy;
    const color = this.instColor;

    const makeInst = (
      nodeName: string,
      specs: readonly StaticInstanceSpec[],
      castShadow = false,
      colorPalette?: readonly number[],
    ): THREE.InstancedMesh | null => {
      const proto = this.extractPrototypeMesh(upgradeScene, nodeName);
      if (!proto) return null;
      const inst = new THREE.InstancedMesh(proto.geometry, proto.material, specs.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      for (let i = 0; i < specs.length; i++) {
        const sp = specs[i];
        dummy.position.copy(sp.pos);
        dummy.rotation.copy(sp.rot);
        dummy.scale.setScalar(sp.scale);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        if (colorPalette && colorPalette.length > 0) {
          inst.setColorAt(i, color.setHex(colorPalette[i % colorPalette.length]));
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      return inst;
    };

    // Lv 2: Ferns & Fiddleheads (grounded with Cycles AO — skip 60 Hz shadow-map re-rasterization!)
    this.fernFrondInst = makeInst('nest_fern_frond', this.fernSpecs, false);
    this.fiddleheadInst = makeInst('nest_fiddlehead', this.fiddleSpecs, false);
    if (this.fernFrondInst) this.lv2FernGroup.add(this.fernFrondInst);
    if (this.fiddleheadInst) this.lv2FernGroup.add(this.fiddleheadInst);

    // Lv 3: Smooth River Pebbles + Embossed Spiral Ammonite Fossil
    this.pebbleInst = makeInst(
      'nest_pebble',
      this.pebbleSpecs,
      false,
      [0xffffff, 0xdcf5ee, 0xf3e4c6, 0xcfe8e5, 0xe8dcc4, 0xd2f0e8],
    );
    if (this.pebbleInst) this.lv3PebbleGroup.add(this.pebbleInst);
    const ammoProto = this.extractPrototypeMesh(upgradeScene, 'nest_ammonite');
    if (ammoProto) {
      const ammo = ammoProto.clone();
      ammo.position.set(-0.115, 0.017, 0.058);
      ammo.rotation.set(0.08, 0.45, -0.1);
      ammo.scale.setScalar(1.05);
      ammo.castShadow = false;
      ammo.receiveShadow = true;
      this.ammoniteMesh = ammo;
      this.lv3PebbleGroup.add(ammo);
    }

    // Lv 4: Cupped Coral & Buttercup Blossoms
    this.coralBlossomInst = makeInst('nest_blossom_coral', this.coralSpecs, false);
    this.butterBlossomInst = makeInst('nest_blossom_butter', this.butterSpecs, false);
    if (this.coralBlossomInst) this.lv4FlowerGroup.add(this.coralBlossomInst);
    if (this.butterBlossomInst) this.lv4FlowerGroup.add(this.butterBlossomInst);

    // Lv 5: Multi-Spire Honey-Amber Crystal Clusters
    this.amberClusterInst = makeInst('nest_amber_cluster', this.amberSpecs, false);
    if (this.amberClusterInst) this.lv5CrystalGroup.add(this.amberClusterInst);

    // Lv 6: 6 Individually-Squishable Musical Toadstools (2 InstancedMeshes!)
    const tealProto = this.extractPrototypeMesh(upgradeScene, 'nest_mushroom_teal');
    const violetProto = this.extractPrototypeMesh(upgradeScene, 'nest_mushroom_violet');
    if (tealProto) {
      this.mushTealInst = new THREE.InstancedMesh(tealProto.geometry, tealProto.material, 3);
      this.mushTealInst.castShadow = false;
      this.mushTealInst.receiveShadow = true;
      this.lv6MushroomGroup.add(this.mushTealInst);
    }
    if (violetProto) {
      this.mushVioletInst = new THREE.InstancedMesh(violetProto.geometry, violetProto.material, 3);
      this.mushVioletInst.castShadow = false;
      this.mushVioletInst.receiveShadow = true;
      this.lv6MushroomGroup.add(this.mushVioletInst);
    }
    this.syncToadstoolMatrices(1.0);

    // Lv 7: Carved Mossy Flagstone Wishing Pond Basin + Floating Lily Pad & Lotus
    const basinProto = this.extractPrototypeMesh(upgradeScene, 'nest_pond_basin');
    if (basinProto) {
      const basin = basinProto.clone();
      basin.rotation.y = -0.32;
      basin.castShadow = false;
      basin.receiveShadow = true;
      this.lv7PondGroup.add(basin);
    }
    const lilyProto = this.extractPrototypeMesh(upgradeScene, 'nest_lily_pad');
    if (lilyProto) {
      const lily = lilyProto.clone();
      lily.position.set(0.018, 0.0165, -0.012);
      lily.rotation.y = 0.7;
      lily.castShadow = false;
      lily.receiveShadow = true;
      this.pondLilyPad = lily;
      this.lv7PondGroup.add(lily);
    }

    // Lv 8: Intertwined Mossy Vine-and-Root Arch + 2 Hanging Swinging Firefly Lanterns
    const archProto = this.extractPrototypeMesh(upgradeScene, 'nest_vine_arch');
    if (archProto) {
      const arch = archProto.clone();
      arch.castShadow = false;
      arch.receiveShadow = true;
      this.vineArchObj = arch;
      this.lv8AuroraGroup.add(arch);
    }
    const lanternProto = this.extractPrototypeMesh(upgradeScene, 'nest_lantern');
    if (lanternProto) {
      const lanternMounts: Array<[number, number, number, number]> = [
        [-0.12, 0.258, -0.145, 0.0],
        [0.135, 0.242, -0.145, 1.9],
      ];
      for (const [lx, ly, lz, phase] of lanternMounts) {
        const lObj = lanternProto.clone();
        lObj.position.set(lx, ly, lz);
        lObj.castShadow = false;
        this.lv8AuroraGroup.add(lObj);
        this.hangingLanterns.push({ obj: lObj, phase });
      }
    }

    // Carved Heart Geodes (5) + Starlight Prisms (3)
    const heartProto = this.extractPrototypeMesh(upgradeScene, 'nest_heart_stone');
    if (heartProto && heartProto.material instanceof THREE.MeshStandardMaterial) {
      const unlitMat = heartProto.material.clone();
      unlitMat.color.setHex(0x9ca3a0);
      unlitMat.emissive.setHex(0x000000);
      unlitMat.emissiveIntensity = 0;

      // Single-pass analytic thin-film iridescence (zero extra render pass, Quest 3 stereo-safe!)
      const amberMat = upgradeToIridescentPhysical(heartProto.material, 0.36, 1.38, 220, 420);
      amberMat.color.setHex(0xffd27a);
      amberMat.emissive.setHex(0xe88a12);
      amberMat.emissiveIntensity = 0.78;

      this.heartUnlitInst = new THREE.InstancedMesh(heartProto.geometry, unlitMat, 5);
      this.heartAmberInst = new THREE.InstancedMesh(heartProto.geometry, amberMat, 5);
      this.heartUnlitInst.receiveShadow = true;
      this.heartAmberInst.receiveShadow = true;
      this.heartStonesGroup.add(this.heartUnlitInst, this.heartAmberInst);
    }

    const prismProto = this.extractPrototypeMesh(upgradeScene, 'nest_starlight_prism');
    if (prismProto && prismProto.material instanceof THREE.MeshStandardMaterial) {
      const unlitPrismMat = prismProto.material.clone();
      unlitPrismMat.color.setHex(0x6e757a);
      unlitPrismMat.emissive.setHex(0x000000);
      unlitPrismMat.emissiveIntensity = 0;

      // Pearlescent starlight thin-film shimmer in the single forward PBR pass (r187 Minimum/Maximum API)
      const litPrismMat = upgradeToIridescentPhysical(prismProto.material, 0.85, 1.45, 180, 480);
      litPrismMat.color.setHex(0xdcc8ff);
      litPrismMat.emissive.setHex(0x8b5cf6);
      litPrismMat.emissiveIntensity = 0.92;

      this.prismUnlitInst = new THREE.InstancedMesh(prismProto.geometry, unlitPrismMat, 3);
      this.prismLitInst = new THREE.InstancedMesh(prismProto.geometry, litPrismMat, 3);
      this.prismUnlitInst.receiveShadow = true;
      this.prismLitInst.receiveShadow = true;
      this.heartStonesGroup.add(this.prismUnlitInst, this.prismLitInst);
    }

    // 5 Carved Prehistoric Stone Stamp Medallion Tablets along back rim (-Z)
    const tabletProto = this.extractPrototypeMesh(upgradeScene, 'nest_stamp_tablet');
    const inlayGeo = new THREE.CircleGeometry(0.0175, 20);
    for (let i = 0; i < ALL_BOND_PILLARS.length; i++) {
      const pillar = ALL_BOND_PILLARS[i];
      const grp = new THREE.Group();
      const t = (i - 2) / 2;
      const ang = -Math.PI * 0.5 + t * 0.62;
      grp.position.set(Math.cos(ang) * 0.218, 0.056 + (1 - t * t) * 0.012, Math.sin(ang) * 0.218);
      // Tilt gracefully upward & forward so standing Quest 3 & tablet users read all 5 icons at a glance!
      grp.rotation.set(0.74, -t * 0.3, 0);

      if (tabletProto && tabletProto.material instanceof THREE.MeshStandardMaterial) {
        const tabMat = tabletProto.material.clone();
        const tabMesh = new THREE.Mesh(tabletProto.geometry, tabMat);
        // Sculpted tablet top face is along +Y in glTF (Blender +Z)
        tabMesh.castShadow = false;
        tabMesh.receiveShadow = true;
        grp.add(tabMesh);
        this.stampTabletMats.push(tabMat);
      }

      const tex = this.createStampIconTexture(BOND_PILLAR_META[pillar].emoji);
      const iconMat = new THREE.MeshStandardMaterial({
        color: 0xa6aea8,
        map: tex,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.45,
        metalness: 0.22,
        transparent: true,
      });
      const inlay = new THREE.Mesh(inlayGeo, iconMat);
      inlay.rotation.x = -Math.PI * 0.5;
      inlay.position.y = 0.0132;
      grp.add(inlay);

      this.stampArchGroup.add(grp);
      this.stampGroups.push(grp);
      this.stampIconMats.push(iconMat);
    }

    // Tangible 3D Keepsake Treasure Nook (front-left alcove + 5 sculpted hero charms!)
    const nookProto = this.extractPrototypeMesh(upgradeScene, 'nest_keepsake_nook');
    if (nookProto) {
      const nook = nookProto.clone();
      nook.castShadow = false;
      nook.receiveShadow = true;
      this.keepsakeNookGroup.add(nook);
    }
    const charmNames = [
      'keepsake_ammonite',
      'keepsake_shell',
      'keepsake_acorn',
      'keepsake_lantern',
      'keepsake_quartz',
    ];
    for (let i = 0; i < charmNames.length; i++) {
      const cProto = this.extractPrototypeMesh(upgradeScene, charmNames[i]);
      if (!cProto) continue;
      const cObj = cProto.clone();
      cObj.position.copy(this.keepsakeCharmBasePos[i]);
      cObj.rotation.y = i * 0.7 - 0.5;
      cObj.visible = false;
      cObj.castShadow = false;
      cObj.receiveShadow = true;
      this.keepsakeNookGroup.add(cObj);
      this.keepsakeCharmSlots.push(cObj);
    }
    const hadPrev = this.hasLastBondVisuals;
    this.hasLastBondVisuals = false;
    if (hadPrev) {
      const prevStamps = ALL_BOND_PILLARS.filter((_, idx) => (this.lastBondStampMask & (1 << idx)) !== 0);
      this.setBondVisuals(
        this.lastBondHatched,
        this.lastBondLevel,
        this.lastBondFilledCount / Math.max(1, this.bondArcBeadCount),
        this.lastBondKeepsakes,
        prevStamps,
        this.lastBondReunion,
      );
    }
  }

  public setWinterSeason(winter: boolean): void {
    if (this.winterMode === winter) return;
    this.winterMode = winter;
    for (const mat of this.nestBaseMaterials) {
      if (winter) {
        // Gentle winter frost dusting on moss & twigs!
        mat.color.setHex(0xe8f3ff);
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.sheen = 0.36;
          mat.sheenColor.setHex(0xd8ecff);
        }
      } else {
        mat.color.setHex(0xffffff);
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.sheen = 0.1;
          mat.sheenColor.setHex(0x5e7a44);
        }
      }
    }
  }

  public setBondVisuals(
    hatched: boolean,
    bondLevel: number,
    progress01: number,
    keepsakeTier = 0,
    stampsToday: readonly BondPillar[] = [],
    hasReunionSpark = false,
  ): void {
    this.currentBondLevel = bondLevel;

    const filledCount = Math.round(Math.max(0, Math.min(1, progress01)) * this.bondArcBeadCount);
    const clampedKeepsakes = Math.max(0, Math.min(this.maxKeepsakeOrbs, keepsakeTier));
    let stampMask = 0;
    for (let i = 0; i < ALL_BOND_PILLARS.length; i++) {
      if (stampsToday.includes(ALL_BOND_PILLARS[i])) {
        stampMask |= 1 << i;
      }
    }
    if (
      this.hasLastBondVisuals &&
      this.lastBondHatched === hatched &&
      this.lastBondLevel === bondLevel &&
      this.lastBondFilledCount === filledCount &&
      this.lastBondKeepsakes === clampedKeepsakes &&
      this.lastBondStampMask === stampMask &&
      this.lastBondReunion === hasReunionSpark &&
      this.lastBondUpgradesBuilt === this.upgradesBuilt
    ) {
      return;
    }
    this.hasLastBondVisuals = true;
    this.lastBondHatched = hatched;
    this.lastBondLevel = bondLevel;
    this.lastBondFilledCount = filledCount;
    this.lastBondKeepsakes = clampedKeepsakes;
    this.lastBondStampMask = stampMask;
    this.lastBondReunion = hasReunionSpark;
    this.lastBondUpgradesBuilt = this.upgradesBuilt;

    this.bondArcGroup.visible = hatched;
    this.heartStonesGroup.visible = hatched;
    this.stampArchGroup.visible = hatched;
    this.hasReunionGlow = hatched && hasReunionSpark;

    const dummy = this.instDummy;
    const color = this.instColor;
    const isMax = bondLevel >= 8;
    const isStarlightTier = bondLevel >= 6;
    const activeColor = isMax ? 0xc084fc : isStarlightTier ? 0x67e8f9 : bondLevel >= 5 ? 0xffd84d : 0x62d9cb;
    const dimColor = isStarlightTier ? 0x3b2f5c : 0x26403d;
    const arcRadius = 0.285;
    for (let i = 0; i < this.bondArcBeadCount; i++) {
      const ang = (i / this.bondArcBeadCount) * Math.PI * 2 - Math.PI * 0.5;
      const lit = i < filledCount || (isMax && filledCount === 0 && i % 2 === 0);
      dummy.position.set(Math.cos(ang) * arcRadius, 0.009, Math.sin(ang) * arcRadius);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(lit ? 1.15 : 0.78, lit ? 0.52 : 0.34, lit ? 1.15 : 0.78);
      dummy.updateMatrix();
      this.bondArcMesh.setMatrixAt(i, dummy.matrix);
      this.bondArcMesh.setColorAt(i, color.setHex(lit ? activeColor : dimColor));
    }
    this.bondArcMesh.instanceMatrix.needsUpdate = true;
    if (this.bondArcMesh.instanceColor) this.bondArcMesh.instanceColor.needsUpdate = true;

    // 5 Carved Amber Heart Geodes (Lv 1..5) + 3 Faceted Starlight Prisms (Lv 6..8)
    if (this.heartUnlitInst && this.heartAmberInst) {
      let uIdx = 0;
      let aIdx = 0;
      for (let i = 0; i < this.heartGeodeSpecs.length; i++) {
        const sp = this.heartGeodeSpecs[i];
        dummy.position.copy(sp.pos);
        dummy.rotation.copy(sp.rot);
        dummy.scale.setScalar(sp.scale);
        dummy.updateMatrix();
        if (hatched && i < bondLevel) {
          this.heartAmberInst.setMatrixAt(aIdx++, dummy.matrix);
        } else {
          this.heartUnlitInst.setMatrixAt(uIdx++, dummy.matrix);
        }
      }
      this.heartUnlitInst.count = uIdx;
      this.heartUnlitInst.visible = uIdx > 0;
      this.heartUnlitInst.instanceMatrix.needsUpdate = true;
      this.heartAmberInst.count = aIdx;
      this.heartAmberInst.visible = aIdx > 0;
      this.heartAmberInst.instanceMatrix.needsUpdate = true;
    }

    if (this.prismUnlitInst && this.prismLitInst) {
      let uIdx = 0;
      let lIdx = 0;
      for (let i = 0; i < this.starPrismSpecs.length; i++) {
        const sp = this.starPrismSpecs[i];
        dummy.position.copy(sp.pos);
        dummy.rotation.copy(sp.rot);
        dummy.scale.setScalar(sp.scale);
        dummy.updateMatrix();
        if (hatched && bondLevel >= 6 + i) {
          this.prismLitInst.setMatrixAt(lIdx++, dummy.matrix);
        } else {
          this.prismUnlitInst.setMatrixAt(uIdx++, dummy.matrix);
        }
      }
      this.prismUnlitInst.count = uIdx;
      this.prismUnlitInst.visible = uIdx > 0 && bondLevel >= 5;
      this.prismUnlitInst.instanceMatrix.needsUpdate = true;
      this.prismLitInst.count = lIdx;
      this.prismLitInst.visible = lIdx > 0;
      this.prismLitInst.instanceMatrix.needsUpdate = true;
    }

    // 5 Carved Stone Daily Stamp Medallion Tablets flip to gleaming gold as each Care Pillar is celebrated!
    for (let i = 0; i < ALL_BOND_PILLARS.length; i++) {
      const pillar = ALL_BOND_PILLARS[i];
      const lit = hatched && stampsToday.includes(pillar);
      if (lit && !this.stampLitStates[i]) {
        this.stampPulseTimers[i] = 0.72;
      }
      this.stampLitStates[i] = lit;
      const iconMat = this.stampIconMats[i];
      if (iconMat) {
        iconMat.color.setHex(lit ? 0xfff0a0 : hasReunionSpark ? 0xd8f3ec : 0x9aa4a0);
        iconMat.emissive.setHex(lit ? 0xd99216 : hasReunionSpark ? 0x2ca89a : 0x000000);
        iconMat.emissiveIntensity = lit ? 0.65 : hasReunionSpark ? 0.25 : 0;
      }
      const tabMat = this.stampTabletMats[i];
      if (tabMat) {
        tabMat.color.setHex(lit ? 0xf2dba2 : 0xb5b2a8);
        tabMat.emissive.setHex(lit ? 0x9a6510 : 0x000000);
        tabMat.emissiveIntensity = lit ? 0.28 : 0;
      }
    }

    this.lv2FernGroup.visible = hatched && bondLevel >= 2;
    this.lv3PebbleGroup.visible = hatched && bondLevel >= 3;
    this.lv4FlowerGroup.visible = hatched && bondLevel >= 4;
    this.lv5CrystalGroup.visible = hatched && bondLevel >= 5;
    this.lv6MushroomGroup.visible = hatched && bondLevel >= 6;
    this.lv7PondGroup.visible = hatched && bondLevel >= 7;
    this.lv8AuroraGroup.visible = hatched && bondLevel >= 8;

    // Keepsake Treasure Nook appears once Lv 5+ (with sculpted charms revealing 1..5 as keepsakes are earned!)
    this.activeKeepsakeCount = hatched && bondLevel >= 5 ? clampedKeepsakes : 0;
    this.keepsakeNookGroup.visible = hatched && bondLevel >= 5;
    for (let i = 0; i < this.keepsakeCharmSlots.length; i++) {
      this.keepsakeCharmSlots[i].visible = i < this.activeKeepsakeCount;
    }
    this.keepsakeOrbsMesh.count = this.activeKeepsakeCount;
    this.keepsakeOrbsMesh.visible = this.activeKeepsakeCount > 0;
  }

  /**
   * Returns all currently unlocked interactive hotspot collider meshes for crisp raycasting across
   * Desktop, Tablet/iOS Touch AR, Photo Playroom, and Meta Quest 3!
   */
  public getInteractiveHotspotMeshes(): THREE.Mesh[] {
    this.activeHotspotCache.length = 0;
    if (!this.hatched || !this.root.visible) return this.activeHotspotCache;
    for (let i = 0; i < this.hotspotColliders.length; i++) {
      const h = this.hotspotColliders[i];
      if (this.currentBondLevel < h.minLevel) continue;
      if (h.requiresKeepsake && this.activeKeepsakeCount <= 0) continue;
      this.activeHotspotCache.push(h.mesh);
    }
    return this.activeHotspotCache;
  }

  /**
   * Raycasts unlocked Cozy Floor Nest hotspots and returns a zero-GC scratch hit record
   * (mirroring `LivingRoomActor.hitTestHotspot(ray)`).
   */
  public hitTestHotspot(raycaster: THREE.Raycaster): EggNestHotspotHit | null {
    const hotspotMeshes = this.getInteractiveHotspotMeshes();
    if (hotspotMeshes.length === 0) return null;
    this.scratchRayHits.length = 0;
    raycaster.intersectObjects(hotspotMeshes, false, this.scratchRayHits);
    if (this.scratchRayHits.length === 0) return null;
    const meta = this.hotspotLookup.get(this.scratchRayHits[0].object);
    if (!meta) return null;
    this.scratchHotspotHit.kind = meta.kind;
    this.scratchHotspotHit.index = meta.index;
    return this.scratchHotspotHit;
  }

  /**
   * Direct Quest 3 fingertip proximity check against all unlocked Cozy Nest hotspots (zero GC!).
   */
  public resolveHandPokeHotspot(handWorldPos: THREE.Vector3): EggNestHotspotHit | null {
    if (!this.hatched || !this.root.visible) return null;
    this.scratchLocalPos.copy(handWorldPos).sub(this.root.position);
    // Quick outer bounding sphere reject
    if (this.scratchLocalPos.lengthSq() > 0.56 * 0.56) return null;

    let best: HotspotColliderEntry | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.hotspotColliders.length; i++) {
      const h = this.hotspotColliders[i];
      if (this.currentBondLevel < h.minLevel) continue;
      if (h.requiresKeepsake && this.activeKeepsakeCount <= 0) continue;
      const dSq = this.scratchLocalPos.distanceToSquared(h.localPos);
      const hitR = h.radius + 0.025;
      if (dSq <= hitR * hitR && dSq < bestDistSq) {
        bestDistSq = dSq;
        best = h;
      }
    }
    if (!best) return null;
    this.scratchHotspotHit.kind = best.kind;
    this.scratchHotspotHit.index = best.index;
    return this.scratchHotspotHit;
  }

  /** Writes the world-space position of a nest hotspot into `out` (zero allocations!). */
  public getHotspotWorldPosition(kind: NestHotspotKind, index: number, out: THREE.Vector3): THREE.Vector3 {
    for (let i = 0; i < this.hotspotColliders.length; i++) {
      const h = this.hotspotColliders[i];
      if (h.kind === kind && h.index === index) {
        return out.copy(this.root.position).add(h.localPos);
      }
    }
    return out.copy(this.root.position).setY(this.root.position.y + 0.08);
  }

  private upgradesLoaded = false;
  private upgradesLoadPromise: Promise<void> | null = null;
  private fiddleheadsSettled = false;

  public async load(
    baseUrl = 'assets/models/egg_and_nest.glb',
    upgradesUrl = 'assets/models/nest_upgrades.glb',
    opts?: { deferUpgrades?: boolean },
  ): Promise<void> {
    if (this.disposed) return;
    const [baseGltf] = await Promise.all([
      this.loader.loadAsync(baseUrl),
      opts?.deferUpgrades ? Promise.resolve() : this.ensureUpgradesLoaded(upgradesUrl),
    ]);
    if (this.disposed) {
      disposeObject3DTree(baseGltf.scene);
      return;
    }

    const children = [...baseGltf.scene.children];
    for (const child of children) {
      if (child.name === 'nest_moss_ring') {
        this.nestMossRing = child;
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false;
            obj.receiveShadow = true;
            if (obj.material instanceof THREE.MeshStandardMaterial) {
              this.nestBaseMaterials.push(obj.material);
            }
          }
        });
        this.root.add(child);
      } else if (child.name === 'egg_top' || child.name === 'egg_bottom') {
        if (child.name === 'egg_top') this.eggTop = child;
        else this.eggBottom = child;
        this.eggGroup.add(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            if (obj.material instanceof THREE.MeshStandardMaterial) {
              this.shellMaterials.push(obj.material);
            }
          }
        });
      } else if (child.name === 'egg_cracks') {
        this.eggCracks = child;
        this.eggGroup.add(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            this.crackMaterial = obj.material;
            this.crackMaterial.emissiveIntensity = 0.0;
          }
        });
        child.visible = false;
      } else {
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        this.root.add(child);
      }
    }

    if (this.winterMode) this.refreshWinterTint();
    this.applyCrackProgress(0);
  }

  private refreshWinterTint(): void {
    this.winterMode = false;
    this.setWinterSeason(true);
  }

  /** Lazily loads `nest_upgrades.glb` (`1.86 MiB`, 16 KTX2 textures) post-first-frame for Lv 1 cold starts. */
  public ensureUpgradesLoaded(upgradesUrl = 'assets/models/nest_upgrades.glb'): Promise<void> {
    if (this.disposed || this.upgradesLoaded) return Promise.resolve();
    if (!this.upgradesLoadPromise) {
      this.upgradesLoadPromise = this.loader
        .loadAsync(upgradesUrl)
        .then((gltf) => {
          if (this.disposed || this.upgradesLoaded) disposeObject3DTree(gltf.scene);
          else {
            this.upgradesLoaded = true;
            this.buildUpgradesFromGlb(gltf.scene);
            if (this.winterMode) this.refreshWinterTint();
          }
        })
        .catch(() => {})
        .finally(() => {
          this.upgradesLoadPromise = null;
        });
    }
    return this.upgradesLoadPromise;
  }

  public setPosition(x: number, y: number, z: number): void {
    this.root.position.set(x, y, z);
  }

  public setSpeciesTint(hexColor: number): void {
    for (const mat of this.shellMaterials) {
      mat.color.setHex(hexColor);
    }
  }

  public setHatchedImmediate(hatched: boolean): void {
    this.hatched = hatched;
    this.poppingTop = false;
    this.topPopProgress = hatched ? 1 : 0;
    this.tuckingBottom = false;
    this.bottomTuckProgress = hatched ? 1 : 0;
    this.eggTapTarget.visible = !hatched;

    if (this.eggTop) {
      this.eggTop.visible = !hatched;
      this.eggTop.position.set(0, 0, 0);
      this.eggTop.rotation.set(0, 0, 0);
      this.eggTop.scale.setScalar(1);
    }
    if (this.eggCracks) {
      this.eggCracks.visible = false;
    }
    if (this.eggBottom) {
      // Once hatched, clear the rigid lower eggshell so the woven leaf bowl is a clean, clip-free nap bed!
      this.eggBottom.visible = !hatched;
      this.eggBottom.position.set(0, 0, 0);
      this.eggBottom.scale.setScalar(1);
    }
    this.eggGroup.rotation.set(0, 0, 0);
    this.eggGroup.scale.setScalar(1);
  }

  public onEggTap(progress: number): void {
    this.wobbleTime = 0;
    this.wobbleStrength = 0.24 + progress * 0.16;
    this.applyCrackProgress(progress);
  }

  /** Gentle spontaneous shell wiggle inviting toddlers to tap the unhatched egg! */
  public triggerEggInviteWiggle(progress: number): void {
    if (this.hatched) return;
    this.wobbleTime = 0;
    this.wobbleStrength = Math.max(this.wobbleStrength, 0.13 + progress * 0.08);
  }

  public triggerHatchPop(): void {
    this.hatched = true;
    this.poppingTop = true;
    this.topPopProgress = 0;
    this.tuckingBottom = true;
    this.bottomTuckProgress = 0;
    this.eggTapTarget.visible = false;
    this.wobbleStrength = 0;
    this.eggGroup.rotation.set(0, 0, 0);
    if (this.eggCracks) {
      this.eggCracks.visible = false;
    }
  }

  /** Subtle living sway on Lv 2+ nest ferns when a dino curves closely past the outer nest rim. */
  public nudgePassingFernRustle(interactions: NestInteractionController, strength = 0.38): void {
    if (!this.hatched || !this.lv2FernGroup.visible) return;
    interactions.nudgeFernRustle(strength);
  }

  private applyCrackProgress(progress: number): void {
    if (!this.eggCracks) return;
    this.eggCracks.visible = progress > 0 && !this.hatched;
    if (this.crackMaterial) {
      this.crackMaterial.emissiveIntensity = 0.85 + progress * 3.0;
    }
  }

  private syncToadstoolMatrices(bloomProgress: number, interactions?: NestInteractionController): void {
    if (!this.mushTealInst || !this.mushVioletInst) return;
    const dummy = this.instDummy;
    for (let i = 0; i < this.toadstoolSpecs.length; i++) {
      const sp = this.toadstoolSpecs[i];
      const bScale = evaluateBloomScale(bloomProgress, sp.stagger);
      // Individual musical jelly-drum squish & bounce!
      const bounceT = interactions ? interactions.mushroomBounceTimers[i] : 0;
      let sxz = 1.0;
      let sy = 1.0;
      if (bounceT > 0) {
        const u = 1.0 - bounceT / 0.65; // 0 -> 1
        const damped = Math.exp(-5.0 * u) * Math.sin(u * Math.PI * 3.2);
        sy = Math.max(0.55, 1.0 - 0.36 * damped);
        sxz = 1.0 + 0.26 * damped;
      }
      dummy.position.copy(sp.pos);
      dummy.rotation.set(0.05, sp.rotY, 0.04);
      dummy.scale.set(sp.scale * bScale * sxz, sp.scale * bScale * sy, sp.scale * bScale * sxz);
      dummy.updateMatrix();
      if (sp.isTeal) {
        this.mushTealInst.setMatrixAt(sp.subIndex, dummy.matrix);
      } else {
        this.mushVioletInst.setMatrixAt(sp.subIndex, dummy.matrix);
      }
    }
    this.mushTealInst.instanceMatrix.needsUpdate = true;
    this.mushVioletInst.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number, interactions: NestInteractionController): void {
    this.idleClock += dt;
    const dummy = this.instDummy;

    // 1. Egg living breath / tap wobble / hatch pop / cozy cushion pat fluff!
    if (!this.hatched) {
      const pulse = 1.0 + Math.sin(this.idleClock * 2.8) * 0.015;
      this.eggGroup.scale.set(pulse, 1.0 / Math.sqrt(pulse), pulse);

      if (this.wobbleStrength > 0.002) {
        this.wobbleTime += dt * 18;
        this.eggGroup.rotation.z = Math.sin(this.wobbleTime) * this.wobbleStrength;
        this.eggGroup.rotation.x = Math.cos(this.wobbleTime * 0.7) * this.wobbleStrength * 0.45;
        this.wobbleStrength *= Math.exp(-dt * 4.5);
      } else {
        this.eggGroup.rotation.z = Math.sin(this.idleClock * 1.4) * 0.02;
        this.eggGroup.rotation.x = 0;
      }
    } else {
      if (this.poppingTop && this.eggTop) {
        this.topPopProgress += dt * 2.4;
        const t = Math.min(1, this.topPopProgress);
        this.eggTop.position.y = t * 0.36;
        this.eggTop.position.z = -t * 0.12;
        this.eggTop.rotation.x = -t * 1.6;
        this.eggTop.rotation.z = t * 0.9;
        this.eggTop.scale.setScalar(Math.max(0.001, 1 - t));
        if (t >= 1) {
          this.eggTop.visible = false;
          this.poppingTop = false;
        }
      }
      if (this.tuckingBottom && this.eggBottom && this.topPopProgress >= 0.45) {
        this.bottomTuckProgress += dt * 2.2;
        const tb = Math.min(1, this.bottomTuckProgress);
        const ease = tb * tb;
        this.eggBottom.position.y = -0.025 * ease;
        this.eggBottom.scale.setScalar(Math.max(0.001, 1 - ease));
        if (tb >= 1) {
          this.eggBottom.visible = false;
          this.tuckingBottom = false;
        }
      }
    }

    // Cushion pat cozy bounce!
    if (this.nestMossRing) {
      const ft = interactions.cushionFluffTimer;
      if (ft > 0) {
        const u = 1.0 - ft / 0.85;
        const bounce = Math.exp(-4.5 * u) * Math.sin(u * Math.PI * 3.0);
        this.nestMossRing.scale.set(1 + bounce * 0.045, 1 - bounce * 0.06, 1 + bounce * 0.045);
        this.eggGroup.scale.set(1 + bounce * 0.04, 1 - bounce * 0.05, 1 + bounce * 0.04);
      } else if (this.hatched) {
        this.nestMossRing.scale.set(1, 1, 1);
        this.eggGroup.scale.set(1, 1, 1);
      }
    }

    // 2. Lv 2 Ferns: gentle living breeze + vigorous tap rustle + Bloom Ceremony sprouting!
    if (this.lv2FernGroup.visible && this.fernFrondInst) {
      const b2 = interactions.tierBloom[2];
      const rustle = interactions.fernRustleTimer;
      const rustleAmp = rustle > 0 ? Math.sin(rustle * 34.0) * (rustle / 1.1) * 0.24 : 0;
      for (let i = 0; i < this.fernSpecs.length; i++) {
        const sp = this.fernSpecs[i];
        const s = sp.scale * evaluateBloomScale(b2, sp.stagger);
        const breeze = Math.sin(this.idleClock * 1.9 + i * 1.4) * 0.035;
        dummy.position.copy(sp.pos);
        dummy.rotation.set(sp.rot.x + breeze + rustleAmp, sp.rot.y, sp.rot.z + rustleAmp * 0.6);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        this.fernFrondInst.setMatrixAt(i, dummy.matrix);
      }
      this.fernFrondInst.instanceMatrix.needsUpdate = true;

      if (this.fiddleheadInst && (b2 < 1 || rustle > 0 || !this.fiddleheadsSettled)) {
        for (let i = 0; i < this.fiddleSpecs.length; i++) {
          const sp = this.fiddleSpecs[i];
          const s = sp.scale * evaluateBloomScale(b2, sp.stagger);
          dummy.position.copy(sp.pos);
          dummy.rotation.set(sp.rot.x + rustleAmp * 0.8, sp.rot.y, sp.rot.z);
          dummy.scale.setScalar(s);
          dummy.updateMatrix();
          this.fiddleheadInst.setMatrixAt(i, dummy.matrix);
        }
        this.fiddleheadInst.instanceMatrix.needsUpdate = true;
        this.fiddleheadsSettled = b2 >= 1 && rustle <= 0;
      }
    }

    // 3. Lv 3 Pebbles & Ammonite Bloom Ceremony
    if (this.lv3PebbleGroup.visible) {
      const b3 = interactions.tierBloom[3];
      if (b3 < 1) {
        if (this.pebbleInst) {
          for (let i = 0; i < this.pebbleSpecs.length; i++) {
            const sp = this.pebbleSpecs[i];
            dummy.position.copy(sp.pos);
            dummy.rotation.copy(sp.rot);
            dummy.scale.setScalar(sp.scale * evaluateBloomScale(b3, sp.stagger));
            dummy.updateMatrix();
            this.pebbleInst.setMatrixAt(i, dummy.matrix);
          }
          this.pebbleInst.instanceMatrix.needsUpdate = true;
        }
        if (this.ammoniteMesh) {
          this.ammoniteMesh.scale.setScalar(1.05 * evaluateBloomScale(b3, 0.25));
        }
      }
    }

    // 4. Lv 4 Blossoms: bouncy tap pop + Bloom Ceremony
    if (this.lv4FlowerGroup.visible) {
      const b4 = interactions.tierBloom[4];
      const pop = interactions.blossomPopTimer;
      if (b4 < 1 || pop > 0) {
        const popScale =
          pop > 0 ? 1.0 + Math.sin((1.0 - pop / 0.95) * Math.PI * 3.0) * (pop / 0.95) * 0.24 : 1.0;
        const syncFl = (inst: THREE.InstancedMesh | null, specs: readonly StaticInstanceSpec[]) => {
          if (!inst) return;
          for (let i = 0; i < specs.length; i++) {
            const sp = specs[i];
            dummy.position.copy(sp.pos);
            dummy.rotation.copy(sp.rot);
            dummy.scale.setScalar(sp.scale * evaluateBloomScale(b4, sp.stagger) * popScale);
            dummy.updateMatrix();
            inst.setMatrixAt(i, dummy.matrix);
          }
          inst.instanceMatrix.needsUpdate = true;
        };
        syncFl(this.coralBlossomInst, this.coralSpecs);
        syncFl(this.butterBlossomInst, this.butterSpecs);
      }
    }

    // 5. Lv 5 Amber Crystal Clusters Bloom Ceremony
    if (this.lv5CrystalGroup.visible && this.amberClusterInst) {
      const b5 = interactions.tierBloom[5];
      if (b5 < 1) {
        for (let i = 0; i < this.amberSpecs.length; i++) {
          const sp = this.amberSpecs[i];
          dummy.position.copy(sp.pos);
          dummy.rotation.copy(sp.rot);
          dummy.scale.setScalar(sp.scale * evaluateBloomScale(b5, sp.stagger));
          dummy.updateMatrix();
          this.amberClusterInst.setMatrixAt(i, dummy.matrix);
        }
        this.amberClusterInst.instanceMatrix.needsUpdate = true;
      }
    }

    // 6. Lv 6 Musical Toadstools (Bloom + Individual Squish-Bounce!)
    if (this.lv6MushroomGroup.visible) {
      const b6 = interactions.tierBloom[6];
      let anyMushBounce = b6 < 1;
      for (let i = 0; i < TOADSTOOL_COUNT; i++) {
        if (interactions.mushroomBounceTimers[i] > 0) anyMushBounce = true;
      }
      if (anyMushBounce) {
        this.syncToadstoolMatrices(b6, interactions);
      }
    }

    // 7. Lv 7 Wishing Pond: Caustic shimmer shader + floating lily pad bob + tap splash ripple!
    if (this.lv7PondGroup.visible) {
      const b7 = interactions.tierBloom[7];
      const s7 = evaluateBloomScale(b7, 0);
      this.lv7PondGroup.scale.setScalar(s7);
      if (this.pondWaterShader) {
        this.pondWaterShader.uniforms.uTime.value = this.idleClock;
        this.pondWaterShader.uniforms.uSplash.value = interactions.pondSplashTimer / 1.4;
      }
      if (this.pondLilyPad) {
        const spBoost = interactions.pondSplashTimer > 0 ? 1.0 + interactions.pondSplashTimer * 2.2 : 1.0;
        this.pondLilyPad.position.y = 0.0165 + Math.sin(this.idleClock * 2.2) * 0.0018 * spBoost;
        this.pondLilyPad.rotation.z = Math.sin(this.idleClock * 1.7) * 0.05 * spBoost;
        this.pondLilyPad.rotation.x = Math.cos(this.idleClock * 1.4) * 0.04 * spBoost;
      }
    }

    // 8. Lv 8 Vine Arch, Swinging Firefly Lanterns, Gossamer Aurora Silk Ribbon & Celestial Motes!
    if (this.lv8AuroraGroup.visible) {
      const b8 = interactions.tierBloom[8];
      const s8 = evaluateBloomScale(b8, 0);
      if (this.vineArchObj) {
        this.vineArchObj.scale.setScalar(s8);
      }
      const chimeBoost = interactions.auroraChimeTimer / 1.65;
      if (this.auroraRibbonShader) {
        this.auroraRibbonShader.uniforms.uTime.value = this.idleClock;
        this.auroraRibbonShader.uniforms.uBoost.value = chimeBoost;
      }
      for (let i = 0; i < this.hangingLanterns.length; i++) {
        const l = this.hangingLanterns[i];
        const swingAmp = 0.08 + chimeBoost * 0.34;
        l.obj.rotation.z = Math.sin(this.idleClock * (2.2 + chimeBoost * 3.0) + l.phase) * swingAmp;
        l.obj.rotation.x = Math.cos(this.idleClock * 1.7 + l.phase) * swingAmp * 0.55;
        l.obj.scale.setScalar(s8);
      }
      for (let i = 0; i < this.lv8AuroraMoteCount; i++) {
        const baseU = (i + 0.5) / this.lv8AuroraMoteCount;
        const ang = baseU * Math.PI;
        const r = 0.245 + Math.sin(this.idleClock * 2.0 + i * 1.3) * 0.022;
        dummy.position.set(
          Math.cos(ang) * r,
          0.1 + Math.sin(ang) * r * 0.92 + Math.sin(this.idleClock * 2.8 + i) * 0.014,
          -0.14 + Math.cos(this.idleClock * 1.5 + i) * 0.025,
        );
        dummy.rotation.set(0, this.idleClock * 1.8 + i, 0);
        dummy.scale.setScalar(s8 * (0.9 + chimeBoost * 0.45));
        dummy.updateMatrix();
        this.lv8AuroraMotesMesh.setMatrixAt(i, dummy.matrix);
      }
      this.lv8AuroraMotesMesh.instanceMatrix.needsUpdate = true;
    }

    // 9. Tangible 3D Keepsake Treasure Nook charms (sprouting + shimmer bounce!) & orbiting fireflies
    if (this.keepsakeNookGroup.visible) {
      const shim = interactions.nookShimmerTimer;
      for (let i = 0; i < this.keepsakeCharmSlots.length; i++) {
        const charm = this.keepsakeCharmSlots[i];
        if (!charm.visible) continue;
        const cs = evaluateBloomScale(interactions.charmBloom[i], 0);
        const hop = shim > 0 ? Math.abs(Math.sin(shim * 14.0 + i * 0.8)) * (shim / 1.15) * 0.012 : 0;
        charm.position.copy(this.keepsakeCharmBasePos[i]);
        charm.position.y += hop;
        charm.scale.setScalar(cs * (1.0 + (shim > 0 ? 0.12 * (shim / 1.15) : 0)));
      }
    }

    if (this.activeKeepsakeCount > 0) {
      for (let i = 0; i < this.activeKeepsakeCount; i++) {
        const ang = this.idleClock * 0.85 + (i / this.activeKeepsakeCount) * Math.PI * 2;
        const r = 0.26 + Math.sin(this.idleClock * 1.6 + i) * 0.022;
        dummy.position.set(
          Math.cos(ang) * r,
          0.1 + Math.sin(this.idleClock * 2.4 + i * 1.7) * 0.032,
          Math.sin(ang) * r,
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        this.keepsakeOrbsMesh.setMatrixAt(i, dummy.matrix);
      }
      this.keepsakeOrbsMesh.instanceMatrix.needsUpdate = true;
    }

    // 10. Carved Daily Stamp Medallion Tablets celebratory & interactive tap bounce!
    if (this.stampArchGroup.visible) {
      for (let i = 0; i < this.stampGroups.length; i++) {
        const grp = this.stampGroups[i];
        let s = 1.0;
        if (this.stampPulseTimers[i] > 0) {
          this.stampPulseTimers[i] = Math.max(0, this.stampPulseTimers[i] - dt);
          const u = this.stampPulseTimers[i] / 0.72;
          s = 1.0 + Math.sin(u * Math.PI) * 0.42;
        } else if (interactions.stampBounceTimers[i] > 0) {
          const u = interactions.stampBounceTimers[i] / 0.72;
          s = 1.0 + Math.sin(u * Math.PI * 2.0) * u * 0.3;
        } else if (this.hasReunionGlow && !this.stampLitStates[i]) {
          s = 1.0 + Math.sin(this.idleClock * 3.4 + i * 0.7) * 0.07;
        }
        grp.scale.setScalar(s);
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    disposeObject3DTree(this.root);
    this.root.removeFromParent();
    this.root.clear();
    this.hotspotLookup.clear();
    this.scratchRayHits.length = 0;
  }
}
